/**
 * StylizedValleyKernel: Domain-agnostic 3D terrain exploration simulation kernel,
 * procedural audio synthesizer, tactical HUD compositor, autonomous explorer AI pilot,
 * and uniform playtest/recording contract (window.__FORGE_GAME__).
 */

import {
  Vec3, Mat4, SeededPRNG, ProceduralNoise2D, GridConfigResolver,
  TWO_PI, clamp, lerp, damp, dampAngle, smoothstep, wrapAngle
} from "./math_primitives.js";
import { ArticulatedQuadrupedRig, buildQuadrupedPartMeshes } from "./quadruped_rig.js";
import { StylizedValleyRenderer, buildValleyPropMeshes } from "./stylized_valley_renderer.js";

export class ValleyAudioSynth {
  constructor(audioCfg) {
    this.cfg = audioCfg;
    this.ctx = null;
    this.events = [];
    this.lastEventTime = -1;
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      this.ctx = new AudioCtx();
    } catch (_) {
      this.ctx = null;
    }
  }

  resetEvents() {
    this.events.length = 0;
    this.lastEventTime = -1;
  }

  getEvents() {
    return this.events.slice();
  }

  trigger(type, intensity = 1.0, elapsedSec = 0) {
    const minGap = this.cfg.minTriggerGapSec ?? 0.03;
    if (elapsedSec - this.lastEventTime < minGap && type === "step") {
      return;
    }
    this.lastEventTime = elapsedSec;
    if (this.events.length < (this.cfg.maxEventLog || 2048)) {
      this.events.push({
        t: Math.round(elapsedSec * 1000) / 1000,
        type,
        intensity: Math.round(intensity * 100) / 100
      });
    }
    if (!this.ctx || this.ctx.state !== "running") return;

    const prof = (this.cfg.profiles && this.cfg.profiles[type]) || {
      freqStart: 440, freqEnd: 660, duration: 0.16, wave: "sine", gain: 0.18, noiseMix: 0
    };
    const now = this.ctx.currentTime;
    const dur = Math.max(0.03, prof.duration);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = prof.wave || "sine";
    osc.frequency.setValueAtTime(prof.freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(24, prof.freqEnd), now + dur);

    const peak = (this.cfg.masterGain || 0.22) * (prof.gain || 0.2) * clamp(intensity, 0.2, 1.8);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }
}

export class ValleyHudOverlay {
  constructor(hudCfg) {
    this.cfg = hudCfg;
    this.callouts = [];
  }

  reset() {
    this.callouts.length = 0;
  }

  pushCallout(text, color = null) {
    this.callouts.push({
      text,
      color: color || this.cfg.accentPrimary,
      age: 0,
      lifetime: this.cfg.calloutLifetime || 1.5
    });
    const maxC = this.cfg.maxCallouts || 4;
    if (this.callouts.length > maxC) this.callouts.shift();
  }

  update(dt) {
    for (let i = this.callouts.length - 1; i >= 0; i--) {
      this.callouts[i].age += dt;
      if (this.callouts[i].age >= this.callouts[i].lifetime) {
        this.callouts.splice(i, 1);
      }
    }
  }

