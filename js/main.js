import * as db from './db.js';
import { cameraAvailable, startCamera, stopCamera, takePhoto } from './camera.js';
import { compareReceipts, findDuplicate, isBetterPhoto } from './duplicate.js';
import { fromZip, toZip } from './export.js';
import { formatBytes, formatDate, formatEuro, formatInput, vatTotal } from './format.js';
import { archiveImage, findPaper, fullImage, loadImage, ocrImage, QUALITIES, sections, sha256 } from './image.js';
import { readAgain, recognize } from './ocr.js';
import { findKnown, mergeReadings, parseAmount, parseReceipt, wasEdited } from './parse.js';
import { buildReport, shareReport } from './report.js';
import { watchUpdates } from './update.js';
import { watchScreen } from './screen.js';
import { describe } from './version.js';
import { isPaidNow, maybePaidLater, otherYear, taxYear } from './year.js';
import { offerInstall } from './install.js';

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
let twinUrl = null;

function message(text) {
  $('message').textContent = text;
  $('message').showPopover?.();
  clearTimeout(message.timer);
  message.timer = setTimeout(() => $('message').hidePopover?.(), 4000);
}
let running = 0; // laufende Aufgaben, solange startet die App nicht neu
const guarded = (fn) => async (...args) => {
  running += 1;
  try { await fn(...args); } catch (e) {
    console.error(e);
    message(e.name === 'QuotaExceededError' ? 'Der Speicher ist voll. Bitte sichern und aufräumen.' : `Fehler: ${e.message}`);
  } finally { running -= 1; }
};

// ---------- Liste, Übersicht, Speicher ----------

async function refresh(freshId) {
  receipts = (await db.allReceipts()).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const years = [...new Set([today().slice(0, 4), String(today().slice(0, 4) - 1), year, ...receipts.map(taxYear)])].sort().reverse();
  $('year').replaceChildren(...years.map((y) => el('option', { value: y, textContent: y, selected: y === year })));
  const shown = receipts.filter((r) => taxYear(r) === year);
  renderList(shown, freshId);
  renderSummary(shown);
  await renderStorage();
}

const calm = matchMedia('(prefers-reduced-motion: reduce)');

/** Zählt einen Betrag sichtbar hoch. Der Endwert steht auch dann, wenn der Browser keine Bilder zeichnet. */
function countTo(node, cents) {
  const from = node.cents ?? 0;
  node.cents = cents;
  clearTimeout(node.timer);
  const finish = () => { node.textContent = formatEuro(cents); };
  if (from === cents || calm.matches) return finish();
  const start = performance.now();
  const step = (now) => {
    if (node.cents !== cents) return;
    const t = Math.min(1, (now - start) / 700);
    if (t < 1) {
      node.textContent = formatEuro(Math.round(from + (cents - from) * (1 - (1 - t) ** 4)));
      requestAnimationFrame(step);
    } else finish();
  };
  requestAnimationFrame(step);
  node.timer = setTimeout(finish, 800);
}

const sum = (list, f = (r) => r.gross) => list.reduce((s, r) => s + f(r), 0);
const groupBy = (list, key) => list.reduce((m, r) => m.set(key(r), [...(m.get(key(r)) ?? []), r]), new Map());
const monthName = (iso) => new Date(`${iso.slice(0, 7)}-01T12:00`).toLocaleDateString('de-DE', iso.startsWith(year) ? { month: 'long' } : { month: 'long', year: 'numeric' });

function renderList(shown, freshId) {
  $('empty').hidden = shown.length > 0;
  $('receipts').replaceChildren(...[...groupBy(shown, (r) => r.date.slice(0, 7))].map(([, list]) => el('section', {},
    el('h2', { textContent: monthName(list[0].date) }),
    el('ul', {}, ...list.map((r) => {
      const button = el('button', { type: 'button', className: r.id === freshId ? 'row fresh' : 'row' },
        el('span', { className: 'day', textContent: r.date.slice(8) }),
        el('span', { className: 'who', textContent: r.merchant || 'Ohne Namen' }),
        el('span', { className: `sum ${r.type}`, textContent: `${r.type === 'income' ? '+' : '−'}${formatEuro(r.gross)}` }),
        el('span', { className: 'meta', textContent: r.category }));
      button.onclick = guarded(async () => openEditor({ receipt: r, image: await db.getImage(r.id), isNew: false }));
      return el('li', {}, button);
    })))));
}

