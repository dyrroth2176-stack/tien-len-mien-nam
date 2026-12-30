// tools/build.py điền số phiên bản. index.html luôn được lấy mới khi có mạng.
const PREFIX = 'tlmn-';
const CACHE = PREFIX + 'c51d64f62c22';
const ASSETS = [
  './',
  'pwa.js',
  'mobile.css',
  'manifest.webmanifest',
  'vendor/peerjs.min.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-512.png',
  'icons/apple-touch-icon.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

// Các trang github.io của cùng tài khoản dùng chung kho cache, nên chỉ xoá cache của game này.
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

async function fetchPage(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req.url, { cache: 'no-cache', signal: AbortSignal.timeout(5000) });
    if (res.ok) await cache.put('./', res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match('./');
    if (hit) return hit;
    throw err;
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith(fetchPage(req));
    return;
  }
  e.respondWith(
    caches.open(CACHE).then((c) => c.match(req)).then((hit) => hit || fetch(req))
  );
});
