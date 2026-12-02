// "More": task list, habit limits, food, backup/restore, scoring notes.
import {
  state, save, settingsChanged, newTaskId, unratedKeys, backupPayload, parseBackup, restoreBackup, markBackedUp, recordDates,
} from '../store.js';
import { appToday, fmtClock, fmtDur, clockToInput, inputToClock, daysBetween, keyOf } from '../dates.js';
import { weightOf, phonePenalty, latePenalty, earlyBonus, PHONE, LATE, EARLY } from '../scoring.js';
import {
  esc, openSheet, showToast, confirmSheet, saveFile, pickFile, readText, ICONS, isIOS, isStandalone,
} from '../ui.js';
import { startImport } from './foods.js';
import { APP_VERSION } from '../version.js';
import { checkForUpdate } from '../update.js';

const fmtMax = (v) => v.toFixed(1);

const TYPE_LABEL = { minutes: 'Minutes', count: 'Count', check: 'Done / not done', eating: 'Healthy eating' };

function taskSummary(t) {
  const sched = t.schedule === 'alternate' ? 'every other day' : 'daily';
  const tgt = t.type === 'check' ? 'done' : t.type === 'eating' ? `${t.target}% healthy` : `${t.target} ${t.type === 'minutes' ? 'min' : (t.unit || '')}`;
  return `${tgt} · ${sched}`;
}

