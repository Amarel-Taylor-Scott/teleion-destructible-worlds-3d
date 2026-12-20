/**
 * MomentumParkourKernel: High-velocity 3D multi-biome parkour simulation kernel,
 * seamless 3-biome track generator, wall-run banking physics, jump-pad aerial glider flow,
 * articulated cyber-runner rig, autonomous speedrun AI pilot, and window.__FORGE_GAME__ contract.
 */

import {
  Vec3, Mat4, SeededPRNG, GridConfigResolver,
  TWO_PI, clamp, lerp, lerpVec3, damp, smoothstep
} from "./math_parkour.js";
import { MultiBiomeTrackRenderer, buildVelocityWorldMeshes } from "./multi_biome_track_renderer.js";

export class VelocityAudioSynth {
  constructor(audioCfg) {
    this.cfg = audioCfg;
    this.ctx = null;
    this.events = [];
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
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
  }

  getEvents() {
    return this.events.slice();
  }

  trigger(type, intensity = 1.0, elapsedSec = 0) {
    if (this.events.length < (this.cfg.maxEventLog || 2048)) {
      this.events.push({
        t: Math.round(elapsedSec * 1000) / 1000,
        type,
        intensity: Math.round(intensity * 100) / 100
      });
    }
    if (!this.ctx || this.ctx.state !== "running") return;
    const prof = (this.cfg.profiles && this.cfg.profiles[type]) || {
      freqStart: 320, freqEnd: 680, duration: 0.18, wave: "triangle", gain: 0.22
    };
    const now = this.ctx.currentTime;
    const dur = Math.max(0.03, prof.duration);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = prof.wave || "triangle";
    osc.frequency.setValueAtTime(prof.freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(24, prof.freqEnd), now + dur);
    const peak = (this.cfg.masterGain || 0.22) * (prof.gain || 0.22) * clamp(intensity, 0.2, 1.8);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }
}

export class VelocityHudOverlay {
  constructor(hudCfg, postCfg) {
    this.cfg = hudCfg;
    this.postCfg = postCfg;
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
      lifetime: this.cfg.calloutLifetime || 1.4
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
    const accent = hudState.biomeAccentHex || c.accentPrimary;

    ctx.save();

    // Crisp peripheral radial velocity lines scaling with momentum speed
    const speedAlpha = clamp((hudState.speedNorm - 0.15) * (this.postCfg.speedLineOpacityMax || 0.55), 0, 0.55);
    if (speedAlpha > 0.02) {
      const cx = width * 0.5;
      const cy = height * 0.48;
      const lineCount = Math.round(this.postCfg.speedLineCount || 42);
      ctx.strokeStyle = accent;
      ctx.lineCap = "round";
      for (let i = 0; i < lineCount; i++) {
        const a = (i / lineCount) * TWO_PI + Math.sin(telemetry.elapsedSec * 2.4 + i) * 0.025;
        const phase = (telemetry.elapsedSec * 7.5 + i * 1.73) % 1.0;
        const r0 = 330 + phase * 185;
        const r1 = r0 + 75 + hudState.speedNorm * 90;
        ctx.globalAlpha = speedAlpha * (0.25 + 0.75 * (1.0 - phase));
        ctx.lineWidth = 1.2 + (i % 3) * 0.6;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0 * 0.68);
        ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1 * 0.68);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // Top-Left: Title Badge + Mode Pill + Telemetry
    const badgeW = 326;
    const badgeH = 76;
    this._roundRect(ctx, pad, pad, badgeW, badgeH, 10);
    ctx.fillStyle = c.panelBg;
    ctx.fill();
    ctx.strokeStyle = c.panelBorder;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.fillRect(pad + 8, pad + 10, 4, badgeH - 20);

    ctx.font = `700 18px ${c.fontDisplay}`;
    ctx.fillStyle = "#f4f9ff";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(telemetry.title, pad + 22, pad + 11);

    const pillText = telemetry.autopilot ? "LIVE AI PILOT" : "MANUAL CONTROL";
    const pillColor = telemetry.autopilot ? c.accentSuccess : c.accentGold;
    const pillX = pad + 22;
    const pillY = pad + 40;
    const pillW = telemetry.autopilot ? 114 : 134;
    this._roundRect(ctx, pillX, pillY, pillW, 22, 11);
    ctx.fillStyle = telemetry.autopilot ? "rgba(68, 245, 159, 0.16)" : "rgba(255, 223, 107, 0.16)";
    ctx.fill();
    ctx.strokeStyle = pillColor;
    ctx.lineWidth = 1;
    ctx.stroke();

    const pulse = 0.55 + 0.45 * Math.sin(telemetry.elapsedSec * 7.0);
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
    ctx.fillStyle = "rgba(210, 232, 255, 0.86)";
    ctx.fillText(`${Math.round(telemetry.fps)} FPS | ${telemetry.drawCalls} DC`, pillX + pillW + 10, pillY + 11.5);

    // Top-Center: Score + Biome Pill + Combo Chain
    const centerW = 350;
    const centerH = 76;
    const centerX = Math.round((width - centerW) * 0.5);
    this._roundRect(ctx, centerX, pad, centerW, centerH, 10);
    ctx.fillStyle = c.panelBg;
    ctx.fill();
    ctx.strokeStyle = c.panelBorder;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.font = `700 10px ${c.fontMono}`;
    ctx.fillStyle = accent;
    ctx.fillText(`WORLD ${hudState.biomeIndex + 1}/3: ${hudState.biomeName}`, centerX + centerW * 0.5, pad + 8);

    ctx.font = `800 28px ${c.fontMono}`;
    ctx.fillStyle = "#ffffff";
    ctx.fillText(Math.floor(telemetry.score).toLocaleString("en-US"), centerX + centerW * 0.5, pad + 22);

    ctx.font = `700 11px ${c.fontMono}`;
    ctx.fillStyle = "rgba(216, 236, 255, 0.88)";
    ctx.fillText(
      `RINGS ${hudState.ringsCleared}   |   CHAIN x${Math.max(1, telemetry.combo)}   |   ${hudState.stateLabel}`,
      centerX + centerW * 0.5,
      pad + 54
    );

    // Top-Right: Speedometer + Dynamic FOV Readout
    const rightW = 208;
    const rightH = 76;
    const rightX = width - pad - rightW;
    this._roundRect(ctx, rightX, pad, rightW, rightH, 10);
    ctx.fillStyle = c.panelBg;
    ctx.fill();
    ctx.strokeStyle = c.panelBorder;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.textAlign = "right";
    ctx.font = `600 10px ${c.fontMono}`;
    ctx.fillStyle = "rgba(180, 214, 255, 0.82)";
    ctx.fillText("VELOCITY", rightX + rightW - 16, pad + 10);

    ctx.font = `800 28px ${c.fontMono}`;
    ctx.fillStyle = accent;
    ctx.fillText(`${Math.round(hudState.displaySpeed)}`, rightX + rightW - 16, pad + 22);

    ctx.font = `600 10.5px ${c.fontMono}`;
    ctx.fillStyle = "rgba(220, 236, 255, 0.82)";
    ctx.fillText(`KM/H  |  FOV ${Math.round(hudState.fovDeg)} DEG`, rightX + rightW - 16, pad + 54);

    // Bottom-Left: Momentum Overdrive Bar + Biome Progress + Controls Hint
    const controlsText = "A/D Steer | SPACE Jump/Wall-Jump | SHIFT Overdrive | P AI | R Reset";
    ctx.font = `600 9.5px ${c.fontMono}`;
    const hintW = Math.ceil(ctx.measureText(controlsText).width);
    const boxW = Math.max(320, hintW + 32);
    const boxH = 92;
    const boxY = height - pad - boxH;
    this._roundRect(ctx, pad, boxY, boxW, boxH, 10);
    ctx.fillStyle = c.panelBg;
    ctx.fill();
    ctx.strokeStyle = c.panelBorder;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    const bx = pad + 16;
    const bw = boxW - 32;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.font = `700 10px ${c.fontMono}`;
    ctx.fillStyle = "#eaf6ff";
    ctx.fillText(`MOMENTUM OVERDRIVE  ${Math.round(hudState.momentumRatio * 100)}%`, bx, boxY + 12);

    this._roundRect(ctx, bx, boxY + 28, bw, 11, 5);
    ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
    ctx.fill();
    const mw = Math.max(4, bw * clamp(hudState.momentumRatio, 0, 1));
    this._roundRect(ctx, bx, boxY + 28, mw, 11, 5);
    const g = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    g.addColorStop(0, accent);
    g.addColorStop(1, "#ffffff");
    ctx.fillStyle = g;
    ctx.fill();

    // Biome progression pips
    ctx.font = `600 9.5px ${c.fontMono}`;
    ctx.fillStyle = "rgba(196, 224, 255, 0.80)";
    ctx.fillText(
      `NEXT WORLD SHIFT: ${Math.round(hudState.biomeProgress * 100)}%`,
      bx,
      boxY + 47
    );
    ctx.fillText(controlsText, bx, boxY + 66);

    // Floating kinetic event callouts
    for (let i = 0; i < this.callouts.length; i++) {
      const co = this.callouts[i];
      const t = co.age / co.lifetime;
      const alpha = t < 0.15 ? t / 0.15 : 1 - smoothstep(0.55, 1.0, t);
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `800 18px ${c.fontMono}`;
      ctx.fillStyle = co.color;
      ctx.fillText(co.text, width * 0.5, 122 + i * 26 - t * 14);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }
}

export class MomentumParkourKernel {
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
    this.cfg = resolvedCell.velocityEngine;
    this.biomes = options.cartridge.biomes;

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
    this.audio = new VelocityAudioSynth(this.audioCfg);
    this.hud = new VelocityHudOverlay(this.cfg.hud, this.cfg.postprocess);
    this.renderer = new MultiBiomeTrackRenderer(this.glCanvas, this.cfg.postprocess);

