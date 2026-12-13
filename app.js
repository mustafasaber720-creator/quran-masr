(() => {
'use strict';

const D = window.QURAN;
const AR = '٠١٢٣٤٥٦٧٨٩';
const toAr = v => String(v).replace(/[0-9]/g, d => AR[+d]);
const COLL = new Intl.Collator('ar', { sensitivity: 'base' });
const sortKey = n => n.replace(/^ال/, '').trim();
D.reciters.sort((a, b) => COLL.compare(sortKey(a.name), sortKey(b.name)));
const SUR = {};
D.surahs.forEach(s => { SUR[s.n] = s; });
const pad3 = n => String(n).padStart(3, '0');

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
  search: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/></svg>'
};
function ayahWord(n) {
  if (n === 1) return 'آية واحدة';
  if (n === 2) return 'آيتان';
  if (n >= 3 && n <= 10) return toAr(n) + ' آيات';
  return toAr(n) + ' آية';
}

/* ---------------- player ---------------- */
const audio = document.getElementById('audio');
const playerEl = document.getElementById('player');
let cur = null;               // {rid, mi, sn}
let queue = [];               // surah numbers
let qIdx = -1;
let scrubbing = false;

function urlOf(rid, mi, sn) {
  const m = D.reciters.find(r => r.id === rid).moshaf[mi];
  return m.tmpl ? m.tmpl.replace('{s3}', pad3(sn)).replace('{s}', sn) : m.server + pad3(sn) + '.mp3';
}

function play(rid, mi, sn) {
  const rec = D.reciters.find(r => r.id === rid);
  if (!rec) return;
  const m = rec.moshaf[mi];
  if (!cur || cur.rid !== rid || cur.mi !== mi) queue = m.surahs.slice();
  qIdx = queue.indexOf(sn);
  cur = { rid: rid, mi: mi, sn: sn };

  audio.src = urlOf(rid, mi, sn);
  playerEl.hidden = false;
  document.getElementById('pSurah').textContent = 'سورة ' + SUR[sn].name;
  document.getElementById('pReciter').textContent = rec.name;
  document.getElementById('pCur').textContent = '٠:٠٠';
  document.getElementById('pDur').textContent = '٠:٠٠';
  setPlayerState('بيتشغّل من النت');
  markPlaying();
  updateMediaSession(rec, sn);
  audio.play().catch(() => { setPlayerState('دوس تشغيل ▶'); });
}

function nextTrack(dir) {
  if (!cur) return;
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
audio.addEventListener('pause', () => { document.getElementById('pPlay').innerHTML = ICON.play; });
audio.addEventListener('playing', () => { setPlayerState('بيتشغّل من النت'); });
audio.addEventListener('ended', () => { nextTrack(1); });
audio.addEventListener('error', () => {
  if (!cur) return;
  setPlayerState('مفيش نت أو السورة مش متاحة — جرّب تاني');
});

document.getElementById('pPlay').addEventListener('click', () => {
  if (!cur) return;
  if (audio.paused) audio.play(); else audio.pause();
});
document.getElementById('pNext').addEventListener('click', () => nextTrack(1));
document.getElementById('pPrev').addEventListener('click', () => nextTrack(-1));
document.getElementById('pClose').addEventListener('click', () => {
  audio.pause();
  playerEl.hidden = true;
  document.querySelectorAll('.surah.playing').forEach(el => el.classList.remove('playing'));
});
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
let view = 'home';
let currentRid = null, currentMi = 0;
let tab = 'eg';
try { const t = localStorage.getItem('quran-tab'); if (t === 'eg' || t === 'ar') tab = t; } catch (e) { /* ignore */ }
const tabList = () => D.reciters.filter(r => (r.region || 'eg') === tab);

function recRow(r) {
  const m = r.moshaf[r.default];
  const initial = r.name.replace(/^(الشيخ|القارئ)\s+/, '').charAt(0);
  return '<a class="rec" href="#/r/' + r.id + '">' +
    '<span class="rec-badge">' + initial + '</span>' +
    '<span class="rec-body"><span class="rec-name">' + r.name +
    (r.deceased ? ' <span class="tag dead">رحمه الله</span>' : '') + '</span>' +
    '<span class="rec-meta"><span>' + m.name + '</span></span></span>' +
    '<span class="chev">‹</span></a>';
}

function renderHome() {
  view = 'home';
  currentRid = null;
  const list = tabList();
  const isEg = tab === 'eg';
  app.innerHTML =
    '<header class="brand"><div><h1 class="brand-title">مصحف <span>مصر</span></h1>' +
    '<p class="brand-sub">' + toAr(list.length) + (isEg ? ' قارئًا مصريًا' : ' قارئًا عربيًا') + ' · تلاوات كاملة</p></div></header>' +
    '<div class="orn"></div>' +
    '<div class="tabs" role="tablist">' +
    '<button class="tab' + (isEg ? ' on' : '') + '" data-tab="eg" role="tab">مصر</button>' +
    '<button class="tab' + (isEg ? '' : ' on') + '" data-tab="ar" role="tab">العرب</button>' +
    '</div>' +
    '<div class="search"><span class="mag">' + ICON.search + '</span><input id="q" type="search" placeholder="دوّر على قارئ" autocomplete="off" aria-label="بحث عن قارئ"></div>' +
    '<div class="list" id="recList">' + list.map(recRow).join('') + '</div>' +
    '<p class="foot">الصوت من <a href="https://mp3quran.net" target="_blank" rel="noopener">mp3quran.net</a><br>' +
    'أسماء السور وعدد الآيات من <a href="https://alquran.cloud" target="_blank" rel="noopener">alquran.cloud</a></p>';

  app.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => {
    tab = b.dataset.tab;
    try { localStorage.setItem('quran-tab', tab); } catch (e) { /* ignore */ }
    renderHome();
    window.scrollTo(0, 0);
  }));

  const q = document.getElementById('q');
  q.addEventListener('input', () => {
    const v = norm(q.value);
    const filtered = list.filter(r => !v || norm(r.name).indexOf(v) >= 0);
    document.getElementById('recList').innerHTML = filtered.length ? filtered.map(recRow).join('') : '<div class="empty">مفيش قارئ بالاسم ده</div>';
  });
}

