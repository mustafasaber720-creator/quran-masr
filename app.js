(() => {
'use strict';

const D = window.QURAN;
/* نسخة الصفحة دي — بتتكتب وقت البناء من versionName في المانيفست */
const APP_VER = '2.15.2';
try { window.APP_VER = APP_VER; } catch (e) { /* ignore */ }
const AR = '٠١٢٣٤٥٦٧٨٩';
const toAr = v => String(v).replace(/[0-9]/g, d => AR[+d]);
const COLL = new Intl.Collator('ar', { sensitivity: 'base' });
const sortKey = n => n.replace(/^ال/, '').trim();
D.reciters.sort((a, b) => COLL.compare(sortKey(a.name), sortKey(b.name)));
const SUR = {};
D.surahs.forEach(s => { SUR[s.n] = s; });
const pad3 = n => String(n).padStart(3, '0');
const CAP = 6 * 1024 * 1024 * 1024;   // generous: an explicit mushaf download needs ~1.5GB

function fmtBytes(b) {
  if (!b) return '—';
  const mb = b / 1048576;
  if (mb >= 1024) return toAr((mb / 1024).toFixed(1)) + ' جيجا';
  if (mb >= 1) return toAr(mb.toFixed(mb < 10 ? 1 : 0)) + ' ميجا';
  return toAr(Math.round(b / 1024)) + ' كيلو';
}
function fmtTime(s) {
  if (!isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60), x = Math.floor(s % 60);
  return toAr(m) + ':' + toAr(String(x).padStart(2, '0'));
}
function norm(s) {
  return (s || '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[\u064B-\u0652\u0670]/g, '').replace(/\s+/g, ' ').trim();
}
const ICON = {
  play: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M8 5.2v13.6L19 12z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><rect x="7" y="5" width="3.6" height="14" rx="1"/><rect x="13.4" y="5" width="3.6" height="14" rx="1"/></svg>',
  dl: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v9"/><path d="M8.5 10.5L12 14l3.5-3.5"/><path d="M5 18.5h14"/></svg>',
  search: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/></svg>'
};
function ayahWord(n) {
  if (n === 1) return 'آية واحدة';
  if (n === 2) return 'آيتان';
  if (n >= 3 && n <= 10) return toAr(n) + ' آيات';
  return toAr(n) + ' آية';
}

/* ---------------- storage ---------------- */
const DB = 'quran-masr', ST = 'audio', IX = 'idx', TR = 'tr';
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const to = setTimeout(() => rej(new Error('idb timeout')), 4000);
    const r = indexedDB.open(DB, 2);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains(ST)) d.createObjectStore(ST, { keyPath: 'key' });
      if (!d.objectStoreNames.contains(IX)) d.createObjectStore(IX, { keyPath: 'key' });
      /* ترجمات معاني القرآن: مخزن لوحده عشان مايتحسبش مع مساحة التنزيلات */
      if (!d.objectStoreNames.contains(TR)) d.createObjectStore(TR, { keyPath: 'key' });
    };
    r.onsuccess = () => { clearTimeout(to); res(r.result); };
    r.onerror = () => { clearTimeout(to); rej(r.error); };
    r.onblocked = () => { clearTimeout(to); rej(new Error('idb blocked')); };
  });
  return dbp;
}
function tx(store, mode, fn) {
  return db().then(d => new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    const q = fn(t.objectStore(store));
    t.oncomplete = () => res(q && q.result);
    t.onerror = () => rej(t.error);
  }));
}
const idbGet = k => tx(ST, 'readonly', s => s.get(k));
const trGet = k => tx(TR, 'readonly', s => s.get(k));
const trPut = (k, value) => tx(TR, 'readwrite', s => s.put({ key: k, value: value }));
const idbAllIdx = () => tx(IX, 'readonly', s => s.getAll());
const idbClear = () => Promise.all([tx(ST, 'readwrite', s => s.clear()), tx(IX, 'readwrite', s => s.clear())]);
function idbDeleteKeys(keys) {
  return db().then(d => new Promise((res, rej) => {
    const t = d.transaction([ST, IX], 'readwrite');
    keys.forEach(k => { t.objectStore(ST).delete(k); t.objectStore(IX).delete(k); });
    t.oncomplete = () => res(true);
    t.onerror = () => rej(t.error);
  }));
}
function idbPut(key, blob, meta) {
  return db().then(d => new Promise((res, rej) => {
    const t = d.transaction([ST, IX], 'readwrite');
    t.objectStore(ST).put({ key, blob });
    t.objectStore(IX).put(Object.assign({ key, size: blob.size, ts: Date.now() }, meta));
    t.oncomplete = () => res(true);
    t.onerror = () => rej(t.error);
  }));
}

const SAVED = new Map();       // key -> size
const INFLIGHT = new Map();    // key -> promise
const PROGRESS = new Map();    // key -> 0..1
function totalSaved() { let t = 0; SAVED.forEach(v => { t += v; }); return t; }
const keyOf = (rid, mi, sn) => rid + ':' + mi + ':' + sn;
const urlOf = (rid, mi, sn) => {
  const m = D.reciters.find(r => r.id === rid).moshaf[mi];
  /* some sources have no usable pattern (the surah name is inside the filename),
     so a moshaf may carry an explicit list of 114 URLs instead of a template */
  if (m.urls && m.urls[sn - 1]) return m.urls[sn - 1];
  return m.tmpl ? m.tmpl.replace('{s3}', pad3(sn)).replace('{s}', sn) : m.server + pad3(sn) + '.mp3';
};
const knownSize = (rid, mi, sn) => (mi === D.reciters.find(r => r.id === rid).default ? D.sizes[rid + ':' + sn] || 0 : 0);

async function loadSaved() {
  try {
    const rows = await idbAllIdx();
    SAVED.clear();
    rows.forEach(r => SAVED.set(r.key, r.size));
  } catch (e) { /* storage unavailable */ }
}

function isWifi() {
  const c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (!c) return false;
  if (c.saveData) return false;
  return c.type === 'wifi';
}

async function saveTrack(rid, mi, sn, opts) {
  opts = opts || {};
  const key = keyOf(rid, mi, sn);
  if (SAVED.has(key)) return true;
  if (INFLIGHT.has(key)) return INFLIGHT.get(key);
  const p = (async () => {
    const known = knownSize(rid, mi, sn);
    if (known && totalSaved() + known > CAP) {
      setState(key, 'cap');
      return false;
    }
    PROGRESS.set(key, 0);
    paintState(key);
    if (cur && keyOf(cur.rid, cur.mi, cur.sn) === key && !SAVED.has(key)) setPlayerState('بيتشغّل من النت · بيتحفظ في الخلفية…');
    try {
      const resp = await fetch(urlOf(rid, mi, sn), { mode: 'cors', signal: opts.signal });
      if (!resp.ok) throw new Error('http ' + resp.status);
      const len = +(resp.headers.get('Content-Length') || 0);
      const reader = resp.body.getReader();
      const chunks = [];
      let got = 0;
      for (;;) {
        const r = await reader.read();
        if (r.done) break;
        chunks.push(r.value);
        got += r.value.length;
        if (len) { PROGRESS.set(key, got / len); paintState(key); }
      }
      const blob = new Blob(chunks, { type: 'audio/mpeg' });
      await idbPut(key, blob, { rid, mi, sn });
      SAVED.set(key, blob.size);
      PROGRESS.delete(key);
      paintState(key);
      refreshStoreBar();
      if (cur && keyOf(cur.rid, cur.mi, cur.sn) === key) setPlayerState('محفوظة على تليفونك ✓');
      return true;
    } catch (e) {
      PROGRESS.delete(key);
      ERR.add(key);
      paintState(key);
      return false;
    } finally { INFLIGHT.delete(key); }
  })();
  INFLIGHT.set(key, p);
  return p;
}

const ERR = new Set();

/* ---------------- player ---------------- */
const audio = document.getElementById('audio');
const playerEl = document.getElementById('player');
let cur = null;               // {rid, mi, sn}
let queue = [];               // surah numbers
let qIdx = -1;
let objUrl = null;
let scrubbing = false;

function trackUrlNow() { return cur ? urlOf(cur.rid, cur.mi, cur.sn) : ''; }

async function play(rid, mi, sn) {
  stopSplashAudio();   // a surah always wins over the splash verse
  const rec = D.reciters.find(r => r.id === rid);
  if (!rec) return;
  const m = rec.moshaf[mi];
  if (queue.join(',') !== m.surahs.join(',') || !cur || cur.rid !== rid || cur.mi !== mi) {
    queue = m.surahs.slice();
  }
  qIdx = queue.indexOf(sn);
  cur = { rid: rid, mi: mi, sn: sn };

  const key = keyOf(rid, mi, sn);
  autosaveFor = null;
  if (objUrl) { URL.revokeObjectURL(objUrl); objUrl = null; }

  let src = null, cached = null;
  try { cached = await idbGet(key); } catch (e) { cached = null; }
  if (cached && cached.blob) {
    objUrl = URL.createObjectURL(cached.blob);
    src = objUrl;
  } else {
    src = urlOf(rid, mi, sn);
  }
  audio.src = src;
  playerEl.hidden = false;
  requestAnimationFrame(measureBottomPad);
  document.getElementById('pSurah').textContent = 'سورة ' + SUR[sn].name;
  document.getElementById('pReciter').textContent = rec.name;
  document.getElementById('pCur').textContent = '٠:٠٠';
  document.getElementById('pDur').textContent = '٠:٠٠';
  setPlayerState(rec.stream ? 'بيتشغّل من النت' : (cached ? 'محفوظة على تليفونك ✓' : 'بيتشغّل من النت…'));
  markPlaying();
  updateMediaSession(rec, sn);
  try { await audio.play(); } catch (e) { setPlayerState('دوس تشغيل ▶'); }

  if (rec.stream) return;
  if (cached) prefetchNext();
}

/* auto-cache: fired the moment a track actually starts playing (tap, auto-advance,
   next/previous or the queue all end up here), so nothing depends on a tap */
let autosaveFor = null;
const PLAYED = (() => {
  try { return new Set(JSON.parse(localStorage.getItem('quran-played') || '[]')); }
  catch (e) { return new Set(); }
})();
function markPlayed(key) {
  if (PLAYED.has(key)) return;
  PLAYED.add(key);
  try { localStorage.setItem('quran-played', JSON.stringify([...PLAYED].slice(-500))); } catch (e) { /* ignore */ }
}
function prefetchNext() {
  if (!cur || cur.ay) return;
  const nxt = queue[qIdx + 1];
  if (!nxt) return;
  const k = keyOf(cur.rid, cur.mi, nxt);
  if (SAVED.has(k) || INFLIGHT.has(k)) return;
  const curKey = keyOf(cur.rid, cur.mi, cur.sn);
  // wifi always; on mobile data only when the current surah is already saved
  // or this one has been played before
  if (!(isWifi() || SAVED.has(curKey) || PLAYED.has(k))) return;
  saveTrack(cur.rid, cur.mi, nxt);
}
function scheduleAutoSave() {
  if (!cur || cur.ay) return;
  const rec = D.reciters.find(r => r.id === cur.rid);
  if (!rec || rec.stream) return;
  const key = keyOf(cur.rid, cur.mi, cur.sn);
  markPlayed(key);
  if (SAVED.has(key) || INFLIGHT.has(key)) { prefetchNext(); return; }
  if (autosaveFor === key) return;
  autosaveFor = key;
  saveTrack(cur.rid, cur.mi, cur.sn).then(ok => { if (ok) prefetchNext(); });
}

function nextTrack(dir) {
  if (cur && cur.ay) {              // وضع سماع الآية: خطوة آية واحدة
    const n = SUR[cur.sn] ? SUR[cur.sn].ayahs : 0;
    const na = Math.min(n, Math.max(1, cur.ay + dir));
    if (na !== cur.ay) ayPlay(cur.sn, na, cur.ayCont);
    return;
  }
  if (!cur || cur.adhkar) return;   // an أذكار recording is a single track, no queue
  let i = qIdx + dir;
  if (i < 0) i = 0;
  if (i >= queue.length) i = queue.length - 1;
  if (i === qIdx && dir !== 0) return;
  play(cur.rid, cur.mi, queue[i]);
}

function setPlayerState(t) {
  document.getElementById('pState').textContent = t || '';
}

function updateMediaSession(rec, sn) {
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: 'سورة ' + SUR[sn].name,
      artist: rec.name,
      album: 'مصحف مصر',
      artwork: [
        { src: './icons/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: './icons/icon-512.png', sizes: '512x512', type: 'image/png' }
      ]
    });
    navigator.mediaSession.setActionHandler('play', () => audio.play());
    navigator.mediaSession.setActionHandler('pause', () => audio.pause());
    navigator.mediaSession.setActionHandler('previoustrack', () => nextTrack(-1));
    navigator.mediaSession.setActionHandler('nexttrack', () => nextTrack(1));
    navigator.mediaSession.setActionHandler('seekbackward', () => { audio.currentTime = Math.max(0, audio.currentTime - 15); });
    navigator.mediaSession.setActionHandler('seekforward', () => { audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 15); });
  } catch (e) { /* ignore */ }
}

audio.addEventListener('loadedmetadata', () => {
  document.getElementById('pDur').textContent = fmtTime(audio.duration);
});
audio.addEventListener('timeupdate', () => {
  if (scrubbing) return;
  const d = audio.duration || 0;
  const p = d ? (audio.currentTime / d) * 1000 : 0;
  const sk = document.getElementById('pSeek');
  sk.value = String(Math.round(p));
  sk.style.setProperty('--p', (p / 10) + '%');
  document.getElementById('pCur').textContent = fmtTime(audio.currentTime);
});
audio.addEventListener('play', () => { document.getElementById('pPlay').innerHTML = ICON.pause; });
audio.addEventListener('playing', () => { scheduleAutoSave(); });
audio.addEventListener('timeupdate', () => { if (cur && !SAVED.has(keyOf(cur.rid, cur.mi, cur.sn))) scheduleAutoSave(); });
audio.addEventListener('pause', () => { document.getElementById('pPlay').innerHTML = ICON.play; });
audio.addEventListener('ended', () => {
  if (cur && cur.story) return;   // stories.js plays its own parts in order
  if (cur && cur.ay) {            // الآية خلصت: كمّل لو «متصل»، وإلا اسكت
    if (typeof mzTick === 'function' && mzTick()) return;
    const n = SUR[cur.sn] ? SUR[cur.sn].ayahs : 0;
    if (cur.ayCont && cur.ay < n) { ayPlay(cur.sn, cur.ay + 1, true); return; }
    setPlayerState('خلصت الآيات');
    return;
  }
  if (qIdx >= queue.length - 1) { closePlayer(); return; }
  nextTrack(1);
});
audio.addEventListener('error', () => {
  if (!cur) return;
  if (cur.ay) {
    setPlayerState(AY_SAVED.has(ayKey(cur.ayF, cur.sn, cur.ay)) ? 'في مشكلة في الملف المحفوظ' : 'مفيش نت — نزّل آيات السورة الأول');
    return;
  }
  const key = keyOf(cur.rid, cur.mi, cur.sn);
  setPlayerState(SAVED.has(key) ? 'في مشكلة في الملف المحفوظ' : 'مفيش نت — الملف مش محفوظ');
});

document.getElementById('pPlay').addEventListener('click', () => {
  if (!cur) return;
  if (audio.paused) audio.play(); else audio.pause();
});
document.getElementById('pNext').addEventListener('click', () => nextTrack(1));
document.getElementById('pPrev').addEventListener('click', () => nextTrack(-1));
function clearMediaSession() {
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.metadata = null;
    ['play', 'pause', 'stop', 'previoustrack', 'nexttrack', 'seekbackward', 'seekforward', 'seekto'].forEach(a => {
      try { navigator.mediaSession.setActionHandler(a, null); } catch (e) { /* unsupported action */ }
    });
    if (navigator.mediaSession.playbackState) navigator.mediaSession.playbackState = 'none';
  } catch (e) { /* ignore */ }
}

/* X means closed: playback stops and the media notification goes with it */
function closePlayer() {
  if (typeof mzStopAll === 'function') mzStopAll();
  if (window.AY_RESET) window.AY_RESET();
  audio.pause();
  audio.removeAttribute('src');
  try { audio.load(); } catch (e) { /* ignore */ }
  clearMediaSession();
  playerEl.hidden = true;
  requestAnimationFrame(measureBottomPad);
  cur = null;
  queue = [];
  qIdx = -1;
  document.querySelectorAll('.surah.playing').forEach(el => el.classList.remove('playing'));
  syncMini();
}

document.getElementById('pClose').addEventListener('click', closePlayer);

/* ---------- المشغّل المصغّر ----------
   الشاشة الكبيرة بتتقفل بالرجوع أو بالسحب، والصوت بيفضل شغال: إما من خدمة
   التشغيل الأصلية في التطبيق، أو من عنصر الصوت في الصفحة على الموقع. السطر
   الصغير ده بيخلي التحكم في متناول اليد من غير ما يوقف حاجة. */
const miniEl = document.getElementById('mini');
function syncMini() {
  if (!miniEl) return;
  const active = !!cur || (typeof nativeActive !== 'undefined' && nativeActive);
  const show = active && playerEl.hidden;
  if (miniEl.hidden === show) {
    miniEl.hidden = !show;
    requestAnimationFrame(measureBottomPad);
  }
  if (!show) return;
  const t = document.getElementById('pSurah'), r = document.getElementById('pReciter');
  const ic = document.getElementById('miniIco');
  if (t) document.getElementById('miniTitle').textContent = t.textContent || '';
  if (r) document.getElementById('miniReciter').textContent = r.textContent || '';
  if (ic) ic.innerHTML = document.getElementById('pPlay').innerHTML;
}
/* الرجوع بيصغّر المشغّل ومش بيوقف الصوت. الإيقاف الحقيقي هو زر الإغلاق ✕. */
function hidePlayer() {
  playerEl.hidden = true;
  requestAnimationFrame(measureBottomPad);
  syncMini();
}
if (miniEl) {
  const openMini = document.getElementById('miniOpen');
  if (openMini) openMini.addEventListener('click', () => {
    playerEl.hidden = false;
    requestAnimationFrame(measureBottomPad);
    syncMini();
  });
  const togMini = document.getElementById('miniToggle');
  if (togMini) togMini.addEventListener('click', () => { document.getElementById('pPlay').click(); });
  try {
    const mo = new MutationObserver(() => syncMini());
    ['pSurah', 'pReciter', 'pPlay'].forEach(id => {
      const el = document.getElementById(id);
      if (el) mo.observe(el, { childList: true, characterData: true, subtree: true });
    });
  } catch (e) { /* ignore */ }
}
const seekEl = document.getElementById('pSeek');
seekEl.addEventListener('input', () => {
  scrubbing = true;
  const d = audio.duration || 0;
  document.getElementById('pCur').textContent = fmtTime((seekEl.value / 1000) * d);
  seekEl.style.setProperty('--p', (seekEl.value / 10) + '%');
});
seekEl.addEventListener('change', () => {
  const d = audio.duration || 0;
  audio.currentTime = (seekEl.value / 1000) * d;
  scrubbing = false;
});

/* ---------------- rendering ---------------- */
const app = document.getElementById('app');
let view = 'reciters';
let currentRid = null, currentMi = 0;
const HAS_MUALLEM = D.reciters.some(r => (r.region || 'eg') === 'muallem');
/* five tabs, one bar: كل قسم في ضغطة واحدة من أي مكان */
const TABS = [['reciters', 'القراء'], ['read', 'قراءة'], ['adhkar', 'أذكار'], ['qibla', 'القبلة'], ['prayer', 'الصلاة']];
/* القايمة اللي بيفتح عليها التطبيق: خمسة أقسام، كل واحد بسطر تحته بيقول هو إيه.
   التابات تحت اتشالت خلاص، فالقايمة دي هي المدخل الوحيد لكل قسم. */
/* أيقونات القايمة الرئيسية: عائلة واحدة، نفس سماكة الخط ونفس الحجم البصري */
const ROW_ICON = {
  reciters: '<svg viewBox=\'0 0 24 24\' stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"><circle cx=\'9\' cy=\'8.2\' r=\'3\'/><path d=\'M4 19.4c0-2.7 2.2-4.8 5-4.8s5 2.1 5 4.8\'/><path d=\'M17 7.6a5.6 5.6 0 0 1 0 7.2\'/><path d=\'M19.4 5.2a9 9 0 0 1 0 12\'/></svg>',
  read: '<svg viewBox=\'0 0 24 24\' stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d=\'M12 6.5C10.5 5.2 8.4 4.7 5 4.7V18c3.4 0 5.5.5 7 1.8 1.5-1.3 3.6-1.8 7-1.8V4.7c-3.4 0-5.5.5-7 1.8z\'/><path d=\'M12 6.5v13.3\'/></svg>',
  adhkar: '<svg viewBox=\'0 0 24 24\' stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"><circle cx=\'12\' cy=\'9.6\' r=\'5.4\' stroke-dasharray=\'1.5 2.3\'/><path d=\'M12 15.2v2.4\'/><path d=\'M10.4 19.6h3.2\'/></svg>',
  qisas: '<svg viewBox=\'0 0 24 24\' stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d=\'M12 2.8v2\'/><path d=\'M9 4.8h6\'/><path d=\'M8 8.4h8l-1.1 5.8a3.9 3.9 0 0 1-5.8 0z\'/><path d=\'M12 14.2v3.4\'/><path d=\'M9.4 19.6h5.2\'/></svg>',
  sirah: '<svg viewBox=\'0 0 24 24\' stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d=\'M4.6 19.4l1-3.8 9.4-9.4 2.8 2.8-9.4 9.4z\'/><path d=\'M13.2 7.4l2.8 2.8\'/><path d=\'M4.6 19.4l3.2-.8\'/></svg>',
  sahaba: '<svg viewBox=\'0 0 24 24\' stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"><circle cx=\'12\' cy=\'7.6\' r=\'2.9\'/><path d=\'M6.4 20.2c0-3.1 2.5-5.6 5.6-5.6s5.6 2.5 5.6 5.6\'/><path d=\'M3.5 13.4c.7-1.3 1.9-2 3.3-2\'/><path d=\'M20.5 13.4c-.7-1.3-1.9-2-3.3-2\'/></svg>',
  ahdath: '<svg viewBox=\'0 0 24 24\' stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d=\'M12 3.4v2.2\'/><path d=\'M8.6 6.2h6.8\'/><path d=\'M9.4 9.6h5.2\'/><path d=\'M7.2 20.2h9.6\'/><path d=\'M12 6.2v14\'/><path d=\'M5.4 13.2h2.4\'/><path d=\'M16.2 13.2h2.4\'/></svg>',
  arkan: '<svg viewBox=\'0 0 24 24\' stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d=\'M6.2 11.4a5.8 5.8 0 0 1 11.6 0\'/><path d=\'M3.8 20.2h16.4\'/><path d=\'M6.8 20.2v-6.2\'/><path d=\'M9.6 20.2v-8.4\'/><path d=\'M12 20.2v-9.2\'/><path d=\'M14.4 20.2v-8.4\'/><path d=\'M17.2 20.2v-6.2\'/></svg>',
  'ahkam-al-qiraah': '<svg viewBox=\'0 0 24 24\' stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d=\'M4.6 5.4h5.6a1.8 1.8 0 0 1 1.8 1.8v11.4a1.8 1.8 0 0 0-1.8-1.8H4.6z\'/><path d=\'M19.4 5.4h-5.6A1.8 1.8 0 0 0 12 7.2v11.4a1.8 1.8 0 0 1 1.8-1.8h5.6z\'/></svg>',
  'ahkam-al-salah': '<svg viewBox=\'0 0 24 24\' stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d=\'M5.2 20.2v-8.6a6.8 6.8 0 0 1 13.6 0v8.6\'/><path d=\'M4 20.2h16\'/><path d=\'M12 4.8V3\'/><path d=\'M9.4 12.4h5.2\'/></svg>',
  qibla: '<svg viewBox=\'0 0 24 24\' stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"><circle cx=\'12\' cy=\'12\' r=\'8.4\'/><path d=\'M15.2 8.8l-1.9 4.7-4.7 1.9 1.9-4.7z\'/></svg>',
  prayer: '<svg viewBox=\'0 0 24 24\' stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d=\'M4.4 20V12a7.6 7.6 0 0 1 15.2 0v8\'/><path d=\'M3.4 20h17.2\'/><path d=\'M12 4.4V2.8\'/></svg>',
  update: '<svg viewBox=\'0 0 24 24\' stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d=\'M12 4.4v9.8\'/><path d=\'M8.2 10.6L12 14.4l3.8-3.8\'/><path d=\'M4.6 16.4v2.2a1.6 1.6 0 0 0 1.6 1.6h11.6a1.6 1.6 0 0 0 1.6-1.6v-2.2\'/></svg>',
};
const HOME_ROWS = [
  ['reciters', 'المقرئون', toAr(D.reciters.length) + ' قارئًا · مصاحف كاملة ١١٤ سورة'],
  ['read', 'القرآن الكريم — قراءة', '١١٤ سورة بالرسم العثماني مع التفسير'],
  ['adhkar', 'أذكار', 'الصباح والمساء والنوم والاستيقاظ'],
  ['qisas', 'قصص الأنبياء', 'ابن كثير · قراءة وسماع'],
  ['sirah', 'السيرة النبوية', 'ابن هشام · قراءة وسماع'],
  ['sahaba', 'سيرة الصحابة والتابعين', 'الإصابة لابن حجر · قراءة وسماع'],
  ['ahdath', 'أحداث النهاية', 'أشراط الساعة وأهوال القيامة · قراءة'],
  ['arkan', 'أركان الإسلام', 'الشهادتان والصلاة والزكاة والصوم والحج، بادلتها'],
  ['ahkam-al-qiraah', 'أحكام القراءة', 'أدب التلاوة ومخارج الحروف وأحكام التجويد، بأدلتها'],
  ['ahkam-al-salah', 'أحكام الصلاة', 'شروطها وأركانها وواجباتها وسننها ومبطلاتها، بأدلتها'],
  ['qibla', 'القبلة', 'بوصلة على اتجاه الكعبة، ومسافتك منها'],
  ['prayer', 'الصلاة', 'المواقيت على موقعك، الأذان، وتنبيه الفجر']
];
const TAB_HASH = { reciters: '#/reciters', read: '#/read', adhkar: '#/adhkar', qisas: '#/qisas', sirah: '#/sirah', sahaba: '#/sahaba', ahdath: '#/ahdath', arkan: '#/arkan', 'ahkam-al-qiraah': '#/ahkam-al-qiraah', 'ahkam-al-salah': '#/ahkam-al-salah', qibla: '#/qibla', prayer: '#/prayer' };
const REGIONS = [['eg', 'مصر'], ['ar', 'العرب']].concat(HAS_MUALLEM ? [['muallem', 'المعلم']] : []);
let tab = 'reciters';
let region = 'eg';
try {
  const t = localStorage.getItem('quran-tab');
  /* the old bar used the region itself as the tab: keep his place after the update */
  if (t === 'eg' || t === 'ar' || t === 'muallem') { region = t; tab = 'reciters'; }
  else if (TABS.some(x => x[0] === t)) tab = t;
  const rg = localStorage.getItem('quran-region');
  if (REGIONS.some(x => x[0] === rg)) region = rg;
} catch (e) { /* ignore */ }
const tabList = () => D.reciters.filter(r => (r.region || 'eg') === region);

const TAB_ICON = {
  reciters: '<svg viewBox="0 0 24 24"><rect x="9.2" y="3.4" width="5.6" height="9.4" rx="2.8"/><path d="M5.8 11.2a6.2 6.2 0 0 0 12.4 0"/><path d="M12 17.4V20.6"/></svg>',
  read: '<svg viewBox="0 0 24 24"><path d="M12 6.5C10.5 5.2 8.4 4.7 5 4.7V18c3.4 0 5.5.5 7 1.8 1.5-1.3 3.6-1.8 7-1.8V4.7c-3.4 0-5.5.5-7 1.8z"/><path d="M12 6.5v13.3"/></svg>',
  adhkar: '<svg viewBox="0 0 24 24"><path d="M12 4.5c-1.6 0-2.9 1.5-2.9 3.4 0 1.9 1.3 3.4 2.9 3.4s2.9-1.5 2.9-3.4c0-1.9-1.3-3.4-2.9-3.4z"/><path d="M5.2 19.5c0-2.6 3-4.7 6.8-4.7s6.8 2.1 6.8 4.7"/></svg>',
  qibla: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.6"/><path d="M15.4 8.6 13.5 13.5 8.6 15.4 10.5 10.5z"/></svg>',
  prayer: '<svg viewBox="0 0 24 24"><path d="M4 20V12a8 8 0 0 1 16 0v8"/><path d="M4 20h16"/><path d="M12 4v3"/></svg>'
};
/* keep page content clear of the fixed bottom chrome: the tab bar, or the player
   sheet while it is open. Measured, not guessed, so a notch inset or a taller bar
   can never hide the last row again. */
function measureBottomPad() {
  const tb = document.getElementById('tabbar');
  const bar = (tb && !tb.hidden) ? tb.offsetHeight : 0;
  const pl = (playerEl && !playerEl.hidden) ? playerEl.offsetHeight : 0;
  const mn = (miniEl && !miniEl.hidden) ? miniEl.offsetHeight : 0;
  const pad = Math.max(bar, pl, mn, 40) + 26;
  document.documentElement.style.setProperty('--bottom-pad', pad + 'px');
}

function paintTabbar() {
  /* The bottom tab bar is gone: the home list is the way in and every section has a
     back arrow. Nothing to paint - just keep the bottom padding honest for the
     player sheet. */
  requestAnimationFrame(measureBottomPad);
}

/* the arrow every section header carries, back to the list */
function backBtn() { return '<button class="back" id="back" aria-label="رجوع">→</button>'; }

/* the five sections, so the delegated #back handler knows which screens own an arrow */
const SECTION_VIEWS = ['reciters', 'readlist', 'adhkar', 'stories', 'qibla', 'prayer', 'update'];

function renderHome() {
  view = 'home';
  currentRid = null;
  storeRid = null;
  const rows = HOME_ROWS.map((r, i) =>
    '<a class="srow" href="' + TAB_HASH[r[0]] + '">' +
    '<span class="sicon">' + (ROW_ICON[r[0]] || '') + '</span>' +
    '<span class="sbody"><span class="sname">' + r[1] + '</span>' +
    '<span class="smeta">' + r[2] + '</span></span>' +
    '<span class="chev">‹</span></a>').join('') + (UPD ? updRowHtml() : '');
  app.innerHTML =
    '<header class="brand"><div><h1 class="brand-title">مصحف <span>مصر</span></h1>' +
    '<p class="brand-sub">اختار القسم اللي عايزه</p>' +
    '<p class="verline" data-no-i18n>الإصدار ' + toAr(APP_VER) + '</p></div>' + headerActsHtml() + '</header>' +
    '<div class="orn"></div>' +
    '<div id="updSlot"></div>' +
    '<div class="list">' + rows + '</div>' +
    '<p class="ded"><span>صدقة جارية على روح أبي وأموات المسلمين جميعًا.</span><span>ما تنسوناش بدعوة حلوة منكم</span></p>' +
    '<p class="foot">الصوت من <a href="https://mp3quran.net" target="_blank" rel="noopener">mp3quran.net</a> و<a href="https://www.islamhouse.com/" target="_blank" rel="noopener">دار الإسلام</a><br>' +
    'النص العثماني من <a href="https://tanzil.net/" target="_blank" rel="noopener">Tanzil</a> · التفسير الميسر من مجمع الملك فهد</p>';
  paintTabbar();
  updFill();
}

/* the reciters tab keeps the مصر / العرب / المعلم split, as chips inside it */
function regionChips() {
  if (REGIONS.length < 2) return '';
  return '<div class="tabs" role="tablist">' + REGIONS.map(r =>
    '<button class="tab' + (r[0] === region ? ' on' : '') + '" data-region="' + r[0] + '" role="tab" type="button">' + r[1] + '</button>').join('') + '</div>';
}
function bindRegionChips() {
  app.querySelectorAll('.tab[data-region]').forEach(b => b.addEventListener('click', () => {
    region = b.dataset.region;
    try { localStorage.setItem('quran-region', region); } catch (e) { /* ignore */ }
    renderReciters();
    window.scrollTo(0, 0);
  }));
}

function recRow(r) {
  const m = r.moshaf[r.default];
  const initial = r.name.replace(/^(الشيخ|القارئ)\s+/, '').charAt(0);
  /* الجنسية في تاب العرب بس، من الجدول اللي اتراجع: علامة هادية جنب الاسم،
     ومصدرها الجدول مش حقل الدولة القديم، عشان مفيش معلومة غير مؤكدة تتعرض */
  const arab = region === 'ar';
  const nat = (arab && r.nat) ? ' <span class="rec-nat" data-no-i18n>' + r.nat + '</span>' : '';
  return '<a class="rec" href="#/r/' + r.id + '">' +
    '<span class="rec-badge">' + initial + '</span>' +
    '<span class="rec-body"><span class="rec-name">' + r.name + nat +
    (r.deceased ? ' <span class="tag dead">رحمه الله</span>' : '') + '</span>' +
    '<span class="rec-meta"><span>' + ((!arab && r.country) ? r.country + ' · ' : '') + m.name + '</span><span>' + toAr(m.surahs.length) + ' سورة</span></span></span>' +
    '<span class="chev">‹</span></a>';
}

let storeRid = null;                 // reciter shown on the storage bar (null on home)
function reciterKeys(rid) {
  const pre = rid + ':';
  const out = [];
  SAVED.forEach((v, k) => { if (k.indexOf(pre) === 0) out.push(k); });
  return out;
}
function reciterSavedSize(rid) {
  let t = 0;
  reciterKeys(rid).forEach(k => { t += SAVED.get(k) || 0; });
  return t;
}
/* quiet clearing controls, only at the bottom of a reciter page: no bar on the
   home list at all */
function storeFootHtml(rid) {
  const one = rid != null && reciterKeys(rid).length;
  const any = SAVED.size > 0;
  if (!one && !any) return '';
  return '<div class="storefoot" id="storefoot">' +
    (one ? '<button id="clearRec" type="button">مسح القارئ</button>' : '') +
    (any ? '<button id="clearStore" type="button">مسح كل المحفوظ</button>' : '') +
    '</div>';
}

/* الـ١٠٨ قارئ (٣٠ مصري + ٧٣ عربي + ٥ مصاحف معلّم)، والتقسيمة شرايح جوه التاب */
function renderReciters() {
  view = 'reciters';
  tab = 'reciters';
  currentRid = null;
  storeRid = null;
  const list = tabList();
  app.innerHTML =
    '<header class="brand">' + backBtn() + '<div><h1 class="brand-title">مصحف <span>مصر</span></h1>' +
    '<p class="brand-sub">' + toAr(D.reciters.length) + ' قارئًا · مصاحف كاملة</p></div>' + headerActsHtml() + '</header>' +
    '<div class="orn"></div>' +
    regionChips() +
    '<div class="search"><span class="mag">' + ICON.search + '</span><input id="q" type="search" placeholder="دور على قارئ" autocomplete="off" aria-label="بحث عن قارئ"></div>' +
    '<div class="list" id="recList">' + (list.length ? list.map(recRow).join('') : '<div class="empty">مفيش قراء في القسم ده</div>') + '</div>' +
    '<p class="ded"><span>صدقة جارية على روح أبي وأموات المسلمين جميعًا.</span><span>ما تنسوناش بدعوة حلوة منكم</span></p>' +
    '<p class="foot">الصوت من <a href="https://mp3quran.net" target="_blank" rel="noopener">mp3quran.net</a><br>' +
    'أسماء السور وعدد الآيات من <a href="https://alquran.cloud" target="_blank" rel="noopener">alquran.cloud</a></p>';
  bindRegionChips();
  paintTabbar();
  const q = document.getElementById('q');
  q.addEventListener('input', () => {
    const v = norm(q.value);
    const raw = (q.value || '').trim().toLowerCase();
    const cur = list.filter(r => !v || norm(r.name).indexOf(v) >= 0
      || (raw && (r.en || '').toLowerCase().indexOf(raw) >= 0));
    document.getElementById('recList').innerHTML = cur.length ? cur.map(recRow).join('') : '<div class="empty">مفيش قارئ بالاسم ده</div>';
  });
}

function confirmButton(btn, label, action) {
  btn.textContent = 'متأكد؟';
  btn.onclick = async ev => {
    ev.stopPropagation();
    await action();
    refreshStoreBar();
  };
  setTimeout(() => { if (btn.isConnected && btn.textContent === 'متأكد؟') { btn.textContent = label; btn.onclick = null; } }, 3500);
}
function bindClear() {
  const all = document.getElementById('clearStore');
  if (all) all.addEventListener('click', () => confirmButton(all, 'مسح الكل', async () => { await idbClear(); SAVED.clear(); if (window.AY_CLEAR) window.AY_CLEAR(); }));
  const one = document.getElementById('clearRec');
  if (one) one.addEventListener('click', () => confirmButton(one, 'مسح القارئ', async () => {
    const rid = storeRid;
    const keys = reciterKeys(rid);
    await idbDeleteKeys(keys);
    keys.forEach(k => SAVED.delete(k));
    document.querySelectorAll('.surah').forEach(el => {
      const key = el.dataset.key;
      if (key && key.indexOf(rid + ':') === 0) {
        const st = el.querySelector('.sstate');
        if (st) { st.textContent = ''; st.className = 'sstate'; }
        el.classList.remove('saved');
      }
    });
    paintDl(currentRid, currentMi);
  }));
}

function refreshStoreBar() {
  const el = document.getElementById('storefoot');
  const rid = currentRid != null ? currentRid : storeRid;
  const html = storeFootHtml(rid);
  if (el) {
    if (html) el.outerHTML = html; else el.remove();
  } else if (html && view === 'reciter') {
    app.insertAdjacentHTML('beforeend', html);
  } else {
    return;
  }
  bindClear();
}

