// Food rating out of 100: the score is the % of a food's calories that count as healthy.
import { esc, openSheet } from './ui.js';

export const scoreText = (s) => (s == null ? 'Not rated' : `${s}% healthy · ${100 - s}% unhealthy`);

const clamp100 = (v) => Math.max(0, Math.min(100, Math.round(v)));

// Coloured dot on a diverging orange → grey → blue scale (colour is never the only cue: the number is shown).
export function scoreDot(score) {
  if (score == null) return '<i class="sdot none"></i>';
  const lo = score < 50;
  return `<i class="sdot ${lo ? 'lo' : 'hi'}" style="--p:${lo ? score * 2 : (score - 50) * 2}%"></i>`;
}

export function scoreBadge(score) {
  return `<span class="score-badge">${scoreDot(score)}<b>${score == null ? '—' : score}</b><small>/100</small></span>`;
}

export function sliderHTML(key, score, name = '') {
  const v = score ?? 50;
  return `<div class="rs${score == null ? ' empty' : ''}" data-key="${esc(key)}" data-score="${score ?? ''}"
      role="slider" tabindex="0" aria-label="${esc(name)}: percent healthy" aria-valuemin="0" aria-valuemax="100"
      aria-valuenow="${score ?? ''}" aria-valuetext="${esc(scoreText(score))}">
    <div class="rs-track"><div class="rs-thumb" style="left:${v}%"></div></div>
  </div>`;
}

export function paintSlider(el, v) {
  el.classList.toggle('empty', v == null);
  if (v != null) el.querySelector('.rs-thumb').style.left = `${v}%`;
  el.setAttribute('aria-valuenow', v ?? '');
  el.setAttribute('aria-valuetext', scoreText(v));
}

/**
 * Wires every .rs slider inside root (event delegation, so re-rendered rows keep working).
 * Tap anywhere on the bar to set a value, or drag sideways. Vertical swipes scroll the page
 * and never change a rating. onLive(key, v, el) fires while dragging; onCommit(key, v, el) on release.
 */
export function bindSliders(root, { onLive, onCommit }) {
  let drag = null;
  const valueAt = (el, x) => {
    const r = el.querySelector('.rs-track').getBoundingClientRect();
    return clamp100(((x - r.left) / r.width) * 100);
  };
  const live = (el, v) => { paintSlider(el, v); onLive?.(el.dataset.key, v, el); };
  const commit = (el, v, orig) => {
    el.dataset.score = v ?? '';
    live(el, v);
    if (v !== orig) onCommit(el.dataset.key, v, el);
  };

  root.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.rs');
    if (!el || e.button > 0) return;
    const orig = el.dataset.score === '' ? null : +el.dataset.score;
    drag = { el, id: e.pointerId, x0: e.clientX, y0: e.clientY, active: e.pointerType === 'mouse', orig, v: orig };
    try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    if (drag.active) { drag.v = valueAt(el, e.clientX); live(el, drag.v); }
  });
  root.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.active) {
      const dx = Math.abs(e.clientX - drag.x0), dy = Math.abs(e.clientY - drag.y0);
      if (dx > 6 && dx > dy) drag.active = true;
      else return;
    }
    drag.v = valueAt(drag.el, e.clientX);
    live(drag.el, drag.v);
  });
  root.addEventListener('pointerup', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (d.active) { commit(d.el, d.v, d.orig); return; }
    // a tap (no real movement) sets the value where you tapped
    if (Math.abs(e.clientX - d.x0) < 8 && Math.abs(e.clientY - d.y0) < 8) commit(d.el, valueAt(d.el, e.clientX), d.orig);
  });
  root.addEventListener('pointercancel', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    live(drag.el, drag.orig); // the browser took over to scroll: undo the preview
    drag = null;
  });
  root.addEventListener('keydown', (e) => {
    const el = e.target.closest?.('.rs');
    if (!el) return;
    const orig = el.dataset.score === '' ? null : +el.dataset.score;
    const cur = orig ?? 50;
    const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }[e.key];
    const v = step != null ? clamp100(cur + step) : e.key === 'Home' ? 0 : e.key === 'End' ? 100 : null;
    if (v == null) return;
    e.preventDefault();
    commit(el, v, orig);
  });
}

// Sheet to type or slide an exact score. onPick(score | null) is called once (null = clear).
export function scoreSheet(food, onPick) {
  let val = food.score;
  openSheet({
    title: food.name,
    className: 'sheet-rate',
    html: `<p class="sheet-sub">Score out of 100 = the % of its calories that count as healthy. The rest count as unhealthy.</p>
      <div class="score-entry">
        <input id="sv" type="number" inputmode="numeric" min="0" max="100" step="1" value="${val ?? ''}" placeholder="—" aria-label="Score out of 100">
        <span>/100</span>
      </div>
      <div class="score-split" id="ss"></div>
      ${sliderHTML('sheet', val, food.name)}
      <div class="chip-grid five">${[0, 25, 50, 75, 100].map((v) => `<button class="chip" data-v="${v}">${v}</button>`).join('')}</div>
      <div class="sheet-actions">
        <button class="btn ghost" data-clear ${food.score == null ? 'disabled' : ''}>Clear</button>
        <button class="btn primary" data-save>Save</button>
      </div>`,
    onMount(el, close) {
      const inp = el.querySelector('#sv'), split = el.querySelector('#ss'), rs = el.querySelector('.rs'), save = el.querySelector('[data-save]');
      const show = (v, typed = false) => {
        val = v;
        if (!typed) inp.value = v ?? '';
        split.textContent = scoreText(v);
        rs.dataset.score = v ?? '';
        paintSlider(rs, v);
        save.disabled = v == null;
        save.textContent = v == null ? 'Save' : `Save ${v}/100`;
      };
      show(val);
      bindSliders(el, { onLive: (_, v) => show(v), onCommit: (_, v) => show(v) });
      inp.addEventListener('input', () => {
        const n = parseInt(inp.value, 10);
        show(Number.isFinite(n) ? clamp100(n) : null, true);
      });
      inp.addEventListener('blur', () => { if (val != null) inp.value = val; });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && val != null) { close(); onPick(val); } });
      el.addEventListener('click', (e) => {
        const c = e.target.closest('[data-v]');
        if (c) show(+c.dataset.v);
        else if (e.target.closest('[data-save]') && val != null) { close(); onPick(val); }
        else if (e.target.closest('[data-clear]')) { close(); onPick(null); }
      });
    },
  });
}
