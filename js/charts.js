// Hand-rolled SVG charts (no dependencies, works offline).
import { fmtDate } from './dates.js';
import { esc } from './ui.js';

const NS = 'http://www.w3.org/2000/svg';
const f1 = (n) => Math.round(n * 10) / 10;

/* ---------------- mini score chart (day header) ---------------- */

export function drawMini(svg, vals, labels, focus) {
  const W = 148, H = 60, top = 6, bottom = 44, left = 8, right = W - 8;
  const n = vals.length;
  const x = (i) => left + (n === 1 ? (right - left) / 2 : ((right - left) * i) / (n - 1));
  const y = (v) => bottom - ((bottom - top) * Math.max(0, Math.min(10, v))) / 10;
  let path = '', pen = false;
  vals.forEach((v, i) => {
    if (v == null) { pen = false; return; }
    path += `${pen ? 'L' : 'M'}${f1(x(i))} ${f1(y(v))}`;
    pen = true;
  });
  let dots = '';
  vals.forEach((v, i) => {
    if (v == null || i === focus) return;
    dots += `<circle cx="${f1(x(i))}" cy="${f1(y(v))}" r="3" class="mini-dot"/>`;
  });
  const fv = vals[focus];
  const focusDot = fv == null ? '' : `<circle cx="${f1(x(focus))}" cy="${f1(y(fv))}" r="5" class="mini-focus"/>`;
  const lbls = labels.map((l, i) => `<text x="${f1(x(i))}" y="${H - 2}" class="mini-lbl${i === focus ? ' on' : ''}">${esc(l)}</text>`).join('');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = `<line x1="${left}" x2="${right}" y1="${bottom}" y2="${bottom}" class="mini-base"/>
    <line x1="${left}" x2="${right}" y1="${top}" y2="${top}" class="mini-grid"/>
    <path d="${path}" class="mini-line"/>${dots}${focusDot}${lbls}`;
}

/* ---------------- shared helpers ---------------- */

