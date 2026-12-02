// Cronometer import, food rating (Very bad … Amazing) and "My foods".
import { state, applyImport, foodStats, setFoodScore, unratedKeys, scoreFor, save } from '../store.js';
import { parseServings, ImportError, COUNT_ITEMS, isPlainNumber } from '../cronometer.js';
import { appToday, fmtDate } from '../dates.js';
import { esc, fmtNum, pickFile, readText, showToast, haptic, burst, ICONS, confirmSheet, openSheet } from '../ui.js';
import { RATINGS, ratingLabel, rateButtons, ratingPill, rateSheet, splitText } from '../rate.js';

let pendingImport = null; // summary of the import that just happened, shown once on the review screen

function finishImport(parsed) {
  pendingImport = applyImport(parsed);
  if (location.hash === '#/review') window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = '#/review';
}

export async function startImport() {
  const file = await pickFile('.csv,text/csv,text/comma-separated-values,text/plain');
  if (!file) return;
  let text;
  try { text = await readText(file); } catch {
    showToast({ tone: 'bad', html: 'Couldn’t read that file.', duration: 6500 });
    return;
  }
  const saved = state.meta.csvKcalColumn;
  try {
    finishImport(parseServings(text, saved ? { kcalColumn: saved } : {}));
  } catch (e) {
    if (e instanceof ImportError && e.code === 'NO_KCAL') { pickKcalColumn(text, e); return; }
    showToast({ tone: 'bad', html: esc(e instanceof ImportError ? e.message : 'Couldn’t read that file.'), duration: 8000 });
  }
}

// The file labels calories in a way we don't recognise: let the person pick the column once.
function pickKcalColumn(text, err) {
  const isNum = isPlainNumber;
  const cols = err.headers.map((h, i) => ({ h, i, v: err.sample[i] ?? '' })).filter((c) => c.h);
  const numeric = cols.filter((c) => isNum(c.v));
  const rest = cols.filter((c) => !isNum(c.v));
  const btn = (c) => `<button class="col-pick" data-col="${c.i}"><span>${esc(c.h)}</span><small>${c.v ? `e.g. ${esc(String(c.v).slice(0, 24))}` : 'empty'}</small></button>`;
  openSheet({
    title: 'Which column is calories?',
    html: `<p class="sheet-sub">This Cronometer file labels its columns differently than expected. Tap the column with each food’s calories (kcal). The app remembers it for next time.</p>
      <div class="col-list">${numeric.map(btn).join('')}
        <button class="col-pick" data-col="none"><span>None of these: my file has no calories</span><small>count each item equally</small></button></div>
      ${rest.length ? `<details class="col-more"><summary>Other columns (${rest.length})</summary><div class="col-list">${rest.map(btn).join('')}</div></details>` : ''}`,
    onMount(el, close) {
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-col]');
        if (!b) return;
        const col = b.dataset.col === 'none' ? COUNT_ITEMS : err.headers[+b.dataset.col];
        close();
        try {
          const parsed = parseServings(text, { kcalColumn: col });
          state.meta.csvKcalColumn = col;
          save();
          finishImport(parsed);
        } catch (e2) {
          showToast({ tone: 'bad', html: esc(e2.message || 'Couldn’t read that file.'), duration: 8000 });
        }
      });
    },
  });
}

/* ---------------- review after import / unrated foods ---------------- */

// amount: kcal, or (for files without calories) how many times it was logged
const amountText = (kcal, count) => (kcal > 0 ? `${fmtNum(kcal)} kcal` : `logged ${count}×`);

function rateRow(k, kcal, count = 1) {
  const f = state.foods[k];
  return `<div class="food-row stacked${f.score != null ? ' is-rated' : ''}" data-row="${esc(k)}" data-kcal="${kcal}" data-count="${count}">
    <div class="food-main"><div class="food-name">${esc(f.name)}</div>
      <div class="food-meta">${amountText(kcal, count)}${f.score != null ? ` · ${splitText(f.score)}` : ''}</div></div>
    ${rateButtons(k, RATINGS.some((r) => r.score === f.score) ? f.score : f.score == null ? null : nearest(f.score))}
  </div>`;
}