    const meshBank = buildVelocityWorldMeshes();
    for (const [name, data] of Object.entries(meshBank)) {
      this.renderer.registerMesh(name, data);
    }

    this.input = {
      left: false, right: false, jumpPressed: false, boostHeld: false
    };

    this.camera = {
      eye: Vec3.create(0, 6, -12),
      target: Vec3.create(0, 2, 24),
      up: Vec3.create(0, 1, 0),
      fovDeg: this.cfg.camera.baseFovDeg,
      near: this.cfg.camera.near,
      far: this.cfg.camera.far,
      roll: 0,
      trauma: 0,
      chromaticBoost: 0
    };

    this.frame = 0;
    this.elapsedSec = 0;
    this.fps = this.timingCfg.defaultFps;
    this._accumulator = 0;
    this._lastRafMs = 0;
    this._scratchMat = Mat4.create();
    this._localMat = Mat4.create();

    this._bindInputs();
    this._bindOverlay();
    this._syncOverlayVisibility();
    this.reset(this.seed);
    this._registerGlobalContract();
    this._startLoop();
  }

  trackCenterX(z) {
    const tr = this.cfg.track;
    return Math.sin(z * tr.curveFreqX) * tr.curveAmpX
      + Math.sin(z * tr.curveFreqX * 2.15 + 0.9) * (tr.curveAmpX * 0.28);
  }

  trackCenterY(z) {
    const tr = this.cfg.track;
    return Math.sin(z * tr.curveFreqY + 0.4) * tr.curveAmpY;
  }

  getBiomeIndexAtZ(z) {
    const len = this.cfg.track.biomeLengthUnits;
    return Math.floor(Math.max(0, z) / len) % this.biomes.length;
  }