function stateText(key) {
  if (SAVED.has(key)) return 'محفوظة ✓';
  if (PROGRESS.has(key)) return toAr(Math.round(PROGRESS.get(key) * 100)) + '٪';
  if (ERR.has(key)) return 'فشل';
  return '';
}

function paintState(key) {
  const nodes = document.querySelectorAll('[data-key="' + key + '"] .sstate');
  const saved = SAVED.has(key);
  nodes.forEach(n => {
    const t = stateText(key);
    n.textContent = t;
    n.className = 'sstate' + (saved ? ' saved' : (ERR.has(key) ? ' err' : ''));
    const row = n.closest('.surah');
    if (row) row.classList.toggle('saved', saved);
  });
}

function setState(key, why) {
  if (why === 'cap') setPlayerState('مساحة الحفظ امتلأت — امسح شوية من المحفوظ');
}

function markPlaying() {
  if ((!cur || !cur.ay) && window.AY_RESET) window.AY_RESET();
  document.querySelectorAll('.surah').forEach(el => {
    const on = cur && el.dataset.key === keyOf(cur.rid, cur.mi, cur.sn);
    el.classList.toggle('playing', !!on);
  });
}

/* ---------------- download the whole mushaf ---------------- */
const DL = new Map();                 // "rid:mi" -> {done,total,running,stop,confirm}
const dlKey = (rid, mi) => rid + ':' + mi;

function moshafSizeInfo(rid, mi) {
  const rec = D.reciters.find(r => r.id === rid);
  const m = rec.moshaf[mi];
  let sum = 0, known = 0;
  m.surahs.forEach(sn => { const sz = D.sizes[rid + ':' + sn] || 0; if (sz) { sum += sz; known++; } });
  return { sum, known, total: m.surahs.length };
}
function moshafSizeText(rid, mi) {
  const { sum, known, total } = moshafSizeInfo(rid, mi);
  if (known >= total * 0.9 && sum) return fmtBytes(sum);
  if (known && sum) return 'حوالي ' + fmtBytes(Math.round(sum / known * total));
  return 'حجم كبير';
}
function moshafSavedCount(rid, mi) {
  const rec = D.reciters.find(r => r.id === rid);
  let n = 0;
  rec.moshaf[mi].surahs.forEach(sn => { if (SAVED.has(keyOf(rid, mi, sn))) n++; });
  return n;
}
function dlBarHtml(rid, mi) {
  const rec = D.reciters.find(r => r.id === rid);
  const total = rec.moshaf[mi].surahs.length;
  const savedN = moshafSavedCount(rid, mi);
  const st = DL.get(dlKey(rid, mi)) || {};
  if (st.running) {
    const got = reciterSavedSize(rid);
    return '<div class="dlbar on"><span>بيتنزّل <b>' + toAr(st.done) + ' من ' + toAr(total) + '</b> · ' +
      fmtBytes(got) + ' من ' + moshafSizeText(rid, mi) + '</span>' +
      '<button id="dlStop" type="button">إيقاف</button></div>';
  }
  if (savedN === total) {
    return '<div class="dlbar done"><span>المصحف كله محفوظ على تليفونك ✓ · ' + fmtBytes(reciterSavedSize(rid)) + '</span></div>';
  }
  if (st.confirm) {
    return '<div class="dlbar on"><span><span class="dlmain">هياخد <b>' + moshafSizeText(rid, mi) + '</b> من مساحة التليفون. تبدأ؟</span>' +
      '<span class="dlnote">هيتحفظ جوه التطبيق، مش في ملفات التليفون، ولو مسحت التطبيق بيمسح معاه.</span></span>' +
      '<span class="store-btns"><button id="dlYes" type="button">ابدأ</button><button id="dlNo" type="button">إلغاء</button></span></div>';
  }
  const label = savedN ? 'كمّل التنزيل (' + toAr(savedN) + ' من ' + toAr(total) + ')' : 'نزّل المصحف كله';
  return '<div class="dlbar"><span>' + label + ' · ' + moshafSizeText(rid, mi) + '</span>' +
    '<button id="dlStart" type="button">' + (savedN ? 'كمّل' : 'نزّل') + '</button></div>';
}
function paintDl(rid, mi) {
  const el = document.getElementById('dlbar');
  if (!el || currentRid !== rid || currentMi !== mi) return;
  el.innerHTML = dlBarHtml(rid, mi);
  bindDl(rid, mi);
}
function bindDl(rid, mi) {
  const k = dlKey(rid, mi);
  const st = DL.get(k) || {};
  const start = document.getElementById('dlStart');
  if (start) start.addEventListener('click', () => { DL.set(k, { confirm: true }); paintDl(rid, mi); });
  const yes = document.getElementById('dlYes');
  if (yes) yes.addEventListener('click', () => { DL.delete(k); startMushafDownload(rid, mi); });
  const no = document.getElementById('dlNo');
  if (no) no.addEventListener('click', () => { DL.delete(k); paintDl(rid, mi); });
  const stop = document.getElementById('dlStop');
  if (stop) stop.addEventListener('click', () => {
    st.stop = true;
    st.running = false;
    if (st.ac) { try { st.ac.abort(); } catch (e) { /* ignore */ } }
    paintDl(rid, mi);
    refreshStoreBar();
  });
}
async function startMushafDownload(rid, mi) {
  const rec = D.reciters.find(r => r.id === rid);
  const m = rec.moshaf[mi];
  const k = dlKey(rid, mi);
  const ac = new AbortController();
  const st = { done: 0, total: m.surahs.length, running: true, stop: false, ac: ac };
  DL.set(k, st);
  paintDl(rid, mi);
  const todo = m.surahs.filter(sn => !SAVED.has(keyOf(rid, mi, sn)));
  const worker = async () => {
    while (todo.length && !st.stop) {
      const sn = todo.shift();
      await saveTrack(rid, mi, sn, { signal: ac.signal });
      if (st.stop) break;
      st.done++;
      paintDl(rid, mi);
      refreshStoreBar();
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  st.running = false;
  paintDl(rid, mi);
  refreshStoreBar();
}

function renderReciter(rid, mi) {
  const tb = document.getElementById('tabbar');
  if (tb) { tb.hidden = true; tb.innerHTML = ''; }
  requestAnimationFrame(measureBottomPad);
  const r = D.reciters.find(x => x.id === rid);
  if (!r) { location.hash = '#/'; return; }
  view = 'reciter';
  currentRid = rid;
  mi = (mi == null || !r.moshaf[mi]) ? r.default : mi;
  currentMi = mi;
  const m = r.moshaf[mi];
  let total = 0;
  if (mi === r.default) m.surahs.forEach(sn => { total += D.sizes[rid + ':' + sn] || 0; });

  const chips = r.moshaf.length > 1
    ? '<div class="chips">' + r.moshaf.map((mm, i) =>
        '<button class="chip' + (i === mi ? ' on' : '') + '" data-mi="' + i + '">' + mm.name + '</button>').join('') + '</div>'
    : '';

  const rows = m.surahs.map(sn => {
    const s = SUR[sn];
    const key = keyOf(rid, mi, sn);
    const size = mi === r.default ? D.sizes[rid + ':' + sn] : 0;
    const st = stateText(key);
    return '<button class="surah' + (cur && cur.rid === rid && cur.mi === mi && cur.sn === sn ? ' playing' : '') +
      (SAVED.has(key) ? ' saved' : '') +
      '" data-sn="' + sn + '" data-key="' + key + '" type="button">' +
      '<span class="snum">' + toAr(sn) + '</span>' +
      '<span class="sbody"><span class="sname">' + s.name + '</span>' +
      '<span class="smeta">' + ayahWord(s.ayahs) + ' · ' + s.type + (size ? ' · ' + fmtBytes(size) : '') + '</span></span>' +
      '<span class="sstate' + (SAVED.has(key) ? ' saved' : '') + '">' + st + '</span>' +
      '</button>';
  }).join('');

  app.innerHTML =
    '<div class="topbar"><button class="back" id="back" aria-label="رجوع">→</button>' +
    '<div><h2 class="page-title">' + r.name + '</h2>' +
    '<p class="page-sub">' + toAr(m.surahs.length) + ' سورة · ' + m.name + (r.country ? ' · ' + r.country : '') + (total ? ' · ' + fmtBytes(total) : '') +
    (r.deceased ? ' · رحمه الله' : '') + '</p>' +
    (r.stream ? '<p class="page-sub stream-note">السور دي بتشتغل بالنت بس — مش بتتحفظ على التليفون</p>' : '') +
    '</div></div>' +
    chips + '<div id="dlbar">' + dlBarHtml(rid, mi) + '</div>' + '<div class="list">' + rows + '</div>' + storeFootHtml(rid);

  document.getElementById('back').addEventListener('click', () => { location.hash = '#/reciters'; });
  storeRid = rid;
  bindClear();
  bindDl(rid, mi);

  app.querySelectorAll('.chip').forEach(c => c.addEventListener('click', () => {
    location.hash = '#/r/' + rid + '/' + c.dataset.mi;
  }));

  app.querySelectorAll('.surah').forEach(row => {
    row.addEventListener('click', () => play(rid, mi, +row.dataset.sn));
  });
}

/* ---------------- أذكار ----------------
   four IslamHouse recordings by Mishary Alafasy, played as-is through the same
   player as the surahs; the text under each set comes from OpenDua (CC BY 4.0) */
const ADH = {"sets":[{"id":"sabah","title":"أذكار الصباح","sub":"تُقال بعد الفجر إلى الضحى","file":"audio/adhkar/sabah.mp3","dur":833,"chapter":"chapter-000027","entries":["أَعُوذُ بِاللَّهِ مِنَ الشَّيطَانِ الرَّجِيمِ ﴿اللَّهُ لاَ إِلَهَ إِلاَّ هُوَ الْحَيُّ الْقَيُّومُ لاَ تَأْخُذُهُ سِنَةٌ وَلاَ نَوْمٌ لَّهُ مَا فِي السَّمَوَاتِ وَمَا فِي الأَرْضِ مَن ذَا الَّذِي يَشْفَعُ عِنْدَهُ إِلاَّ بِإِذْنِهِ يَعْلَمُ مَا بَيْنَ أَيْدِيهِمْ وَمَا خَلْفَهُمْ وَلاَ يُحِيطُونَ بِشَيْءٍ مِّنْ عِلْمِهِ إِلاَّ بِمَا شَاء وَسِعَ كُرْسِيُّهُ السَّمَوَاتِ وَالْأَرْضَ وَلاَ يَؤُودُهُ حِفْظُهُمَا وَهُوَ الْعَلِيُّ الْعَظِيمُ﴾","بسم الله الرحمن الرحيم ﴿قُلْ هُوَ اللَّهُ أَحَدٌ* اللَّهُ الصَّمَدُ* لَمْ يَلِدْ وَلَمْ يُولَدْ* وَلَمْ يَكُن لَّهُ كُفُواً أَحَدٌ﴾. بسم الله الرحمن الرحيم ﴿قُلْ أَعُوذُ بِرَبِّ الْفَلَقِ* مِن شَرِّ مَا خَلَقَ* وَمِن شَرِّ غَاسِقٍ إِذَا وَقَبَ* وَمِن شَرِّ النَّفَّاثَاتِ فِي الْعُقَدِ* وَمِن شَرِّ حَاسِدٍ إِذَا حَسَدَ﴾. بسم الله الرحمن الرحيم ﴿قُلْ أَعُوذُ بِرَبِّ النَّاسِ* مَلِكِ النَّاسِ* إِلَهِ النَّاسِ* مِن شَرِّ الْوَسْوَاسِ الْخَنَّاسِ* الَّذِي يُوَسْوِسُ فِي صُدُورِ النَّاسِ* مِنَ الْجِنَّةِ وَ النَّاسِ﴾","أَصْبَحْنَا وَأَصْبَحَ الْمُلْكُ لِلَّهِ، وَالْحَمْدُ لِلَّهِ، لاَ إِلَهَ إِلاَّ اللَّهُ وَحْدَهُ لاَ شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ، رَبِّ أَسْأَلُكَ خَيْرَ مَا فِي هَذَا الْيَوْمِ وَخَيرَ مَا بَعْدَهُ، وَأَعُوذُ بِكَ مِنْ شَرِّ مَا فِي هَذَا الْيَوْمِ وَشَرِّ مَا بَعْدَهُ، رَبِّ أَعُوذُ بِكَ مِنَ الْكَسَلِ وَسُوءِ الْكِبَرِ، رَبِّ أَعُوذُ بِكَ مِنْ عَذَابٍ فِي النَّارِ وَعَذَابٍ فِي الْقَبْرِ","اللَّهُمَّ بِكَ أَصْبَحْنَا، وَبِكَ أَمْسَيْنَا، وَبِكَ نَحْيَا، وَبِكَ نَمُوتُ، وَإِلَيْكَ النُّشُورُ","اللَّهُمَّ أَنْتَ رَبِّي لَا إِلَهَ إِلاَّ أَنْتَ، خَلَقْتَنِي وَأَنَا عَبْدُكَ، وَأَنَا عَلَى عَهْدِكَ وَوَعْدِكَ مَا اسْتَطَعْتُ، أَعُوذُ بِكَ مِنْ شَرِّ مَا صَنَعْتُ، أَبُوءُ لَكَ بِنِعْمَتِكَ عَلَيَّ، وَأَبُوءُ بِذَنْبِي فَاغْفِرْ لِي فَإِنَّهُ لاَ يَغْفِرُ الذُّنوبَ إِلاَّ أَنْتَ","اللَّهُمَّ إِنِّي أَصْبَحْتُ أُشْهِدُكَ، وَأُشْهِدُ حَمَلَةَ عَرْشِكَ، وَمَلاَئِكَتِكَ، وَجَمِيعَ خَلْقِكَ، أَنَّكَ أَنْتَ اللَّهُ لَا إِلَهَ إِلاَّ أَنْتَ وَحْدَكَ لاَ شَرِيكَ لَكَ، وَأَنَّ مُحَمَّداً عَبْدُكَ وَرَسُولُكَ","اللَّهُمَّ مَا أَصْبَحَ بِي مِنْ نِعْمَةٍ أَوْ بِأَحَدٍ مِنْ خَلْقِكَ فَمِنْكَ وَحْدَكَ لاَ شَرِيكَ لَكَ، فَلَكَ الْحَمْدُ وَلَكَ الشُّكْرُ","اللَّهُمَّ عَافِنِي فِي بَدَنِي، اللَّهُمَّ عَافِنِي فِي سَمْعِي، اللَّهُمَّ عَافِنِي فِي بَصَرِي، لاَ إِلَهَ إِلاَّ أَنْتَ. اللَّهُمَّ إِنِّي أَعُوذُ بِكَ مِنَ الْكُفْرِ، وَالفَقْرِ، وَأَعُوذُ بِكَ مِنْ عَذَابِ القَبْرِ، لاَ إِلَهَ إِلاَّ أَنْتَ","حَسْبِيَ اللَّهُ لاَ إِلَهَ إِلاَّ هُوَ عَلَيهِ تَوَكَّلتُ وَهُوَ رَبُّ الْعَرْشِ الْعَظِيمِ","اللَّهُمَّ إِنِّي أَسْأَلُكَ الْعَفْوَ وَالْعَافِيَةَ فِي الدُّنْيَا وَالآخِرَةِ، اللَّهُمَّ إِنِّي أَسْأَلُكَ الْعَفْوَ وَالْعَافِيَةَ: فِي دِينِي وَدُنْيَايَ وَأَهْلِي، وَمَالِي، اللَّهُمَّ اسْتُرْ عَوْرَاتِي، وَآمِنْ رَوْعَاتِي، اللَّهُمَّ احْفَظْنِي مِنْ بَينِ يَدَيَّ، وَمِنْ خَلْفِي، وَعَنْ يَمِينِي، وَعَنْ شِمَالِي، وَمِنْ فَوْقِي، وَأَعُوذُ بِعَظَمَتِكَ أَنْ أُغْتَالَ مِنْ تَحْتِي","اللَّهُمَّ عَالِمَ الغَيْبِ وَالشَّهَادَةِ فَاطِرَ السَّمَوَاتِ وَالْأَرْضِ، رَبَّ كُلِّ شَيْءٍ وَمَلِيكَهُ، أَشْهَدُ أَنْ لاَ إِلَهَ إِلاَّ أَنْتَ، أَعُوذُ بِكَ مِنْ شَرِّ نَفْسِي، وَمِنْ شَرِّ الشَّيْطانِ وَشَرَكِهِ، وَأَنْ أَقْتَرِفَ عَلَى نَفْسِي سُوءاً، أَوْ أَجُرَّهُ إِلَى مُسْلِمٍ","بِسْمِ اللَّهِ الَّذِي لاَ يَضُرُّ مَعَ اسْمِهِ شَيْءٌ فِي الْأَرْضِ وَلاَ فِي السّمَاءِ وَهُوَ السَّمِيعُ الْعَلِيمُ","رَضِيتُ بِاللَّهِ رَبَّاً، وَبِالْإِسْلاَمِ دِيناً، وَبِمُحَمَّدٍ صلى الله عليه وسلم نَبِيّاً","يَا حَيُّ يَا قَيُّومُ بِرَحْمَتِكَ أَسْتَغيثُ أَصْلِحْ لِي شَأْنِيَ كُلَّهُ وَلاَ تَكِلْنِي إِلَى نَفْسِي طَرْفَةَ عَيْنٍ","أَصْبَحْنَا وَأَصْبَحَ الْمُلْكُ لِلَّهِ رَبِّ الْعَالَمِينَ، اللَّهُمَّ إِنِّي أَسْأَلُكَ خَيْرَ هَذَا الْيَوْمِ: فَتْحَهُ، وَنَصْرَهُ، وَنُورَهُ، وَبَرَكَتَهُ، وَهُدَاهُ، وَأَعُوذُ بِكَ مِنْ شَرِّ مَا فِيهِ وَشَرِّ مَا بَعْدَهُ","أَصْبَحْنَا عَلَى فِطْرَةِ الْإِسْلاَمِ، وَعَلَى كَلِمَةِ الْإِخْلاَصِ، وَعَلَى دِينِ نَبِيِّنَا مُحَمَّدٍ صلى الله عليه وسلم، وَعَلَى مِلَّةِ أَبِينَا إِبْرَاهِيمَ، حَنِيفاً مُسْلِماً وَمَا كَانَ مِنَ الْمُشْرِكِينَ","سُبْحَانَ اللَّهِ وَبِحَمْدِهِ","لاَ إِلَهَ إِلاَّ اللَّهُ وَحْدَهُ لاَ شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ، وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ","لاَ إِلَهَ إِلاَّ اللَّهُ، وَحْدَهُ لاَ شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ","سُبْحَانَ اللَّهِ وَبِحَمْدِهِ: عَدَدَ خَلْقِهِ، وَرِضَا نَفْسِهِ، وَزِنَةَ عَرْشِهِ، وَمِدَادَ كَلِمَاتِهِ","اللَّهُمَّ إِنِّي أَسْأَلُكَ عِلْماً نَافِعاً، وَرِزْقاً طَيِّباً، وَعَمَلاً مُتَقَبَّلاً","أَسْتَغْفِرُ اللَّهَ وَأَتُوبُ إِلَيْهِ","أَعُوذُ بِكَلِمَاتِ اللَّهِ التَّامَّاتِ مِنْ شَرِّ مَا خَلَقَ","اللَّهُمَّ صَلِّ وَسَلِّمْ عَلَى نَبِيِّنَا مُحَمَّدٍ"]},{"id":"masa","title":"أذكار المساء","sub":"تُقال بعد العصر إلى المغرب","file":"audio/adhkar/masa.mp3","dur":602,"chapter":"chapter-000027","entries":["أَعُوذُ بِاللَّهِ مِنَ الشَّيطَانِ الرَّجِيمِ ﴿اللَّهُ لاَ إِلَهَ إِلاَّ هُوَ الْحَيُّ الْقَيُّومُ لاَ تَأْخُذُهُ سِنَةٌ وَلاَ نَوْمٌ لَّهُ مَا فِي السَّمَوَاتِ وَمَا فِي الأَرْضِ مَن ذَا الَّذِي يَشْفَعُ عِنْدَهُ إِلاَّ بِإِذْنِهِ يَعْلَمُ مَا بَيْنَ أَيْدِيهِمْ وَمَا خَلْفَهُمْ وَلاَ يُحِيطُونَ بِشَيْءٍ مِّنْ عِلْمِهِ إِلاَّ بِمَا شَاء وَسِعَ كُرْسِيُّهُ السَّمَوَاتِ وَالْأَرْضَ وَلاَ يَؤُودُهُ حِفْظُهُمَا وَهُوَ الْعَلِيُّ الْعَظِيمُ﴾","بسم الله الرحمن الرحيم ﴿قُلْ هُوَ اللَّهُ أَحَدٌ* اللَّهُ الصَّمَدُ* لَمْ يَلِدْ وَلَمْ يُولَدْ* وَلَمْ يَكُن لَّهُ كُفُواً أَحَدٌ﴾. بسم الله الرحمن الرحيم ﴿قُلْ أَعُوذُ بِرَبِّ الْفَلَقِ* مِن شَرِّ مَا خَلَقَ* وَمِن شَرِّ غَاسِقٍ إِذَا وَقَبَ* وَمِن شَرِّ النَّفَّاثَاتِ فِي الْعُقَدِ* وَمِن شَرِّ حَاسِدٍ إِذَا حَسَدَ﴾. بسم الله الرحمن الرحيم ﴿قُلْ أَعُوذُ بِرَبِّ النَّاسِ* مَلِكِ النَّاسِ* إِلَهِ النَّاسِ* مِن شَرِّ الْوَسْوَاسِ الْخَنَّاسِ* الَّذِي يُوَسْوِسُ فِي صُدُورِ النَّاسِ* مِنَ الْجِنَّةِ وَ النَّاسِ﴾","أَصْبَحْنَا وَأَصْبَحَ الْمُلْكُ لِلَّهِ، وَالْحَمْدُ لِلَّهِ، لاَ إِلَهَ إِلاَّ اللَّهُ وَحْدَهُ لاَ شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ، رَبِّ أَسْأَلُكَ خَيْرَ مَا فِي هَذَا الْيَوْمِ وَخَيرَ مَا بَعْدَهُ، وَأَعُوذُ بِكَ مِنْ شَرِّ مَا فِي هَذَا الْيَوْمِ وَشَرِّ مَا بَعْدَهُ، رَبِّ أَعُوذُ بِكَ مِنَ الْكَسَلِ وَسُوءِ الْكِبَرِ، رَبِّ أَعُوذُ بِكَ مِنْ عَذَابٍ فِي النَّارِ وَعَذَابٍ فِي الْقَبْرِ","اللَّهُمَّ بِكَ أَصْبَحْنَا، وَبِكَ أَمْسَيْنَا، وَبِكَ نَحْيَا، وَبِكَ نَمُوتُ، وَإِلَيْكَ النُّشُورُ","اللَّهُمَّ أَنْتَ رَبِّي لَا إِلَهَ إِلاَّ أَنْتَ، خَلَقْتَنِي وَأَنَا عَبْدُكَ، وَأَنَا عَلَى عَهْدِكَ وَوَعْدِكَ مَا اسْتَطَعْتُ، أَعُوذُ بِكَ مِنْ شَرِّ مَا صَنَعْتُ، أَبُوءُ لَكَ بِنِعْمَتِكَ عَلَيَّ، وَأَبُوءُ بِذَنْبِي فَاغْفِرْ لِي فَإِنَّهُ لاَ يَغْفِرُ الذُّنوبَ إِلاَّ أَنْتَ","اللَّهُمَّ إِنِّي أَصْبَحْتُ أُشْهِدُكَ، وَأُشْهِدُ حَمَلَةَ عَرْشِكَ، وَمَلاَئِكَتِكَ، وَجَمِيعَ خَلْقِكَ، أَنَّكَ أَنْتَ اللَّهُ لَا إِلَهَ إِلاَّ أَنْتَ وَحْدَكَ لاَ شَرِيكَ لَكَ، وَأَنَّ مُحَمَّداً عَبْدُكَ وَرَسُولُكَ","اللَّهُمَّ مَا أَصْبَحَ بِي مِنْ نِعْمَةٍ أَوْ بِأَحَدٍ مِنْ خَلْقِكَ فَمِنْكَ وَحْدَكَ لاَ شَرِيكَ لَكَ، فَلَكَ الْحَمْدُ وَلَكَ الشُّكْرُ","اللَّهُمَّ عَافِنِي فِي بَدَنِي، اللَّهُمَّ عَافِنِي فِي سَمْعِي، اللَّهُمَّ عَافِنِي فِي بَصَرِي، لاَ إِلَهَ إِلاَّ أَنْتَ. اللَّهُمَّ إِنِّي أَعُوذُ بِكَ مِنَ الْكُفْرِ، وَالفَقْرِ، وَأَعُوذُ بِكَ مِنْ عَذَابِ القَبْرِ، لاَ إِلَهَ إِلاَّ أَنْتَ","حَسْبِيَ اللَّهُ لاَ إِلَهَ إِلاَّ هُوَ عَلَيهِ تَوَكَّلتُ وَهُوَ رَبُّ الْعَرْشِ الْعَظِيمِ","اللَّهُمَّ إِنِّي أَسْأَلُكَ الْعَفْوَ وَالْعَافِيَةَ فِي الدُّنْيَا وَالآخِرَةِ، اللَّهُمَّ إِنِّي أَسْأَلُكَ الْعَفْوَ وَالْعَافِيَةَ: فِي دِينِي وَدُنْيَايَ وَأَهْلِي، وَمَالِي، اللَّهُمَّ اسْتُرْ عَوْرَاتِي، وَآمِنْ رَوْعَاتِي، اللَّهُمَّ احْفَظْنِي مِنْ بَينِ يَدَيَّ، وَمِنْ خَلْفِي، وَعَنْ يَمِينِي، وَعَنْ شِمَالِي، وَمِنْ فَوْقِي، وَأَعُوذُ بِعَظَمَتِكَ أَنْ أُغْتَالَ مِنْ تَحْتِي","اللَّهُمَّ عَالِمَ الغَيْبِ وَالشَّهَادَةِ فَاطِرَ السَّمَوَاتِ وَالْأَرْضِ، رَبَّ كُلِّ شَيْءٍ وَمَلِيكَهُ، أَشْهَدُ أَنْ لاَ إِلَهَ إِلاَّ أَنْتَ، أَعُوذُ بِكَ مِنْ شَرِّ نَفْسِي، وَمِنْ شَرِّ الشَّيْطانِ وَشَرَكِهِ، وَأَنْ أَقْتَرِفَ عَلَى نَفْسِي سُوءاً، أَوْ أَجُرَّهُ إِلَى مُسْلِمٍ","بِسْمِ اللَّهِ الَّذِي لاَ يَضُرُّ مَعَ اسْمِهِ شَيْءٌ فِي الْأَرْضِ وَلاَ فِي السّمَاءِ وَهُوَ السَّمِيعُ الْعَلِيمُ","رَضِيتُ بِاللَّهِ رَبَّاً، وَبِالْإِسْلاَمِ دِيناً، وَبِمُحَمَّدٍ صلى الله عليه وسلم نَبِيّاً","يَا حَيُّ يَا قَيُّومُ بِرَحْمَتِكَ أَسْتَغيثُ أَصْلِحْ لِي شَأْنِيَ كُلَّهُ وَلاَ تَكِلْنِي إِلَى نَفْسِي طَرْفَةَ عَيْنٍ","أَصْبَحْنَا وَأَصْبَحَ الْمُلْكُ لِلَّهِ رَبِّ الْعَالَمِينَ، اللَّهُمَّ إِنِّي أَسْأَلُكَ خَيْرَ هَذَا الْيَوْمِ: فَتْحَهُ، وَنَصْرَهُ، وَنُورَهُ، وَبَرَكَتَهُ، وَهُدَاهُ، وَأَعُوذُ بِكَ مِنْ شَرِّ مَا فِيهِ وَشَرِّ مَا بَعْدَهُ","أَصْبَحْنَا عَلَى فِطْرَةِ الْإِسْلاَمِ، وَعَلَى كَلِمَةِ الْإِخْلاَصِ، وَعَلَى دِينِ نَبِيِّنَا مُحَمَّدٍ صلى الله عليه وسلم، وَعَلَى مِلَّةِ أَبِينَا إِبْرَاهِيمَ، حَنِيفاً مُسْلِماً وَمَا كَانَ مِنَ الْمُشْرِكِينَ","سُبْحَانَ اللَّهِ وَبِحَمْدِهِ","لاَ إِلَهَ إِلاَّ اللَّهُ وَحْدَهُ لاَ شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ، وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ","لاَ إِلَهَ إِلاَّ اللَّهُ، وَحْدَهُ لاَ شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ","سُبْحَانَ اللَّهِ وَبِحَمْدِهِ: عَدَدَ خَلْقِهِ، وَرِضَا نَفْسِهِ، وَزِنَةَ عَرْشِهِ، وَمِدَادَ كَلِمَاتِهِ","اللَّهُمَّ إِنِّي أَسْأَلُكَ عِلْماً نَافِعاً، وَرِزْقاً طَيِّباً، وَعَمَلاً مُتَقَبَّلاً","أَسْتَغْفِرُ اللَّهَ وَأَتُوبُ إِلَيْهِ","أَعُوذُ بِكَلِمَاتِ اللَّهِ التَّامَّاتِ مِنْ شَرِّ مَا خَلَقَ","اللَّهُمَّ صَلِّ وَسَلِّمْ عَلَى نَبِيِّنَا مُحَمَّدٍ"]},{"id":"nawm","title":"أذكار النوم","sub":"قبل ما تنام","file":"audio/adhkar/nawm.mp3","dur":629,"chapter":"chapter-000028","entries":["﴿اللَّهُ لاَ إِلَهَ إِلاَّ هُوَ الْحَيُّ الْقَيُّومُ لاَ تَأْخُذُهُ سِنَةٌ وَلاَ نَوْمٌ لَّهُ مَا فِي السَّمَوَاتِ وَمَا فِي الأَرْضِ مَن ذَا الَّذِي يَشْفَعُ عِنْدَهُ إِلاَّ بِإِذْنِهِ يَعْلَمُ مَا بَيْنَ أَيْدِيهِمْ وَمَا خَلْفَهُمْ وَلاَ يُحِيطُونَ بِشَيْءٍ مِّنْ عِلْمِهِ إِلاَّ بِمَا شَاء وَسِعَ كُرْسِيُّهُ السَّمَوَاتِ وَالأَرْضَ وَلاَ يَؤُودُهُ حِفْظُهُمَا وَهُوَ الْعَلِيُّ الْعَظِيمُ﴾","﴿آمَنَ الرَّسُولُ بِمَا أُنزِلَ إِلَيْهِ مِن رَّبِّهِ وَالْمُؤْمِنُونَ كُلٌّ آمَنَ بِاللَّهِ وَمَلآئِكَتِهِ وَكُتُبِهِ وَرُسُلِهِ لاَ نُفَرِّقُ بَيْنَ أَحَدٍ مِّن رُّسُلِهِ وَقَالُواْ سَمِعْنَا وَأَطَعْنَا غُفْرَانَكَ رَبَّنَا وَإِلَيْكَ الْمَصِيرُ* لاَ يُكَلِّفُ اللَّهُ نَفْساً إِلاَّ وُسْعَهَا لَهَا مَا كَسَبَتْ وَعَلَيْهَا مَا اكْتَسَبَتْ رَبَّنَا لاَ تُؤَاخِذْنَا إِن نَّسِينَا أَوْ أَخْطَأْنَا رَبَّنَا وَلاَ تَحْمِلْ عَلَيْنَا إِصْراً كَمَا حَمَلْتَهُ عَلَى الَّذِينَ مِن قَبْلِنَا رَبَّنَا وَلاَ تُحَمِّلْنَا مَا لاَ طَاقَةَ لَنَا بِهِ وَاعْفُ عَنَّا وَاغْفِرْ لَنَا وَارْحَمْنَآ أَنتَ مَوْلاَنَا فَانصُرْنَا عَلَى الْقَوْمِ الْكَافِرِينَ﴾","بِاسْمِكَ رَبِّي وَضَعْتُ جَنْبِي، وَبِكَ أَرْفَعُهُ، فَإِن أَمْسَكْتَ نَفْسِي فارْحَمْهَا، وَإِنْ أَرْسَلْتَهَا فَاحْفَظْهَا، بِمَا تَحْفَظُ بِهِ عِبَادَكَ الصَّالِحِينَ","اللَّهُمَّ إِنَّكَ خَلَقْتَ نَفْسِي وَأَنْتَ تَوَفَّاهَا، لَكَ مَمَاتُهَا وَمَحْياهَا، إِنْ أَحْيَيْتَهَا فَاحْفَظْهَا، وَإِنْ أَمَتَّهَا فَاغْفِرْ لَهَا. اللَّهُمَّ إِنِّي أَسْأَلُكَ العَافِيَةَ","اللَّهُمَّ قِنِي عَذَابَكَ يَوْمَ تَبْعَثُ عِبَادَكَ","بِاسْمِكَ اللَّهُمَّ أَمُوتُ وَأَحْيَا","سُبْحَانَ اللَّهِ","الْحَمْدُ لِلَّهِ","اللَّهُ أَكْبَرُ","اللَّهُمَّ رَبَّ السَّمَوَاتِ السَّبْعِ وَرَبَّ الأَرْضِ، وَرَبَّ الْعَرْشِ الْعَظِيمِ، رَبَّنَا وَرَبَّ كُلِّ شَيْءٍ، فَالِقَ الْحَبِّ وَالنَّوَى، وَمُنْزِلَ التَّوْرَاةِ وَالْإِنْجِيلِ، وَالْفُرْقَانِ، أَعُوذُ بِكَ مِنْ شَرِّ كُلِّ شَيْءٍ أَنْتَ آخِذٌ بِنَاصِيَتِهِ. اللَّهُمَّ أَنْتَ الأَوَّلُ فَلَيْسَ قَبْلَكَ شَيْءٌ، وَأَنْتَ الآخِرُ فَلَيسَ بَعْدَكَ شَيْءٌ، وَأَنْتَ الظَّاهِرُ فَلَيْسَ فَوْقَكَ شَيْءٌ، وَأَنْتَ الْبَاطِنُ فَلَيْسَ دُونَكَ شَيْءٌ، اقْضِ عَنَّا الدَّيْنَ وَأَغْنِنَا مِنَ الْفَقْرِ","الْحَمْدُ لِلَّهِ الَّذِي أَطْعَمَنَا وَسَقَانَا، وَكَفَانَا، وَآوَانَا، فَكَمْ مِمَّنْ لاَ كَافِيَ لَهُ وَلاَ مُؤْوِيَ","اللَّهُمَّ عَالِمَ الغَيْبِ وَالشَّهَادَةِ فَاطِرَ السَّمَوَاتِ وَالْأَرْضِ، رَبَّ كُلِّ شَيْءٍ وَمَلِيكَهُ، أَشْهَدُ أَنْ لاَ إِلَهَ إِلاَّ أَنْتَ، أَعُوذُ بِكَ مِنْ شَرِّ نَفْسِي، وَمِنْ شَرِّ الشَّيْطانِ وَشِرْكِهِ، وَأَنْ أَقْتَرِفَ عَلَى نَفْسِي سُوءاً، أَوْ أَجُرَّهُ إِلَى مُسْلِمٍ","اللَّهُمَّ أَسْلَمْتُ نَفْسِي إِلَيْكَ، وَفَوَّضْتُ أَمْرِي إِلَيْكَ، وَوَجَّهْتُ وَجْهِي إِلَيْكَ، وَأَلْجَأْتُ ظَهْرِي إِلَيْكَ، رَغْبَةً وَرَهْبَةً إِلَيْكَ، لاَ مَلْجَأَ وَلاَ مَنْجَا مِنْكَ إِلاَّ إِلَيْكَ، آمَنْتُ بِكِتَابِكَ الَّذِي أَنْزَلْتَ، وَبِنَبِيِّكَ الَّذِي أَرْسَلْتَ"]},{"id":"estiqaz","title":"أذكار الاستيقاظ من النوم","sub":"أول ما تصحى","file":"audio/adhkar/estiqaz.mp3","dur":127,"chapter":"chapter-000001","entries":["الْحَمْدُ للَّهِ الَّذِي أَحْيَانَا بَعْدَ مَا أَمَاتَنَا، وَإِلَيْهِ النُّشُورُ","لاَ إِلَهَ إِلاَّ اللَّهُ وَحْدَهُ لاَ شَريكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ، وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ، سُبْحَانَ اللَّهِ، وَالْحَمْدُ للَّهِ، وَلاَ إِلَهَ إِلاَّ اللَّهُ، وَاللَّهُ أَكبَرُ، وَلاَ حَوْلَ وَلاَ قُوَّةَ إِلاَّ بِاللَّهِ الْعَلِيِّ الْعَظِيمِ، رَبِّ اغْفرْ لِي","الْحَمْدُ لِلَّهِ الَّذِي عَافَانِي فِي جَسَدِي، وَرَدَّ عَلَيَّ رُوحِي، وَأَذِنَ لي بِذِكْرِهِ","﴿ إِنَّ فِي خَلْقِ السَّمَوَاتِ وَالأَرْضِ وَاخْتِلاَفِ اللَّيْلِ وَالنَّهَارِ لَآيَاتٍ لأُوْلِي الألْبَابِ * الَّذِينَ يَذْكُرُونَ اللَّهَ قِيَاماً وَقُعُوداً وَعَلَىَ جُنُوبِهِمْ وَيَتَفَكَّرُونَ فِي خَلْقِ السَّمَوَاتِ وَالأَرْضِ رَبَّنَا مَا خَلَقْتَ هَذا بَاطِلاً سُبْحَانَكَ فَقِنَا عَذَابَ النَّارِ* رَبَّنَا إِنَّكَ مَن تُدْخِلِ النَّارَ فَقَدْ أَخْزَيْتَهُ وَمَا لِلظَّالِمِينَ مِنْ أَنصَارٍ* رَّبَّنَا إِنَّنَا سَمِعْنَا مُنَادِياً يُنَادِي لِلإِيمَانِ أَنْ آمِنُواْ بِرَبِّكُمْ فَآمَنَّا رَبَّنَا فَاغْفِرْ لَنَا ذُنُوبَنَا وَكَفِّرْ عَنَّا سَيِّئَاتِنَا وَتَوَفَّنَا مَعَ الأبْرَارِ* رَبَّنَا وَآتِنَا مَا وَعَدتَّنَا عَلَى رُسُلِكَ وَلاَ تُخْزِنَا يَوْمَ الْقِيَامَةِ إِنَّكَ لاَ تُخْلِفُ الْمِيعَادَ* فَاسْتَجَابَ لَهُمْ رَبُّهُمْ أَنِّي لاَ أُضِيعُ عَمَلَ عَامِلٍ مِّنكُم مِّن ذَكَرٍ أَوْ أُنثَى بَعْضُكُم مِّن بَعْضٍ فَالَّذِينَ هَاجَرُواْ وَأُخْرِجُواْ مِن دِيَارِهِمْ وَأُوذُواْ فِي سَبِيلِي وَقَاتَلُواْ وَقُتِلُواْ لأُكَفِّرَنَّ عَنْهُمْ سَيِّئَاتِهِمْ وَلأُدْخِلَنَّهُمْ جَنَّاتٍ تَجْرِي مِن تَحْتِهَا الأَنْهَارُ ثَوَاباً مِّن عِندِ اللَّهِ وَاللَّهُ عِندَهُ حُسْنُ الثَّوَابِ * لاَ يَغُرَّنَّكَ تَقَلُّبُ الَّذِينَ كَفَرُواْ فِي الْبِلاَدِ * مَتَاعٌ قَلِيلٌ ثُمَّ مَأْوَاهُمْ جَهَنَّمُ وَبِئْسَ الْمِهَادُ * لَكِنِ الَّذِينَ اتَّقَوْاْ رَبَّهُمْ لَهُمْ جَنَّاتٌ تَجْرِي مِنْ تَحْتِهَا الأَنْهَارُ خَالِدِينَ فِيهَا نُزُلاً مِّنْ عِندِ اللَّهِ وَمَا عِندَ اللَّهِ خَيْرٌ لِّلأَبْرَارِ * وَإِنَّ مِنْ أَهْلِ الْكِتَابِ لَمَن يُؤْمِنُ بِاللَّهِ وَمَا أُنزِلَ إِلَيْكُمْ وَمَآ أُنزِلَ إِلَيْهِمْ خَاشِعِينَ لِلَّهِ لاَ يَشْتَرُونَ بِآيَاتِ اللَّهِ ثَمَناً قَلِيلاً أُوْلَئِكَ لَهُمْ أَجْرُهُمْ عِندَ رَبِّهِمْ إِنَّ اللَّهَ سَرِيعُ الْحِسَابِ*يَا أَيُّهَا الَّذِينَ آمَنُواْ اصْبِرُواْ وَصَابِرُواْ وَرَابِطُواْ وَاتَّقُواْ اللَّهَ لَعَلَّكُمْ تُفْلِحُونَ ﴾"]}],"creditAudio":"التسجيلات بصوت مشاري راشد العفاسي من دار الإسلام (IslamHouse.com) — تُعرض كما هي بدون تعديل","creditText":"OpenDua dataset v0.0.5 (https://opendua.org), by Ihsan Labs at the Human Development Fund. Based on Hisn al-Muslim by Sa'id ibn Ali ibn Wahf al-Qahtani. OpenDua editorial text, dataset structure and the recitation by Muhammad Jumah are licensed CC BY 4.0. OpenDua makes no ownership claim over the underlying religious texts."};
function adhSet(id) { return ADH.sets.find(s => s.id === id); }
function adhPlayBtnHtml() { return '<span class="ps-ico">▶</span><span>اسمع الأذكار كاملة</span>'; }
function renderAdhkarList() {
  view = 'adhkar';
  tab = 'adhkar';
  currentRid = null;
  storeRid = null;
  const rows = ADH.sets.length ? ADH.sets.map(s =>
    '<a class="srow" href="#/a/' + s.id + '"><span class="snum">' + toAr(s.entries.length) + '</span>' +
    '<span class="sbody"><span class="sname">' + s.title + '</span>' +
    '<span class="smeta">' + s.sub + ' · ' + fmtTime(s.dur) + ' · ' + toAr(s.entries.length) + ' ذكر</span></span>' +
    '<span class="chev">‹</span></a>').join('') : '<div class="empty">محتاج تحميل الصفحة تاني — الأذكار مش موجودة في النسخة دي</div>';
  app.innerHTML =
    '<header class="brand">' + backBtn() + '<div><h1 class="brand-title">مصحف <span>مصر</span></h1>' +
    '<p class="brand-sub">أذكار الصباح والمساء والنوم والاستيقاظ · بصوت مشاري راشد العفاسي</p></div>' + headerActsHtml() + '</header>' +
    '<div class="orn"></div>' +
    '<div class="list">' + rows + '</div>' +
    '<p class="foot">الصوت من <a href="https://www.islamhouse.com/" target="_blank" rel="noopener">دار الإسلام · IslamHouse</a><br>' +
    'النص من <a href="https://opendua.org" target="_blank" rel="noopener">OpenDua</a> · رخصة CC BY 4.0</p>';
  paintTabbar();
}
/* تنبيه الصلاة على النبي: حاجة لوحدها ورا الجرس، مش مربوطة بمواقيت الصلاة ولا بالأذان */
const SALAWAT_KEY = 'quran-salawat';
function salawatOn() {
  try { const v = localStorage.getItem(SALAWAT_KEY); return v === null ? true : v === '1'; } catch (e) { return true; }
}
function setSalawatOn(on) {
  try { localStorage.setItem(SALAWAT_KEY, on ? '1' : '0'); } catch (e) { /* ignore */ }
  const api = window.MasrPlayer;
  if (api && typeof api.setSalawatReminder === 'function') {
    try { api.setSalawatReminder(!!on); } catch (e) { /* ignore */ }
  }
}
function renderSalawat() {
  view = 'salawat';
  currentRid = null;
  storeRid = null;
  const on = salawatOn();
  const api = window.MasrPlayer;
  const nativeSettings = !!(api && typeof api.openReminderSettings === 'function');
  app.innerHTML =
    '<div class="topbar"><button class="back" id="back" aria-label="رجوع">→</button>' +
    '<div><h2 class="page-title">تنبيه الصلاة على النبي</h2>' +
    '<p class="page-sub">تنبيه لوحده بجدوله الخاص</p></div></div>' +
    '<div class="swblock">' +
    '<div class="frrow"><span class="fr-l">التنبيه كل ربع ساعة</span>' +
    '<button class="psw fsw' + (on ? ' on' : '') + '" id="swSw" type="button" aria-label="تنبيه الصلاة على النبي"><span></span></button></div>' +
    '<p class="sect-s swline">ده تنبيه مستقل بجدوله الخاص (كل ربع ساعة)، ومش مربوط بمواقيت الصلاة ولا بالأذان.</p>' +
    '<div class="rpline"><button class="rprev" id="salawatPlay" type="button">' + ICON_PLAY + ' اسمع النغمة</button>' +
    '<span class="rp-note" id="swNote"></span></div>' +
    (nativeSettings ? '<button class="playset" id="swNative" type="button"><span class="ps-ico">⚙</span><span>إعدادات التنبيه في التطبيق</span></button>' : '') +
    '</div>';
  paintTabbar();
  document.getElementById('back').addEventListener('click', () => {
    if (history.length > 1) history.back(); else location.hash = '#/';
  });
  const sw = document.getElementById('swSw');
  sw.addEventListener('click', () => {
    const now = !salawatOn();
    setSalawatOn(now);
    sw.classList.toggle('on', now);
  });
  const sp = document.getElementById('salawatPlay');
  if (sp) sp.addEventListener('click', playSalawatTone);
  const nat = document.getElementById('swNative');
  if (nat) nat.addEventListener('click', () => {
    try { api.openReminderSettings(); } catch (e) { /* ignore */ }
  });
}
function renderAdhkarSet(id) {
  const tb = document.getElementById('tabbar');
  if (tb) { tb.hidden = true; tb.innerHTML = ''; }
  requestAnimationFrame(measureBottomPad);
  const s = adhSet(id);
  if (!s) { location.hash = '#/'; return; }
  view = 'adhkarset';
  currentRid = null;
  const playing = !!(cur && cur.adhkar === id);
  app.innerHTML =
    '<div class="topbar"><button class="back" id="back" aria-label="رجوع">→</button>' +
    '<div><h2 class="page-title">' + s.title + '</h2>' +
    '<p class="page-sub">' + s.sub + ' · ' + toAr(s.entries.length) + ' ذكر · ' + fmtTime(s.dur) + '</p></div></div>' +
    '<button class="playset' + (playing ? ' on' : '') + '" id="playSet" type="button">' + adhPlayBtnHtml() + '</button>' +
    '<div class="list">' + s.entries.map((t, i) =>
      '<div class="adh"><span class="adhn">' + toAr(i + 1) + '</span><p class="adht">' + t + '</p></div>').join('') + '</div>' +
    '<p class="foot adhcred">الصوت: مشاري راشد العفاسي — من <a href="https://www.islamhouse.com/" target="_blank" rel="noopener">دار الإسلام (IslamHouse)</a>، بدون تعديل.<br>' +
    'النص: OpenDua dataset v0.0.5 (<a href="https://opendua.org" target="_blank" rel="noopener">opendua.org</a>)، من Ihsan Labs بمؤسسة Human Development Fund، ' +
    'مبني على «حصن المسلم» للشيخ سعيد بن علي بن وهف القحطاني. نص OpenDua وبنيته والتلاوة بصوت محمد جمعة مرخَّصة بموجب CC BY 4.0. ' +
    'OpenDua لا تدّعي ملكية النصوص الدينية الأصلية.</p>';
  document.getElementById('back').addEventListener('click', () => { location.hash = '#/adhkar'; });
  const pb = document.getElementById('playSet');
  pb.addEventListener('click', () => {
    if (cur && cur.adhkar === id && !audio.paused) { audio.pause(); pb.classList.remove('on'); return; }
    if (cur && cur.adhkar === id) { audio.play(); pb.classList.add('on'); return; }
    playAdhkar(id);
  });
}
const ADH_CDN = 'https://mustafasaber720-creator.github.io/quran-masr/';
let adhTriedCdn = false;
/* the app ships the recordings inside the bundle; if one is not there (an older
   package, a partial install) the published copy still plays instead of failing */
function adhSrc(s) {
  if (adhTriedCdn) return ADH_CDN + s.file;
  return './' + s.file;
}
audio.addEventListener('error', () => {
  if (!cur || !cur.adhkar || adhTriedCdn) return;
  const s = adhSet(cur.adhkar);
  if (!s) return;
  adhTriedCdn = true;
  audio.src = ADH_CDN + s.file;
  setPlayerState('بيتشغّل من النت');
  audio.play().catch(() => {});
});

async function playAdhkar(id) {
  const s = adhSet(id);
  if (!s) return;
  stopSplashAudio();                 // an أذكار recording wins over the splash verse
  if (objUrl) { URL.revokeObjectURL(objUrl); objUrl = null; }
  queue = [];
  qIdx = -1;
  autosaveFor = null;
  cur = { adhkar: id, rid: 0, mi: 0, sn: 0 };
  audio.src = adhSrc(s);
  playerEl.hidden = false;
  requestAnimationFrame(measureBottomPad);
  document.getElementById('pSurah').textContent = s.title;
  document.getElementById('pReciter').textContent = 'مشاري راشد العفاسي';
  document.getElementById('pCur').textContent = '٠:٠٠';
  document.getElementById('pDur').textContent = fmtTime(s.dur);
  setPlayerState('من دار الإسلام — IslamHouse');
  markPlaying();
  adhMediaSession(s);
  const pb = document.getElementById('playSet');
  if (pb) pb.classList.add('on');
  try { await audio.play(); } catch (e) { setPlayerState('دوس تشغيل ▶'); }
}
function adhMediaSession(s) {
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: s.title,
      artist: 'مشاري راشد العفاسي',
      album: 'أذكار — دار الإسلام',
      artwork: [
        { src: './icons/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: './icons/icon-512.png', sizes: '512x512', type: 'image/png' }
      ]
    });
    navigator.mediaSession.setActionHandler('play', () => audio.play());
    navigator.mediaSession.setActionHandler('pause', () => audio.pause());
    navigator.mediaSession.setActionHandler('previoustrack', null);
    navigator.mediaSession.setActionHandler('nexttrack', null);
    navigator.mediaSession.setActionHandler('seekbackward', () => { audio.currentTime = Math.max(0, audio.currentTime - 15); });
    navigator.mediaSession.setActionHandler('seekforward', () => { audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 15); });
  } catch (e) { /* ignore */ }
}
/* leaving the أذكار tab or its pages stops the recording */
function stopAdhkar() {
  if (cur && cur.adhkar) closePlayer();
}
/* keep the play button on the set page honest when the sheet is used instead */
audio.addEventListener('play', () => { const pb = document.getElementById('playSet'); if (pb && cur && cur.adhkar) pb.classList.add('on'); });
audio.addEventListener('pause', () => { const pb = document.getElementById('playSet'); if (pb) pb.classList.remove('on'); });


