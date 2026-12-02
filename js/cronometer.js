// Cronometer "Servings" CSV export parser.
// Typical header: Day,Time,Group,Food Name,Amount,Energy (kcal),...
// Older exports omit Time. Some locales use ";" and decimal commas.

export function foodKey(name) {
  return String(name).normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function cleanName(name) {
  return String(name).normalize('NFKC').trim().replace(/\s+/g, ' ');
}

function detectDelimiter(text) {
  const firstLine = text.slice(0, text.indexOf('\n') === -1 ? text.length : text.indexOf('\n'));
  const count = (ch) => firstLine.split(ch).length - 1;
  const c = count(','), s = count(';'), t = count('\t');
  if (t > c && t > s) return '\t';
  if (s > c) return ';';
  return ',';
}

// RFC 4180-ish parser: quoted fields, escaped quotes, CRLF, embedded newlines.
export function parseCSV(text, delim) {
  text = String(text).replace(/^﻿/, '');
  delim ||= detectDelimiter(text);
  const rows = [];
  let row = [], field = '', i = 0, inQ = false;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQ = false; i++; continue;
      }
      field += ch; i++; continue;
    }
    if (ch === '"' && field === '') { inQ = true; i++; continue; }
    if (ch === delim) { row.push(field); field = ''; i++; continue; }
    if (ch === '\r') { i++; continue; }
    if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
    field += ch; i++;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return { rows: rows.filter((r) => r.some((f) => f.trim() !== '')), delim };
}

const pad = (n) => String(n).padStart(2, '0');

export function normalizeDate(s) {
  s = String(s || '').trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s) || /^(\d{4})\/(\d{1,2})\/(\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s); // US M/D/YYYY
  if (m) return `${m[3]}-${pad(m[1])}-${pad(m[2])}`;
  return null;
}

function parseNumber(s, delim) {
  s = String(s ?? '').trim();
  if (!s) return NaN;
  if (delim === ';') s = s.replace(/\./g, '').replace(',', '.'); // 1.234,5 -> 1234.5
  else s = s.replace(/,/g, '');
  return parseFloat(s);
}

function findCol(header, tests) {
  for (const t of tests) {
    const i = header.findIndex((h) => t.test(h));
    if (i !== -1) return i;
  }
  return -1;
}

export class ImportError extends Error {
  constructor(message, extra = {}) {
    super(message);
    Object.assign(this, extra);
  }
}

// Cronometer's current "Food & Recipe Entries" export has no calories (Day, Time, Group, Food Name,
// Amount, Category). Those files are imported in "items" mode: each logged item counts equally.
export const COUNT_ITEMS = '__items__';

// A plain number (not a date, a time or "1.00 cup").
export const isPlainNumber = (v) => /^-?(\d{1,3}(,\d{3})+|\d+)?([.,]\d+)?$/.test(String(v ?? '').trim()) && /\d/.test(String(v ?? ''));

// Ways a calories column might be labelled, most specific first.
const KCAL_TESTS = [/^energy\s*\(kcal\)$/i, /energy.*kcal/i, /^calories\b/i, /\bkcal\b/i, /calorie/i, /^energy$/i, /^cals?\b/i];
const KJ_TESTS = [/energy.*\(?kj\)?/i, /\bkj\b/i, /kilojoule/i];

/**
 * Returns { days: { 'YYYY-MM-DD': { [foodKey]: { name, kcal, n } } }, entries, skipped, kcalColumn, unit }
 * unit: 'kcal' when the file has calories, 'items' when it doesn't (each entry then counts equally).
 * opts.kcalColumn: header text of the calories column picked by hand, or COUNT_ITEMS.
 * Throws ImportError with code 'NO_KCAL' (plus headers + a sample row) when there are number columns
 * but none is clearly calories, so the person can pick one.
 */
export function parseServings(text, opts = {}) {
  const { rows, delim } = parseCSV(text);
  if (!rows.length) throw new ImportError('The file is empty.');

  const headerIdx = rows.findIndex((r) => r.some((h) => /food\s*name/i.test(h)));
  if (headerIdx === -1) {
    const looksDaily = rows[0].some((h) => /^date$/i.test(h.trim())) && rows[0].some((h) => /energy|calor/i.test(h));
    throw new ImportError(looksDaily
      ? 'This looks like the Daily Nutrition export. In Cronometer, export “Food & Recipe Entries” (Servings) instead.'
      : `Couldn’t find a “Food Name” column. Columns in this file: ${rows[0].slice(0, 8).map((h) => h.trim()).join(', ')}`);
  }
  const header = rows[headerIdx].map((h) => h.replace(/^﻿/, '').trim());
  const cDay = findCol(header, [/^day$/i, /^date$/i, /^day\b/i, /date/i]);
  const cFood = findCol(header, [/^food\s*name$/i, /food\s*name/i]);
  if (cDay === -1) throw new ImportError(`Couldn’t find a “Day” column. Columns in this file: ${header.slice(0, 8).join(', ')}`);

  let cKcal = -1, factor = 1;
  if (opts.kcalColumn && opts.kcalColumn !== COUNT_ITEMS) cKcal = header.indexOf(opts.kcalColumn);
  if (cKcal === -1) cKcal = findCol(header, KCAL_TESTS);
  if (cKcal === -1) {
    cKcal = findCol(header, KJ_TESTS);
    if (cKcal !== -1) factor = 1 / 4.184; // kilojoules -> kcal
  }
  let unit = 'kcal';
  if (cKcal === -1) {
    const sample = rows.slice(headerIdx + 1).find((r) => r.length >= header.length / 2) || [];
    const numericCols = header.filter((h, i) => h && i !== cDay && isPlainNumber(sample[i]));
    if (opts.kcalColumn === COUNT_ITEMS || numericCols.length === 0) unit = 'items';
    else throw new ImportError('Couldn’t tell which column has the calories.', { code: 'NO_KCAL', headers: header, sample });
  }

  const days = {};
  let entries = 0, skipped = 0;
  for (const r of rows.slice(headerIdx + 1)) {
    const date = normalizeDate(r[cDay]);
    const name = cleanName(r[cFood] ?? '');
    if (!date || !name) { skipped++; continue; }
    let kcal = unit === 'items' ? 0 : parseNumber(r[cKcal], delim) * factor;
    if (!Number.isFinite(kcal) || kcal < 0) kcal = 0;
    const key = foodKey(name);
    const day = (days[date] ||= {});
    const f = (day[key] ||= { name, kcal: 0, n: 0 });
    f.kcal += kcal;
    f.n++;
    entries++;
  }
  if (!entries) throw new ImportError('No food entries were found in this file.');
  return { days, entries, skipped, unit, kcalColumn: unit === 'items' ? null : header[cKcal] };
}
