// Reine Rechenlogik der Nebenkostenabrechnung (keine DOM-/Netzwerk-Abhängigkeiten).
// Zeitraum: von/bis jeweils einschließlich (Tage); intern [von, bis+1 Tag).

const DAY = 864e5;
export const d = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
export const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
export const live = (a) => (a || []).filter((x) => !x.deleted);
export const round2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
const overlapDays = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0)) / DAY;

// Stand zum Zeitpunkt ms: Interpolation zwischen Ablesungen; am Rand bis zu `tol` Tage Extrapolation
// mit der Rate des angrenzenden Intervalls (z. B. Rechnungsstichtag 2 Tage vor Zeitraumende).
export function standInfo(ablesungen, zaehlerId, ms, tol = 14) {
  const r = live(ablesungen)
    .filter((a) => a.zaehlerId === zaehlerId && a.stand != null && a.stand !== '')
    .map((a) => ({ t: d(a.datum), s: Number(a.stand) }))
    .sort((a, b) => a.t - b.t);
  if (!r.length) return null;
  const exact = r.find((x) => x.t === ms);
  if (exact) return { s: exact.s, extrap: false };
  let prev = null, next = null;
  for (const x of r) { if (x.t < ms) prev = x; else if (x.t > ms && !next) next = x; }
  if (prev && next) return { s: prev.s + ((next.s - prev.s) * (ms - prev.t)) / (next.t - prev.t), extrap: false };
  if (r.length < 2) return null;
  const [a, b] = prev ? [r[r.length - 2], r[r.length - 1]] : [r[0], r[1]];
  const rand = prev || next;
  if (Math.abs(ms - rand.t) > tol * DAY || b.t === a.t) return null;
  return { s: rand.s + ((b.s - a.s) * (ms - rand.t)) / (b.t - a.t), extrap: true };
}
export const standAm = (ablesungen, zaehlerId, ms) => standInfo(ablesungen, zaehlerId, ms)?.s ?? null;

export function bruttoVerbrauch(daten, zaehlerId, v0, v1) {
  const s0 = standAm(daten.ablesungen, zaehlerId, v0);
  const s1 = standAm(daten.ablesungen, zaehlerId, v1);
  if (s0 == null || s1 == null) return null;
  return s1 - s0;
}

// Netto = eigener Zähler minus abgezogene Unterzähler (z. B. OG-Strom minus DG-Strom)
export function nettoVerbrauch(daten, z, v0, v1) {
  let v = bruttoVerbrauch(daten, z.id, v0, v1);
  if (v == null) return null;
  for (const sid of z.abzugVon || []) {
    const sz = (daten.zaehler || []).find((x) => x.id === sid);
    if (sz?.aktivAb && v0 < d(sz.aktivAb)) continue; // Unterzähler wird erst ab diesem Datum berücksichtigt
    const sub = bruttoVerbrauch(daten, sid, v0, v1);
    if (sub == null) return null;
    v -= sub;
  }
  return v;
}

export function personentage(w, v0, v1) {
  let t = 0;
  for (const b of w.bewohner || []) {
    const b0 = b.von ? d(b.von) : -Infinity;
    const b1 = b.bis ? d(b.bis) + DAY : Infinity;
    t += Number(b.personen || 0) * overlapDays(v0, v1, b0, b1);
  }
  return t;
}

export function parameter(daten, key, v0, v1) {
  let best = null, bestO = -1;
  for (const p of live(daten.parameter).filter((p) => p.schluessel === key)) {
    const o = overlapDays(v0, v1, p.von ? d(p.von) : -Infinity, p.bis ? d(p.bis) + DAY : Infinity);
    if (o > bestO) { best = p; bestO = o; }
  }
  return best && bestO > 0 ? Number(best.wert) : null;
}