const nearest = (s) => RATINGS.find((r) => r.label === ratingLabel(s)).score;

export function ReviewView(date) {
  let root, keys, kcalOf, countOf, summary;

  return {
    tab: date ? 'today' : 'more',
    mount(el) {
      root = el;
      summary = date ? null : pendingImport;
      pendingImport = null;
      kcalOf = {};
      countOf = {};
      if (date) {
        for (const [k, kcal, n] of state.foodLog[date]?.items || []) { kcalOf[k] = (kcalOf[k] || 0) + kcal; countOf[k] = (countOf[k] || 0) + (n || 1); }
        keys = Object.keys(kcalOf).filter((k) => state.foods[k]?.score == null);
      } else {
        const stats = foodStats();
        const scope = summary ? new Set(summary.dates) : null;
        for (const [d, log] of Object.entries(state.foodLog)) {
          if (scope && !scope.has(d)) continue;
          for (const [k, kcal, n] of log.items) { kcalOf[k] = (kcalOf[k] || 0) + kcal; countOf[k] = (countOf[k] || 0) + (n || 1); }
        }
        keys = summary ? summary.newFoods.filter((k) => state.foods[k]) : unratedKeys().filter((k) => stats[k]);
      }
      keys.sort((a, b) => (kcalOf[b] || 0) - (kcalOf[a] || 0) || (countOf[b] || 0) - (countOf[a] || 0));
      root.addEventListener('click', onClick);
      render();
    },
    refresh: () => render(),
  };

  function summaryCard() {
    if (!summary) return '';
    const s = summary, d = s.dates;
    const range = d.length === 1 ? fmtDate(d[0], 'md') : `${fmtDate(d[0], 'md')} – ${fmtDate(d[d.length - 1], 'md')}`;
    const lines = [
      s.unit === 'items'
        ? `${s.entries} entries · ${s.foods} foods · no calories in this file, so each logged item counts equally`
        : `${s.entries} entries · ${s.foods} foods · ${fmtNum(s.kcal)} kcal`,
      s.autoTagged ? `${s.autoTagged} food${s.autoTagged > 1 ? 's' : ''} you’d already rated kept their rating.` : '',
      s.replaced.length ? `${s.replaced.length} day${s.replaced.length > 1 ? 's' : ''} replaced an earlier import (no duplicates).` : '',
      d.some((x) => x < state.meta.startDate) ? 'Days before you started tracking are stored but not scored.' : '',
    ].filter(Boolean);
    return `<div class="card import-summary">
      <div class="prompt-title">Imported ${d.length} day${d.length > 1 ? 's' : ''} · ${esc(range)}</div>
      ${lines.map((l) => `<div class="muted small">${esc(l)}</div>`).join('')}
      ${s.manualOverlap.length ? `<div class="notice soft">${ICONS.alert}<span>${s.manualOverlap.length} of these day${s.manualOverlap.length > 1 ? 's' : ''} also had manual calories, which are still added on top.
        <button class="linklike" data-act="clear-manual">Remove manual calories there</button></span></div>` : ''}
    </div>`;
  }

  function ratedCount() { return keys.filter((k) => state.foods[k]?.score != null).length; }

  function progressInner() {
    const rated = ratedCount();
    return `<div class="review-count"><b>${rated}</b> of ${keys.length} rated</div>
      <div class="bar thin"><div class="bar-fill" style="width:${(rated / keys.length) * 100}%"></div></div>
      <div class="muted small">How healthy is each food? <b>Very bad</b> counts it as fully unhealthy, <b>Bad</b> 25% healthy, <b>OK</b> half, <b>Good</b> 75%, <b>Amazing</b> fully healthy. Unrated foods don’t count until you rate them.</div>`;
  }

  function render() {
    const back = date ? (date === appToday() ? '#/today' : `#/day/${date}`) : '#/more';
    root.innerHTML = `
      <header class="pagehead">
        <a class="back" href="${back}">${ICONS.chevL}<span>${date ? 'Back' : 'More'}</span></a>
        <h1>Rate foods</h1>
        ${date ? `<p class="muted">${esc(fmtDate(date, 'long'))}</p>` : ''}
      </header>
      <div class="content">
        ${summaryCard()}
        ${keys.length ? `
          <div class="card review-progress" id="progress">${progressInner()}</div>
          <div class="card list">
            ${keys.map((k) => rateRow(k, Math.round(kcalOf[k] || 0), countOf[k] || 1)).join('')}
          </div>` : `
          <div class="card empty-state">${ICONS.check}<div><b>Nothing to rate</b><div class="muted small">Every food ${summary ? 'in this import ' : ''}already has a rating. You can change ratings any time in My foods.</div></div></div>`}
        <div class="form-actions"><a class="btn primary" href="${back}">Done</a><a class="btn ghost" href="#/foods">My foods</a></div>
      </div>`;
  }

  function onClick(e) {
    const t = e.target.closest('[data-rate]');
    if (t) {
      const k = t.dataset.key, score = +t.dataset.rate;
      const before = ratedCount();
      setFoodScore(k, state.foods[k].score === score ? null : score);
      haptic();
      const row = root.querySelector(`[data-row="${CSS.escape(k)}"]`);
      if (row) row.outerHTML = rateRow(k, +row.dataset.kcal, +row.dataset.count);
      const prog = root.querySelector('#progress');
      if (prog) prog.innerHTML = progressInner();
      if (ratedCount() === keys.length && before < keys.length) {
        burst(prog);
        showToast({ tone: 'good', html: `<b>All rated</b> · scores updated · today ${scoreFor(appToday()).final.toFixed(1)}` });
      }
      return;
    }
    if (e.target.closest('[data-act="clear-manual"]')) {
      confirmSheet({
        title: 'Remove manual calories?',
        message: `Manual healthy/unhealthy calories will be cleared on ${summary.manualOverlap.length} imported day(s), so only Cronometer data counts.`,
        confirm: 'Remove', danger: true,
      }).then((ok) => {
        if (!ok) return;
        for (const d of summary.manualOverlap) if (state.days[d]) state.days[d].manual = null;
        summary.manualOverlap = [];
        save();
        render();
        showToast({ tone: 'neutral', html: 'Manual calories removed' });
      });
    }
  }
}

