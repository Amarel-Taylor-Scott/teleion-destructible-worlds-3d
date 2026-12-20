/**
 * VOLUME 02: WILDLANDS SURVIVAL 3D
 * Multi-kilometer open-world survival engine showcasing dynamic weather
 * (sunlit -> squall -> rainstorm -> lightning tempest), articulated 3D deer herds
 * & shadow wolf packs, destructible pine trees & glowing crystal outcrops shattering
 * into 3D physics shards, flickering survival campfires, and PBR terrain blending.
 */

import { bootWildlandsEngine } from "../../engines/engine_wildlands_3d/wildlands_engine.js";
import { clamp, damp, lerp } from "../../engines/engine_wildlands_3d/math_spatial.js";

class Volume02WildlandsGame {
  constructor() {
    this.state = null;
  }

  onReset(engine) {
    const surv = engine.cartridge.survival;
    const startX = -18.0;
    const startZ = 22.0;
    const startY = Math.max(engine.terrain.waterLevel + 1.5, engine.terrain.sampleHeight(startX, startZ));

    // Place a scenic starter overlook campfire near the valley meadow so firelight is present early
    engine.props.addCampfire(startX + 11.0, startZ - 14.0, engine.terrain, null);

    this.state = {
      pos: new Float32Array([startX, startY, startZ]),
      velY: 0,
      yaw: 0.48,
      camYaw: 0.48,
      speed: 0,
      stridePhase: 0,
      health: surv.maxHealth,
      stamina: surv.maxStamina,
      warmth: surv.maxWarmth,
      timber: 4,
      crystals: 2,
      score: 0,
      combo: 1,
      comboTimer: 0,
      harvestCooldown: 0,
      autoHarvestTimer: 0.9,
      autoCampfireTimer: 4.1,
      autoPatrolAngle: 0.42,
      faunaDiscoveryTimer: 2.2,
      toastText: "VALLEY BASE ESTABLISHED | HARVEST TIMBER & CRYSTALS BEFORE THE STORM",
      toastTimer: 3.4
    };

    this._syncThirdPersonCamera(engine, true);
  }

  getPlayerState() {
    return this.state;
  }

  _syncThirdPersonCamera(engine, snap) {
    const s = this.state;
    const cCfg = engine.cartridge.camera;
    const backX = -Math.sin(s.camYaw) * cCfg.followDistance;
    const backZ = -Math.cos(s.camYaw) * cCfg.followDistance;
    const ex = s.pos[0] + backX;
    const ez = s.pos[2] + backZ;
    const gUnder = Math.max(engine.terrain.waterLevel, engine.terrain.sampleHeight(ex, ez));
    const ey = Math.max(gUnder + 3.2, s.pos[1] + cCfg.followHeight);

    const tx = s.pos[0] + Math.sin(s.camYaw) * 18.0;
    const tz = s.pos[2] + Math.cos(s.camYaw) * 18.0;
    const ty = s.pos[1] + cCfg.lookHeightOffset;

    if (snap) {
      engine.camera.eye[0] = ex;
      engine.camera.eye[1] = ey;
      engine.camera.eye[2] = ez;
      engine.camera.target[0] = tx;
      engine.camera.target[1] = ty;
      engine.camera.target[2] = tz;
    } else {
      engine.camera.eye[0] = damp(engine.camera.eye[0], ex, cCfg.posLerp, engine.fixedDt);
      engine.camera.eye[1] = damp(engine.camera.eye[1], ey, cCfg.posLerp, engine.fixedDt);
      engine.camera.eye[2] = damp(engine.camera.eye[2], ez, cCfg.posLerp, engine.fixedDt);
      engine.camera.target[0] = damp(engine.camera.target[0], tx, cCfg.targetLerp, engine.fixedDt);
      engine.camera.target[1] = damp(engine.camera.target[1], ty, cCfg.targetLerp, engine.fixedDt);
      engine.camera.target[2] = damp(engine.camera.target[2], tz, cCfg.targetLerp, engine.fixedDt);
    }
  }

  onTitleIdle(engine, dt) {
    this.state.camYaw += dt * 0.16;
    this._syncThirdPersonCamera(engine, false);
  }