/* ---------------- مواقيت الصلاة ----------------
   الحساب كله على الجهاز، بلا شبكة، بطريقة الهيئة المصرية العامة للمساحة:
   الفجر ١٩٫٥°، العشاء ١٧٫٥°، المغرب عند الغروب، والعصر على مذهب الجمهور.
   الجدول يُسلَّم للتطبيق الأصلي عبر MasrPlayer.setPrayerSchedule ليضبط التنبيهات. */
const ADHAN = [["ar_001_Athan.mp3","الحرم المكي - أحمد عبد الله بصراوي",133],["ar_002_Athan.mp3","الحرم المكي - توفيق عبد الحفيظ خوج",190],["ar_003_Athan.mp3","الحرم المكي - حسان رشاد زبيدي",179],["ar_004_Athan.mp3","الحرم المكي - حسن أحمد شحات",152],["ar_005_Athan.mp3","الحرم المكي - عبد العزيز أسعد ريس",127],["ar_006_Athan.mp3","الحرم المكي - عبد الله أسعد ريس",131],["ar_007_Athan.mp3","الحرم المكي - عبد الملك بن عبد الرحمن ملا",96],["ar_008_Athan.mp3","الحرم المكي - علي بن أحمد ملا",202],["ar_009_Athan.mp3","الحرم المكي - غازى السعدون",218],["ar_010_Athan.mp3","الحرم المكي - فاروق عبد الرحمن حضراوي",184],["ar_011_Athan.mp3","الحرم المكي - فيصل بن عبد الملك النعمان",304],["ar_012_Athan.mp3","الحرم المكي - ماجد إبراهيم العباس",186],["ar_013_Athan.mp3","الحرم المكي - محمد خليل رمل",200],["ar_014_Athan.mp3","الحرم المكي - محمد سراج معروف",158],["ar_015_Athan.mp3","الحرم المكي - محمد علي شاكر",168],["ar_016_Athan.mp3","الحرم المكي - نايف صالح فيده",136],["ar_017_Athan.mp3","الحرم المدني - حسين رجب",137],["ar_018_Athan.mp3","الحرم المدني - حسين عفيفي",224],["ar_019_Athan.mp3","الحرم المدني - سامي ديولي",192],["ar_020_Athan.mp3","الحرم المدني - عبد المجيد السريحي - أذان الفجر",291],["ar_021_Athan.mp3","الحرم المدني - عمر يوسف كمال",140],["ar_022_Athan.mp3","الحرم المدني - كامل صالح نجدي",100],["ar_023_Athan.mp3","المسجد الأقصى - ناجي قزاز",185],["ar_024_Athan.mp3","أحمد النفيس",213],["ar_025_Athan.mp3","حمد الدغريري",189],["ar_026_Athan.mp3","زهير الهمداني",218],["ar_027_Athan.mp3","ماجد الزامل",151],["ar_028_Athan.mp3","محمود الشيمي",158],["ar_029_Athan.mp3","وديع حمادي اليمني",200],["ar_030_Athan.mp3","يوسف قبلان",250],["ar_031_Athan.mp3","عبد الباسط عبد الصمد",212],["ar_032_Athan.mp3","كامل يوسف البهتيمي",186],["ar_033_Athan.mp3","محمد رفعت",206],["ar_034_Athan.mp3","محمد صديق المنشاوي",231],["ar_035_Athan.mp3","محمود خليل الحصري",129],["ar_036_Athan.mp3","محمود عبد الحكم",183],["ar_037_Athan.mp3","محمود علي البنا",153],["ar_038_Athan.mp3","مشاري راشد العفاسي",146],["ar_039_Athan.mp3","مشاري راشد العفاسي - أذان الفجر 1",169],["ar_040_Athan.mp3","مشاري راشد العفاسي - أذان الفجر 2",264],["ar_041_Athan.mp3","مصطفى إسماعيل",184],["ar_042_Athan.mp3","ناصر القطامي",135,"من عنده"]];
const PRAYER_CITIES = [['الجيزة', 30.0131, 31.2089], ['القاهرة', 30.0444, 31.2357], ['الإسكندرية', 31.2001, 29.9187],
  ['المنصورة', 31.0409, 31.3785], ['طنطا', 30.7865, 31.0004], ['الزقازيق', 30.5877, 31.5020],
  ['بورسعيد', 31.2653, 32.3019], ['الإسماعيلية', 30.6043, 32.2715], ['أسيوط', 27.1809, 31.1837],
  ['المنيا', 28.1099, 30.7503], ['سوهاج', 26.5591, 31.6957], ['الأقصر', 25.6872, 32.6396], ['أسوان', 24.0889, 32.8998]];
/* أسماء المدن بالحروف اللاتينية للواجهات اللي مش عربي. المفتاح عربي دايمًا
   في التخزين، والتحويل للعرض بس. */
const CITY_LATIN = {'الجيزة':'Giza','القاهرة':'Cairo','الإسكندرية':'Alexandria','المنصورة':'Mansoura',
  'طنطا':'Tanta','الزقازيق':'Zagazig','بورسعيد':'Port Said','الإسماعيلية':'Ismailia','أسيوط':'Asyut',
  'المنيا':'Minya','سوهاج':'Sohag','الأقصر':'Luxor','أسوان':'Aswan'};
function langNotAr() {
  try { return !!(window.MOSHAF_LANG && window.MOSHAF_LANG.get && window.MOSHAF_LANG.get() !== 'ar'); } catch (e) { return false; }
}
function cityName(n) { return langNotAr() ? (CITY_LATIN[n] || n) : n; }
function numUi(n) { return langNotAr() ? String(n) : toAr(String(n)); }
const PRAYER_KEY = 'quran-prayer';
const PRAYER_NAMES = [['fajr', 'الفجر'], ['sunrise', 'الشروق'], ['dhuhr', 'الظهر'], ['asr', 'العصر'], ['maghrib', 'المغرب'], ['isha', 'العشاء']];
const ADHAN_ON = { fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true };

function prayerCfg() {
  let c = null;
  try { c = JSON.parse(localStorage.getItem(PRAYER_KEY) || 'null'); } catch (e) { c = null; }
  c = c || {};
  return {
    lat: typeof c.lat === 'number' ? c.lat : 30.0131,
    lon: typeof c.lon === 'number' ? c.lon : 31.2089,
    place: c.place || 'الجيزة',
    auto: !!c.auto,
    adhan: c.adhan || ADHAN[0][0],
    adhanFajr: c.adhanFajr || c.adhan || ADHAN[0][0],
    favs: Array.isArray(c.favs) ? c.favs.filter(f => ADHAN.some(a => a[0] === f)) : [],
    fajrOn: c.fajrOn !== false,
    fajrMin: [5, 10, 15].indexOf(c.fajrMin) >= 0 ? c.fajrMin : 10,
    on: Object.assign({}, ADHAN_ON, c.on || {})
  };
}
function savePrayerCfg(c) {
  try { localStorage.setItem(PRAYER_KEY, JSON.stringify(c)); } catch (e) { /* ignore */ }
  pushPrayerSchedule();
}
function adhanName(f) {
  const a = ADHAN.find(x => x[0] === f);
  return a ? a[1] : '';
}
/* الشمس: الميل ومعادلة الزمن، من التاريخ وحده */
function sunGeo(date) {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const T = (jd - 2451545.0) / 36525.0;
  const L0 = (280.46646 + 36000.76983 * T + 0.0003032 * T * T) % 360;
  const M = 357.52911 + 35999.05029 * T - 0.0001537 * T * T;
  const e = 0.016708634 - 0.000042037 * T - 0.0000001267 * T * T;
  const Mr = M * Math.PI / 180;
  const C = Math.sin(Mr) * (1.914602 - 0.004817 * T - 0.000014 * T * T) + Math.sin(2 * Mr) * (0.019993 - 0.000101 * T) + Math.sin(3 * Mr) * 0.000289;
  const om = 125.04 - 1934.136 * T;
  const appLong = L0 + C - 0.00569 - 0.00478 * Math.sin(om * Math.PI / 180);
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(om * Math.PI / 180);
  const decl = Math.asin(Math.sin(eps * Math.PI / 180) * Math.sin(appLong * Math.PI / 180)) * 180 / Math.PI;
  const y = Math.pow(Math.tan(eps * Math.PI / 360), 2);
  const eot = 4 * (y * Math.sin(2 * L0 * Math.PI / 180) - 2 * e * Math.sin(Mr)
    + 4 * e * y * Math.sin(Mr) * Math.cos(2 * L0 * Math.PI / 180)
    - 0.5 * y * y * Math.sin(4 * L0 * Math.PI / 180) - 1.25 * e * e * Math.sin(2 * Mr)) * 180 / Math.PI;
  return { decl: decl, eot: eot };
}
/* المواقيت بالدقائق من منتصف ليل اليوم المحلي */
function timesFor(date, lat, lon) {
  const g = sunGeo(date);
  const tz = -date.getTimezoneOffset() / 60;
  const noon = 12 + (tz * 15 - lon) / 15 - g.eot / 60;
  const d = g.decl * Math.PI / 180, p = lat * Math.PI / 180;
  const hourAngle = alt => {
    const c = (Math.sin(alt * Math.PI / 180) - Math.sin(p) * Math.sin(d)) / (Math.cos(p) * Math.cos(d));
    if (c > 1 || c < -1) return null;
    return Math.acos(c) * 180 / Math.PI / 15;
  };
  const asrAlt = Math.atan(1 / (1 + Math.tan(Math.abs(p - d)))) * 180 / Math.PI;
  const out = {};
  const put = (k, h) => { out[k] = h == null ? null : Math.round(h * 60); };
  const hF = hourAngle(-19.5), hR = hourAngle(-0.833), hI = hourAngle(-17.5), hA = hourAngle(asrAlt);
  put('fajr', hF == null ? null : noon - hF);
  put('sunrise', hR == null ? null : noon - hR);
  put('dhuhr', noon + 1 / 60);
  put('asr', hA == null ? null : noon + hA);
  put('maghrib', hR == null ? null : noon + hR);
  put('isha', hI == null ? null : noon + hI);
  return out;
}
function clockAr(min) {
  if (min == null) return '—';
  const m = ((min % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60), mi = m % 60;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return toAr(h12) + ':' + toAr(String(mi).padStart(2, '0')) + (h < 12 ? ' ص' : ' م');
}
function nextPrayerInfo(cfg) {
  const now = new Date();
  const today = timesFor(now, cfg.lat, cfg.lon);
  const nowMin = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
  const order = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
  for (const k of order) {
    if (today[k] != null && today[k] > nowMin) return { key: k, name: prayerName(k), at: today[k], inMin: Math.round(today[k] - nowMin), today: today };
  }
  const tm = new Date(now.getTime() + 86400000);
  const t2 = timesFor(tm, cfg.lat, cfg.lon);
  return { key: 'fajr', name: 'الفجر', at: t2.fajr, inMin: Math.round(1440 - nowMin + t2.fajr), today: today, tomorrow: true };
}
function prayerName(k) {
  const p = PRAYER_NAMES.find(x => x[0] === k);
  return p ? p[1] : k;
}
function prayerPayload() {
  const cfg = prayerCfg();
  const days = [];
  /* سبعة أيام: لو اليوم اللي فيه الريفريش اتأخر أو التطبيق اتقفل، الجدول مايفضاش */
  for (let i = 0; i < 7; i++) {
    const d = new Date();
    d.setDate(d.getDate() + i);
    const t = timesFor(d, cfg.lat, cfg.lon);
    const base = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const ms = {};
    Object.keys(t).forEach(k => { if (t[k] != null) ms[k] = base + t[k] * 60000; });
    days.push({ date: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'), times: ms, on: cfg.on });
  }
  /* الأذان العادي والفجر منفصلين: التطبيق بياخد الملفين ويختار حسب الصلاة */
  return { method: 'egas', place: cfg.place, lat: cfg.lat, lon: cfg.lon,
    adhan: { file: 'audio/adhans/' + cfg.adhan, title: adhanName(cfg.adhan) },
    adhanFajr: { file: 'audio/adhans/' + cfg.adhanFajr, title: adhanName(cfg.adhanFajr) },
    fajrReminder: { on: cfg.fajrOn, minutes: cfg.fajrMin, clip: 'audio/reminders/fajr-wakeup.mp3' },
    days: days };
}
/* التطبيق الأصلي هو اللي يضبط التنبيهات؛ الويب يسلّمه الجدول فقط */
function pushPrayerSchedule() {
  const api = window.MasrPlayer;
  if (!api || typeof api.setPrayerSchedule !== 'function') return;
  try { api.setPrayerSchedule(JSON.stringify(prayerPayload())); } catch (e) { /* ignore */ }
}
window.MasrPrayer = {
  config: prayerCfg,
  times: function (date) { const c = prayerCfg(); return timesFor(date || new Date(), c.lat, c.lon); },
  next: function () { return nextPrayerInfo(prayerCfg()); },
  sync: pushPrayerSchedule
};
/* تنبيه قبل الفجر بس، بنغمته هو «الصلاة خير من النوم» — باقي الصلوات من غير تنبيه */
const FAJR_CLIP = 'audio/reminders/fajr-wakeup.mp3';
let fajrPrevAudio = null;
function fajrReminderHtml(cfg) {
  return '<div class="sect"><h3 class="sect-t">تنبيه قبل الفجر</h3>' +
    '<p class="sect-s">نغمة «الصلاة خير من النوم» بصوته قبل الفجر — باقي الصلوات من غير تنبيه</p></div>' +
    '<div class="frblock">' +
    '<div class="frrow"><span class="fr-l">التنبيه</span>' +
    '<button class="psw fsw' + (cfg.fajrOn ? ' on' : '') + '" id="frSw" type="button" aria-label="تنبيه قبل الفجر"><span></span></button></div>' +
    '<div class="frchips">' + [5, 10, 15].map(m =>
      '<button class="frchip' + (cfg.fajrMin === m ? ' on' : '') + '" data-m="' + m + '" type="button">' + toAr(String(m)) + ' دقايق</button>').join('') + '</div>' +
    '<button class="frprev" id="frPrev" type="button"><span class="frp-ico">▶</span> اسمع التنبيه</button>' +
    '<p class="pmsg" id="frMsg" hidden></p>' +
    '</div>';
}
function playFajrClip() {
  if (!fajrPrevAudio) { fajrPrevAudio = new Audio(); fajrPrevAudio.preload = 'none'; }
  stopAdhanPreview();
  stopSplashAudio();
  if (cur) { try { audio.pause(); } catch (e) { /* ignore */ } }
  const note = document.getElementById('frMsg');
  if (note) { note.hidden = true; note.textContent = ''; }
  const fail = () => { if (note) { note.textContent = 'النغمة لسه مش محمّلة'; note.hidden = false; } };
  fajrPrevAudio.onerror = fail;
  fajrPrevAudio.src = './' + FAJR_CLIP;
  fajrPrevAudio.play().catch(fail);
}
function bindFajrReminder() {
  const sw = document.getElementById('frSw');
  if (sw) sw.addEventListener('click', () => {
    const c = prayerCfg();
    c.fajrOn = !c.fajrOn;
    savePrayerCfg(c);
    sw.classList.toggle('on', c.fajrOn);
  });
  app.querySelectorAll('.frchip').forEach(b => b.addEventListener('click', () => {
    const c = prayerCfg();
    c.fajrMin = +b.dataset.m;
    savePrayerCfg(c);
    app.querySelectorAll('.frchip').forEach(x => x.classList.toggle('on', +x.dataset.m === c.fajrMin));
  }));
  const pv = document.getElementById('frPrev');
  if (pv) pv.addEventListener('click', playFajrClip);
}
/* دليل مرئي: الوقت اللي النظام نفسه شايفه لمنبه الأذان الجاي */
function minAr(n) {
  const v = Math.abs(Math.round(n));
  if (v === 1) return 'دقيقة';
  if (v === 2) return 'دقيقتين';
  if (v >= 3 && v <= 10) return toAr(String(v)) + ' دقايق';
  return toAr(String(v)) + ' دقيقة';
}
function clockOfMs(ms) {
  const d = new Date(ms);
  return clockAr(d.getHours() * 60 + d.getMinutes());
}
/* تشخيص الأذان: التطبيق بيسجل كل أذان رنّ (المجدول جنب الفعلي)،
   والسطور دي بتعرض آخر ٥ فروق وحالة استثناء البطارية. ملفات مفيها تخمين. */
let diagTimer = 0;
/* قسم التشخيص: بيقول بالأرقام إيه اللي مظبوط فعلًا على الجهاز — الصلاحيات، عدد
   الإنذارات المظبوطة، أقرب منبه عند النظام نفسه، وآخر أذانات رنّت أو ماجتش.
   وزرار «جرّب الأذان دلوقتي» بيظبط منبه حقيقي بعد دقيقتين بنفس مسار أذان الصلاة،
   عشان نعرف النتيجة في دقيقتين بدل ما نستنى صلاة. */
function prayerDiagHtml() {
  const api = window.MasrPlayer;
  if (!api) return '';
  let st = {};
  try { st = JSON.parse(api.prayerState ? (api.prayerState() || '{}') : '{}') || {}; } catch (e) { st = {}; }
  let rows = [];
  if (typeof api.prayerLog === 'function') {
    try { rows = JSON.parse(api.prayerLog() || '[]') || []; } catch (e) { rows = []; }
  }
  let exempt = true;
  if (typeof api.batteryExempt === 'function') {
    try { exempt = api.batteryExempt(); } catch (e) { exempt = true; }
  }
  const hasNext = typeof api.nextAlarmClock === 'function';
  let sysNext = 0;
  if (hasNext) { try { sysNext = api.nextAlarmClock(); } catch (e) { sysNext = 0; } }

  const line = (name, val, ok) => '<div class="diagrow"><span class="dname">' + name + '</span>' +
    '<span class="dval ' + (ok ? 'ok' : 'bad') + '">' + val + '</span></div>';

  let head = '';
  head += line('المنبهات الدقيقة', st.exact === false ? 'مش مسموح' : 'مسموح', st.exact !== false);
  if (st.exact === false && typeof api.openExactAlarmSettings === 'function') {
    head += '<div class="rpline"><button class="rprev" id="diagExact" type="button">اسمح بالمنبهات الدقيقة</button></div>';
  }
  head += line('الإشعارات', st.notifications === false ? 'مقفولة' : 'مفتوحة', st.notifications !== false);
  head += line('استثناء البطارية', exempt ? 'ممنوح' : 'مش ممنوح', exempt);
  /* صوت المنبه: لو الدرجة صفر الأذان بيضرب ومحدش بيسمع — لازم تبان كسطر */
  const av = Number(st.alarmVol), amx = Number(st.alarmMax);
  if (st.alarmVol !== undefined && st.alarmVol !== null) {
    const okVol = !(av === 0);
    head += line('صوت المنبه', (av < 0 || !amx) ? 'مش معروف' : (toAr(String(av)) + ' / ' + toAr(String(amx))), okVol);
  }
  if (st.dnd && st.dnd !== 'granted') {
    /* السطر ده عن صلاحية الوصول لوضع عدم الإزعاج، مش عن كتم الأذان: الأذان
       بيطلع على قناة المنبه فمش بيتكتم من «المنبهات فقط». */
    head += '<div class="diagrow"><span class="dname">الوصول لوضع عدم الإزعاج</span>' +
      '<span class="dval bad">' + (st.dnd === 'denied' ? 'مش ممنوح' : 'مش معروف') + '</span></div>';
  }
  head += line('الجدول', st.schedule ? 'متسجل' : 'مش متسجل', !!st.schedule);
  const armed = Number(st.armed || 0);
  head += line('إنذارات مظبوطة', armed ? toAr(String(armed)) + (st.armedNext ? ' · أقربها ' + clockOfMs(st.armedNext) : '') : 'ولا واحد', armed > 0);
  head += line('أقرب منبه عند النظام', sysNext ? clockOfMs(sysNext) : 'مفيش', !!sysNext);

  const ticks = rows.filter(r => r && r.kind === 'next').slice(0, 1);
  const fires = rows.filter(r => r && r.kind !== 'next').slice(0, 6);
  const lines = fires.map(r => {
    const sch = Number(r.sch || 0), act = Number(r.act || 0);
    /* صف منفصل للصوت: المنبه وصل حاجة، والصوت طلع حاجة تانية */
    if (r.kind === 'sound' || r.kind === 'nosound') {
      const okS = r.kind === 'sound';
      const nmS = String(r.k || '').split('|')[0];
      return '<div class="diagrow"><span class="dname">' + (nmS === 'test' ? 'تجربة' : prayerName(nmS)) + '</span>' +
        '<span class="dtime">' + (act ? clockOfMs(act) : '—') + '</span>' +
        '<span class="dval ' + (okS ? 'ok' : 'bad') + '">' + (okS ? 'الصوت بدأ' : 'مافيش صوت') + '</span></div>';
    }
    let state, bad = false;
    if (r.kind === 'missed') { state = 'ما رنّش'; bad = true; }
    else if (!act) { state = 'مستني'; }
    else if (!sch) { state = 'اتسجل من غير وقت مجدول'; }
    else {
      const d = Math.round((act - sch) / 60000);
      if (Math.abs(d) <= 1) state = 'في معاده';
      else if (d > 0) { state = 'اتأخر ' + minAr(d); bad = Math.abs(d) > 1; }
      else { state = 'اتقدّم ' + minAr(-d); bad = true; }
    }
    const nm = r.k === 'test' ? 'تجربة' : prayerName(r.k);
    return '<div class="diagrow"><span class="dname">' + nm + '</span>' +
      '<span class="dtime">' + (sch ? clockOfMs(sch) : '—') + (act ? ' ← ' + clockOfMs(act) : '') + '</span>' +
      '<span class="dval' + (bad ? ' bad' : ' ok') + '">' + state + '</span></div>';
  }).join('');

  const tickLine = ticks.length
    ? '<p class="sect-s">آخر تنبيه «الصلاة الجاية» وصل ' + clockOfMs(Number(ticks[0].act || 0)) + ' (المجدول ' + clockOfMs(Number(ticks[0].sch || 0)) + ')</p>'
    : '';

  return '<div class="sect diag"><h3 class="sect-t">تشخيص الأذان</h3>' + head +
    '<div class="rpline"><button class="rprev" id="diagTest" type="button">جرّب الأذان دلوقتي</button></div>' +
    '<p class="sect-s" id="diagTestNote">بيظبط منبه حقيقي بعد دقيقتين بنفس مسار أذان الصلاة، ويسجّل النتيجة هنا.</p>' +
    (tickLine || '') +
    (lines ? '<p class="sect-s">المجدول ← الرنين الفعلي — آخر ' + toAr(String(fires.length)) + '</p>' + lines
           : '<p class="sect-s">مفيش أي صف لسه. جرّب الزرار فوق، أو استنى صلاة: لو عدّت من غير رنين هيتسجل هنا «ما رنّش».</p>') +
    '</div>';
}
function diagTestAdhan() {
  const api = window.MasrPlayer;
  if (!api || typeof api.testAdhanNow !== 'function') return;
  let at = 0;
  try { at = api.testAdhanNow(); } catch (e) { at = 0; }
  const box = document.getElementById('diagTestNote');
  if (box) {
    if (at) { box.textContent = 'اتظبط على ' + clockOfMs(at) + ' — استنى دقيقتين وهيرنّ، والنتيجة هتتكتب هنا لوحدها.'; box.className = 'sect-s'; }
    else { box.textContent = 'ماعرفتش أظبط منبه التجربة — ده نفسه سبب مهم، قولّي عليه.'; box.className = 'sect-s bad'; }
  }
  if (at) {
    clearTimeout(diagTimer);
    diagTimer = setTimeout(() => { if (view === 'prayer') renderPrayer(); }, 135000);
  }
}
/* لو المنبهات اتظبطت والنظام ماسمحلهاش تشتغل، بنقولها صريح بدل ما تفضل لغز.
   بنستدل من صفوف «ما رنّش» اللي في السجل (آخر ٢٤ ساعة). */
/* التحذير بيحسب الأذانات اللي عدّت من غير رنين بعد آخر تحديث بس. صفوف ما قبل
   التحديث بتفضل في السجل زي ما هي، بس مش بتحذّر من عيب اتصلح. */
function warnFrom() {
  try {
    const k = 'moshaf.warnFrom';
    let v = null;
    try { v = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { v = null; }
    if (!v || v.ver !== APP_VER) {
      v = { ver: APP_VER, t: Date.now() };
      localStorage.setItem(k, JSON.stringify(v));
    }
    return Number(v.t) || 0;
  } catch (e) { return 0; }
}
function missedWarnHtml() {
  const api = window.MasrPlayer;
  if (!api || typeof api.prayerLog !== 'function') return '';
  let rows = [];
  try { rows = JSON.parse(api.prayerLog() || '[]') || []; } catch (e) { return ''; }
  const since = Math.max(Date.now() - 24 * 3600 * 1000, warnFrom());
  const missed = rows.filter(r => r && r.kind === 'missed' && Number(r.sch || 0) > since);
  if (!missed.length) return '';
  return '<div class="sect diag warn">' +
    '<h3 class="sect-t">الأذان مابقاش بيرنّ</h3>' +
    '<p class="sect-s">التطبيق ظبّط المنبه، بس النظام ماسمحلوش يشتغل في معاده (' +
      toAr(String(missed.length)) + ' مرة في آخر ٢٤ ساعة). الخطوات على أوبو:</p>' +
    '<div class="updnotes">' +
    '<div class="updli">١. دوس «إعدادات التطبيق» تحت</div>' +
    '<div class="updli">٢. افتح «السماح بالتشغيل التلقائي» وخلّيه مفتوح</div>' +
    '<div class="updli">٣. من «استخدام البطارية» اختار «بدون قيود»</div></div>' +
    '<div class="rpline"><button class="rprev" id="warnSettings" type="button">إعدادات التطبيق</button></div>' +
    '<div class="rpline"><button class="rprev" id="warnBattery" type="button">اسمح بالبطارية</button></div>' +
    '</div>';
}
function prayerAlarmHtml() {
  const api = window.MasrPlayer;
  if (!api) return '';
  let out = '';
  if (typeof api.nextAlarmClock === 'function') {
    let ms = 0;
    try { ms = api.nextAlarmClock(); } catch (e) { ms = 0; }
    if (ms && ms >= Date.now()) {
      out = '<p class="stnote" id="alarmProof">المنبه متظبط الساعة ' + clockOfMs(ms) + '</p>';
    }
  }
  return out + prayerDiagHtml();
}
function batteryCardHtml() {
  const api = window.MasrPlayer;
  if (!api || typeof api.batteryExempt !== 'function') return '';
  let ok = true;
  try { ok = api.batteryExempt(); } catch (e) { ok = true; }
  if (ok) return '';
  return '<div class="sect"><h3 class="sect-t">خلّي الأذان ميجيش متأخر</h3>' +
    '<p class="sect-s">أندرويد بيوقف التطبيقات في الخلفية على بعض الأجهزة (أوبو، شاومي، فيفو)، وساعتها الأذان يتأخر. اسمح للتطبيق يشتغل في الخلفية:</p>' +
    '<div class="rpline"><button class="rprev" id="batGo" type="button">اسمح بالعمل في الخلفية</button></div>' +
    '<p class="sect-s">ولو جهازك أوبو (ColorOS): الإعدادات › استهلاك البطارية › اسمح للتطبيق بالعمل في الخلفية، وشغّل «Autostart» من نفس الشاشة.</p></div>';
}
/* ---------- إعداد الأذان على الجهاز: خطوة واحدة في المرة ----------
   المشكلة مش في التطبيق بس: أندرويد وأوبو بيوقّفوا المنبه لو الإذن أو البطارية
   مش مظبوطين. الشاشة دي بتقول للمستخدم حاجة واحدة بس في كل مرة، وبزرار واحد
   بيفتح شاشة النظام اللي تخصها. */
let setupPending = false;
const SETUP_KEY = 'moshaf.setupDone';
function setupDone() {
  try {
    const v = JSON.parse(localStorage.getItem(SETUP_KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch (e) { return []; }
}
function setupMark(id) {
  try {
    const v = setupDone();
    if (v.indexOf(id) < 0) v.push(id);
    localStorage.setItem(SETUP_KEY, JSON.stringify(v));
  } catch (e) { /* ignore */ }
}
function setupSteps() {
  const api = window.MasrPlayer || {};
  let st = {};
  try { st = JSON.parse(api.prayerState ? (api.prayerState() || '{}') : '{}') || {}; } catch (e) { st = {}; }
  let ch = -1;
  try { if (typeof api.adhanChannel === 'function') ch = api.adhanChannel(); } catch (e) { ch = -1; }
  let exempt = true;
  try { if (typeof api.batteryExempt === 'function') exempt = api.batteryExempt(); } catch (e) { exempt = true; }
  const steps = [];
  if (st.exact === false) {
    steps.push({ id: 'exact', t: 'اسمح بالمنبهات الدقيقة',
      s: 'من غير الإذن ده أندرويد بيأجّل منبه الأذان. دوس الزرار، وبعدين خلّي «المنبهات والتذكيرات» مسموح.',
      b: 'افتح الإعداد', act: 'openExactAlarmSettings' });
  }
  if (!exempt) {
    steps.push({ id: 'battery', t: 'خلّي التطبيق يشتغل في الخلفية',
      s: 'لما أندرويد يوقف التطبيق في الخلفية، الأذان مابيجيش خالص. دوس الزرار واختار «بدون قيود».',
      b: 'اسمح بالبطارية', act: 'requestBatteryExemption' });
  }
  if (st.notifications === false || (ch >= 0 && ch < 3)) {
    steps.push({ id: 'notif', t: 'افتح إشعارات الأذان',
      s: ch >= 0 && ch < 3 ? 'قناة الأذان درجتها واطية على الجهاز، فالصوت بيتكتم. ارفعها لـ«عالي».'
        : 'الإشعارات مقفولة للتطبيق، والأذان بيمشي من خلالها. افتحها.',
      b: 'افتح الإشعارات', act: 'openNotificationSettings' });
  }
  if (setupDone().indexOf('autostart') < 0) {
    steps.push({ id: 'autostart', t: 'التشغيل التلقائي',
      s: 'في الشاشة اللي هتفتح: «السماح بالتشغيل التلقائي» خليه مفتوح، ومن «استخدام البطارية» اختار «بدون قيود». ده أهم إعداد على أوبو.',
      b: 'افتح إعدادات التطبيق', act: 'openAppSettings' });
  }
  const av = Number(st.alarmVol);
  if (st.alarmVol !== undefined && st.alarmVol !== null && av === 0) {
    steps.push({ id: 'volume', t: 'صوت المنبه صفر',
      s: 'درجة صوت المنبه على الجهاز صفر، فالأذان بيضرب ومحدش بيسمعه.',
      b: 'افتح الصوت', act: 'openSoundSettings' });
  }
  return steps.filter(x => x.id !== 'autostart' || setupDone().indexOf('autostart') < 0);
}
function adhanSetupHtml() {
  const api = window.MasrPlayer;
  if (!api || typeof api.prayerState !== 'function') return '';
  const steps = setupSteps();
  if (!steps.length) return '<p class="stnote" id="setupOk">إعدادات الأذان على الجهاز مظبوطة ✓</p>';
  const st = steps[0];
  return '<div class="sect diag setup" id="setupCard">' +
    '<h3 class="sect-t">' + st.t + '</h3>' +
    '<p class="setup-why">' + st.s + '</p>' +
    '<div class="rpline"><button class="rprev" id="setupGo" type="button">' + st.b + '</button></div>' +
    '<div class="rpline">' +
    (st.id === 'autostart' ? '<button class="setup-mini" id="setupDoneBtn" type="button">عملتها ✓</button>' : '') +
    '<button class="setup-mini" id="setupLater" type="button">بعدين</button></div>' +
    (steps.length > 1 ? '<p class="setup-n">فاضل ' + toAr(String(steps.length - 1)) + ' خطوة بعدها</p>' : '') +
    '</div>';
}
function bindSetup() {
  const go = document.getElementById('setupGo');
  if (go) go.addEventListener('click', function () {
    const steps = setupSteps();
    if (!steps.length) return;
    const act = steps[0].act;
    try {
      if (window.MasrPlayer && typeof window.MasrPlayer[act] === 'function') window.MasrPlayer[act]();
    } catch (e) { /* ignore */ }
    setupPending = true;
  });
  const dn = document.getElementById('setupDoneBtn');
  if (dn) dn.addEventListener('click', function () { setupMark('autostart'); renderPrayer(); window.scrollTo(0, 0); });
  const lt = document.getElementById('setupLater');
  if (lt) lt.addEventListener('click', function () {
    const c = document.getElementById('setupCard');
    if (c) c.style.display = 'none';
  });
}
/* لما يرجع من شاشة النظام، نعيد الفحص تلقائي */
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'visible' && setupPending && view === 'prayer') {
    setupPending = false;
    renderPrayer();
  }
});
/* كل فتحة جديدة تبدأ من القايمة الرئيسية. التطبيق بيفضل شغال في الخلفية على آخر
   شاشة، فلو رجع بعد ٥ دقايق أو أكتر بنرجّعه للقايمة — إلا لو فيه صوت شغال
   (ماينفعش نقطع تلاوة) أو الفتحة جاية من إشعار صلاة. */
let awayAt = 0;
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'hidden') { awayAt = Date.now(); return; }
  const t = awayAt;
  awayAt = 0;
  if (!t || Date.now() - t < 5 * 60 * 1000) return;
  if (Date.now() - (window.__noticeAt || 0) < 20000) return;
  try {
    const a = window.MasrApp && window.MasrApp.audio;
    if (a && !a.paused) return;
  } catch (e) { /* ignore */ }
  const h = location.hash || '#/';
  if (h === '#/' || h === '') return;
  location.hash = '#/';
  window.scrollTo(0, 0);
});
/* ---------- الأذانات المتظبطة الجاية ---------- */
function adhanDayLabel(ms) {
  const d = new Date(ms), n = new Date();
  const d0 = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
  const dd = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - d0) / 86400000);
  if (dd === 0) return 'النهارده';
  if (dd === 1) return 'بكرة';
  return ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'][d.getDay()];
}
function nextAdhansHtml() {
  const api = window.MasrPlayer;
  if (!api || typeof api.nextAdhans !== 'function') return '';
  let list = [];
  try { list = JSON.parse(api.nextAdhans() || '[]') || []; } catch (e) { list = []; }
  if (!list.length) {
    return '<div class="sect diag warn" id="nxEmpty"><h3 class="sect-t">مفيش أي أذان متظبط</h3>' +
      '<p class="sect-s">التطبيق مش لاقي ولا منبه جاهز على النظام. دوس الزرار يظبطهم من جديد.</p>' +
      '<div class="rpline"><button class="rprev" id="nxArm" type="button">ظبّط الأذان دلوقتي</button></div></div>';
  }
  const rows = list.slice(0, 5).map(function (x) {
    return '<div class="nxrow"><span class="nxname">' + prayerName(x.k) + '</span>' +
      '<span class="nxday">' + adhanDayLabel(Number(x.t)) + '</span>' +
      '<span class="nxtime">' + clockOfMs(Number(x.t)) + '</span></div>';
  }).join('');
  return '<div class="sect" id="nxCard"><h3 class="sect-t">الأذانات المتظبطة الجاية</h3>' +
    '<p class="sect-s">دي المنبهات اللي التطبيق حطها على النظام فعلًا.</p>' +
    '<div class="nxlist">' + rows + '</div></div>';
}
function bindNextAdhans() {
  const a = document.getElementById('nxArm');
  if (a) a.addEventListener('click', function () {
    try { if (window.MasrPrayer && window.MasrPrayer.sync) window.MasrPrayer.sync(); } catch (e) { /* ignore */ }
    renderPrayer();
    window.scrollTo(0, 0);
  });
}
function renderPrayer() {
  view = 'prayer';
  tab = 'prayer';
  currentRid = null;
  storeRid = null;
  const cfg = prayerCfg();
  adhMode = '';
  const t = timesFor(new Date(), cfg.lat, cfg.lon);
  const nx = nextPrayerInfo(cfg);
  const rows = PRAYER_NAMES.map(p => {
    const k = p[0], isSunrise = k === 'sunrise';
    return '<div class="prow' + (nx.key === k ? ' on' : '') + '">' +
      '<span class="pname">' + p[1] + '</span>' +
      '<span class="ptime">' + clockAr(t[k]) + '</span>' +
      (isSunrise ? '<span class="pnote">مش تنبيه</span>' :
        '<button class="psw' + (cfg.on[k] ? ' on' : '') + '" data-k="' + k + '" type="button" aria-label="تشغيل أذان ' + p[1] + '"><span></span></button>') +
      '</div>';
  }).join('');
  app.innerHTML =
    '<div class="topbar">' + backBtn() +
    '<div><h2 class="page-title">مواقيت الصلاة</h2>' +
    '<p class="page-sub">' + cityName(cfg.place) + ' · ' + qt('الهيئة المصرية العامة للمساحة') + '</p></div>' + headerActsHtml() + '</div>' +
    '<div class="pnext"><span class="pn-l">الصلاة القادمة</span>' +
    '<span class="pn-n">' + nx.name + ' <b>' + clockAr(nx.at) + '</b></span>' +
    '<span class="pn-c" id="pnCount">' + (nx.inMin >= 60 ? 'بعد ' + toAr(Math.floor(nx.inMin / 60)) + ' س ' + toAr(nx.inMin % 60) + ' د' : 'بعد ' + toAr(nx.inMin) + ' د') + (nx.tomorrow ? ' (بكرة)' : '') + '</span></div>' +
    adhanSetupHtml() + nextAdhansHtml() + prayerAlarmHtml() + missedWarnHtml() +
    '<div class="list plist">' + rows + '</div>' +
    '<a class="prow link" href="#/place"><span class="pname">الموقع</span><span class="ptime small">' + (cfg.auto ? qt('موقعي الحالي') : cityName(cfg.place)) + '</span><span class="chev">‹</span></a>' +
    '<a class="prow link" id="salawatRow" href="#/salawat"><span class="pname">' + qt('الصلاة على النبي') + '</span>' +
    '<span class="ptime small">' + (salawatOn() ? qt('تذكير كل ربع ساعة') : qt('متوقف')) + '</span><span class="chev">‹</span></a>' +
    batteryCardHtml() +
    fajrReminderHtml(cfg) +
    adhanSectionHtml(cfg) +
    '<p class="ded"><span>صدقة جارية على روح أبي وأموات المسلمين جميعًا.</span><span>ما تنسوناش بدعوة حلوة منكم</span></p>' +
    '<p class="foot"><span data-no-i18n>الحساب: الفجر ١٩٫٥° · العشاء ١٧٫٥° · العصر على ظل مرة واحدة (مذهب الجمهور) — زي الهيئة المصرية العامة للمساحة.</span><br>المواقيت محسوبة على الجهاز بلا إنترنت، وبتتحدّث كل يوم.<br>الأذان: ' + toAr(String(ADHAN.length)) + ' تسجيلًا — ' + toAr(String(ADHAN.length - 1)) + ' من <a href="https://www.islamhouse.com/" target="_blank" rel="noopener">دار الإسلام · IslamHouse</a>، وأذان ناصر القطامي بعته هو. الكل بدون تعديل.</p>';
  app.querySelectorAll('.psw[data-k]').forEach(b => b.addEventListener('click', () => {
    const c = prayerCfg();
    c.on[b.dataset.k] = !c.on[b.dataset.k];
    savePrayerCfg(c);
    b.classList.toggle('on', c.on[b.dataset.k]);
  }));
  bindSetup();
  bindNextAdhans();
  const batGo = document.getElementById('batGo');
  if (batGo) batGo.addEventListener('click', () => {
    try { window.MasrPlayer.requestBatteryExemption(); } catch (e) { /* ignore */ }
  });
  const diagTest = document.getElementById('diagTest');
  if (diagTest) diagTest.addEventListener('click', diagTestAdhan);
  const warnSet = document.getElementById('warnSettings');
  if (warnSet) warnSet.addEventListener('click', () => {
    try { window.MasrPlayer.openAppSettings(); } catch (e) { /* ignore */ }
  });
  const warnBat = document.getElementById('warnBattery');
  if (warnBat) warnBat.addEventListener('click', () => {
    try { window.MasrPlayer.requestBatteryExemption(); } catch (e) { /* ignore */ }
  });
  const diagExact = document.getElementById('diagExact');
  if (diagExact) diagExact.addEventListener('click', () => {
    try { window.MasrPlayer.openExactAlarmSettings(); } catch (e) { /* ignore */ }
  });
  bindFajrReminder();
  bindAdhanRows();
  paintTabbar();
  pushPrayerSchedule();
}
function renderAdhanPicker(mode) {
  adhMode = mode === 'fajr' ? 'fajr' : 'gen';
  const tb = document.getElementById('tabbar');
  if (tb) { tb.hidden = true; tb.innerHTML = ''; }
  requestAnimationFrame(measureBottomPad);
  view = 'adhanpick';
  const cfg = prayerCfg();
  const title = adhMode === 'fajr' ? 'أذان الفجر' : 'أذان باقي الصلوات';
  app.innerHTML =
    '<div class="topbar"><button class="back" id="back" aria-label="رجوع">→</button>' +
    '<div><h2 class="page-title">' + title + '</h2><p class="page-sub">دوس ▶ تسمع المؤذن، ودوس على اسمه تختاره هنا</p></div></div>' +
    '<div id="adhanWrap">' + adhanChips(cfg) +
    '<div class="list alist" id="adhanList">' + adhRows(cfg).map(a => adhanRowHtml(a, cfg, adhMode)).join('') + '</div>' +
    '<p class="aempty" id="adhanEmpty"' + (adhRows(cfg).length ? ' hidden' : '') + '>مفيش حاجة في القايمة دي لسه.</p></div>' +
    '<p class="foot">التسجيلات من <a href="https://www.islamhouse.com/ar/audios/808260/" target="_blank" rel="noopener">دار الإسلام · IslamHouse</a>، وأذان ناصر القطامي بعته هو — الكل بدون تعديل.</p>';
  document.getElementById('back').addEventListener('click', () => { location.hash = '#/prayer'; });
  bindAdhanRows();
}
/* ---------------- صوت الأذان جوه تاب الصلاة ----------------
   نفس ملفات الأذان اللي في التطبيق، بتتشغّل زي ما هي: بدون قص ولا إعادة ترميز.
   اللي تختاره بيتحفظ في إعدادات الصلاة وبيتبعت للتطبيق الأصلي في نفس اللحظة. */
