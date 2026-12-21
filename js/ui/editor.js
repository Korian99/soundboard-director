// Scheme editor: name, tempo, metre, and the pads with their settings.

import * as db from '../storage/db.js';
import { t } from './i18n.js';
import { goHome } from '../app.js';

const $ = (sel) => document.querySelector(sel);
const PALETTE = ['#e4572e', '#3a86ff', '#8338ec', '#2ec4b6', '#ffbe0b', '#fb5607', '#06d6a0', '#ff006e'];

let draft = null;      // working copy of the scheme
let dirty = false;
let replaceIndex = -1;

export function editorIsDirty() { return dirty; }

export function openEditor(scheme) {
  draft = scheme
    ? structuredClone(scheme)
    : { id: db.newId(), name: '', bpm: 100, beatsPerBar: 4, pads: [] };
  dirty = false;
  $('#scheme-name').value = draft.name;
  $('#scheme-bpm').value = draft.bpm;
  $('#scheme-bpb').value = draft.beatsPerBar;
  $('#editor-error').hidden = true;
  $('#editor-notices').replaceChildren();
  renderPads();
  if (!scheme) $('#scheme-name').focus();
}

export function closeEditor() {
  draft = null;
  dirty = false;
}

const isMp3 = (file) => /mpeg|mp3/i.test(file.type) || /\.mp3$/i.test(file.name);
const baseName = (name) => name.replace(/\.[^.]+$/, '');

function notice(text) {
  const div = document.createElement('div');
  div.className = 'notice';
  const span = document.createElement('span');
  span.textContent = text;
  const btn = document.createElement('button');
  btn.textContent = t('dismiss');
  btn.addEventListener('click', () => div.remove());
  div.append(span, btn);
  $('#editor-notices').append(div);
}

function select(value, options, onChange) {
  const sel = document.createElement('select');
  for (const o of options) {
    const opt = document.createElement('option');
    opt.value = o;
    opt.textContent = t(o);
    sel.append(opt);
  }
  sel.value = value;
  sel.addEventListener('change', () => onChange(sel.value));
  return sel;
}

function field(labelKey, control) {
  const label = document.createElement('label');
  const span = document.createElement('span');
  span.textContent = t(labelKey);
  label.append(span, control);
  return label;
}

function toolButton(key, onClick, disabled = false, extraClass = '') {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = t(key);
  b.disabled = disabled;
  if (extraClass) b.className = extraClass;
  b.addEventListener('click', onClick);
  return b;
}

function renderPads() {
  const list = $('#pad-editor-list');
  list.replaceChildren();
  $('#no-pads').hidden = draft.pads.length > 0;
  const change = () => { dirty = true; };

  draft.pads.forEach((pad, i) => {
    const li = document.createElement('li');
    li.className = 'pad-card';
    li.style.setProperty('--pad-color', pad.color);

    const head = document.createElement('div');
    head.className = 'head';
    const label = document.createElement('input');
    label.type = 'text';
    label.maxLength = 30;
    label.value = pad.label;
    label.addEventListener('input', () => { pad.label = label.value; change(); });
    const colour = document.createElement('input');
    colour.type = 'color';
    colour.value = pad.color;
    colour.addEventListener('input', () => {
      pad.color = colour.value;
      li.style.setProperty('--pad-color', pad.color);
      change();
    });
    head.append(field('label', label), field('colour', colour));

    const grid = document.createElement('div');
    grid.className = 'grid';
    const volume = document.createElement('input');
    volume.type = 'range';
    volume.min = 0; volume.max = 1; volume.step = 0.01;
    volume.value = pad.volume;
    volume.addEventListener('input', () => { pad.volume = Number(volume.value); change(); });
    grid.append(
      field('kind', select(pad.kind, ['loop', 'oneshot'], (v) => { pad.kind = v; change(); })),
      field('mode', select(pad.mode, ['toggle', 'hold'], (v) => { pad.mode = v; change(); })),
      field('quantize', select(pad.quantize, ['bar', 'beat', 'instant'], (v) => { pad.quantize = v; change(); })),
      field('volume', volume),
    );

    const file = document.createElement('div');
    file.className = 'file';
    file.textContent = `${t('file')}: ${pad.fileName}`;

    const move = (to) => {
      const [p] = draft.pads.splice(i, 1);
      draft.pads.splice(to, 0, p);
      change();
      renderPads();
    };
    const tools = document.createElement('div');
    tools.className = 'tools';
    tools.append(
      toolButton('moveUp', () => move(i - 1), i === 0),
      toolButton('moveDown', () => move(i + 1), i === draft.pads.length - 1),
      toolButton('replace', () => { replaceIndex = i; $('#file-replace').click(); }),
      toolButton('remove', () => { draft.pads.splice(i, 1); change(); renderPads(); }, false, 'danger'),
    );

    li.append(head, grid, file, tools);
    list.append(li);
  });
}

async function addFiles(files) {
  for (const f of files) {
    if (isMp3(f)) notice(t('mp3Warning', { file: f.name }));
    const audioId = await db.putAudio(f, f.name);
    draft.pads.push({
      id: db.newId(),
      label: baseName(f.name).slice(0, 30),
      color: PALETTE[draft.pads.length % PALETTE.length],
      kind: 'loop',
      mode: 'toggle',
      quantize: 'bar',
      volume: 0.9,
      audioId,
      fileName: f.name,
    });
  }
  dirty = true;
  renderPads();
}

async function replaceFile(file) {
  const pad = draft.pads[replaceIndex];
  if (!pad) return;
  if (isMp3(file)) notice(t('mp3Warning', { file: file.name }));
  pad.audioId = await db.putAudio(file, file.name);
  pad.fileName = file.name;
  dirty = true;
  renderPads();
}

function showError(key) {
  const el = $('#editor-error');
  el.textContent = t(key);
  el.hidden = false;
  window.scrollTo(0, 0);
}

async function save() {
  const name = $('#scheme-name').value.trim();
  const bpm = Number($('#scheme-bpm').value);
  const bpb = Number($('#scheme-bpb').value);
  if (!name) return showError('nameRequired');
  if (!(bpm >= 20 && bpm <= 300)) return showError('bpmInvalid');
  if (!(Number.isInteger(bpb) && bpb >= 1 && bpb <= 16)) return showError('bpbInvalid');
  draft.name = name;
  draft.bpm = bpm;
  draft.beatsPerBar = bpb;
  for (const p of draft.pads) if (!p.label.trim()) p.label = baseName(p.fileName);
  await db.saveScheme(draft);
  dirty = false;
  goHome();
}

// ---- wiring ------------------------------------------------------------------

for (const id of ['#scheme-name', '#scheme-bpm', '#scheme-bpb']) {
  $(id).addEventListener('input', () => { dirty = true; });
}
$('#add-sounds').addEventListener('click', () => $('#file-add').click());
$('#file-add').addEventListener('change', async (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  if (files.length) await addFiles(files);
});
$('#file-replace').addEventListener('change', async (e) => {
  const [file] = e.target.files;
  e.target.value = '';
  if (file) await replaceFile(file);
});
$('#editor-save').addEventListener('click', save);
$('#editor-cancel').addEventListener('click', () => {
  if (dirty && !confirm(t('unsaved'))) return;
  dirty = false;
  goHome();
});
