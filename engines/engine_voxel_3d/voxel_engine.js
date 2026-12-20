/**
 * Domain-agnostic fixed-timestep Voxel 3D Engine Kernel.
 * Composites WebGL2 scene + 2D tactical HUD onto a single capture canvas
 * and exposes the uniform window.__FORGE_GAME__ automation contract.
 */

import { SeededRng, Vec3, clamp } from "./math_voxel.js";
import { VoxelVolume } from "./voxel_volume.js";
import { ChunkMesher } from "./chunk_mesher.js";
import { VoxelWebGL2Renderer } from "./renderer_voxel_gl2.js";
import { ProceduralAudioBus } from "./audio_voxel.js";

export class VoxelGridEngine {
  constructor(options) {
    this.gameId = options.gameId;
    this.title = options.title;
    this.gridCell = options.gridCell;
    this.cartridge = options.cartridge;
    this.callbacks = options.callbacks;

    const disp = this.gridCell.display;
    const timing = this.gridCell.timing;
    const vCfg = this.gridCell.voxel3d;

    this.stageCanvas = options.stageCanvas;
    this.stageCanvas.width = disp.canvasWidth;
    this.stageCanvas.height = disp.canvasHeight;
    this.stageCtx = this.stageCanvas.getContext("2d");

    this.glCanvas = document.createElement("canvas");
    this.glCanvas.width = disp.canvasWidth;
    this.glCanvas.height = disp.canvasHeight;

    this.overlayElement = options.overlayElement || null;

    const params = new URLSearchParams(window.location.search);
    const autoParam = params.get("autopilot");
    const seedParam = params.get("seed");

    this.seed = seedParam !== null && Number.isFinite(Number(seedParam))
      ? Number(seedParam)
      : timing.defaultSeed;
    this.autopilot = autoParam === "1" || autoParam === "true";
    this.started = this.autopilot;
    this.status = this.started ? "running" : "title";

    this.fixedDt = 1 / timing.fixedStepHz;
    this.maxFrameDeltaSec = timing.maxFrameDeltaSec;
    this.maxSubSteps = timing.maxSubSteps;
    this.fpsSmoothingAlpha = timing.fpsSmoothingAlpha;

    this.frame = 0;
    this.elapsedSec = 0;
    this.fps = timing.fixedStepHz;
    this._accumulator = 0;
    this._lastRafMs = 0;

    this.rng = new SeededRng(this.seed);
    this.audio = new ProceduralAudioBus(this.gridCell.audio);
    this.volume = new VoxelVolume(vCfg.volume, this.cartridge.materials);
    this.mesher = new ChunkMesher(vCfg.lighting);
    this.renderer = new VoxelWebGL2Renderer(this.glCanvas, vCfg.lighting);

    this.camera = {
      eye: Vec3.create(0, 22, 0),
      target: Vec3.create(10, 20, 10),
      up: Vec3.create(0, 1, 0),
      fovDeg: vCfg.camera.fovDeg,
      nearPlane: vCfg.camera.nearPlane,
      farPlane: vCfg.camera.farPlane,
      trauma: 0
    };

    this.input = {
      keys: new Set(),
      mouseButtons: new Set(),
      mouseDeltaX: 0,
      mouseDeltaY: 0,
      mouseX: disp.canvasWidth * 0.5,
      mouseY: disp.canvasHeight * 0.5,
      leftClicked: false,
      rightClicked: false
    };

    this._bindInputs();
    this._syncOverlay();
    this._registerGlobalContract();

    this.reset(this.seed);
    this._startLoop();
  }

