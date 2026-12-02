import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as S from '../js/scoring.js';
import * as E from '../js/events.js';

const TASKS = [
  { id: 'work', name: 'Work', type: 'minutes', target: 180, priority: 5, difficulty: 4, schedule: 'daily' },
  { id: 'workout', name: 'Workout', type: 'check', target: 1, priority: 4, difficulty: 4, schedule: 'alternate' },
  { id: 'eating', name: 'Healthy eating', type: 'eating', target: 80, priority: 4, difficulty: 3, schedule: 'daily' },
  { id: 'read', name: 'Read', type: 'minutes', target: 30, priority: 3, difficulty: 2, schedule: 'daily' },
  { id: 'meditate', name: 'Meditate', type: 'minutes', target: 15, priority: 3, difficulty: 2, schedule: 'daily' },
];
const day = (extra = {}) => ({
  tasks: TASKS, alt: { workout: true }, vals: {}, bed: null, phone: null,
  bedtimeGoal: 22 * 60, phoneAllowance: 150, phoneMult: 1, bedMult: 1, ...extra,
});
const item = (r, id) => r.items.find((i) => i.id === id);

test('4 h out with people: targets shrink by a quarter, eating −10, bedtime +1 h', () => {
  const r = S.scoreDay(day({ events: [E.makeEvent('people', 4)], vals: { work: 135 } }), { h: 70, u: 30 });
  assert.equal(item(r, 'work').target, 135);
  assert.equal(item(r, 'work').met, true); // 135 min now hits the (adjusted) target
  assert.equal(item(r, 'read').target, 22.5);
  assert.equal(item(r, 'eating').target, 70);
  assert.equal(item(r, 'eating').met, true); // 70% healthy meets 70%
  assert.equal(item(r, 'workout').active, true); // < 8 h: workout still counts
  assert.equal(r.bedGoalEff, 23 * 60);
});

test('8 h out makes done/not-done tasks optional; a full day makes timed goals optional too', () => {
  const r8 = S.scoreDay(day({ events: [E.makeEvent('shopping', 8)] }), { h: 0, u: 0 });
  assert.equal(item(r8, 'workout').excused, true);
  assert.equal(item(r8, 'workout').active, false); // not done -> doesn't count against you
  assert.equal(item(r8, 'work').excused, false);
  assert.equal(item(r8, 'work').target, 90); // 8 h of 16 -> −50%
  const hol = S.scoreDay(day({ events: [E.makeEvent('holiday', E.ALL_DAY)] }), { h: 600, u: 400 });
  for (const id of ['work', 'workout', 'read', 'meditate']) assert.equal(item(hol, id).excused, true, id);
  assert.equal(item(hol, 'eating').target, 60); // 80 − 20
  assert.equal(hol.final, 10); // 60% healthy meets the holiday target and nothing else is expected
});

test('optional tasks count only when they help', () => {
  // holiday, no eating logged: work done still counts (it raises the score), meditation not done doesn't hurt
  const r = S.scoreDay(day({ events: [E.makeEvent('holiday', E.ALL_DAY)], vals: { work: 135 } }), { h: 0, u: 0 });
  assert.equal(item(r, 'work').active, true);
  assert.equal(item(r, 'work').target, 45); // floor: targets never shrink below 25%
  assert.equal(item(r, 'meditate').active, false);
  assert.ok(r.final > 0);
  // workout done on an 8 h day counts if it helps
  const w = S.scoreDay(day({ events: [E.makeEvent('people', 8)], vals: { workout: true } }), { h: 0, u: 0 });
  assert.equal(item(w, 'workout').active, true);
});

test('a special day never lowers the score (500 random days)', () => {
  let seed = 42;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const types = E.EVENT_TYPES.map((x) => x.id);
  for (let n = 0; n < 500; n++) {
    const d = day({
      alt: { workout: rnd() < 0.5 },
      vals: { work: rnd() < 0.8 ? Math.round(rnd() * 300) : undefined, workout: rnd() < 0.5, read: Math.round(rnd() * 60), meditate: rnd() < 0.5 ? 15 : 0 },
      bed: rnd() < 0.8 ? Math.round(1200 + rnd() * 300) % 1440 : null,
      phone: rnd() < 0.8 ? Math.round(rnd() * 400) : null,
    });
    const eat = rnd() < 0.7 ? { h: Math.round(rnd() * 2000), u: Math.round(rnd() * 1500) } : { h: 0, u: 0 };
    const events = Array.from({ length: 1 + Math.floor(rnd() * 2) }, () => E.makeEvent(types[Math.floor(rnd() * types.length)], [1, 2, 4, 6, 8, 12, 16][Math.floor(rnd() * 7)]));
    const without = S.scoreDay(d, eat).raw;
    const withEv = S.scoreDay({ ...d, events }, eat).raw;
    assert.ok(withEv >= without - 1e-9, `case ${n}: ${without.toFixed(3)} -> ${withEv.toFixed(3)} with ${JSON.stringify(events.map((e) => [e.type, e.hours]))}`);
  }
});

test('concert: late bedtime grace and extra phone time', () => {
  const ev = E.makeEvent('concert', 4); // +2 h bedtime (30/h), +1 h phone (15/h, max 60)
  const r = S.scoreDay(day({ events: [ev], bed: 0, phone: 210 }), { h: 0, u: 0 });
  assert.equal(r.bedGoalEff, 0); // 10 PM + 2 h = midnight
  assert.equal(r.bedPenalty, 0); // in bed at 12:00 AM = on time tonight
  assert.equal(r.phoneAllowanceEff, 210);
  assert.equal(r.phonePenalty, 0);
});

test('several events: time adds up (capped at the whole day), leeway takes the largest', () => {
  const m = E.combineEvents([E.makeEvent('shopping', 5), E.makeEvent('people', 3)]);
  assert.equal(m.time, 0.5);
  assert.equal(m.eat, 10);
  assert.equal(m.bed, 45);
  assert.equal(m.phone, 45);
  assert.equal(E.combineEvents([E.makeEvent('holiday', 16), E.makeEvent('people', 6)]).time, 1);
  assert.equal(E.combineEvents([]).count, 0);
});

test('no events = scoring exactly as before (worked example still 8.1)', () => {
  const r = S.scoreDay({
    tasks: TASKS, alt: { workout: false }, vals: { work: 240, read: 30, meditate: 0 },
    bed: 22 * 60 + 30, phone: 210, bedtimeGoal: 22 * 60, phoneAllowance: 150, events: [],
  }, { h: 750, u: 250 });
  assert.equal(r.final, 8.1);
});

test('an event stores its effect, so later tuning can’t change past days', () => {
  const e = E.makeEvent('concert', 3);
  assert.deepEqual(e, { type: 'concert', hours: 3, eff: { time: 3 / 16, eat: 5, bed: 90, phone: 45 } });
  assert.equal(E.eventText(e), '🎵 Concert · 3 h');
  assert.equal(E.eventText(E.makeEvent('holiday', 16)), '🎉 Holiday · all day');
});
