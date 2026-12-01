// Cronometer import, food rating (score out of 100 = % of calories that are healthy) and "My foods".
import { state, applyImport, foodStats, setFoodScore, unratedKeys, scoreFor, save } from '../store.js';
import { parseServings, ImportError } from '../cronometer.js';
import { appToday, fmtDate } from '../dates.js';
import { esc, fmtNum, pickFile, readText, showToast, haptic, burst, ICONS, confirmSheet } from '../ui.js';
import { scoreBadge, sliderHTML, bindSliders, scoreSheet, scoreText } from '../rate.js';

let pendingImport = null; // summary of the import that just happened, shown once on the review screen

export async function startImport() {
  const file = await pickFile('.csv,text/csv,text/comma-separated-values,text/plain');
  if (!file) return;
  let parsed;
  try {
    parsed = parseServings(await readText(file));
  } catch (e) {
    showToast({ tone: 'bad', html: esc(e instanceof ImportError ? e.message : 'Couldn’t read that file.'), duration: 6500 });
    return;
  }
  pendingImport = applyImport(parsed);
  if (location.hash === '#/review') window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = '#/review';
}

const splitText = (kcal, s) => (s == null
  ? `${fmtNum(kcal)} kcal · tap or drag the bar to rate`
  : `${fmtNum(kcal)} kcal → ${fmtNum((kcal * s) / 100)} healthy · ${fmtNum((kcal * (100 - s)) / 100)} unhealthy`);

const rateTone = (s) => (s == null ? 'neutral' : s >= 60 ? 'good' : s <= 40 ? 'warn' : 'neutral');

// One food with an inline slider and a tappable score (opens the exact-entry sheet).
function sliderRow(k, kcal, metaText) {
  const f = state.foods[k];
  return `<div class="food-row stacked${f.score != null ? ' is-rated' : ''}" data-row="${esc(k)}" data-kcal="${kcal}">
    <div class="food-top">
      <div class="food-main"><div class="food-name">${esc(f.name)}</div><div class="food-meta" data-meta>${metaText ?? splitText(kcal, f.score)}</div></div>
      <button class="score-btn" data-type="${esc(k)}" aria-label="Type a score for ${esc(f.name)}">${scoreBadge(f.score)}</button>
    </div>
    ${sliderHTML(k, f.score, f.name)}
  </div>`;
}

const scaleHint = '<div class="rate-scale" aria-hidden="true"><span>0 · all unhealthy</span><span>50 · half</span><span>100 · all healthy</span></div>';

/* ---------------- review after import / unrated foods ---------------- */

