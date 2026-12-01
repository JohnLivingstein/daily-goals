// Cronometer import, food rating (Bad → Great, 0–100% healthy) and "My foods".
import {
  state, applyImport, foodStats, setFoodScore, unratedKeys, scoreFor, save, RATINGS, ratingLabel, ratingStep,
} from '../store.js';
import { parseServings, ImportError } from '../cronometer.js';
import { appToday, fmtDate } from '../dates.js';
import { esc, fmtNum, pickFile, readText, showToast, haptic, burst, ICONS, confirmSheet, openSheet } from '../ui.js';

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

export const ratingText = (score) => (score == null ? 'Unrated' : `${ratingLabel(score)} · ${score}%`);

const rateRow = (key, score) => `
  <div class="rate-row" role="group" aria-label="How healthy is it?">
    ${RATINGS.map((r, i) => `<button class="rate-btn r${i}${score === r.score ? ' on' : ''}" data-rate="${r.score}" data-key="${esc(key)}" aria-pressed="${score === r.score}">${r.label}</button>`).join('')}
  </div>`;

const scaleHint = `<div class="rate-scale" aria-hidden="true"><span>0% healthy</span><span>50/50</span><span>100% healthy</span></div>`;

function rateTone(score) {
  return score == null ? 'neutral' : score >= 63 ? 'good' : score <= 37 ? 'warn' : 'neutral';
}