export function SettingsView() {
  let root;
  return {
    tab: 'more',
    mount(el) {
      root = el;
      root.addEventListener('click', onClick);
      render();
    },
    refresh: () => render(),
  };

  function render() {
    const s = state.settings;
    const total = s.tasks.reduce((a, t) => a + weightOf(t), 0);
    const unrated = unratedKeys().length;
    const rated = Object.keys(state.foods).length - unrated;
    const lb = state.meta.lastBackupAt;
    const lbDays = lb ? daysBetween(keyOf(new Date(lb)), keyOf(new Date())) : null;
    const lbText = !lb ? 'Never backed up' : lbDays === 0 ? 'Last backup: today' : lbDays === 1 ? 'Last backup: yesterday' : `Last backup: ${lbDays} days ago`;
    const nDays = recordDates().length;

    root.innerHTML = `
      <header class="pagehead"><h1>More</h1></header>
      <div class="content">
        <section class="group">
          <h2 class="group-title">Goal tasks</h2>
          <div class="card list">
            ${s.tasks.map((t, i) => `
              <div class="task-row">
                <a class="task-row-main" href="#/task/${esc(t.id)}">
                  <span class="task-row-name">${esc(t.name)}</span>
                  <span class="task-row-meta">${esc(taskSummary(t))} · P${t.priority} × D${t.difficulty}</span>
                </a>
                <span class="wchip big" title="Weight">×${weightOf(t)}</span>
                <span class="reorder">
                  <button class="icon-btn sm" data-act="up" data-i="${i}" aria-label="Move ${esc(t.name)} up" ${i === 0 ? 'disabled' : ''}>${ICONS.up}</button>
                  <button class="icon-btn sm" data-act="down" data-i="${i}" aria-label="Move ${esc(t.name)} down" ${i === s.tasks.length - 1 ? 'disabled' : ''}>${ICONS.down}</button>
                </span>
              </div>`).join('')}
            <a class="row-link accent" href="#/task/new">${ICONS.plus}<span>Add task</span></a>
          </div>
          <p class="foot-note">Total weight ${total}. Weight = priority × difficulty. Changes apply to today and future days; past days keep the settings they were scored with.</p>
        </section>

        <section class="group">
          <h2 class="group-title">Habits that cost points</h2>
          <div class="card list">
            <button class="row-link" data-act="bedgoal">${ICONS.moon}<span>Bedtime goal</span><span class="row-val">${fmtClock(s.bedtimeGoal)}</span></button>
            <button class="row-link" data-act="weight" data-kind="bed">${ICONS.moon}<span>Bedtime weight</span><span class="row-val">×${s.bedMult} · max −${fmtMax(LATE.max * s.bedMult)}</span></button>
            <button class="row-link" data-act="allowance">${ICONS.phone}<span>Phone allowance</span><span class="row-val">${fmtDur(s.phoneAllowance)}</span></button>
            <button class="row-link" data-act="weight" data-kind="phone">${ICONS.phone}<span>Phone weight</span><span class="row-val">×${s.phoneMult} · max −${fmtMax(PHONE.max * s.phoneMult)}</span></button>
          </div>
          <p class="foot-note">Weight scales how much these habits move your day score. Changes apply from today; past days keep the weight they were scored with.</p>
        </section>

        <section class="group">
          <h2 class="group-title">Food</h2>
          <div class="card list">
            <button class="row-link" data-act="import">${ICONS.upload}<span>Import from Cronometer</span></button>
            <a class="row-link" href="#/foods">${ICONS.food}<span>My foods</span><span class="row-val">${rated} rated</span></a>
            ${unrated ? `<a class="row-link" href="#/review">${ICONS.alert}<span>Needs rating</span><span class="badge">${unrated}</span></a>` : ''}
          </div>
          <p class="foot-note">In Cronometer, open Export Data (in your account settings on cronometer.com), choose a date range and export <b>Servings</b> (“Food &amp; Recipe Entries”). Rate each food once, from Very bad (0% of its calories healthy) to Amazing (100%). Re-importing the same dates replaces them — nothing is double-counted.</p>
        </section>

        <section class="group">
          <h2 class="group-title">Your data</h2>
          <div class="card list">
            <button class="row-link" data-act="backup">${ICONS.download}<span>Back up data</span></button>
            <button class="row-link" data-act="restore">${ICONS.upload}<span>Restore from backup</span></button>
          </div>
          <p class="foot-note">${esc(lbText)} · ${nDays} day${nDays === 1 ? '' : 's'} logged. Everything is stored only on this device — no account, no server. Back up regularly and save the file to iCloud Drive or Files.</p>
        </section>

        ${isIOS() && !isStandalone() ? `<section class="group"><div class="card prompt"><div class="prompt-title">Add to Home Screen</div>
          <div class="muted small">In Safari tap Share, then “Add to Home Screen”. Note: the Home Screen app keeps its own data, separate from Safari — back up here and restore there if you’ve already logged days in Safari.</div></div></section>` : ''}

        <section class="group">
          <h2 class="group-title">How scoring works</h2>
          <div class="card prose">
            <p><b>Credit per task</b> c = actual ÷ target. Up to the target, credit = c. Past it, a bonus that tops out at +30%: 1.5× → 1.16, 2× → 1.23, 3× → 1.29.</p>
            <p><b>Healthy eating</b> c = healthy % ÷ target %. Each imported food’s rating sets how much of its calories count as healthy: Very bad 0%, Bad 25%, OK 50%, Good 75%, Amazing 100%. So 400 kcal of a Good food adds 300 healthy and 100 unhealthy.</p>
            <p><b>Base</b> = 10 × Σ(weight × credit) ÷ Σ(weights of today’s active tasks). Unlogged tasks count as 0. On rest days the every-other-day task is left out entirely.</p>
            <p><b>Penalties</b> follow an S-curve that never exceeds its max. At your current weights: phone up to −${fmtMax(PHONE.max * s.phoneMult)} (−${phonePenalty(s.phoneAllowance + 60, s.phoneAllowance, s.phoneMult).toFixed(1)} at 1 h over), late bedtime up to −${fmtMax(LATE.max * s.bedMult)} (−${latePenalty(60, s.bedMult).toFixed(1)} at 1 h late).</p>
            <p><b>Early bedtime</b> earns up to +${fmtMax(EARLY.max * s.bedMult)} (+${earlyBonus(30, s.bedMult).toFixed(1)} at 30 min early).</p>
            <p><b>Special days</b> (on any day: “+ Special day”). Time away lowers that day’s targets in proportion: 4 h out of a 16 h waking day means targets −25%. Targets never drop below 25%. Out 8 h or more makes done/not-done tasks optional; a full day (holiday, sick) makes the timed goals optional too. Optional tasks count only when doing them raises your score, so a special day can never lower it. Each kind of day adds leeway: eating target −5 to −20 points, a later bedtime goal (concerts, nights out) and extra phone allowance where it makes sense.</p>
            <p><b>Day score</b> = base + bonus − penalties, kept between 0 and 10. The day rolls over at 4:00 AM, so late nights count toward the previous day.</p>
          </div>
        </section>
        <p class="foot-note center">Daily Goals · version ${APP_VERSION} · works offline<br><button class="linklike" data-act="update">Check for updates</button></p>
      </div>`;
  }

  async function onClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const s = state.settings;
    switch (b.dataset.act) {
      case 'up': case 'down': {
        const i = +b.dataset.i, j = b.dataset.act === 'up' ? i - 1 : i + 1;
        [s.tasks[i], s.tasks[j]] = [s.tasks[j], s.tasks[i]];
        settingsChanged();
        render();
        break;
      }
      case 'bedgoal': editBedGoal(); break;
      case 'allowance': editAllowance(); break;
      case 'weight': editWeight(b.dataset.kind); break;
      case 'import': startImport(); break;
      case 'backup': await backup(); break;
      case 'restore': await restore(); break;
      case 'update': {
        const r = await checkForUpdate();
        if (r === 'updating') showToast({ html: 'Downloading the new version — the app will reload…', duration: 8000 });
        else if (r === 'current') showToast({ tone: 'good', html: `You’re up to date · version ${APP_VERSION}` });
        else if (r === 'offline') showToast({ tone: 'warn', html: 'Couldn’t check — are you offline?' });
        else showToast({ html: 'Updates only work in the installed app (https).' });
        break;
      }
    }
  }

  function editWeight(kind) {
    const isPhone = kind === 'phone';
    const key = isPhone ? 'phoneMult' : 'bedMult';
    let m = state.settings[key];
    const OPTS = [1, 1.5, 2, 3, 4];
    const rows = (mult) => (isPhone
      ? [['30 min over', phonePenalty(30, 0, mult)], ['1 h over', phonePenalty(60, 0, mult)], ['2 h over', phonePenalty(120, 0, mult)], ['Worst case', PHONE.max * mult]]
        .map(([l, v]) => [l, `−${v.toFixed(1)}`])
      : [['30 min early', `+${earlyBonus(30, mult).toFixed(1)}`], ['15 min late', `−${latePenalty(15, mult).toFixed(1)}`], ['30 min late', `−${latePenalty(30, mult).toFixed(1)}`],
        ['1 h late', `−${latePenalty(60, mult).toFixed(1)}`], ['2 h late', `−${latePenalty(120, mult).toFixed(1)}`], ['Worst case', `−${fmtMax(LATE.max * mult)}`]]);
    const table = (mult) => `<div class="weight-preview">${rows(mult).map(([l, v]) => `<div><span>${l}</span><b>${v}</b></div>`).join('')}</div>`;
    openSheet({
      title: isPhone ? 'Phone weight' : 'Bedtime weight',
      html: `<p class="sheet-sub">How much ${isPhone ? 'screen time over your allowance' : 'going to bed late (or early)'} moves your day score, out of 10. ×1 is the original setting.</p>
        <div class="chip-grid five" id="wopts">${OPTS.map((o) => `<button class="chip${o === m ? ' on' : ''}" data-m="${o}">×${o}</button>`).join('')}</div>
        <div id="wprev">${table(m)}</div>
        <div class="sheet-actions"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" data-save>Save</button></div>`,
      onMount(el, close) {
        el.addEventListener('click', (e) => {
          const c = e.target.closest('[data-m]');
          if (c) {
            m = +c.dataset.m;
            el.querySelectorAll('[data-m]').forEach((x) => x.classList.toggle('on', +x.dataset.m === m));
            el.querySelector('#wprev').innerHTML = table(m);
          } else if (e.target.closest('[data-save]')) {
            state.settings[key] = m;
            settingsChanged();
            close();
            render();
            showToast({ html: `${isPhone ? 'Phone' : 'Bedtime'} weight ×${m} · applies from today` });
          }
        });
      },
    });
  }

  function editBedGoal() {
    openSheet({
      title: 'Bedtime goal',
      html: `<p class="sheet-sub">Going to bed after this costs points (S-curve, max −1.5). Earlier earns up to +0.5.</p>
        <label class="field"><span>Goal</span><input id="g" type="time" value="${clockToInput(state.settings.bedtimeGoal)}"></label>
        <div class="sheet-actions"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" data-save>Save</button></div>`,
      onMount(el, close) {
        el.querySelector('[data-save]').onclick = () => {
          const v = inputToClock(el.querySelector('#g').value);
          if (v == null) return;
          state.settings.bedtimeGoal = v;
          settingsChanged();
          close();
          render();
          showToast({ html: `Bedtime goal ${fmtClock(v)} · applies from today` });
        };
      },
    });
  }

  function editAllowance() {
    let val = state.settings.phoneAllowance;
    openSheet({
      title: 'Phone allowance',
      html: `<p class="sheet-sub">Screen time above this costs points (S-curve, max −2.0).</p>
        <div class="dur-readout"><span id="ro"></span></div>
        <div class="picker-label">Hours</div>
        <div class="chip-grid seven">${[...Array(7)].map((_, h) => `<button class="chip" data-h="${h}">${h}</button>`).join('')}</div>
        <div class="picker-label">Minutes</div>
        <div class="chip-grid four">${[0, 15, 30, 45].map((m) => `<button class="chip" data-m="${m}">${String(m).padStart(2, '0')}</button>`).join('')}</div>
        <div class="sheet-actions"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" data-save>Save</button></div>`,
      onMount(el, close) {
        const paint = () => {
          el.querySelector('#ro').textContent = fmtDur(val);
          el.querySelectorAll('[data-h]').forEach((x) => x.classList.toggle('on', +x.dataset.h === Math.floor(val / 60)));
          el.querySelectorAll('[data-m]').forEach((x) => x.classList.toggle('on', +x.dataset.m === val % 60));
        };
        paint();
        el.addEventListener('click', (e) => {
          const t = e.target.closest('button');
          if (!t) return;
          if (t.dataset.h != null) { val = +t.dataset.h * 60 + (val % 60); paint(); }
          if (t.dataset.m != null) { val = Math.floor(val / 60) * 60 + +t.dataset.m; paint(); }
          if (t.hasAttribute('data-save')) {
            state.settings.phoneAllowance = val;
            settingsChanged();
            close();
            render();
            showToast({ html: `Phone allowance ${fmtDur(val)} · applies from today` });
          }
        });
      },
    });
  }

  async function backup() {
    const json = JSON.stringify(backupPayload(), null, 1);
    const res = await saveFile(`daily-goals-backup-${appToday()}.json`, json);
    if (res === 'cancelled') return;
    markBackedUp();
    render();
    showToast({ tone: 'good', html: res === 'shared' ? 'Backup ready — choose “Save to Files”' : 'Backup downloaded' });
  }

  async function restore() {
    const file = await pickFile('.json,application/json,text/plain');
    if (!file) return;
    let o;
    try { o = parseBackup(await readText(file)); } catch (err) {
      showToast({ tone: 'bad', html: esc(err.message), duration: 6000 });
      return;
    }
    const days = Object.keys(o.data.days || {}).length, foods = Object.keys(o.data.foods || {}).length;
    const when = o.exportedAt ? new Date(o.exportedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : 'unknown date';
    const ok = await confirmSheet({
      title: 'Restore this backup?',
      message: `Backup from <b>${esc(when)}</b> with ${days} day${days === 1 ? '' : 's'} and ${foods} food${foods === 1 ? '' : 's'}.<br><br>This <b>replaces everything</b> currently on this device.`,
      confirm: 'Replace & restore', danger: true,
    });
    if (!ok) return;
    await restoreBackup(o);
    showToast({ tone: 'good', html: `Restored ${days} days` });
    location.hash = '#/today';
  }
}

