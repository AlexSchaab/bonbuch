import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fromZip, toCsv, toZip } from '../app/js/export.js';

const receipt = { id: 'abcdef0123456789', type: 'expense', merchant: '=Böse; "Müller"', category: 'Software', date: '2026-03-01', gross: 1190, vat: { 19: 190, 7: null }, note: '', text: 'x', history: [], createdAt: 'x' };
const blob = new Blob([Uint8Array.of(1, 2, 3)], { type: 'image/jpeg' });

test('CSV: Beträge, Anführungszeichen, keine Excel-Formel', () => {
  assert.match(toCsv([receipt]), /01\.03\.2026;Ausgabe;"'=Böse; ""Müller""";Software;11,90;1,90;;10,00;;;2026/);
});
test('Sicherung lässt sich vollständig wieder einlesen', async () => {
  const [entry] = fromZip(await (await toZip([receipt], [{ id: receipt.id, blob }])).arrayBuffer());
  assert.deepEqual(entry.receipt, receipt);
  assert.deepEqual(new Uint8Array(await entry.image.blob.arrayBuffer()), Uint8Array.of(1, 2, 3));
});
test('beschädigte und fremde Dateien werden abgelehnt', async () => {
  const bytes = new Uint8Array(await (await toZip([receipt], [])).arrayBuffer());
  bytes[60] ^= 1;
  assert.throws(() => fromZip(bytes.buffer), /beschädigt/);
  assert.throws(() => fromZip(new ArrayBuffer(50)), /keine Sicherung/);
});
test('normale ZIP-Programme können die Datei öffnen', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'zip-'));
  t.after(() => rmSync(dir, { recursive: true }));
  writeFileSync(join(dir, 'a.zip'), new Uint8Array(await (await toZip([receipt], [{ id: receipt.id, blob }])).arrayBuffer()));
  assert.match(execFileSync('unzip', ['-t', join(dir, 'a.zip')], { encoding: 'utf8' }), /No errors detected/);
});
