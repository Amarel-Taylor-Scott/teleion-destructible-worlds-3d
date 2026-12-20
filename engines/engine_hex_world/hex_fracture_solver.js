/**
 * Domain-agnostic 6-Wedge Hexagonal Architecture & 3D Triangle Fracture Physics Solver.
 * Every hexagonal structure decomposes into 6 equilateral 3D triangular wedge prisms
 * with ballistic gravity, heightfield ground bounce, 3-axis spin, sparks, and dust.
 */

import { axialToWorld, clamp, hexToRgb, lerp } from "./math_kernel.js";

export const MAT_CERAMIC = 0.0;
export const MAT_BRUSHED_METAL = 1.0;
export const MAT_EMISSIVE_CORE = 2.0;

export class HexFractureSolver {
  constructor(fractureCfg, lodCfg) {
    this.cfg = fractureCfg;
    this.lodCfg = lodCfg;
    this.hexCells = [];
    this.shards = [];
    this.sparks = [];
    this.dustPuffs = [];
    this.beams = [];
    this.shockwaves = [];
    this.totalHexShattered = 0;
    this.totalTrianglesSpawned = 0;
  }

  clear() {
    this.hexCells.length = 0;
    this.shards.length = 0;
    this.sparks.length = 0;
    this.dustPuffs.length = 0;
    this.beams.length = 0;
    this.shockwaves.length = 0;
    this.totalHexShattered = 0;
    this.totalTrianglesSpawned = 0;
  }

  populateSettlements(worldKernel, palettes, rng) {
    this.clear();
    const baseR = this.cfg.hexBaseRadius;

    for (let sIdx = 0; sIdx < worldKernel.settlements.length; sIdx++) {
      const st = worldKernel.settlements[sIdx];
      const theme = palettes[st.themeIndex % palettes.length];
      const ceramicColors = theme.ceramicHexes.map(hexToRgb);
      const metalColors = theme.metalHexes.map(hexToRgb);
      const coreColor = hexToRgb(theme.emissiveHex);

      const spacing = baseR * 1.12;
      const rings = st.rings;

      for (let q = -rings; q <= rings; q++) {
        const r1 = Math.max(-rings, -q - rings);
        const r2 = Math.min(rings, -q + rings);
        for (let r = r1; r <= r2; r++) {
          const ringDist = Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
          const off = axialToWorld(q, r, spacing);
          const wx = st.x + off.x;
          const wz = st.z + off.z;
          const groundY = worldKernel.sampleHeight(wx, wz);

          // Leave scenic radial avenues open so towns read as crisp urban districts
          const isAvenue = ringDist >= 2 && (q === 0 || r === 0 || (q + r) === 0);
          if (isAvenue && ringDist < rings) {
            // Plaza ceramic paving hex tile along the avenue
            this.hexCells.push({
              x: wx,
              baseY: groundY,
              z: wz,
              radius: baseR * 0.96,
              layerHeight: 3.2,
              layers: 1,
              maxLayers: 1,
              matMode: (ringDist % 2 === 0) ? MAT_CERAMIC : MAT_BRUSHED_METAL,
              color: (ringDist % 2 === 0) ? ceramicColors[0] : metalColors[0],
              roofColor: ceramicColors[1 % ceramicColors.length],
              coreColor,
              settlementIdx: sIdx,
              isSpire: false,
              isPlaza: true,
              ringDist,
              regenTimer: 0,
              damageFlash: 0,
              yaw: 0
            });
            continue;
          }

          if (ringDist === 0) {
            // Central landmark citadel spire (brushed metal + glazed ceramic crown)
            this.hexCells.push({
              x: wx,
              baseY: groundY,
              z: wz,
              radius: baseR * 1.48,
              layerHeight: st.spireHeight / 4.0,
              layers: 4,
              maxLayers: 4,
              matMode: MAT_BRUSHED_METAL,
              color: metalColors[0],
              roofColor: ceramicColors[0],
              coreColor,
              settlementIdx: sIdx,
              isSpire: true,
              isPlaza: false,
              ringDist: 0,
              regenTimer: 0,
              damageFlash: 0,
              yaw: 0
            });
            continue;
          }

          // Sparse outer perimeter to create natural organic town edge
          if (ringDist === rings && rng.next() < 0.34) continue;

          const radialFactor = 1.0 - (ringDist / (rings + 1));
          const maxLayers = Math.max(1, Math.min(4, Math.round(1 + radialFactor * 2.6 + rng.range(-0.35, 0.85))));
          const layerHeight = rng.range(7.8, 13.8) * (0.72 + radialFactor * 0.55);
          const isMetal = rng.next() < (ringDist <= 2 ? 0.44 : 0.34);
          const color = isMetal
            ? metalColors[rng.int(0, metalColors.length - 1)]
            : ceramicColors[rng.int(0, ceramicColors.length - 1)];
          const roofColor = isMetal
            ? ceramicColors[rng.int(0, ceramicColors.length - 1)]
            : metalColors[rng.int(0, metalColors.length - 1)];

          this.hexCells.push({
            x: wx,
            baseY: groundY,
            z: wz,
            radius: baseR * rng.range(0.84, 1.02),
            layerHeight,
            layers: maxLayers,
            maxLayers,
            matMode: isMetal ? MAT_BRUSHED_METAL : MAT_CERAMIC,
            color,
            roofColor,
            coreColor,
            settlementIdx: sIdx,
            isSpire: false,
            isPlaza: false,
            ringDist,
            regenTimer: 0,
            damageFlash: 0,
            yaw: (rng.int(0, 5) * Math.PI) / 3
          });
        }
      }
    }
  }

