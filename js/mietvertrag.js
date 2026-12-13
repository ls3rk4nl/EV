// Erzeugt einen Wohnraum-Mietvertrag als druckbares HTML-Dokument.
// Eigener Mustertext nach Checkliste (Parteien, Mietsache, Miete/Nebenkosten, Zahlung, Dauer, Kaution,
// Zustand, Reparaturen, Nutzung, Kündigung, Schlussbestimmungen). Keine Rechtsberatung.
const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dd = (s) => (s ? s.split('-').reverse().join('.') : '__________');
const eur = (x) => (x == null || x === '' || Number.isNaN(Number(x)) ? '__________ €' : Number(x).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' }));
const f = (s, n = 24) => (s ? `<b>${h(s)}</b>` : '_'.repeat(n));

export function mietvertragHtml(o) {
  const kalt = Number(o.kaltmiete) || 0, nk = Number(o.nebenkosten) || 0, garage = Number(o.stellplatz) || 0;
  const gesamt = kalt + nk + garage;
  const pauschal = o.nkArt === 'pauschal';
  const befristet = !!o.befristetBis;
  const maxKaution = kalt * 3;
  const kautionHinweis = o.kaution && kalt && Number(o.kaution) > maxKaution ? ` <i>(Achtung: mehr als drei Nettokaltmieten = ${eur(maxKaution)}, nach § 551 BGB unzulässig)</i>` : '';
  const sek = o.kaution ? `${eur(o.kaution)}${kautionHinweis}` : '__________ €';
  const nkText = pauschal
    ? `Neben der Kaltmiete zahlt der Mieter eine <b>Nebenkostenpauschale</b> von ${eur(nk)} monatlich. Mit der Pauschale sind die umlagefähigen Betriebskosten (${h(o.nkUmfang || 'Wasser, Abwasser, Müll, Gebäudeversicherung, Heizung und Warmwasser')}) abgegolten. Eine Abrechnung erfolgt nicht; der Vermieter kann die Pauschale bei gestiegenen Kosten nach § 560 BGB anpassen.`
    : `Neben der Kaltmiete zahlt der Mieter die Betriebskosten nach der Betriebskostenverordnung, soweit sie tatsächlich anfallen (insbesondere Grundsteuer, Wasser und Abwasser, Müllabfuhr, Gebäudeversicherung, allgemeiner Strom, Heizung und Warmwasser, Schornsteinreinigung). Darauf ist eine monatliche <b>Vorauszahlung</b> von ${eur(nk)} zu leisten. Der Vermieter rechnet einmal jährlich über die Betriebskosten ab; verbrauchsabhängige Kosten werden nach Verbrauch, übrige Kosten nach ${h(o.schluessel || 'Wohnfläche oder Personenzahl')} verteilt. Nach Zugang der Abrechnung ist ein Guthaben auszuzahlen oder eine Nachzahlung innerhalb von 30 Tagen zu leisten. Der Vermieter darf die Vorauszahlung nach einer Abrechnung nach § 560 BGB anpassen.`;
  const dauer = befristet
    ? `Das Mietverhältnis beginnt am <b>${dd(o.beginn)}</b> und endet am <b>${dd(o.befristetBis)}</b> ohne Kündigung. Die Befristung ist nach § 575 BGB nur wirksam, wenn der Vermieter dem Mieter bei Vertragsschluss den Grund schriftlich mitteilt: ${f(o.befristungsgrund, 40)}.`
    : `Das Mietverhältnis beginnt am <b>${dd(o.beginn)}</b> und läuft auf unbestimmte Zeit.`;
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Mietvertrag ${h(o.wohnung || '')}</title>
<style>
body{font:12pt/1.45 Georgia,'Times New Roman',serif;max-width:800px;margin:0 auto;padding:24px;color:#000}
h1{text-align:center;font-size:20pt;margin:0 0 4px}.sub{text-align:center;color:#555;margin-bottom:20px}
h2{font-size:12.5pt;margin:20px 0 4px}p{margin:4px 0;text-align:justify}
table{border-collapse:collapse;width:100%;margin:6px 0}td{padding:3px 6px;vertical-align:top}td:last-child{text-align:right;white-space:nowrap}
.sig{display:flex;gap:40px;margin-top:70px}.sig div{flex:1;border-top:1px solid #000;padding-top:4px;font-size:10.5pt}
.hinweis{background:#fff7d6;border:1px solid #e0c040;padding:8px;margin:16px 0;font:10pt sans-serif}
.btn{display:block;margin:0 auto 20px;padding:12px 22px;font:600 15px sans-serif;background:#0a6cff;color:#fff;border:0;border-radius:10px}
@media print{.noprint{display:none}body{padding:0}h2{break-after:avoid}p{orphans:3;widows:3}}
</style></head><body>
<div class="noprint"><button class="btn" onclick="print()">Drucken / Als PDF sichern</button>
<div class="hinweis"><b>Muster, keine Rechtsberatung.</b> Aufbau angelehnt an das unverbindliche Muster von immoverkauf24, Text umformuliert und ergänzt. Alle Angaben prüfen. Unwirksame Klauseln (etwa zu Schönheitsreparaturen, Kleinreparaturen oder Kündigungsverzicht) machen Teile des Vertrags unwirksam. Vor Verwendung bei einer Neuvermietung durch eine Fachperson (Mieterverein, Haus &amp; Grund, Anwalt) prüfen lassen. Unterstriche = noch von Hand auszufüllen.</div></div>
<h1>Mietvertrag für Wohnraum</h1><div class="sub">Vermieter &ndash; Mieter</div>
<p>zwischen</p>
<p><b>Vermieter:</b> ${f(o.vermieter)}, ${f(o.vermieterAnschrift, 30)}${o.vermieterKontakt ? ', ' + h(o.vermieterKontakt) : ''}<br>&ndash; nachfolgend &bdquo;Vermieter&ldquo; &ndash;</p>
<p>und</p>
<p><b>Mieter:</b> ${f(o.mieter)}, bisherige Anschrift: ${f(o.mieterAnschrift, 30)}${o.mieterKontakt ? ', ' + h(o.mieterKontakt) : ''}<br>&ndash; nachfolgend &bdquo;Mieter&ldquo; (bei mehreren Personen gemeinsam und als Gesamtschuldner) &ndash;</p>
<p>wird folgender Mietvertrag geschlossen:</p>

<h2>§ 1 Mietsache</h2>
<p>Vermietet wird im Haus ${f(o.objektAdresse, 30)} die Wohnung <b>${h(o.wohnung || '')}</b> (${f(o.lage, 12)}) mit ${f(o.zimmer, 3)} Zimmer(n), Wohnfläche ca. ${f(o.flaeche, 6)} m². Zur Wohnung gehören: ${f(o.zubehoer, 30)}${o.stellplatzText ? '. Mitvermietet wird: ' + h(o.stellplatzText) : ''}.</p>
<p>Die Wohnung wird ausschließlich zu Wohnzwecken vermietet. Dem Mieter werden ${f(o.schluessel_anzahl, 3)} Schlüssel übergeben. Weitere Schlüssel dürfen nur mit Zustimmung des Vermieters angefertigt werden. Bei Verlust eines Schlüssels zur Haustür kann der Vermieter die Schließanlage auf Kosten des Mieters ersetzen lassen, soweit der Mieter den Verlust zu vertreten hat.</p>

<h2>§ 2 Miete und Nebenkosten</h2>
<table>
<tr><td>Monatliche Kaltmiete</td><td>${eur(kalt)}</td></tr>
${garage ? `<tr><td>Stellplatz/Garage</td><td>${eur(garage)}</td></tr>` : ''}
<tr><td>${pauschal ? 'Nebenkostenpauschale' : 'Betriebskostenvorauszahlung'}</td><td>${eur(nk)}</td></tr>
<tr><td><b>Gesamtmiete monatlich</b></td><td><b>${eur(gesamt)}</b></td></tr></table>
<p>${nkText}</p>
<p>Mieterhöhungen richten sich nach den §§ 557 ff. BGB (Zustimmung zur ortsüblichen Vergleichsmiete, Modernisierungsmieterhöhung), soweit keine Staffel- oder Indexmiete vereinbart ist. ${h(o.mieterhoehung || '')}</p>

<h2>§ 3 Zahlung</h2>
<p>Die Gesamtmiete ist monatlich im Voraus, spätestens bis zum <b>dritten Werktag</b> des Monats, auf folgendes Konto zu überweisen: Kontoinhaber ${f(o.kontoinhaber || o.vermieter, 20)}, Bank ${f(o.bank, 16)}, IBAN ${f(o.iban, 28)}. Maßgeblich ist der Eingang auf dem Konto des Vermieters. Bei Zahlungsverzug gelten die gesetzlichen Verzugsregeln.</p>

<h2>§ 4 Mietdauer und Meldepflicht</h2>
<p>${dauer}</p>
<p>${befristet ? 'Das Recht zur außerordentlichen Kündigung bleibt unberührt.' : 'Für die Kündigung gelten die gesetzlichen Vorschriften der §§ 573 ff. BGB.'} Kündigungen bedürfen der Schriftform. Der Mieter meldet sich innerhalb einer Woche nach Einzug bei der Meldebehörde an. Der Vermieter haftet nicht dafür, dass die Räume vom Vormieter nicht rechtzeitig geräumt werden, sofern ihn daran kein Verschulden trifft.</p>

<h2>§ 5 Mietsicherheit</h2>
<p>Der Mieter leistet zu Beginn des Mietverhältnisses eine Mietsicherheit von ${sek}, höchstens drei Nettokaltmieten. Er darf sie in drei gleichen Monatsraten zahlen, die erste Rate zu Mietbeginn. Möglich sind Überweisung/Barzahlung, ein verpfändetes Kautionssparbuch oder eine Bürgschaft. Der Vermieter legt Geldbeträge getrennt von seinem Vermögen verzinslich an (§ 551 BGB). Bei Verkauf des Hauses haftet der Erwerber für die Rückzahlung, sobald er den Erhalt der Kaution bestätigt hat. Nach Ende des Mietverhältnisses und Rückgabe der Wohnung wird die Kaution nach angemessener Prüfungsfrist abgerechnet; für eine noch ausstehende Betriebskostenabrechnung darf ein angemessener Teil einbehalten werden.</p>

<h2>§ 6 Zustand der Mieträume</h2>
<p>Der Mieter übernimmt die Wohnung im Zustand der Übergabe. Der Zustand wird in einem Übergabeprotokoll festgehalten, das Bestandteil dieses Vertrags ist. ${o.zustand ? 'Vereinbart ist außerdem: ' + h(o.zustand) : ''}</p>

<h2>§ 7 Schönheitsreparaturen</h2>
<p>${h(o.schoenheit || 'Wird die Wohnung renoviert oder renovierungsfrei übergeben, führt der Mieter notwendige Schönheitsreparaturen während der Mietzeit fachgerecht und in mittlerer Art und Güte selbst aus oder lässt sie ausführen, soweit sie durch seinen vertragsgemäßen Gebrauch erforderlich werden (Streichen oder Tapezieren von Wänden und Decken, Streichen der Innentüren, Heizkörper, Heizrohre sowie Außentüren und Fenster von innen). Starre Fristen gelten nicht; maßgeblich ist der tatsächliche Renovierungsbedarf. Wird die Wohnung unrenoviert übergeben, ist hierzu eine gesonderte Vereinbarung mit angemessenem Ausgleich zu treffen.')}</p>

<h2>§ 8 Instandhaltung, Obhutspflichten, Rauchwarnmelder</h2>
<p>Der Mieter behandelt Wohnung und gemeinschaftliche Einrichtungen pfleglich und sorgt für ausreichendes Heizen und Lüften sowie Frostschutz. Schäden am Haus oder in der Wohnung meldet er dem Vermieter unverzüglich; bei verspäteter Meldung haftet er für Folgeschäden. Er haftet für schuldhaft verursachte Schäden, auch durch Angehörige, Untermieter, Handwerker und Besucher, die er in die Wohnung lässt. Beseitigt er von ihm zu vertretende Schäden trotz schriftlicher Aufforderung und angemessener Frist nicht, darf der Vermieter dies auf Kosten des Mieters veranlassen. Die Betriebsbereitschaft vorhandener Rauchwarnmelder darf der Vermieter selbst oder durch Dritte sicherstellen; die Wartungskosten sind umlagefähige Betriebskosten.</p>

<h2>§ 9 Benutzung der Mietsache</h2>
<p>Der Mieter nutzt die Räume ausschließlich zu Wohnzwecken. Andere Nutzungen sowie bauliche Veränderungen, Einbauten und Installationen bedürfen der schriftlichen Zustimmung des Vermieters. Genehmigte Veränderungen sind auf Verlangen bei Auszug zurückzubauen; Dübellöcher sind fachgerecht zu verschließen. Einrichtungen, die der Mieter einbringt und mitnehmen will, bietet er zunächst dem Vermieter zur Übernahme gegen angemessene Entschädigung an. Untervermietung und Überlassung an Dritte (außer Besuch) bedürfen der schriftlichen Zustimmung. Haustiere: ${h(o.haustiere || 'Kleintiere in üblicher Zahl dürfen ohne Zustimmung gehalten werden, wenn Wohnung und Nachbarn nicht beeinträchtigt werden. Hunde und Katzen bedürfen der Zustimmung des Vermieters.')}</p>

<h2>§ 10 Kleinreparaturen, Erhaltungs- und Modernisierungsmaßnahmen</h2>
<p>Der Mieter trägt die Kosten kleiner Instandhaltungen an Gegenständen, die seinem häufigen Zugriff ausgesetzt sind (Installationen für Wasser, Strom und Gas, Heiz- und Kocheinrichtungen, Fenster- und Türverschlüsse, Rollläden, Jalousien, Fensterläden, Markisen), jedoch nur bis ${eur(o.kleinrep || 100)} je Einzelfall und höchstens ${eur(o.kleinrepJahr || 300)} bzw. 8 % der Jahreskaltmiete pro Jahr. Der Mieter duldet Erhaltungsmaßnahmen (§ 555a BGB) und Modernisierungsmaßnahmen (§§ 555b ff. BGB) nach den gesetzlichen Regeln.</p>

<h2>§ 11 Betreten der Wohnung</h2>
<p>Der Vermieter oder ein Beauftragter darf die Wohnung aus wichtigem Grund (z. B. Ablesung von Messgeräten, Reparaturen, Prüfung des Zustands) nach rechtzeitiger Ankündigung betreten. In Notfällen ist das jederzeit zulässig.</p>

<h2>§ 12 Mehrere Mieter</h2>
<p>Mehrere Mieter haften als Gesamtschuldner. Erklärungen, die das Mietverhältnis berühren, sind von und gegenüber allen Mietern abzugeben. Die Mieter bevollmächtigen sich gegenseitig, Erklärungen des Vermieters (auch Kündigungen) entgegenzunehmen, bis die Vollmacht schriftlich widerrufen wird. Eine Kündigung durch den Mieter und ein Aufhebungsvertrag erfordern die Mitwirkung aller Mieter.</p>

<h2>§ 13 Hausordnung</h2>
<p>Die Hausordnung${o.hausordnung === false ? '' : ' (Anlage)'} ist Bestandteil des Vertrags. Der Mieter beachtet sie und achtet auf Rücksicht gegenüber den übrigen Hausbewohnern.</p>

<h2>§ 14 Heizung, Zähler und Verbrauchserfassung</h2>
<p>Verbrauchsabhängig abgerechnet werden Kaltwasser, Warmwasser, Heizung und Strom, soweit Zähler vorhanden sind. Der Mieter ermöglicht Ablesungen und den Zugang zu den Zählern.</p>

<h2>§ 15 Beendigung des Mietverhältnisses</h2>
<p>Der Mieter gibt die Wohnung geräumt, gereinigt und mit allen Schlüsseln (auch selbst beschafften) zum vereinbarten Termin zurück; über die Rückgabe wird ein Protokoll erstellt. Bei Auszug lässt er die Zählerstände ablesen und übergibt dem Vermieter das Ablesungsprotokoll. Bauliche Veränderungen sind auf Verlangen zurückzubauen. Bei schuldhaften Schäden ersetzt der Mieter den Schaden unter Abzug der üblichen Abnutzung.</p>

<h2>§ 16 Haftung des Vermieters</h2>
<p>Für anfängliche Mängel haftet der Vermieter nur bei Verschulden. Für Schäden an Leben, Körper und Gesundheit haftet er nach den gesetzlichen Vorschriften; im Übrigen haftet er bei einem dem Mieter bei Vertragsschluss bekannten Mangel nur, wenn er ihn arglistig verschwiegen hat.</p>

<h2>§ 17 Antenne, Breitband</h2>
<p>Ist eine gemeinschaftliche Empfangsanlage vorhanden, nutzt der Mieter sie und trägt die anteiligen Betriebskosten. Fehlt sie, bedarf eine eigene Außenantenne der vorherigen Zustimmung des Vermieters und ist fachgerecht anzubringen.</p>

<h2>§ 18 Schriftform, Salvatorische Klausel</h2>
<p>Mündliche Nebenabreden bestehen nicht. Änderungen und Ergänzungen bedürfen der Schriftform. Ist eine Bestimmung unwirksam, bleibt der übrige Vertrag wirksam; an die Stelle der unwirksamen tritt die Regelung, die dem wirtschaftlich Gewollten am nächsten kommt.</p>

<h2>§ 19 Individuelle Vereinbarungen</h2>
<p>${o.sonstiges ? h(o.sonstiges) : '<br>'.repeat(1) + '_'.repeat(70) + '<br><br>' + '_'.repeat(70)}</p>
<p>Anlagen: Übergabeprotokoll, Hausordnung${o.anlagen ? ', ' + h(o.anlagen) : ''}.</p>

<p style="margin-top:28px">${f(o.ort, 14)}, den ${f(o.vertragsdatum ? dd(o.vertragsdatum) : '', 12)}</p>
<div class="sig"><div>Vermieter${o.vermieter ? ': ' + h(o.vermieter) : ''}</div><div>Mieter${o.mieter ? ': ' + h(o.mieter) : ''}</div></div>
</body></html>`;
}
