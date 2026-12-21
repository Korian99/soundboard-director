// IndexedDB storage for schemes and their audio files.
//
// schemes: { id, name, bpm, beatsPerBar, pads: [{ id, label, color, kind,
//            mode, quantize, volume, audioId, fileName }], createdAt, updatedAt }
// audio:   { id, name, type, blob }

const DB_NAME = 'soundboard-director';
const DB_VERSION = 1;
let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('schemes')) db.createObjectStore('schemes', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('audio')) db.createObjectStore('audio', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function done(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function result(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const newId = () =>
  (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export async function requestPersistence() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) {
      return await navigator.storage.persist();
    }
    return true;
  } catch { return false; }
}

export async function listSchemes() {
  const db = await open();
  const all = await result(db.transaction('schemes').objectStore('schemes').getAll());
  return all.sort((a, b) => a.name.localeCompare(b.name));
}

export async function getScheme(id) {
  const db = await open();
  return result(db.transaction('schemes').objectStore('schemes').get(id));
}

export async function saveScheme(scheme) {
  const db = await open();
  const now = Date.now();
  const record = { ...scheme, createdAt: scheme.createdAt ?? now, updatedAt: now };
  const tx = db.transaction('schemes', 'readwrite');
  tx.objectStore('schemes').put(record);
  await done(tx);
  await deleteOrphanAudio();
  return record;
}

export async function deleteScheme(id) {
  const db = await open();
  const tx = db.transaction('schemes', 'readwrite');
  tx.objectStore('schemes').delete(id);
  await done(tx);
  await deleteOrphanAudio();
}

export async function putAudio(blob, name) {
  const db = await open();
  const id = newId();
  const tx = db.transaction('audio', 'readwrite');
  tx.objectStore('audio').put({ id, name, type: blob.type, blob });
  await done(tx);
  return id;
}

export async function getAudio(id) {
  const db = await open();
  return result(db.transaction('audio').objectStore('audio').get(id));
}

/** Remove audio files no saved scheme refers to. */
async function deleteOrphanAudio() {
  const db = await open();
  const tx = db.transaction(['schemes', 'audio'], 'readwrite');
  const schemes = await result(tx.objectStore('schemes').getAll());
  const used = new Set(schemes.flatMap((s) => s.pads.map((p) => p.audioId)));
  const keys = await result(tx.objectStore('audio').getAllKeys());
  for (const k of keys) if (!used.has(k)) tx.objectStore('audio').delete(k);
  await done(tx);
}