  findBestTargetNear(wx, wz, maxRadius) {
    let best = null;
    let bestScore = -1;
    for (let i = 0; i < this.hexCells.length; i++) {
      const c = this.hexCells[i];
      if (c.layers <= 0) continue;
      const d = Math.hypot(c.x - wx, c.z - wz);
      if (d > maxRadius) continue;
      const priority = (c.isPlaza ? 0.5 : 1.0) + c.layers * 0.35 + (c.isSpire ? 0.8 : 0.0) - d / (maxRadius * 1.4);
      if (priority > bestScore) {
        bestScore = priority;
        best = c;
      }
    }
    return best;
  }

  strikeAt(wx, wy, wz, blastRadius, sourceEye, rng, emitAudio) {
    let shatteredCount = 0;
    let spawnedTriangles = 0;

    // Orbital kinetic lance beam from high altitude / camera offset down to impact point
    const beamTopX = sourceEye ? lerp(wx, sourceEye[0], 0.14) : wx + 18.0;
    const beamTopY = wy + 340.0;
    const beamTopZ = sourceEye ? lerp(wz, sourceEye[2], 0.14) : wz - 14.0;
    this.beams.push({
      x0: beamTopX, y0: beamTopY, z0: beamTopZ,
      x1: wx, y1: wy, z1: wz,
      life: this.cfg.lanceBeamLifeSec,
      maxLife: this.cfg.lanceBeamLifeSec,
      radius: blastRadius > this.cfg.blastRadiusMeters * 1.2 ? 3.8 : 2.2
    });

    this.shockwaves.push({
      x: wx,
      y: wy + 2.0,
      z: wz,
      radius: 4.0,
      maxRadius: blastRadius * 1.32,
      life: this.cfg.shockwaveLifeSec,
      maxLife: this.cfg.shockwaveLifeSec
    });

    for (let i = 0; i < this.hexCells.length; i++) {
      const cell = this.hexCells[i];
      if (cell.layers <= 0) continue;
      const dx = cell.x - wx;
      const dz = cell.z - wz;
      const dist = Math.hypot(dx, dz);
      if (dist > blastRadius) continue;

      const falloff = clamp(1.0 - dist / blastRadius, 0.18, 1.0);
      const layersToStrip = dist < blastRadius * 0.48 ? Math.min(cell.layers, 2) : 1;

      for (let strip = 0; strip < layersToStrip; strip++) {
        if (cell.layers <= 0) break;
        const layerTopY = cell.baseY + cell.layers * cell.layerHeight;
        const layerCenterY = layerTopY - cell.layerHeight * 0.5;
        cell.layers -= 1;
        cell.damageFlash = 1.0;
        cell.regenTimer = this.cfg.regenDelaySec;
        shatteredCount += 1;
        this.totalHexShattered += 1;

        // Fracture this hexagonal layer into 6 equilateral 3D triangular wedges!
        const wedges = this.cfg.wedgeCount;
        const isRoofLayer = (strip === 0);
        const wedgeColor = isRoofLayer ? cell.roofColor : cell.color;
        const wedgeMat = isRoofLayer
          ? (cell.matMode === MAT_CERAMIC ? MAT_BRUSHED_METAL : MAT_CERAMIC)
          : cell.matMode;

        for (let w = 0; w < wedges; w++) {
          const ang = cell.yaw + (w * Math.PI * 2) / wedges;
          const midAng = ang + Math.PI / wedges;
          const centroidR = cell.radius * 0.56;
          const sx = cell.x + Math.cos(midAng) * centroidR;
          const sz = cell.z + Math.sin(midAng) * centroidR;
          const sy = layerCenterY + (isRoofLayer ? cell.layerHeight * 0.25 : 0);

          const outX = sx - wx;
          const outZ = sz - wz;
          const outLen = Math.hypot(outX, outZ) || 1;
          const dirX = lerp(Math.cos(midAng), outX / outLen, 0.62);
          const dirZ = lerp(Math.sin(midAng), outZ / outLen, 0.62);
          const speed = rng.range(this.cfg.shardLaunchSpeedMin, this.cfg.shardLaunchSpeedMax) * (0.65 + falloff * 0.75);

          this._pushShard({
            x: sx,
            y: sy,
            z: sz,
            vx: dirX * speed + rng.range(-7.5, 7.5),
            vy: rng.range(this.cfg.shardUpwardBoostMin, this.cfg.shardUpwardBoostMax) * (0.6 + falloff * 0.75),
            vz: dirZ * speed + rng.range(-7.5, 7.5),
            rx: rng.range(-0.25, 0.25),
            ry: ang,
            rz: rng.range(-0.25, 0.25),
            vrx: rng.range(-this.cfg.shardSpinMax, this.cfg.shardSpinMax),
            vry: rng.range(-this.cfg.shardSpinMax, this.cfg.shardSpinMax),
            vrz: rng.range(-this.cfg.shardSpinMax, this.cfg.shardSpinMax),
            scaleX: cell.radius * 0.96,
            scaleY: clamp(cell.layerHeight * 0.42, 1.8, 5.2),
            scaleZ: cell.radius * 0.96,
            color: wedgeColor,
            matMode: wedgeMat,
            life: this.cfg.shardLifeSec * rng.range(0.85, 1.2),
            maxLife: this.cfg.shardLifeSec,
            bounces: 0
          });
          spawnedTriangles += 1;

          // Secondary triangular splinters from lower facade or rim for dense ceramic/metal burst
          if (w % 2 === 0 && this.cfg.subFractureCount > 0) {
            for (let sub = 0; sub < this.cfg.subFractureCount; sub++) {
              const subSpeed = speed * rng.range(0.75, 1.35);
              this._pushShard({
                x: sx + rng.range(-3.0, 3.0),
                y: sy - rng.range(0.5, 3.5),
                z: sz + rng.range(-3.0, 3.0),
                vx: dirX * subSpeed + rng.range(-12.0, 12.0),
                vy: rng.range(this.cfg.shardUpwardBoostMin * 0.8, this.cfg.shardUpwardBoostMax * 1.15),
                vz: dirZ * subSpeed + rng.range(-12.0, 12.0),
                rx: rng.range(0, Math.PI * 2),
                ry: ang + rng.range(-0.6, 0.6),
                rz: rng.range(0, Math.PI * 2),
                vrx: rng.range(-this.cfg.shardSpinMax * 1.4, this.cfg.shardSpinMax * 1.4),
                vry: rng.range(-this.cfg.shardSpinMax * 1.4, this.cfg.shardSpinMax * 1.4),
                vrz: rng.range(-this.cfg.shardSpinMax * 1.4, this.cfg.shardSpinMax * 1.4),
                scaleX: cell.radius * rng.range(0.45, 0.68),
                scaleY: clamp(cell.layerHeight * 0.24, 1.2, 3.0),
                scaleZ: cell.radius * rng.range(0.45, 0.68),
                color: cell.color,
                matMode: cell.matMode,
                life: this.cfg.shardLifeSec * rng.range(0.65, 1.05),
                maxLife: this.cfg.shardLifeSec,
                bounces: 0
              });
              spawnedTriangles += 1;
            }
          }
        }

        // Ceramic dust & metallic sparks at fractured hex
        this._spawnSparks(cell.x, layerTopY, cell.z, 14, rng);
        this._spawnDust(cell.x, layerCenterY, cell.z, 5, rng);
      }
    }

    // Even on open ground hits, emit impact sparks & dust burst
    this._spawnSparks(wx, wy + 2.5, wz, 28, rng);
    this._spawnDust(wx, wy + 3.0, wz, 10, rng);

    if (emitAudio) {
      emitAudio("fire", 0.9);
      if (shatteredCount > 0) {
        emitAudio(shatteredCount >= 4 ? "boss_slam" : "explosion", clamp(0.65 + shatteredCount * 0.14, 0.7, 1.6));
        emitAudio("shockwave", 1.0);
        emitAudio("hit", 0.95);
      } else {
        emitAudio("explosion", 0.6);
      }
    }

    return { shatteredCount, spawnedTriangles };
  }

