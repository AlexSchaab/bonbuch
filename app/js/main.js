import * as db from './db.js';
import { cameraAvailable, startCamera, stopCamera, takePhoto } from './camera.js';
import { fromZip, toZip } from './export.js';
import { formatBytes, formatDate, formatEuro, formatInput, vatTotal } from './format.js';
import { archiveImage, findPaper, fullImage, loadImage, ocrImage, QUALITIES, sha256 } from './image.js';
import { recognize } from './ocr.js';
import { parseAmount, parseReceipt } from './parse.js';
import { buildReport, shareReport } from './report.js';

const CATEGORIES = {
  expense: ['Material und Waren', 'Bürobedarf', 'Arbeitsmittel', 'Telefon und Internet', 'Software', 'Reisekosten', 'Bewirtung', 'Kfz', 'Miete und Raumkosten', 'Versicherungen und Beiträge', 'Fortbildung', 'Werbung', 'Sonstiges'],
  income: ['Umsatz', 'Sonstige Einnahmen'],
};
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const today = () => new Date().toLocaleDateString('sv-SE');
const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

let receipts = [];
let year = today().slice(0, 4);
let current = null; // geöffneter Beleg: { receipt, image, isNew, original }, original nur direkt nach dem Scan
let previewUrl = null;

function message(text) {
  $('message').textContent = text;
  $('message').showPopover?.();
  clearTimeout(message.timer);
  message.timer = setTimeout(() => $('message').hidePopover?.(), 4000);
}
const guarded = (fn) => async (...args) => {
  try { await fn(...args); } catch (e) {
    console.error(e);
    message(e.name === 'QuotaExceededError' ? 'Der Speicher ist voll. Bitte sichern und aufräumen.' : `Fehler: ${e.message}`);
  }
};

// ---------- Liste, Übersicht, Speicher ----------

async function refresh() {
  receipts = (await db.allReceipts()).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const years = [...new Set([today().slice(0, 4), year, ...receipts.map((r) => r.date.slice(0, 4))])].sort().reverse();
  $('year').replaceChildren(...years.map((y) => el('option', { value: y, textContent: y, selected: y === year })));
  const shown = receipts.filter((r) => r.date.startsWith(year));
  renderList(shown);
  renderSummary(shown);
  await renderStorage();
}

function renderList(shown) {
  $('empty').hidden = shown.length > 0;
  $('receipts').replaceChildren(...shown.map((r) => {
    const button = el('button', { type: 'button', className: 'row' },
      el('span', { className: 'who', textContent: r.merchant || 'Ohne Namen' }),
      el('span', { className: `sum ${r.type}`, textContent: formatEuro(r.type === 'income' ? r.gross : -r.gross) }),
      el('span', { className: 'meta', textContent: `${formatDate(r.date)} · ${r.category}` }));
    button.onclick = guarded(async () => openEditor({ receipt: r, image: await db.getImage(r.id), isNew: false }));
    return el('li', {}, button);
  }));
}

function renderSummary(shown) {
  const sum = (list, f = (r) => r.gross) => list.reduce((s, r) => s + f(r), 0);
  const income = shown.filter((r) => r.type === 'income');
  const expense = shown.filter((r) => r.type === 'expense');
  $('income').textContent = formatEuro(sum(income));
  $('expense').textContent = formatEuro(sum(expense));
  $('surplus').textContent = formatEuro(sum(income) - sum(expense));
  $('vatIn').textContent = formatEuro(sum(income, vatTotal));
  $('vatOut').textContent = formatEuro(sum(expense, vatTotal));
  const groups = Map.groupBy ? Map.groupBy(shown, (r) => `${r.type}|${r.category}`) : shown.reduce((m, r) => {
    const k = `${r.type}|${r.category}`;
    return m.set(k, [...(m.get(k) ?? []), r]);
  }, new Map());
  $('categories').replaceChildren(...[...groups].map(([key, list]) => ({ key, list, total: sum(list) }))
    .sort((a, b) => b.key.localeCompare(a.key) * (a.key.split('|')[0] === b.key.split('|')[0] ? 0 : 1) || b.total - a.total)
    .map(({ key, list, total }) => el('tr', {},
      el('td', { textContent: key.split('|')[1] }),
      el('td', { textContent: key.startsWith('income') ? 'Einnahme' : 'Ausgabe' }),
      el('td', { textContent: String(list.length) }),
      el('td', { textContent: formatEuro(total) }))));
}

