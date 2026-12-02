// Special days: things that take time out of the day (going out, a concert, a holiday…).
// Pure logic, no DOM. An event's effect is computed when it's added and stored with the day,
// so tuning these numbers later never changes days already logged.

export const WAKING_HOURS = 16;
export const ALL_DAY = 16;

/*
 * time:  share of the day used up = hours / 16. Minutes/count targets shrink by that share;
 *        ≥ 50% also excuses done/not-done tasks (e.g. Workout); 100% excuses the timed goals entirely.
 * eat:   points taken off the healthy-eating target % (eating out happens).
 * bed:   minutes added to the bedtime goal (late night out).
 * phone: minutes added to the phone allowance (tickets, maps, photos…).
 */
export const EVENT_TYPES = [
  { id: 'people', emoji: '❤️', label: 'Out with partner, family or friends', short: 'Out with people', hours: 3,
    effect: (h) => ({ eat: 10, bed: Math.min(90, 15 * h), phone: 0 }) },
  { id: 'concert', emoji: '🎵', label: 'Concert or show', short: 'Concert', hours: 4,
    effect: (h) => ({ eat: 5, bed: Math.min(150, 30 * h), phone: Math.min(60, 15 * h) }) },
  { id: 'shopping', emoji: '🛍️', label: 'Shopping day', short: 'Shopping', hours: 5,
    effect: (h) => ({ eat: 10, bed: 0, phone: Math.min(45, 10 * h) }) },
  { id: 'holiday', emoji: '🎉', label: 'Holiday', short: 'Holiday', hours: ALL_DAY,
    effect: () => ({ eat: 20, bed: 60, phone: 60 }) },
  { id: 'sick', emoji: '🤒', label: 'Sick day', short: 'Sick day', hours: ALL_DAY,
    effect: () => ({ eat: 15, bed: 0, phone: 120 }) },
  { id: 'other', emoji: '✨', label: 'Something else', short: 'Other', hours: 2,
    effect: (h) => ({ eat: 0, bed: Math.min(60, 15 * h), phone: 0 }) },
];

export const eventType = (id) => EVENT_TYPES.find((t) => t.id === id) || EVENT_TYPES[EVENT_TYPES.length - 1];

export function makeEvent(typeId, hours) {
  const t = eventType(typeId);
  hours = Math.max(0.5, Math.min(ALL_DAY, Number(hours) || t.hours));
  return { type: t.id, hours, eff: { time: hours / WAKING_HOURS, ...t.effect(hours) } };
}

export const hoursText = (h) => (h >= ALL_DAY ? 'all day' : `${h} h`);
export const eventText = (e) => `${eventType(e.type).emoji} ${eventType(e.type).short} · ${hoursText(e.hours)}`;

// Several events on one day: time adds up (capped at the whole day); leeway takes the largest.
export function combineEvents(events) {
  const m = { time: 0, eat: 0, bed: 0, phone: 0, count: 0 };
  for (const e of Array.isArray(events) ? events : []) {
    const x = e?.eff;
    if (!x) continue;
    m.count++;
    m.time += Number(x.time) || 0;
    m.eat = Math.max(m.eat, Number(x.eat) || 0);
    m.bed = Math.max(m.bed, Number(x.bed) || 0);
    m.phone += Number(x.phone) || 0;
  }
  m.time = Math.min(1, m.time);
  m.phone = Math.min(180, m.phone);
  return m;
}