// Warmwasser-Energie: B = faktor * V * (tw - 10) / Hu (Gasvolumen), kWh = B * Z-Zahl * Brennwert (Heizkostenverordnung §9)
export function warmwasserKwh(v, tw, hu, zZahl, brennwert, faktor = 2.5) {
  const b = (faktor * v * (tw - 10)) / hu;
  return { gasM3: b, kwh: b * zZahl * brennwert };
}

// Anteil Warmwasser am Gasverbrauch laut Heizungszähler, tagesgenau über die Kalenderjahre gewichtet
export function wwGasAnteil(heizung, v0, v1) {
  const g = heizung && heizung.gas;
  if (!g) return null;
  let ww = 0, ges = 0;
  for (const y of Object.keys(g).filter((k) => /^\d{4}$/.test(k))) {
    const y0 = d(`${y}-01-01`), y1 = g[y].stichtag ? d(g[y].stichtag) + DAY : d(`${y}-12-31`) + DAY;
    const o = overlapDays(v0, v1, y0, y1);
    if (o <= 0) continue;
    ww += (o / ((y1 - y0) / DAY)) * g[y].warmwasser;
    ges += (o / ((y1 - y0) / DAY)) * g[y].gesamt;
  }
  return ges > 0 ? ww / ges : null;
}

const positionBetrag = (p) => (p.betrag != null && p.betrag !== '' ? Number(p.betrag) : p.menge != null && p.einzelpreis != null ? Number(p.menge) * Number(p.einzelpreis) : null);

export function rechnungSummen(r) {
  const pos = r.positionen || [];
  const grund = pos.filter((p) => p.typ === 'grund').reduce((s, p) => s + (positionBetrag(p) || 0), 0);
  const vp = pos.filter((p) => p.typ === 'verbrauch');
  const preis = vp.length ? vp.reduce((s, p) => s + Number(p.einzelpreis || 0), 0) : null;
  let gesamt = r.betrag != null && r.betrag !== '' ? Number(r.betrag) : null;
  if (gesamt == null && pos.length) {
    const bs = pos.map(positionBetrag);
    gesamt = bs.every((b) => b != null) ? bs.reduce((a, b) => a + b, 0) : null;
  }
  return { grund, preis, gesamt };
}

function gewicht(w, schluessel, pt) {
  if (schluessel === 'flaeche') return Number(w.flaeche || 0);
  if (schluessel === 'gleich') return 1;
  return pt[w.id];
}

function verteile(betrag, wohnungen, schluessel, pt) {
  if (schluessel === 'flaeche' && wohnungen.some((w) => !Number(w.flaeche))) schluessel = 'gleich'; // unvollständige Flächen: gleichmäßig
  let gw = wohnungen.map((w) => [w, gewicht(w, schluessel, pt)]);
  let sum = gw.reduce((s, [, g]) => s + g, 0);
  if (sum <= 0) { gw = wohnungen.map((w) => [w, 1]); sum = wohnungen.length; }
  return gw.map(([w, g]) => [w, sum ? (betrag * g) / sum : 0]);
}

