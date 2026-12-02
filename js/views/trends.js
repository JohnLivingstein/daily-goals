// Trends: score over time, each task vs target, phone & bedtime vs limits.
import { state, scoreFor } from '../store.js';
import { appToday, addDays, fmtDate, fmtClock, fmtDur } from '../dates.js';
import { bedRel } from '../scoring.js';
import { esc } from '../ui.js';
import { timeChart, dataTable, niceMax } from '../charts.js';

const RANGES = [7, 30, 90];
let range = (() => { try { return +localStorage.getItem('trends-range') || 30; } catch { return 30; } })();

const n1 = (v) => (Math.round(v * 10) / 10).toLocaleString('en-US');

export function TrendsView() {
  let root, onResize, lastW = 0;
  return {
    tab: 'trends',
    mount(el) {
      root = el;
      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-range]');
        if (!b) return;
        range = +b.dataset.range;
        try { localStorage.setItem('trends-range', range); } catch { /* ignore */ }
        render();
      });
      onResize = () => { if (Math.abs(root.clientWidth - lastW) > 8) render(); };
      window.addEventListener('resize', onResize);
      render();
    },
    unmount() { window.removeEventListener('resize', onResize); },
    refresh: () => render(),
  };

  function render() {
    lastW = root.clientWidth;
    const today = appToday();
    const dates = [...Array(range)].map((_, i) => addDays(today, i - range + 1));
    const recs = dates.map((d) => state.days[d] || null);
    const scores = dates.map((d, i) => (recs[i] ? scoreFor(d) : null));
    const vals = scores.map((s) => (s ? s.final : null));
    const logged = vals.filter((v) => v != null);
    const avg = logged.length ? logged.reduce((a, b) => a + b, 0) / logged.length : null;
    const bestI = logged.length ? vals.indexOf(Math.max(...logged)) : -1;

    const tasks = state.settings.tasks;
    const charts = [];

    let html = `
      <header class="pagehead"><h1>Trends</h1>
        <div class="seg" role="tablist">${RANGES.map((r) => `<button class="seg-btn${r === range ? ' on' : ''}" data-range="${r}" role="tab" aria-selected="${r === range}">${r} days</button>`).join('')}</div>
      </header>
      <div class="content">
        <div class="tiles">
          <div class="tile"><div class="tile-label">Average score</div><div class="tile-value">${avg == null ? '—' : avg.toFixed(1)}</div></div>
          <div class="tile"><div class="tile-label">Best day</div><div class="tile-value">${bestI >= 0 ? vals[bestI].toFixed(1) : '—'}</div><div class="tile-sub">${bestI >= 0 ? esc(fmtDate(dates[bestI], 'md')) : ''}</div></div>
          <div class="tile"><div class="tile-label">Days logged</div><div class="tile-value">${logged.length}</div><div class="tile-sub">of ${range}</div></div>
        </div>
        <div class="card chart-card">
          <div class="chart-title">Daily score</div>
          <div class="chart-sub">0–10 · dots are logged days</div>
          <div class="chart-slot" id="c-score"></div>
          ${dataTable(['Day', 'Score'], dates.map((d, i) => [fmtDate(d, 'short'), vals[i] == null ? '—' : vals[i].toFixed(1)]).reverse())}
        </div>
        <section class="group"><h2 class="group-title">Goals vs target</h2>`;

    charts.push(() => timeChart(root.querySelector('#c-score'), {
      dates, values: vals, kind: 'line', yMin: 0, yMax: 10, yTicks: [0, 5, 10], label: 'Daily score',
      tooltip: (i) => `<b>${esc(fmtDate(dates[i], 'short'))}</b><br>${vals[i] == null ? 'Not logged' : `Score ${vals[i].toFixed(1)}`}`,
    }));

    tasks.forEach((t, ti) => {
      const id = `c-task-${ti}`;
      // Use the day's own scoring so special-day adjustments (smaller targets, excused tasks) match the Today screen.
      const rows = dates.map((d, i) => {
        const it = scores[i]?.items.find((x) => x.id === t.id);
        if (!it) return null;
        return { rest: !it.active, excused: it.excused, logged: it.logged, actual: it.actual, target: it.target, met: it.met, type: it.task.type };
      });
      const active = rows.filter((r) => r && !r.rest);
      const hit = active.filter((r) => r.met).length;
      const unit = t.type === 'minutes' ? 'min' : t.type === 'eating' ? '%' : (t.unit || '');
      const avgA = active.length ? active.reduce((a, r) => a + r.actual, 0) / active.length : null;
      let sub = active.length ? `Hit target ${hit} of ${active.length} day${active.length > 1 ? 's' : ''}` : 'No data in this range';
      if (t.type === 'eating' && active.some((r) => r.logged)) {
        const lg = active.filter((r) => r.logged);
        sub += ` · avg ${Math.round(lg.reduce((a, r) => a + r.actual, 0) / lg.length)}% healthy`;
      } else if (t.type !== 'check' && t.type !== 'eating' && avgA != null) sub += ` · avg ${n1(avgA)} ${unit}`;
      if (t.type === 'check') sub = active.length ? `Done ${hit} of ${active.length} ${t.schedule === 'alternate' ? `${t.name.toLowerCase()} days` : 'days'}` : sub;

      html += `<div class="card chart-card">
        <div class="chart-title">${esc(t.name)}</div>
        <div class="chart-sub">${esc(sub)}</div>
        <div class="chart-slot" id="${id}"></div>
        ${t.type === 'check'
          ? '<div class="legend"><span><i class="lg-dot done"></i>Done</span><span><i class="lg-dot missed"></i>Missed</span><span><i class="lg-dot rest"></i>Rest day</span></div>'
          : `<div class="legend"><span><i class="lg-bar"></i>${t.type === 'eating' ? 'Healthy %' : 'Actual'}</span><span><i class="lg-line"></i>Target</span>${t.type !== 'eating' ? '<span><i class="lg-bar bonus"></i>Above target</span>' : ''}</div>`}
        ${dataTable(['Day', t.type === 'eating' ? 'Healthy %' : 'Actual', 'Target'], dates.map((d, i) => {
          const r = rows[i];
          const a = !r ? '—' : r.rest ? (r.excused ? 'Excused' : 'Rest day') : t.type === 'check' ? (r.actual ? 'Done' : 'Missed') : t.type === 'eating' ? (r.logged ? `${Math.round(r.actual)}%` : '—') : n1(r.actual);
          return [fmtDate(d, 'short'), a, !r || r.rest ? '—' : t.type === 'check' ? 'Done' : `${n1(r.target)}${t.type === 'eating' ? '%' : ''}`];
        }).reverse())}
      </div>`;

      charts.push(() => {
        const slot = root.querySelector(`#${id}`);
        const tip = (i) => {
          const r = rows[i];
          const head = `<b>${esc(fmtDate(dates[i], 'short'))}</b><br>`;
          if (!r) return `${head}Not logged`;
          if (r.rest) return `${head}${r.excused ? 'Excused (special day)' : 'Rest day'}`;
          if (t.type === 'check') return `${head}${r.actual ? 'Done ✓' : 'Missed'}`;
          if (t.type === 'eating') return `${head}${r.logged ? `${Math.round(r.actual)}% healthy` : 'No calories'} · target ${n1(r.target)}%`;
          return `${head}${n1(r.actual)} / ${n1(r.target)} ${esc(unit)}`;
        };
        if (t.type === 'check') {
          timeChart(slot, {
            dates, values: dates.map(() => null), kind: 'dots', label: `${t.name} by day`, tooltip: tip,
            dotState: (i) => { const r = rows[i]; return !r ? null : r.rest ? 'rest' : r.actual ? 'done' : 'missed'; },
          });
        } else if (t.type === 'eating') {
          timeChart(slot, {
            dates, kind: 'bar', yMin: 0, yMax: 100, yTicks: [0, 50, 100], yFmt: (v) => `${v}%`, label: `${t.name} healthy percent`,
            values: rows.map((r) => (r && !r.rest && r.logged ? r.actual : null)),
            targets: rows.map((r) => (r && !r.rest ? r.target : null)), tooltip: tip,
          });
        } else {
          const values = rows.map((r) => (r && !r.rest ? r.actual : null));
          const targets = rows.map((r) => (r && !r.rest ? r.target : null));
          const top = niceMax(Math.max(t.target * 1.25, ...values.filter((v) => v != null)));
          timeChart(slot, {
            dates, kind: 'bar', values, targets, yMin: 0, yMax: top, yTicks: [0, top / 2, top],
            yFmt: (v) => n1(v), over: 'var(--bonus)', label: `${t.name} actual vs target`, tooltip: tip,
          });
        }
      });
    });

    // Habits
    const phone = recs.map((r) => (r?.phone != null ? r.phone / 60 : null));
    const allow = scores.map((s) => (s ? s.phoneAllowanceEff / 60 : null));
    const phoneDays = phone.filter((v) => v != null);
    const overDays = recs.filter((r, i) => r?.phone != null && r.phone > scores[i].phoneAllowanceEff).length;
    const phoneTop = niceMax(Math.max(4, ...phoneDays, ...allow.filter((v) => v != null).map((v) => v * 1.4)));

    const bed = recs.map((r) => (r?.bed != null ? bedRel(r.bed) : null));
    const goal = scores.map((s) => (s ? bedRel(s.bedGoalEff) : null));
    const bedDays = bed.filter((v) => v != null);
    const lateDays = recs.filter((r, i) => r?.bed != null && bedRel(r.bed) > bedRel(scores[i].bedGoalEff)).length;
    const goalNow = bedRel(state.settings.bedtimeGoal);
    const allBed = [...bedDays, ...goal.filter((v) => v != null), goalNow];
    const bMin = Math.floor((Math.min(...allBed) - 60) / 60) * 60;
    const bMax = Math.ceil((Math.max(...allBed) + 60) / 60) * 60;
    const avgBed = bedDays.length ? bedDays.reduce((a, b) => a + b, 0) / bedDays.length : null;

    html += `</section>
      <section class="group"><h2 class="group-title">Habits vs limits</h2>
        <div class="card chart-card">
          <div class="chart-title">Phone screen time</div>
          <div class="chart-sub">${phoneDays.length ? `Avg ${fmtDur((phoneDays.reduce((a, b) => a + b, 0) / phoneDays.length) * 60)} · over allowance ${overDays} of ${phoneDays.length} days` : 'No data in this range'}</div>
          <div class="chart-slot" id="c-phone"></div>
          <div class="legend"><span><i class="lg-bar"></i>Within allowance</span><span><i class="lg-bar over"></i>Over</span><span><i class="lg-line"></i>Allowance</span></div>
          ${dataTable(['Day', 'Screen time', 'Allowance'], dates.map((d, i) => [fmtDate(d, 'short'), phone[i] == null ? '—' : fmtDur(phone[i] * 60), allow[i] == null ? '—' : fmtDur(allow[i] * 60)]).reverse())}
        </div>
        <div class="card chart-card">
          <div class="chart-title">Bedtime</div>
          <div class="chart-sub">${bedDays.length ? `Avg ${fmtClock(avgBed)} · late ${lateDays} of ${bedDays.length} nights` : 'No data in this range'}</div>
          <div class="chart-slot" id="c-bed"></div>
          <div class="legend"><span><i class="lg-dot done"></i>Bedtime</span><span><i class="lg-line"></i>Goal</span><span class="muted">higher = later</span></div>
          ${dataTable(['Day', 'Bedtime', 'Goal'], dates.map((d, i) => [fmtDate(d, 'short'), recs[i]?.bed == null ? '—' : fmtClock(recs[i].bed), scores[i] ? fmtClock(scores[i].bedGoalEff) : '—']).reverse())}
        </div>
      </section>
    </div>`;

    charts.push(() => timeChart(root.querySelector('#c-phone'), {
      dates, values: phone, targets: allow, kind: 'bar', yMin: 0, yMax: phoneTop,
      yTicks: [0, phoneTop / 2, phoneTop], yFmt: (v) => `${n1(v)}h`, over: 'var(--warn)', label: 'Phone screen time vs allowance',
      tooltip: (i) => `<b>${esc(fmtDate(dates[i], 'short'))}</b><br>${phone[i] == null ? 'Not logged' : `${fmtDur(phone[i] * 60)}${allow[i] != null && phone[i] > allow[i] ? ` · ${fmtDur((phone[i] - allow[i]) * 60)} over` : ''}`}`,
    }));
    charts.push(() => timeChart(root.querySelector('#c-bed'), {
      dates, values: bed, targets: goal, kind: 'line', area: false, yMin: bMin, yMax: bMax,
      yTicks: [bMin, (bMin + bMax) / 2, bMax].map((v) => Math.round(v / 30) * 30), yFmt: (v) => fmtClock(v).replace(':00', ''),
      label: 'Bedtime vs goal',
      tooltip: (i) => {
        const r = recs[i];
        if (r?.bed == null) return `<b>${esc(fmtDate(dates[i], 'short'))}</b><br>Not logged`;
        const off = bedRel(r.bed) - bedRel(scores[i].bedGoalEff);
        return `<b>${esc(fmtDate(dates[i], 'short'))}</b><br>${fmtClock(r.bed)} · ${off > 0 ? `${fmtDur(off)} late` : off < 0 ? `${fmtDur(-off)} early` : 'on time'}`;
      },
    }));

    root.innerHTML = html;
    charts.forEach((fn) => fn());
  }
}