  _pushShard(shard) {
    this.totalTrianglesSpawned += 1;
    if (this.shards.length >= this.cfg.maxActiveShards) {
      this.shards.shift();
    }
    this.shards.push(shard);
  }

  _spawnSparks(wx, wy, wz, count, rng) {
    for (let i = 0; i < count; i++) {
      if (this.sparks.length >= this.cfg.maxSparks) {
        this.sparks.shift();
      }
      const ang = rng.range(0, Math.PI * 2);
      const spd = rng.range(14.0, 56.0);
      const isCyan = rng.next() < 0.35;
      this.sparks.push({
        x: wx + rng.range(-4.0, 4.0),
        y: wy + rng.range(-2.0, 4.0),
        z: wz + rng.range(-4.0, 4.0),
        vx: Math.cos(ang) * spd,
        vy: rng.range(10.0, 44.0),
        vz: Math.sin(ang) * spd,
        life: this.cfg.sparkLifeSec * rng.range(0.55, 1.15),
        maxLife: this.cfg.sparkLifeSec,
        size: rng.range(0.9, 2.3),
        color: isCyan ? [0.42, 0.95, 1.0] : [1.0, 0.76, 0.32]
      });
    }
  }

  _spawnDust(wx, wy, wz, count, rng) {
    for (let i = 0; i < count; i++) {
      if (this.dustPuffs.length >= this.cfg.maxDustPuffs) {
        this.dustPuffs.shift();
      }
      const ang = rng.range(0, Math.PI * 2);
      const spd = rng.range(4.0, 18.0);
      this.dustPuffs.push({
        x: wx + rng.range(-6.0, 6.0),
        y: wy + rng.range(0.0, 5.0),
        z: wz + rng.range(-6.0, 6.0),
        vx: Math.cos(ang) * spd,
        vy: this.cfg.dustRiseSpeed * rng.range(0.55, 1.25),
        vz: Math.sin(ang) * spd,
        size: rng.range(4.5, 9.5),
        growRate: rng.range(5.0, 10.5),
        life: this.cfg.dustLifeSec * rng.range(0.7, 1.15),
        maxLife: this.cfg.dustLifeSec
      });
    }
  }

