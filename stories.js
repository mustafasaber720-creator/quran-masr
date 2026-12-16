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
      /* ترتيب ابن كثير للأنبياء: رقم الفصل في الملف مش رقم النبي */
      order: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 27, 28, 29],
      /* الفصول اللي مش عن نبي: ملحق في الآخر */
      appendix: [14, 15, 26],
      groups: { main: 'الأنبياء على ترتيبهم', extra: 'ملحق' },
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
    },
    ahdath: {
      key: 'ahdath', hash: '#/ahdath', title: 'أحداث النهاية', json: 'stories/ahdath.json',
      tag: 'ahdath-audio', relId: 483531529, parts: false, noAudio: false,
      sub: 'ما بعد الموت وأشراط الساعة وأهوال القيامة',
      names: {}, groups: null,
      provAr: 'النص مُستخرج من الصحيحين والسنن والآثار، وكُتب عليه ما لم يثبت أنه حديث. الصوت بصوت واحد في كل الفصول التسعتاشر.',
      provEn: 'The text is drawn from the two Sahihs, the Sunan and the reports, with what is not established as hadith marked as such. All nineteen chapters are narrated.'
    },
    sahaba: {
      key: 'sahaba', hash: '#/sahaba', title: 'سيرة الصحابة والتابعين', json: 'stories/sahaba.json',
      tag: 'sahaba-audio', relId: 483229119, parts: false,
      sub: 'الإصابة لابن حجر · رجال ثم نساء',
      /* تبويبين جوه القسم بدل عنوانين في قايمة واحدة: الرجال ٦٥ والنساء ٣٤،
         وكل تبويب بيفضل مرقّم من ١ زي ما طلب (١٥ ديسمبر ٢٠٢٦) */
      tabs: ['الصحابة', 'الصحابيات'],
      names: {}, groups: null,
      provAr: 'نص التراجم من «الإصابة في تمييز الصحابة» لابن حجر العسقلاني (ت ٨٥٢هـ)، من المكتبة الشاملة عبر مدونة OpenITI. النص مقتطف من ترجمة كل صحابي ومهيأ للقراءة والسرد. ' + PROV_COMMON_AR,
      provEn: 'Text: "al-Isaba fi Tamyiz al-Sahaba" by Ibn Hajar al-Asqalani (d. 852 AH), via the OpenITI corpus. Each entry is the biography of that Companion, prepared for reading and narration. ' + PROV_COMMON_EN
    }
  };

  const ARKAN = { key: 'arkan', hash: '#/arkan', title: 'أركان الإسلام', json: 'stories/arkan.json',
    sub: 'خمسة أركان، كل ركن بادلته ومصادره' };
  let ARKAN_DATA = null;

  const DATA = {};          // key -> chapters
  const PARTS = {};         // sirah: chapter -> parts
  let AVAIL = {};           // key -> { 'NN.mp3': bytes }
  let AVAIL_LOADED = {};    // key -> bool
  const NAT = (typeof window.MasrStories !== 'undefined') ? window.MasrStories : null;
  let dlTimer = null;

  /* لغة الواجهة: كل نصوص الأقسام دي في نفس قاموس i18n-strings.js.
     نص الفصول نفسه عربي في كل اللغات. */
  /* i18n.js بيحمّل بعد stories.js، فبنقرا اللغة وقت الرسم مش وقت التحميل */
  const langAr = () => {
    const L = window.MOSHAF_LANG;
    return !L || !L.get || L.get() === 'ar';
  };
  const t = x => {
    const L = window.MOSHAF_LANG;
    return (L && L.t) ? L.t(x) : x;
  };
  const num = n => langAr() ? toAr(String(n)) : String(n);
  const tf = (key, vars) => {
    let out = t(key);
    Object.keys(vars).forEach(k => { out = out.split('{' + k + '}').join(String(vars[k])); });
    return out;
  };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pad = (n, w) => String(n).padStart(w, '0');
  const mb = b => {
    const v = b / 1048576 < 10 ? (b / 1048576).toFixed(1) : String(Math.round(b / 1048576));
    return (langAr() ? toAr(v) : v) + ' ' + t('ميجا');
  };
  const readMin = w => Math.max(1, Math.round(w / 180));
  const readLine = w => tf('{n} دقيقة قراءة', { n: num(readMin(w)) });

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
  /* ترتيب العرض: الأنبياء على ترتيب ابن كثير، وبعدهم الملحق */
  function seqOf(sec, data) {
    if (!sec.order) {
      return data.slice().sort((x, y) => (x.group === 'extra') - (y.group === 'extra') || x.order - y.order);
    }
    const by = {};
    data.forEach(c => { by[c.order] = c; });
    const out = [];
    sec.order.forEach(o => { if (by[o]) out.push(by[o]); });
    (sec.appendix || []).forEach(o => { if (by[o]) out.push(by[o]); });
    return out;
  }
  const isAppendix = (sec, ch) => !!(sec.appendix && sec.appendix.indexOf(ch.order) >= 0);
  function chFiles(sec, ch) {
    /* قسم الصحابة بيسمّي ملفاته بالـid بتاع الترجمة مش برقم الفصل */
    if (ch.files && ch.files.length) return ch.files.slice();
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
  function shell(sec, inner, backHash, title, subtitle, rawTitle) {
    app.innerHTML =
      '<div class="topbar"><button class="back" id="back" aria-label="رجوع">→</button>' +
      '<div><h2 class="page-title"' + (rawTitle ? ' data-no-i18n' : '') + '>' + esc(title) + '</h2>' +
      '<p class="page-sub">' + esc(subtitle) + '</p></div></div>' + inner;
    document.getElementById('back').addEventListener('click', () => { location.hash = backHash; });
    requestAnimationFrame(measureBottomPad);
  }
  function provHtml(sec) {
    return '<div class="stprov" data-no-i18n><b>' + esc(t('مصدر النص')) + '</b><p>' + esc(sec.provAr) + '</p>' +
      '<p dir="ltr" class="stprov-en">' + esc(sec.provEn) + '</p>' +
      '<p><a href="' + LICENCE + '" target="_blank" rel="noopener">CC BY-NC-SA 4.0</a></p></div>';
  }
  function lastKey(sec) { return 'stories-last-' + sec.key; }
  /* التبويب المختار جوه القسم، لو القسم ليه تبويبات */
  function tabKey(sec) { return 'stories-tab-' + sec.key; }
  function secTab(sec) {
    if (!sec.tabs || !sec.tabs.length) return null;
    let v = null;
    try { v = localStorage.getItem(tabKey(sec)); } catch (e) { v = null; }
    return sec.tabs.indexOf(v) >= 0 ? v : sec.tabs[0];
  }
  function tabsHtml(sec, active) {
    if (!sec.tabs || !sec.tabs.length) return '';
    return '<div class="tabs" role="tablist">' + sec.tabs.map(g =>
      '<button class="tab' + (g === active ? ' on' : '') + '" data-sttab="' + esc(g) + '" role="tab" type="button">' + esc(t(g)) + '</button>').join('') + '</div>';
  }

  async function renderList(sec) {
    A.setView('stories');
    shell(sec, '<div class="empty">' + t('بيحمّل…') + '</div>', '#/', t(sec.title), t(sec.sub));
    let data;
    try { data = await loadSection(sec); } catch (e) {
      document.querySelector('.empty').textContent = t('مش قادر يفتح النص. جرّب تاني.');
      return;
    }
    await loadAvail(sec, false);
    if (location.hash.indexOf(sec.hash) !== 0) return;
    const saved = savedMap(sec);
    let lastOrder = 0;
    try { lastOrder = +localStorage.getItem(lastKey(sec)) || 0; } catch (e) { lastOrder = 0; }
    let html = '';
    if (!langAr()) html += '<p class="stnote starlin">' + esc(t('نص الفصول عربي، زي ما كتبه ابن كثير وابن هشام. الترجمة للواجهة بس.')) + '</p>';
    const resume = lastOrder && data.find(c => c.order === lastOrder);
    if (resume) {
      html += '<a class="stresume" href="' + sec.hash + '/' + resume.order + '"><span>' + esc(t('كمّل من')) + '</span><b>' + esc(chTitle(sec, resume)) + '</b></a>';
    }
    if (!sec.noAudio) html += '<a class="stdl" href="' + sec.hash + '/dl"><span>' + esc(t('نزّل الصوت')) + '</span><span class="stdl-s" id="stdlS"></span></a>';
    const activeTab = secTab(sec);
    if (activeTab) html += tabsHtml(sec, activeTab);
    let lastGroup = null;
    let ordered = seqOf(sec, data);
    if (activeTab) ordered = ordered.filter(ch => (ch.group || '') === activeTab);
    ordered.forEach((ch, i) => {
      const app = isAppendix(sec, ch);
      const g = sec.order ? (app ? sec.groups.extra : sec.groups.main) : (sec.groups ? (sec.groups[ch.group] || ch.group) : ch.group);
      const badge = (ch.no != null) ? ch.no : (sec.order ? (app ? sec.appendix.indexOf(ch.order) + 1 : i + 1) : ch.order);
      if (!activeTab && g && g !== lastGroup) { html += '<h3 class="stgroup">' + esc(t(g)) + '</h3>'; lastGroup = g; }
      const a = chAudio(sec, ch);
      const have = a.files.every(f => saved[idOf(sec, f)]);
      const base = (app ? tf('ملحق {n}', { n: num(sec.appendix.indexOf(ch.order) + 1) }) + ' · ' : '') + readLine(ch.word_count) + ' · ';
      const st = sec.noAudio
        ? ''
        : (a.ready
          ? (have ? t('محفوظ ✓') : t('صوت') + (a.bytes ? ' · ' + mb(a.bytes) : ''))
          : t('التسجيل لسه جاري'));
      const meta = st ? base + st : base.replace(/ · $/, '');
      ROWS[ch.order] = { sec: sec, ch: ch, files: a.files, bytes: a.bytes, ready: a.ready, base: base };
      html += '<div class="srow strow' + (a.ready ? '' : ' nosnd') + '" data-o="' + ch.order + '">' +
        '<a class="stgo" href="' + sec.hash + '/' + ch.order + '">' +
        '<span class="snum">' + num(badge) + '</span>' +
        '<span class="sbody"><span class="sname" data-no-i18n>' + esc(chTitle(sec, ch)) + '</span>' +
        '<span class="smeta">' + meta + '</span></span>' +
        '<span class="chev">‹</span></a>' +
        (NAT && a.ready ? '<button class="stdl1' + (have ? ' done' : '') + '" type="button" data-o="' + ch.order + '" aria-label="نزّل صوت الفصل">' + (have ? '✓' : '⤓') + '</button>' : '') +
        '</div>';
    });
    html += provHtml(sec);
    shell(sec, '<div class="list">' + html + '</div>', '#/', t(sec.title), t(sec.sub));
    const ready = data.filter(ch => chAudio(sec, ch).ready).length;
    const s = document.getElementById('stdlS');
    if (s) s.textContent = tf('{a} من {b} فصل مسجّل', { a: num(ready), b: num(data.length) });
    bindRows();
    if (activeTab) {
      app.querySelectorAll('.tab[data-sttab]').forEach(b => b.addEventListener('click', () => {
        if (b.dataset.sttab === secTab(sec)) return;
        try { localStorage.setItem(tabKey(sec), b.dataset.sttab); } catch (e) { /* ignore */ }
        renderList(sec);
        window.scrollTo(0, 0);
      }));
    }
    if (window.MOSHAF_LANG && window.MOSHAF_LANG.pass) window.MOSHAF_LANG.pass(app);
  }

  /* ---------- one chapter at a time, from its row ----------
     Same native store as the bulk screen: a chapter saved here shows as saved there and the
     other way round. Nothing here exists on the website, where the page cannot save the files. */
  const ROWS = {};
  let rowTimer = null;
  const chPrefix = (sec, ch) => sec.key + '-' + pad(ch.order, sec.parts ? 3 : 2);

  function bindRows() {
    app.querySelectorAll('.stdl1').forEach(btn => {
      btn.addEventListener('click', ev => {
        ev.preventDefault();
        ev.stopPropagation();
        const r = ROWS[+btn.dataset.o];
        if (!r) return;
        const sv = savedMap(r.sec);
        const onPhone = r.files.every(f => sv[idOf(r.sec, f)]);
        if (onPhone) {
          if (!confirm(tf('تمسح صوت «{t}» من التليفون؟', { t: chTitle(r.sec, r.ch) }))) return;
          try { NAT.remove(chPrefix(r.sec, r.ch)); } catch (e) { /* ignore */ }
          setTimeout(paintRows, 250);
          return;
        }
        r.files.forEach(f => { try { NAT.download(idOf(r.sec, f), urlOf(r.sec, f)); } catch (e) { /* ignore */ } });
        startRowPoll();
        paintRows();
      });
    });
    paintRows();
    if (NAT) startRowPoll();
  }

  function startRowPoll() {
    if (rowTimer) return;
    rowTimer = setInterval(() => {
      if (A.getView() !== 'stories') { stopRowPoll(); return; }
      paintRows();
    }, 700);
  }
  function stopRowPoll() { if (rowTimer) { clearInterval(rowTimer); rowTimer = null; } }

  function paintRows() {
    if (!NAT) return;
    let st = {};
    try { st = JSON.parse(NAT.state() || '{}'); } catch (e) { st = {}; }
    const svBy = {};
    let any = false;
    app.querySelectorAll('.strow').forEach(row => {
      const r = ROWS[+row.dataset.o];
      if (!r || !r.ready) return;
      const btn = row.querySelector('.stdl1');
      const meta = row.querySelector('.smeta');
      if (!btn || !meta) return;
      const sv = svBy[r.sec.key] || (svBy[r.sec.key] = savedMap(r.sec));
      const ids = r.files.map(f => idOf(r.sec, f));
      const prog = ids.map(k => st[k]).filter(Boolean);
      const running = prog.filter(p => p[2] === 0);
      const failed = prog.filter(p => p[2] === 2).length;
      const done = ids.every(k => sv[k]);
      if (running.length) {
        any = true;
        const onDisk = ids.reduce((x, k) => x + (sv[k] || 0), 0);
        const got = onDisk + running.reduce((x, p) => x + p[0], 0);
        const pct = r.bytes ? Math.min(99, Math.round(got / r.bytes * 100)) : 0;
        btn.className = 'stdl1 run';
        btn.textContent = '';
        meta.textContent = r.base + tf('بيتنزّل {p}٪ · {a} من {b}', { p: num(pct), a: mb(got), b: mb(r.bytes) });
      } else if (done) {
        btn.className = 'stdl1 done';
        btn.textContent = '✓';
        meta.textContent = r.base + t('محفوظ على تليفونك ✓');
      } else {
        btn.className = 'stdl1' + (failed ? ' err' : '');
        btn.textContent = '⤓';
        meta.textContent = r.base + t(failed ? 'ما نزلش، دوس تاني' : 'صوت');
      }
    });
    if (!any) stopRowPoll();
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
    const seq = seqOf(sec, data);
    const at = seq.findIndex(c => c.order === order);
    const prev = at > 0 ? seq[at - 1] : null, next = at >= 0 && at + 1 < seq.length ? seq[at + 1] : null;
    let audioRow;
    if (a.ready) {
      audioRow = '<button class="playset' + (playing ? ' on' : '') + '" id="stPlay" type="button"><span class="ps-ico">▶</span><span>' +
        esc(a.files.length > 1 ? tf('اسمع الفصل ({n} أجزاء)', { n: num(a.files.length) }) : t('اسمع الفصل')) + '</span></button>' +
        '<p class="stnote">' + mb(a.bytes) + ' · ' + esc(t(have ? 'محفوظ على تليفونك ✓' : 'بيتشغّل من النت')) + '</p>';
    } else if (sec.noAudio) {
      audioRow = '';
    } else {
      audioRow = '<div class="playset nosnd" id="stPlay" aria-disabled="true"><span class="ps-ico">⏳</span><span>' + esc(t('التسجيل لسه جاري، هيظهر هنا أول ما يخلص')) + '</span></div>';
    }
    shell(sec,
      audioRow +
      '<div class="stbar"><button class="chip" id="fsM" type="button" aria-label="تصغير الخط">أ−</button>' +
      '<button class="chip" id="fsP" type="button" aria-label="تكبير الخط">أ+</button></div>' +
      '<div class="stxt" id="stTxt" dir="rtl" style="font-size:' + fontSize() + 'px">' + paras.map(p => '<p>' + esc(p) + '</p>').join('') + '</div>' +
      '<div class="stnav">' +
      (prev ? '<a class="chip" href="' + sec.hash + '/' + prev.order + '">‹ ' + esc(chTitle(sec, prev)) + '</a>' : '<span></span>') +
      (next ? '<a class="chip" href="' + sec.hash + '/' + next.order + '">' + esc(chTitle(sec, next)) + ' ›</a>' : '<span></span>') +
      '</div>',
      sec.hash, chTitle(sec, ch), readLine(ch.word_count) + ' · ' + t(sec.title), true);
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
    shell(sec, '<div class="empty">' + t('بيحمّل…') + '</div>', sec.hash, t('نزّل الصوت'), t(sec.title));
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
      '<div class="stprov stlic" data-no-i18n><p>' + esc(t('رخصة النص والصوت: النص من مدونة OpenITI · الصوت سرد آلي مُولَّد لهذا التطبيق. مجاني، بدون استخدام تجاري.')) + ' <a href="' + LICENCE + '" target="_blank" rel="noopener">CC BY-NC-SA 4.0</a></p></div>' +
      '<div class="stdlbox">' +
      '<p>' + esc(tf('{a} من {b} فصل مسجّل', { a: num(readyChapters), b: num(totalChapters) }) + (readyChapters < totalChapters ? t('، والباقي لسه جاري تسجيله') : '')) + '.</p>' +
      '<p id="stdlInfo"></p>' +
      '<div class="stprog" id="stProg" hidden><span id="stBar"></span></div>' +
      '<p class="stnote" id="stState"></p>' +
      (NAT
        ? '<button class="playset" id="stGo" type="button"><span class="ps-ico">⤓</span><span id="stGoT"></span></button>' +
          '<button class="rprev" id="stStop" type="button" hidden>' + esc(t('وقّف التنزيل')) + '</button> ' +
          '<button class="rprev" id="stDel" type="button">' + esc(t('امسح الصوت المحمّل')) + '</button>'
        : '<p class="stnote">' + esc(t('التنزيل عشان تسمع من غير نت متاح في التطبيق على الأندرويد. من الموقع بيتشغّل من النت.')) + '</p>') +
      '</div>' +
      '<div class="list">' + data.map(ch => {
        const a = chAudio(sec, ch);
        const done = a.ready && chFiles(sec, ch).every(f => b0.saved[idOf(sec, f)]);
        return '<div class="srow strow' + (a.ready ? '' : ' nosnd') + '">' +
          '<span class="snum">' + num(ch.no != null ? ch.no : ch.order) + '</span>' +
          '<span class="sbody"><span class="sname" data-no-i18n>' + esc(chTitle(sec, ch)) + '</span>' +
          '<span class="smeta">' + (a.ready ? mb(a.bytes) + (done ? ' · ' + t('محفوظ ✓') : '') : t('التسجيل لسه جاري')) + '</span></span></div>';
      }).join('') + '</div>' + provHtml(sec),
      sec.hash, t('نزّل الصوت'), t(sec.title));
    const info = document.getElementById('stdlInfo');
    const paint = () => {
      const b = body();
      info.textContent = tf('المحمّل: {a} · المتبقي للتنزيل: {b} ({c} ملف)', {
        a: b.savedBytes ? mb(b.savedBytes) : t('لا شيء'),
        b: b.leftBytes ? mb(b.leftBytes) : t('لا شيء'),
        c: num(b.left.length)
      });
      const gt = document.getElementById('stGoT');
      if (gt) gt.textContent = b.left.length ? tf('نزّل الصوت ({a})', { a: mb(b.leftBytes) }) : t('كل الصوت المسجّل محمّل ✓');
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
        st.textContent = tf('بيتنزّل… {a} من {b}', { a: mb(doneBytes), b: mb(all) });
        stop.hidden = false; go.disabled = true;
      } else {
        stop.hidden = true;
        if (b.left.length === 0) { prog.hidden = true; st.textContent = ''; }
        else if (failed) { st.textContent = tf('في {n} ملف ما نزلش (النت؟). دوس نزّل تاني وهيكمّل الباقي.', { n: num(failed) }); go.disabled = false; prog.hidden = true; }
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
      if (!confirm(tf('تمسح كل الصوت المحمّل من {s}؟', { s: t(sec.title) }))) return;
      try { NAT.remove(sec.key + '-'); } catch (e) { /* ignore */ }
      setTimeout(poll, 300);
    });
    poll();
    dlTimer = setInterval(() => { if (A.getView() !== 'storydl') { stopPoll(); return; } poll(); }, 800);
    if (window.MOSHAF_LANG && window.MOSHAF_LANG.pass) window.MOSHAF_LANG.pass(app);
  }

  /* ---------- أقسام الأركان ----------
     أركان الإسلام، أحكام القراءة، أحكام الصلاة: نص عربي، وواجهة بلغة التطبيق.
     الصوت من إصدار خاص بكل قسم على جيت هاب: 00.mp3 للمقدمة، وبعدها ملف لكل
     رِكن بنفس ترتيبه في النص (01.mp3، 02.mp3 …). relId = 0 يعني مفيش صوت لسه. */
  const PILLAR_ICON = {
    shahada: '<svg viewBox=\'0 0 24 24\' stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d=\'M12 2.6a1.6 1.6 0 0 1 1.6 1.6v6.2\'/><path d=\'M13.6 10.4h1.6a2.6 2.6 0 0 1 2.6 2.6v2.6a4 4 0 0 1-4 4h-3.6a4 4 0 0 1-4-4v-4.4a1.8 1.8 0 0 1 3.6 0v1.4\'/></svg>',
    salah: '<svg viewBox=\'0 0 24 24\' stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"><circle cx=\'12\' cy=\'6.4\' r=\'2.2\'/><path d=\'M3.6 19.6h16.8\'/><path d=\'M7.2 19.6c0-3.9 2.1-6.6 4.8-6.6s4.8 2.7 4.8 6.6\'/></svg>',
    zakah: '<svg viewBox=\'0 0 24 24\' stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"><circle cx=\'12\' cy=\'8.6\' r=\'4.6\'/><path d=\'M12 6.2v4.8\'/><path d=\'M10 8.6l2 2 2-2\'/><path d=\'M4.6 19.6h14.8\'/></svg>',
    sawm: '<svg viewBox=\'0 0 24 24\' stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d=\'M15.4 4.2a7.8 7.8 0 1 0 0 15.6 8.6 8.6 0 0 1 0-15.6z\'/><path d=\'M18.4 8.4l.7 1.7 1.7.7-1.7.7-.7 1.7-.7-1.7-1.7-.7 1.7-.7z\'/></svg>',
    hajj: '<svg viewBox=\'0 0 24 24\' stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d=\'M4.6 8.6 12 4.8l7.4 3.8v7.4L12 19.8 4.6 16z\'/><path d=\'M4.6 8.6 12 12.4l7.4-3.8\'/><path d=\'M12 12.4v7.4\'/></svg>',
  };
  /* أيقونة عامة لأي رِكن مالوش أيقونة خاصة: مصحف مفتوح */
  const PILLAR_ICON_DEF = '<svg viewBox=\'0 0 24 24\' stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d=\'M4.6 5.4h5.6a1.8 1.8 0 0 1 1.8 1.8v11.4a1.8 1.8 0 0 0-1.8-1.8H4.6z\'/><path d=\'M19.4 5.4h-5.6A1.8 1.8 0 0 0 12 7.2v11.4a1.8 1.8 0 0 1 1.8-1.8h5.6z\'/></svg>';
  const PILLARS = {
    arkan: {
      key: 'arkan', hash: '#/arkan', json: 'stories/arkan.json',
      title: 'أركان الإسلام', sub: 'خمسة أركان، كل ركن بادلته ومصادره',
      tag: 'arkan-audio', relId: 483099644,
      files: { shahada: '01.mp3', salah: '02.mp3', zakah: '03.mp3', sawm: '04.mp3', hajj: '05.mp3' }
    },
    'ahkam-al-qiraah': {
      key: 'ahkam-al-qiraah', hash: '#/ahkam-al-qiraah', json: 'stories/ahkam-al-qiraah.json',
      title: 'أحكام القراءة', sub: 'أدب التلاوة ومخارج الحروف وأحكام التجويد، بأدلتها',
      tag: 'ahkam-al-qiraah-audio', relId: 484061950,
      files: { adab: '01.mp3', makharij: '02.mp3', 'nun-sakinah': '03.mp3', 'mim-sakinah': '04.mp3', mudud: '05.mp3', qalqalah: '06.mp3', tafkhim: '07.mp3', waqf: '08.mp3', kalimat: '09.mp3' }
    },
    'ahkam-al-salah': {
      key: 'ahkam-al-salah', hash: '#/ahkam-al-salah', json: 'stories/ahkam-al-salah.json',
      title: 'أحكام الصلاة', sub: 'شروطها وأركانها وواجباتها وسننها ومبطلاتها، بأدلتها',
      tag: 'ahkam-al-salah-audio', relId: 484061969,
      files: { tarif: '01.mp3', shurut: '02.mp3', arkan: '03.mp3', wajibat: '04.mp3', sunan: '05.mp3', mubtilat: '06.mp3', sahw: '07.mp3', adhan: '08.mp3', jamaah: '09.mp3', musafir: '10.mp3', khushu: '11.mp3' }
    }
  };
  const AR = PILLARS.arkan;
  const PDATA = {};
  const psec = key => PILLARS[key] || AR;
  const pIntroFile = '00.mp3';
  const pFileFor = (sec, key) => (key === 'intro' ? pIntroFile : (sec.files || {})[key]);
  const pInfo = (sec, f) => { const av = AVAIL[sec.key] || {}; return { ready: !!av[f], bytes: av[f] || 0 }; };
  const pSaved = (sec, f) => { if (!NAT) return false; try { return !!NAT.path(idOf(sec, f)); } catch (e) { return false; } };
  const pAllFiles = sec => [pIntroFile].concat(Object.keys(sec.files || {}).map(k => sec.files[k]));
  async function loadPillars(sec) {
    if (PDATA[sec.key]) return PDATA[sec.key];
    const r = await fetch('./' + sec.json);
    if (!r.ok) throw new Error('load ' + sec.key);
    PDATA[sec.key] = await r.json();
    return PDATA[sec.key];
  }
  /* نفس مشغّل الفصول: الملف المحمّل لو موجود، وإلا العنصر الصوتي في الصفحة */
  function playPillar(sec, key, title) {
    const f = pFileFor(sec, key);
    if (!f || !pInfo(sec, f).ready) return;
    A.prepStory(sec.key + ':' + key);
    const sources = sourcesFor(sec, [f]);
    const titles = [title];
    playerEl.hidden = false;
    requestAnimationFrame(measureBottomPad);
    document.getElementById('pSurah').textContent = title;
    document.getElementById('pReciter').textContent = sec.title + ' · سرد صوتي آلي';
    document.getElementById('pCur').textContent = '٠:٠٠';
    document.getElementById('pDur').textContent = '٠:٠٠';
    A.setPlayerState(sources[0].indexOf('http') === 0 ? 'بيتشغّل من النت' : 'محفوظ على تليفونك ✓');
    const pb = document.getElementById('pillPlay') || document.getElementById('pillIntro');
    if (pb) pb.classList.add('on');
    if (NATIVE) {
      try {
        window.MasrPlayer.playQueue(JSON.stringify(titles), JSON.stringify(sources), 0, sec.title);
        A.nativeStarted();
        return;
      } catch (e) { /* fall through to the page player */ }
    }
    webQ = { files: [f], idx: 0, sec: sec, ch: { order: key }, sources: sources, titles: titles };
    audio.src = sources[0];
    audio.play().catch(() => A.setPlayerState('دوس تشغيل ▶'));
  }

  async function renderPillarList(sec) {
    A.setView('stories');
    shell(sec, '<div class="empty">' + t('بيحمّل…') + '</div>', '#/', t(sec.title), t(sec.sub));
    let d;
    try { d = await loadPillars(sec); } catch (e) {
      document.querySelector('.empty').textContent = t('مش قادر يفتح النص. جرّب تاني.');
      return;
    }
    if (location.hash.indexOf(sec.hash) !== 0) return;
    if (sec.relId) await loadAvail(sec, false);
    let html = '';
    /* مقدمة القسم بصوت، وتنزيل صوت القسم كله للاستماع بدون إنترنت */
    const ai = pInfo(sec, pIntroFile);
    if (ai.ready) {
      html += '<button class="playset' + (A.cur && A.cur.story === sec.key + ':intro' ? ' on' : '') + '" id="pillIntro" type="button">' +
        '<span class="ps-ico">▶</span><span>' + esc(t(sec.title)) + '</span></button>' +
        '<p class="stnote">' + mb(ai.bytes) + ' · ' + esc(t(pSaved(sec, pIntroFile) ? 'محفوظ على تليفونك ✓' : 'بيتشغّل من النت')) + '</p>';
    }
    if (NAT && sec.relId) {
      html += '<div class="rpline"><button class="rprev" id="pillDl" type="button">' + esc(t('نزّل الصوت')) + '</button>' +
        '<span class="rp-note" id="pillDlState"></span></div>';
    }
    if (!langAr()) html += '<p class="stnote starlin">' + esc(t('نص الفصول عربي، زي ما كتبه ابن كثير وابن هشام. الترجمة للواجهة بس.')) + '</p>';
    html += '<div class="list">' + d.pillars.map(pl =>
      '<a class="srow strow" href="' + sec.hash + '/' + pl.id + '">' +
      '<span class="sicon">' + (PILLAR_ICON[pl.id] || PILLAR_ICON_DEF) + '</span>' +
      '<span class="sbody"><span class="sname">' + esc(t(pl.short_title)) + '</span>' +
      '<span class="smeta">' + esc(t(pl.summary)) + '</span></span>' +
      '<span class="chev">‹</span></a>').join('') + '</div>';
    const srcs = (d.pillars[0].sources || []);
    if (srcs.length) {
      html += '<div class="stprov" data-no-i18n><b>' + esc(t('مصادر القسم')) + '</b><p>' +
        esc(srcs.map(x => x.title + ' — ' + x.author).join(' · ')) + '</p></div>';
    }
    shell(sec, html, '#/', t(sec.title), t(sec.sub));
    const introBtn = document.getElementById('pillIntro');
    if (introBtn) introBtn.addEventListener('click', () => playPillar(sec, 'intro', t(sec.title)));
    const dlBtn = document.getElementById('pillDl');
    if (dlBtn) {
      const allFiles = pAllFiles(sec);
      const stateEl = document.getElementById('pillDlState');
      const paintDl = () => {
        if (!stateEl) return;
        const left = allFiles.filter(f => pInfo(sec, f).ready && !pSaved(sec, f));
        const leftBytes = left.reduce((x, f) => x + pInfo(sec, f).bytes, 0);
        if (!left.length) { stateEl.textContent = t('كل الصوت المسجّل محمّل ✓'); dlBtn.disabled = true; }
        else { stateEl.textContent = mb(leftBytes); dlBtn.disabled = false; }
        return left;
      };
      paintDl();
      dlBtn.addEventListener('click', () => {
        const left = allFiles.filter(f => pInfo(sec, f).ready && !pSaved(sec, f));
        if (!left.length) return;
        left.forEach(f => { try { NAT.download(idOf(sec, f), urlOf(sec, f)); } catch (e) { /* ignore */ } });
        dlBtn.disabled = true;
        if (stateEl) stateEl.textContent = t('بيتنزّل…');
        const t0 = Date.now();
        const iv = setInterval(() => {
          if (A.getView() !== 'stories' || Date.now() - t0 > 20 * 60 * 1000) { clearInterval(iv); return; }
          if (!document.getElementById('pillDl')) { clearInterval(iv); return; }
          if (allFiles.every(f => pSaved(sec, f))) { clearInterval(iv); paintDl(); }
        }, 1200);
      });
    }
    if (window.MOSHAF_LANG && window.MOSHAF_LANG.pass) window.MOSHAF_LANG.pass(app);
  }

  async function renderPillar(sec, id) {
    A.setView('storychapter');
    A.hideTabbar();
    let d;
    try { d = await loadPillars(sec); } catch (e) { location.hash = sec.hash; return; }
    const pl = d.pillars.find(x => x.id === id);
    if (!pl) { location.hash = sec.hash; return; }
    if (sec.relId) await loadAvail(sec, false);
    const at = d.pillars.indexOf(pl);
    const prev = at > 0 ? d.pillars[at - 1] : null;
    const next = at + 1 < d.pillars.length ? d.pillars[at + 1] : null;
    const blocks = (pl.blocks || []).map(b => {
      if (b.type === 'evidence') {
        const label = b.kind === 'quran' ? t('قرآن') : t('حديث');
        const cite = (b.citation && b.citation.display) ? b.citation.display : '';
        return '<figure class="arev"><figcaption><span class="arkind">' + esc(label) + '</span>' +
          '<span data-no-i18n dir="rtl">' + esc(cite) + '</span></figcaption>' +
          '<blockquote data-no-i18n dir="rtl">' + esc(b.text) + '</blockquote></figure>';
      }
      return '<section class="ablk">' + (b.heading ? '<h3 class="ahead" data-no-i18n>' + esc(b.heading) + '</h3>' : '') +
        '<div class="stxt" dir="rtl" style="font-size:' + fontSize() + 'px"><p>' + esc(b.text) + '</p></div></section>';
    }).join('');
    const pf = pFileFor(sec, pl.id);
    const pi = pf ? pInfo(sec, pf) : { ready: false };
    const pillRow = pi.ready
      ? '<button class="playset' + (A.cur && A.cur.story === sec.key + ':' + pl.id ? ' on' : '') + '" id="pillPlay" type="button">' +
        '<span class="ps-ico">▶</span><span>' + esc(t(pl.short_title)) + '</span></button>' +
        '<p class="stnote">' + mb(pi.bytes) + ' · ' + esc(t(pSaved(sec, pf) ? 'محفوظ على تليفونك ✓' : 'بيتشغّل من النت')) + '</p>'
      : '';
    shell(sec,
      pillRow +
      '<div class="stbar"><button class="chip" id="fsM" type="button" aria-label="تصغير الخط">أ−</button>' +
      '<button class="chip" id="fsP" type="button" aria-label="تكبير الخط">أ+</button></div>' +
      blocks +
      '<div class="stnav">' +
      (prev ? '<a class="chip" href="' + sec.hash + '/' + prev.id + '">‹ ' + esc(t(prev.short_title)) + '</a>' : '<span></span>') +
      (next ? '<a class="chip" href="' + sec.hash + '/' + next.id + '">' + esc(t(next.short_title)) + ' ›</a>' : '<span></span>') +
      '</div>',
      sec.hash, t(pl.title), readLine(pl.word_count) + ' · ' + t(sec.title));
    document.getElementById('fsM').addEventListener('click', () => { const v = Math.max(15, fontSize() - 2); setFont(v); app.querySelectorAll('.stxt').forEach(e => { e.style.fontSize = v + 'px'; }); });
    document.getElementById('fsP').addEventListener('click', () => { const v = Math.min(30, fontSize() + 2); setFont(v); app.querySelectorAll('.stxt').forEach(e => { e.style.fontSize = v + 'px'; }); });
    const playBtn = document.getElementById('pillPlay');
    if (playBtn) playBtn.addEventListener('click', () => playPillar(sec, pl.id, t(pl.short_title)));
    if (window.MOSHAF_LANG && window.MOSHAF_LANG.pass) window.MOSHAF_LANG.pass(app);
  }

  /* ---------- router hook ---------- */
  window.StoriesUI = {
    SECTIONS: SEC,
    routePillars: function (key, rest) {
      const sec = psec(key);
      if (posTimer) { window.removeEventListener('scroll', posTimer); posTimer = null; }
      stopPoll(); stopRowPoll();
      if (rest) renderPillar(sec, rest); else renderPillarList(sec);
    },
    routeArkan: function (rest) { window.StoriesUI.routePillars('arkan', rest); },
    route: function (key, rest) {
      const sec = SEC[key];
      if (!sec) return;
      if (posTimer) { window.removeEventListener('scroll', posTimer); posTimer = null; }
      stopPoll();
      stopRowPoll();
      if (rest === 'dl') { if (sec.noAudio) renderList(sec); else renderDownload(sec); }
      else if (/^\d+$/.test(rest || '')) renderChapter(sec, +rest);
      else renderList(sec);
    }
  };
  /* app.js ran route() before this file loaded: run it again for a stories hash */
  if (/^#\/(qisas|sirah|arkan|ahkam-al-qiraah|ahkam-al-salah)(?:\/|$)/.test(location.hash || '')) A.route();
})();
