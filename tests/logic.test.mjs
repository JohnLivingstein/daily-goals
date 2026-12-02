import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as S from '../js/scoring.js';
import * as D from '../js/dates.js';
import * as C from '../js/cronometer.js';

const near = (a, b, eps = 0.005) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test('credit curve matches spec', () => {
  near(S.credit(0.5), 0.5);
  near(S.credit(1), 1);
  const r2 = (x) => Math.round(x * 100) / 100;
  assert.equal(r2(S.credit(1.5)), 1.16);
  assert.equal(r2(S.credit(2)), 1.23);
  assert.equal(r2(S.credit(3)), 1.29);
  assert.equal(S.credit(0), 0);
  assert.ok(S.credit(100) <= 1.3);
});

test('phone penalty matches spec', () => {
  assert.equal(Math.round(S.phonePenalty(150 + 15, 150) * 100) / 100, 0.05);
  assert.equal(S.round1(S.phonePenalty(150 + 60, 150)), 0.6);
  assert.equal(S.round1(S.phonePenalty(150 + 120, 150)), 1.3);
  assert.equal(S.round1(S.phonePenalty(150 + 240, 150)), 1.8);
  assert.equal(S.phonePenalty(100, 150), 0);
  assert.equal(S.phonePenalty(null, 150), 0);
});

test('late bedtime penalty and early bonus match spec', () => {
  assert.equal(S.round1(S.latePenalty(15)), 0.1);
  near(S.latePenalty(60), 0.75);
  near(S.latePenalty(120), 1.2);
  assert.equal(S.round1(S.latePenalty(180)), 1.4);
  assert.equal(S.round1(S.earlyBonus(30)), 0.3);
  assert.ok(S.earlyBonus(10000) <= 0.5);
});

test('bedtime after midnight counts as late', () => {
  assert.equal(S.bedOffset(22 * 60 + 30, 22 * 60), 30);
  assert.equal(S.bedOffset(30, 22 * 60), 150); // 12:30 AM vs 10 PM
  assert.equal(S.bedOffset(21 * 60, 22 * 60), -60);
  assert.equal(S.bedOffset(23 * 60, 30), -90); // goal 12:30 AM, bed 11 PM
});

const TASKS = [
  { id: 'work', name: 'Work', type: 'minutes', target: 180, priority: 5, difficulty: 4, schedule: 'daily' },
  { id: 'workout', name: 'Workout', type: 'check', target: 1, priority: 4, difficulty: 4, schedule: 'alternate' },
  { id: 'eating', name: 'Healthy eating', type: 'eating', target: 80, priority: 4, difficulty: 3, schedule: 'daily' },
  { id: 'read', name: 'Read', type: 'minutes', target: 30, priority: 3, difficulty: 2, schedule: 'daily' },
  { id: 'meditate', name: 'Meditate', type: 'minutes', target: 15, priority: 3, difficulty: 2, schedule: 'daily' },
];

test('worked example (rest day) = 8.1', () => {
  const r = S.scoreDay({
    tasks: TASKS, alt: { workout: false },
    vals: { work: 240, read: 30, meditate: 0 },
    bed: 22 * 60 + 30, phone: 210, bedtimeGoal: 22 * 60, phoneAllowance: 150,
  }, { h: 750, u: 250 });
  assert.equal(r.totalWeight, 44);
  near(r.items.find((i) => i.id === 'work').credit, 1.118, 0.001);
  near(r.items.find((i) => i.id === 'eating').credit, 0.9375, 0.0001);
  assert.equal(S.round1(r.base), 9.0);
  assert.equal(S.round1(r.phonePenalty), 0.6);
  assert.equal(S.round1(r.bedPenalty), 0.3);
  assert.equal(r.final, 8.1);
  assert.equal(r.items.find((i) => i.id === 'workout').active, false);
});

test('workout day includes workout weight; empty day = 0; clamp to 10', () => {
  const empty = S.scoreDay({ tasks: TASKS, alt: { workout: true }, vals: {}, bedtimeGoal: 1320, phoneAllowance: 150 }, { h: 0, u: 0 });
  assert.equal(empty.final, 0);
  assert.equal(empty.totalWeight, 60);
  const great = S.scoreDay({
    tasks: TASKS, alt: { workout: true },
    vals: { work: 600, workout: true, read: 120, meditate: 60 },
    bed: 20 * 60, phone: 30, bedtimeGoal: 1320, phoneAllowance: 150,
  }, { h: 2000, u: 0 });
  assert.equal(great.final, 10);
  assert.ok(great.raw > 10);
});

test('date rollover at 4 AM', () => {
  assert.equal(D.appToday(new Date(2026, 11, 2, 3, 59)), '2026-12-01');
  assert.equal(D.appToday(new Date(2026, 11, 2, 4, 0)), '2026-12-02');
  assert.equal(D.appToday(new Date(2026, 0, 1, 1, 0)), '2025-12-31');
  assert.equal(D.addDays('2026-03-07', 2), '2026-03-09'); // across US DST
  assert.equal(D.daysBetween('2026-11-28', '2026-12-01'), 3);
  assert.equal(D.fmtClock(1350), '10:30 PM');
  assert.equal(D.fmtClock(30), '12:30 AM');
  assert.equal(D.fmtDur(210), '3h 30m');
});

