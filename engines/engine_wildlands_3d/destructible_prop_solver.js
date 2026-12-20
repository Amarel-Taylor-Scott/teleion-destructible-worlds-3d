/**
 * Domain-agnostic Destructible World Props, Survival Campfire Light Emitters,
 * and 3D Wood Log / Faceted Crystal Shatter Physics Solver.
 */

import { clamp, hexToRgb } from "./math_spatial.js";

export const PROP_MAT_WOOD = 0.0;
export const PROP_MAT_STONE = 1.0;
export const PROP_MAT_CRYSTAL = 2.0;
export const PROP_MAT_METAL = 3.0;

export class DestructiblePropSolver {
  constructor(destrCfg) {
    this.cfg = destrCfg;
    this.trees = [];
    this.crystals = [];
    this.ruins = [];
    this.campfires = [];
    this.shards = [];
    this.embers = [];
    this.harvestBeams = [];
    this.treesHarvested = 0;
    this.crystalsHarvested = 0;
  }

  clear() {
    this.trees.length = 0;
    this.crystals.length = 0;
    this.ruins.length = 0;
    this.campfires.length = 0;
    this.shards.length = 0;
    this.embers.length = 0;
    this.harvestBeams.length = 0;
    this.treesHarvested = 0;
    this.crystalsHarvested = 0;
  }

  populate(terrain, crystalPaletteHexes, rng) {
    this.clear();
    const crystalColors = crystalPaletteHexes.map(hexToRgb);

    // 1. Place scenic clusters of destructible alpine pine trees across valley & hills
    let placedTrees = 0;
    let guard = 0;
    while (placedTrees < this.cfg.treeCount && guard < this.cfg.treeCount * 6) {
      guard += 1;
      const nearZone = placedTrees < 72;
      const rad = nearZone ? rng.range(22.0, 175.0) : rng.range(160.0, terrain.halfSpan * 0.62);
      const ang = rng.range(0, Math.PI * 2);
      const wx = Math.cos(ang) * rad;
      const wz = Math.sin(ang) * rad;
      const wy = terrain.sampleHeight(wx, wz);
      const slope = terrain.sampleSlope(wx, wz);
      if (wy < terrain.waterLevel + 3.2 || wy > 112.0 || slope > 0.34) continue;

      this.trees.push({
        x: wx,
        y: wy,
        z: wz,
        scale: rng.range(0.82, 1.55),
        yaw: rng.range(0, Math.PI * 2),
        alive: true,
        hp: 1.0,
        swayPhase: rng.range(0, Math.PI * 2),
        snowCap: wy > 68.0
      });
      placedTrees += 1;
    }

    // 2. Place glowing destructible mineral crystal outcrops (including scenic near-valley nodes!)
    let placedCrystals = 0;
    guard = 0;
    while (placedCrystals < this.cfg.crystalOutcropCount && guard < this.cfg.crystalOutcropCount * 6) {
      guard += 1;
      const nearZone = placedCrystals < 28;
      const rad = nearZone ? rng.range(18.0, 135.0) : rng.range(125.0, terrain.halfSpan * 0.56);
      const ang = rng.range(0, Math.PI * 2);
      const wx = Math.cos(ang) * rad;
      const wz = Math.sin(ang) * rad;
      const wy = terrain.sampleHeight(wx, wz);
      if (wy < terrain.waterLevel + 2.2) continue;

      const color = crystalColors[placedCrystals % crystalColors.length];
      this.crystals.push({
        x: wx,
        y: wy,
        z: wz,
        scale: rng.range(0.92, 1.68),
        yaw: rng.range(0, Math.PI * 2),
        color,
        alive: true
      });
      placedCrystals += 1;
    }

    // 3. Place ancient weathered mossy stone ruins overlooking the valley & river
    for (let r = 0; r < this.cfg.ruinPillarCount; r++) {
      const ang = (r / this.cfg.ruinPillarCount) * Math.PI * 2 + rng.range(-0.18, 0.18);
      const rad = r < 8 ? rng.range(48.0, 120.0) : rng.range(135.0, 420.0);
      const wx = Math.cos(ang) * rad;
      const wz = Math.sin(ang) * rad;
      const wy = terrain.sampleHeight(wx, wz);
      if (wy < terrain.waterLevel + 3.5) continue;

      this.ruins.push({
        x: wx,
        y: wy,
        z: wz,
        height: rng.range(7.0, 15.5),
        width: rng.range(2.2, 3.6),
        yaw: rng.range(0, Math.PI * 2),
        hasArch: (r % 3 === 0)
      });
    }
  }