export function niceMax(v, minMax = 1) {
  v = Math.max(v, minMax);
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

function xLabelIdx(n) {
  if (n <= 8) return [...Array(n).keys()];
  const step = Math.ceil(n / 5);
  const out = [];
  for (let i = n - 1; i >= 0; i -= step) out.unshift(i);
  return out;
}

function roundedBar(x, y0, y1, w, r) {
  // grows up from y0 (baseline) to y1; rounded at the data end, square at the baseline
  const h = y0 - y1;
  if (h <= 0.5) return '';
  r = Math.min(r, w / 2, h);
  return `M${f1(x)} ${f1(y0)}V${f1(y1 + r)}Q${f1(x)} ${f1(y1)} ${f1(x + r)} ${f1(y1)}H${f1(x + w - r)}Q${f1(x + w)} ${f1(y1)} ${f1(x + w)} ${f1(y1 + r)}V${f1(y0)}Z`;
}

/**
 * Time chart.
 * opts: {
 *   dates, values (number|null)[], kind: 'line'|'bar'|'dots',
 *   targets?: (number|null)[]  — per-day reference (step line)
 *   targetLabel?, yMin?, yMax?, yTicks?, yFmt?, over?: CSS color for the portion above target,
 *   dotState?: (i) => 'done'|'missed'|'rest'|null  (for kind 'dots'),
 *   tooltip: (i) => html, height?
 * }
 */
export function timeChart(wrap, opts) {
  const { dates, values, kind = 'line', targets, yFmt = (v) => String(Math.round(v)) } = opts;
  const W = Math.max(260, Math.round(wrap.clientWidth || 320));
  const H = opts.height || (kind === 'dots' ? 74 : 168);
  const n = dates.length;
  const finite = values.filter((v) => v != null);
  const tmax = targets ? Math.max(0, ...targets.filter((v) => v != null)) : 0;
  const yMin = opts.yMin ?? 0;
  const yMax = opts.yMax ?? niceMax(Math.max(tmax * 1.25, ...finite, 1));
  const ticks = opts.yTicks || [yMin, (yMin + yMax) / 2, yMax];
  const widest = Math.max(...ticks.map((t) => String(yFmt(t)).length));
  const L = kind === 'dots' ? 8 : Math.max(30, Math.round(widest * 6.3 + 12)), R = 10, T = 12, B = 24;
  const pw = W - L - R, ph = H - T - B;
  const band = pw / n;
  const cx = (i) => L + band * (i + 0.5);
  const y = (v) => T + ph - (ph * (Math.max(yMin, Math.min(yMax, v)) - yMin)) / (yMax - yMin || 1);

  let g = '';
  // grid + y ticks
  if (kind !== 'dots') {
    for (const t of ticks) {
      const yy = f1(y(t));
      g += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" class="${t === yMin ? 'c-base' : 'c-grid'}"/>`;
      g += `<text x="${L - 6}" y="${yy}" class="c-ytick" dy="0.32em">${esc(yFmt(t))}</text>`;
    }
  }
  // x labels
  for (const i of xLabelIdx(n)) {
    const lbl = n <= 8 ? fmtDate(dates[i], 'wd') : fmtDate(dates[i], 'md');
    const anchor = n > 8 && i === n - 1 ? 'end' : n > 8 && i === 0 ? 'start' : 'middle';
    const xx = anchor === 'end' ? Math.min(cx(i) + 4, W - 2) : cx(i);
    g += `<text x="${f1(xx)}" y="${H - 6}" class="c-xtick" text-anchor="${anchor}">${esc(lbl)}</text>`;
  }

  // marks
  if (kind === 'bar') {
    const bw = Math.max(1.5, Math.min(24, band * 0.68));
    const r = bw >= 6 ? 4 : 1;
    values.forEach((v, i) => {
      if (v == null || v <= 0) return;
      const x0 = cx(i) - bw / 2, base = y(yMin);
      const tg = targets?.[i];
      if (opts.over && tg != null && tg > 0 && v > tg) {
        const yt = y(tg), gap = 2;
        g += `<path d="${roundedBar(x0, base, yt, bw, 0)}" class="c-bar"/>`;
        g += `<path d="${roundedBar(x0, yt - gap, y(v), bw, r)}" style="fill:${opts.over}"/>`;
      } else {
        g += `<path d="${roundedBar(x0, base, y(v), bw, r)}" class="c-bar"/>`;
      }
    });
  } else if (kind === 'line') {
    let d = '', area = '', pen = false, segStart = null, lastX = null;
    const closeArea = () => { if (segStart != null) area += `L${f1(lastX)} ${f1(y(yMin))}L${f1(segStart)} ${f1(y(yMin))}Z`; segStart = null; };
    values.forEach((v, i) => {
      if (v == null) { pen = false; closeArea(); return; }
      d += `${pen ? 'L' : 'M'}${f1(cx(i))} ${f1(y(v))}`;
      if (!pen) { segStart = cx(i); area += `M${f1(cx(i))} ${f1(y(v))}`; } else area += `L${f1(cx(i))} ${f1(y(v))}`;
      lastX = cx(i);
      pen = true;
    });
    closeArea();
    g += `${opts.area === false ? '' : `<path d="${area}" class="c-area"/>`}<path d="${d}" class="c-line"/>`;
    const showDots = n <= 31;
    values.forEach((v, i) => {
      if (v == null) return;
      const isolated = values[i - 1] == null && values[i + 1] == null;
      if (showDots || isolated || i === n - 1) g += `<circle cx="${f1(cx(i))}" cy="${f1(y(v))}" r="${showDots || isolated ? 4 : 4.5}" class="c-dot"/>`;
    });
  } else if (kind === 'dots') {
    const r = Math.max(2.5, Math.min(7, band * 0.36));
    const yy = T + (H - T - B) / 2;
    dates.forEach((_, i) => {
      const s = opts.dotState(i);
      if (!s) return;
      if (s === 'done') g += `<circle cx="${f1(cx(i))}" cy="${yy}" r="${r}" class="c-dot-done"/>`;
      else if (s === 'missed') g += `<circle cx="${f1(cx(i))}" cy="${yy}" r="${Math.max(1.8, r - 1)}" class="c-dot-missed"/>`;
      else g += `<circle cx="${f1(cx(i))}" cy="${yy}" r="${Math.max(1.2, r * 0.32)}" class="c-dot-rest"/>`;
    });
  }

  // target / limit step line, drawn over marks
  if (targets && kind !== 'dots') {
    let d = '', prev = null;
    targets.forEach((t, i) => {
      if (t == null) { prev = null; return; }
      const x0 = L + band * i, x1 = L + band * (i + 1), yy = f1(y(t));
      d += prev == null ? `M${f1(x0)} ${yy}` : `L${f1(x0)} ${yy}`;
      d += `L${f1(x1)} ${yy}`;
      prev = t;
    });
    g += `<path d="${d}" class="c-target"/>`;
    if (opts.targetLabel) {
      const last = targets.findLastIndex((t) => t != null);
      if (last >= 0) g += `<text x="${W - R}" y="${f1(y(targets[last]) - 5)}" class="c-tlabel" text-anchor="end">${esc(opts.targetLabel)}</text>`;
    }
  }

  g += `<line class="c-cross" x1="0" x2="0" y1="${T}" y2="${T + ph}" visibility="hidden"/>`;

  wrap.classList.add('chart');
  wrap.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opts.label || 'Chart')}">${g}</svg>`;
  if (opts.tooltip) attachHover(wrap, wrap.querySelector('svg'), n, cx, opts.tooltip);
}

function attachHover(wrap, svg, n, cx, tooltip) {
  const tip = document.createElement('div');
  tip.className = 'tip';
  wrap.appendChild(tip);
  const cross = svg.querySelector('.c-cross');
  let hideTimer = null;
  const show = (clientX) => {
    clearTimeout(hideTimer);
    const r = svg.getBoundingClientRect();
    const x = ((clientX - r.left) / r.width) * svg.viewBox.baseVal.width;
    let best = 0, bd = Infinity;
    for (let i = 0; i < n; i++) { const d = Math.abs(cx(i) - x); if (d < bd) { bd = d; best = i; } }
    cross.setAttribute('x1', cx(best));
    cross.setAttribute('x2', cx(best));
    cross.setAttribute('visibility', 'visible');
    tip.innerHTML = tooltip(best);
    tip.classList.add('on');
    const tw = tip.offsetWidth, px = (cx(best) / svg.viewBox.baseVal.width) * r.width;
    tip.style.left = `${Math.max(0, Math.min(r.width - tw, px - tw / 2))}px`;
  };
  const hide = () => { cross.setAttribute('visibility', 'hidden'); tip.classList.remove('on'); };
  svg.addEventListener('pointerdown', (e) => show(e.clientX));
  svg.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' || e.buttons) show(e.clientX); });
  svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
  svg.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') hideTimer = setTimeout(hide, 2600); });
  svg.addEventListener('pointercancel', hide);
}

// Accessible data table under a chart.
export function dataTable(headers, rows) {
  return `<details class="table-view"><summary>Show data</summary><div class="table-scroll"><table>
    <thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody>
  </table></div></details>`;
}

// Score -> calendar color step 0..9 (sequential ramp defined in CSS).
export const scoreStep = (s) => Math.max(0, Math.min(9, Math.floor(s)));