  _roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  draw(ctx, width, height, telemetry, hudState) {
    const c = this.cfg;
    const pad = c.padding ?? 18;
    ctx.save();

    // Top-Left: Title Badge + Mode Pill + Telemetry
    const badgeW = 316;
    const badgeH = 74;
    this._roundRect(ctx, pad, pad, badgeW, badgeH, 10);
    ctx.fillStyle = c.panelBg;
    ctx.fill();
    ctx.strokeStyle = c.panelBorder;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.fillStyle = c.accentPrimary;
    ctx.fillRect(pad + 8, pad + 10, 4, badgeH - 20);

    ctx.font = `700 18px ${c.fontDisplay}`;
    ctx.fillStyle = "#fff6e8";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(telemetry.title, pad + 22, pad + 11);

    const pillText = telemetry.autopilot ? "LIVE AI PILOT" : "MANUAL CONTROL";
    const pillColor = telemetry.autopilot ? c.accentSuccess : c.accentGold;
    const pillX = pad + 22;
    const pillY = pad + 39;
    const pillW = telemetry.autopilot ? 114 : 134;
    this._roundRect(ctx, pillX, pillY, pillW, 22, 11);
    ctx.fillStyle = telemetry.autopilot ? "rgba(105, 240, 174, 0.16)" : "rgba(255, 224, 130, 0.16)";
    ctx.fill();
    ctx.strokeStyle = pillColor;
    ctx.lineWidth = 1;
    ctx.stroke();

    const pulse = 0.55 + 0.45 * Math.sin(telemetry.elapsedSec * 6.0);
    ctx.beginPath();
    ctx.arc(pillX + 12, pillY + 11, 3.6, 0, TWO_PI);
    ctx.fillStyle = pillColor;
    ctx.globalAlpha = pulse;
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.font = `700 10.5px ${c.fontMono}`;
    ctx.fillStyle = pillColor;
    ctx.textBaseline = "middle";
    ctx.fillText(pillText, pillX + 22, pillY + 11.5);

    ctx.font = `600 10.5px ${c.fontMono}`;
    ctx.fillStyle = "rgba(255, 232, 200, 0.86)";
    ctx.fillText(`${Math.round(telemetry.fps)} FPS | ${telemetry.drawCalls} DC`, pillX + pillW + 10, pillY + 11.5);

    // Top-Center: Score + Lanterns + Combo
    const centerW = 296;
    const centerH = 74;
    const centerX = Math.round((width - centerW) * 0.5);
    this._roundRect(ctx, centerX, pad, centerW, centerH, 10);
    ctx.fillStyle = c.panelBg;
    ctx.fill();
    ctx.strokeStyle = c.panelBorder;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.font = `600 10px ${c.fontMono}`;
    ctx.fillStyle = "rgba(255, 214, 152, 0.84)";
    ctx.fillText("SPIRIT SCORE", centerX + centerW * 0.5, pad + 8);

    ctx.font = `800 28px ${c.fontMono}`;
    ctx.fillStyle = "#ffffff";
    ctx.fillText(Math.floor(telemetry.score).toLocaleString("en-US"), centerX + centerW * 0.5, pad + 21);

    ctx.font = `700 11px ${c.fontMono}`;
    ctx.fillStyle = c.accentPrimary;
    ctx.fillText(
      `LANTERNS ${hudState.lanternsCollected}   |   COMBO x${Math.max(1, telemetry.combo)}`,
      centerX + centerW * 0.5,
      pad + 53
    );

    // Top-Right: Gait & Speed Card
    const rightW = 204;
    const rightH = 74;
    const rightX = width - pad - rightW;
    this._roundRect(ctx, rightX, pad, rightW, rightH, 10);
    ctx.fillStyle = c.panelBg;
    ctx.fill();
    ctx.strokeStyle = c.panelBorder;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.textAlign = "right";
    ctx.font = `600 10px ${c.fontMono}`;
    ctx.fillStyle = "rgba(255, 214, 152, 0.82)";
    ctx.fillText("LOCOMOTION", rightX + rightW - 16, pad + 10);

    ctx.font = `800 22px ${c.fontMono}`;
    ctx.fillStyle = hudState.dashing ? c.accentGold : c.accentSecondary;
    ctx.fillText(hudState.gaitLabel, rightX + rightW - 16, pad + 26);

    ctx.font = `600 11px ${c.fontMono}`;
    ctx.fillStyle = "rgba(255, 236, 214, 0.82)";
    ctx.fillText(`${Math.round(hudState.speedKmh)} KM/H`, rightX + rightW - 16, pad + 53);

    // Bottom-Left: Spirit Energy Bar + Controls Hint
    const controlsText = "WASD Move | SPACE Leap | SHIFT Spirit-Dash | P AI Pilot | R Reset";
    ctx.font = `600 9.5px ${c.fontMono}`;
    const hintW = Math.ceil(ctx.measureText(controlsText).width);
    const barBoxW = Math.max(300, hintW + 32);
    const barBoxH = 82;
    const barBoxY = height - pad - barBoxH;
    this._roundRect(ctx, pad, barBoxY, barBoxW, barBoxH, 10);
    ctx.fillStyle = c.panelBg;
    ctx.fill();
    ctx.strokeStyle = c.panelBorder;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    const bx = pad + 16;
    const bw = barBoxW - 32;
    const bh = c.barHeight ?? 11;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.font = `700 10px ${c.fontMono}`;
    ctx.fillStyle = "#ffe5b8";
    ctx.fillText(`SPIRIT DASH ENERGY  ${Math.round(hudState.energyRatio * 100)}%`, bx, barBoxY + 12);

    this._roundRect(ctx, bx, barBoxY + 28, bw, bh, 5);
    ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
    ctx.fill();
    const fillW = Math.max(4, bw * clamp(hudState.energyRatio, 0, 1));
    this._roundRect(ctx, bx, barBoxY + 28, fillW, bh, 5);
    const grad = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    grad.addColorStop(0, "#ff7340");
    grad.addColorStop(0.55, "#ffb84d");
    grad.addColorStop(1, "#fff0a6");
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.font = `600 9.5px ${c.fontMono}`;
    ctx.fillStyle = "rgba(255, 232, 200, 0.78)";
    ctx.fillText(controlsText, bx, barBoxY + 54);

    // Bottom-Right: Mini Valley Compass Radar (Fox + River + Bridges + Spirit Lanterns)
    const radarR = 54;
    const rx = width - pad - radarR - 8;
    const ry = height - pad - radarR - 8;
    ctx.beginPath();
    ctx.arc(rx, ry, radarR + 4, 0, TWO_PI);
    ctx.fillStyle = c.panelBg;
    ctx.fill();
    ctx.strokeStyle = c.panelBorder;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.save();
    ctx.beginPath();
    ctx.arc(rx, ry, radarR, 0, TWO_PI);
    ctx.clip();

    const range = 72;
    const cosY = Math.cos(hudState.foxYaw);
    const sinY = Math.sin(hudState.foxYaw);
    const toRadar = (wx, wz) => {
      const dx = wx - hudState.foxX;
      const dz = wz - hudState.foxZ;
      // Rotate into fox-heading-up space (+forward is up on radar)
      const localRight = dx * cosY - dz * sinY;
      const localFwd = dx * sinY + dz * cosY;
      return [
        rx - (localRight / range) * radarR,
        ry - (localFwd / range) * radarR
      ];
    };

    // Draw river ribbon on radar
    ctx.beginPath();
    for (let s = -10; s <= 10; s++) {
      const wz = hudState.foxZ + s * 7.5;
      const wx = hudState.getRiverCenterX(wz);
      const [px, py] = toRadar(wx, wz);
      if (s === -10) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = "rgba(74, 210, 224, 0.55)";
    ctx.lineWidth = 6;
    ctx.stroke();

    // Draw bridges
    for (const b of hudState.bridges) {
      const [px, py] = toRadar(b.x, b.z);
      ctx.fillStyle = "#e0a96d";
      ctx.fillRect(px - 4, py - 2.5, 8, 5);
    }

    // Draw glowing spirit lanterns
    for (const l of hudState.lanterns) {
      if (l.collected) continue;
      const [px, py] = toRadar(l.x, l.z);
      ctx.beginPath();
      ctx.arc(px, py, 3.0, 0, TWO_PI);
      ctx.fillStyle = "#ffdf6b";
      ctx.fill();
    }

    // Fox center arrow
    ctx.beginPath();
    ctx.moveTo(rx, ry - 6);
    ctx.lineTo(rx - 4.5, ry + 5);
    ctx.lineTo(rx, ry + 2.5);
    ctx.lineTo(rx + 4.5, ry + 5);
    ctx.closePath();
    ctx.fillStyle = "#ff7340";
    ctx.fill();
    ctx.restore();

    // Floating event callouts
    for (let i = 0; i < this.callouts.length; i++) {
      const co = this.callouts[i];
      const t = co.age / co.lifetime;
      const alpha = t < 0.15 ? t / 0.15 : 1 - smoothstep(0.55, 1.0, t);
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `800 16px ${c.fontMono}`;
      ctx.fillStyle = co.color;
      ctx.fillText(co.text, width * 0.5, 114 + i * 24 - t * 14);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }
}

export class StylizedValleyKernel {
  constructor(options) {
    this.gameId = options.gameId;
    this.title = options.title;
    this.cartridge = options.cartridge;
    this.gridJson = options.gridJson;

    const resolvedCell = GridConfigResolver.resolveCell(
      options.gridJson,
      options.cartridge.engine_grid_cell,
      options.cartridge.engine_overrides
    );
    this.displayCfg = resolvedCell.display;
    this.timingCfg = resolvedCell.timing;
    this.audioCfg = resolvedCell.audio;
    this.cfg = resolvedCell.valleyEngine;

    this.stageCanvas = options.stageCanvas;
    this.glCanvas = options.glCanvas;
    this.overlayElement = options.overlayElement;

    this.stageCanvas.width = this.displayCfg.canvasWidth;
    this.stageCanvas.height = this.displayCfg.canvasHeight;
    this.glCanvas.width = this.displayCfg.canvasWidth;
    this.glCanvas.height = this.displayCfg.canvasHeight;
    this.stageCtx = this.stageCanvas.getContext("2d");

    const params = new URLSearchParams(window.location.search);
    const seedParam = Number(params.get("seed"));
    this.seed = Number.isFinite(seedParam) && params.has("seed")
      ? seedParam
      : (options.cartridge.default_seed ?? this.timingCfg.defaultSeed);
    const autoParam = params.get("autopilot") === "1" || params.get("autopilot") === "true";

    this.autopilot = autoParam;
    this.started = autoParam;
    this.status = this.started ? "running" : "menu";

    this.rng = new SeededPRNG(this.seed);
    this.noise = new ProceduralNoise2D(this.seed);
    this.audio = new ValleyAudioSynth(this.audioCfg);
    this.hud = new ValleyHudOverlay(this.cfg.hud);
    this.renderer = new StylizedValleyRenderer(this.glCanvas, this.cfg.atmosphere);

    // Register sculpted quadruped & stylized valley prop meshes
    const foxParts = buildQuadrupedPartMeshes(this.cartridge.protagonistPalette);
    for (const [name, data] of Object.entries(foxParts)) {
      this.renderer.registerMesh(`fox_${name}`, data, { windWeight: 0.0, texMix: 0.0 });
    }
    const propMeshes = buildValleyPropMeshes();
    this.renderer.registerMesh("pineTree", propMeshes.pineTree, { windWeight: 0.95, texMix: 0.08 });
    this.renderer.registerMesh("birchTree", propMeshes.birchTree, { windWeight: 1.15, texMix: 0.05 });
    this.renderer.registerMesh("boulder", propMeshes.boulder, { windWeight: 0.0, texMix: 0.62 });
    this.renderer.registerMesh("cottage", propMeshes.cottage, { windWeight: 0.0, texMix: 0.24 });
    this.renderer.registerMesh("bridge", propMeshes.bridge, { windWeight: 0.0, texMix: 0.22 });
    this.renderer.registerMesh("lantern", propMeshes.lantern, { windWeight: 0.0, texMix: 0.0 });
    this.renderer.registerMesh("grassTuft", propMeshes.grassTuft, { windWeight: 1.55, texMix: 0.0 });
    this.renderer.registerMesh("orb", propMeshes.orb, { windWeight: 0.0, texMix: 0.0 });

    this.rig = new ArticulatedQuadrupedRig(this.cfg.quadrupedRig);

    this.input = {
      forward: false, back: false, left: false, right: false,
      jumpPressed: false, dashPressed: false
    };

    this.camera = {
      eye: Vec3.create(0, 8, -14),
      target: Vec3.create(0, 3, 6),
      up: Vec3.create(0, 1, 0),
      fovDeg: this.cfg.camera.fovDeg,
      near: this.cfg.camera.near,
      far: this.cfg.camera.far,
      trauma: 0
    };

    this.frame = 0;
    this.elapsedSec = 0;
    this.fps = this.timingCfg.defaultFps;
    this._accumulator = 0;
    this._lastRafMs = 0;
    this._scratchMat = Mat4.create();

    this._bindInputs();
    this._bindOverlay();
    this._syncOverlayVisibility();
    this.reset(this.seed);
    this._registerGlobalContract();
    this._startLoop();
  }

  getRiverCenterX(z) {
    const t = this.cfg.terrain;
    return Math.sin(z * t.riverMeanderFreq + 0.35) * t.riverMeanderAmp
      + Math.cos(z * t.riverMeanderFreq * 0.45) * (t.riverMeanderAmp * 0.28);
  }

  getRiverTangentYaw(z) {
    const dz = 1.0;
    const dx = this.getRiverCenterX(z + dz) - this.getRiverCenterX(z - dz);
    return Math.atan2(dx, 2 * dz);
  }

  sampleTerrainHeight(x, z) {
    const t = this.cfg.terrain;
    const nBase = this.noise.fbm(x * t.baseNoiseFreq + 7.3, z * t.baseNoiseFreq - 4.1, 4);
    const nRidge = this.noise.ridged(x * t.ridgeNoiseFreq - 2.2, z * t.ridgeNoiseFreq + 5.7, 3);
    const nDetail = this.noise.fbm(x * t.detailNoiseFreq, z * t.detailNoiseFreq, 2) - 0.5;

    const riverX = this.getRiverCenterX(z);
    const distToRiver = Math.abs(x - riverX);

    // Gentle valley floor sloping upward into autumn hills away from the meandering river
    const valleySlope = smoothstep(t.riverHalfWidth, 88.0, distToRiver);
    let h = 2.0 + nBase * t.hillAmplitude * (0.28 + 0.85 * valleySlope)
      + nRidge * t.ridgeAmplitude * valleySlope * valleySlope
      + nDetail * t.detailAmplitude;

    // Carve smooth river channel & gentle banks
    const channelMask = 1.0 - smoothstep(t.riverHalfWidth * 0.55, t.riverHalfWidth + t.bankBlendWidth, distToRiver);
    const bedDepth = (1.0 - smoothstep(0.0, t.riverHalfWidth, distToRiver)) * t.riverBedDepth;
    h = lerp(h, t.waterLevelY + 0.45, channelMask * 0.85) - bedDepth;

    // Gently flatten cottage pads if generated
    if (this.cottages) {
      for (const cot of this.cottages) {
        const d = Math.hypot(x - cot.x, z - cot.z);
        if (d < 12.0) {
          const fl = 1.0 - smoothstep(5.0, 12.0, d);
          h = lerp(h, cot.y, fl * 0.85);
        }
      }
    }

    return h;
  }

  sampleGroundAndBridgeHeight(x, z) {
    let groundY = this.sampleTerrainHeight(x, z);
    let onBridge = false;
    let bridgeIndex = -1;

    if (this.bridges) {
      for (let i = 0; i < this.bridges.length; i++) {
        const b = this.bridges[i];
        const dx = x - b.x;
        const dz = z - b.z;
        const cosA = Math.cos(-b.yaw);
        const sinA = Math.sin(-b.yaw);
        const lx = dx * cosA - dz * sinA;
        const lz = dx * sinA + dz * cosA;
        if (Math.abs(lx) <= 9.6 && Math.abs(lz) <= 2.55) {
          const u = clamp((lx + 9.4) / 18.8, 0, 1);
          const deckY = b.y + Math.sin(u * Math.PI) * 2.45 + 0.22;
          if (deckY > groundY - 0.4) {
            groundY = deckY;
            onBridge = true;
            bridgeIndex = i;
          }
        }
      }
    }
    return { y: groundY, onBridge, bridgeIndex };
  }

  _buildTerrainAndWaterMeshes() {
    const t = this.cfg.terrain;
    const N = Math.round(t.gridSubdivisions);
    const span = t.worldHalfSpan;
    const step = (span * 2) / N;
    const vertsPerRow = N + 1;
    const vertCount = vertsPerRow * vertsPerRow;

    const positions = new Float32Array(vertCount * 3);
    const normals = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const colors = new Float32Array(vertCount * 4);

    // Precompute height grid for crisp analytical normals
    const heights = new Float32Array(vertCount);
    for (let iz = 0; iz <= N; iz++) {
      const z = -span + iz * step;
      for (let ix = 0; ix <= N; ix++) {
        const x = -span + ix * step;
        heights[iz * vertsPerRow + ix] = this.sampleTerrainHeight(x, z);
      }
    }

    const pal = this.cartridge.valleyPalette;
    for (let iz = 0; iz <= N; iz++) {
      const z = -span + iz * step;
      const riverX = this.getRiverCenterX(z);
      for (let ix = 0; ix <= N; ix++) {
        const x = -span + ix * step;
        const idx = iz * vertsPerRow + ix;
        const y = heights[idx];

        positions[idx * 3] = x;
        positions[idx * 3 + 1] = y;
        positions[idx * 3 + 2] = z;

        const hL = heights[iz * vertsPerRow + Math.max(0, ix - 1)];
        const hR = heights[iz * vertsPerRow + Math.min(N, ix + 1)];
        const hD = heights[Math.max(0, iz - 1) * vertsPerRow + ix];
        const hU = heights[Math.min(N, iz + 1) * vertsPerRow + ix];
        let nx = hL - hR;
        let ny = 2.0 * step;
        let nz = hD - hU;
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl; ny /= nl; nz /= nl;
        normals[idx * 3] = nx;
        normals[idx * 3 + 1] = ny;
        normals[idx * 3 + 2] = nz;

        uvs[idx * 2] = x * t.textureTileScale;
        uvs[idx * 2 + 1] = z * t.textureTileScale;

        // Stylized biome elevation + slope + river-bank vertex color blending
        const distRiver = Math.abs(x - riverX);
        const patch = this.noise.fbm(x * 0.045 + 3.1, z * 0.045 - 1.7, 3);
        let r = lerp(pal.meadowEmerald[0], pal.meadowGold[0], smoothstep(0.32, 0.72, patch));
        let g = lerp(pal.meadowEmerald[1], pal.meadowGold[1], smoothstep(0.32, 0.72, patch));
        let b = lerp(pal.meadowEmerald[2], pal.meadowGold[2], smoothstep(0.32, 0.72, patch));

        // Autumn golden-rust ridges on elevated hills
        const ridgeBlend = smoothstep(5.5, 13.0, y);
        r = lerp(r, pal.autumnRidge[0], ridgeBlend * 0.88);
        g = lerp(g, pal.autumnRidge[1], ridgeBlend * 0.88);
        b = lerp(b, pal.autumnRidge[2], ridgeBlend * 0.88);

        // Warm sunlit footpath curving near riverbank
        const pathDist = Math.abs(distRiver - (t.riverHalfWidth + 6.5));
        const pathMask = (1.0 - smoothstep(0.0, t.pathWidth, pathDist)) * smoothstep(t.waterLevelY + 0.5, t.waterLevelY + 1.8, y);
        r = lerp(r, pal.sunlitPath[0], pathMask * 0.62);
        g = lerp(g, pal.sunlitPath[1], pathMask * 0.62);
        b = lerp(b, pal.sunlitPath[2], pathMask * 0.62);

        // Sandy riverbanks & submerged pebble bed
        const bankMask = 1.0 - smoothstep(t.riverHalfWidth * 0.65, t.riverHalfWidth + 4.2, distRiver);
        r = lerp(r, pal.riverBank[0], bankMask * 0.85);
        g = lerp(g, pal.riverBank[1], bankMask * 0.85);
        b = lerp(b, pal.riverBank[2], bankMask * 0.85);

        if (y < t.waterLevelY) {
          const sub = smoothstep(t.waterLevelY, t.waterLevelY - 2.2, y);
          r = lerp(r, pal.riverBed[0], sub * 0.85);
          g = lerp(g, pal.riverBed[1], sub * 0.85);
          b = lerp(b, pal.riverBed[2], sub * 0.85);
        }

        colors[idx * 4] = r;
        colors[idx * 4 + 1] = g;
        colors[idx * 4 + 2] = b;
        colors[idx * 4 + 3] = 1.0;
      }
    }

    const indices = new Uint32Array(N * N * 6);
    let ptr = 0;
    for (let iz = 0; iz < N; iz++) {
      for (let ix = 0; ix < N; ix++) {
        const a = iz * vertsPerRow + ix;
        const b = a + 1;
        const c = a + vertsPerRow;
        const d = c + 1;
        indices[ptr++] = a; indices[ptr++] = c; indices[ptr++] = b;
        indices[ptr++] = b; indices[ptr++] = c; indices[ptr++] = d;
      }
    }
    this.renderer.uploadTerrainMesh({ positions, normals, uvs, colors, indices });

    // Shimmering River Water Strip following meander curve
    const wSegsZ = 160;
    const wSegsX = 10;
    const wVerts = (wSegsZ + 1) * (wSegsX + 1);
    const wPos = new Float32Array(wVerts * 3);
    const wUv = new Float32Array(wVerts * 2);
    const wBank = new Float32Array(wVerts);
    const wHalf = t.riverHalfWidth + 3.2;

    for (let iz = 0; iz <= wSegsZ; iz++) {
      const tz = iz / wSegsZ;
      const z = lerp(-span, span, tz);
      const cx = this.getRiverCenterX(z);
      for (let ix = 0; ix <= wSegsX; ix++) {
        const tx = ix / wSegsX;
        const edge = Math.abs(tx * 2 - 1);
        const x = cx + (tx * 2 - 1) * wHalf;
        const idx = iz * (wSegsX + 1) + ix;
        wPos[idx * 3] = x;
        wPos[idx * 3 + 1] = t.waterLevelY;
        wPos[idx * 3 + 2] = z;
        wUv[idx * 2] = tx;
        wUv[idx * 2 + 1] = tz * 28.0;
        wBank[idx] = edge;
      }
    }
    const wIdx = new Uint32Array(wSegsZ * wSegsX * 6);
    let wp = 0;
    for (let iz = 0; iz < wSegsZ; iz++) {
      for (let ix = 0; ix < wSegsX; ix++) {
        const a = iz * (wSegsX + 1) + ix;
        const b = a + 1;
        const c = a + (wSegsX + 1);
        const d = c + 1;
        wIdx[wp++] = a; wIdx[wp++] = c; wIdx[wp++] = b;
        wIdx[wp++] = b; wIdx[wp++] = c; wIdx[wp++] = d;
      }
    }
    this.renderer.uploadWaterMesh({ positions: wPos, uvs: wUv, bankFactors: wBank, indices: wIdx });
  }

  _populateWorld() {
    const pCfg = this.cfg.props;
    const tCfg = this.cfg.terrain;

    // 1. Place Wooden Arch Bridges spanning the winding river
    this.bridges = [];
    const bridgeZs = [26, 74, -34, -88];
    for (let i = 0; i < Math.min(pCfg.bridgeCount, bridgeZs.length); i++) {
      const bz = bridgeZs[i];
      const bx = this.getRiverCenterX(bz);
      const yaw = -this.getRiverTangentYaw(bz);
      const by = tCfg.waterLevelY + 0.52;
      this.bridges.push({ x: bx, y: by, z: bz, yaw, crossedCooldown: 0 });
    }

    // 2. Place Cozy Riverside Timber Cottages on scenic banks
    this.cottages = [];
    const cottageSpecs = [
      { z: 36, side: 1, dist: 16.5 },
      { z: 62, side: -1, dist: 17.5 },
      { z: 108, side: 1, dist: 18.0 },
      { z: -18, side: -1, dist: 17.0 },
      { z: -56, side: 1, dist: 18.5 },
      { z: -102, side: -1, dist: 17.5 }
    ];
    for (let i = 0; i < Math.min(pCfg.cottageCount, cottageSpecs.length); i++) {
      const sp = cottageSpecs[i];
      const cx = this.getRiverCenterX(sp.z) + sp.side * sp.dist;
      const cz = sp.z;
      const cy = Math.max(tCfg.waterLevelY + 1.4, this.sampleTerrainHeight(cx, cz));
      const faceYaw = sp.side > 0 ? -Math.PI * 0.55 : Math.PI * 0.55;
      this.cottages.push({ x: cx, y: cy, z: cz, yaw: faceYaw, radius: 4.8 });
    }

    // Rebuild terrain & water AFTER cottage pad coordinates exist so cottages sit flush!
    this._buildTerrainAndWaterMeshes();

    // Helper checking safe distance from river, bridges, cottages, and fox spawn corridor
    const isNearStructure = (x, z, minClear = 6.5) => {
      for (const b of this.bridges) {
        if (Math.hypot(x - b.x, z - b.z) < minClear + 7.5) return true;
      }
      for (const c of this.cottages) {
        if (Math.hypot(x - c.x, z - c.z) < minClear + 5.0) return true;
      }
      return false;
    };

    // 3. Stylized Pine Trees & Golden-Birch Trees
    this.trees = [];
    const spawnTree = (type) => {
      for (let tries = 0; tries < 24; tries++) {
        const x = this.rng.range(-155, 155);
        const z = this.rng.range(-155, 155);
        const distRiver = Math.abs(x - this.getRiverCenterX(z));
        if (distRiver < tCfg.riverHalfWidth + 6.0) continue;
        if (Math.hypot(x - (this.getRiverCenterX(0) - 10), z) < 11.0) continue;
        if (isNearStructure(x, z, 5.5)) continue;
        const y = this.sampleTerrainHeight(x, z);
        if (y < tCfg.waterLevelY + 0.8) continue;
        const scale = type === "pineTree" ? this.rng.range(0.95, 1.95) : this.rng.range(0.88, 1.55);
        const yaw = this.rng.range(0, TWO_PI);
        const tint = type === "birchTree"
          ? [this.rng.range(0.94, 1.08), this.rng.range(0.88, 1.06), this.rng.range(0.82, 1.0)]
          : [this.rng.range(0.86, 1.06), this.rng.range(0.92, 1.08), this.rng.range(0.86, 1.04)];
        this.trees.push({ type, x, y: y - 0.25, z, yaw, scale, tint });
        return;
      }
    };
    for (let i = 0; i < pCfg.pineTreeCount; i++) spawnTree("pineTree");
    for (let i = 0; i < pCfg.birchTreeCount; i++) spawnTree("birchTree");

    // 4. Mossy Boulders (some near meadow paths for fun leaping!)
    this.boulders = [];
    // Intentional scenic leap boulders along the opening meadow run
    const leapBoulderZs = [13, 44, 88];
    for (const bz of leapBoulderZs) {
      const bx = this.getRiverCenterX(bz) + (bz === 44 ? 10.5 : -10.0);
      const by = this.sampleTerrainHeight(bx, bz);
      this.boulders.push({ x: bx, y: by - 0.15, z: bz, yaw: this.rng.range(0, TWO_PI), scale: 1.05, radius: 1.25, leaped: false });
    }
    for (let i = 0; i < pCfg.boulderCount; i++) {
      const x = this.rng.range(-145, 145);
      const z = this.rng.range(-145, 145);
      if (isNearStructure(x, z, 4.5)) continue;
      const y = this.sampleTerrainHeight(x, z);
      const scale = this.rng.range(0.65, 1.85);
      this.boulders.push({ x, y: y - 0.2, z, yaw: this.rng.range(0, TWO_PI), scale, radius: scale * 1.15, leaped: false });
    }

    // 5. Meadow Grass & Wildflower Tufts
    this.grassTufts = [];
    for (let i = 0; i < pCfg.grassTuftCount; i++) {
      const x = this.rng.range(-125, 125);
      const z = this.rng.range(-125, 125);
      const distRiver = Math.abs(x - this.getRiverCenterX(z));
      if (distRiver < tCfg.riverHalfWidth + 1.5) continue;
      const y = this.sampleTerrainHeight(x, z);
      if (y < tCfg.waterLevelY + 0.5) continue;
      this.grassTufts.push({
        x, y: y - 0.06, z,
        yaw: this.rng.range(0, TWO_PI),
        scale: this.rng.range(0.75, 1.45)
      });
    }

    // 6. Floating Golden Spirit Lanterns arranged along a magical scenic valley loop
    this.lanterns = [];
    const scenicChain = [
      { z: 7, offset: -9.8 },
      { z: 16, offset: -9.0 },
      { z: 24, offset: -4.2 },
      { z: 26, offset: 0.0, onBridge: true },
      { z: 32, offset: 7.5 },
      { z: 42, offset: 11.2 },
      { z: 54, offset: 10.5 },
      { z: 66, offset: 6.5 },
      { z: 74, offset: 0.0, onBridge: true },
      { z: 82, offset: -8.5 },
      { z: 96, offset: -12.5 },
      { z: 110, offset: -6.0 },
      { z: 118, offset: 11.0 },
      { z: 102, offset: 24.0 },
      { z: 80, offset: 28.0 },
      { z: 52, offset: 24.0 },
      { z: 20, offset: 20.0 },
      { z: -8, offset: 15.0 },
      { z: -34, offset: 0.0, onBridge: true },
      { z: -52, offset: -12.0 },
      { z: -72, offset: -11.0 },
      { z: -88, offset: 0.0, onBridge: true },
      { z: -74, offset: 14.0 },
      { z: -44, offset: 16.0 },
      { z: -14, offset: -14.0 },
      { z: -2, offset: -11.5 }
    ];
    for (let i = 0; i < pCfg.lanternCount; i++) {
      let lx, lz;
      if (i < scenicChain.length) {
        lz = scenicChain[i].z;
        lx = this.getRiverCenterX(lz) + scenicChain[i].offset;
      } else {
        lz = this.rng.range(-100, 115);
        const side = this.rng.next() < 0.5 ? -1 : 1;
        lx = this.getRiverCenterX(lz) + side * this.rng.range(10, 44);
      }
      const surf = this.sampleGroundAndBridgeHeight(lx, lz);
      this.lanterns.push({
        id: i,
        x: lx,
        baseY: Math.max(tCfg.waterLevelY + 1.2, surf.y) + pCfg.lanternHoverHeight,
        z: lz,
        phase: this.rng.range(0, TWO_PI),
        collected: false,
        respawnTimer: 0
      });
    }

    // 7. Drifting Fireflies over meadows and river
    this.fireflies = [];
    for (let i = 0; i < pCfg.fireflyCount; i++) {
      const fz = this.rng.range(-105, 120);
      const fx = this.getRiverCenterX(fz) + this.rng.range(-48, 48);
      const fy = Math.max(tCfg.waterLevelY + 0.8, this.sampleTerrainHeight(fx, fz)) + this.rng.range(0.7, 5.4);
      this.fireflies.push({
        baseX: fx, baseY: fy, baseZ: fz,
        phase: this.rng.range(0, TWO_PI),
        speed: this.rng.range(0.65, 1.6),
        radius: this.rng.range(1.2, 3.6)
      });
    }

    // 8. Particle pool (golden spirit bursts, dash motes, cottage chimney smoke)
    this.particles = [];
  }

  reset(newSeed) {
    if (newSeed !== undefined && Number.isFinite(Number(newSeed))) {
      this.seed = Number(newSeed);
    }
    this.rng.setSeed(this.seed);
    this.noise = new ProceduralNoise2D(this.seed);
    this.audio.resetEvents();
    this.hud.reset();

    this.frame = 0;
    this.elapsedSec = 0;
    this._accumulator = 0;
    this.camera.trauma = 0;

    this._populateWorld();

    // Start the Fox on the scenic sunlit meadow overlooking the river, bridge, cottage, and golden sunset!
    const startZ = -4.0;
    const startX = this.getRiverCenterX(startZ) - 10.2;
    const startSurf = this.sampleGroundAndBridgeHeight(startX, startZ);

    this.fox = {
      x: startX,
      y: startSurf.y,
      z: startZ,
      vx: 0,
      vy: 0,
      vz: this.cfg.quadrupedRig.trotSpeed * 0.65,
      yaw: 0.14,
      horizontalSpeed: this.cfg.quadrupedRig.trotSpeed * 0.65,
      grounded: true,
      airJumpsLeft: 1,
      dashing: false,
      dashTimer: 0,
      dashCooldown: 0,
      energy: this.cfg.quadrupedRig.energyMax,
      stepTimer: 0,
      groundPitch: 0,
      gaitLabel: "GALLOP",
      activeWaypointIdx: 0
    };

    this.rig.reset(this.fox.yaw);

    this.score = 0;
    this.combo = 1;
    this.comboTimer = 0;
    this.lanternsCollected = 0;
    this.bridgesCrossed = 0;

    // Position camera behind fox framing sunset horizon, valley, river, and fox silhouette
    const cam = this.cfg.camera;
    Vec3.set(
      this.camera.eye,
      this.fox.x - Math.sin(this.fox.yaw) * cam.followDist,
      this.fox.y + cam.followHeight,
      this.fox.z - Math.cos(this.fox.yaw) * cam.followDist
    );
    Vec3.set(
      this.camera.target,
      this.fox.x + Math.sin(this.fox.yaw) * cam.lookAheadDist,
      this.fox.y + cam.lookHeightOffset,
      this.fox.z + Math.cos(this.fox.yaw) * cam.lookAheadDist
    );
    this.camera.fovDeg = cam.fovDeg;

    if (this.started) {
      this.status = "running";
    }
  }

  _spawnBurst(x, y, z, count, tint, speedMin = 4, speedMax = 11) {
    const maxP = this.cfg.props.maxParticles;
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= maxP) this.particles.shift();
      const th = this.rng.range(0, TWO_PI);
      const ph = this.rng.range(-0.35, 1.15);
      const sp = this.rng.range(speedMin, speedMax);
      this.particles.push({
        x, y, z,
        vx: Math.cos(th) * Math.cos(ph) * sp,
        vy: Math.sin(ph) * sp + 2.2,
        vz: Math.sin(th) * Math.cos(ph) * sp,
        life: 0,
        maxLife: this.rng.range(0.45, 0.95),
        scale: this.rng.range(0.14, 0.34),
        tint: tint.slice(),
        emissive: 2.2,
        gravity: 9.5
      });
    }
  }

