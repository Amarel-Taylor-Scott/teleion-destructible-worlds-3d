/**
 * VOXEL FRONTIER 3D
 * Real WebGL2 chunked 3D voxel biome explorer, laser crystal harvester,
 * beacon builder, and autonomous AI pilot.
 */

import { bootVoxelEngine } from "../../engines/engine_voxel_3d/voxel_engine.js";
import { computeAtmosphere } from "../../engines/engine_voxel_3d/renderer_voxel_gl2.js";
import { ValueNoiseField, Vec3, clamp, damp, lerp } from "../../engines/engine_voxel_3d/math_voxel.js";

const MAT_EMERALD = 1;
const MAT_BASALT = 2;
const MAT_SANDSTONE = 3;
const MAT_OBSIDIAN = 4;
const MAT_LAVA = 5;
const MAT_CYAN_CRYSTAL = 6;
const MAT_AMETHYST = 7;
const MAT_SKY_MARBLE = 8;
const MAT_BEACON_GOLD = 9;
const MAT_WATER = 10;
const MAT_FOLIAGE = 11;
const MAT_BEACON_CORE = 12;

class VoxelFrontierGame {
  constructor() {
    this.state = null;
  }

  onReset(engine) {
    const vCfg = engine.gridCell.voxel3d;
    const wGen = engine.cartridge.worldGen;
    const pCfg = engine.cartridge.player;
    const vol = engine.volume;
    const noise = new ValueNoiseField(engine.seed);

    const cxWorld = vol.worldSizeX * 0.5;
    const czWorld = vol.worldSizeZ * 0.5;

    const crystalTargets = [];
    const beacons = [];
    const skyIslands = [];

    // 1. Multi-biome terrain + translucent valley water + volcanic lava veins
    for (let z = 0; z < vol.worldSizeZ; z++) {
      for (let x = 0; x < vol.worldSizeX; x++) {
        const ridge = noise.fbm2(x * wGen.ridgeFrequency, z * wGen.ridgeFrequency, 4, 2.05, 0.5);
        const detail = noise.fbm2(x * wGen.detailFrequency + 17.3, z * wGen.detailFrequency - 9.1, 3, 2.0, 0.5);
        const biomeVal = noise.fbm2(x * wGen.biomeFrequency - 31.4, z * wGen.biomeFrequency + 14.2, 2, 2.0, 0.5);

        // Carve a scenic central canyon lake ring so flight vistas always show cliffs + water + spires
        const distCenter = Math.hypot(x - cxWorld, z - czWorld);
        const basinCut = Math.exp(-Math.pow((distCenter - 15) / 10, 2)) * 5.2;
        const rimLift = Math.exp(-Math.pow((distCenter - 32) / 13, 2)) * 6.5;

        let h = Math.floor(
          wGen.baseHeight +
          (ridge - 0.45) * wGen.hillAmplitude * 1.45 +
          (detail - 0.5) * 4.5 +
          rimLift -
          basinCut
        );
        h = clamp(h, 4, vol.worldSizeY - 14);

        const isVolcanic = biomeVal > wGen.lavaRiftThreshold && h <= vCfg.volume.waterLevelY + 2;
        const isSandstone = biomeVal < 0.34 && h > vCfg.volume.waterLevelY;

        for (let y = 0; y <= h; y++) {
          let mat = MAT_BASALT;
          if (isVolcanic) {
            if (y === h && h <= vCfg.volume.lavaLevelY + 3 && detail > 0.52) {
              mat = MAT_LAVA;
            } else {
              mat = MAT_OBSIDIAN;
            }
          } else if (y === h) {
            if (h <= vCfg.volume.waterLevelY) {
              mat = MAT_SANDSTONE;
            } else if (isSandstone) {
              mat = MAT_SANDSTONE;
            } else {
              mat = MAT_EMERALD;
            }
          } else if (y >= h - 2 && !isSandstone) {
            mat = MAT_BASALT;
          }
          vol.setCell(x, y, z, mat, false);
        }

        // Translucent glowing water in valleys & rivers
        if (h < vCfg.volume.waterLevelY && !isVolcanic) {
          for (let y = h + 1; y <= vCfg.volume.waterLevelY; y++) {
            vol.setCell(x, y, z, MAT_WATER, false);
          }
        }

        // Lava veins embedded in volcanic rifts
        if (isVolcanic && h < vCfg.volume.lavaLevelY + 2) {
          vol.setCell(x, Math.min(h + 1, vCfg.volume.lavaLevelY + 1), z, MAT_LAVA, false);
        }
      }
    }

    // 2. Carve dedicated glowing lava veins along a dramatic volcanic fissure trench
    for (let i = 0; i < 42; i++) {
      const t = i / 42;
      const vx = Math.floor(cxWorld + Math.cos(t * 2.4 + 0.6) * (20 + t * 14));
      const vz = Math.floor(czWorld + Math.sin(t * 2.1 + 0.4) * (18 + t * 12));
      const surf = vol.getSurfaceY(vx, vz);
      if (surf > vCfg.volume.waterLevelY) {
        for (let dz = -1; dz <= 1; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            const dist = Math.abs(dx) + Math.abs(dz);
            if (dist === 0) {
              vol.setCell(vx + dx, surf, vz + dz, MAT_LAVA, false);
              vol.setCell(vx + dx, Math.max(1, surf - 1), vz + dz, MAT_LAVA, false);
            } else {
              vol.setCell(vx + dx, surf, vz + dz, MAT_OBSIDIAN, false);
            }
          }
        }
      }
    }

