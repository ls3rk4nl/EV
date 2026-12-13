import { berechne, csv, round2, live, standAm, d } from './calc.js';
import { ladeDaten, speichereDaten, upsert, entferne, newId, nowIso, einst, kvGet, kvSet, blobGet, blobSet, komprimiereBild, normalisiere, leereDaten } from './store.js';
import * as auth from './auth.js';
import * as sync from './sync.js';
import { textAusDatei } from './ocr.js';
import { erinnerungen, ics } from './erinnerungen.js';
import { parseZaehlerFoto, parseRechnung } from './parse.js';
import { mietvertragHtml } from './mietvertrag.js';

const $ = (s) => document.querySelector(s);
const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const eur = (x) => (x == null ? '–' : x.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' }));
const zahl = (x, n = 2) => (x == null ? '–' : Number(x).toLocaleString('de-DE', { maximumFractionDigits: n }));
const heute = () => new Date().toISOString().slice(0, 10);
const dd = (s) => (s ? s.split('-').reverse().join('.') : '');
const TYPEN = { strom: 'Strom', kaltwasser: 'Kaltwasser', warmwasser: 'Warmwasser', waerme: 'Wärme' };
const SCHLUESSEL = [['personen', 'Personen (Personentage)'], ['flaeche', 'Wohnfläche'], ['gleich', 'Gleichmäßig']];

let S = { daten: null, view: 'start', sync: { text: 'Lokal', fehler: null }, foto: null, abr: null };

// ---------- Grundfunktionen ----------
const speichern = async () => { await speichereDaten(S.daten, true); render(); };
const wohnung = (id) => live(S.daten.wohnungen).find((w) => w.id === id);
const zaehlerName = (z) => `${wohnung(z.wohnungId)?.name || '?'} · ${TYPEN[z.typ] || z.typ}${z.nr ? ' ' + z.nr : ''}`;
const letzte = (zid) => live(S.daten.ablesungen).filter((a) => a.zaehlerId === zid).sort((a, b) => b.datum.localeCompare(a.datum))[0];
function zeitraum() {
  const e = S.daten.einstellungen || {};
  if (S.abr) return S.abr;
  const j = new Date().getFullYear();
  return (S.abr = { von: e.abrechnungVon || `${j - 1}-02-01`, bis: e.abrechnungBis || `${j}-01-31` });
}
function melde(text, art = 'ok') { const s = $('#status'); s.hidden = false; s.className = art === 'fehler' ? 'fehler' : ''; s.textContent = text; clearTimeout(melde.t); melde.t = setTimeout(() => (s.hidden = true), 6000); }

// ---------- Modal / Formulare ----------
function modal(html) { const m = $('#modal'); m.innerHTML = `<div class="blatt">${html}</div>`; m.hidden = false; }
function schliesse() { $('#modal').hidden = true; $('#modal').innerHTML = ''; S.foto = null; }
function feld(f, v) {
  const val = v ?? f.def ?? '';
  const id = `f_${f.k}`;
  if (f.t === 'select') return `<label>${h(f.l)}<select name="${f.k}" id="${id}">${f.opt.map(([o, l]) => `<option value="${h(o)}" ${String(val) === String(o) ? 'selected' : ''}>${h(l)}</option>`).join('')}</select></label>`;
  if (f.t === 'check') return `<label><input type="checkbox" name="${f.k}" ${val ? 'checked' : ''}> ${h(f.l)}</label>`;
  if (f.t === 'area') return `<label>${h(f.l)}<textarea name="${f.k}" rows="3">${h(val)}</textarea></label>`;
  if (f.t === 'positionen') return `<label>${h(f.l)}</label><div id="posListe">${(val || []).map(posHtml).join('')}</div><button type="button" class="sek voll" data-a="posAdd">+ Position</button>`;
  const typ = f.t === 'zahl' ? 'text" inputmode="decimal' : f.t || 'text';
  return `<label>${h(f.l)}<input type="${typ}" name="${f.k}" id="${id}" value="${h(val)}" ${f.req ? 'required' : ''}></label>`;
}
const posHtml = (p = {}) => `<div class="pos"><div class="g">
  <select name="p_typ"><option value="verbrauch" ${p.typ !== 'grund' ? 'selected' : ''}>Verbrauch (€/Einheit)</option><option value="grund" ${p.typ === 'grund' ? 'selected' : ''}>Grundgebühr/Fix</option></select>
  <input name="p_bez" placeholder="Bezeichnung" value="${h(p.bez)}">
  <input name="p_menge" inputmode="decimal" placeholder="Menge (m³/kWh)" value="${h(p.menge)}">
  <input name="p_einzelpreis" inputmode="decimal" placeholder="Einzelpreis € je Einheit" value="${h(p.einzelpreis)}">
  <input name="p_betrag" inputmode="decimal" placeholder="Betrag € (optional)" value="${h(p.betrag)}">
  <button type="button" class="gefahr" data-a="posDel">Entfernen</button></div></div>`;
const num = (s) => (s === '' || s == null ? null : Number(String(s).replace(',', '.')));

function formular({ titel, felder, werte = {}, speichern: onSave, loeschen, extra = '' }) {
  modal(`<h2>${h(titel)}</h2>${extra}<form id="form">${felder.map((f) => feld(f, werte[f.k])).join('')}
    <div class="btnzeile" style="margin-top:14px"><button type="submit">Speichern</button><button type="button" class="sek" data-a="close">Abbrechen</button></div>
    ${loeschen ? '<button type="button" class="gefahr voll" data-a="formDel">Löschen</button>' : ''}</form>`);
  $('#form').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target), o = {};
    for (const f of felder) {
      if (f.t === 'check') o[f.k] = fd.has(f.k);
      else if (f.t === 'zahl') o[f.k] = num(fd.get(f.k));
      else if (f.t === 'positionen') o[f.k] = [...document.querySelectorAll('#posListe .pos')].map((p) => {
        const g = (n) => p.querySelector(`[name=${n}]`).value;
        return { typ: g('p_typ'), bez: g('p_bez'), menge: num(g('p_menge')), einzelpreis: num(g('p_einzelpreis')), betrag: num(g('p_betrag')) };
      }).filter((p) => p.bez || p.menge != null || p.einzelpreis != null || p.betrag != null);
      else o[f.k] = fd.get(f.k);
    }
    await onSave(o);
    schliesse();
    await speichern_();
  };
  formular.del = loeschen;
}
const speichern_ = speichern;