const ICON_PLAY = '<svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor"><path d="M8 5.2v13.6L19 12z"/></svg>';
const ICON_PAUSE = '<svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor"><rect x="7" y="5" width="3.4" height="14" rx="1"/><rect x="13.6" y="5" width="3.4" height="14" rx="1"/></svg>';
let adhanPrev = null, adhanPlaying = null, adhanRowEl = null, adhanTriedCdn = false, adhanMsgT = null;

function adhanSrc(f) {
  return (adhanTriedCdn ? ADH_CDN : './') + 'audio/adhans/' + f;
}
function adhanDur(f) {
  const a = ADHAN.find(x => x[0] === f);
  return a ? a[2] : 0;
}
function adhanAudio() {
  if (adhanPrev) return adhanPrev;
  adhanPrev = new Audio();
  adhanPrev.preload = 'none';
  adhanPrev.addEventListener('timeupdate', () => {
    if (!adhanRowEl || !adhanPrev) return;
    const d = adhanRowEl.querySelector('.adur');
    if (d) d.textContent = 'بيتشغّل ' + fmtTime(adhanPrev.currentTime);
  });
  adhanPrev.addEventListener('ended', () => { adhanPlaying = null; paintAdhanRows(); });
  adhanPrev.addEventListener('play', paintAdhanRows);
  adhanPrev.addEventListener('pause', paintAdhanRows);
  adhanPrev.addEventListener('error', () => {
    /* the recordings ship inside the app; if this copy has no adhans folder, the published one plays */
    if (adhanTriedCdn || !adhanPlaying) return;
    adhanTriedCdn = true;
    adhanPrev.src = ADH_CDN + 'audio/adhans/' + adhanPlaying;
    adhanPrev.play().catch(() => {});
  });
  return adhanPrev;
}
/* ---------- مكتبة الأذان: مفضلة، أذان فجر لوحده، وتحميل يشتغل من غير نت ---------- */
const ADH_CACHE = 'masr-adhan-v1';
const ICON_STAR = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 4.2l2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.5-4.8 2.5.9-5.4L4.2 9.9l5.4-.8z"/></svg>';
const ICON_STAR_ON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M12 4.2l2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.5-4.8 2.5.9-5.4L4.2 9.9l5.4-.8z"/></svg>';
const ICON_DL = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M12 4.5v9.5m0 0l-3.5-3.5M12 14l3.5-3.5M5 18.5h14"/></svg>';
const ICON_SAVED = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
let adhFilter = 'all';                 /* all | fav | off */
let adhMode = '';                      /* '' = تاب الصلاة، 'fajr' / 'gen' = شاشة الاختيار */
let adhSaved = {};                     /* f -> true بعد ما نتأكد إنه محفوظ */
let adhBusy = {};                      /* f -> نسبة التحميل */
let adhBlob = {};                      /* f -> object URL من النسخة المحفوظة */

function adhCanCache() { return typeof caches !== 'undefined' && !!caches && typeof caches.open === 'function'; }
function adhUrl(f) { return new URL('audio/adhans/' + f, location.href).href; }
async function adhIsSaved(f) {
  if (!adhCanCache()) return false;
  try { const c = await caches.open(ADH_CACHE); return !!(await c.match(adhUrl(f))); } catch (e) { return false; }
}
async function adhSave(f, tick) {
  const res = await fetch(adhUrl(f), { cache: 'no-store' });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const total = Number(res.headers.get('content-length') || 0);
  let blob;
  if (res.body && total && typeof res.body.getReader === 'function') {
    const rd = res.body.getReader(); const parts = []; let got = 0;
    for (;;) {
      const r = await rd.read();
      if (r.done) break;
      parts.push(r.value); got += r.value.length;
      if (tick) tick(got, total);
    }
    blob = new Blob(parts, { type: 'audio/mpeg' });
  } else {
    blob = await res.blob();
  }
  const c = await caches.open(ADH_CACHE);
  await c.put(adhUrl(f), new Response(blob, { headers: { 'content-type': 'audio/mpeg', 'content-length': String(blob.size) } }));
  return blob.size;
}
async function adhForget(f) {
  delete adhBlob[f];
  if (!adhCanCache()) return;
  try { const c = await caches.open(ADH_CACHE); await c.delete(adhUrl(f)); } catch (e) { /* ignore */ }
}
async function adhPlayableSrc(f) {
  if (adhBlob[f]) return adhBlob[f];
  if (adhCanCache()) {
    try {
      const c = await caches.open(ADH_CACHE);
      const hit = await c.match(adhUrl(f));
      if (hit) { adhBlob[f] = URL.createObjectURL(await hit.blob()); return adhBlob[f]; }
    } catch (e) { /* ignore */ }
  }
  return adhanSrc(f);
}
function adhSize(n) {
  if (n > 1048576) return toAr(String((n / 1048576).toFixed(1))) + ' م.ب';
  return toAr(String(Math.round(n / 1024))) + ' ك.ب';
}
function adhRows(cfg) {
  return ADHAN.filter(a => adhFilter === 'fav' ? cfg.favs.indexOf(a[0]) >= 0 : adhFilter === 'off' ? !!adhSaved[a[0]] : true);
}
function adhanRowHtml(a, cfg, mode) {
  const f = a[0];
  const gen = cfg.adhan === f, fajr = cfg.adhanFajr === f;
  const fav = cfg.favs.indexOf(f) >= 0;
  const playing = adhanPlaying === f && !!adhanPrev && !adhanPrev.paused;
  const sel = mode === 'fajr' ? fajr : mode ? gen : (gen || fajr);
  const saved = !!adhSaved[f];
  return '<div class="adrow' + (sel ? ' sel' : '') + (playing ? ' playing' : '') + (saved ? ' saved' : '') + '" data-f="' + f + '">' +
    '<button class="aprev" data-f="' + f + '" type="button" aria-label="اسمع أذان ' + a[1] + '">' +
    (playing ? ICON_PAUSE : ICON_PLAY) + '</button>' +
    '<button class="apick" data-f="' + f + '" type="button">' +
    '<span class="aname">' + a[1] + '</span>' +
    '<span class="admeta"><span class="adur">' + fmtTime(a[2]) + '</span>' +
    (gen ? '<span class="adsel">أذان التنبيه</span>' : '') +
    (fajr ? '<span class="adsel fajr">الفجر</span>' : '') +
    (a[3] ? '<span class="adsrc">' + a[3] + '</span>' : '') +
    '<span class="adlbl" data-l="' + f + '">' + (adhBusy[f] ? 'بيتحمّل ' + toAr(String(adhBusy[f])) + '٪' : saved ? 'محفوظ' : '') + '</span>' +
    '</span></button>' +
    '<button class="afav' + (fav ? ' on' : '') + '" data-f="' + f + '" type="button" aria-label="' + (fav ? 'شيل من المفضلة' : 'ضيف للمفضلة') + '">' +
    (fav ? ICON_STAR_ON : ICON_STAR) + '</button>' +
    '<button class="adl' + (saved ? ' on' : '') + '" data-f="' + f + '" type="button" aria-label="' + (saved ? 'امسح التحميل' : 'حمّل الأذان على تليفونك') + '">' +
    (saved ? ICON_SAVED : ICON_DL) + '</button>' +
    '</div>';
}
function adhanChips(cfg) {
  const offCount = Object.keys(adhSaved).filter(f => adhSaved[f]).length;
  return '<div class="achips" role="tablist">' +
    '<button class="achip' + (adhFilter === 'all' ? ' on' : '') + '" data-fil="all" role="tab" type="button">الكل ' + toAr(String(ADHAN.length)) + '</button>' +
    '<button class="achip' + (adhFilter === 'fav' ? ' on' : '') + '" data-fil="fav" role="tab" type="button">المفضلة ' + toAr(String(cfg.favs.length)) + '</button>' +
    '<button class="achip' + (adhFilter === 'off' ? ' on' : '') + '" data-fil="off" role="tab" type="button">على تليفونك ' + toAr(String(offCount)) + '</button>' +
    '</div>';
}
function adhanChoices(cfg) {
  return '<div class="achoices">' +
    '<a class="achoice" href="#/adhan/fajr"><span class="ac-l">أذان الفجر</span>' +
    '<span class="ac-v">' + adhanName(cfg.adhanFajr) + '</span><span class="chev">‹</span></a>' +
    '<a class="achoice" href="#/adhan"><span class="ac-l">باقي الصلوات</span>' +
    '<span class="ac-v">' + adhanName(cfg.adhan) + '</span><span class="chev">‹</span></a>' +
    '</div>';
}
function adhanSectionHtml(cfg) {
  return '<div class="sect"><h3 class="sect-t">صوت الأذان</h3>' +
    '<p class="sect-s">دوس ▶ تسمع المؤذن، ودوس على اسمه يبقى أذان التنبيه · ⭐ مفضلة · ⤓ تحميل يشتغل من غير نت</p></div>' +
    adhanChoices(cfg) +
    '<p class="pmsg" id="adhanMsg" hidden></p>' +
    '<div id="adhanWrap">' + adhanChips(cfg) +
    '<div class="list alist" id="adhanList">' + adhRows(cfg).map(a => adhanRowHtml(a, cfg, '')).join('') + '</div>' +
    '<p class="aempty" id="adhanEmpty"' + (adhRows(cfg).length ? ' hidden' : '') + '>' +
    (adhFilter === 'fav' ? 'مفيش مؤذن في المفضلة لسه — دوس ⭐ جنب أي اسم.' : adhFilter === 'off' ? 'مفيش أذان محمّل لسه — دوس ⤓ جنب أي اسم.' : '') + '</p></div>';
}
function paintAdhanList() {
  const wrap = document.getElementById('adhanWrap');
  if (!wrap) return;
  const cfg = prayerCfg();
  const rows = adhRows(cfg);
  wrap.innerHTML = adhanChips(cfg) +
    '<div class="list alist" id="adhanList">' + rows.map(a => adhanRowHtml(a, cfg, '')).join('') + '</div>' +
    '<p class="aempty" id="adhanEmpty"' + (rows.length ? ' hidden' : '') + '>' +
    (adhFilter === 'fav' ? 'مفيش مؤذن في المفضلة لسه — دوس ⭐ جنب أي اسم.' : adhFilter === 'off' ? 'مفيش أذان محمّل لسه — دوس ⤓ جنب أي اسم.' : '') + '</p>';
  bindAdhanRows();
  refreshAdhSaved();
}
async function refreshAdhSaved() {
  const list = document.getElementById('adhanList');
  if (!list) return;
  const files = Array.from(list.querySelectorAll('.adrow')).map(r => r.dataset.f);
  await Promise.all(files.map(async f => { if (!(f in adhSaved)) adhSaved[f] = await adhIsSaved(f); }));
  list.querySelectorAll('.adrow').forEach(row => {
    const f = row.dataset.f;
    const on = !!adhSaved[f];
    row.classList.toggle('saved', on);
    const b = row.querySelector('.adl');
    if (b) { b.classList.toggle('on', on); b.innerHTML = on ? ICON_SAVED : ICON_DL; b.setAttribute('aria-label', on ? 'امسح التحميل' : 'حمّل الأذان على تليفونك'); }
    const lbl = row.querySelector('.adlbl');
    if (lbl && !adhBusy[f] && !lbl.textContent) lbl.textContent = on ? 'محفوظ' : '';
  });
  const chip = document.querySelector('.achip[data-fil="off"]');
  if (chip) chip.textContent = 'على تليفونك ' + toAr(String(Object.keys(adhSaved).filter(k => adhSaved[k]).length));
}
async function adhToggleDownload(f) {
  if (adhBusy[f]) return;
  const lbl = document.querySelector('.adlbl[data-l="' + f + '"]');
  if (adhSaved[f]) {
    await adhForget(f);
    adhSaved[f] = false;
    if (lbl) lbl.textContent = '';
    const row = document.querySelector('.adrow[data-f="' + f + '"]');
    if (row) { row.classList.remove('saved'); const b = row.querySelector('.adl'); if (b) { b.classList.remove('on'); b.innerHTML = ICON_DL; } }
    if (adhFilter === 'off') paintAdhanList();
    return;
  }
  adhBusy[f] = 1;
  if (lbl) lbl.textContent = 'بيتحمّل…';
  try {
    const size = await adhSave(f, (got, total) => {
      adhBusy[f] = Math.min(99, Math.round(got * 100 / total));
      const l2 = document.querySelector('.adlbl[data-l="' + f + '"]');
      if (l2) l2.textContent = 'بيتحمّل ' + toAr(String(adhBusy[f])) + '٪';
    });
    adhSaved[f] = true;
    const l3 = document.querySelector('.adlbl[data-l="' + f + '"]');
    if (l3) l3.textContent = 'محفوظ · ' + adhSize(size);
    const row = document.querySelector('.adrow[data-f="' + f + '"]');
    if (row) { row.classList.add('saved'); const b = row.querySelector('.adl'); if (b) { b.classList.add('on'); b.innerHTML = ICON_SAVED; } }
  } catch (e) {
    const l4 = document.querySelector('.adlbl[data-l="' + f + '"]');
    if (l4) l4.textContent = 'مش عارف يحمّل دلوقتي';
  }
  delete adhBusy[f];
  refreshAdhSaved();
}
function adhToggleFav(f) {
  const c = prayerCfg();
  const i = c.favs.indexOf(f);
  if (i >= 0) c.favs.splice(i, 1); else c.favs.push(f);
  savePrayerCfg(c);
  paintAdhanList();
}
function bindAdhanRows() {
  const wrap = document.getElementById('adhanWrap');
  if (!wrap) return;
  wrap.querySelectorAll('.aprev').forEach(b => b.addEventListener('click', ev => { ev.stopPropagation(); adhanPlay(b.dataset.f); }));
  wrap.querySelectorAll('.apick').forEach(b => b.addEventListener('click', () => adhanPick(b.dataset.f)));
  wrap.querySelectorAll('.afav').forEach(b => b.addEventListener('click', ev => { ev.stopPropagation(); adhToggleFav(b.dataset.f); }));
  wrap.querySelectorAll('.adl').forEach(b => b.addEventListener('click', ev => { ev.stopPropagation(); adhToggleDownload(b.dataset.f); }));
  wrap.querySelectorAll('.achip').forEach(b => b.addEventListener('click', () => { adhFilter = b.dataset.fil; paintAdhanList(); }));
  refreshAdhSaved();
}
function adhanPlay(f) {
  const a = adhanAudio();
  if (adhanPlaying === f) {
    if (a.paused) a.play().catch(() => {}); else a.pause();
    return;
  }
  stopSplashAudio();
  /* a surah or أذكار playing in the sheet is paused, never mixed with the adhan */
  if (cur) { try { audio.pause(); } catch (e) { /* ignore */ } }
  adhanTriedCdn = false;
  adhanPlaying = f;
  paintAdhanRows();
  adhPlayableSrc(f).then(src => {
    if (adhanPlaying !== f) return;   /* he moved on before the file was ready */
    a.src = src;
    a.play().catch(() => {});
    paintAdhanRows();
  });
}
function adhanPick(f) {
  const c = prayerCfg();
  const mode = adhMode === 'fajr' ? 'fajr' : 'gen';
  const key = mode === 'fajr' ? 'adhanFajr' : 'adhan';
  if (c[key] !== f) {
    c[key] = f;
    savePrayerCfg(c);                     // and the native side gets the new file
  }
  if (adhMode) { location.hash = '#/prayer'; return; }
  paintAdhanList();
  const m = document.getElementById('adhanMsg');
  if (m) {
    m.textContent = 'بقى ده أذان التنبيه · ' + adhanName(f);
    m.hidden = false;
    clearTimeout(adhanMsgT);
    adhanMsgT = setTimeout(() => { m.hidden = true; }, 3200);
  }
}
function paintAdhanRows() {
  const list = document.getElementById('adhanList');
  if (!list) return;
  let playingRow = null;
  list.querySelectorAll('.adrow').forEach(row => {
    const f = row.dataset.f;
    const playing = !!adhanPlaying && adhanPlaying === f && !!adhanPrev && !adhanPrev.paused;
    if (playing) playingRow = row;
    row.classList.toggle('playing', playing);
    const b = row.querySelector('.aprev');
    if (b) b.innerHTML = playing ? ICON_PAUSE : ICON_PLAY;
    const d = row.querySelector('.adur');
    if (d && !playing) d.textContent = fmtTime(adhanDur(f));
  });
  adhanRowEl = playingRow;
}
/* نغمة التنبيه اللي بعتها هو بنفسه، بتتشغّل زي ما هي */
let salawatPrev = null;
function playSalawatTone() {
  if (!salawatPrev) { salawatPrev = new Audio(); salawatPrev.preload = 'none'; }
  stopAdhanPreview();
  stopSplashAudio();
  if (cur) { try { audio.pause(); } catch (e) { /* ignore */ } }
  const note = document.getElementById('swNote');
  if (note) note.textContent = '';
  salawatPrev.onerror = () => { if (note) note.textContent = 'النغمة لسه مش محمّلة'; };
  salawatPrev.src = './audio/salawat-tone.mp3';
  salawatPrev.play().catch(() => { if (note) note.textContent = 'النغمة لسه مش محمّلة'; });
}
/* leaving the page stops the preview; nothing plays on in the background */
function stopAdhanPreview() {
  const was = adhanPlaying;
  adhanPlaying = null;
  adhanRowEl = null;
  if (adhanPrev) { try { if (!adhanPrev.paused) adhanPrev.pause(); } catch (e) { /* ignore */ } }
  if (was) paintAdhanRows();
}

function renderPlace(msg) {
  const tb = document.getElementById('tabbar');
  if (tb) { tb.hidden = true; tb.innerHTML = ''; }
  requestAnimationFrame(measureBottomPad);
  view = 'place';
  const cfg = prayerCfg();
  const rows = PRAYER_CITIES.map(c =>
    '<button class="arow' + (!cfg.auto && Math.abs(cfg.lat - c[1]) < 0.001 && Math.abs(cfg.lon - c[2]) < 0.001 ? ' on' : '') + '" data-i="' + c[0] + '" type="button">' +
    '<span class="acheck">' + (!cfg.auto && Math.abs(cfg.lat - c[1]) < 0.001 ? '✓' : '') + '</span>' +
    '<span class="abody"><span class="aname">' + cityName(c[0]) + '</span></span></button>').join('');
  app.innerHTML =
    '<div class="topbar"><button class="back" id="back" aria-label="رجوع">→</button>' +
    '<div><h2 class="page-title">الموقع</h2><p class="page-sub">المواقيت بتتحسب على مكانك</p></div></div>' +
    '<button class="playset' + (cfg.auto ? ' on' : '') + '" id="useGeo" type="button"><span class="ps-ico">◎</span><span>استخدم موقعي الحالي</span></button>' +
    (msg ? '<p class="pmsg">' + msg + '</p>' : '') +
    '<div class="list">' + rows + '</div>' +
    '<p class="foot">لو رفضت إذن الموقع، اختار مدينتك من القائمة — الحساب نفسه في الحالتين.</p>';
  document.getElementById('back').addEventListener('click', () => { location.hash = '#/prayer'; });
  document.getElementById('useGeo').addEventListener('click', () => {
    if (!navigator.geolocation) { renderPlace('المتصفح ده مش بيدعم تحديد الموقع — اختار مدينة.'); return; }
    renderPlace('بندوّر على موقعك…');
    navigator.geolocation.getCurrentPosition(p => {
      const c = prayerCfg();
      c.lat = p.coords.latitude; c.lon = p.coords.longitude; c.place = 'موقعي'; c.auto = true;
      savePrayerCfg(c);
      location.hash = '#/prayer';
    }, () => { renderPlace('معرفناش نجيب موقعك — اختار مدينتك من القائمة.'); }, { timeout: 12000, maximumAge: 600000 });
  });
  app.querySelectorAll('.arow').forEach(b => b.addEventListener('click', () => {
    const c = PRAYER_CITIES.find(x => x[0] === b.dataset.i);
    if (!c) return;
    const cfg2 = prayerCfg();
    cfg2.lat = c[1]; cfg2.lon = c[2]; cfg2.place = c[0]; cfg2.auto = false;
    savePrayerCfg(cfg2);
    location.hash = '#/prayer';
  }));
}

