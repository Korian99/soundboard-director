// Soundboard audio engine. Knows nothing about the DOM: the UI drives it with
// press()/release()/start()/stop()/allOff() and polls getState() each frame.
//
// Timing model
// - One transport: BPM + beats per bar. The bar length is rounded to a whole
//   number of samples (barSamples); every loop is fitted to N * barSamples, so
//   loops of different bar counts can never drift apart.
// - On start(), every loop source starts at the same time t0, looping, behind
//   a "gate" GainNode at 0. Pads only ramp their gate; no sources are created
//   mid-performance for loops.
// - One-shots create a new source scheduled at the next quantize boundary.

import { fitLoopBuffer } from './fit.js';

export const FADE = 0.015;           // 15 ms click-free fade
const START_DELAY = 0.1;             // seconds between Play and the first downbeat
const LOOKAHEAD = 0.02;              // min time ahead for a quantized change
export const OFF_WARN_PERCENT = 2;   // warn when a loop was this far off whole bars

export class SoundboardEngine {
  /** @param {AudioContext} ctx */
  constructor(ctx) {
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.connect(ctx.destination);
    this.pads = new Map();
    this.running = false;
    this.t0 = 0;
    this.setTempo(100, 4);
  }

  get sampleRate() { return this.ctx.sampleRate; }

  setTempo(bpm, beatsPerBar) {
    if (this.running) throw new Error('Stop the transport before changing tempo');
    this.bpm = bpm;
    this.beatsPerBar = beatsPerBar;
    this.barSamples = Math.round((this.sampleRate * 60 * beatsPerBar) / bpm);
  }

  /**
   * Decode and prepare every pad. Replaces any pads already loaded.
   * @param {Array<{id:string, kind:'loop'|'oneshot', mode:'toggle'|'hold',
   *   quantize:'bar'|'beat'|'instant', volume:number, data:ArrayBuffer}>} defs
   * @returns {Promise<{warnings: Array<{id, bars, offPercent}>, errors: Array<{id, error}>}>}
   */
  async loadPads(defs) {
    this.stop();
    for (const p of this.pads.values()) p.volGain.disconnect();
    this.pads.clear();
    const warnings = [];
    const errors = [];
    await Promise.all(defs.map(async (def) => {
      try {
        let buffer = await this.ctx.decodeAudioData(def.data);
        let bars = 0;
        if (def.kind === 'loop') {
          const fit = fitLoopBuffer(this.ctx, buffer, this.barSamples);
          buffer = fit.buffer;
          bars = fit.bars;
          if (fit.offPercent > OFF_WARN_PERCENT) {
            warnings.push({ id: def.id, bars, offPercent: fit.offPercent });
          }
        }
        const volGain = this.ctx.createGain();
        volGain.gain.value = def.volume ?? 1;
        volGain.connect(this.master);
        const pad = {
          id: def.id, kind: def.kind, mode: def.mode, quantize: def.quantize,
          buffer, bars, volGain,
          gate: null, source: null, on: false, changeAt: 0, // loop state
          voices: [],                                        // one-shot state
        };
        if (def.kind === 'loop') {
          pad.gate = this.ctx.createGain();
          pad.gate.gain.value = 0;
          pad.gate.connect(volGain);
        }
        this.pads.set(def.id, pad);
      } catch (error) {
        errors.push({ id: def.id, error });
      }
    }));
    return { warnings, errors };
  }