// ---------- Beleg / Foto ----------
async function belegSpeichern(blob, art, refId) {
  const id = newId('b');
  const ext = blob.type === 'application/pdf' ? 'pdf' : 'jpg';
  await blobSet(id, blob);
  upsert(S.daten, 'belege', { id, datei: `${id}.${ext}`, art, refId, mime: blob.type, erstellt: nowIso(), hochgeladen: false });
  return id;
}
async function belegAnzeigen(id) {
  let blob = await blobGet(id);
  const b = S.daten.belege.find((x) => x.id === id);
  if (!blob && b && auth.angemeldet()) blob = await sync.ladeBeleg(auth.token, sync.ordner(), b.datei);
  if (!blob) return melde('Beleg nicht verfügbar (offline?).', 'fehler');
  window.open(URL.createObjectURL(blob), '_blank');
}
function dateiWaehlen(input) {
  return new Promise((res) => { const el = $(input); el.value = ''; el.onchange = () => res(el.files[0] || null); el.click(); });
}

// ---------- Erinnerungen ----------
const erinnerungsListe = () => erinnerungen(S.daten, heute());
const zNamen = (zids) => zids.map((id) => { const z = live(S.daten.zaehler).find((x) => x.id === id); return z ? zaehlerName(z) : id; }).join(', ');
function erinnerungenHtml(alle) {
  const l = erinnerungsListe().filter((x) => alle || x.status !== 'spaeter');
  if (!l.length) return '<p class="klein">Keine anstehenden Termine.</p>';
  const badge = { ueberfaellig: '<span class="badge vl">überfällig</span>', bald: '<span class="badge">bald</span>', spaeter: '' };
  return l.map((x) => `<div class="zeile"><span>${badge[x.status]} <b>${dd(x.datum)}</b> · ${x.art === 'frist' ? 'Frist' : 'Zähler ablesen'}<br><span class="klein">${h(x.grund)}${x.art === 'frist' ? '' : '<br>' + h(zNamen(x.zids))}</span></span><span class="rechts klein">${x.tage < 0 ? `vor ${-x.tage} T.` : x.tage === 0 ? 'heute' : `in ${x.tage} T.`}</span></div>`).join('');
}
async function benachrichtige() {
  const l = erinnerungsListe().filter((x) => x.art === 'ablesen' && (x.status === 'bald' || x.status === 'ueberfaellig'));
  try { if (navigator.setAppBadge) l.length ? navigator.setAppBadge(l.length) : navigator.clearAppBadge(); } catch {}
  if (!l.length || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  const gemeldet = JSON.parse((await kvGet('erinnert')) || '{}');
  const reg = await navigator.serviceWorker?.ready.catch(() => null);
  for (const x of l) {
    const key = x.datum + x.grund;
    if (gemeldet[key] === heute()) continue;
    gemeldet[key] = heute();
    const titel = `Zähler ablesen: ${zNamen(x.zids)}`;
    const o = { body: `${dd(x.datum)} – ${x.grund}`, tag: key, icon: 'icons/icon-192.png' };
    try { reg ? await reg.showNotification(titel, o) : new Notification(titel, o); } catch {}
  }
  await kvSet('erinnert', JSON.stringify(gemeldet));
}

// ---------- Views ----------
const views = {
  start() {
    const r = berechne(S.daten, zeitraum());
    const kein = !live(S.daten.wohnungen).length;
    return `${!auth.angemeldet() ? `<div class="warn">Lokalmodus: Daten liegen nur auf diesem Gerät. Unter Mehr → Einstellungen mit OneDrive verbinden.</div>` : ''}
    ${kein ? `<div class="karte"><h2>Willkommen</h2><p>Noch keine Daten. Datei <b>nebenkosten.json</b> importieren oder von OneDrive laden.</p><button class="voll" data-a="import">nebenkosten.json importieren</button><button class="sek voll" data-a="einstellungen">Mit OneDrive verbinden</button><button class="sek voll" data-a="startdaten">Startdaten laden (falls vorhanden)</button></div>` : ''}
    <div class="karte"><h2>Schnellzugriff</h2><div class="btnzeile"><button data-a="nav" data-v="ablesen">📷 Zähler ablesen</button><button data-a="rechnungNeu">🧾 Rechnung hinzufügen</button></div></div>
    <div class="karte"><h2>Ablesen &amp; Termine</h2>${erinnerungenHtml(false)}<button class="sek voll" data-a="termine">Alle Termine / Erinnerungen</button></div>
    <div class="karte"><h2>Abrechnung ${dd(zeitraum().von)} – ${dd(zeitraum().bis)}</h2>
      ${Object.values(r.wohnungen).filter((w) => w.abrechnen).map((w) => `<div class="zeile"><span>${h(w.name)}</span><span class="rechts"><b>${eur(w.summe)}</b><br><span class="klein">Saldo ${eur(w.saldo)}</span></span></div>`).join('') || '<p class="klein">–</p>'}
      <div class="zeile"><span>Zahlung an Bruder (OG+DG)</span><b>${eur(r.bruder.summeOgDg)}</b></div>
      <button class="sek voll" data-a="nav" data-v="abrechnung">Details</button></div>
    ${r.warnungen.length ? `<div class="karte"><h3>Hinweise (${r.warnungen.length})</h3>${r.warnungen.map((w) => `<div class="warn">${h(w)}</div>`).join('')}</div>` : ''}
    <p class="klein">Sync: ${h(S.sync.text)}</p>`;
  },
  ablesen() {
    const ws = live(S.daten.wohnungen);
    return `<div class="btnzeile"><button data-a="zaehlerFoto">📷 Foto: Zähler erfassen</button><button class="sek" data-a="zaehlerNeu">+ Zähler manuell</button></div><p class="klein">Tippe auf einen Zähler für eine neue Ablesung (mit Foto oder manuell).</p>
    ${ws.map((w) => `<div class="karte"><h3>${h(w.name)}</h3>${live(S.daten.zaehler).filter((z) => z.wohnungId === w.id).map((z) => { const l = letzte(z.id); return `<div class="zeile" data-a="ablesung" data-id="${z.id}"><span>${TYPEN[z.typ]}<br><span class="klein">Nr. ${h(z.nr) || '–'}</span></span><span class="rechts">${l ? `<b>${zahl(l.stand, 3)} ${h(z.einheit)}</b><br><span class="klein">${dd(l.datum)}</span>` : '<span class="klein">keine Ablesung</span>'}</span></div>`; }).join('') || '<p class="klein">Keine Zähler</p>'}</div>`).join('')}`;
  },
  rechnungen() {
    const rs = live(S.daten.rechnungen).sort((a, b) => b.von.localeCompare(a.von));
    return `<div class="btnzeile"><button data-a="rechnungNeu">🧾 Rechnung hochladen/erfassen</button></div>
    ${rs.map((r) => { const k = S.daten.kostenarten.find((x) => x.id === r.kostenartId); const g = (rechnungGesamt(r)); return `<div class="karte" data-a="rechnungEdit" data-id="${r.id}"><div class="zeile"><span><b>${h(k?.name || r.kostenartId)}</b> ${r.vorlaeufig ? '<span class="badge vl">vorläufig</span>' : ''}<br><span class="klein">${dd(r.von)} – ${dd(r.bis)} ${h(r.bez || '')}</span></span><span class="rechts">${g == null ? '<span class="klein">nur Preise</span>' : eur(g)}</span></div></div>`; }).join('') || '<p class="klein">Noch keine Rechnungen.</p>'}`;
  },
  abrechnung() {
    const z = zeitraum();
    const r = berechne(S.daten, z);
    const wo = Object.values(r.wohnungen);
    const posTab = (w) => `<table><tr><th>Kostenart</th><th class="r">Betrag</th></tr>${w.positionen.map((p) => `<tr><td>${h(p.name)}<br><span class="klein">${p.teile.map((t) => h(t.bez)).join('<br>')}</span></td><td class="r">${eur(p.betrag)}</td></tr>`).join('')}<tr class="summe"><td>Summe</td><td class="r">${eur(w.summe)}</td></tr><tr><td>Vorauszahlungen</td><td class="r">${eur(w.zahlungen)}</td></tr><tr class="summe"><td>${w.saldo >= 0 ? 'Nachzahlung' : 'Guthaben'}</td><td class="r">${eur(Math.abs(w.saldo))}</td></tr></table>`;
    return `<div class="karte noprint"><h3>Abrechnungszeitraum</h3><div class="btnzeile"><label style="flex:1">von<input type="date" id="abrVon" value="${z.von}"></label><label style="flex:1">bis<input type="date" id="abrBis" value="${z.bis}"></label></div>
      <div class="btnzeile" style="margin-top:10px"><button data-a="druck">🖨 Drucken / PDF</button><button class="sek" data-a="csv">CSV</button></div></div>
    ${r.warnungen.length ? `<div class="karte noprint"><h3>Hinweise</h3>${r.warnungen.map((w) => `<div class="warn">${h(w)}</div>`).join('')}</div>` : ''}
    <div class="karte seite"><h2>Zahlung an Bruder · ${dd(z.von)} – ${dd(z.bis)}</h2>
      <table><tr><th>Kostenart</th><th class="r">Gesamt Haus</th><th class="r">OG+DG</th><th class="r">Rest EG+UG</th></tr>
      ${r.bruder.zeilen.map((x) => `<tr><td>${h(x.name)} ${x.vorlaeufig ? '*' : ''}</td><td class="r">${eur(x.gesamt)}</td><td class="r">${eur(x.ogdg)}</td><td class="r">${eur(x.rest)}</td></tr>`).join('')}
      <tr class="summe"><td>Summe</td><td class="r">${eur(r.bruder.summeGesamt)}</td><td class="r">${eur(r.bruder.summeOgDg)}</td><td class="r">${eur(r.bruder.summeRest)}</td></tr></table>
      <p class="klein">OG+DG überweist der Vermieter an den Bruder; der Rest ist der Betrag für EG + die zwei UG-Wohnungen. * enthält vorläufige Werte. „–“ = Gesamtrechnung nicht vollständig erfasst.</p></div>
    ${wo.filter((w) => w.abrechnen).map((w) => `<div class="karte seite"><h2>Abrechnung ${h(w.name)}</h2><p class="klein">${dd(z.von)} – ${dd(z.bis)} · ${zahl(w.personentage / r.zeitraum.tage, 2)} Personen im Mittel</p>${posTab(w)}</div>`).join('')}
    <details class="karte noprint"><summary>EG/UG-Detailverteilung (optional)</summary>${wo.filter((w) => !w.abrechnen).map((w) => `<h3>${h(w.name)}</h3>${posTab(w)}`).join('')}</details>`;
  },
  mehr() {
    const ws = live(S.daten.wohnungen);
    return `<div class="karte"><h3>Mietvertrag</h3><button class="voll" data-a="mietvertrag">Mietvertrag erstellen</button></div><div class="karte"><h3>Wohnungen</h3>${ws.map((w) => `<div class="zeile" data-a="wohnungEdit" data-id="${w.id}"><span>${h(w.name)}<br><span class="klein">${personenText(w)}${w.flaeche ? ' · ' + w.flaeche + ' m²' : ''}</span></span><span>›</span></div>`).join('')}<button class="sek voll" data-a="wohnungEdit" data-id="">+ Wohnung</button></div>
    <div class="karte"><h3>Zähler</h3>${live(S.daten.zaehler).map((z) => `<div class="zeile" data-a="zaehlerEdit" data-id="${z.id}"><span>${h(zaehlerName(z))}</span><span>›</span></div>`).join('')}<button class="sek voll" data-a="zaehlerNeu">+ Zähler</button></div>
    <div class="karte"><h3>Kostenarten &amp; Verteilung</h3>${live(S.daten.kostenarten).map((k) => `<div class="zeile" data-a="kostenartEdit" data-id="${k.id}"><span>${h(k.name)}</span><span>›</span></div>`).join('')}<button class="sek voll" data-a="kostenartEdit" data-id="">+ Kostenart</button></div>
    <div class="karte"><h3>Parameter (Warmwasser-Berechnung)</h3>${live(S.daten.parameter).map((p) => `<div class="zeile" data-a="paramEdit" data-id="${p.id}"><span>${h(p.schluessel)} = ${h(p.wert)}<br><span class="klein">${h(p.quelle || '')}${p.vorlaeufig ? ' · vorläufig' : ''}</span></span><span>›</span></div>`).join('')}<button class="sek voll" data-a="paramEdit" data-id="">+ Parameter</button></div>
    <div class="karte"><h3>Vorauszahlungen</h3>${live(S.daten.zahlungen).map((p) => `<div class="zeile" data-a="zahlungEdit" data-id="${p.id}"><span>${h(wohnung(p.wohnungId)?.name)} · ${h(p.bez || '')}<br><span class="klein">${dd(p.von)} – ${dd(p.bis)}</span></span><b>${eur(p.betrag)}</b></div>`).join('')}<button class="sek voll" data-a="zahlungEdit" data-id="">+ Zahlung</button></div>
    <div class="karte"><h3>Termine &amp; Preisänderungen</h3>${live(S.daten.vertraege).filter((v) => v.art === 'preisaenderung').map((v) => `<div class="zeile" data-a="preisEdit" data-id="${v.id}"><span>${h(v.bez)}<br><span class="klein">ab ${dd(v.von)}</span></span><span>›</span></div>`).join('')}<button class="sek voll" data-a="preisEdit" data-id="">+ Preis-/Steueränderung</button><button class="sek voll" data-a="termine">Erinnerungen &amp; Kalender</button></div>
    <div class="karte"><h3>Einstellungen &amp; Daten</h3><div class="btnzeile"><button data-a="einstellungen">OneDrive / Konto</button><button class="sek" data-a="export">Export (JSON)</button><button class="sek" data-a="import">Import (JSON)</button></div><p class="klein">Version 1 · Sync: ${h(S.sync.text)}</p></div>`;
  },
};
const personenText = (w) => { const b = (w.bewohner || []).filter((x) => !x.bis || x.bis >= heute()); const p = b.reduce((s, x) => s + Number(x.personen || 0), 0); return p ? `${p} Person${p > 1 ? 'en' : ''}` : 'Leerstand (0 Personen)'; };
const rechnungGesamt = (r) => { if (r.betrag != null && r.betrag !== '') return Number(r.betrag); const p = r.positionen || []; if (!p.length) return null; let s = 0; for (const x of p) { const b = x.betrag ?? (x.menge != null && x.einzelpreis != null ? x.menge * x.einzelpreis : null); if (b == null) return null; s += Number(b); } return s; };

function render() {
  if (!S.daten) return;
  $('#main').innerHTML = views[S.view]();
  const names = { start: 'EV', ablesen: 'Ablesen', rechnungen: 'Rechnungen', abrechnung: 'Abrechnung', mehr: 'Mehr' };
  $('#titel').textContent = names[S.view];
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('aktiv', b.dataset.v === S.view));
  const av = $('#abrVon'), ab = $('#abrBis');
  if (av) av.onchange = ab.onchange = () => { S.abr = { von: av.value, bis: ab.value }; S.daten.einstellungen = { ...S.daten.einstellungen, abrechnungVon: av.value, abrechnungBis: ab.value, updatedAt: nowIso() }; speichereDaten(S.daten); render(); };
}