async function renderStorage() {
  const images = await db.allImages();
  const bytes = images.reduce((s, i) => s + i.blob.size, 0);
  $('usage').textContent = images.length
    ? `Bilder: ${images.length}, zusammen ${formatBytes(bytes)}, im Schnitt ${formatBytes(bytes / images.length)} pro Beleg.`
    : 'Noch keine Bilder gespeichert.';
  const persisted = await navigator.storage?.persisted?.();
  $('persisted').textContent = persisted
    ? 'Der Browser hat zugesagt, die Daten nicht von sich aus zu löschen.'
    : 'Der Browser darf die Daten bei Platzmangel oder langer Nichtnutzung löschen. Bitte regelmäßig sichern.';
}

// ---------- Beleg bearbeiten ----------

function fillCategories(type, selected) {
  const list = CATEGORIES[type];
  $('category').replaceChildren(...list.map((c) => el('option', { value: c, textContent: c })));
  $('category').value = list.includes(selected) ? selected : list.at(type === 'income' ? 0 : -1);
}

function openEditor(entry) {
  current = entry;
  const { receipt: r, image, isNew } = entry;
  const f = $('form');
  f.reset();
  $('editorTitle').textContent = isNew ? 'Neuer Beleg' : 'Beleg';
  f.elements.type.value = r.type;
  fillCategories(r.type, r.category);
  f.merchant.value = r.merchant;
  f.date.value = r.date ?? '';
  f.gross.value = formatInput(r.gross);
  f.vat19.value = formatInput(r.vat[19]);
  f.vat7.value = formatInput(r.vat[7]);
  f.note.value = r.note;
  $('ocrText').textContent = r.text || 'Kein Text erkannt.';
  $('remove').hidden = isNew;
  $('reportBox').hidden = !image;
  $('reportNote').value = '';
  $('hint').textContent = '';
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = image ? URL.createObjectURL(image.blob) : null;
  $('preview').hidden = !image;
  if (image) {
    $('previewImage').src = previewUrl;
    $('previewSize').textContent = `Archivbild: ${formatBytes(image.blob.size)}`;
  }
  showNet();
  if (!$('editor').open) $('editor').showModal();
}

function showNet() {
  const f = $('form');
  const gross = parseAmount(f.gross.value);
  const vat = (parseAmount(f.vat19.value) ?? 0) + (parseAmount(f.vat7.value) ?? 0);
  $('net').textContent = gross === null ? '' : `Netto: ${formatEuro(gross - vat)}`;
}

function extractVat(rate) {
  const f = $('form');
  const gross = parseAmount(f.gross.value);
  if (gross === null) return message('Bitte zuerst den Betrag eintragen.');
  f[`vat${rate}`].value = formatInput(Math.round((gross * rate) / (100 + rate)));
  f[`vat${rate === 19 ? 7 : 19}`].value = '';
  showNet();
}

