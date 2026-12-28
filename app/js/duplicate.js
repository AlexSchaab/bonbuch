// Erkennt, ob ein Beleg schon gespeichert ist. Verglichen wird, was auf jedem Bon steht:
// Belegnummer, Uhrzeit auf die Sekunde, Datum, Betrag und Händler.
// Strichcodes der Artikel (EAN) helfen nicht: Sie stehen auf jedem Bon mit demselben Artikel.

import { isBetterName, wasEdited } from './parse.js';

const LABEL = /\b(?:bon|beleg|rechnungs?|quittungs?|transaktions?)[\s-]*(?:id|nr|nummer)\b\.?/i;

/** Belegnummern: Ziffern hinter „Bon-ID“, „Rechnungsnummer“ und so weiter oder in den zwei Zeilen darunter. */
export function findNumbers(text) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const numbers = lines.flatMap((line, i) => {
    const label = LABEL.exec(line);
    if (!label) return [];
    for (const part of [line.slice(label.index + label[0].length), lines[i + 1] ?? '', lines[i + 2] ?? '']) {
      const found = part.match(/(?<![\d.,:])\d{4,}(?![.,:]?\d)/g);
      if (found) return found.slice(0, 1);
    }
    return [];
  });
  return [...new Set(numbers)];
}

const findTimes = (text) => [...new Set(text.match(/(?<![\d:])(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?![\d:])/g) ?? [])];
const shared = (a, b) => a.some((x) => b.includes(x));
const words = (s) => s.toLowerCase().split(/[^\p{L}\d]+/u).filter((w) => w.length >= 3 && !/^(gmbh|ohg|gbr|markt|und|der|die|das)$/.test(w));

/**
 * Sucht zu einem neuen Beleg den schon gespeicherten.
 * sure: derselbe Bon. Sonst stimmen nur Händler, Datum und Betrag,
 * und other sagt, dass Uhrzeit oder Belegnummer für einen zweiten Einkauf sprechen.
 */
export function findDuplicate(receipt, receipts) {
  const text = receipt.text ?? '';
  const [numbers, times] = [findNumbers(text), findTimes(text)];
  const matches = receipts.filter((r) => r.id !== receipt.id).flatMap((r) => {
    const [n, t] = [findNumbers(r.text ?? ''), findTimes(r.text ?? '')];
    const date = Boolean(receipt.date) && r.date === receipt.date;
    const gross = receipt.gross !== null && r.gross === receipt.gross;
    const merchant = shared(words(receipt.merchant), words(r.merchant));
    const longNumber = numbers.some((x) => x.length >= 12 && n.includes(x));
    // Zwei übereinstimmende Merkmale müssen zusammenkommen, falls eines verlesen wurde.
    const sure = longNumber
      || (shared(times, t) && date && (gross || merchant))
      || (shared(numbers, n) && merchant && (date || gross));
    if (!sure && !(date && gross && merchant)) return [];
    const differs = (a, b) => a.length > 0 && b.length > 0 && !shared(a, b);
    return [{ receipt: r, sure, other: !sure && (differs(times, t) || differs(numbers, n)) }];
  });
  const rank = (m) => (m.sure ? 2 : 0) + (m.other ? 0 : 1);
  return matches.sort((a, b) => rank(b) - rank(a))[0] ?? null;
}

const filled = (field, v) => (field === 'vat' ? v[19] !== null || v[7] !== null : (v ?? '') !== '');

/**
 * Was der neue Scan am gespeicherten Beleg ändern würde. take: Vorschlag, den die Person noch ändern kann.
 * edited: Felder, die sie gerade selbst eingetragen hat.
 */
export function compareReceipts(old, fresh, edited = []) {
  const checked = (r) => Boolean(r.scan?.erkannt.checked) && r.scan.erkannt.gross === r.gross;
  const better = {
    merchant: () => isBetterName(fresh.merchant, old.merchant, fresh.text ?? ''),
    gross: () => checked(fresh) && !checked(old),
    vat: () => checked(fresh) && !checked(old),
    date: () => false,
  };
  const fields = ['merchant', 'date', 'gross', 'vat', ...['type', 'category', 'note', 'taxYear'].filter((f) => edited.includes(f))];
  return fields
    .filter((f) => filled(f, fresh[f]) && JSON.stringify(old[f]) !== JSON.stringify(fresh[f]))
    .map((field) => {
      const own = wasEdited(old, field);
      return { field, own, take: edited.includes(field) || !filled(field, old[field]) || (!own && Boolean(better[field]?.())) };
    });
}

/** Ist das neue Foto besser lesbar? */
export function isBetterPhoto(old, fresh) {
  const [a, b] = [old.scan, fresh.scan];
  if (!a || !b) return false;
  return (b.erkannt.checked && !a.erkannt.checked) || (b.erkannt.checked === a.erkannt.checked && b.sicherheit >= a.sicherheit + 5);
}
