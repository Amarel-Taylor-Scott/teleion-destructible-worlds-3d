/**
 * Procedural Web Audio synthesizer and deterministic audio event logger.
 * Works seamlessly both with active user Web Audio playback and headless telemetry recording.
 */

import { clamp } from "./math3d.js";

export class ProceduralAudioSynth {
  constructor(audioConfig) {
    this.config = audioConfig || {};
    this.masterGainValue = this.config.masterGain ?? 0.22;
    this.maxEventLog = this.config.maxEventLog ?? 2048;
    this.profiles = this.config.profiles || {};
    this._ctx = null;
    this._masterGain = null;
    this._noiseBuffer = null;
    this._events = [];
    this._unlocked = false;
  }

  unlock() {
    if (this._unlocked) return;
    if (typeof window === "undefined") return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      this._ctx = new AudioCtx();
      this._masterGain = this._ctx.createGain();
      this._masterGain.gain.value = this.masterGainValue;
      this._masterGain.connect(this._ctx.destination);
      this._buildNoiseBuffer();
      if (this._ctx.state === "suspended") {
        this._ctx.resume().catch(() => {});
      }
      this._unlocked = true;
    } catch (_err) {
      this._ctx = null;
    }
  }

  _buildNoiseBuffer() {
    if (!this._ctx) return;
    const sampleRate = this._ctx.sampleRate;
    const length = Math.floor(sampleRate * 0.5);
    const buffer = this._ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 1337;
    for (let i = 0; i < length; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      data[i] = (seed / 2147483648) - 1;
    }
    this._noiseBuffer = buffer;
  }

  resetEvents() {
    this._events.length = 0;
  }

  getEvents() {
    return this._events.slice();
  }

  trigger(type, intensity = 1.0, elapsedSec = 0) {
    const clampedIntensity = clamp(Number.isFinite(intensity) ? intensity : 1.0, 0.05, 1.5);
    const t = Math.round(Math.max(0, elapsedSec) * 10000) / 10000;
    this._events.push({ t, type, intensity: Math.round(clampedIntensity * 1000) / 1000 });
    if (this._events.length > this.maxEventLog) {
      this._events.splice(0, this._events.length - this.maxEventLog);
    }
    this._playSynthesized(type, clampedIntensity);
  }

  _playSynthesized(type, intensity) {
    if (!this._ctx || !this._masterGain || this._ctx.state !== "running") return;
    const profile = this.profiles[type];
    if (!profile) return;

    const now = this._ctx.currentTime;
    const dur = Math.max(0.03, profile.duration || 0.16);
    const peakGain = (profile.gain || 0.2) * intensity;

    try {
      const osc = this._ctx.createOscillator();
      const env = this._ctx.createGain();
      osc.type = profile.wave || "triangle";
      osc.frequency.setValueAtTime(Math.max(20, profile.freqStart || 320), now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, profile.freqEnd || 120), now + dur);

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(peakGain, now + Math.min(0.015, dur * 0.2));
      env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      osc.connect(env);
      env.connect(this._masterGain);
      osc.start(now);
      osc.stop(now + dur + 0.02);

      if (profile.noiseMix > 0 && this._noiseBuffer) {
        const src = this._ctx.createBufferSource();
        src.buffer = this._noiseBuffer;
        const filter = this._ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.setValueAtTime(Math.max(80, (profile.freqStart || 240) * 1.8), now);
        filter.Q.value = 1.4;
        const nEnv = this._ctx.createGain();
        nEnv.gain.setValueAtTime(0.0001, now);
        nEnv.gain.linearRampToValueAtTime(peakGain * profile.noiseMix, now + 0.01);
        nEnv.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        src.connect(filter);
        filter.connect(nEnv);
        nEnv.connect(this._masterGain);
        src.start(now);
        src.stop(now + dur + 0.02);
      }
    } catch (_err) {
      // Ignore audio hardware scheduling faults in restricted sandboxes
    }
  }
}
