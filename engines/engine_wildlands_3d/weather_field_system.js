/**
 * Domain-agnostic Dynamic Weather Field System:
 * Smooth atmospheric regime cycling (Golden Clear -> Gathering Squall ->
 * Nightfall Rainstorm -> Lightning Tempest), 3D slanted rain streak volume,
 * branching 3D lightning bolts, and full-terrain flash illumination.
 */

import { clamp, lerp, lerp3, smoothstep } from "./math_spatial.js";

export class WeatherFieldSystem {
  constructor(weatherCfg, phaseSpecs) {
    this.cfg = weatherCfg;
    this.phases = phaseSpecs;
    this.cycleTime = weatherCfg.initialPhaseSec || 0;
    this.currentPhaseIndex = 0;
    this.phaseLabel = phaseSpecs[0].label;

    this.rainIntensity = 0;
    this.cloudCover = 0;
    this.wetness = 0;
    this.fogDensity = weatherCfg.baseFogDensity;
    this.windStrength = 0.25;
    this.lightningFlash = 0;
    this.lightningCooldown = 1.6;
    this.lightningStrikeCount = 0;

    this.skyZenith = [0.1, 0.34, 0.72];
    this.skyHorizon = [0.85, 0.76, 0.64];
    this.cloudColor = [0.95, 0.92, 0.88];
    this.fogColor = [0.76, 0.80, 0.86];
    this.sunColor = [1.45, 1.18, 0.86];
    this.ambientColor = [0.36, 0.48, 0.68];
    this.sunDir = [0.55, 0.38, -0.74];

    this.rainParticles = [];
    this.lightningBolts = [];
  }

  reset(rng) {
    this.cycleTime = this.cfg.initialPhaseSec || 0;
    this.lightningFlash = 0;
    this.lightningCooldown = 1.4;
    this.lightningStrikeCount = 0;
    this.lightningBolts.length = 0;
    this.rainParticles.length = 0;

    const r = this.cfg.rainVolumeRadius;
    const h = this.cfg.rainVolumeHeight;
    for (let i = 0; i < this.cfg.rainStreakCount; i++) {
      this.rainParticles.push({
        ox: rng.range(-r, r),
        oy: rng.range(-6.0, h),
        oz: rng.range(-r, r),
        speedScale: rng.range(0.84, 1.18)
      });
    }
    this._evaluateAtmosphere();
  }

  advancePhase() {
    const durs = this.cfg.phaseDurationsSec;
    let accum = 0;
    const nextIdx = (this.currentPhaseIndex + 1) % durs.length;
    for (let i = 0; i < nextIdx; i++) accum += durs[i];
    this.cycleTime = accum + 0.15;
    this._evaluateAtmosphere();
  }

  _evaluateAtmosphere() {
    const durs = this.cfg.phaseDurationsSec;
    let total = 0;
    for (let i = 0; i < durs.length; i++) total += durs[i];
    const t = ((this.cycleTime % total) + total) % total;

    let idx = 0;
    let localT = t;
    for (let i = 0; i < durs.length; i++) {
      if (localT < durs[i] || i === durs.length - 1) {
        idx = i;
        break;
      }
      localT -= durs[i];
    }

    const nextIdx = (idx + 1) % durs.length;
    const dur = Math.max(0.01, durs[idx]);
    // Smooth blend in the final 42% of each phase so transitions look cinematic
    const blend = smoothstep(0.58, 1.0, localT / dur);

    this.currentPhaseIndex = idx;
    const pA = this.phases[idx];
    const pB = this.phases[nextIdx];
    this.phaseLabel = blend > 0.65 ? pB.label : pA.label;

    this.rainIntensity = lerp(pA.rainIntensity, pB.rainIntensity, blend);
    this.cloudCover = lerp(pA.cloudCover, pB.cloudCover, blend);
    this.windStrength = lerp(pA.windStrength, pB.windStrength, blend);
    this.fogDensity = lerp(this.cfg.baseFogDensity, this.cfg.stormFogDensity, lerp(pA.fogWeight, pB.fogWeight, blend));

    this.skyZenith = lerp3(pA.skyZenith, pB.skyZenith, blend);
    this.skyHorizon = lerp3(pA.skyHorizon, pB.skyHorizon, blend);
    this.cloudColor = lerp3(pA.cloudColor, pB.cloudColor, blend);
    this.fogColor = lerp3(pA.fogColor, pB.fogColor, blend);
    this.sunColor = lerp3(pA.sunColor, pB.sunColor, blend);
    this.ambientColor = lerp3(pA.ambientColor, pB.ambientColor, blend);

    const elev = lerp(pA.sunElevationRad, pB.sunElevationRad, blend);
    const az = lerp(pA.sunAzimuthRad, pB.sunAzimuthRad, blend);
    this.sunDir = [
      Math.cos(elev) * Math.sin(az),
      Math.sin(elev),
      Math.cos(elev) * Math.cos(az)
    ];
  }