// ---------- Editoren ----------
const wohnOpt = () => live(S.daten.wohnungen).map((w) => [w.id, w.name]);
const editEntity = (coll, id, def) => live(S.daten[coll]).find((x) => x.id === id) || { id: newId(coll[0]), ...def };

function wohnungEdit(id) {
  const w = editEntity('wohnungen', id, { name: '', bewohner: [], abrechnen: false });
  formular({
    titel: w.name || 'Neue Wohnung', werte: { ...w, bewohnerText: (w.bewohner || []).map((b) => `${b.von || ''};${b.bis || ''};${b.personen};${b.name || ''}`).join('\n') },
    felder: [{ k: 'name', l: 'Name', req: true }, { k: 'flaeche', l: 'Wohnfläche m²', t: 'zahl' }, { k: 'zimmer', l: 'Zimmer', t: 'zahl' }, { k: 'abrechnen', l: 'Wird vom Vermieter abgerechnet (OG, DG)', t: 'check' },
      { k: 'bewohnerText', l: 'Personen je Zeitraum – Zeile: von;bis;Personenanzahl;Name (Datum JJJJ-MM-TT, bis leer = laufend; keine Zeile = Leerstand)', t: 'area' }],
    speichern: async (o) => {
      w.name = o.name; w.flaeche = o.flaeche; w.zimmer = o.zimmer; w.abrechnen = o.abrechnen;
      w.bewohner = o.bewohnerText.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [von, bis, p, name] = l.split(';'); return { von: von || null, bis: bis || null, personen: Number(p || 0), name: name || '' }; });
      upsert(S.daten, 'wohnungen', w);
    },
    loeschen: id ? () => entferne(S.daten, 'wohnungen', w.id) : null,
  });
  formular.delId = w.id; formular.delColl = 'wohnungen';
}
function zaehlerEdit(id, vorbelegt = {}) {
  const z = editEntity('zaehler', id, { typ: 'strom', einheit: 'kWh', abzugVon: [] });
  const andere = live(S.daten.zaehler).filter((x) => x.id !== z.id).map((x) => [x.id, zaehlerName(x)]);
  const neu = !id;
  formular({
    titel: neu ? 'Zähler erfassen' : zaehlerName(z), werte: { ...z, ...vorbelegt, abzug: (z.abzugVon || [])[0] || '', startDatum: heute() },
    felder: [{ k: 'wohnungId', l: 'Wohnung', t: 'select', opt: wohnOpt() }, { k: 'typ', l: 'Zählertyp', t: 'select', opt: Object.entries(TYPEN) }, { k: 'nr', l: 'Zählernummer' }, { k: 'einheit', l: 'Einheit (kWh, m³ …)' },
      { k: 'abzug', l: 'Unterzähler abziehen (z. B. DG-Strom vom OG-Zähler)', t: 'select', opt: [['', '– keiner –'], ...andere] }, { k: 'notiz', l: 'Notiz', t: 'area' },
      ...(neu ? [{ k: 'startStand', l: 'Aktueller Zählerstand (optional)', t: 'zahl' }, { k: 'startDatum', l: 'Datum des Stands', t: 'date' }] : [])],
    speichern: async (o) => {
      Object.assign(z, { wohnungId: o.wohnungId, typ: o.typ, nr: o.nr, einheit: o.einheit, notiz: o.notiz, abzugVon: o.abzug ? [o.abzug] : [] });
      upsert(S.daten, 'zaehler', z);
      if (neu && o.startStand != null) { const a = upsert(S.daten, 'ablesungen', { id: newId('a'), zaehlerId: z.id, datum: o.startDatum, stand: o.startStand, quelle: S.foto ? 'foto' : 'manuell' }); if (S.foto?.blob) a.belegId = await belegSpeichern(S.foto.blob, 'ablesung', a.id); }
    },
    loeschen: id ? () => entferne(S.daten, 'zaehler', z.id) : null,
  });
  formular.delId = z.id; formular.delColl = 'zaehler';
}
async function zaehlerFoto() {
  const f = await dateiWaehlen('#fotoInput'); if (!f) return;
  melde('Foto wird ausgelesen …');
  const blob = await komprimiereBild(f);
  S.foto = { blob };
  let vorbelegt = {};
  try {
    const text = await textAusDatei(blob, (s, p) => melde(`${s} ${Math.round(p * 100)} %`));
    const p = parseZaehlerFoto(text, live(S.daten.zaehler), (z) => letzte(z.id)?.stand ?? null);
    vorbelegt = { nr: p.nr || '', typ: p.typ || 'strom', einheit: p.einheit || '', startStand: p.stand };
    if (p.zaehlerId) { S.foto = { blob }; return ablesungForm(p.zaehlerId, p); }
    zaehlerEdit('', vorbelegt);
    $('#form').insertAdjacentHTML('beforebegin', `<div class="warn">Automatisch erkannt – bitte prüfen. ${p.hinweise.map(h).join(' ')} Kandidaten: ${p.kandidaten.slice(0, 5).join(', ') || '–'}</div>`);
    return;
  } catch (e) { melde('Auslesen fehlgeschlagen – bitte manuell eingeben. ' + e.message, 'fehler'); }
  zaehlerEdit('', vorbelegt);
}
function ablesungForm(zid, ocr) {
  const z = live(S.daten.zaehler).find((x) => x.id === zid);
  const l = letzte(zid);
  formular({
    titel: 'Ablesung · ' + zaehlerName(z), werte: { datum: heute(), stand: ocr?.stand ?? '' },
    extra: `${l ? `<p class="klein">Letzter Stand: <b>${zahl(l.stand, 3)} ${h(z.einheit)}</b> am ${dd(l.datum)}</p>` : ''}${ocr ? `<div class="ok">Aus Foto erkannt – bitte prüfen. ${ocr.hinweise.map(h).join(' ')}</div>` : `<button class="sek voll" data-a="ablesungFoto" data-id="${zid}">📷 Mit Foto ausfüllen</button>`}`,
    felder: [{ k: 'datum', l: 'Datum', t: 'date', req: true }, { k: 'stand', l: `Zählerstand (${z.einheit})`, t: 'zahl', req: true }],
    speichern: async (o) => {
      if (o.stand == null) return;
      if (l && o.stand < l.stand && !confirm(`Der Stand ${o.stand} liegt unter dem letzten Stand ${l.stand}. Trotzdem speichern (z. B. Zählerwechsel)?`)) return;
      const a = upsert(S.daten, 'ablesungen', { id: newId('a'), zaehlerId: zid, datum: o.datum, stand: o.stand, quelle: S.foto ? 'foto' : 'manuell' });
      if (S.foto?.blob) a.belegId = await belegSpeichern(S.foto.blob, 'ablesung', a.id);
    },
  });
  setTimeout(() => $('#f_stand')?.focus(), 50);
}
async function ablesungFoto(zid) {
  const f = await dateiWaehlen('#fotoInput'); if (!f) return;
  melde('Foto wird ausgelesen …');
  const blob = await komprimiereBild(f); S.foto = { blob };
  let p = null;
  try { p = parseZaehlerFoto(await textAusDatei(blob, (s, pr) => melde(`${s} ${Math.round(pr * 100)} %`)), [live(S.daten.zaehler).find((z) => z.id === zid)], (z) => letzte(z.id)?.stand ?? null); } catch (e) { melde('Auslesen fehlgeschlagen – manuell eingeben.', 'fehler'); }
  ablesungForm(zid, p || { hinweise: ['Foto wird als Beleg gespeichert.'], stand: '' });
}