/* ---------------- القبلة ----------------
   الاتجاه من نفس مكان المواقيت اللي شاشة الصلاة بتستخدمه، فمفيش إذن موقع جديد
   ولا إعداد تاني. الحساب كله على الجهاز: زاوية الكعبة من الشمال الحقيقي،
   والمسافة بالكيلومتر. المؤشر بيتحرك ببوصلة التليفون، ولو التليفون مفيهوش
   بوصلة بنقول كده بصراحة ونعرض الزاوية كرقم بدل مؤشر بيدّعي إنه شغال. */
const KAABA = { lat: 21.422487, lon: 39.826206 };
const EARTH_KM = 6371.0088;
function rad(d) { return d * Math.PI / 180; }
/* زاوية الدائرة العظمى من الشمال الحقيقي */
function qiblaBearing(lat, lon) {
  const p1 = rad(lat), p2 = rad(KAABA.lat), dl = rad(KAABA.lon - lon);
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}
function qiblaDistance(lat, lon) {
  const p1 = rad(lat), p2 = rad(KAABA.lat), dp = p2 - p1, dl = rad(KAABA.lon - lon);
  const a = Math.sin(dp / 2) * Math.sin(dp / 2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
  return 2 * EARTH_KM * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
function compassBridge() {
  const c = window.MasrCompass;
  return c && typeof c.snapshot === 'function' ? c : null;
}
/* مكان علامة الكعبة على إطار البوصلة لزاوية معيّنة (٠ = فوق) */
function qbMarkXY(deg) {
  const r = 76, a = deg * Math.PI / 180;
  return [100 + r * Math.sin(a), 100 - r * Math.cos(a)];
}
function qbGroup(n) {
  const s = String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '٬');
  return toAr(s);
}
let qbTick = null;
function stopCompass() {
  if (qbTick) { clearInterval(qbTick); qbTick = null; }
  const api = compassBridge();
  if (api && typeof api.stop === 'function') { try { api.stop(); } catch (e) { /* ignore */ } }
}
function renderQibla() {
  view = 'qibla';
  tab = 'qibla';
  currentRid = null;
  storeRid = null;
  stopCompass();
  const cfg = prayerCfg();
  const bearing = qiblaBearing(cfg.lat, cfg.lon);
  const km = qiblaDistance(cfg.lat, cfg.lon);
  const api = compassBridge();
  let live = false;
  if (api && typeof api.available === 'function') {
    try { live = !!api.available(); } catch (e) { live = false; }
  }
  let ticks = '';
  for (let i = 0; i < 72; i++) {
    const big = i % 6 === 0;
    const rIn = big ? 77 : 83;
    ticks += '<line x1="100" y1="' + (100 - 88) + '" x2="100" y2="' + (100 - rIn) +
      '" transform="rotate(' + (i * 5) + ' 100 100)" class="qbtick' + (big ? ' big' : '') + '"/>';
  }
  const dial =
    '<svg class="qbdial" id="qbDial" viewBox="0 0 200 200" role="img" aria-label="بوصلة القبلة">' +
    '<circle cx="100" cy="100" r="92" class="qbring"/>' +
    ticks +
    '<text x="100" y="46" class="qbcard">ش</text>' +
    '<text x="158" y="105" class="qbcard">ق</text>' +
    '<text x="100" y="168" class="qbcard">ج</text>' +
    '<text x="42" y="105" class="qbcard">غ</text>' +
    '<g id="qbMark" class="qbmark' + (live ? ' qbhide' : '') + '" transform="rotate(' + bearing.toFixed(1) + ' 100 100)">' +
    '<line x1="100" y1="18" x2="100" y2="100" class="qbmline"/>' +
    '<polygon points="100,14 107,30 93,30" class="qbmhead"/></g>' +
    '<g id="qbNeedle" class="qbneedle' + (live ? '' : ' qbhide') + '" transform="rotate(' + bearing.toFixed(1) + ' 100 100)">' +
    '<polygon points="100,20 107,100 100,118 93,100" class="qbarrow"/>' +
    '<polygon points="100,180 95,150 105,150" class="qbtail"/></g>' +
    '<g id="qbKaaba" class="qbkm" transform="translate(' + qbMarkXY(bearing).map(n => n.toFixed(1)).join(',') + ')">' +
    '<circle cx="0" cy="0" r="16" class="qbkg"/>' +
    '<rect x="-9" y="-9.5" width="18" height="19" rx="2" class="qbkbody"/>' +
    '<rect x="-9" y="-3.5" width="18" height="3.5" class="qbkband"/></g>' +
    '<rect x="91" y="87" width="18" height="21" rx="2" class="qbkaaba"/>' +
    '<rect x="91" y="93" width="18" height="3.5" class="qbkaababand"/>' +
    '</svg>';
  app.innerHTML =
    '<div class="topbar">' + backBtn() +
    '<div><h2 class="page-title">القبلة</h2>' +
    '<p class="page-sub">' + cfg.place + ' · ' + (cfg.auto ? 'موقعك الحالي' : 'مدينتك') + '</p></div>' + headerActsHtml() + '</div>' +
    '<div class="qbwrap">' + dial +
    '<div class="qbread"><b id="qbDeg" dir="ltr">' + ((window.I18N_LANG && window.I18N_LANG !== 'ar') ? String(Math.round(bearing)) : toAr(Math.round(bearing))) + '°</b>' +
    '<span>اتجاه الكعبة من الشمال</span></div>' +
    '<div class="qbdist">المسافة للكعبة <b>' + qbGroup(km) + '</b> كم</div>' +
    '<p class="qbhint" id="qbHint">' +
    (live ? 'قرّب التليفون من جسم بعيد عن الحديد، وحرّكه شوية لو المؤشر مش ثابت.'
      : (api ? 'التليفون ده مفيهوش بوصلة، فالخط الدهبي فوق هو زاوية الكعبة من الشمال. اقيسها ببوصلة عادية أو من الشمس.'
        : 'البوصلة بتلف جوه التطبيق بس، وهنا بنعرض زاوية الكعبة من الشمال كرقم.')) +
    '</p>' +
    '<a class="prow link qbplace" href="#/place"><span class="pname">الموقع</span>' +
    '<span class="ptime small">' + (cfg.auto ? 'موقعي الحالي' : cfg.place) + '</span><span class="chev">‹</span></a>' +
    '</div>' +
    '<p class="foot">الزاوية محسوبة للكعبة (٢١٫٤٢٢٥° شمال، ٣٩٫٨٢٦٢° شرق) من إحداثيات مكانك.<br>' +
    'البوصلة المغناطيسية بتتصحّح للشمال الحقيقي حسب مكانك.<span id="qbDecl"></span></p>';
  paintTabbar();

  if (!live) return;
  const needle = document.getElementById('qbNeedle');
  const hint = document.getElementById('qbHint');
  if (api && typeof api.location === 'function') {
    try { api.location(cfg.lat, cfg.lon); } catch (e) { /* ignore */ }
  }
  if (typeof api.start === 'function') { try { api.start(); } catch (e) { /* ignore */ } }
  const kmark = document.getElementById('qbKaaba');
  const wrapEl = app.querySelector('.qbwrap');
  const declEl = document.getElementById('qbDecl');
  const QB_STALE = 'البوصلة واقفة. لف التليفون شوية، ولو ما اتحركتش جرّب تعايرها بحركة ٨ أو افتح تطبيق الخرائط مرة.';
  const QB_OK = 'المؤشر بيشاور على الكعبة. حرّك التليفون لحد ما الكعبة تنوّر.';
  const QB_BAD = 'البوصلة مش مظبوطة دلوقتي — حرّك التليفون على شكل ٨ كام مرة، وخليه بعيد عن أي حديد أو مغناطيس.';
  let prevRel = null;
  let aligned = false;
  let lastAt = 0, haveHeading = false, stale = false, declNoted = false;
  function paintStale(on) {
    if (on === stale) return;
    stale = on;
    if (wrapEl) wrapEl.classList.toggle('stale', on);
    if (on && aligned) { aligned = false; if (kmark) kmark.classList.remove('aligned'); }
    if (hint) hint.textContent = on ? QB_STALE : QB_OK;
  }
  qbTick = setInterval(() => {
    let s = null;
    try { s = JSON.parse(api.snapshot()); } catch (e) { s = null; }
    const now = Date.now();
    if (s && s.heading != null) { lastAt = now; haveHeading = true; }
    /* مفيش قراءة، أو آخر قراءة أقدم من ٣ ثواني: البوصلة واقفة، ومانقولش إنها حية */
    if (!haveHeading || now - lastAt > 3000) { paintStale(true); return; }
    paintStale(false);
    if (s.declination == null && !declNoted) {
      declNoted = true;
      if (declEl) declEl.textContent = ' الاتجاه هنا على الشمال المغناطيسي مش الحقيقي، لأن البوصلة مش بتبعته.';
    }
    const trueHeading = s.heading + (s.declination || 0);
    let rel = bearing - trueHeading;
    if (prevRel != null) {
      while (rel - prevRel > 180) rel -= 360;
      while (rel - prevRel < -180) rel += 360;
    }
    prevRel = rel;
    if (needle) needle.setAttribute('transform', 'rotate(' + rel.toFixed(1) + ' 100 100)');
    if (kmark) kmark.setAttribute('transform', 'translate(' + qbMarkXY(rel).map(n => n.toFixed(1)).join(',') + ')');
    /* الكعبة على الإطار بتنوّر لما تبقى في اتجاهها (٥ درجات) */
    const near = Math.abs(rel) <= 5;
    if (near !== aligned) {
      aligned = near;
      if (kmark) kmark.classList.toggle('aligned', aligned);
      if (aligned && navigator.vibrate) { try { navigator.vibrate(45); } catch (e) { /* ignore */ } }
    }
    const st = s.accuracy <= 1 ? 'bad' : 'ok';
    const txt = aligned ? 'انت في اتجاه القبلة' : st === 'bad' ? QB_BAD : QB_OK;
    if (hint && hint.textContent !== txt) hint.textContent = txt;
  }, 33);
}
window.MasrQibla = {
  bearing: function () { const c = prayerCfg(); return qiblaBearing(c.lat, c.lon); },
  distance: function () { const c = prayerCfg(); return qiblaDistance(c.lat, c.lon); },
  coords: prayerCfg
};

/* ---------------- التفسير الميسر ----------------
   نص التفسير الميسر لمجمع الملك فهد لطباعة المصحف الشريف، كما هو بلا أي تعديل،
   ملف لكل سورة يُحمَّل عند الحاجة فقط. نص المصحف نفسه لا يُمس. */
const TAFSIR_KEY = 'quran-tafsir';
const TAFSIR_SRC = 'التفسير الميسر — مجمع الملك فهد لطباعة المصحف الشريف · جميع الحقوق محفوظة له';
const TAFSIR_MODES = [['off', 'مخفي'], ['tap', 'عند الطلب'], ['always', 'دائمًا']];
function tafsirMode() {
  try { const v = localStorage.getItem(TAFSIR_KEY); if (TAFSIR_MODES.some(m => m[0] === v)) return v; } catch (e) { /* ignore */ }
  return 'tap';
}
function setTafsirMode(m) { try { localStorage.setItem(TAFSIR_KEY, m); } catch (e) { /* ignore */ } }
const TF_LOADING = {};
function loadTafsir(sn) {
  window.QTAFSIR = window.QTAFSIR || {};
  if (window.QTAFSIR[sn]) return Promise.resolve(window.QTAFSIR[sn]);
  if (TF_LOADING[sn]) return TF_LOADING[sn];
  TF_LOADING[sn] = loadScript('./tafsir/' + String(sn).padStart(3, '0') + '.js?v=62')
    .then(() => window.QTAFSIR[sn] || null)
    .catch(() => { TF_LOADING[sn] = null; return null; });
  return TF_LOADING[sn];
}
function tafsirText(sn, a) {
  const arr = window.QTAFSIR && window.QTAFSIR[sn];
  return arr ? (arr[a - 1] || '') : '';
}
function fillTafsir(el) {
  const sn = +el.dataset.s, a = +el.dataset.a;
  const t = tafsirText(sn, a);
  el.innerHTML = t ? t + '<span class="tfsrc">' + TAFSIR_SRC + '</span>'
    : '<span class="tfsrc">التفسير مش موجود في النسخة دي</span>';
  el.classList.add('filled');
}

/* ---------------- ترجمة معاني القرآن — QuranEnc ----------------
   النصوص من موسوعة القرآن الكريم quranenc.com، بتتجاب من واجهتهم المفتوحة وقت
   الحاجة وبتتحفظ على الجهاز، وبتتعرض زي ما هي بالحرف: مفيش تعديل ولا إضافة ولا
   حذف. شروطهم السبعة محفوظة: النص كما هو، والناشر والمصدر مذكورين (QuranEnc.com)،
   ورقم إصدار الترجمة معروض، وبنستخدم أحدث نسخة من المصدر لأن الجلب مباشر من
   الواجهة، ومفيش أي إعلانات في التطبيق. النص العثماني هو الأساس وما بيتغيّرش.
   الروسية والماليزية: مفيش لهم ترجمة عند QuranEnc، فمش بيظهروا في القايمة. */
const QTR_PREF = 'quran-translation';
const QTR_API = 'https://quranenc.com/api/v1';
/* [كود اللغة, اسمها بلغتها, مفتاح الترجمة عند QuranEnc, اسم المترجم, عنوانها المنشور] */
const QTR_LANGS = [
  ['en', 'English', 'english_rwwad', 'Rowwad Translation Center', 'English Translation - Rowwad Translation Center'],
  ['fr', 'Français', 'french_rashid', 'Rachid Maach', 'French Translation - Rachid Maach'],
  ['de', 'Deutsch', 'german_rwwad', 'Rowwad Translation Center', 'German Translation - Rowwad Translation Center'],
  ['es', 'Español', 'spanish_garcia', 'Isa Garcia', 'Spanish Translation - Isa Garcia'],
  ['tr', 'Türkçe', 'turkish_rwwad', 'Rowwad Translation Center', 'Turkish Translation - Rowwad Translation Center'],
  ['ur', 'اردو', 'urdu_junagarhi', 'Muhammad Junagarhi', 'Urdu Translation - Muhammad Junagarhi'],
  ['id', 'Bahasa Indonesia', 'indonesian_sabiq', 'Sabiq Company', 'Indonesian Translation - Sabiq Company'],
  ['hi', 'हिन्दी', 'hindi_omari', 'Azizul Haq Al-Omari', 'Hindi Translation - Azizul Haq Al-Omari'],
  ['bn', 'বাংলা', 'bengali_rwwad', 'Rowwad Translation Center', 'Bengali Translation - Rowwad Translation Center'],
  ['fa', 'فارسی', 'persian_ih', 'Rowwad Translation Center', 'Persian Translation - Rowwad Translation Center'],
  ['zh', '中文', 'chinese_suliman', 'Muhammad Suleiman', 'Chinese Translation - Muhammad Suleiman'],
];
function qt(s) { return (window.MOSHAF_LANG && window.MOSHAF_LANG.t) ? window.MOSHAF_LANG.t(s) : s; }
function qesc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function qtrPref() { try { return localStorage.getItem(QTR_PREF) || ''; } catch (e) { return ''; } }
function setQtrPref(k) { try { if (k) localStorage.setItem(QTR_PREF, k); else localStorage.removeItem(QTR_PREF); } catch (e) { /* ignore */ } }
function qtrLangOf(key) { for (let i = 0; i < QTR_LANGS.length; i++) if (QTR_LANGS[i][2] === key) return QTR_LANGS[i]; return null; }
const QTR_META = {};      // key -> {title, version, dir, iso}
const QTR_SURA = {};      // key + ':' + sn -> {version, ayat: {aya: {t, f}}}
const QTR_BUSY = {};

/* معلومات الترجمة (اسمها وإصدارها) — تتخزن أسبوع وتتجاب تاني بعد كده */
function qtrMeta(key) {
  if (QTR_META[key]) return Promise.resolve(QTR_META[key]);
  const lang = qtrLangOf(key);
  const iso = lang ? lang[0] : 'en';
  const ck = 'meta:' + key;
  return trGet(ck).catch(() => null).then(row => {
    const now = Date.now();
    const old = row && row.value;
    if (old && now - (old.ts || 0) < 7 * 864e5) return old;
    return fetch(QTR_API + '/translations/list/' + iso, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(j => {
        const list = (j && j.translations) || [];
        let t = null;
        for (let i = 0; i < list.length; i++) if (list[i].key === key) t = list[i];
        if (!t) return old || null;
        const meta = { title: t.title, version: t.version || '', dir: t.direction || 'ltr', iso: iso, ts: now };
        trPut(ck, meta).catch(() => { /* ignore */ });
        return meta;
      })
      .catch(() => old || null);
  }).then(m => { if (m) QTR_META[key] = m; return m; });
}

/* سورة كاملة بلغة واحدة: من الجهاز لو موجودة وبنفس الإصدار، وإلا من الواجهة */
function qtrSura(key, sn, version) {
  const k = key + ':' + sn;
  if (QTR_SURA[k] && (!version || !QTR_SURA[k].version || QTR_SURA[k].version === version)) {
    return Promise.resolve(QTR_SURA[k]);
  }
  if (QTR_BUSY[k]) return QTR_BUSY[k];
  const ck = 'sura:' + k;
  QTR_BUSY[k] = trGet(ck).catch(() => null).then(row => {
    const old = row && row.value;
    if (old && old.ayat && (!version || !old.version || old.version === version)) return old;
    return fetch(QTR_API + '/translation/sura/' + key + '/' + sn, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(j => {
        const arr = (j && j.result) || [];
        const ayat = {};
        for (let i = 0; i < arr.length; i++) {
          const x = arr[i] || {};
          const n = +x.aya;
          if (n) ayat[n] = { t: x.translation || '', f: x.footnotes || '' };
        }
        if (!arr.length) return old || null;
        const data = { version: version || '', ayat: ayat, ts: Date.now() };
        trPut(ck, data).catch(() => { /* ignore */ });
        return data;
      })
      .catch(() => old || null);
  }).then(d => { QTR_BUSY[k] = null; if (d) QTR_SURA[k] = d; return d; });
  return QTR_BUSY[k];
}

/* شريط الترجمة فوق الصفحة: زر بيفتح قايمة اللغات */
function trBar() {
  const k = qtrPref();
  const cur = k ? qtrLangOf(k) : null;
  return '<div class="tfbar trbar"><button class="tfchip' + (k ? ' on' : '') + '" id="trBtn" type="button">' +
    qesc(cur ? cur[1] : qt('بدون ترجمة')) + '</button>' +
    '<span class="tfbar-l">' + qesc(qt('الترجمة')) + '</span></div>';
}

function openTrSheet() {
  const had = document.getElementById('trWrap');
  if (had) had.parentNode.removeChild(had);
  const wrap = document.createElement('div');
  wrap.className = 'langwrap';
  wrap.id = 'trWrap';
  wrap.setAttribute('data-no-i18n', '1');
  const sheet = document.createElement('div');
  sheet.className = 'langsheet';
  const cur = qtrPref();
  let html = '<h3>' + qesc(qt('ترجمة معاني القرآن')) + '</h3>';
  html += '<button class="langrow" data-k="" type="button" aria-current="' + (cur ? 'false' : 'true') + '">' +
    '<span>' + qesc(qt('بدون ترجمة')) + '</span><span class="lcode">—</span></button>';
  QTR_LANGS.forEach(l => {
    html += '<button class="langrow" data-k="' + qesc(l[2]) + '" type="button" aria-current="' +
      (cur === l[2] ? 'true' : 'false') + '"><span>' + qesc(l[1]) + '</span>' +
      '<span class="lcode">' + qesc(l[3]) + '</span></button>';
  });
  html += '<p class="trnote">' + qesc(qt('الترجمات من موسوعة القرآن الكريم')) +
    ' · <a href="https://quranenc.com" target="_blank" rel="noopener">QuranEnc.com</a></p>';
  sheet.innerHTML = html;
  wrap.appendChild(sheet);
  wrap.addEventListener('click', e => { if (e.target === wrap && wrap.parentNode) wrap.parentNode.removeChild(wrap); });
  sheet.querySelectorAll('.langrow').forEach(b => b.addEventListener('click', () => {
    setQtrPref(b.dataset.k || '');
    if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
    route();
  }));
  document.body.appendChild(wrap);
}

/* بعد ما الصفحة تترسم: تجيب ترجمة سور الصفحة وتfill الخانات */
function loadTranslations(key, ranges) {
  const suras = [];
  ranges.forEach(rg => { if (suras.indexOf(rg[0]) < 0) suras.push(rg[0]); });
  let version = '';
  qtrMeta(key).then(meta => {
    version = (meta && meta.version) || '';
    return Promise.all(suras.map(sn => qtrSura(key, sn, version)));
  }).then(list => {
    if (qtrPref() !== key) return;
    let any = false;
    document.querySelectorAll('#qtext .qtr').forEach(el => {
      const sn = +el.dataset.s, a = +el.dataset.a;
      const d = QTR_SURA[key + ':' + sn];
      const v = d && d.ayat ? d.ayat[a] : null;
      if (!v || !v.t) return;
      any = true;
      const m = QTR_META[key] || {};
      el.setAttribute('dir', m.dir === 'rtl' ? 'rtl' : 'ltr');
      if (m.iso) el.setAttribute('lang', m.iso);
      el.innerHTML = qesc(v.t) +
        (v.f ? '<details class="trf"><summary>' + qesc(qt('الحواشي')) + '</summary><div>' + qesc(v.f) + '</div></details>' : '');
    });
    if (!any) {
      const note = document.getElementById('trNote');
      if (note) { note.textContent = qt('الترجمة مش محمّلة — محتاجة نت مرة واحدة'); note.hidden = false; }
    }
    paintTrCredit(key, version);
  }).catch(() => {
    const note = document.getElementById('trNote');
    if (note) { note.textContent = qt('الترجمة مش محمّلة — محتاجة نت مرة واحدة'); note.hidden = false; }
  });
}

/* سطر المصدر: الناشر + اسم الترجمة + رقم الإصدار، زي ما شروطهم بتطلب */
function paintTrCredit(key, version) {
  const box = document.getElementById('trSrc');
  if (!box) return;
  const lang = qtrLangOf(key);
  if (!lang) { box.hidden = true; return; }
  box.hidden = false;
  const m = QTR_META[key] || {};
  const title = m.title || lang[4];
  const ver = version || m.version || '';
  box.innerHTML = qesc(qt('ترجمة المعاني:')) + ' ' + qesc(title) +
    (ver ? ' · ' + qesc(qt('إصدار')) + ' ' + qesc(ver) : '') +
    ' · <a href="https://quranenc.com" target="_blank" rel="noopener">QuranEnc.com</a>';
}

/* ---------------- reading (مصحف مكتوب) ---------------- */
const MARKS = /[\u064B-\u0652\u0670\u0640\u06D6-\u06ED\u08F0-\u08FF]/;
/* splits the basmala off ayah 1 using the source's own characters:
   counts 19 base letters (بسم الله الرحمن الرحيم) past any marks */
function splitBasmala(txt) {
  let count = 0, i = 0;
  for (; i < txt.length && count < 19; i++) {
    const ch = txt.charAt(i);
    if (MARKS.test(ch) || ch === ' ') continue;
    count++;
  }
  if (count < 19) return null;
  while (i < txt.length && (MARKS.test(txt.charAt(i)) || txt.charAt(i) === ' ')) i++;
  return { basmala: txt.slice(0, i).trim(), rest: txt.slice(i) };
}

let textPromise = null;
function loadScript(src) {
  return new Promise((res, rej) => {
    const sc = document.createElement('script');
    sc.src = src;
    sc.onload = () => res();
    sc.onerror = () => rej(new Error(src));
    document.head.appendChild(sc);
  });
}
function loadText() {
  if (window.QTEXT && window.QPAGES) return Promise.resolve();
  if (!textPromise) {
    textPromise = Promise.all([
      window.QTEXT ? null : loadScript('./text.js?v=62'),
      window.QPAGES ? null : loadScript('./pages.js?v=62')
    ]).then(() => true);
  }
  return textPromise;
}

function readPos() {
  try { return JSON.parse(localStorage.getItem('quran-read') || 'null'); } catch (e) { return null; }
}
function saveReadPos(page, ayah) {
  try { localStorage.setItem('quran-read', JSON.stringify({ page: page, ayah: ayah || 1 })); } catch (e) { /* ignore */ }
}
function fontSize() {
  const v = parseInt(localStorage.getItem('quran-fs') || '24', 10);
  return (v >= 18 && v <= 40) ? v : 24;
}
function setFontSize(v) {
  try { localStorage.setItem('quran-fs', String(v)); } catch (e) { /* ignore */ }
}
function pageOfSurah(sn) {
  const P = window.QPAGES;
  if (!P) return 1;
  for (let p = 0; p < P.length; p++) {
    const r = P[p];
    for (let i = 0; i < r.length; i++) if (r[i][0] === sn && r[i][1] === 1) return p + 1;
  }
  return 1;
}

function renderReadList() {
  view = 'readlist';
  tab = 'read';
  currentRid = null;
  storeRid = null;
  const pos = readPos();
  const cont = pos && pos.page
    ? '<a class="cont" href="#/p/' + pos.page + '"><span>كمّل القراءة من <b>صفحة ' + toAr(pos.page) + '</b>' +
      (pos.ayah ? ' · آية ' + toAr(pos.ayah) : '') + '</span><span class="chev">‹</span></a>'
    : '';
  const rows = D.surahs.map(s =>
    '<a class="srow" data-sn="' + s.n + '" data-ar="' + s.name.replace('سُورَةُ ', '') + '" data-en="' + (s.en || '') + '" href="#/s/' + s.n + '"><span class="snum">' + toAr(s.n) + '</span>' +
    '<span class="sbody"><span class="sname">' + s.name.replace('سُورَةُ ', '') + '</span>' +
    '<span class="smeta">' + s.type + ' · ' + ayahWord(s.ayahs) + '</span></span>' +
    '<span class="chev">‹</span></a>').join('');
  app.innerHTML =
    '<header class="brand">' + backBtn() + '<div><h1 class="brand-title">مصحف <span>مصر</span></h1>' +
    '<p class="brand-sub">قراءة المصحف · ١١٤ سورة · ٦٢٣٦ آية · ٦٠٤ صفحات</p></div>' + headerActsHtml() + '</header>' +
    '<div class="orn"></div>' +
    '<div class="search"><input id="suraQ" type="search" placeholder="دور على سورة" autocomplete="off" aria-label="بحث عن سورة"></div>' +
    cont +
    '<button class="aybar mz" id="mzBarList" type="button">' +
    '<span class="aybar-i">↻</span><span class="aybar-t">وضع الحفظ — كرّر وسمّع</span><span class="chev">‹</span></button>' +
    '<div class="list" id="suraList">' + rows + '</div>' +
    '<p class="foot">النص العثماني من <a href="https://tanzil.net/" target="_blank" rel="noopener">Tanzil Project</a> · رخصة CC BY 3.0 · تقسيم الصفحات من <a href="https://alquran.cloud" target="_blank" rel="noopener">alquran.cloud</a><br>' +
    'التفسير الميسر من مجمع الملك فهد لطباعة المصحف الشريف — جميع الحقوق محفوظة لمجمع الملك فهد لطباعة المصحف الشريف</p>';
  const mbl = document.getElementById('mzBarList');
  if (mbl) mbl.addEventListener('click', () => {
    const go = () => {
      const ps = readPos();
      const pg = ps && ps.page ? Math.min(604, Math.max(1, ps.page)) : 1;
      const rg = (window.QPAGES && QPAGES[pg - 1] && QPAGES[pg - 1][0]) ? QPAGES[pg - 1][0] : [1, 1, 7];
      mzOpen(rg[0], (ps && ps.ayah) ? ps.ayah : rg[1]);
    };
    if (window.QPAGES) go(); else loadText().then(go).catch(go);
  });
  /* البحث بيطابق الاسم العربي والاسم بالحروف اللاتينية، عشان اللي بيقرا بالإنجليزي يلاقي الكهف */
  const sq = document.getElementById('suraQ');
  if (sq) sq.addEventListener('input', () => {
    const q = sq.value.trim().toLowerCase();
    document.querySelectorAll('#suraList .srow').forEach(a => {
      const ar = a.getAttribute('data-ar') || '';
      const en = (a.getAttribute('data-en') || '').toLowerCase();
      a.style.display = (!q || ar.indexOf(sq.value.trim()) >= 0 || en.indexOf(q) >= 0) ? '' : 'none';
    });
    const shown = document.querySelectorAll('#suraList .srow:not([style*="none"])').length;
    let em = document.getElementById('suraEmpty');
    if (!shown && !em) {
      em = document.createElement('div'); em.className = 'empty'; em.id = 'suraEmpty';
      em.textContent = 'مفيش سورة بالاسم ده';
      document.getElementById('suraList').appendChild(em);
      if (window.MOSHAF_LANG && window.MOSHAF_LANG.pass) window.MOSHAF_LANG.pass(em);
    } else if (shown && em) em.remove();
  });
  paintTabbar();
}

function currentSkin() {
  try { return localStorage.getItem('quran-skin') === 'light' ? 'light' : 'dark'; } catch (e) { return 'dark'; }
}
function applySkin(sk) {
  document.documentElement.setAttribute('data-skin', sk);
  try { localStorage.setItem('quran-skin', sk); } catch (e) { /* ignore */ }
}

let turnDir = 0;                       // 1 = next page, -1 = previous

function bindTafsir(ranges, mode) {
  const btns = document.querySelectorAll('#qtext .tfbtn');
  btns.forEach(b => b.addEventListener('click', () => {
    const el = document.getElementById('tf_' + b.dataset.s + '_' + b.dataset.a);
    if (!el) return;
    if (!el.classList.contains('filled')) {
      b.classList.add('busy');
      loadTafsir(+b.dataset.s).then(() => { b.classList.remove('busy'); fillTafsir(el); el.classList.add('open'); b.classList.add('on'); });
      return;
    }
    const open = el.classList.toggle('open');
    b.classList.toggle('on', open);
  }));
  if (mode === 'always') {
    const sns = [];
    ranges.forEach(rg => { if (sns.indexOf(rg[0]) < 0) sns.push(rg[0]); });
    Promise.all(sns.map(loadTafsir)).then(() => {
      document.querySelectorAll('#qtext .tfb').forEach(el => { if (!el.classList.contains('filled')) fillTafsir(el); el.classList.add('open'); });
      document.querySelectorAll('#qtext .tfbtn').forEach(b => b.classList.add('on'));
    });
  }
}
function tafsirBar(p) {
  const mode = tafsirMode();
  return '<div class="tfbar">' + TAFSIR_MODES.map(m =>
    '<button class="tfchip' + (mode === m[0] ? ' on' : '') + '" data-m="' + m[0] + '" type="button">' + m[1] + '</button>').join('') +
    '<span class="tfbar-l">التفسير</span></div>';
}
function renderPage(p) {
  const tb = document.getElementById('tabbar');
  if (tb) { tb.hidden = true; tb.innerHTML = ''; }
  requestAnimationFrame(measureBottomPad);
  p = Math.min(604, Math.max(1, parseInt(p, 10) || 1));
  view = 'page';
  const pos = readPos();
  const skin = currentSkin();
  app.innerHTML =
    '<div class="rtop"><button class="back" id="back" aria-label="رجوع">→</button>' +
    '<span class="rtitle"></span>' +
    '<span class="rbtns">' +
    '<button id="skinBtn" type="button" aria-label="تبديل الوضع">' + (skin === 'light' ? '☾' : '☀') + '</button>' +
    '<button id="fsMinus" type="button" aria-label="تصغير الخط">أ−</button>' +
    '<button id="fsPlus" type="button" aria-label="تكبير الخط">أ+</button>' +
    '</span></div>' +
    '<button class="aybar" id="ayBar" type="button">' +
    '<span class="aybar-i">🎧</span><span class="aybar-t" id="ayBarT">اسمع آية — دوس على أي آية</span>' +
    '<span class="chev">‹</span></button>' +
    '<div class="mzstick" id="mzStick">' +
    '<button class="aybar mz" id="mzBar" type="button">' +
    '<span class="aybar-i" id="mzBarI">↻</span><span class="aybar-t" id="mzBarT">وضع الحفظ — كرّر وسمّع</span>' +
    '</button>' +
    '<button class="mzgear" id="mzGear" type="button" aria-label="إعدادات وضع الحفظ">⋯</button>' +
    '</div>' +
    '<div class="reader"><div class="page" id="pageEl">' +
    '<div class="phead"><span id="headJuz">الجزء ١</span><span id="footSurah">—</span></div>' +
    '<div class="pbody" id="qtext" style="font-size:' + fontSize() + 'px">جارٍ تحضير الصفحة…</div>' +
    '<div class="pfoot"><span>صفحة ' + toAr(p) + '</span></div>' +
    '</div></div>' +
    '<div class="pnav"><button id="pPrev" type="button">الصفحة السابقة</button>' +
    '<button id="pNext" type="button">الصفحة التالية</button></div>' +
    tafsirBar(p) +
    trBar() +
    '<p class="tz" id="trNote" hidden></p>' +
    '<p class="tz">النص العثماني من <a href="https://tanzil.net/" target="_blank" rel="noopener">Tanzil Project</a> · رخصة CC BY 3.0' +
    (tafsirMode() === 'off' ? '' : '<br>' + TAFSIR_SRC) + '</p>' +
    '<p class="tz qtrsrc" id="trSrc" hidden></p>';

  document.getElementById('back').addEventListener('click', () => { location.hash = '#/read'; });
  document.getElementById('skinBtn').addEventListener('click', () => {
    const next = currentSkin() === 'light' ? 'dark' : 'light';
    applySkin(next);
    document.getElementById('skinBtn').textContent = next === 'light' ? '☾' : '☀';
  });
  const setFs = d => {
    const v = Math.min(40, Math.max(18, fontSize() + d));
    setFontSize(v);
    document.getElementById('qtext').style.fontSize = v + 'px';
  };
  document.getElementById('fsMinus').addEventListener('click', () => setFs(-2));
  document.getElementById('fsPlus').addEventListener('click', () => setFs(2));
  document.getElementById('pPrev').addEventListener('click', () => { if (p > 1) { turnDir = -1; location.hash = '#/p/' + (p - 1); } });
  document.getElementById('pNext').addEventListener('click', () => { if (p < 604) { turnDir = 1; location.hash = '#/p/' + (p + 1); } });
  app.querySelectorAll('.tfchip[data-m]').forEach(b => b.addEventListener('click', () => {
    setTafsirMode(b.dataset.m);
    renderPage(p);
  }));
  const trBtn = document.getElementById('trBtn');
  if (trBtn) trBtn.addEventListener('click', openTrSheet);

  loadText().then(() => {
    const T = window.QTEXT, P = window.QPAGES, J = window.QJUZ;
    const ranges = P[p - 1];
    const juzTxt = 'الجزء ' + toAr(J[p - 1]);
    document.getElementById('headJuz').textContent = juzTxt;
    const names = ranges.map(rg => SUR[rg[0]].name.replace('سُورَةُ ', ''));
    document.getElementById('footSurah').textContent = names.join(' · ');

    let html = '';
    const tfMode = tafsirMode();
    const trKey = qtrPref();
    ranges.forEach(rg => {
      const sn = rg[0], a1 = rg[1], a2 = rg[2];
      if (a1 === 1) {
        const s = SUR[sn];
        html += '<div class="shead"><span class="shead-name">سورة ' + s.name.replace('سُورَةُ ', '') + '</span>' +
          '<span class="shead-meta">' + s.type + ' · ' + ayahWord(s.ayahs) + '</span></div>';
        if (sn !== 9 && sn !== 1) {
          const sp = splitBasmala(T[sn - 1][0]);
          if (sp) html += '<div class="basmala">' + sp.basmala + '</div>';
        }
      }
      for (let a = a1; a <= a2; a++) {
        let body = T[sn - 1][a - 1];
        if (a === 1 && sn !== 9) {
          const sp = splitBasmala(body);
          if (sp && sp.rest) body = sp.rest;
        }
        html += '<span class="ayah" id="a' + sn + '_' + a + '">' + body +
          ' <span class="anum">' + toAr(a) + '</span></span>' +
          (trKey ? '<div class="qtr" data-s="' + sn + '" data-a="' + a + '"></div>' : '') +
          (tfMode === 'off' ? '' : '<span class="tfbtn" data-s="' + sn + '" data-a="' + a + '">تفسير</span>' +
            '<span class="tfb" id="tf_' + sn + '_' + a + '" data-s="' + sn + '" data-a="' + a + '"></span>') + ' ';
      }
    });
    document.getElementById('qtext').innerHTML = html;
    bindAyahListen(ranges);
    bindTafsir(ranges, tfMode);
    if (trKey) { paintTrCredit(trKey, ''); loadTranslations(trKey, ranges); }

    const pageEl = document.getElementById('pageEl');
    if (turnDir) {
      pageEl.classList.add(turnDir > 0 ? 'turn-next' : 'turn-prev');
      turnDir = 0;
    }
    if (pos && pos.page === p && pos.ayah > 1) {
      const el = document.querySelector('#qtext .ayah');
      if (el) el.scrollIntoView({ block: 'start' });
    }
    saveReadPos(p, ranges[0][1]);

    let t = 0;
    window.addEventListener('scroll', () => {
      if (t) return;
      t = setTimeout(() => {
        t = 0;
        const nodes = document.querySelectorAll('#qtext .ayah');
        let cur = null;
        for (let i = 0; i < nodes.length; i++) {
          if (nodes[i].getBoundingClientRect().top <= 140) cur = nodes[i]; else break;
        }
        if (cur && cur.id) {
          const parts = cur.id.slice(1).split('_');
          saveReadPos(p, parseInt(parts[1], 10) || 1);
          mzSetHere(parseInt(parts[0], 10), parseInt(parts[1], 10));
        }
      }, 400);
    });

    let sx = 0, sy = 0;
    const q = document.getElementById('qtext');
    q.addEventListener('touchstart', e => { const t0 = e.touches[0]; sx = t0.clientX; sy = t0.clientY; }, { passive: true });
    q.addEventListener('touchend', e => {
      const t1 = e.changedTouches[0];
      const dx = t1.clientX - sx, dy = t1.clientY - sy;
      if (Math.abs(dx) < 60 || Math.abs(dy) > 60) return;
      if (dx > 0 && p > 1) { turnDir = -1; location.hash = '#/p/' + (p - 1); }
      else if (dx < 0 && p < 604) { turnDir = 1; location.hash = '#/p/' + (p + 1); }
    }, { passive: true });
  }).catch(() => {
    document.getElementById('qtext').textContent = 'الصفحة مش محمّلة — افتح التطبيق والنت شغال مرة واحدة.';
  });
}

/* ---------------- التقويم الهجري (أم القرى) ---------------- */
const HIJRI_MONTHS = ['محرم', 'صفر', 'ربيع الأول', 'ربيع الآخر', 'جمادى الأولى', 'جمادى الآخرة', 'رجب', 'شعبان', 'رمضان', 'شوال', 'ذو القعدة', 'ذو الحجة'];
const HIJRI_DAYS = ['الأحد', 'الاتنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const HIJRI_WD = ['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];
let hijriFmt = null, hijriTried = false;
function hijriIntl() {
  if (hijriTried) return hijriFmt;
  hijriTried = true;
  try {
    hijriFmt = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC' });
    const p = hijriFmt.formatToParts(new Date(Date.UTC(2026, 0, 1))).reduce((o, x) => (o[x.type] = x.value, o), {});
    if (!p.year || !p.month || !p.day) hijriFmt = null;
  } catch (e) { hijriFmt = null; }
  return hijriFmt;
}
/* الحساب الاحتياطي: التقويم الحسابي (ما يسمّى التقويم المجرّد) لو الـWebView مفيهوش أم القرى */
function hijriCalc(date) {
  const y = date.getUTCFullYear(), m = date.getUTCMonth() + 1, d = date.getUTCDate();
  let jy = y, jm = m;
  if (jm < 3) { jy = y - 1; jm = m + 12; }
  const jd = Math.floor(365.25 * (jy + 4716)) + Math.floor(30.6001 * (jm + 1)) + d - 1524.5;
  const l0 = jd - 1948440 + 10632;
  const n = Math.floor((l0 - 1) / 10631);
  let l = l0 - 10631 * n + 354;
  const j = Math.floor((10985 - l) / 5316) * Math.floor((50 * l) / 17719) + Math.floor(l / 5670) * Math.floor((43 * l) / 15238);
  l = l - Math.floor((30 - j) / 15) * Math.floor((17719 * j) / 50) - Math.floor(j / 16) * Math.floor((15238 * j) / 43) + 29;
  const mm = Math.floor((24 * l) / 709);
  const dd = l - Math.floor((709 * mm) / 24);
  const yy = 30 * n + j - 30;
  return { y: yy, m: mm, d: dd };
}
/* الحساب كله بالتوقيت العالمي: لو خلطنا تاريخ محلي مع UTC الشهر يطلع ٢٨ أو ٣١ يوم في أي منطقة غير UTC */
function hijriFromUtc(utc) {
  const f = hijriIntl();
  if (f) {
    try {
      const o = f.formatToParts(utc).reduce((a, x) => (a[x.type] = x.value, a), {});
      const y = +o.year, m = +o.month, d = +o.day;
      if (y && m >= 1 && m <= 12 && d >= 1 && d <= 30) return { y: y, m: m, d: d };
    } catch (e) { /* ignore */ }
  }
  return hijriCalc(utc);
}
function hijriParts(date) {
  /* منتصف النهار بالتوقيت العالمي لليوم المحلي: عشان التاريخ ما يتزحلقش بعد نص الليل */
  return hijriFromUtc(new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), 12)));
}
function hijriLabel(date, withYear) {
  const h = hijriParts(date);
  return toAr(String(h.d)) + ' ' + HIJRI_MONTHS[h.m - 1] + (withYear ? ' ' + toAr(String(h.y)) + 'هـ' : '');
}
function hijriChipHtml() {
  return '<button class="hchip" id="hijriChip" type="button" aria-label="التقويم الهجري">' + hijriLabel(new Date(), true) + '</button>';
}
const ICON_BELL = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M18 15.5V11a6 6 0 1 0-12 0v4.5L4.5 18h15z"/><path d="M9.6 21a2.6 2.6 0 0 0 4.8 0"/></svg>';
/* الجرس مرسوم كشكل واحد بلون واحد (قناع CSS) بدل إطار دائري + أيقونة جواه: مفيش
   صندوق تاني يتطلى، فمافيش نسخة قديمة من الهيدر تفضل معلّقة على الشاشة. مساحة
   اللمس ٤٤ بكسل زي باقي الأزرار. */
