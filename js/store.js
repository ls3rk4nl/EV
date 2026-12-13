// Lokaler Speicher (IndexedDB) + Datenmodell-Helfer + Merge
export const COLLECTIONS = ['wohnungen', 'zaehler', 'ablesungen', 'kostenarten', 'parameter', 'rechnungen', 'zahlungen', 'belege', 'vertraege'];
const DB = 'nebenkosten', KV = 'kv', BLOBS = 'blobs';

const open = () => new Promise((res, rej) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => { r.result.createObjectStore(KV); r.result.createObjectStore(BLOBS); };
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
const tx = async (store, mode, fn) => {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(store, mode);
    const out = fn(t.objectStore(store));
    t.oncomplete = () => res(out.result);
    t.onerror = () => rej(t.error);
  });
};
export const kvGet = (k) => tx(KV, 'readonly', (s) => s.get(k));
export const kvSet = (k, v) => tx(KV, 'readwrite', (s) => s.put(v, k));
export const blobGet = (k) => tx(BLOBS, 'readonly', (s) => s.get(k));
export const blobSet = (k, v) => tx(BLOBS, 'readwrite', (s) => s.put(v, k));
export const blobDel = (k) => tx(BLOBS, 'readwrite', (s) => s.delete(k));

export const nowIso = () => new Date().toISOString();
export const newId = (p = 'x') => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function leereDaten() {
  const d = { version: 1, einstellungen: { abrechnungVon: '', abrechnungBis: '' } };
  for (const c of COLLECTIONS) d[c] = [];
  return d;
}

export function normalisiere(d) {
  const x = { ...leereDaten(), ...d };
  for (const c of COLLECTIONS) x[c] = x[c] || [];
  return x;
}

export async function ladeDaten() {
  return normalisiere((await kvGet('daten')) || leereDaten());
}
export async function speichereDaten(d, dirty = true) {
  await kvSet('daten', d);
  if (dirty) await kvSet('dirty', true);
}

export function upsert(daten, coll, rec) {
  rec.updatedAt = nowIso();
  const i = daten[coll].findIndex((r) => r.id === rec.id);
  if (i >= 0) daten[coll][i] = rec; else daten[coll].push(rec);
  return rec;
}
export function entferne(daten, coll, id) {
  const r = daten[coll].find((x) => x.id === id);
  if (r) { r.deleted = true; r.updatedAt = nowIso(); }
}

// Merge je Datensatz: jüngster updatedAt gewinnt; Löschungen als Grabstein (deleted).
export function merge(lokal, remote) {
  const out = normalisiere({ ...remote, ...lokal });
  const konflikte = [];
  for (const c of COLLECTIONS) {
    const map = new Map((remote[c] || []).map((r) => [r.id, r]));
    const res = new Map();
    for (const l of lokal[c] || []) {
      const r = map.get(l.id);
      if (r && r.updatedAt > l.updatedAt) { res.set(l.id, r); if (JSON.stringify({ ...l, updatedAt: 0 }) !== JSON.stringify({ ...r, updatedAt: 0 })) konflikte.push({ coll: c, id: l.id, lokal: l, remote: r }); }
      else res.set(l.id, l);
      map.delete(l.id);
    }
    for (const [id, r] of map) res.set(id, r);
    out[c] = [...res.values()];
  }
  const el = (lokal.einstellungen || {}), er = (remote.einstellungen || {});
  out.einstellungen = (er.updatedAt || '') > (el.updatedAt || '') ? er : el;
  return { daten: out, konflikte };
}

export const einst = {
  get: (k, def = '') => localStorage.getItem('nk_' + k) ?? def,
  set: (k, v) => (v === '' || v == null ? localStorage.removeItem('nk_' + k) : localStorage.setItem('nk_' + k, v)),
};

export async function komprimiereBild(file, maxSeite = 1600, qualitaet = 0.7) {
  const bmp = await createImageBitmap(file);
  const f = Math.min(1, maxSeite / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * f); c.height = Math.round(bmp.height * f);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res) => c.toBlob(res, 'image/jpeg', qualitaet));
}