test('cronometer servings parse: quotes, commas, BOM, aggregation', () => {
  const csv = '﻿Day,Time,Group,Food Name,Amount,Energy (kcal),Protein (g)\r\n' +
    '2026-11-30,08:01,Breakfast,"Eggs, Fried",2.00 large,180.4,12\r\n' +
    '2026-11-30,12:30,Lunch,"Chicken Breast, Roasted",150 g,248,46\r\n' +
    '2026-11-30,19:00,Dinner,"Eggs, Fried",1.00 large,90.2,6\r\n' +
    '2026-12-01,,Snacks,"Ben & Jerry\'s ""Half Baked""",1 cup,"1,040",14\r\n' +
    '2026-12-01,,Snacks,,,,\r\n';
  const r = C.parseServings(csv);
  assert.equal(r.entries, 4);
  assert.equal(r.skipped, 1);
  const eggs = r.days['2026-11-30']['eggs, fried'];
  assert.equal(eggs.name, 'Eggs, Fried');
  near(eggs.kcal, 270.6);
  assert.equal(eggs.n, 2);
  const ice = r.days['2026-12-01'][C.foodKey('Ben & Jerry\'s "Half Baked"')];
  assert.equal(ice.kcal, 1040);
});

test('cronometer: older export without Time column, semicolon locale', () => {
  const a = C.parseServings('Day,Group,Food Name,Amount,Energy (kcal)\n2026-11-29,Lunch,Apple,1 medium,95\n');
  assert.equal(a.days['2026-11-29'].apple.kcal, 95);
  const b = C.parseServings('Day;Time;Group;Food Name;Amount;Energy (kcal)\n2026-11-29;;Lunch;Brot, Vollkorn;100 g;1.234,5\n');
  near(b.days['2026-11-29']['brot, vollkorn'].kcal, 1234.5);
});

test('cronometer: rejects daily summary export with a helpful message', () => {
  assert.throws(() => C.parseServings('Date,Energy (kcal),Protein (g)\n2026-11-29,2100,120\n'), /Daily Nutrition/);
});

test('habit weights scale the phone/bedtime penalties and the early bonus', () => {
  assert.equal(S.round1(S.phonePenalty(210, 150, 2)), 1.2);
  assert.equal(S.round1(S.latePenalty(30, 2)), 0.6);
  assert.equal(S.round1(S.earlyBonus(30, 2)), 0.6);
  assert.ok(S.phonePenalty(10000, 150, 2) <= 4.0);
  const day = {
    tasks: TASKS, alt: { workout: false }, vals: { work: 240, read: 30, meditate: 0 },
    bed: 22 * 60 + 30, phone: 210, bedtimeGoal: 22 * 60, phoneAllowance: 150,
  };
  const eat = { h: 750, u: 250 };
  assert.equal(S.scoreDay(day, eat).final, 8.1); // ×1: the original worked example
  assert.equal(S.scoreDay({ ...day, phoneMult: 2, bedMult: 2 }, eat).final, 7.2); // 9.0 − 1.2 − 0.6
});

test('cronometer: other calorie column labels, kJ conversion, and unknown layouts', () => {
  const a = C.parseServings('Day,Time,Group,Food Name,Amount,Calories,Protein (g)\n2026-12-01,,Lunch,Rice,1 cup,206,4\n');
  assert.equal(a.days['2026-12-01'].rice.kcal, 206);
  assert.equal(a.kcalColumn, 'Calories');
  const b = C.parseServings('Day,Food Name,Energy (kJ)\n2026-12-01,Rice,862\n');
  near(b.days['2026-12-01'].rice.kcal, 206, 0.1);
  // a layout it can't recognise -> asks which column, with the headers and a sample row
  const csv = 'Day,Time,Group,Food Name,Amount,Fuel,Protein (g)\n2026-12-01,08:00,Breakfast,Oats,1 cup,307,10\n';
  let err;
  try { C.parseServings(csv); } catch (e) { err = e; }
  assert.equal(err.code, 'NO_KCAL');
  assert.deepEqual(err.headers, ['Day', 'Time', 'Group', 'Food Name', 'Amount', 'Fuel', 'Protein (g)']);
  assert.equal(err.sample[5], '307');
  const c = C.parseServings(csv, { kcalColumn: 'Fuel' });
  assert.equal(c.days['2026-12-01'].oats.kcal, 307);
});

test('cronometer: current export without calories imports in "items" mode', () => {
  const csv = 'Day,Time,Group,Food Name,Amount,Category\n'
    + '2026-12-01,7:26 PM,"Uncategorized","Apple, Raw","1.00 medium - 3"" dia","Fruits"\n'
    + '2026-12-01,7:30 PM,"Uncategorized","Cookies, Chocolate Chip","2.00 x 1.0 cookie","Baked Products"\n'
    + '2026-12-01,9:00 PM,"Uncategorized","Apple, Raw","1.00 medium - 3"" dia","Fruits"\n';
  const r = C.parseServings(csv);
  assert.equal(r.unit, 'items');
  assert.equal(r.kcalColumn, null);
  assert.equal(r.days['2026-12-01']['apple, raw'].n, 2);
  assert.equal(r.days['2026-12-01']['cookies, chocolate chip'].n, 1);
  // a file that does have calories still uses them
  assert.equal(C.parseServings('Day,Food Name,Energy (kcal)\n2026-12-01,Rice,206\n', { kcalColumn: C.COUNT_ITEMS }).unit, 'kcal');
});
