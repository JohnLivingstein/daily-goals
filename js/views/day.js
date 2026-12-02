// Today screen / any day's detail screen (same UI; past days are editable).
import {
  state, scoreFor, resolveDay, materialize, save, clone, altDefault, settingsDiffer, applySettingsToDay, eatingFor,
} from '../store.js';
import { appToday, addDays, fmtDate, fmtClock, fmtDur, clockToInput, inputToClock, relDay } from '../dates.js';
import { BONUS_CAP, scoreDay } from '../scoring.js';
import { EVENT_TYPES, makeEvent, eventText, eventType, hoursText, ALL_DAY } from '../events.js';
import {
  esc, openSheet, showToast, countUp, burst, haptic, fmtSigned, fmtPts, fmtNum, confirmSheet, ICONS, tween,
  isIOS, isStandalone,
} from '../ui.js';
import { drawMini } from '../charts.js';
import { startImport } from './foods.js';

const TARGET_AT = 75; // % of the bar width where 100% of target sits; the rest is the bonus zone
const num = (v) => (Math.round(v * 10) / 10).toLocaleString('en-US');
let persistAsked = false;

export function DayView(date, isToday) {
  let root;

  return {
    tab: isToday ? 'today' : 'history',
    mount(el) {
      root = el;
      root.addEventListener('click', onClick);
      root.addEventListener('change', onChange);
      render();
    },
    refresh: () => render(),
  };

  /* ---------------- rendering ---------------- */

  function miniData() {
    const dates = [...Array(7)].map((_, i) => addDays(date, i - 6));
    return {
      dates,
      vals: dates.map((d) => (d === date || state.days[d] ? scoreFor(d).final : null)),
      labels: dates.map((d) => fmtDate(d, 'wd1')),
      focus: 6,
    };
  }

  function render(anim) {
    const s = scoreFor(date);
    const prevW = {};
    root.querySelectorAll('[data-bar]').forEach((el) => { prevW[el.dataset.bar] = el.style.width; });
    root.innerHTML = page(s);

    root.querySelectorAll('[data-bar]').forEach((el) => {
      const w = el.dataset.w, old = prevW[el.dataset.bar];
      if (anim && old != null && old !== w) {
        el.style.width = old;
        requestAnimationFrame(() => requestAnimationFrame(() => { el.style.width = w; }));
      } else el.style.width = w;
    });

    const numEl = root.querySelector('#score-num');
    if (anim && anim.date === date && anim.from !== s.final) {
      countUp(numEl, anim.from, s.final);
      const score = root.querySelector('.score');
      score.classList.add(s.final > anim.from ? 'went-up' : 'went-down');
      setTimeout(() => score.classList.remove('went-up', 'went-down'), 1100);
    }

    const svg = root.querySelector('#mini');
    const m = miniData();
    const i = anim ? m.dates.indexOf(anim.date) : -1;
    if (i >= 0 && m.vals[i] != null && anim.from !== m.vals[i]) {
      const from = anim.from ?? 0, to = m.vals[i];
      tween(750, (p) => { const v = m.vals.slice(); v[i] = from + (to - from) * p; drawMini(svg, v, m.labels, m.focus); });
    } else drawMini(svg, m.vals, m.labels, m.focus);

    setToastTop();
  }

  function setToastTop() {
    const head = root.querySelector('.dayhead');
    if (head) document.documentElement.style.setProperty('--toast-top', `${Math.round(head.getBoundingClientRect().height)}px`);
  }

  function page(s) {
    const today = appToday();
    const prev = addDays(date, -1), next = addDays(date, 1);
    const nextHref = next === today ? '#/today' : `#/day/${next}`;
    const rec = state.days[date];
    return `
    <header class="dayhead">
      <div class="dayhead-bar">
        ${isToday ? '<span class="eyebrow">Today</span>'
          : `<a href="#/history" class="back">${ICONS.chevL}<span>History</span></a>`}
        <div class="daynav">
          <a class="icon-btn" href="#/day/${prev}" aria-label="Previous day">${ICONS.chevL}</a>
          ${isToday ? `<span class="icon-btn disabled" aria-hidden="true">${ICONS.chevR}</span>`
            : `<a class="icon-btn" href="${nextHref}" aria-label="Next day">${ICONS.chevR}</a>`}
        </div>
      </div>
      <div class="dayhead-main">
        <div class="dayhead-left">
          <h1 class="dayhead-date">${esc(fmtDate(date, 'long'))}</h1>
          <div class="score"><span id="score-num" class="score-num">${s.final.toFixed(1)}</span><span class="score-of">/10</span></div>
        </div>
        <svg id="mini" class="mini" role="img" aria-label="Score, last 7 days"></svg>
      </div>
    </header>
    <div class="content">
      ${isToday ? installCard() + yesterdayCard(today) : ''}
      ${!isToday && !rec ? `<p class="foot-note center">Nothing logged on this day yet. Anything you enter is scored with your current settings.</p>` : ''}
      ${altCards(s)}
      ${eventsCard(s)}
      <section class="group">
        <h2 class="group-title">Goals</h2>
        ${s.items.map((it) => taskCard(it, s)).join('') || '<p class="foot-note">No goal tasks. Add some under More.</p>'}
      </section>
      <section class="group">
        <h2 class="group-title">Habits</h2>
        ${bedCard(s)}${phoneCard(s)}
      </section>
      <section class="group">
        <h2 class="group-title">Breakdown</h2>
        ${breakdown(s)}
      </section>
      ${!isToday && rec && settingsDiffer(rec) ? `
        <p class="foot-note center">This day is scored with the targets and weights it was saved with.
        <button class="linklike" data-act="apply-settings">Use current settings for this day</button></p>` : ''}
    </div>`;
  }

  function installCard() {
    if (!isIOS() || isStandalone() || state.meta.dismissed.install) return '';
    return `<div class="card prompt">
      <div class="prompt-head">
        <div><div class="prompt-title">Add to Home Screen</div>
        <div class="muted small">In Safari tap ${ICONS.share.replace('width="24" height="24"', 'width="15" height="15" class="inline-icon"')} Share, then “Add to Home Screen”. It runs full-screen and works offline.</div></div>
        <button class="icon-btn" data-act="dismiss" data-key="install" aria-label="Dismiss">${ICONS.x}</button>
      </div></div>`;
  }

  function yesterdayCard(today) {
    const y = addDays(today, -1);
    if (y < state.meta.startDate || state.meta.dismissed[y]) return '';
    const yd = resolveDay(y);
    if (yd.bed != null && yd.phone != null) return '';
    return `<div class="card prompt">
      <div class="prompt-head">
        <div><div class="prompt-title">Finish yesterday</div>
        <div class="muted small">${esc(fmtDate(y, 'short'))} · score ${scoreFor(y).final.toFixed(1)}</div></div>
        <button class="icon-btn" data-act="dismiss" data-key="${y}" aria-label="Dismiss">${ICONS.x}</button>
      </div>
      <div class="prompt-actions">
        ${yd.bed == null ? `<button class="btn soft" data-act="bed" data-date="${y}">${ICONS.moon}<span>Bedtime</span></button>` : ''}
        ${yd.phone == null ? `<button class="btn soft" data-act="phone" data-date="${y}">${ICONS.phone}<span>Screen time</span></button>` : ''}
      </div></div>`;
  }

  function targetText(it) {
    const shown = it.task.type === 'eating' ? Math.round(it.target) : num(Math.round(it.target * 10) / 10 >= 10 ? Math.round(it.target) : Math.round(it.target * 10) / 10);
    return it.adjusted ? `${shown} <s class="was">${num(it.baseTarget)}</s>` : `${shown}`;
  }

  function eventsCard(s) {
    const evs = s.day.events || [];
    if (!evs.length) {
      return `<button class="card add-event" data-act="add-event">
        <span class="add-event-plus">${ICONS.plus}</span>
        <span><span class="toggle-title">Special day</span><span class="muted small">Out with family, a concert, a holiday… lowers today’s targets</span></span>
      </button>`;
    }
    return `<div class="card events-card">
      <div class="toggle-title">Special day</div>
      <div class="event-chips">
        ${evs.map((e, i) => `<span class="event-chip">${esc(eventText(e))}<button class="event-x" data-act="remove-event" data-i="${i}" aria-label="Remove ${esc(eventType(e.type).short)}">${ICONS.x}</button></span>`).join('')}
        <button class="event-chip add" data-act="add-event">${ICONS.plus}Add</button>
      </div>
      <div class="muted small">${s.mod.time >= 1 ? 'Whole day: goals are optional (they count only if they help)' : `Targets −${Math.round(Math.min(0.75, s.mod.time) * 100)}%`}${s.mod.time >= 0.5 && s.mod.time < 1 ? ' · done/not-done tasks optional' : ''}${s.mod.eat ? ` · eating target −${s.mod.eat} pts` : ''}${s.mod.bed ? ` · bedtime +${fmtDur(s.mod.bed)}` : ''}${s.mod.phone ? ` · phone +${fmtDur(s.mod.phone)}` : ''}</div>
    </div>`;
  }

  function altCards(s) {
    return s.day.tasks.filter((t) => t.schedule === 'alternate').map((t) => {
      const on = s.day.alt[t.id] !== false;
      const auto = on === altDefault(date, t.id);
      return `<div class="card toggle-card">
        <div class="toggle-text">
          <div class="toggle-title">${esc(t.name)} day</div>
          <div class="muted small">${on ? `${esc(t.name)} counts today` : `Rest day · ${esc(t.name.toLowerCase())} isn’t scored`} · ${auto ? 'auto (every other day)' : 'set manually'}</div>
        </div>
        <label class="switch"><input type="checkbox" role="switch" data-act="alt" data-id="${esc(t.id)}" ${on ? 'checked' : ''} aria-label="${esc(t.name)} day"><span class="switch-ui"></span></label>
      </div>`;
    }).join('');
  }

  function bar(it) {
    const main = Math.min(1, it.c) * TARGET_AT;
    const bonus = it.c > 1 ? ((it.progressCredit - 1) / BONUS_CAP) * (100 - TARGET_AT) : 0;
    return `<div class="bar${it.met ? ' is-met' : ''}" aria-hidden="true">
      <div class="bar-zone" style="left:${TARGET_AT}%"></div>
      <div class="bar-fill" data-bar="${esc(it.id)}-m" data-w="${main.toFixed(2)}%"></div>
      <div class="bar-bonus" style="left:${TARGET_AT}%" data-bar="${esc(it.id)}-b" data-w="${bonus.toFixed(2)}%"></div>
      <div class="bar-tick" style="left:${TARGET_AT}%"></div>
    </div>`;
  }

  function pts(it) {
    if (!it.active && it.excused) return '<div class="task-pts"><span>optional · counts only if it helps</span></div>';
    const bonusPct = it.c > 1 ? Math.round((it.credit - 1) * 100) : 0;
    return `<div class="task-pts">${bonusPct ? `<span class="bonus-tag">+${bonusPct}% bonus</span>` : ''}<span><b>${it.points.toFixed(1)}</b>/${it.max.toFixed(1)} pts</span></div>`;
  }

  function quickSteps(t) {
    if (t.type === 'minutes') return t.target <= 20 ? [5, 10, 15] : t.target <= 60 ? [10, 15, 30] : [15, 30, 60];
    return t.target <= 10 ? [1, 2, 5] : t.target <= 50 ? [1, 5, 10] : [5, 10, 25];
  }

  function unitOf(t) { return t.type === 'minutes' ? 'min' : t.type === 'eating' ? '%' : (t.unit || ''); }

  function taskCard(it, s) {
    const t = it.task;
    const title = `<div class="task-title">${esc(t.name)}${it.excused ? '<span class="opt-chip">Optional today</span>' : `<span class="wchip" title="Weight = priority × difficulty">×${it.weight}</span>`}</div>`;
    if (!it.active && !it.excused) {
      return `<div class="card task is-rest" data-task="${esc(t.id)}">
        <div class="task-head"><div class="task-title">${esc(t.name)}</div><span class="rest-pill">Rest day · not scored</span></div></div>`;
    }
    if (t.type === 'check') {
      const done = s.day.vals[t.id] === true;
      return `<div class="card task${done ? ' is-done' : ''}" data-task="${esc(t.id)}">
        <div class="task-head">${title}
          <button class="checkbtn${done ? ' on' : ''}" data-act="toggle" data-id="${esc(t.id)}" aria-pressed="${done}">
            ${done ? `${ICONS.check}<span>Done</span>` : '<span>Mark done</span>'}</button>
        </div>
        ${bar(it)}
        <div class="task-foot"><div class="muted small">${done ? 'Nice work.' : 'Not done yet'}</div>${pts(it)}</div>
      </div>`;
    }
    if (t.type === 'eating') return eatingCard(it, s, title);
    const unit = unitOf(t);
    return `<div class="card task" data-task="${esc(t.id)}">
      <div class="task-head">${title}
        <button class="task-value" data-act="edit" data-id="${esc(t.id)}" aria-label="Edit ${esc(t.name)}">
          <strong>${it.logged ? num(it.actual) : '0'}</strong><span>/ ${targetText(it)} ${esc(unit)}</span></button>
      </div>
      ${bar(it)}
      <div class="task-foot">
        <div class="quick">${quickSteps(t).map((n) => `<button class="chip" data-act="add" data-id="${esc(t.id)}" data-n="${n}">+${n}</button>`).join('')}</div>
        ${pts(it)}
      </div>
    </div>`;
  }

  function eatingCard(it, s, title) {
    const t = it.task, e = s.eating;
    const total = e.h + e.u + e.untaggedKcal;
    const seg = (v, cls) => (v > 0 ? `<i class="${cls}" style="flex:${v}"></i>` : '');
    const n = e.untagged.length;
    const byItems = e.unit === 'items';
    const q = (v) => (byItems ? String(Math.round(v * 10) / 10) : fmtNum(v)); // items can be fractional (a Good item = 0.75 healthy)
    const unitWord = byItems ? 'items' : 'kcal';
    const source = [
      e.imported ? `Cronometer · ${e.foodCount} food${e.foodCount === 1 ? '' : 's'}${byItems ? ' · no calories in file, each item counts equally' : ''}` : '',
      e.hasManual ? `manual +${fmtNum(e.manualH)} / +${fmtNum(e.manualU)}` : '',
      e.manualIgnored ? 'manual calories not combined with item counts' : '',
    ].filter(Boolean).join(' · ');
    return `<div class="card task" data-task="${esc(t.id)}">
      <div class="task-head">${title}
        <button class="task-value" data-act="eat-manual" aria-label="Enter calories">
          <strong>${it.logged ? Math.round(it.actual) : 0}%</strong><span>/ ${targetText(it)}%</span></button>
      </div>
      ${bar(it)}
      ${total > 0 ? `<div class="split" aria-hidden="true">${seg(e.h, 'k-h')}${seg(e.u, 'k-u')}${seg(e.untaggedKcal, 'k-n')}</div>` : ''}
      <div class="eat-meta">
        <span><i class="key k-h"></i>Healthy ${q(e.h)}</span>
        <span><i class="key k-u"></i>Unhealthy ${q(e.u)}${n ? '' : ` ${unitWord}`}</span>
        ${n ? `<span><i class="key k-n"></i>Unrated ${q(e.untaggedKcal)} ${unitWord}</span>` : ''}
      </div>
      ${source ? `<div class="muted small eat-source">${esc(source)}</div>` : ''}
      ${n ? `<a class="notice" href="#/review/${date}">${ICONS.alert}<span><b>${n} food${n > 1 ? "s need" : " needs"} rating</b> · ${q(e.untaggedKcal)} ${unitWord} not counted yet</span>${ICONS.chevR}</a>` : ''}
      <div class="task-foot">
        <div class="quick">
          <button class="chip" data-act="import">${ICONS.upload}<span>Cronometer</span></button>
          <button class="chip" data-act="eat-manual">Manual</button>
        </div>
        ${pts(it)}
      </div>
    </div>`;
  }

  function bedCard(s) {
    const d = s.day;
    let meta = `Goal ${fmtClock(s.bedGoalEff)}${s.mod.bed > 0 ? ` (+${fmtDur(s.mod.bed)} special day)` : ''}`, p = '';
    if (d.bed != null) {
      const off = s.bedOffset;
      meta += off > 0 ? ` · ${fmtDur(off)} late` : off < 0 ? ` · ${fmtDur(-off)} early` : ' · on time';
      const v = s.bedBonus - s.bedPenalty;
      p = `<span class="habit-pts ${v > 0.049 ? 'pos' : v < -0.049 ? 'neg' : ''}">${fmtPts(v)}</span>`;
    }
    return `<div class="card habit" data-habit="bed">
      <div class="habit-icon">${ICONS.moon}</div>
      <div class="habit-main"><div class="habit-title">Bedtime</div><div class="habit-meta">${meta}</div></div>
      <div class="habit-right">
        <button class="habit-value${d.bed == null ? ' empty' : ''}" data-act="bed" data-date="${date}">${d.bed == null ? 'Log' : fmtClock(d.bed)}</button>${p}
      </div>
    </div>`;
  }

  function phoneCard(s) {
    const d = s.day;
    const allow = s.phoneAllowanceEff;
    let meta = `Allowance ${fmtDur(allow)}${s.mod.phone > 0 ? ` (+${fmtDur(s.mod.phone)})` : ''}`, p = '', barHtml = '';
    if (d.phone != null) {
      const over = s.phoneOver;
      meta += over > 0 ? ` · ${fmtDur(over)} over` : ' · within allowance';
      p = `<span class="habit-pts ${s.phonePenalty > 0.049 ? 'neg' : ''}">${fmtPts(-s.phonePenalty)}</span>`;
      const max = allow + 240;
      const a = (allow / max) * 100;
      const within = (Math.min(d.phone, allow) / max) * 100;
      const ov = (Math.max(0, Math.min(d.phone, max) - allow) / max) * 100;
      barHtml = `<div class="bar thin" aria-hidden="true">
        <div class="bar-fill" data-bar="phone-m" data-w="${within.toFixed(2)}%"></div>
        <div class="bar-over" style="left:${a}%" data-bar="phone-o" data-w="${ov.toFixed(2)}%"></div>
        <div class="bar-tick" style="left:${a}%"></div></div>`;
    }
    return `<div class="card habit" data-habit="phone">
      <div class="habit-icon">${ICONS.phone}</div>
      <div class="habit-main"><div class="habit-title">Screen time</div><div class="habit-meta">${meta}</div></div>
      <div class="habit-right">
        <button class="habit-value${d.phone == null ? ' empty' : ''}" data-act="phone" data-date="${date}">${d.phone == null ? 'Log' : fmtDur(d.phone)}</button>${p}
      </div>
      ${barHtml}
    </div>`;
  }

  function detailOf(it) {
    const t = it.task;
    if (t.type === 'check') return it.actual ? 'Done' : 'Not done';
    if (t.type === 'eating') return it.logged ? `${Math.round(it.actual)}% healthy` : 'No calories';
    return `${num(it.actual)} / ${num(Math.round(it.target))} ${unitOf(t)}`;
  }

  function breakdown(s) {
    const row = (name, detail, val, cls = '', sub = '') => `<div class="bd-row ${cls}">
      <span class="bd-name">${esc(name)}</span><span class="bd-detail">${esc(detail)}</span>
      <span class="bd-val">${val}${sub ? `<small>${sub}</small>` : ''}</span></div>`;
    const rows = s.items.map((it) => (it.active
      ? row(it.task.name, `${detailOf(it)}${it.excused ? ' · optional' : ''}`, it.points > 0.049 ? `+${it.points.toFixed(1)}` : '0.0', it.points > 0.049 ? 'pos' : '', `of ${it.max.toFixed(1)}`)
      : row(it.task.name, it.excused ? 'Optional · not counted' : 'Rest day', '—', 'muted')));
    if (s.mod.count) {
      const evs = s.day.events.map((e) => eventText(e)).join(' + ');
      rows.unshift(`<div class="bd-note">Adjusted for ${esc(evs)}${s.mod.time > 0 && s.mod.time < 1 ? ` · targets −${Math.round(Math.min(0.75, s.mod.time) * 100)}%` : ''}</div>`);
    }
    rows.push(`<div class="bd-row sub"><span class="bd-name">Goals subtotal</span><span class="bd-detail"></span><span class="bd-val">${s.base.toFixed(1)}</span></div>`);
    const d = s.day;
    if (d.bed == null) rows.push(row('Bedtime', 'Not logged', '0.0', 'muted'));
    else if (s.bedBonus > 0) rows.push(row('Early bedtime bonus', `${fmtDur(-s.bedOffset)} early`, fmtSigned(s.bedBonus), 'pos'));
    else rows.push(row('Late bedtime', s.bedOffset > 0 ? `${fmtDur(s.bedOffset)} late` : 'On time', s.bedPenalty > 0.049 ? fmtSigned(-s.bedPenalty) : '0.0', s.bedPenalty > 0.049 ? 'neg' : ''));
    if (d.phone == null) rows.push(row('Phone', 'Not logged', '0.0', 'muted'));
    else rows.push(row('Phone', s.phoneOver > 0 ? `${fmtDur(s.phoneOver)} over` : 'Within allowance', s.phonePenalty > 0.049 ? fmtSigned(-s.phonePenalty) : '0.0', s.phonePenalty > 0.049 ? 'neg' : ''));
    const capped = s.raw > 10 ? ' (capped at 10)' : s.raw < 0 ? ' (floored at 0)' : '';
    rows.push(`<div class="bd-row total"><span class="bd-name">Day score${capped}</span><span class="bd-detail"></span><span class="bd-val">${s.final.toFixed(1)}</span></div>`);
    return `<div class="card breakdown">${rows.join('')}</div>`;
  }

  /* ---------------- commits ---------------- */

  function toneOf(delta) {
    if (delta > 0.049) return 'good';
    if (delta < -0.949) return 'bad';
    if (delta < -0.049) return 'warn';
    return 'neutral';
  }

  function commit(d, mutate, label) {
    if (isToday && date !== appToday()) {
      // The day rolled over (4 AM) while this screen was open — reload instead of logging to the old day.
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      showToast({ html: 'A new day started at 4:00 AM — try that again.' });
      return;
    }
    const before = scoreFor(d);
    const prevRec = clone(state.days[d] ?? null);
    const rec = materialize(d);
    mutate(rec);
    save();
    if (!persistAsked) { persistAsked = true; navigator.storage?.persist?.().catch(() => {}); }
    const after = scoreFor(d);
    haptic();
    render({ date: d, from: before.final });

    if (d === date) {
      for (const it of after.items) {
        const was = before.items.find((b) => b.id === it.id);
        if (it.met && !was?.met) burst(root.querySelector(`[data-task="${CSS.escape(it.id)}"]`));
      }
    }
    const delta = after.final - before.final;
    const prefix = d !== date ? `${relDay(d, appToday())} · ` : '';
    showToast({
      tone: toneOf(delta),
      html: `<b>${fmtSigned(delta)}</b> · ${esc(prefix + label(after))} · ${before.final.toFixed(1)} → ${after.final.toFixed(1)}`,
      undo: () => {
        if (prevRec) state.days[d] = prevRec; else delete state.days[d];
        save();
        render({ date: d, from: after.final });
      },
    });
  }

  function itemOf(s, id) { return s.items.find((i) => i.id === id); }
  function taskOf(d, id) { return resolveDay(d).tasks.find((t) => t.id === id); }

  function numberLabel(id) {
    return (a) => {
      const it = itemOf(a, id);
      return `${it.task.name} ${num(it.actual)}/${num(Math.round(it.target))} ${unitOf(it.task)}`;
    };
  }

  function bedLabel(a) {
    const d = a.day;
    if (d.bed == null) return 'Bedtime cleared';
    const off = a.bedOffset;
    return `Bedtime ${fmtClock(d.bed)} (${off > 0 ? `${fmtDur(off)} late` : off < 0 ? `${fmtDur(-off)} early` : 'on time'})`;
  }

  function phoneLabel(a) {
    const d = a.day;
    if (d.phone == null) return 'Screen time cleared';
    return `Phone ${fmtDur(d.phone)} (${a.phoneOver > 0 ? `${fmtDur(a.phoneOver)} over` : 'within allowance'})`;
  }

  /* ---------------- events ---------------- */

  function onClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b || b.tagName === 'INPUT') return;
    const id = b.dataset.id;
    switch (b.dataset.act) {
      case 'add': {
        const n = Number(b.dataset.n);
        commit(date, (rec) => { rec.vals[id] = Math.max(0, (Number(rec.vals[id]) || 0) + n); }, numberLabel(id));
        break;
      }
      case 'edit': editNumber(id); break;
      case 'toggle': {
        const t = taskOf(date, id);
        commit(date, (rec) => { rec.vals[id] = rec.vals[id] !== true; },
          (a) => `${t.name} ${a.day.vals[id] ? 'done' : 'not done'}`);
        break;
      }
      case 'eat-manual': editEating(); break;
      case 'import': startImport(); break;
      case 'bed': editBed(b.dataset.date || date); break;
      case 'phone': editPhone(b.dataset.date || date); break;
      case 'add-event': addEvent(); break;
      case 'remove-event': {
        const i = Number(b.dataset.i);
        const ev = resolveDay(date).events[i];
        if (!ev) break;
        commit(date, (rec) => { rec.events = (rec.events || []).filter((_, j) => j !== i); }, () => `Removed ${eventText(ev)}`);
        break;
      }
      case 'dismiss':
        state.meta.dismissed[b.dataset.key] = true;
        save();
        render();
        break;
      case 'apply-settings':
        confirmSheet({
          title: 'Use current settings?',
          message: 'This day will be rescored with today’s task list, targets, weights, bedtime goal and phone allowance. Your entries stay.',
          confirm: 'Rescore day',
        }).then((ok) => {
          if (ok) commit(date, () => applySettingsToDay(date), () => 'Rescored with current settings');
        });
        break;
    }
  }

  function onChange(e) {
    const t = e.target;
    if (t.dataset.act !== 'alt') return;
    const id = t.dataset.id, on = t.checked;
    const task = taskOf(date, id);
    commit(date, (rec) => { rec.alt[id] = on; }, () => `${task.name} day ${on ? 'on' : 'off · rest day'}`);
  }

  /* ---------------- sheets ---------------- */

  function addEvent() {
    let type = null, hours = null;
    const HOURS = [1, 2, 3, 4, 5, 6, 8, 10, 12, ALL_DAY];
    openSheet({
      title: 'Special day',
      className: 'sheet-event',
      html: `<div id="ev-body"></div>`,
      onMount(el, close) {
        const body = el.querySelector('#ev-body');
        const preview = () => {
          const d = resolveDay(date);
          const before = scoreFor(date);
          const withEv = { ...d, events: [...(d.events || []), makeEvent(type, hours)] };
          const after = scoreDay(withEv, eatingFor(date, d));
          const lines = [];
          for (const it of after.items) {
            const was = before.items.find((x) => x.id === it.id);
            if (!was?.active) continue;
            if (it.excused) lines.push(`${esc(it.task.name)}: <b>optional</b> (counts only if it helps)`);
            else if (it.adjusted && Math.round(it.target) !== Math.round(was.target)) {
              lines.push(`${esc(it.task.name)}: ${num(Math.round(was.target))} → <b>${num(Math.round(it.target))}</b>${it.task.type === 'eating' ? '%' : ` ${unitOf(it.task)}`}`);
            }
          }
          if (after.bedGoalEff !== before.bedGoalEff) lines.push(`Bedtime goal: ${fmtClock(before.bedGoalEff)} → <b>${fmtClock(after.bedGoalEff)}</b>`);
          if (after.phoneAllowanceEff !== before.phoneAllowanceEff) lines.push(`Phone allowance: ${fmtDur(before.phoneAllowanceEff)} → <b>${fmtDur(after.phoneAllowanceEff)}</b>`);
          const delta = after.final - before.final;
          return `<div class="ev-preview">${lines.map((l) => `<div>${l}</div>`).join('') || '<div class="muted">No change to today’s targets.</div>'}
            <div class="ev-score">Score now ${before.final.toFixed(1)} → <b>${after.final.toFixed(1)}</b> <span class="muted">(${fmtSigned(delta)})</span></div></div>`;
        };
        const draw = () => {
          if (!type) {
            body.innerHTML = `<p class="sheet-sub">What happened? Time away lowers today’s targets; each kind of day also adds its own leeway.</p>
              <div class="ev-types">${EVENT_TYPES.map((t) => `<button class="ev-type" data-type="${t.id}"><span class="ev-emoji">${t.emoji}</span><span>${esc(t.label)}</span>${ICONS.chevR}</button>`).join('')}</div>`;
            return;
          }
          const t = eventType(type);
          body.innerHTML = `<button class="linklike ev-back" data-back>${ICONS.chevL}<span>All kinds</span></button>
            <div class="ev-title"><span class="ev-emoji">${t.emoji}</span>${esc(t.label)}</div>
            <div class="picker-label">How long?</div>
            <div class="chip-grid five">${HOURS.map((h) => `<button class="chip${h === hours ? ' on' : ''}" data-h="${h}">${h >= ALL_DAY ? 'All day' : `${h} h`}</button>`).join('')}</div>
            ${preview()}
            <div class="sheet-actions"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" data-save>Add</button></div>`;
        };
        draw();
        el.addEventListener('click', (e) => {
          const tb = e.target.closest('[data-type]');
          if (tb) { type = tb.dataset.type; hours = eventType(type).hours; draw(); return; }
          if (e.target.closest('[data-back]')) { type = null; draw(); return; }
          const hb = e.target.closest('[data-h]');
          if (hb) { hours = Number(hb.dataset.h); draw(); return; }
          if (e.target.closest('[data-save]')) {
            const ev = makeEvent(type, hours);
            close();
            commit(date, (rec) => { rec.events = [...(rec.events || []), ev]; }, () => eventText(ev));
          }
        });
      },
    });
  }

  function editNumber(id) {
    const day = resolveDay(date);
    const t = day.tasks.find((x) => x.id === id);
    const cur = day.vals[id];
    const unit = unitOf(t);
    const presets = t.type === 'minutes'
      ? (t.target <= 30 ? [5, 10, 15, 20, 30, 45, 60, 90] : [15, 30, 45, 60, 90, 120, 180, 240])
      : [1, 2, 3, 5, 10, 15, 20, 30];
    openSheet({
      title: t.name,
      html: `<p class="sheet-sub">Set today’s total · target ${num(t.target)} ${esc(unit)}</p>
        <div class="num-field"><input id="num" type="number" inputmode="decimal" min="0" step="any" value="${cur ?? ''}" placeholder="0" aria-label="${esc(t.name)} total"><span>${esc(unit)}</span></div>
        <div class="chip-grid four">${presets.map((p) => `<button class="chip${Number(cur) === p ? ' on' : ''}" data-set="${p}">${p}</button>`).join('')}</div>
        <div class="sheet-actions">
          <button class="btn ghost" data-clear ${cur == null ? 'disabled' : ''}>Clear</button>
          <button class="btn primary" data-save>Save</button>
        </div>`,
      onMount(el, close) {
        const inp = el.querySelector('#num');
        const done = (v) => {
          close();
          commit(date, (rec) => { if (v == null) delete rec.vals[id]; else rec.vals[id] = v; },
            v == null ? () => `${t.name} cleared` : numberLabel(id));
        };
        el.addEventListener('click', (e) => {
          const p = e.target.closest('[data-set]');
          if (p) done(Number(p.dataset.set));
          else if (e.target.closest('[data-save]')) {
            const v = parseFloat(inp.value);
            done(Number.isFinite(v) && v >= 0 ? v : null);
          } else if (e.target.closest('[data-clear]')) done(null);
        });
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') el.querySelector('[data-save]').click(); });
      },
    });
  }

  function editEating() {
    const day = resolveDay(date);
    const e = scoreFor(date).eating;
    const m = day.manual || {};
    openSheet({
      title: 'Calories',
      html: `<p class="sheet-sub">${e.imported
        ? (e.unit === 'items' ? 'This day’s Cronometer import has no calories, so manual calories aren’t combined with it.' : `Added on top of Cronometer (${fmtNum(e.importedH)} healthy · ${fmtNum(e.importedU)} unhealthy).`)
        : 'Enter today’s totals, or import from Cronometer.'}</p>
        <label class="field"><span><i class="key k-h"></i>Healthy kcal</span><input id="eh" type="number" inputmode="numeric" min="0" value="${m.h || ''}" placeholder="0"></label>
        <label class="field"><span><i class="key k-u"></i>Unhealthy kcal</span><input id="eu" type="number" inputmode="numeric" min="0" value="${m.u || ''}" placeholder="0"></label>
        <div class="sheet-actions">
          <button class="btn ghost" data-clear ${day.manual ? '' : 'disabled'}>Clear</button>
          <button class="btn primary" data-save>Save</button>
        </div>`,
      onMount(el, close) {
        const t = day.tasks.find((x) => x.type === 'eating');
        const label = (a) => {
          const it = t && itemOf(a, t.id);
          return it ? `Healthy eating ${Math.round(it.actual)}% / ${num(t.target)}%` : 'Calories saved';
        };
        el.addEventListener('click', (ev) => {
          if (ev.target.closest('[data-save]')) {
            const h = Math.max(0, parseFloat(el.querySelector('#eh').value) || 0);
            const u = Math.max(0, parseFloat(el.querySelector('#eu').value) || 0);
            close();
            commit(date, (rec) => { rec.manual = h || u ? { h, u } : null; }, label);
          } else if (ev.target.closest('[data-clear]')) {
            close();
            commit(date, (rec) => { rec.manual = null; }, label);
          }
        });
      },
    });
  }

  function editBed(d) {
    const day = resolveDay(d);
    const goal = day.bedtimeGoal, cur = day.bed;
    const chips = [];
    for (let k = -2; k <= 6; k++) chips.push(((goal + k * 30) % 1440 + 1440) % 1440);
    const tag = (k) => (k === 0 ? 'goal' : k < 0 ? `${fmtDur(-k * 30)} early` : `${fmtDur(k * 30)} late`);
    openSheet({
      title: d === date ? 'Bedtime' : `Bedtime · ${relDay(d, appToday())}`,
      html: `<p class="sheet-sub">${esc(fmtDate(d, 'short'))} · goal ${fmtClock(goal)} · after midnight counts as late</p>
        <div class="chip-grid three">${chips.map((c, i) => `<button class="chip tall${cur === c ? ' on' : ''}" data-set="${c}">${fmtClock(c)}<small>${tag(i - 2)}</small></button>`).join('')}</div>
        <label class="field"><span>Exact time</span><input id="bt" type="time" value="${clockToInput(cur ?? goal)}"></label>
        <div class="sheet-actions">
          <button class="btn ghost" data-clear ${cur == null ? 'disabled' : ''}>Clear</button>
          <button class="btn primary" data-save>Save</button>
        </div>`,
      onMount(el, close) {
        const done = (v) => { close(); commit(d, (rec) => { rec.bed = v; }, bedLabel); };
        el.addEventListener('click', (e) => {
          const p = e.target.closest('[data-set]');
          if (p) done(Number(p.dataset.set));
          else if (e.target.closest('[data-save]')) { const v = inputToClock(el.querySelector('#bt').value); if (v != null) done(v); }
          else if (e.target.closest('[data-clear]')) done(null);
        });
      },
    });
  }

  function editPhone(d) {
    const day = resolveDay(d);
    const allow = day.phoneAllowance;
    let val = day.phone ?? allow;
    openSheet({
      title: d === date ? 'Phone screen time' : `Screen time · ${relDay(d, appToday())}`,
      className: 'sheet-phone',
      html: `<p class="sheet-sub">${esc(fmtDate(d, 'short'))} · from Settings → Screen Time · allowance ${fmtDur(allow)}</p>
        <div class="dur-readout"><span id="ro"></span><small id="ro-sub"></small></div>
        <div class="picker-label">Hours</div>
        <div class="chip-grid seven" id="hrs">${[...Array(14)].map((_, h) => `<button class="chip" data-h="${h}">${h}</button>`).join('')}</div>
        <div class="picker-label">Minutes</div>
        <div class="chip-grid six" id="mins">${[...Array(12)].map((_, i) => `<button class="chip" data-m="${i * 5}">${String(i * 5).padStart(2, '0')}</button>`).join('')}</div>
        <div class="fine"><button class="chip" data-fine="-1">−1 min</button><button class="chip" data-fine="1">+1 min</button></div>
        <div class="sheet-actions">
          <button class="btn ghost" data-clear ${day.phone == null ? 'disabled' : ''}>Clear</button>
          <button class="btn primary" data-save>Save</button>
        </div>`,
      onMount(el, close) {
        const paint = () => {
          const h = Math.floor(val / 60), m = val % 60;
          el.querySelector('#ro').textContent = `${h}h ${String(m).padStart(2, '0')}m`;
          const over = val - allow;
          el.querySelector('#ro-sub').textContent = over > 0 ? `${fmtDur(over)} over allowance` : `${fmtDur(-over)} under allowance`;
          el.querySelectorAll('[data-h]').forEach((b) => b.classList.toggle('on', +b.dataset.h === h));
          el.querySelectorAll('[data-m]').forEach((b) => b.classList.toggle('on', +b.dataset.m === m - (m % 5) && m % 5 === 0));
        };
        paint();
        el.addEventListener('click', (e) => {
          const t = e.target.closest('button');
          if (!t) return;
          if (t.dataset.h != null) { val = +t.dataset.h * 60 + (val % 60); paint(); }
          else if (t.dataset.m != null) { val = Math.floor(val / 60) * 60 + +t.dataset.m; paint(); }
          else if (t.dataset.fine != null) { val = Math.max(0, Math.min(24 * 60, val + +t.dataset.fine)); paint(); }
          else if (t.hasAttribute('data-save')) { close(); commit(d, (rec) => { rec.phone = val; }, phoneLabel); }
          else if (t.hasAttribute('data-clear')) { close(); commit(d, (rec) => { rec.phone = null; }, phoneLabel); }
        });
      },
    });
  }
}