/* ---------------- My foods ---------------- */

let foodFilter = 'all';
let foodSort = 'name';

export function FoodsView() {
  let root, query = '';

  return {
    tab: 'more',
    mount(el) {
      root = el;
      root.addEventListener('click', onClick);
      root.addEventListener('input', (e) => {
        if (e.target.id !== 'food-search') return;
        query = e.target.value.trim().toLowerCase();
        applyFilter();
      });
      render();
    },
    refresh: () => render(),
  };

  function render() {
    const stats = foodStats();
    const all = Object.keys(state.foods);
    const byName = (a, b) => state.foods[a].name.localeCompare(state.foods[b].name);
    if (foodSort === 'kcal') all.sort((a, b) => (stats[b]?.kcal || 0) - (stats[a]?.kcal || 0) || (stats[b]?.items || 0) - (stats[a]?.items || 0) || byName(a, b));
    else if (foodSort === 'rating') all.sort((a, b) => (state.foods[b].score ?? -1) - (state.foods[a].score ?? -1) || byName(a, b));
    else all.sort(byName);
    const unrated = all.filter((k) => state.foods[k].score == null).length;
    const seg = (attr, id, cur, label) => `<button class="seg-btn${cur === id ? ' on' : ''}" data-${attr}="${id}">${label}</button>`;
    root.innerHTML = `
      <header class="pagehead">
        <a class="back" href="#/more">${ICONS.chevL}<span>More</span></a>
        <h1>My foods</h1>
      </header>
      <div class="content">
        ${all.length ? `
        <div class="search">${ICONS.search}<input id="food-search" type="search" placeholder="Search foods" value="${esc(query)}" autocomplete="off"></div>
        <div class="seg wide">${seg('filter', 'all', foodFilter, `All ${all.length}`)}${seg('filter', 'unrated', foodFilter, `Unrated ${unrated}`)}</div>
        <div class="sort-row"><span class="muted small">Sort</span><div class="seg">${seg('sort', 'name', foodSort, 'A–Z')}${seg('sort', 'kcal', foodSort, 'Most eaten')}${seg('sort', 'rating', foodSort, 'Rating')}</div></div>
        <div class="card list" id="food-list">
          ${all.map((k) => row(k, stats[k])).join('')}
          <div class="list-empty muted small" hidden>No foods match.</div>
        </div>
        <p class="foot-note">Very bad counts a food’s calories 0% healthy, Bad 25%, OK 50%, Good 75%, Amazing 100%. Tap a food to change its rating; every day it appears on is rescored instantly.</p>`
        : `<div class="card empty-state">${ICONS.food}<div><b>No foods yet</b><div class="muted small">Import your Cronometer export and rate each food once — it’s remembered from then on.</div></div></div>`}
      </div>`;
    applyFilter();
  }

  function row(k, st) {
    const f = state.foods[k];
    const meta = st ? `${st.days} day${st.days === 1 ? '' : 's'} · ${amountText(st.kcal, st.items)}` : 'Not in any imported day';
    const attrs = `data-row="${esc(k)}" data-group="${f.score == null ? 'unrated' : 'rated'}" data-name="${esc(f.name.toLowerCase())}"`;
    if (f.score == null) {
      return `<div class="food-row stacked" ${attrs}>
        <div class="food-main"><div class="food-name">${esc(f.name)}</div><div class="food-meta">${meta}</div></div>${rateButtons(k, null)}</div>`;
    }
    return `<button class="food-row" data-open="${esc(k)}" ${attrs}>
      <span class="food-main"><span class="food-name">${esc(f.name)}</span><span class="food-meta">${meta} · ${f.score}% healthy</span></span>
      ${ratingPill(f.score)}
    </button>`;
  }

  function applyFilter() {
    let shown = 0;
    root.querySelectorAll('[data-row]').forEach((el) => {
      const ok = (foodFilter === 'all' || el.dataset.group === foodFilter) && (!query || el.dataset.name.includes(query));
      el.hidden = !ok;
      if (ok) shown++;
    });
    const empty = root.querySelector('.list-empty');
    if (empty) empty.hidden = shown > 0;
  }

  function rescore(key, score) {
    const today = appToday();
    const before = scoreFor(today).final;
    const prev = state.foods[key].score;
    if (prev === score) return;
    const days = setFoodScore(key, score);
    const after = scoreFor(today).final;
    haptic();
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
    const name = state.foods[key].name;
    const todayNote = days.includes(today) && after !== before ? ` · today ${before.toFixed(1)} → ${after.toFixed(1)}` : '';
    showToast({
      tone: score == null ? 'neutral' : score >= 75 ? 'good' : score <= 25 ? 'warn' : 'neutral',
      html: `<b>${esc(name)}</b> → ${esc(ratingLabel(score))} · ${days.length} day${days.length === 1 ? '' : 's'} rescored${todayNote}`,
      undo: () => { setFoodScore(key, prev); render(); window.scrollTo(0, y); },
    });
  }

  function onClick(e) {
    const f = e.target.closest('[data-filter]');
    if (f) { foodFilter = f.dataset.filter; render(); return; }
    const s = e.target.closest('[data-sort]');
    if (s) { foodSort = s.dataset.sort; render(); return; }
    const r = e.target.closest('[data-rate]');
    if (r) { rescore(r.dataset.key, +r.dataset.rate); return; }
    const open = e.target.closest('[data-open]');
    if (open) {
      const k = open.dataset.open;
      rateSheet(state.foods[k], (v) => rescore(k, v));
    }
  }
}
