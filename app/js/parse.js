// Liest aus dem erkannten Text Händler, Datum, Bruttobetrag und Mehrwertsteuer.
// Alle Beträge sind ganze Cent. Was nicht sicher erkannt wird, bleibt leer.

const AMOUNT = /(?<![\d.,])-?\d{1,3}(?:(?:[. ]\d{3})+|\d*)\s?[.,]\s?\d{2}(?![\d%]|\s?%|[.,]\d)/g;
const DATES = /\b\d{1,2}[.\-/]\s?\d{1,2}[.\-/]\s?(?:\d{4}|\d{2})\b|\b\d{4}-\d{2}-\d{2}\b/g;
const MONTHS = ['jan', 'feb', 'mär', 'apr', 'mai', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dez'];

const STRONG = /zu\s*zahlen|zahlbetrag|gesamt\s*betrag|end\s*betrag|rechnungs\s*betrag|brutto\s*betrag|(?:gesamt|end)\s*summe/i;
const NORMAL = /\bsumme\b|\bgesamt\b|\btotal\b|\bbrutto\b/i;
const CARD = /\bbetrag\b|girocard|kartenzahlung|\bvisa\b|mastercard|\bec[- ]/i;
const NOT_TOTAL = /zwischen|netto|rabatt|r[üu]ckgeld|gegeben|punkte|ersparnis|wechselgeld/i;
const TAX = /mwst|mw\.?\s?st|\bust\b|umsatzsteuer|mehrwertsteuer|steuer/i;
const INCLUDING = /inkl|incl|einschl/i;

export function parseAmount(text) {
  const s = String(text).replace(/[\s€]|EUR/gi, '');
  const m = /^(-?)(\d{1,3}(?:[.,]\d{3})+|\d+)(?:[.,](\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const cents = Number(m[2].replace(/[.,]/g, '')) * 100 + Number((m[3] ?? '').padEnd(2, '0'));
  return m[1] ? -cents : cents;
}

function amountsIn(line) {
  return (line.replace(DATES, ' ').match(AMOUNT) ?? []).map(parseAmount).filter((c) => c !== null);
}

function findTotal(lines) {
  const everywhere = lines.flatMap(amountsIn);
  // „119 00“ statt „119,00“: zählt nur, wenn derselbe Betrag noch einmal sauber im Text steht.
  const withoutComma = (line) => {
    const m = /(?<![\d.,])(\d{1,5}) (\d{2})$/.exec(line.trim());
    const cents = m ? Number(m[1]) * 100 + Number(m[2]) : null;
    return everywhere.includes(cents) ? [cents] : [];
  };
  const candidates = (pattern) => lines.flatMap((line, i) => {
    if (!pattern.test(line) || NOT_TOTAL.test(line)) return [];
    if (TAX.test(line) && !INCLUDING.test(line)) return [];
    let found = amountsIn(line);
    if (!found.length) found = withoutComma(line);
    // Betrag steht manchmal in der nächsten Zeile.
    if (!found.length && lines[i + 1] && !TAX.test(lines[i + 1]) && !NOT_TOTAL.test(lines[i + 1])) found = amountsIn(lines[i + 1]);
    return found.length ? [Math.max(...found)] : [];
  }).filter((c) => c > 0);

  for (const pattern of [STRONG, NORMAL, CARD]) {
    const found = candidates(pattern);
    if (found.length) return { gross: Math.max(...found), certain: pattern !== CARD, all: found };
  }
  const rest = lines.filter((l) => !/r[üu]ckgeld|gegeben|\bbar\b|wechselgeld/i.test(l)).flatMap(amountsIn).filter((c) => c > 0);
  return { gross: rest.length ? Math.max(...rest) : null, certain: false, all: rest };
}

/**
 * Netto und Steuer in einer Zeile, die rechnerisch genau zu 19 oder 7 % passen.
 * Das funktioniert auch, wenn der Steuersatz selbst verlesen wurde („19700 %“).
 */
function findVatPairs(lines) {
  const pairs = {};
  for (const line of lines) {
    if (!(TAX.test(line) || /%/.test(line)) || /rabatt/i.test(line)) continue;
    const found = amountsIn(line);
    for (const rate of [19, 7]) {
      for (const net of found) {
        const tax = found.find((t) => t > 0 && t < net && Math.abs(t - (net * rate) / 100) <= 1);
        if (tax && !pairs[rate]) pairs[rate] = { net, tax };
      }
    }
  }
  return pairs;
}

function findVat(lines, gross, pairs) {
  const vat = { 19: pairs[19]?.tax ?? null, 7: pairs[7]?.tax ?? null };
  const possible = (tax, rate) => gross === null || tax <= (gross * rate) / (100 + rate) + 2;
  for (const line of lines) {
    for (const rate of [19, 7]) {
      if (vat[rate] !== null || !new RegExp(`(?<![\\d.,])${rate}(?:[.,]0{1,2})?\\s?%`).test(line)) continue;
      const found = amountsIn(line);
      // Steuerbetrag muss zum Bruttobetrag derselben Zeile passen, sonst nur, wenn er allein steht.
      let tax = found.find((t) => t > 0 && found.some((o) => o > t && Math.abs(t - (o * rate) / (100 + rate)) <= 2)) ?? null;
      if (tax === null && found.length === 1 && TAX.test(line) && !/netto/i.test(line)) [tax] = found;
      if (tax > 0) vat[rate] = tax;
    }
  }
  for (const rate of [19, 7]) if (vat[rate] !== null && !possible(vat[rate], rate)) vat[rate] = null;
  return vat;
}

function toIso(y, m, d, today) {
  const year = y < 100 ? 2000 + y : y;
  const date = new Date(Date.UTC(year, m - 1, d));
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  const iso = date.toISOString().slice(0, 10);
  return iso <= today && year >= Number(today.slice(0, 4)) - 11 ? iso : null;
}

/** Alle glaubhaften Daten, das wahrscheinlichste zuerst. */
function findDates(lines, today) {
  const found = [];
  const sorted = [...lines.filter((l) => /datum|date/i.test(l)), ...lines];
  for (const line of sorted) {
    for (const raw of line.match(DATES) ?? []) {
      const p = raw.replace(/\s/g, '').split(/[.\-/]/).map(Number);
      const iso = raw.includes('-') && p[0] > 31 ? toIso(p[0], p[1], p[2], today) : toIso(p[2], p[1], p[0], today);
      if (iso) found.push(iso);
    }
    const m = /\b(\d{1,2})\.?\s*(jan|feb|mär|apr|mai|jun|jul|aug|sep|okt|nov|dez)[a-zä]*\.?\s*(\d{4})\b/i.exec(line);
    if (m) {
      const iso = toIso(Number(m[3]), MONTHS.indexOf(m[2].toLowerCase()) + 1, Number(m[1]), today);
      if (iso) found.push(iso);
    }
  }
  return found;
}

function findMerchant(lines) {
  const head = lines.slice(0, 12);
  // Eine Zeile mit Rechtsform ist fast sicher der Händler.
  for (const line of [...head.filter((l) => LEGAL.test(l)), ...head]) {
    const s = line.replace(/^[^\p{L}\d]+|[^\p{L}\d.)]+$/gu, '')
      .replace(/^[\p{L}\d]\s+(?=[\p{L}\d]{2})|\s+[\p{L}\d]$/gu, '') // einzelne Zeichen vom Papierrand
      .replace(/[\s&]+$/u, '') // abgeschnittenes „& Co.“
      .replace(/^O?0(?=\p{Lu}{2})/u, 'O').trim(); // „0BI“ statt „OBI“
    const letters = (s.match(/\p{L}/gu) ?? []).length;
    if (letters < 3 || letters / s.replace(/\s/g, '').length < 0.6) continue;
    if (/^(rechnung|quittung|beleg|bon\b|kassenbon|kundenbeleg|datum|tel|www|herzlich|willkommen)/i.test(s)) continue;
    return s.slice(0, 60);
  }
  return '';
}

/** Name aus Webadresse oder E-Mail, wenn er auch sonst auf dem Beleg steht, etwa im Logo oder Gruß. */
function findBrand(text) {
  const domain = /(?:www\.|[@®©])\s?(?:[a-z\d-]+\.)?([a-zäöü\d-]{3,})\s?[.,‚]\s?(?:de|com|net|eu|shop)\b/i.exec(text)?.[1].toLowerCase();
  if (!domain) return null;
  const spellings = text.match(new RegExp(`${domain}(?![\\p{Ll}])`, 'giu')) ?? [];
  // Mindestens zweimal außerhalb der Adresse, sonst ist es zu unsicher.
  if (spellings.length < 3) return null;
  const count = (s) => spellings.filter((x) => x === s).length;
  return spellings.filter((x) => x !== domain).sort((a, b) => count(b) - count(a))[0] ?? null;
}

const LEGAL = /\b(?:gmbh|ag|kg|ohg|ug|gbr|e\.\s?k\.)(?!\p{L})/iu;

function repairMerchant(name, brand) {
  const clean = name.replace(/\bCo\s?[,.]?\s?KG\b/, 'Co. KG');
  if (!brand) return clean;
  const words = clean.split(' ');
  const at = words.findIndex((w) => w.toLowerCase() === brand.toLowerCase());
  // Papierrand vor dem Namen: „Fa XYZ Baumarkt GmbH“.
  if (at > 0 && words.slice(0, at).every((w) => w.length <= 2)) return words.slice(at).join(' ');
  if (clean.toLowerCase().includes(brand.toLowerCase())) return clean;
  // Logo-Schriftzug verlesen: kurzes erstes Wort in einer Zeile mit Rechtsform.
  if (words.length > 2 && LEGAL.test(clean) && words[0].length <= brand.length + 1 && words[0].length <= 4) return [brand, ...words.slice(1)].join(' ');
  return clean;
}

/** Hat die Person dieses Feld selbst eingetragen? Ältere Belege kennen edited noch nicht. */
export const wasEdited = (receipt, field) => (receipt.edited ?? (receipt.history ?? []).flatMap((h) => Object.keys(h.before))).includes(field);

/** Der bessere Name ist der, dessen erstes Wort öfter auf dem Bon steht: „OBI“ mehrmals, das verlesene „FL“ nie. */
export function isBetterName(name, other, text) {
  const count = (s) => {
    const word = /[\p{L}\d]{2,}/u.exec(s)?.[0];
    return word ? (text.match(new RegExp(`(?<![\\p{L}\\d])${word}(?![\\p{L}\\d])`, 'giu')) ?? []).length : -1;
  };
  return count(name) > count(other);
}

/** Gültige Umsatzsteuer-IDs im Text. Die Prüfziffer (ISO 7064) schließt Lesefehler aus. */
export function findVatIds(text) {
  return [...new Set([...text.matchAll(/\bDE\s?((?:\d\s?){9})(?!\d)/g)].map((m) => m[1].replace(/\s/g, '')).filter((id) => {
    let p = 10;
    for (const digit of id.slice(0, 8)) {
      const s = (Number(digit) + p) % 10 || 10;
      p = (2 * s) % 11;
    }
    return (11 - p) % 10 === Number(id[8]);
  }))];
}

/**
 * Lernt aus gespeicherten Belegen: gleiche Umsatzsteuer-ID heißt gleicher Händler.
 * Der Name muss zusätzlich zum Text passen, weil auf Rechnungen auch die eigene ID stehen kann.
 * read ist der frisch gelesene Name. Den ersetzt nur ein Name, den die Person selbst eingetragen hat
 * oder der besser zum Text passt. Sonst würde ein alter Lesefehler an jeden neuen Beleg vererbt.
 */
export function findKnown(text, receipts, read = '') {
  const ids = findVatIds(text);
  if (!ids.length) return null;
  const lower = text.toLowerCase();
  const changed = (r) => r.history?.at(-1)?.changedAt ?? r.createdAt;
  const match = receipts
    .filter((r) => r.merchant && findVatIds(r.text ?? '').some((id) => ids.includes(id)))
    .filter((r) => {
      const word = r.merchant.toLowerCase().split(/[^\p{L}\d]+/u).find((w) => w.length >= 3);
      return word && lower.includes(word);
    })
    .sort((a, b) => changed(b).localeCompare(changed(a)))[0];
  if (!match) return null;
  const known = { category: match.category, type: match.type };
  if (!read || wasEdited(match, 'merchant') || isBetterName(match.merchant, read, text)) known.merchant = match.merchant;
  return known;
}

/** Je Jahr das erste Datum. Mehr als eines heißt: Das Jahr ist unklar. */
const onePerYear = (dates) => dates.filter((d, i) => dates.findIndex((x) => x.slice(0, 4) === d.slice(0, 4)) === i);

export function parseReceipt(text, today = new Date().toISOString().slice(0, 10)) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  let { gross, certain, all } = findTotal(lines);
  const pairs = findVatPairs(lines);
  const list = Object.values(pairs);
  const vatSum = list.length ? list.reduce((s, p) => s + p.net + p.tax, 0) : null;
  // Netto plus Steuer ergibt den Gesamtbetrag: stärkster Beleg dafür, dass richtig gelesen wurde.
  if (vatSum && (all.includes(vatSum) || (!certain && (gross === null || lines.flatMap(amountsIn).includes(vatSum))))) gross = vatSum;
  const vat = findVat(lines, gross, pairs);
  // Auch ohne Nettobetrag prüfbar, wenn nur ein Steuersatz vorkommt.
  const fits = (rate, other) => vat[rate] !== null && vat[other] === null && Math.abs(vat[rate] - (gross * rate) / (100 + rate)) <= 1;
  const checked = gross !== null && (Math.abs(vatSum - gross) <= list.length || fits(19, 7) || fits(7, 19));
  const dates = findDates(lines, today);
  return {
    merchant: repairMerchant(findMerchant(lines), findBrand(text)),
    date: dates[0] ?? null,
    dates: onePerYear(dates),
    gross,
    grossCertain: certain || checked,
    vat,
    checked,
  };
}

/** Führt zwei Lesungen desselben Fotos zusammen. Rechnerisch bestätigte Beträge haben Vorrang. */
export function mergeReadings(a, b) {
  const score = (r) => (r.checked ? 4 : 0) + (r.grossCertain ? 2 : 0) + (r.gross !== null ? 1 : 0);
  const amounts = score(b) > score(a) ? b : a;
  const same = a.gross !== null && a.gross === b.gross;
  const vat = same ? { 19: a.vat[19] ?? b.vat[19], 7: a.vat[7] ?? b.vat[7] } : amounts.vat;
  const named = [a, b].find((r) => LEGAL.test(r.merchant)) ?? [a, b].find((r) => r.merchant) ?? a;
  return {
    merchant: named.merchant, date: a.date ?? b.date, dates: onePerYear([...a.dates, ...b.dates]), gross: amounts.gross,
    grossCertain: amounts.grossCertain, vat, checked: amounts.checked,
  };
}