  addCampfire(wx, wz, terrain, emitAudio) {
    if (this.campfires.length >= this.cfg.maxCampfires) {
      this.campfires.shift();
    }
    const wy = Math.max(terrain.waterLevel + 0.6, terrain.sampleHeight(wx, wz));
    const cf = {
      x: wx,
      y: wy,
      z: wz,
      phase: wx * 0.17 + wz * 0.13,
      intensity: 1.0,
      age: 0
    };
    this.campfires.push(cf);
    if (emitAudio) {
      emitAudio("fire", 1.0);
      emitAudio("pickup", 0.85);
    }
    return cf;
  }

  findNearestHarvestable(px, pz, maxReach) {
    let best = null;
    let bestDist = maxReach;

    for (let i = 0; i < this.crystals.length; i++) {
      const c = this.crystals[i];
      if (!c.alive) continue;
      const d = Math.hypot(c.x - px, c.z - pz);
      if (d < bestDist) {
        bestDist = d;
        best = { kind: "crystal", ref: c, dist: d };
      }
    }
    for (let i = 0; i < this.trees.length; i++) {
      const t = this.trees[i];
      if (!t.alive) continue;
      const d = Math.hypot(t.x - px, t.z - pz);
      if (d < bestDist) {
        bestDist = d;
        best = { kind: "tree", ref: t, dist: d };
      }
    }
    return best;
  }