function renderSummary(shown) {
  const income = shown.filter((r) => r.type === 'income');
  const expense = shown.filter((r) => r.type === 'expense');
  const [inTotal, outTotal] = [sum(income), sum(expense)];
  $('heroYear').textContent = year;
  countTo($('heroSurplus'), inTotal - outTotal);
  $('heroIncome').textContent = formatEuro(inTotal);
  $('heroExpense').textContent = formatEuro(outTotal);
  $('ratio').hidden = !(inTotal + outTotal);
  $('ratio').children[0].style.flexGrow = inTotal;
  $('ratio').children[1].style.flexGrow = outTotal;
  $('income').textContent = formatEuro(inTotal);
  $('expense').textContent = formatEuro(outTotal);
  $('surplus').textContent = formatEuro(inTotal - outTotal);
  $('vatIn').textContent = formatEuro(sum(income, vatTotal));
  $('vatOut').textContent = formatEuro(sum(expense, vatTotal));

  const part = (title, type, list) => {
    if (!list.length) return [];
    const groups = [...groupBy(list, (r) => r.category)].map(([name, l]) => ({ name, n: l.length, total: sum(l) })).sort((a, b) => b.total - a.total);
    return [el('table', { className: type },
      el('caption', { textContent: title }),
      el('thead', {}, el('tr', {}, ...['Kategorie', 'Belege', 'Summe'].map((t) => el('th', { scope: 'col', textContent: t })))),
      el('tbody', {}, ...groups.map((g) => {
        const bar = el('i', {});
        bar.style.setProperty('--share', groups[0].total ? g.total / groups[0].total : 0);
        return el('tr', {}, el('td', {}, g.name, bar), el('td', { textContent: String(g.n) }), el('td', { textContent: formatEuro(g.total) }));
      })))];
  };
  $('categories').replaceChildren(...part('Ausgaben nach Kategorie', 'expense', expense), ...part('Einnahmen nach Kategorie', 'income', income));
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
  f.date.max = today();
  f.elements.recurring.value = r.taxYear ? 'yes' : 'no';
  showYear();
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
    togglePreview(false);
  }
  entry.opened = readFields();
  showNet();
  showTwin();
  // Frisch ausgelesene Werte leuchten nacheinander auf, fehlende bleiben markiert.
  f.classList.toggle('scanned', Boolean(isNew && r.scan));
  if (!$('editor').open) $('editor').showModal();
  $('editor').scrollTop = 0;
}

function togglePreview(open = $('previewToggle').getAttribute('aria-expanded') !== 'true') {
  $('previewToggle').setAttribute('aria-expanded', open);
}

function showNet() {
  const f = $('form');
  const gross = parseAmount(f.gross.value);
  const vat = (parseAmount(f.vat19.value) ?? 0) + (parseAmount(f.vat7.value) ?? 0);
  $('net').textContent = gross === null ? '' : `Netto: ${formatEuro(gross - vat)}`;
}

const LABELS = { merchant: 'Händler', date: 'Datum', gross: 'Betrag', vat: 'MwSt', type: 'Art', category: 'Kategorie', note: 'Notiz', taxYear: 'Steuerjahr' };
const show = (field, v) => {
  if (field === 'date') return v ? formatDate(v) : 'leer';
  if (field === 'gross') return v === null ? 'leer' : formatEuro(v);
  if (field === 'vat') return [19, 7].filter((rate) => v[rate] !== null).map((rate) => `${formatEuro(v[rate])} (${rate} %)`).join(' und ') || 'leer';
  if (field === 'type') return v === 'income' ? 'Einnahme' : 'Ausgabe';
  return v || 'leer';
};

