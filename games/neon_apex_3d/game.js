/**
 * NEON APEX 3D - High-Speed Anti-Gravity Cyber-Canyon Megacity Racer
 * Powered by Teleion 3D Engine (WebGL2 PBR + Multi-Pass Bloom + Instanced Megacity).
 */

import {
  Vec3, Mat4, CatmullRomSpline3D, clamp, damp, lerp, wrapRange, wrapSigned, TWO_PI
} from "../../engines/engine_3d/math3d.js";
import { ProceduralMeshFactory } from "../../engines/engine_3d/renderer_webgl2.js";
import { bootTeleion3DGame } from "../../engines/engine_3d/engine_3d.js";

function createNeonApexController() {
  let spline = null;
  let trackMeshRegistered = false;
  let state = null;
  let radarPoints = [];

  const tmpPos = Vec3.create();
  const tmpRight = Vec3.create();
  const tmpUp = Vec3.create();
  const tmpFwd = Vec3.create();
  const tmpMat = Mat4.create();

  function buildTrackAndCity(kernel) {
    const c = kernel.cartridge;
    const tCfg = c.track;
    spline = new CatmullRomSpline3D(tCfg.controlPoints, {
      closed: true,
      bankFactor: tCfg.bankFactor,
      maxBankRad: tCfg.maxBankRad,
      lutResolution: tCfg.lutResolution
    });

    if (!trackMeshRegistered) {
      const trackGeom = ProceduralMeshFactory.buildSplineTrackMesh(
        spline,
        tCfg.halfWidth,
        tCfg.meshSegments,
        tCfg.railHeight
      );
      kernel.renderer.registerMesh("apex_track", trackGeom);
      trackMeshRegistered = true;
    }

    // Precompute normalized 2D radar spline coordinates
    radarPoints = [];
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    const samples = 96;
    const rawPts = [];
    for (let i = 0; i < samples; i++) {
      const p = spline.samplePointByParam(i / samples, Vec3.create());
      rawPts.push([p[0], p[2]]);
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[2] < minZ) minZ = p[2];
      if (p[2] > maxZ) maxZ = p[2];
    }
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const span = Math.max(maxX - minX, maxZ - minZ) * 0.56 || 1;
    for (let i = 0; i < rawPts.length; i++) {
      radarPoints.push([(rawPts[i][0] - cx) / span, (rawPts[i][1] - cz) / span]);
    }

    const rng = kernel.rng;
    const env = c.environment;
    const fCfg = c.features;
    const totalLen = spline.totalLength;

    // 1. Generate instanced cyber-skyscrapers framing both sides of the elevated canyon track
    const towers = [];
    const towerPalettes = [
      { albedo: [0.13, 0.19, 0.30], emissive: [0.10, 0.84, 1.0] },
      { albedo: [0.18, 0.13, 0.28], emissive: [1.0, 0.22, 0.78] },
      { albedo: [0.15, 0.17, 0.26], emissive: [1.0, 0.62, 0.18] },
      { albedo: [0.12, 0.20, 0.26], emissive: [0.18, 0.96, 0.68] }
    ];
    const clearDistSq = (env.towerTrackClearance || 28.0) * (env.towerTrackClearance || 28.0);
    for (let i = 0; i < env.towerCount; i++) {
      const dist = (i / env.towerCount) * totalLen + rng.range(-12, 12);
      const f = spline.sampleFrameAtDistance(dist);
      const side = (i % 2 === 0 ? 1 : -1);
      const offset = rng.range(env.towerMinOffset, env.towerMaxOffset) * side;
      const sx = rng.range(env.towerWidthMin, env.towerWidthMax);
      const sz = rng.range(env.towerWidthMin, env.towerWidthMax);
      const sy = rng.range(env.towerHeightMin, env.towerHeightMax);
      const baseY = f.pos[1] + rng.range(env.towerBaseYMin, env.towerBaseYMax);

      // Place tower offset horizontally from spline centerline
      const tx = f.pos[0] + f.right[0] * offset + rng.range(-8, 8);
      const tz = f.pos[2] + f.right[2] * offset + rng.range(-8, 8);

      // Verify clean clearance against all track loop segments
      let tooClose = false;
      for (let k = 0; k < rawPts.length; k++) {
        const dx = tx - rawPts[k][0];
        const dz = tz - rawPts[k][1];
        if (dx * dx + dz * dz < clearDistSq) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const yaw = rng.range(0, TWO_PI);
      const model = Mat4.composeTRS(Mat4.create(), tx, baseY, tz, yaw, 0, 0, sx, sy, sz);
      const pal = rng.pick(towerPalettes);
      towers.push({
        model,
        albedo: pal.albedo,
        roughness: rng.range(0.24, 0.46),
        emissive: pal.emissive,
        emissiveIntensity: rng.range(0.75, 1.35)
      });
    }

    // 2. Generate flying megacity traffic light-streaks gliding in parallel canyon lanes
    const traffic = [];
    for (let i = 0; i < env.trafficCount; i++) {
      const dir = i % 2 === 0 ? 1 : -1;
      traffic.push({
        dist: rng.range(0, totalLen),
        speed: rng.range(env.trafficSpeedMin, env.trafficSpeedMax) * dir,
        lateral: (i % 2 === 0 ? 1 : -1) * rng.range(tCfg.halfWidth + 8.0, env.trafficSpreadX),
        heightOffset: rng.range(env.trafficMinY, env.trafficMaxY),
        length: rng.range(5.5, 13.0),
        color: dir > 0 ? [0.22, 0.92, 1.0] : [1.0, 0.28, 0.62]
      });
    }

    // 3. Holographic Checkpoint Gates along the loop
    const gates = [];
    for (let i = 0; i < fCfg.gateCount; i++) {
      const dist = wrapRange(fCfg.firstGateDist + (i / fCfg.gateCount) * totalLen, totalLen);
      const f = spline.sampleFrameAtDistance(dist);
      const model = Mat4.fromBasis(Mat4.create(), f.right, f.up, f.forward, f.pos, 1.05, 1.05, 1.05);
      gates.push({
        id: i,
        dist,
        frame: f,
        model,
        flashTimer: 0,
        lastPassedLap: -1
      });
    }

    // 4. Glowing Chevron Boost Pads embedded on track
    const pads = [];
    const padBound = tCfg.halfWidth - fCfg.padHalfWidth - 1.4;
    for (let i = 0; i < fCfg.boostPadCount; i++) {
      const dist = wrapRange(fCfg.firstPadDist + (i / fCfg.boostPadCount) * totalLen, totalLen);
      const lanePattern = ((i % 3) - 1) * (padBound * 0.66) + rng.range(-0.9, 0.9);
      const lateral = clamp(lanePattern, -padBound, padBound);
      const f = spline.sampleFrameAtDistance(dist);
      // Remember screen-right is -f.right
      const pPos = Vec3.create(
        f.pos[0] - f.right[0] * lateral + f.up[0] * 0.06,
        f.pos[1] - f.right[1] * lateral + f.up[1] * 0.06,
        f.pos[2] - f.right[2] * lateral + f.up[2] * 0.06
      );
      const model = Mat4.fromBasis(Mat4.create(), f.right, f.up, f.forward, pPos, 1.0, 1.0, 1.0);
      pads.push({
        dist,
        lateral,
        pos: pPos,
        model,
        cooldown: 0
      });
    }

    // 5. Moving Holographic Energy Barriers
    const barriers = [];
    for (let i = 0; i < fCfg.barrierCount; i++) {
      const dist = wrapRange(fCfg.firstBarrierDist + (i / fCfg.barrierCount) * totalLen, totalLen);
      const f = spline.sampleFrameAtDistance(dist);
      barriers.push({
        dist,
        frame: f,
        phase: rng.range(0, TWO_PI),
        freq: rng.range(fCfg.barrierOscFreqMin, fCfg.barrierOscFreqMax),
        amp: fCfg.barrierOscAmp,
        lateral: 0,
        nearMissedLap: -1
      });
    }

    // 6. Rival Hover-Racers (registered in ECSWorld for live entity count)
    const rivals = c.rivals.map((r, idx) => {
      const eid = kernel.ecs.createEntity(`rival_${idx}`);
      const rState = {
        eid,
        name: r.name,
        dist: r.startDist,
        prevRelDist: r.startDist,
        lateral: r.lane,
        baseLane: r.lane,
        speed: r.speed,
        laneFreq: r.laneFreq,
        phase: idx * 1.37,
        albedo: r.albedo,
        emissive: r.emissive,
        pos: Vec3.create(),
        roll: 0,
        trail: []
      };
      kernel.ecs.addComponent(eid, "racer", rState);
      return rState;
    });

    // Player entity in ECSWorld
    const playerEid = kernel.ecs.createEntity("player_craft");
    const pCfg = c.player;
    const player = {
      eid: playerEid,
      dist: 0,
      totalDist: 0,
      lap: 1,
      lateral: 0,
      lateralVel: 0,
      speed: pCfg.baseSpeed,
      roll: 0,
      health: pCfg.maxHealth,
      boostEnergy: pCfg.boostMax * 0.78,
      boostPadTimer: 0,
      boosting: false,
      invulnTimer: 0,
      pos: Vec3.create(),
      frame: spline.sampleFrameAtDistance(0),
      trail: [],
      trailSampleTimer: 0
    };
    kernel.ecs.addComponent(playerEid, "player", player);

    // Register track features in ECS so entity telemetry reflects live world complexity
    for (let i = 0; i < gates.length; i++) kernel.ecs.createEntity(`gate_${i}`);
    for (let i = 0; i < barriers.length; i++) kernel.ecs.createEntity(`barrier_${i}`);

    state = {
      towers,
      traffic,
      gates,
      pads,
      barriers,
      rivals,
      player,
      sparks: [],
      sparkAccum: 0,
      shockRings: [],
      score: 0,
      combo: 1,
      comboTimer: 0,
      overtakes: 0,
      gatesPassed: 0,
      camPos: Vec3.create(),
      camTarget: Vec3.create(),
      camUp: Vec3.create(0, 1, 0),
      camInitialized: false,
      radarCenter: [cx, cz],
      radarSpan: span
    };

    // Snap initial player, rivals, and camera positions cleanly before first render
    updateCraftWorldPos(player, c.player.hoverHeight);
    for (let i = 0; i < rivals.length; i++) {
      updateCraftWorldPos(rivals[i], c.player.hoverHeight);
    }
    snapCamera(kernel, 1.0);
  }

  function updateCraftWorldPos(craft, hoverHeight) {
    const f = spline.sampleFrameAtDistance(craft.dist);
    craft.frame = f;
    const bob = Math.sin(craft.dist * 0.08 + (craft.phase || 0)) * 0.10;
    const h = hoverHeight + bob;
    // Screen-right is -f.right
    craft.pos[0] = f.pos[0] - f.right[0] * craft.lateral + f.up[0] * h;
    craft.pos[1] = f.pos[1] - f.right[1] * craft.lateral + f.up[1] * h;
    craft.pos[2] = f.pos[2] - f.right[2] * craft.lateral + f.up[2] * h;
  }

  function snapCamera(kernel, blend = 1.0) {
    const p = state.player;
    const rig = kernel.cartridge.cameraRig;
    const f = p.frame;
    const backDist = rig.followBack + (p.boosting ? rig.followBoostBackDelta : 0);

    const desiredEye = Vec3.create(
      p.pos[0] - f.forward[0] * backDist + f.up[0] * rig.followUp,
      p.pos[1] - f.forward[1] * backDist + f.up[1] * rig.followUp,
      p.pos[2] - f.forward[2] * backDist + f.up[2] * rig.followUp
    );
    const aheadFrame = spline.sampleFrameAtDistance(p.dist + rig.lookAheadDist);
    const desiredTarget = Vec3.create(
      aheadFrame.pos[0] - aheadFrame.right[0] * (p.lateral * 0.65) + aheadFrame.up[0] * rig.lookAheadUp,
      aheadFrame.pos[1] - aheadFrame.right[1] * (p.lateral * 0.65) + aheadFrame.up[1] * rig.lookAheadUp,
      aheadFrame.pos[2] - aheadFrame.right[2] * (p.lateral * 0.65) + aheadFrame.up[2] * rig.lookAheadUp
    );

    const bankMix = p.roll * rig.bankFollowFactor;
    const cosR = Math.cos(bankMix);
    const sinR = Math.sin(bankMix);
    const desiredUp = Vec3.create(
      f.up[0] * cosR - f.right[0] * sinR,
      f.up[1] * cosR - f.right[1] * sinR,
      f.up[2] * cosR - f.right[2] * sinR
    );
    Vec3.normalize(desiredUp, desiredUp);

    if (!state.camInitialized || blend >= 0.999) {
      Vec3.copy(state.camPos, desiredEye);
      Vec3.copy(state.camTarget, desiredTarget);
      Vec3.copy(state.camUp, desiredUp);
      state.camInitialized = true;
    } else {
      Vec3.lerp(state.camPos, state.camPos, desiredEye, blend);
      Vec3.lerp(state.camTarget, state.camTarget, desiredTarget, blend);
      Vec3.lerp(state.camUp, state.camUp, desiredUp, blend);
      Vec3.normalize(state.camUp, state.camUp);
    }

    Vec3.copy(kernel.camera.eye, state.camPos);
    Vec3.copy(kernel.camera.target, state.camTarget);
    Vec3.copy(kernel.camera.up, state.camUp);
  }

  function spawnSpark(x, y, z, vx, vy, vz, color, scale, life) {
    const maxS = state ? 140 : 0;
    if (state.sparks.length >= maxS) state.sparks.shift();
    state.sparks.push({ x, y, z, vx, vy, vz, color, scale, age: 0, life });
  }

  function spawnSparkBurst(kernel, pos, forward, color, count) {
    const rng = kernel.rng;
    const pCfg = kernel.cartridge.particles;
    for (let i = 0; i < count; i++) {
      spawnSpark(
        pos[0] - forward[0] * 2.4 + rng.signed() * 1.6,
        pos[1] + rng.range(-0.3, 0.7),
        pos[2] - forward[2] * 2.4 + rng.signed() * 1.6,
        -forward[0] * rng.range(14, 34) + rng.signed() * 14,
        rng.range(1, 9),
        -forward[2] * rng.range(14, 34) + rng.signed() * 14,
        color,
        rng.range(0.16, 0.34),
        rng.range(pCfg.sparkLifeMin, pCfg.sparkLifeMax)
      );
    }
  }

  function computeAutopilotInput(kernel) {
    const c = kernel.cartridge;
    const ai = c.autopilot;
    const p = state.player;
    const totalLen = spline.totalLength;
    const maxLat = c.track.halfWidth - c.player.lateralBoundMargin;
    const speed = Math.max(20, p.speed);
    const nLanes = ai.candidateLanes;

    let bestLane = 0;
    let bestCost = Infinity;
    let minBarrierClearance = Infinity;

    for (let i = 0; i < nLanes; i++) {
      const frac = nLanes > 1 ? (i / (nLanes - 1)) * 2 - 1 : 0;
      const candLat = frac * (maxLat * 0.88);
      let cost = Math.abs(candLat) * ai.centerWeight + Math.abs(candLat - p.lateral) * 0.35;

      // Predict moving barrier lateral positions at arrival time
      for (let bIdx = 0; bIdx < state.barriers.length; bIdx++) {
        const b = state.barriers[bIdx];
        const ahead = wrapRange(b.dist - p.dist, totalLen);
        if (ahead > 0 && ahead < ai.barrierLookaheadDist) {
          const tArrive = kernel.elapsedSec + ahead / speed;
          const predLat = Math.sin(tArrive * b.freq + b.phase) * b.amp;
          const halfDanger = c.features.barrierWidth * 0.5 + c.player.collisionRadius + 1.1;
          const dLat = Math.abs(candLat - predLat);
          if (dLat < halfDanger) {
            const urgency = 1.0 - ahead / ai.barrierLookaheadDist;
            cost += ai.barrierWeight * (1.0 + urgency * 2.2) * (1.0 - dLat / halfDanger);
          }
          if (ahead < 48.0) {
            minBarrierClearance = Math.min(minBarrierClearance, Math.abs(p.lateral - predLat));
          }
        }
      }

      // Target upcoming boost pads
      for (let padIdx = 0; padIdx < state.pads.length; padIdx++) {
        const pad = state.pads[padIdx];
        const ahead = wrapRange(pad.dist - p.dist, totalLen);
        if (ahead > 4 && ahead < ai.padLookaheadDist) {
          const dLat = Math.abs(candLat - pad.lateral);
          const weight = (1.0 - ahead / ai.padLookaheadDist) * ai.padWeight;
          cost -= weight * Math.exp(-(dLat * dLat) / 14.0);
        }
      }

      // Overtake slower rivals cleanly
      for (let rIdx = 0; rIdx < state.rivals.length; rIdx++) {
        const r = state.rivals[rIdx];
        const ahead = wrapRange(r.dist - p.dist, totalLen);
        if (ahead > 0 && ahead < ai.rivalLookaheadDist) {
          const dLat = Math.abs(candLat - r.lateral);
          const safeGap = 4.0;
          if (dLat < safeGap) {
            const urgency = 1.0 - ahead / ai.rivalLookaheadDist;
            cost += ai.rivalWeight * (1.0 + urgency) * (1.0 - dLat / safeGap);
          }
        }
      }

      if (cost < bestCost) {
        bestCost = cost;
        bestLane = candLat;
      }
    }

    const steerError = bestLane - p.lateral;
    const steer = clamp(steerError * ai.steerGain - p.lateralVel * 0.045, -1, 1);
    const wantBoost = p.boostEnergy >= ai.boostTriggerEnergy && minBarrierClearance > ai.boostSafeMargin;
    return { steer, wantBoost };
  }

  function addComboScore(kernel, basePoints, calloutText, color) {
    const fCfg = kernel.cartridge.features;
    state.combo = Math.min(fCfg.maxCombo, state.combo + 1);
    state.comboTimer = fCfg.comboDecaySec;
    const pts = Math.round(basePoints * (1 + (state.combo - 1) * 0.25));
    state.score += pts;
    if (calloutText) {
      kernel.hud.pushCallout(`${calloutText} +${pts}`, color);
    }
  }

  function onReset(kernel) {
    buildTrackAndCity(kernel);
  }

  function onIdlePreview(kernel, dt) {
    const p = state.player;
    p.dist = wrapRange(p.dist + kernel.cartridge.player.baseSpeed * 0.35 * dt, spline.totalLength);
    updateCraftWorldPos(p, kernel.cartridge.player.hoverHeight);
    snapCamera(kernel, 1 - Math.exp(-8 * dt));
  }

  function onUpdate(kernel, dt) {
    const c = kernel.cartridge;
    const pCfg = c.player;
    const fCfg = c.features;
    const p = state.player;
    const totalLen = spline.totalLength;
    const maxLat = c.track.halfWidth - pCfg.lateralBoundMargin;

    // Input: Autopilot or Manual
    let steer = 0;
    let wantBoost = false;
    if (kernel.autopilot) {
      const aiCmd = computeAutopilotInput(kernel);
      steer = aiCmd.steer;
      wantBoost = aiCmd.wantBoost;
    } else {
      const keys = kernel.input.keys;
      if (keys.has("KeyA") || keys.has("ArrowLeft")) steer -= 1;
      if (keys.has("KeyD") || keys.has("ArrowRight")) steer += 1;
      wantBoost = keys.has("Space") || keys.has("ShiftLeft") || keys.has("KeyW") || keys.has("ArrowUp");
    }

    // Boost logic
    if (p.boostPadTimer > 0) {
      p.boostPadTimer = Math.max(0, p.boostPadTimer - dt);
    }
    const manualBoostActive = wantBoost && p.boostEnergy > 4.0;
    const wasBoosting = p.boosting;
    p.boosting = manualBoostActive || p.boostPadTimer > 0;

    if (manualBoostActive && p.boostPadTimer <= 0) {
      p.boostEnergy = Math.max(0, p.boostEnergy - pCfg.boostDrainPerSec * dt);
      if (!wasBoosting) {
        kernel.emitAudio("boost", 0.9);
      }
    } else {
      p.boostEnergy = Math.min(pCfg.boostMax, p.boostEnergy + pCfg.boostRegenPerSec * dt);
    }

    // Forward speed & lateral dynamics
    const targetSpeed = p.boosting ? pCfg.boostSpeed : pCfg.maxCruiseSpeed;
    const rate = targetSpeed > p.speed ? pCfg.accelRate : pCfg.decelRate;
    p.speed = damp(p.speed, targetSpeed, rate / 45.0, dt);

    p.lateralVel += steer * pCfg.lateralAccel * dt;
    p.lateralVel *= Math.exp(-pCfg.lateralDamping * dt);
    p.lateralVel = clamp(p.lateralVel, -pCfg.maxLateralSpeed, pCfg.maxLateralSpeed);
    p.lateral += p.lateralVel * dt;
    if (Math.abs(p.lateral) > maxLat) {
      p.lateral = clamp(p.lateral, -maxLat, maxLat);
      p.lateralVel *= -0.25;
    }

    const targetRoll = clamp((p.lateralVel / pCfg.maxLateralSpeed) * pCfg.maxSteerRollRad + steer * 0.18, -pCfg.maxSteerRollRad, pCfg.maxSteerRollRad);
    p.roll = damp(p.roll, targetRoll, pCfg.rollLerpRate, dt);

    // Advance along spline & track lap progress
    const prevDist = p.dist;
    const stepDist = p.speed * dt;
    p.dist = wrapRange(p.dist + stepDist, totalLen);
    p.totalDist += stepDist;
    state.score += stepDist * fCfg.distanceScorePerUnit * (1 + (state.combo - 1) * 0.15);

    if (p.dist < prevDist) {
      p.lap++;
      addComboScore(kernel, fCfg.lapBonusScore, `LAP ${p.lap} START`, kernel.config.hud.accentGold);
      kernel.emitAudio("wave_clear", 1.0);
    }

    // Shield regen & invulnerability decay
    p.health = Math.min(pCfg.maxHealth, p.health + pCfg.shieldRegenPerSec * dt);
    if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    if (state.comboTimer > 0) {
      state.comboTimer -= dt;
      if (state.comboTimer <= 0) state.combo = 1;
    }

    updateCraftWorldPos(p, pCfg.hoverHeight);

    // Sample twin glowing exhaust ribbon trails
    p.trailSampleTimer += dt;
    if (p.trailSampleTimer >= pCfg.trailSpacing) {
      p.trailSampleTimer = 0;
      p.trail.unshift({
        pos: Vec3.copy(Vec3.create(), p.pos),
        right: Vec3.copy(Vec3.create(), p.frame.right),
        fwd: Vec3.copy(Vec3.create(), p.frame.forward),
        up: Vec3.copy(Vec3.create(), p.frame.up),
        boosting: p.boosting
      });
      if (p.trail.length > pCfg.trailSegments) p.trail.pop();
    }

    // Update FOV & chromatic boost
    const camCfg = kernel.config.camera;
    const targetFov = camCfg.fovDeg + (p.boosting ? camCfg.boostFovDeltaDeg : 0);
    kernel.camera.fovDeg = damp(kernel.camera.fovDeg, targetFov, camCfg.fovLerpRate, dt);
    if (p.boosting) {
      kernel.camera.chromaticBoost = Math.max(kernel.camera.chromaticBoost, 0.72);
    }

    // Update Checkpoint Gates
    for (let i = 0; i < state.gates.length; i++) {
      const g = state.gates[i];
      if (g.flashTimer > 0) g.flashTimer = Math.max(0, g.flashTimer - dt);
      const rel = wrapSigned(p.dist - g.dist, totalLen);
      if (rel >= 0 && rel < fCfg.gatePassTolerance && g.lastPassedLap !== p.lap) {
        g.lastPassedLap = p.lap;
        g.flashTimer = 0.75;
        state.gatesPassed++;
        addComboScore(kernel, fCfg.gateScore, "HYPER GATE", kernel.config.hud.accentPrimary);
        kernel.emitAudio("gate", 0.95);
        kernel.camera.chromaticBoost = Math.max(kernel.camera.chromaticBoost, 0.55);
        state.shockRings.push({
          pos: Vec3.copy(Vec3.create(), g.frame.pos),
          age: 0,
          life: 0.55,
          maxRadius: 15.0,
          color: [0.22, 0.95, 1.0]
        });
      }
    }

    // Update Chevron Boost Pads
    for (let i = 0; i < state.pads.length; i++) {
      const pad = state.pads[i];
      if (pad.cooldown > 0) {
        pad.cooldown = Math.max(0, pad.cooldown - dt);
        continue;
      }
      const dAlong = Math.abs(wrapSigned(p.dist - pad.dist, totalLen));
      const dLat = Math.abs(p.lateral - pad.lateral);
      if (dAlong < fCfg.padHalfLength && dLat < fCfg.padHalfWidth + pCfg.collisionRadius * 0.65) {
        pad.cooldown = 1.4;
        p.boostPadTimer = pCfg.boostPadTimerSec;
        p.boostEnergy = Math.min(pCfg.boostMax, p.boostEnergy + pCfg.boostPadGain);
        p.speed = Math.max(p.speed, pCfg.boostSpeed);
        addComboScore(kernel, fCfg.padScore, "TURBO BOOST", kernel.config.hud.accentSuccess);
        kernel.emitAudio("boost", 1.15);
        kernel.addTrauma(0.24);
        kernel.camera.chromaticBoost = 1.0;
        spawnSparkBurst(kernel, p.pos, p.frame.forward, [0.22, 1.0, 0.78], c.particles.burstCount);
      }
    }

    // Update Moving Energy Barriers
    for (let i = 0; i < state.barriers.length; i++) {
      const b = state.barriers[i];
      b.lateral = Math.sin(kernel.elapsedSec * b.freq + b.phase) * b.amp;
      const dAlong = Math.abs(wrapSigned(p.dist - b.dist, totalLen));
      if (dAlong < fCfg.barrierDepth + pCfg.collisionRadius) {
        const dLat = Math.abs(p.lateral - b.lateral);
        const hitDist = fCfg.barrierWidth * 0.5 + pCfg.collisionRadius * 0.75;
        if (dLat < hitDist && p.invulnTimer <= 0) {
          p.invulnTimer = pCfg.hitInvulnSec;
          p.health = Math.max(15, p.health - pCfg.barrierDamage);
          p.speed *= pCfg.barrierSlowFactor;
          state.combo = 1;
          kernel.addTrauma(0.62);
          kernel.emitAudio("hit", 1.1);
          kernel.hud.pushCallout("BARRIER GRAZE", kernel.config.hud.accentDanger);
          spawnSparkBurst(kernel, p.pos, p.frame.forward, [1.0, 0.34, 0.18], c.particles.burstCount);
        } else if (dLat >= hitDist && dLat < hitDist + fCfg.nearMissDist && b.nearMissedLap !== p.lap) {
          b.nearMissedLap = p.lap;
          addComboScore(kernel, fCfg.nearMissScore, "APEX NEAR MISS", kernel.config.hud.accentGold);
          kernel.emitAudio("overtake", 0.75);
        }
      }
    }

    // Update 5 Rival Hover-Racers & detect overtakes
    for (let i = 0; i < state.rivals.length; i++) {
      const r = state.rivals[i];
      const relBefore = wrapSigned(r.dist - p.dist, totalLen);
      // Gentle elastic rubberband so rivals stay visible & thrilling across laps
      const rubberAdjust = relBefore < -110 ? 18.0 : (relBefore > 220 ? -10.0 : 0);
      r.dist = wrapRange(r.dist + (r.speed + rubberAdjust) * dt, totalLen);
      const targetLat = clamp(
        r.baseLane + Math.sin(kernel.elapsedSec * r.laneFreq + r.phase) * 3.8,
        -maxLat * 0.85,
        maxLat * 0.85
      );
      const prevLat = r.lateral;
      r.lateral = damp(r.lateral, targetLat, 3.5, dt);
      r.roll = clamp(((r.lateral - prevLat) / Math.max(dt, 0.001)) * 0.04, -0.35, 0.35);
      updateCraftWorldPos(r, pCfg.hoverHeight);

      const relAfter = wrapSigned(r.dist - p.dist, totalLen);
      if (relBefore > 0 && relAfter <= 0 && Math.abs(relBefore - relAfter) < 40) {
        state.overtakes++;
        addComboScore(kernel, fCfg.overtakeScore, `OVERTAKE ${r.name}`, kernel.config.hud.accentSecondary);
        kernel.emitAudio("overtake", 1.0);
      }
    }

    // Update Flying Megacity Traffic Light-Streaks
    for (let i = 0; i < state.traffic.length; i++) {
      const tr = state.traffic[i];
      tr.dist = wrapRange(tr.dist + tr.speed * dt, totalLen);
    }

    // Emit thruster exhaust sparks
    const emitRate = p.boosting ? c.particles.boostEmitRate : c.particles.thrusterEmitRate;
    state.sparkAccum += emitRate * dt;
    const rng = kernel.rng;
    while (state.sparkAccum >= 1.0) {
      state.sparkAccum -= 1.0;
      const side = rng.next() > 0.5 ? 0.45 : -0.45;
      const f = p.frame;
      const sx = p.pos[0] + f.right[0] * side - f.forward[0] * 1.9;
      const sy = p.pos[1] + f.right[1] * side - f.forward[1] * 1.9;
      const sz = p.pos[2] + f.right[2] * side - f.forward[2] * 1.9;
      const col = p.boosting ? [0.25, 1.0, 0.88] : [0.22, 0.86, 1.0];
      spawnSpark(
        sx, sy, sz,
        -f.forward[0] * rng.range(8, 22) + rng.signed() * 3.5,
        rng.range(-1.5, 3.0),
        -f.forward[2] * rng.range(8, 22) + rng.signed() * 3.5,
        col,
        p.boosting ? rng.range(0.28, 0.52) : rng.range(0.18, 0.34),
        rng.range(c.particles.sparkLifeMin, c.particles.sparkLifeMax)
      );
    }

    // Update Sparks & Shock Rings
    for (let i = state.sparks.length - 1; i >= 0; i--) {
      const s = state.sparks[i];
      s.age += dt;
      if (s.age >= s.life) {
        state.sparks.splice(i, 1);
      } else {
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
      }
    }
    for (let i = state.shockRings.length - 1; i >= 0; i--) {
      const sr = state.shockRings[i];
      sr.age += dt;
      if (sr.age >= sr.life) state.shockRings.splice(i, 1);
    }

    // Smooth dynamic chase camera
    snapCamera(kernel, 1 - Math.exp(-c.cameraRig.posLerpRate * dt));
  }

  function composeCraftMatrix(out, frame, pos, roll, scale = 1.0) {
    const cosR = Math.cos(roll);
    const sinR = Math.sin(roll);
    for (let k = 0; k < 3; k++) {
      tmpRight[k] = frame.right[k] * cosR + frame.up[k] * sinR;
      tmpUp[k] = frame.up[k] * cosR - frame.right[k] * sinR;
    }
    return Mat4.fromBasis(out, tmpRight, tmpUp, frame.forward, pos, scale, scale, scale);
  }

  function onRender(kernel, renderer) {
    const c = kernel.cartridge;
    const p = state.player;
    const totalLen = spline.totalLength;

    // 1. Dynamic point lights (up to 8): player thruster, nearest rivals, nearest gate, nearest barrier
    renderer.addPointLight(
      p.pos[0], p.pos[1] + 0.5, p.pos[2],
      p.boosting ? 34.0 : 24.0,
      p.boosting ? 0.25 : 0.18,
      p.boosting ? 1.0 : 0.88,
      1.0,
      p.boosting ? 5.2 : 3.4
    );

    // Closest upcoming gate light
    let nearestGate = null;
    let nearestGateD = Infinity;
    for (let i = 0; i < state.gates.length; i++) {
      const g = state.gates[i];
      const d = wrapRange(g.dist - p.dist, totalLen);
      if (d < nearestGateD) {
        nearestGateD = d;
        nearestGate = g;
      }
    }
    if (nearestGate && nearestGateD < 140) {
      const gf = nearestGate.frame;
      renderer.addPointLight(
        gf.pos[0] + gf.up[0] * 6.0,
        gf.pos[1] + gf.up[1] * 6.0,
        gf.pos[2] + gf.up[2] * 6.0,
        42.0,
        nearestGate.flashTimer > 0 ? 0.25 : 0.22,
        nearestGate.flashTimer > 0 ? 1.0 : 0.82,
        nearestGate.flashTimer > 0 ? 0.65 : 1.0,
        nearestGate.flashTimer > 0 ? 5.5 : 3.6
      );
    }

    // Closest upcoming barrier warning light
    let nearestBar = null;
    let nearestBarD = Infinity;
    for (let i = 0; i < state.barriers.length; i++) {
      const b = state.barriers[i];
      const d = wrapRange(b.dist - p.dist, totalLen);
      if (d < nearestBarD) {
        nearestBarD = d;
        nearestBar = b;
      }
    }
    if (nearestBar && nearestBarD < 120) {
      const bf = nearestBar.frame;
      const bx = bf.pos[0] - bf.right[0] * nearestBar.lateral + bf.up[0] * 2.4;
      const by = bf.pos[1] - bf.right[1] * nearestBar.lateral + bf.up[1] * 2.4;
      const bz = bf.pos[2] - bf.right[2] * nearestBar.lateral + bf.up[2] * 2.4;
      renderer.addPointLight(bx, by, bz, 28.0, 1.0, 0.24, 0.16, 4.2);
    }

    // Nearest 3 rivals lights
    const sortedRivals = state.rivals
      .map((r) => ({ r, d: Math.abs(wrapSigned(r.dist - p.dist, totalLen)) }))
      .sort((a, b) => a.d - b.d);
    for (let i = 0; i < Math.min(3, sortedRivals.length); i++) {
      const r = sortedRivals[i].r;
      if (sortedRivals[i].d < 130) {
        renderer.addPointLight(r.pos[0], r.pos[1] + 0.6, r.pos[2], 20.0, r.emissive[0], r.emissive[1], r.emissive[2], 3.0);
      }
    }

    // 2. Render Banked Spline Track Deck (detailMode = 1: metallic tech grid + glowing racing lines)
    renderer.submitMesh("apex_track", Mat4.identity(tmpMat), {
      albedo: [0.16, 0.20, 0.29],
      roughness: 0.24,
      metallic: 0.78,
      emissiveColor: [0.95, 0.95, 1.0],
      emissiveIntensity: 1.05,
      fresnelColor: [0.22, 0.85, 1.0],
      fresnelStrength: 0.35,
      detailMode: 1
    });

    // 3. GPU-Instanced Megacity Skyline Towers (290 buildings in 1 draw call!)
    for (let i = 0; i < state.towers.length; i++) {
      const tw = state.towers[i];
      renderer.submitInstance(
        "stepped_tower",
        tw.model,
        tw.albedo,
        tw.roughness,
        tw.emissive,
        tw.emissiveIntensity,
        { detailMode: 2, metallic: 0.68, fresnelColor: [0.32, 0.55, 1.0], fresnelStrength: 0.28 }
      );
    }

    // 4. GPU-Instanced Flying Traffic Light-Streaks in the Megacity Abyss
    for (let i = 0; i < state.traffic.length; i++) {
      const tr = state.traffic[i];
      const tf = spline.sampleFrameAtDistance(tr.dist);
      tmpPos[0] = tf.pos[0] + tf.right[0] * tr.lateral;
      tmpPos[1] = tf.pos[1] + tr.heightOffset;
      tmpPos[2] = tf.pos[2] + tf.right[2] * tr.lateral;
      Mat4.fromBasis(tmpMat, tf.right, tf.up, tf.forward, tmpPos, 0.55, 0.45, tr.length);
      renderer.submitInstance(
        "glowing_streak",
        tmpMat,
        tr.color,
        0.2,
        tr.color,
        2.6,
        { additive: true, fresnelStrength: 0.1 }
      );
    }

    // 5. Holographic Checkpoint Gates (GPU-instanced)
    for (let i = 0; i < state.gates.length; i++) {
      const g = state.gates[i];
      const flashed = g.flashTimer > 0;
      const gCol = flashed ? [0.24, 1.0, 0.65] : [0.20, 0.88, 1.0];
      renderer.submitInstance(
        "portal_arch",
        g.model,
        [0.24, 0.28, 0.40],
        0.28,
        gCol,
        flashed ? 2.8 : 1.55,
        { metallic: 0.82, fresnelColor: gCol, fresnelStrength: 0.5 }
      );
    }

    // 6. Glowing Chevron Boost Pads (GPU-instanced)
    for (let i = 0; i < state.pads.length; i++) {
      const pad = state.pads[i];
      const pulse = 1.25 + 0.45 * Math.sin(kernel.elapsedSec * 7.0 + i);
      renderer.submitInstance(
        "chevron_pad",
        pad.model,
        [0.14, 0.24, 0.34],
        0.22,
        [0.18, 1.0, 0.72],
        pulse,
        { metallic: 0.75, fresnelColor: [0.2, 1.0, 0.8], fresnelStrength: 0.4 }
      );
    }

    // 7. Moving Holographic Energy Barriers
    for (let i = 0; i < state.barriers.length; i++) {
      const b = state.barriers[i];
      const bf = b.frame;
      tmpPos[0] = bf.pos[0] - bf.right[0] * b.lateral;
      tmpPos[1] = bf.pos[1] - bf.right[1] * b.lateral;
      tmpPos[2] = bf.pos[2] - bf.right[2] * b.lateral;
      Mat4.fromBasis(tmpMat, bf.right, bf.up, bf.forward, tmpPos, 1.0, 1.0, 1.0);
      renderer.submitMesh("hazard_wall", tmpMat, {
        albedo: [0.35, 0.14, 0.18],
        roughness: 0.25,
        metallic: 0.55,
        emissiveColor: [1.0, 0.24, 0.14],
        emissiveIntensity: 1.5,
        fresnelColor: [1.0, 0.45, 0.18],
        fresnelStrength: 0.85,
        detailMode: 4,
        opacity: 0.84
      });
    }

    // 8. Rival Hover-Racers + Thruster Plumes
    for (let i = 0; i < state.rivals.length; i++) {
      const r = state.rivals[i];
      composeCraftMatrix(tmpMat, r.frame, r.pos, r.roll, 1.08);
      renderer.submitMesh("swept_hull", tmpMat, {
        albedo: r.albedo,
        roughness: 0.20,
        metallic: 0.85,
        emissiveColor: r.emissive,
        emissiveIntensity: 1.45,
        fresnelColor: r.emissive,
        fresnelStrength: 0.65
      });

      // Twin glowing thruster plumes behind each rival
      for (const side of [-0.44, 0.44]) {
        tmpPos[0] = r.pos[0] + r.frame.right[0] * side - r.frame.forward[0] * 2.55;
        tmpPos[1] = r.pos[1] + r.frame.right[1] * side - r.frame.forward[1] * 2.55;
        tmpPos[2] = r.pos[2] + r.frame.right[2] * side - r.frame.forward[2] * 2.55;
        Mat4.fromBasis(tmpMat, r.frame.right, r.frame.up, r.frame.forward, tmpPos, 0.45, 0.45, 1.65);
        renderer.submitInstance("glowing_streak", tmpMat, r.emissive, 0.15, r.emissive, 2.8, { additive: true });
      }
    }

    // 9. Player Anti-Gravity Craft + Dual Ribbon Trails
    const pEmissive = p.boosting ? [0.16, 1.0, 0.86] : [0.12, 0.82, 1.0];
    composeCraftMatrix(tmpMat, p.frame, p.pos, p.roll, 1.22);
    renderer.submitMesh("swept_hull", tmpMat, {
      albedo: [0.68, 0.76, 0.88],
      roughness: 0.18,
      metallic: 0.90,
      emissiveColor: pEmissive,
      emissiveIntensity: p.boosting ? 1.25 : 0.95,
      fresnelColor: pEmissive,
      fresnelStrength: 0.55
    });

    // Twin sleek engine glow trails trailing cleanly behind the nozzles
    for (let i = 1; i < p.trail.length; i++) {
      const tr = p.trail[i];
      const frac = 1.0 - i / Math.max(1, p.trail.length);
      const col = tr.boosting ? [0.16, 0.95, 0.78] : [0.12, 0.76, 1.0];
      for (const side of [-0.48, 0.48]) {
        tmpPos[0] = tr.pos[0] + tr.right[0] * side - tr.fwd[0] * 2.75;
        tmpPos[1] = tr.pos[1] + tr.right[1] * side - tr.fwd[1] * 2.75;
        tmpPos[2] = tr.pos[2] + tr.right[2] * side - tr.fwd[2] * 2.75;
        Mat4.fromBasis(
          tmpMat, tr.right, tr.up, tr.fwd, tmpPos,
          0.20 * frac + 0.05,
          0.16 * frac + 0.04,
          (tr.boosting ? 1.65 : 1.15) * frac + 0.30
        );
        renderer.submitInstance("glowing_streak", tmpMat, col, 0.1, col, 1.05 * frac, { additive: true });
      }
    }

    // 10. GPU-Instanced Thruster & Boost Sparks
    for (let i = 0; i < state.sparks.length; i++) {
      const s = state.sparks[i];
      const remain = 1.0 - s.age / s.life;
      Mat4.composeTRS(tmpMat, s.x, s.y, s.z, s.age * 8, s.age * 5, 0, s.scale * remain, s.scale * remain, s.scale * 2.0 * remain);
      renderer.submitInstance("faceted_shard", tmpMat, s.color, 0.15, s.color, 1.45 * remain, { additive: true });
    }

    // 11. Gate Pass Expanding Shockwave Domes
    for (let i = 0; i < state.shockRings.length; i++) {
      const sr = state.shockRings[i];
      const t = sr.age / sr.life;
      const rad = lerp(2.5, sr.maxRadius, t);
      Mat4.composeTRS(tmpMat, sr.pos[0], sr.pos[1], sr.pos[2], 0, 0, 0, rad, rad * 0.45, rad);
      renderer.submitMesh("shockwave_dome", tmpMat, {
        albedo: sr.color,
        roughness: 0.1,
        metallic: 0.2,
        emissiveColor: sr.color,
        emissiveIntensity: 2.2 * (1 - t),
        fresnelColor: sr.color,
        fresnelStrength: 1.2,
        opacity: (1 - t) * 0.65,
        additive: true,
        doubleSided: true
      });
    }

    // Compute live race rank among 6 racers
    let rank = 1;
    for (let i = 0; i < state.rivals.length; i++) {
      if (wrapSigned(state.rivals[i].dist - p.dist, totalLen) > 0) rank++;
    }

    const displayKmh = Math.round(p.speed * c.player.speedDisplayScale);

    return {
      postOverrides: {
        bloomIntensity: p.boosting
          ? (kernel.config.postprocess.bloomIntensity * 1.22)
          : kernel.config.postprocess.bloomIntensity
      },
      hudState: {
        accentPrimary: "#38e8ff",
        accentSecondary: "#ff4fd8",
        primaryMetricLabel: "LAP",
        primaryMetricValue: `${p.lap}  |  POS P${rank}/6`,
        secondaryMetricLabel: "HYPER VELOCITY",
        secondaryMetricValue: `${displayKmh}`,
        secondaryMetricUnit: p.boosting ? "KM/H [TURBO]" : "KM/H",
        healthLabel: "HULL SHIELD",
        healthRatio: p.health / c.player.maxHealth,
        energyLabel: "HYPER BOOST",
        energyRatio: p.boostEnergy / c.player.boostMax,
        controlsHint: "[A/D] Steer  [Space] Boost  [P] AI  [R] Reset",
        drawRadar: (ctx, cx, cy, rad) => {
          // Track spline loop
          ctx.beginPath();
          for (let i = 0; i < radarPoints.length; i++) {
            const rx = cx + radarPoints[i][0] * (rad * 0.82);
            const ry = cy + radarPoints[i][1] * (rad * 0.82);
            if (i === 0) ctx.moveTo(rx, ry);
            else ctx.lineTo(rx, ry);
          }
          ctx.closePath();
          ctx.strokeStyle = "rgba(56, 232, 255, 0.55)";
          ctx.lineWidth = 2.4;
          ctx.stroke();

          // Rivals
          const [rcx, rcz] = state.radarCenter;
          const rspan = state.radarSpan;
          for (let i = 0; i < state.rivals.length; i++) {
            const rv = state.rivals[i];
            const rx = cx + ((rv.pos[0] - rcx) / rspan) * (rad * 0.82);
            const ry = cy + ((rv.pos[2] - rcz) / rspan) * (rad * 0.82);
            ctx.beginPath();
            ctx.arc(rx, ry, 3.2, 0, TWO_PI);
            ctx.fillStyle = "#ff4fd8";
            ctx.fill();
          }

          // Player marker
          const px = cx + ((p.pos[0] - rcx) / rspan) * (rad * 0.82);
          const py = cy + ((p.pos[2] - rcz) / rspan) * (rad * 0.82);
          ctx.beginPath();
          ctx.arc(px, py, 4.6, 0, TWO_PI);
          ctx.fillStyle = "#36f59e";
          ctx.fill();
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      }
    };
  }

  function getStats(kernel) {
    if (!state) return {};
    const p = state.player;
    return {
      score: state.score,
      combo: state.combo,
      health: p.health,
      waveOrLap: p.lap,
      speedOrKills: Math.round(p.speed * kernel.cartridge.player.speedDisplayScale),
      entities: kernel.ecs.countEntities() + state.towers.length + state.traffic.length + state.sparks.length,
      status: kernel.status
    };
  }

  return { onReset, onIdlePreview, onUpdate, onRender, getStats };
}

bootTeleion3DGame({
  gameId: "neon_apex_3d",
  title: "NEON APEX 3D",
  gridUrl: "../../config/engine_3d_grid.json",
  cartridgeUrl: "./cartridge.json",
  stageCanvas: document.getElementById("stage-canvas"),
  glCanvas: document.getElementById("gl-canvas"),
  overlayElement: document.getElementById("start-overlay"),
  callbacks: createNeonApexController()
}).catch((err) => {
  console.error("NEON APEX 3D boot failure:", err);
});
