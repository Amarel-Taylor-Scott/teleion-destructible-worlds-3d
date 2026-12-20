/**
 * Domain-agnostic Fixed-Timestep Open-World Survival 3D Engine.
 * Integrates multi-kilometer TerrainHeightfield, Dynamic WeatherFieldSystem,
 * Articulated AnimatedFaunaSystem, DestructiblePropSolver, WebGL2 PBR Renderer,
 * 2D HUD compositing on stageCanvas, and window.__FORGE_GAME__ contract.
 */

import { SeededRng, TerrainHeightfield, Vec3, clamp } from "./math_spatial.js";
import { ProceduralAudioBus } from "./audio_field.js";
import { WeatherFieldSystem } from "./weather_field_system.js";
import { AnimatedFaunaSystem } from "./animated_fauna_system.js";
import { DestructiblePropSolver } from "./destructible_prop_solver.js";
import { WildlandsPbrRenderer } from "./wildlands_pbr_renderer.js";

export class WildlandsEngine {
  constructor(options) {
    this.gameId = options.gameId;
    this.title = options.title;
    this.gridCell = options.gridCell;
    this.cartridge = options.cartridge;
    this.callbacks = options.callbacks;

    const disp = this.gridCell.display;
    const timing = this.gridCell.timing;
    const wl = this.gridCell.wildlands3d;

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
    this.terrain = new TerrainHeightfield(wl.world);
    this.weather = new WeatherFieldSystem(wl.weather, this.cartridge.weatherPhases);
    this.fauna = new AnimatedFaunaSystem(wl.fauna);
    this.props = new DestructiblePropSolver(wl.destructibles);
    this.renderer = new WildlandsPbrRenderer(this.glCanvas, wl.world, wl.textures, wl.destructibles, wl.weather);

    this.camera = {
      eye: Vec3.create(0, 32, 48),
      target: Vec3.create(0, 18, 0),
      up: Vec3.create(0, 1, 0),
      fovDeg: wl.world.fovDeg,
      nearPlane: wl.world.cameraNear,
      farPlane: wl.world.cameraFar,
      trauma: 0
    };

    this.input = {
      keys: new Set(),
      mouseButtons: new Set(),
      mouseDeltaX: 0,
      mouseDeltaY: 0,
      leftClicked: false,
      fireKeyPressed: false,
      weatherKeyPressed: false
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
      } else if (e.code === "KeyF") {
        this.input.fireKeyPressed = true;
      } else if (e.code === "KeyT") {
        this.input.weatherKeyPressed = true;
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
    });

    window.addEventListener("mouseup", (e) => {
      this.input.mouseButtons.delete(e.button);
    });

    this.stageCanvas.addEventListener("contextmenu", (e) => e.preventDefault());

    window.addEventListener("mousemove", (e) => {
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
    if (this.started) this.status = "running";

    this.terrain.build(this.seed);
    const geom = this.terrain.buildGeometry(this.gridCell.wildlands3d.textures.terrainTileScale);
    this.renderer.uploadTerrain(geom);
    this.weather.reset(this.rng);
    this.fauna.populate(this.terrain, this.rng);
    this.props.populate(this.terrain, this.cartridge.crystalPaletteHexes, this.rng);

    if (this.callbacks && typeof this.callbacks.onReset === "function") {
      this.callbacks.onReset(this);
    }
  }

  getTelemetry() {
    const stats = (this.callbacks && typeof this.callbacks.getStats === "function")
      ? this.callbacks.getStats(this)
      : {};
    return {
      gameId: this.gameId,
      title: this.title,
      engine: "teleion-wildlands-webgl2",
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
    const wCfg = this.gridCell.wildlands3d.world;
    this.camera.trauma = Math.max(0, this.camera.trauma - wCfg.traumaDecay * dt);

    if (this.input.weatherKeyPressed) {
      this.weather.advancePhase();
      this.input.weatherKeyPressed = false;
    }

    if (this.started) {
      this.elapsedSec += dt;
      if (this.callbacks && typeof this.callbacks.onUpdate === "function") {
        this.callbacks.onUpdate(this, dt);
      }
      const pState = this.callbacks.getPlayerState(this);
      this.weather.step(dt, pState.pos[0], pState.pos[2], this.terrain, this.rng, (t, i) => this.emitAudio(t, i));
      this.fauna.step(dt, pState.pos, this.props.campfires, this.terrain, this.rng);
      this.props.step(dt, this.terrain, this.rng);
    } else if (this.callbacks && typeof this.callbacks.onTitleIdle === "function") {
      const pState = this.callbacks.getPlayerState(this);
      this.weather.step(dt * 0.4, pState.pos[0], pState.pos[2], this.terrain, this.rng, null);
      this.fauna.step(dt, pState.pos, this.props.campfires, this.terrain, this.rng);
      this.props.step(dt, this.terrain, this.rng);
      this.callbacks.onTitleIdle(this, dt);
    }

    this.input.mouseDeltaX = 0;
    this.input.mouseDeltaY = 0;
    this.input.leftClicked = false;
    this.input.fireKeyPressed = false;
  }

  _render() {
    const wCfg = this.gridCell.wildlands3d.world;
    const shake = this.camera.trauma * this.camera.trauma * wCfg.traumaPosAmp;
    const sx = this.camera.eye[0], sy = this.camera.eye[1], sz = this.camera.eye[2];
    if (shake > 0.001) {
      this.camera.eye[0] += Math.sin(this.elapsedSec * wCfg.traumaFreqX) * shake;
      this.camera.eye[1] += Math.cos(this.elapsedSec * wCfg.traumaFreqY) * shake * 0.7;
    }

    const pState = this.callbacks.getPlayerState(this);
    this.renderer.renderFrame(
      this.camera,
      this.terrain,
      this.weather,
      this.fauna,
      this.props,
      pState,
      this.elapsedSec
    );

    this.camera.eye[0] = sx;
    this.camera.eye[1] = sy;
    this.camera.eye[2] = sz;

    this.stageCtx.drawImage(this.glCanvas, 0, 0);
    if (this.callbacks && typeof this.callbacks.onRenderHud === "function") {
      this.callbacks.onRenderHud(this, this.stageCtx);
    }
  }
}

export async function bootWildlandsEngine(options) {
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

  return new WildlandsEngine({
    gameId: cartridge.gameId,
    title: cartridge.title,
    gridCell,
    cartridge,
    stageCanvas: options.stageCanvas,
    overlayElement: options.overlayElement,
    callbacks: options.callbacks
  });
}
