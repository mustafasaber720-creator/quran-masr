const V = 'quran-masr-2.13.11';
const SHELL = ['./', './index.html', './styles.css?v=2.13.11', './app.js?v=2.13.11', './stories.js?v=2.13.11', './i18n-strings.js?v=2.13.11', './i18n.js?v=2.13.11', './data.js?v=2.13.11', './text.js?v=2.13.11', './pages.js?v=2.13.11', './audio/wirattil.mp3?v=2.13.11', './manifest.webmanifest', './TANZIL-LICENSE.txt', './fonts/amiri-quran-arabic.woff2', './icons/icon-192.png', './icons/apple-touch-icon.png', './icons/icon-512.png'];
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
    /* التطبيق نفسه بس هو اللي بيتحفظ كصفحة أوفلاين. أي صفحة تانية (زي /get/)
       تروح للشبكة عادي وما تبوّظش نسخة index.html المحفوظة. */
    const root = new URL('./', self.location).pathname;
    if (url.pathname !== root && url.pathname !== root + 'index.html') return;
    e.respondWith(fetch(req).then(r => {
      const copy = r.clone();
      caches.open(V).then(c => c.put('./index.html', copy));
      return r;
    }).catch(() => caches.match('./index.html')));
    return;
  }
  /* الصوت والخطوط: الشبكة الأول. الملفات دي جوه التطبيق نفسه، فمفيش داعي
     نرجع لنسخة قديمة محفوظة في الكاش لو التطبيق اتحدّث. */
  if (/\.(mp3|woff2)$/i.test(url.pathname)) {
    e.respondWith(fetch(req).then(r => {
      const copy = r.clone();
      caches.open(V).then(c => c.put(req, copy));
      return r;
    }).catch(() => caches.match(req)));
    return;
  }
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => {
    const copy = r.clone();
    caches.open(V).then(c => c.put(req, copy));
    return r;
  }).catch(() => hit)));
});
