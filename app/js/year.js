// Zu welchem Steuerjahr gehört ein Beleg? In der Einnahmenüberschussrechnung zählt der Tag der Zahlung (§ 11 EStG).
// Ausnahme: Regelmäßige Zahlungen wie Miete, die bis zu zehn Tage vor oder nach dem Jahreswechsel
// gezahlt und fällig sind, gehören in das Jahr, für das sie sind.

/** taxYear steht nur im Beleg, wenn es vom Jahr des Zahlungsdatums abweicht. */
export const taxYear = (r) => String(r.taxYear ?? r.date.slice(0, 4));

/** Das andere Jahr, das bei einer regelmäßigen Zahlung an diesem Tag in Frage kommt, sonst null. */
export function otherYear(date) {
  if (!date) return null;
  const year = Number(date.slice(0, 4));
  const day = date.slice(5);
  if (day >= '12-22') return year + 1;
  if (day <= '01-10') return year - 1;
  return null;
}

/** An der Kasse oder nachweislich schon bezahlt. */
export const isPaidNow = (text) => /girocard|kontaktlos|r[üu]ckgeld|gegeben|\bbar\b|barzahlung|kartenzahlung|\bvisa\b|mastercard|paypal|bezahlt|dankend erhalten/i.test(text);

/** Rechnung vom Jahresende ohne Hinweis auf eine Zahlung: Sie kann erst im neuen Jahr bezahlt worden sein. */
export function maybePaidLater(text, date) {
  return Boolean(date) && date.slice(5) >= '11-01' && /rechnung/i.test(text) && !isPaidNow(text);
}
