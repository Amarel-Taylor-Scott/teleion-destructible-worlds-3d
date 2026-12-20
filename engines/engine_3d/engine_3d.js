/**
 * Teleion 3D Engine Kernel: FixedTimestepKernel, HUD Composite Overlay, Input Controller,
 * and Uniform Playtest & Recording Contract (window.__FORGE_GAME__).
 * Strictly domain-agnostic orchestration layer.
 */

import { Vec3, SeededPRNG, clamp, damp } from "./math3d.js";
import { ECSWorld, GridConfigResolver } from "./ecs.js";
import { SpatialHash3D } from "./physics3d.js";
import { WebGL2PBRRenderer } from "./renderer_webgl2.js";
import { ProceduralAudioSynth } from "./audio_synth.js";

export class HudOverlayRenderer {
  constructor(hudCfg) {
    this.cfg = hudCfg;
    this.callouts = [];
  }

  pushCallout(text, color = null) {
    const lifetime = this.cfg.calloutLifetime ?? 1.35;
    const maxCallouts = this.cfg.maxCallouts ?? 4;
    this.callouts.push({
      text,
      color: color || this.cfg.accentPrimary,
      age: 0,
      lifetime
    });
    if (this.callouts.length > maxCallouts) {
      this.callouts.shift();
    }
  }

  reset() {
    this.callouts.length = 0;
  }

  update(dt) {
    for (let i = this.callouts.length - 1; i >= 0; i--) {
      this.callouts[i].age += dt;
      if (this.callouts[i].age >= this.callouts[i].lifetime) {
        this.callouts.splice(i, 1);
      }
    }
  }

