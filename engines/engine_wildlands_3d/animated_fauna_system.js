/**
 * Domain-agnostic Articulated 3D Fauna Ecosystem System.
 * Simulates multi-part animated Herbivore Herds (grazing & fleeing stags with
 * antlers + 4 striding legs) and Predator Packs (patrolling/stalking wolves
 * with glowing amber eyes that avoid blazing campfires).
 */

import { clamp, lerp } from "./math_spatial.js";

export const FAUNA_MAT_MATTE = 0.0;
export const FAUNA_MAT_EMISSIVE = 2.0;

export class AnimatedFaunaSystem {
  constructor(faunaCfg) {
    this.cfg = faunaCfg;
    this.agents = [];
    this.herdCenters = [];
    this.nearbyHerbivores = 0;
    this.nearbyPredators = 0;
  }

  clear() {
    this.agents.length = 0;
    this.herdCenters.length = 0;
    this.nearbyHerbivores = 0;
    this.nearbyPredators = 0;
  }

  populate(terrain, rng) {
    this.clear();

    // 1. Spawn Herbivore Stag/Deer Herds in scenic sunlit meadows near the player's valley
    for (let h = 0; h < this.cfg.herbivoreHerdCount; h++) {
      // Place Herds 0 & 1 right along the central valley meadow so bounding stags are front & center!
      const angle = h === 0 ? 0.55 : (h === 1 ? -0.45 : ((h / this.cfg.herbivoreHerdCount) * Math.PI * 2 + rng.range(-0.3, 0.3)));
      const radius = h === 0 ? 44.0 : (h === 1 ? 66.0 : rng.range(this.cfg.spawnMinRadius + 45.0, this.cfg.spawnMaxRadius));
      const cx = Math.cos(angle) * radius;
      const cz = Math.sin(angle) * radius;
      this.herdCenters.push({ x: cx, z: cz, kind: "herbivore" });

      for (let m = 0; m < this.cfg.herbivoresPerHerd; m++) {
        const ax = cx + rng.range(-16.0, 16.0);
        const az = cz + rng.range(-16.0, 16.0);
        const ay = Math.max(terrain.waterLevel + 1.0, terrain.sampleHeight(ax, az));
        const isStag = (m % 2 === 0);
        this.agents.push({
          kind: "herbivore",
          herdIdx: h,
          isStag,
          x: ax,
          y: ay,
          z: az,
          vx: 0,
          vz: 0,
          yaw: rng.range(0, Math.PI * 2),
          speed: 0,
          stridePhase: rng.range(0, Math.PI * 2),
          grazePhase: rng.range(0, Math.PI * 2),
          state: "graze",
          alertTimer: 0,
          wanderAngle: rng.range(0, Math.PI * 2),
          wanderTimer: rng.range(1.5, 4.5),
          scale: isStag ? rng.range(1.26, 1.48) : rng.range(1.06, 1.22),
          coatRgb: isStag ? [0.64, 0.41, 0.22] : [0.72, 0.52, 0.32]
        });
      }
    }

    // 2. Spawn Shadow Wolf Packs patrolling rocky ridges & dark pine groves
    for (let p = 0; p < this.cfg.predatorPackCount; p++) {
      const angle = p === 0 ? 1.12 : ((p / this.cfg.predatorPackCount) * Math.PI * 2 + 0.9);
      const radius = p === 0 ? 64.0 : rng.range(this.cfg.spawnMinRadius + 65.0, this.cfg.spawnMaxRadius);
      const cx = Math.cos(angle) * radius;
      const cz = Math.sin(angle) * radius;
      this.herdCenters.push({ x: cx, z: cz, kind: "predator" });

      for (let m = 0; m < this.cfg.predatorsPerPack; m++) {
        const ax = cx + rng.range(-13.0, 13.0);
        const az = cz + rng.range(-13.0, 13.0);
        const ay = Math.max(terrain.waterLevel + 1.0, terrain.sampleHeight(ax, az));
        this.agents.push({
          kind: "predator",
          herdIdx: this.cfg.herbivoreHerdCount + p,
          isStag: false,
          x: ax,
          y: ay,
          z: az,
          vx: 0,
          vz: 0,
          yaw: rng.range(0, Math.PI * 2),
          speed: 0,
          stridePhase: rng.range(0, Math.PI * 2),
          grazePhase: 0,
          state: "patrol",
          alertTimer: 0,
          wanderAngle: rng.range(0, Math.PI * 2),
          wanderTimer: rng.range(1.5, 4.0),
          scale: rng.range(1.12, 1.32),
          coatRgb: [0.16, 0.18, 0.24]
        });
      }
    }
  }

