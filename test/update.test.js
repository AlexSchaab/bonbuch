import test from 'node:test';
import assert from 'node:assert/strict';
import { watchUpdates } from '../app/js/update.js';

const settle = async () => { for (let i = 0; i < 10; i++) await null; };
async function start(t, { server = 'v-neu-1', idle = true, stored = null, current = 'v-alt-1' } = {}) {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: 1e12 });
  const s = { server, idle, reloads: 0, notes: [], store: { update: stored }, checks: 0, listeners: [] };
  Object.assign(globalThis, {
    document: { hidden: false, addEventListener: (_, f) => s.listeners.push(f) },
    sessionStorage: { getItem: (k) => s.store[k] ?? null, setItem: (k, v) => { s.store[k] = v; } },
    location: { reload: () => { s.reloads += 1; } },
    fetch: async () => { s.checks += 1; if (!s.server) throw new Error('offline'); return { ok: true, text: async () => `${s.server}\n` }; },
  });
  s.pass = async (ms) => { t.mock.timers.tick(ms); await settle(); };
  await watchUpdates({ isIdle: () => s.idle, notify: (n) => s.notes.push(n), beforeRestart() {} }, current);
  return s;
}

test('neue Version: Hinweis, dann Neustart', async (t) => {
  const s = await start(t);
  assert.equal(s.notes.length, 1);
  assert.equal(s.reloads, 0);
  await s.pass(3000);
  assert.equal(s.reloads, 1);
});
test('wartet, solange gearbeitet wird, auch wenn die Arbeit während des Hinweises beginnt', async (t) => {
  const s = await start(t, { idle: false });
  await s.pass(60_000);
  assert.deepEqual([s.reloads, s.notes.length], [0, 1]);
  s.idle = true;
  await s.pass(1000);
  s.idle = false;
  await s.pass(3000);
  assert.equal(s.reloads, 0);
  s.idle = true;
  await s.pass(1000);
  await s.pass(3000);
  assert.equal(s.reloads, 1);
});
test('gleiche Version oder offline: nichts passiert, später wird weiter geprüft', async (t) => {
  const s = await start(t, { server: 'v-alt-1' });
  s.server = null;
  await s.pass(15 * 60_000);
  assert.deepEqual([s.checks, s.reloads, s.notes.length], [2, 0, 0]);
  s.server = 'v-neu-1';
  await s.pass(15 * 60_000);
  await s.pass(3000);
  assert.equal(s.reloads, 1);
});
test('prüft beim Zurückkehren in die App', async (t) => {
  const s = await start(t, { server: 'v-alt-1' });
  document.hidden = true;
  await s.listeners[0]();
  assert.equal(s.checks, 1);
  document.hidden = false;
  await s.listeners[0]();
  assert.equal(s.checks, 2);
});
test('keine Schleife, wenn nach dem Neustart noch die alte Version kommt', async (t) => {
  const s = await start(t, { stored: JSON.stringify({ version: 'v-neu-1', at: 1e12 - 5000 }) });
  await s.pass(60_000);
  assert.equal(s.reloads, 0);
});
test('Bestätigung nach dem Neustart kommt nur einmal', async (t) => {
  const s = await start(t, { server: 'v-neu-1', current: 'v-neu-1', stored: JSON.stringify({ version: 'v-neu-1', at: 1e12 }) });
  assert.equal(s.notes.length, 1);
  assert.equal(JSON.parse(s.store.update).done, true);
});
