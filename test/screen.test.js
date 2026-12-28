import test from 'node:test';
import assert from 'node:assert/strict';
import { isShort } from '../app/js/screen.js';

const app = { standalone: true, screenHeight: 932, width: 430, height: 873, top: 59 };
test('Streifen unten nur in der installierten App mit durchsichtiger Statusleiste', () => {
  assert.equal(isShort(app), true);
  assert.equal(isShort({ ...app, height: 932 }), false);
  assert.equal(isShort({ ...app, top: 0 }), false);
  assert.equal(isShort({ ...app, standalone: false }), false);
  assert.equal(isShort({ ...app, width: 873, height: 430 }), false);
});