function readFields() {
  const f = $('form');
  return {
    type: f.elements.type.value, category: f.category.value, merchant: f.merchant.value.trim(), date: f.date.value,
    gross: parseAmount(f.gross.value), vat: { 19: parseAmount(f.vat19.value), 7: parseAmount(f.vat7.value) }, note: f.note.value.trim(),
    taxYear: f.elements.recurring.value === 'yes' ? otherYear(f.date.value) : null,
  };
}
/** Zeigt das Steuerjahr und fragt nach, wenn es sich nicht eindeutig aus dem Beleg ergibt. */
function showYear() {
  const f = $('form');
  const { receipt: r, isNew } = current;
  const date = f.date.value;
  const other = otherYear(date);
  $('recurringAsk').hidden = !other;
  if (!other) f.elements.recurring.value = 'no';
  $('recurringText').textContent = `Ist das eine regelmäßige Zahlung für ${other}?`;

  const dates = (isNew && !current.dateChosen && r.scan?.erkannt.dates) || [];
  $('dateAsk').hidden = dates.length < 2;
  $('dateAskText').textContent = 'Auf dem Beleg stehen Daten aus verschiedenen Jahren. Wann hast du bezahlt?';
  $('dateChoice').replaceChildren(...dates.map((d) => {
    const button = el('button', { type: 'button', textContent: formatDate(d) });
    button.onclick = () => { f.date.value = d; dateChanged(); };
    return button;
  }));
  $('paidAsk').hidden = !(isNew && !current.dateChosen && dates.length < 2 && r.scan && maybePaidLater(r.text, date));
  $('paidAsk').textContent = `Die Rechnung ist vom ${date && formatDate(date)}. Hast du sie an einem anderen Tag bezahlt? Dann ändere das Zahlungsdatum, denn danach richtet sich das Steuerjahr.`;

  const counts = date && taxYear({ ...readFields() });
  $('yearLine').replaceChildren(...(date ? ['Zählt zum Steuerjahr ', el('b', { textContent: counts })] : []));
}
function dateChanged() {
  current.dateChosen = true;
  $('form').elements.recurring.value = 'no';
  showYear();
  guarded(showTwin)();
}

/** Felder, die seit dem Öffnen von Hand geändert wurden. */
const editedNow = (entry) => Object.entries(readFields()).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(entry.opened[k])).map(([k]) => k);

/** Listet auf, was sich am gespeicherten Beleg ändern würde. Jede Zeile lässt sich ab- oder anwählen. */
function renderChanges(entry, old, fresh) {
  const changes = compareReceipts(old, fresh, editedNow(entry));
  const line = (field, take, ...content) => {
    const box = el('input', { type: 'checkbox', checked: entry.choice[field] ?? take });
    box.dataset.field = field;
    return el('label', {}, box, el('span', {}, ...content));
  };
  const rows = changes.map(({ field, own, take }) => line(field, take,
    el('b', { textContent: LABELS[field] }), el('s', { textContent: show(field, old[field]) }), el('span', { textContent: show(field, fresh[field]) }),
    own ? el('small', { textContent: 'Den alten Wert hast du selbst eingetragen.' }) : ''));
  if (entry.image && entry.twinImage !== undefined) {
    rows.push(line('image', !entry.twinImage || isBetterPhoto(old, fresh), el('b', { textContent: 'Foto' }),
      el('span', { textContent: entry.twinImage ? 'Neues Foto statt des alten verwenden' : 'Foto zum Beleg hinzufügen' })));
  }
  $('twinChanges').replaceChildren(...rows);
  $('twinSame').hidden = changes.length > 0;
  checkChoice();
}
const chosen = () => [...$('twinChanges').querySelectorAll(':checked')].map((box) => box.dataset.field);
function checkChoice() {
  const button = current.mode === 'update' ? $('save') : $('twinOther');
  button.disabled = !chosen().length;
}

