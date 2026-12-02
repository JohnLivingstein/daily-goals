// App state + persistence (IndexedDB, mirrored to localStorage).
// Everything lives on the device; nothing is sent anywhere.

import { appToday, addDays, isKey } from './dates.js';
import { scoreDay, DEFAULT_HABIT_MULT } from './scoring.js';

export const APP_ID = 'daily-goals';
export const SCHEMA = 2; // v2: foods carry a 0–100 score (% healthy) instead of a ✓/✗ tag

// A food's score (0–100) is the % of its calories that count as healthy; the rest count as unhealthy.

export const DEFAULT_TASKS = [
  { id: 'work', name: 'Work', type: 'minutes', unit: 'min', target: 180, priority: 5, difficulty: 4, schedule: 'daily' },
  { id: 'workout', name: 'Workout', type: 'check', unit: '', target: 1, priority: 4, difficulty: 4, schedule: 'alternate' },
  { id: 'eating', name: 'Healthy eating', type: 'eating', unit: '%', target: 80, priority: 4, difficulty: 3, schedule: 'daily' },
  { id: 'read', name: 'Read', type: 'minutes', unit: 'min', target: 30, priority: 3, difficulty: 2, schedule: 'daily' },
  { id: 'meditate', name: 'Meditate', type: 'minutes', unit: 'min', target: 15, priority: 3, difficulty: 2, schedule: 'daily' },
];

export const clone = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));

export let state = null;

function fresh() {
  return {
    schema: SCHEMA,
    meta: { startDate: appToday(), createdAt: Date.now(), savedAt: 0, lastBackupAt: null, dismissed: {}, lastImport: null },
    settings: {
      tasks: clone(DEFAULT_TASKS), bedtimeGoal: 22 * 60, phoneAllowance: 150,
      phoneMult: DEFAULT_HABIT_MULT, bedMult: DEFAULT_HABIT_MULT, // weight of the phone / bedtime penalties
    },
    days: {},
    foods: {},
    foodLog: {},
  };
}

const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const validMult = (m) => typeof m === 'number' && m > 0 && m <= 10;

function normalize(s) {
  const f = fresh();
  s = obj(s);
  const out = {
    schema: SCHEMA,
    meta: { ...f.meta, ...obj(s.meta) },
    settings: { ...f.settings, ...obj(s.settings) },
    days: obj(s.days),
    foods: obj(s.foods),
    foodLog: obj(s.foodLog),
  };
  out.meta.dismissed = obj(out.meta.dismissed);
  const today = appToday();
  if (!validMult(out.settings.phoneMult)) out.settings.phoneMult = DEFAULT_HABIT_MULT;
  if (!validMult(out.settings.bedMult)) out.settings.bedMult = DEFAULT_HABIT_MULT;
  if (!isKey(out.meta.startDate)) out.meta.startDate = f.meta.startDate;
  if (!Array.isArray(out.settings.tasks)) out.settings.tasks = clone(DEFAULT_TASKS);
  for (const [k, d] of Object.entries(out.days)) {
    if (!isKey(k) || !d || typeof d !== 'object') { delete out.days[k]; continue; }
    d.tasks = Array.isArray(d.tasks) ? d.tasks : clone(out.settings.tasks);
    d.vals = obj(d.vals);
    d.alt = obj(d.alt);
    d.bedtimeGoal ??= out.settings.bedtimeGoal;
    d.phoneAllowance ??= out.settings.phoneAllowance;
    // Days saved before habit weights existed were scored at ×1: keep them that way.
    // Today (and any future day) follows the current settings.
    if (!validMult(d.phoneMult)) d.phoneMult = k >= today ? out.settings.phoneMult : 1;
    if (!validMult(d.bedMult)) d.bedMult = k >= today ? out.settings.bedMult : 1;
    d.bed ??= null;
    d.phone ??= null;
    d.manual ??= null;
    d.events = Array.isArray(d.events) ? d.events.filter((e) => e && typeof e.type === 'string' && e.eff && typeof e.eff === 'object') : [];
  }
  for (const [k, l] of Object.entries(out.foodLog)) {
    if (!isKey(k) || !l || !Array.isArray(l.items)) delete out.foodLog[k];
  }
  for (const [k, f2] of Object.entries(out.foods)) {
    if (!f2 || typeof f2 !== 'object') { delete out.foods[k]; continue; }
    // v1 -> v2: ✓ becomes 100% healthy, ✗ becomes 0%, so past scores don't change.
    if (f2.score == null && (f2.tag === 'h' || f2.tag === 'u')) f2.score = f2.tag === 'h' ? 100 : 0;
    delete f2.tag;
    const sc = f2.score == null ? NaN : Number(f2.score);
    f2.score = Number.isFinite(sc) ? Math.max(0, Math.min(100, Math.round(sc))) : null;
    f2.name ||= k;
  }
  return out;
}

/* ---------------- persistence ---------------- */

const DB_NAME = 'daily-goals', STORE = 'kv', KEY = 'state', LS_KEY = 'daily-goals-state';
let dbp = null;