  step(dt, playerPos, campfires, terrain, rng) {
    this.nearbyHerbivores = 0;
    this.nearbyPredators = 0;

    for (let i = 0; i < this.agents.length; i++) {
      const ag = this.agents[i];
      const home = this.herdCenters[ag.herdIdx];
      const dxP = ag.x - playerPos[0];
      const dzP = ag.z - playerPos[2];
      const distPlayer = Math.hypot(dxP, dzP);

      if (distPlayer < 130.0) {
        if (ag.kind === "herbivore") this.nearbyHerbivores += 1;
        else this.nearbyPredators += 1;
      }

      ag.wanderTimer -= dt;
      if (ag.wanderTimer <= 0) {
        ag.wanderTimer = rng.range(2.2, 5.2);
        ag.wanderAngle += rng.range(-1.3, 1.3);
      }

      let steerX = Math.cos(ag.wanderAngle) * 0.45;
      let steerZ = Math.sin(ag.wanderAngle) * 0.45;
      let targetSpeed = ag.kind === "herbivore" ? this.cfg.herbivoreWalkSpeed * 0.32 : this.cfg.predatorPatrolSpeed;

      // Soft herd cohesion back toward home pasture
      const toHomeX = home.x - ag.x;
      const toHomeZ = home.z - ag.z;
      const distHome = Math.hypot(toHomeX, toHomeZ);
      if (distHome > this.cfg.herdCohesionRadius) {
        steerX += (toHomeX / distHome) * 1.15;
        steerZ += (toHomeZ / distHome) * 1.15;
      }

      if (ag.kind === "herbivore") {
        // Flee cleanly when explorer or predators get close
        if (distPlayer < this.cfg.fleeTriggerDist) {
          ag.state = "flee";
          ag.alertTimer = 2.6;
        } else if (ag.alertTimer > 0) {
          ag.alertTimer -= dt;
          if (ag.alertTimer <= 0) ag.state = "graze";
        }

        if (ag.state === "flee") {
          const invD = 1 / (distPlayer || 1);
          steerX = dxP * invD * 2.2 + Math.cos(ag.wanderAngle) * 0.35;
          steerZ = dzP * invD * 2.2 + Math.sin(ag.wanderAngle) * 0.35;
          targetSpeed = this.cfg.herbivoreFleeSpeed;
        } else {
          ag.grazePhase += dt * 1.9;
          // Gentle intermittent grazing stops
          if (Math.sin(ag.grazePhase * 0.45) > 0.25) {
            targetSpeed = 0.0;
          }
        }
      } else {
        // Predator wolf pack: stalk cautiously when explorer is nearby, but recoil from active campfires!
        let nearFire = false;
        for (let f = 0; f < campfires.length; f++) {
          const cf = campfires[f];
          const dfx = ag.x - cf.x;
          const dfz = ag.z - cf.z;
          const df = Math.hypot(dfx, dfz);
          if (df < this.cfg.campfireRepelDist) {
            steerX = (dfx / (df || 1)) * 2.4;
            steerZ = (dfz / (df || 1)) * 2.4;
            targetSpeed = this.cfg.predatorChaseSpeed * 1.05;
            ag.state = "retreat";
            nearFire = true;
            break;
          }
        }
        if (!nearFire) {
          if (distPlayer < this.cfg.stalkTriggerDist && distPlayer > 16.0) {
            // Circle-stalk at eerie flank angle
            const invD = 1 / (distPlayer || 1);
            const rx = -dzP * invD;
            const rz = dxP * invD;
            steerX = (-dxP * invD) * 0.65 + rx * 0.85;
            steerZ = (-dzP * invD) * 0.65 + rz * 0.85;
            targetSpeed = this.cfg.predatorChaseSpeed * 0.78;
            ag.state = "stalk";
          } else {
            ag.state = "patrol";
          }
        }
      }

      // Avoid deep water river channel
      const nextH = terrain.sampleHeight(ag.x + steerX * 6.0, ag.z + steerZ * 6.0);
      if (nextH < terrain.waterLevel + 1.2) {
        const rcx = terrain.riverCenterX(ag.z);
        steerX += Math.sign(ag.x - rcx || 1) * 2.2;
      }

      const sl = Math.hypot(steerX, steerZ) || 1;
      const desiredVx = (steerX / sl) * targetSpeed;
      const desiredVz = (steerZ / sl) * targetSpeed;
      ag.vx = lerp(ag.vx, desiredVx, clamp(dt * 4.5, 0, 1));
      ag.vz = lerp(ag.vz, desiredVz, clamp(dt * 4.5, 0, 1));
      ag.speed = Math.hypot(ag.vx, ag.vz);

      ag.x += ag.vx * dt;
      ag.z += ag.vz * dt;
      const bound = terrain.halfSpan * 0.78;
      ag.x = clamp(ag.x, -bound, bound);
      ag.z = clamp(ag.z, -bound, bound);

      if (ag.speed > 0.35) {
        const targetYaw = Math.atan2(ag.vx, ag.vz);
        let diff = targetYaw - ag.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        ag.yaw += diff * clamp(dt * 7.0, 0, 1);
        ag.stridePhase += ag.speed * this.cfg.strideCycleScale * dt;
      }

      ag.y = Math.max(terrain.waterLevel + 0.4, terrain.sampleHeight(ag.x, ag.z));
    }
  }

