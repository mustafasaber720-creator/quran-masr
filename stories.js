/* قصص الأنبياء والسيرة النبوية: قراءة واستماع.
   قسمين مستقلين بنفس الشاشات: قايمة فصول، فصل للقراءة، وشاشة تنزيل الصوت.
   النص جاي من stories/*.json جوه التطبيق، والصوت من إصدارات GitHub (qisas-audio و sirah-audio).
   رابط التنزيل المباشر من جيت هاب ما بيسمحش للصفحة تحمّله (مفيش CORS)، فالحفظ على التليفون
   بيتم من الجزء الأصلي MasrStories، والتشغيل بيتم من الجزء الأصلي MasrPlayer. */
(function () {
  'use strict';
  const A = window.MasrApp;
  if (!A) return;
  const app = A.app, audio = A.audio, playerEl = A.playerEl, NATIVE = A.NATIVE, toAr = A.toAr;
  const measureBottomPad = A.measureBottomPad;

  const BASE = 'https://github.com/mustafasaber720-creator/quran-masr/releases/download/';
  const API = 'https://api.github.com/repos/mustafasaber720-creator/quran-masr/releases/';
  const LICENCE = 'https://creativecommons.org/licenses/by-nc-sa/4.0/';

  const PROV_COMMON_AR = 'رقمنة النص: مدونة OpenITI، بترخيص CC BY-NC-SA 4.0: النسبة للمؤلف والطبعة والرقمنة، ولا استخدام تجاري، والمشتقات تُشارَك بالترخيص نفسه. الصوت سرد صوتي مُولَّد آليًا لهذا التطبيق، وليس تلاوة بشرية.';
  const PROV_COMMON_EN = 'Digitisation: the OpenITI corpus, licensed CC BY-NC-SA 4.0: credit the author, edition and digitisation; no commercial use; derivatives share the same licence. The audio is a synthetic narration generated for this app. It is not a human recitation.';

  const SEC = {
    qisas: {
      key: 'qisas', hash: '#/qisas', title: 'قصص الأنبياء', json: 'stories/qisas.json',
      tag: 'qisas-audio', relId: 481636741, parts: false,
      sub: 'ابن كثير · من آدم إلى عيسى عليهم السلام',
      names: { 11: 'يعقوب ويوسف' },
      groups: { main: 'الأنبياء', extra: 'فصول أخرى' },
      provAr: 'نص «قصص الأنبياء» لابن كثير (ت ٧٧٤هـ)، عن طبعة تحقيق د. مصطفى عبد الواحد، دار التأليف، القاهرة، ١٩٦٨م، من المكتبة الشاملة (كتاب ٩٣٢) عبر مدونة OpenITI. ' + PROV_COMMON_AR + ' النص يُنقل كما طُبع، وفيه روايات ينبّه ابن كثير نفسه إلى ضعفها.',
      provEn: 'Text: "Qisas al-Anbiya" by Ibn Kathir (d. 774 AH), from the edition edited by Dr. Mustafa Abd al-Wahid (Dar al-Ta\'lif, Cairo, 1968), Shamela book 932, via the OpenITI corpus. ' + PROV_COMMON_EN + ' The text is passed on as printed and contains reports that Ibn Kathir himself marks as weak.'
    },
    sirah: {
      key: 'sirah', hash: '#/sirah', title: 'السيرة النبوية', json: 'stories/sirah.json',
      tag: 'sirah-audio', relId: 482121812, parts: true,
      sub: 'ابن هشام · من النسب إلى الوفاة',
      names: {}, groups: null,
      provAr: 'نص «السيرة النبوية» لابن هشام (ت ٢١٣هـ)، عن طبعة مصطفى السقا وإبراهيم الأبياري وعبد الحفيظ الشلبي، مصطفى البابي الحلبي، مصر، الطبعة الثانية ١٩٥٥م، من المكتبة الشاملة (كتاب ٢٣٨٣٣) عبر مدونة OpenITI. العناوين الفرعية بين الأقواس في السيرة من وضع محققي طبعة السقا، وقد حُذفت من نص التطبيق ومن السرد الصوتي، وبعضها ما زال مسموعًا في الفصول الواحد والأربعين الأولى لأنها سُجّلت قبل هذا القرار. ' + PROV_COMMON_AR + ' النص يُنقل كما طُبع، وفيه روايات ينبّه العلماء إلى ضعفها.',
      provEn: 'Text: "al-Sira al-Nabawiyya" by Ibn Hisham (d. 213 AH), from the edition of Mustafa al-Saqqa, Ibrahim al-Abyari and Abd al-Hafiz al-Shalabi (Mustafa al-Babi al-Halabi, Egypt, 2nd ed., 1955), Shamela book 23833, via the OpenITI corpus. The parenthetical sub-headings in the sirah are the editors\' own, from the al-Saqqa edition. They are omitted from this app\'s text and narration; some are still audible in the audio of the first forty-one chapters, which was narrated before this decision. ' + PROV_COMMON_EN + ' The text is passed on as printed and contains reports that scholars mark as weak.'
    }
  };

  const DATA = {};          // key -> chapters
  const PARTS = {};         // sirah: chapter -> parts
  let AVAIL = {};           // key -> { 'NN.mp3': bytes }
  let AVAIL_LOADED = {};    // key -> bool
  const NAT = (typeof window.MasrStories !== 'undefined') ? window.MasrStories : null;
  let dlTimer = null;

  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pad = (n, w) => String(n).padStart(w, '0');
  const mb = b => (b / 1048576 < 10 ? (b / 1048576).toFixed(1) : Math.round(b / 1048576)) + ' ميجا';
  const readMin = w => Math.max(1, Math.round(w / 180));

  /* ---------- data ---------- */
  async function loadSection(sec) {
    if (DATA[sec.key]) return DATA[sec.key];
    const r = await fetch('./' + sec.json);
    if (!r.ok) throw new Error('load ' + sec.json);
    DATA[sec.key] = await r.json();
    if (sec.parts && !PARTS.loaded) {
      try {
        const pr = await fetch('./stories/sirah-parts.json');
        Object.assign(PARTS, await pr.json());
      } catch (e) { /* every chapter is one part */ }
      PARTS.loaded = true;
    }
    return DATA[sec.key];
  }
  function chTitle(sec, ch) { return sec.names[ch.order] || ch.name_ar; }
  function chFiles(sec, ch) {
    if (!sec.parts) return [pad(ch.order, 2) + '.mp3'];
    const n = +PARTS[ch.order] || 1, out = [];
    for (let i = 1; i <= n; i++) out.push(pad(ch.order, 3) + '-' + pad(i, 2) + '.mp3');
    return out;
  }
  const idOf = (sec, f) => sec.key + '-' + f.replace(/\.mp3$/, '');
  const urlOf = (sec, f) => BASE + sec.tag + '/' + f;

  /* which files are published: GitHub lists the release's assets with their sizes.
     Cached for twenty minutes; offline it falls back to the last list it saw. */
  async function loadAvail(sec, force) {
    const k = 'stories-avail-' + sec.key;
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { saved = null; }
    if (saved && !AVAIL[sec.key]) AVAIL[sec.key] = saved.m;
    if (!force && saved && Date.now() - saved.t < 20 * 60 * 1000) { AVAIL_LOADED[sec.key] = true; return AVAIL[sec.key]; }
    try {
      const m = {};
      for (let page = 1; page <= 6; page++) {
        const r = await fetch(API + sec.relId + '/assets?per_page=100&page=' + page);
        if (!r.ok) throw new Error('api ' + r.status);
        const list = await r.json();
        list.forEach(a => { if (/\.mp3$/.test(a.name) && a.state === 'uploaded') m[a.name] = a.size; });
        if (list.length < 100) break;
      }
      AVAIL[sec.key] = m;
      AVAIL_LOADED[sec.key] = true;
      try { localStorage.setItem(k, JSON.stringify({ t: Date.now(), m: m })); } catch (e) { /* ignore */ }
    } catch (e) {
      if (!AVAIL[sec.key]) AVAIL[sec.key] = {};
    }
    return AVAIL[sec.key];
  }
  function chAudio(sec, ch) {
    const av = AVAIL[sec.key] || {};
    const files = chFiles(sec, ch);
    const have = files.filter(f => av[f]);
    return { files: files, ready: have.length === files.length, bytes: have.reduce((s, f) => s + av[f], 0) };
  }
  function savedMap(sec) {
    if (!NAT) return {};
    try { return JSON.parse(NAT.list(sec.key + '-') || '{}'); } catch (e) { return {}; }
  }

  /* ---------- screens ---------- */
  function shell(sec, inner, backHash, title, subtitle) {
    app.innerHTML =
      '<div class="topbar"><button class="back" id="back" aria-label="رجوع">→</button>' +
      '<div><h2 class="page-title">' + esc(title) + '</h2>' +
      '<p class="page-sub">' + esc(subtitle) + '</p></div></div>' + inner;
    document.getElementById('back').addEventListener('click', () => { location.hash = backHash; });
    requestAnimationFrame(measureBottomPad);
  }
  function provHtml(sec) {
    return '<div class="stprov" data-no-i18n><b>مصدر النص</b><p>' + esc(sec.provAr) + '</p>' +
      '<p dir="ltr" class="stprov-en">' + esc(sec.provEn) + '</p>' +
      '<p><a href="' + LICENCE + '" target="_blank" rel="noopener">CC BY-NC-SA 4.0</a></p></div>';
  }
  function lastKey(sec) { return 'stories-last-' + sec.key; }

  async function renderList(sec) {
    A.setView('stories');
    shell(sec, '<div class="empty">بيحمّل…</div>', '#/', sec.title, sec.sub);
    let data;
    try { data = await loadSection(sec); } catch (e) {
      document.querySelector('.empty').textContent = 'مش قادر يفتح النص. جرّب تاني.';
      return;
    }
    await loadAvail(sec, false);
    if (location.hash.indexOf(sec.hash) !== 0) return;
    const saved = savedMap(sec);
    let lastOrder = 0;
    try { lastOrder = +localStorage.getItem(lastKey(sec)) || 0; } catch (e) { lastOrder = 0; }
    let html = '';
    const resume = lastOrder && data.find(c => c.order === lastOrder);
    if (resume) {
      html += '<a class="stresume" href="' + sec.hash + '/' + resume.order + '"><span>كمّل من</span><b>' + esc(chTitle(sec, resume)) + '</b></a>';
    }
    html += '<a class="stdl" href="' + sec.hash + '/dl"><span>نزّل الصوت</span><span class="stdl-s" id="stdlS"></span></a>';
    let lastGroup = null;
    /* في قصص الأنبياء الفصول الأخرى في الآخر، وباقي الترتيب زي الكتاب */
    const ordered = sec.groups ? data.slice().sort((x, y) => (x.group === 'extra') - (y.group === 'extra') || x.order - y.order) : data;
    ordered.forEach(ch => {
      const g = sec.groups ? (sec.groups[ch.group] || ch.group) : ch.group;
      if (g !== lastGroup) { html += '<h3 class="stgroup">' + esc(g) + '</h3>'; lastGroup = g; }
      const a = chAudio(sec, ch);
      const have = a.files.every(f => saved[idOf(sec, f)]);
      const st = a.ready ? (have ? 'محفوظ ✓' : 'صوت') : 'التسجيل لسه جاري';
      html += '<a class="srow strow' + (a.ready ? '' : ' nosnd') + '" href="' + sec.hash + '/' + ch.order + '">' +
        '<span class="snum">' + toAr(ch.order) + '</span>' +
        '<span class="sbody"><span class="sname">' + esc(chTitle(sec, ch)) + '</span>' +
        '<span class="smeta">' + toAr(readMin(ch.word_count)) + ' دقيقة قراءة · ' + st + '</span></span>' +
        '<span class="chev">‹</span></a>';
    });
    html += provHtml(sec);
    shell(sec, '<div class="list">' + html + '</div>', '#/', sec.title, sec.sub);
    const ready = data.filter(ch => chAudio(sec, ch).ready).length;
    const s = document.getElementById('stdlS');
    if (s) s.textContent = toAr(ready) + ' من ' + toAr(data.length) + ' فصل مسجّل';
    if (window.MOSHAF_LANG && window.MOSHAF_LANG.pass) window.MOSHAF_LANG.pass(app);
  }

  function fontSize() { try { return Math.min(30, Math.max(15, +localStorage.getItem('stories-fs') || 19)); } catch (e) { return 19; } }
  function setFont(px) { try { localStorage.setItem('stories-fs', String(px)); } catch (e) { /* ignore */ } }
  let posTimer = null;

  async function renderChapter(sec, order) {
    A.setView('storychapter');
    A.hideTabbar();
    let data;
    try { data = await loadSection(sec); } catch (e) { location.hash = sec.hash; return; }
    const ch = data.find(c => c.order === order);
    if (!ch) { location.hash = sec.hash; return; }
    await loadAvail(sec, false);
    if (location.hash !== sec.hash + '/' + order) return;
    const a = chAudio(sec, ch);
    const saved = savedMap(sec);
    const have = a.ready && a.files.every(f => saved[idOf(sec, f)]);
    const playing = !!(A.cur && A.cur.story === sec.key + ':' + order);
    const paras = ch.body.split(/\n\n+/).filter(p => p.trim());
    const prev = data.find(c => c.order === order - 1), next = data.find(c => c.order === order + 1);
    let audioRow;
    if (a.ready) {
      audioRow = '<button class="playset' + (playing ? ' on' : '') + '" id="stPlay" type="button"><span class="ps-ico">▶</span><span>اسمع الفصل' +
        (a.files.length > 1 ? ' (' + toAr(a.files.length) + ' أجزاء)' : '') + '</span></button>' +
        '<p class="stnote">' + mb(a.bytes) + (have ? ' · محفوظ على تليفونك ✓' : ' · بيتشغّل من النت') + '</p>';
    } else {
      audioRow = '<div class="playset nosnd" id="stPlay" aria-disabled="true"><span class="ps-ico">⏳</span><span>التسجيل لسه جاري، هيظهر هنا أول ما يخلص</span></div>';
    }
    shell(sec,
      audioRow +
      '<div class="stbar"><button class="chip" id="fsM" type="button" aria-label="تصغير الخط">أ−</button>' +
      '<button class="chip" id="fsP" type="button" aria-label="تكبير الخط">أ+</button></div>' +
      '<div class="stxt" id="stTxt" style="font-size:' + fontSize() + 'px">' + paras.map(p => '<p>' + esc(p) + '</p>').join('') + '</div>' +
      '<div class="stnav">' +
      (prev ? '<a class="chip" href="' + sec.hash + '/' + prev.order + '">‹ ' + esc(chTitle(sec, prev)) + '</a>' : '<span></span>') +
      (next ? '<a class="chip" href="' + sec.hash + '/' + next.order + '">' + esc(chTitle(sec, next)) + ' ›</a>' : '<span></span>') +
      '</div>',
      sec.hash, chTitle(sec, ch), toAr(readMin(ch.word_count)) + ' دقيقة قراءة · ' + sec.title);
    try { localStorage.setItem(lastKey(sec), String(order)); } catch (e) { /* ignore */ }
    /* مكانه في الفصل بيتحفظ، ويرجعله لما يفتحه تاني */
    const pk = 'stories-pos-' + sec.key + '-' + order;
    let y = 0;
    try { y = +localStorage.getItem(pk) || 0; } catch (e) { y = 0; }
    if (y > 0) requestAnimationFrame(() => window.scrollTo(0, y));
    else window.scrollTo(0, 0);
    if (posTimer) { window.removeEventListener('scroll', posTimer); posTimer = null; }
    let tmo = null;
    posTimer = () => {
      clearTimeout(tmo);
      tmo = setTimeout(() => {
        if (A.getView() !== 'storychapter') return;
        try { localStorage.setItem(pk, String(Math.round(window.scrollY))); } catch (e) { /* ignore */ }
      }, 400);
    };
    window.addEventListener('scroll', posTimer, { passive: true });
    const txt = document.getElementById('stTxt');
    document.getElementById('fsM').addEventListener('click', () => { const v = Math.max(15, fontSize() - 2); setFont(v); txt.style.fontSize = v + 'px'; });
    document.getElementById('fsP').addEventListener('click', () => { const v = Math.min(30, fontSize() + 2); setFont(v); txt.style.fontSize = v + 'px'; });
    const pb = document.getElementById('stPlay');
    if (a.ready) pb.addEventListener('click', () => playChapter(sec, ch));
    if (window.MOSHAF_LANG && window.MOSHAF_LANG.pass) window.MOSHAF_LANG.pass(app);
  }

  /* ---------- playback ---------- */
  let webQ = null;     // {files, idx, sec, ch} when the page plays it itself
  function sourcesFor(sec, files) {
    return files.map(f => {
      let p = '';
      if (NAT) { try { p = NAT.path(idOf(sec, f)) || ''; } catch (e) { p = ''; } }
      return p || urlOf(sec, f);
    });
  }
  function playChapter(sec, ch) {
    const a = chAudio(sec, ch);
    if (!a.ready) return;
    A.prepStory(sec.key + ':' + ch.order);
    const title = chTitle(sec, ch);
    const titles = a.files.map((f, i) => title + (a.files.length > 1 ? ' — الجزء ' + (i + 1) : ''));
    const sources = sourcesFor(sec, a.files);
    playerEl.hidden = false;
    requestAnimationFrame(measureBottomPad);
    document.getElementById('pSurah').textContent = titles[0];
    document.getElementById('pReciter').textContent = sec.title + ' · سرد صوتي آلي';
    document.getElementById('pCur').textContent = '٠:٠٠';
    document.getElementById('pDur').textContent = '٠:٠٠';
    A.setPlayerState(sources[0].indexOf('http') === 0 ? 'بيتشغّل من النت' : 'محفوظ على تليفونك ✓');
    const pb = document.getElementById('stPlay');
    if (pb) pb.classList.add('on');
    if (NATIVE) {
      try {
        window.MasrPlayer.playQueue(JSON.stringify(titles), JSON.stringify(sources), 0, sec.title);
        A.nativeStarted();
        return;
      } catch (e) { /* fall through to the page player */ }
    }
    webQ = { files: a.files, idx: 0, sec: sec, ch: ch, sources: sources, titles: titles };
    audio.src = sources[0];
    audio.play().catch(() => A.setPlayerState('دوس تشغيل ▶'));
  }
  audio.addEventListener('ended', () => {
    if (!A.cur || !A.cur.story || !webQ) return;
    if (webQ.idx + 1 < webQ.sources.length) {
      webQ.idx++;
      audio.src = webQ.sources[webQ.idx];
      document.getElementById('pSurah').textContent = webQ.titles[webQ.idx];
      audio.play().catch(() => { });
    } else {
      webQ = null;
      A.closePlayer();
    }
  });

  /* ---------- download screen ---------- */
  function stopPoll() { if (dlTimer) { clearInterval(dlTimer); dlTimer = null; } }

  async function renderDownload(sec) {
    A.setView('storydl');
    stopPoll();
    shell(sec, '<div class="empty">بيحمّل…</div>', sec.hash, 'نزّل الصوت', sec.title);
    let data;
    try { data = await loadSection(sec); } catch (e) { location.hash = sec.hash; return; }
    await loadAvail(sec, true);
    if (location.hash !== sec.hash + '/dl') return;
    const av = AVAIL[sec.key] || {};
    const files = [];
    data.forEach(ch => chFiles(sec, ch).forEach(f => { if (av[f]) files.push(f); }));
    const totalChapters = data.length;
    const readyChapters = data.filter(ch => chAudio(sec, ch).ready).length;
    const body = () => {
      const saved = savedMap(sec);
      const left = files.filter(f => !saved[idOf(sec, f)]);
      const leftBytes = left.reduce((s, f) => s + av[f], 0);
      const savedBytes = files.filter(f => saved[idOf(sec, f)]).reduce((s, f) => s + av[f], 0);
      return { saved, left, leftBytes, savedBytes };
    };
    const b0 = body();
    shell(sec,
      '<div class="stprov stlic" data-no-i18n><p>رخصة النص والصوت: <a href="' + LICENCE + '" target="_blank" rel="noopener">CC BY-NC-SA 4.0</a> · النص من مدونة OpenITI · الصوت سرد آلي مُولَّد لهذا التطبيق. مجاني، بدون استخدام تجاري.</p></div>' +
      '<div class="stdlbox">' +
      '<p>' + toAr(readyChapters) + ' من ' + toAr(totalChapters) + ' فصل مسجّل' + (readyChapters < totalChapters ? '، والباقي لسه جاري تسجيله' : '') + '.</p>' +
      '<p id="stdlInfo"></p>' +
      '<div class="stprog" id="stProg" hidden><span id="stBar"></span></div>' +
      '<p class="stnote" id="stState"></p>' +
      (NAT
        ? '<button class="playset" id="stGo" type="button"><span class="ps-ico">⤓</span><span id="stGoT"></span></button>' +
          '<button class="rprev" id="stStop" type="button" hidden>وقّف التنزيل</button> ' +
          '<button class="rprev" id="stDel" type="button">امسح الصوت المحمّل</button>'
        : '<p class="stnote">التنزيل عشان تسمع من غير نت متاح في التطبيق على الأندرويد. من الموقع بيتشغّل من النت.</p>') +
      '</div>' + provHtml(sec),
      sec.hash, 'نزّل الصوت', sec.title);
    const info = document.getElementById('stdlInfo');
    const paint = () => {
      const b = body();
      info.textContent = 'المحمّل: ' + (b.savedBytes ? mb(b.savedBytes) : 'لا شيء') + ' · المتبقي للتنزيل: ' + (b.leftBytes ? mb(b.leftBytes) + ' (' + toAr(b.left.length) + ' ملف)' : 'لا شيء');
      const t = document.getElementById('stGoT');
      if (t) t.textContent = b.left.length ? 'نزّل الصوت (' + mb(b.leftBytes) + ')' : 'كل الصوت المسجّل محمّل ✓';
      const g = document.getElementById('stGo');
      if (g) g.disabled = !b.left.length;
    };
    paint();
    if (!NAT) return;
    const go = document.getElementById('stGo'), stop = document.getElementById('stStop'), del = document.getElementById('stDel');
    const prog = document.getElementById('stProg'), bar = document.getElementById('stBar'), st = document.getElementById('stState');
    const poll = () => {
      let s = {};
      try { s = JSON.parse(NAT.state() || '{}'); } catch (e) { s = {}; }
      const mine = Object.keys(s).filter(k => k.indexOf(sec.key + '-') === 0);
      const running = mine.filter(k => s[k][2] === 0);
      const failed = mine.filter(k => s[k][2] === 2).length;
      const b = body();
      if (running.length) {
        const doneBytes = b.savedBytes + running.reduce((x, k) => x + s[k][0], 0);
        const all = files.reduce((x, f) => x + av[f], 0);
        prog.hidden = false;
        bar.style.width = Math.min(100, Math.round(doneBytes / all * 100)) + '%';
        st.textContent = 'بيتنزّل… ' + mb(doneBytes) + ' من ' + mb(all);
        stop.hidden = false; go.disabled = true;
      } else {
        stop.hidden = true;
        if (b.left.length === 0) { prog.hidden = true; st.textContent = ''; }
        else if (failed) { st.textContent = 'في ' + toAr(failed) + ' ملف ما نزلش (النت؟). دوس نزّل تاني وهيكمّل الباقي.'; go.disabled = false; prog.hidden = true; }
        else go.disabled = !b.left.length;
      }
      paint();
    };
    go.addEventListener('click', () => {
      const b = body();
      b.left.forEach(f => { try { NAT.download(idOf(sec, f), urlOf(sec, f)); } catch (e) { /* ignore */ } });
      poll();
    });
    stop.addEventListener('click', () => { try { NAT.cancel(); } catch (e) { /* ignore */ } setTimeout(poll, 300); });
    del.addEventListener('click', () => {
      if (!confirm('تمسح كل الصوت المحمّل من ' + sec.title + '؟')) return;
      try { NAT.remove(sec.key + '-'); } catch (e) { /* ignore */ }
      setTimeout(poll, 300);
    });
    poll();
    dlTimer = setInterval(() => { if (A.getView() !== 'storydl') { stopPoll(); return; } poll(); }, 800);
    if (window.MOSHAF_LANG && window.MOSHAF_LANG.pass) window.MOSHAF_LANG.pass(app);
  }

  /* ---------- router hook ---------- */
  window.StoriesUI = {
    SECTIONS: SEC,
    route: function (key, rest) {
      const sec = SEC[key];
      if (!sec) return;
      if (posTimer) { window.removeEventListener('scroll', posTimer); posTimer = null; }
      stopPoll();
      if (rest === 'dl') renderDownload(sec);
      else if (/^\d+$/.test(rest || '')) renderChapter(sec, +rest);
      else renderList(sec);
    }
  };
  /* app.js ran route() before this file loaded: run it again for a stories hash */
  if (/^#\/(qisas|sirah)(?:\/|$)/.test(location.hash || '')) A.route();
})();
