// Performance screen: pads, transport, bar.beat counter and beat dots.

import * as db from '../storage/db.js';
import { t } from './i18n.js';
import { goHome } from '../app.js';

const $ = (sel) => document.querySelector(sel);

let engine = null;
let scheme = null;
let rafId = 0;
let wakeLock = null;
let padEls = new Map();
let dots = [];
let lastBeatKey = '';

// ---- wake lock -------------------------------------------------------------

async function lockScreen() {
  try {
    if ('wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch (e) { console.warn('Wake lock unavailable', e); }
}

function unlockScreen() {
  wakeLock?.release();
  wakeLock = null;
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && engine?.running && scheme) lockScreen();
});

// ---- open / close ------------------------------------------------------------

export async function openPerform(s, eng) {
  scheme = s;
  engine = eng;
  $('#perform-title').textContent = s.name;
  $('#warnings').replaceChildren();
  $('#pad-grid').replaceChildren();
  $('#empty-scheme').hidden = s.pads.length > 0;
  renderDots(s.beatsPerBar);
  updateTransportButton(false);
  $('#loading').hidden = false;

  try {
    engine.stop();
    engine.setTempo(s.bpm, s.beatsPerBar);
    const defs = await Promise.all(s.pads.map(async (p) => {
      const rec = await db.getAudio(p.audioId);
      if (!rec) throw new Error(`Missing audio for ${p.label}`);
      return {
        id: p.id, kind: p.kind, mode: p.mode, quantize: p.quantize, volume: p.volume,
        data: await rec.blob.arrayBuffer(),
      };
    }));
    const { warnings, errors } = await engine.loadPads(defs);
    if (scheme !== s) return; // user left while loading
    const label = (id) => s.pads.find((p) => p.id === id)?.label ?? '?';
    for (const w of warnings) {
      addWarning(t('loopFitWarning', { label: label(w.id), pct: w.offPercent.toFixed(1), bars: w.bars }));
    }
    for (const e of errors) {
      addWarning(t('loadError', { label: label(e.id), error: e.error?.message || e.error }));
    }
    renderPads(s, new Set(errors.map((e) => e.id)));
  } catch (e) {
    addWarning(String(e.message || e));
  } finally {
    $('#loading').hidden = true;
  }
  cancelAnimationFrame(rafId);
  rafId = requestAnimationFrame(tick);
}

export function closePerform() {
  cancelAnimationFrame(rafId);
  engine?.stop();
  unlockScreen();
  scheme = null;
}

function addWarning(text) {
  const div = document.createElement('div');
  div.className = 'notice';
  const span = document.createElement('span');
  span.textContent = text;
  const btn = document.createElement('button');
  btn.textContent = t('dismiss');
  btn.addEventListener('click', () => div.remove());
  div.append(span, btn);
  $('#warnings').append(div);
}

// ---- rendering -------------------------------------------------------------

function renderDots(n) {
  const wrap = $('#beat-dots');
  wrap.replaceChildren();
  dots = [];
  for (let i = 0; i < n; i++) {
    const d = document.createElement('i');
    if (i === 0) d.className = 'first';
    wrap.append(d);
    dots.push(d);
  }
  lastBeatKey = '';
}

function renderPads(s, failed) {
  const grid = $('#pad-grid');
  grid.replaceChildren();
  padEls = new Map();
  for (const p of s.pads) {
    if (failed.has(p.id)) continue;
    const el = document.createElement('button');
    el.className = 'pad';
    el.style.setProperty('--pad-color', p.color);
    el.dataset.id = p.id;
    const label = document.createElement('span');
    label.textContent = p.label;
    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.textContent = `${t(p.kind)} · ${t(p.mode)} · ${t(p.quantize)}`;
    el.append(label, meta);
    attachPointer(el, p.id);
    grid.append(el);
    padEls.set(p.id, el);
  }
}

// Multi-touch: each pad tracks its own pointers, so several pads can be
// pressed and held at once.
function attachPointer(el, id) {
  const pointers = new Set();
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try { el.setPointerCapture(e.pointerId); } catch { /* synthetic or stale pointer */ }
    pointers.add(e.pointerId);
    el.classList.add('pressed');
    if (pointers.size === 1) engine.press(id);
  });
  const up = (e) => {
    if (!pointers.delete(e.pointerId)) return;
    if (pointers.size === 0) {
      el.classList.remove('pressed');
      engine.release(id);
    }
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}

function updateTransportButton(running) {
  const btn = $('#play-stop');
  btn.textContent = running ? t('stop') : t('play');
  btn.classList.toggle('running', running);
}

function tick() {
  rafId = requestAnimationFrame(tick);
  if (!engine) return;
  const st = engine.getState();
  const counter = $('#counter');
  const key = `${st.running}:${st.bar}:${st.beat}`;
  if (key !== lastBeatKey) {
    lastBeatKey = key;
    counter.textContent = st.bar ? `${st.bar}.${st.beat}` : '1.1';
    counter.classList.toggle('stopped', !st.running || !st.bar);
    dots.forEach((d, i) => d.classList.toggle('on', st.bar > 0 && i === st.beat - 1));
  }
  for (const [id, el] of padEls) {
    const ps = st.pads[id];
    if (!ps) continue;
    el.classList.toggle('on', ps.on);
    el.classList.toggle('pending', ps.pending);
  }
}

// ---- controls --------------------------------------------------------------

$('#play-stop').addEventListener('click', () => {
  if (!engine) return;
  if (engine.ctx.state !== 'running') engine.ctx.resume();
  if (engine.running) {
    engine.stop();
    unlockScreen();
  } else {
    engine.start();
    lockScreen();
  }
  updateTransportButton(engine.running);
});

$('#all-off').addEventListener('click', () => engine?.allOff());
$('#perform-back').addEventListener('click', () => goHome());
