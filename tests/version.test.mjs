import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { APP_VERSION } from '../js/version.js';

const root = new URL('../', import.meta.url);
const sw = readFileSync(new URL('sw.js', root), 'utf8');

test('sw.js cache VERSION matches the app version shown in More', () => {
  const m = /const VERSION = 'v(\d+)';/.exec(sw);
  assert.ok(m, 'VERSION not found in sw.js');
  assert.equal(Number(m[1]), APP_VERSION);
});

test('every precached asset exists', () => {
  const list = /const ASSETS = \[([\s\S]*?)\];/.exec(sw)[1];
  const files = [...list.matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((f) => f !== './');
  for (const f of files) assert.ok(existsSync(new URL(f, root)), `missing ${f}`);
  // and every JS module the app loads is precached (otherwise offline breaks)
  for (const js of ['js/update.js', 'js/version.js', 'js/views/foods.js']) assert.ok(files.includes(js), `${js} not precached`);
});