  _bindInputs() {
    window.addEventListener("keydown", (e) => {
      const code = e.code;
      this.input.keys.add(code);
      if (code === "KeyP") {
        this.setAutopilot(!this.autopilot);
      } else if (code === "KeyR") {
        this.reset(this.seed + 1);
      } else if (!this.started && (code === "Space" || code === "Enter")) {
        this.startManual();
      }
    });

    window.addEventListener("keyup", (e) => {
      this.input.keys.delete(e.code);
    });

    this.stageCanvas.addEventListener("mousedown", (e) => {
      this.audio.unlock();
      if (!this.started) {
        this.startManual();
        return;
      }
      this.input.mouseButtons.add(e.button);
      if (e.button === 0) this.input.leftClicked = true;
      if (e.button === 2) this.input.rightClicked = true;
    });

    window.addEventListener("mouseup", (e) => {
      this.input.mouseButtons.delete(e.button);
    });

    this.stageCanvas.addEventListener("contextmenu", (e) => e.preventDefault());

    window.addEventListener("mousemove", (e) => {
      const rect = this.stageCanvas.getBoundingClientRect();
      this.input.mouseX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * this.stageCanvas.width;
      this.input.mouseY = ((e.clientY - rect.top) / Math.max(1, rect.height)) * this.stageCanvas.height;
      if (document.pointerLockElement === this.stageCanvas || this.input.mouseButtons.has(0) || this.input.mouseButtons.has(2)) {
        this.input.mouseDeltaX += e.movementX || 0;
        this.input.mouseDeltaY += e.movementY || 0;
      }
    });
  }

  startManual() {
    this.audio.unlock();
    this.started = true;
    this.status = "running";
    this._syncOverlay();
  }

  setAutopilot(enabled) {
    this.autopilot = Boolean(enabled);
    if (this.autopilot) {
      this.started = true;
      this.status = "running";
    }
    this._syncOverlay();
  }

  _syncOverlay() {
    if (!this.overlayElement) return;
    this.overlayElement.style.display = this.started ? "none" : "flex";
  }

  addTrauma(amount) {
    this.camera.trauma = clamp(this.camera.trauma + amount, 0, 1);
  }

  emitAudio(type, intensity = 1.0) {
    this.audio.trigger(type, intensity, this.elapsedSec);
  }

  rebuildDirtyChunks(maxPerFrame = 64) {
    let built = 0;
    for (const key of Array.from(this.volume.dirtyChunks)) {
      const chunk = this.volume.chunks.get(key);
      if (chunk) {
        const mesh = this.mesher.buildChunkMesh(this.volume, chunk);
        this.renderer.uploadChunkMesh(key, mesh);
      }
      this.volume.dirtyChunks.delete(key);
      built++;
      if (built >= maxPerFrame) break;
    }
    return built;
  }

  reset(newSeed) {
    if (newSeed !== undefined && Number.isFinite(Number(newSeed))) {
      this.seed = Number(newSeed);
    }
    this.rng.setSeed(this.seed);
    this.audio.resetEvents();
    this.volume.clearAll();
    this.frame = 0;
    this.elapsedSec = 0;
    this._accumulator = 0;
    this.camera.trauma = 0;
    if (this.started) {
      this.status = "running";
    }
    if (this.callbacks && typeof this.callbacks.onReset === "function") {
      this.callbacks.onReset(this);
    }
    this.volume.markAllDirty();
    this.rebuildDirtyChunks(999);
  }