function kostenartEdit(id) {
  const k = editEntity('kostenarten', id, { quelle: 'schluessel', zaehlerTypen: [], grundSchluessel: 'personen', hausrechnung: true });
  formular({
    titel: k.name || 'Neue Kostenart', werte: { ...k, zt: (k.zaehlerTypen || []).join(',') },
    felder: [{ k: 'name', l: 'Name', req: true }, { k: 'quelle', l: 'Verbrauchsquelle', t: 'select', opt: [['schluessel', 'Keine Zähler – Verteilung nur nach Schlüssel'], ['zaehler', 'Nach Zählern (m³/kWh)'], ['warmwasserEnergie', 'Warmwasser-Energie aus Warmwasserzähler (Gas)']] },
      { k: 'zt', l: 'Zählertypen (kommagetrennt: strom, kaltwasser, warmwasser, waerme)' }, { k: 'einheit', l: 'Einheit' },
      { k: 'grundSchluessel', l: 'Schlüssel für Grundgebühr/Fixanteile', t: 'select', opt: SCHLUESSEL }, { k: 'restSchluessel', l: 'Schlüssel für Rest (nicht gezählte Wohnungen)', t: 'select', opt: SCHLUESSEL },
      { k: 'hausrechnung', l: 'Rechnung betrifft das ganze Haus (Zahlung an Bruder)', t: 'check' }, { k: 'optional', l: 'Optional (keine Warnung, wenn im Zeitraum keine Rechnung vorliegt)', t: 'check' }],
    speichern: async (o) => { Object.assign(k, { name: o.name, quelle: o.quelle, zaehlerTypen: o.zt.split(',').map((s) => s.trim()).filter(Boolean), einheit: o.einheit, grundSchluessel: o.grundSchluessel, restSchluessel: o.restSchluessel, hausrechnung: o.hausrechnung, optional: o.optional }); upsert(S.daten, 'kostenarten', k); },
    loeschen: id ? () => entferne(S.daten, 'kostenarten', k.id) : null,
  });
  formular.delId = k.id; formular.delColl = 'kostenarten';
}
function paramEdit(id) {
  const p = editEntity('parameter', id, { schluessel: 'tw' });
  formular({
    titel: 'Parameter', werte: p,
    felder: [{ k: 'schluessel', l: 'Parameter', t: 'select', opt: [['tw', 'Warmwassertemperatur tw (°C)'], ['hu', 'Heizwert Hu (kWh/m³)'], ['zZahl', 'Z-Zahl'], ['brennwert', 'Brennwert Hs (kWh/m³)'], ['wwFaktor', 'Faktor Warmwasserformel (Standard 2,5)']] }, { k: 'wert', l: 'Wert', t: 'zahl', req: true }, { k: 'von', l: 'gültig ab (optional)', t: 'date' }, { k: 'bis', l: 'gültig bis (optional)', t: 'date' }, { k: 'quelle', l: 'Quelle (z. B. Gasrechnung 2025)' }, { k: 'vorlaeufig', l: 'vorläufig (noch aus Rechnung zu bestätigen)', t: 'check' }],
    speichern: async (o) => { Object.assign(p, { ...o, von: o.von || null, bis: o.bis || null }); upsert(S.daten, 'parameter', p); },
    loeschen: id ? () => entferne(S.daten, 'parameter', p.id) : null,
  });
  formular.delId = p.id; formular.delColl = 'parameter';
}
function zahlungEdit(id) {
  const p = editEntity('zahlungen', id, { von: zeitraum().von, bis: zeitraum().bis });
  formular({
    titel: 'Vorauszahlung', werte: p,
    felder: [{ k: 'wohnungId', l: 'Wohnung', t: 'select', opt: wohnOpt() }, { k: 'betrag', l: 'Betrag €', t: 'zahl', req: true }, { k: 'von', l: 'Zeitraum von', t: 'date' }, { k: 'bis', l: 'bis', t: 'date' }, { k: 'bez', l: 'Bezeichnung' }],
    speichern: async (o) => { Object.assign(p, o); upsert(S.daten, 'zahlungen', p); },
    loeschen: id ? () => entferne(S.daten, 'zahlungen', p.id) : null,
  });
  formular.delId = p.id; formular.delColl = 'zahlungen';
}