  _spawnSmokePuff(x, y, z) {
    const maxP = this.cfg.props.maxParticles;
    if (this.particles.length >= maxP) return;
    this.particles.push({
      x: x + this.rng.range(-0.18, 0.18),
      y,
      z: z + this.rng.range(-0.18, 0.18),
      vx: this.rng.range(0.35, 0.9),
      vy: this.rng.range(1.1, 1.8),
      vz: this.rng.range(-0.3, 0.3),
      life: 0,
      maxLife: this.rng.range(1.6, 2.6),
      scale: this.rng.range(0.28, 0.56),
      tint: [0.95, 0.88, 0.80],
      emissive: 0.15,
      gravity: -0.3
    });
  }

  _bindInputs() {
    window.addEventListener("keydown", (e) => {
      const code = e.code;
      if (code === "KeyW" || code === "ArrowUp") this.input.forward = true;
      if (code === "KeyS" || code === "ArrowDown") this.input.back = true;
      if (code === "KeyA" || code === "ArrowLeft") this.input.left = true;
      if (code === "KeyD" || code === "ArrowRight") this.input.right = true;
      if (code === "Space") {
        e.preventDefault();
        this.input.jumpPressed = true;
        this.audio.unlock();
      }
      if (code === "ShiftLeft" || code === "ShiftRight") {
        this.input.dashPressed = true;
        this.audio.unlock();
      }
      if (code === "KeyP") {
        this.setAutopilot(!this.autopilot);
      }
      if (code === "KeyR") {
        this.reset(this.seed);
      }
    });
    window.addEventListener("keyup", (e) => {
      const code = e.code;
      if (code === "KeyW" || code === "ArrowUp") this.input.forward = false;
      if (code === "KeyS" || code === "ArrowDown") this.input.back = false;
      if (code === "KeyA" || code === "ArrowLeft") this.input.left = false;
      if (code === "KeyD" || code === "ArrowRight") this.input.right = false;
    });
  }

