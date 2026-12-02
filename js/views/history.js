// History: month calendar colored by score + scrollable list of past days.
import { state, scoreFor, recordDates } from '../store.js';
import { appToday, dateOf, fmtDate, fmtClock, fmtDur, addDays } from '../dates.js';
import { esc, ICONS } from '../ui.js';
import { eventType } from '../events.js';
import { scoreStep } from '../charts.js';

let viewMonth = null; // 'YYYY-MM'
let listLimit = 60;

const dayHref = (d) => (d === appToday() ? '#/today' : `#/day/${d}`);

export function HistoryView() {
  let root;
  return {
    tab: 'history',
    mount(el) {
      root = el;
      root.addEventListener('click', onClick);
      render();
    },
    refresh: () => render(),
  };

  function render() {
    const today = appToday();
    viewMonth ||= today.slice(0, 7);
    const [y, m] = viewMonth.split('-').map(Number);
    const first = `${viewMonth}-01`;
    const lead = dateOf(first).getDay();
    const nDays = new Date(y, m, 0).getDate();
    const monthScores = [];

    let cells = '';
    for (let i = 0; i < lead; i++) cells += '<span class="cal-cell pad"></span>';
    for (let d = 1; d <= nDays; d++) {
      const k = `${viewMonth}-${String(d).padStart(2, '0')}`;
      const isToday = k === today;
      if (k > today) { cells += `<span class="cal-cell future">${d}</span>`; continue; }
      if (state.days[k]) {
        const s = scoreFor(k).final;
        monthScores.push(s);
        cells += `<a class="cal-cell has s${scoreStep(s)}${isToday ? ' today' : ''}" href="${dayHref(k)}" aria-label="${esc(fmtDate(k, 'short'))}, score ${s.toFixed(1)}">
          <span class="cal-d">${d}</span><span class="cal-s">${s.toFixed(1)}</span></a>`;
      } else {
        cells += `<a class="cal-cell empty${isToday ? ' today' : ''}" href="${dayHref(k)}" aria-label="${esc(fmtDate(k, 'short'))}, nothing logged"><span class="cal-d">${d}</span></a>`;
      }
    }
    const avg = monthScores.length ? monthScores.reduce((a, b) => a + b, 0) / monthScores.length : null;
    const canNext = viewMonth < today.slice(0, 7);
    const dows = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

    const dates = recordDates().filter((d) => d <= today).reverse();
    const list = dates.slice(0, listLimit).map((d) => dayRow(d)).join('');

    root.innerHTML = `
      <header class="pagehead"><h1>History</h1></header>
      <div class="content">
        <div class="card cal">
          <div class="cal-head">
            <button class="icon-btn" data-act="pm" aria-label="Previous month">${ICONS.chevL}</button>
            <div class="cal-title">${esc(fmtDate(first, 'month'))}</div>
            <button class="icon-btn" data-act="nm" aria-label="Next month" ${canNext ? '' : 'disabled'}>${ICONS.chevR}</button>
          </div>
          <div class="cal-grid">${dows.map((d) => `<span class="cal-dow">${d}</span>`).join('')}${cells}</div>
          <div class="cal-foot">
            <div class="cal-legend"><span>0</span><span class="ramp">${[...Array(10)].map((_, i) => `<i class="s${i}"></i>`).join('')}</span><span>10</span></div>
            <div class="muted small">${monthScores.length ? `Avg ${avg.toFixed(1)} · ${monthScores.length} day${monthScores.length > 1 ? 's' : ''}` : 'No days logged'}</div>
          </div>
        </div>
        <section class="group">
          <h2 class="group-title">Past days</h2>
          ${dates.length ? `<div class="card list">${list}</div>` : '<p class="foot-note">Days you log will appear here.</p>'}
          ${dates.length > listLimit ? '<button class="btn ghost block" data-act="more">Show more</button>' : ''}
        </section>
      </div>`;
  }

  function dayRow(d) {
    const s = scoreFor(d);
    const active = s.items.filter((i) => i.active);
    const met = active.filter((i) => i.met).length;
    const bits = [`${(s.day.events || []).map((e) => eventType(e.type).emoji).join('')}${s.day.events?.length ? ' ' : ''}${met}/${active.length} goals`];
    if (s.day.bed != null) bits.push(`bed ${fmtClock(s.day.bed)}`);
    if (s.day.phone != null) bits.push(`phone ${fmtDur(s.day.phone)}`);
    const untagged = s.eating.untagged.length;
    return `<a class="day-row" href="${dayHref(d)}">
      <span class="score-pill s${scoreStep(s.final)}">${s.final.toFixed(1)}</span>
      <span class="day-row-main"><span class="day-row-date">${esc(d === appToday() ? 'Today' : d === addDays(appToday(), -1) ? 'Yesterday' : fmtDate(d, 'short'))}</span>
      <span class="day-row-meta">${esc(bits.join(' · '))}</span></span>
      ${untagged ? `<span class="row-flag" title="Foods need rating">${ICONS.alert}</span>` : ''}
      <span class="chev">${ICONS.chevR}</span>
    </a>`;
  }

  function onClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const [y, m] = viewMonth.split('-').map(Number);
    if (b.dataset.act === 'pm' || b.dataset.act === 'nm') {
      const d = new Date(y, m - 1 + (b.dataset.act === 'pm' ? -1 : 1), 1);
      viewMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      render();
    } else if (b.dataset.act === 'more') {
      listLimit += 120;
      render();
    }
  }
}
