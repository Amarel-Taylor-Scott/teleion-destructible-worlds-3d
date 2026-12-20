/**
 * Domain-agnostic Multi-Kilometer World Terrain, Settlement Cluster,
 * Highway/Bridge Transit Network, and Dynamic Zoom-In LOD Kernel.
 */

import { ValueNoiseField, clamp, lerp, smoothstep } from "./math_kernel.js";

export class WorldLodKernel {
  constructor(worldCfg, lodCfg, trafficCfg) {
    this.worldCfg = worldCfg;
    this.lodCfg = lodCfg;
    this.trafficCfg = trafficCfg;
    this.spanMeters = worldCfg.spanMeters;
    this.halfSpan = worldCfg.halfSpanMeters;
    this.gridRes = worldCfg.terrainGridRes;
    this.waterLevel = worldCfg.waterLevelMeters;
    this.maxElevation = worldCfg.maxElevationMeters;
    this.noise = new ValueNoiseField(1);
    this.settlements = [];
    this.routes = [];
    this.trafficAgents = [];
    this.heightGrid = new Float32Array((this.gridRes + 1) * (this.gridRes + 1));
    this.activeLodTier = 0;
    this.cameraAltitude = 0;
  }

  buildWorld(seed, settlementSpecs, rng) {
    this.noise = new ValueNoiseField(seed);
    this.settlements = [];
    this.routes = [];
    this.trafficAgents = [];

    for (let i = 0; i < settlementSpecs.length; i++) {
      const spec = settlementSpecs[i];
      const plateauY = this._computeRawTerrainHeight(spec.x, spec.z);
      const baseY = Math.max(this.waterLevel + spec.elevationOffset, plateauY);
      this.settlements.push({
        id: spec.id,
        label: spec.label,
        x: spec.x,
        z: spec.z,
        y: baseY,
        radius: spec.radius,
        rings: spec.rings,
        spireHeight: spec.spireHeight,
        themeIndex: spec.themeIndex,
        lodTier: 0,
        distToCamera: 0
      });
    }

    const stride = this.gridRes + 1;
    const step = this.spanMeters / this.gridRes;
    for (let gz = 0; gz <= this.gridRes; gz++) {
      const wz = -this.halfSpan + gz * step;
      for (let gx = 0; gx <= this.gridRes; gx++) {
        const wx = -this.halfSpan + gx * step;
        this.heightGrid[gz * stride + gx] = this._evaluateFinalHeight(wx, wz);
      }
    }

    this._buildTransitRoutes();
    this._spawnTrafficAgents(rng);
  }

  riverCenterX(wz) {
    return Math.sin(wz * 0.00145 + 0.45) * 420.0 + Math.cos(wz * 0.00072 - 0.3) * 185.0 - 90.0;
  }

  _computeRawTerrainHeight(wx, wz) {
    const nx = wx / this.halfSpan;
    const nz = wz / this.halfSpan;

    const macro = this.noise.fbm2(wx * 0.00052 + 4.2, wz * 0.00052 - 2.7, 5, 2.08, 0.5);
    const ridge = this.noise.ridged2(wx * 0.00092 - 9.1, wz * 0.00092 + 6.4, 4, 2.12, 0.48);
    const micro = this.noise.fbm2(wx * 0.0032 + 12.0, wz * 0.0032 - 8.5, 3, 2.0, 0.5);

    // Dramatic northern & eastern mountain horizons + rolling coastal hills
    const northRim = smoothstep(-0.15, -0.95, nz);
    const eastWestRim = smoothstep(0.42, 0.98, Math.abs(nx));
    const mountainMask = clamp(northRim * 0.88 + eastWestRim * 0.55, 0, 1);

    let h = 14.0 + macro * 56.0 + (micro - 0.5) * 14.0;
    h += mountainMask * (ridge * this.maxElevation * 0.92 + 34.0);

    // Coastal bay opening in the southern expanse
    const coastFade = smoothstep(this.worldCfg.coastlineZ - 280.0, this.worldCfg.coastlineZ + 320.0, wz);
    h = lerp(h, this.waterLevel - 16.0, coastFade);

    // Winding navigable river valley carving across the landscape to the coast
    const rcX = this.riverCenterX(wz);
    const distRiver = Math.abs(wx - rcX);
    const riverW = this.worldCfg.riverHalfWidthMeters;
    const riverCarve = 1.0 - smoothstep(riverW * 0.65, riverW * 2.55, distRiver);
    h = lerp(h, this.waterLevel - 9.5, riverCarve * (1.0 - northRim * 0.45));

    // Gentle stepped architectural terrace hint on midlands
    const terrace = Math.floor(h / 18.0) * 18.0;
    h = lerp(h, terrace, 0.14 * (1.0 - mountainMask));

    return h * this.worldCfg.terrainHeightScale;
  }

  _evaluateFinalHeight(wx, wz) {
    let h = this._computeRawTerrainHeight(wx, wz);

    // Blend clean terraced plateaus under each procedural town
    for (let i = 0; i < this.settlements.length; i++) {
      const s = this.settlements[i];
      const d = Math.hypot(wx - s.x, wz - s.z);
      if (d < s.radius * 1.65) {
        const blend = 1.0 - smoothstep(s.radius * 0.86, s.radius * 1.65, d);
        h = lerp(h, s.y, blend);
      }
    }
    return h;
  }