async function rechnungNeu() {
  const f = await dateiWaehlen('#dateiInput');
  let vor = {}, blob = null, hinweise = [];
  if (f) {
    melde('Rechnung wird ausgelesen …');
    blob = f.type.startsWith('image/') ? await komprimiereBild(f, 2000, 0.75) : f;
    try {
      const p = parseRechnung(await textAusDatei(f.type.startsWith('image/') ? blob : f, (s, pr) => melde(`${s} ${Math.round(pr * 100)} %`)));
      vor = { kostenartId: S.daten.kostenarten.find((k) => k.id === p.kostenartHinweis)?.id, von: p.von, bis: p.bis, betrag: p.gesamt, positionen: p.positionen };
      hinweise = p.hinweise;
    } catch (e) { hinweise = [e.message]; }
  }
  rechnungForm('', vor, blob, hinweise);
}
function rechnungForm(id, vor = {}, blob = null, hinweise = []) {
  const r = editEntity('rechnungen', id, { von: zeitraum().von, bis: zeitraum().bis, positionen: [] });
  const b = r.belegId;
  formular({
    titel: id ? 'Rechnung bearbeiten' : 'Rechnung erfassen', werte: { ...r, ...Object.fromEntries(Object.entries(vor).filter(([, v]) => v != null)) },
    extra: `${hinweise.map((x) => `<div class="warn">${h(x)}</div>`).join('')}${b ? `<button class="sek voll" data-a="beleg" data-id="${b}">Beleg anzeigen</button>` : ''}<p class="klein">Bei Rechnungen über das ganze Haus: Gesamtbetrag ODER Positionen eintragen. Verbrauchspositionen mit Einzelpreis (€/m³, €/kWh) werden für die Wohnungen genutzt, Grundgebühren nach Schlüssel verteilt.</p>`,
    felder: [{ k: 'kostenartId', l: 'Kostenart', t: 'select', opt: live(S.daten.kostenarten).map((k) => [k.id, k.name]) }, { k: 'von', l: 'Zeitraum von', t: 'date', req: true }, { k: 'bis', l: 'Zeitraum bis', t: 'date', req: true }, { k: 'bez', l: 'Bezeichnung / Rechnungsnr.' }, { k: 'betrag', l: 'Gesamtbetrag brutto € (optional bei Positionen)', t: 'zahl' }, { k: 'positionen', l: 'Positionen', t: 'positionen' }, { k: 'vorlaeufig', l: 'vorläufig (noch nicht aus echter Rechnung)', t: 'check' }],
    speichern: async (o) => { Object.assign(r, o); upsert(S.daten, 'rechnungen', r); if (blob) r.belegId = await belegSpeichern(blob, 'rechnung', r.id); },
    loeschen: id ? () => entferne(S.daten, 'rechnungen', r.id) : null,
  });
  formular.delId = r.id; formular.delColl = 'rechnungen';
}

