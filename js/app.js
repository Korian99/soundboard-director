// App shell: screens, audio context, scheme list. The audio engine lives in
// js/engine/ and has no DOM dependencies.

import { SoundboardEngine } from './engine/engine.js';
import { buildDemoScheme } from './engine/demo.js';
import * as db from './storage/db.js';
import { t, applyStatic } from './ui/i18n.js';
import { openEditor, closeEditor, editorIsDirty } from './ui/editor.js';
import { openPerform, closePerform } from './ui/perform.js';

const $ = (sel) => document.querySelector(sel);

// ---- audio context --------------------------------------------------------

let engine = null;
export function getEngine() {
  if (!engine) {
    const ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    engine = new SoundboardEngine(ctx);
  }
  return engine;
}

// Browsers keep audio suspended until a user gesture: resume on any tap.
function resumeAudio() {
  if (engine && engine.ctx.state !== 'running') engine.ctx.resume();
}
document.addEventListener('pointerdown', resumeAudio, { capture: true });
document.addEventListener('keydown', resumeAudio, { capture: true });

// ---- screens ---------------------------------------------------------------

let current = 'schemes';

export function show(screen, { push = true } = {}) {
  for (const s of ['schemes', 'editor', 'perform']) $(`#screen-${s}`).hidden = s !== screen;
  current = screen;
  if (push && screen !== 'schemes') history.pushState({ screen }, '');
  window.scrollTo(0, 0);
}

export function goHome({ fromPop = false } = {}) {
  if (current === 'editor') closeEditor();
  if (current === 'perform') closePerform();
  show('schemes', { push: false });
  if (!fromPop && history.state?.screen) history.back();
  renderSchemes();
}

// Android back button / browser back.
window.addEventListener('popstate', () => {
  if (current === 'editor' && editorIsDirty() && !confirm(t('unsaved'))) {
    history.pushState({ screen: 'editor' }, '');
    return;
  }
  if (current !== 'schemes') goHome({ fromPop: true });
});

export function toast(message, ms = 2500) {
  const el = $('#toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.hidden = true; }, ms);
}

// ---- scheme list -----------------------------------------------------------

async function renderSchemes() {
  const schemes = await db.listSchemes();
  const list = $('#scheme-list');
  list.replaceChildren();
  $('#no-schemes').hidden = schemes.length > 0;
  for (const s of schemes) {
    const li = document.createElement('li');
    li.className = 'scheme-item';
    const open = document.createElement('button');
    open.className = 'open';
    const name = document.createElement('strong');
    name.textContent = s.name;
    const meta = document.createElement('small');
    meta.textContent = `${s.bpm} BPM · ${t('beatsShort', { n: s.beatsPerBar })} · ${t('padsCount', { n: s.pads.length })}`;
    open.append(name, meta);
    open.addEventListener('click', () => startPerform(s.id));
    const edit = document.createElement('button');
    edit.textContent = t('edit');
    edit.addEventListener('click', () => { show('editor'); openEditor(s); });
    const del = document.createElement('button');
    del.textContent = t('delete');
    del.className = 'danger';
    del.addEventListener('click', async () => {
      if (!confirm(t('confirmDelete', { name: s.name }))) return;
      await db.deleteScheme(s.id);
      renderSchemes();
    });
    li.append(open, edit, del);
    list.append(li);
  }
}

async function startPerform(id) {
  const scheme = await db.getScheme(id);
  if (!scheme) return;
  const eng = getEngine();
  resumeAudio();
  show('perform');
  await openPerform(scheme, eng);
}

async function loadDemo() {
  const btn = $('#load-demo');
  btn.disabled = true;
  btn.textContent = t('buildingDemo');
  try {
    const demo = await buildDemoScheme();
    const pads = [];
    for (const p of demo.pads) {
      const audioId = await db.putAudio(new Blob([p.wav], { type: 'audio/wav' }), p.fileName);
      const { wav, ...rest } = p;
      pads.push({ ...rest, id: db.newId(), audioId });
    }
    await db.saveScheme({
      id: db.newId(), name: demo.name, bpm: demo.bpm, beatsPerBar: demo.beatsPerBar, pads,
    });
    await renderSchemes();
  } finally {
    btn.disabled = false;
    btn.textContent = t('loadDemo');
  }
}

// ---- boot ------------------------------------------------------------------

$('#new-scheme').addEventListener('click', () => { show('editor'); openEditor(null); });
$('#load-demo').addEventListener('click', loadDemo);
applyStatic();
renderSchemes();
db.requestPersistence();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('SW registration failed', e));
}