export function berechne(daten, zr) {
  const v0 = d(zr.von), v1 = d(zr.bis) + DAY;
  const tage = (v1 - v0) / DAY;
  const W = live(daten.wohnungen);
  const warnungen = [];
  const pt = Object.fromEntries(W.map((w) => [w.id, personentage(w, v0, v1)]));
  const res = { zeitraum: { von: zr.von, bis: zr.bis, tage }, wohnungen: {}, kostenarten: [], warnungen, bruder: null };
  for (const w of W) res.wohnungen[w.id] = { id: w.id, name: w.name, personentage: pt[w.id], verbrauch: {}, positionen: [], summe: 0, zahlungen: 0, saldo: 0, abrechnen: !!w.abrechnen };

  for (const z of live(daten.zaehler)) {
    const w = res.wohnungen[z.wohnungId];
    if (!w) continue;
    if (z.aktivAb && v0 < d(z.aktivAb)) continue;
    const v = nettoVerbrauch(daten, z, v0, v1);
    if (v == null) warnungen.push(`Zähler ${z.nr || z.id} (${w.name}): Ablesung zum Zeitraumanfang/-ende fehlt.`);
    else if ([v0, v1].some((t) => standInfo(daten.ablesungen, z.id, t)?.extrap)) warnungen.push(`Zähler ${z.nr || z.id} (${w.name}): Stand zum Zeitraumrand aus der letzten Ablesung hochgerechnet (Ablesung zum Stichtag ergänzen).`);
    if (v != null && v < 0) warnungen.push(`Zähler ${z.nr || z.id} (${w.name}): negativer Verbrauch (${v}) – Zählerwechsel oder Tippfehler?`);
    w.verbrauch[z.id] = { typ: z.typ, nr: z.nr, einheit: z.einheit, menge: v };
  }

  for (const k of live(daten.kostenarten)) {
    const rs = live(daten.rechnungen).filter((r) => r.kostenartId === k.id).map((r) => {
      const r0 = d(r.von), r1 = d(r.bis) + DAY;
      return { r, f: overlapDays(v0, v1, r0, r1) / ((r1 - r0) / DAY), s: rechnungSummen(r) };
    }).filter((x) => x.f > 0);
    const info = { id: k.id, name: k.name, hausrechnung: !!k.hausrechnung, gesamt: null, grund: 0, preis: null, einheit: k.einheit, anteile: {}, vorlaeufig: rs.some((x) => x.r.vorlaeufig), rest: null, anteilAbrechnung: 0 };
    res.kostenarten.push(info);
    if (!rs.length) { if (!k.optional) warnungen.push(`${k.name}: keine Rechnung für den Zeitraum erfasst.`); continue; }
    info.gesamt = rs.every((x) => x.s.gesamt != null) ? rs.reduce((s, x) => s + x.s.gesamt * x.f, 0) : null;
    info.grund = rs.reduce((s, x) => s + x.s.grund * x.f, 0);
    const preise = rs.filter((x) => x.s.preis != null);
    info.preis = preise.length ? preise.reduce((s, x) => s + x.s.preis * x.f, 0) / preise.reduce((s, x) => s + x.f, 0) : null;
    if (k.wwAnteilAusHeizung || k.heizAnteilAusHeizung) {
      const w0 = wwGasAnteil(daten.heizungsanlage, v0, v1);
      const a = w0 == null ? null : k.wwAnteilAusHeizung ? w0 : 1 - w0;
      if (a != null) {
        if (info.gesamt != null) info.gesamt *= a;
        info.grund *= a;
        info.wwAnteil = a;
      } else warnungen.push(`${k.name}: Warmwasser-Anteil (Heizungszähler) fehlt – ganze Gasrechnung wird als Warmwasser behandelt.`);
    }
    if (info.vorlaeufig) warnungen.push(`${k.name}: enthält vorläufige Werte (aus Excel) – bitte durch echte Rechnung ersetzen.`);

    const ziel = W.filter((w) => !k.abrechnungFuer || k.abrechnungFuer.includes(w.id));
    const add = (w, betrag, teil) => {
      info.anteile[w.id] = (info.anteile[w.id] || 0) + betrag;
      const p = res.wohnungen[w.id].positionen;
      let e = p.find((x) => x.kostenartId === k.id);
      if (!e) p.push((e = { kostenartId: k.id, name: k.name, betrag: 0, teile: [] }));
      e.betrag += betrag;
      if (teil) e.teile.push(teil);
    };

    if (k.quelle === 'schluessel' || !k.quelle) {
      if (info.gesamt == null) { warnungen.push(`${k.name}: Gesamtbetrag fehlt.`); continue; }
      if (k.grundSchluessel === 'flaeche' && ziel.some((w) => !Number(w.flaeche))) warnungen.push(`${k.name}: Wohnfläche fehlt bei mindestens einer Wohnung – Verteilung zu gleichen Teilen. Flächen unter Mehr → Wohnungen eintragen.`);
      for (const [w, b] of verteile(info.gesamt * (k.anteilFaktor ?? 1), ziel, k.grundSchluessel || 'personen', pt)) add(w, b, { bez: `Anteil${k.anteilFaktor != null && k.anteilFaktor !== 1 ? ' ' + Math.round(k.anteilFaktor * 100) + ' %' : ''} (${k.grundSchluessel || 'personen'})`, betrag: b });
    } else {
      const gezaehlt = new Set();
      let verbrGez = 0;
      const tw = parameter(daten, 'tw', v0, v1);
      for (const w of ziel) {
        if (k.leerstandKeineKosten && pt[w.id] <= 0) continue; // Leerstand: Verbrauch trägt der Eigentümer
        const zs = live(daten.zaehler).filter((z) => z.wohnungId === w.id && (k.quelle === 'warmwasserEnergie' ? z.typ === 'warmwasser' : (k.zaehlerTypen || []).includes(z.typ)));
        if (!zs.length) continue;
        const vs = zs.map((z) => res.wohnungen[w.id].verbrauch[z.id].menge);
        if (vs.some((v) => v == null)) continue;
        let menge = vs.reduce((a, b) => a + b, 0), einheit = k.einheit, hinweis = '';
        if (menge < 0) menge = 0;
        if (k.wirkungsgrad) { menge /= k.wirkungsgrad; hinweis = `${menge.toFixed(0)} kWh Gas bei Wirkungsgrad ${Math.round(k.wirkungsgrad * 100)} %`; }
        if (k.quelle === 'warmwasserEnergie') {
          const hu = parameter(daten, 'hu', v0, v1), zz = parameter(daten, 'zZahl', v0, v1), bw = parameter(daten, 'brennwert', v0, v1), fk = parameter(daten, 'wwFaktor', v0, v1) ?? 2.5;
          if ([tw, hu, zz, bw].some((x) => x == null)) { warnungen.push(`${k.name}: Parameter (Warmwassertemperatur, Hu, Z-Zahl, Brennwert) fehlen.`); continue; }
          const e = warmwasserKwh(menge, tw, hu, zz, bw, fk);
          hinweis = `${menge} m³ Warmwasser → ${e.gasM3.toFixed(2)} m³ Gas`;
          menge = e.kwh; einheit = 'kWh';
        }
        gezaehlt.add(w.id);
        if (info.preis == null) { warnungen.push(`${k.name}: Einzelpreis fehlt (Rechnung erfassen) – ${w.name} ohne Verbrauchskosten.`); add(w, 0, { bez: `Verbrauch ${menge.toFixed(1)} ${einheit} (Preis fehlt)`, betrag: 0, menge, einheit }); continue; }
        verbrGez += menge * info.preis;
        add(w, menge * info.preis, { bez: `Verbrauch ${menge.toFixed(1)} ${einheit} × ${info.preis.toFixed(4)} €${hinweis ? ' (' + hinweis + ')' : ''}`, betrag: menge * info.preis, menge, einheit });
      }
      const grundW = k.grundVerteilung ? W.filter((w) => k.grundVerteilung.includes(w.id)) : ziel;
      if (info.grund) for (const [w, b] of verteile(info.grund, grundW, k.grundSchluessel || 'personen', pt)) if (ziel.includes(w) && !(k.leerstandKeineKosten && pt[w.id] <= 0)) add(w, b, { bez: `Grundgebühr-Anteil (${k.grundSchluessel || 'personen'})`, betrag: b });
      if (k.hausrechnung && info.gesamt != null && info.preis != null) {
        const restV = info.gesamt - info.grund - verbrGez;
        const ungez = ziel.filter((w) => !gezaehlt.has(w.id));
        if (restV < -0.005) warnungen.push(`${k.name}: Verbrauch der gezählten Wohnungen übersteigt die Gesamtrechnung (Differenz ${round2(restV)} €).`);
        else for (const [w, b] of verteile(restV, ungez, k.restSchluessel || 'personen', pt)) add(w, b, { bez: 'Restverbrauch (nicht gezählt)', betrag: b });
      } else if (k.hausrechnung && info.gesamt == null) warnungen.push(`${k.name}: Gesamtrechnung unvollständig – Rest für nicht gezählte Wohnungen nicht berechenbar.`);
    }
    info.anteilAbrechnung = W.filter((w) => w.abrechnen).reduce((s, w) => s + (info.anteile[w.id] || 0), 0);
    if (info.gesamt != null) info.rest = info.gesamt - info.anteilAbrechnung;
  }

  const zeitr = (z) => overlapDays(v0, v1, z.von ? d(z.von) : -Infinity, z.bis ? d(z.bis) + DAY : Infinity) > 0;
  for (const w of Object.values(res.wohnungen)) {
    for (const p of w.positionen) { p.betrag = round2(p.betrag); for (const t of p.teile) t.betrag = round2(t.betrag); }
    w.summe = round2(w.positionen.reduce((s, p) => s + p.betrag, 0));
    w.zahlungen = round2(live(daten.zahlungen).filter((z) => z.wohnungId === w.id && zeitr(z)).reduce((s, z) => s + Number(z.betrag || 0), 0));
    w.saldo = round2(w.summe - w.zahlungen); // + Nachzahlung, − Guthaben
  }
  for (const k of res.kostenarten) {
    k.anteilAbrechnung = round2(k.anteilAbrechnung);
    if (k.gesamt != null) k.gesamt = round2(k.gesamt);
    if (k.rest != null) k.rest = round2(k.rest);
    for (const id of Object.keys(k.anteile)) k.anteile[id] = round2(k.anteile[id]);
  }
  const hk = res.kostenarten.filter((k) => k.hausrechnung);
  res.bruder = {
    zeilen: hk.map((k) => ({ id: k.id, name: k.name, gesamt: k.gesamt, ogdg: k.anteilAbrechnung, rest: k.rest, vorlaeufig: k.vorlaeufig })),
    summeOgDg: round2(hk.reduce((s, k) => s + k.anteilAbrechnung, 0)),
    summeRest: hk.every((k) => k.rest != null) ? round2(hk.reduce((s, k) => s + k.rest, 0)) : null,
    summeGesamt: hk.every((k) => k.gesamt != null) ? round2(hk.reduce((s, k) => s + k.gesamt, 0)) : null,
  };
  return res;
}

export function csv(res) {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['Wohnung', 'Kostenart', 'Betrag EUR']];
  for (const w of Object.values(res.wohnungen)) {
    for (const p of w.positionen) rows.push([w.name, p.name, p.betrag.toFixed(2).replace('.', ',')]);
    rows.push([w.name, 'Summe', w.summe.toFixed(2).replace('.', ',')], [w.name, 'Vorauszahlungen', w.zahlungen.toFixed(2).replace('.', ',')], [w.name, 'Nachzahlung(+)/Guthaben(-)', w.saldo.toFixed(2).replace('.', ',')]);
  }
  rows.push([], ['Zahlung an Bruder', 'Kostenart', 'OG+DG EUR', 'Gesamtrechnung EUR', 'Rest EG+UG EUR']);
  for (const z of res.bruder.zeilen) rows.push(['', z.name, z.ogdg.toFixed(2).replace('.', ','), z.gesamt == null ? '' : z.gesamt.toFixed(2).replace('.', ','), z.rest == null ? '' : z.rest.toFixed(2).replace('.', ',')]);
  rows.push(['', 'Summe', res.bruder.summeOgDg.toFixed(2).replace('.', ',')]);
  return '\ufeff' + rows.map((r) => r.map(q).join(';')).join('\n');
}