  _roundRectPath(ctx, x, y, w, h, r) {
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
    const accent = (hudState && hudState.accentPrimary) || c.accentPrimary;
    const accent2 = (hudState && hudState.accentSecondary) || c.accentSecondary;

    ctx.save();

    // ---- Top-Left: Title Badge + Mode Pill + Engine Telemetry ----
    const badgeW = 312;
    const badgeH = 74;
    this._roundRectPath(ctx, pad, pad, badgeW, badgeH, 10);
    ctx.fillStyle = c.panelBg;
    ctx.fill();
    ctx.strokeStyle = c.panelBorder;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Accent bar on left edge
    ctx.fillStyle = accent;
    ctx.fillRect(pad + 8, pad + 10, 4, badgeH - 20);

    // Title
    ctx.font = `700 18px ${c.fontDisplay}`;
    ctx.fillStyle = "#f2f7ff";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(telemetry.title, pad + 22, pad + 11);

    // Mode pill
    const pillText = telemetry.autopilot ? "LIVE AI PILOT" : "MANUAL CONTROL";
    const pillColor = telemetry.autopilot ? c.accentSuccess : c.accentGold;
    const pillX = pad + 22;
    const pillY = pad + 38;
    const pillW = telemetry.autopilot ? 116 : 136;
    this._roundRectPath(ctx, pillX, pillY, pillW, 22, 11);
    ctx.fillStyle = telemetry.autopilot ? "rgba(54, 245, 158, 0.16)" : "rgba(255, 190, 59, 0.16)";
    ctx.fill();
    ctx.strokeStyle = pillColor;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Animated pulse dot
    const pulseAlpha = 0.55 + 0.45 * Math.sin(telemetry.elapsedSec * 6.5);
    ctx.beginPath();
    ctx.arc(pillX + 12, pillY + 11, 3.8, 0, Math.PI * 2);
    ctx.fillStyle = pillColor;
    ctx.globalAlpha = pulseAlpha;
    ctx.fill();
    ctx.globalAlpha = 1.0;

    ctx.font = `700 10.5px ${c.fontMono}`;
    ctx.fillStyle = pillColor;
    ctx.textBaseline = "middle";
    ctx.fillText(pillText, pillX + 22, pillY + 11.5);

    // Micro FPS / Draws readout
    ctx.font = `600 10.5px ${c.fontMono}`;
    ctx.fillStyle = "rgba(195, 218, 255, 0.85)";
    ctx.fillText(`${Math.round(telemetry.fps)} FPS | ${telemetry.drawCalls} DC`, pillX + pillW + 10, pillY + 11.5);

    // ---- Top-Center: Score + Combo + Wave/Lap Pill ----
    const centerW = 294;
    const centerH = 74;
    const centerX = Math.round((width - centerW) * 0.5);
    this._roundRectPath(ctx, centerX, pad, centerW, centerH, 10);
    ctx.fillStyle = c.panelBg;
    ctx.fill();
    ctx.strokeStyle = c.panelBorder;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.font = `600 10px ${c.fontMono}`;
    ctx.fillStyle = "rgba(154, 198, 255, 0.78)";
    ctx.fillText("SCORE", centerX + centerW * 0.5, pad + 8);

    ctx.font = `800 28px ${c.fontMono}`;
    ctx.fillStyle = "#ffffff";
    ctx.fillText(Math.floor(telemetry.score).toLocaleString("en-US"), centerX + centerW * 0.5, pad + 21);

    const subLabel = hudState && hudState.primaryMetricLabel ? hudState.primaryMetricLabel : "STAGE";
    const subVal = hudState && hudState.primaryMetricValue !== undefined
      ? hudState.primaryMetricValue
      : `${telemetry.waveOrLap}`;
    ctx.font = `700 11px ${c.fontMono}`;
    ctx.fillStyle = accent;
    ctx.fillText(`${subLabel} ${subVal}   |   COMBO x${Math.max(1, Math.floor(telemetry.combo))}`, centerX + centerW * 0.5, pad + 53);

    // ---- Top-Right: Speed / Kills Secondary Metric Card ----
    const rightW = 204;
    const rightH = 74;
    const rightX = width - pad - rightW;
    this._roundRectPath(ctx, rightX, pad, rightW, rightH, 10);
    ctx.fillStyle = c.panelBg;
    ctx.fill();
    ctx.strokeStyle = c.panelBorder;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    const secLabel = (hudState && hudState.secondaryMetricLabel) || "VELOCITY";
    const secValue = (hudState && hudState.secondaryMetricValue) || `${Math.round(telemetry.speedOrKills)}`;
    const secUnit = (hudState && hudState.secondaryMetricUnit) || "";
    ctx.textAlign = "right";
    ctx.font = `600 10px ${c.fontMono}`;
    ctx.fillStyle = "rgba(154, 198, 255, 0.78)";
    ctx.fillText(secLabel, rightX + rightW - 16, pad + 10);

    ctx.font = `800 26px ${c.fontMono}`;
    ctx.fillStyle = accent2;
    ctx.fillText(`${secValue}`, rightX + rightW - 16, pad + 24);

    if (secUnit) {
      ctx.font = `600 11px ${c.fontMono}`;
      ctx.fillStyle = "rgba(220, 232, 255, 0.75)";
      ctx.fillText(secUnit, rightX + rightW - 16, pad + 53);
    }

    // ---- Bottom-Left: Segmented Shield / Health + Energy / Ability Bars + Controls ----
    const controlsText = (hudState && hudState.controlsHint) || "[P] AI Pilot   [R] Reset";
    ctx.font = `600 9.5px ${c.fontMono}`;
    const hintW = Math.ceil(ctx.measureText(controlsText).width);
    const barBoxW = Math.max(284, hintW + 32);
    const barBoxH = 100;
    const barBoxY = height - pad - barBoxH;
    this._roundRectPath(ctx, pad, barBoxY, barBoxW, barBoxH, 10);
    ctx.fillStyle = c.panelBg;
    ctx.fill();
    ctx.strokeStyle = c.panelBorder;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    const drawBar = (label, ratio, y, fillHex) => {
      const bx = pad + 14;
      const bw = barBoxW - 28;
      const bh = c.barHeight ?? 11;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.font = `700 10px ${c.fontMono}`;
      ctx.fillStyle = "rgba(205, 224, 255, 0.85)";
      ctx.fillText(label, bx, y);

      ctx.textAlign = "right";
      ctx.fillStyle = fillHex;
      ctx.fillText(`${Math.round(clamp(ratio, 0, 1) * 100)}%`, bx + bw, y);

      const trackY = y + 14;
      ctx.fillStyle = "rgba(255, 255, 255, 0.11)";
      this._roundRectPath(ctx, bx, trackY, bw, bh, 4);
      ctx.fill();

      const fillW = Math.max(0, bw * clamp(ratio, 0, 1));
      if (fillW > 1) {
        ctx.fillStyle = fillHex;
        this._roundRectPath(ctx, bx, trackY, fillW, bh, 4);
        ctx.fill();
      }
    };

    const healthRatio = clamp((hudState && hudState.healthRatio !== undefined) ? hudState.healthRatio : (telemetry.health / 100), 0, 1);
    const energyRatio = clamp((hudState && hudState.energyRatio !== undefined) ? hudState.energyRatio : 1, 0, 1);
    const healthLabel = (hudState && hudState.healthLabel) || "INTEGRITY";
    const energyLabel = (hudState && hudState.energyLabel) || "BOOST CHARGE";
    const healthCol = healthRatio > 0.35 ? c.accentSuccess : c.accentDanger;

    drawBar(healthLabel, healthRatio, barBoxY + 12, healthCol);
    drawBar(energyLabel, energyRatio, barBoxY + 46, accent);

    // Compact controls legend
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.font = `600 9.5px ${c.fontMono}`;
    ctx.fillStyle = "rgba(175, 200, 236, 0.76)";
    ctx.fillText(controlsText, pad + 14, barBoxY + 80);

    // ---- Bottom-Right: Circular Tactical Radar / Spline Minimap ----
    const radR = c.radarRadius ?? 66;
    const radCx = width - pad - radR - 8;
    const radCy = height - pad - radR - 8;

    ctx.save();
    ctx.beginPath();
    ctx.arc(radCx, radCy, radR + 5, 0, Math.PI * 2);
    ctx.fillStyle = c.panelBg;
    ctx.fill();
    ctx.strokeStyle = c.panelBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Inner radar rings & crosshairs
    ctx.beginPath();
    ctx.arc(radCx, radCy, radR, 0, Math.PI * 2);
    ctx.clip();

    ctx.strokeStyle = "rgba(56, 232, 255, 0.16)";
    ctx.lineWidth = 1;
    for (const frac of [0.35, 0.7]) {
      ctx.beginPath();
      ctx.arc(radCx, radCy, radR * frac, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(radCx - radR, radCy);
    ctx.lineTo(radCx + radR, radCy);
    ctx.moveTo(radCx, radCy - radR);
    ctx.lineTo(radCx, radCy + radR);
    ctx.stroke();

    // Rotating tactical sweep wedge
    const sweepAngle = (telemetry.elapsedSec * 1.6) % (Math.PI * 2);
    ctx.beginPath();
    ctx.moveTo(radCx, radCy);
    ctx.arc(radCx, radCy, radR, sweepAngle, sweepAngle + 0.42);
    ctx.closePath();
    ctx.fillStyle = "rgba(56, 232, 255, 0.08)";
    ctx.fill();

    // Delegate custom radar contents (track spline / arena entities)
    if (hudState && typeof hudState.drawRadar === "function") {
      hudState.drawRadar(ctx, radCx, radCy, radR);
    }
    ctx.restore();

    // ---- Center-Top Kinetic Event Callouts ----
    for (let i = 0; i < this.callouts.length; i++) {
      const item = this.callouts[i];
      const norm = clamp(item.age / item.lifetime, 0, 1);
      const alpha = norm < 0.15 ? norm / 0.15 : (1 - smoothDecay(norm));
      const yPos = pad + 104 + i * 24 - norm * 12;
      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `800 15px ${c.fontDisplay}`;
      ctx.fillStyle = "#040814";
      ctx.fillText(item.text, width * 0.5 + 1.5, yPos + 1.5);
      ctx.fillStyle = item.color;
      ctx.fillText(item.text, width * 0.5, yPos);
      ctx.restore();
    }

    ctx.restore();
  }
}

function smoothDecay(t) {
  const s = clamp((t - 0.55) / 0.45, 0, 1);
  return s * s;
}

/**
 * Fixed-timestep deterministic simulation kernel with live HUD compositing and uniform contract binding.
 */
export class FixedTimestepKernel {
  constructor(options) {
    this.gameId = options.gameId;
    this.title = options.title;
    this.engineGrid = options.engineGrid;
    this.cartridge = options.cartridge;
    this.stageCanvas = options.stageCanvas;
    this.glCanvas = options.glCanvas;
    this.overlayElement = options.overlayElement || null;
    this.callbacks = options.callbacks;

    const resolved = GridConfigResolver.resolve(
      this.engineGrid,
      this.cartridge.engine_grid_cell || null,
      this.cartridge.engine_overrides || null
    );
    this.gridCellName = resolved.cellName;
    this.config = resolved.config;

    const vw = this.config.viewport.width;
    const vh = this.config.viewport.height;
    this.stageCanvas.width = vw;
    this.stageCanvas.height = vh;
    this.glCanvas.width = vw;
    this.glCanvas.height = vh;
    this.stageCtx = this.stageCanvas.getContext("2d", { alpha: false });

    this.ecs = new ECSWorld();
    this.spatialHash = new SpatialHash3D(this.config.spatial.hashCellSize);
    this.renderer = new WebGL2PBRRenderer(this.glCanvas, this.config);
    this.audio = new ProceduralAudioSynth(this.config.audio);
    this.hud = new HudOverlayRenderer(this.config.hud);

    // URL parameter parsing (?autopilot=1&seed=42)
    const params = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
    const paramAuto = params.get("autopilot");
    const paramSeed = params.get("seed");

    this.seed = paramSeed !== null && Number.isFinite(Number(paramSeed))
      ? Number(paramSeed)
      : (this.cartridge.default_seed ?? 42);
    this.rng = new SeededPRNG(this.seed);

    this.autopilot = paramAuto === "1" || paramAuto === "true";
    this.started = this.autopilot;
    this.status = this.started ? "running" : "ready";

    // Timing & telemetry state
    this.frame = 0;
    this.elapsedSec = 0;
    this.fps = this.config.timing.defaultFps ?? 60;
    this._accumulator = 0;
    this._lastRafMs = 0;
    this._rafId = 0;

    // Camera rig state
    this.camera = {
      eye: Vec3.create(0, 12, -20),
      target: Vec3.create(0, 2, 0),
      up: Vec3.create(0, 1, 0),
      fovDeg: this.config.camera.fovDeg,
      near: this.config.camera.near,
      far: this.config.camera.far,
      trauma: 0,
      chromaticBoost: 0
    };

    // Input state
    this.input = {
      keys: new Set(),
      mouseNormX: 0,
      mouseNormY: 0,
      mouseDown: false
    };

    this._bindInputListeners();
    this._bindOverlay();
    this._registerGlobalContract();

    this.reset(this.seed);
    this._syncOverlayVisibility();
    this._startLoop();
  }

  _bindInputListeners() {
    if (typeof window === "undefined") return;
    window.addEventListener("keydown", (e) => {
      this.audio.unlock();
      const code = e.code;
      this.input.keys.add(code);
      if (code === "KeyP") {
        this.setAutopilot(!this.autopilot);
      } else if (code === "KeyR") {
        this.reset(this.seed);
      } else if (!this.started && (code === "Space" || code === "Enter")) {
        this.startPlay(false);
      }
    });
    window.addEventListener("keyup", (e) => {
      this.input.keys.delete(e.code);
    });
    this.stageCanvas.addEventListener("pointermove", (e) => {
      const rect = this.stageCanvas.getBoundingClientRect();
      this.input.mouseNormX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      this.input.mouseNormY = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
    });
    this.stageCanvas.addEventListener("pointerdown", () => {
      this.audio.unlock();
      this.input.mouseDown = true;
    });
    window.addEventListener("pointerup", () => {
      this.input.mouseDown = false;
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
    if (this.started) {
      this.overlayElement.style.display = "none";
    } else {
      this.overlayElement.style.display = "flex";
    }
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
      this.autopilot ? "AI PILOT ENGAGED" : "MANUAL CONTROL ACTIVE",
      this.autopilot ? this.config.hud.accentSuccess : this.config.hud.accentGold
    );
  }

  addTrauma(amount) {
    this.camera.trauma = clamp(this.camera.trauma + amount, 0, 1.0);
  }

  emitAudio(type, intensity = 1.0) {
    this.audio.trigger(type, intensity, this.elapsedSec);
  }

  reset(newSeed) {
    if (newSeed !== undefined && Number.isFinite(Number(newSeed))) {
      this.seed = Number(newSeed);
    }
    this.rng.setSeed(this.seed);
    this.ecs.clear();
    this.spatialHash.clear();
    this.audio.resetEvents();
    this.hud.reset();
    this.frame = 0;
    this.elapsedSec = 0;
    this._accumulator = 0;
    this.camera.trauma = 0;
    this.camera.chromaticBoost = 0;
    this.camera.fovDeg = this.config.camera.fovDeg;
    if (this.started) {
      this.status = "running";
    }
    if (this.callbacks && typeof this.callbacks.onReset === "function") {
      this.callbacks.onReset(this);
    }
  }

  getTelemetry() {
    const gStats = (this.callbacks && typeof this.callbacks.getStats === "function")
      ? this.callbacks.getStats(this)
      : {};
    return {
      gameId: this.gameId,
      title: this.title,
      engine: "teleion-webgl2-3d",
      autopilot: this.autopilot,
      frame: this.frame,
      elapsedSec: Math.round(this.elapsedSec * 1000) / 1000,
      fps: Math.round(this.fps * 10) / 10,
      score: Math.round(gStats.score ?? 0),
      combo: Math.max(1, Math.round(gStats.combo ?? 1)),
      health: Math.round(gStats.health ?? 100),
      waveOrLap: Math.round(gStats.waveOrLap ?? 1),
      speedOrKills: Math.round(gStats.speedOrKills ?? 0),
      entities: gStats.entities ?? this.ecs.countEntities(),
      drawCalls: this.renderer.lastDrawCalls,
      webglErrors: this.renderer.webglErrorCount,
      status: gStats.status || this.status,
      seed: this.seed
    };
  }

  _registerGlobalContract() {
    if (typeof window === "undefined") return;
    window.__FORGE_GAME__ = {
      setAutopilot: (enabled) => this.setAutopilot(enabled),
      reset: (seed) => this.reset(seed),
      getCaptureCanvas: () => this.stageCanvas,
      getTelemetry: () => this.getTelemetry(),
      getAudioEvents: () => this.audio.getEvents()
    };
  }

  _startLoop() {
    const stepFrame = (nowMs) => {
      if (this._lastRafMs === 0) {
        this._lastRafMs = nowMs;
      }
      const rawDt = Math.max(0.0001, (nowMs - this._lastRafMs) * 0.001);
      this._lastRafMs = nowMs;

      const instFps = clamp(1.0 / rawDt, 1, 240);
      const alpha = this.config.timing.fpsSmoothingAlpha ?? 0.14;
      this.fps = this.fps + (instFps - this.fps) * alpha;

      const clampedDt = Math.min(rawDt, this.config.timing.maxFrameDt);
      const fixedDt = this.config.timing.fixedDt;
      const maxSubSteps = this.config.timing.maxSubSteps;

      this._accumulator += clampedDt;
      let steps = 0;
      while (this._accumulator >= fixedDt && steps < maxSubSteps) {
        this._fixedUpdate(fixedDt);
        this._accumulator -= fixedDt;
        steps++;
      }

      this._renderFrame();
      this._rafId = window.requestAnimationFrame(stepFrame);
    };
    this._rafId = window.requestAnimationFrame(stepFrame);
  }

  _fixedUpdate(dt) {
    // Even while showing start overlay, gently animate camera preview without advancing game score
    if (!this.started) {
      if (this.callbacks && typeof this.callbacks.onIdlePreview === "function") {
        this.callbacks.onIdlePreview(this, dt);
      }
      return;
    }

    this.frame++;
    this.elapsedSec += dt;
    this.hud.update(dt);

    // Trauma decay
    const camCfg = this.config.camera;
    this.camera.trauma = Math.max(0, this.camera.trauma - camCfg.traumaDecayRate * dt);
    this.camera.chromaticBoost = damp(this.camera.chromaticBoost, 0, 5.5, dt);

    if (this.callbacks && typeof this.callbacks.onUpdate === "function") {
      this.callbacks.onUpdate(this, dt);
    }
  }

  _renderFrame() {
    const camCfg = this.config.camera;
    // Apply trauma shake to a render-time copy of camera so simulation camera stays smooth
    const shakeSq = this.camera.trauma * this.camera.trauma;
    const renderCam = {
      eye: Vec3.copy(Vec3.create(), this.camera.eye),
      target: Vec3.copy(Vec3.create(), this.camera.target),
      up: Vec3.copy(Vec3.create(), this.camera.up),
      fovDeg: this.camera.fovDeg,
      near: this.camera.near,
      far: this.camera.far
    };
    if (shakeSq > 0.0001) {
      const t = this.elapsedSec;
      const sx = Math.sin(t * camCfg.traumaFreqX) * camCfg.traumaShakePos * shakeSq;
      const sy = Math.cos(t * camCfg.traumaFreqY) * camCfg.traumaShakePos * shakeSq;
      renderCam.eye[0] += sx;
      renderCam.eye[1] += sy;
      renderCam.target[0] += sx * 0.45;
      renderCam.target[1] += sy * 0.45;
    }

    this.renderer.beginFrame();
    let postOverrides = { chromaticBoost: this.camera.chromaticBoost + shakeSq * 0.65 };
    let hudState = null;

    if (this.callbacks && typeof this.callbacks.onRender === "function") {
      const res = this.callbacks.onRender(this, this.renderer, renderCam);
      if (res && res.postOverrides) {
        postOverrides = { ...postOverrides, ...res.postOverrides };
      }
      if (res && res.hudState) {
        hudState = res.hudState;
      }
    }

    this.renderer.endFrame(renderCam, this.elapsedSec, postOverrides);

    // Composite WebGL2 3D output + crisp 2D tactical HUD onto single capture canvas
    const w = this.stageCanvas.width;
    const h = this.stageCanvas.height;
    this.stageCtx.drawImage(this.glCanvas, 0, 0, w, h);

    const telemetry = this.getTelemetry();
    this.hud.draw(this.stageCtx, w, h, telemetry, hudState);
  }
}

/**
 * Convenience loader fetching engine_3d_grid.json and game cartridge.json, then booting FixedTimestepKernel.
 */
export async function bootTeleion3DGame(options) {
  const [gridResp, cartResp] = await Promise.all([
    fetch(options.gridUrl || "../../config/engine_3d_grid.json"),
    fetch(options.cartridgeUrl || "./cartridge.json")
  ]);
  if (!gridResp.ok) throw new Error(`Failed loading engine grid: ${gridResp.status}`);
  if (!cartResp.ok) throw new Error(`Failed loading cartridge: ${cartResp.status}`);
  const [engineGrid, cartridge] = await Promise.all([gridResp.json(), cartResp.json()]);

  return new FixedTimestepKernel({
    gameId: options.gameId || cartridge.game_id,
    title: options.title || cartridge.title,
    engineGrid,
    cartridge,
    stageCanvas: options.stageCanvas,
    glCanvas: options.glCanvas,
    overlayElement: options.overlayElement,
    callbacks: options.callbacks
  });
}
