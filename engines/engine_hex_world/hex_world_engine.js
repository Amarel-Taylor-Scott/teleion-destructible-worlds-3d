/**
 * Domain-agnostic Fixed-Timestep Multi-Kilometer Hex-Fracture 3D World Engine.
 * Composites WebGL2 PBR scene + crisp 2D tactical HUD onto stageCanvas and
 * exposes the uniform window.__FORGE_GAME__ playtest & recording contract.
 */

import { SeededRng, Vec3, clamp } from "./math_kernel.js";
import { ProceduralAudioBus } from "./audio_bus.js";
import { WorldLodKernel } from "./world_lod_kernel.js";
import { HexFractureSolver } from "./hex_fracture_solver.js";
import { CeramicMetalPbrRenderer } from "./ceramic_metal_pbr_renderer.js";

export class HexWorldEngine {
  constructor(options) {
    this.gameId = options.gameId;
    this.title = options.title;
    this.gridCell = options.gridCell;
    this.cartridge = options.cartridge;
    this.callbacks = options.callbacks;

    const disp = this.gridCell.display;
    const timing = this.gridCell.timing;
    const hw = this.gridCell.hexWorld;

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
    this.worldKernel = new WorldLodKernel(hw.world, hw.lod, hw.traffic);
    this.fractureSolver = new HexFractureSolver(hw.hexFracture, hw.lod);
    this.renderer = new CeramicMetalPbrRenderer(this.glCanvas, hw.materials, hw.world, hw.lod);
    this.bridgeDecks = [];

    this.camera = {
      eye: Vec3.create(0, 600, 600),
      target: Vec3.create(0, 40, 0),
      up: Vec3.create(0, 1, 0),
      fovDeg: hw.lod.fovDeg,
      nearPlane: hw.lod.cameraNear,
      farPlane: hw.lod.cameraFar,
      trauma: 0
    };

    this.input = {
      keys: new Set(),
      mouseButtons: new Set(),
      mouseX: disp.canvasWidth * 0.5,
      mouseY: disp.canvasHeight * 0.5,
      mouseDeltaX: 0,
      mouseDeltaY: 0,
      wheelDelta: 0,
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
      this.input.keys.add(e.code);
      if (e.code === "KeyP") {
        this.setAutopilot(!this.autopilot);
      } else if (e.code === "KeyR") {
        this.reset(this.seed + 1);
      } else if (!this.started && (e.code === "Space" || e.code === "Enter")) {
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

    this.stageCanvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.input.wheelDelta += e.deltaY;
    }, { passive: false });

    window.addEventListener("mousemove", (e) => {
      const rect = this.stageCanvas.getBoundingClientRect();
      this.input.mouseX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * this.stageCanvas.width;
      this.input.mouseY = ((e.clientY - rect.top) / Math.max(1, rect.height)) * this.stageCanvas.height;
      if (this.input.mouseButtons.has(1) || this.input.mouseButtons.has(2)) {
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

  reset(newSeed) {
    if (newSeed !== undefined && Number.isFinite(Number(newSeed))) {
      this.seed = Number(newSeed);
    }
    this.rng.setSeed(this.seed);
    this.audio.resetEvents();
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
    const terrainGeom = this.worldKernel.buildTerrainGeometry();
    this.renderer.uploadTerrain(terrainGeom);
    this.bridgeDecks = this.worldKernel.buildBridgeDeckInstances();
    this.worldKernel.evaluateLodState(this.camera.eye);
  }

  getTelemetry() {
    const stats = (this.callbacks && typeof this.callbacks.getStats === "function")
      ? this.callbacks.getStats(this)
      : {};
    return {
      gameId: this.gameId,
      title: this.title,
      engine: "teleion-hex-world-webgl2",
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
      let subSteps = 0;
      while (this._accumulator >= this.fixedDt && subSteps < this.maxSubSteps) {
        this._fixedUpdate(this.fixedDt);
        this._accumulator -= this.fixedDt;
        subSteps += 1;
      }

      this._render();
      this.frame += 1;
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  _fixedUpdate(dt) {
    const lodCfg = this.gridCell.hexWorld.lod;
    this.camera.trauma = Math.max(0, this.camera.trauma - lodCfg.traumaDecay * dt);

    if (this.started) {
      this.elapsedSec += dt;
      this.worldKernel.stepTraffic(dt);
      this.fractureSolver.step(dt, this.worldKernel, (type, intensity) => this.emitAudio(type, intensity));
      if (this.callbacks && typeof this.callbacks.onUpdate === "function") {
        this.callbacks.onUpdate(this, dt);
      }
      this.worldKernel.evaluateLodState(this.camera.eye);
    } else if (this.callbacks && typeof this.callbacks.onTitleIdle === "function") {
      this.worldKernel.stepTraffic(dt);
      this.callbacks.onTitleIdle(this, dt);
      this.worldKernel.evaluateLodState(this.camera.eye);
    }

    this.input.mouseDeltaX = 0;
    this.input.mouseDeltaY = 0;
    this.input.wheelDelta = 0;
    this.input.leftClicked = false;
    this.input.rightClicked = false;
  }

  _render() {
    const lodCfg = this.gridCell.hexWorld.lod;
    const shake = this.camera.trauma * this.camera.trauma * lodCfg.traumaPosAmp;
    const savedX = this.camera.eye[0];
    const savedY = this.camera.eye[1];
    const savedZ = this.camera.eye[2];

    if (shake > 0.001) {
      this.camera.eye[0] += Math.sin(this.elapsedSec * lodCfg.traumaFreqX) * shake;
      this.camera.eye[1] += Math.cos(this.elapsedSec * lodCfg.traumaFreqY) * shake * 0.7;
    }

    this.renderer.renderFrame(
      this.camera,
      this.worldKernel,
      this.fractureSolver,
      this.bridgeDecks,
      this.elapsedSec
    );

    this.camera.eye[0] = savedX;
    this.camera.eye[1] = savedY;
    this.camera.eye[2] = savedZ;

    this.stageCtx.drawImage(this.glCanvas, 0, 0);
    if (this.callbacks && typeof this.callbacks.onRenderHud === "function") {
      this.callbacks.onRenderHud(this, this.stageCtx);
    }
  }
}

export async function bootHexWorldEngine(options) {
  const [gridResp, cartResp] = await Promise.all([
    fetch(options.gridUrl || "../../config/world_engines_grid.json"),
    fetch(options.cartridgeUrl || "./cartridge.json")
  ]);
  if (!gridResp.ok) throw new Error(`Failed to load world_engines_grid.json: ${gridResp.status}`);
  if (!cartResp.ok) throw new Error(`Failed to load cartridge.json: ${cartResp.status}`);

  const grid = await gridResp.json();
  const cartridge = await cartResp.json();
  const cellName = cartridge.gridProfile || grid.activeCell;
  const gridCell = grid.cells[cellName] || grid.cells[grid.activeCell];

  return new HexWorldEngine({
    gameId: cartridge.gameId,
    title: cartridge.title,
    gridCell,
    cartridge,
    stageCanvas: options.stageCanvas,
    overlayElement: options.overlayElement,
    callbacks: options.callbacks
  });
}
