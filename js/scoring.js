// Pure scoring functions. No DOM, no storage — unit-testable in Node.
import { combineEvents } from './events.js';

export const BONUS_CAP = 0.3;   // max +30% credit above target
export const BONUS_RATE = 1.5;  // how fast the bonus saturates

// Base sizes at weight ×1. Each day stores a weight multiplier for phone and bedtime
// (day.phoneMult / day.bedMult) that scales these maxima.
export const PHONE = { max: 2.0, h: 1.5 };   // x in hours over allowance
export const LATE = { max: 1.5, h: 60 };     // x in minutes after goal
export const EARLY = { max: 0.5, tau: 30 };  // minutes before goal
export const DEFAULT_HABIT_MULT = 2;

export const round1 = (x) => Math.round((x + Number.EPSILON) * 10) / 10;
export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

export function weightOf(task) {
  return (Number(task.priority) || 0) * (Number(task.difficulty) || 0);
}

// Credit for a completion ratio c = actual / target.
export function credit(c) {
  if (!(c > 0)) return 0;
  if (c <= 1) return c;
  return 1 + BONUS_CAP * (1 - Math.exp(-BONUS_RATE * (c - 1)));
}

// S-curve penalty: tiny near 0, steepest around h, flattening toward max.
export function sCurve(x, max, h) {
  if (!(x > 0)) return 0;
  return (max * x * x) / (x * x + h * h);
}

export function phonePenalty(phoneMin, allowanceMin, mult = 1) {
  if (phoneMin == null) return 0;
  return sCurve((phoneMin - allowanceMin) / 60, PHONE.max * mult, PHONE.h);
}

// Bedtimes are clock minutes (0..1439). Anything before noon is treated as
// after midnight, i.e. the same night but late.
export function bedRel(clockMin) {
  return clockMin < 720 ? clockMin + 1440 : clockMin;
}

// Positive = minutes late, negative = minutes early.
export function bedOffset(bedClock, goalClock) {
  return bedRel(bedClock) - bedRel(goalClock);
}

export function latePenalty(lateMin, mult = 1) {
  return sCurve(lateMin, LATE.max * mult, LATE.h);
}

export function earlyBonus(earlyMin, mult = 1) {
  if (!(earlyMin > 0)) return 0;
  return EARLY.max * mult * (1 - Math.exp(-earlyMin / EARLY.tau));
}

// Progress of a single task. `eating` = { h, u } calories counted for the day.
export function taskProgress(task, value, eating) {
  const target = Number(task.target) || 0;
  switch (task.type) {
    case 'check': {
      const done = value === true;
      return { logged: value === true || value === false, actual: done ? 1 : 0, target: 1, c: done ? 1 : 0 };
    }
    case 'eating': {
      const h = eating?.h || 0, u = eating?.u || 0, total = h + u;
      const pct = total > 0 ? (h / total) * 100 : 0;
      return { logged: total > 0, actual: pct, target, c: total > 0 && target > 0 ? pct / target : 0, h, u };
    }
    default: { // 'minutes' | 'count'
      const v = Number(value);
      const logged = value != null && value !== '' && Number.isFinite(v);
      const actual = logged ? Math.max(0, v) : 0;
      return { logged, actual, target, c: target > 0 ? actual / target : 0 };
    }
  }
}

export function isActive(task, alt) {
  return task.schedule !== 'alternate' || (alt && alt[task.id]) !== false;
}

/**
 * Score one day.
 * day: { tasks, alt, vals, bed, phone, bedtimeGoal, phoneAllowance, phoneMult?, bedMult?, events? }
 * eating: { h, u } — healthy / unhealthy calories (rated imports split by rating, plus manual)
 */
export function scoreDay(day, eating) {
  const tasks = day.tasks || [];
  const mod = combineEvents(day.events);

  // Special days: time away shrinks targets (never below 25%); a long enough absence makes
  // tasks optional — they count only when doing them raises the score, so a special day
  // can never lower it.
  const shrink = Math.min(mod.time, 0.75);
  const excusedBy = (t) => {
    if (!mod.count) return false;
    if (t.type === 'check') return mod.time >= 0.5 - 1e-9;
    if (t.type === 'minutes' || t.type === 'count') return mod.time >= 1 - 1e-9;
    return false;
  };
  const targetFor = (t) => {
    const base = Number(t.target) || 0;
    if (t.type === 'minutes' || t.type === 'count') return base * (1 - shrink);
    if (t.type === 'eating') return Math.max(1, base - mod.eat);
    return base;
  };

  const scheduled = tasks.filter((t) => isActive(t, day.alt));
  const prog = new Map(tasks.map((t) => [t, taskProgress({ ...t, target: targetFor(t) }, day.vals?.[t.id], eating)]));
  const cr = (t) => credit(prog.get(t).c);

  const required = scheduled.filter((t) => !excusedBy(t));
  const optional = scheduled.filter((t) => excusedBy(t));
  let W = required.reduce((a, t) => a + weightOf(t), 0);
  let C = required.reduce((a, t) => a + weightOf(t) * cr(t), 0);
  let base = W > 0 ? (10 * C) / W : optional.length ? 10 : 0; // nothing required = nothing expected
  const counted = new Set(required);
  for (const t of [...optional].sort((a, b) => cr(b) - cr(a))) {
    const w = weightOf(t), c = cr(t);
    const next = (10 * (C + w * c)) / (W + w);
    if (c > 0 && next > base + 1e-12) { counted.add(t); W += w; C += w * c; base = next; }
  }
  const totalW = W;

  const items = tasks.map((t) => {
    const on = counted.has(t);
    const p = prog.get(t);
    const w = weightOf(t);
    const target = targetFor(t);
    const c = scheduled.includes(t) ? cr(t) : 0;
    return {
      id: t.id, task: t, active: on, weight: w, ...p, credit: on ? c : 0, progressCredit: c,
      baseTarget: Number(t.target) || 0,
      adjusted: scheduled.includes(t) && Math.abs(target - (Number(t.target) || 0)) > 1e-9,
      excused: optional.includes(t), // optional today (special day)
      met: scheduled.includes(t) && p.c >= 1 - 1e-9,
      points: on && totalW > 0 ? (10 * w * c) / totalW : 0,
      max: on && totalW > 0 ? (10 * w) / totalW : 0,
    };
  });

  const bedGoalEff = day.bedtimeGoal == null ? null : (day.bedtimeGoal + mod.bed) % 1440;
  const phoneAllowanceEff = (day.phoneAllowance ?? 0) + mod.phone;

  let bedOff = null, bedPenalty = 0, bedBonus = 0;
  if (day.bed != null && bedGoalEff != null) {
    bedOff = bedOffset(day.bed, bedGoalEff);
    bedPenalty = latePenalty(Math.max(0, bedOff), day.bedMult ?? 1);
    bedBonus = earlyBonus(Math.max(0, -bedOff), day.bedMult ?? 1);
  }

  let phoneOver = null, phonePen = 0;
  if (day.phone != null) {
    phoneOver = day.phone - phoneAllowanceEff;
    phonePen = phonePenalty(day.phone, phoneAllowanceEff, day.phoneMult ?? 1);
  }

  const raw = base + bedBonus - bedPenalty - phonePen;
  return {
    items, totalWeight: totalW, base, mod, bedGoalEff, phoneAllowanceEff,
    bedOffset: bedOff, bedPenalty, bedBonus,
    phoneOver, phonePenalty: phonePen,
    raw, final: round1(clamp(raw, 0, 10)),
  };
}
