// Pure scoring functions. No DOM, no storage — unit-testable in Node.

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
 * day: { tasks, alt, vals, bed, phone, bedtimeGoal, phoneAllowance, phoneMult?, bedMult? }
 * eating: { h, u } — healthy / unhealthy calories (rated imports split by rating, plus manual)
 */
export function scoreDay(day, eating) {
  const tasks = day.tasks || [];
  const active = tasks.filter((t) => isActive(t, day.alt));
  const totalW = active.reduce((s, t) => s + weightOf(t), 0);

  const items = tasks.map((t) => {
    const on = active.includes(t);
    const p = taskProgress(t, day.vals?.[t.id], eating);
    const w = weightOf(t);
    const cr = on ? credit(p.c) : 0;
    return {
      id: t.id, task: t, active: on, weight: w, ...p, credit: cr,
      met: on && p.c >= 1 - 1e-9,
      points: on && totalW > 0 ? (10 * w * cr) / totalW : 0,
      max: on && totalW > 0 ? (10 * w) / totalW : 0,
    };
  });

  const base = items.reduce((s, it) => s + it.points, 0);

  let bedOff = null, bedPenalty = 0, bedBonus = 0;
  if (day.bed != null && day.bedtimeGoal != null) {
    bedOff = bedOffset(day.bed, day.bedtimeGoal);
    bedPenalty = latePenalty(Math.max(0, bedOff), day.bedMult ?? 1);
    bedBonus = earlyBonus(Math.max(0, -bedOff), day.bedMult ?? 1);
  }

  let phoneOver = null, phonePen = 0;
  if (day.phone != null) {
    phoneOver = day.phone - day.phoneAllowance;
    phonePen = phonePenalty(day.phone, day.phoneAllowance, day.phoneMult ?? 1);
  }

  const raw = base + bedBonus - bedPenalty - phonePen;
  return {
    items, totalWeight: totalW, base,
    bedOffset: bedOff, bedPenalty, bedBonus,
    phoneOver, phonePenalty: phonePen,
    raw, final: round1(clamp(raw, 0, 10)),
  };
}