export function ReviewView(date) {
  let root, keys, kcalOf, summary;

  return {
    tab: date ? 'today' : 'more',
    mount(el) {
      root = el;
      summary = date ? null : pendingImport;
      pendingImport = null;
      kcalOf = {};
      if (date) {
        for (const [k, kcal] of state.foodLog[date]?.items || []) kcalOf[k] = (kcalOf[k] || 0) + kcal;
        keys = Object.keys(kcalOf).filter((k) => state.foods[k]?.score == null);
      } else {
        const stats = foodStats();
        const scope = summary ? new Set(summary.dates) : null;
        for (const [d, log] of Object.entries(state.foodLog)) {
          if (scope && !scope.has(d)) continue;
          for (const [k, kcal] of log.items) kcalOf[k] = (kcalOf[k] || 0) + kcal;
        }
        keys = summary ? summary.newFoods.filter((k) => state.foods[k]) : unratedKeys().filter((k) => stats[k]);
      }
      keys.sort((a, b) => (kcalOf[b] || 0) - (kcalOf[a] || 0));
      root.addEventListener('click', onClick);
      bindSliders(root, {
        onLive: (k, v, el) => updateRowLive(k, v, el),
        onCommit: (k, v) => rate(k, v),
      });
      render();
    },
    refresh: () => render(),
  };

  function summaryCard() {
    if (!summary) return '';
    const s = summary, d = s.dates;
    const range = d.length === 1 ? fmtDate(d[0], 'md') : `${fmtDate(d[0], 'md')} – ${fmtDate(d[d.length - 1], 'md')}`;
    const lines = [
      `${s.entries} entries · ${s.foods} foods · ${fmtNum(s.kcal)} kcal`,
      s.autoTagged ? `${s.autoTagged} food${s.autoTagged > 1 ? 's' : ''} you’d already rated kept their score.` : '',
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
      <div class="muted small">Score each food out of 100: the score is the % of its calories that count as healthy. A 70 counts 70% healthy and 30% unhealthy. Tap the bar where you want it, drag to adjust, or tap the number to type it. Unrated foods don’t count until you rate them.</div>`;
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
            ${keys.map((k) => sliderRow(k, Math.round(kcalOf[k] || 0))).join('')}
            ${scaleHint}
          </div>` : `
          <div class="card empty-state">${ICONS.check}<div><b>Nothing to rate</b><div class="muted small">Every food ${summary ? 'in this import ' : ''}already has a score. You can change scores any time in My foods.</div></div></div>`}
        <div class="form-actions"><a class="btn primary" href="${back}">Done</a><a class="btn ghost" href="#/foods">My foods</a></div>
      </div>`;
  }

  function updateRowLive(k, v, el) {
    const row = el.closest('[data-row]');
    row.querySelector('.score-btn').innerHTML = scoreBadge(v);
    row.querySelector('[data-meta]').textContent = splitText(+row.dataset.kcal, v);
  }

  function rate(k, v) {
    const before = ratedCount();
    setFoodScore(k, v);
    haptic();
    const row = root.querySelector(`[data-row="${CSS.escape(k)}"]`);
    if (row) row.outerHTML = sliderRow(k, +row.dataset.kcal);
    const prog = root.querySelector('#progress');
    if (prog) prog.innerHTML = progressInner();
    if (ratedCount() === keys.length && before < keys.length) {
      burst(prog);
      showToast({ tone: 'good', html: `<b>All rated</b> · scores updated · today ${scoreFor(appToday()).final.toFixed(1)}` });
    }
  }

  function onClick(e) {
    const t = e.target.closest('[data-type]');
    if (t) {
      const k = t.dataset.type;
      scoreSheet(state.foods[k], (v) => rate(k, v));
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
      bindSliders(root, {
        onLive: (k, v, el) => {
          const row = el.closest('[data-row]');
          row.querySelector('.score-btn').innerHTML = scoreBadge(v);
        },
        onCommit: (k, v) => rescore(k, v),
      });
      render();
    },
    refresh: () => render(),
  };

  function render() {
    const stats = foodStats();
    const all = Object.keys(state.foods);
    const byName = (a, b) => state.foods[a].name.localeCompare(state.foods[b].name);
    if (foodSort === 'kcal') all.sort((a, b) => (stats[b]?.kcal || 0) - (stats[a]?.kcal || 0) || byName(a, b));
    else if (foodSort === 'score') all.sort((a, b) => (state.foods[b].score ?? -1) - (state.foods[a].score ?? -1) || byName(a, b));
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
        <div class="sort-row"><span class="muted small">Sort</span><div class="seg">${seg('sort', 'name', foodSort, 'A–Z')}${seg('sort', 'kcal', foodSort, 'Calories')}${seg('sort', 'score', foodSort, 'Score')}</div></div>
        <div class="card list" id="food-list">
          ${all.map((k) => row(k, stats[k])).join('')}
          <div class="list-empty muted small" hidden>No foods match.</div>
        </div>
        <p class="foot-note">Each score is the % of that food’s calories that count as healthy. Tap a food to change it; every day it appears on is rescored instantly.</p>`
        : `<div class="card empty-state">${ICONS.food}<div><b>No foods yet</b><div class="muted small">Import your Cronometer Servings export and score each food out of 100 once — it’s remembered from then on.</div></div></div>`}
      </div>`;
    applyFilter();
  }

  function row(k, st) {
    const f = state.foods[k];
    const meta = st ? `${st.days} day${st.days === 1 ? '' : 's'} · ${fmtNum(st.kcal)} kcal` : 'Not in any imported day';
    const attrs = `data-row="${esc(k)}" data-group="${f.score == null ? 'unrated' : 'rated'}" data-name="${esc(f.name.toLowerCase())}"`;
    if (f.score == null) {
      return sliderRow(k, Math.round(st?.kcal || 0), meta).replace(`data-row="${esc(k)}"`, attrs);
    }
    return `<button class="food-row" data-open="${esc(k)}" ${attrs}>
      <span class="food-main"><span class="food-name">${esc(f.name)}</span><span class="food-meta">${meta} · ${f.score}% healthy</span></span>
      ${scoreBadge(f.score)}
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
      tone: rateTone(score),
      html: `<b>${esc(name)}</b> → ${score == null ? 'not rated' : `${score}/100`} · ${days.length} day${days.length === 1 ? '' : 's'} rescored${todayNote}`,
      undo: () => { setFoodScore(key, prev); render(); window.scrollTo(0, y); },
    });
  }

  function onClick(e) {
    const f = e.target.closest('[data-filter]');
    if (f) { foodFilter = f.dataset.filter; render(); return; }
    const s = e.target.closest('[data-sort]');
    if (s) { foodSort = s.dataset.sort; render(); return; }
    const t = e.target.closest('[data-type]');
    const open = e.target.closest('[data-open]');
    const k = t?.dataset.type || open?.dataset.open;
    if (k) scoreSheet(state.foods[k], (v) => rescore(k, v));
  }
}

