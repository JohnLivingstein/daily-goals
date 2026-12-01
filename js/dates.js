// Date helpers. Days are identified by local "YYYY-MM-DD" keys.
// The app day rolls over at 4 AM: anything before 4 AM belongs to the previous day.

export const ROLLOVER_HOUR = 4;

const pad = (n) => String(n).padStart(2, '0');

export function keyOf(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Noon avoids DST edge cases when adding days.
export function dateOf(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

export function isKey(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return keyOf(dateOf(s)) === s;
}

export function appToday(now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  if (now.getHours() < ROLLOVER_HOUR) d.setDate(d.getDate() - 1);
  return keyOf(d);
}

export function addDays(key, n) {
  const d = dateOf(key);
  d.setDate(d.getDate() + n);
  return keyOf(d);
}

// b - a, in whole days
export function daysBetween(a, b) {
  return Math.round((dateOf(b) - dateOf(a)) / 864e5);
}

export function dayRange(from, to) {
  const out = [];
  for (let k = from; k <= to; k = addDays(k, 1)) out.push(k);
  return out;
}

const fmtCache = {};
function fmt(opts) {
  const id = JSON.stringify(opts);
  return (fmtCache[id] ||= new Intl.DateTimeFormat('en-US', opts));
}

export function fmtDate(key, style = 'short') {
  const d = dateOf(key);
  switch (style) {
    case 'long': return fmt({ weekday: 'long', month: 'short', day: 'numeric' }).format(d);
    case 'full': return fmt({ weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(d);
    case 'md': return fmt({ month: 'short', day: 'numeric' }).format(d);
    case 'wd': return fmt({ weekday: 'short' }).format(d);
    case 'wd1': return fmt({ weekday: 'narrow' }).format(d);
    case 'month': return fmt({ month: 'long', year: 'numeric' }).format(d);
    default: return fmt({ weekday: 'short', month: 'short', day: 'numeric' }).format(d);
  }
}

// Relative label for a day key, given today's key.
export function relDay(key, today) {
  const n = daysBetween(key, today);
  if (n === 0) return 'Today';
  if (n === 1) return 'Yesterday';
  return fmtDate(key, 'short');
}

// Clock minutes after midnight (0..1439) -> "10:30 PM"
export function fmtClock(min) {
  if (min == null) return '—';
  min = ((Math.round(min) % 1440) + 1440) % 1440;
  const h = Math.floor(min / 60), m = min % 60;
  return `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
}

export function clockToInput(min) {
  min = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
}

export function inputToClock(s) {
  const m = /^(\d{1,2}):(\d{2})/.exec(s || '');
  if (!m) return null;
  const h = +m[1], mi = +m[2];
  if (h > 23 || mi > 59) return null;
  return h * 60 + mi;
}

// Duration minutes -> "3h 30m"
export function fmtDur(min) {
  if (min == null) return '—';
  const neg = min < 0;
  min = Math.round(Math.abs(min));
  const h = Math.floor(min / 60), m = min % 60;
  const s = !h ? `${m}m` : !m ? `${h}h` : `${h}h ${m}m`;
  return neg ? `−${s}` : s;
}
