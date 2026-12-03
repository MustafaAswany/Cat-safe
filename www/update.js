// التحديث التلقائي
// - على الويب/آيفون (من الشاشة الرئيسية): service worker
// - على تطبيق الأندرويد: بيجيب نسخة الكود الجديدة من موقع GitHub Pages ويشغلها
(() => {
  const cap = window.Capacitor;
  const native = !!(cap && cap.isNativePlatform && cap.isNativePlatform());
  const whenIdle = (fn) => { if (window.DG && DG.idle()) return fn(); const t = setInterval(() => { if (DG.idle()) { clearInterval(t); fn(); } }, 800); };

  if (!native) {
    if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js').then((reg) => {
      const check = () => reg.update().catch(() => {});
      setInterval(check, 30 * 60 * 1000);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
    }).catch(() => {});
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloading) return;
      reloading = true; window.__updateReady = true;
      whenIdle(() => location.reload());
    });
    return;
  }

  const U = (cap.Plugins && cap.Plugins.CapacitorUpdater) || (cap.registerPlugin && cap.registerPlugin('CapacitorUpdater'));
  if (!U) return;
  U.notifyAppReady().catch(() => {});
  let busy = false;
  async function check() {
    if (busy || !window.REMOTE_BASE) return; busy = true;
    try {
      const remote = await (await fetch(REMOTE_BASE + 'version.json?t=' + Date.now(), { cache: 'no-store' })).json();
      const local = await (await fetch('version.json', { cache: 'no-store' })).json();
      const v = String(remote.version);
      if (v === String(local.version)) return;
      const list = await U.list().catch(() => ({ bundles: [] }));
      let b = (list.bundles || []).find((x) => x.version === v && x.status !== 'error');
      if (!b) b = await U.download({ url: REMOTE_BASE + 'bundle.zip', version: v });
      await U.next({ id: b.id });
      window.__updateReady = true;
      whenIdle(() => U.set({ id: b.id }));
    } catch (e) { /* مفيش نت — نكمل بالنسخة الحالية */ } finally { busy = false; }
  }
  check();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
})();