  spawnLightning(anchorX, anchorZ, terrain, rng, emitAudio) {
    const angle = rng.range(0, Math.PI * 2);
    const dist = rng.range(75.0, 260.0);
    const bx = anchorX + Math.cos(angle) * dist;
    const bz = anchorZ + Math.sin(angle) * dist;
    const groundY = Math.max(terrain.waterLevel, terrain.sampleHeight(bx, bz));
    const topY = this.cfg.cloudLayerAltitude;

    const segCount = 11;
    const segments = [];
    let px = bx + rng.range(-26.0, 26.0);
    let py = topY;
    let pz = bz + rng.range(-26.0, 26.0);

    for (let s = 1; s <= segCount; s++) {
      const f = s / segCount;
      const jitter = (1 - f) * 18.0;
      const nx = lerp(px, bx, 0.35 + f * 0.65) + rng.range(-jitter, jitter);
      const ny = lerp(topY, groundY, f);
      const nz = lerp(pz, bz, 0.35 + f * 0.65) + rng.range(-jitter, jitter);
      segments.push({ x0: px, y0: py, z0: pz, x1: nx, y1: ny, z1: nz, thick: 2.2 - f * 0.9 });

      // Forked secondary branch mid-bolt
      if (s === 4 || s === 6) {
        const fx = nx + rng.range(-36.0, 36.0);
        const fy = ny - rng.range(24.0, 48.0);
        const fz = nz + rng.range(-36.0, 36.0);
        segments.push({ x0: nx, y0: ny, z0: nz, x1: fx, y1: fy, z1: fz, thick: 1.05 });
      }

      px = nx; py = ny; pz = nz;
    }

    this.lightningBolts.push({
      segments,
      life: 0.34,
      maxLife: 0.34,
      impactX: bx,
      impactY: groundY,
      impactZ: bz
    });

    this.lightningFlash = 1.0;
    this.lightningStrikeCount += 1;
    if (emitAudio) {
      emitAudio("boss_slam", 1.35);
      emitAudio("shockwave", 0.95);
    }
  }

  step(dt, anchorX, anchorZ, terrain, rng, emitAudio) {
    this.cycleTime += dt;
    this._evaluateAtmosphere();

    // Smooth surface wetness accumulation during rain and drying under golden sun
    const wetTarget = clamp(this.rainIntensity * 1.15, 0, 1);
    const wetRate = wetTarget > this.wetness ? 0.55 : 0.22;
    this.wetness = clamp(this.wetness + (wetTarget - this.wetness) * wetRate * dt, 0, 1);

    // Decay lightning flash
    if (this.lightningFlash > 0) {
      this.lightningFlash = Math.max(0, this.lightningFlash - dt / Math.max(0.08, this.cfg.lightningFlashDecaySec));
    }

    for (let i = this.lightningBolts.length - 1; i >= 0; i--) {
      this.lightningBolts[i].life -= dt;
      if (this.lightningBolts[i].life <= 0) {
        this.lightningBolts.splice(i, 1);
      }
    }

    // Trigger dramatic lightning strikes when storm clouds & rain are active
    if (this.rainIntensity >= this.cfg.earlyStormLightningMinRain) {
      this.lightningCooldown -= dt * (0.65 + this.rainIntensity * 0.95);
      if (this.lightningCooldown <= 0) {
        this.spawnLightning(anchorX, anchorZ, terrain, rng, emitAudio);
        this.lightningCooldown = rng.range(this.cfg.lightningMinIntervalSec, this.cfg.lightningMaxIntervalSec);
      }
    }

    // Advect 3D slanted rain streaks inside camera-locked toroidal volume
    if (this.rainIntensity > 0.02) {
      const r = this.cfg.rainVolumeRadius;
      const h = this.cfg.rainVolumeHeight;
      const vy = this.cfg.rainFallSpeed;
      const vx = this.cfg.rainSlantX * this.windStrength;
      const vz = this.cfg.rainSlantZ * this.windStrength;

      for (let i = 0; i < this.rainParticles.length; i++) {
        const p = this.rainParticles[i];
        p.ox += vx * p.speedScale * dt;
        p.oy -= vy * p.speedScale * dt;
        p.oz += vz * p.speedScale * dt;

        if (p.oy < -6.0) p.oy += h + 6.0;
        if (p.ox > r) p.ox -= r * 2;
        if (p.ox < -r) p.ox += r * 2;
        if (p.oz > r) p.oz -= r * 2;
        if (p.oz < -r) p.oz += r * 2;
      }
    }
  }
}
