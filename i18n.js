/* واجهة التطبيق بلغات تانية.
   العربية هي الأصل، وكل نص في الواجهة بيتترجم من القاموس اللي في i18n-strings.js.
   النصوص اللي مش في القاموس (القرآن، الأذكار، التفسير، أسماء القراء) بتفضل زي ما هي. */
(function () {
  'use strict';
  var ORDER = ['en', 'fr', 'de', 'es', 'tr', 'ur', 'id', 'ms', 'ru', 'hi', 'bn', 'fa', 'zh'];
  /* أسماء اللغات نفسها، كل واحدة بلغتها. الاسم LNAMES مش NAMES عشان مايتعارضش
     مع خريطة أسماء القراء تحت (ده كان بيخلي القائمة تكتب undefined). */
  var LNAMES = {
    ar: 'العربية', en: 'English', fr: 'Français', de: 'Deutsch', es: 'Español',
    tr: 'Türkçe', ur: 'اردو', id: 'Bahasa Indonesia', ms: 'Bahasa Melayu',
    ru: 'Русский', hi: 'हिन्दी', bn: 'বাংলা', fa: 'فارسی', zh: '中文'
  };
  var RTL = { ar: 1, ur: 1, fa: 1 };
  var STORE = 'moshaf.lang';

  function pickLang() {
    try { var s = localStorage.getItem(STORE); if (s && (s === 'ar' || ORDER.indexOf(s) >= 0)) return s; } catch (e) { }
    var n = (navigator.language || 'ar').toLowerCase();
    var base = n.split('-')[0];
    if (base === 'ar') return 'ar';
    if (ORDER.indexOf(base) >= 0) return base;
    if (base === 'in') return 'id';      /* رمز قديم للإندونيسي */
    if (base === 'iw') return 'ar';
    return 'ar';
  }

  var lang = pickLang();
  window.I18N_LANG = lang;
  var dict = window.I18N_STRINGS || {};

  /* أسماء القراء والروايات: الترجمة الصوتية جوه البيانات نفسها (r.en و m.en)،
     وبتتعرض لما لغة الواجهة تبقى مش عربي. الاسم العربي بيفضل زي ما هو في العربي. */
  var NAMES = {};
  /* التطبيع ده عشان أي حرف اتجاه مخفي أو شرطة مختلفة ما تمنعش المطابقة */
  function nm(x) {
    return String(x).replace(/[\u200e\u200f\u061c\u202a-\u202e]/g, '')
      .replace(/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/g, '-')
      .replace(/\s+/g, ' ').trim();
  }
  (function buildNames() {
    var q = window.QURAN;
    if (!q || !q.reciters) return;
    for (var i = 0; i < q.reciters.length; i++) {
      var r = q.reciters[i];
      if (r.name && r.en) NAMES[nm(r.name)] = r.en;
      for (var j = 0; j < (r.moshaf || []).length; j++) {
        var mo = r.moshaf[j];
        if (mo.name && mo.en) NAMES[nm(mo.name)] = mo.en;
      }
    }
  })();
  function nameOf(x) { return NAMES[nm(x)] || null; }

  /* أسماء السور: الترجمة الصوتية مع المعنى بالإنجليزي، من البيانات نفسها (s.en) */
  var SURA = {};
  (function buildSura() {
    var q = window.QURAN;
    if (!q || !q.surahs) return;
    for (var i = 0; i < q.surahs.length; i++) {
      var su = q.surahs[i];
      if (su.name && su.en) SURA[nm(su.name.replace('سُورَةُ ', ''))] = su.en;
    }
  })();
  function suraOf(x) { return SURA[nm(x)] || null; }

  /* تطبيع عربي: التشكيل والهمزات والألف المقصورة والتاء المربوطة بتتشال قبل
     المطابقة، لأن نص التطبيق مكتوب بحروف مختلفة عن اللي في القاموس في كتير من
     المواضع (مثال: «آيات» بألف + مدّة مش «آيات»). */
  function an(x) {
    return String(x)
      .replace(/[\u064B-\u0652\u0653-\u0655\u0670\u06D6-\u06ED]/g, '')
      .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627')
      .replace(/\u0649/g, '\u064A')
      .replace(/\u0629/g, '\u0647')
      .replace(/[\u200e\u200f\u061c]/g, '')
      .replace(/\s+/g, ' ').trim();
  }
  var DICTN = {};
  (function buildDict() {
    for (var k in dict) if (Object.prototype.hasOwnProperty.call(dict, k)) DICTN[an(k)] = dict[k];
  })();

  function tr(s) {
    if (lang === 'ar') return s;
    var v = dict[s] || DICTN[an(s)];
    if (!v) return s;
    var i = ORDER.indexOf(lang);
    return (v[i] || s);
  }

  /* الأرقام: في غير العربية بنكتبها بالأرقام العادية */
  var AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
  function plain(s) {
    return s.replace(/[٠-٩]/g, function (d) { return String(AR_DIGITS.indexOf(d)); })
      .replace(/\u066C/g, ',');
  }
  var H24 = { fr: 1, de: 1, es: 1, tr: 1, id: 1, ru: 1, fa: 1, zh: 1 };
  var RE_TIME = /^([٠-٩]{1,2}):([٠-٩]{2})( [صم])?$/;
  var RE_AFTER = /^(بعد|باقي) ([0-9٠-٩]+) (يوم|أيام|سنة|سنين)$/;
  var RE_PART = /^الجزء ([0-9٠-٩]+)$/;
  var RE_PAGE = /^صفحة ([0-9٠-٩]+)$/;
  var RE_SURA = /^سورة (.+)$/;
  var RE_COUNT = /^([0-9٠-٩]+) (آية|آيات|ذكر|أذكار|سورة|سور)$/;
  var RE_HIJRI = /^([٠-٩]+) ([\u0600-\u06FF ]+?) ([٠-٩]+)هـ$/;
  var RE_DUR = /^بعد ([٠-٩]+) س ([٠-٩]+) د$/;
  var LANG_AH = { en: 'AH', fr: 'H', de: 'H', es: 'H', tr: 'H', ur: 'ھ', id: 'H', ms: 'H', ru: 'х.л.', hi: 'हि.सं.', bn: 'হিজরি', fa: 'ق.ه', zh: '伊历' };

  var RE_REC_SUB = /^([٠-٩]+) قارئًا مصريًا وعربيًا · مصاحف كاملة ١١٤ سورة$/;
  var RE_REC_SUB2 = /^([٠-٩]+) قارئًا · مصاحف كاملة$/;
  var RE_REC_SUB3 = /^([٠-٩]+) قارئًا · ١١٤ سورة$/;

  var L = {
    'ص': { en: 'AM', fr: 'AM', de: 'AM', es: 'AM', tr: 'ÖÖ', ur: 'ص', id: 'AM', ms: 'AM', ru: 'AM', hi: 'AM', bn: 'AM', fa: 'ق.ظ', zh: '上午' },
    'م': { en: 'PM', fr: 'PM', de: 'PM', es: 'PM', tr: 'ÖS', ur: 'م', id: 'PM', ms: 'PM', ru: 'PM', hi: 'PM', bn: 'PM', fa: 'ب.ظ', zh: '下午' }
  };
  function word(k) { var v = L[k]; return v ? (v[lang] || k) : k; }

  function pattern(s) {
    var m;
    if ((m = s.match(RE_TIME))) {
      if (H24[lang] && m[3]) {
        /* لغات الساعة ٢٤: ١٢ ص = ٠٠، ١٢ م = ١٢ */
        var hh = (+plain(m[1])) % 12 + (m[3].trim() === 'م' ? 12 : 0);
        return String(hh).padStart(2, '0') + ':' + plain(m[2]);
      }
      var ap = m[3] ? ' ' + word(m[3].trim()) : '';
      return plain(m[1]) + ':' + plain(m[2]) + ap;
    }
    if ((m = s.match(RE_REC_SUB))) return plain(m[1]) + ' ' + tr('قارئًا') + ' · ' + tr('مصاحف كاملة ١١٤ سورة');
    if ((m = s.match(RE_REC_SUB2))) return plain(m[1]) + ' ' + tr('قارئًا') + ' · ' + tr('مصاحف كاملة');
    if ((m = s.match(RE_REC_SUB3))) return plain(m[1]) + ' ' + tr('قارئًا') + ' · ' + tr('١١٤ سورة');
    if ((m = s.match(RE_PART))) return tr('الجزء') + ' ' + plain(m[1]);
    if ((m = s.match(RE_PAGE))) return tr('صفحة') + ' ' + plain(m[1]);
    if ((m = s.match(RE_SURA))) return tr('سورة') + ' ' + (suraOf(m[1].trim()) || m[1]);
    if ((m = s.match(RE_AFTER))) return plain(m[2]) + ' ' + tr(m[3]) ;
    if ((m = s.match(RE_COUNT))) return plain(m[1]) + ' ' + tr(m[2]);
    if ((m = s.match(/^([0-9٠-٩.,]+) (ميجا|كيلو|جيجا)$/))) return plain(m[1]) + ' ' + tr(m[2]);
    if ((m = s.match(/^(الكل|المفضلة|على تليفونك|محفوظ) ([0-9٠-٩]+)$/))) return tr(m[1]) + ' ' + plain(m[2]);
    if ((m = s.match(/^([0-9٠-٩]+) ([\u0600-\u06FF]+) ([0-9٠-٩]{4})$/)) && tr(m[2]) !== m[2])
      return plain(m[1]) + ' ' + tr(m[2]) + ' ' + plain(m[3]);
    if ((m = s.match(RE_HIJRI))) return plain(m[1]) + ' ' + tr(m[2].trim()) + ' ' + plain(m[3]) + ' ' + (LANG_AH[lang] || 'AH');
    if ((m = s.match(RE_DUR))) return tr('بعد') + ' ' + plain(m[1]) + ' ' + tr('س') + ' ' + plain(m[2]) + ' ' + tr('د');
    if (/^[٠-٩]+$/.test(s)) return plain(s);
    if ((m = s.match(/^([\u0600-\u06FF]+) ([0-9٠-٩]+)هـ$/)) && tr(m[1]) !== m[1])
      return tr(m[1]) + ' ' + plain(m[2]) + ' ' + (LANG_AH[lang] || 'AH');
    if ((m = s.match(/^([\u0600-\u06FF]+) ([0-9٠-٩]+)م$/)) && tr(m[1]) !== m[1])
      return tr(m[1]) + ' ' + plain(m[2]);
    if ((m = s.match(/^([0-9٠-٩]+) ([\u0600-\u06FF]+) — ([0-9٠-٩]+) ([\u0600-\u06FF]+) ([0-9٠-٩]+)م$/)))
      return plain(m[1]) + ' ' + tr(m[2]) + ' — ' + plain(m[3]) + ' ' + tr(m[4]) + ' ' + plain(m[5]);
    if ((m = s.match(/^([٠-٩]+) (يوم|أيام|سنة|سنين|شهر|شهور|ساعة|ساعات|دقيقة|دقايق)$/)))
      return plain(m[1]) + ' ' + tr(m[2]);
    /* "مصر · حفص عن عاصم - مرتل" ونظايرها: كل جزء بيتترجم لوحده */
    if ((m = s.match(/^(.+?) · (.+)$/))) {
      var pa = m[1].trim(), pb = m[2].trim();
      var ta = tr(pa), tb = tr(pb);
      var a = (ta !== pa) ? ta : (nameOf(pa) || suraOf(pa) || pattern(pa) || pattern(an(pa)) || pa);
      var b = (tb !== pb) ? tb : (nameOf(pb) || suraOf(pb) || pattern(pb) || pattern(an(pb)) || pb);
      if (a !== pa || b !== pb) return a + ' · ' + b;
    }
    return null;
  }

  var SKIP = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEXTAREA: 1, SVG: 1, PATH: 1, TEXT: 1 };
  var NOI18N = '[data-no-i18n],.qpage,.pbody,.pfoot,.adbody,.adtext,.tf,.tfsrc,.sname,.aname,.hname,.qbcard,.pn-l,.stxt,.stprov';

  var CONTENT_SEL = '.page,.ayah,.adh,.adht,.qbread,.tf,.tfsrc,.tfbar,.pfoot,.tz,.stxt,.stprov';
  function isContent(node) {
    var el = node.parentNode;
    return !!(el && el.closest && el.closest(CONTENT_SEL));
  }

  function insideNo(node) {
    var el = node.parentNode;
    while (el && el.nodeType === 1) {
      if (el.hasAttribute && el.hasAttribute('data-no-i18n')) return true;
      el = el.parentNode;
    }
    return false;
  }

  function fixText(v) {
    var t = v.trim();
    if (!t) return null;
    var out = tr(t);
    if (out === t && nameOf(t)) out = nameOf(t);
    if (out === t && suraOf(t)) out = suraOf(t);
    if (out === t) out = pattern(t) || pattern(an(t));
    if (!out || out === t) {
      /* لا ترجمة: لو الرقم عربي بنحوّله برضه */
      return (lang === 'ar') ? null : null;
    }
    var lead = v.match(/^\s*/)[0], tail = v.match(/\s*$/)[0];
    return lead + out + tail;
  }

  function pass(root) {
    if (lang === 'ar' || !root) return;
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var nodes = [], n;
    while ((n = w.nextNode())) nodes.push(n);
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      if (SKIP[node.parentNode.nodeName]) continue;
      if (insideNo(node)) continue;
      var pc = node.parentNode.closest ? node.parentNode.closest('.page') : null;
      if (pc) continue;
      var v = fixText(node.nodeValue);
      if (v != null) node.nodeValue = v;
      else if (isContent(node)) { /* محتوى: أرقامه تفضل عربية */ }
      else if (node.nodeValue && /[٠-٩]/.test(node.nodeValue)) node.nodeValue = plain(node.nodeValue);
    }
    var els = root.querySelectorAll ? root.querySelectorAll('[placeholder],[aria-label],[title],[alt]') : [];
    for (var j = 0; j < els.length; j++) {
      var e = els[j];
      ['placeholder', 'aria-label', 'title', 'alt'].forEach(function (a) {
        var cur = e.getAttribute(a);
        if (!cur) return;
        var t = cur.trim();
        if (!t) return;
        var out = tr(t);
        if (out !== t) e.setAttribute(a, out);
      });
    }
    /* السهم بيرجع في الاتجاه اللي بنقرأ بيه */
    if (!RTL[lang]) {
      var backs = document.querySelectorAll('.back');
      for (var k = 0; k < backs.length; k++) if (backs[k].textContent.trim() === '→') backs[k].textContent = '←';
      var chevs = document.querySelectorAll('.chev');
      for (var c = 0; c < chevs.length; c++) if (chevs[c].textContent.trim() === '‹') chevs[c].textContent = '›';
    }
    /* حرف الأفاتار: أول حرف من الاسم المكتوب بالحروف اللاتينية */
    var bds = document.querySelectorAll('.rec-badge');
    for (var q = 0; q < bds.length; q++) {
      var nmEl = bds[q].parentNode && bds[q].parentNode.querySelector('.rec-name');
      if (!nmEl) continue;
      var raw = (nmEl.firstChild ? nmEl.firstChild.nodeValue : nmEl.textContent) || '';
      raw = raw.replace(/^\s*(Sheikh|Shaykh|Shaikh|Qari|Dr\.?|Reciter)\s+/i, '').trim();
      var ch = raw.charAt(0);
      if (/[A-Za-z\u00C0-\u024F]/.test(ch)) bds[q].textContent = ch.toUpperCase();
    }
    var bt = document.querySelector('.brand-title');
    if (bt && !bt.getAttribute('data-brand-done')) {
      bt.setAttribute('data-brand-done', '1');
      bt.innerHTML = 'MASR <span>MOSHAF</span>';
    }
  }

  /* ---------- زر اللغة واختيارها ---------- */
  function style() {
    if (document.getElementById('i18nStyle')) return;
    var s = document.createElement('style');
    s.id = 'i18nStyle';
    s.textContent =
      '.hlang{font:600 12px/1 system-ui,"Segoe UI",Tahoma,sans-serif;letter-spacing:.3px}' +
      '.hbell.hlang{width:auto;flex:0 0 auto;min-width:38px;padding:0 8px}' +
      '.langwrap{position:fixed;inset:0;z-index:9999;background:rgba(4,10,7,.72);display:flex;align-items:flex-end;justify-content:center}' +
      '.langsheet{width:100%;max-width:620px;max-height:78vh;overflow:auto;background:var(--card,#0f261d);' +
      'border:1px solid var(--line,#1e3a2e);border-radius:18px 18px 0 0;padding:14px 14px 22px}' +
      '.langsheet h3{margin:4px 0 12px;font-size:17px;color:var(--gold2,#f0d6a0);font-weight:700}' +
      '.langrow{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;' +
      'background:transparent;border:0;border-bottom:1px solid var(--line,#1e3a2e);color:var(--ink,#f2efe6);' +
      'font-size:16px;padding:12px 4px;cursor:pointer;text-align:start}' +
      '.langrow:last-child{border-bottom:0}' +
      '.langrow[aria-current="true"]{color:var(--gold,#d6b26e);font-weight:700}' +
      '.langrow .lcode{font-size:11px;color:var(--dim,#9aa89f);letter-spacing:.5px}';
    document.head.appendChild(s);
  }

  function closeSheet() {
    var w = document.getElementById('langWrap');
    if (w) w.parentNode.removeChild(w);
  }

  function openSheet() {
    style();
    closeSheet();
    var wrap = document.createElement('div');
    wrap.className = 'langwrap';
    wrap.id = 'langWrap';
    wrap.setAttribute('data-no-i18n', '1');
    var sheet = document.createElement('div');
    sheet.className = 'langsheet';
    sheet.innerHTML = '<h3>' + (dict['لغة التطبيق'] ? tr('لغة التطبيق') : 'لغة التطبيق') + '</h3>';
    var codes = ['ar'].concat(ORDER);
    codes.forEach(function (c) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'langrow';
      b.setAttribute('aria-current', c === lang ? 'true' : 'false');
      b.innerHTML = '<span>' + (LNAMES[c] || c) + '</span><span class="lcode">' + c.toUpperCase() + '</span>';
      b.addEventListener('click', function () {
        try { localStorage.setItem(STORE, c); } catch (e) { }
        location.reload();
      });
      sheet.appendChild(b);
    });
    wrap.appendChild(sheet);
    wrap.addEventListener('click', function (e) { if (e.target === wrap) closeSheet(); });
    document.body.appendChild(wrap);
  }

  function addLangBtn(host) {
    if (!host || host.querySelector('.hlang')) return;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'hbell hlang';
    b.id = 'langBtn';
    b.setAttribute('aria-label', tr('لغة التطبيق'));
    b.textContent = lang === 'ar' ? 'ع' : lang.toUpperCase();
    b.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); openSheet(); });
    host.insertBefore(b, host.firstChild);
  }

  function sweepButtons() {
    var hosts = document.querySelectorAll('.hacts');
    for (var i = 0; i < hosts.length; i++) addLangBtn(hosts[i]);
  }

  function boot() {
    var html = document.documentElement;
    html.setAttribute('lang', lang);
    html.setAttribute('dir', RTL[lang] ? 'rtl' : 'ltr');
    if (document.body) {
      document.body.classList.toggle('lang-ltr', !RTL[lang]);
    }
    style();
    if (lang !== 'ar') {
      var sp = document.getElementById('splash');
      if (sp) {
        var tt = sp.querySelector('.t'), dd = sp.querySelector('.d');
        if (tt) tt.innerHTML = 'MASR <span>MOSHAF</span>';
        if (dd) dd.textContent = tr('صدقة جارية على روح أبي وأموات المسلمين جميعًا.');
      }
    }
    pass(document.body);
    sweepButtons();
    var obs = new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var m = muts[i];
        if (m.type === 'childList') {
          for (var j = 0; j < m.addedNodes.length; j++) {
            var a = m.addedNodes[j];
            if (a.nodeType === 1) { pass(a); if (a.classList && a.classList.contains('hacts')) addLangBtn(a); }
            else if (a.nodeType === 3 && lang !== 'ar' && a.parentNode && !SKIP[a.parentNode.nodeName] && !insideNo(a)) {
              var v = fixText(a.nodeValue); if (v != null) a.nodeValue = v;
            }
          }
          sweepButtons();
        } else if (m.type === 'characterData') {
          if (lang === 'ar') continue;
          var p = m.target.parentNode;
          if (p && !SKIP[p.nodeName] && !insideNo(m.target)) {
            var v2 = fixText(m.target.nodeValue);
            if (v2 != null) m.target.nodeValue = v2;
            else if (!isContent(m.target) && /[٠-٩]/.test(m.target.nodeValue)) m.target.nodeValue = plain(m.target.nodeValue);
          }
        }
      }
    });
    obs.observe(document.body, { childList: true, subtree: true, characterData: true });
    /* نفضة إعادة رسم: بعض WebViews على أندرويد ١٠ بتسيب طبقة قديمة من الهيدر
       مرسومة فوق الصفحة (جرس مكرر أعلى الشاشة). تغيير الـtransform لحظة
       بيجبر الـcompositor يبني الطبقات من جديد. */
    try {
      requestAnimationFrame(function () {
        document.documentElement.style.transform = 'translateZ(0)';
        requestAnimationFrame(function () { document.documentElement.style.transform = ''; });
      });
    } catch (e) { }

    var taps = 0, tapT = 0;
    document.addEventListener('click', function (e) {
      var t = e.target && e.target.closest ? e.target.closest('.brand-title') : null;
      if (!t) return;
      var now = Date.now();
      if (now - tapT > 2500) taps = 0;
      tapT = now; taps++;
      if (taps >= 5) { taps = 0; showDiag(); }
    }, true);
  }

  /* ---------- تشخيص على الشاشة: خمس دوسات على اسم التطبيق ---------- */
  function showDiag() {
    style();
    var old = document.getElementById('diagWrap');
    if (old) old.parentNode.removeChild(old);
    var nat = window.__MOSHAF_DIAG || { note: 'no native values' };
    var rect = function (el) {
      if (!el) return 'none';
      var r = el.getBoundingClientRect();
      return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)].join(',');
    };
    var bells = [].map.call(document.querySelectorAll('.hbell'), function (b) {
      return b.id + '[' + rect(b) + ']';
    }).join(' ');
    var lines = [
      'version: ' + (nat.ver || 'unknown') + '  layer: ' + (nat.layer === 1 ? 'software' : nat.layer === 2 ? 'hardware' : nat.layer === 0 ? 'none' : '?'),
      'native: ' + JSON.stringify(nat),
      'inner: ' + window.innerWidth + 'x' + window.innerHeight + ' dpr=' + window.devicePixelRatio,
      'client: ' + document.documentElement.clientWidth + 'x' + document.documentElement.clientHeight,
      'vv: ' + (window.visualViewport ? Math.round(window.visualViewport.height) : '-'),
      'scrollY: ' + window.scrollY,
      'brand: ' + rect(document.querySelector('.brand')),
      'hacts: ' + rect(document.querySelector('.hacts')),
      'hbell: ' + bells,
      'lang: ' + lang + ' dir: ' + document.documentElement.dir
    ];
    var w = document.createElement('div');
    w.id = 'diagWrap';
    w.setAttribute('data-no-i18n', '1');
    w.style.cssText = 'position:fixed;inset:0;z-index:10000;background:rgba(4,10,7,.94);color:#f2efe6;' +
      'font:11px/1.5 monospace;padding:14px;overflow:auto;direction:ltr;text-align:left;white-space:pre-wrap';
    w.textContent = lines.join('\n\n') + '\n\n(tap to close)';
    w.addEventListener('click', function () { w.parentNode.removeChild(w); });
    document.body.appendChild(w);
  }
  window.__moshafDiagReady = function () { };

  window.MOSHAF_LANG = { pass: pass, get: function () { return lang; }, set: function (c) { try { localStorage.setItem(STORE, c); } catch (e) { } location.reload(); }, open: openSheet, t: tr };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
