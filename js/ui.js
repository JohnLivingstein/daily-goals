// Small UI toolkit: sheets, toasts, animations, files.

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmtNum = (n) => Math.round(n).toLocaleString('en-US');
export const fmtSigned = (x, d = 1) => {
  const v = Number(x.toFixed(d));
  return (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v).toFixed(d);
};
export const fmtPts = (x) => (Math.abs(x) < 0.05 ? '0.0' : fmtSigned(x));
export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

/* ---------------- bottom sheet ---------------- */

export function openSheet({ title, html, onMount, className = '' }) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `
    <div class="sheet-backdrop" data-close></div>
    <div class="sheet ${className}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="sheet-grab" aria-hidden="true"></div>
      <div class="sheet-head"><h3>${esc(title)}</h3><button class="icon-btn" data-close aria-label="Close">${ICONS.x}</button></div>
      <div class="sheet-body">${html}</div>
    </div>`;
  document.body.appendChild(wrap);
  document.body.classList.add('sheet-open');
  const sheet = wrap.querySelector('.sheet');

  // Keep the sheet above the iOS keyboard.
  const vv = window.visualViewport;
  const fit = () => {
    if (!vv) return;
    const covered = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    sheet.style.transform = covered > 0 ? `translateY(-${covered}px)` : '';
  };
  vv?.addEventListener('resize', fit);
  vv?.addEventListener('scroll', fit);

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    vv?.removeEventListener('resize', fit);
    vv?.removeEventListener('scroll', fit);
    document.removeEventListener('keydown', onKey);
    wrap.classList.remove('open');
    document.activeElement?.blur?.();
    setTimeout(() => {
      wrap.remove();
      if (!document.querySelector('.sheet-wrap')) document.body.classList.remove('sheet-open');
    }, 260);
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  wrap.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
  onMount?.(sheet, close);
  requestAnimationFrame(() => wrap.classList.add('open'));
  return close;
}

export function confirmSheet({ title, message, confirm = 'OK', danger = false, cancel = 'Cancel' }) {
  return new Promise((resolve) => {
    let answered = false;
    openSheet({
      title,
      html: `<p class="sheet-text">${message}</p>
        <div class="sheet-actions">
          <button class="btn ghost" data-no>${esc(cancel)}</button>
          <button class="btn ${danger ? 'danger' : 'primary'}" data-yes>${esc(confirm)}</button>
        </div>`,
      onMount(el, close) {
        el.querySelector('[data-yes]').onclick = () => { answered = true; close(); resolve(true); };
        el.querySelector('[data-no]').onclick = () => { answered = true; close(); resolve(false); };
        el.closest('.sheet-wrap').addEventListener('click', (e) => {
          if (!answered && e.target.closest('[data-close]')) resolve(false);
        });
      },
    });
  });
}

/* ---------------- toast ---------------- */

let toastTimer = null;
export function showToast({ html, tone = 'neutral', undo, action, duration = 3400 }) {
  if (undo) action = { label: 'Undo', fn: undo };
  const layer = document.getElementById('toast-layer');
  layer.querySelectorAll('.toast').forEach((t) => t.remove());
  const el = document.createElement('div');
  el.className = `toast tone-${tone}`;
  el.setAttribute('role', 'status');
  el.innerHTML = `<span class="toast-text">${html}</span>${action ? `<button class="toast-undo">${esc(action.label)}</button>` : ''}`;
  layer.appendChild(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('show')));
  const hide = () => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); };
  if (action) el.querySelector('.toast-undo').onclick = () => { clearTimeout(toastTimer); hide(); action.fn(); };
  el.addEventListener('click', (e) => { if (!e.target.closest('.toast-undo')) { clearTimeout(toastTimer); hide(); } });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hide, action ? duration + 1500 : duration);
}

/* ---------------- animations ---------------- */

export function countUp(el, from, to, dur = 750) {
  cancelAnimationFrame(el._raf);
  if (reducedMotion() || from === to) { el.textContent = to.toFixed(1); return; }
  const t0 = performance.now();
  const step = (t) => {
    const p = Math.min(1, (t - t0) / dur);
    const e = 1 - Math.pow(1 - p, 3);
    el.textContent = (from + (to - from) * e).toFixed(1);
    if (p < 1) el._raf = requestAnimationFrame(step);
  };
  el.textContent = from.toFixed(1);
  el._raf = requestAnimationFrame(step);
}