async function saveEditor(event) {
  event.preventDefault();
  const f = $('form');
  const amount = (name) => {
    const value = f[name].value.trim() ? parseAmount(f[name].value) : null;
    f[name].setCustomValidity(f[name].value.trim() && (value === null || value < 0) ? 'Bitte einen Betrag wie 12,34 eintragen.' : '');
    return value;
  };
  const [gross, vat19, vat7] = ['gross', 'vat19', 'vat7'].map(amount);
  if (gross !== null && (vat19 ?? 0) + (vat7 ?? 0) > gross) f.vat19.setCustomValidity('Die Mehrwertsteuer ist höher als der Betrag.');
  if (!f.reportValidity()) return;

  const old = current.receipt;
  const fields = {
    type: f.elements.type.value, category: f.category.value, merchant: f.merchant.value.trim(),
    date: f.date.value, gross, vat: { 19: vat19, 7: vat7 }, note: f.note.value.trim(),
  };
  const now = new Date().toISOString();
  const receipt = { ...old, ...fields };
  if (current.isNew) receipt.createdAt = now;
  else {
    // Frühere Werte bleiben erhalten, damit Änderungen nachvollziehbar sind.
    const before = Object.fromEntries(Object.keys(fields).filter((k) => JSON.stringify(old[k]) !== JSON.stringify(fields[k])).map((k) => [k, old[k]]));
    if (Object.keys(before).length) receipt.history = [...old.history, { changedAt: now, before }];
  }
  await db.saveReceipt(receipt, current.isNew ? current.image : null);
  if (current.isNew) navigator.storage?.persist?.().then(renderStorage);
  year = receipt.date.slice(0, 4);
  $('editor').close();
  await refresh();
  message('Gespeichert.');
}

const emptyReceipt = () => ({
  id: newId(), type: 'expense', category: 'Sonstiges', merchant: '', date: today(),
  gross: null, vat: { 19: null, 7: null }, note: '', text: '', imageHash: null, history: [],
});

// ---------- Scannen ----------

async function processImage(bitmap) {
  $('busy').showModal();
  try {
    $('busyText').textContent = 'Bild wird verkleinert';
    $('progress').removeAttribute('value');
    const box = findPaper(bitmap);
    const original = await fullImage(bitmap);
    const receipt = emptyReceipt();
    let hint = '';
    let turn = 0;
    try {
      $('busyText').textContent = 'Text wird erkannt';
      const result = await recognize((turn) => ocrImage(bitmap, box, turn), (p) => { $('progress').value = p; });
      receipt.text = result.text;
      if (result.confidence >= 60) turn = result.turn;
      const found = parseReceipt(receipt.text, today());
      // Ausgangswerte bleiben erhalten, damit sich eine schlechte Erkennung später nachvollziehen lässt.
      receipt.scan = {
        foto: [bitmap.width, bitmap.height], ausschnitt: [box.x, box.y, box.width, box.height].map(Math.round),
        sicherheit: Math.round(result.confidence), drehung: result.turn, erkannt: found,
      };
      Object.assign(receipt, { merchant: found.merchant, gross: found.gross, vat: found.vat, date: found.date });
      const missing = [!found.date && 'Datum', found.gross === null && 'Betrag'].filter(Boolean);
      if (missing.length) hint = `Nicht erkannt: ${missing.join(' und ')}. Bitte ergänzen.`;
      else if (result.confidence < 60) hint = 'Der Text war schwer lesbar. Bitte alle Werte prüfen oder näher und gerade neu fotografieren.';
      else if (!found.grossCertain) hint = 'Der Betrag ist geschätzt, es gab keine klare Summenzeile. Bitte prüfen.';
      else hint = 'Bitte kurz mit dem Bild vergleichen und speichern.';
    } catch (e) {
      console.error(e);
      hint = `${e.message} Bitte die Felder von Hand ausfüllen.`;
    }
    const blob = await archiveImage(bitmap, $('quality').value, box, turn);
    receipt.imageHash = await sha256(blob);
    openEditor({ receipt, image: { id: receipt.id, blob }, isNew: true, original });
    $('hint').textContent = hint;
  } finally {
    bitmap.close();
    $('busy').close();
  }
}

function closeCamera() {
  stopCamera($('video'));
  $('camera').close();
}

$('scan').onclick = guarded(async () => {
  if (!cameraAvailable()) return $('photo').click();
  $('camera').showModal();
  try { await startCamera($('video')); } catch (e) {
    closeCamera();
    message(e.name === 'NotAllowedError' ? 'Kein Zugriff auf die Kamera. Nutze „Bild wählen“.' : `Kamera nicht verfügbar: ${e.message}`);
  }
});
$('shutter').onclick = guarded(async () => {
  const bitmap = await takePhoto($('video'));
  closeCamera();
  await processImage(bitmap);
});
$('cameraClose').onclick = closeCamera;
$('camera').addEventListener('cancel', () => stopCamera($('video')));
document.addEventListener('visibilitychange', () => { if (document.hidden && $('camera').open) closeCamera(); });