  harvestTarget(target, playerPos, rng, emitAudio) {
    if (!target || !target.ref || !target.ref.alive) return null;
    const obj = target.ref;
    obj.alive = false;

    this.harvestBeams.push({
      x0: playerPos[0],
      y0: playerPos[1] + 2.2,
      z0: playerPos[2],
      x1: obj.x,
      y1: obj.y + 3.2,
      z1: obj.z,
      life: this.cfg.harvestBeamLifeSec,
      maxLife: this.cfg.harvestBeamLifeSec,
      color: target.kind === "crystal" ? obj.color : [1.0, 0.78, 0.36]
    });

    if (target.kind === "tree") {
      this.treesHarvested += 1;
      const s = obj.scale;
      // Shatter pine tree into tumbling 3D wood logs, split timber planks, and evergreen bursts!
      for (let i = 0; i < 9; i++) {
        const ang = (i / 9) * Math.PI * 2 + rng.range(-0.3, 0.3);
        const spd = rng.range(6.5, 19.0);
        const isLog = i < 5;
        this._pushShard({
          x: obj.x + Math.cos(ang) * 1.4,
          y: obj.y + 2.0 + i * 1.15 * s,
          z: obj.z + Math.sin(ang) * 1.4,
          vx: Math.cos(ang) * spd,
          vy: rng.range(9.0, 22.0),
          vz: Math.sin(ang) * spd,
          rx: rng.range(0, Math.PI * 2),
          ry: ang,
          rz: rng.range(0, Math.PI * 2),
          vrx: rng.range(-this.cfg.shardSpinMax, this.cfg.shardSpinMax),
          vry: rng.range(-this.cfg.shardSpinMax, this.cfg.shardSpinMax),
          vrz: rng.range(-this.cfg.shardSpinMax, this.cfg.shardSpinMax),
          sx: isLog ? 0.65 * s : 1.15 * s,
          sy: isLog ? 2.45 * s : 0.75 * s,
          sz: isLog ? 0.65 * s : 1.15 * s,
          color: isLog ? [0.46, 0.29, 0.16] : [0.15, 0.42, 0.22],
          matMode: PROP_MAT_WOOD,
          isCone: !isLog,
          life: this.cfg.shardLifeSec * rng.range(0.85, 1.2),
          maxLife: this.cfg.shardLifeSec
        });
      }
      if (emitAudio) {
        emitAudio("explosion", 0.9);
        emitAudio("pickup", 0.85);
      }
      return { kind: "tree", timber: 3, crystals: 0, x: obj.x, y: obj.y, z: obj.z };
    }

    // Crystal outcrop shatters cleanly into spinning luminous 3D faceted crystal shards!
    this.crystalsHarvested += 1;
    const s = obj.scale;
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2 + rng.range(-0.25, 0.25);
      const spd = rng.range(9.0, 25.0);
      this._pushShard({
        x: obj.x + Math.cos(ang) * 1.2,
        y: obj.y + 1.5 + rng.range(0, 3.2 * s),
        z: obj.z + Math.sin(ang) * 1.2,
        vx: Math.cos(ang) * spd,
        vy: rng.range(12.0, 28.0),
        vz: Math.sin(ang) * spd,
        rx: rng.range(0, Math.PI * 2),
        ry: ang,
        rz: rng.range(0, Math.PI * 2),
        vrx: rng.range(-this.cfg.shardSpinMax * 1.3, this.cfg.shardSpinMax * 1.3),
        vry: rng.range(-this.cfg.shardSpinMax * 1.3, this.cfg.shardSpinMax * 1.3),
        vrz: rng.range(-this.cfg.shardSpinMax * 1.3, this.cfg.shardSpinMax * 1.3),
        sx: 0.72 * s * rng.range(0.7, 1.25),
        sy: 2.35 * s * rng.range(0.7, 1.3),
        sz: 0.72 * s * rng.range(0.7, 1.25),
        color: obj.color,
        matMode: PROP_MAT_CRYSTAL,
        isCone: true,
        life: this.cfg.shardLifeSec * rng.range(0.85, 1.2),
        maxLife: this.cfg.shardLifeSec
      });
    }
    if (emitAudio) {
      emitAudio("explosion", 1.05);
      emitAudio("hit", 0.95);
      emitAudio("pickup", 1.0);
    }
    return { kind: "crystal", timber: 0, crystals: 2, x: obj.x, y: obj.y, z: obj.z };
  }

  _pushShard(shard) {
    if (this.shards.length >= this.cfg.maxShards) {
      this.shards.shift();
    }
    this.shards.push(shard);
  }

  step(dt, terrain, rng) {
    const grav = this.cfg.shardGravity;
    const drag = Math.pow(this.cfg.shardDrag, dt * 60);
    const rest = this.cfg.shardRestitution;

    // 1. Step tumbling 3D wood logs & faceted crystal shards
    for (let i = this.shards.length - 1; i >= 0; i--) {
      const s = this.shards[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.shards.splice(i, 1);
        continue;
      }
      s.vy -= grav * dt;
      s.vx *= drag;
      s.vz *= drag;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.rx += s.vrx * dt;
      s.ry += s.vry * dt;
      s.rz += s.vrz * dt;

      const gY = Math.max(terrain.waterLevel, terrain.sampleHeight(s.x, s.z));
      const minY = gY + 0.55;
      if (s.y < minY) {
        s.y = minY;
        if (Math.abs(s.vy) > 4.2) {
          s.vy = -s.vy * rest;
          s.vx *= 0.78;
          s.vz *= 0.78;
          s.vrx *= 0.65;
          s.vry *= 0.65;
          s.vrz *= 0.65;
        } else {
          s.vy = 0;
          s.vx *= 0.8;
          s.vz *= 0.8;
          s.vrx *= 0.72;
          s.vry *= 0.72;
          s.vrz *= 0.72;
        }
      }
    }

    // 2. Step campfire flickering & spawn rising glowing embers
    for (let i = 0; i < this.campfires.length; i++) {
      const cf = this.campfires[i];
      cf.age += dt;
      cf.intensity = 0.88 + Math.sin(cf.age * 11.5 + cf.phase) * 0.14 + Math.cos(cf.age * 19.3) * 0.08;

      if (this.embers.length < this.cfg.maxCampfires * this.cfg.emberCountPerFire && rng.next() < 0.65) {
        this.embers.push({
          x: cf.x + rng.range(-0.9, 0.9),
          y: cf.y + 0.9,
          z: cf.z + rng.range(-0.9, 0.9),
          vx: rng.range(-1.4, 1.4),
          vy: rng.range(3.5, 7.6),
          vz: rng.range(-1.4, 1.4),
          size: rng.range(0.18, 0.42),
          life: rng.range(1.1, 2.4),
          maxLife: 2.4
        });
      }
    }

    for (let i = this.embers.length - 1; i >= 0; i--) {
      const em = this.embers[i];
      em.life -= dt;
      if (em.life <= 0) {
        this.embers.splice(i, 1);
        continue;
      }
      em.x += (em.vx + Math.sin(em.y * 2.1) * 1.1) * dt;
      em.y += em.vy * dt;
      em.z += (em.vz + Math.cos(em.y * 1.8) * 1.1) * dt;
    }

    // 3. Step harvest beams
    for (let i = this.harvestBeams.length - 1; i >= 0; i--) {
      this.harvestBeams[i].life -= dt;
      if (this.harvestBeams[i].life <= 0) this.harvestBeams.splice(i, 1);
    }
  }

  getActiveCampfireLights(anchorPos, maxLights) {
    const sorted = this.campfires
      .map((cf) => ({
        cf,
        dist: Math.hypot(cf.x - anchorPos[0], cf.z - anchorPos[2])
      }))
      .sort((a, b) => a.dist - b.dist);

    const out = [];
    for (let i = 0; i < Math.min(maxLights, sorted.length); i++) {
      const cf = sorted[i].cf;
      out.push([cf.x, cf.y + 2.4, cf.z, cf.intensity]);
    }
    return out;
  }
}
