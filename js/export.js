import { formatInput, vatTotal } from './format.js';
import { taxYear } from './year.js';
import { createZip, readZip } from './zip.js';

// Texte, die mit = + - @ beginnen, würde Excel als Formel ausführen.
const cell = (v) => {
  const s = String(v ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[;"\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

const imageName = (r) => `bilder/${r.date}_${r.merchant.replace(/[^\p{L}\d]+/gu, '-').slice(0, 30) || 'Beleg'}_${r.id.slice(0, 8)}.jpg`;

export function toCsv(receipts, imageIds = new Set()) {
  const head = ['Datum', 'Art', 'Händler/Kunde', 'Kategorie', 'Brutto', 'MwSt 19 %', 'MwSt 7 %', 'Netto', 'Notiz', 'Bild', 'Steuerjahr'];
  const rows = [...receipts].sort((a, b) => a.date.localeCompare(b.date)).map((r) => [
    r.date.split('-').reverse().join('.'), r.type === 'income' ? 'Einnahme' : 'Ausgabe', cell(r.merchant), cell(r.category),
    formatInput(r.gross), formatInput(r.vat[19]), formatInput(r.vat[7]), formatInput(r.gross - vatTotal(r)),
    cell(r.note), imageIds.has(r.id) ? cell(imageName(r)) : '', taxYear(r),
  ]);
  return `\ufeff${[head, ...rows].map((r) => r.join(';')).join('\r\n')}\r\n`;
}

export async function toZip(receipts, images) {
  const ids = new Set(images.map((i) => i.id));
  const text = (s) => new TextEncoder().encode(s);
  const files = [
    { name: 'belege.csv', bytes: text(toCsv(receipts, ids)) },
    { name: 'belege.json', bytes: text(JSON.stringify({ version: 1, receipts: receipts.map((r) => ({ ...r, image: ids.has(r.id) ? imageName(r) : null })) }, null, 1)) },
  ];
  const byId = new Map(receipts.map((r) => [r.id, r]));
  for (const i of images) {
    if (byId.has(i.id)) files.push({ name: imageName(byId.get(i.id)), bytes: new Uint8Array(await i.blob.arrayBuffer()) });
  }
  return createZip(files);
}

export function fromZip(buffer) {
  const files = readZip(buffer);
  const json = files.get('belege.json');
  if (!json) throw new Error('In dieser Datei ist keine Sicherung dieser App.');
  return JSON.parse(new TextDecoder().decode(json)).receipts.map(({ image, ...receipt }) => ({
    receipt,
    image: image && files.has(image) ? { id: receipt.id, blob: new Blob([files.get(image)], { type: 'image/jpeg' }) } : null,
  }));
}