  _bindOverlay() {
    if (!this.overlayElement) return;
    const btnManual = this.overlayElement.querySelector("[data-action='manual']");
    const btnAuto = this.overlayElement.querySelector("[data-action='autopilot']");
    if (btnManual) {
      btnManual.addEventListener("click", () => {
        this.audio.unlock();
        this.startPlay(false);
      });
    }
    if (btnAuto) {
      btnAuto.addEventListener("click", () => {
        this.audio.unlock();
        this.startPlay(true);
      });
    }
  }

  _syncOverlayVisibility() {
    if (!this.overlayElement) return;
    this.overlayElement.style.display = this.started ? "none" : "flex";
  }

  startPlay(autopilotEnabled) {
    this.autopilot = Boolean(autopilotEnabled);
    this.started = true;
    this.status = "running";
    this._syncOverlayVisibility();
  }

  setAutopilot(enabled) {
    this.autopilot = Boolean(enabled);
    if (this.autopilot && !this.started) {
      this.started = true;
      this.status = "running";
      this._syncOverlayVisibility();
    }
    this.hud.pushCallout(
      this.autopilot ? "FOX EXPLORER AI ENGAGED" : "MANUAL EXPLORATION",
      this.autopilot ? this.cfg.hud.accentSuccess : this.cfg.hud.accentGold
    );
  }