  onUpdate(engine, dt) {
    const s = this.state;
    const surv = engine.cartridge.survival;

    if (s.harvestCooldown > 0) s.harvestCooldown = Math.max(0, s.harvestCooldown - dt);
    if (s.toastTimer > 0) s.toastTimer = Math.max(0, s.toastTimer - dt);
    if (s.comboTimer > 0) {
      s.comboTimer -= dt;
      if (s.comboTimer <= 0) s.combo = 1;
    }

    if (engine.autopilot) {
      this._updateAutopilot(engine, dt);
    } else {
      this._updateManual(engine, dt);
    }

    // Terrain grounding & gentle river wading clamp
    const groundY = Math.max(engine.terrain.waterLevel + 0.15, engine.terrain.sampleHeight(s.pos[0], s.pos[2]));
    s.velY -= surv.gravity * dt;
    s.pos[1] += s.velY * dt;
    if (s.pos[1] <= groundY) {
      s.pos[1] = groundY;
      s.velY = 0;
    }

    // Survival vitals: warmth drops in rainstorms and recovers rapidly near glowing campfires!
    let nearFire = false;
    const warmR = engine.gridCell.wildlands3d.destructibles.campfireWarmthRadius;
    for (let i = 0; i < engine.props.campfires.length; i++) {
      const cf = engine.props.campfires[i];
      if (Math.hypot(cf.x - s.pos[0], cf.z - s.pos[2]) < warmR) {
        nearFire = true;
        break;
      }
    }

    if (nearFire) {
      s.warmth = clamp(s.warmth + surv.warmthRecoverCampfire * dt, 0, surv.maxWarmth);
      s.health = clamp(s.health + 4.5 * dt, 0, surv.maxHealth);
    } else {
      const drain = lerp(surv.warmthDrainClear, surv.warmthDrainStorm, engine.weather.rainIntensity);
      s.warmth = clamp(s.warmth - drain * dt, 18.0, surv.maxWarmth);
    }

    // Wildlife observation discovery score ticks when observing stags/wolves in valley
    s.faunaDiscoveryTimer -= dt;
    if (s.faunaDiscoveryTimer <= 0) {
      s.faunaDiscoveryTimer = 3.2;
      const nearby = engine.fauna.nearbyHerbivores + engine.fauna.nearbyPredators;
      if (nearby > 0) {
        s.score += surv.scorePerDiscovery;
      }
    }

    this._syncThirdPersonCamera(engine, false);
  }

  _performHarvest(engine, target) {
    const s = this.state;
    const surv = engine.cartridge.survival;
    const res = engine.props.harvestTarget(
      target,
      s.pos,
      engine.rng,
      (t, i) => engine.emitAudio(t, i)
    );
    if (!res) return false;

    s.timber += res.timber;
    s.crystals += res.crystals;
    s.combo = Math.min(12, s.combo + 1);
    s.comboTimer = surv.comboDecaySec;
    const basePts = res.kind === "crystal" ? surv.scorePerCrystal : surv.scorePerTree;
    const pts = basePts * s.combo;
    s.score += pts;
    engine.addTrauma(0.24);
    s.toastText = res.kind === "crystal"
      ? `CRYSTAL OUTCROP SHATTERED -> +${res.crystals} CRYSTALS (+${pts})`
      : `PINE TIMBER SHATTERED -> +${res.timber} TIMBER (+${pts})`;
    s.toastTimer = 2.4;
    return true;
  }

  _lightCampfire(engine) {
    const s = this.state;
    const surv = engine.cartridge.survival;
    if (s.timber < surv.campfireTimberCost) return false;
    s.timber -= surv.campfireTimberCost;
    const fx = s.pos[0] + Math.sin(s.yaw) * 7.5;
    const fz = s.pos[2] + Math.cos(s.yaw) * 7.5;
    engine.props.addCampfire(fx, fz, engine.terrain, (t, i) => engine.emitAudio(t, i));
    s.score += surv.scorePerCampfire;
    s.warmth = clamp(s.warmth + 24.0, 0, surv.maxWarmth);
    s.toastText = `SURVIVAL CAMPFIRE LIT | WARMTH & STORM BEACON ACTIVE (+${surv.scorePerCampfire})`;
    s.toastTimer = 2.8;
    return true;
  }

