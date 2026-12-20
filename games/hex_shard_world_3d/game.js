/**
 * HEX-SHARD WORLD 3D
 * Multi-kilometer living procedural towns with dynamic zoom LOD (0 -> 1 -> 2),
 * Glazed Ceramic clearcoat + Anisotropic Brushed Metal PBR shaders,
 * and dynamic 6-wedge hex-to-triangle 3D shattering physics.
 */

import { bootHexWorldEngine } from "../../engines/engine_hex_world/hex_world_engine.js";
import { Mat4, clamp, damp, lerp, smoothstep } from "../../engines/engine_hex_world/math_kernel.js";

class HexShardWorldGame {
  constructor() {
    this.state = null;
  }

  onReset(engine) {
    const cart = engine.cartridge;
    engine.worldKernel.buildWorld(engine.seed, cart.settlements, engine.rng);
    engine.fractureSolver.populateSettlements(engine.worldKernel, cart.materialPalettes, engine.rng);

    const hub = engine.worldKernel.settlements[0];
    this.state = {
      score: 0,
      combo: 1,
      comboTimer: 0,
      strikesFired: 0,
      lanceCooldown: 0,
      pulseCooldown: 0,
      autoStrikeTimer: 0.9,
      autoStrikeCounter: 0,
      tourSettlementIdx: 0,
      camYaw: 0.62,
      camPitch: 0.56,
      camAltitude: 620.0,
      focusX: hub.x,
      focusY: hub.y + 24.0,
      focusZ: hub.z,
      lockedTarget: null,
      recentPings: [],
      bannerText: "ORBITAL SURVEY ONLINE | DYNAMIC ZOOM LOD ACTIVE",
      bannerTimer: 3.0
    };

    this._positionCameraFromFocus(engine, true);
  }

  _positionCameraFromFocus(engine, snap) {
    const s = this.state;
    const distHoriz = s.camAltitude / Math.max(0.28, Math.tan(s.camPitch));
    const ex = s.focusX + Math.sin(s.camYaw) * distHoriz;
    const ez = s.focusZ + Math.cos(s.camYaw) * distHoriz;
    const gUnder = Math.max(engine.worldKernel.waterLevel, engine.worldKernel.sampleHeight(ex, ez));
    const ey = Math.max(gUnder + 24.0, s.focusY + s.camAltitude);

    if (snap) {
      engine.camera.eye[0] = ex;
      engine.camera.eye[1] = ey;
      engine.camera.eye[2] = ez;
      engine.camera.target[0] = s.focusX;
      engine.camera.target[1] = s.focusY;
      engine.camera.target[2] = s.focusZ;
    } else {
      const cLerp = engine.cartridge.autopilot.cameraLerp;
      const tLerp = engine.cartridge.autopilot.targetLerp;
      engine.camera.eye[0] = damp(engine.camera.eye[0], ex, cLerp, engine.fixedDt);
      engine.camera.eye[1] = damp(engine.camera.eye[1], ey, cLerp, engine.fixedDt);
      engine.camera.eye[2] = damp(engine.camera.eye[2], ez, cLerp, engine.fixedDt);
      engine.camera.target[0] = damp(engine.camera.target[0], s.focusX, tLerp, engine.fixedDt);
      engine.camera.target[1] = damp(engine.camera.target[1], s.focusY, tLerp, engine.fixedDt);
      engine.camera.target[2] = damp(engine.camera.target[2], s.focusZ, tLerp, engine.fixedDt);
    }
  }

  onTitleIdle(engine, dt) {
    const s = this.state;
    s.camYaw += dt * 0.14;
    s.camAltitude = 460.0 + Math.sin(engine.frame * 0.01) * 140.0;
    s.camPitch = 0.52;
    this._positionCameraFromFocus(engine, false);
  }

  onUpdate(engine, dt) {
    const s = this.state;
    const sc = engine.cartridge.scoring;

    if (s.lanceCooldown > 0) s.lanceCooldown = Math.max(0, s.lanceCooldown - dt);
    if (s.pulseCooldown > 0) s.pulseCooldown = Math.max(0, s.pulseCooldown - dt);
    if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt);
    if (s.comboTimer > 0) {
      s.comboTimer -= dt;
      if (s.comboTimer <= 0) s.combo = 1;
    }

