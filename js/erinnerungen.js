// Ableseerinnerungen aus Rechnungszeiträumen, Vertragslaufzeiten, Preis-/Steueränderungen und Abrechnungszeitraum.
// Reine Logik (ohne DOM), damit sie getestet werden kann.
import { live } from './calc.js';

const MS = 86400000;
const ms = (s) => Date.parse(s + 'T00:00:00Z');
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const addTage = (s, n) => iso(ms(s) + n * MS);
const addMonate = (s, n) => { const x = new Date(ms(s)); x.setUTCMonth(x.getUTCMonth() + n); return iso(+x); };
const addJahre = (s, n) => addMonate(s, 12 * n);

// nächster Jahrestermin >= untergrenze
function naechsterJahrestermin(s, untergrenze) { let x = s, i = 0; while (x < untergrenze && i++ < 200) x = addJahre(s, i); return x; }

export function erinnerungen(daten, heute, opt = {}) {
  const e = daten.einstellungen || {};
  const vorlauf = opt.vorlaufTage ?? e.erinnerungVorlaufTage ?? 14;
  const nachfrist = 30; // so lange nach dem Termin noch als überfällig anzeigen
  const horizont = opt.horizontTage ?? 180;
  const zaehler = live(daten.zaehler);
  const wohn = live(daten.wohnungen);
  const ables = live(daten.ablesungen);
  const roh = [];
  const add = (datum, grund, zids, art = 'ablesen') => { if (datum && (zids.length || art === 'frist')) roh.push({ datum, grund, zids, art }); };
  const nachTyp = (typen) => zaehler.filter((z) => !typen?.length || typen.includes(z.typ)).map((z) => z.id);

  for (const v of live(daten.vertraege)) {
    if (v.art === 'strom') {
      const zids = zaehler.filter((z) => (v.zaehlerNr && z.nr === v.zaehlerNr)).map((z) => z.id);
      const ids = zids.length ? zids : nachTyp(['strom']);
      const tarif = [v.anbieter, v.tarif].filter(Boolean).join(' ');
      if (v.von) add(v.von, `Stromvertrag/Preisänderung ab ${v.von.split('-').reverse().join('.')} (${tarif})`, ids);
      if (v.bis) {
        add(addTage(v.bis, 1), `Ende Stromvertrag (${tarif})`, ids);
        const frist = v.kuendigungsfristMonate ?? 1;
        add(addMonate(addTage(v.bis, 1), -frist), `Kündigungs-/Verlängerungsfrist Stromvertrag (${tarif}) – Tarif prüfen`, [], 'frist');
      }
    } else if (v.art === 'preisaenderung') {
      add(v.von, `${v.bez || 'Preis-/Steueränderung'} zum ${(v.von || '').split('-').reverse().join('.')}`, nachTyp(v.zaehlerTypen));
    }
  }

  // Rechnungsperioden: neueste je Kostenart wiederholt sich jährlich
  for (const k of live(daten.kostenarten)) {
    const rs = live(daten.rechnungen).filter((r) => r.kostenartId === k.id && r.bis).sort((a, b) => b.bis.localeCompare(a.bis));
    if (!rs.length) continue;
    const typen = k.zaehlerTypen?.length ? k.zaehlerTypen : k.zaehlerTyp ? [k.zaehlerTyp] : [];
    const ids = nachTyp(typen).filter((id) => zaehler.find((z) => z.id === id && typen.includes(z.typ)));
    if (!typen.length) continue;
    add(naechsterJahrestermin(rs[0].bis, addTage(heute, -nachfrist)), `Ende Rechnungszeitraum ${k.name}`, ids);
  }

  // Abrechnungszeitraum: alle Zähler der abzurechnenden Wohnungen
  if (e.abrechnungBis) {
    const ids = zaehler.filter((z) => wohn.find((w) => w.id === z.wohnungId)?.abrechnen).map((z) => z.id);
    add(naechsterJahrestermin(e.abrechnungBis, addTage(heute, -nachfrist)), 'Ende Abrechnungszeitraum', ids);
  }

  // zusammenfassen, erledigte (Ablesung ±3 Tage) und zu ferne Termine entfernen
  const erledigt = (zid, datum) => ables.some((a) => a.zaehlerId === zid && Math.abs(ms(a.datum) - ms(datum)) <= 3 * MS);
  const gruppen = new Map();
  for (const r of roh) {
    const offen = r.art === 'frist' ? [] : r.zids.filter((z) => !erledigt(z, r.datum));
    if (r.art !== 'frist' && !offen.length) continue;
    const key = r.art + '|' + r.datum + '|' + r.grund;
    gruppen.set(key, { datum: r.datum, grund: r.grund, art: r.art, zids: offen });
  }
  // gleiche Zähler am gleichen Tag nur einmal (z. B. Vertragsende + Folgevertragsbeginn)
  const belegt = new Set();
  const liste = [...gruppen.values()].sort((a, b) => a.datum.localeCompare(b.datum) || a.grund.localeCompare(b.grund)).map((g) => {
    if (g.art === 'ablesen') {
      const zids = g.zids.filter((z) => !belegt.has(z + g.datum));
      g.zids.forEach((z) => belegt.add(z + g.datum));
      return { ...g, zids };
    }
    return g;
  }).filter((g) => g.art === 'frist' || g.zids.length);
  const out = [];
  for (const g of liste) {
    const tage = Math.round((ms(g.datum) - ms(heute)) / MS);
    if (tage < -nachfrist || tage > horizont) continue;
    const status = tage < 0 ? 'ueberfaellig' : tage <= vorlauf ? 'bald' : 'spaeter';
    out.push({ ...g, tage, status });
  }
  return out;
}

export function ics(items, nameVon) {
  const pad = (s) => s.replace(/-/g, '');
  const esc = (s) => String(s).replace(/[\\;,]/g, (c) => '\\' + c).replace(/\n/g, '\\n');
  const zeilen = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Nebenkosten//DE', 'CALSCALE:GREGORIAN'];
  items.forEach((i, n) => {
    const titel = i.art === 'frist' ? `Frist: ${i.grund}` : `Zähler ablesen: ${nameVon(i.zids)}`;
    zeilen.push('BEGIN:VEVENT', `UID:nk-${pad(i.datum)}-${n}@nebenkosten`, `DTSTAMP:${pad(i.datum)}T000000Z`,
      `DTSTART;VALUE=DATE:${pad(i.datum)}`, `DTEND;VALUE=DATE:${pad(addTage(i.datum, 1))}`,
      `SUMMARY:${esc(titel)}`, `DESCRIPTION:${esc(i.grund)}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(titel)}`, 'TRIGGER:-P7D', 'END:VALARM',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(titel)}`, 'TRIGGER;VALUE=DATE-TIME:' + pad(i.datum) + 'T070000Z', 'END:VALARM', 'END:VEVENT');
  });
  zeilen.push('END:VCALENDAR');
  return zeilen.join('\r\n');
}
