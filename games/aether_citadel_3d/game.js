/**
 * AETHER CITADEL 3D - Third-Person Tactical Obsidian Arena Survival & Combat Shooter
 * Powered by Teleion 3D Engine (WebGL2 PBR + Multi-Pass Bloom + SpatialHash3D).
 */

import {
  Vec3, Mat4, clamp, damp, lerp, angleDiff, TWO_PI
} from "../../engines/engine_3d/math3d.js";
import { CollisionPrimitives3D, integrateKinematicBody } from "../../engines/engine_3d/physics3d.js";
import { ProceduralMeshFactory } from "../../engines/engine_3d/renderer_webgl2.js";
import { bootTeleion3DGame } from "../../engines/engine_3d/engine_3d.js";

function createAetherCitadelController() {
  let deckRegistered = false;
  let state = null;
  const tmpMat = Mat4.create();

  function initArena(kernel) {
    const c = kernel.cartridge;
    const aCfg = c.arena;
    const pCfg = c.player;
    const rng = kernel.rng;

    if (!deckRegistered) {
      const deckGeom = ProceduralMeshFactory.buildHexArenaDeck(
        aCfg.radius,
        aCfg.deckThickness,
        aCfg.deckSides
      );
      kernel.renderer.registerMesh("citadel_deck", deckGeom);
      deckRegistered = true;
    }

    // Symmetrical illuminated cover monoliths around central obelisk
    const monoliths = [];
    for (let i = 0; i < aCfg.monolithCount; i++) {
      const ang = (i / aCfg.monolithCount) * TWO_PI + Math.PI / 6;
      const x = Math.cos(ang) * aCfg.monolithRingRadius;
      const z = Math.sin(ang) * aCfg.monolithRingRadius;
      monoliths.push({
        x,
        z,
        radius: aCfg.monolithColliderRadius,
        scale: aCfg.monolithScale,
        yaw: ang
      });
    }

    // Surrounding floating abyss spires outside arena
    const outerSpires = [];
    for (let i = 0; i < aCfg.outerSpireCount; i++) {
      const ang = (i / aCfg.outerSpireCount) * TWO_PI + rng.range(-0.14, 0.14);
      const dist = rng.range(aCfg.outerSpireMinDist, aCfg.outerSpireMaxDist);
      outerSpires.push({
        ang,
        dist,
        y: rng.range(-24, -4),
        scaleX: rng.range(2.4, 4.6),
        scaleY: rng.range(3.8, 7.6),
        orbitSpeed: rng.range(0.015, 0.045) * (i % 2 === 0 ? 1 : -1),
        bobPhase: rng.range(0, TWO_PI),
        emissive: i % 2 === 0 ? [0.16, 0.92, 0.96] : [1.0, 0.72, 0.24]
      });
    }

    // Swirling volumetric abyss light wisps
    const wisps = [];
    for (let i = 0; i < aCfg.abyssWispCount; i++) {
      wisps.push({
        ang: rng.range(0, TWO_PI),
        dist: rng.range(aCfg.abyssWispMinDist, aCfg.abyssWispMaxDist),
        y: rng.range(-18, 22),
        riseSpeed: rng.range(1.2, 3.8),
        swirlSpeed: rng.range(0.18, 0.55) * (i % 2 === 0 ? 1 : -1),
        scale: rng.range(0.32, 0.82),
        color: i % 3 === 0 ? [1.0, 0.74, 0.28] : [0.22, 0.96, 1.0]
      });
    }

    const playerEid = kernel.ecs.createEntity("player_exo");
    const player = {
      eid: playerEid,
      x: pCfg.startX,
      y: 0,
      z: pCfg.startZ,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: Math.PI,
      radius: pCfg.radius,
      health: pCfg.maxHealth,
      invulnTimer: 0,
      fireTimer: 0,
      muzzleSide: 1,
      dashTimer: 0,
      dashCooldown: 0,
      dashDirX: 0,
      dashDirZ: -1,
      dashTrailTimer: 0,
      shockCharge: pCfg.shockwaveMaxCharge * 0.65,
      shockCooldown: 0
    };
    kernel.ecs.addComponent(playerEid, "player", player);

    state = {
      monoliths,
      outerSpires,
      wisps,
      player,
      enemies: [],
      playerProjectiles: [],
      enemyProjectiles: [],
      orbs: [],
      shards: [],
      shockwaves: [],
      dashGhosts: [],
      flashLights: [],
      wave: 0,
      waveClearTimer: 0,
      score: 0,
      combo: 1,
      comboTimer: 0,
      kills: 0,
      hitStopTimer: 0,
      aiOrbitSign: 1,
      aiOrbitFlipTimer: 4.5,
      camPos: Vec3.create(0, c.cameraRig.offsetY, c.cameraRig.offsetZ + pCfg.startZ),
      camTarget: Vec3.create(0, 1.2, pCfg.startZ * 0.4)
    };

    spawnNextWave(kernel);
    updateCamera(kernel, 1.0);
  }

  function spawnNextWave(kernel) {
    const c = kernel.cartridge;
    const wCfg = c.waves;
    const aCfg = c.arena;
    const rng = kernel.rng;
    state.wave++;

    const count = Math.min(wCfg.maxActiveEnemies, wCfg.baseEnemyCount + (state.wave - 1) * wCfg.enemiesPerWave);
    const spawnDist = aCfg.playableRadius - 3.0;

    for (let i = 0; i < count; i++) {
      let typeKey = "stalker";
      if (i % 5 === 2) typeKey = "juggernaut";
      else if (i % 3 === 1) typeKey = "spitter";

      const arch = c.archetypes[typeKey];
      const ang = (i / count) * TWO_PI + rng.range(-0.22, 0.22);
      const dist = rng.range(spawnDist * 0.68, spawnDist);
      let sx = Math.cos(ang) * dist;
      let sz = Math.sin(ang) * dist;

      // Ensure clear spawn away from player immediate position
      const dPlayer = Math.hypot(sx - state.player.x, sz - state.player.z);
      if (dPlayer < 13.0) {
        sx = -sx;
        sz = -sz;
      }

      const eid = kernel.ecs.createEntity(`hostile_${typeKey}`);
      const hpScale = 1 + (state.wave - 1) * 0.14;
      const enemy = {
        eid,
        type: typeKey,
        arch,
        x: sx,
        y: 0,
        z: sz,
        vx: 0,
        vy: 0,
        vz: 0,
        yaw: Math.atan2(state.player.x - sx, state.player.z - sz),
        hp: arch.hp * hpScale,
        maxHp: arch.hp * hpScale,
        radius: arch.radius,
        actionTimer: rng.range(0.55, 1.35),
        telegraphTimer: 0,
        lungeTimer: 0,
        lungeDirX: 0,
        lungeDirZ: 0,
        hitFlash: 0,
        orbitDir: i % 2 === 0 ? 1 : -1,
        spinPhase: rng.range(0, TWO_PI)
      };
      kernel.ecs.addComponent(eid, "hostile", enemy);
      state.enemies.push(enemy);
    }

    if (state.wave > 1) {
      kernel.hud.pushCallout(`WAVE ${state.wave} INCOMING`, kernel.config.hud.accentPrimary);
    }
  }

  function pushFlashLight(x, y, z, radius, color, intensity, life) {
    state.flashLights.push({ x, y, z, radius, color, intensity, age: 0, life });
    if (state.flashLights.length > 6) state.flashLights.shift();
  }

  function spawnShards(kernel, x, y, z, color, count, speedScale = 1.0) {
    const rng = kernel.rng;
    const vCfg = kernel.cartridge.vfx;
    for (let i = 0; i < count; i++) {
      if (state.shards.length >= vCfg.maxShards) state.shards.shift();
      const ang = rng.range(0, TWO_PI);
      const spd = rng.range(5, 19) * speedScale;
      state.shards.push({
        x: x + rng.signed() * 0.6,
        y: y + rng.range(0.4, 1.8),
        z: z + rng.signed() * 0.6,
        vx: Math.cos(ang) * spd,
        vy: rng.range(5, 16) * speedScale,
        vz: Math.sin(ang) * spd,
        rotX: rng.range(0, TWO_PI),
        rotY: rng.range(0, TWO_PI),
        spinX: rng.range(-12, 12),
        spinY: rng.range(-12, 12),
        scale: rng.range(0.28, 0.72),
        color,
        age: 0,
        life: rng.range(vCfg.shardLifeMin, vCfg.shardLifeMax)
      });
    }
  }

  function resolveArenaCollisions(entity) {
    const aCfg = kernelCartridgeRef.arena;
    // Central obelisk collision
    const obHit = CollisionPrimitives3D.sphereVsCylinderXZ(entity.x, entity.z, entity.radius, 0, 0, aCfg.obeliskRadius);
    if (obHit.hit) {
      entity.x += obHit.nx * obHit.penetration;
      entity.z += obHit.nz * obHit.penetration;
    }

    // Cover monolith collisions
    for (let i = 0; i < state.monoliths.length; i++) {
      const m = state.monoliths[i];
      const hit = CollisionPrimitives3D.sphereVsCylinderXZ(entity.x, entity.z, entity.radius, m.x, m.z, m.radius);
      if (hit.hit) {
        entity.x += hit.nx * hit.penetration;
        entity.z += hit.nz * hit.penetration;
      }
    }

    // Arena rim clamp
    const d = Math.hypot(entity.x, entity.z);
    const maxR = aCfg.playableRadius - entity.radius;
    if (d > maxR && d > 0.001) {
      const scale = maxR / d;
      entity.x *= scale;
      entity.z *= scale;
    }
  }

  let kernelCartridgeRef = null;

  function firePlayerCannon(kernel) {
    const p = state.player;
    const pCfg = kernel.cartridge.player;
    const fwdX = Math.sin(p.yaw);
    const fwdZ = Math.cos(p.yaw);
    const rightX = Math.cos(p.yaw);
    const rightZ = -Math.sin(p.yaw);

    p.muzzleSide *= -1;
    const sx = p.x + fwdX * pCfg.muzzleOffsetFwd + rightX * (p.muzzleSide * pCfg.muzzleOffsetSide);
    const sy = pCfg.muzzleOffsetY;
    const sz = p.z + fwdZ * pCfg.muzzleOffsetFwd + rightZ * (p.muzzleSide * pCfg.muzzleOffsetSide);

    state.playerProjectiles.push({
      x: sx,
      y: sy,
      z: sz,
      vx: fwdX * pCfg.projectileSpeed,
      vz: fwdZ * pCfg.projectileSpeed,
      yaw: p.yaw,
      radius: pCfg.projectileRadius,
      damage: pCfg.projectileDamage,
      age: 0,
      life: pCfg.projectileLife
    });

    p.fireTimer = pCfg.fireCooldown;
    pushFlashLight(sx, sy, sz, 11.0, [0.22, 0.94, 1.0], 2.8, 0.08);
    kernel.emitAudio("fire", 0.72);
  }

  function triggerDash(kernel, dirX, dirZ) {
    const p = state.player;
    const pCfg = kernel.cartridge.player;
    const len = Math.hypot(dirX, dirZ);
    p.dashDirX = len > 0.05 ? dirX / len : Math.sin(p.yaw);
    p.dashDirZ = len > 0.05 ? dirZ / len : Math.cos(p.yaw);
    p.dashTimer = pCfg.dashDuration;
    p.dashCooldown = pCfg.dashCooldown;
    p.invulnTimer = Math.max(p.invulnTimer, pCfg.dashDuration + 0.12);
    kernel.camera.chromaticBoost = Math.max(kernel.camera.chromaticBoost, 0.55);
    kernel.emitAudio("dash", 0.95);
    spawnShards(kernel, p.x, 1.0, p.z, [0.24, 0.95, 1.0], 8, 0.7);
  }

  function triggerShockwave(kernel) {
    const p = state.player;
    const pCfg = kernel.cartridge.player;
    p.shockCharge = 0;
    p.shockCooldown = pCfg.shockwaveCooldown;

    state.shockwaves.push({
      x: p.x,
      z: p.z,
      age: 0,
      life: 0.48,
      maxRadius: pCfg.shockwaveRadius,
      color: [0.22, 0.96, 1.0]
    });

    // Clear enemy projectiles within shockwave radius
    for (let i = state.enemyProjectiles.length - 1; i >= 0; i--) {
      const ep = state.enemyProjectiles[i];
      if (Math.hypot(ep.x - p.x, ep.z - p.z) < pCfg.shockwaveRadius) {
        spawnShards(kernel, ep.x, ep.y, ep.z, [0.85, 0.32, 1.0], 3, 0.6);
        state.enemyProjectiles.splice(i, 1);
      }
    }

    // Blast & damage enemies within radius
    let blasted = 0;
    for (let i = state.enemies.length - 1; i >= 0; i--) {
      const e = state.enemies[i];
      const dx = e.x - p.x;
      const dz = e.z - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist < pCfg.shockwaveRadius + e.radius) {
        blasted++;
        const inv = 1 / Math.max(dist, 0.1);
        e.vx += dx * inv * pCfg.shockwavePush;
        e.vz += dz * inv * pCfg.shockwavePush;
        damageEnemy(kernel, i, pCfg.shockwaveDamage, true);
      }
    }

    kernel.addTrauma(0.68);
    kernel.camera.chromaticBoost = 1.0;
    pushFlashLight(p.x, 2.2, p.z, 36.0, [0.25, 0.98, 1.0], 7.0, 0.35);
    kernel.emitAudio("shockwave", 1.2);
    kernel.hud.pushCallout(
      blasted > 0 ? `AETHER NOVA x${blasted}` : "AETHER NOVA",
      kernel.config.hud.accentPrimary
    );
    if (blasted >= 2) {
      state.hitStopTimer = kernel.cartridge.waves.hitStopHeavySec;
    }
  }

  function damageEnemy(kernel, enemyIndex, damage, fromShockwave = false) {
    const e = state.enemies[enemyIndex];
    if (!e) return;
    e.hp -= damage;
    e.hitFlash = 0.14;

    if (e.hp <= 0) {
      const c = kernel.cartridge;
      state.kills++;
      state.combo = Math.min(c.waves.maxCombo, state.combo + 1);
      state.comboTimer = c.waves.comboDecaySec;
      const pts = Math.round(e.arch.score * (1 + (state.combo - 1) * 0.25));
      state.score += pts;
      state.player.shockCharge = Math.min(
        c.player.shockwaveMaxCharge,
        state.player.shockCharge + c.player.shockwaveChargeOnKill
      );

      // Explosive faceted shard detonation + mini blast dome + dynamic flash light
      spawnShards(kernel, e.x, 1.2, e.z, e.arch.emissive, c.vfx.shardsPerKill, 1.15);
      state.shockwaves.push({
        x: e.x,
        z: e.z,
        age: 0,
        life: 0.34,
        maxRadius: e.type === "juggernaut" ? 7.5 : 4.6,
        color: e.arch.emissive
      });
      pushFlashLight(e.x, 1.8, e.z, 24.0, e.arch.emissive, 5.4, 0.26);

      // Drop glowing energy shard orb
      state.orbs.push({
        x: e.x,
        z: e.z,
        age: 0,
        life: 11.0
      });

      if (e.type === "juggernaut" && !fromShockwave) {
        state.hitStopTimer = c.waves.hitStopHeavySec;
        kernel.addTrauma(0.42);
        kernel.hud.pushCallout(`JUGGERNAUT SHATTERED +${pts}`, kernel.config.hud.accentGold);
      } else if (state.combo >= 3 && state.combo % 3 === 0) {
        kernel.hud.pushCallout(`COMBO x${state.combo}  +${pts}`, kernel.config.hud.accentSuccess);
      }

      kernel.emitAudio("explosion", e.type === "juggernaut" ? 1.2 : 0.85);
      kernel.ecs.destroyEntity(e.eid);
      state.enemies.splice(enemyIndex, 1);
    } else {
      spawnShards(kernel, e.x, 1.1, e.z, e.arch.emissive, kernel.cartridge.vfx.shardsPerHit, 0.72);
      kernel.emitAudio("hit", 0.55);
    }
  }

  function damagePlayer(kernel, amount) {
    const p = state.player;
    const pCfg = kernel.cartridge.player;
    if (p.invulnTimer > 0) return;
    p.invulnTimer = pCfg.invulnOnHitSec;
    p.health = Math.max(12, p.health - amount);
    state.combo = 1;
    kernel.addTrauma(0.55);
    kernel.camera.chromaticBoost = 0.82;
    kernel.emitAudio("hit", 1.15);
    spawnShards(kernel, p.x, 1.2, p.z, [1.0, 0.28, 0.42], 10, 0.9);
  }

  function computeAutopilot(kernel, dt) {
    const c = kernel.cartridge;
    const ai = c.autopilot;
    const aCfg = c.arena;
    const p = state.player;

    state.aiOrbitFlipTimer -= dt;
    if (state.aiOrbitFlipTimer <= 0) {
      state.aiOrbitSign *= -1;
      state.aiOrbitFlipTimer = kernel.rng.range(3.2, 6.0);
    }

    let moveX = 0;
    let moveZ = 0;
    let bestTarget = null;
    let bestTargetScore = -Infinity;
    let nearbyEnemyCount = 0;
    let urgentDangerX = 0;
    let urgentDangerZ = 0;
    let needDash = false;

    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      const dx = e.x - p.x;
      const dz = e.z - p.z;
      const dist = Math.hypot(dx, dz) || 0.01;
      const nx = dx / dist;
      const nz = dz / dist;

      // Target selection prioritizes telegraphing attackers and closest threats
      const teleBonus = e.telegraphTimer > 0 ? 45.0 : 0;
      const typeBonus = e.type === "spitter" ? 8.0 : (e.type === "stalker" ? 12.0 : 6.0);
      const tScore = (65.0 - dist) + teleBonus + typeBonus;
      if (tScore > bestTargetScore) {
        bestTargetScore = tScore;
        bestTarget = e;
      }

      if (dist < c.player.shockwaveRadius * 0.82) nearbyEnemyCount++;

      // Repel & kite around threats
      if (dist < ai.kiteIdealDist) {
        const weight = (ai.kiteIdealDist - dist) / ai.kiteIdealDist;
        moveX -= nx * (1.4 + weight * 2.8);
        moveZ -= nz * (1.4 + weight * 2.8);
        // Tangential strafe
        moveX += -nz * state.aiOrbitSign * 1.45;
        moveZ += nx * state.aiOrbitSign * 1.45;
      } else {
        // Gently close distance so combat stays kinetic
        moveX += nx * 0.45 - nz * state.aiOrbitSign * 0.7;
        moveZ += nz * 0.45 + nx * state.aiOrbitSign * 0.7;
      }

      if (dist < ai.dashTriggerDist && (e.lungeTimer > 0 || e.telegraphTimer > 0 || e.type === "stalker")) {
        needDash = true;
        urgentDangerX -= nx;
        urgentDangerZ -= nz;
      }
    }

    // Evade incoming enemy plasma bolts
    for (let i = 0; i < state.enemyProjectiles.length; i++) {
      const ep = state.enemyProjectiles[i];
      const rx = p.x - ep.x;
      const rz = p.z - ep.z;
      const dist = Math.hypot(rx, rz);
      if (dist < ai.projEvadeDist) {
        const pSpd = Math.hypot(ep.vx, ep.vz) || 1;
        const pnx = ep.vx / pSpd;
        const pnz = ep.vz / pSpd;
        const proj = rx * pnx + rz * pnz;
        if (proj > 0) {
          const perpX = rx - pnx * proj;
          const perpZ = rz - pnz * proj;
          const perpD = Math.hypot(perpX, perpZ) || 0.01;
          if (perpD < 3.4) {
            moveX += (perpX / perpD) * 4.5;
            moveZ += (perpZ / perpD) * 4.5;
            if (dist < 6.0) {
              needDash = true;
              urgentDangerX += perpX / perpD;
              urgentDangerZ += perpZ / perpD;
            }
          }
        }
      }
    }

    // Collect nearby glowing energy orbs
    let bestOrb = null;
    let bestOrbDist = ai.orbSeekDist;
    for (let i = 0; i < state.orbs.length; i++) {
      const o = state.orbs[i];
      const d = Math.hypot(o.x - p.x, o.z - p.z);
      if (d < bestOrbDist) {
        bestOrbDist = d;
        bestOrb = o;
      }
    }
    if (bestOrb) {
      const dx = bestOrb.x - p.x;
      const dz = bestOrb.z - p.z;
      const inv = 1 / Math.max(bestOrbDist, 0.1);
      moveX += dx * inv * ai.orbWeight;
      moveZ += dz * inv * ai.orbWeight;
    }

    // Soft repulsion from monoliths & central obelisk
    const avoidCircle = (cx, cz, rad, margin) => {
      const dx = p.x - cx;
      const dz = p.z - cz;
      const d = Math.hypot(dx, dz) || 0.01;
      const limit = rad + margin;
      if (d < limit) {
        const push = ((limit - d) / limit) * 3.8;
        moveX += (dx / d) * push;
        moveZ += (dz / d) * push;
      }
    };
    avoidCircle(0, 0, aCfg.obeliskRadius, ai.monolithRepelMargin);
    for (let i = 0; i < state.monoliths.length; i++) {
      const m = state.monoliths[i];
      avoidCircle(m.x, m.z, m.radius, ai.monolithRepelMargin);
    }

    // Soft repulsion from arena rim
    const rDist = Math.hypot(p.x, p.z);
    if (rDist > aCfg.playableRadius - ai.edgeRepelMargin) {
      const pull = ((rDist - (aCfg.playableRadius - ai.edgeRepelMargin)) / ai.edgeRepelMargin) * 4.2;
      moveX -= (p.x / Math.max(rDist, 0.1)) * pull;
      moveZ -= (p.z / Math.max(rDist, 0.1)) * pull;
    }

    // Velocity lead-targeting for twin plasma cannons
    let desiredYaw = p.yaw;
    let wantFire = false;
    if (bestTarget) {
      const dist = Math.hypot(bestTarget.x - p.x, bestTarget.z - p.z);
      const tLead = clamp(dist / c.player.projectileSpeed, 0, 0.75);
      const aimX = bestTarget.x + bestTarget.vx * tLead;
      const aimZ = bestTarget.z + bestTarget.vz * tLead;
      desiredYaw = Math.atan2(aimX - p.x, aimZ - p.z);
      wantFire = Math.abs(angleDiff(p.yaw, desiredYaw)) < 0.42;
    }

    const wantShockwave = p.shockCharge >= c.player.shockwaveMaxCharge &&
      p.shockCooldown <= 0 &&
      nearbyEnemyCount >= ai.shockwaveMinEnemies;

    const wantDash = needDash && p.dashCooldown <= 0;
    const dashDirX = Math.hypot(urgentDangerX, urgentDangerZ) > 0.1 ? urgentDangerX : moveX;
    const dashDirZ = Math.hypot(urgentDangerX, urgentDangerZ) > 0.1 ? urgentDangerZ : moveZ;

    return { moveX, moveZ, desiredYaw, wantFire, wantDash, dashDirX, dashDirZ, wantShockwave };
  }

  function updateCamera(kernel, blend) {
    const p = state.player;
    const rig = kernel.cartridge.cameraRig;
    const desiredTarget = Vec3.create(
      p.x * (1 - rig.leadFactor),
      1.35,
      p.z * (1 - rig.leadFactor)
    );
    const desiredEye = Vec3.create(
      p.x * 0.62,
      rig.offsetY,
      p.z * 0.62 + rig.offsetZ
    );
    Vec3.lerp(state.camPos, state.camPos, desiredEye, blend);
    Vec3.lerp(state.camTarget, state.camTarget, desiredTarget, blend);
    Vec3.copy(kernel.camera.eye, state.camPos);
    Vec3.copy(kernel.camera.target, state.camTarget);
    Vec3.set(kernel.camera.up, 0, 1, 0);
  }

  function onReset(kernel) {
    kernelCartridgeRef = kernel.cartridge;
    initArena(kernel);
  }

  function onIdlePreview(kernel, dt) {
    const rig = kernel.cartridge.cameraRig;
    const ang = (performance.now() * 0.001) * rig.orbitSpeedIdle;
    Vec3.set(kernel.camera.eye, Math.sin(ang) * 34.0, 24.0, Math.cos(ang) * 34.0);
    Vec3.set(kernel.camera.target, 0, 2.2, 0);
    Vec3.set(kernel.camera.up, 0, 1, 0);
    for (let i = 0; i < state.wisps.length; i++) {
      state.wisps[i].ang += state.wisps[i].swirlSpeed * dt;
    }
  }

  function onUpdate(kernel, dt) {
    kernelCartridgeRef = kernel.cartridge;
    const c = kernel.cartridge;
    const pCfg = c.player;
    const p = state.player;

    // Brief tactile hit-stop on dramatic heavy kills / shockwaves
    if (state.hitStopTimer > 0) {
      state.hitStopTimer = Math.max(0, state.hitStopTimer - dt);
      return;
    }

    // Update ambient outer spires & abyss wisps
    for (let i = 0; i < state.outerSpires.length; i++) {
      state.outerSpires[i].ang += state.outerSpires[i].orbitSpeed * dt;
    }
    for (let i = 0; i < state.wisps.length; i++) {
      const w = state.wisps[i];
      w.ang += w.swirlSpeed * dt;
      w.y += w.riseSpeed * dt;
      if (w.y > 24.0) w.y = -18.0;
    }

    // Combo decay & regen
    if (state.comboTimer > 0) {
      state.comboTimer -= dt;
      if (state.comboTimer <= 0) state.combo = 1;
    }
    p.health = Math.min(pCfg.maxHealth, p.health + pCfg.shieldRegenPerSec * dt);
    p.shockCharge = Math.min(pCfg.shockwaveMaxCharge, p.shockCharge + pCfg.shockwaveChargePerSec * dt);
    if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    if (p.fireTimer > 0) p.fireTimer = Math.max(0, p.fireTimer - dt);
    if (p.dashCooldown > 0) p.dashCooldown = Math.max(0, p.dashCooldown - dt);
    if (p.shockCooldown > 0) p.shockCooldown = Math.max(0, p.shockCooldown - dt);

    // Gather Autopilot or Manual input
    let moveX = 0;
    let moveZ = 0;
    let desiredYaw = p.yaw;
    let wantFire = false;
    let wantDash = false;
    let dashDirX = 0;
    let dashDirZ = 0;
    let wantShockwave = false;

    if (kernel.autopilot) {
      const cmd = computeAutopilot(kernel, dt);
      moveX = cmd.moveX;
      moveZ = cmd.moveZ;
      desiredYaw = cmd.desiredYaw;
      wantFire = cmd.wantFire;
      wantDash = cmd.wantDash;
      dashDirX = cmd.dashDirX;
      dashDirZ = cmd.dashDirZ;
      wantShockwave = cmd.wantShockwave;
    } else {
      const keys = kernel.input.keys;
      if (keys.has("KeyW") || keys.has("ArrowUp")) moveZ -= 1;
      if (keys.has("KeyS") || keys.has("ArrowDown")) moveZ += 1;
      if (keys.has("KeyA") || keys.has("ArrowLeft")) moveX -= 1;
      if (keys.has("KeyD") || keys.has("ArrowRight")) moveX += 1;
      // Approximate mouse aim direction on ground plane from normalized screen cursor
      const aimX = p.x + kernel.input.mouseNormX * 26.0;
      const aimZ = p.z + kernel.input.mouseNormY * 22.0;
      desiredYaw = Math.atan2(aimX - p.x, aimZ - p.z);
      wantFire = kernel.input.mouseDown || keys.has("KeyJ");
      wantDash = keys.has("Space") && p.dashCooldown <= 0;
      dashDirX = moveX;
      dashDirZ = moveZ;
      wantShockwave = keys.has("KeyE") && p.shockCharge >= pCfg.shockwaveMaxCharge && p.shockCooldown <= 0;
    }

    // Smooth yaw turn
    const diff = angleDiff(p.yaw, desiredYaw);
    p.yaw += diff * (1 - Math.exp(-c.autopilot.aimSlewRate * dt));

    if (wantDash) {
      triggerDash(kernel, dashDirX, dashDirZ);
    }
    if (wantShockwave) {
      triggerShockwave(kernel);
    }

    // Player movement / dash physics
    if (p.dashTimer > 0) {
      p.dashTimer = Math.max(0, p.dashTimer - dt);
      p.vx = p.dashDirX * pCfg.dashSpeed;
      p.vz = p.dashDirZ * pCfg.dashSpeed;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.dashTrailTimer += dt;
      if (p.dashTrailTimer >= pCfg.dashTrailInterval) {
        p.dashTrailTimer = 0;
        state.dashGhosts.push({ x: p.x, z: p.z, yaw: p.yaw, age: 0, life: 0.28 });
      }
    } else {
      const mLen = Math.hypot(moveX, moveZ);
      if (mLen > 0.01) {
        p.vx += (moveX / mLen) * pCfg.moveAccel * dt;
        p.vz += (moveZ / mLen) * pCfg.moveAccel * dt;
      }
      integrateKinematicBody(p, dt, pCfg.moveDrag, pCfg.maxSpeed);
    }
    resolveArenaCollisions(p);

    if (wantFire && p.fireTimer <= 0) {
      firePlayerCannon(kernel);
    }

    // Populate SpatialHash3D with active hostiles for fast broad-phase projectile/separation queries
    kernel.spatialHash.clear();
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      kernel.spatialHash.insert(i, e.x, 1.0, e.z, e.radius);
    }

    // Update Player Projectiles
    for (let i = state.playerProjectiles.length - 1; i >= 0; i--) {
      const pr = state.playerProjectiles[i];
      pr.age += dt;
      pr.x += pr.vx * dt;
      pr.z += pr.vz * dt;

      let remove = pr.age >= pr.life || Math.hypot(pr.x, pr.z) > c.arena.radius + 4;
      // Check cover monolith & obelisk block
      if (!remove) {
        if (Math.hypot(pr.x, pr.z) < c.arena.obeliskRadius + pr.radius * 0.5) {
          remove = true;
          spawnShards(kernel, pr.x, pr.y, pr.z, [0.22, 0.94, 1.0], 3, 0.5);
        } else {
          for (let mIdx = 0; mIdx < state.monoliths.length; mIdx++) {
            const m = state.monoliths[mIdx];
            if (Math.hypot(pr.x - m.x, pr.z - m.z) < m.radius + pr.radius * 0.4) {
              remove = true;
              spawnShards(kernel, pr.x, pr.y, pr.z, [0.22, 0.94, 1.0], 3, 0.5);
              break;
            }
          }
        }
      }

      // Check enemy collision via SpatialHash3D
      if (!remove) {
        const candidates = kernel.spatialHash.queryRadius(pr.x, 1.0, pr.z, pr.radius + 2.2, 12);
        for (let k = 0; k < candidates.length; k++) {
          const idx = candidates[k];
          const e = state.enemies[idx];
          if (!e) continue;
          const dist = Math.hypot(pr.x - e.x, pr.z - e.z);
          if (dist < e.radius + pr.radius) {
            remove = true;
            // Apply light knockback & damage
            const kSpd = Math.hypot(pr.vx, pr.vz) || 1;
            e.vx += (pr.vx / kSpd) * 3.8;
            e.vz += (pr.vz / kSpd) * 3.8;
            damageEnemy(kernel, idx, pr.damage, false);
            // Re-sync spatial hash if an enemy died
            kernel.spatialHash.clear();
            for (let j = 0; j < state.enemies.length; j++) {
              kernel.spatialHash.insert(j, state.enemies[j].x, 1.0, state.enemies[j].z, state.enemies[j].radius);
            }
            break;
          }
        }
      }

      if (remove) state.playerProjectiles.splice(i, 1);
    }

    // Update Hostile Archetypes AI & Physics
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      const arch = e.arch;
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
      e.spinPhase += dt * (e.type === "spitter" ? 3.2 : 1.6);

      const dx = p.x - e.x;
      const dz = p.z - e.z;
      const dist = Math.hypot(dx, dz) || 0.01;
      const nx = dx / dist;
      const nz = dz / dist;
      const targetYaw = Math.atan2(dx, dz);
      e.yaw += angleDiff(e.yaw, targetYaw) * (1 - Math.exp(-8 * dt));

      if (e.type === "stalker") {
        if (e.lungeTimer > 0) {
          e.lungeTimer = Math.max(0, e.lungeTimer - dt);
          e.vx = e.lungeDirX * arch.lungeSpeed;
          e.vz = e.lungeDirZ * arch.lungeSpeed;
        } else if (e.telegraphTimer > 0) {
          e.telegraphTimer -= dt;
          e.vx *= Math.exp(-8 * dt);
          e.vz *= Math.exp(-8 * dt);
          if (e.telegraphTimer <= 0) {
            e.lungeTimer = 0.34;
            e.lungeDirX = nx;
            e.lungeDirZ = nz;
            e.actionTimer = arch.lungeCooldown;
          }
        } else {
          e.actionTimer -= dt;
          const flank = Math.sin(kernel.elapsedSec * 3.2 + e.spinPhase) * 0.55;
          const ax = nx - nz * flank;
          const az = nz + nx * flank;
          e.vx += ax * arch.speed * 3.4 * dt;
          e.vz += az * arch.speed * 3.4 * dt;
          if (dist < arch.lungeRange && e.actionTimer <= 0) {
            e.telegraphTimer = arch.telegraphDur;
          }
        }
      } else if (e.type === "juggernaut") {
        if (e.telegraphTimer > 0) {
          e.telegraphTimer -= dt;
          e.vx *= Math.exp(-6 * dt);
          e.vz *= Math.exp(-6 * dt);
          if (e.telegraphTimer <= 0) {
            e.actionTimer = arch.slamCooldown;
            state.shockwaves.push({
              x: e.x, z: e.z, age: 0, life: 0.42, maxRadius: arch.slamRadius, color: [1.0, 0.52, 0.14]
            });
            pushFlashLight(e.x, 1.5, e.z, 22.0, [1.0, 0.52, 0.14], 4.8, 0.25);
            if (dist < arch.slamRadius + p.radius) {
              damagePlayer(kernel, arch.damage);
            }
          }
        } else {
          e.actionTimer -= dt;
          e.vx += nx * arch.speed * 2.8 * dt;
          e.vz += nz * arch.speed * 2.8 * dt;
          if (dist < arch.slamRange && e.actionTimer <= 0) {
            e.telegraphTimer = arch.telegraphDur;
          }
        }
      } else if (e.type === "spitter") {
        if (e.telegraphTimer > 0) {
          e.telegraphTimer -= dt;
          e.vx *= Math.exp(-5 * dt);
          e.vz *= Math.exp(-5 * dt);
          if (e.telegraphTimer <= 0) {
            e.actionTimer = arch.fireCooldown;
            state.enemyProjectiles.push({
              x: e.x + nx * 1.4,
              y: 1.25,
              z: e.z + nz * 1.4,
              vx: nx * arch.projSpeed,
              vz: nz * arch.projSpeed,
              radius: arch.projRadius,
              damage: arch.damage,
              age: 0,
              life: 2.8
            });
            pushFlashLight(e.x, 1.4, e.z, 14.0, [0.85, 0.28, 1.0], 3.4, 0.14);
          }
        } else {
          e.actionTimer -= dt;
          const radialErr = clamp((dist - arch.preferredRange) * 0.22, -1, 1);
          const ax = nx * radialErr - nz * e.orbitDir * 0.9;
          const az = nz * radialErr + nx * e.orbitDir * 0.9;
          e.vx += ax * arch.speed * 2.8 * dt;
          e.vz += az * arch.speed * 2.8 * dt;
          if (e.actionTimer <= 0 && dist < 32.0) {
            e.telegraphTimer = arch.telegraphDur;
          }
        }
      }

      // Soft separation between sibling enemies
      for (let j = i + 1; j < state.enemies.length; j++) {
        const o = state.enemies[j];
        const sdx = e.x - o.x;
        const sdz = e.z - o.z;
        const sd = Math.hypot(sdx, sdz);
        const minSep = e.radius + o.radius + 0.6;
        if (sd > 0.001 && sd < minSep) {
          const push = (minSep - sd) * kernel.config.spatial.separationStiffness * dt;
          e.vx += (sdx / sd) * push;
          e.vz += (sdz / sd) * push;
          o.vx -= (sdx / sd) * push;
          o.vz -= (sdz / sd) * push;
        }
      }

      const maxSpd = e.lungeTimer > 0 ? arch.lungeSpeed : arch.speed;
      integrateKinematicBody(e, dt, 4.2, maxSpd);
      resolveArenaCollisions(e);

      // Contact collision with player
      if (Math.hypot(p.x - e.x, p.z - e.z) < p.radius + e.radius) {
        damagePlayer(kernel, arch.damage * 0.75);
      }
    }

    // Update Enemy Plasma Projectiles
    for (let i = state.enemyProjectiles.length - 1; i >= 0; i--) {
      const ep = state.enemyProjectiles[i];
      ep.age += dt;
      ep.x += ep.vx * dt;
      ep.z += ep.vz * dt;
      let remove = ep.age >= ep.life || Math.hypot(ep.x, ep.z) > c.arena.radius + 4;
      if (!remove && Math.hypot(ep.x, ep.z) < c.arena.obeliskRadius + ep.radius * 0.5) remove = true;
      if (!remove) {
        for (let mIdx = 0; mIdx < state.monoliths.length; mIdx++) {
          const m = state.monoliths[mIdx];
          if (Math.hypot(ep.x - m.x, ep.z - m.z) < m.radius + ep.radius * 0.4) {
            remove = true;
            break;
          }
        }
      }
      if (!remove && Math.hypot(ep.x - p.x, ep.z - p.z) < p.radius + ep.radius) {
        damagePlayer(kernel, ep.damage);
        remove = true;
      }
      if (remove) state.enemyProjectiles.splice(i, 1);
    }

    // Update Collectible Energy Orbs
    for (let i = state.orbs.length - 1; i >= 0; i--) {
      const o = state.orbs[i];
      o.age += dt;
      const d = Math.hypot(p.x - o.x, p.z - o.z);
      if (d < pCfg.orbPickupRadius * 2.2) {
        // Magnetic pull toward player
        const inv = 1 / Math.max(d, 0.1);
        o.x += (p.x - o.x) * inv * 14.0 * dt;
        o.z += (p.z - o.z) * inv * 14.0 * dt;
      }
      if (d < pCfg.orbPickupRadius) {
        p.health = Math.min(pCfg.maxHealth, p.health + pCfg.orbHealAmount);
        p.shockCharge = Math.min(pCfg.shockwaveMaxCharge, p.shockCharge + pCfg.orbShockGain);
        state.score += pCfg.orbScore;
        kernel.emitAudio("gate", 0.72);
        state.orbs.splice(i, 1);
      } else if (o.age >= o.life) {
        state.orbs.splice(i, 1);
      }
    }

    // Update Shards, Shockwaves, Dash Ghosts, Flash Lights
    const grav = c.vfx.shardGravity;
    for (let i = state.shards.length - 1; i >= 0; i--) {
      const s = state.shards[i];
      s.age += dt;
      if (s.age >= s.life) {
        state.shards.splice(i, 1);
      } else {
        s.vy -= grav * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
        if (s.y < 0.25) {
          s.y = 0.25;
          s.vy = Math.abs(s.vy) * 0.45;
          s.vx *= 0.75;
          s.vz *= 0.75;
        }
        s.rotX += s.spinX * dt;
        s.rotY += s.spinY * dt;
      }
    }

    for (let i = state.shockwaves.length - 1; i >= 0; i--) {
      state.shockwaves[i].age += dt;
      if (state.shockwaves[i].age >= state.shockwaves[i].life) state.shockwaves.splice(i, 1);
    }
    for (let i = state.dashGhosts.length - 1; i >= 0; i--) {
      state.dashGhosts[i].age += dt;
      if (state.dashGhosts[i].age >= state.dashGhosts[i].life) state.dashGhosts.splice(i, 1);
    }
    for (let i = state.flashLights.length - 1; i >= 0; i--) {
      state.flashLights[i].age += dt;
      if (state.flashLights[i].age >= state.flashLights[i].life) state.flashLights.splice(i, 1);
    }

    // Wave progression
    if (state.enemies.length === 0) {
      if (state.waveClearTimer <= 0) {
        state.waveClearTimer = c.waves.spawnDelayBetweenWaves;
        const bonus = c.waves.waveClearBonus * state.wave;
        state.score += bonus;
        kernel.hud.pushCallout(`WAVE ${state.wave} CLEARED +${bonus}`, kernel.config.hud.accentSuccess);
        kernel.emitAudio("wave_clear", 1.15);
      } else {
        state.waveClearTimer -= dt;
        if (state.waveClearTimer <= 0) {
          spawnNextWave(kernel);
        }
      }
    }

    updateCamera(kernel, 1 - Math.exp(-c.cameraRig.lerpRate * dt));
  }

  function onRender(kernel, renderer) {
    const c = kernel.cartridge;
    const aCfg = c.arena;
    const p = state.player;
    const t = kernel.elapsedSec;

    // 1. Dynamic Point Lights (up to 8): central pulsing obelisk, player exo, flashes, closest projectiles
    const obPulse = 3.8 + 1.2 * Math.sin(t * 2.8);
    renderer.addPointLight(0, 7.5, 0, 38.0, 0.20, 0.94, 0.98, obPulse);
    renderer.addPointLight(p.x, 2.4, p.z, 22.0, 0.24, 0.96, 1.0, 3.4);

    for (let i = 0; i < state.flashLights.length; i++) {
      const fl = state.flashLights[i];
      const fade = 1.0 - fl.age / fl.life;
      renderer.addPointLight(fl.x, fl.y, fl.z, fl.radius, fl.color[0], fl.color[1], fl.color[2], fl.intensity * fade);
    }
    for (let i = 0; i < Math.min(2, state.enemyProjectiles.length); i++) {
      const ep = state.enemyProjectiles[i];
      renderer.addPointLight(ep.x, ep.y, ep.z, 12.0, 0.88, 0.28, 1.0, 2.8);
    }

    // 2. Citadel Obsidian Platform Deck (detailMode = 3: runic carved hex-slab obsidian)
    renderer.submitMesh("citadel_deck", Mat4.identity(tmpMat), {
      albedo: [0.10, 0.14, 0.20],
      roughness: 0.24,
      metallic: 0.78,
      emissiveColor: [0.14, 0.84, 0.94],
      emissiveIntensity: 0.82,
      fresnelColor: [0.18, 0.86, 0.95],
      fresnelStrength: 0.36,
      detailMode: 3
    });

    // 3. Central Pulsing Energy Obelisk + Orbiting Aether Cores
    Mat4.composeTRS(tmpMat, 0, 0, 0, t * 0.16, 0, 0, aCfg.obeliskScale, aCfg.obeliskScale, aCfg.obeliskScale);
    renderer.submitMesh("faceted_crystal", tmpMat, {
      albedo: [0.16, 0.22, 0.32],
      roughness: 0.22,
      metallic: 0.84,
      emissiveColor: [0.16, 0.90, 0.98],
      emissiveIntensity: 1.05 + 0.28 * Math.sin(t * 3.0),
      fresnelColor: [1.0, 0.74, 0.24],
      fresnelStrength: 0.58,
      detailMode: 3
    });

    for (let k = 0; k < 2; k++) {
      const ang = t * 1.45 + k * Math.PI;
      const ox = Math.cos(ang) * 4.4;
      const oz = Math.sin(ang) * 4.4;
      const oy = 7.2 + Math.sin(t * 2.5 + k) * 0.8;
      Mat4.composeTRS(tmpMat, ox, oy, oz, t * 2.4, t * 1.2, 0, 0.92, 0.92, 0.92);
      renderer.submitInstance("energy_core", tmpMat, [1.0, 0.82, 0.35], 0.15, [1.0, 0.76, 0.24], 2.4, {
        metallic: 0.8, fresnelColor: [1.0, 0.86, 0.35], fresnelStrength: 0.6
      });
    }

    // 4. Illuminated Cover Monoliths (GPU-instanced)
    for (let i = 0; i < state.monoliths.length; i++) {
      const m = state.monoliths[i];
      Mat4.composeTRS(tmpMat, m.x, 0, m.z, m.yaw, 0, 0, m.scale, m.scale, m.scale);
      renderer.submitInstance(
        "faceted_crystal",
        tmpMat,
        [0.18, 0.24, 0.34],
        0.26,
        i % 2 === 0 ? [0.18, 0.88, 0.96] : [1.0, 0.72, 0.28],
        1.15,
        { detailMode: 3, metallic: 0.76, fresnelColor: [0.22, 0.92, 1.0], fresnelStrength: 0.45 }
      );
    }

    // 5. Outer Floating Obsidian Spires in the Chasm (GPU-instanced)
    for (let i = 0; i < state.outerSpires.length; i++) {
      const sp = state.outerSpires[i];
      const sx = Math.cos(sp.ang) * sp.dist;
      const sz = Math.sin(sp.ang) * sp.dist;
      const sy = sp.y + Math.sin(t * 0.75 + sp.bobPhase) * 2.2;
      Mat4.composeTRS(tmpMat, sx, sy, sz, sp.ang, 0, 0, sp.scaleX, sp.scaleY, sp.scaleX);
      renderer.submitInstance(
        "faceted_crystal",
        tmpMat,
        [0.12, 0.17, 0.26],
        0.34,
        sp.emissive,
        0.92,
        { metallic: 0.65, fresnelColor: sp.emissive, fresnelStrength: 0.35 }
      );
    }

    // 6. Swirling Volumetric Abyss Wisps (GPU-instanced additive shards)
    for (let i = 0; i < state.wisps.length; i++) {
      const w = state.wisps[i];
      const wx = Math.cos(w.ang) * w.dist;
      const wz = Math.sin(w.ang) * w.dist;
      Mat4.composeTRS(tmpMat, wx, w.y, wz, w.ang * 2.0, t, 0, w.scale, w.scale * 2.2, w.scale);
      renderer.submitInstance("faceted_shard", tmpMat, w.color, 0.15, w.color, 2.2, { additive: true });
    }

    // 7. Player Hover-Exo + Dash Afterimages
    const hoverY = 0.22 + Math.sin(t * 4.5) * 0.10;
    const tiltPitch = clamp((p.vx * Math.sin(p.yaw) + p.vz * Math.cos(p.yaw)) * 0.012, -0.22, 0.22);
    const tiltRoll = clamp((-p.vx * Math.cos(p.yaw) + p.vz * Math.sin(p.yaw)) * 0.016, -0.26, 0.26);
    Mat4.composeTRS(tmpMat, p.x, hoverY, p.z, p.yaw, tiltPitch, tiltRoll, 1.18, 1.18, 1.18);
    const hitTint = p.invulnTimer > 0 && Math.floor(t * 24) % 2 === 0;
    renderer.submitMesh("articulated_frame", tmpMat, {
      albedo: hitTint ? [1.0, 0.45, 0.45] : [0.56, 0.64, 0.78],
      roughness: 0.20,
      metallic: 0.88,
      emissiveColor: p.shockCharge >= c.player.shockwaveMaxCharge ? [0.24, 0.98, 1.0] : [0.18, 0.86, 1.0],
      emissiveIntensity: p.dashTimer > 0 ? 1.65 : 1.15,
      fresnelColor: p.shockCharge >= c.player.shockwaveMaxCharge ? [1.0, 0.80, 0.26] : [0.22, 0.92, 1.0],
      fresnelStrength: 0.62
    });

    for (let i = 0; i < state.dashGhosts.length; i++) {
      const g = state.dashGhosts[i];
      const remain = 1.0 - g.age / g.life;
      Mat4.composeTRS(tmpMat, g.x, 0.2, g.z, g.yaw, 0, 0, 1.05, 1.05, 1.05);
      renderer.submitMesh("articulated_frame", tmpMat, {
        albedo: [0.20, 0.92, 1.0],
        roughness: 0.1,
        metallic: 0.2,
        emissiveColor: [0.22, 0.96, 1.0],
        emissiveIntensity: 2.0 * remain,
        fresnelColor: [0.22, 0.96, 1.0],
        fresnelStrength: 1.0,
        opacity: 0.42 * remain,
        additive: true
      });
    }

    // 8. Hostile 3D Archetypes + Telegraph Charge Rings
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      const arch = e.arch;
      const eHover = e.type === "spitter" ? (0.8 + Math.sin(e.spinPhase) * 0.26) : (0.14 + Math.sin(e.spinPhase * 2) * 0.06);
      const yawRender = e.type === "spitter" ? e.spinPhase : e.yaw;
      Mat4.composeTRS(tmpMat, e.x, eHover, e.z, yawRender, 0, 0, arch.scale, arch.scale, arch.scale);

      const flashed = e.hitFlash > 0;
      const tele = e.telegraphTimer > 0;
      const emColor = flashed ? [1.0, 1.0, 1.0] : (tele ? [1.0, 0.85, 0.22] : arch.emissive);
      const emInt = flashed ? 3.8 : (tele ? 2.8 : 1.45);

      renderer.submitMesh(arch.mesh, tmpMat, {
        albedo: flashed ? [1.0, 0.95, 0.95] : arch.albedo,
        roughness: 0.24,
        metallic: 0.82,
        emissiveColor: emColor,
        emissiveIntensity: emInt,
        fresnelColor: emColor,
        fresnelStrength: tele ? 1.1 : 0.65
      });

      // Telegraph glowing charge ring around attacking enemy
      if (tele) {
        const ringRad = e.radius * (1.35 + 0.35 * Math.sin(t * 28.0));
        Mat4.composeTRS(tmpMat, e.x, 0.15, e.z, t * 4.0, 0, 0, ringRad, 0.28, ringRad);
        renderer.submitMesh("shockwave_dome", tmpMat, {
          albedo: [1.0, 0.45, 0.18],
          roughness: 0.1,
          metallic: 0.1,
          emissiveColor: [1.0, 0.36, 0.16],
          emissiveIntensity: 3.0,
          fresnelColor: [1.0, 0.72, 0.24],
          fresnelStrength: 1.4,
          opacity: 0.72,
          additive: true,
          doubleSided: true
        });
      }
    }

    // 9. Player & Enemy Plasma Projectiles (GPU-instanced glowing streaks & cores)
    for (let i = 0; i < state.playerProjectiles.length; i++) {
      const pr = state.playerProjectiles[i];
      Mat4.composeTRS(tmpMat, pr.x, pr.y, pr.z, pr.yaw, 0, 0, 0.55, 0.55, 1.85);
      renderer.submitInstance("glowing_streak", tmpMat, [0.35, 0.98, 1.0], 0.1, [0.22, 0.96, 1.0], 3.4, { additive: true });
    }
    for (let i = 0; i < state.enemyProjectiles.length; i++) {
      const ep = state.enemyProjectiles[i];
      Mat4.composeTRS(tmpMat, ep.x, ep.y, ep.z, t * 6.0, t * 4.0, 0, 0.78, 0.78, 0.78);
      renderer.submitInstance("energy_core", tmpMat, [1.0, 0.32, 0.95], 0.1, [0.95, 0.24, 1.0], 3.2, { additive: true });
    }

    // 10. Collectible Glowing Energy Shard Orbs
    for (let i = 0; i < state.orbs.length; i++) {
      const o = state.orbs[i];
      const oy = 1.05 + Math.sin(t * 4.5 + i) * 0.24;
      Mat4.composeTRS(tmpMat, o.x, oy, o.z, t * 2.8 + i, t * 1.4, 0, 0.72, 0.72, 0.72);
      renderer.submitInstance("energy_core", tmpMat, [0.28, 1.0, 0.72], 0.14, [0.22, 1.0, 0.68], 2.6, {
        metallic: 0.5, fresnelColor: [0.35, 1.0, 0.85], fresnelStrength: 0.7
      });
    }

    // 11. Exploding Tumbling Shards (GPU-instanced)
    for (let i = 0; i < state.shards.length; i++) {
      const s = state.shards[i];
      const remain = 1.0 - s.age / s.life;
      Mat4.composeTRS(tmpMat, s.x, s.y, s.z, s.rotY, s.rotX, 0, s.scale * remain, s.scale * remain, s.scale * remain);
      renderer.submitInstance("faceted_shard", tmpMat, s.color, 0.15, s.color, 2.8 * remain, { additive: true });
    }

    // 12. Expanding Translucent Fresnel Shockwave Domes
    for (let i = 0; i < state.shockwaves.length; i++) {
      const sw = state.shockwaves[i];
      const frac = sw.age / sw.life;
      const rad = lerp(1.4, sw.maxRadius, 1 - Math.pow(1 - frac, 2.4));
      Mat4.composeTRS(tmpMat, sw.x, 0.12, sw.z, frac * 2.5, 0, 0, rad, rad * 0.42, rad);
      renderer.submitMesh("shockwave_dome", tmpMat, {
        albedo: sw.color,
        roughness: 0.1,
        metallic: 0.1,
        emissiveColor: sw.color,
        emissiveIntensity: 2.6 * (1 - frac),
        fresnelColor: sw.color,
        fresnelStrength: 1.5,
        opacity: (1 - frac) * 0.72,
        additive: true,
        doubleSided: true
      });
    }

    const novaReady = p.shockCharge >= c.player.shockwaveMaxCharge;

    return {
      hudState: {
        accentPrimary: "#38e8ff",
        accentSecondary: "#ffbe3b",
        primaryMetricLabel: "WAVE",
        primaryMetricValue: `${state.wave}  |  HOSTILES ${state.enemies.length}`,
        secondaryMetricLabel: "ELIMINATIONS",
        secondaryMetricValue: `${state.kills}`,
        secondaryMetricUnit: novaReady ? "NOVA READY [E]" : "COMBAT ACTIVE",
        healthLabel: "EXO INTEGRITY",
        healthRatio: p.health / c.player.maxHealth,
        energyLabel: novaReady ? "AETHER NOVA [READY]" : "AETHER NOVA CHARGE",
        energyRatio: p.shockCharge / c.player.shockwaveMaxCharge,
        controlsHint: "[WASD] Move  [Mouse] Aim/Fire  [Space] Dash  [E] Nova  [P] AI",
        drawRadar: (ctx, cx, cy, rad) => {
          const scale = (rad * 0.86) / aCfg.radius;

          // Arena hexagonal rim
          ctx.beginPath();
          for (let i = 0; i <= aCfg.deckSides; i++) {
            const a = (i / aCfg.deckSides) * TWO_PI;
            const rx = cx + Math.cos(a) * aCfg.radius * scale;
            const ry = cy + Math.sin(a) * aCfg.radius * scale;
            if (i === 0) ctx.moveTo(rx, ry);
            else ctx.lineTo(rx, ry);
          }
          ctx.strokeStyle = "rgba(56, 232, 255, 0.52)";
          ctx.lineWidth = 1.8;
          ctx.stroke();

          // Central obelisk + cover monoliths
          ctx.fillStyle = "rgba(255, 190, 59, 0.72)";
          ctx.beginPath();
          ctx.arc(cx, cy, aCfg.obeliskRadius * scale, 0, TWO_PI);
          ctx.fill();

          ctx.fillStyle = "rgba(130, 175, 220, 0.52)";
          for (let i = 0; i < state.monoliths.length; i++) {
            const m = state.monoliths[i];
            ctx.beginPath();
            ctx.arc(cx + m.x * scale, cy + m.z * scale, m.radius * scale, 0, TWO_PI);
            ctx.fill();
          }

          // Collectible energy orbs
          ctx.fillStyle = "#36f59e";
          for (let i = 0; i < state.orbs.length; i++) {
            const o = state.orbs[i];
            ctx.beginPath();
            ctx.arc(cx + o.x * scale, cy + o.z * scale, 2.2, 0, TWO_PI);
            ctx.fill();
          }

          // Hostiles color-coded by archetype
          for (let i = 0; i < state.enemies.length; i++) {
            const e = state.enemies[i];
            ctx.beginPath();
            ctx.arc(cx + e.x * scale, cy + e.z * scale, e.type === "juggernaut" ? 4.2 : 3.0, 0, TWO_PI);
            ctx.fillStyle = e.type === "stalker" ? "#ff4b6e" : (e.type === "juggernaut" ? "#ff9838" : "#c85cff");
            ctx.fill();
          }

          // Player marker + aim vector
          const px = cx + p.x * scale;
          const py = cy + p.z * scale;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px + Math.sin(p.yaw) * 11, py + Math.cos(p.yaw) * 11);
          ctx.strokeStyle = "rgba(56, 232, 255, 0.85)";
          ctx.lineWidth = 1.6;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(px, py, 4.2, 0, TWO_PI);
          ctx.fillStyle = "#38e8ff";
          ctx.fill();
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 1.3;
          ctx.stroke();
        }
      }
    };
  }

  function getStats(kernel) {
    if (!state) return {};
    return {
      score: state.score,
      combo: state.combo,
      health: state.player.health,
      waveOrLap: state.wave,
      speedOrKills: state.kills,
      entities: kernel.ecs.countEntities() + state.monoliths.length + state.outerSpires.length +
        state.playerProjectiles.length + state.enemyProjectiles.length + state.shards.length + state.orbs.length,
      status: kernel.status
    };
  }

  return { onReset, onIdlePreview, onUpdate, onRender, getStats };
}

bootTeleion3DGame({
  gameId: "aether_citadel_3d",
  title: "AETHER CITADEL 3D",
  gridUrl: "../../config/engine_3d_grid.json",
  cartridgeUrl: "./cartridge.json",
  stageCanvas: document.getElementById("stage-canvas"),
  glCanvas: document.getElementById("gl-canvas"),
  overlayElement: document.getElementById("start-overlay"),
  callbacks: createAetherCitadelController()
}).catch((err) => {
  console.error("AETHER CITADEL 3D boot failure:", err);
});
