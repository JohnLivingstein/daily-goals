import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as St from '../js/store.js';

await St.load(); // no IndexedDB/localStorage in Node -> fresh in-memory state

test('every-other-day default alternates from the last stored day', () => {
  St.state.days = {};
  assert.equal(St.altDefault('2026-12-01', 'workout'), true); // no history -> workout day
  St.materialize('2026-11-28').alt.workout = true;
  assert.equal(St.altDefault('2026-11-29', 'workout'), false); // day after a workout day -> rest
  assert.equal(St.altDefault('2026-11-30', 'workout'), true);
  St.materialize('2026-11-30').alt.workout = false; // user overrides to rest
  assert.equal(St.altDefault('2026-12-01', 'workout'), true);
  assert.equal(St.altDefault('2026-12-02', 'workout'), false);
});

test('past days keep their stored settings', () => {
  St.state.days = {};
  const rec = St.materialize('2026-11-20');
  rec.vals.read = 30;
  St.state.settings.tasks.find((t) => t.id === 'read').target = 60;
  const item = St.scoreFor('2026-11-20').items.find((i) => i.id === 'read');
  assert.equal(item.target, 30);
  assert.equal(item.met, true);
  St.state.settings.tasks.find((t) => t.id === 'read').target = 30;
});

test('re-importing overlapping dates replaces instead of duplicating; tags carry over', () => {
  St.state.days = {}; St.state.foodLog = {}; St.state.foods = {};
  St.state.meta.startDate = '2026-11-01';
  const parsed = { entries: 2, days: { '2026-11-25': { apple: { name: 'Apple', kcal: 95, n: 1 }, fries: { name: 'Fries', kcal: 365, n: 1 } } } };
  const a = St.applyImport(parsed);
  assert.deepEqual(a.newFoods.sort(), ['apple', 'fries']);
  St.setFoodTag('apple', 'h');
  St.setFoodTag('fries', 'u');
  const b = St.applyImport(parsed);
  assert.deepEqual(b.newFoods, []);
  assert.deepEqual(b.replaced, ['2026-11-25']);
  const e = St.scoreFor('2026-11-25').eating;
  assert.equal(e.h, 95);
  assert.equal(e.u, 365);
  // flipping a tag rescoring the day
  St.setFoodTag('fries', 'h');
  assert.equal(St.scoreFor('2026-11-25').eating.h, 460);
});

test('untagged foods count toward neither side', () => {
  St.state.foods.mystery = { name: 'Mystery', tag: null };
  St.state.foodLog['2026-11-26'] = { items: [['apple', 100, 1], ['mystery', 500, 1]] };
  const e = St.scoreFor('2026-11-26').eating;
  assert.equal(e.h, 100);
  assert.equal(e.u, 0);
  assert.equal(e.untaggedKcal, 500);
});

test('backup parse validates the file', () => {
  assert.throws(() => St.parseBackup('nope'), /valid JSON/);
  assert.throws(() => St.parseBackup('{"a":1}'), /isn’t a Daily Goals backup/);
  const ok = St.parseBackup(JSON.stringify(St.backupPayload()));
  assert.equal(ok.app, 'daily-goals');
});