function preisEdit(id) {
  const v = editEntity('vertraege', id, { art: 'preisaenderung', bez: '', von: heute() });
  formular({
    titel: id ? v.bez : 'Preis-/Steueränderung', werte: { ...v, typen: (v.zaehlerTypen || []).join(',') },
    felder: [{ k: 'bez', l: 'Bezeichnung (z. B. Stromsteuer, Netzentgelt, CO₂-Preis, Wasserpreis)', req: true }, { k: 'von', l: 'Gilt ab', t: 'date', req: true },
      { k: 'typen', l: 'Betroffene Zählertypen (strom, kaltwasser, warmwasser, waerme – leer = alle)' }, { k: 'notiz', l: 'Notiz', t: 'area' }],
    speichern: async (o) => { Object.assign(v, { art: 'preisaenderung', bez: o.bez, von: o.von, notiz: o.notiz, zaehlerTypen: o.typen.split(/[,\s]+/).filter(Boolean) }); upsert(S.daten, 'vertraege', v); },
    loeschen: id ? () => entferne(S.daten, 'vertraege', v.id) : null,
  });
  formular.delId = v.id; formular.delColl = 'vertraege';
}
function mietvertragForm() {
  const e = S.daten.einstellungen || (S.daten.einstellungen = {});
  const v = e.mietvertragVorlage || {};
  const ws = live(S.daten.wohnungen);
  const vorbelegung = (id) => { const w = wohnung(id) || {}; const m = w.mietvertrag || {}; return { wohnung: w.name || '', flaeche: w.flaeche ?? '', zimmer: w.zimmer ?? '', kaltmiete: '', nebenkosten: '', kaution: m.kaution ?? '' }; };
  const start = ws.find((w) => w.id === 'dg') || ws[0];
  modal(`<h2>Mietvertrag erstellen</h2><p class="klein">Füllt einen Wohnraum-Mustervertrag mit den Angaben aus und öffnet eine Druckansicht (als PDF sicherbar). Keine Rechtsberatung – bitte vor Verwendung prüfen.</p><form id="form"><label>Wohnung<select name="wid" id="mvWohnung">${ws.map((w) => `<option value="${h(w.id)}" ${w.id === start?.id ? 'selected' : ''}>${h(w.name)}</option>`).join('')}</select></label><div id="mvFelder"></div>
    <div class="btnzeile" style="margin-top:14px"><button type="submit">Vertrag anzeigen</button><button type="button" class="sek" data-a="close">Abbrechen</button></div></form>`);
  const felder = [
    { k: 'vermieter', l: 'Vermieter (Name)' }, { k: 'vermieterAnschrift', l: 'Anschrift Vermieter' },
    { k: 'mieter', l: 'Mieter (Name, mehrere mit Komma)' }, { k: 'mieterAnschrift', l: 'Bisherige Anschrift Mieter' },
    { k: 'objektAdresse', l: 'Adresse des Hauses' }, { k: 'lage', l: 'Lage (z. B. Dachgeschoss)' },
    { k: 'wohnung', l: 'Bezeichnung der Wohnung' }, { k: 'zimmer', l: 'Zimmer' }, { k: 'flaeche', l: 'Wohnfläche m²', t: 'zahl' },
    { k: 'zubehoer', l: 'Zubehör (Küche, Bad, Keller, Stellplatz …)' }, { k: 'schluessel_anzahl', l: 'Anzahl Schlüssel' },
    { k: 'kaltmiete', l: 'Kaltmiete € / Monat', t: 'zahl' },
    { k: 'nkArt', l: 'Nebenkosten', t: 'select', opt: [['vorauszahlung', 'Vorauszahlung mit jährlicher Abrechnung'], ['pauschal', 'Pauschale ohne Abrechnung']] },
    { k: 'nebenkosten', l: 'Nebenkosten € / Monat', t: 'zahl' }, { k: 'stellplatz', l: 'Stellplatz/Garage € / Monat (optional)', t: 'zahl' },
    { k: 'kaution', l: 'Kaution € (max. 3 Kaltmieten)', t: 'zahl' }, { k: 'beginn', l: 'Mietbeginn', t: 'date' },
    { k: 'befristetBis', l: 'Befristet bis (leer = unbefristet)', t: 'date' }, { k: 'befristungsgrund', l: 'Befristungsgrund (nur bei Befristung)' },
    { k: 'bank', l: 'Bank' }, { k: 'iban', l: 'IBAN' }, { k: 'haustiere', l: 'Haustiere (leer = Standardtext)' },
    { k: 'ort', l: 'Ort' }, { k: 'vertragsdatum', l: 'Datum', t: 'date' }, { k: 'sonstiges', l: 'Besondere Vereinbarungen', t: 'area' },
  ];
  const fuell = () => { const id = $('#mvWohnung').value; const w = wohnung(id) || {}; const vo = vorbelegung(id); $('#mvFelder').innerHTML = felder.map((f) => feld(f, { ...v, objektAdresse: e.objektAdresse || 'Rothmühlstr. 21, 97493 Bergrheinfeld', ort: 'Bergrheinfeld', nkArt: 'vorauszahlung', schluessel_anzahl: '', ...vo }[f.k] ?? v[f.k])).join(''); };
  fuell(); $('#mvWohnung').onchange = fuell;
  $('#form').onsubmit = (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target), o = {};
    for (const f of felder) o[f.k] = f.t === 'zahl' ? num(fd.get(f.k)) : fd.get(f.k);
    e.mietvertragVorlage = { vermieter: o.vermieter, vermieterAnschrift: o.vermieterAnschrift, bank: o.bank, iban: o.iban };
    zeigeVertrag(mietvertragHtml(o));
    speichern_();
  };
}

