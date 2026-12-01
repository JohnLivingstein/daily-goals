// Cronometer import, food review (✓/✗) and "My foods".
import { state, applyImport, foodStats, setFoodTag, untaggedKeys, scoreFor, save } from '../store.js';
import { parseServings, ImportError } from '../cronometer.js';
import { appToday, fmtDate } from '../dates.js';
import { esc, fmtNum, pickFile, readText, showToast, haptic, burst, ICONS, confirmSheet } from '../ui.js';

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

const tagBtns = (key, tag) => `
  <div class="tag-btns" role="group" aria-label="Tag">
    <button class="tag-btn h${tag === 'h' ? ' on' : ''}" data-tag="h" data-key="${esc(key)}" aria-pressed="${tag === 'h'}" aria-label="Healthy">${ICONS.check}</button>
    <button class="tag-btn u${tag === 'u' ? ' on' : ''}" data-tag="u" data-key="${esc(key)}" aria-pressed="${tag === 'u'}" aria-label="Unhealthy">${ICONS.x}</button>
  </div>`;

/* ---------------- review after import / untagged foods ---------------- */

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
        keys = Object.keys(kcalOf).filter((k) => !state.foods[k]?.tag);
      } else {
        const stats = foodStats();
        const scope = summary ? new Set(summary.dates) : null;
        for (const [d, log] of Object.entries(state.foodLog)) {
          if (scope && !scope.has(d)) continue;
          for (const [k, kcal] of log.items) kcalOf[k] = (kcalOf[k] || 0) + kcal;
        }
        keys = summary ? summary.newFoods.filter((k) => state.foods[k]) : untaggedKeys().filter((k) => stats[k]);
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
      s.autoTagged ? `${s.autoTagged} food${s.autoTagged > 1 ? 's' : ''} you’d already tagged were applied automatically.` : '',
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
    const tagged = keys.filter((k) => state.foods[k]?.tag).length;
    const back = date ? (date === appToday() ? '#/today' : `#/day/${date}`) : '#/more';
    root.innerHTML = `
      <header class="pagehead">
        <a class="back" href="${back}">${ICONS.chevL}<span>${date ? 'Back' : 'More'}</span></a>
        <h1>Tag foods</h1>
        ${date ? `<p class="muted">${esc(fmtDate(date, 'long'))}</p>` : ''}
      </header>
      <div class="content">
        ${summaryCard()}
        ${keys.length ? `
          <div class="card review-progress" id="progress">
            <div class="review-count"><b>${tagged}</b> of ${keys.length} tagged</div>
            <div class="bar thin"><div class="bar-fill" style="width:${(tagged / keys.length) * 100}%"></div></div>
            <div class="muted small">Tap ✓ for healthy or ✗ for unhealthy. Untagged foods don’t count until you tag them.</div>
          </div>
          <div class="card list">
            ${keys.map((k) => row(k)).join('')}
          </div>` : `
          <div class="card empty-state">${ICONS.check}<div><b>Nothing to tag</b><div class="muted small">Every food ${summary ? 'in this import ' : ''}already has a tag. You can change tags any time in My foods.</div></div></div>`}
        <div class="form-actions"><a class="btn primary" href="${back}">Done</a><a class="btn ghost" href="#/foods">My foods</a></div>
      </div>`;
  }

  function row(k) {
    const f = state.foods[k];
    return `<div class="food-row${f.tag ? ' is-tagged' : ''}" data-row="${esc(k)}">
      <div class="food-main"><div class="food-name">${esc(f.name)}</div><div class="food-meta">${fmtNum(kcalOf[k] || 0)} kcal</div></div>
      ${tagBtns(k, f.tag)}
    </div>`;
  }

  function onClick(e) {
    const t = e.target.closest('[data-tag]');
    if (t) {
      const key = t.dataset.key, tag = t.dataset.tag;
      const before = keys.filter((k) => state.foods[k]?.tag).length;
      setFoodTag(key, state.foods[key].tag === tag ? null : tag);
      haptic();
      render();
      const after = keys.filter((k) => state.foods[k]?.tag).length;
      if (after === keys.length && before < after) {
        burst(root.querySelector('#progress'));
        const today = appToday();
        showToast({ tone: 'good', html: `<b>All tagged</b> · scores updated · today ${scoreFor(today).final.toFixed(1)}` });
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
    const all = Object.keys(state.foods).sort((a, b) => state.foods[a].name.localeCompare(state.foods[b].name));
    const counts = { all: all.length, h: 0, u: 0, n: 0 };
    all.forEach((k) => counts[state.foods[k].tag || 'n']++);
    const seg = (id, label) => `<button class="seg-btn${foodFilter === id ? ' on' : ''}" data-filter="${id}">${label}</button>`;
    root.innerHTML = `
      <header class="pagehead">
        <a class="back" href="#/more">${ICONS.chevL}<span>More</span></a>
        <h1>My foods</h1>
      </header>
      <div class="content">
        ${all.length ? `
        <div class="search">${ICONS.search}<input id="food-search" type="search" placeholder="Search foods" value="${esc(query)}" autocomplete="off"></div>
        <div class="seg wide">${seg('all', `All ${counts.all}`)}${seg('h', `✓ ${counts.h}`)}${seg('u', `✗ ${counts.u}`)}${seg('n', `Untagged ${counts.n}`)}</div>
        <div class="card list" id="food-list">
          ${all.map((k) => row(k, stats[k])).join('')}
          <div class="list-empty muted small" hidden>No foods match.</div>
        </div>
        <p class="foot-note">Tap a food to flip ✓ ↔ ✗. Every day it appears on is rescored instantly.</p>`
        : `<div class="card empty-state">${ICONS.food}<div><b>No foods yet</b><div class="muted small">Import your Cronometer Servings export and tag each food once — it’s remembered from then on.</div></div></div>`}
      </div>`;
    applyFilter();
  }

  function row(k, st) {
    const f = state.foods[k];
    const meta = st ? `${st.days} day${st.days === 1 ? '' : 's'} · ${fmtNum(st.kcal)} kcal` : 'Not in any imported day';
    if (!f.tag) {
      return `<div class="food-row" data-row="${esc(k)}" data-tagv="n" data-name="${esc(f.name.toLowerCase())}">
        <div class="food-main"><div class="food-name">${esc(f.name)}</div><div class="food-meta">${meta}</div></div>${tagBtns(k, null)}</div>`;
    }
    return `<button class="food-row flip" data-flip="${esc(k)}" data-row="${esc(k)}" data-tagv="${f.tag}" data-name="${esc(f.name.toLowerCase())}">
      <span class="food-main"><span class="food-name">${esc(f.name)}</span><span class="food-meta">${meta}</span></span>
      <span class="tag-pill ${f.tag}">${f.tag === 'h' ? `${ICONS.check}Healthy` : `${ICONS.x}Unhealthy`}</span>
    </button>`;
  }

  function applyFilter() {
    let shown = 0;
    root.querySelectorAll('[data-row]').forEach((el) => {
      const ok = (foodFilter === 'all' || el.dataset.tagv === foodFilter) && (!query || el.dataset.name.includes(query));
      el.hidden = !ok;
      if (ok) shown++;
    });
    const empty = root.querySelector('.list-empty');
    if (empty) empty.hidden = shown > 0;
  }

  function retag(key, tag) {
    const today = appToday();
    const before = scoreFor(today).final;
    const prev = state.foods[key].tag;
    const days = setFoodTag(key, tag);
    const after = scoreFor(today).final;
    haptic();
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
    const name = state.foods[key].name;
    const todayNote = days.includes(today) && after !== before ? ` · today ${before.toFixed(1)} → ${after.toFixed(1)}` : '';
    showToast({
      tone: tag === 'h' ? 'good' : tag === 'u' ? 'warn' : 'neutral',
      html: `${tag === 'h' ? '✓' : tag === 'u' ? '✗' : ''} <b>${esc(name)}</b> · ${days.length} day${days.length === 1 ? '' : 's'} rescored${todayNote}`,
      undo: () => { setFoodTag(key, prev); render(); window.scrollTo(0, y); },
    });
  }

  function onClick(e) {
    const f = e.target.closest('[data-filter]');
    if (f) { foodFilter = f.dataset.filter; render(); return; }
    const t = e.target.closest('[data-tag]');
    if (t) { retag(t.dataset.key, t.dataset.tag); return; }
    const flip = e.target.closest('[data-flip]');
    if (flip) {
      const k = flip.dataset.flip;
      retag(k, state.foods[k].tag === 'h' ? 'u' : 'h');
    }
  }
}
