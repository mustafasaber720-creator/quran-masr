const V = 'quran-masr-v58';
const SHELL = ['./', './index.html', './styles.css?v=58', './app.js?v=58', './data.js?v=58', './adhkar.js?v=58', './text.js?v=58', './pages.js?v=58', './audio/wirattil.mp3', './manifest.webmanifest', './TANZIL-LICENSE.txt', './fonts/amiri-quran-arabic.woff2', './icons/icon-192.png', './icons/apple-touch-icon.png', './icons/icon-512.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // audio comes from the CDN, cached in IndexedDB instead
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(r => {
      const copy = r.clone();
      caches.open(V).then(c => c.put('./index.html', copy));
      return r;
    }).catch(() => caches.match('./index.html')));
    return;
  }
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => {
    const copy = r.clone();
    caches.open(V).then(c => c.put(req, copy));
    return r;
  }).catch(() => hit)));
});