function zeigeVertrag(html) {
  schliesse();
  document.getElementById('vertrag')?.remove();
  const v = document.createElement('div');
  v.id = 'vertrag';
  v.innerHTML = `<div class="vkopf noprint"><button data-a="vertragZurueck">‹ Bearbeiten</button><button data-a="druck">Drucken / PDF</button><button class="sek" data-a="vertragZu">Schließen</button></div><div class="vkoerper">${html}</div>`;
  document.body.appendChild(v);
  document.body.classList.add('vertragOffen');
}
function vertragZu() { document.getElementById('vertrag')?.remove(); document.body.classList.remove('vertragOffen'); }

function termine() {
  const perm = typeof Notification === 'undefined' ? 'nicht verfügbar' : Notification.permission === 'granted' ? 'erlaubt' : Notification.permission === 'denied' ? 'gesperrt' : 'noch nicht erlaubt';
  modal(`<h2>Ablesen &amp; Termine</h2>${erinnerungenHtml(true)}
    <label>Vorlauf in Tagen<input id="vorlauf" inputmode="numeric" value="${S.daten.einstellungen?.erinnerungVorlaufTage ?? 14}"></label>
    <button class="sek voll" data-a="saveVorlauf">Vorlauf speichern</button>
    <h3>Benachrichtigen</h3>
    <div class="btnzeile"><button data-a="icsExport">📅 Kalender (.ics, Erinnerung aufs iPhone)</button><button class="sek" data-a="mailTermine">✉ Per E-Mail senden</button><button class="sek" data-a="pushAn">🔔 Hinweise in der App (${perm})</button></div>
    <p class="klein">Die Termine werden aus Rechnungszeiträumen, Vertragslaufzeiten, Preis-/Steueränderungen und dem Abrechnungszeitraum berechnet. Ein Termin gilt als erledigt, wenn ±3 Tage eine Ablesung vorliegt. Echte Push-Nachrichten bei geschlossener App sind ohne Server nicht möglich – der Kalender-Export ist dafür der zuverlässige Weg.</p>
    <button class="sek voll" data-a="close">Schließen</button>`);
}
function einstellungen() {
  modal(`<h2>OneDrive / Konto</h2>
    <p class="klein">Konto: ${auth.angemeldet() ? h(auth.kontoName()) : 'nicht angemeldet'} · Ordner: ${sync.ordner() ? h(sync.ordner().name) : 'nicht eingerichtet'}</p>
    <label>Client-ID der Entra-App<input id="cid" value="${h(auth.clientId())}"></label>
    <label>OneDrive-Ordner-Freigabelink (wird einmalig eingelöst und nicht weitergegeben)<input id="link" placeholder="https://1drv.ms/f/…" autocomplete="off"></label>
    <div class="btnzeile" style="margin-top:10px"><button data-a="saveCfg">Speichern &amp; verbinden</button>${auth.angemeldet() ? '<button class="sek" data-a="logout">Abmelden</button>' : '<button class="sek" data-a="login">Anmelden</button>'}</div>
    <button class="sek voll" data-a="pickShared">Ordner aus „Freigegeben“ wählen (Bruder)</button>
    <h3 style="margin-top:18px">Optionale KI-Texterkennung</h3>
    <p class="klein">Standard: Texterkennung vollständig im Gerät (keine Daten verlassen es). Nur wenn du hier einen eigenen Endpunkt + Schlüssel einträgst und zustimmst, werden Fotos dorthin gesendet.</p>
    <label>Vision-Endpunkt (URL)<input id="vurl" value="${h(einst.get('visionUrl'))}"></label><label>API-Schlüssel<input id="vkey" type="password" value="${h(einst.get('visionKey'))}"></label>
    <label><input type="checkbox" id="vopt" ${einst.get('visionOptIn') === '1' ? 'checked' : ''}> Ich stimme zu, dass Fotos an diesen Endpunkt gesendet werden</label>
    <button class="sek voll" data-a="close">Schließen</button>`);
}

