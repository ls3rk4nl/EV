// OCR (Tesseract.js, lokal vendored, läuft komplett im Browser – keine Daten an Dritte) + optionale PDF-Textextraktion
import { einst } from './store.js';

const loadScript = (src) => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Skript nicht ladbar: ' + src)); document.head.appendChild(s); });
let worker = null;

export async function vorverarbeiten(file) {
  const bmp = await createImageBitmap(file);
  const f = Math.min(2, 1800 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * f); c.height = Math.round(bmp.height * f);
  const g = c.getContext('2d');
  g.drawImage(bmp, 0, 0, c.width, c.height);
  const im = g.getImageData(0, 0, c.width, c.height), p = im.data;
  let lo = 255, hi = 0;
  for (let i = 0; i < p.length; i += 4) { const y = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]; p[i] = y; if (y < lo) lo = y; if (y > hi) hi = y; }
  const s = 255 / Math.max(1, hi - lo);
  for (let i = 0; i < p.length; i += 4) { const y = Math.max(0, Math.min(255, (p[i] - lo) * s)); p[i] = p[i + 1] = p[i + 2] = y; }
  g.putImageData(im, 0, 0);
  return new Promise((res) => c.toBlob(res, 'image/png'));
}

export async function ocrText(blob, onProgress = () => {}) {
  const endpunkt = einst.get('visionUrl');
  if (endpunkt && einst.get('visionOptIn') === '1') return visionText(blob, endpunkt);
  if (!window.Tesseract) await loadScript('vendor/tesseract/tesseract.min.js');
  if (!worker) {
    const dir = new URL('vendor/tesseract/', document.baseURI).href;
    worker = await window.Tesseract.createWorker('eng', 1, { workerPath: dir + 'worker.min.js', corePath: dir, langPath: dir, gzip: true, logger: (m) => m.progress != null && onProgress(m.status, m.progress) });
  }
  const img = await vorverarbeiten(blob);
  return (await worker.recognize(img)).data.text;
}

// Optional: eigener Vision-Endpunkt (nur wenn Nutzer URL + Opt-in in den Einstellungen setzt)
async function visionText(blob, url) {
  const b64 = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result.split(',')[1]); r.readAsDataURL(blob); });
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + einst.get('visionKey') }, body: JSON.stringify({ image_base64: b64, mime: blob.type, aufgabe: 'Gib den gesamten sichtbaren Text, Zählernummer und Zählerstand (mit Nachkommastellen) als Klartext zurück.' }) });
  if (!r.ok) throw new Error('Vision-Endpunkt Fehler ' + r.status);
  const j = await r.json();
  return j.text || '';
}

export async function pdfText(file) {
  const pdfjs = await import(new URL('../vendor/pdfjs/pdf.min.mjs', import.meta.url).href);
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  let out = '';
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    let y = null;
    for (const it of tc.items) { const ny = it.transform[5]; out += (y != null && Math.abs(ny - y) > 2 ? '\n' : ' ') + it.str; y = ny; }
    out += '\n';
  }
  return out;
}

export async function textAusDatei(file, onProgress) {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    const t = await pdfText(file);
    if (t.replace(/\s/g, '').length > 40) return t;
    throw new Error('PDF enthält keinen auslesbaren Text (Scan). Bitte stattdessen als Foto hochladen.');
  }
  return ocrText(file, onProgress);
}
