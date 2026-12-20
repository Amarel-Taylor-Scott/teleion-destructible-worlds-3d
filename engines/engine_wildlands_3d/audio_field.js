/**
 * Domain-agnostic Procedural Web Audio Bus and deterministic audio event ledger.
 * Synthesizes rolling thunderclaps, crystal shatters, timber snaps, campfire
 * ignition crackles, and harvest pickups.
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

    if (type === "boss_slam") {
      // Rolling thunderclap boom
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(92, now);
      osc.frequency.exponentialRampToValueAtTime(28, now + 0.65);
      gain.gain.setValueAtTime(amp * 1.1, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.72);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.75);
    } else if (type === "explosion" || type === "shockwave") {
      // Tree crack / crystal shatter burst
      osc.type = "triangle";
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(52, now + 0.28);
      gain.gain.setValueAtTime(amp * 0.9, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.30);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.32);
    } else if (type === "pickup" || type === "wave_clear") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(580, now);
      osc.frequency.exponentialRampToValueAtTime(980, now + 0.14);
      gain.gain.setValueAtTime(amp * 0.6, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.16);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.18);
    } else {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(190, now + 0.12);
      gain.gain.setValueAtTime(amp * 0.55, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.14);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.15);
    }
  }
}