    // 3. Procedural glowing Crystal Spires (Cyan + Amethyst) placed across panoramic ridges & islands
    for (let i = 0; i < wGen.crystalSpireCount; i++) {
      const angle = (i / wGen.crystalSpireCount) * Math.PI * 2 + engine.rng.range(-0.18, 0.18);
      const radius = i < 14
        ? engine.rng.range(13, 27)
        : engine.rng.range(26, 40);
      const sx = clamp(Math.floor(cxWorld + Math.cos(angle) * radius), 5, vol.worldSizeX - 6);
      const sz = clamp(Math.floor(czWorld + Math.sin(angle) * radius), 5, vol.worldSizeZ - 6);
      const baseY = Math.max(vCfg.volume.waterLevelY, vol.getSurfaceY(sx, sz));
      const spireH = engine.rng.int(wGen.crystalSpireMinHeight, wGen.crystalSpireMaxHeight);
      const crystalMat = (i % 3 === 0) ? MAT_AMETHYST : MAT_CYAN_CRYSTAL;

      // Pedestal ring
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (Math.abs(dx) + Math.abs(dz) <= 1) {
            vol.setCell(sx + dx, baseY, sz + dz, MAT_OBSIDIAN, false);
            if (dx !== 0 || dz !== 0) {
              const sideH = Math.max(2, Math.floor(spireH * 0.45));
              for (let y = 1; y <= sideH; y++) {
                vol.setCell(sx + dx, baseY + y, sz + dz, crystalMat, false);
              }
            }
          }
        }
      }

      // Main tapered crystal spire column
      for (let y = 1; y <= spireH; y++) {
        const py = baseY + y;
        if (py >= vol.worldSizeY - 2) break;
        vol.setCell(sx, py, sz, crystalMat, false);
        if (y >= 2) {
          crystalTargets.push({ x: sx, y: py, z: sz, mat: crystalMat });
        }
      }
    }

    // 4. Stylized emerald voxel canopy trees on highlands
    for (let i = 0; i < wGen.treeClusterCount; i++) {
      const tx = engine.rng.int(6, vol.worldSizeX - 7);
      const tz = engine.rng.int(6, vol.worldSizeZ - 7);
      const ty = vol.getSurfaceY(tx, tz);
      if (vol.getCell(tx, ty, tz) !== MAT_EMERALD || ty <= vCfg.volume.waterLevelY + 1) continue;
      const trunkH = engine.rng.int(3, 5);
      for (let y = 1; y <= trunkH; y++) {
        vol.setCell(tx, ty + y, tz, MAT_SANDSTONE, false);
      }
      for (let dy = 0; dy <= 2; dy++) {
        const rad = dy === 2 ? 1 : 2;
        for (let dz = -rad; dz <= rad; dz++) {
          for (let dx = -rad; dx <= rad; dx++) {
            if (Math.abs(dx) + Math.abs(dz) <= rad + 1) {
              vol.setCell(tx + dx, ty + trunkH + dy, tz + dz, MAT_FOLIAGE, false);
            }
          }
        }
      }
    }

    // 5. Dramatic Floating Sky-Islands suspended overhead with crystal cores & hanging spires
    for (let i = 0; i < wGen.skyIslandCount; i++) {
      const ang = (i / wGen.skyIslandCount) * Math.PI * 2 + 0.35;
      const radDist = i === 0 ? 10 : engine.rng.range(20, 34);
      const ix = clamp(Math.floor(cxWorld + Math.cos(ang) * radDist), 10, vol.worldSizeX - 11);
      const iz = clamp(Math.floor(czWorld + Math.sin(ang) * radDist), 10, vol.worldSizeZ - 11);
      const iy = clamp(vCfg.volume.skyIslandBaseY + engine.rng.int(-2, 4), 24, vol.worldSizeY - 6);
      const r = engine.rng.range(wGen.skyIslandMinRadius, wGen.skyIslandMaxRadius);

      skyIslands.push({ x: ix, y: iy, z: iz, r });

      const ri = Math.ceil(r);
      for (let dz = -ri; dz <= ri; dz++) {
        for (let dx = -ri; dx <= ri; dx++) {
          const d = Math.hypot(dx, dz);
          if (d > r) continue;
          const depth = Math.max(1, Math.floor((1 - d / r) * 5.2));
          vol.setCell(ix + dx, iy, iz + dz, d < r * 0.65 ? MAT_EMERALD : MAT_SKY_MARBLE, false);
          for (let k = 1; k <= depth; k++) {
            vol.setCell(ix + dx, iy - k, iz + dz, k === depth ? MAT_BASALT : MAT_SKY_MARBLE, false);
          }
        }
      }

      // Glowing crystal crown atop each floating sky-island
      const crownMat = i % 2 === 0 ? MAT_CYAN_CRYSTAL : MAT_AMETHYST;
      for (let y = 1; y <= 4; y++) {
        vol.setCell(ix, iy + y, iz, crownMat, false);
        crystalTargets.push({ x: ix, y: iy + y, z: iz, mat: crownMat });
      }
      vol.setCell(ix + 1, iy + 1, iz, crownMat, false);
      vol.setCell(ix - 1, iy + 1, iz, crownMat, false);
    }

    // 6. Seed one initial landmark Beacon Tower near center-north overlook
    const bx0 = Math.floor(cxWorld + 8);
    const bz0 = Math.floor(czWorld - 10);
    const by0 = Math.max(vCfg.volume.waterLevelY + 1, vol.getSurfaceY(bx0, bz0));
    this._placeBeaconStructure(vol, bx0, by0, bz0, false);
    beacons.push({ x: bx0 + 0.5, y: by0 + 4.5, z: bz0 + 0.5, age: 0 });

    const startX = cxWorld + engine.cartridge.autopilot.orbitRadiusX;
    const startZ = czWorld;
    const startY = Math.max(engine.cartridge.autopilot.minAltitude, vol.getSurfaceY(startX, startZ) + 8);

    this.state = {
      pos: Vec3.create(startX, startY, startZ),
      vel: Vec3.create(0, 0, 0),
      yaw: Math.PI,
      pitch: -0.22,
      dayPhase: vCfg.lighting.initialDayPhase,
      orbitAngle: 0,
      mineTimer: 0,
      buildTimer: 1.4,
      comboTimer: 0,
      score: 0,
      combo: 1,
      crystalsHarvested: 0,
      blocksMined: 0,
      beaconsBuilt: 1,
      laserActiveSec: 0,
      laserTarget: null,
      laserHitMat: 0,
      hoveredBlock: null,
      debris: [],
      harvestOrbs: [],
      popups: [],
      crystalTargets,
      beacons,
      skyIslands,
      biomeLabel: "CRYSTAL SPIRE RIDGE",
      buildMaterialId: pCfg.buildMaterialId
    };

    this._syncCameraFromState(engine);
  }

  _placeBeaconStructure(vol, x, baseY, z, markDirty) {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        if (Math.abs(dx) + Math.abs(dz) <= 1) {
          vol.setCell(x + dx, baseY + 1, z + dz, MAT_BEACON_GOLD, markDirty);
        }
      }
    }
    vol.setCell(x, baseY + 2, z, MAT_BEACON_GOLD, markDirty);
    vol.setCell(x, baseY + 3, z, MAT_BEACON_CORE, markDirty);
    vol.setCell(x, baseY + 4, z, MAT_BEACON_CORE, markDirty);
  }

  _getForwardVec() {
    const cp = Math.cos(this.state.pitch);
    return Vec3.create(
      Math.cos(this.state.yaw) * cp,
      Math.sin(this.state.pitch),
      Math.sin(this.state.yaw) * cp
    );
  }

  _syncCameraFromState(engine) {
    const fwd = this._getForwardVec();
    Vec3.set(engine.camera.eye, this.state.pos[0], this.state.pos[1], this.state.pos[2]);
    Vec3.set(
      engine.camera.target,
      this.state.pos[0] + fwd[0] * 12,
      this.state.pos[1] + fwd[1] * 12,
      this.state.pos[2] + fwd[2] * 12
    );
  }

  _spawnDebris(engine, bx, by, bz, matId) {
    const fx = engine.gridCell.voxel3d.fx;
    const mat = engine.volume.getMaterial(matId);
    const rgb = mat.topRgb;
    for (let i = 0; i < fx.debrisBurstCount; i++) {
      if (this.state.debris.length >= fx.maxDebrisCubes) {
        this.state.debris.shift();
      }
      const ang = engine.rng.range(0, Math.PI * 2);
      const spd = engine.rng.range(2.2, 6.8);
      this.state.debris.push({
        x: bx + engine.rng.range(0.15, 0.85),
        y: by + engine.rng.range(0.15, 0.85),
        z: bz + engine.rng.range(0.15, 0.85),
        vx: Math.cos(ang) * spd,
        vy: engine.rng.range(3.5, 9.2),
        vz: Math.sin(ang) * spd,
        rotY: engine.rng.range(0, Math.PI * 2),
        rotX: engine.rng.range(0, Math.PI * 2),
        spinY: engine.rng.range(-7, 7),
        spinX: engine.rng.range(-7, 7),
        size: engine.rng.range(fx.debrisMinSize, fx.debrisMaxSize),
        rgb,
        emissive: mat.emissive,
        life: fx.debrisLifeSec,
        maxLife: fx.debrisLifeSec
      });
    }
  }

  _spawnHarvestOrb(engine, bx, by, bz, matId) {
    const fx = engine.gridCell.voxel3d.fx;
    const mat = engine.volume.getMaterial(matId);
    if (this.state.harvestOrbs.length >= fx.maxHarvestOrbs) {
      this.state.harvestOrbs.shift();
    }
    this.state.harvestOrbs.push({
      x: bx + 0.5,
      y: by + 0.65,
      z: bz + 0.5,
      vy: 2.8,
      rgb: mat.topRgb,
      value: Math.max(40, mat.harvestValue),
      isCrystal: matId === MAT_CYAN_CRYSTAL || matId === MAT_AMETHYST || matId === MAT_LAVA || matId === MAT_BEACON_CORE,
      age: 0
    });
  }

  _mineBlock(engine, bx, by, bz) {
    const matId = engine.volume.getCell(bx, by, bz);
    const mat = engine.volume.getMaterial(matId);
    if (!mat || !mat.opaque || !mat.breakable || by <= 1) return false;

    engine.volume.setCell(bx, by, bz, 0, true);
    this._spawnDebris(engine, bx, by, bz, matId);
    this._spawnHarvestOrb(engine, bx, by, bz, matId);

    this.state.blocksMined++;
    this.state.laserActiveSec = 0.24;
    this.state.laserTarget = [bx + 0.5, by + 0.5, bz + 0.5];
    this.state.laserHitMat = matId;

    const isRich = matId === MAT_CYAN_CRYSTAL || matId === MAT_AMETHYST || matId === MAT_LAVA;
    const basePts = Math.max(25, Math.round(mat.harvestValue * 0.5));
    this.state.score += basePts * this.state.combo;
    this.state.comboTimer = engine.cartridge.player.comboDecaySec;
    if (isRich) {
      this.state.combo = Math.min(24, this.state.combo + 1);
      engine.addTrauma(0.18);
      engine.emitAudio("explosion", 0.72);
    } else {
      engine.addTrauma(0.09);
      engine.emitAudio("hit", 0.55);
    }
    engine.emitAudio("fire", 0.5);
    return true;
  }

  _updateAutopilot(engine, dt) {
    const auto = engine.cartridge.autopilot;
    const vol = engine.volume;
    const cx = vol.worldSizeX * 0.5;
    const cz = vol.worldSizeZ * 0.5;

    this.state.orbitAngle += auto.orbitAngularSpeed * dt;
    const goalX = cx + Math.cos(this.state.orbitAngle) * auto.orbitRadiusX + Math.sin(this.state.orbitAngle * 2.1) * 4.5;
    const goalZ = cz + Math.sin(this.state.orbitAngle) * auto.orbitRadiusZ + Math.cos(this.state.orbitAngle * 1.7) * 4.5;
    const groundY = Math.max(engine.gridCell.voxel3d.volume.waterLevelY, vol.getSurfaceY(goalX, goalZ));
    const goalY = clamp(
      groundY + auto.cruiseAltitudeOffset + Math.sin(this.state.orbitAngle * 1.9) * 2.4,
      auto.minAltitude,
      auto.maxAltitude
    );

    this.state.pos[0] = damp(this.state.pos[0], goalX, auto.posMoveLerp, dt);
    this.state.pos[1] = damp(this.state.pos[1], goalY, auto.posMoveLerp, dt);
    this.state.pos[2] = damp(this.state.pos[2], goalZ, auto.posMoveLerp, dt);

    // Pick nearest live glowing crystal block within scan range to look at & excavate
    let bestTarget = null;
    let bestDistSq = auto.scanRadius * auto.scanRadius;
    for (let i = this.state.crystalTargets.length - 1; i >= 0; i--) {
      const ct = this.state.crystalTargets[i];
      const cell = vol.getCell(ct.x, ct.y, ct.z);
      if (cell !== MAT_CYAN_CRYSTAL && cell !== MAT_AMETHYST) {
        this.state.crystalTargets.splice(i, 1);
        continue;
      }
      const dx = ct.x + 0.5 - this.state.pos[0];
      const dy = ct.y + 0.5 - this.state.pos[1];
      const dz = ct.z + 0.5 - this.state.pos[2];
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq > 16 && dSq < bestDistSq) {
        bestDistSq = dSq;
        bestTarget = ct;
      }
    }

    // Smoothly look toward the targeted crystal spire or panoramic skyline + floating sky-islands
    let lookX = cx;
    let lookY = engine.gridCell.voxel3d.volume.waterLevelY + 9.5;
    let lookZ = cz;
    if (bestTarget) {
      lookX = bestTarget.x + 0.5;
      lookY = Math.max(bestTarget.y + 1.4, this.state.pos[1] - 2.4);
      lookZ = bestTarget.z + 0.5;
    }

    const dx = lookX - this.state.pos[0];
    const dy = lookY - this.state.pos[1];
    const dz = lookZ - this.state.pos[2];
    const desiredYaw = Math.atan2(dz, dx);
    const horiz = Math.max(0.01, Math.hypot(dx, dz));
    const desiredPitch = clamp(Math.atan2(dy, horiz), -0.22, 0.24);

    let yawDiff = desiredYaw - this.state.yaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    this.state.yaw += yawDiff * (1 - Math.exp(-auto.cameraTurnLerp * dt));
    this.state.pitch = damp(this.state.pitch, desiredPitch, auto.cameraTurnLerp, dt);

    // Fire excavation laser onto crystal target
    this.state.mineTimer -= dt;
    if (bestTarget && this.state.mineTimer <= 0) {
      this.state.mineTimer = auto.laserBurstIntervalSec;
      this._mineBlock(engine, bestTarget.x, bestTarget.y, bestTarget.z);
    }

    // Periodically erect a glowing Beacon Tower on a scenic nearby ridge
    this.state.buildTimer -= dt;
    if (this.state.buildTimer <= 0) {
      this.state.buildTimer = auto.beaconBuildIntervalSec;
      const fwd = this._getForwardVec();
      const bx = clamp(Math.floor(this.state.pos[0] + fwd[0] * 14), 4, vol.worldSizeX - 5);
      const bz = clamp(Math.floor(this.state.pos[2] + fwd[2] * 14), 4, vol.worldSizeZ - 5);
      const by = vol.getSurfaceY(bx, bz);
      if (by > engine.gridCell.voxel3d.volume.waterLevelY && by < vol.worldSizeY - 7) {
        this._placeBeaconStructure(vol, bx, by, bz, true);
        this.state.beaconsBuilt++;
        this.state.beacons.push({ x: bx + 0.5, y: by + 4.5, z: bz + 0.5, age: 0 });
        this.state.score += engine.cartridge.player.beaconBonusScore;
        engine.emitAudio("wave_clear", 0.85);
        this.state.popups.push({
          text: `BEACON ERECTED +${engine.cartridge.player.beaconBonusScore}`,
          color: engine.cartridge.hud.accentSecondary,
          life: 1.6,
          maxLife: 1.6
        });
      }
    }
  }

  _updateManual(engine, dt) {
    const pCfg = engine.cartridge.player;
    const camCfg = engine.gridCell.voxel3d.camera;
    const vol = engine.volume;

    this.state.yaw += engine.input.mouseDeltaX * pCfg.mouseSensitivity;
    this.state.pitch = clamp(
      this.state.pitch - engine.input.mouseDeltaY * pCfg.mouseSensitivity,
      -camCfg.pitchLimitRad,
      camCfg.pitchLimitRad
    );

    const speed = pCfg.flySpeed * (engine.input.keys.has("ShiftLeft") ? pCfg.sprintMultiplier : 1);
    const cosY = Math.cos(this.state.yaw);
    const sinY = Math.sin(this.state.yaw);
    let mx = 0, my = 0, mz = 0;

    if (engine.input.keys.has("KeyW") || engine.input.keys.has("ArrowUp")) { mx += cosY; mz += sinY; }
    if (engine.input.keys.has("KeyS") || engine.input.keys.has("ArrowDown")) { mx -= cosY; mz -= sinY; }
    if (engine.input.keys.has("KeyD") || engine.input.keys.has("ArrowRight")) { mx -= sinY; mz += cosY; }
    if (engine.input.keys.has("KeyA") || engine.input.keys.has("ArrowLeft")) { mx += sinY; mz -= cosY; }
    if (engine.input.keys.has("Space")) my += 1;
    if (engine.input.keys.has("KeyC") || engine.input.keys.has("ControlLeft")) my -= 1;

    const len = Math.hypot(mx, my, mz);
    if (len > 0.001) {
      this.state.pos[0] = clamp(this.state.pos[0] + (mx / len) * speed * dt, 3, vol.worldSizeX - 3);
      this.state.pos[1] = clamp(this.state.pos[1] + (my / len) * speed * dt, 6, vol.worldSizeY - 2);
      this.state.pos[2] = clamp(this.state.pos[2] + (mz / len) * speed * dt, 3, vol.worldSizeZ - 3);
    }

    const fwd = this._getForwardVec();
    const hit = vol.raycast(
      this.state.pos,
      fwd,
      engine.gridCell.voxel3d.volume.maxRayDistance,
      engine.gridCell.voxel3d.volume.rayStepSize
    );
    this.state.hoveredBlock = hit.hit ? hit : null;

    this.state.mineTimer = Math.max(0, this.state.mineTimer - dt);
    this.state.buildTimer = Math.max(0, this.state.buildTimer - dt);

    if ((engine.input.mouseButtons.has(0) || engine.input.leftClicked) && hit.hit && this.state.mineTimer <= 0) {
      this.state.mineTimer = pCfg.mineIntervalSec;
      this._mineBlock(engine, hit.x, hit.y, hit.z);
    }
    if ((engine.input.mouseButtons.has(2) || engine.input.rightClicked) && hit.hit && this.state.buildTimer <= 0) {
      this.state.buildTimer = pCfg.buildCooldownSec;
      if (vol.setCell(hit.prevX, hit.prevY, hit.prevZ, this.state.buildMaterialId, true)) {
        this.state.beaconsBuilt++;
        this.state.beacons.push({ x: hit.prevX + 0.5, y: hit.prevY + 1.2, z: hit.prevZ + 0.5, age: 0 });
        this.state.score += pCfg.beaconBonusScore;
        engine.emitAudio("boost", 0.7);
      }
    }
  }

  onIdlePreview(engine, dt) {
    this.state.dayPhase = (this.state.dayPhase + engine.gridCell.voxel3d.lighting.dayCycleSpeed * dt * 0.5) % 1;
    this.state.orbitAngle += engine.cartridge.autopilot.orbitAngularSpeed * dt * 0.6;
    const cx = engine.volume.worldSizeX * 0.5;
    const cz = engine.volume.worldSizeZ * 0.5;
    this.state.pos[0] = cx + Math.cos(this.state.orbitAngle) * engine.cartridge.autopilot.orbitRadiusX;
    this.state.pos[2] = cz + Math.sin(this.state.orbitAngle) * engine.cartridge.autopilot.orbitRadiusZ;
    this.state.pos[1] = 24.5 + Math.sin(this.state.orbitAngle * 1.5) * 2.5;
    this.state.yaw = Math.atan2(cz - this.state.pos[2], cx - this.state.pos[0]);
    this.state.pitch = -0.26;
    this._syncCameraFromState(engine);
  }

  onUpdate(engine, dt) {
    const vCfg = engine.gridCell.voxel3d;
    const pCfg = engine.cartridge.player;

    this.state.dayPhase = (this.state.dayPhase + vCfg.lighting.dayCycleSpeed * dt) % 1;
    this.state.laserActiveSec = Math.max(0, this.state.laserActiveSec - dt);

    if (this.state.comboTimer > 0) {
      this.state.comboTimer -= dt;
      if (this.state.comboTimer <= 0) {
        this.state.combo = 1;
      }
    }

    if (engine.autopilot) {
      this._updateAutopilot(engine, dt);
      const fwd = this._getForwardVec();
      const hit = engine.volume.raycast(this.state.pos, fwd, vCfg.volume.maxRayDistance, vCfg.volume.rayStepSize);
      this.state.hoveredBlock = hit.hit ? hit : null;
    } else {
      this._updateManual(engine, dt);
    }

    // Update tumbling 3D debris cubes
    const fx = vCfg.fx;
    for (let i = this.state.debris.length - 1; i >= 0; i--) {
      const d = this.state.debris[i];
      d.life -= dt;
      if (d.life <= 0) {
        this.state.debris.splice(i, 1);
        continue;
      }
      d.vy -= fx.debrisGravity * dt;
      d.vx *= fx.debrisDrag;
      d.vz *= fx.debrisDrag;
      const nx = d.x + d.vx * dt;
      const ny = d.y + d.vy * dt;
      const nz = d.z + d.vz * dt;
      if (engine.volume.isOpaque(nx, ny, nz)) {
        d.vy = Math.abs(d.vy) * fx.debrisBounce;
        d.vx *= 0.65;
        d.vz *= 0.65;
      } else {
        d.x = nx;
        d.y = ny;
        d.z = nz;
      }
      d.rotY += d.spinY * dt;
      d.rotX += d.spinX * dt;
    }

    // Update floating crystal harvest orbs curving toward player
    for (let i = this.state.harvestOrbs.length - 1; i >= 0; i--) {
      const orb = this.state.harvestOrbs[i];
      orb.age += dt;
      const dx = this.state.pos[0] - orb.x;
      const dy = (this.state.pos[1] - 1.2) - orb.y;
      const dz = this.state.pos[2] - orb.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < pCfg.orbCollectDist || orb.age > 3.2) {
        this.state.crystalsHarvested++;
        const pts = Math.round(orb.value * this.state.combo);
        this.state.score += pts;
        this.state.comboTimer = pCfg.comboDecaySec;
        engine.emitAudio("pickup", 0.75);
        this.state.popups.push({
          text: `+${pts} CRYSTAL`,
          color: engine.cartridge.hud.accentPrimary,
          life: 1.15,
          maxLife: 1.15
        });
        this.state.harvestOrbs.splice(i, 1);
        continue;
      }
      if (dist < pCfg.orbMagnetDist) {
        const pull = pCfg.orbPullSpeed * (0.45 + Math.min(1.5, orb.age * 1.4));
        orb.x += (dx / dist) * pull * dt;
        orb.y += (dy / dist) * pull * dt;
        orb.z += (dz / dist) * pull * dt;
      } else {
        orb.y += Math.sin(orb.age * 4) * dt;
      }
    }

    // Update beacons & floating popups
    for (const b of this.state.beacons) b.age += dt;
    for (let i = this.state.popups.length - 1; i >= 0; i--) {
      this.state.popups[i].life -= dt;
      if (this.state.popups[i].life <= 0) this.state.popups.splice(i, 1);
    }

    // Determine active biome label from voxel underneath camera
    const surfY = engine.volume.getSurfaceY(this.state.pos[0], this.state.pos[2]);
    const surfMat = engine.volume.getCell(this.state.pos[0], surfY, this.state.pos[2]);
    if (this.state.pos[1] >= vCfg.volume.skyIslandBaseY - 2) {
      this.state.biomeLabel = "SKY-ISLAND ARCHIPELAGO";
    } else if (surfMat === MAT_OBSIDIAN || surfMat === MAT_LAVA) {
      this.state.biomeLabel = "VOLCANIC LAVA RIFT";
    } else if (surfMat === MAT_CYAN_CRYSTAL || surfMat === MAT_AMETHYST) {
      this.state.biomeLabel = "CRYSTAL SPIRE RIDGE";
    } else if (surfY <= vCfg.volume.waterLevelY) {
      this.state.biomeLabel = "TURQUOISE CANYON BASIN";
    } else {
      this.state.biomeLabel = "EMERALD HIGHLAND CLIFFS";
    }

    this._syncCameraFromState(engine);
  }

  onRender(engine, renderer) {
    const atmosphere = computeAtmosphere(this.state.dayPhase, engine.cartridge.atmospherePalette);
    const fx = engine.gridCell.voxel3d.fx;

    // 1. Tumbling 3D debris cubes
    for (const d of this.state.debris) {
      const scale = d.size * clamp(d.life / d.maxLife + 0.25, 0.2, 1.0);
      renderer.pushBox(d.x, d.y, d.z, scale, scale, scale, d.rotY, d.rotX, d.rgb, 1.0, d.emissive);
    }

    // 2. Floating crystal harvest orbs
    for (const orb of this.state.harvestOrbs) {
      const spin = engine.elapsedSec * 4.2 + orb.age * 3.0;
      const pulse = 0.42 + Math.sin(engine.elapsedSec * 8 + orb.age) * 0.08;
      renderer.pushBox(orb.x, orb.y, orb.z, pulse, pulse * 1.45, pulse, spin, spin * 0.7, orb.rgb, 1.0, 1.3);
      renderer.pushBox(orb.x, orb.y, orb.z, pulse * 1.55, pulse * 1.55, pulse * 1.55, -spin, 0.4, orb.rgb, 0.34, 1.0);
    }

    // 3. Tall vertical glowing energy beams rising from erected Beacons
    for (const b of this.state.beacons) {
      const wPulse = 0.16 + Math.sin(engine.elapsedSec * 5 + b.age) * 0.04;
      renderer.pushBeam(b.x, b.y, b.z, b.x, b.y + 24, b.z, wPulse, [0.32, 0.96, 1.0], 0.42, 1.4);
      renderer.pushBeam(b.x, b.y, b.z, b.x, b.y + 24, b.z, wPulse * 0.42, [1.0, 0.96, 0.72], 0.85, 1.8);
    }

    // 4. Real-time 3D Voxel Excavation Laser Beam + Target Highlight Cage
    if (this.state.laserActiveSec > 0 && this.state.laserTarget) {
      const fwd = this._getForwardVec();
      const rightX = -Math.sin(this.state.yaw);
      const rightZ = Math.cos(this.state.yaw);
      const originX = this.state.pos[0] + rightX * 0.72 + fwd[0] * 0.8;
      const originY = this.state.pos[1] - 0.56 + fwd[1] * 0.8;
      const originZ = this.state.pos[2] + rightZ * 0.72 + fwd[2] * 0.8;
      const tgt = this.state.laserTarget;

      const beamPulse = 0.8 + 0.25 * Math.sin(engine.elapsedSec * fx.laserPulseFreq);
      const outerColor = this.state.laserHitMat === MAT_AMETHYST ? [0.92, 0.42, 1.0] : [0.22, 0.95, 1.0];
      renderer.pushBeam(originX, originY, originZ, tgt[0], tgt[1], tgt[2], fx.laserBeamWidth * beamPulse, outerColor, 0.52, 1.5);
      renderer.pushBeam(originX, originY, originZ, tgt[0], tgt[1], tgt[2], fx.laserBeamWidth * 0.42, [1.0, 0.98, 0.88], 0.96, 2.0);

      // Glowing impact flare cube at target
      renderer.pushBox(tgt[0], tgt[1], tgt[2], 0.85 * beamPulse, 0.85 * beamPulse, 0.85 * beamPulse, engine.elapsedSec * 9, engine.elapsedSec * 6, outerColor, 0.65, 1.8);
    }

    if (this.state.hoveredBlock) {
      const hb = this.state.hoveredBlock;
      renderer.pushSelectionCage(hb.x, hb.y, hb.z, [0.35, 0.96, 1.0], 0.036);
    }

    return { atmosphere };
  }

  onRenderHud(engine, ctx, w, h, telemetry) {
    const hud = engine.cartridge.hud;
    ctx.save();

    // Subtle cinematic edge vignette
    const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.35, w * 0.5, h * 0.5, w * 0.62);
    vig.addColorStop(0, "rgba(0,0,0,0)");
    vig.addColorStop(1, "rgba(2,6,16,0.38)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    // Top Tactical Bar
    ctx.fillStyle = hud.panelBg;
    ctx.strokeStyle = hud.panelBorder;
    ctx.lineWidth = 1.2;
    this._roundRect(ctx, 18, 14, w - 36, 52, 10);
    ctx.fill();
    ctx.stroke();

    // Title & Biome Pill
    ctx.fillStyle = hud.accentPrimary;
    ctx.font = "800 18px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText("VOXEL FRONTIER 3D", 34, 38);

    ctx.fillStyle = "#b5d6ee";
    ctx.font = "600 11px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText(`BIOME: ${this.state.biomeLabel}`, 34, 55);

    // Score / Combo / Harvest Metrics
    const metricX = 330;
    this._drawMetric(ctx, metricX, 24, "SCORE", telemetry.score.toLocaleString(), hud.accentSecondary);
    this._drawMetric(ctx, metricX + 145, 24, "COMBO", `x${telemetry.combo}`, hud.accentMagenta);
    this._drawMetric(ctx, metricX + 245, 24, "CRYSTALS", `${this.state.crystalsHarvested}`, hud.accentPrimary);
    this._drawMetric(ctx, metricX + 360, 24, "BEACONS", `${this.state.beaconsBuilt}`, "#4ef29b");

    const phaseLabel = this.state.dayPhase < 0.38 ? "AZURE DAY" : (this.state.dayPhase < 0.72 ? "GOLDEN SUNSET" : "AMBER TWILIGHT");
    this._drawMetric(ctx, metricX + 470, 24, "SOLAR CYCLE", phaseLabel, "#ffaa5c");

    // Autopilot / FPS pill on top-right
    const modeColor = engine.autopilot ? "#3df0ff" : "#ffdf5e";
    ctx.fillStyle = engine.autopilot ? "rgba(26, 215, 240, 0.2)" : "rgba(255, 223, 94, 0.2)";
    ctx.strokeStyle = modeColor;
    this._roundRect(ctx, w - 266, 22, 152, 34, 7);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = modeColor;
    ctx.font = "700 12px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText(engine.autopilot ? "AI HARVESTER ON" : "MANUAL PILOT", w - 250, 43);

    ctx.fillStyle = "#d9eeff";
    ctx.font = "700 13px monospace";
    ctx.fillText(`${Math.round(telemetry.fps)} FPS`, w - 98, 43);

    // Center Holographic Crosshair
    const cx = w * 0.5;
    const cy = h * 0.5;
    ctx.strokeStyle = this.state.laserActiveSec > 0 ? hud.accentSecondary : "rgba(72, 247, 255, 0.82)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, this.state.laserActiveSec > 0 ? 15 : 11, 0, Math.PI * 2);
    ctx.moveTo(cx - 20, cy); ctx.lineTo(cx - 7, cy);
    ctx.moveTo(cx + 7, cy); ctx.lineTo(cx + 20, cy);
    ctx.moveTo(cx, cy - 20); ctx.lineTo(cx, cy - 7);
    ctx.moveTo(cx, cy + 7); ctx.lineTo(cx, cy + 20);
    ctx.stroke();

    // Target Voxel Readout under reticle
    if (this.state.hoveredBlock) {
      const mat = engine.volume.getMaterial(this.state.hoveredBlock.materialId);
      const label = `${mat.name.replace("_", " ").toUpperCase()}  |  +${mat.harvestValue} PTS`;
      ctx.font = "700 11px 'Segoe UI', system-ui, sans-serif";
      const tw = ctx.measureText(label).width + 20;
      ctx.fillStyle = "rgba(6, 13, 25, 0.72)";
      this._roundRect(ctx, cx - tw * 0.5, cy + 24, tw, 22, 5);
      ctx.fill();
      ctx.fillStyle = hud.accentPrimary;
      ctx.fillText(label, cx - tw * 0.5 + 10, cy + 39);
    }

    // Floating Harvest Popups (neatly stacked, capped to 3 so zero text overlap)
    const visiblePopups = this.state.popups.slice(-3);
    for (let i = 0; i < visiblePopups.length; i++) {
      const pop = visiblePopups[i];
      const t = pop.life / pop.maxLife;
      ctx.globalAlpha = clamp(t * 1.4, 0, 1);
      ctx.font = "800 13px 'Segoe UI', system-ui, sans-serif";
      const pw = ctx.measureText(pop.text).width + 18;
      const px = cx + 38;
      const py = cy - 42 - i * 28 - (1 - t) * 14;
      ctx.fillStyle = "rgba(6, 13, 25, 0.72)";
      this._roundRect(ctx, px - 8, py - 15, pw, 22, 5);
      ctx.fill();
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, px, py);
    }
    ctx.globalAlpha = 1;

    // Bottom-Left Circular Crystal & Beacon Radar
    const radR = hud.radarRadiusPx;
    const rx = 26 + radR;
    const ry = h - 24 - radR;

    ctx.fillStyle = hud.panelBg;
    ctx.strokeStyle = hud.panelBorder;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(rx, ry, radR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = "rgba(61, 240, 255, 0.18)";
    ctx.beginPath();
    ctx.arc(rx, ry, radR * 0.55, 0, Math.PI * 2);
    ctx.moveTo(rx - radR, ry); ctx.lineTo(rx + radR, ry);
    ctx.moveTo(rx, ry - radR); ctx.lineTo(rx, ry + radR);
    ctx.stroke();

    const cosH = Math.cos(-this.state.yaw - Math.PI * 0.5);
    const sinH = Math.sin(-this.state.yaw - Math.PI * 0.5);
    const invRange = (radR - 6) / hud.radarRange;

    // Crystal spire pings on radar
    for (let i = 0; i < this.state.crystalTargets.length; i += 2) {
      const ct = this.state.crystalTargets[i];
      const dx = ct.x - this.state.pos[0];
      const dz = ct.z - this.state.pos[2];
      if (dx * dx + dz * dz > hud.radarRange * hud.radarRange) continue;
      const px = rx + (dx * cosH - dz * sinH) * invRange;
      const py = ry + (dx * sinH + dz * cosH) * invRange;
      ctx.fillStyle = ct.mat === MAT_AMETHYST ? hud.accentMagenta : hud.accentPrimary;
      ctx.fillRect(px - 1.5, py - 1.5, 3, 3);
    }

    // Beacon pings on radar
    for (const b of this.state.beacons) {
      const dx = b.x - this.state.pos[0];
      const dz = b.z - this.state.pos[2];
      if (dx * dx + dz * dz > hud.radarRange * hud.radarRange) continue;
      const px = rx + (dx * cosH - dz * sinH) * invRange;
      const py = ry + (dx * sinH + dz * cosH) * invRange;
      ctx.fillStyle = hud.accentSecondary;
      ctx.beginPath();
      ctx.arc(px, py, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player heading chevron at radar center
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(rx, ry - 6);
    ctx.lineTo(rx + 4.5, ry + 5);
    ctx.lineTo(rx - 4.5, ry + 5);
    ctx.closePath();
    ctx.fill();

    // Bottom-Right Controls & Voxel Engine Readout
    ctx.fillStyle = hud.panelBg;
    ctx.strokeStyle = hud.panelBorder;
    this._roundRect(ctx, w - 348, h - 64, 330, 48, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#8fc7e8";
    ctx.font = "700 11px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText("WASD FLY | LMB EXCAVATE | RMB BEACON | P AUTOPILOT", w - 334, h - 44);
    ctx.fillStyle = "#c9e8ff";
    ctx.font = "600 11px monospace";
    ctx.fillText(
      `CHUNKS: ${engine.volume.chunks.size}  |  DRAW CALLS: ${telemetry.drawCalls}  |  POS: ${Math.round(this.state.pos[0])},${Math.round(this.state.pos[1])},${Math.round(this.state.pos[2])}`,
      w - 334,
      h - 26
    );

    ctx.restore();
  }

  _drawMetric(ctx, x, y, label, val, color) {
    ctx.fillStyle = "#8ab4d4";
    ctx.font = "700 10px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText(label, x, y + 10);
    ctx.fillStyle = color;
    ctx.font = "800 18px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText(val, x, y + 30);
  }

  _roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  getStats(engine) {
    return {
      score: this.state.score,
      combo: this.state.combo,
      health: 100,
      waveOrLap: this.state.beaconsBuilt,
      speedOrKills: this.state.crystalsHarvested,
      entities: this.state.debris.length + this.state.harvestOrbs.length + this.state.beacons.length + this.state.crystalTargets.length,
      status: engine.status
    };
  }
}

async function main() {
  const game = new VoxelFrontierGame();
  const stageCanvas = document.getElementById("game-canvas");
  const overlayElement = document.getElementById("start-overlay");

  const engine = await bootVoxelEngine({
    gridUrl: "../../config/engine_expansion_grid.json",
    cartridgeUrl: "./cartridge.json",
    stageCanvas,
    overlayElement,
    callbacks: game
  });

  const btnPlay = document.getElementById("btn-play");
  const btnAuto = document.getElementById("btn-auto");
  if (btnPlay) btnPlay.addEventListener("click", () => engine.startManual());
  if (btnAuto) btnAuto.addEventListener("click", () => engine.setAutopilot(true));
}

main().catch((err) => {
  console.error("Failed to boot VOXEL FRONTIER 3D:", err);
});
