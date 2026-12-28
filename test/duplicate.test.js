import test from 'node:test';
import assert from 'node:assert/strict';
import { compareReceipts, findDuplicate, findNumbers, isBetterPhoto } from '../app/js/duplicate.js';

const make = (id, text = '', more = {}) => ({ id, merchant: 'ABU Baumarkt GmbH', date: '2026-05-12', gross: 11900, text, ...more });
const BON = 'L\n| Bon-ID\nL 12345678901234567890\nABU Baumarkt GmbH\n4006381333931 Farbe 119,00\n12.05.2026 15:09:38\nÖffnungszeit 08:00';
const saved = make('a', BON);
const find = (r) => { const m = findDuplicate(r, [saved]); return m && [m.sure, m.other]; };

test('Belegnummern', () => {
  assert.deepEqual(findNumbers(BON), ['12345678901234567890']);
  assert.deepEqual(findNumbers('Beleg-Nr. 4711 Kasse 3\nRechnungsnummer: 20260815\nEAN 4006381333931'), ['4711', '20260815']);
  assert.deepEqual(findNumbers('Bon-ID\nMarkt\n12.05.2026 119,00'), []);
});
test('derselbe Bon', () => assert.deepEqual(find(make('b', BON)), [true, false]));
test('derselbe Bon, Betrag, Datum und Händler falsch gelesen', () => assert.deepEqual(find(make('b', BON, { gross: null, date: '2026-05-13', merchant: 'FL' })), [true, false]));
test('derselbe Bon, Nummer verlesen, Uhrzeit gleich', () => assert.deepEqual(find(make('b', BON.replace('L 12345', 'L 72845'), { gross: 1190 })), [true, false]));
test('von Hand eingetragen', () => assert.deepEqual(find(make('b')), [false, false]));
test('gleicher Betrag am selben Tag, andere Uhrzeit', () => assert.deepEqual(find(make('b', '12.05.2026 17:22:01')), [false, true]));
test('gleicher Artikel an einem anderen Tag ist kein Treffer', () => assert.equal(find(make('b', '4006381333931 Farbe 119,00\n14.05.2026 15:09:38', { date: '2026-05-14' })), null));
test('anderer Händler, anderer Betrag oder leer ist kein Treffer', () => {
  assert.equal(find(make('b', '', { merchant: 'Tankstelle' })), null);
  assert.equal(find(make('b', '', { gross: 500 })), null);
  assert.equal(find(make('b', '', { merchant: '', gross: null, date: null })), null);
});
test('der Beleg selbst ist kein Treffer', () => assert.equal(findDuplicate(saved, [saved]), null));

const scan = (gross, checked, sicherheit = 70) => ({ sicherheit, erkannt: { gross, checked } });
const TEXT = 'ABU Baumarkt GmbH\nJetzt die ABU App laden\nIhr ABU Markt';
const misread = make('a', '', { merchant: 'FL Baumarkt GmbH', vat: { 19: null, 7: null }, history: [], scan: scan(11900, false) });
const fresh = make('b', TEXT, { vat: { 19: 1900, 7: null }, scan: scan(11900, true) });
const picks = (old, neu, edited) => Object.fromEntries(compareReceipts(old, neu, edited).map((c) => [c.field, c.take]));

test('bessere Werte sind vorausgewählt', () => assert.deepEqual(picks(misread, fresh), { merchant: true, vat: true }));
test('selbst eingetragene Werte bleiben, auch bei älteren Belegen ohne edited', () => {
  assert.deepEqual(picks({ ...misread, edited: ['merchant'] }, fresh), { merchant: false, vat: true });
  assert.deepEqual(picks({ ...misread, history: [{ before: { merchant: 'X' } }] }, fresh), { merchant: false, vat: true });
});
test('was die Person jetzt einträgt, wird übernommen', () => assert.deepEqual(picks({ ...misread, edited: ['merchant'] }, { ...fresh, note: 'Farbe' }, ['merchant', 'note']), { merchant: true, vat: true, note: true }));
test('schlechterer Scan verbessert nichts, leere Werte ersetzen nie', () => {
  assert.deepEqual(picks({ ...fresh, history: [] }, { ...misread, text: TEXT, gross: 1190, date: '2026-05-13' }), { merchant: false, date: false, gross: false });
  assert.deepEqual(picks(misread, { ...fresh, merchant: '', gross: null, vat: { 19: null, 7: null } }), {});
});
test('besseres Foto', () => {
  assert.equal(isBetterPhoto(misread, fresh), true);
  assert.equal(isBetterPhoto(fresh, misread), false);
  assert.equal(isBetterPhoto(fresh, { ...fresh, scan: scan(11900, true, 72) }), false);
});
