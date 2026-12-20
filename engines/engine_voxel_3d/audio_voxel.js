/**
 * Procedural Web Audio synthesizer and deterministic audio event ledger.
 */

export class ProceduralAudioBus {
  constructor(audioCfg) {
    this.masterGainValue = audioCfg.masterGain;
    this.eventCapacity = audioCfg.eventCapacity;
    this.minTriggerGapSec = audioCfg.minTriggerGapSec;
    this.events = [];
    this._lastByType = new Map();
    this._ctx = null;
    this._masterGain = null;
  }

  _ensureContext() {
    if (this._ctx || typeof window === "undefined") return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      this._ctx = new AudioCtx();
      this._masterGain = this._ctx.createGain();
      this._masterGain.gain.value = this.masterGainValue;
      this._masterGain.connect(this._ctx.destination);
    } catch {
      this._ctx = null;
    }
  }

  unlock() {
    this._ensureContext();
    if (this._ctx && this._ctx.state === "suspended") {
      this._ctx.resume().catch(() => {});
    }
  }

  resetEvents() {
    this.events.length = 0;
    this._lastByType.clear();
  }

  getEvents() {
    return this.events.slice();
  }

  trigger(type, intensity = 1.0, timeSec = 0) {
    const prevT = this._lastByType.get(type);
    if (prevT !== undefined && timeSec - prevT < this.minTriggerGapSec) {
      return;
    }
    this._lastByType.set(type, timeSec);

    if (this.events.length >= this.eventCapacity) {
      this.events.shift();
    }
    this.events.push({
      t: Math.round(timeSec * 1000) / 1000,
      type,
      intensity: Math.round(intensity * 1000) / 1000
    });

    if (!this._ctx || this._ctx.state !== "running") return;
    try {
      const now = this._ctx.currentTime;
      const osc = this._ctx.createOscillator();
      const gain = this._ctx.createGain();
      const peak = Math.min(0.4, 0.14 * intensity);

      if (type === "fire") {
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(240, now + 0.08);
        gain.gain.setValueAtTime(peak, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
        osc.connect(gain);
        gain.connect(this._masterGain);
        osc.start(now);
        osc.stop(now + 0.095);
      } else if (type === "pickup" || type === "wave_clear") {
        osc.type = "triangle";
        osc.frequency.setValueAtTime(type === "wave_clear" ? 523.25 : 660, now);
        osc.frequency.exponentialRampToValueAtTime(type === "wave_clear" ? 1046.5 : 990, now + 0.14);
        gain.gain.setValueAtTime(peak, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        osc.connect(gain);
        gain.connect(this._masterGain);
        osc.start(now);
        osc.stop(now + 0.17);
      } else {
        osc.type = type === "explosion" ? "square" : "sine";
        osc.frequency.setValueAtTime(type === "explosion" ? 130 : 320, now);
        osc.frequency.exponentialRampToValueAtTime(48, now + 0.14);
        gain.gain.setValueAtTime(peak, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
        osc.connect(gain);
        gain.connect(this._masterGain);
        osc.start(now);
        osc.stop(now + 0.16);
      }
    } catch {
      // Headless or muted audio context
    }
  }
}
