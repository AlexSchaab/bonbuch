import test from 'node:test';
import assert from 'node:assert/strict';
import { findKnown, findVatIds, mergeReadings, parseAmount, parseReceipt } from '../app/js/parse.js';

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

// Lesefehler nach einer echten Meldung, mit erfundenem Händler und erfundenen Beträgen.
const MISREAD = `M Bon-ID
FL Baumarkt GmbH & Co, KG
E-Mail :musterstadt®abu ‚de
Zwischensumme in € 125,00
Endsumme in € 119 00
‚
girocard 119,00
je Endsumme enthält an MwSt
19700 % Mwst B 100,00 19,00
USt-IdNr.: DE 136695976
Jetzt die heyABU App laden
Auf Wiedersehen in Ihrem ABU Markt!
Datum 12.05.2026`;
check('Lesefehler bei Logo, Komma und Steuersatz werden ausgeglichen', MISREAD, {
  merchant: 'ABU Baumarkt GmbH & Co. KG', gross: 11900, grossCertain: true, checked: true, vat: { 19: 1900, 7: null }, date: '2026-05-12',
});
check('Händlername ohne Lesefehler bleibt trotz anderer Webadresse', 'Karl Muster GmbH\nwww.shop.de\nSUMME 5,00', { merchant: 'Karl Muster GmbH' });
check('Papierrand vor dem Namen', 'Fa ABU Baumarkt GmbH\nwww.abu.de\nABU\nABU', { merchant: 'ABU Baumarkt GmbH' });
check('Rabattzeile ist keine Mehrwertsteuer', 'Laden\n7% Rabatt 100,00 7,00\nSUMME 93,00', { vat: { 19: null, 7: null }, checked: false });
check('nur ein Steuersatz gelesen: Gesamtbetrag bleibt', 'Laden\nSUMME 30,69\nA 19,0% 16,80 3,19 19,99', { gross: 3069, checked: false, vat: { 19: 319, 7: null } });

test('Zwei Lesungen ergänzen sich', () => {
  const a = parseReceipt('Laden GmbH\nSUMME 11,90\n01.02.2026', T);
  const b = parseReceipt('Ladn\nSUMME 11,90\n19 % MwSt 10,00 1,90', T);
  assert.deepEqual(mergeReadings(a, b), { merchant: 'Laden GmbH', date: '2026-02-01', dates: ['2026-02-01'], gross: 1190, grossCertain: true, vat: { 19: 190, 7: null }, checked: true });
});
test('Umsatzsteuer-ID nur mit richtiger Prüfziffer', () => {
  assert.deepEqual(findVatIds('USt-IdNr.: DE 136695976, DE136695977'), ['136695976']);
});
test('Bekannter Händler wird übernommen, die eigene ID auf fremden Rechnungen nicht', () => {
  const saved = [{ merchant: 'ABU Baumarkt', category: 'Material und Waren', type: 'expense', text: 'DE 136695976', createdAt: '1' }];
  assert.equal(findKnown(MISREAD, saved).category, 'Material und Waren');
  assert.equal(findKnown('Andere Firma\nDE 136695976', saved), null);
  assert.equal(findKnown(MISREAD, []), null);
});
check('verlesene zweite Summenzeile wird durch die Steuer überstimmt', 'Laden\nSUMME 119,00\nSUMME 719,00\n19 % MwSt 100,00 19,00', { gross: 11900, checked: true });
check('Steuer in eigener Zeile bestätigt den Betrag', 'Druckerei\nNetto 100,00\nzzgl. 19% MwSt 19,00\nGesamtbetrag 119,00', { gross: 11900, checked: true });
check('Daten aus zwei Jahren werden beide gemeldet', 'Versicherung\nDatum 03.01.2026\nZeitraum 01.12.2025 bis 31.12.2025\nSUMME 5,00', { date: '2026-01-03', dates: ['2026-01-03', '2025-12-01'] });
