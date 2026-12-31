const CACHE = 'mymemory-v34';
const SHELL = ['./', './index.html', './styles.css?v=21', './app.js?v=31', './config.js?v=22', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon.svg', './bg-memory.jpg'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => { })); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.origin !== location.origin) return;            // Supabase API always goes to network
  if (url.pathname.endsWith('version.json')) { e.respondWith(fetch(e.request).catch(() => caches.match(e.request))); return; }
  e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
    const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => { }); return res;
  }).catch(() => caches.match('./index.html'))));
});
