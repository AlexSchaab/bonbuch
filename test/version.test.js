import test from 'node:test';
import assert from 'node:assert/strict';
import { describe } from '../app/js/version.js';

test('Versionsnummer', () => {
  assert.deepEqual(describe('1.12-2026-12-28-abc1234'), { number: '1.12', date: '28.12.2026' });
  assert.deepEqual(describe('lokal'), { number: 'lokal', date: null });
});