for (const input of [$('photo'), $('file')]) {
  input.onchange = guarded(async () => {
    const [file] = input.files;
    input.value = '';
    if (file) await processImage(await loadImage(file));
  });
}
$('pick').onclick = () => $('file').click();
$('cameraPhoto').onclick = () => { closeCamera(); $('photo').click(); };
$('manual').onclick = () => openEditor({ receipt: emptyReceipt(), image: null, isNew: true });

$('form').onsubmit = guarded(saveEditor);
$('form').oninput = (e) => { e.target.setCustomValidity?.(''); $('form').vat19.setCustomValidity(''); showNet(); };
for (const radio of $('form').elements.type) radio.onchange = () => fillCategories(radio.value);
$('extract19').onclick = () => extractVat(19);
$('extract7').onclick = () => extractVat(7);
$('report').onclick = guarded(async () => {
  const f = $('form');
  const files = buildReport({
    receipt: current.receipt,
    corrected: {
      merchant: f.merchant.value, date: f.date.value, gross: parseAmount(f.gross.value),
      vat: { 19: parseAmount(f.vat19.value), 7: parseAmount(f.vat7.value) },
    },
    photo: current.original ?? current.image.blob,
    photoIsOriginal: Boolean(current.original),
    note: $('reportNote').value.trim(),
  });
  const result = await shareReport(files, download);
  if (result === 'downloaded') message('Teilen geht hier nicht. Foto und Textdatei liegen in den Downloads.');
  if (result === 'shared') message('Danke! Du kannst den Beleg jetzt speichern.');
});
$('cancel').onclick = () => $('editor').close();
$('remove').onclick = guarded(async () => {
  if (!confirm('Beleg und Bild endgültig löschen? Das lässt sich nicht rückgängig machen.')) return;
  await db.deleteReceipt(current.receipt.id);
  $('editor').close();
  await refresh();
});

// ---------- Einstellungen und Export ----------

$('year').onchange = guarded(async () => { year = $('year').value; await refresh(); });
const download = (blob, name) => {
  const url = URL.createObjectURL(blob);
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
};
$('exportYear').onclick = guarded(async () => {
  const shown = receipts.filter((r) => r.date.startsWith(year));
  download(await toZip(shown, await db.allImages()), `belege-${year}.zip`);
});
$('backup').onclick = guarded(async () => download(await toZip(receipts, await db.allImages()), `sicherung-${today()}.zip`));
$('restorePick').onclick = () => $('restore').click();
$('restore').onchange = guarded(async () => {
  const [file] = $('restore').files;
  $('restore').value = '';
  if (!file) return;
  const known = new Set((await db.allReceipts()).map((r) => r.id));
  const fresh = fromZip(await file.arrayBuffer()).filter((e) => !known.has(e.receipt.id));
  for (const e of fresh) await db.saveReceipt(e.receipt, e.image);
  await refresh();
  message(`Wiederhergestellte Belege: ${fresh.length}`);
});

$('quality').replaceChildren(...Object.entries(QUALITIES).map(([k, q]) => el('option', { value: k, textContent: `${q.label} (${q.edge} Pixel)` })));
$('quality').value = localStorage.getItem('quality') ?? 'standard';
$('quality').onchange = () => localStorage.setItem('quality', $('quality').value);

for (const tab of document.querySelectorAll('[data-view]')) {
  tab.onclick = () => {
    for (const t of document.querySelectorAll('[data-view]')) t.toggleAttribute('aria-current', t === tab);
    for (const v of document.querySelectorAll('main > section')) v.hidden = v.id !== tab.dataset.view;
  };
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(console.error);
await guarded(refresh)();
