/**
 * Domain-agnostic Procedural Web Audio Bus and deterministic audio event ledger.
 * Emits crisp ceramic fracture chimes, metallic clinks, orbital lance bursts,
 * and sub-bass shockwaves while recording events for external mixing.
 */

export class ProceduralAudioBus {
  constructor(audioCfg) {
    this.masterGainValue = audioCfg.masterGain;
    this.eventCapacity = audioCfg.eventCapacity;
    this.minTriggerGapSec = audioCfg.minTriggerGapSec;
    this.ctx = null;
    this.masterGain = null;
    this.events = [];
    this._lastByType = new Map();
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterGainValue;
      this.masterGain.connect(this.ctx.destination);
    } catch (_) {
      this.ctx = null;
    }
  }

  resetEvents() {
    this.events.length = 0;
    this._lastByType.clear();
  }

  getEvents() {
    return this.events.slice();
  }

  trigger(type, intensity, elapsedSec) {
    const last = this._lastByType.get(type);
    if (last !== undefined && (elapsedSec - last) < this.minTriggerGapSec) {
      return;
    }
    this._lastByType.set(type, elapsedSec);

    if (this.events.length < this.eventCapacity) {
      this.events.push({
        t: Math.round(elapsedSec * 1000) / 1000,
        type: String(type),
        intensity: Math.round(Math.max(0.05, Math.min(2.0, intensity)) * 1000) / 1000
      });
    }
    this._playSynth(type, intensity);
  }

  _playSynth(type, intensity) {
    if (!this.ctx || !this.masterGain || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    const gain = this.ctx.createGain();
    const osc = this.ctx.createOscillator();
    const amp = Math.min(0.42, 0.14 * intensity);

    if (type === "explosion" || type === "boss_slam") {
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(145, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.34);
      gain.gain.setValueAtTime(amp, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.36);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.38);
    } else if (type === "shockwave") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(210, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.42);
      gain.gain.setValueAtTime(amp * 0.9, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.44);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.46);
    } else if (type === "fire") {
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(620, now);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.16);
      gain.gain.setValueAtTime(amp * 0.72, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.18);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.2);
    } else if (type === "hit" || type === "pickup") {
      osc.type = "sine";
      const baseFreq = type === "pickup" ? 940 : 1280;
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.45, now + 0.09);
      gain.gain.setValueAtTime(amp * 0.55, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.12);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.13);
    } else {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(760, now + 0.14);
      gain.gain.setValueAtTime(amp * 0.5, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.16);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.18);
    }
  }
}