/** Übernimmt die angehakten Werte in den gespeicherten Beleg, statt einen zweiten anzulegen. */
async function updateTwin() {
  const { twin: old, receipt: scanned, image } = current;
  const fresh = readFields();
  const fields = chosen().filter((f) => f !== 'image');
  const receipt = { ...old, ...Object.fromEntries(fields.map((f) => [f, fresh[f]])) };
  if (fields.includes('date') && !fields.includes('taxYear')) receipt.taxYear = null;
  if (receipt.date > today()) return message('Das Datum liegt in der Zukunft.');
  if (receipt.gross < (receipt.vat[19] ?? 0) + (receipt.vat[7] ?? 0)) return message('Die Mehrwertsteuer ist höher als der Betrag. Bitte Auswahl prüfen.');
  const byHand = editedNow(current);
  receipt.edited = [...Object.keys(LABELS).filter((f) => !fields.includes(f) && wasEdited(old, f)), ...fields.filter((f) => byHand.includes(f))];
  const newImage = chosen().includes('image');
  if (newImage) Object.assign(receipt, { text: scanned.text, scan: scanned.scan, imageHash: scanned.imageHash });
  const before = Object.fromEntries(fields.map((f) => [f, old[f]]));
  if (newImage) before.imageHash = old.imageHash;
  receipt.history = [...old.history, { changedAt: new Date().toISOString(), before }];
  await db.saveReceipt(receipt, newImage ? { id: old.id, blob: image.blob } : null);
  await closeSaved(receipt, 'Beleg aktualisiert.');
}

async function closeSaved(receipt, text) {
  const moved = taxYear(receipt) !== year;
  year = taxYear(receipt);
  $('editor').close();
  showView('listView');
  await refresh(receipt.id);
  document.querySelector('.fresh')?.scrollIntoView({ block: 'center' });
  message(moved ? `${text} Du siehst jetzt das Jahr ${year}.` : text);
}

/** Erkennt, wenn der neue Beleg schon gespeichert ist, und bietet an, den alten zu verbessern. */
async function showTwin() {
  const f = $('form');
  const entry = current;
  const fresh = { ...entry.receipt, ...readFields() };
  const found = entry.isNew ? findDuplicate(fresh, receipts) : null;
  // Derselbe Bon: Aktualisieren ist die Hauptaktion. Sonst kann es ein zweiter Einkauf sein.
  entry.mode = found?.sure ? 'update' : 'new';
  $('save').textContent = !found ? 'Speichern' : found.sure ? 'Beleg aktualisieren' : 'Als neuen Beleg speichern';
  $('save').formNoValidate = entry.mode === 'update';
  $('save').disabled = false;
  $('twin').hidden = !found;
  if (!found) { entry.twin = null; return; }
  const r = found.receipt;
  $('twinOther').textContent = found.sure ? 'Als eigenen Beleg speichern' : 'Vorhandenen Beleg aktualisieren';
  $('twinTitle').textContent = found.sure ? 'Diesen Bon hast du schon gespeichert' : 'Vielleicht schon gespeichert';
  $('twinText').textContent = `${r.merchant}, ${formatDate(r.date)}, ${formatEuro(r.gross)}.${found.sure ? ''
    : found.other ? ' Uhrzeit oder Belegnummer sind anders, es kann ein zweiter Einkauf sein.' : ' Händler, Datum und Betrag sind gleich.'}`;
  if (entry.twin?.id !== r.id) entry.choice = {};
  renderChanges(entry, r, fresh);
  if (entry.twin?.id === r.id) return;
  entry.twin = r;
  $('twinBox').hidden = true;
  $('twinBox').open = false;
  const image = await db.getImage(r.id);
  if (current !== entry || entry.twin?.id !== r.id) return;
  entry.twinImage = Boolean(image);
  renderChanges(entry, r, { ...entry.receipt, ...readFields() });
  if (!image) return;
  if (twinUrl) URL.revokeObjectURL(twinUrl);
  twinUrl = URL.createObjectURL(image.blob);
  $('twinImage').src = twinUrl;
  $('twinBox').hidden = false;
}

function extractVat(rate) {
  const f = $('form');
  const gross = parseAmount(f.gross.value);
  if (gross === null) return message('Bitte zuerst den Betrag eintragen.');
  f[`vat${rate}`].value = formatInput(Math.round((gross * rate) / (100 + rate)));
  f[`vat${rate === 19 ? 7 : 19}`].value = '';
  showNet();
  guarded(showTwin)();
}