  _computeAutopilotControls() {
    const ai = this.cfg.autopilot;
    const f = this.fox;

    // Follow scenic uncollected lanterns prioritizing forward scenic order, then nearest
    let targetLantern = null;
    let bestScore = Infinity;
    for (const l of this.lanterns) {
      if (l.collected) continue;
      const dx = l.x - f.x;
      const dz = l.z - f.z;
      const dist = Math.hypot(dx, dz);
      const angTo = Math.atan2(dx, dz);
      const angDiff = Math.abs(wrapAngle(angTo - f.yaw));
      const orderBias = l.id < 12 ? -18.0 : 0.0;
      const heuristic = dist + angDiff * 14.0 + orderBias;
      if (heuristic < bestScore) {
        bestScore = heuristic;
        targetLantern = l;
      }
    }

    let desiredX = f.x + Math.sin(f.yaw) * 20;
    let desiredZ = f.z + Math.cos(f.yaw) * 20;
    if (targetLantern) {
      desiredX = targetLantern.x;
      desiredZ = targetLantern.z;
    }

    // Soft steering avoidance around cottages
    let steerX = desiredX - f.x;
    let steerZ = desiredZ - f.z;
    const steerLen = Math.hypot(steerX, steerZ) || 1;
    steerX /= steerLen;
    steerZ /= steerLen;

    for (const cot of this.cottages) {
      const dx = f.x - cot.x;
      const dz = f.z - cot.z;
      const d = Math.hypot(dx, dz);
      if (d < 8.5 && d > 0.01) {
        const push = (8.5 - d) / 8.5;
        steerX += (dx / d) * push * 2.2;
        steerZ += (dz / d) * push * 2.2;
      }
    }

    // Check boulders directly ahead -> trigger joyful stylized leap!
    let wantJump = false;
    const fwdX = Math.sin(f.yaw);
    const fwdZ = Math.cos(f.yaw);
    for (const b of this.boulders) {
      const dx = b.x - f.x;
      const dz = b.z - f.z;
      const along = dx * fwdX + dz * fwdZ;
      const side = Math.abs(dx * fwdZ - dz * fwdX);
      if (along > 1.2 && along < ai.leapAheadDist && side < b.radius + 1.15) {
        wantJump = true;
        break;
      }
    }

    // Also leap smoothly if approaching deep river water not on a bridge
    const probeX = f.x + fwdX * 3.8;
    const probeZ = f.z + fwdZ * 3.8;
    const probeSurf = this.sampleGroundAndBridgeHeight(probeX, probeZ);
    if (!probeSurf.onBridge && probeSurf.y < this.cfg.terrain.waterLevelY - 0.15) {
      wantJump = true;
    }

    // Trigger Spirit-Dash when well-aligned with an upcoming lantern!
    let wantDash = false;
    if (targetLantern && f.energy >= ai.dashMinEnergy && f.dashCooldown <= 0) {
      const distL = Math.hypot(targetLantern.x - f.x, targetLantern.z - f.z);
      const angL = Math.abs(wrapAngle(Math.atan2(targetLantern.x - f.x, targetLantern.z - f.z) - f.yaw));
      if (distL > 5.5 && distL < ai.dashTriggerDist && angL < 0.34) {
        wantDash = true;
      }
    }

    const desiredYaw = Math.atan2(steerX, steerZ);
    return {
      desiredYaw,
      throttle: ai.targetCruiseFactor,
      wantJump,
      wantDash
    };
  }