  sampleHeight(wx, wz) {
    const gxF = ((wx + this.halfSpan) / this.spanMeters) * this.gridRes;
    const gzF = ((wz + this.halfSpan) / this.spanMeters) * this.gridRes;
    const ix = clamp(Math.floor(gxF), 0, this.gridRes - 1);
    const iz = clamp(Math.floor(gzF), 0, this.gridRes - 1);
    const fx = clamp(gxF - ix, 0, 1);
    const fz = clamp(gzF - iz, 0, 1);
    const stride = this.gridRes + 1;
    const h00 = this.heightGrid[iz * stride + ix];
    const h10 = this.heightGrid[iz * stride + ix + 1];
    const h01 = this.heightGrid[(iz + 1) * stride + ix];
    const h11 = this.heightGrid[(iz + 1) * stride + ix + 1];
    return lerp(lerp(h00, h10, fx), lerp(h01, h11, fx), fz);
  }

  _buildTransitRoutes() {
    if (this.settlements.length < 2) return;
    // Connect hub settlement 0 to every other settlement + perimeter highway loop
    const pairs = [];
    for (let i = 1; i < this.settlements.length; i++) {
      pairs.push([0, i]);
    }
    for (let i = 1; i < this.settlements.length; i++) {
      const next = i + 1 < this.settlements.length ? i + 1 : 1;
      if (next !== i) pairs.push([i, next]);
    }

    for (let p = 0; p < pairs.length; p++) {
      const a = this.settlements[pairs[p][0]];
      const b = this.settlements[pairs[p][1]];
      const samples = 28;
      const pts = [];
      let totalLen = 0;
      for (let s = 0; s <= samples; s++) {
        const t = s / samples;
        const arcOff = Math.sin(t * Math.PI) * ((p % 2 === 0 ? 1 : -1) * 58.0);
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const invL = 1 / (Math.hypot(dx, dz) || 1);
        const px = lerp(a.x, b.x, t) - dz * invL * arcOff;
        const pz = lerp(a.z, b.z, t) + dx * invL * arcOff;
        const groundY = this.sampleHeight(px, pz);
        // Elevated bridge clearance across the shimmering river
        const bridgeY = Math.max(groundY + this.trafficCfg.laneHeightOffset, this.waterLevel + 14.5);
        const py = groundY < this.waterLevel + 3.0 ? bridgeY : groundY + this.trafficCfg.laneHeightOffset;
        if (s > 0) {
          const prev = pts[s - 1];
          totalLen += Math.hypot(px - prev.x, py - prev.y, pz - prev.z);
        }
        pts.push({ x: px, y: py, z: pz, isBridge: groundY < this.waterLevel + 3.5 });
      }
      this.routes.push({ points: pts, totalLen: Math.max(1, totalLen) });
    }
  }

  _spawnTrafficAgents(rng) {
    if (this.routes.length === 0) return;
    const count = this.trafficCfg.maxAgents;
    for (let i = 0; i < count; i++) {
      const routeIdx = i % this.routes.length;
      const dir = rng.next() > 0.5 ? 1 : -1;
      const speed = rng.range(this.trafficCfg.agentSpeedMin, this.trafficCfg.agentSpeedMax);
      this.trafficAgents.push({
        routeIdx,
        t: rng.next(),
        dir,
        speed,
        laneOffset: dir * 4.2,
        warm: dir > 0
      });
    }
  }

  stepTraffic(dt) {
    for (let i = 0; i < this.trafficAgents.length; i++) {
      const ag = this.trafficAgents[i];
      const route = this.routes[ag.routeIdx];
      ag.t += (ag.speed / route.totalLen) * dt * ag.dir;
      if (ag.t > 1) ag.t -= 1;
      if (ag.t < 0) ag.t += 1;
    }
  }

  sampleRouteTransform(routeIdx, t, laneOffset) {
    const route = this.routes[routeIdx];
    const pts = route.points;
    const maxSeg = pts.length - 1;
    const scaled = clamp(t, 0, 0.9999) * maxSeg;
    const idx = Math.floor(scaled);
    const frac = scaled - idx;
    const p0 = pts[idx];
    const p1 = pts[Math.min(maxSeg, idx + 1)];
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const dz = p1.z - p0.z;
    const l2d = Math.hypot(dx, dz) || 1;
    const rx = -dz / l2d;
    const rz = dx / l2d;
    return {
      x: lerp(p0.x, p1.x, frac) + rx * laneOffset,
      y: lerp(p0.y, p1.y, frac),
      z: lerp(p0.z, p1.z, frac) + rz * laneOffset,
      yaw: Math.atan2(dx, dz)
    };
  }