// Rate one food (presets + slider). onPick(score|null) is called once.
export function rateSheet(key, onPick) {
  const f = state.foods[key];
  let val = f.score ?? 50;
  openSheet({
    title: f.name,
    className: 'sheet-rate',
    html: `<p class="sheet-sub">Its calories count this much toward healthy; the rest count as unhealthy.</p>
      ${rateRow(key, f.score)}
      ${scaleHint}
      <div class="picker-label">Fine-tune</div>
      <div class="slider-row">
        <input type="range" id="rs" class="rate-slider" min="0" max="100" step="5" value="${val}" aria-label="Percent healthy">
        <output id="rv">${ratingText(val)}</output>
      </div>
      <div class="sheet-actions">
        <button class="btn ghost" data-clear ${f.score == null ? 'disabled' : ''}>Clear</button>
        <button class="btn primary" data-save>Save ${val}%</button>
      </div>`,
    onMount(el, close) {
      const slider = el.querySelector('#rs'), out = el.querySelector('#rv'), saveBtn = el.querySelector('[data-save]');
      slider.addEventListener('input', () => {
        val = +slider.value;
        out.textContent = ratingText(val);
        saveBtn.textContent = `Save ${val}%`;
      });
      el.addEventListener('click', (e) => {
        const r = e.target.closest('[data-rate]');
        if (r) { close(); onPick(+r.dataset.rate); }
        else if (e.target.closest('[data-save]')) { close(); onPick(val); }
        else if (e.target.closest('[data-clear]')) { close(); onPick(null); }
      });
    },
  });
}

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

  function render() {
    const rated = keys.filter((k) => state.foods[k]?.score != null).length;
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
          <div class="card review-progress" id="progress">
            <div class="review-count"><b>${rated}</b> of ${keys.length} rated</div>
            <div class="bar thin"><div class="bar-fill" style="width:${(rated / keys.length) * 100}%"></div></div>
            <div class="muted small">How healthy is each food? <b>Bad</b> counts all its calories as unhealthy, <b>OK</b> splits them 50/50, <b>Great</b> counts them all as healthy. Unrated foods don’t count until you rate them. Fine-tune any food later in My foods.</div>
          </div>
          <div class="card list">
            ${keys.map((k) => row(k)).join('')}
          </div>` : `
          <div class="card empty-state">${ICONS.check}<div><b>Nothing to rate</b><div class="muted small">Every food ${summary ? 'in this import ' : ''}already has a rating. You can change ratings any time in My foods.</div></div></div>`}
        <div class="form-actions"><a class="btn primary" href="${back}">Done</a><a class="btn ghost" href="#/foods">My foods</a></div>
      </div>`;
  }

  function row(k) {
    const f = state.foods[k];
    return `<div class="food-row stacked${f.score != null ? ' is-rated' : ''}" data-row="${esc(k)}">
      <div class="food-main"><div class="food-name">${esc(f.name)}</div><div class="food-meta">${fmtNum(kcalOf[k] || 0)} kcal${f.score != null && !RATINGS.some((r) => r.score === f.score) ? ` · ${f.score}%` : ''}</div></div>
      ${rateRow(k, f.score)}
    </div>`;
  }

  function onClick(e) {
    const t = e.target.closest('[data-rate]');
    if (t) {
      const key = t.dataset.key, score = +t.dataset.rate;
      const before = keys.filter((k) => state.foods[k]?.score != null).length;
      setFoodScore(key, state.foods[key].score === score ? null : score);
      haptic();
      render();
      const after = keys.filter((k) => state.foods[k]?.score != null).length;
      if (after === keys.length && before < after) {
        burst(root.querySelector('#progress'));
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
    if (foodSort === 'kcal') all.sort((a, b) => (stats[b]?.kcal || 0) - (stats[a]?.kcal || 0));
    else all.sort((a, b) => state.foods[a].name.localeCompare(state.foods[b].name));
    const unrated = all.filter((k) => state.foods[k].score == null).length;
    const seg = (id, label) => `<button class="seg-btn${foodFilter === id ? ' on' : ''}" data-filter="${id}">${label}</button>`;
    const sortBtn = (id, label) => `<button class="seg-btn${foodSort === id ? ' on' : ''}" data-sort="${id}">${label}</button>`;
    root.innerHTML = `
      <header class="pagehead">
        <a class="back" href="#/more">${ICONS.chevL}<span>More</span></a>
        <h1>My foods</h1>
      </header>
      <div class="content">
        ${all.length ? `
        <div class="search">${ICONS.search}<input id="food-search" type="search" placeholder="Search foods" value="${esc(query)}" autocomplete="off"></div>
        <div class="seg wide">${seg('all', `All ${all.length}`)}${seg('healthy', 'Good+')}${seg('mid', 'OK')}${seg('unhealthy', 'Poor−')}${seg('unrated', `Unrated ${unrated}`)}</div>
        <div class="sort-row"><span class="muted small">Sort</span><div class="seg">${sortBtn('name', 'A–Z')}${sortBtn('kcal', 'Most calories')}</div></div>
        <div class="card list" id="food-list">
          ${all.map((k) => row(k, stats[k])).join('')}
          <div class="list-empty muted small" hidden>No foods match.</div>
        </div>
        <p class="foot-note">Tap a food to change its rating or fine-tune it with the slider. Every day it appears on is rescored instantly.</p>`
        : `<div class="card empty-state">${ICONS.food}<div><b>No foods yet</b><div class="muted small">Import your Cronometer Servings export and rate each food once — it’s remembered from then on.</div></div></div>`}
      </div>`;
    applyFilter();
  }

  function group(score) {
    if (score == null) return 'unrated';
    return score >= 63 ? 'healthy' : score <= 37 ? 'unhealthy' : 'mid';
  }

  function row(k, st) {
    const f = state.foods[k];
    const meta = st ? `${st.days} day${st.days === 1 ? '' : 's'} · ${fmtNum(st.kcal)} kcal` : 'Not in any imported day';
    const attrs = `data-row="${esc(k)}" data-group="${group(f.score)}" data-name="${esc(f.name.toLowerCase())}"`;
    if (f.score == null) {
      return `<div class="food-row stacked" ${attrs}>
        <div class="food-main"><div class="food-name">${esc(f.name)}</div><div class="food-meta">${meta}</div></div>${rateRow(k, null)}</div>`;
    }
    return `<button class="food-row" data-open="${esc(k)}" ${attrs}>
      <span class="food-main"><span class="food-name">${esc(f.name)}</span><span class="food-meta">${meta}</span></span>
      <span class="rate-pill r${ratingStep(f.score)}"><i></i>${esc(ratingLabel(f.score))}<small>${f.score}%</small></span>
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
      html: `<b>${esc(name)}</b> → ${esc(ratingText(score))} · ${days.length} day${days.length === 1 ? '' : 's'} rescored${todayNote}`,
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
      rateSheet(k, (score) => rescore(k, score));
    }
  }
}
