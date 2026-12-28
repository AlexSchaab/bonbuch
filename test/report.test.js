import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, shareReport } from '../app/js/report.js';

const files = buildReport({
  receipt: { id: 'abcdef0123', text: 'SUMME 1,00', scan: { sicherheit: 40 } },
  corrected: { gross: 100 }, photo: new Blob(['x']), photoIsOriginal: true, note: 'Betrag falsch',
});
const stub = (t, props) => {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: props, configurable: true });
  t.after(() => Object.defineProperty(globalThis, 'navigator', before));
};

test('Meldung enthält Foto, Text und Korrektur', async () => {
  assert.deepEqual(files.map((f) => [f.name, f.type]), [['bonbuch-abcdef01.jpg', 'image/jpeg'], ['bonbuch-abcdef01.txt', 'text/plain']]);
  const text = await files[1].text();
  for (const part of ['"sicherheit": 40', '"gross": 100', 'Betrag falsch', 'volle Aufnahme', 'SUMME 1,00']) assert.ok(text.includes(part), part);
});
test('Teilen, Abbrechen und Herunterladen als Ersatz', async (t) => {
  const saved = [];
  const save = (_, name) => saved.push(name);
  stub(t, { canShare: () => true, share: async () => {} });
  assert.equal(await shareReport(files, save), 'shared');
  stub(t, { canShare: () => true, share: async () => { throw Object.assign(new Error(), { name: 'AbortError' }); } });
  assert.equal(await shareReport(files, save), 'cancelled');
  assert.deepEqual(saved, []);
  stub(t, {});
  assert.equal(await shareReport(files, save), 'downloaded');
  assert.equal(saved.length, 2);
});