// ---------- Aktionen ----------
const A = {
  nav: (el) => { S.view = el.dataset.v; render(); scrollTo(0, 0); },
  close: schliesse,
  formDel: async () => { if (!confirm('Wirklich löschen?')) return; entferne(S.daten, formular.delColl, formular.delId); schliesse(); await speichern(); },
  posAdd: () => $('#posListe').insertAdjacentHTML('beforeend', posHtml()),
  posDel: (el) => el.closest('.pos').remove(),
  startdaten: async () => { let j; try { const r = await fetch('data/startdaten.json'); if (!r.ok) throw 0; j = await r.json(); } catch { melde('Keine Startdaten in dieser Version. Bitte nebenkosten.json importieren oder mit OneDrive verbinden.', 'fehler'); return A.import(); } S.daten = normalisiere(j); S.abr = null; await speichern(); melde('Startdaten geladen. Bitte Rechnungen/Parameter mit „vorläufig“ ersetzen.'); },
  wohnungEdit: (el) => wohnungEdit(el.dataset.id), zaehlerEdit: (el) => zaehlerEdit(el.dataset.id), zaehlerNeu: () => zaehlerEdit(''), zaehlerFoto,
  kostenartEdit: (el) => kostenartEdit(el.dataset.id), paramEdit: (el) => paramEdit(el.dataset.id), zahlungEdit: (el) => zahlungEdit(el.dataset.id),
  ablesung: (el) => ablesungForm(el.dataset.id), ablesungFoto: (el) => ablesungFoto(el.dataset.id),
  rechnungNeu, rechnungEdit: (el) => rechnungForm(el.dataset.id), beleg: (el) => belegAnzeigen(el.dataset.id),
  druck: () => print(),
  mietvertrag: mietvertragForm,
  vertragZu,
  vertragZurueck: () => { vertragZu(); mietvertragForm(); },
  csv: () => { const b = new Blob([csv(berechne(S.daten, zeitraum()))], { type: 'text/csv;charset=utf-8' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `abrechnung-${zeitraum().von}_${zeitraum().bis}.csv`; a.click(); },
  export: () => { const b = new Blob([JSON.stringify(S.daten, null, 1)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `nebenkosten-${heute()}.json`; a.click(); },
  import: async () => { const f = await dateiWaehlen('#importInput'); if (!f) return; try { const j = JSON.parse(await f.text()); if (!j.wohnungen) throw new Error('Keine Nebenkosten-Datei'); if (!confirm('Bestehende lokale Daten durch Import ersetzen?')) return; S.daten = normalisiere(j); S.abr = null; await speichern(); await kvSet('dirty', true); melde('Import abgeschlossen und auf dem Gerät gespeichert.'); } catch (e) { melde('Import fehlgeschlagen: ' + e.message, 'fehler'); } },
  einstellungen,
  preisEdit: (el) => preisEdit(el.dataset.id),
  termine,
  pushAn: async () => { if (typeof Notification === 'undefined') return melde('Benachrichtigungen werden hier nicht unterstützt (iPhone: App erst „Zum Home-Bildschirm“ hinzufügen).', 'fehler'); const r = await Notification.requestPermission(); melde(r === 'granted' ? 'Benachrichtigungen erlaubt.' : 'Nicht erlaubt.', r === 'granted' ? 'ok' : 'fehler'); benachrichtige(); },
  icsExport: () => { const l = erinnerungen(S.daten, heute(), { horizontTage: 400 }); const b = new Blob([ics(l, zNamen)], { type: 'text/calendar;charset=utf-8' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'nebenkosten-termine.ics'; a.click(); },
  mailTermine: () => { const l = erinnerungsListe().filter((x) => x.status !== 'spaeter' || x.tage < 60); const t = l.map((x) => `${dd(x.datum)}: ${x.art === 'frist' ? 'Frist – ' : 'Zähler ablesen – ' + zNamen(x.zids) + ' – '}${x.grund}`).join('\n') || 'Keine anstehenden Termine.'; location.href = 'mailto:?subject=' + encodeURIComponent('Nebenkosten: anstehende Ablesungen') + '&body=' + encodeURIComponent(t); },
  saveVorlauf: async () => { S.daten.einstellungen = { ...S.daten.einstellungen, erinnerungVorlaufTage: Number($('#vorlauf').value) || 14, updatedAt: nowIso() }; await speichern(); termine(); },
  saveCfg: async () => {
    einst.set('clientId', $('#cid').value.trim()); einst.set('visionUrl', $('#vurl').value.trim()); einst.set('visionKey', $('#vkey').value); einst.set('visionOptIn', $('#vopt').checked ? '1' : '');
    const link = $('#link').value.trim();
    if (!auth.angemeldet()) { if (link) localStorage.setItem('nk_pendingLink', link); if (!auth.clientId()) return melde('Bitte Client-ID eintragen.', 'fehler'); return initAndLogin(); }
    if (link) { try { const o = await sync.ordnerAusLink(auth.token, link); melde('Ordner verbunden: ' + o.name); } catch (e) { return melde(e.message, 'fehler'); } }
    schliesse(); if (sync.ordner()) A.sync();
  },
  login: async () => { einst.set('clientId', $('#cid').value.trim()); const l = $('#link').value.trim(); if (l) localStorage.setItem('nk_pendingLink', l); await initAndLogin(); },
  logout: () => auth.logout(),
  pickShared: async () => { try { const l = await sync.sharedWithMe(auth.token); if (!l.length) return melde('Keine freigegebenen Ordner gefunden. Ordner zuerst in OneDrive zu „Eigene Dateien“ hinzufügen.', 'fehler'); const x = l.length === 1 ? l[0] : l[Number(prompt(l.map((o, i) => `${i + 1}: ${o.name}`).join('\n') + '\nNummer eingeben:')) - 1]; if (!x) return; einst.set('ordner', JSON.stringify(x)); melde('Ordner gewählt: ' + x.name); A.sync(); } catch (e) { melde(e.message, 'fehler'); } },
  sync: doSync,
};
async function initAndLogin() { await auth.initAuth(); if (!auth.clientId()) return melde('Bitte zuerst die Client-ID eintragen.', 'fehler'); if (!auth.angemeldet()) await auth.login(); }

async function doSync() {
  if (!auth.angemeldet() || !sync.ordner()) { S.sync.text = 'Lokalmodus (kein OneDrive verbunden)'; render(); return melde('Nicht verbunden: Mehr → Einstellungen → OneDrive.', 'fehler'); }
  if (!navigator.onLine) { S.sync.text = 'Offline – Änderungen werden später synchronisiert'; return render(); }
  $('#syncBtn').textContent = '…';
  try {
    const r = await sync.synchronisiere(auth.token);
    S.daten = r.daten; S.sync.text = 'Synchronisiert ' + new Date().toLocaleTimeString('de-DE'); 
    if (r.konflikte.length) melde(`${r.konflikte.length} Datensatz/-sätze wurden mit neuerer Version von OneDrive überschrieben (jüngster Stand gewinnt).`);
    render();
  } catch (e) { S.sync.text = 'Sync-Fehler: ' + e.message; melde(S.sync.text, 'fehler'); render(); }
  $('#syncBtn').textContent = '⟳';
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-a]');
  if (el && A[el.dataset.a]) { e.preventDefault(); A[el.dataset.a](el); }
  else if (e.target.id === 'modal') schliesse();
});

// ---------- Start ----------
(async function init() {
  S.daten = await ladeDaten();
  render();
  benachrichtige();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  try {
    try { await navigator.storage?.persist?.(); } catch {}
    await auth.initAuth();
    const pending = localStorage.getItem('nk_pendingLink');
    if (auth.angemeldet() && pending) { localStorage.removeItem('nk_pendingLink'); try { await sync.ordnerAusLink(auth.token, pending); melde('Ordner verbunden.'); } catch (e) { melde(e.message, 'fehler'); } }
    if (auth.angemeldet() && sync.ordner()) doSync();
  } catch (e) { melde('Anmeldung: ' + e.message, 'fehler'); }
  addEventListener('online', () => auth.angemeldet() && sync.ordner() && doSync());
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && auth.angemeldet() && sync.ordner() && kvGet('dirty').then((d) => d && doSync()));
  window.__nk = { S, berechne, A };
})();