  _updateAutopilot(engine, dt) {
    const s = this.state;
    const ap = engine.cartridge.autopilot;
    const reach = engine.gridCell.wildlands3d.destructibles.harvestReachMeters;

    s.autoPatrolAngle += ap.patrolAngularSpeed * dt;
    // Scenic figure-8 valley loop keeping river, mountains, deer herd, and ruins in view!
    const destX = Math.cos(s.autoPatrolAngle) * ap.patrolRadius;
    const destZ = Math.sin(s.autoPatrolAngle * 1.35) * (ap.patrolRadius * 0.72);

    // Bias smoothly toward nearest harvestable tree or glowing crystal outcrop
    const nearest = engine.props.findNearestHarvestable(s.pos[0], s.pos[2], 65.0);
    let goalX = destX;
    let goalZ = destZ;
    if (nearest && nearest.dist > 10.0) {
      goalX = lerp(destX, nearest.ref.x, 0.58);
      goalZ = lerp(destZ, nearest.ref.z, 0.58);
    }

    const dx = goalX - s.pos[0];
    const dz = goalZ - s.pos[2];
    const dist = Math.hypot(dx, dz) || 1;
    const vx = (dx / dist) * ap.speedTarget;
    const vz = (dz / dist) * ap.speedTarget;

    s.pos[0] += vx * dt;
    s.pos[2] += vz * dt;
    s.speed = ap.speedTarget;
    s.stridePhase += s.speed * 0.65 * dt;

    const targetYaw = Math.atan2(vx, vz);
    let diff = targetYaw - s.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    s.yaw += diff * clamp(dt * 5.2, 0, 1);

    // Smooth cinematic third-person camera yaw trailing explorer with subtle scenic sweep
    let cDiff = (s.yaw + Math.sin(engine.elapsedSec * 0.35) * 0.32) - s.camYaw;
    while (cDiff > Math.PI) cDiff -= Math.PI * 2;
    while (cDiff < -Math.PI) cDiff += Math.PI * 2;
    s.camYaw += cDiff * clamp(dt * 2.4, 0, 1);

    // Autonomous harvesting into shattering 3D wood & crystal shards
    s.autoHarvestTimer -= dt;
    if (s.autoHarvestTimer <= 0) {
      const harvestable = engine.props.findNearestHarvestable(s.pos[0], s.pos[2], reach * 1.35);
      if (harvestable) {
        this._performHarvest(engine, harvestable);
        s.autoHarvestTimer = ap.harvestIntervalSec;
      } else {
        s.autoHarvestTimer = 0.35;
      }
    }

    // Light warm survival campfires as the rainstorm rolls in!
    s.autoCampfireTimer -= dt;
    if (s.autoCampfireTimer <= 0 && s.timber >= engine.cartridge.survival.campfireTimberCost) {
      this._lightCampfire(engine);
      s.autoCampfireTimer = ap.campfireIntervalSec;
    }
  }

  _updateManual(engine, dt) {
    const s = this.state;
    const surv = engine.cartridge.survival;
    const keys = engine.input.keys;

    if (engine.input.mouseDeltaX !== 0) {
      s.camYaw -= engine.input.mouseDeltaX * engine.cartridge.camera.mouseYawSens;
    }

    let moveF = 0, moveR = 0;
    if (keys.has("KeyW") || keys.has("ArrowUp")) moveF += 1;
    if (keys.has("KeyS") || keys.has("ArrowDown")) moveF -= 1;
    if (keys.has("KeyD") || keys.has("ArrowRight")) moveR += 1;
    if (keys.has("KeyA") || keys.has("ArrowLeft")) moveR -= 1;

    const sprinting = (keys.has("ShiftLeft") || keys.has("ShiftRight")) && s.stamina > 8.0 && (moveF !== 0 || moveR !== 0);
    if (sprinting) {
      s.stamina = Math.max(0, s.stamina - surv.staminaDrainSprint * dt);
    } else {
      s.stamina = Math.min(surv.maxStamina, s.stamina + surv.staminaRecover * dt);
    }

    const fwdX = Math.sin(s.camYaw);
    const fwdZ = Math.cos(s.camYaw);
    const rightX = Math.cos(s.camYaw);
    const rightZ = -Math.sin(s.camYaw);

    let mx = fwdX * moveF + rightX * moveR;
    let mz = fwdZ * moveF + rightZ * moveR;
    const ml = Math.hypot(mx, mz);

    if (ml > 0.01) {
      mx /= ml; mz /= ml;
      const spd = sprinting ? surv.sprintSpeed : surv.walkSpeed;
      s.pos[0] += mx * spd * dt;
      s.pos[2] += mz * spd * dt;
      s.speed = spd;
      s.stridePhase += spd * 0.65 * dt;

      const targetYaw = Math.atan2(mx, mz);
      let diff = targetYaw - s.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      s.yaw += diff * clamp(dt * 8.5, 0, 1);
    } else {
      s.speed = damp(s.speed, 0, 10.0, dt);
    }

    const bound = engine.terrain.halfSpan * 0.82;
    s.pos[0] = clamp(s.pos[0], -bound, bound);
    s.pos[2] = clamp(s.pos[2], -bound, bound);

    if (keys.has("Space") && Math.abs(s.velY) < 0.05) {
      s.velY = surv.jumpSpeed;
    }

    if (engine.input.leftClicked && s.harvestCooldown <= 0) {
      const target = engine.props.findNearestHarvestable(
        s.pos[0],
        s.pos[2],
        engine.gridCell.wildlands3d.destructibles.harvestReachMeters
      );
      if (target && this._performHarvest(engine, target)) {
        s.harvestCooldown = surv.harvestCooldownSec;
      }
    }

    if (engine.input.fireKeyPressed) {
      this._lightCampfire(engine);
    }
  }

