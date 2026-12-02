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

test('re-importing overlapping dates replaces instead of duplicating; ratings carry over', () => {
  St.state.days = {}; St.state.foodLog = {}; St.state.foods = {};
  St.state.meta.startDate = '2026-11-01';
  const parsed = { entries: 2, days: { '2026-11-25': { apple: { name: 'Apple', kcal: 95, n: 1 }, fries: { name: 'Fries', kcal: 365, n: 1 } } } };
  const a = St.applyImport(parsed);
  assert.deepEqual(a.newFoods.sort(), ['apple', 'fries']);
  St.setFoodScore('apple', 100);
  St.setFoodScore('fries', 0);
  const b = St.applyImport(parsed);
  assert.deepEqual(b.newFoods, []);
  assert.deepEqual(b.replaced, ['2026-11-25']);
  const e = St.scoreFor('2026-11-25').eating;
  assert.equal(e.h, 95);
  assert.equal(e.u, 365);
  // re-rating rescores the day
  St.setFoodScore('fries', 100);
  assert.equal(St.scoreFor('2026-11-25').eating.h, 460);
});

test('a rating splits a food\'s calories between healthy and unhealthy', () => {
  St.state.foods = { pasta: { name: 'Pasta', score: 75 }, soda: { name: 'Soda', score: 25 }, rice: { name: 'Rice', score: 50 } };
  St.state.foodLog = { '2026-11-27': { items: [['pasta', 400, 1], ['soda', 200, 1], ['rice', 100, 1]] } };
  const e = St.scoreFor('2026-11-27').eating;
  assert.equal(e.h, 300 + 50 + 50);
  assert.equal(e.u, 100 + 150 + 50);
  const it = St.scoreFor('2026-11-27').items.find((i) => i.id === 'eating');
  assert.equal(Math.round(it.actual), 57); // 400 / 700 healthy
});

test('unrated foods count toward neither side', () => {
  St.state.foods = { apple: { name: 'Apple', score: 100 }, mystery: { name: 'Mystery', score: null } };
  St.state.foodLog = { '2026-11-26': { items: [['apple', 100, 1], ['mystery', 500, 1]] } };
  const e = St.scoreFor('2026-11-26').eating;
  assert.equal(e.h, 100);
  assert.equal(e.u, 0);
  assert.equal(e.untaggedKcal, 500);
});

test('v1 ✓/✗ tags migrate to 100% / 0% (and old backups restore)', async () => {
  const v1 = {
    app: 'daily-goals', schema: 1,
    data: {
      schema: 1, meta: { startDate: '2026-10-01' }, settings: {}, days: {},
      foods: { kale: { name: 'Kale', tag: 'h' }, chips: { name: 'Chips', tag: 'u' }, new: { name: 'New', tag: null } },
      foodLog: { '2026-10-02': { items: [['kale', 50, 1], ['chips', 150, 1]] } },
    },
  };
  await St.restoreBackup(St.parseBackup(JSON.stringify(v1)));
  assert.deepEqual(St.state.foods.kale, { name: 'Kale', score: 100 });
  assert.deepEqual(St.state.foods.chips, { name: 'Chips', score: 0 });
  assert.equal(St.state.foods.new.score, null);
  assert.equal(St.state.schema, 2);
  const e = St.scoreFor('2026-10-02').eating;
  assert.equal(e.h, 50);
  assert.equal(e.u, 150);
});

test('scores are whole numbers from 0 to 100 (= % healthy)', () => {
  St.state.foods = { a: { name: 'A', score: null } };
  St.state.foodLog = { '2026-11-28': { items: [['a', 1000, 1]] } };
  St.setFoodScore('a', 72.6);
  assert.equal(St.state.foods.a.score, 73);
  assert.equal(St.scoreFor('2026-11-28').eating.h, 730);
  St.setFoodScore('a', 140);
  assert.equal(St.state.foods.a.score, 100);
  St.setFoodScore('a', -5);
  assert.equal(St.state.foods.a.score, 0);
  St.setFoodScore('a', null);
  assert.equal(St.state.foods.a.score, null);
});

test('backup parse validates the file', () => {
  assert.throws(() => St.parseBackup('nope'), /valid JSON/);
  assert.throws(() => St.parseBackup('{"a":1}'), /isn’t a Daily Goals backup/);
  assert.throws(() => St.parseBackup('{"app":"daily-goals","schema":99,"data":{}}'), /newer version/);
  const ok = St.parseBackup(JSON.stringify(St.backupPayload()));
  assert.equal(ok.app, 'daily-goals');
});

test('habit weights: past days keep ×1, today and new days use the setting', async () => {
  const { appToday } = await import('../js/dates.js');
  const today = appToday();
  const day = (extra = {}) => ({ tasks: St.DEFAULT_TASKS, phone: 210, phoneAllowance: 150, bedtimeGoal: 1320, vals: {}, alt: {}, ...extra });
  const older = { // a backup from before habit weights existed
    app: 'daily-goals', schema: 2,
    data: { schema: 2, meta: { startDate: '2026-10-01' }, settings: { tasks: St.DEFAULT_TASKS, bedtimeGoal: 1320, phoneAllowance: 150 },
      days: { '2026-11-20': day(), [today]: day() }, foods: {}, foodLog: {} },
  };
  await St.restoreBackup(St.parseBackup(JSON.stringify(older)));
  assert.equal(St.state.settings.phoneMult, 2);
  assert.equal(St.state.settings.bedMult, 2);
  assert.equal(St.state.days['2026-11-20'].phoneMult, 1);
  assert.equal(St.state.days[today].phoneMult, 2);
  assert.equal(St.scoreFor('2026-11-20').phonePenalty.toFixed(2), '0.62'); // unchanged
  assert.equal(St.scoreFor(today).phonePenalty.toFixed(2), '1.23');
  St.state.settings.phoneMult = 3;
  St.settingsChanged();
  assert.equal(St.state.days[today].phoneMult, 3);
  assert.equal(St.state.days['2026-11-20'].phoneMult, 1);
  assert.equal(St.materialize('2026-11-25').phoneMult, 3);
  assert.ok(St.settingsDiffer(St.state.days['2026-11-20']));
});

test('items mode: each logged item counts equally, weighted by its rating', () => {
  St.state.foods = { apple: { name: 'Apple', score: 100 }, cookie: { name: 'Cookie', score: 0 }, dip: { name: 'Dip', score: 50 } };
  St.state.foodLog = { '2026-11-29': { unit: 'items', items: [['apple', 0, 2], ['cookie', 0, 1], ['dip', 0, 1]] } };
  St.state.days['2026-11-29'] = { ...St.materialize('2026-11-29'), manual: { h: 500, u: 0 } };
  const e = St.scoreFor('2026-11-29').eating;
  assert.equal(e.unit, 'items');
  assert.equal(e.h, 2.5); // 2 apples + half a dip
  assert.equal(e.u, 1.5); // 1 cookie + half a dip
  assert.equal(e.manualIgnored, true); // calories can't be mixed with item counts
  const it = St.scoreFor('2026-11-29').items.find((i) => i.id === 'eating');
  assert.equal(Math.round(it.actual), 63);
  assert.equal(St.foodStats().apple.items, 2);
});