export function tween(dur, fn) {
  if (reducedMotion()) { fn(1); return; }
  const t0 = performance.now();
  const step = (t) => {
    const p = Math.min(1, (t - t0) / dur);
    fn(1 - Math.pow(1 - p, 3));
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export function burst(target) {
  if (!target) return;
  const b = document.createElement('div');
  b.className = 'burst';
  b.setAttribute('aria-hidden', 'true');
  b.innerHTML = `<svg viewBox="0 0 52 52" class="burst-check"><circle cx="26" cy="26" r="23"/><path d="M15.5 27.5l7 7 14-15"/></svg>`
    + Array.from({ length: 12 }, (_, i) => `<i style="--a:${i * 30}deg;--d:${i % 2 ? 30 : 40}px"></i>`).join('');
  target.appendChild(b);
  setTimeout(() => b.remove(), 1300);
}

// Light haptic tap. Android: vibrate. iOS 18+: toggling a hidden <input switch> taps the Taptic Engine.
export function haptic() {
  try {
    if (navigator.vibrate) { navigator.vibrate(10); return; }
    const label = document.createElement('label');
    label.ariaHidden = 'true';
    label.style.display = 'none';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    label.appendChild(input);
    document.head.appendChild(label);
    label.click();
    label.remove();
  } catch { /* no haptics */ }
}

/* ---------------- files ---------------- */

export async function saveFile(filename, text, mime = 'application/json') {
  // On iPhone the share sheet ("Save to Files") is the reliable path, especially from a home-screen app.
  if (isIOS() && navigator.canShare) {
    for (const type of [mime, 'text/plain']) {
      const file = new File([text], filename, { type });
      if (navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file] });
          return 'shared';
        } catch (e) {
          if (e.name === 'AbortError') return 'cancelled';
          break;
        }
      }
    }
  }
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return 'downloaded';
}

export function pickFile(accept) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    if (accept) input.accept = accept;
    input.style.cssText = 'position:fixed;left:-1000px;top:0;opacity:0';
    document.body.appendChild(input);
    input.addEventListener('change', () => { resolve(input.files?.[0] || null); input.remove(); }, { once: true });
    input.addEventListener('cancel', () => { resolve(null); input.remove(); }, { once: true });
    input.click();
  });
}

export const readText = (file) => (file.text ? file.text() : new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(r.result);
  r.onerror = () => rej(r.error);
  r.readAsText(file);
}));

/* ---------------- icons ---------------- */

const svg = (d, extra = '') => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${d}</svg>`;
export const ICONS = {
  today: svg('<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 9.8"/>'),
  history: svg('<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'),
  trends: svg('<path d="M4 19h16"/><path d="M5 15l4.5-5 3.5 3 6-7"/>'),
  more: svg('<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>'),
  x: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  chevL: svg('<path d="M15 5l-7 7 7 7"/>'),
  chevR: svg('<path d="M9 5l7 7-7 7"/>'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  upload: svg('<path d="M12 15V4M7.5 8.5L12 4l4.5 4.5"/><path d="M5 14v4.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V14"/>'),
  download: svg('<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5"/><path d="M5 14v4.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V14"/>'),
  moon: svg('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>'),
  phone: svg('<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 18h2"/>'),
  food: svg('<path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M16 21V3c-2 1-3 4-3 7s1 4 3 4"/>'),
  alert: svg('<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17.5v.01"/>'),
  share: svg('<path d="M12 15V4M8 7.5L12 4l4 3.5"/><path d="M8 11H6.5A1.5 1.5 0 0 0 5 12.5v6A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5v-6a1.5 1.5 0 0 0-1.5-1.5H16"/>'),
  up: svg('<path d="M6 15l6-6 6 6"/>'),
  down: svg('<path d="M6 9l6 6 6-6"/>'),
  trash: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
  search: svg('<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>'),
};
