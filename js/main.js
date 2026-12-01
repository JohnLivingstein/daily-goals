// Boot + hash router.
import { load, flush, onSaveError, state } from './store.js';
import { appToday } from './dates.js';
import { showToast, ICONS } from './ui.js';
import { DayView } from './views/day.js';
import { HistoryView } from './views/history.js';
import { TrendsView } from './views/trends.js';
import { SettingsView, TaskEditView } from './views/settings.js';
import { FoodsView, ReviewView } from './views/foods.js';

const app = document.getElementById('app');
const tabbar = document.getElementById('tabbar');
let current = null;
let currentHash = null;
let shownDay = null;
const scrollMemo = {};

function viewFor(hash) {
  const today = appToday();
  let m;
  if (hash === '' || hash === '#' || hash === '#/' || hash === '#/today') return DayView(today, true);
  if ((m = hash.match(/^#\/day\/(\d{4}-\d{2}-\d{2})$/))) {
    if (m[1] >= today) return 'redirect:#/today';
    return DayView(m[1], false);
  }
  if (hash === '#/history') return HistoryView();
  if (hash === '#/trends') return TrendsView();
  if (hash === '#/more') return SettingsView();
  if ((m = hash.match(/^#\/task\/([\w-]+)$/))) return TaskEditView(m[1]);
  if (hash === '#/foods') return FoodsView();
  if ((m = hash.match(/^#\/review(?:\/(\d{4}-\d{2}-\d{2}))?$/))) return ReviewView(m[1]);
  return 'redirect:#/today';
}

function route() {
  const hash = location.hash;
  const v = viewFor(hash);
  if (typeof v === 'string') { location.replace(v.slice(9)); return; }
  if (currentHash) scrollMemo[currentHash] = window.scrollY;
  current?.unmount?.();
  const el = document.createElement('div');
  el.className = 'view';
  app.replaceChildren(el);
  current = v;
  currentHash = hash;
  shownDay = appToday();
  document.documentElement.style.setProperty('--toast-top', '0px');
  // An "Undo" belongs to the screen it came from.
  document.querySelectorAll('#toast-layer .toast').forEach((t) => { if (t.querySelector('.toast-undo')) t.remove(); });
  v.mount(el);
  const keep = hash === '#/history' || hash === '#/foods';
  window.scrollTo(0, keep ? scrollMemo[hash] || 0 : 0);
  tabbar.querySelectorAll('a').forEach((a) => a.classList.toggle('on', a.dataset.tab === v.tab));
}

function buildTabbar() {
  const tabs = [['today', '#/today', 'Today'], ['history', '#/history', 'History'], ['trends', '#/trends', 'Trends'], ['more', '#/more', 'More']];
  tabbar.innerHTML = tabs.map(([id, href, label]) => `<a href="${href}" data-tab="${id}">${ICONS[id]}<span>${label}</span></a>`).join('');
  // Re-tapping the active tab scrolls to top.
  tabbar.addEventListener('click', (e) => {
    const a = e.target.closest('a');
    if (a && a.getAttribute('href') === location.hash) { e.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  });
}

// The app day rolls over at 4 AM; refresh the Today screen if it changes while open.
function checkRollover() {
  if (shownDay && appToday() !== shownDay && (location.hash === '#/today' || location.hash === '')) route();
}

async function boot() {
  buildTabbar();
  try {
    await load();
  } catch (e) {
    app.innerHTML = `<div class="content"><div class="card prompt"><b>Couldn’t open your data.</b><div class="muted small">${String(e.message || e)}</div></div></div>`;
    return;
  }
  onSaveError(() => showToast({ tone: 'bad', html: 'Couldn’t save on this device — storage may be full. Back up from More.', duration: 7000 }));
  window.addEventListener('hashchange', route);
  route();
  setInterval(checkRollover, 30000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
    else checkRollover();
  });
  window.addEventListener('pagehide', () => flush());

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW registration failed', e));
  }
  window.__app = { state: () => state }; // handy for debugging in Safari Web Inspector
}

boot();
