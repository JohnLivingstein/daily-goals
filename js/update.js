// Keeps the installed app current. The service worker serves the cached app instantly
// and downloads new versions in the background; when one takes over, reload into it.
import { flush } from './store.js';
import { showToast } from './ui.js';

let reg = null;
let wantReload = false;
const bootAt = Date.now();

const reload = async () => { await flush(); location.reload(); };

export function initUpdates() {
  const local = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if (!('serviceWorker' in navigator) || !(location.protocol === 'https:' || local)) return;
  const hadController = !!navigator.serviceWorker.controller;

  navigator.serviceWorker.register('sw.js').then((r) => { reg = r; }).catch((e) => console.warn('SW registration failed', e));

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return; // first install, nothing to switch from
    // Right after launch (or when asked), switch straight away; otherwise don't interrupt.
    const fresh = Date.now() - bootAt < 20000 && !document.querySelector('.sheet-wrap');
    if (wantReload || fresh) { reload(); return; }
    showToast({ html: '<b>Update ready</b> · a new version was downloaded', action: { label: 'Reload', fn: reload }, duration: 15000 });
  });

  // Home Screen apps often resume instead of relaunching, so look for updates on resume too.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') reg?.update().catch(() => {});
  });
}

// Returns 'updating' | 'current' | 'offline' | 'unsupported'.
export async function checkForUpdate() {
  if (!reg) return 'unsupported';
  wantReload = true;
  try {
    await reg.update();
  } catch {
    wantReload = false;
    return 'offline';
  }
  if (reg.installing || reg.waiting) return 'updating';
  wantReload = false;
  return 'current';
}