/* ---------------- task editor ---------------- */

export function TaskEditView(id) {
  let root;
  const isNew = id === 'new';
  const existing = state.settings.tasks.find((t) => t.id === id);
  const draft = existing ? { ...existing } : { name: '', type: 'minutes', unit: '', target: 30, priority: 3, difficulty: 3, schedule: 'daily' };
  const eatingTaken = state.settings.tasks.some((t) => t.type === 'eating' && t.id !== id);

  return {
    tab: 'more',
    mount(el) {
      root = el;
      if (!isNew && !existing) { location.replace('#/more'); return; }
      root.addEventListener('click', onClick);
      root.addEventListener('input', onInput);
      render();
    },
  };

  function seg(name, opts) {
    return `<div class="seg wide" data-name="${name}">${opts.map(([v, l, dis]) => `<button type="button" class="seg-btn${String(draft[name]) === String(v) ? ' on' : ''}" data-v="${v}" ${dis ? 'disabled' : ''}>${l}</button>`).join('')}</div>`;
  }

  function weightLine() {
    const w = weightOf(draft);
    const others = state.settings.tasks.filter((t) => t.id !== id && t.schedule !== 'alternate').reduce((a, t) => a + weightOf(t), 0);
    const share = Math.round((10 * w) / (others + w) * 10) / 10;
    return `Weight = ${draft.priority} × ${draft.difficulty} = <b>${w}</b> · worth up to ~${share} of 10 points on a typical day`;
  }

  function render() {
    const t = draft;
    const suffix = t.type === 'minutes' ? 'min' : t.type === 'eating' ? '% healthy' : t.type === 'check' ? '' : (t.unit || 'units');
    root.innerHTML = `
      <header class="pagehead">
        <a class="back" href="#/more">${ICONS.chevL}<span>More</span></a>
        <h1>${isNew ? 'New task' : 'Edit task'}</h1>
      </header>
      <div class="content">
        <div class="card form">
          <label class="field"><span>Name</span><input name="name" value="${esc(t.name)}" placeholder="e.g. Practice guitar" autocomplete="off" maxlength="40"></label>
          <div class="field"><span>Input</span>${seg('type', [['minutes', 'Minutes'], ['count', 'Count'], ['check', 'Done'], ['eating', 'Eating', eatingTaken]])}</div>
          ${t.type === 'count' ? `<label class="field"><span>Unit</span><input name="unit" value="${esc(t.unit || '')}" placeholder="pages, glasses…" maxlength="16"></label>` : ''}
          ${t.type === 'check' ? '' : `<label class="field"><span>Target</span><span class="with-suffix"><input name="target" type="number" inputmode="decimal" min="0" step="any" value="${t.target}"><em>${esc(suffix)}</em></span></label>`}
          <div class="field"><span>Priority</span>${seg('priority', [1, 2, 3, 4, 5].map((n) => [n, n]))}</div>
          <div class="field"><span>Difficulty</span>${seg('difficulty', [1, 2, 3, 4, 5].map((n) => [n, n]))}</div>
          <p class="weight-line" id="wl">${weightLine()}</p>
          <div class="field"><span>Schedule</span>${seg('schedule', [['daily', 'Every day'], ['alternate', 'Every other day']])}</div>
          ${t.schedule === 'alternate' ? '<p class="foot-note">Today shows a “day” toggle for this task. It alternates automatically; on off days the task is left out of scoring.</p>' : ''}
          ${t.type === 'eating' ? '<p class="foot-note">Credit = healthy % ÷ target %. Calories come from Cronometer imports, split by each food’s rating (Very bad 0% … Amazing 100% healthy), plus manual entries.</p>' : ''}
        </div>
        <div class="form-actions">
          <button class="btn primary" data-act="save">${isNew ? 'Add task' : 'Save'}</button>
          ${isNew ? '' : '<button class="btn danger-ghost" data-act="delete">Delete task</button>'}
        </div>
        <p class="foot-note center">Applies to today and future days. Past days keep their own settings.</p>
      </div>`;
  }

  function onInput(e) {
    const n = e.target.name;
    if (n === 'name' || n === 'unit') draft[n] = e.target.value;
    if (n === 'target') draft.target = parseFloat(e.target.value);
  }

  async function onClick(e) {
    const sb = e.target.closest('.seg-btn');
    if (sb) {
      const name = sb.closest('.seg').dataset.name;
      const v = sb.dataset.v;
      draft[name] = name === 'priority' || name === 'difficulty' ? +v : v;
      if (name === 'type') {
        if (v === 'eating') { draft.target = 80; draft.unit = '%'; }
        else if (v === 'check') { draft.target = 1; draft.unit = ''; }
        else if (existing?.type !== v && (draft.target === 80 || draft.target === 1)) draft.target = 30;
        if (v === 'minutes') draft.unit = 'min';
      }
      render();
      return;
    }
    const b = e.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'save') {
      draft.name = (draft.name || '').trim();
      if (!draft.name) { showToast({ tone: 'warn', html: 'Give the task a name' }); return; }
      if (draft.type !== 'check' && !(draft.target > 0)) { showToast({ tone: 'warn', html: 'Target must be more than 0' }); return; }
      const clean = {
        id: existing ? existing.id : newTaskId(draft.name),
        name: draft.name, type: draft.type,
        unit: draft.type === 'minutes' ? 'min' : draft.type === 'eating' ? '%' : draft.type === 'count' ? (draft.unit || '').trim() : '',
        target: draft.type === 'check' ? 1 : draft.target,
        priority: draft.priority, difficulty: draft.difficulty, schedule: draft.schedule,
      };
      if (existing) state.settings.tasks[state.settings.tasks.indexOf(existing)] = clean;
      else state.settings.tasks.push(clean);
      settingsChanged();
      showToast({ tone: 'good', html: `${esc(clean.name)} ${existing ? 'saved' : 'added'} · applies from today` });
      location.hash = '#/more';
    } else if (b.dataset.act === 'delete') {
      const ok = await confirmSheet({
        title: `Delete ${esc(existing.name)}?`,
        message: 'It’s removed from today and future days. Past days keep it, so their scores don’t change.',
        confirm: 'Delete', danger: true,
      });
      if (!ok) return;
      state.settings.tasks = state.settings.tasks.filter((t) => t.id !== existing.id);
      settingsChanged();
      showToast({ html: `${esc(existing.name)} deleted` });
      location.hash = '#/more';
    }
  }
}