  _generateSegment(segIndex) {
    const tr = this.cfg.track;
    const zStart = segIndex * tr.segmentLength;
    const zMid = zStart + tr.segmentLength * 0.5;
    const biomeIdx = this.getBiomeIndexAtZ(zMid);
    const cx = this.trackCenterX(zMid);
    const cy = this.trackCenterY(zMid);
    const nextCx = this.trackCenterX(zStart + tr.segmentLength);
    const prevCx = this.trackCenterX(zStart);
    const yaw = Math.atan2(nextCx - prevCx, tr.segmentLength);

    // Structured rhythmic choreography per biome so gameplay has jump pads, wall-runs, and ring tunnels
    const localIdx = segIndex % 10;
    let deckWidth = tr.baseDeckHalfWidth * 2;
    let hasDeck = true;
    let wallSide = 0; // -1 left, +1 right, 0 none
    let hasJumpPad = false;
    let padOffsetX = 0;
    let rings = [];

    if (segIndex <= 2) {
      // Opening fast runway with an inviting central ring
      if (segIndex === 1) {
        rings.push({ offsetX: 0, offsetY: 3.1, z: zMid, collected: false });
      }
    } else if (localIdx === 3) {
      // Launch Jump Pad launching smoothly into an elevated aerial arc!
      hasJumpPad = true;
      padOffsetX = 0;
      rings.push({ offsetX: 0, offsetY: 6.4, z: zMid + tr.segmentLength * 0.35, collected: false });
    } else if (localIdx === 4) {
      // Elevated aerial ring peak over an open chasm gap (safe narrow reserve beam below)
      deckWidth = tr.baseDeckHalfWidth * 0.85;
      rings.push({ offsetX: 0, offsetY: 8.6, z: zMid, collected: false });
    } else if (localIdx === 5 || localIdx === 6) {
      // Dramatic Tilted Wall-Run Section!
      wallSide = (Math.floor(segIndex / 10) % 2 === 0) ? 1 : -1;
      deckWidth = tr.baseDeckHalfWidth * 1.15;
      rings.push({
        offsetX: wallSide * (deckWidth * 0.5 - 1.35),
        offsetY: 4.1,
        z: zMid,
        collected: false
      });
    } else if (localIdx === 7) {
      // Post wall-jump landing ring back toward center
      rings.push({ offsetX: 0, offsetY: 3.8, z: zMid, collected: false });
    } else if (localIdx === 8 || localIdx === 9) {
      // Illuminated Ring Tunnel (especially dramatic in Volcanic Glass Prism Spire!)
      const tunnelCount = biomeIdx === 2 ? 2 : 1;
      for (let k = 0; k < tunnelCount; k++) {
        const tz = zStart + ((k + 0.5) / tunnelCount) * tr.segmentLength;
        const off = Math.sin((segIndex + k) * 1.1) * 2.4;
        rings.push({ offsetX: off, offsetY: 3.2, z: tz, collected: false });
      }
    } else if (localIdx === 1) {
      // Mid-section jump pad or alternate wall-run
      wallSide = (segIndex % 2 === 0) ? -1 : 1;
      rings.push({ offsetX: wallSide * (tr.baseDeckHalfWidth * 0.55), offsetY: 3.9, z: zMid, collected: false });
    } else {
      rings.push({ offsetX: Math.sin(segIndex * 0.9) * 3.0, offsetY: 3.0, z: zMid, collected: false });
    }

    // Flanking architectural monoliths / spires (deterministic from segIndex + seed)
    const sideProps = [];
    const hHash = Math.abs(Math.sin(segIndex * 12.9898 + this.seed * 0.713) * 43758.5453) % 1;
    const hHash2 = Math.abs(Math.sin(segIndex * 78.233 + this.seed * 1.37) * 24634.6345) % 1;
    for (const side of [-1, 1]) {
      const dist = tr.sidePillarOffset + (side < 0 ? hHash : hHash2) * tr.sidePillarSpread;
      const height = 28 + (side < 0 ? hHash2 : hHash) * 78;
      const width = biomeIdx === 2 ? (4.8 + hHash * 5.2) : (5.5 + hHash2 * 6.5);
      sideProps.push({
        x: cx + side * dist,
        y: cy - 34 + (biomeIdx === 0 ? 10 : 0),
        z: zMid,
        width,
        height,
        side
      });
    }

    return {
      index: segIndex,
      biomeIdx,
      zStart,
      zEnd: zStart + tr.segmentLength,
      zMid,
      cx,
      cy,
      yaw,
      hasDeck,
      deckWidth,
      wallSide,
      hasJumpPad,
      padOffsetX,
      padTriggered: false,
      rings,
      hasArch: segIndex % 2 === 0,
      sideProps
    };
  }

  _ensureSegmentsAround(z) {
    const tr = this.cfg.track;
    const curIdx = Math.floor(z / tr.segmentLength);
    const minIdx = Math.max(0, curIdx - tr.visibleBehindSegments);
    const maxIdx = curIdx + tr.visibleAheadSegments;

    for (let i = minIdx; i <= maxIdx; i++) {
      if (!this.segmentMap.has(i)) {
        this.segmentMap.set(i, this._generateSegment(i));
      }
    }
    for (const key of this.segmentMap.keys()) {
      if (key < minIdx - 2) {
        this.segmentMap.delete(key);
      }
    }
  }

  reset(newSeed) {
    if (newSeed !== undefined && Number.isFinite(Number(newSeed))) {
      this.seed = Number(newSeed);
    }
    this.rng.setSeed(this.seed);
    this.audio.resetEvents();
    this.hud.reset();

    this.frame = 0;
    this.elapsedSec = 0;
    this._accumulator = 0;
    this.camera.trauma = 0;
    this.camera.chromaticBoost = 0;
    this.camera.roll = 0;

    this.segmentMap = new Map();
    this._ensureSegmentsAround(0);

    const pCfg = this.cfg.parkourPhysics;
    const startZ = 4.0;
    const startX = this.trackCenterX(startZ);
    const startY = this.trackCenterY(startZ);

    this.runner = {
      x: startX,
      y: startY,
      z: startZ,
      vx: 0,
      vy: 0,
      speed: pCfg.baseSpeed,
      grounded: true,
      airJumpsLeft: 1,
      wallRunSide: 0, // -1 left, +1 right, 0 none
      wallRunTimer: 0,
      boostTimer: 0,
      overdriveActive: false,
      momentum: 52.0,
      stridePhase: 0,
      gliderDeploy: 0,
      leanRoll: 0,
      stateLabel: "SPRINT"
    };

    this.trailHistory = [];
    this.particles = [];
    this.score = 0;
    this.combo = 1;
    this.comboTimer = 0;
    this.ringsCleared = 0;
    this.currentBiomeIdx = 0;
    this.biomeTransitions = 0;

    // Initialize camera behind runner
    const camCfg = this.cfg.camera;
    Vec3.set(this.camera.eye, startX, startY + camCfg.followUp, startZ - camCfg.followBack);
    Vec3.set(this.camera.target, startX, startY + camCfg.lookUpOffset, startZ + camCfg.lookAheadDist);
    this.camera.fovDeg = camCfg.baseFovDeg;

    if (this.started) this.status = "running";
  }