  evaluateLodState(camEye) {
    const groundUnder = Math.max(this.waterLevel, this.sampleHeight(camEye[0], camEye[2]));
    this.cameraAltitude = Math.max(2.0, camEye[1] - groundUnder);

    if (this.cameraAltitude >= this.lodCfg.tier0AltitudeMin) {
      this.activeLodTier = 0;
    } else if (this.cameraAltitude >= this.lodCfg.tier1AltitudeMin) {
      this.activeLodTier = 1;
    } else {
      this.activeLodTier = 2;
    }

    for (let i = 0; i < this.settlements.length; i++) {
      const s = this.settlements[i];
      const dist = Math.hypot(camEye[0] - s.x, camEye[1] - s.y, camEye[2] - s.z);
      s.distToCamera = dist;
      if (dist <= this.lodCfg.tier2DetailRadius) {
        s.lodTier = 2;
      } else if (dist <= this.lodCfg.tier1DistrictRadius) {
        s.lodTier = 1;
      } else {
        s.lodTier = 0;
      }
    }
    return this.activeLodTier;
  }

  buildTerrainGeometry() {
    const res = this.gridRes;
    const stride = res + 1;
    const step = this.spanMeters / res;
    const vertCount = stride * stride;
    // Per vertex: pos(3), normal(3), uv(2), mask(4: x=settlementMask, y=roadMask, z=ridgeMask, w=elevationNorm)
    const vertexData = new Float32Array(vertCount * 12);
    const indices = new Uint32Array(res * res * 6);

    for (let gz = 0; gz <= res; gz++) {
      const wz = -this.halfSpan + gz * step;
      for (let gx = 0; gx <= res; gx++) {
        const wx = -this.halfSpan + gx * step;
        const h = this.heightGrid[gz * stride + gx];

        const hL = this.heightGrid[gz * stride + Math.max(0, gx - 1)];
        const hR = this.heightGrid[gz * stride + Math.min(res, gx + 1)];
        const hD = this.heightGrid[Math.max(0, gz - 1) * stride + gx];
        const hU = this.heightGrid[Math.min(res, gz + 1) * stride + gx];
        let nx = (hL - hR) / (2 * step);
        let ny = 1.0;
        let nz = (hD - hU) / (2 * step);
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl; ny /= nl; nz /= nl;

        let plazaMask = 0;
        for (let s = 0; s < this.settlements.length; s++) {
          const st = this.settlements[s];
          const d = Math.hypot(wx - st.x, wz - st.z);
          if (d < st.radius * 1.15) {
            plazaMask = Math.max(plazaMask, 1.0 - smoothstep(st.radius * 0.72, st.radius * 1.15, d));
          }
        }

        let roadMask = 0;
        for (let r = 0; r < this.routes.length; r++) {
          const pts = this.routes[r].points;
          for (let k = 0; k < pts.length - 1; k++) {
            const ax = pts[k].x, az = pts[k].z;
            const bx = pts[k + 1].x, bz = pts[k + 1].z;
            const abx = bx - ax, abz = bz - az;
            const abLen2 = abx * abx + abz * abz || 1;
            const proj = clamp(((wx - ax) * abx + (wz - az) * abz) / abLen2, 0, 1);
            const d = Math.hypot(wx - (ax + abx * proj), wz - (az + abz * proj));
            if (d < 22.0) {
              roadMask = Math.max(roadMask, 1.0 - smoothstep(8.0, 22.0, d));
            }
          }
        }

        const base = (gz * stride + gx) * 12;
        vertexData[base] = wx;
        vertexData[base + 1] = h;
        vertexData[base + 2] = wz;
        vertexData[base + 3] = nx;
        vertexData[base + 4] = ny;
        vertexData[base + 5] = nz;
        vertexData[base + 6] = wx * 0.015;
        vertexData[base + 7] = wz * 0.015;
        vertexData[base + 8] = plazaMask;
        vertexData[base + 9] = roadMask;
        vertexData[base + 10] = clamp(1.0 - ny, 0, 1);
        vertexData[base + 11] = clamp((h - this.waterLevel) / this.maxElevation, 0, 1);
      }
    }

    let ptr = 0;
    for (let gz = 0; gz < res; gz++) {
      for (let gx = 0; gx < res; gx++) {
        const i0 = gz * stride + gx;
        const i1 = i0 + 1;
        const i2 = i0 + stride;
        const i3 = i2 + 1;
        indices[ptr++] = i0;
        indices[ptr++] = i2;
        indices[ptr++] = i1;
        indices[ptr++] = i1;
        indices[ptr++] = i2;
        indices[ptr++] = i3;
      }
    }

    return { vertexData, indices };
  }

  buildBridgeDeckInstances() {
    const decks = [];
    for (let r = 0; r < this.routes.length; r++) {
      const pts = this.routes[r].points;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        if (!a.isBridge && !b.isBridge) continue;
        const mx = (a.x + b.x) * 0.5;
        const my = (a.y + b.y) * 0.5 - 1.2;
        const mz = (a.z + b.z) * 0.5;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const segLen = Math.hypot(dx, dz) * 1.12;
        const yaw = Math.atan2(dx, dz);
        decks.push({ x: mx, y: my, z: mz, len: segLen, yaw });
      }
    }
    return decks;
  }
}