  getTelemetry() {
    const stats = (this.callbacks && typeof this.callbacks.getStats === "function")
      ? this.callbacks.getStats(this)
      : {};
    return {
      gameId: this.gameId,
      title: this.title,
      engine: "teleion-voxel-webgl2",
      autopilot: this.autopilot,
      frame: this.frame,
      elapsedSec: Math.round(this.elapsedSec * 1000) / 1000,
      fps: Math.round(this.fps * 10) / 10,
      score: Math.round(stats.score || 0),
      combo: Math.max(1, Math.round(stats.combo || 1)),
      health: Math.round(stats.health ?? 100),
      waveOrLap: Math.round(stats.waveOrLap || 1),
      speedOrKills: Math.round(stats.speedOrKills || 0),
      entities: Math.round(stats.entities || 0),
      drawCalls: this.renderer.lastDrawCalls,
      webglErrors: this.renderer.webglErrorCount,
      status: stats.status || this.status,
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
    const step = (nowMs) => {
      if (this._lastRafMs === 0) this._lastRafMs = nowMs;
      const rawDt = Math.max(0.0001, (nowMs - this._lastRafMs) * 0.001);
      this._lastRafMs = nowMs;

      const instFps = clamp(1 / rawDt, 1, 240);
      this.fps = this.fps + (instFps - this.fps) * this.fpsSmoothingAlpha;

      const clampedDt = Math.min(rawDt, this.maxFrameDeltaSec);
      this._accumulator += clampedDt;
      let steps = 0;
      while (this._accumulator >= this.fixedDt && steps < this.maxSubSteps) {
        this._fixedUpdate(this.fixedDt);
        this._accumulator -= this.fixedDt;
        steps++;
      }

      this._renderFrame();
      window.requestAnimationFrame(step);
    };
    window.requestAnimationFrame(step);
  }

  _fixedUpdate(dt) {
    if (!this.started) {
      if (this.callbacks && typeof this.callbacks.onIdlePreview === "function") {
        this.callbacks.onIdlePreview(this, dt);
      }
      this.input.mouseDeltaX = 0;
      this.input.mouseDeltaY = 0;
      this.input.leftClicked = false;
      this.input.rightClicked = false;
      return;
    }

    this.frame++;
    this.elapsedSec += dt;
    const camCfg = this.gridCell.voxel3d.camera;
    this.camera.trauma = Math.max(0, this.camera.trauma - camCfg.traumaDecay * dt);

    if (this.callbacks && typeof this.callbacks.onUpdate === "function") {
      this.callbacks.onUpdate(this, dt);
    }

    this.rebuildDirtyChunks(6);
    this.input.mouseDeltaX = 0;
    this.input.mouseDeltaY = 0;
    this.input.leftClicked = false;
    this.input.rightClicked = false;
  }

  _renderFrame() {
    const camCfg = this.gridCell.voxel3d.camera;
    const shakeSq = this.camera.trauma * this.camera.trauma;
    const renderCam = {
      eye: Vec3.create(this.camera.eye[0], this.camera.eye[1], this.camera.eye[2]),
      target: Vec3.create(this.camera.target[0], this.camera.target[1], this.camera.target[2]),
      up: Vec3.create(this.camera.up[0], this.camera.up[1], this.camera.up[2]),
      fovDeg: this.camera.fovDeg,
      nearPlane: this.camera.nearPlane,
      farPlane: this.camera.farPlane
    };
    if (shakeSq > 0.0001) {
      const sx = Math.sin(this.elapsedSec * camCfg.traumaFreqX) * camCfg.traumaPosAmp * shakeSq;
      const sy = Math.cos(this.elapsedSec * camCfg.traumaFreqY) * camCfg.traumaPosAmp * shakeSq;
      renderCam.eye[0] += sx;
      renderCam.eye[1] += sy;
      renderCam.target[0] += sx * 0.5;
      renderCam.target[1] += sy * 0.5;
    }

    this.renderer.clearDynamicPrimitives();
    const renderInfo = (this.callbacks && typeof this.callbacks.onRender === "function")
      ? this.callbacks.onRender(this, this.renderer, renderCam)
      : null;

    if (renderInfo && renderInfo.atmosphere) {
      this.renderer.render(renderCam, renderInfo.atmosphere, this.elapsedSec);
    }

    const w = this.stageCanvas.width;
    const h = this.stageCanvas.height;
    this.stageCtx.drawImage(this.glCanvas, 0, 0, w, h);

    if (this.callbacks && typeof this.callbacks.onRenderHud === "function") {
      this.callbacks.onRenderHud(this, this.stageCtx, w, h, this.getTelemetry());
    }
  }
}

export async function bootVoxelEngine(options) {
  const [gridResp, cartResp] = await Promise.all([
    fetch(options.gridUrl || "../../config/engine_expansion_grid.json"),
    fetch(options.cartridgeUrl || "./cartridge.json")
  ]);
  if (!gridResp.ok) throw new Error(`Failed to fetch grid: ${gridResp.status}`);
  if (!cartResp.ok) throw new Error(`Failed to fetch cartridge: ${cartResp.status}`);
  const [gridData, cartridge] = await Promise.all([gridResp.json(), cartResp.json()]);
  const profileKey = cartridge.gridProfile || gridData.activeCell;
  const gridCell = gridData.cells[profileKey] || gridData.cells[gridData.activeCell];

  return new VoxelGridEngine({
    gameId: cartridge.gameId,
    title: cartridge.title,
    gridCell,
    cartridge,
    stageCanvas: options.stageCanvas,
    overlayElement: options.overlayElement,
    callbacks: options.callbacks
  });
}