function openDB() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB unavailable'));
  return (dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => {
      const db = r.result;
      db.onclose = () => { dbp = null; }; // iOS can drop connections in the background
      res(db);
    };
    r.onerror = () => { dbp = null; rej(r.error); };
    r.onblocked = () => { dbp = null; rej(new Error('IndexedDB blocked')); };
  }));
}

async function idbGet() {
  const db = await openDB();
  return new Promise((res, rej) => {
    const rq = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  });
}

async function idbPut(value) {
  const db = await openDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, KEY);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error);
  });
}

function parseMaybe(raw) {
  if (typeof raw !== 'string') return null;
  try { return JSON.parse(raw); } catch { return null; }
}

export async function load() {
  let a = null, b = null;
  try { a = parseMaybe(await idbGet()); } catch (e) { console.warn('IndexedDB read failed', e); dbp = null; }
  try { b = parseMaybe(localStorage.getItem(LS_KEY)); } catch { /* private mode */ }
  const pick = [a, b].filter(Boolean).sort((x, y) => (y.meta?.savedAt || 0) - (x.meta?.savedAt || 0))[0];
  state = pick ? normalize(pick) : fresh();
  if (!pick) await flush(true);
  return state;
}

let timer = null, dirty = false;
const errorListeners = new Set();
export const onSaveError = (fn) => errorListeners.add(fn);

export function save() {
  dirty = true;
  clearTimeout(timer);
  timer = setTimeout(() => flush(), 150);
}

export async function flush(force = false) {
  clearTimeout(timer);
  if (!dirty && !force) return;
  dirty = false;
  state.meta.savedAt = Date.now();
  const json = JSON.stringify(state);
  let ok = false;
  try { await idbPut(json); ok = true; } catch (e) {
    console.warn('IndexedDB write failed, retrying', e);
    dbp = null;
    try { await idbPut(json); ok = true; } catch { /* fall through */ }
  }
  try { localStorage.setItem(LS_KEY, json); ok = true; } catch { /* quota or private mode */ }
  if (!ok) errorListeners.forEach((fn) => fn());
}

/* ---------------- days ---------------- */

const blankDay = () => ({ tasks: [], bedtimeGoal: 1320, phoneAllowance: 150, phoneMult: 1, bedMult: 1, alt: {}, vals: {}, manual: null, bed: null, phone: null, events: [] });

// Default for an every-other-day task: alternate from the most recent day
// that has an explicit value. No history -> it's an "on" day.
export function altDefault(date, id) {
  for (let i = 1; i <= 400; i++) {
    const rec = state.days[addDays(date, -i)];
    if (rec && typeof rec.alt?.[id] === 'boolean') return i % 2 === 0 ? rec.alt[id] : !rec.alt[id];
  }
  return true;
}

// Returns the day's record, or a virtual one built from current settings.
export function resolveDay(date) {
  const rec = state.days[date];
  const base = rec || {
    ...blankDay(),
    tasks: state.settings.tasks,
    bedtimeGoal: state.settings.bedtimeGoal,
    phoneAllowance: state.settings.phoneAllowance,
    phoneMult: state.settings.phoneMult,
    bedMult: state.settings.bedMult,
  };
  const alt = {};
  for (const t of base.tasks) {
    if (t.schedule !== 'alternate') continue;
    alt[t.id] = typeof base.alt?.[t.id] === 'boolean' ? base.alt[t.id] : altDefault(date, t.id);
  }
  return { ...base, date, exists: !!rec, alt };
}

// Creates the stored record (snapshotting today's settings) if needed.
export function materialize(date) {
  let rec = state.days[date];
  if (!rec) {
    const r = resolveDay(date);
    rec = state.days[date] = {
      ...blankDay(),
      tasks: clone(r.tasks),
      bedtimeGoal: r.bedtimeGoal,
      phoneAllowance: r.phoneAllowance,
      phoneMult: r.phoneMult,
      bedMult: r.bedMult,
      alt: { ...r.alt },
    };
  } else {
    for (const t of rec.tasks) {
      if (t.schedule === 'alternate' && typeof rec.alt[t.id] !== 'boolean') rec.alt[t.id] = altDefault(date, t.id);
    }
  }
  return rec;
}

// Imported days are weighed by calories, or — when the Cronometer file had no calories — by
// item count (each logged item counts equally). Healthy % only needs the ratio, so both work.
export function eatingFor(date, day) {
  const log = state.foodLog[date];
  const byItems = log?.unit === 'items';
  let ih = 0, iu = 0, un = 0;
  const untagged = [];
  if (log) {
    for (const [key, kcal, n] of log.items) {
      const amt = byItems ? (n || 1) : kcal;
      const sc = state.foods[key]?.score;
      if (sc == null) { un += amt; untagged.push(key); continue; }
      ih += (amt * sc) / 100;
      iu += (amt * (100 - sc)) / 100;
    }
  }
  let mh = Math.max(0, Number(day?.manual?.h) || 0), mu = Math.max(0, Number(day?.manual?.u) || 0);
  const manualIgnored = byItems && (mh > 0 || mu > 0); // calories can't be added to item counts
  if (byItems) { mh = 0; mu = 0; }
  return {
    h: ih + mh, u: iu + mu, unit: byItems ? 'items' : 'kcal',
    importedH: ih, importedU: iu, untaggedKcal: un, untagged,
    imported: !!log, foodCount: log ? log.items.length : 0,
    manualH: mh, manualU: mu, hasManual: mh > 0 || mu > 0, manualIgnored,
  };
}

