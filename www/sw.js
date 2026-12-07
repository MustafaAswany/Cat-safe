// Service worker: يخلي اللعبة تشتغل من غير نت، ويجيب التحديث لوحده.
// رقم البناء بيتغير مع كل رفع على GitHub، فالمتصفح بيلاحظ إن في نسخة جديدة.
const CACHE = 'cat-safe-__BUILD__';
const FILES = ['./', 'index.html', 'matter.min.js', 'config.js', 'levels.js', 'game.js', 'update.js', 'version.json',
  'boot.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname.endsWith('.apk') || u.pathname.endsWith('.zip')) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((r) => r || fetch(e.request)));
});