async function saveEditor() {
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
  const fields = readFields();
  const now = new Date().toISOString();
  const byHand = editedNow(current);
  const receipt = { ...old, ...fields, edited: Object.keys(LABELS).filter((k) => wasEdited(old, k) || byHand.includes(k)) };
  if (current.isNew) receipt.createdAt = now;
  else {
    // Frühere Werte bleiben erhalten, damit Änderungen nachvollziehbar sind.
    const before = Object.fromEntries(Object.keys(fields).filter((k) => JSON.stringify(old[k] ?? null) !== JSON.stringify(fields[k])).map((k) => [k, old[k] ?? null]));
    if (Object.keys(before).length) receipt.history = [...old.history, { changedAt: now, before }];
  }
  await db.saveReceipt(receipt, current.isNew ? current.image : null);
  if (current.isNew) navigator.storage?.persist?.().then(renderStorage);
  await closeSaved(receipt, 'Gespeichert.');
}

const emptyReceipt = () => ({
  id: newId(), type: 'expense', category: 'Sonstiges', merchant: '', date: today(),
  gross: null, vat: { 19: null, 7: null }, note: '', taxYear: null, text: '', imageHash: null, history: [],
});

// ---------- Scannen ----------

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** Zeigt das Foto, bevor gerechnet wird, damit sofort etwas zu sehen ist. */
function showScan(bitmap) {
  const canvas = $('scanImage');
  const scale = Math.min(1, 1000 / Math.max(bitmap.width, bitmap.height));
  canvas.width = bitmap.width * scale;
  canvas.height = bitmap.height * scale;
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  $('scanOutline').setAttribute('viewBox', `0 0 ${bitmap.width} ${bitmap.height}`);
  $('scanOutline').firstElementChild.setAttribute('points', '');
  setProgress(0);
}

/** Der Laser steht dort, wo die Texterkennung gerade liest. */
function setProgress(p) {
  $('progress').value = p;
  $('busy').style.setProperty('--p', p);
}

function outlinePaper({ spans }) {
  if (!spans) return;
  const some = spans.filter((_, i) => i % 6 === 0 || i === spans.length - 1);
  const points = [...some.map(([y, from]) => [from, y]), ...some.map(([y, , to]) => [to, y]).reverse()];
  $('scanOutline').firstElementChild.setAttribute('points', points.map((p) => p.map(Math.round).join()).join(' '));
}