  step(dt, worldKernel, emitAudio) {
    // 1. Update regenerating hex structures and damage flashes
    for (let i = 0; i < this.hexCells.length; i++) {
      const c = this.hexCells[i];
      if (c.damageFlash > 0) {
        c.damageFlash = Math.max(0, c.damageFlash - dt * 2.4);
      }
      if (c.layers < c.maxLayers) {
        c.regenTimer -= dt;
        if (c.regenTimer <= 0) {
          c.layers = c.maxLayers;
          c.regenTimer = 0;
        }
      }
    }

    // 2. Step 3D triangular wedge shards with real terrain collision bounce
    const grav = this.cfg.shardGravity;
    const drag = Math.pow(this.cfg.shardDrag, dt * 60);
    const rest = this.cfg.shardRestitution;
    const fric = this.cfg.shardFriction;

    for (let i = this.shards.length - 1; i >= 0; i--) {
      const s = this.shards[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.shards.splice(i, 1);
        continue;
      }
      s.vy -= grav * dt;
      s.vx *= drag;
      s.vz *= drag;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.rx += s.vrx * dt;
      s.ry += s.vry * dt;
      s.rz += s.vrz * dt;

      const groundY = Math.max(worldKernel.waterLevel, worldKernel.sampleHeight(s.x, s.z));
      const minY = groundY + s.scaleY * 0.42;
      if (s.y < minY) {
        s.y = minY;
        if (Math.abs(s.vy) > 6.0 && s.bounces < 3) {
          s.vy = -s.vy * rest;
          s.vx *= fric;
          s.vz *= fric;
          s.vrx *= 0.68;
          s.vry *= 0.68;
          s.vrz *= 0.68;
          s.bounces += 1;
          if (s.bounces === 1 && emitAudio && (i % 7 === 0)) {
            emitAudio("hit", 0.35);
          }
        } else {
          s.vy = 0;
          s.vx *= 0.78;
          s.vz *= 0.78;
          s.vrx *= 0.75;
          s.vry *= 0.75;
          s.vrz *= 0.75;
        }
      }
    }

    // 3. Step sparks
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i];
      sp.life -= dt;
      if (sp.life <= 0) {
        this.sparks.splice(i, 1);
        continue;
      }
      sp.vy -= this.cfg.sparkGravity * dt;
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.z += sp.vz * dt;
    }

    // 4. Step volumetric dust puffs
    for (let i = this.dustPuffs.length - 1; i >= 0; i--) {
      const dp = this.dustPuffs[i];
      dp.life -= dt;
      if (dp.life <= 0) {
        this.dustPuffs.splice(i, 1);
        continue;
      }
      dp.x += dp.vx * dt;
      dp.y += dp.vy * dt;
      dp.z += dp.vz * dt;
      dp.vx *= 0.96;
      dp.vz *= 0.96;
      dp.size += dp.growRate * dt;
    }

    // 5. Step beams & expanding shockwaves
    for (let i = this.beams.length - 1; i >= 0; i--) {
      this.beams[i].life -= dt;
      if (this.beams[i].life <= 0) this.beams.splice(i, 1);
    }
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.life -= dt;
      if (sw.life <= 0) {
        this.shockwaves.splice(i, 1);
        continue;
      }
      const prog = 1.0 - sw.life / sw.maxLife;
      sw.radius = lerp(4.0, sw.maxRadius, 1.0 - Math.pow(1.0 - prog, 2.2));
    }
  }
}