  setPadVolume(id, volume) {
    const pad = this.pads.get(id);
    if (!pad) return;
    pad.volGain.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.01);
  }

  // ---- transport ---------------------------------------------------------

  start() {
    if (this.running) return;
    const t0 = this.ctx.currentTime + START_DELAY;
    this.t0 = t0;
    this.running = true;
    for (const pad of this.pads.values()) {
      if (pad.kind !== 'loop') continue;
      const src = this.ctx.createBufferSource();
      src.buffer = pad.buffer;
      src.loop = true;
      src.connect(pad.gate);
      src.start(t0);
      pad.source = src;
      // Pads armed while stopped come in on the first downbeat. The source is
      // silent before t0, so no fade is needed.
      pad.gate.gain.cancelScheduledValues(0);
      pad.gate.gain.setValueAtTime(pad.on ? 1 : 0, t0);
      pad.changeAt = pad.on ? t0 : 0;
    }
  }

  stop() {
    if (!this.running) return;
    const now = this.ctx.currentTime;
    this.running = false;
    for (const pad of this.pads.values()) {
      if (pad.kind === 'loop') {
        this._rampGate(pad, 0, now + FADE);
        pad.source?.stop(now + FADE);
        pad.source = null;
        pad.on = false;
        pad.changeAt = 0;
      } else {
        this._stopVoices(pad, now);
      }
    }
  }

  /** Mute every pad immediately; the clock keeps running. */
  allOff() {
    const now = this.ctx.currentTime;
    for (const pad of this.pads.values()) {
      if (pad.kind === 'loop') {
        pad.on = false;
        pad.changeAt = 0;
        this._rampGate(pad, 0, now + FADE);
      } else {
        this._stopVoices(pad, now);
      }
    }
  }

  // ---- pads --------------------------------------------------------------

  press(id) {
    const pad = this.pads.get(id);
    if (!pad) return;
    const now = this.ctx.currentTime;
    if (pad.kind === 'loop') {
      if (pad.mode === 'hold') {
        this._setLoop(pad, true);
      } else if (this.running && pad.changeAt > now) {
        // Pressed again while a change is pending: cancel it.
        this._setLoop(pad, !pad.on, now + FADE);
      } else {
        this._setLoop(pad, !pad.on);
      }
    } else {
      const active = pad.voices.some((v) => v.endAt > now);
      if (pad.mode === 'toggle' && active) this._stopVoices(pad, now);
      else this._playVoice(pad);
    }
  }

  /** Release only matters for hold mode, and always acts immediately. */
  release(id) {
    const pad = this.pads.get(id);
    if (!pad || pad.mode !== 'hold') return;
    const now = this.ctx.currentTime;
    if (pad.kind === 'loop') this._setLoop(pad, false, now + FADE);
    else this._stopVoices(pad, now);
  }

  _setLoop(pad, on, at = undefined) {
    pad.on = on;
    if (!this.running) { pad.changeAt = 0; return; } // armed for start()
    const when = at ?? this.nextBoundary(pad.quantize);
    this._rampGate(pad, on ? 1 : 0, when);
    pad.changeAt = when;
  }

  /**
   * Ramp a loop's gate so the fade ends exactly at `when` (a grid boundary),
   * keeping the downbeat's attack intact. If `when` is too close, the fade
   * starts now and still lasts FADE.
   */
  _rampGate(pad, target, when) {
    const g = pad.gate.gain;
    const now = this.ctx.currentTime;
    const rampStart = Math.max(now, when - FADE);
    const rampEnd = Math.max(when, rampStart + FADE);
    if (g.cancelAndHoldAtTime) {
      g.cancelAndHoldAtTime(rampStart);
    } else {
      g.cancelScheduledValues(rampStart);
      g.setValueAtTime(g.value, rampStart);
    }
    g.linearRampToValueAtTime(target, rampEnd);
  }

  _playVoice(pad) {
    const startAt = this.running ? this.nextBoundary(pad.quantize) : this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = pad.buffer;
    const gain = this.ctx.createGain();
    src.connect(gain).connect(pad.volGain);
    src.start(startAt);
    const voice = { src, gain, startAt, endAt: startAt + pad.buffer.duration };
    pad.voices.push(voice);
    src.onended = () => {
      gain.disconnect();
      pad.voices = pad.voices.filter((v) => v !== voice);
    };
  }

  _stopVoices(pad, now) {
    for (const v of pad.voices) {
      if (v.startAt > now) {
        v.src.stop();                       // not started yet: just cancel
      } else {
        v.gain.gain.setValueAtTime(v.gain.gain.value, now);
        v.gain.gain.linearRampToValueAtTime(0, now + FADE);
        v.src.stop(now + FADE);
      }
      v.endAt = now;
    }
  }

  // ---- clock -------------------------------------------------------------

  /** Context time of the next grid boundary for a quantize setting. */
  nextBoundary(quantize) {
    const now = this.ctx.currentTime;
    if (!this.running || quantize === 'instant') return now;
    const unit = quantize === 'bar' ? this.barSamples : this.barSamples / this.beatsPerBar;
    const elapsed = (now + LOOKAHEAD - this.t0) * this.sampleRate;
    if (elapsed <= 0) return this.t0;
    return this.t0 + (Math.ceil(elapsed / unit) * unit) / this.sampleRate;
  }

  /** Snapshot for the UI. bar and beat are 1-based. */
  getState() {
    const now = this.ctx.currentTime;
    let bar = 0;
    let beat = 0;
    if (this.running) {
      const heard = now - (this.ctx.outputLatency || 0);
      const elapsed = (heard - this.t0) * this.sampleRate;
      if (elapsed >= 0) {
        bar = Math.floor(elapsed / this.barSamples) + 1;
        const inBar = elapsed % this.barSamples;
        beat = Math.floor(inBar / (this.barSamples / this.beatsPerBar)) + 1;
      }
    }
    const pads = {};
    for (const pad of this.pads.values()) {
      if (pad.kind === 'loop') {
        pads[pad.id] = { on: pad.on, pending: this.running && pad.changeAt > now };
      } else {
        const pending = pad.voices.some((v) => v.startAt > now && v.endAt > now);
        const on = pad.voices.some((v) => v.startAt <= now && v.endAt > now);
        pads[pad.id] = { on, pending };
      }
    }
    return { running: this.running, bar, beat, beatsPerBar: this.beatsPerBar, pads };
  }
}