  getStats(engine) {
    const s = this.state;
    return {
      score: s.score,
      combo: s.combo,
      health: s.health,
      waveOrLap: engine.weather.currentPhaseIndex + 1,
      speedOrKills: engine.props.treesHarvested + engine.props.crystalsHarvested,
      entities: engine.fauna.agents.length + engine.props.shards.length + engine.props.campfires.length + engine.props.trees.length,
      status: engine.status
    };
  }

  onRenderHud(engine, ctx) {
    const s = this.state;
    const hud = engine.cartridge.hud;
    const w = engine.stageCanvas.width;
    const h = engine.stageCanvas.height;
    const wx = engine.weather;

    ctx.save();

    // 1. Top-Left Survival Vitals (HEALTH, STAMINA, WARMTH) + Live Dynamic Weather Badge
    this._drawPanel(ctx, 18, 16, 368, 134, hud.panelBg, hud.panelBorder);
    ctx.fillStyle = hud.accentEmerald;
    ctx.font = "800 16px 'Segoe UI', Inter, sans-serif";
    ctx.fillText("VOLUME 02: WILDLANDS SURVIVAL 3D", 32, 40);

    this._drawVitalBar(ctx, 32, 52, 220, 12, "HEALTH", s.health / 100, hud.accentEmerald);
    this._drawVitalBar(ctx, 32, 72, 220, 12, "STAMINA", s.stamina / 100, hud.accentCyan);
    this._drawVitalBar(ctx, 32, 92, 220, 12, "WARMTH", s.warmth / 100, hud.accentAmber);

    // Dynamic Weather Regime Indicator
    const weatherColor = wx.currentPhaseIndex === 0
      ? hud.accentAmber
      : (wx.currentPhaseIndex === 3 ? "#a5b8ff" : hud.accentCyan);
    ctx.fillStyle = weatherColor;
    ctx.fillRect(32, 114, 10, 18);
    ctx.font = "700 11px monospace";
    const rainPct = Math.round(wx.rainIntensity * 100);
    ctx.fillText(`WEATHER: ${wx.phaseLabel}  |  RAIN ${rainPct}%  |  BOLTS ${wx.lightningStrikeCount}`, 48, 127);

    // 2. Top-Right Score, Resources (Timber/Crystals), Wildlife Nearby & FPS Panel
    this._drawPanel(ctx, w - 404, 16, 386, 114, hud.panelBg, hud.panelBorder);
    ctx.textAlign = "right";
    ctx.fillStyle = hud.accentAmber;
    ctx.font = "800 24px monospace";
    ctx.fillText(`SCORE ${s.score.toLocaleString()}`, w - 32, 46);

    ctx.fillStyle = "#e3f5ef";
    ctx.font = "700 12px monospace";
    ctx.fillText(`TIMBER: ${s.timber}  |  CRYSTALS: ${s.crystals}  |  CAMPFIRES: ${engine.props.campfires.length}`, w - 32, 70);

    ctx.fillStyle = hud.accentEmerald;
    ctx.font = "700 12px monospace";
    ctx.fillText(
      `WILDLIFE NEARBY: ${engine.fauna.nearbyHerbivores} STAGS  /  ${engine.fauna.nearbyPredators} WOLVES`,
      w - 32,
      92
    );

    ctx.fillStyle = "#a9cfc3";
    ctx.font = "700 11px monospace";
    ctx.fillText(
      `SHARDS: ${engine.props.shards.length}  |  ${Math.round(engine.fps)} FPS  |  ${engine.autopilot ? "AUTOPILOT" : "MANUAL"}`,
      w - 32,
      114
    );
    ctx.textAlign = "left";

    // 3. Bottom-Right Circular Wilderness Compass Radar
    const rRad = hud.radarRadiusPx;
    const rCx = w - 18 - rRad - 14;
    const rCy = h - 18 - rRad - 16;
    const scale = rRad / hud.radarWorldRange;

    ctx.save();
    ctx.beginPath();
    ctx.arc(rCx, rCy, rRad + 6, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(6, 14, 22, 0.84)";
    ctx.fill();
    ctx.strokeStyle = hud.panelBorder;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Inner compass rings & cardinal labels
    ctx.strokeStyle = "rgba(72, 229, 155, 0.16)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(rCx, rCy, rRad * 0.5, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = "#8bc8b5";
    ctx.font = "700 10px monospace";
    ctx.textAlign = "center";
    ctx.fillText("N", rCx, rCy - rRad + 11);
    ctx.fillText("S", rCx, rCy + rRad - 4);
    ctx.fillText("W", rCx - rRad + 8, rCy + 4);
    ctx.fillText("E", rCx + rRad - 8, rCy + 4);

    // Helper mapping world (wx, wz) relative to player into radar circle
    const plotDot = (tx, tz, col, size) => {
      const dx = (tx - s.pos[0]) * scale;
      const dz = (tz - s.pos[2]) * scale;
      if (Math.hypot(dx, dz) > rRad - 4) return;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(rCx + dx, rCy + dz, size, 0, Math.PI * 2);
      ctx.fill();
    };

    // Plot nearby glowing crystal outcrops (cyan)
    for (let i = 0; i < engine.props.crystals.length; i++) {
      const c = engine.props.crystals[i];
      if (c.alive) plotDot(c.x, c.z, hud.accentCyan, 2.2);
    }
    // Plot active campfires (amber)
    for (let i = 0; i < engine.props.campfires.length; i++) {
      const cf = engine.props.campfires[i];
      plotDot(cf.x, cf.z, hud.accentAmber, 3.8);
    }
    // Plot wildlife herds (emerald stags & crimson wolves)
    for (let i = 0; i < engine.fauna.agents.length; i++) {
      const ag = engine.fauna.agents[i];
      plotDot(ag.x, ag.z, ag.kind === "herbivore" ? hud.accentEmerald : hud.accentCrimson, 2.6);
    }

    // Center explorer heading chevron
    ctx.save();
    ctx.translate(rCx, rCy);
    ctx.rotate(-s.yaw + Math.PI);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4.5, 5);
    ctx.lineTo(-4.5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = "#97c8ba";
    ctx.font = "700 10px monospace";
    ctx.fillText("WILDLANDS COMPASS", rCx, rCy + rRad + 18);
    ctx.restore();

    // 4. Bottom-Center Live Survival Event Toast & Action Hint (auto-sized width)
    if (s.toastTimer > 0 && s.toastText) {
      ctx.font = "700 12px monospace";
      const bw = Math.min(w - 320, Math.max(520, Math.ceil(ctx.measureText(s.toastText).width) + 40));
      const bx = (w - bw) * 0.5;
      const by = h - 56;
      this._drawPanel(ctx, bx, by, bw, 36, "rgba(8, 17, 26, 0.84)", "rgba(255, 184, 77, 0.48)");
      ctx.textAlign = "center";
      ctx.fillStyle = hud.accentAmber;
      ctx.fillText(s.toastText, w * 0.5, by + 22);
      ctx.textAlign = "left";
    }

    ctx.restore();
  }

  _drawVitalBar(ctx, x, y, barW, barH, label, frac, color) {
    ctx.fillStyle = "#b7d9cf";
    ctx.font = "700 11px monospace";
    ctx.fillText(label, x, y + 10);

    const bx = x + 68;
    ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
    ctx.fillRect(bx, y, barW, barH);
    ctx.fillStyle = color;
    ctx.fillRect(bx, y, Math.round(barW * clamp(frac, 0, 1)), barH);

    ctx.fillStyle = "#eef8f4";
    ctx.fillText(`${Math.round(clamp(frac, 0, 1) * 100)}%`, bx + barW + 8, y + 10);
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

  const game = new Volume02WildlandsGame();
  const engine = await bootWildlandsEngine({
    stageCanvas,
    overlayElement: overlay,
    callbacks: {
      onReset: (eng) => game.onReset(eng),
      onTitleIdle: (eng, dt) => game.onTitleIdle(eng, dt),
      onUpdate: (eng, dt) => game.onUpdate(eng, dt),
      onRenderHud: (eng, ctx) => game.onRenderHud(eng, ctx),
      getStats: (eng) => game.getStats(eng),
      getPlayerState: (eng) => game.getPlayerState(eng)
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
  console.error("VOLUME 02: WILDLANDS SURVIVAL 3D boot error:", err);
});
