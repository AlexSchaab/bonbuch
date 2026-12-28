import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAmount, parseReceipt } from '../app/js/parse.js';

const T = '2026-12-28';
const check = (name, text, expected) => test(name, () => {
  const r = parseReceipt(text, T);
  for (const [k, v] of Object.entries(expected)) assert.deepEqual(r[k], v, k);
});

test('Beträge', () => {
  for (const [s, c] of [['12,34', 1234], ['1.234,56', 123456], ['1234,5', 123450], ['12', 1200], ['€ 7,00', 700], ['1.234', 123400], ['-3,10', -310], ['abc', null], ['', null]]) assert.equal(parseAmount(s), c, s);
});
check('Supermarkt mit zwei Steuersätzen', `REWE Markt GmbH
Musterweg 1
SUMME EUR 30,69
Geg. BAR EUR 50,00
Rückgeld BAR EUR 19,31
Steuer % Netto Steuer Brutto
A= 19,0% 16,80 3,19 19,99
B= 7,0% 10,00 0,70 10,70
Datum: 12.11.2026`, { merchant: 'REWE Markt GmbH', gross: 3069, grossCertain: true, vat: { 19: 319, 7: 70 }, date: '2026-11-12' });
check('Rechnung: Gesamtbetrag schlägt Zwischensumme', `Druckerei Beispiel
Rechnungsdatum 3. März 2026
Zwischensumme netto 1.000,00
zzgl. 19 % MwSt. 190,00
Gesamtbetrag 1.190,00 EUR`, { gross: 119000, vat: { 19: 19000, 7: null }, date: '2026-03-03' });
check('inkl. MwSt auf der Summenzeile', 'Kiosk\nGesamt inkl. 19% MwSt 11,90\n01.02.26', { gross: 1190, vat: { 19: null, 7: null }, date: '2026-02-01' });
check('Betrag in der Folgezeile', 'Taxi Meier\nZu zahlen\n23,50 €', { gross: 2350, date: null });
check('ohne Summenzeile nur geschätzt', 'Cafe Eck\nKaffee 3,20\nKuchen 4,50\nBar 10,00', { gross: 450, grossCertain: false });
check('Datum in der Zukunft und Unsinn werden ignoriert', 'Laden\n31.02.2026\n01.01.2027\n05.05.2026', { date: '2026-05-05' });
check('leerer Text', '', { merchant: '', gross: null, date: null });
check('Zeichen vom Papierrand und 0 statt O im Namen', '4 0BI Markt Musterstadt E\nSUMME 1,00', { merchant: 'OBI Markt Musterstadt' });
check('Baumarkt: Endsumme in der Folgezeile, Rabatte mit Minus dahinter, Bon-ID oben', `Bon-ID
Baumarkt Beispiel GmbH & Co. KG
Zwischensumme in € 62,63
5% Rabatt 3,13-
Endsumme in €
59,50
Die Endsumme enthält an MwSt
19,00 % MwSt B 50,00 9,50
Datum 12.05.2026`, { merchant: 'Baumarkt Beispiel GmbH & Co. KG', gross: 5950, grossCertain: true, vat: { 19: 950, 7: null }, date: '2026-05-12' });
