// Auswertung von OCR-/PDF-Text: Zähler-Fotos und Rechnungen (reine Funktionen, mit Tests)

const num = (s) => Number(String(s).replace(/\./g, '').replace(',', '.'));
const nv = (s) => Number(String(s).replace(/\s/g, '').replace(',', '.'));

export function typUndEinheit(text) {
  const t = text.toLowerCase();
  if (/(wärme|waerme|heat|mwh|\bgj\b|wmz)/.test(t)) return { typ: 'waerme', einheit: /mwh/.test(t) ? 'MWh' : /gj/.test(t) ? 'GJ' : 'kWh', sicher: true };
  if (/m\s?[³3]|m\^3|cbm/.test(t) && !/kwh/.test(t)) {
    const warm = /(warm|\bww\b|hot|\b60\s?°|\b90\s?°)/.test(t);
    const kalt = /(kalt|\bkw\b|cold|\b30\s?°)/.test(t);
    return { typ: warm && !kalt ? 'warmwasser' : 'kaltwasser', einheit: 'm³', sicher: warm !== kalt };
  }
  if (/kwh/.test(t)) return { typ: 'strom', einheit: 'kWh', sicher: false };
  return { typ: null, einheit: null, sicher: false };
}

export function parseZaehlerFoto(text, bekannte = [], letzterStand = () => null) {
  const clean = text.replace(/[Oo](?=\d)|(?<=\d)[Oo]/g, '0');
  const ziffernfolgen = [...clean.matchAll(/\d[\d ]{2,}\d(?:[.,]\d{1,4})?|\d{3,}(?:[.,]\d{1,4})?/g)].map((m) => m[0].replace(/ (?=\d)/g, '')).filter(Boolean);
  const nrKand = ziffernfolgen.filter((s) => /^\d{6,14}$/.test(s));
  let zaehler = null, nr = null;
  for (const k of nrKand) {
    const z = bekannte.find((b) => b.nr && (k === b.nr.replace(/\D/g, '') || k.endsWith(b.nr.replace(/\D/g, '')) || b.nr.replace(/\D/g, '').endsWith(k)));
    if (z) { zaehler = z; nr = k; break; }
  }
  const ctx = typUndEinheit(clean);
  if (zaehler) { ctx.typ = zaehler.typ; ctx.einheit = zaehler.einheit; ctx.sicher = true; }
  if (!nr) nr = nrKand.sort((a, b) => b.length - a.length)[0] || null;
  const standKand = ziffernfolgen.filter((s) => s.replace(/\D/g, '') !== nr && /^\d{1,8}([.,]\d{1,4})?$/.test(s)).map((s) => ({ raw: s, wert: nv(s) }));
  const last = zaehler ? letzterStand(zaehler) : null;
  let stand = null, hinweise = [];
  if (standKand.length) {
    const sortiert = [...standKand].sort((a, b) => (last != null ? Math.abs(a.wert - last) - Math.abs(b.wert - last) : /[.,]/.test(b.raw) - /[.,]/.test(a.raw) || b.raw.length - a.raw.length));
    const plaus = last != null ? sortiert.filter((k) => k.wert >= last) : sortiert;
    stand = (plaus[0] || sortiert[0]).wert;
    if (last != null && stand < last) hinweise.push(`Stand liegt unter dem letzten Stand (${last}).`);
    if (last == null) hinweise.push('Kein früherer Stand zum Plausibilisieren.');
  } else hinweise.push('Kein Zählerstand erkannt – bitte manuell eingeben.');
  return { nr, zaehlerId: zaehler?.id || null, typ: ctx.typ, einheit: ctx.einheit, stand, typSicher: ctx.sicher, kandidaten: standKand.map((k) => k.wert), hinweise };
}

const datum = (s) => { const [t, m, j] = s.split('.'); return `${j}-${m}-${t}`; };

export function parseRechnung(text) {
  const t = text.replace(/\u00a0/g, ' ');
  const low = t.toLowerCase();
  const out = { kostenartHinweis: null, von: null, bis: null, gesamt: null, positionen: [], hinweise: [] };
  const kw = [['wasser', /wasser|abwasser|kanal|schmutzwasser|niederschlag/], ['muell', /müll|abfall|entsorgung/], ['schornstein', /schornstein|kehr|feuerstätten/], ['gas-ww', /erdgas|\bgas\b|gasversorg/], ['strom', /strom|elektr/]];
  for (const [k, re] of kw) if (re.test(low)) { out.kostenartHinweis = k; break; }
  const per = t.match(/(\d{2}\.\d{2}\.\d{4})\s*(?:-|–|—|bis)\s*(\d{2}\.\d{2}\.\d{4})/);
  if (per) { out.von = datum(per[1]); out.bis = datum(per[2]); } else out.hinweise.push('Abrechnungszeitraum nicht erkannt.');
  const betrag = /(-?\d{1,3}(?:\.\d{3})*,\d{2})\s*(?:€|EUR)/g;
  const zeilen = t.split(/\n/);
  let best = null;
  for (const z of zeilen) {
    if (/(gesamt|brutto|zu zahlen|rechnungsbetrag|endbetrag|summe)/i.test(z)) for (const m of z.matchAll(betrag)) { const v = num(m[1]); if (best == null || v > best) best = v; }
  }
  if (best == null) { const alle = [...t.matchAll(betrag)].map((m) => num(m[1])); if (alle.length) best = Math.max(...alle); }
  out.gesamt = best;
  for (const m of t.matchAll(/(\d{1,3}(?:[.,]\d+)?)\s*(m[³3]|kwh)[^\n]{0,40}?[x×*]?\s*(\d+,\d{2,5})\s*(?:€|EUR)?\s*\/?\s*(?:m[³3]|kwh)?/gi)) {
    out.positionen.push({ typ: 'verbrauch', menge: nv(m[1]), einheit: /kwh/i.test(m[2]) ? 'kWh' : 'm³', einzelpreis: nv(m[3]) });
  }
  for (const m of t.matchAll(/(\d+,\d{2,5})\s*(?:€|EUR)?\s*\/\s*(m[³3]|kwh)/gi)) {
    if (!out.positionen.some((p) => p.einzelpreis === nv(m[1]))) out.positionen.push({ typ: 'verbrauch', einheit: /kwh/i.test(m[2]) ? 'kWh' : 'm³', einzelpreis: nv(m[1]) });
  }
  for (const z of zeilen) {
    if (/grund(preis|gebühr|betrag)|bereitstellung/i.test(z)) { const m = [...z.matchAll(betrag)].map((x) => num(x[1])); if (m.length) out.positionen.push({ typ: 'grund', bez: z.trim().slice(0, 40), betrag: m[m.length - 1] }); }
  }
  if (out.gesamt == null) out.hinweise.push('Gesamtbetrag nicht erkannt.');
  out.hinweise.push('Automatisch ausgelesen – bitte alle Werte mit dem Beleg abgleichen.');
  return out;
}
