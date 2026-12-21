// Synthesizes the demo scheme with OfflineAudioContext and returns WAV files.
// 100 BPM, 4/4, 2-bar loops (drums, bass, pads, arp) plus two one-shots.

import { encodeWav } from './wav.js';

const RATE = 48000;
const BPM = 100;
const BEATS_PER_BAR = 4;
const BEAT = 60 / BPM;                        // 0.6 s
const BAR_SAMPLES = Math.round((RATE * 60 * BEATS_PER_BAR) / BPM);
const LOOP_SAMPLES = BAR_SAMPLES * 2;         // exactly 2 bars

const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

function noiseBuffer(ctx, seconds) {
  const b = ctx.createBuffer(1, Math.ceil(seconds * ctx.sampleRate), ctx.sampleRate);
  const d = b.getChannelData(0);
  let seed = 12345;                           // deterministic noise
  for (let i = 0; i < d.length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    d[i] = (seed / 0x3fffffff) - 1;
  }
  return b;
}

function env(ctx, t, peak, attack, decay, dest) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  g.connect(dest);
  return g;
}

async function render(samples, build, peak = 0.6) {
  const ctx = new OfflineAudioContext(1, samples, RATE);
  const out = ctx.createGain();
  out.connect(ctx.destination);
  build(ctx, out);
  const buf = await ctx.startRendering();
  // Normalize so every demo sound sits at the same peak and the mix has headroom.
  const d = buf.getChannelData(0);
  let max = 0;
  for (const v of d) max = Math.max(max, Math.abs(v));
  if (max > 0) for (let i = 0; i < d.length; i++) d[i] *= peak / max;
  return buf;
}

function drums(ctx, out) {
  const noise = noiseBuffer(ctx, 1);
  const kick = (t) => {
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    o.connect(env(ctx, t, 0.9, 0.002, 0.33, out));
    o.start(t); o.stop(t + 0.36);
  };
  const snare = (t) => {
    const n = ctx.createBufferSource(); n.buffer = noise;
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1200;
    n.connect(f).connect(env(ctx, t, 0.45, 0.001, 0.18, out));
    n.start(t); n.stop(t + 0.2);
    const o = ctx.createOscillator(); o.frequency.value = 190;
    o.connect(env(ctx, t, 0.3, 0.001, 0.08, out));
    o.start(t); o.stop(t + 0.1);
  };
  const hat = (t, level) => {
    const n = ctx.createBufferSource(); n.buffer = noise;
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000;
    n.connect(f).connect(env(ctx, t, level, 0.001, 0.045, out));
    n.start(t, (t * 0.37) % 0.5); n.stop(t + 0.06);
  };
  for (const b of [0, 2, 4, 6, 6.5]) kick(b * BEAT);
  for (const b of [1, 3, 5, 7]) snare(b * BEAT);
  for (let b = 0; b < 8; b += 0.5) hat(b * BEAT, b % 1 ? 0.12 : 0.2);
}

function bass(ctx, out) {
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700; f.Q.value = 4;
  f.connect(out);
  const roots = [45, 41];                   // A1, F1
  for (let i = 0; i < 16; i++) {
    const t = i * BEAT / 2;
    const root = roots[i < 8 ? 0 : 1];
    const note = i % 4 === 3 ? root + 12 : root;
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(note);
    o.connect(env(ctx, t, 0.35, 0.005, 0.24, f));
    o.start(t); o.stop(t + 0.26);
  }
}

function pads(ctx, out) {
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1400;
  f.connect(out);
  const chords = [[57, 60, 64], [53, 57, 60]]; // Am, F
  const barSec = BAR_SAMPLES / RATE;
  chords.forEach((chord, bar) => {
    const t = bar * barSec;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.35);
    g.gain.setValueAtTime(0.12, t + barSec - 0.4);
    g.gain.linearRampToValueAtTime(0, t + barSec - 0.02);
    g.connect(f);
    for (const n of chord) {
      for (const detune of [-7, 7]) {
        const o = ctx.createOscillator(); o.type = 'sawtooth';
        o.frequency.value = hz(n); o.detune.value = detune;
        o.connect(g); o.start(t); o.stop(t + barSec);
      }
    }
  });
}

function arp(ctx, out) {
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 3000;
  f.connect(out);
  const chords = [[69, 72, 76, 81], [65, 69, 72, 77]];
  for (let i = 0; i < 32; i++) {
    const t = i * BEAT / 4;
    const chord = chords[i < 16 ? 0 : 1];
    const o = ctx.createOscillator(); o.type = 'square';
    o.frequency.value = hz(chord[i % 4]);
    o.connect(env(ctx, t, 0.09, 0.003, 0.11, f));
    o.start(t); o.stop(t + 0.12);
  }
}

function hit(ctx, out) {
  const n = ctx.createBufferSource(); n.buffer = noiseBuffer(ctx, 1);
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2500;
  n.connect(f).connect(env(ctx, 0, 0.6, 0.001, 0.5, out));
  n.start(0); n.stop(0.6);
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(110, 0);
  o.frequency.exponentialRampToValueAtTime(40, 0.4);
  o.connect(env(ctx, 0, 0.9, 0.001, 0.9, out));
  o.start(0); o.stop(1);
}

function bell(ctx, out) {
  const base = 660;
  [[1, 0.5, 3], [2.76, 0.25, 2], [5.4, 0.15, 1.2], [8.93, 0.08, 0.7]].forEach(([r, a, d]) => {
    const o = ctx.createOscillator(); o.frequency.value = base * r;
    o.connect(env(ctx, 0, a, 0.002, d, out));
    o.start(0); o.stop(d + 0.01);
  });
}

/**
 * @returns {Promise<{name, bpm, beatsPerBar, pads: Array<{label, color, kind,
 *   mode, quantize, volume, fileName, wav: ArrayBuffer}>}>}
 */
export async function buildDemoScheme() {
  const loop = (fn) => render(LOOP_SAMPLES, fn);
  const shot = (sec, fn) => render(Math.ceil(sec * RATE), fn, 0.7);
  const [d, b, p, a, h, bl] = await Promise.all([
    loop(drums), loop(bass), loop(pads), loop(arp), shot(1.2, hit), shot(3.2, bell),
  ]);
  const pad = (label, color, kind, quantize, buf, fileName, volume = 0.9) => ({
    label, color, kind, mode: 'toggle', quantize, volume, fileName, wav: encodeWav(buf),
  });
  return {
    name: 'Demo',
    bpm: BPM,
    beatsPerBar: BEATS_PER_BAR,
    pads: [
      pad('Drums', '#e4572e', 'loop', 'bar', d, 'demo-drums.wav'),
      pad('Bass', '#3a86ff', 'loop', 'bar', b, 'demo-bass.wav'),
      pad('Pads', '#8338ec', 'loop', 'bar', p, 'demo-pads.wav', 0.6),
      pad('Arp', '#2ec4b6', 'loop', 'bar', a, 'demo-arp.wav', 0.5),
      pad('Hit', '#ffbe0b', 'oneshot', 'beat', h, 'demo-hit.wav'),
      pad('Bell', '#fb5607', 'oneshot', 'bar', bl, 'demo-bell.wav', 0.8),
    ],
  };
}
