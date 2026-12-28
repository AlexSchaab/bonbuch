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
  const candidates = (pattern) => lines.flatMap((line, i) => {
    if (!pattern.test(line) || NOT_TOTAL.test(line)) return [];
    if (TAX.test(line) && !INCLUDING.test(line)) return [];
    let found = amountsIn(line);
    // Betrag steht manchmal in der nächsten Zeile.
    if (!found.length && lines[i + 1] && !TAX.test(lines[i + 1]) && !NOT_TOTAL.test(lines[i + 1])) found = amountsIn(lines[i + 1]);
    return found.length ? [Math.max(...found)] : [];
  }).filter((c) => c > 0);

  for (const pattern of [STRONG, NORMAL, CARD]) {
    const found = candidates(pattern);
    if (found.length) return { gross: Math.max(...found), certain: pattern !== CARD };
  }
  const rest = lines.filter((l) => !/r[üu]ckgeld|gegeben|\bbar\b|wechselgeld/i.test(l)).flatMap(amountsIn).filter((c) => c > 0);
  return { gross: rest.length ? Math.max(...rest) : null, certain: false };
}

function findVat(lines, gross) {
  const vat = { 19: null, 7: null };
  for (const line of lines) {
    for (const rate of [19, 7]) {
      if (vat[rate] !== null || !new RegExp(`(?<![\\d.,])${rate}(?:[.,]0{1,2})?\\s?%`).test(line)) continue;
      const found = amountsIn(line);
      // Steuerbetrag muss zum Netto- oder Bruttobetrag derselben Zeile passen.
      const fits = (t) => found.some((o) => o > t && (Math.abs(t - (o * rate) / 100) <= 2 || Math.abs(t - (o * rate) / (100 + rate)) <= 2));
      let tax = found.find((t) => t > 0 && fits(t)) ?? null;
      if (tax === null && found.length === 1 && TAX.test(line) && !/netto/i.test(line)) [tax] = found;
      if (tax > 0 && (gross === null || tax <= (gross * rate) / (100 + rate) + 2)) vat[rate] = tax;
    }
  }
  return vat;
}

function toIso(y, m, d, today) {
  const year = y < 100 ? 2000 + y : y;
  const date = new Date(Date.UTC(year, m - 1, d));
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  const iso = date.toISOString().slice(0, 10);
  return iso <= today && year >= Number(today.slice(0, 4)) - 11 ? iso : null;
}

function findDate(lines, today) {
  const sorted = [...lines.filter((l) => /datum|date/i.test(l)), ...lines];
  for (const line of sorted) {
    for (const raw of line.match(DATES) ?? []) {
      const p = raw.replace(/\s/g, '').split(/[.\-/]/).map(Number);
      const iso = raw.includes('-') && p[0] > 31 ? toIso(p[0], p[1], p[2], today) : toIso(p[2], p[1], p[0], today);
      if (iso) return iso;
    }
    const m = /\b(\d{1,2})\.?\s*(jan|feb|mär|apr|mai|jun|jul|aug|sep|okt|nov|dez)[a-zä]*\.?\s*(\d{4})\b/i.exec(line);
    if (m) {
      const iso = toIso(Number(m[3]), MONTHS.indexOf(m[2].toLowerCase()) + 1, Number(m[1]), today);
      if (iso) return iso;
    }
  }
  return null;
}

function findMerchant(lines) {
  const head = lines.slice(0, 12);
  // Eine Zeile mit Rechtsform ist fast sicher der Händler.
  for (const line of [...head.filter((l) => /\b(?:gmbh|ag|kg|ohg|ug|gbr|e\.\s?k\.)(?!\p{L})/iu.test(l)), ...head]) {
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

export function parseReceipt(text, today = new Date().toISOString().slice(0, 10)) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const { gross, certain } = findTotal(lines);
  return {
    merchant: findMerchant(lines),
    date: findDate(lines, today),
    gross,
    grossCertain: certain,
    vat: findVat(lines, gross),
  };
}