  _fixedUpdate(dt) {
    if (!this.started) {
      // Gentle scenic valley flyover preview behind the fox on menu screen
      this.elapsedSec += dt;
      this.rig.update(dt, this.fox);
      return;
    }

    this.frame++;
    this.elapsedSec += dt;
    this.hud.update(dt);

    const rigCfg = this.cfg.quadrupedRig;
    const propCfg = this.cfg.props;
    const camCfg = this.cfg.camera;
    const tCfg = this.cfg.terrain;
    const f = this.fox;

    this.camera.trauma = Math.max(0, this.camera.trauma - camCfg.traumaDecay * dt);
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 1;
    }

    // Controls: Autopilot vs Manual
    let throttle = 0;
    let targetYaw = f.yaw;
    let wantJump = false;
    let wantDash = false;

    if (this.autopilot) {
      const cmd = this._computeAutopilotControls();
      targetYaw = cmd.desiredYaw;
      throttle = cmd.throttle;
      wantJump = cmd.wantJump;
      wantDash = cmd.wantDash;
    } else {
      const moveF = (this.input.forward ? 1 : 0) - (this.input.back ? 1 : 0);
      const turn = (this.input.left ? 1 : 0) - (this.input.right ? 1 : 0);
      targetYaw = f.yaw + turn * rigCfg.turnRate * dt;
      throttle = moveF;
      wantJump = this.input.jumpPressed;
      wantDash = this.input.dashPressed;
    }
    this.input.jumpPressed = false;
    this.input.dashPressed = false;

    // Smooth steering & speed
    if (this.autopilot) {
      f.yaw = dampAngle(f.yaw, targetYaw, this.cfg.autopilot.turnSmoothRate, dt);
    } else {
      f.yaw = wrapAngle(targetYaw);
    }

    // Spirit-Dash activation & energy management
    f.dashCooldown = Math.max(0, f.dashCooldown - dt);
    if (wantDash && f.dashCooldown <= 0 && f.energy >= rigCfg.dashEnergyCost) {
      f.dashing = true;
      f.dashTimer = rigCfg.dashDurationSec;
      f.dashCooldown = rigCfg.dashCooldownSec;
      f.energy = Math.max(0, f.energy - rigCfg.dashEnergyCost);
      this.camera.trauma = clamp(this.camera.trauma + 0.28, 0, 1);
      this.audio.trigger("dash", 1.15, this.elapsedSec);
      this._spawnBurst(f.x, f.y + 1.1, f.z, propCfg.dashBurstParticles, [1.0, 0.78, 0.30], 4, 10);
      this.hud.pushCallout("SPIRIT DASH!", this.cfg.hud.accentGold);
    }

    if (f.dashing) {
      f.dashTimer -= dt;
      if (f.dashTimer <= 0) f.dashing = false;
      // Continuous glowing golden spirit trail particles
      if (this.frame % 2 === 0) {
        this._spawnBurst(f.x, f.y + 0.95, f.z, 2, [1.0, 0.76, 0.28], 1.5, 4.2);
      }
    } else {
      f.energy = Math.min(rigCfg.energyMax, f.energy + rigCfg.energyRegenPerSec * dt);
    }

    // Target horizontal speed
    const targetSpeed = f.dashing
      ? rigCfg.dashSpeed
      : (throttle >= 0 ? throttle * rigCfg.gallopSpeed : throttle * rigCfg.walkSpeed);
    const accel = Math.abs(targetSpeed) > Math.abs(f.horizontalSpeed) ? rigCfg.accelRate : rigCfg.decelRate;
    f.horizontalSpeed = damp(f.horizontalSpeed, targetSpeed, accel * 0.22, dt);

    const fwdX = Math.sin(f.yaw);
    const fwdZ = Math.cos(f.yaw);
    f.vx = fwdX * f.horizontalSpeed;
    f.vz = fwdZ * f.horizontalSpeed;

    // Leap & Spirit Double-Jump
    if (wantJump && (f.grounded || f.airJumpsLeft > 0)) {
      if (f.grounded) {
        f.vy = rigCfg.jumpImpulse;
        f.grounded = false;
        this.audio.trigger("leap", 1.0, this.elapsedSec);
      } else {
        f.vy = rigCfg.doubleJumpImpulse;
        f.airJumpsLeft--;
        this.audio.trigger("leap", 1.2, this.elapsedSec);
        this._spawnBurst(f.x, f.y + 0.4, f.z, 10, [1.0, 0.88, 0.55], 3, 7);
      }
    }

    // Integrate position
    f.vy -= rigCfg.gravity * dt;
    f.x += f.vx * dt;
    f.z += f.vz * dt;
    f.y += f.vy * dt;

    // Soft valley perimeter turn-in
    const bound = this.cfg.autopilot.boundaryRadius;
    f.x = clamp(f.x, -bound, bound);
    f.z = clamp(f.z, -bound, bound);

    // Cottage solid collision push-out
    for (const cot of this.cottages) {
      const dx = f.x - cot.x;
      const dz = f.z - cot.z;
      const d = Math.hypot(dx, dz);
      const minD = cot.radius + rigCfg.collisionRadius;
      if (d < minD && d > 1e-4) {
        f.x = cot.x + (dx / d) * minD;
        f.z = cot.z + (dz / d) * minD;
      }
    }

    // Boulder leap bonus + gentle lateral deflection if not leaping over
    for (const b of this.boulders) {
      const dx = f.x - b.x;
      const dz = f.z - b.z;
      const d = Math.hypot(dx, dz);
      const minD = b.radius + rigCfg.collisionRadius;
      if (d < minD + 0.6) {
        if (!f.grounded && f.y > b.y + b.scale * 0.75 && !b.leaped) {
          b.leaped = true;
          this.score += propCfg.leapRockScore * this.combo;
          this.combo = Math.min(propCfg.maxCombo, this.combo + 1);
          this.comboTimer = propCfg.comboDecaySec;
          this.audio.trigger("chime", 0.9, this.elapsedSec);
          this._spawnBurst(f.x, f.y + 0.4, f.z, 12, [1.0, 0.86, 0.45], 3, 7);
          this.hud.pushCallout(`ROCK LEAP +${propCfg.leapRockScore * this.combo}`, this.cfg.hud.accentPrimary);
        } else if (d < minD && d > 1e-4 && f.y < b.y + b.scale * 0.9) {
          f.x = b.x + (dx / d) * minD;
          f.z = b.z + (dz / d) * minD;
        }
      }
    }