export function scoreFor(date) {
  const day = resolveDay(date);
  const eating = eatingFor(date, day);
  return { date, day, eating, ...scoreDay(day, eating) };
}

export const recordDates = () => Object.keys(state.days).sort();

/* ---------------- settings ---------------- */

export function settingsDiffer(rec) {
  const s = state.settings;
  return JSON.stringify(rec.tasks) !== JSON.stringify(s.tasks)
    || rec.bedtimeGoal !== s.bedtimeGoal || rec.phoneAllowance !== s.phoneAllowance
    || rec.phoneMult !== s.phoneMult || rec.bedMult !== s.bedMult;
}

// Replace a day's stored settings with the current ones (entries are kept).
export function applySettingsToDay(date) {
  const rec = state.days[date];
  if (!rec) return;
  rec.tasks = clone(state.settings.tasks);
  rec.bedtimeGoal = state.settings.bedtimeGoal;
  rec.phoneAllowance = state.settings.phoneAllowance;
  rec.phoneMult = state.settings.phoneMult;
  rec.bedMult = state.settings.bedMult;
  materialize(date);
}

// Settings edits apply to today and future days; past days keep theirs.
export function settingsChanged() {
  applySettingsToDay(appToday());
  save();
}

export function newTaskId(name) {
  const base = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'task';
  const used = new Set(state.settings.tasks.map((t) => t.id));
  for (const rec of Object.values(state.days)) rec.tasks.forEach((t) => used.add(t.id));
  let id = base, i = 2;
  while (used.has(id)) id = `${base}-${i++}`;
  return id;
}

/* ---------------- foods ---------------- */

export function applyImport(parsed) {
  const today = appToday();
  const dates = Object.keys(parsed.days).sort();
  const replaced = [], created = [], manualOverlap = [];
  const importFoods = new Set(), newFoods = new Set();
  const unit = parsed.unit === 'items' ? 'items' : 'kcal';
  let kcal = 0;
  for (const date of dates) {
    if (state.foodLog[date]) replaced.push(date);
    const foods = parsed.days[date];
    const items = Object.entries(foods).map(([k, f]) => [k, Math.round(f.kcal * 10) / 10, f.n]);
    state.foodLog[date] = { items, at: Date.now(), unit };
    for (const [k, f] of Object.entries(foods)) {
      kcal += f.kcal;
      importFoods.add(k);
      if (!state.foods[k]) state.foods[k] = { name: f.name, score: null, first: date };
      if (state.foods[k].score == null) newFoods.add(k);
    }
    if (date >= state.meta.startDate && date <= today && !state.days[date]) {
      materialize(date);
      created.push(date);
    }
    const m = state.days[date]?.manual;
    if (m && (m.h > 0 || m.u > 0)) manualOverlap.push(date);
  }
  const summary = {
    at: Date.now(), dates, replaced, created, manualOverlap,
    entries: parsed.entries, foods: importFoods.size, newFoods: [...newFoods],
    autoTagged: importFoods.size - newFoods.size, kcal, unit,
  };
  state.meta.lastImport = summary;
  save();
  return summary;
}

export function foodStats() {
  const m = {};
  for (const [date, log] of Object.entries(state.foodLog)) {
    for (const [k, kcal, n] of log.items) {
      const s = (m[k] ||= { days: 0, kcal: 0, items: 0, last: date, dates: [] });
      s.days++;
      if (log.unit !== 'items') s.kcal += kcal;
      s.items += n || 1;
      s.dates.push(date);
      if (date > s.last) s.last = date;
    }
  }
  return m;
}

export function unratedKeys() {
  return Object.keys(state.foods).filter((k) => state.foods[k].score == null);
}

// score: 0..100, or null to clear. Returns the dates that were rescored.
export function setFoodScore(key, score) {
  if (!state.foods[key]) return [];
  state.foods[key].score = score == null ? null : Math.max(0, Math.min(100, Math.round(score)));
  save();
  return Object.keys(state.foodLog).filter((d) => state.foodLog[d].items.some(([k]) => k === key));
}

/* ---------------- backup ---------------- */

export function backupPayload() {
  return { app: APP_ID, schema: SCHEMA, exportedAt: new Date().toISOString(), data: state };
}

export function parseBackup(text) {
  let o;
  try { o = JSON.parse(text); } catch { throw new Error('That file isn’t valid JSON.'); }
  if (!o || o.app !== APP_ID || !o.data || typeof o.data !== 'object') throw new Error('That file isn’t a Daily Goals backup.');
  if (o.schema > SCHEMA) throw new Error('That backup is from a newer version of the app.');
  return o;
}

export async function restoreBackup(o) {
  state = normalize(o.data);
  await flush(true);
}

export function markBackedUp() {
  state.meta.lastBackupAt = Date.now();
  save();
}