function markPlaying() {
  document.querySelectorAll('.surah').forEach(el => {
    const on = cur && +el.dataset.rid === cur.rid && +el.dataset.mi === cur.mi && +el.dataset.sn === cur.sn;
    el.classList.toggle('playing', !!on);
  });
}

function renderReciter(rid, mi) {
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
    const size = mi === r.default ? D.sizes[rid + ':' + sn] : 0;
    return '<button class="surah' + (cur && cur.rid === rid && cur.mi === mi && cur.sn === sn ? ' playing' : '') +
      '" data-rid="' + rid + '" data-mi="' + mi + '" data-sn="' + sn + '" type="button">' +
      '<span class="snum">' + toAr(sn) + '</span>' +
      '<span class="sbody"><span class="sname">' + s.name + '</span>' +
      '<span class="smeta">' + ayahWord(s.ayahs) + ' · ' + s.type + (size ? ' · ' + fmtBytes(size) : '') + '</span></span>' +
      '</button>';
  }).join('');

  app.innerHTML =
    '<div class="topbar"><button class="back" id="back" aria-label="رجوع">→</button>' +
    '<div><h2 class="page-title">' + r.name + '</h2>' +
    '<p class="page-sub">' + toAr(m.surahs.length) + ' سورة · ' + m.name + (total ? ' · ' + fmtBytes(total) : '') +
    (r.deceased ? ' · رحمه الله' : '') + '</p>' +
    '</div></div>' +
    chips + '<div class="list">' + rows + '</div>';

  document.getElementById('back').addEventListener('click', () => { location.hash = '#/'; });

  app.querySelectorAll('.chip').forEach(c => c.addEventListener('click', () => {
    location.hash = '#/r/' + rid + '/' + c.dataset.mi;
  }));

  app.querySelectorAll('.surah').forEach(row => {
    row.addEventListener('click', () => play(rid, mi, +row.dataset.sn));
  });
}

/* ---------------- router ---------------- */
function route() {
  const h = location.hash || '#/';
  const m = h.match(/^#\/r\/(\d+)(?:\/(\d+))?/);
  if (m) renderReciter(+m[1], m[2] != null ? +m[2] : null);
  else renderHome();
}
window.addEventListener('hashchange', route);

/* ---------------- boot ---------------- */
route();
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
})();