  // Emit articulated multi-part 3D boxes (torso, neck, head, antlers/ears, 4 striding legs, wolf amber eyes!)
  packInstances(pushPart, camEye) {
    for (let i = 0; i < this.agents.length; i++) {
      const ag = this.agents[i];
      const dist = Math.hypot(ag.x - camEye[0], ag.z - camEye[2]);
      if (dist > 460.0) continue;

      const s = ag.scale;
      const cy = Math.cos(ag.yaw);
      const sy = Math.sin(ag.yaw);
      const swing = Math.sin(ag.stridePhase) * clamp(ag.speed * 0.08, 0.0, 0.72);
      const bob = Math.abs(Math.sin(ag.stridePhase)) * clamp(ag.speed * 0.025, 0.0, 0.36);
      const baseH = ag.y + bob;

      const toWorld = (lx, ly, lz) => [
        ag.x + cy * lx + sy * lz,
        baseH + ly,
        ag.z - sy * lx + cy * lz
      ];

      if (ag.kind === "herbivore") {
        const coat = ag.coatRgb;
        const darkCoat = [coat[0] * 0.65, coat[1] * 0.62, coat[2] * 0.58];
        const antlerCol = [0.85, 0.79, 0.66];
        const bellyCol = [0.86, 0.80, 0.70];

        // Torso
        const torso = toWorld(0, 1.95 * s, 0);
        pushPart(torso[0], torso[1], torso[2], 0, ag.yaw, 0, 1.05 * s, 0.96 * s, 2.35 * s, coat, FAUNA_MAT_MATTE);

        // White tail tuft
        const tail = toWorld(0, 2.15 * s, -1.22 * s);
        pushPart(tail[0], tail[1], tail[2], -0.45, ag.yaw, 0, 0.32 * s, 0.48 * s, 0.35 * s, bellyCol, FAUNA_MAT_MATTE);

        // Neck & head (dips down when grazing, rises high when alert/fleeing!)
        const grazeDip = (ag.state === "graze" && ag.speed < 0.8)
          ? (0.55 + Math.sin(ag.grazePhase) * 0.16)
          : -0.22;
        const neck = toWorld(0, (2.68 - grazeDip * 0.75) * s, (1.18 + grazeDip * 0.25) * s);
        pushPart(neck[0], neck[1], neck[2], grazeDip * 1.15 - 0.35, ag.yaw, 0, 0.54 * s, 1.28 * s, 0.58 * s, coat, FAUNA_MAT_MATTE);

        const head = toWorld(0, (3.25 - grazeDip * 1.45) * s, (1.58 + grazeDip * 0.42) * s);
        pushPart(head[0], head[1], head[2], grazeDip * 0.7, ag.yaw, 0, 0.52 * s, 0.52 * s, 1.08 * s, darkCoat, FAUNA_MAT_MATTE);

        // Branched antlers for stags!
        if (ag.isStag) {
          const antL = toWorld(-0.42 * s, (3.85 - grazeDip * 1.45) * s, (1.35 + grazeDip * 0.42) * s);
          const antR = toWorld(0.42 * s, (3.85 - grazeDip * 1.45) * s, (1.35 + grazeDip * 0.42) * s);
          pushPart(antL[0], antL[1], antL[2], -0.25, ag.yaw, 0.42, 0.14 * s, 1.18 * s, 0.14 * s, antlerCol, FAUNA_MAT_MATTE);
          pushPart(antR[0], antR[1], antR[2], -0.25, ag.yaw, -0.42, 0.14 * s, 1.18 * s, 0.14 * s, antlerCol, FAUNA_MAT_MATTE);
          const tineL = toWorld(-0.68 * s, (4.18 - grazeDip * 1.45) * s, (1.52 + grazeDip * 0.42) * s);
          const tineR = toWorld(0.68 * s, (4.18 - grazeDip * 1.45) * s, (1.52 + grazeDip * 0.42) * s);
          pushPart(tineL[0], tineL[1], tineL[2], 0.35, ag.yaw, 0.75, 0.11 * s, 0.62 * s, 0.11 * s, antlerCol, FAUNA_MAT_MATTE);
          pushPart(tineR[0], tineR[1], tineR[2], 0.35, ag.yaw, -0.75, 0.11 * s, 0.62 * s, 0.11 * s, antlerCol, FAUNA_MAT_MATTE);
        }

        // 4 Independently Striding Legs
        const legOffsets = [
          [-0.36 * s, 0.88 * s, 0.82 * s, swing],
          [0.36 * s, 0.88 * s, 0.82 * s, -swing],
          [-0.36 * s, 0.88 * s, -0.82 * s, -swing],
          [0.36 * s, 0.88 * s, -0.82 * s, swing]
        ];
        for (let l = 0; l < 4; l++) {
          const lo = legOffsets[l];
          const lp = toWorld(lo[0], lo[1], lo[2]);
          pushPart(lp[0], lp[1], lp[2], lo[3], ag.yaw, 0, 0.24 * s, 1.72 * s, 0.26 * s, darkCoat, FAUNA_MAT_MATTE);
        }
      } else {
        // Articulated Shadow Wolf with glowing amber eyes!
        const coat = ag.coatRgb;
        const muzzleCol = [0.28, 0.31, 0.37];
        const eyeCol = [1.45, 0.82, 0.14];

        const torso = toWorld(0, 1.32 * s, 0);
        pushPart(torso[0], torso[1], torso[2], 0, ag.yaw, 0, 0.84 * s, 0.78 * s, 2.08 * s, coat, FAUNA_MAT_MATTE);

        const head = toWorld(0, 1.66 * s, 1.24 * s);
        pushPart(head[0], head[1], head[2], 0.12, ag.yaw, 0, 0.58 * s, 0.52 * s, 0.96 * s, muzzleCol, FAUNA_MAT_MATTE);

        // Glowing amber predator eyes piercing the storm fog!
        const eyeL = toWorld(-0.18 * s, 1.74 * s, 1.68 * s);
        const eyeR = toWorld(0.18 * s, 1.74 * s, 1.68 * s);
        pushPart(eyeL[0], eyeL[1], eyeL[2], 0, ag.yaw, 0, 0.14 * s, 0.12 * s, 0.14 * s, eyeCol, FAUNA_MAT_EMISSIVE);
        pushPart(eyeR[0], eyeR[1], eyeR[2], 0, ag.yaw, 0, 0.14 * s, 0.12 * s, 0.14 * s, eyeCol, FAUNA_MAT_EMISSIVE);

        // Sweeping wolf tail
        const tail = toWorld(0, 1.36 * s, -1.28 * s);
        pushPart(tail[0], tail[1], tail[2], -0.42, ag.yaw, Math.sin(ag.stridePhase) * 0.25, 0.24 * s, 0.24 * s, 1.02 * s, coat, FAUNA_MAT_MATTE);

        // 4 Striding Wolf Legs
        const legOffsets = [
          [-0.30 * s, 0.62 * s, 0.74 * s, swing * 1.1],
          [0.30 * s, 0.62 * s, 0.74 * s, -swing * 1.1],
          [-0.30 * s, 0.62 * s, -0.74 * s, -swing * 1.1],
          [0.30 * s, 0.62 * s, -0.74 * s, swing * 1.1]
        ];
        for (let l = 0; l < 4; l++) {
          const lo = legOffsets[l];
          const lp = toWorld(lo[0], lo[1], lo[2]);
          pushPart(lp[0], lp[1], lp[2], lo[3], ag.yaw, 0, 0.22 * s, 1.24 * s, 0.24 * s, coat, FAUNA_MAT_MATTE);
        }
      }
    }
  }
}