  _spawnSparks(x, y, z, count, color, speedMin = 6, speedMax = 18) {
    const maxP = this.cfg.runnerRig.maxParticles;
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= maxP) this.particles.shift();
      const th = this.rng.range(0, TWO_PI);
      const ph = this.rng.range(-0.4, 1.0);
      const sp = this.rng.range(speedMin, speedMax);
      this.particles.push({
        x, y, z,
        vx: Math.cos(th) * Math.cos(ph) * sp,
        vy: Math.sin(ph) * sp + 2.0,
        vz: Math.sin(th) * Math.cos(ph) * sp + this.runner.speed * 0.25,
        life: 0,
        maxLife: this.rng.range(0.24, 0.58),
        scale: this.rng.range(0.18, 0.44),
        color: color.slice()
      });
    }
  }

  _bindInputs() {
    window.addEventListener("keydown", (e) => {
      const code = e.code;
      if (code === "KeyA" || code === "ArrowLeft") this.input.left = true;
      if (code === "KeyD" || code === "ArrowRight") this.input.right = true;
      if (code === "Space") {
        e.preventDefault();
        this.input.jumpPressed = true;
        this.audio.unlock();
      }
      if (code === "ShiftLeft" || code === "ShiftRight") {
        this.input.boostHeld = true;
        this.audio.unlock();
      }
      if (code === "KeyP") this.setAutopilot(!this.autopilot);
      if (code === "KeyR") this.reset(this.seed);
    });
    window.addEventListener("keyup", (e) => {
      const code = e.code;
      if (code === "KeyA" || code === "ArrowLeft") this.input.left = false;
      if (code === "KeyD" || code === "ArrowRight") this.input.right = false;
      if (code === "ShiftLeft" || code === "ShiftRight") this.input.boostHeld = false;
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
      this.autopilot ? "VELOCITY SPEEDRUN AI ENGAGED" : "MANUAL PARKOUR ACTIVE",
      this.autopilot ? this.cfg.hud.accentSuccess : this.cfg.hud.accentGold
    );
  }

  _computeAutopilotCommand() {
    const ai = this.cfg.autopilot;
    const tr = this.cfg.track;
    const r = this.runner;

    // Look ahead for nearest uncollected ring, jump pad, or wall-run panel
    let targetX = this.trackCenterX(r.z + 18.0);
    let wantJump = false;
    let foundPriority = false;

    const curSegIdx = Math.floor(r.z / tr.segmentLength);
    for (let idx = curSegIdx; idx <= curSegIdx + 3; idx++) {
      const seg = this.segmentMap.get(idx);
      if (!seg) continue;

      // Priority 1: Launch jump pad ahead
      if (seg.hasJumpPad && !seg.padTriggered && seg.zMid > r.z - 2 && seg.zMid - r.z < ai.lookaheadDist) {
        targetX = seg.cx + seg.padOffsetX;
        foundPriority = true;
        break;
      }

      // Priority 2: Upcoming wall-run panel -> steer toward wall and hop onto it!
      if (seg.wallSide !== 0 && seg.zEnd > r.z + 2 && seg.zStart - r.z < ai.wallRunEngageDist) {
        const wallTargetX = seg.cx + seg.wallSide * (seg.deckWidth * 0.5 - 0.9);
        targetX = wallTargetX;
        if (r.grounded && seg.zStart - r.z < ai.jumpLeadDist && Math.abs(r.x - wallTargetX) < 3.5) {
          wantJump = true;
        }
        // Wall-jump smoothly right near the end of the wall-run panel!
        if (r.wallRunSide !== 0 && seg.zEnd - r.z < 5.0) {
          const nextSeg = this.segmentMap.get(idx + 1);
          if (!nextSeg || nextSeg.wallSide !== seg.wallSide) {
            wantJump = true;
          }
        }
        foundPriority = true;
        break;
      }

      // Priority 3: Upcoming momentum ring
      for (const ring of seg.rings) {
        if (!ring.collected && ring.z > r.z + 1.5 && ring.z - r.z < ai.lookaheadDist) {
          targetX = this.trackCenterX(ring.z) + ring.offsetX;
          if (r.grounded && ring.offsetY > 4.2 && ring.z - r.z < 16.0) {
            wantJump = true;
          }
          foundPriority = true;
          break;
        }
      }
      if (foundPriority) break;
    }

    const steerErr = targetX - r.x;
    const steerInput = clamp(steerErr * ai.steerGain, -1.0, 1.0);
    const wantBoost = r.momentum >= ai.boostTriggerMomentum;
    return { steerInput, wantJump, wantBoost };
  }

  _computeBlendedEnvironment() {
    const tr = this.cfg.track;
    const len = tr.biomeLengthUnits;
    const zPos = Math.max(0, this.runner.z);
    const biomeFloat = zPos / len;
    const idxA = Math.floor(biomeFloat) % this.biomes.length;
    const idxB = (idxA + 1) % this.biomes.length;
    const frac = biomeFloat - Math.floor(biomeFloat);
    // Smooth architectural atmosphere crossfade in final 18% of each biome span
    const blend = smoothstep(0.82, 1.0, frac);

    const a = this.biomes[idxA];
    const b = this.biomes[idxB];
    return {
      biomeIdx: idxA,
      biomeProgress: frac,
      biomeName: a.name,
      biomeAccentHex: a.accentHex,
      skyTop: lerpVec3(Vec3.create(), a.skyTop, b.skyTop, blend),
      skyMid: lerpVec3(Vec3.create(), a.skyMid, b.skyMid, blend),
      skyHorizon: lerpVec3(Vec3.create(), a.skyHorizon, b.skyHorizon, blend),
      abyssColor: lerpVec3(Vec3.create(), a.abyssColor, b.abyssColor, blend),
      fogColor: lerpVec3(Vec3.create(), a.fogColor, b.fogColor, blend),
      fogDensity: lerp(a.fogDensity, b.fogDensity, blend),
      sunDirection: lerpVec3(Vec3.create(), a.sunDirection, b.sunDirection, blend),
      sunColor: lerpVec3(Vec3.create(), a.sunColor, b.sunColor, blend),
      sunIntensity: lerp(a.sunIntensity, b.sunIntensity, blend),
      fillDirection: lerpVec3(Vec3.create(), a.fillDirection, b.fillDirection, blend),
      fillColor: lerpVec3(Vec3.create(), a.fillColor, b.fillColor, blend),
      fillIntensity: lerp(a.fillIntensity, b.fillIntensity, blend),
      accentColor: lerpVec3(Vec3.create(), a.accentColor, b.accentColor, blend)
    };
  }

  _fixedUpdate(dt) {
    if (!this.started) {
      this.elapsedSec += dt;
      return;
    }

    this.frame++;
    this.elapsedSec += dt;
    this.hud.update(dt);

    const pCfg = this.cfg.parkourPhysics;
    const camCfg = this.cfg.camera;
    const tr = this.cfg.track;
    const rigCfg = this.cfg.runnerRig;
    const r = this.runner;

    this.camera.trauma = Math.max(0, this.camera.trauma - camCfg.traumaDecay * dt);
    this.camera.chromaticBoost = damp(this.camera.chromaticBoost, 0, 5.2, dt);
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 1;
    }

    // Read controls
    let steerInput = 0;
    let wantJump = false;
    let wantBoost = false;
    if (this.autopilot) {
      const cmd = this._computeAutopilotCommand();
      steerInput = cmd.steerInput;
      wantJump = cmd.wantJump;
      wantBoost = cmd.wantBoost;
    } else {
      steerInput = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
      wantJump = this.input.jumpPressed;
      wantBoost = this.input.boostHeld;
    }
    this.input.jumpPressed = false;

    // Momentum Overdrive & Ring Boost speed curves
    if (r.boostTimer > 0) r.boostTimer = Math.max(0, r.boostTimer - dt);
    if (wantBoost && r.momentum > 8.0) {
      r.overdriveActive = true;
      r.momentum = Math.max(0, r.momentum - pCfg.boostDrainPerSec * dt);
    } else {
      r.overdriveActive = false;
      r.momentum = clamp(r.momentum + (pCfg.boostRegenPerSec - pCfg.momentumDecayRate) * dt, 0, pCfg.momentumMax);
    }

    let targetSpeed = pCfg.maxCruiseSpeed;
    if (r.wallRunSide !== 0) targetSpeed += pCfg.wallRunSpeedBonus;
    if (r.overdriveActive) targetSpeed = Math.max(targetSpeed, pCfg.maxBoostSpeed * 0.92);
    if (r.boostTimer > 0) targetSpeed = pCfg.maxBoostSpeed;

    r.speed = damp(r.speed, targetSpeed, (targetSpeed > r.speed ? pCfg.accelRate : pCfg.decelRate) * 0.16, dt);

    // Lateral velocity steering
    const ctrlMul = r.grounded ? 1.0 : pCfg.airControlRate;
    r.vx += steerInput * pCfg.lateralAccel * ctrlMul * dt;
    r.vx = damp(r.vx, 0, pCfg.lateralDamping, dt);
    r.vx = clamp(r.vx, -pCfg.maxLateralSpeed, pCfg.maxLateralSpeed);

    // Jump / Wall-Jump / Double-Jump
    const activeBiome = this.biomes[this.currentBiomeIdx];
    if (wantJump) {
      if (r.wallRunSide !== 0) {
        // Snappy Wall-Jump away from wall!
        r.vy = pCfg.wallJumpUpImpulse;
        r.vx = -r.wallRunSide * pCfg.wallJumpSideImpulse;
        r.wallRunSide = 0;
        r.airJumpsLeft = 1;
        this.camera.trauma = clamp(this.camera.trauma + 0.18, 0, 1);
        this.audio.trigger("wall_jump", 1.05, this.elapsedSec);
        this._spawnSparks(r.x, r.y + 0.8, r.z, 14, activeBiome.accentColor, 6, 16);
        this.hud.pushCallout("WALL LAUNCH!", activeBiome.accentHex);
      } else if (r.grounded) {
        r.vy = pCfg.jumpImpulse;
        r.grounded = false;
        this.audio.trigger("leap", 1.0, this.elapsedSec);
      } else if (r.airJumpsLeft > 0) {
        r.vy = pCfg.doubleJumpImpulse;
        r.airJumpsLeft--;
        this.audio.trigger("leap", 1.15, this.elapsedSec);
        this._spawnSparks(r.x, r.y + 0.3, r.z, 10, activeBiome.accentColor, 5, 13);
      }
    }

    // Gravity (dramatically reduced during magnetic tilted wall-runs!)
    const gravScale = r.wallRunSide !== 0 ? pCfg.wallRunGravityScale : (r.gliderDeploy > 0.45 && r.vy < 0 ? 0.58 : 1.0);
    r.vy -= pCfg.gravity * gravScale * dt;

    // Integrate runner position
    const prevZ = r.z;
    r.z += r.speed * dt;
    r.x += r.vx * dt;
    r.y += r.vy * dt;

    this._ensureSegmentsAround(r.z);
    const segIdx = Math.floor(r.z / tr.segmentLength);
    const seg = this.segmentMap.get(segIdx);
    const trackX = this.trackCenterX(r.z);
    const trackY = this.trackCenterY(r.z);

    // Biome transition check
    const newBiomeIdx = this.getBiomeIndexAtZ(r.z);
    if (newBiomeIdx !== this.currentBiomeIdx) {
      this.currentBiomeIdx = newBiomeIdx;
      this.biomeTransitions++;
      this.score += pCfg.biomeShiftScore;
      this.camera.chromaticBoost = clamp(this.camera.chromaticBoost + 0.72, 0, 1);
      this.camera.trauma = clamp(this.camera.trauma + 0.25, 0, 1);
      const nb = this.biomes[newBiomeIdx];
      this.audio.trigger("biome_shift", 1.2, this.elapsedSec);
      this.hud.pushCallout(`WORLD SHIFT // ${nb.name}`, nb.accentHex);
    }

    // Wall-run detection & magnetic snap on tilted canyon panels
    let onWall = 0;
    if (seg && seg.wallSide !== 0) {
      const wallX = trackX + seg.wallSide * (seg.deckWidth * 0.5 + 0.3);
      const distWall = Math.abs(r.x - wallX);
      const wallTopY = trackY + tr.wallPanelHeight + 1.2;
      if (distWall < pCfg.wallSnapMargin && r.y > trackY + pCfg.wallRunMinHeight && r.y < wallTopY) {
        onWall = seg.wallSide;
        r.x = damp(r.x, wallX - seg.wallSide * 0.85, 16.0, dt);
        if (r.vy < -2.2) r.vy = -2.2;
        if (r.wallRunSide === 0) {
          this.audio.trigger("wall_attach", 1.0, this.elapsedSec);
          this.hud.pushCallout("WALL-RUN BANKING", activeBiome.accentHex);
        }
        r.wallRunTimer += dt;
        r.momentum = Math.min(pCfg.momentumMax, r.momentum + pCfg.momentumGainWallPerSec * dt);
        this.score += pCfg.wallRunScorePerSec * dt * this.combo;
        if (this.frame % 2 === 0) {
          this._spawnSparks(r.x + seg.wallSide * 0.4, r.y + 0.3, r.z, 2, activeBiome.accentColor, 4, 11);
        }
      }
    }
    r.wallRunSide = onWall;

    // Deck landing & jump pad activation
    const deckHalf = seg ? seg.deckWidth * 0.5 : tr.baseDeckHalfWidth;
    const withinDeck = Math.abs(r.x - trackX) <= deckHalf + 0.55;
    if (withinDeck && r.y <= trackY && r.y >= trackY - 4.5 && r.vy <= 0 && r.wallRunSide === 0) {
      r.y = trackY;
      r.vy = 0;
      r.grounded = true;
      r.airJumpsLeft = 1;
    } else if (!withinDeck || r.y > trackY + 0.35 || r.wallRunSide !== 0) {
      r.grounded = false;
    }

    // Launch Jump Pad trigger
    if (seg && seg.hasJumpPad && !seg.padTriggered) {
      const dxPad = Math.abs(r.x - (seg.cx + seg.padOffsetX));
      const dzPad = Math.abs(r.z - seg.zMid);
      if (dxPad <= tr.jumpPadHalfWidth + 1.2 && dzPad <= tr.jumpPadHalfLength + 1.6 && Math.abs(r.y - trackY) < 2.8) {
        seg.padTriggered = true;
        r.vy = pCfg.jumpPadUpImpulse;
        r.speed = Math.min(pCfg.maxBoostSpeed, r.speed + pCfg.jumpPadForwardBonus);
        r.grounded = false;
        r.airJumpsLeft = 1;
        r.momentum = Math.min(pCfg.momentumMax, r.momentum + pCfg.momentumGainPad);
        this.combo = Math.min(pCfg.maxCombo, this.combo + 1);
        this.comboTimer = pCfg.comboWindowSec;
        const pts = pCfg.padScore * this.combo;
        this.score += pts;
        this.camera.trauma = clamp(this.camera.trauma + 0.30, 0, 1);
        this.camera.chromaticBoost = clamp(this.camera.chromaticBoost + 0.65, 0, 1);
        this.audio.trigger("jump_pad", 1.2, this.elapsedSec);
        this._spawnSparks(r.x, r.y + 0.5, r.z, 24, activeBiome.accentColor, 8, 22);
        this.hud.pushCallout(`AERIAL LAUNCH +${pts}`, activeBiome.accentHex);
      }
    }

    // Glowing Momentum-Chain Ring collection across active segments
    for (let idx = segIdx - 1; idx <= segIdx + 1; idx++) {
      const s = this.segmentMap.get(idx);
      if (!s) continue;
      for (const ring of s.rings) {
        if (ring.collected) continue;
        const rx = this.trackCenterX(ring.z) + ring.offsetX;
        const ry = this.trackCenterY(ring.z) + ring.offsetY;
        const d = Math.hypot(r.x - rx, (r.y + 1.0) - ry, r.z - ring.z);
        if (d <= tr.ringCollectRadius) {
          ring.collected = true;
          this.ringsCleared++;
          r.boostTimer = pCfg.ringBoostDurationSec;
          r.speed = Math.min(pCfg.maxBoostSpeed, r.speed + pCfg.ringBoostSpeedBonus);
          r.momentum = Math.min(pCfg.momentumMax, r.momentum + pCfg.momentumGainRing);
          this.combo = Math.min(pCfg.maxCombo, this.combo + 1);
          this.comboTimer = pCfg.comboWindowSec;
          const pts = pCfg.ringScore * this.combo;
          this.score += pts;
          this.camera.chromaticBoost = clamp(this.camera.chromaticBoost + 0.55, 0, 1);
          this.camera.trauma = clamp(this.camera.trauma + 0.16, 0, 1);
          this.audio.trigger("ring", 1.1, this.elapsedSec);
          this._spawnSparks(rx, ry, ring.z, 22, activeBiome.accentColor, 7, 20);
          this.hud.pushCallout(`MOMENTUM CHAIN x${this.combo}  +${pts}`, activeBiome.accentHex);
        }
      }
    }

    // Safety recovery if manual player falls off the abyss
    if (r.y < trackY + pCfg.fallResetY) {
      r.x = trackX;
      r.y = trackY + 3.2;
      r.vx = 0;
      r.vy = 4.0;
      r.wallRunSide = 0;
      this.combo = 1;
      this.hud.pushCallout("PHASE RECOVERED", this.cfg.hud.accentGold);
    }

    // Distance velocity score
    this.score += (r.z - prevZ) * pCfg.distanceScorePerUnit;

    // Cyber-runner kinematics (stride, glider wing deploy, banking roll)
    const speedNorm = clamp((r.speed - pCfg.baseSpeed) / Math.max(1, pCfg.maxBoostSpeed - pCfg.baseSpeed), 0, 1.25);
    const strideFreq = rigCfg.strideFreqBase + r.speed * rigCfg.strideFreqSpeedScale;
    if (r.grounded || r.wallRunSide !== 0) {
      r.stridePhase += dt * strideFreq;
    } else {
      r.stridePhase += dt * 4.5;
    }
    const wantGlider = !r.grounded && r.wallRunSide === 0 && (r.y > trackY + 2.4 || r.vy < rigCfg.gliderDeployVyThreshold);
    r.gliderDeploy = damp(r.gliderDeploy, wantGlider ? 1.0 : 0.0, 10.5, dt);

    const targetRunnerRoll = r.wallRunSide !== 0
      ? -r.wallRunSide * 0.72
      : clamp(-r.vx * 0.025, -0.42, 0.42);
    r.leanRoll = damp(r.leanRoll, targetRunnerRoll, 12.0, dt);

    if (r.wallRunSide !== 0) r.stateLabel = "WALL-RUN";
    else if (r.gliderDeploy > 0.45) r.stateLabel = "AERO GLIDE";
    else if (r.boostTimer > 0 || r.overdriveActive) r.stateLabel = "OVERDRIVE";
    else if (!r.grounded) r.stateLabel = "AIR FLOW";
    else r.stateLabel = "SPRINT";

    // Dual glowing energy trail history
    this.trailHistory.unshift({ x: r.x, y: r.y + 1.05, z: r.z, roll: r.leanRoll, glider: r.gliderDeploy });
    if (this.trailHistory.length > rigCfg.hoverTrailSegments) {
      this.trailHistory.pop();
    }

    // Update sparks
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= 14.0 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
    }

    // Dynamic Speed-Warped FOV + Wall-Run Banking Camera Spring
    const targetFov = clamp(
      camCfg.baseFovDeg + (r.speed - pCfg.baseSpeed) * camCfg.speedFovFactor + (r.boostTimer > 0 ? 7.5 : 0),
      camCfg.baseFovDeg,
      camCfg.maxFovDeg
    );
    this.camera.fovDeg = damp(this.camera.fovDeg, targetFov, camCfg.fovLerpRate, dt);

    const targetCamRoll = r.wallRunSide !== 0
      ? -r.wallRunSide * camCfg.wallBankRollRad
      : clamp(-steerInput * camCfg.steerRollRad, -camCfg.steerRollRad, camCfg.steerRollRad);
    this.camera.roll = damp(this.camera.roll, targetCamRoll, camCfg.rollLerpRate, dt);
    Vec3.set(this.camera.up, Math.sin(this.camera.roll), Math.cos(this.camera.roll), 0);

    const backDist = camCfg.followBack + speedNorm * camCfg.followBoostBackDelta;
    const eyeX = r.x - r.vx * 0.055;
    const eyeY = r.y + camCfg.followUp + (r.gliderDeploy * 0.65);
    const eyeZ = r.z - backDist;
    this.camera.eye[0] = damp(this.camera.eye[0], eyeX, camCfg.springPosRate, dt);
    this.camera.eye[1] = damp(this.camera.eye[1], eyeY, camCfg.springPosRate, dt);
    this.camera.eye[2] = eyeZ; // Lock Z tightly so ultra-fast runner stays crisply framed

    const lookZ = r.z + camCfg.lookAheadDist;
    const lookX = lerp(r.x, this.trackCenterX(lookZ), 0.45);
    const lookY = lerp(r.y + camCfg.lookUpOffset, this.trackCenterY(lookZ) + 2.2, 0.35);
    this.camera.target[0] = damp(this.camera.target[0], lookX, camCfg.springTargetRate, dt);
    this.camera.target[1] = damp(this.camera.target[1], lookY, camCfg.springTargetRate, dt);
    this.camera.target[2] = lookZ;
  }

  _submitRunnerRig(biomeIdx, accentColor) {
    const r = this.runner;
    const rigCfg = this.cfg.runnerRig;
    const ren = this.renderer;

    const bounce = r.grounded ? Math.abs(Math.sin(r.stridePhase)) * 0.16 : 0;
    const pitch = r.gliderDeploy > 0.3 ? 0.42 : (rigCfg.leanForwardFactor + (r.boostTimer > 0 ? 0.12 : 0));
    const rootMat = Mat4.create();
    Mat4.fromTranslationRotationScale(
      rootMat,
      r.x, r.y + 1.02 + bounce, r.z,
      pitch, 0, r.leanRoll,
      1.05, 1.05, 1.05
    );

    const boostGlow = r.boostTimer > 0 || r.overdriveActive ? 0.55 : 0.12;
    ren.submitInstance(biomeIdx, "runnerTorso", rootMat, [0.96, 0.98, 1.0], boostGlow, 0.35, 0.22, 0.0, 0.12);

    // Articulated sprinting / wall-running / gliding legs & arms
    const legA = r.gliderDeploy > 0.45 ? -0.45 : Math.sin(r.stridePhase) * rigCfg.legSwingAmp;
    const legB = r.gliderDeploy > 0.45 ? -0.25 : -Math.sin(r.stridePhase) * rigCfg.legSwingAmp;
    const armA = r.gliderDeploy > 0.45 ? 0.55 : -Math.sin(r.stridePhase) * rigCfg.armSwingAmp;
    const armB = r.gliderDeploy > 0.45 ? 0.55 : Math.sin(r.stridePhase) * rigCfg.armSwingAmp;

    const limbs = [
      { x: -0.17, y: -0.18, z: 0, rx: legA, s: 1.0 },
      { x: 0.17, y: -0.18, z: 0, rx: legB, s: 1.0 },
      { x: -0.34, y: 0.34, z: 0, rx: armA, s: 0.78 },
      { x: 0.34, y: 0.34, z: 0, rx: armB, s: 0.78 }
    ];
    for (const lb of limbs) {
      const m = Mat4.create();
      Mat4.fromTranslationRotationScale(this._localMat, lb.x, lb.y, lb.z, lb.rx, 0, 0, lb.s, lb.s, lb.s);
      Mat4.multiply(m, rootMat, this._localMat);
      ren.submitInstance(biomeIdx, "runnerLimb", m, accentColor, boostGlow, 0.55, 0.28, 0.0, 0.08);
    }

    // Deployable Luminous Energy Glider Wings (smoothly unfold during aerial leaps & boost!)
    const wingSpan = (0.36 + r.gliderDeploy * rigCfg.gliderSpan * 0.65) + (r.boostTimer > 0 ? 0.45 : 0);
    for (const side of [-1, 1]) {
      const m = Mat4.create();
      Mat4.fromTranslationRotationScale(
        this._localMat,
        side * 0.22, 0.34, -0.16,
        0.08, side < 0 ? Math.PI : 0, side * (-0.12 + r.gliderDeploy * 0.16),
        wingSpan, 1.0, 1.0 + r.gliderDeploy * 0.45
      );
      Mat4.multiply(m, rootMat, this._localMat);
      ren.submitInstance(biomeIdx, "gliderWing", m, accentColor, 0.85 + r.gliderDeploy * 0.65, 0.1, 0.15, 0.0, 0.18);
    }

    // Dual glowing wingtip / shoulder momentum trail ribbons
    for (let i = 1; i < this.trailHistory.length; i++) {
      const tPt = this.trailHistory[i];
      const fade = 1.0 - i / this.trailHistory.length;
      const spread = 0.42 + tPt.glider * 1.45;
      for (const side of [-1, 1]) {
        const tx = tPt.x + side * spread * Math.cos(tPt.roll);
        const ty = tPt.y + 0.18 + side * spread * Math.sin(tPt.roll);
        Mat4.fromTranslationRotationScale(
          this._scratchMat,
          tx, ty, tPt.z,
          Math.PI * 0.5, 0, 0,
          0.16 * fade, 1.15, 0.16 * fade
        );
        ren.submitInstance(biomeIdx, "shard", Mat4.copy(Mat4.create(), this._scratchMat), accentColor, 1.5 * fade, 0.0, 0.2, 0.0, 0.0);
      }
    }
  }

  _renderFrame() {
    const ren = this.renderer;
    const tr = this.cfg.track;
    const camCfg = this.cfg.camera;
    const pCfg = this.cfg.parkourPhysics;
    const t = this.elapsedSec;
    const envState = this._computeBlendedEnvironment();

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

    ren.beginFrame();

    // Submit all visible multi-biome track segments, walls, arches, spires, pads, and rings
    for (const seg of this.segmentMap.values()) {
      const b = this.biomes[seg.biomeIdx];

      // 1. Track Deck
      if (seg.hasDeck) {
        Mat4.fromTranslationRotationScale(
          this._scratchMat,
          seg.cx, seg.cy, seg.zMid,
          0, seg.yaw, 0,
          seg.deckWidth, tr.deckThickness, tr.segmentLength * 1.03
        );
        ren.submitInstance(
          seg.biomeIdx, "deck", Mat4.copy(Mat4.create(), this._scratchMat),
          b.deckTint, 0.0, b.deckMetallic, b.deckRoughness, b.deckTexMix, 0.0
        );
      }

      // 2. Tilted Wall-Run Panel
      if (seg.wallSide !== 0) {
        const wallX = seg.cx + seg.wallSide * (seg.deckWidth * 0.5 + 0.55);
        const wallY = seg.cy + tr.wallPanelHeight * 0.5 + 0.35;
        const tilt = -seg.wallSide * tr.wallPanelTiltRad;
        Mat4.fromTranslationRotationScale(
          this._scratchMat,
          wallX, wallY, seg.zMid,
          0, seg.yaw, tilt,
          tr.wallPanelThickness, tr.wallPanelHeight, tr.segmentLength * 0.96
        );
        ren.submitInstance(
          seg.biomeIdx, "wallPanel", Mat4.copy(Mat4.create(), this._scratchMat),
          b.wallTint, 0.15, b.deckMetallic, b.deckRoughness * 0.9, b.deckTexMix, 0.12
        );
      }

      // 3. Launch Jump Pad
      if (seg.hasJumpPad) {
        Mat4.fromTranslationRotationScale(
          this._scratchMat,
          seg.cx + seg.padOffsetX, seg.cy + 0.05, seg.zMid,
          -0.14, seg.yaw, 0,
          tr.jumpPadHalfWidth * 2, 1.0, tr.jumpPadHalfLength * 2
        );
        ren.submitInstance(
          seg.biomeIdx, "jumpPad", Mat4.copy(Mat4.create(), this._scratchMat),
          b.padColor, 0.45, 0.4, 0.25, 0.0, 0.22
        );
      }

      // 4. Glowing Momentum-Chain Rings
      for (const ring of seg.rings) {
        if (ring.collected) continue;
        const rx = this.trackCenterX(ring.z) + ring.offsetX;
        const ry = this.trackCenterY(ring.z) + ring.offsetY + Math.sin(t * 3.8 + ring.z * 0.1) * 0.22;
        Mat4.fromTranslationRotationScale(
          this._scratchMat,
          rx, ry, ring.z,
          0, seg.yaw, t * 1.45 + ring.z * 0.05,
          tr.ringRadius, tr.ringRadius, tr.ringRadius
        );
        ren.submitInstance(
          seg.biomeIdx, "ring", Mat4.copy(Mat4.create(), this._scratchMat),
          b.ringColor, 0.55, 0.2, 0.15, 0.0, 0.18
        );
      }

      // 5. Biome-Signature Architectural Over-Arches / Gantries / Prism Portals
      if (seg.hasArch) {
        const archMesh = seg.biomeIdx === 0 ? "ceramicArch" : (seg.biomeIdx === 1 ? "titaniumGantry" : "ceramicArch");
        Mat4.fromTranslationRotationScale(
          this._scratchMat,
          seg.cx, seg.cy - 0.5, seg.zStart,
          0, seg.yaw, 0,
          seg.deckWidth * 0.5 + tr.archSpanMargin, tr.archHeight, tr.archHeight * 0.55
        );
        ren.submitInstance(
          seg.biomeIdx, archMesh, Mat4.copy(Mat4.create(), this._scratchMat),
          b.archTint, seg.biomeIdx === 2 ? 0.25 : 0.0, b.deckMetallic, b.deckRoughness, b.deckTexMix * 0.8, 0.06
        );
      }

      // 6. Flanking Sky-Sanctuary Obelisks / Orbital Canyon Towers / Volcanic Prism Spires
      for (const sp of seg.sideProps) {
        const propMesh = seg.biomeIdx === 2 ? "prismSpire" : "monolith";
        Mat4.fromTranslationRotationScale(
          this._scratchMat,
          sp.x, sp.y, sp.z,
          0, seg.biomeIdx === 2 ? sp.side * 0.35 : 0, seg.biomeIdx === 2 ? -sp.side * 0.12 : 0,
          sp.width, sp.height, sp.width
        );
        ren.submitInstance(
          seg.biomeIdx, propMesh, Mat4.copy(Mat4.create(), this._scratchMat),
          b.pillarTint, 0.0, b.deckMetallic, b.deckRoughness, b.deckTexMix, 0.08
        );
      }
    }

    // 7. Articulated Cyber-Runner / Glider Rig + Dual Energy Ribbon Trails
    this._submitRunnerRig(envState.biomeIdx, envState.accentColor);

    // 8. Kinetic Spark Shards
    for (const p of this.particles) {
      const k = 1.0 - p.life / p.maxLife;
      const s = p.scale * k;
      Mat4.fromTranslationRotationScale(this._scratchMat, p.x, p.y, p.z, 0, 0, 0, s, s * 2.2, s);
      ren.submitInstance(envState.biomeIdx, "shard", Mat4.copy(Mat4.create(), this._scratchMat), p.color, 1.8 * k, 0, 0.2, 0, 0);
    }

    const speedNorm = clamp((this.runner.speed - pCfg.baseSpeed) / Math.max(1, pCfg.maxBoostSpeed - pCfg.baseSpeed), 0, 1.25);
    ren.endFrame(renderCam, envState, t, speedNorm, this.camera.chromaticBoost);

    // Composite WebGL2 + Radial Velocity Speed Lines & HUD onto capture canvas
    const w = this.stageCanvas.width;
    const h = this.stageCanvas.height;
    this.stageCtx.drawImage(this.glCanvas, 0, 0, w, h);

    const tel = this.getTelemetry();
    this.hud.draw(this.stageCtx, w, h, tel, {
      biomeIndex: envState.biomeIdx,
      biomeName: envState.biomeName,
      biomeAccentHex: envState.biomeAccentHex,
      biomeProgress: envState.biomeProgress,
      ringsCleared: this.ringsCleared,
      stateLabel: this.runner.stateLabel,
      displaySpeed: this.runner.speed * pCfg.speedDisplayScale,
      speedNorm,
      fovDeg: this.camera.fovDeg,
      momentumRatio: this.runner.momentum / Math.max(1, pCfg.momentumMax)
    });
  }

  getTelemetry() {
    const pCfg = this.cfg.parkourPhysics;
    return {
      gameId: this.gameId,
      title: this.title,
      engine: "teleion-velocity-worlds-webgl2",
      autopilot: this.autopilot,
      frame: this.frame,
      elapsedSec: Math.round(this.elapsedSec * 1000) / 1000,
      fps: Math.round(this.fps * 10) / 10,
      score: Math.round(this.score),
      combo: Math.max(1, Math.round(this.combo)),
      health: 100,
      waveOrLap: this.biomeTransitions + 1,
      speedOrKills: Math.round(this.runner.speed * pCfg.speedDisplayScale),
      biomeIndex: this.currentBiomeIdx,
      biomeName: this.biomes[this.currentBiomeIdx].name,
      ringsCleared: this.ringsCleared,
      fovDeg: Math.round(this.camera.fovDeg * 10) / 10,
      entities: this.segmentMap.size * 5 + this.particles.length,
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

export async function bootVelocityWorldsGame(options) {
  const [gridResp, cartResp] = await Promise.all([
    fetch(options.gridUrl || "../../config/worlds_fox_velocity_grid.json"),
    fetch(options.cartridgeUrl || "./cartridge.json")
  ]);
  if (!gridResp.ok) throw new Error(`Failed loading worlds grid: ${gridResp.status}`);
  if (!cartResp.ok) throw new Error(`Failed loading cartridge: ${cartResp.status}`);
  const [gridJson, cartridge] = await Promise.all([gridResp.json(), cartResp.json()]);

  return new MomentumParkourKernel({
    gameId: options.gameId || cartridge.game_id,
    title: options.title || cartridge.title,
    gridJson,
    cartridge,
    stageCanvas: options.stageCanvas,
    glCanvas: options.glCanvas,
    overlayElement: options.overlayElement
  });
}
