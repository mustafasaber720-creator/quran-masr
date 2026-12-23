#!/usr/bin/env python3
"""يزامن صفحة التحميل مع مصدر واحد للحقيقة.

بيقرا رقم الإصدار من APP_VER في app.js، ويجيب حجم ملف الأبك من آخر إصدار
على جيت هاب، ويكتب الاتنين في get/index.html (الرابط + data-bytes + السطر
الاحتياطي اللي تحت الزرار). شغّله قبل أي نشر: python3 sync_version.py
"""
import json, re, sys, urllib.request, pathlib

ROOT = pathlib.Path(__file__).resolve().parent
REPO = 'mustafasaber720-creator/quran-masr'
PAGE = ROOT / 'get' / 'index.html'
AR = '٠١٢٣٤٥٦٧٨٩'

def ar(s):
    return ''.join(AR[int(c)] if c.isdigit() else c for c in str(s))

app = (ROOT / 'app.js').read_text(encoding='utf-8')
m = re.search(r"APP_VER\s*=\s*'([0-9]+(?:\.[0-9]+)*)'", app)
if not m:
    sys.exit('مش لاقي APP_VER في app.js')
ver = m.group(1)

size = None
try:
    req = urllib.request.Request(
        f'https://api.github.com/repos/{REPO}/releases/tags/v{ver}',
        headers={'Accept': 'application/vnd.github+json'})
    with urllib.request.urlopen(req, timeout=20) as r:
        rel = json.load(r)
    apk = [a for a in rel.get('assets', []) if a['name'].lower().endswith('.apk')][0]
    size = apk['size']
    url = apk['browser_download_url']
except Exception as e:  # النت مقطوع؟ سيب الحجم القديم وغيّر الإصدار بس
    print('تحذير: مقدرتش أجيب بيانات الإصدار من جيت هاب:', e, file=sys.stderr)
    url = None

page = PAGE.read_text(encoding='utf-8')
before = page

# 1) رابط التحميل و data-bytes
if url:
    page = re.sub(r'(<a class="btn" id="dl" href=")[^"]+(")',
                  lambda mm: mm.group(1) + url + mm.group(2), page, count=1)
    page = re.sub(r'(<a class="btn" id="dl"[^>]*data-bytes=")[0-9]+(")',
                  lambda mm: mm.group(1) + str(size) + mm.group(2), page, count=1)

# 2) السطر الاحتياطي تحت الزرار: «الإصدار ٢.١٣.٢ · ١٤١ ميجابايت»
if size is None:
    sm = re.search(r'id="dlMeta">[^<]*?·\s*([٠-٩]+)\s*ميجابايت', page)
    size_txt = sm.group(1) if sm else None
else:
    size_txt = ar(round(size / 1048576))
if size_txt:
    page = re.sub(r'(<span id="dlMeta">الإصدار\s*)[٠-٩.]+(\s*·\s*)[٠-٩]+(\s*ميجابايت)',
                  lambda mm: mm.group(1) + ar(ver) + mm.group(2) + size_txt + mm.group(3),
                  page, count=1)

if page == before:
    print(f'مفيش تغيير — الصفحة متزامنة مع {ver}')
else:
    PAGE.write_text(page, encoding='utf-8')
    for line in page.splitlines():
        if 'dlMeta' in line or 'class="btn" id="dl"' in line:
            print('اتحدّث:', line.strip()[:160])
print('الإصدار', ver, '· الحجم', size_txt, 'ميجابايت')