    // Ground & Wooden Arch Bridge surface landing
    const surf = this.sampleGroundAndBridgeHeight(f.x, f.z);
    if (f.y <= surf.y) {
      const wasAir = !f.grounded;
      f.y = surf.y;
      f.vy = 0;
      f.grounded = true;
      f.airJumpsLeft = 1;
      if (wasAir && f.y < tCfg.waterLevelY + 0.15) {
        this.audio.trigger("splash", 1.0, this.elapsedSec);
        this._spawnBurst(f.x, tCfg.waterLevelY + 0.1, f.z, 12, [0.75, 0.95, 1.0], 3, 7);
      }
    } else if (f.y > surf.y + 0.35) {
      f.grounded = false;
    }

    // Bridge crossing bonus
    for (const b of this.bridges) {
      if (b.crossedCooldown > 0) b.crossedCooldown -= dt;
    }
    if (surf.onBridge && surf.bridgeIndex >= 0) {
      const br = this.bridges[surf.bridgeIndex];
      if (br.crossedCooldown <= 0) {
        br.crossedCooldown = 14.0;
        this.bridgesCrossed++;
        this.score += propCfg.bridgeBonusScore * this.combo;
        this.combo = Math.min(propCfg.maxCombo, this.combo + 1);
        this.comboTimer = propCfg.comboDecaySec;
        this.audio.trigger("chime", 1.0, this.elapsedSec);
        this.hud.pushCallout(`BRIDGE CROSSING +${propCfg.bridgeBonusScore}`, this.cfg.hud.accentSuccess);
      }
    }

    // Slope alignment pitch for natural hill galloping
    const aheadSurf = this.sampleGroundAndBridgeHeight(f.x + fwdX * 1.4, f.z + fwdZ * 1.4);
    f.groundPitch = clamp(-Math.atan2(aheadSurf.y - surf.y, 1.4), -0.42, 0.42);

    // Subtle distance exploration score + rhythmic paw step audio
    this.score += Math.abs(f.horizontalSpeed) * dt * 0.65;
    if (f.grounded && Math.abs(f.horizontalSpeed) > 3.0) {
      f.stepTimer += dt;
      if (f.stepTimer >= rigCfg.stepSoundIntervalSec) {
        f.stepTimer = 0;
        this.audio.trigger(f.y < tCfg.waterLevelY + 0.2 ? "splash" : "step", 0.65, this.elapsedSec);
      }
    }

    // Gait label for HUD
    if (f.dashing) f.gaitLabel = "SPIRIT DASH";
    else if (!f.grounded) f.gaitLabel = "SKY LEAP";
    else if (Math.abs(f.horizontalSpeed) > rigCfg.trotSpeed) f.gaitLabel = "GALLOP";
    else if (Math.abs(f.horizontalSpeed) > 1.5) f.gaitLabel = "TROT";
    else f.gaitLabel = "REST";

    // Update articulated quadruped skeletal solver
    this.rig.update(dt, f);

    // Floating Golden Spirit Lanterns attraction, collection, and respawning
    for (const l of this.lanterns) {
      if (l.collected) {
        l.respawnTimer -= dt;
        if (l.respawnTimer <= 0) {
          l.collected = false;
        }
        continue;
      }
      const ly = l.baseY + Math.sin(this.elapsedSec * propCfg.lanternBobFreq + l.phase) * propCfg.lanternBobAmp;
      const dx = f.x - l.x;
      const dy = (f.y + 1.1) - ly;
      const dz = f.z - l.z;
      const dist = Math.hypot(dx, dy, dz);
      const magnetR = f.dashing ? propCfg.lanternMagnetRadius * 1.35 : propCfg.lanternMagnetRadius;
      if (dist < magnetR && dist > propCfg.lanternCollectRadius) {
        const pull = (propCfg.lanternMagnetPull * dt) / Math.max(dist, 0.5);
        l.x += dx * pull;
        l.z += dz * pull;
      }
      if (dist <= propCfg.lanternCollectRadius + (f.dashing ? 1.4 : 0.0)) {
        l.collected = true;
        l.respawnTimer = 18.0;
        this.lanternsCollected++;
        const pts = propCfg.lanternScore * this.combo;
        this.score += pts;
        this.combo = Math.min(propCfg.maxCombo, this.combo + 1);
        this.comboTimer = propCfg.comboDecaySec;
        f.energy = Math.min(rigCfg.energyMax, f.energy + rigCfg.lanternEnergyRestore);
        this.camera.trauma = clamp(this.camera.trauma + 0.16, 0, 1);
        this.audio.trigger("lantern", 1.1, this.elapsedSec);
        this._spawnBurst(l.x, ly, l.z, propCfg.dashBurstParticles, [1.0, 0.86, 0.34], 4, 12);
        this.hud.pushCallout(`SPIRIT LANTERN +${pts}`, this.cfg.hud.accentGold);
      }
    }

