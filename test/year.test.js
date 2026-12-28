import test from 'node:test';
import assert from 'node:assert/strict';
import { maybePaidLater, otherYear, taxYear } from '../app/js/year.js';

test('Steuerjahr folgt dem Zahlungsdatum, außer es ist abweichend festgelegt', () => {
  assert.equal(taxYear({ date: '2025-12-30' }), '2025');
  assert.equal(taxYear({ date: '2026-01-05', taxYear: null }), '2026');
  assert.equal(taxYear({ date: '2026-01-05', taxYear: 2025 }), '2025');
});
test('zehn Tage vor und nach dem Jahreswechsel', () => {
  for (const [date, other] of [['2025-12-21', null], ['2025-12-22', 2026], ['2025-12-31', 2026], ['2026-01-01', 2025], ['2026-01-10', 2025], ['2026-01-11', null], ['', null], [null, null]]) assert.equal(otherYear(date), other, String(date));
});
test('Rechnung vom Jahresende ohne Zahlung', () => {
  assert.equal(maybePaidLater('Rechnung Nr. 5\nGesamtbetrag 10,00', '2025-12-15'), true);
  assert.equal(maybePaidLater('Rechnung Nr. 5\ngirocard 10,00', '2025-12-15'), false);
  assert.equal(maybePaidLater('Rechnung Nr. 5', '2025-06-15'), false);
  assert.equal(maybePaidLater('Kassenbon\nSUMME 10,00', '2025-12-15'), false);
});