/* جرس التنبيه: عنصر عادي جوه صف الهيدر جنب شيب التاريخ — مش طبقة عايمة ولا
   ما سك ولا مقاس أكبر من باقي الأزرار، فمافيش حاجة تطلع بره الصف أو تتقص.
   وبيفتح نفس شاشة «الصلاة على النبي» اللي ليها سطر في تاب الصلاة كمان. */
function bellHtml() {
  return '<button class="hbell" id="bellBtn" type="button" aria-label="تنبيه الصلاة على النبي">' +
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" ' +
    'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M18 15.5V11a6 6 0 1 0-12 0v4.5L4.5 18h15z"/><path d="M9.6 21a2.6 2.6 0 0 0 4.8 0"/></svg>' +
    '</button>';
}
function headerActsHtml() { return '<div class="hacts">' + hijriChipHtml() + bellHtml() + '</div>'; }
function dayStart(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
function daysBetween(a, b) { return Math.round((dayStart(b) - dayStart(a)) / 86400000); }
function hijriToGreg(hy, hm, hd) {
  const approx = Date.UTC(622, 6, 19, 12) + Math.round(((hy - 1) * 354.367 + (hm - 1) * 29.5306 + (hd - 1)) * 86400000);
  let t = new Date(approx);
  for (let i = 0; i < 120; i++) {
    const p = hijriFromUtc(t);
    const cmp = (p.y - hy) || (p.m - hm) || (p.d - hd);
    if (cmp === 0) return new Date(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate());
    t = new Date(t.getTime() + (cmp < 0 ? 86400000 : -86400000));
  }
  return new Date(approx);
}
function hijriMonthLen(hy, hm) {
  const a = hijriToGreg(hy, hm, 1);
  const b = hm === 12 ? hijriToGreg(hy + 1, 1, 1) : hijriToGreg(hy, hm + 1, 1);
  return Math.round((b - a) / 86400000);
}
/* المناسبات الجاية: أول رمضان، العيدين، عرفة، رأس السنة، المولد، عاشوراء */
const ISLAMIC_DATES = [
  ['رأس السنة الهجرية', 1, 1], ['عاشوراء', 1, 10], ['المولد النبوي', 3, 12],
  ['الإسراء والمعراج', 7, 27], ['ليلة النصف من شعبان', 8, 15], ['أول رمضان', 9, 1],
  ['ليلة القدر', 9, 27], ['عيد الفطر', 10, 1], ['يوم عرفة', 12, 9],
  ['عيد الأضحى', 12, 10], ['أيام التشريق', 12, 11]
];
function upcomingIslamic(limit) {
  const today = dayStart(new Date());
  const now = hijriParts(today);
  const out = [];
  ISLAMIC_DATES.forEach(d => {
    for (let k = 0; k < 3; k++) {
      const g = hijriToGreg(now.y + k, d[1], d[2]);
      if (daysBetween(today, g) >= 0) { out.push({ name: d[0], date: g, days: daysBetween(today, g) }); break; }
    }
  });
  out.sort((a, b) => a.date - b.date);
  return out.slice(0, limit || 7);
}
function gregShort(d) { return toAr(String(d.getDate())) + ' ' + ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'][d.getMonth()]; }
function gregFull(d) { return toAr(String(d.getDate())) + ' ' + ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'][d.getMonth()] + ' ' + toAr(String(d.getFullYear())); }
let calY = null, calM = null;   /* الهجري المعروض */
function renderCalendar() {
  view = 'calendar';
  currentRid = null;
  storeRid = null;
  const today = dayStart(new Date());
  const now = hijriParts(today);
  if (calY == null || calM == null) { calY = now.y; calM = now.m; }
  const first = hijriToGreg(calY, calM, 1);
  const len = hijriMonthLen(calY, calM);
  const nextFirst = calM === 12 ? hijriToGreg(calY + 1, 1, 1) : hijriToGreg(calY, calM + 1, 1);
  const last = new Date(nextFirst.getTime() - 86400000);
  const offset = first.getDay();          /* الأحد = ٠ */
  let cells = '';
  for (let i = 0; i < offset; i++) cells += '<div class="hcell pad"></div>';
  for (let d = 1; d <= len; d++) {
    const g = new Date(first.getFullYear(), first.getMonth(), first.getDate() + d - 1);
    const isToday = g.getTime() === today.getTime();
    cells += '<div class="hcell' + (isToday ? ' today' : '') + '">' +
      '<span class="hday">' + toAr(String(d)) + '</span>' +
      '<span class="hgday">' + toAr(String(g.getDate())) + '/' + toAr(String(g.getMonth() + 1)) + '</span>' +
      (isToday ? '<span class="htoday">النهارده</span>' : '') + '</div>';
  }
  const list = upcomingIslamic(11).map(u => {
    const hp = hijriParts(u.date);
    const inMonth = hp.y === calY && hp.m === calM;
    return '<div class="hrow' + (inMonth ? ' now' : '') + '"><span class="hname">' + u.name +
      (inMonth ? '<span class="hnow">الشهر ده</span>' : '') + '</span>' +
      '<span class="hdate">' + gregFull(u.date) + '</span>' +
      '<span class="haway">' + (u.days === 0 ? 'النهارده' : 'بعد ' + toAr(String(u.days)) + ' يوم') + '</span></div>';
  }).join('');
  app.innerHTML =
    '<div class="topbar"><button class="back" id="back" aria-label="رجوع">→</button>' +
    '<div><h2 class="page-title">التقويم الهجري</h2>' +
    '<p class="page-sub">' + HIJRI_MONTHS[calM - 1] + ' ' + toAr(String(calY)) + 'هـ · ' +
    ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'][first.getMonth()] + ' ' + toAr(String(first.getFullYear())) + 'م</p></div></div>' +
    '<div class="calbar">' +
    '<button class="calnav" id="calPrev" type="button" aria-label="الشهر اللي فات">‹</button>' +
    '<div class="calboth"><b>' + HIJRI_MONTHS[calM - 1] + ' ' + toAr(String(calY)) + 'هـ</b>' +
    '<span>' + gregShort(first) + ' — ' + gregShort(last) + ' ' + toAr(String(last.getFullYear())) + 'م</span></div>' +
    '<button class="calnav" id="calNext" type="button" aria-label="الشهر اللي جاي">›</button></div>' +
    '<div class="hwd">' + HIJRI_WD.map(w => '<span>' + w + '</span>').join('') + '</div>' +
    '<div class="hgrid">' + cells + '</div>' +
    '<div class="sect"><h3 class="sect-t">المناسبات الجاية</h3></div>' +
    '<div class="hlist">' + list + '</div>' +
    '<p class="foot">التواريخ على تقويم أم القرى، وممكن تفرق يوم عن الرؤية الشرعية في مصر أو غيرها.</p>';
  paintTabbar();
  document.getElementById('back').addEventListener('click', () => {
    if (history.length > 1) history.back(); else location.hash = '#/';
  });
  document.getElementById('calPrev').addEventListener('click', () => {
    calM -= 1; if (calM < 1) { calM = 12; calY -= 1; }
    renderCalendar();
  });
  document.getElementById('calNext').addEventListener('click', () => {
    calM += 1; if (calM > 12) { calM = 1; calY += 1; }
    renderCalendar();
  });
}
document.addEventListener('click', ev => {
  if (!ev.target || !ev.target.closest) return;
  if (ev.target.closest('#hijriChip')) location.hash = '#/calendar';
  else if (ev.target.closest('#bellBtn')) location.hash = '#/salawat';
  /* the arrow on a section screen goes back to the list; deeper screens keep
     their own history.back() handler */
  else if (ev.target.closest('#back') && SECTION_VIEWS.indexOf(view) >= 0) location.hash = '#/';
});

/* ---------------- تحديث التطبيق (جوه التطبيق بس) ----------------
   الصفحة مش بتنزّل حاجة بنفسها: الجسر الأصلي هو اللي بيسأل صفحة الإصدارات على
   GitHub، بينزّل الـAPK، ويسلّمه لمثبّت أندرويد بعد ما يتأكد إنه موقّع بنفس
   مفتاح التطبيق. على الموقع مفيش جسر، فالبانر وسطر التحديث مش بيظهروا خالص. */
const UPD = (window.MasrUpdate && typeof window.MasrUpdate.check === 'function') ? window.MasrUpdate : null;
const UPD_SEEN = 'quran-upd-seen';
let updSt = null, updTimer = null, updChecked = false, updPermShown = false;

function updVer(v) { return String(v || '').replace(/^v/i, ''); }
const UPD_PAGE = 'https://github.com/mustafasaber720-creator/quran-masr/releases/latest';
function updLink(st) {
  const s = st || updSt || {};
  if (s.url) return s.url;
  const v = updVer(s.latest);
  if (v && s.name) return 'https://github.com/mustafasaber720-creator/quran-masr/releases/download/v' + v + '/' + s.name;
  return UPD_PAGE;
}
/* بنفتح اللينك بره التطبيق في المتصفح: عن طريق الجسر لو موجود، وإلا تنقّل عادي */
function updOpen(url) {
  try { if (UPD && typeof UPD.openUrl === 'function') { UPD.openUrl(url); return true; } } catch (e) { /* ignore */ }
  try { location.href = url; return true; } catch (e) { return false; }
}
/* كل حالة بترجع من الجسر بتتحوّل لجملة عربي + الخطوة اللي بعدها. مفيش نص خام
   بيظهر للمستخدم: الرسالة الأصلية بتتحوّل لكود صغير تحت الشرح بس. */
function updErr(st) {
  const raw = String((st && st.err) || '');
  const parts = raw.split('|');
  const three = parts.length >= 3;
  const kind = three ? parts[0] : '';
  const step = three ? parts[1] : '';
  const det = three ? parts.slice(2).join('|') : raw;
  const arabic = !!(det && /[\u0600-\u06FF]/.test(det));
  if (arabic) return { txt: det, det: '', code: '' };
  let txt = 'التحديث مكمّلش. جرّب تاني، ولو فضلت المشكلة نزّله من المتصفح.';
  if (kind === 'net') {
    txt = step === 'download'
      ? 'الاتصال اتقطع وإحنا بننزّل. الجزء اللي نزل محفوظ، ودوس «حاول تاني» هيكمّل من مكانه مش من الأول.'
      : 'مش قادر أوصل لصفحة التحديث. اتأكد من النت وجرّب تاني، أو نزّله من المتصفح.';
  } else if (kind === 'http') {
    txt = step === 'download'
      ? 'سيرفر التنزيل رفض الطلب. جرّب تاني بعد شوية، ولو فضل نزّله من المتصفح.'
      : 'صفحة الإصدارات مردّتش دلوقتي. جرّب تاني، أو افتحها من المتصفح.';
  } else if (kind === 'size') {
    txt = 'الملف نزل ناقص. «حاول تاني» هيكمّل الباقي، ولو فضل ناقص نزّله من المتصفح.';
  } else if (kind === 'file') {
    txt = 'مش قادر أحفظ ملف التحديث على تليفونك. نزّله من المتصفح وثبّته من هناك.';
  } else if (kind === 'sign') {
    txt = 'الملف اللي نزل مش موقّع بنفس مفتاح التطبيق، فالتطبيق رفضه. نزّله من صفحة الإصدارات الرسمية.';
  } else if (kind === 'install') {
    txt = 'مثبّت أندرويد مافتحش من جوه التطبيق. تقدر تثبّت التحديث من المتصفح.';
  }
  const code = det ? (kind + ' · ' + updStepName(step) + ' · ' + det) : '';
  return { txt: txt, det: det, code: code };
}
function updStepName(step) {
  if (step === 'check') return 'فحص الإصدار';
  if (step === 'download') return 'تنزيل الملف';
  if (step === 'install') return 'فتح المثبّت';
  return 'التحديث';
}
function updErrCode(st) {
  const raw = String((st && st.err) || '');
  const parts = raw.split('|');
  if (parts.length < 3) return '';
  return parts[0] + ' · ' + updStepName(parts[1]) + ' · ' + parts.slice(2).join('|');
}
function updRead() {
  if (!UPD) return null;
  try { return JSON.parse(UPD.state() || '{}'); } catch (e) { return null; }
}
function updSeen() { try { return localStorage.getItem(UPD_SEEN) || ''; } catch (e) { return ''; } }
function updMarkSeen() {
  try { if (updSt && updSt.latest) localStorage.setItem(UPD_SEEN, updVer(updSt.latest)); } catch (e) { /* ignore */ }
}
function updStart() {
  if (!UPD || updChecked) return;
  updChecked = true;
  try { UPD.check(); } catch (e) { return; }
  updPoll();
}
function updRecheck() {
  if (!UPD) return;
  updChecked = true;
  updSt = null;
  updPermShown = false;
  try { UPD.check(); } catch (e) { return; }
  updPoll();
}
function updPoll() {
  if (updTimer) return;
  updTimer = setInterval(() => {
    const st = updRead();
    if (!st || !st.phase) return;
    updSt = st;
    if (st.phase === 'checking' || st.phase === 'downloading') { updFill(); return; }
    clearInterval(updTimer); updTimer = null;
    updFill();
  }, 500);
}
function updPct() {
  const s = updSt || {};
  if (!s.size) return 0;
  return Math.max(0, Math.min(100, Math.floor((s.done || 0) * 100 / s.size)));
}
function updNotesHtml(txt) {
  const lines = String(txt || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  if (!lines.length) return '';
  const out = lines.map(l => {
    const clean = l.replace(/\*\*/g, '').replace(/^[-*•]\s+/, '').replace(/^#+\s*/, '');
    if (/^[-*•]\s+/.test(l) || /^\*\s+/.test(l)) return '<div class="updli">• ' + qesc(clean) + '</div>';
    if (/^#+\s*/.test(l)) return '<div class="updh">' + qesc(clean) + '</div>';
    return '<div class="updp">' + qesc(clean) + '</div>';
  }).join('');
  return '<div class="updnotes">' + out + '</div>';
}
/* البانر: مرة واحدة لكل إصدار عند الفتح. «لاقًا» بيقفله لهذا الإصدار بس،
   وسطر التحديث في القايمة بيفضل ظاهر عشان يقدر يحدّث في أي وقت. */
function updBannerHtml() {
  if (!UPD || !updSt) return '';
  const p = updSt.phase;
  if (p !== 'ready' && p !== 'downloading' && p !== 'downloaded') return '';
  const v = updVer(updSt.latest);
  if (p === 'ready' && updSeen() === v) return '';
  let sub;
  if (p === 'ready') sub = fmtBytes(updSt.size) + ' · نزّله وثبّته من هنا، من غير ما تفتح المتصفح';
  else if (p === 'downloading') sub = 'بينزّل… ' + toAr(String(updPct())) + '٪';
  else sub = 'التحديث جاهز على تليفونك، فاضل التثبيت';
  return '<div class="updb" data-no-i18n>' +
    '<div class="updb-h"><span class="updb-t">إصدار جديد ' + toAr(v) + '</span>' +
    '<span class="updb-p">' + sub + '</span></div>' +
    '<div class="updb-a">' +
    '<button class="updb-go" id="updGo" type="button">' + (p === 'ready' ? 'تحديث الآن' : 'افتح شاشة التحديث') + '</button>' +
    (p === 'ready' ? '<button class="updb-later" id="updLater" type="button">لاحقًا</button>' : '') +
    '</div></div>';
}
function updCurrent() {
  try { return (UPD && UPD.current) ? UPD.current() : ''; } catch (e) { return ''; }
}
function updRowMeta() {
  let meta = 'الإصدار ' + toAr(updVer((updSt && updSt.current) || updCurrent()) || '—');
  if (updSt && updSt.phase === 'ready') meta = 'إصدار جديد ' + toAr(updVer(updSt.latest)) + ' متاح · دوس للتحديث';
  else if (updSt && updSt.phase === 'downloading') meta = 'بينزّل… ' + toAr(String(updPct())) + '٪';
  else if (updSt && updSt.phase === 'downloaded') meta = 'التحديث جاهز · دوس للتثبيت';
  return meta;
}
function updRowHtml() {
  return '<a class="srow" href="#/update"><span class="sicon">' + ROW_ICON.update + '</span>' +
    '<span class="sbody"><span class="sname">تحديث التطبيق</span>' +
    '<span class="smeta">' + updRowMeta() + '</span></span><span class="chev">‹</span></a>';
}
function updBodyHtml() {
  if (!UPD) return '';
  const st = updSt || { phase: 'idle' };
  const p = st.phase;
  const head = '<div class="updcur"><span>الإصدار اللي عندك</span><b>' +
    toAr(updVer(st.current || '') || '—') + '</b></div>';
  if (p === 'idle' || p === 'checking') {
    return head + '<div class="updcard"><p class="updp">بنتأكد من آخر إصدار على صفحة التطبيق…</p></div>';
  }
  if (p === 'uptodate') {
    return head + '<div class="updcard"><p class="updp">إنت على آخر إصدار (' +
      toAr(updVer(st.latest)) + '). مفيش جديد دلوقتي.</p>' +
      '<button class="updbtn" id="updAgain" type="button">اتأكد تاني</button></div>';
  }
  if (p === 'ready') {
    return head + '<div class="updcard">' +
      '<div class="updnew"><span>إصدار جديد: <b>' + toAr(updVer(st.latest)) + '</b></span>' +
      '<span class="updsz">' + fmtBytes(st.size) + '</span></div>' +
      updNotesHtml(st.notes) +
      '<button class="updbtn go" id="updDownload" type="button">نزّل التحديث</button>' +
      '<p class="updtip">التنزيل بيكمّل في الخلفية لو سبت الشاشة، ولو اتقطع بيكمّل من مكانه. الملف موقّع بنفس مفتاح التطبيق — وأي ملف تاني التطبيق بيرفض يثبّته.</p>' +
      '<button class="updbtn ghost" id="updBrowser" type="button">نزّل من المتصفح بدل كده</button>' +
      '</div>';
  }
  if (p === 'downloading') {
    const pct = updPct();
    return head + '<div class="updcard">' +
      '<div class="updnew"><span>بينزّل إصدار ' + toAr(updVer(st.latest)) + '</span></div>' +
      '<div class="updbar"><span style="width:' + pct + '%"></span></div>' +
      '<p class="updp">' + toAr(String(pct)) + '٪ · ' + fmtBytes(st.done || 0) + ' من ' + fmtBytes(st.size) + '</p>' +
      '<button class="updbtn ghost" id="updCancel" type="button">إلغاء</button></div>';
  }
  if (p === 'downloaded') {
    return head + '<div class="updcard">' +
      '<div class="updnew"><span>التحديث جاهز على تليفونك</span></div>' +
      '<p class="updp">دوس «ثبّت الآن» وهيطلعلك مثبّت أندرويد. اختار «تحديث» — بياناتك وحفظك مش بيتمسحوا.</p>' +
      '<button class="updbtn go" id="updInstall" type="button">ثبّت الآن</button>' +
      '<button class="updbtn ghost" id="updBrowser" type="button">المثبّت مافتحش؟ نزّل من المتصفح</button></div>';
  }
  if (p === 'needsPermission') {
    return head + '<div class="updcard">' +
      '<div class="updnew"><span>محتاج إذن التثبيت من الإعدادات</span></div>' +
      '<p class="updp">أندرويد مش بيسمح لأي تطبيق يثبّت تطبيق تاني من غير إذنك. الخطوات:</p>' +
      '<div class="updnotes">' +
      '<div class="updli">١. دوس «افتح الإعدادات» تحت</div>' +
      '<div class="updli">٢. شغّل «السماح من هذا المصدر» لمصحف مصر</div>' +
      '<div class="updli">٣. ارجع للتطبيق ودوس «ثبّت الآن»</div></div>' +
      '<button class="updbtn go" id="updPerm" type="button">افتح الإعدادات</button>' +
      '<button class="updbtn ghost" id="updInstall" type="button">ثبّت الآن</button></div>';
  }
  if (p === 'installing') {
    return head + '<div class="updcard"><p class="updp">فاتح مثبّت أندرويد… كمّل التثبيت من هناك.</p>' +
      '<button class="updbtn ghost" id="updInstall" type="button">افتح المثبّت تاني</button>' +
      '<button class="updbtn ghost" id="updBrowser" type="button">المثبّت مافتحش؟ نزّل من المتصفح</button></div>';
  }
  const e = updErr(st);
  return head + '<div class="updcard">' +
    '<div class="updnew"><span>التحديث مكمّلش</span></div>' +
    '<p class="updp">' + qesc(e.txt) + '</p>' +
    '<button class="updbtn go" id="updBrowser" type="button">نزّل من المتصفح</button>' +
    '<button class="updbtn ghost" id="updRetry" type="button">حاول تاني</button>' +
    '<div class="updnotes">' +
    '<div class="updli">١. دوس «نزّل من المتصفح» — هيفتح صفحة الإصدار</div>' +
    '<div class="updli">٢. نزّل ملف الأبك وافتحه من الإشعار أو من مجلد التنزيلات</div>' +
    '<div class="updli">٣. لو أندرويد قال إن التثبيت مش مسموح، اسمح لمصحف مصر بالتثبيت</div>' +
    '<div class="updli">٤. اختار «تحديث» — حفظك وبياناتك مش بيتمسحوا</div></div>' +
    (e.code ? '<p class="upderr">كود المشكلة: ' + qesc(e.code) + '</p>' : '') +
    '</div>';
}
function bindUpdBody() {
  const again = document.getElementById('updAgain');
  if (again) again.addEventListener('click', () => updRecheck());
  const dl = document.getElementById('updDownload');
  if (dl) dl.addEventListener('click', () => {
    try { UPD.download(updSt ? updSt.url : '', updSt ? updSt.name : ''); } catch (e) { /* ignore */ }
    updPoll();
  });
  const cancel = document.getElementById('updCancel');
  if (cancel) cancel.addEventListener('click', () => { try { UPD.cancel(); } catch (e) { /* ignore */ } updPoll(); });
  const inst = document.getElementById('updInstall');
  if (inst) inst.addEventListener('click', () => { try { UPD.install(); } catch (e) { /* ignore */ } updPoll(); });
  const perm = document.getElementById('updPerm');
  if (perm) perm.addEventListener('click', () => { try { UPD.openInstallSettings(); } catch (e) { /* ignore */ } });
  const br = document.getElementById('updBrowser');
  if (br) br.addEventListener('click', () => { updOpen(updLink(updSt)); });
  const rt = document.getElementById('updRetry');
  if (rt) rt.addEventListener('click', () => {
    const st = updSt || {};
    if (st.url || st.name) {
      try { UPD.download(st.url || '', st.name || ''); } catch (e) { /* ignore */ }
      updPoll();
    } else { updRecheck(); }
  });
}
function updFill() {
  const slot = document.getElementById('updSlot');
  if (slot) {
    slot.innerHTML = updBannerHtml();
    const go = document.getElementById('updGo');
    if (go) go.addEventListener('click', () => { location.hash = '#/update'; });
    const later = document.getElementById('updLater');
    if (later) later.addEventListener('click', () => { updMarkSeen(); slot.innerHTML = ''; });
  }
  const rowMeta = document.querySelector('a.srow[href="#/update"] .smeta');
  if (rowMeta) rowMeta.textContent = updRowMeta();
  const body = document.getElementById('updBody');
  if (body) {
    body.innerHTML = updBodyHtml();
    bindUpdBody();
  }
  /* لو أندرويد رفض التثبيت، بنفتح شاشة الإذن مرة واحدة وبعدها الشرح مكتوب */
  if (updSt && updSt.phase === 'needsPermission' && !updPermShown && document.getElementById('updBody')) {
    updPermShown = true;
    try { UPD.openInstallSettings(); } catch (e) { /* ignore */ }
  }
}
function renderUpdate() {
  view = 'update';
  currentRid = null;
  storeRid = null;
  app.innerHTML =
    '<div class="topbar">' + backBtn() +
    '<div><h2 class="page-title">تحديث التطبيق</h2>' +
    '<p class="page-sub">آخر إصدار من صفحة مصحف مصر على GitHub</p></div></div>' +
    '<div id="updBody" data-no-i18n></div>' +
    '<p class="foot">التحديث بيتنزّل من صفحة الإصدارات الرسمية للتطبيق، وبنفس مفتاح التوقيع، فبيركب فوق اللي عندك من غير ما يمسح حفظك.</p>';
  paintTabbar();
  updFill();
  if (!updSt || updSt.phase === 'idle') updRecheck();
}

/* ---------------- router ---------------- */
function route() {
  const h = location.hash || '#/';
  const ma = h.match(/^#\/a\/([a-z]+)/);
  const mpray = h.match(/^#\/prayer/);
  const mqib = h.match(/^#\/qibla/);
  const madh = h.match(/^#\/adhan(?:$|\/)/);
  const mrec = h.match(/^#\/reciters(?:$|\/)/);
  const mread = h.match(/^#\/read(?:$|\/)/);
  const madhk = h.match(/^#\/adhkar(?:$|\/)/);
  const mplc = h.match(/^#\/place(?:$|\/)/);
  const mupd = h.match(/^#\/update(?:$|\/)/);
  const mcal = h.match(/^#\/calendar(?:$|\/)/);
  const msw = h.match(/^#\/salawat(?:$|\/)/);
  const mst = h.match(/^#\/(qisas|sirah|sahaba|ahdath)(?:\/(\d+|dl))?$/);
  const mark = h.match(/^#\/(arkan|ahkam-al-qiraah|ahkam-al-salah)(?:\/([a-z-]+))?$/);
  const mhome = /^#\/(?:home)?$/.test(h);
  const mr = h.match(/^#\/r\/(\d+)(?:\/(\d+))?/);
  const ms = h.match(/^#\/s\/(\d+)/);
  const mp = h.match(/^#\/p\/(\d+)/);
  /* leaving the أذكار pages stops the recording, never plays on in the background */
  if (!ma) stopAdhkar();
  /* leaving the qibla screen stops the compass, never leaves the sensors on */
  if (!mqib) stopCompass();
  /* leaving the prayer tab stops an adhan preview */
  if (!mpray) stopAdhanPreview();
  if (mark && window.StoriesUI) window.StoriesUI.routePillars(mark[1], mark[2]);
  else if (mst && window.StoriesUI) window.StoriesUI.route(mst[1], mst[2]);
  else if (ma) renderAdhkarSet(ma[1]);
  else if (mpray) renderPrayer();
  else if (mqib) renderQibla();
  else if (madh) renderAdhanPicker(h.indexOf('/fajr') > 0 ? 'fajr' : 'gen');
  else if (mrec) renderReciters();
  else if (mread) renderReadList();
  else if (madhk) renderAdhkarList();
  else if (mupd) renderUpdate();
  else if (mplc) renderPlace();
  else if (mcal) renderCalendar();
  else if (msw) renderSalawat();
  else if (mr) renderReciter(+mr[1], mr[2] != null ? +mr[2] : null);
  else if (mp) renderPage(+mp[1]);
  else if (ms) { loadText().then(() => { location.replace('#/p/' + pageOfSurah(+ms[1])); }).catch(() => {}); }
  else if (mhome) renderHome();
  else renderReciters();
}
window.addEventListener('hashchange', route);

/* ---------------- welcome splash ----------------
   painted by index.html before any stylesheet, shown once per launch, and it never
   gates the app: it leaves when the list is ready or at 1.5s, whichever comes first */
const splashEl = document.getElementById('splash');
/* the verse, once per launch, only while the splash is up */
const splashAudio = document.getElementById('splashAudio');
let splashAudioStarted = false;
function playSplashAudio() {
  if (!splashAudio || splashAudioStarted) return;
  splashAudioStarted = true;
  try {
    const p = splashAudio.play();
    /* a browser that blocks autoplay rejects here: allow one retry from a gesture,
       but only while the splash is still on screen */
    if (p && p.catch) p.catch(() => { splashAudioStarted = false; });
  } catch (e) { splashAudioStarted = false; }
}
function splashGestureRetry() {
  if (splashGone || !splashEl || !splashEl.isConnected) return;
  playSplashAudio();
}
function stopSplashAudio() {
  if (!splashAudio) return;
  try { if (!splashAudio.paused) splashAudio.pause(); } catch (e) { /* ignore */ }
}
const splashAt = Date.now();
const SPLASH_MIN_MS = 5000;     // his call: five seconds, then fade
const SPLASH_MAX_MS = 5500;     // hard cap: the app is never held behind it
let splashGone = false;
function hideSplash() {
  if (!splashEl || splashGone) return;
  splashGone = true;
  /* The verse is not cut off when the splash leaves: the splash goes at five
     seconds and the recitation finishes underneath it. Only a surah, an أذكار
     recording or an adhan preview stops it, because those are the user asking
     for something else. */
  document.removeEventListener('touchstart', splashGestureRetry);
  document.removeEventListener('click', splashGestureRetry);
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce) { splashOff(); return; }
  /* البداية كانت بتربش: السبلاش كان بيتشال قبل ما الصفحة ترسم أول فريم، فبين
     الفريمين بيبان فراغ. دلوقتي بنستنى فريمين (رسم فعلي) وبعدين نعمل التلاشي. */
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      splashEl.classList.add('out');
      setTimeout(splashOff, 450);
    });
  });
}
/* الستارة بتختفي مش بتتشال من الصفحة: شيلها بيعمل إعادة تخطيط وطلاء كامل للقايمة
   اللي تحتها في نفس اللحظة اللي الشفافية بتخلص، وده بيبان كنفضة على الأجهزة
   القديمة. الإخفاء بالـvisibility تغيير على الكومبوزيتور بس، والقايمة مش بتترسم
   تاني. */
function splashOff() {
  if (!splashEl) return;
  splashEl.style.visibility = 'hidden';
  splashEl.style.pointerEvents = 'none';
  splashEl.setAttribute('aria-hidden', 'true');
}
function splashListReady(ready) {
  /* الستارة بتستنى قراءة المحفوظ كمان: الرسم التاني بعد ما المحفوظ يرجع لازم
     يحصل وهي لسه على الشاشة. الحد الأقصى (setTimeout تحت) بيمشي من غير انتظار. */
  const wait = ready && ready.then ? ready.catch(() => {}) : Promise.resolve();
  wait.then(() => {
    setTimeout(hideSplash, Math.max(0, SPLASH_MIN_MS - (Date.now() - splashAt)));
  });
}
setTimeout(hideSplash, SPLASH_MAX_MS);

/* ---------------- boot ---------------- */
(function boot() {
  applySkin(currentSkin());
  playSplashAudio();
  document.addEventListener('touchstart', splashGestureRetry, { passive: true });
  document.addEventListener('click', splashGestureRetry);
  route();                       // show the app at once, never wait on storage
  setTimeout(pushPrayerSchedule, 800);   // and give native the prayer times
  setTimeout(updStart, 3000);            // and look for a newer version, once per launch
  /* القايمة كانت بتترسم تاني بعد ما الستارة تمشي: قراءة المحفوظ بترجع متأخرة
     على أول فتحة بعد تحديث (الكاش بيتكتب في نفس الوقت)، فالرسمة التانية كانت
     بتحصل على الشاشة قدامه = نفضة ولاج. دلوقتي الستارة بتستنى القراءة، والرسم
     التاني مش بيحصل خالص لو الستارة مشيت (الصفحة الرئيسية مش بتعتمد على المحفوظ). */
  const savedReady = loadSaved();
  splashListReady(savedReady);
  savedReady.then(() => { if (!splashGone) route(); }).catch(() => {});
  /* الـservice worker على الموقع بيدي العمل أوفلاين. جوه التطبيق ملهوش لازمة: كل
     الملفات متبندلة مع الـapk والسيرفر جوّه التطبيق نفسه. وكان بيعيد كتابة الكاش
     كله (ميجابايتات) على أول فتحة بعد كل تحديث في نفس وقت أول رسم، وكاش النسخة
     القديمة كان ممكن يخدم ملفات قديمة بعد التحديث. جوه التطبيق بنشيله ونفضّي
     كاشه، وعلى الموقع بيتسجل بعد ما الصفحة تكون فتحت. */
  const inApp = (typeof NATIVE !== 'undefined') && NATIVE;
  if ('serviceWorker' in navigator) {
    if (inApp) {
      setTimeout(() => {
        try {
          navigator.serviceWorker.getRegistrations()
            .then(rs => rs.forEach(r => r.unregister())).catch(() => {});
          if (window.caches) {
            caches.keys()
              .then(ks => ks.forEach(k => { if (k.indexOf('quran-masr-') === 0) caches.delete(k); }))
              .catch(() => {});
          }
        } catch (e) { /* ignore */ }
      }, 6000);
    } else {
      setTimeout(() => { navigator.serviceWorker.register('./sw.js').catch(() => {}); }, 9000);
    }
  }
})();
/* the bar and the sheet change height with the device inset and orientation */
addEventListener('resize', measureBottomPad);
addEventListener('orientationchange', () => setTimeout(measureBottomPad, 250));
document.addEventListener('DOMContentLoaded', measureBottomPad);

/* stories.js lives outside this closure: it gets the few things it needs through here */
/* زر الرجوع في الأندرويد: مستوى واحد كل مرة، ومايخرجش من التطبيق من شاشة جوه.
   التطبيق بيستخدم hash، فتاريخ الـWebView ممكن يتلخبط؛ اللادر ده بيحدد الأب
   الحقيقي لكل شاشة، والـback الأصلي بيسأله الأول. */
window.MasrNav = {
  /* الفتحة جاية من إشعار صلاة — مانرجّعهاش للقايمة */
  notice: function () { try { window.__noticeAt = Date.now(); } catch (e) { /* ignore */ } },
  parent: function (h) {
    h = h || '#/';
    if (/^#\/(qisas|sirah|sahaba|ahdath)\/\d+$/.test(h)) return h.replace(/\/\d+$/, '');
    if (/^#\/(qisas|sirah|sahaba|ahdath)\/dl$/.test(h)) return h.replace(/\/dl$/, '');
    if (/^#\/(arkan|ahkam-al-qiraah|ahkam-al-salah)\/[a-z-]+$/.test(h)) return h.replace(/\/[a-z-]+$/, '');
    if (/^#\/(qisas|sirah|sahaba|ahdath|arkan|ahkam-al-qiraah|ahkam-al-salah)$/.test(h)) return '#/';
    if (/^#\/r\/\d+/.test(h)) return '#/reciters';
    if (/^#\/a\//.test(h)) return '#/adhkar';
    if (/^#\/adhan/.test(h)) return '#/prayer';
    if (/^#\/(place|calendar|salawat)/.test(h)) return '#/prayer';
    if (/^#\/p\/\d+/.test(h)) return '#/read';
    if (/^#\/update$/.test(h)) return '#/';
    if (/^#\/(reciters|read|adhkar|qibla|prayer)$/.test(h)) return '#/';
    return null;
  },
  back: function () {
    try {
      var wrap = document.getElementById('langWrap');
      if (wrap && wrap.parentNode) { wrap.parentNode.removeChild(wrap); return true; }
      if (playerEl && !playerEl.hidden) {
        hidePlayer();
        var pt = window.MasrNav.parent(location.hash || '#/');
        if (pt) location.hash = pt;
        return true;
      }
      var t = window.MasrNav.parent(location.hash || '#/');
      if (t) { location.hash = t; return true; }
      return false;
    } catch (e) { return false; }
  }
};

window.MasrApp = {
  get app() { return app; },
  get audio() { return audio; },
  get playerEl() { return playerEl; },
  get cur() { return cur; },
  /* NATIVE and the poller exist only in the app build, where the build step adds them */
  get NATIVE() { return (typeof NATIVE !== 'undefined') && NATIVE; },
  getView() { return view; },
  setView(v) { view = v; currentRid = null; storeRid = null; },
  hideTabbar() { const tb = document.getElementById('tabbar'); if (tb) { tb.hidden = true; tb.innerHTML = ''; } },
  toAr, measureBottomPad, stopSplashAudio, closePlayer, hidePlayer, syncMini, setPlayerState, route,
  prepStory(key) {
    stopSplashAudio();
    try { stopAdhkar(); } catch (e) { /* ignore */ }
    if (objUrl) { URL.revokeObjectURL(objUrl); objUrl = null; }
    queue = []; qIdx = -1; autosaveFor = null;
    cur = { story: key, rid: 0, mi: 0, sn: 0 };
  },
  nativeStarted() { if (typeof nativeActive !== 'undefined') { nativeActive = true; startNativePoll(); } }
};
/* ===================== سماع آية (نهاية الملف) ===================== */
/* ================= سماع آية معيّنة بصوت شيخ =================
   التلاوة آية بآية من everyayah.com. الملف بيتحفظ جوه التطبيق (نفس مخزن
   IndexedDB بتاع السور، مفيش ملفات على ذاكرة التليفون) فبيشتغل من غير نت
   بعد أول مرة. التشغيل بيمشي على نفس مشغّل التطبيق: شريط، إشعار، وأزرار
   السماعة. */

const AY_BASE = 'https://everyayah.com/data/';
/* [معرّف القارئ في التطبيق، مجلد everyayah، الجودة] — كل مجلد اتأكدنا منه
   فعليًا (عيّنات من ١٣ موضع في المصحف كلها موجودة). مصطفى إسماعيل مستبعد
   لأن مجلده ناقص ٤٢٢٠ ملف، وده هيخلّي آيات كتير مش شغالة. */
const AY_FOLDERS = [
  /* مصريون */
  [118, 'Husary_128kbps'],
  [51, 'Abdul_Basit_Murattal_192kbps'],
  [112, 'Minshawy_Murattal_128kbps'],
  [121, 'mahmoud_ali_al_banna_32kbps'],
  [106, 'Mohammad_al_Tablaway_128kbps'],
  [9, 'Ahmed_Neana_128kbps'],
  [111, 'Muhammad_Jibreel_128kbps'],
  [77, 'Ali_Hajjaj_AlSuesy_128kbps'],
  [9501, 'Husary_Muallim_128kbps'],
  /* عرب */
  [54, 'Abdurrahmaan_As-Sudais_192kbps'],
  [123, 'Alafasy_128kbps'],
  [31, 'Saood_ash-Shuraym_128kbps'],
  [102, 'MaherAlMuaiqly128kbps'],
  [60, 'Abdullah_Basfar_192kbps'],
  [67, 'Muhsin_Al_Qasim_192kbps'],
  [43, 'Salah_Al_Budair_128kbps'],
  [74, 'Hudhaify_128kbps'],
  [62, 'Abdullaah_3awwaad_Al-Juhaynee_128kbps'],
  [9314, 'Khaalid_Abdullaah_al-Qahtaanee_192kbps'],
  [89, 'Hani_Rifai_192kbps'],
  [86, 'Nasser_Alqatami_128kbps'],
  [4, 'Abu_Bakr_Ash-Shaatree_128kbps'],
  [5, 'ahmed_ibn_ali_al_ajamy_128kbps'],
  [109, 'Muhammad_Ayyoub_128kbps'],
  [76, 'Ali_Jaber_64kbps'],
  [30, 'Ghamadi_40kbps'],
  [24, 'khalefa_al_tunaiji_64kbps'],
  [9305, 'Ayman_Sowaid_64kbps'],
  [9324, 'Abdullah_Matroud_128kbps'],
  [9513, 'Muhammad_AbdulKareem_128kbps'],
  [9329, 'Fares_Abbad_64kbps'],
  [9317, 'Salaah_AbdulRahman_Bukhatir_128kbps'],
  [92, 'Yasser_Ad-Dussary_128kbps'],
  [9334, 'Nabil_Rifa3i_48kbps'],
  [9306, 'Ibrahim_Akhdar_32kbps']
];

const AY_BY_RID = {};
const AY_LIST = [];
(function ayBuildList() {
  const order = { eg: 0, ar: 1, muallem: 2 };
  AY_FOLDERS.forEach(function (row) {
    const rec = D.reciters.filter(function (r) { return r.id === row[0]; })[0];
    if (!rec) return;
    const m = /(\d+)kbps/i.exec(row[1]);
    const it = {
      rid: row[0], folder: row[1], name: rec.name, en: rec.en || '',
      region: rec.region || 'eg', kbps: m ? +m[1] : 0
    };
    AY_BY_RID[it.rid] = it;
    AY_LIST.push(it);
  });
  AY_LIST.sort(function (a, b) {
    return (order[a.region] - order[b.region]) || a.name.localeCompare(b.name, 'ar');
  });
})();

const AY_PREF = 'quran-ayah-reciter';
const AY_DEF = 118;                       /* الحصري: أوضح تلاوة وأشهرها للمعلم */

function ayRec() {
  let rid = 0;
  try { rid = parseInt(localStorage.getItem(AY_PREF) || '0', 10) || 0; } catch (e) { /* ignore */ }
  if (!AY_BY_RID[rid]) rid = AY_BY_RID[AY_DEF] ? AY_DEF : AY_LIST[0].rid;
  return AY_BY_RID[rid];
}
function aySetRec(rid) {
  try { localStorage.setItem(AY_PREF, String(rid)); } catch (e) { /* ignore */ }
}

/* ---------- التخزين: نفس مخزن السور ---------- */
const AY_SAVED = new Map();          /* key -> حجم */
const AY_INFLIGHT = new Map();
let aySavedLoaded = false;

function ayLoadSaved() {
  if (aySavedLoaded) return Promise.resolve();
  aySavedLoaded = true;
  return idbAllIdx().then(function (rows) {
    rows.forEach(function (r) { if (r && r.kind === 'ay') AY_SAVED.set(r.key, r.size || 0); });
    ayPaintDl();
  }).catch(function () { /* ignore */ });
}
/* زرار «مسح كل المحفوظ» في الرئيسية بيفضّي المخزن كله، فلازم الخريطة دي تتفضّى معاه */
window.AY_CLEAR = function () { AY_SAVED.clear(); AY_SIZES.clear(); };

function ayKey(f, sn, a) { return 'ay:' + f + ':' + sn + ':' + a; }
function ayUrl(f, sn, a) { return AY_BASE + f + '/' + pad3(sn) + pad3(a) + '.mp3'; }
function ayCount(sn) { return SUR[sn] ? SUR[sn].ayahs : 0; }

function aySavedCount(f, sn) {
  const n = ayCount(sn);
  let c = 0;
  for (let a = 1; a <= n; a++) if (AY_SAVED.has(ayKey(f, sn, a))) c++;
  return c;
}
function aySavedBytes(f, sn) {
  const n = ayCount(sn);
  let t = 0;
  for (let a = 1; a <= n; a++) t += AY_SAVED.get(ayKey(f, sn, a)) || 0;
  return t;
}

/* حفظ آية واحدة (بيتنادى لوحده أول ما تتشغّل، زي حفظ السور بالظبط) */
function aySaveOne(f, sn, a) {
  const k = ayKey(f, sn, a);
  if (AY_SAVED.has(k)) return Promise.resolve(true);
  if (AY_INFLIGHT.has(k)) return AY_INFLIGHT.get(k);
  const p = fetch(ayUrl(f, sn, a)).then(function (r) {
    if (!r.ok) throw new Error('http ' + r.status);
    return r.blob();
  }).then(function (blob) {
    if (!blob || !blob.size) throw new Error('empty');
    return idbPut(k, blob, { kind: 'ay', folder: f, sn: sn, a: a }).then(function () {
      AY_SAVED.set(k, blob.size);
      ayPaintDl();
      return true;
    });
  }).catch(function () { return false; }).then(function (v) {
    AY_INFLIGHT.delete(k);
    return v;
  });
  AY_INFLIGHT.set(k, p);
  return p;
}

/* ---------- الحجم قبل التنزيل: HEAD لكل آية، من غير ما ننزّل حاجة ---------- */
const AY_SIZES = new Map();          /* "folder:sn" -> Promise<{total,known,n}> */
function aySizeOf(f, sn) {
  const k = f + ':' + sn;
  if (AY_SIZES.has(k)) return AY_SIZES.get(k);
  const p = (async function () {
    const n = ayCount(sn);
    let total = 0, known = 0, next = 1;
    const worker = async function () {
      while (next <= n) {
        const a = next++;
        try {
          const r = await fetch(ayUrl(f, sn, a), { method: 'HEAD' });
          if (r.ok) {
            const len = +(r.headers.get('Content-Length') || 0);
            if (len) { total += len; known++; }
          }
        } catch (e) { /* آية واحدة مش مهمة، الحجم تقريبي لو ناقصة */ }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker(), worker(), worker()]);
    return { total: total, known: known, n: n };
  })();
  AY_SIZES.set(k, p);
  return p;
}

/* ---------- التنزيل لكل آيات السورة ---------- */
const AY_DL = new Map();             /* "folder:sn" -> {running,done,n,got,stop,total} */
function ayDlState(f, sn) {
  const k = f + ':' + sn;
  if (!AY_DL.has(k)) AY_DL.set(k, { running: false, done: 0, n: ayCount(sn), got: 0, stop: false, total: 0 });
  return AY_DL.get(k);
}
async function ayDownload(f, sn) {
  const st = ayDlState(f, sn);
  if (st.running) return;
  st.running = true; st.stop = false; st.done = 0; st.got = 0;
  const info = await aySizeOf(f, sn);
  st.total = info.total || 0;
  const n = ayCount(sn);
  let next = 1;
  ayPaintDl();
  const worker = async function () {
    while (next <= n && !st.stop) {
      const a = next++;
      const k = ayKey(f, sn, a);
      if (AY_SAVED.has(k)) { st.got += AY_SAVED.get(k) || 0; st.done++; ayPaintDl(); continue; }
      const ok = await aySaveOne(f, sn, a);
      st.done++;
      if (ok) st.got += AY_SAVED.get(k) || 0;
      if (totalSaved() > CAP) { st.stop = true; }
      ayPaintDl();
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  st.running = false;
  ayPaintDl();
}
function ayStopDownload(f, sn) {
  const st = ayDlState(f, sn);
  st.stop = true;
}

/* ---------- التشغيل ---------- */
let ayOn = null;                     /* {sn, a} اللي شغال دلوقتي */

function ayMediaSession(sn, a, rec) {
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: 'سورة ' + SUR[sn].name.replace('سُورَةُ ', '') + ' · آية ' + toAr(a),
      artist: rec.name,
      album: 'مصحف مصر',
      artwork: [
        { src: './icons/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: './icons/icon-512.png', sizes: '512x512', type: 'image/png' }
      ]
    });
    navigator.mediaSession.setActionHandler('play', function () { audio.play(); });
    navigator.mediaSession.setActionHandler('pause', function () { audio.pause(); });
    navigator.mediaSession.setActionHandler('previoustrack', function () { nextTrack(-1); });
    navigator.mediaSession.setActionHandler('nexttrack', function () { nextTrack(1); });
    navigator.mediaSession.setActionHandler('seekbackward', function () { audio.currentTime = Math.max(0, audio.currentTime - 10); });
    navigator.mediaSession.setActionHandler('seekforward', function () { audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 10); });
  } catch (e) { /* ignore */ }
}

function ayHighlight(sn, a, scroll) {
  document.querySelectorAll('#qtext .ayah.on').forEach(function (el) { el.classList.remove('on'); });
  if (!sn || !a) return;
  const el = document.getElementById('a' + sn + '_' + a);
  if (!el) return;
  el.classList.add('on');
  if (scroll) {
    const r = el.getBoundingClientRect();
    if (r.top < 60 || r.bottom > window.innerHeight - 120) {
      try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { el.scrollIntoView(); }
    }
  }
}

async function ayPlay(sn, a, cont) {
  const rec = ayRec();
  if (!rec || !SUR[sn]) return;
  if (typeof stopSplashAudio === 'function') stopSplashAudio();
  const n = ayCount(sn);
  if (a < 1) a = 1;
  if (a > n) a = n;

  /* لو سورة كانت شغالة، بناخد مكانها في نفس المشغّل */
  queue = [];
  qIdx = -1;
  autosaveFor = null;
  cur = { rid: rec.rid, mi: 0, sn: sn, ay: a, ayF: rec.folder, ayCont: !!cont };
  ayOn = { sn: sn, a: a };

  if (objUrl) { URL.revokeObjectURL(objUrl); objUrl = null; }
  const k = ayKey(rec.folder, sn, a);
  let src = null;
  try {
    const cached = await idbGet(k);
    if (cached && cached.blob) { objUrl = URL.createObjectURL(cached.blob); src = objUrl; }
  } catch (e) { /* ignore */ }
  if (!src) src = ayUrl(rec.folder, sn, a);

  audio.src = src;
  playerEl.hidden = false;
  requestAnimationFrame(measureBottomPad);
  document.getElementById('pSurah').textContent = qt('سورة') + ' ' + SUR[sn].name.replace('سُورَةُ ', '') + ' · ' + qt('آية') + ' ' + toAr(a);
  document.getElementById('pReciter').textContent = rec.name + (cont ? ' · ' + qt('متصل') : '');
  document.getElementById('pCur').textContent = '٠:٠٠';
  document.getElementById('pDur').textContent = '٠:٠٠';
  setPlayerState(AY_SAVED.has(k) ? 'محفوظة على تليفونك ✓' : 'بيتشغّل من النت · بيتحفظ في الخلفية…');
  ayMediaSession(sn, a, rec);
  ayHighlight(sn, a, true);
  ayPaintBar();
  try { await audio.play(); } catch (e) {
    setPlayerState(navigator.onLine === false ? 'مفيش نت — نزّل آيات السورة الأول' : 'دوس تشغيل ▶');
  }
  if (!AY_SAVED.has(k)) aySaveOne(rec.folder, sn, a);
}

/* زر الإغلاق ✕ في المشغّل بيوقف الآية ويمسح التظليل */
window.AY_RESET = function () {
  ayOn = null;
  ayHighlight(0, 0);
  ayPaintBar();
};

/* ---------- شريط القراءة ---------- */
function ayPaintBar() {
  const t = document.getElementById('ayBarT');
  if (!t) return;
  const rec = ayRec();
  t.textContent = (ayOn ? qt('بتسمع الآية') : qt('اسمع آية')) + ' · ' + rec.name;
  const bar = document.getElementById('ayBar');
  if (bar) bar.classList.toggle('on', !!ayOn);

}

/* ---------- اختيار الآية بالدوس ---------- */
function bindAyahListen(ranges) {
  const q = document.getElementById('qtext');
  const bar = document.getElementById('ayBar');
  const firstSn = ranges && ranges[0] ? ranges[0][0] : 1;
  const firstA = ranges && ranges[0] ? ranges[0][1] : 1;
  const mzb = document.getElementById('mzBar');
  /* الشريط بيلزم تحت وهو بينزل، ودوسه بيبدأ التكرار من الآية اللي هو واقف
     عليها أو من الآية اللي داس عليها. العدد والنطاق والتسميع من زرار ⋯ */
  mzHere = { sn: firstSn, a: firstA };
  mzPick = null;
  if (mzb) mzb.addEventListener('click', function () {
    if (MZ.on) { mzOpen(MZ.sn || firstSn, MZ.ay || MZ.a1 || firstA); return; }
    const t = mzTarget();
    if (t) { mzQuick(t.sn, t.a); return; }
    mzOpen(firstSn, firstA);
  });
  const mzg = document.getElementById('mzGear');
  if (mzg) mzg.addEventListener('click', function () {
    const t = mzTarget() || { sn: firstSn, a: firstA };
    mzOpen(t.sn, t.a);
  });
  const stick = document.getElementById('mzStick');
  if (stick) {
    const onSc = function () {
      stick.classList.toggle('stuck', stick.getBoundingClientRect().top <= 1);
    };
    window.addEventListener('scroll', onSc, { passive: true });
    onSc();
  }
  if (bar) bar.addEventListener('click', function () {
    /* الشيت بيفتح على الآية اللي بتشتغل لو كانت في نفس الصفحة، وإلا أول آية في الصفحة */
    const onPage = ayOn && document.getElementById('a' + ayOn.sn + '_' + ayOn.a);
    ayOpenSheet(onPage ? ayOn.sn : firstSn, onPage ? ayOn.a : firstA);
  });
  ayLoadSaved().then(ayPaintBar);
  ayPaintBar();
  mzPaintBar();
  if (!q) return;
  q.addEventListener('click', function (e) {
    const el = e.target.closest ? e.target.closest('.ayah') : null;
    if (!el) return;
    if (e.target.closest('.tfbtn') || e.target.closest('.tfb') || e.target.closest('.qtr') || e.target.closest('a')) return;
    const parts = String(el.id || '').slice(1).split('_');
    const sn = parseInt(parts[0], 10), a = parseInt(parts[1], 10);
    if (!sn || !a) return;
    /* دوسة على آية بتخلّي وضع الحفظ يبدأ من الآية دي (من غير ما يفتح الشيت) */
    if (!MZ.on) { mzPick = { sn: sn, a: a }; mzPaintBar(); }
    if (ayOn && ayOn.sn === sn && ayOn.a === a && !audio.paused) {
      audio.pause();
      return;
    }
    if (ayOn && ayOn.sn === sn && ayOn.a === a && audio.paused && cur && cur.ay) {
      audio.play().catch(function () { /* ignore */ });
      return;
    }
    ayPlay(sn, a, false);
  });
}

/* ---------- شيت الاختيار ---------- */
let aySheetSn = 1, aySheetA = 1, ayPickOpen = false;

function ayOpenSheet(sn, a) {
  aySheetSn = sn || 1;
  aySheetA = a || 1;
  ayPickOpen = false;
  let wrap = document.getElementById('ayWrap');
  if (wrap) { wrap.parentNode.removeChild(wrap); }
  wrap = document.createElement('div');
  wrap.className = 'aywrap';
  wrap.id = 'ayWrap';
  wrap.innerHTML = '<div class="aysheet" id="aySheet"></div>';
  document.body.appendChild(wrap);
  wrap.addEventListener('click', function (e) { if (e.target === wrap) ayCloseSheet(); });
  ayPaintSheet();
  ayLoadSaved();
}

function ayCloseSheet() {
  const w = document.getElementById('ayWrap');
  if (w && w.parentNode) w.parentNode.removeChild(w);
}

function ayPaintSheet() {
  const sheet = document.getElementById('aySheet');
  if (!sheet) return;
  const rec = ayRec();
  const sn = aySheetSn, a = aySheetA;
  const n = ayCount(sn);
  const txt = (window.QTEXT && QTEXT[sn - 1] && QTEXT[sn - 1][a - 1]) || '';
  let html = '<div class="ayhead"><h3>اسمع الآية</h3>' +
    '<button class="ayx" id="ayX" type="button" aria-label="إغلاق">✕</button></div>' +
    '<p class="aywhere">' + qt('سورة') + ' ' + SUR[sn].name.replace('سُورَةُ ', '') + ' · ' + qt('آية') + ' ' + toAr(a) + ' / ' + toAr(n) + '</p>' +
    (txt ? '<p class="aytxt">' + qesc(txt.length > 260 ? txt.slice(0, 260) + '…' : txt) + '</p>' : '');

  html += '<div class="aypick"><button class="aypickbtn" id="ayPick" type="button">' +
    '<span class="aypk-l">الشيخ</span><span class="aypk-n">' + qesc(rec.name) + '</span>' +
    '<span class="aypk-q">' + toAr(rec.kbps) + ' ك/ث</span><span class="aypk-c">' + (ayPickOpen ? '▲' : '▾') + '</span></button>';
  if (ayPickOpen) {
    html += '<div class="aylist" id="ayList">' + AY_LIST.map(function (r) {
      return '<button class="ayitem' + (r.rid === rec.rid ? ' on' : '') + '" data-rid="' + r.rid + '" type="button">' +
        '<span class="ayin">' + qesc(r.name) + '</span>' +
        '<span class="ayiq">' + toAr(r.kbps) + ' ك/ث</span>' +
        '<span class="ayir">' + (r.region === 'eg' ? 'مصر' : r.region === 'muallem' ? 'معلم' : 'العرب') + '</span>' +
        '</button>';
    }).join('') + '</div>';
  }
  html += '</div>';

  html += '<div class="ayacts">' +
    '<button class="aybtn go" id="ayOne" type="button"><span class="ayic">▶</span><span>' + qt('اسمع الآية') + '</span></button>' +
    '<button class="aybtn" id="ayCont" type="button"><span class="ayic">▶</span><span>' + qt('متصل لآخر السورة') + '</span></button>' +
    '</div>';

  html += '<div class="aydl" id="ayDl"></div>';
  html += '<p class="aynote">' + qt('الصوت بيتحفظ جوه التطبيق ويشتغل من غير نت بعد أول مرة') + ' · ' + qt('المصدر') + ' ' +
    '<a href="https://everyayah.com" target="_blank" rel="noopener">everyayah.com</a></p>';
  sheet.innerHTML = html;

  document.getElementById('ayX').addEventListener('click', ayCloseSheet);
  document.getElementById('ayPick').addEventListener('click', function () {
    ayPickOpen = !ayPickOpen;
    ayPaintSheet();
  });
  document.getElementById('ayOne').addEventListener('click', function () {
    ayPlay(sn, a, false);
    ayCloseSheet();
  });
  document.getElementById('ayCont').addEventListener('click', function () {
    ayPlay(sn, a, true);
    ayCloseSheet();
  });
  if (ayPickOpen) {
    document.querySelectorAll('#ayList .ayitem').forEach(function (b) {
      b.addEventListener('click', function () {
        aySetRec(+b.dataset.rid);
        ayPickOpen = false;
        ayPaintSheet();
        ayPaintBar();
      });
    });
  }
  ayPaintDl();
}

/* سطر التنزيل جوه الشيت */
function ayPaintDl() {
  const box = document.getElementById('ayDl');
  if (!box) return;
  const rec = ayRec();
  const sn = aySheetSn;
  const f = rec.folder;
  const n = ayCount(sn);
  const saved = aySavedCount(f, sn);
  const st = ayDlState(f, sn);
  let html = '';
  if (st.running) {
    const pct = n ? Math.round(st.done * 100 / n) : 0;
    html = '<div class="aydl-row on"><span class="aydl-t">' + qt('بيتنزّل') + ' ' + toAr(st.done) + ' / ' + toAr(n) +
      ' · ' + fmtBytes(st.got) + '</span><button class="aydl-b" id="ayDlStop" type="button">' + qt('إيقاف') + '</button></div>' +
      '<div class="aydl-bar"><i style="width:' + pct + '%"></i></div>';
  } else if (saved === n && n) {
    html = '<div class="aydl-row done"><span class="aydl-t">' + qt('آيات السورة محفوظة') + ' ✓ · ' + fmtBytes(aySavedBytes(f, sn)) +
      '</span><button class="aydl-b" id="ayDlDel" type="button">' + qt('امسح') + '</button></div>';
  } else if (st.confirm) {
    html = '<div class="aydl-row on"><span class="aydl-t">' + qt('هياخد') + ' <b>' + fmtBytes(st.total) + '</b> ' + qt('من مساحة التطبيق. تبدأ؟') + '</span>' +
      '<span class="aydl-btns"><button class="aydl-b go" id="ayDlYes" type="button">' + qt('ابدأ') + '</button>' +
      '<button class="aydl-b" id="ayDlNo" type="button">' + qt('إلغاء') + '</button></span></div>';
  } else if (saved > 0) {
    html = '<div class="aydl-row"><span class="aydl-t">' + qt('محفوظ') + ' ' + toAr(saved) + ' / ' + toAr(n) + ' ' + qt('آية') + ' · ' +
      fmtBytes(aySavedBytes(f, sn)) + '</span><button class="aydl-b" id="ayDlGo" type="button">' + qt('كمّل التنزيل') + '</button></div>';
  } else {
    html = '<div class="aydl-row"><span class="aydl-t" id="ayDlSize">' + qt('بيحسب الحجم…') + '</span>' +
      '<button class="aydl-b" id="ayDlGo" type="button" disabled>' + qt('نزّل آيات السورة') + '</button></div>';
  }
  box.innerHTML = html;

  const go = document.getElementById('ayDlGo');
  if (go) go.addEventListener('click', function () {
    aySizeOf(f, sn).then(function (info) {
      const st2 = ayDlState(f, sn);
      st2.total = info.total || 0;
      st2.confirm = true;
      ayPaintDl();
    });
  });
  const yes = document.getElementById('ayDlYes');
  if (yes) yes.addEventListener('click', function () {
    ayDlState(f, sn).confirm = false;
    ayDownload(f, sn);
  });
  const no = document.getElementById('ayDlNo');
  if (no) no.addEventListener('click', function () { ayDlState(f, sn).confirm = false; ayPaintDl(); });
  const stop = document.getElementById('ayDlStop');
  if (stop) stop.addEventListener('click', function () { ayStopDownload(f, sn); });
  const del = document.getElementById('ayDlDel');
  if (del) del.addEventListener('click', function () {
    const keys = [];
    for (let a = 1; a <= n; a++) keys.push(ayKey(f, sn, a));
    idbDeleteKeys(keys).then(function () {
      keys.forEach(function (k) { AY_SAVED.delete(k); SAVED.delete(k); });
      ayPaintDl();
      refreshStoreBar();
    }).catch(function () { /* ignore */ });
  });

  /* الحجم الحقيقي بيتحسب في الخلفية أول ما الشيت يفتح */
  if (saved < n && !st.running && !st.confirm) {
    aySizeOf(f, sn).then(function (info) {
      const el = document.getElementById('ayDlSize');
      if (!el) return;
      el.textContent = qt('حجم آيات السورة') + ' ' + (info.known >= info.n ? '' : '≈ ') + fmtBytes(info.total);
      const b = document.getElementById('ayDlGo');
      if (b) { b.disabled = false; }
      ayDlState(f, sn).total = info.total || 0;
    });
  }
}

/* ===================== وضع الحفظ (نهاية الملف) ===================== */
/* ===================== وضع الحفظ: تكرار + تسميع =====================
   الفكرة: تختار آية أو مقطع، تحدّد عدد التكرارات، والتطبيق يكرّر التلاوة
   آية-آية بنفس صوت الشيخ اللي في «اسمع آية». وبعدها تسجّل صوتك وانت بتسمّع
   وتقارن بين تسجيلك وصوت الشيخ.
   مفيش تصحيح تلقائي: التطبيق مش بيفهم الكلام، بيسجّل وبيسمّعك بس. */

/* ---------- إذن المايك (التطبيق الأصلي أو المتصفح) ---------- */

/* ---------- التسجيل بالكود الأصلي (MasrRec) ---------- */
let mzLvlTimer = 0;
function mzB64Blob(b64, mime) {
  const bin = atob(b64);
  const n = bin.length;
  const bytes = new Uint8Array(n);
  for (let i = 0; i < n; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}
function mzNativeLevelStart() {
  mzNativeLevelStop();
  mzLvlTimer = setInterval(function () {
    try {
      const v = window.MasrRec.level() / 32767;
      MZ.level = Math.max(0, Math.min(1, v));
      const bar = document.getElementById('mzLvl');
      if (bar) bar.style.width = Math.round(MZ.level * 100) + '%';
    } catch (e) { /* ignore */ }
  }, 120);
}
function mzNativeLevelStop() {
  if (mzLvlTimer) { clearInterval(mzLvlTimer); mzLvlTimer = 0; }
}
/* التطبيق بينادي الدالة دي لما يقفل التسجيل لأنه خرج من الشاشة */
try {
  window.mzNativeStopped = function () { mzNativeFinish(true); };
} catch (e) { /* ignore */ }

function mzNativeFinish(bySystem) {
  mzNativeLevelStop();
  MZ.rec = null;
  let info = {};
  try { info = JSON.parse(window.MasrRec.stop() || '{}'); } catch (e) { info = {}; }
  if (!info || !info.ok || !info.size) {
    MZ.note = qt('التسجيل طلع فاضي — جرّب تاني');
    mzPaint();
    return;
  }
  let b64 = '';
  try { b64 = window.MasrRec.data() || ''; } catch (e) { b64 = ''; }
  if (!b64) { MZ.note = qt('مش قادر أقرا التسجيل'); mzPaint(); return; }
  const blob = mzB64Blob(b64, 'audio/mp4');
  const sn = MZ.sn, ay = MZ.ay;
  try { window.MasrRec.discard(); } catch (e) { /* ignore */ }
  mzPeaks(blob, 64, function (pk) {
    const key = 'rec:' + sn + ':' + ay + ':' + Date.now();
    idbPut(key, blob, { kind: 'rec', sn: sn, a: ay }).then(function () {
      MZ.takes.unshift({ key: key, sn: sn, a: ay, size: blob.size, ts: Date.now(), peaks: pk });
      MZ.peaks = pk;
      MZ.note = bySystem
        ? qt('التسجيل وقف لما خرجت من الشاشة — واتحفظ زي ما هو')
        : qt('التسجيل اتحفظ جوه التطبيق — دوس «قارن بالشيخ»');
      mzPaint();
    }).catch(function () {
      MZ.note = qt('مش قادر أحفظ التسجيل');
      mzPaint();
    });
  });
}

let mzAskedOnce = false;
function mzMicFocus() {
  try { if (window.MasrMic && window.MasrMic.focus) return !!window.MasrMic.focus(); } catch (e) { /* ignore */ }
  return false;
}
function mzMicUnfocus() {
  try { if (window.MasrMic && window.MasrMic.unfocus) window.MasrMic.unfocus(); } catch (e) { /* ignore */ }
}
/* بيجرّب يفتح المايك بأبسط إعدادات الأول: بعض أجهزة أندرويد بترفض معالجة الصوت
   الافتراضية بـNotReadableError، وبتقبل من غيرها. وبيجرّب تاني مرة بعد ثانية. */
async function mzOpenStream() {
  const tries = [
    { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } },
    { audio: true }
  ];
  let lastErr = null;
  for (let round = 0; round < 2; round++) {
    for (let i = 0; i < tries.length; i++) {
      try { return await navigator.mediaDevices.getUserMedia(tries[i]); }
      catch (e) { lastErr = e; }
    }
    if (round === 0) {
      MZ.note = qt('المايك مش جاهز — بنجرّب تاني…');
      mzPaint();
      await new Promise(function (r) { setTimeout(r, 900); });
    }
  }
  throw lastErr || new Error('mic');
}
function mzMicStatus() {
  try { if (window.MasrMic && window.MasrMic.status) return String(window.MasrMic.status()); } catch (e) { /* ignore */ }
  return 'web';
}
function mzMicAsk() {
  try { if (window.MasrMic && window.MasrMic.request) { window.MasrMic.request(); return true; } } catch (e) { /* ignore */ }
  return false;
}
function mzMicSettings() {
  try { if (window.MasrMic && window.MasrMic.openSettings) { window.MasrMic.openSettings(); return true; } } catch (e) { /* ignore */ }
  return false;
}
/* نص الآية العثماني من نفس مصدر صفحة القراءة */
function mzAyahText(sn, a) {
  try {
    const T = window.QTEXT;
    if (T && T[sn - 1] && T[sn - 1][a - 1]) return T[sn - 1][a - 1];
  } catch (e) { /* ignore */ }
  return '';
}
/* موجة الصوت: نطلع قمم من التسجيل نفسه ونرسمها */
function mzPeaks(blob, n, cb) {
  n = n || 64;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { cb(null); return; }
    const fr = new FileReader();
    fr.onload = function () {
      const ac = new AC();
      ac.decodeAudioData(fr.result, function (buf) {
        try {
          const ch = buf.getChannelData(0);
          const step = Math.max(1, Math.floor(ch.length / n));
          const out = [];
          for (let i = 0; i < n; i++) {
            let mx = 0;
            const st = i * step;
            for (let j = 0; j < step; j += 8) { const v = Math.abs(ch[st + j] || 0); if (v > mx) mx = v; }
            out.push(mx);
          }
          ac.close();
          cb(out);
        } catch (e) { cb(null); }
      }, function () { cb(null); });
    };
    fr.onerror = function () { cb(null); };
    fr.readAsArrayBuffer(blob);
  } catch (e) { cb(null); }
}
function mzDrawWave(cv, peaks) {
  if (!cv) return;
  const w = cv.width || cv.clientWidth || 300, h = cv.height || 56;
  const ctx = cv.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(200,169,90,0.9)';
  if (!peaks || !peaks.length) return;
  const bw = w / peaks.length;
  for (let i = 0; i < peaks.length; i++) {
    const bh = Math.max(2, Math.min(1, peaks[i]) * (h - 4));
    ctx.fillRect(i * bw + 0.5, (h - bh) / 2, Math.max(1, bw - 1), bh);
  }
}

const MZ = { on: false, sn: 0, a1: 1, a2: 1, reps: 3, round: 0, ay: 1, rec: null, takes: [], note: '', micBlocked: false, micErr: '', peaks: null, level: 0 };
/* ---------- المتابعة التلقائية: محرك Tilawa جوه التطبيق ---------- */
const FA = { on: false, st: 'idle', err: '', last: '', blk: [], keys: [], idx: {}, cur: -1, marks: {}, stats: null };
const MZ_REPS = [1, 3, 5, 10, 20, 0];      /* 0 = مستمر */
const REC_STORE = [];                       /* آخر التسجيلات في الذاكرة */
let mzHere = null;   /* الآية اللي هو واقف عليها دلوقتي في الصفحة */
let mzPick = null;   /* الآية اللي داس عليها عشان يبدأ منها */
function mzTarget() { return mzPick || mzHere; }
function mzSetHere(sn, a) {
  if (!sn || !a) return;
  if (mzHere && mzHere.sn === sn && mzHere.a === a) return;
  mzHere = { sn: sn, a: a };
  if (!MZ.on) mzPaintBar();
}
/* بدء التكرار على طول من آية معيّنة — من غير شيت */
function mzQuick(sn, a) {
  if (!sn || !a) return;
  MZ.sn = sn; MZ.a1 = a; MZ.a2 = a;
  MZ.round = 0; MZ.ay = a; MZ.note = '';
  MZ.on = true;
  mzPick = null;
  ayPlay(sn, a, true);
  mzPaintBar();
}

function mzSheetOpen() { return !!document.getElementById('mzWrap'); }

function mzOpen(sn, a) {
  MZ.sn = sn || MZ.sn || 1;
  if (a) { MZ.a1 = a; MZ.a2 = a; }
  if (!MZ.a1) MZ.a1 = 1;
  if (!MZ.a2) MZ.a2 = MZ.a1;
  let wrap = document.getElementById('mzWrap');
  if (wrap) wrap.parentNode.removeChild(wrap);
  wrap = document.createElement('div');
  wrap.className = 'aywrap';
  wrap.id = 'mzWrap';
  wrap.innerHTML = '<div class="aysheet" id="mzSheet"></div>';
  document.body.appendChild(wrap);
  wrap.addEventListener('click', e => { if (e.target === wrap) mzClose(); });
  mzPaint();
  mzLoadTakes();
  if (!window.QTEXT) {
    try { loadText().then(function () { if (mzSheetOpen()) mzPaint(); }).catch(function () { /* ignore */ }); } catch (e) { /* ignore */ }
  }
}

function mzClose() {
  faStopSilent();
  const w = document.getElementById('mzWrap');
  if (w && w.parentNode) w.parentNode.removeChild(w);
}

function mzPaintBar() {
  const t = document.getElementById('mzBarT');
  if (!t) return;
  const rec = ayRec();
  const ic = document.getElementById('mzBarI');
  if (MZ.on) {
    const rep = MZ.reps ? (qt('تكرار') + ' ' + numUi(Math.min(MZ.round + 1, MZ.reps)) + '/' + numUi(MZ.reps)) : qt('مستمر');
    t.textContent = qt('وضع الحفظ') + ' · ' + rep + ' · ' + rec.name;
    if (ic) ic.textContent = '↻';
  } else {
    const g = mzTarget();
    if (g) {
      t.textContent = qt('وضع الحفظ') + ' · ' + qt('آية') + ' ' + numUi(g.a) + ' · ' + qt('دوس تكرّر');
      if (ic) ic.textContent = '▶';
    } else {
      t.textContent = qt('وضع الحفظ — كرّر وسمّع');
      if (ic) ic.textContent = '↻';
    }
  }
  const b = document.getElementById('mzBar');
  if (b) {
    b.classList.toggle('on', MZ.on);
    b.classList.toggle('pick', !MZ.on && !!mzTarget());
  }
}

function mzPaint() {
  const sheet = document.getElementById('mzSheet');
  if (!sheet) return;
  const sn = MZ.sn, n = ayCount(sn);
  if (MZ.a1 > n) MZ.a1 = n;
  if (MZ.a2 > n) MZ.a2 = n;
  if (MZ.a2 < MZ.a1) MZ.a2 = MZ.a1;
  const rec = ayRec();
  const range = MZ.a1 === MZ.a2 ? (qt('آية') + ' ' + toAr(MZ.a1)) : (qt('آية') + ' ' + toAr(MZ.a1) + ' → ' + toAr(MZ.a2));
  let html = '<div class="ayhead"><h3>' + qt('وضع الحفظ') + '</h3>' +
    '<button class="ayx" id="mzX" type="button" aria-label="إغلاق">✕</button></div>' +
    '<p class="aywhere">' + qt('سورة') + ' ' + SUR[sn].name.replace('سُورَةُ ', '') + ' · ' + range + ' · ' + rec.name + '</p>';
  /* نص الآية جنب التسجيل — نفس نص صفحة القراءة */
  const ayaTxt = mzAyahText(sn, MZ.a1);
  if (ayaTxt) {
    html += '<div class="mzaya" id="mzAya">' + qesc(ayaTxt) + '</div>';
  }

  /* النطاق */
  html += '<div class="mzrow"><span class="mzl">' + qt('من آية') + '</span>' +
    '<button class="mzstep" data-w="a1-1" type="button">−</button>' +
    '<span class="mzv" id="mzA1">' + toAr(MZ.a1) + '</span>' +
    '<button class="mzstep" data-w="a1+1" type="button">+</button>' +
    '<span class="mzl">' + qt('إلى') + '</span>' +
    '<button class="mzstep" data-w="a2-1" type="button">−</button>' +
    '<span class="mzv" id="mzA2">' + toAr(MZ.a2) + '</span>' +
    '<button class="mzstep" data-w="a2+1" type="button">+</button></div>';

  /* عدد التكرارات */
  html += '<div class="mzreps">' + MZ_REPS.map(function (r) {
    const on = MZ.reps === r;
    const label = r ? toAr(r) : '∞';
    return '<button class="mzrep' + (on ? ' on' : '') + '" data-r="' + r + '" type="button">' + label + '</button>';
  }).join('') + '<span class="mzl mzreps-l">' + qt('مرات') + '</span></div>';

  /* التشغيل */
  html += '<div class="ayacts">' +
    (MZ.on
      ? '<button class="aybtn go" id="mzPause" type="button"><span class="ayic">❚❚</span><span>' + qt('إيقاف مؤقت') + '</span></button>'
      : '<button class="aybtn go" id="mzStart" type="button"><span class="ayic">▶</span><span>' + qt('ابدأ التكرار') + '</span></button>') +
    '<button class="aybtn" id="mzReset" type="button">' + qt('من الأول') + '</button>' +
    '</div>';
  if (MZ.note) html += '<p class="mznote">' + qesc(MZ.note) + '</p>';

  /* التسميع */
  html += '<div class="mzsec"><span>' + qt('سمّع صوتك') + '</span></div>' +
    '<div class="ayacts">' +
    '<button class="aybtn' + (MZ.rec ? ' rec' : '') + '" id="mzRec" type="button"><span class="ayic">🎙</span><span>' +
    (MZ.rec ? qt('وقف التسجيل') : qt('سجّل')) + '</span></button>' +
    '<button class="aybtn" id="mzPlayMe" type="button" disabled><span class="ayic">▶</span><span>' + qt('سمّعني نفسي') + '</span></button>' +
    '</div>' +
    '<div class="ayacts">' +
    '<button class="aybtn" id="mzCmp" type="button"' + (MZ.takes.length ? '' : ' disabled') + '><span class="ayic">⇄</span><span>' + qt('قارن بالشيخ') + '</span></button>' +
    '<button class="aybtn" id="mzSheikh" type="button"><span class="ayic">▶</span><span>' + qt('سمّع الشيخ') + '</span></button>' +
    '</div>' +
    (MZ.rec ? '<div class="mzlvlwrap"><div class="mzlvl" id="mzLvl"></div></div>' : '') +
    ((MZ.micBlocked || MZ.micRetry) ? '<div class="ayacts">' +
      '<button class="aybtn" id="mzMicRetry" type="button"><span class="ayic">↻</span><span>' + qt('جرّب تاني') + '</span></button>' +
      (MZ.micBlocked ? '<button class="aybtn" id="mzMicSet" type="button"><span class="ayic">⚙</span><span>' + qt('افتح إعدادات التطبيق') + '</span></button>' : '') +
      '</div>' : '') +
    (MZ.micErr ? '<p class="aynote">' + qt('تشخيص') + ': ' + qesc(MZ.micErr) + '</p>' : '') +
    '<canvas id="mzWave" width="600" height="56" style="width:100%;height:56px;margin:6px 0"></canvas>' +
    '<p class="aynote">' + qt('التسجيل ده من غير متابعة تلقائية — بيسجّل وبيسمّعك انت والشيخ. لو رفضت إذن المايك، التكرار بيفضل شغال والتسجيل بس اللي بيتوقف.') + '</p>';

  /* المتابعة التلقائية */
  html += '<div class="mzsec"><span>' + qt('المتابعة التلقائية') + '</span></div>';
  if (FA.on) {
    html += '<p class="faState" id="faState">' + qesc(faStateText()) + '</p>' +
      '<div class="faStrip" id="faStrip"></div>' +
      '<div class="ayacts"><button class="aybtn rec" id="faStop" type="button"><span class="ayic">■</span><span>' + qt('قف المتابعة') + '</span></button></div>' +
      '<p class="faMsgs" id="faMsgs"></p>' +
      '<p class="aynote">' + qesc(qt('التطبيق بيتبعك كلمة بكلمة ويعلّم الكلمات اللي فاتت أو اتزادت أو اتغلطت. مش بيحكم على التجويد ولا المخارج، وبيغلط أحياناً — مش بديل عن الشيخ.')) + '</p>';
  } else {
    if (FA.last) html += '<p class="mznote">' + qesc(FA.last) + '</p>';
    html += '<div class="ayacts"><button class="aybtn" id="faStart" type="button"><span class="ayic">◎</span><span>' + qt('تابع التلاوة') + '</span></button></div>' +
      '<p class="aynote">' + qesc(qt('التطبيق بيتبعك كلمة بكلمة ويعلّم الكلمات اللي فاتت أو اتزادت أو اتغلطت. مش بيحكم على التجويد ولا المخارج، وبيغلط أحياناً — مش بديل عن الشيخ.')) + '</p>' +
      (FA.err ? '<p class="aynote">' + qesc(FA.err) + '</p>' : '');
  }

  /* التسجيلات */
  html += '<div class="mztakes" id="mzTakes"></div>';
  sheet.innerHTML = html;

  document.getElementById('mzX').addEventListener('click', mzClose);
  sheet.querySelectorAll('.mzstep').forEach(function (b) {
    b.addEventListener('click', function () {
      const w = b.dataset.w;
      /* الشكل: a1+1 / a1-1 / a2+1 / a2-1 — العلامة في النص مش آخر حرف (ده كان بيخلي الزرارين ينقصوا) */
      const d = w.indexOf('+') > 0 ? 1 : -1;
      const k = w.slice(0, 2);
      if (FA.on) faStopSilent();
      if (k === 'a1') { MZ.a1 = Math.min(n, Math.max(1, MZ.a1 + d)); if (MZ.a2 < MZ.a1) MZ.a2 = MZ.a1; }
      else { MZ.a2 = Math.min(n, Math.max(1, MZ.a2 + d)); if (MZ.a2 < MZ.a1) MZ.a1 = MZ.a2; }
      mzPaint();
    });
  });
  /* دوس على الرقم عشان تكتبه بالكيبورد بدل ما تدوس + كتير */
  ['mzA1', 'mzA2'].forEach(function (id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.title = qt('دوس تكتب الرقم');
    el.addEventListener('click', function () {
      if (el.querySelector('input')) return;
      const isA1 = id === 'mzA1';
      const cur = isA1 ? MZ.a1 : MZ.a2;
      const inp = document.createElement('input');
      inp.type = 'number';
      inp.min = '1';
      inp.max = String(n);
      inp.value = String(cur);
      inp.className = 'mzv-in';
      inp.setAttribute('inputmode', 'numeric');
      inp.setAttribute('dir', 'ltr');
      el.textContent = '';
      el.appendChild(inp);
      try { inp.focus(); inp.select(); } catch (e) { /* ignore */ }
      let done = false;
      function apply(commit) {
        if (done || !inp.parentNode) return;
        done = true;
        const v = parseInt(String(inp.value).replace(/[^\d]/g, ''), 10);
        if (commit && v >= 1) {
          if (FA.on) faStopSilent();
          if (isA1) { MZ.a1 = Math.min(n, v); if (MZ.a2 < MZ.a1) MZ.a2 = MZ.a1; }
          else { MZ.a2 = Math.min(n, v); if (MZ.a2 < MZ.a1) MZ.a1 = MZ.a2; }
        }
        mzPaint();
      }
      inp.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') { ev.preventDefault(); apply(true); }
        else if (ev.key === 'Escape') { apply(false); }
      });
      inp.addEventListener('blur', function () { apply(true); });
    });
  });
  sheet.querySelectorAll('.mzrep').forEach(function (b) {
    b.addEventListener('click', function () { MZ.reps = +b.dataset.r; mzPaint(); });
  });
  const st = document.getElementById('mzStart');
  if (st) st.addEventListener('click', function () { mzStart(); mzClose(); });
  const pa = document.getElementById('mzPause');
  if (pa) pa.addEventListener('click', function () { mzPause(); mzPaint(); });
  const rs = document.getElementById('mzReset');
  if (rs) rs.addEventListener('click', function () { MZ.round = 0; MZ.ay = MZ.a1; MZ.note = ''; mzPaint(); });
  const rc = document.getElementById('mzRec');
  if (rc) rc.addEventListener('click', function () { if (MZ.rec) mzRecStop(); else mzRecStart(); });
  const pm = document.getElementById('mzPlayMe');
  if (pm) pm.addEventListener('click', function () { mzPlayTake(MZ.takes[0] && MZ.takes[0].key); });
  const cmp = document.getElementById('mzCmp');
  if (cmp) cmp.addEventListener('click', function () { mzCompare(MZ.takes[0] && MZ.takes[0].key); });
  const sh = document.getElementById('mzSheikh');
  if (sh) sh.addEventListener('click', function () { try { audio.pause(); } catch (e) { /* ignore */ } ayPlay(MZ.sn, MZ.a1, false); });
  const rt = document.getElementById('mzMicRetry');
  if (rt) rt.addEventListener('click', function () { mzRecStart(); });
  const ms = document.getElementById('mzMicSet');
  if (ms) ms.addEventListener('click', function () { if (!mzMicSettings()) { MZ.note = qt('افتح إعدادات التطبيق من إعدادات الموبايل ← التطبيقات ← مصحف مصر ← الأذونات ← المايك'); mzPaint(); } });
  const wave = document.getElementById('mzWave');
  if (wave) mzDrawWave(wave, MZ.peaks || (MZ.takes[0] && MZ.takes[0].peaks) || null);
  faWire();
  faPaint();
  mzPaintTakes();
}


/* ================= المتابعة التلقائية (كلمة بكلمة) =================
   المحرك (Tilawa) شغال native جوه التطبيق وبيسمع من المايك بمعدل 16 كيلو،
   وبيبعت للصفحة الأحداث عن طريق window.MasrTilawaOn. الصفحة بترسم الكلمات
   وبتعلّم اللي فات أو اتزاد أو اتغلط. الصوت مايخرجش من الجهاز خالص. */

function faApi() { try { return window.MasrTilawa || null; } catch (e) { return null; } }

function faAvail() {
  const a = faApi();
  if (!a || !a.available) return false;
  try { return String(a.available()) === '1'; } catch (e) { return false; }
}

function faStateText() {
  if (FA.st === 'prep') return qt('بنجهّز المحرك…');
  if (FA.st === 'err') return FA.err || qt('المحرك ماجاهزش');
  if (FA.st === 'run') return qt('اتكلم — بنتابع معاك');
  if (FA.st === 'done') return qt('خلصت');
  return qt('استنى… بنسمعك');
}

function faErrText(m) {
  const n = (m && m.name) || '';
  const d = (m && m.detail) ? (' (' + m.detail + ')') : '';
  if (n === 'MicrophoneError') return qt('المايك مش جاهز') + d;
  if (n === 'TilawaLoadError') return qt('المحرك ماجاهزش') + d;
  if (n === 'RangeError') return qt('المقطع غلط');
  return qt('المحرك ماجاهزش') + (m && m.msg ? (': ' + m.msg) : '');
}

/* بنقسّم نص الآية لكلمات، ونشيل البسملة من أول السورة لأن المحرك ما بيحسبهاش
   ضمن كلمات الآية (المرجع بتاعه بيبدأ من أول كلمة بعد البسملة). */
function faBuild() {
  FA.blk = []; FA.keys = []; FA.idx = {}; FA.cur = -1; FA.marks = {};
  FA.stats = { wrong: 0, omit: 0, add: 0, skip: 0 };
  const sn = MZ.sn, a1 = MZ.a1, a2 = MZ.a2;
  for (let a = a1; a <= a2; a++) {
    const raw = (mzAyahText(sn, a) || '').trim();
    if (!raw) continue;
    let words = raw.split(/\s+/).filter(Boolean);
    let bas = '';
    if (a === 1 && sn !== 1 && sn !== 9 && words.length > 5) {
      const head = words.slice(0, 4).join(' ');
      if (head.indexOf('بِسْمِ') === 0) { bas = head; words = words.slice(4); }
    }
    const list = [];
    for (let i = 0; i < words.length; i++) {
      const w = { s: sn, a: a, w: i + 1, t: words[i] };
      list.push(w);
      const k = sn + ':' + a + ':' + (i + 1);
      FA.idx[k] = w;
      FA.keys.push(k);
    }
    FA.blk.push({ a: a, basmala: bas, words: list });
  }
}

function faStripHtml() {
  let out = '';
  FA.blk.forEach(function (b) {
    out += '<div class="faAy">';
    if (b.basmala) out += '<div class="faBas">' + qesc(b.basmala) + '</div>';
    b.words.forEach(function (w) {
      out += '<span class="faw" data-k="' + w.s + ':' + w.a + ':' + w.w + '">' + qesc(w.t) + '</span> ';
    });
    out += '</div>';
  });
  return out;
}

function faEl(k) {
  const st = document.getElementById('faStrip');
  if (!st) return null;
  try { return st.querySelector('[data-k="' + k + '"]'); } catch (e) { return null; }
}

function faCur(i) {
  const st = document.getElementById('faStrip');
  if (!st) { FA.cur = i; return; }
  const old = st.querySelector('.faw.cur');
  if (old) old.classList.remove('cur');
  for (let j = 0; j < i; j++) {
    const el = faEl(FA.keys[j]);
    if (el && !el.classList.contains('done')) el.classList.add('done');
  }
  const el = faEl(FA.keys[i]);
  if (el) el.classList.add('cur');
  FA.cur = i;
}

function faMark(id, k, c) {
  const old = FA.marks[id];
  if (old && old.k && old.c && old.c !== c) {
    const e0 = faEl(old.k);
    if (e0) e0.classList.remove(old.c);
  }
  FA.marks[id] = { k: k, c: c };
  const el = faEl(k);
  if (el) el.classList.add(c);
}

function faUnmark(id) {
  const old = FA.marks[id];
  if (!old) return;
  const el = faEl(old.k);
  if (el) el.classList.remove(old.c);
  delete FA.marks[id];
}

function faCount(cls) {
  if (!FA.stats) return;
  if (cls === 'omitted_word') FA.stats.omit++;
  else if (cls === 'added_word') FA.stats.add++;
  else if (cls === 'skipped_passage') FA.stats.skip++;
  else FA.stats.wrong++;
  faMsgs();
}

function faMsgs() {
  const el = document.getElementById('faMsgs');
  if (!el) return;
  const t = [];
  if (FA.stats) {
    if (FA.stats.wrong) t.push(qt('كلمة غلط') + ': ' + numUi(FA.stats.wrong));
    if (FA.stats.omit) t.push(qt('كلمة ناقصة') + ': ' + numUi(FA.stats.omit));
    if (FA.stats.add) t.push(qt('كلمة زيادة') + ': ' + numUi(FA.stats.add));
    if (FA.stats.skip) t.push(qt('مقطع متخطّى') + ': ' + numUi(FA.stats.skip));
  }
  el.textContent = t.length ? t.join(' · ') : (FA.st === 'done' ? qt('مفيش أخطاء ظاهرة') : '');
}

function faSetState(t) {
  const el = document.getElementById('faState');
  if (el) el.textContent = t;
}

function faPaint() {
  const st = document.getElementById('faStrip');
  if (!st) return;
  st.innerHTML = faStripHtml();
  Object.keys(FA.marks).forEach(function (id) {
    const m = FA.marks[id];
    if (m && m.k) { const el = faEl(m.k); if (el) el.classList.add(m.c); }
  });
  if (FA.cur >= 0) faCur(FA.cur);
  faMsgs();
}

function faWire() {
  const a = document.getElementById('faStart');
  if (a) a.addEventListener('click', function () { faStart(); });
  const b = document.getElementById('faStop');
  if (b) b.addEventListener('click', function () { faStop(); });
}

function faStart() {
  if (FA.on) return;
  FA.err = ''; FA.last = ''; FA.st = 'prep'; FA.on = true;
  if (MZ.rec) mzRecStop();
  faBuild();
  mzPaint();
  if (!FA.keys.length) {
    try { loadText().then(function () { if (FA.on) { faBuild(); mzPaint(); } }); } catch (e) { /* ignore */ }
  }
  setTimeout(function () {
    const el = document.getElementById('faStrip');
    if (el && el.scrollIntoView) { try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { el.scrollIntoView(); } }
  }, 150);
  if (!faAvail()) {
    FA.on = false; FA.st = 'err';
    FA.err = qt('المتابعة مش متاحة على الجهاز ده');
    mzPaint();
    return;
  }
  try { faApi().prepare(); } catch (e) {
    FA.st = 'err'; FA.err = qt('المحرك ماجاهزش') + ': ' + (e && e.message ? e.message : '');
    mzPaint();
  }
}

function faStopSilent() {
  if (!FA.on) return;
  FA.on = false; FA.st = 'idle';
  try { const a = faApi(); if (a && a.stop) a.stop(); } catch (e) { /* ignore */ }
}

function faStop() {
  faStopSilent();
  mzPaint();
}

function faSummary() {
  let total = FA.keys.length, bad = 0;
  if (FA.stats) bad = FA.stats.wrong + FA.stats.omit + FA.stats.add + FA.stats.skip;
  if (!total) return '';
  if (!bad) return qt('خلصت') + ' · ' + numUi(total) + ' ' + qt('كلمة') + ' · ' + qt('مفيش أخطاء ظاهرة');
  return qt('خلصت') + ' · ' + numUi(total) + ' ' + qt('كلمة') + ' · ' + qt('خطأ') + ': ' + numUi(bad);
}

function faEvent(e) {
  if (!e || !e.type) return;
  if (e.type === 'position') {
    const ob = e.observed && e.observed[0] && e.observed[0].word;
    const w = ob || e.expected;
    if (!w) return;
    const k = w.surah + ':' + w.ayah + ':' + w.word;
    const i = FA.keys.indexOf(k);
    if (i >= 0) faCur(i);
    return;
  }
  if (e.type === 'checker') {
    const w = e.location || {};
    const k = w.surah + ':' + w.ayah + ':' + w.word;
    if (e.state === 'resolved' || e.state === 'uncertain') { faUnmark(e.id); return; }
    let c = 'bad';
    if (e.errorClass === 'omitted_word') c = 'omit';
    else if (e.errorClass === 'added_word') c = 'add';
    else if (e.errorClass === 'skipped_passage') c = 'skip';
    if (e.state !== 'confirmed') c = 'sus';
    faMark(e.id, k, c);
    if (e.state === 'confirmed') faCount(e.errorClass);
    return;
  }
}

/* اللي التطبيق بيناديه من الجسر */
window.MasrTilawaOn = function (json) {
  let m = null;
  try { m = (typeof json === 'string') ? JSON.parse(json) : json; } catch (e) { return; }
  if (!m || !m.t) return;
  if (m.t === 'load') {
    if (FA.on && m.total) faSetState(qt('بنجهّز المحرك…') + ' ' + numUi(Math.round(m.loaded / m.total * 100)) + '%');
    return;
  }
  if (m.t === 'ready') {
    if (FA.on && FA.st === 'prep') {
      FA.st = 'run';
      faSetState(qt('استنى… بنسمعك'));
      try { faApi().start(MZ.sn, MZ.a1, MZ.a2); } catch (e) {
        FA.st = 'err'; FA.err = qt('المحرك ماجاهزش'); faSetState(FA.err);
      }
    }
    return;
  }
  if (m.t === 'error') {
    FA.err = faErrText(m); FA.st = 'err';
    if (FA.on) {
      FA.on = false;
      FA.last = FA.err;
      faSetState(FA.err);
      if (mzSheetOpen()) mzPaint();
    }
    return;
  }
  if (m.t === 'started') { FA.st = 'run'; faSetState(qt('اتكلم — بنتابع معاك')); return; }
  if (m.t === 'mic') {
    if (m.state === 'open') { faSetState(qt('اتكلم — بنتابع معاك')); return; }
    if (m.state === 'asking') { faSetState(qt('بنستنى إذن المايك…')); return; }
    if (m.state === 'denied') { FA.err = qt('إذن المايك مش ممنوح'); faSetState(FA.err); return; }
    if (m.state === 'error') { FA.err = qt('المايك مش جاهز') + (m.msg ? (': ' + m.msg) : ''); faSetState(FA.err); return; }
    return;
  }
  if (m.t === 'ev') { faEvent(m.e); return; }
  if (m.t === 'ended') {
    FA.st = 'done';
    faSetState(faStateText());
    faMsgs();
    FA.last = faSummary();
    if (mzSheetOpen()) mzPaint();
    return;
  }
};

/* ---------- التكرار ---------- */
function mzStart() {
  faStopSilent();
  MZ.on = true;
  MZ.round = 0;
  MZ.ay = MZ.a1;
  MZ.note = '';
  ayPlay(MZ.sn, MZ.a1, true);
  mzPaintBar();
}

function mzPause() {
  MZ.on = false;
  try { audio.pause(); } catch (e) { /* ignore */ }
  mzPaintBar();
}

function mzStopAll() {
  MZ.on = false;
  MZ.rec = null;
  mzPaintBar();
}

/* بيتنادى من نهاية كل آية في المشغّل. بيرجّع true لو هو اللي بيتحكم */
function mzTick() {
  if (!MZ.on) return false;
  if (MZ.ay < MZ.a2) {
    MZ.ay++;
    ayPlay(MZ.sn, MZ.ay, true);
    mzPaintBar();
    return true;
  }
  MZ.round++;
  if (MZ.reps && MZ.round >= MZ.reps) {
    MZ.on = false;
    MZ.round = 0;
    MZ.ay = MZ.a1;
    MZ.note = qt('خلصت التكرارات — دورك انت تسجّل');
    setPlayerState(MZ.note);
    mzPaintBar();
    if (mzSheetOpen()) mzPaint();
    return true;
  }
  MZ.ay = MZ.a1;
  ayPlay(MZ.sn, MZ.a1, true);
  mzPaintBar();
  if (mzSheetOpen()) mzPaint();
  return true;
}

/* ---------- التسميع ---------- */
async function mzRecStart() {
  faStopSilent();
  MZ.note = '';
  MZ.micBlocked = false;
  MZ.micRetry = false;
  MZ.micErr = '';
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    MZ.note = qt('التسجيل مش متاح على الجهاز ده');
    mzPaint();
    return;
  }
  /* إذن الأندرويد: التطبيق بيطلبه من النظام، وبنستنى لحد ما المستخدم يرد */
  let st = mzMicStatus();
  /* «blocked» قبل ما نسأل أصلاً معناها غالباً إننا لسه ما طلبناش الإذن، فبنسأل مرة
     وبنشوف الرد. لو فضل مقفول بعد السؤال، ساعتها فعلاً مقفول من إعدادات النظام. */
  if (st === 'prompt' || st === 'denied' || (st === 'blocked' && !mzAskedOnce)) {
    if (mzMicAsk()) {
      mzAskedOnce = true;
      MZ.note = qt('بنستنى إذن المايك…');
      mzPaint();
      for (let i = 0; i < 24; i++) {
        await new Promise(function (r) { setTimeout(r, 250); });
        st = mzMicStatus();
        if (st === 'granted' || st === 'blocked') break;
      }
    }
  }
  if (st === 'blocked' || st === 'denied') {
    MZ.micBlocked = true;
    MZ.note = qt('المايك مقفول للتطبيق — افتحه من إعدادات التطبيق وجرّب تاني');
    mzPaint();
    return;
  }
  /* التطبيق عنده مسجّل أصلي: بنسجّل بيه بدل مسار الـWebView اللي بيرجع NotReadableError */
  if (window.MasrRec) {
    let res = '';
    try { res = String(window.MasrRec.start() || ''); } catch (e) { res = 'ERR:' + ((e && e.name) || 'start'); }
    if (res !== 'OK') {
      const nm = res.indexOf('ERR:') === 0 ? res.slice(4) : res;
      MZ.micErr = nm || 'native';
      MZ.micRetry = true;
      MZ.note = qt('التطبيق مش قادر يفتح المايك') + (nm ? ' (' + nm + ')' : '') + ' — ' + qt('جرّب تاني');
      mzPaint();
      return;
    }
    MZ.rec = 'native';
    MZ.note = qt('بنسجّل… اتكلم دلوقتي');
    mzPaint();
    mzPaintBar();
    mzNativeLevelStart();
    return;
  }

  let stream = null;
  /* ناخد المايك لنفسنا الأول ونوقّف التلاوة، عشان مفيش صوت تاني ماسك الجهاز */
  mzMicFocus();
  try { if (window.MasrPlayer && window.MasrPlayer.pause) window.MasrPlayer.pause(); } catch (e) { /* ignore */ }
  try { audio.pause(); } catch (e) { /* ignore */ }
  try {
    stream = await mzOpenStream();
  } catch (e) {
    mzMicUnfocus();
    const nm = (e && e.name) || '';
    MZ.micErr = nm || 'unknown';
    if (nm === 'NotAllowedError' || nm === 'SecurityError' || nm === 'PermissionDeniedError') {
      MZ.micBlocked = true;
      MZ.note = qt('مش مسموح بالمايك — افتح إذن المايك من إعدادات التطبيق');
    } else if (nm === 'NotFoundError' || nm === 'DevicesNotFoundError') {
      MZ.note = qt('مفيش مايك متاح على الجهاز ده');
    } else if (nm === 'NotReadableError' || nm === 'TrackStartError' || nm === 'AbortError') {
      MZ.micRetry = true;
      MZ.note = qt('المايك مش فاضي دلوقتي — اقفل أي تطبيق بيسجّل صوت (مكالمة/تسجيل) وجرّب تاني');
    } else if (nm === 'NotSupportedError') {
      MZ.note = qt('التسجيل مش مدعوم في نسخة النظام دي');
    } else {
      MZ.note = qt('مش قادر أفتح المايك على الجهاز ده');
    }
    mzPaint();
    return;
  }
  /* التسجيل: webm/opus لو مدعوم، وإلا النوع الافتراضي */
  let mr = null;
  try {
    let opts = {};
    try {
      if (window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) {
        opts = { mimeType: 'audio/webm;codecs=opus' };
      }
    } catch (e) { opts = {}; }
    try { mr = new MediaRecorder(stream, opts); } catch (e1) { mr = new MediaRecorder(stream); }
  } catch (e) {
    try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e2) { /* ignore */ }
    MZ.micErr = (e && e.name) || 'recorder';
    MZ.note = qt('التسجيل مش مدعوم في نسخة النظام دي');
    mzPaint();
    return;
  }
  const chunks = [];
  mr.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
  mr.onstop = function () {
    mzLevelStop();
    mzMicUnfocus();
    try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* ignore */ }
    const blob = new Blob(chunks, { type: mr.mimeType || 'audio/webm' });
    if (!blob.size) { MZ.rec = null; MZ.note = qt('التسجيل طلع فاضي — جرّب تاني'); mzPaint(); return; }
    mzPeaks(blob, 64, function (pk) {
      const key = 'rec:' + MZ.sn + ':' + MZ.ay + ':' + Date.now();
      idbPut(key, blob, { kind: 'rec', sn: MZ.sn, a: MZ.ay }).then(function () {
        MZ.takes.unshift({ key: key, sn: MZ.sn, a: MZ.ay, size: blob.size, ts: Date.now(), peaks: pk });
        MZ.peaks = pk;
        MZ.rec = null;
        MZ.note = qt('التسجيل اتحفظ جوه التطبيق — دوس «قارن بالشيخ»');
        mzPaint();
      }).catch(function () {
        MZ.rec = null;
        MZ.note = qt('مش قادر أحفظ التسجيل');
        mzPaint();
      });
    });
  };
  /* الشيخ بيسكت قبل ما نسجّل، عشان صوته ما يتسجّلش مع صوتك */
  try { audio.pause(); } catch (e) { /* ignore */ }
  MZ.on = false;
  mr.start();
  MZ.rec = mr;
  MZ.note = qt('بنسجّل… اتكلم دلوقتي');
  mzPaint();
  mzPaintBar();
  mzLevelStart(stream);
}

/* مؤشر مستوى الصوت أثناء التسجيل */
let mzAC = null, mzAN = null, mzRAF = 0;
function mzLevelStart(stream) {
  mzLevelStop();
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    mzAC = new AC();
    const src = mzAC.createMediaStreamSource(stream);
    mzAN = mzAC.createAnalyser();
    mzAN.fftSize = 512;
    src.connect(mzAN);
    const buf = new Uint8Array(mzAN.fftSize);
    const tick = function () {
      if (!mzAN) return;
      mzAN.getByteTimeDomainData(buf);
      let mx = 0;
      for (let i = 0; i < buf.length; i++) { const v = Math.abs(buf[i] - 128); if (v > mx) mx = v; }
      MZ.level = Math.min(1, mx / 96);
      const bar = document.getElementById('mzLvl');
      if (bar) bar.style.width = Math.round(MZ.level * 100) + '%';
      mzRAF = requestAnimationFrame(tick);
    };
    tick();
  } catch (e) { /* ignore */ }
}
function mzLevelStop() {
  try { if (mzRAF) cancelAnimationFrame(mzRAF); } catch (e) { /* ignore */ }
  mzRAF = 0;
  try { if (mzAC) mzAC.close(); } catch (e) { /* ignore */ }
  mzAC = null; mzAN = null; MZ.level = 0;
}

/* قارن: الشيخ الأول وبعده تسجيلك لنفس الآية */
function mzCompare(key) {
  if (!key) { MZ.note = qt('سجّل الأول وبعدين قارن'); mzPaint(); return; }
  MZ.note = qt('بسمّعك الشيخ… وبعده تسجيلك');
  mzPaint();
  try { audio.pause(); } catch (e) { /* ignore */ }
  ayPlay(MZ.sn, MZ.a1, false);
  let done = false;
  const go = function () {
    if (done) return;
    done = true;
    try { audio.removeEventListener('ended', go); } catch (e) { /* ignore */ }
    clearTimeout(tm);
    MZ.note = qt('دلوقتي تسجيلك');
    mzPaint();
    mzPlayTake(key);
  };
  const tm = setTimeout(go, 20000);
  try { audio.addEventListener('ended', go); } catch (e) { /* ignore */ }
}

function mzRecStop() {
  if (!MZ.rec) return;
  if (MZ.rec === 'native') { mzNativeFinish(false); return; }
  try { MZ.rec.stop(); } catch (e) { MZ.rec = null; mzPaint(); }
}

const REC_AUDIO = (function () {
  let el = document.getElementById('recAudio');
  if (!el) {
    el = document.createElement('audio');
    el.id = 'recAudio';
    el.setAttribute('playsinline', '');
    document.body.appendChild(el);
  }
  return el;
})();
let recUrl = null;

async function mzPlayTake(key) {
  if (!key) return;
  try {
    const row = await idbGet(key);
    if (!row || !row.blob) { MZ.note = qt('التسجيل مش موجود'); mzPaint(); return; }
    if (recUrl) { URL.revokeObjectURL(recUrl); recUrl = null; }
    try { audio.pause(); } catch (e) { /* ignore */ }
    recUrl = URL.createObjectURL(row.blob);
    REC_AUDIO.src = recUrl;
    await REC_AUDIO.play().catch(function () { /* ignore */ });
  } catch (e) { /* ignore */ }
}

function mzLoadTakes() {
  idbAllIdx().then(function (rows) {
    const mine = rows.filter(function (r) { return r.kind === 'rec' && r.sn === MZ.sn; })
      .sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); }).slice(0, 8);
    MZ.takes = mine.map(function (r) { return { key: r.key, sn: r.sn, a: r.a, size: r.size, ts: r.ts }; });
    mzPaintTakes();
  }).catch(function () { /* ignore */ });
}

function mzPaintTakes() {
  const box = document.getElementById('mzTakes');
  if (!box) return;
  const pm = document.getElementById('mzPlayMe');
  if (pm) pm.disabled = !MZ.takes.length;
  if (!MZ.takes.length) { box.innerHTML = ''; return; }
  box.innerHTML = '<div class="mzsec"><span>' + qt('تسجيلاتك') + '</span></div>' +
    MZ.takes.map(function (t, i) {
      return '<div class="mztake"><button class="mztake-p" data-k="' + qesc(t.key) + '" type="button">▶</button>' +
        '<span class="mztake-t">' + qt('آية') + ' ' + toAr(t.a) + ' · ' + fmtTime(Math.round((t.size || 0) / 4000)) + '</span>' +
        '<button class="mztake-d" data-k="' + qesc(t.key) + '" type="button" aria-label="' + qt('امسح') + '">🗑</button></div>';
    }).join('');
  box.querySelectorAll('.mztake-p').forEach(function (b) {
    b.addEventListener('click', function () { mzPlayTake(b.dataset.k); });
  });
  box.querySelectorAll('.mztake-d').forEach(function (b) {
    b.addEventListener('click', function () {
      const k = b.dataset.k;
      idbDeleteKeys([k]).then(function () {
        MZ.takes = MZ.takes.filter(function (t) { return t.key !== k; });
        mzPaintTakes();
      }).catch(function () { /* ignore */ });
    });
  });
}

/* ---------- حماية من كاش قديم بعد التحديث ----------
   لو الصفحة اللي شغالة أقدم من نسخة التطبيق المثبتة (يعني الـService Worker
   خدم نسخة قديمة من app.js)، بنمسح الكاشات ونسجّل الـSW من جديد ونعمل
   reload مرة واحدة بس. على الموقع مفيش MasrUpdate فالحماية دي مش بتشتغل. */
(function verGuard() {
  try {
    const nat = (window.MasrUpdate && typeof window.MasrUpdate.current === 'function')
      ? String(window.MasrUpdate.current() || '') : '';
    if (!nat || !APP_VER || nat === APP_VER) return;
    const a = APP_VER.split('.').map(Number), b = nat.split('.').map(Number);
    let older = false;
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const x = a[i] || 0, y = b[i] || 0;
      if (x < y) { older = true; break; }
      if (x > y) break;
    }
    if (!older) return;
    try { if (sessionStorage.getItem('quran-verfix') === nat) return; sessionStorage.setItem('quran-verfix', nat); } catch (e) { }
    Promise.resolve().then(function () {
      const jobs = [];
      if (window.caches) jobs.push(caches.keys().then(function (ks) {
        return Promise.all(ks.map(function (k) { return caches.delete(k); }));
      }).catch(function () { }));
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
        jobs.push(navigator.serviceWorker.getRegistrations().then(function (rs) {
          return Promise.all(rs.map(function (r) { return r.unregister(); }));
        }).catch(function () { }));
      }
      Promise.all(jobs).then(function () { location.reload(); }).catch(function () { location.reload(); });
    });
  } catch (e) { /* ignore */ }
})();

})();
