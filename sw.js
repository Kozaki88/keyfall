// Keyfall service worker: lets the installed app open and play offline.
// App files: fetched fresh when online (so updates show at once), from the cache when offline.
// Fonts: cached the first time they load.
const CACHE = 'keyfall-v3';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png',
  'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png', 'songs/how-cruel-chords.mid',
  'songs/bach-minuet-g-anh114.mid', 'songs/bach-prelude-c-bwv846.mid', 'songs/beethoven-fur-elise.mid', 'songs/chopin-prelude-e-minor-op28-4.mid'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const font = url.host === 'fonts.googleapis.com' || url.host === 'fonts.gstatic.com';
  if (url.origin !== location.origin && !font) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    if (font) { // fonts never change: cache first
      const hit = await c.match(req);
      if (hit) return hit;
      const r = await fetch(req); if (r.ok || r.type === 'opaque') c.put(req, r.clone()); return r;
    }
    // app files: network first so a new version shows at once; the cache is the offline fallback
    try {
      const r = await fetch(req, { cache: 'no-cache' });
      if (r.ok) c.put(req, r.clone());
      return r;
    } catch (err) {
      const hit = await c.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === 'navigate') return (await c.match('index.html')) || (await c.match('./'));
      return Response.error();
    }
  }));
});