    // Cottage chimney warm smoke wisps
    if (this.frame % 18 === 0) {
      for (const cot of this.cottages) {
        if (Math.hypot(cot.x - f.x, cot.z - f.z) < 95) {
          const cosY = Math.cos(cot.yaw), sinY = Math.sin(cot.yaw);
          const wx = cot.x + 1.55 * cosY - (-1.1) * sinY;
          const wz = cot.z + 1.55 * sinY + (-1.1) * cosY;
          this._spawnSmokePuff(wx, cot.y + 6.9, wz);
        }
      }
    }

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
    }

    // Smooth spring follow camera framing the fox, valley river, bridges, cottages, and sunset sky
    const targetEyeX = f.x - fwdX * camCfg.followDist;
    const targetEyeZ = f.z - fwdZ * camCfg.followDist;
    const eyeTerrainY = this.sampleTerrainHeight(targetEyeX, targetEyeZ);
    const targetEyeY = Math.max(f.y + camCfg.followHeight, eyeTerrainY + 2.4);

    this.camera.eye[0] = damp(this.camera.eye[0], targetEyeX, camCfg.springStiffness, dt);
    this.camera.eye[1] = damp(this.camera.eye[1], targetEyeY, camCfg.springStiffness, dt);
    this.camera.eye[2] = damp(this.camera.eye[2], targetEyeZ, camCfg.springStiffness, dt);

    const tgtX = f.x + fwdX * camCfg.lookAheadDist;
    const tgtY = f.y + camCfg.lookHeightOffset;
    const tgtZ = f.z + fwdZ * camCfg.lookAheadDist;
    this.camera.target[0] = damp(this.camera.target[0], tgtX, camCfg.springTargetStiffness, dt);
    this.camera.target[1] = damp(this.camera.target[1], tgtY, camCfg.springTargetStiffness, dt);
    this.camera.target[2] = damp(this.camera.target[2], tgtZ, camCfg.springTargetStiffness, dt);

    const targetFov = camCfg.fovDeg + (f.dashing ? camCfg.dashFovDeltaDeg : 0);
    this.camera.fovDeg = damp(this.camera.fovDeg, targetFov, camCfg.fovLerpRate, dt);
  }

  _renderFrame() {
    const r = this.renderer;
    const camCfg = this.cfg.camera;
    const propCfg = this.cfg.props;
    const t = this.elapsedSec;

    // Render camera copy with gentle trauma shake
    const renderCam = {
      eye: Vec3.copy(Vec3.create(), this.camera.eye),
      target: Vec3.copy(Vec3.create(), this.camera.target),
      up: Vec3.copy(Vec3.create(), this.camera.up),
      fovDeg: this.camera.fovDeg,
      near: this.camera.near,
      far: this.camera.far
    };
    const shakeSq = this.camera.trauma * this.camera.trauma;
    if (shakeSq > 1e-4) {
      renderCam.eye[0] += Math.sin(t * camCfg.traumaFreqX) * camCfg.traumaPosAmp * shakeSq;
      renderCam.eye[1] += Math.cos(t * camCfg.traumaFreqY) * camCfg.traumaPosAmp * shakeSq;
    }

    r.beginFrame();

    // 1. Articulated 3D Fox Protagonist
    const foxDraws = this.rig.computePartTransforms(this.fox);
    for (const part of foxDraws) {
      r.submitInstance(`fox_${part.part}`, part.matrix, 1, 1, 1, part.emissiveBoost);
    }

    // 2. Wooden Arch Bridges
    for (const b of this.bridges) {
      Mat4.fromTranslationRotationScale(this._scratchMat, b.x, b.y, b.z, 0, b.yaw, 0, 1, 1, 1);
      r.submitInstance("bridge", Mat4.copy(Mat4.create(), this._scratchMat), 1, 1, 1, 0);
    }

    // 3. Cozy Riverside Timber Cottages
    for (const cot of this.cottages) {
      Mat4.fromTranslationRotationScale(this._scratchMat, cot.x, cot.y, cot.z, 0, cot.yaw, 0, 1, 1, 1);
      r.submitInstance("cottage", Mat4.copy(Mat4.create(), this._scratchMat), 1, 1, 1, 0);
    }

    // 4. Wind-Swaying Stylized Pines & Golden-Birches
    for (const tr of this.trees) {
      Mat4.fromTranslationRotationScale(this._scratchMat, tr.x, tr.y, tr.z, 0, tr.yaw, 0, tr.scale, tr.scale, tr.scale);
      r.submitInstance(tr.type, Mat4.copy(Mat4.create(), this._scratchMat), tr.tint[0], tr.tint[1], tr.tint[2], 0);
    }

    // 5. Mossy Boulders
    for (const b of this.boulders) {
      Mat4.fromTranslationRotationScale(this._scratchMat, b.x, b.y, b.z, 0, b.yaw, 0, b.scale, b.scale * 0.85, b.scale);
      r.submitInstance("boulder", Mat4.copy(Mat4.create(), this._scratchMat), 0.92, 0.95, 0.90, 0);
    }

    // 6. Meadow Grass & Wildflowers (culled to active vista radius)
    for (const g of this.grassTufts) {
      if (Math.hypot(g.x - this.fox.x, g.z - this.fox.z) > 105) continue;
      Mat4.fromTranslationRotationScale(this._scratchMat, g.x, g.y, g.z, 0, g.yaw, 0, g.scale, g.scale, g.scale);
      r.submitInstance("grassTuft", Mat4.copy(Mat4.create(), this._scratchMat), 1, 1, 1, 0);
    }

    // 7. Floating Golden Spirit Lanterns
    for (const l of this.lanterns) {
      if (l.collected) continue;
      const ly = l.baseY + Math.sin(t * propCfg.lanternBobFreq + l.phase) * propCfg.lanternBobAmp;
      Mat4.fromTranslationRotationScale(this._scratchMat, l.x, ly, l.z, 0, t * 1.15 + l.phase, 0, 1.1, 1.1, 1.1);
      r.submitInstance("lantern", Mat4.copy(Mat4.create(), this._scratchMat), 1, 1, 1, 0.35);
    }

    // 8. Drifting Golden Fireflies
    for (const ff of this.fireflies) {
      if (Math.hypot(ff.baseX - this.fox.x, ff.baseZ - this.fox.z) > 95) continue;
      const fx = ff.baseX + Math.sin(t * ff.speed + ff.phase) * ff.radius;
      const fy = ff.baseY + Math.cos(t * ff.speed * 1.3 + ff.phase) * 0.75;
      const fz = ff.baseZ + Math.cos(t * ff.speed * 0.9 + ff.phase) * ff.radius;
      const glow = 0.65 + 0.55 * Math.sin(t * 4.5 + ff.phase);
      const s = 0.14 + 0.06 * glow;
      Mat4.fromTranslationRotationScale(this._scratchMat, fx, fy, fz, 0, 0, 0, s, s, s);
      r.submitInstance("orb", Mat4.copy(Mat4.create(), this._scratchMat), 1.0, 0.88, 0.42, glow * 1.4);
    }

    // 9. Spirit Burst Particles & Cottage Chimney Smoke
    for (const p of this.particles) {
      const k = 1.0 - p.life / p.maxLife;
      const s = p.scale * (p.gravity < 0 ? (1.0 + (1.0 - k) * 1.6) : k);
      Mat4.fromTranslationRotationScale(this._scratchMat, p.x, p.y, p.z, 0, 0, 0, s, s, s);
      r.submitInstance("orb", Mat4.copy(Mat4.create(), this._scratchMat), p.tint[0], p.tint[1], p.tint[2], p.emissive * k);
    }

    r.endFrame(renderCam, t, this.rig.dashGlow);

    // Composite WebGL2 canvas + crisp HUD onto capture stage canvas
    const w = this.stageCanvas.width;
    const h = this.stageCanvas.height;
    this.stageCtx.drawImage(this.glCanvas, 0, 0, w, h);

    const tel = this.getTelemetry();
    this.hud.draw(this.stageCtx, w, h, tel, {
      lanternsCollected: this.lanternsCollected,
      gaitLabel: this.fox.gaitLabel,
      speedKmh: Math.abs(this.fox.horizontalSpeed) * 2.2,
      dashing: this.fox.dashing,
      energyRatio: this.fox.energy / Math.max(1, this.cfg.quadrupedRig.energyMax),
      foxX: this.fox.x,
      foxZ: this.fox.z,
      foxYaw: this.fox.yaw,
      bridges: this.bridges,
      lanterns: this.lanterns,
      getRiverCenterX: (z) => this.getRiverCenterX(z)
    });
  }

  getTelemetry() {
    return {
      gameId: this.gameId,
      title: this.title,
      engine: "teleion-stylized-valley-webgl2",
      autopilot: this.autopilot,
      frame: this.frame,
      elapsedSec: Math.round(this.elapsedSec * 1000) / 1000,
      fps: Math.round(this.fps * 10) / 10,
      score: Math.round(this.score),
      combo: Math.max(1, Math.round(this.combo)),
      health: 100,
      waveOrLap: Math.max(1, this.bridgesCrossed + 1),
      speedOrKills: Math.round(Math.abs(this.fox.horizontalSpeed) * 2.2),
      lanternsCollected: this.lanternsCollected,
      gait: this.fox.gaitLabel,
      entities: this.trees.length + this.boulders.length + this.cottages.length + this.bridges.length + this.lanterns.length + this.fireflies.length,
      drawCalls: this.renderer.lastDrawCalls,
      webglErrors: this.renderer.webglErrorCount,
      status: this.status,
      seed: this.seed
    };
  }

  _registerGlobalContract() {
    window.__FORGE_GAME__ = {
      setAutopilot: (enabled) => this.setAutopilot(enabled),
      reset: (seed) => this.reset(seed),
      getCaptureCanvas: () => this.stageCanvas,
      getTelemetry: () => this.getTelemetry(),
      getAudioEvents: () => this.audio.getEvents()
    };
  }

  _startLoop() {
    const tick = (nowMs) => {
      if (this._lastRafMs === 0) this._lastRafMs = nowMs;
      const rawDt = Math.max(0.0001, (nowMs - this._lastRafMs) * 0.001);
      this._lastRafMs = nowMs;

      const instFps = clamp(1.0 / rawDt, 1, 240);
      this.fps += (instFps - this.fps) * this.timingCfg.fpsSmoothingAlpha;

      const clampedDt = Math.min(rawDt, this.timingCfg.maxFrameDt);
      this._accumulator += clampedDt;
      let steps = 0;
      while (this._accumulator >= this.timingCfg.fixedDt && steps < this.timingCfg.maxSubSteps) {
        this._fixedUpdate(this.timingCfg.fixedDt);
        this._accumulator -= this.timingCfg.fixedDt;
        steps++;
      }

      this._renderFrame();
      window.requestAnimationFrame(tick);
    };
    window.requestAnimationFrame(tick);
  }
}

export async function bootStylizedValleyGame(options) {
  const [gridResp, cartResp] = await Promise.all([
    fetch(options.gridUrl || "../../config/worlds_fox_velocity_grid.json"),
    fetch(options.cartridgeUrl || "./cartridge.json")
  ]);
  if (!gridResp.ok) throw new Error(`Failed loading worlds grid: ${gridResp.status}`);
  if (!cartResp.ok) throw new Error(`Failed loading cartridge: ${cartResp.status}`);
  const [gridJson, cartridge] = await Promise.all([gridResp.json(), cartResp.json()]);

  return new StylizedValleyKernel({
    gameId: options.gameId || cartridge.game_id,
    title: options.title || cartridge.title,
    gridJson,
    cartridge,
    stageCanvas: options.stageCanvas,
    glCanvas: options.glCanvas,
    overlayElement: options.overlayElement
  });
}
