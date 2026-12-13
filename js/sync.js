// Synchronisation mit OneDrive über Microsoft Graph (eine JSON-Datei + Beleg-Dateien)
import { einst, kvGet, kvSet, ladeDaten, speichereDaten, merge, blobGet, normalisiere } from './store.js';

const G = 'https://graph.microsoft.com/v1.0';
export const DATEI = 'nebenkosten.json';

export const sharesId = (link) => 'u!' + btoa(unescape(encodeURIComponent(link))).replace(/=+$/, '').replace(/\//g, '_').replace(/\+/g, '-');

async function graph(getToken, path, opts = {}) {
  const r = await fetch(path.startsWith('http') ? path : G + path, { ...opts, headers: { Authorization: 'Bearer ' + (await getToken()), ...(opts.headers || {}) } });
  return r;
}

// Freigabelink einmalig einlösen → driveId + itemId des Ordners speichern
export async function ordnerAusLink(getToken, link, fetcher = graph) {
  const r = await fetcher(getToken, `/shares/${sharesId(link.trim())}/driveItem?$select=id,name,folder,parentReference,remoteItem`);
  if (!r.ok) throw new Error(`Link konnte nicht eingelöst werden (${r.status}). Ist der Ordner für dieses Konto freigegeben?`);
  const it = await r.json();
  const ri = it.remoteItem || it;
  const driveId = ri.parentReference?.driveId || it.parentReference?.driveId;
  let itemId = ri.id || it.id;
  let name = it.name;
  let dateiId = null;
  if (!ri.folder && it.folder === undefined) {
    const pid = ri.parentReference?.id || it.parentReference?.id;
    if (!pid) throw new Error('Der Link zeigt auf eine Datei, der Ordner ist nicht ermittelbar. Bitte den Ordner-Link verwenden.');
    dateiId = ri.id || it.id;
    itemId = pid;
    name = 'Ordner von ' + it.name;
  }
  if (!driveId || !itemId) throw new Error('Ordner-Informationen unvollständig.');
  const o = { driveId, itemId, name, dateiId };
  einst.set('ordner', JSON.stringify(o));
  return o;
}

export const ordner = () => { try { return JSON.parse(einst.get('ordner')); } catch { return null; } };

export async function sharedWithMe(getToken) {
  const r = await graph(getToken, '/me/drive/sharedWithMe?$select=id,name,remoteItem,folder');
  if (!r.ok) throw new Error('Freigaben nicht lesbar (' + r.status + ')');
  return (await r.json()).value.filter((v) => v.remoteItem?.folder || v.folder).map((v) => ({ name: v.name, driveId: v.remoteItem.parentReference.driveId, itemId: v.remoteItem.id }));
}

const base = (o) => `/drives/${o.driveId}/items/${o.itemId}`;
const dateiPfad = (o) => (o.dateiId ? `/drives/${o.driveId}/items/${o.dateiId}` : `${base(o)}:/${DATEI}:`);

export async function ladeRemote(getToken, o) {
  const m = await graph(getToken, o.dateiId ? dateiPfad(o) : `${base(o)}:/${DATEI}`);
  if (m.status === 404) return { daten: null, etag: null };
  if (!m.ok) throw new Error('Lesefehler ' + m.status);
  const meta = await m.json();
  const c = await graph(getToken, `${dateiPfad(o)}/content`);
  if (!c.ok) throw new Error('Lesefehler ' + c.status);
  return { daten: await c.json(), etag: meta.eTag };
}

export async function schreibeRemote(getToken, o, daten, etag) {
  const headers = { 'Content-Type': 'application/json' };
  if (etag) headers['If-Match'] = etag;
  const r = await graph(getToken, `${dateiPfad(o)}/content`, { method: 'PUT', headers, body: JSON.stringify(daten) });
  if (r.status === 412) return { konflikt: true };
  if (!r.ok) throw new Error('Schreibfehler ' + r.status);
  return { etag: (await r.json()).eTag };
}

export async function ladeBeleg(getToken, o, name) {
  const r = await graph(getToken, `${base(o)}:/belege/${name}:/content`);
  return r.ok ? r.blob() : null;
}
export async function sendeBeleg(getToken, o, name, blob) {
  const r = await graph(getToken, `${base(o)}:/belege/${name}:/content`, { method: 'PUT', headers: { 'Content-Type': blob.type || 'application/octet-stream' }, body: blob });
  if (!r.ok) throw new Error('Beleg-Upload fehlgeschlagen ' + r.status);
}

// Vollständiger Sync: Remote laden → mergen → mit If-Match schreiben (bei 412 erneut) → Belege hochladen
export async function synchronisiere(getToken, { api = { ladeRemote, schreibeRemote, sendeBeleg } } = {}) {
  const o = ordner();
  if (!o) throw new Error('Kein OneDrive-Ordner konfiguriert (Einstellungen).');
  let lokal = await ladeDaten();
  let konflikte = [];
  for (let versuch = 0; versuch < 3; versuch++) {
    const { daten: remote, etag } = await api.ladeRemote(getToken, o);
    if (remote) {
      const ersetze = await kvGet('ersetzeRemote'), dirty = await kvGet('dirty'), hatSync = await kvGet('letzterSync');
      if (ersetze) { /* bewusster Import: lokale Daten ersetzen OneDrive */ }
      else if (!dirty || !hatSync) {
        if (dirty) await kvSet('lokalSicherung', lokal);
        lokal = normalisiere(remote);
      } else { const m = merge(lokal, remote); lokal = m.daten; konflikte = konflikte.concat(m.konflikte); }
    }
    const gleich = remote && JSON.stringify(normalisiere(remote)) === JSON.stringify(lokal);
    if (!gleich) { const w = await api.schreibeRemote(getToken, o, lokal, etag); if (w.konflikt) continue; }
    await speichereDaten(lokal, false);
    await kvSet('dirty', false);
    await kvSet('ersetzeRemote', false);
    await kvSet('letzterSync', new Date().toISOString());
    const offen = [];
    for (const b of lokal.belege.filter((x) => !x.deleted && !x.hochgeladen)) {
      const blob = await blobGet(b.id);
      if (!blob) continue;
      try { await api.sendeBeleg(getToken, o, b.datei, blob); b.hochgeladen = true; offen.push(b); } catch (e) { /* später erneut */ }
    }
    if (offen.length) { for (const b of offen) b.updatedAt = new Date().toISOString(); await speichereDaten(lokal, true); }
    return { daten: lokal, konflikte, belegeHochgeladen: offen.length };
  }
  throw new Error('Sync-Konflikt, bitte erneut versuchen.');
}
export { kvGet };