async function processImage(bitmap) {
  showScan(bitmap);
  $('busyText').textContent = 'Suche den Bon';
  $('busy').showModal();
  try {
    await pause(60);
    const box = findPaper(bitmap);
    outlinePaper(box);
    await pause(60);
    const original = await fullImage(bitmap);
    const receipt = emptyReceipt();
    let hint = '';
    let turn = 0;
    try {
      $('busyText').textContent = 'Lese den Text';
      const result = await recognize((turn) => sections(ocrImage(bitmap, box, turn)), (p, turn) => {
        if (turn) $('busyText').textContent = 'Schwer lesbar, ich drehe das Foto';
        setProgress(p);
      });
      receipt.text = result.text;
      if (result.confidence >= 60) turn = result.turn;
      let found = parseReceipt(receipt.text, today());
      if (!found.checked) {
        $('busyText').textContent = 'Lese zur Kontrolle noch einmal';
        setProgress(0);
        const second = await readAgain(sections(ocrImage(bitmap, box, result.turn)), setProgress);
        found = mergeReadings(found, parseReceipt(second.text, today()));
        receipt.text += `\n--- Zweite Lesung ---\n${second.text}`;
      }
      // Ausgangswerte bleiben erhalten, damit sich eine schlechte Erkennung später nachvollziehen lässt.
      receipt.scan = {
        foto: [bitmap.width, bitmap.height], ausschnitt: [box.x, box.y, box.width, box.height].map(Math.round),
        sicherheit: Math.round(result.confidence), drehung: result.turn, erkannt: found,
      };
      Object.assign(receipt, { merchant: found.merchant, gross: found.gross, vat: found.vat, date: found.date }, findKnown(receipt.text, receipts, found.merchant));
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
    // Die Fragen stehen weiter unten beim Datum, deshalb schon hier darauf hinweisen.
    const unclear = !$('dateAsk').hidden || !$('paidAsk').hidden || (!$('recurringAsk').hidden && !isPaidNow(receipt.text));
    $('hint').textContent = unclear ? `${hint} Das Steuerjahr ist nicht eindeutig: Sieh dir unten die Frage beim Zahlungsdatum an.` : hint;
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
// Wer gerade ein altes Jahr ansieht, trägt meist einen alten Beleg nach: kein Datum von heute vorgeben.
$('manual').onclick = () => openEditor({ receipt: { ...emptyReceipt(), date: year === today().slice(0, 4) ? today() : null }, image: null, isNew: true });

const submit = guarded(() => (current.mode === 'update' ? updateTwin() : saveEditor()));
$('form').onsubmit = (e) => { e.preventDefault(); submit(); };
$('twinOther').onclick = guarded(() => (current.mode === 'update' ? saveEditor() : updateTwin()));
$('twinChanges').onchange = (e) => { current.choice[e.target.dataset.field] = e.target.checked; checkChoice(); };
$('form').oninput = (e) => {
  if ($('twinChanges').contains(e.target)) return;
  if (e.target.name === 'date') { current.dateChosen = true; $('form').elements.recurring.value = 'no'; }
  showYear();
  e.target.setCustomValidity?.(''); $('form').vat19.setCustomValidity(''); showNet(); guarded(showTwin)();
};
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
let lastDownload = 0;
const download = (blob, name) => {
  lastDownload = Date.now();
  const url = URL.createObjectURL(blob);
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
};
$('exportYear').onclick = guarded(async () => {
  const shown = receipts.filter((r) => taxYear(r) === year);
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

const tabs = [...document.querySelectorAll('[data-view]')];
function showView(id) {
  tabs.forEach((t, i) => {
    if (t.dataset.view !== id) return t.removeAttribute('aria-current');
    t.setAttribute('aria-current', 'page');
    t.parentElement.style.setProperty('--tab', i);
  });
  for (const v of document.querySelectorAll('main > section')) v.hidden = v.id !== id;
  scrollTo(0, 0);
}
for (const tab of tabs) tab.onclick = () => showView(tab.dataset.view);
$('previewToggle').onclick = () => togglePreview();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(console.error);
const version = describe();
$('version').textContent = `Version ${version.number}`;
$('versionShort').textContent = version.number;
$('versionDate').textContent = `${version.date ? `Vom ${version.date}. ` : ''}Neue Versionen lädt die App von selbst.`;

watchScreen((text) => { $('screenInfo').textContent = text; });

const APP_URL = 'https://alexschaab.github.io/bonbuch/';
$('shareLink').onclick = guarded(async () => {
  if (navigator.share) {
    try { await navigator.share({ title: 'Bonbuch', url: APP_URL }); } catch (e) { if (e.name !== 'AbortError') throw e; }
    return;
  }
  await navigator.clipboard.writeText(APP_URL);
  message('Link kopiert.');
});

// Nach einem Neustart durch ein Update geht es dort weiter, wo die Person war.
const before = JSON.parse(sessionStorage.getItem('place') ?? 'null');
sessionStorage.removeItem('place');
if (before) ({ year } = before);
await guarded(refresh)();
if (before) showView(before.view);
offerInstall($, receipts.length > 0);

// Solange die Foto-Auswahl des Systems offen ist, darf nichts neu laden, sonst ginge das Foto verloren.
let picking = false;
for (const input of [$('photo'), $('file'), $('restore')]) {
  input.addEventListener('click', () => { picking = true; });
  for (const end of ['change', 'cancel']) input.addEventListener(end, () => { picking = false; });
}
watchUpdates({
  isIdle: () => !running && !picking && !document.querySelector('dialog[open]') && Date.now() - lastDownload > 60_000,
  notify: message,
  beforeRestart: () => sessionStorage.setItem('place', JSON.stringify({ year, view: document.querySelector('[data-view][aria-current]').dataset.view })),
});