    for (let i = s.recentPings.length - 1; i >= 0; i--) {
      s.recentPings[i].life -= dt;
      if (s.recentPings[i].life <= 0) s.recentPings.splice(i, 1);
    }

    if (engine.autopilot) {
      this._updateAutopilot(engine, dt);
    } else {
      this._updateManual(engine, dt);
    }

    // Keep nearest intact target highlighted in center HUD
    s.lockedTarget = engine.fractureSolver.findBestTargetNear(s.focusX, s.focusZ, 175.0);
  }

  _triggerStrike(engine, wx, wy, wz, isPulse) {
    const s = this.state;
    const fCfg = engine.gridCell.hexWorld.hexFracture;
    const sc = engine.cartridge.scoring;
    const radius = isPulse ? fCfg.pulseRadiusMeters : fCfg.blastRadiusMeters;

    const res = engine.fractureSolver.strikeAt(
      wx, wy, wz,
      radius,
      engine.camera.eye,
      engine.rng,
      (type, intensity) => engine.emitAudio(type, intensity)
    );

    s.strikesFired += 1;
    s.recentPings.push({ x: wx, z: wz, life: 1.8, maxLife: 1.8 });
    engine.addTrauma(isPulse ? 0.52 : 0.28);

    if (res.shatteredCount > 0) {
      s.combo = Math.min(sc.maxCombo, s.combo + 1);
      s.comboTimer = sc.comboDecaySec;
      const pts = (res.shatteredCount * sc.perHexLayer + res.spawnedTriangles * sc.perTriangleShard) * s.combo;
      s.score += pts;
      s.bannerText = isPulse
        ? `DEMOLITION PULSE: ${res.shatteredCount} HEXES -> ${res.spawnedTriangles} 3D TRIANGLES (+${pts})`
        : `HEX FRACTURED: ${res.spawnedTriangles} SPINNING 3D TRIANGLE SHARDS (+${pts})`;
      s.bannerTimer = 2.2;
      if (res.shatteredCount >= 4) {
        engine.emitAudio("wave_clear", 0.9);
      }
    }
  }

  _updateAutopilot(engine, dt) {
    const s = this.state;
    const ap = engine.cartridge.autopilot;
    const settlements = engine.worldKernel.settlements;
    const cycleT = engine.elapsedSec % ap.tourCycleSec;
    const tourIdx = Math.floor(engine.elapsedSec / ap.tourCycleSec) % settlements.length;
    const currTown = settlements[tourIdx];
    const nextTown = settlements[(tourIdx + 1) % settlements.length];
    s.tourSettlementIdx = tourIdx;

    // Choreographed multi-kilometer zoom showcase:
    // 0.0 - 2.3s: Sweeping aerial macro vista (ALT 780m -> 220m, LOD 0 -> LOD 1)
    // 2.3 - 11.2s: Dynamic dive into street-level plaza (ALT 58m - 88m, LOD 2) with cascading hex-to-triangle shatters!
    // 11.2 - 18.0s: Sweeping climb & river crossing toward next town (ALT 88m -> 780m, LOD 2 -> LOD 0)
    let desiredAlt = ap.closeupAlt;
    let orbitR = ap.closeupOrbitRadius;
    let desiredPitch = 0.42;
    let targetX = currTown.x;
    let targetZ = currTown.z;
    let targetY = currTown.y + 26.0;

    if (cycleT < 2.3) {
      const k = smoothstep(0.0, 2.3, cycleT);
      desiredAlt = lerp(ap.overviewAlt, ap.districtAlt, k);
      orbitR = lerp(ap.overviewOrbitRadius, 240.0, k);
      desiredPitch = lerp(0.58, 0.48, k);
    } else if (cycleT < 11.2) {
      const k = smoothstep(2.3, 4.2, cycleT);
      const wave = Math.sin((cycleT - 4.0) * 0.72) * 18.0;
      desiredAlt = lerp(ap.districtAlt, ap.closeupAlt, k) + Math.max(0, wave);
      orbitR = lerp(240.0, ap.closeupOrbitRadius, k);
      desiredPitch = lerp(0.48, 0.36, k);
      targetY = currTown.y + 22.0;
    } else {
      const k = smoothstep(11.2, ap.tourCycleSec, cycleT);
      desiredAlt = lerp(ap.closeupAlt, ap.overviewAlt, Math.sin(k * Math.PI * 0.72));
      orbitR = lerp(ap.closeupOrbitRadius, ap.overviewOrbitRadius, k);
      desiredPitch = lerp(0.38, 0.56, k);
      const transK = smoothstep(13.2, ap.tourCycleSec, cycleT);
      targetX = lerp(currTown.x, nextTown.x, transK);
      targetZ = lerp(currTown.z, nextTown.z, transK);
      targetY = lerp(currTown.y + 24.0, nextTown.y + 24.0, transK);
    }

    s.camYaw += dt * (desiredAlt < 130.0 ? 0.34 : 0.16);
    s.camAltitude = damp(s.camAltitude, desiredAlt, 2.8, dt);
    s.camPitch = damp(s.camPitch, desiredPitch, 2.8, dt);
    s.focusX = damp(s.focusX, targetX, 2.4, dt);
    s.focusY = damp(s.focusY, targetY, 2.4, dt);
    s.focusZ = damp(s.focusZ, targetZ, 2.4, dt);

    const ex = s.focusX + Math.sin(s.camYaw) * orbitR;
    const ez = s.focusZ + Math.cos(s.camYaw) * orbitR;
    const gUnder = Math.max(engine.worldKernel.waterLevel, engine.worldKernel.sampleHeight(ex, ez));
    const ey = Math.max(gUnder + 26.0, currTown.y + s.camAltitude);

    engine.camera.eye[0] = damp(engine.camera.eye[0], ex, ap.cameraLerp, dt);
    engine.camera.eye[1] = damp(engine.camera.eye[1], ey, ap.cameraLerp, dt);
    engine.camera.eye[2] = damp(engine.camera.eye[2], ez, ap.cameraLerp, dt);

    // Look slightly ahead of the town center toward active fracturing zone
    const lookTarget = s.lockedTarget
      ? { x: lerp(s.focusX, s.lockedTarget.x, 0.45), y: lerp(s.focusY, s.lockedTarget.baseY + s.lockedTarget.layers * s.lockedTarget.layerHeight * 0.6, 0.45), z: lerp(s.focusZ, s.lockedTarget.z, 0.45) }
      : { x: s.focusX, y: s.focusY, z: s.focusZ };

    engine.camera.target[0] = damp(engine.camera.target[0], lookTarget.x, ap.targetLerp, dt);
    engine.camera.target[1] = damp(engine.camera.target[1], lookTarget.y, ap.targetLerp, dt);
    engine.camera.target[2] = damp(engine.camera.target[2], lookTarget.z, ap.targetLerp, dt);

    // Autonomous Orbital Kinetic Lance & Demolition Pulse cadence
    s.autoStrikeTimer -= dt;
    if (s.autoStrikeTimer <= 0) {
      s.autoStrikeTimer = ap.strikeIntervalSec;
      const aimOffsetAngle = s.camYaw - Math.PI + engine.rng.range(-0.55, 0.55);
      const aimDist = engine.rng.range(12.0, 95.0);
      const probeX = currTown.x + Math.sin(aimOffsetAngle) * aimDist;
      const probeZ = currTown.z + Math.cos(aimOffsetAngle) * aimDist;
      const cell = engine.fractureSolver.findBestTargetNear(probeX, probeZ, 160.0);
      if (cell) {
        s.autoStrikeCounter += 1;
        const isPulse = (s.autoStrikeCounter % ap.pulseEveryNStrikes) === 0;
        const hitY = cell.baseY + cell.layers * cell.layerHeight * 0.65;
        this._triggerStrike(engine, cell.x, hitY, cell.z, isPulse);
      }
    }
  }

  _updateManual(engine, dt) {
    const s = this.state;
    const ctrl = engine.cartridge.controls;
    const keys = engine.input.keys;

    // Orbit camera via right/middle mouse drag
    if (engine.input.mouseDeltaX !== 0 || engine.input.mouseDeltaY !== 0) {
      s.camYaw -= engine.input.mouseDeltaX * ctrl.manualOrbitSensitivity;
      s.camPitch = clamp(s.camPitch + engine.input.mouseDeltaY * ctrl.manualOrbitSensitivity, 0.24, 1.28);
    }

    // Zoom altitude smoothly from 1.85 km macro view down to 38 m street close-up!
    let zoomDir = 0;
    if (engine.input.wheelDelta !== 0) zoomDir += Math.sign(engine.input.wheelDelta);
    if (keys.has("KeyQ")) zoomDir -= 0.45;
    if (keys.has("KeyE")) zoomDir += 0.45;
    if (zoomDir !== 0) {
      const factor = 1.0 + zoomDir * ctrl.zoomStepRate;
      s.camAltitude = clamp(s.camAltitude * factor, ctrl.zoomMinAltitude, ctrl.zoomMaxAltitude);
    }

    // WASD pan scaled proportionally to current zoom altitude so navigation feels crisp at both 1.8km and 45m
    const speedScale = clamp(s.camAltitude / 180.0, 0.45, 5.2);
    const moveSpeed = ctrl.panSpeedBase * speedScale * dt;
    const fwdX = -Math.sin(s.camYaw);
    const fwdZ = -Math.cos(s.camYaw);
    const rightX = Math.cos(s.camYaw);
    const rightZ = -Math.sin(s.camYaw);

    if (keys.has("KeyW") || keys.has("ArrowUp")) { s.focusX += fwdX * moveSpeed; s.focusZ += fwdZ * moveSpeed; }
    if (keys.has("KeyS") || keys.has("ArrowDown")) { s.focusX -= fwdX * moveSpeed; s.focusZ -= fwdZ * moveSpeed; }
    if (keys.has("KeyD") || keys.has("ArrowRight")) { s.focusX += rightX * moveSpeed; s.focusZ += rightZ * moveSpeed; }
    if (keys.has("KeyA") || keys.has("ArrowLeft")) { s.focusX -= rightX * moveSpeed; s.focusZ -= rightZ * moveSpeed; }

    const limit = engine.worldKernel.halfSpan * 0.84;
    s.focusX = clamp(s.focusX, -limit, limit);
    s.focusZ = clamp(s.focusZ, -limit, limit);
    s.focusY = Math.max(engine.worldKernel.waterLevel, engine.worldKernel.sampleHeight(s.focusX, s.focusZ)) + 20.0;

    this._positionCameraFromFocus(engine, false);

    // LMB Orbital Kinetic Lance / RMB Radial Demolition Pulse
    if (engine.input.leftClicked && s.lanceCooldown <= 0) {
      s.lanceCooldown = ctrl.lanceCooldownSec;
      const t = s.lockedTarget;
      const wx = t ? t.x : s.focusX;
      const wz = t ? t.z : s.focusZ;
      const wy = t ? (t.baseY + t.layers * t.layerHeight * 0.65) : s.focusY;
      this._triggerStrike(engine, wx, wy, wz, false);
    }
    if (engine.input.rightClicked && s.pulseCooldown <= 0) {
      s.pulseCooldown = ctrl.pulseCooldownSec;
      this._triggerStrike(engine, s.focusX, s.focusY, s.focusZ, true);
    }
  }

  getStats(engine) {
    const s = this.state;
    return {
      score: s.score,
      combo: s.combo,
      health: 100,
      waveOrLap: engine.worldKernel.activeLodTier + 1,
      speedOrKills: engine.fractureSolver.totalHexShattered,
      entities: engine.fractureSolver.hexCells.length + engine.fractureSolver.shards.length + engine.worldKernel.trafficAgents.length,
      status: engine.status
    };
  }

  onRenderHud(engine, ctx) {
    const s = this.state;
    const hud = engine.cartridge.hud;
    const w = engine.stageCanvas.width;
    const h = engine.stageCanvas.height;
    const wk = engine.worldKernel;
    const fs = engine.fractureSolver;

    ctx.save();

    // 1. Top-Left World Scale + Dynamic Zoom LOD Telemetry Panel
    const lodTier = wk.activeLodTier;
    const lodLabel = lodTier === 0
      ? "LOD TIER 0: MACRO REGION"
      : (lodTier === 1 ? "LOD TIER 1: TOWN ARCHITECTURE" : "LOD TIER 2: MICRO BEVEL & FRACTURE");
    const lodColor = lodTier === 0 ? hud.accentGold : (lodTier === 1 ? hud.accentCyan : hud.accentMint);
    const viewKm = (wk.worldCfg.viewDistanceMeters / 1000).toFixed(1);
    const altM = Math.round(wk.cameraAltitude);

    this._drawPanel(ctx, 18, 16, 526, 92, hud.panelBg, hud.panelBorder);
    ctx.fillStyle = hud.accentCyan;
    ctx.font = "800 18px 'Segoe UI', Inter, sans-serif";
    ctx.fillText("HEX-SHARD WORLD 3D", 34, 42);

    ctx.fillStyle = "#d9ecfa";
    ctx.font = "700 12px monospace";
    ctx.fillText(`VIEW DIST: ${viewKm} KM  |  ZOOM ALT: ${altM}m  |  LOD TIER ${lodTier}`, 34, 64);

    // Live color-coded LOD tier pill
    ctx.fillStyle = lodColor;
    ctx.fillRect(34, 74, 10, 18);
    ctx.font = "700 11px monospace";
    ctx.fillText(`${lodLabel}  [CERAMIC CLEARCOAT + BRUSHED METAL]`, 50, 87);

    // 2. Top-Right Score, Shattered Hexes, Active 3D Triangles & FPS Panel
    this._drawPanel(ctx, w - 392, 16, 374, 92, hud.panelBg, hud.panelBorder);
    ctx.textAlign = "right";
    ctx.fillStyle = hud.accentGold;
    ctx.font = "800 24px monospace";
    ctx.fillText(`SCORE ${s.score.toLocaleString()}`, w - 32, 46);

    ctx.fillStyle = hud.accentMint;
    ctx.font = "700 12px monospace";
    ctx.fillText(`HEX SHATTERED: ${fs.totalHexShattered}   |   COMBO x${s.combo}`, w - 32, 68);

    ctx.fillStyle = "#b8d6ed";
    ctx.font = "700 11px monospace";
    ctx.fillText(
      `3D TRIANGLES: ${fs.shards.length} ACTIVE  |  ${Math.round(engine.fps)} FPS  |  ${engine.autopilot ? "AUTOPILOT" : "MANUAL"}`,
      w - 32,
      89
    );
    ctx.textAlign = "left";

    // 3. Projected 6-Wedge Lock-On Hex Reticle over targeted building
    if (s.lockedTarget && engine.started) {
      const t = s.lockedTarget;
      const ty = t.baseY + t.layers * t.layerHeight;
      const proj = Mat4.projectPoint(engine.renderer.vpMat, t.x, ty, t.z, w, h);
      if (proj && proj.x > 60 && proj.x < w - 60 && proj.y > 60 && proj.y < h - 60) {
        ctx.save();
        ctx.translate(proj.x, proj.y);
        const pulse = 1.0 + Math.sin(engine.elapsedSec * 7.5) * 0.08;
        const rad = 22 * pulse;
        ctx.strokeStyle = hud.accentCyan;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3;
          const px = Math.cos(a) * rad;
          const py = Math.sin(a) * rad;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();

        // Draw faint 6-wedge fracture lines inside targeting hexagon
        ctx.strokeStyle = "rgba(69, 242, 255, 0.45)";
        ctx.lineWidth = 1.0;
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // 4. Bottom-Left 4.2 KM Regional Radar showing all 5 Towns, River Arc, and Impact Pings
    const rRad = hud.radarRadiusPx;
    const rCx = 18 + rRad + 12;
    const rCy = h - 18 - rRad - 12;
    ctx.save();
    ctx.beginPath();
    ctx.arc(rCx, rCy, rRad + 6, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(6, 13, 25, 0.82)";
    ctx.fill();
    ctx.strokeStyle = hud.panelBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Radar range rings
    ctx.strokeStyle = "rgba(69, 242, 255, 0.16)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(rCx, rCy, rRad * 0.5, 0, Math.PI * 2);
    ctx.stroke();

    const scale = rRad / hud.radarWorldRange;
    // Draw river ribbon across radar
    ctx.strokeStyle = "rgba(38, 178, 224, 0.55)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let rz = -1200; rz <= 1100; rz += 120) {
      const rxW = wk.riverCenterX(rz);
      const px = rCx + rxW * scale;
      const py = rCy + rz * scale;
      if (rz === -1200) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // Draw all 5 towns on radar
    for (let i = 0; i < wk.settlements.length; i++) {
      const st = wk.settlements[i];
      const px = rCx + st.x * scale;
      const py = rCy + st.z * scale;
      ctx.fillStyle = i === s.tourSettlementIdx ? hud.accentGold : hud.accentMint;
      ctx.beginPath();
      ctx.arc(px, py, i === s.tourSettlementIdx ? 4.8 : 3.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Impact pings
    for (let i = 0; i < s.recentPings.length; i++) {
      const ping = s.recentPings[i];
      const alpha = clamp(ping.life / ping.maxLife, 0, 1);
      const px = rCx + ping.x * scale;
      const py = rCy + ping.z * scale;
      ctx.strokeStyle = `rgba(255, 122, 107, ${alpha.toFixed(2)})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(px, py, 3 + (1 - alpha) * 14, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Camera position marker on radar
    const camPx = clamp(rCx + engine.camera.eye[0] * scale, rCx - rRad + 4, rCx + rRad - 4);
    const camPy = clamp(rCy + engine.camera.eye[2] * scale, rCy - rRad + 4, rCy + rRad - 4);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(camPx, camPy, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#9dc4df";
    ctx.font = "700 10px monospace";
    ctx.textAlign = "center";
    ctx.fillText("4.2 KM SECTOR", rCx, rCy + rRad + 18);
    ctx.restore();

    // 5. Bottom-Center Live Action Banner + Active Town Badge (auto-sized width)
    const activeTown = wk.settlements[s.tourSettlementIdx] || wk.settlements[0];
    if (s.bannerTimer > 0 && s.bannerText) {
      const msg = `${activeTown.label}  |  ${s.bannerText}`;
      ctx.font = "700 12px monospace";
      const bw = Math.min(w - 300, Math.max(540, Math.ceil(ctx.measureText(msg).width) + 40));
      const bx = (w - bw) * 0.5;
      const by = h - 56;
      this._drawPanel(ctx, bx, by, bw, 36, "rgba(8, 17, 32, 0.84)", "rgba(92, 242, 194, 0.48)");
      ctx.textAlign = "center";
      ctx.fillStyle = hud.accentMint;
      ctx.fillText(msg, w * 0.5, by + 22);
      ctx.textAlign = "left";
    }

    ctx.restore();
  }

  _drawPanel(ctx, x, y, w, h, bg, border) {
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = border;
    ctx.lineWidth = 1.25;
    ctx.strokeRect(x, y, w, h);
  }
}

async function main() {
  const stageCanvas = document.getElementById("game-canvas");
  const overlay = document.getElementById("start-overlay");
  const btnPlay = document.getElementById("btn-play");
  const btnAuto = document.getElementById("btn-auto");

  const game = new HexShardWorldGame();
  const engine = await bootHexWorldEngine({
    stageCanvas,
    overlayElement: overlay,
    callbacks: {
      onReset: (eng) => game.onReset(eng),
      onTitleIdle: (eng, dt) => game.onTitleIdle(eng, dt),
      onUpdate: (eng, dt) => game.onUpdate(eng, dt),
      onRenderHud: (eng, ctx) => game.onRenderHud(eng, ctx),
      getStats: (eng) => game.getStats(eng)
    }
  });

  if (btnPlay) {
    btnPlay.addEventListener("click", () => {
      engine.setAutopilot(false);
      engine.startManual();
    });
  }
  if (btnAuto) {
    btnAuto.addEventListener("click", () => {
      engine.setAutopilot(true);
    });
  }
}

main().catch((err) => {
  console.error("HEX-SHARD WORLD 3D boot error:", err);
});
