# GITHUB.md — عبوة الرفع إلى GitHub · the upload pack

كل ما يلزم لرفع المستودع ونشره على GitHub Pages موجود في هذا الملف: النصّ الذي تُلصقه في *About*،
الوسوم (topics)، روابط الصفحات، إعدادات النشر، وقائمة تحقّق نهائية. لا يوجد أيّ ملف ناقص خارج هذا —
المجلد `/excel-academy` نفسه هو المشروع، ونسخته المضغوطة `/excel-academy.zip`.

---

## 0) ماذا ترفع؟

| ما ترفعه | المصدر | ملاحظة |
|---|---|---|
| محتويات المجلد كما هي | `/home/user/excel-academy` | فيه `docs/` المبنيّ + `node_modules` محليًا فقط |
| أو الأرشيف الجاهز | `/home/user/excel-academy.zip` | 110 ملفًا · ≈ 1 MB · بدون `node_modules` ولا ملفات حالة مؤقتة |

`docs/` هو مجلد النشر نفسه (GitHub Pages يقرأه مباشرة)، و`node_modules` مُستثنى في `.gitignore`.

---

## 0-أ-٢) إن كان المستودع مرفوعًا بالفعل: 4 ملفات تُحدِّثه (لا أكثر)

| # | الملف | حجمه | ماذا يغيّر |
|---|---|---|---|
| 1 | `index.html` | 2,334 B | **جديد** — في جذر المستودع: يحوّل Pages إلى `docs/index.html` مع الحفاظ على المسار |
| 2 | `404.html` | 2,769 B | **جديد** — يلتقط أي رابط خاطئ/عميق ويعيدك إلى التطبيق |
| 3 | `README.md` | 13,713 B | أول ما يراه الزائر صار ثلاث خطوات بدل جدول أرقام |
| 4 | `GITHUB.md` | هذا الملف | يشرح ما تراه بعد الرفع وكيفية تفعيل Pages |

خامسٌ في `pages-root-fix.zip` اسمه `DO-NOT-UPLOAD-read-me-first.txt` — تعليمات، **لا ترفعه**.
وأحجام الأربعة مذكورة في الجدول؛ الحزمة كلها أقل من 20 kB، وهي 4 ملفات — تحت حدّ الـ100 في رفع المتصفح.

---

## 0-ب) «Yowza, that’s a lot of files» — حدّ الـ100 ملف في رفع المتصفح

رفعُ المتصفح (Add file → Upload files) يرفض أكثر من 100 ملف في المرّة، والمستودع فيه **103 ملفات**.
الحلّ جاهز في المستودع نفسه، ثلاث طرق حسب ما تفضّله:

| طريقة | الأمر | الناتج |
|---|---|---|
| **git (الأفضل)** | انسخ المشروع ثم `git push` (القسم 4) | كل شيء في commit واحد، بلا حدود |
| **مجلدان للرفع المتتالي** | `npm run package:parts` (أو `python3 scripts/package_zip.py --split ../upload-parts`) | `upload-parts/part-1` (44 ملفًا: الموقع كاملًا) ثم `part-2` (59 ملفًا: المصدر والـ CI) — كل جزء تحت الحدّ، وكلّهما معًا = 103 بلا تكرار ولا نقص (متحقَّق آليًا) |
| **موقع فقط، فورًا** | `npm run package:site` | `excel-academy-pages.zip` · **29 ملفًا** · محتويات `docs/` في جذر الأرشيف → ارفعها دفعة واحدة، ثم Pages = *Deploy from a branch → main / (root)* |

ملاحظات تُجرَّب عادةً بالندم، فلتُقرأ الآن:
- اسحب **محتويات** مجلد الجزء إلى صفحة الرفع. لو ظهر مجلد `part-1` داخل الشجرة فاحذفه من محرّر
  الموقع (الملفات مكانها جذر المستودع).
- كل مجلد جزء فيه `UPLOAD-THIS-FOLDER.txt` (تعليمات، لا كود): أخرجْه من التحديد أو
  احذفْه من المستودع بعد انتهاء الرفع. ولكل جزء `part-N.zip` جاهز أيضًا.
- اعمل Commit لكل جزء قبل رفع التالي، وإلا بدت قائمة «أكثر من 100» كأنها لم تتغيّر.
- الحدّ 100 ملف لا علاقة له بحجم الملفات: أكبر ملف متتبَّع هنا `docs/index.html` بـ 833,396 بايتًا
  (≈ 814 KiB)، أي بعيدًا عن حدّ 25 MB لكل ملف.
- الملفات الكبيرة/الثنائية لا مشكلة فيها هنا، لكن لو أردت تاريخًا نظيفًا فاستخدم git: رفع المتصفح
  يصنع commit لكل دفعة بلا رسائل.

## 0-أ) بعد الرفع: هذه الصفحة ليست التطبيق

صفحة المستودع على GitHub تعرض `README.md` (جدول الأرقام والمزايا) — **وليس التطبيق**. التطبيق يُفتح من
أحد مكانين فقط:

1. **GitHub Pages** — فعّله: `Settings → Pages → Source: Deploy from a branch → Branch: main → folder: / (root) → Save`
   ثم بعد نحو دقيقة افتح `https://<اسم-حسابك>.github.io/<اسم-المستودع>/`.
   الجذر `index.html` في المستودع يحوّل تلقائيًا إلى `docs/index.html`، لذلك **لا يهمّ أي مجلد تختاره**
   (`/` أو `/docs`) — الاثنان يفتحان نفس التطبيق. هذا الملف مُولَّد من `build_site.py` ومُختبَر.
2. **من جهازك بلا إنترنت** — افتح `docs/index.html` بنقر مزدوج (أو شغّل `python3 -m http.server` داخل
   `docs/`). لا تنصيب، لا أوامر، لا CDN.

لو ظهر رابط Pages صفحة `404` بعد التفعيل: الانتظار دقيقة أخرى يحلّها غالبًا (النشر ليس فوريًا)؛ وإن
استمر فراجع `Actions → pages build and deployment` هل نجح، وهل الفرع `main`.

---

## 0) الاسم والعنوان (اللذان يظهران أعلى الصفحة)

| الحقل | ما تكتبه |
|---|---|
| **Repository name** | `excel-academy` |
| **Description / عنوان About** | `Excel Function Academy — أكاديمية دوال إكسل` |
| **حقل Description عند الإنشاء** (سطر واحد، 174 حرفًا من 350) | انسخ من §1 بالأسفل |

العنوان المختصر إن أردت وصفًا من سطر واحد فقط:

```text
Learn every Excel function Microsoft documents — in Arabic and English, with a real formula engine that grades your answers. 498 functions, 3 levels, offline on GitHub Pages.
```

وبالعربية (سطر واحد، 153 حرفًا):

```text
تعلَّم كل دوال Excel التي توثّقها مايكروسوفت بالعربي والإنجليزي، مع محرك صيغ حقيقي يصحّح إجاباتك. 498 دالة، 3 مستويات، ويعمل دون إنترنت على GitHub Pages.
```

---

## 1) نصّ *Description* — الصقه كما هو (GitHub → Settings → About → Description)

```text
Learn every Excel function Microsoft documents — Arabic (RTL) + English, with a real formula engine that grades your answers, 3 cumulative levels, embedded video lessons, auto-graded exercises, a CMS and a data generator. 498 functions, 487 simulated, offline GitHub-Pages app, no CDN.
```

**Website** (في نفس اللوحة): `https://<اسم-حسابك>.github.io/excel-academy/`

إن كان النصّ أعلاه طويلًا على ذوقك، هاتان نسختان جاهزتان (الحقل واحد فقط — اختر واحدة):

**نسخة أقصر (173 حرفًا):**

```text
Learn every Excel function Microsoft documents — Arabic + English, with a formula engine that grades your answers. 498 functions, 3 levels, offline GitHub Pages app, no CDN.
```

**نسخة عربية (183 حرفًا)** (لو أردتَ واجهة المستودع عربية؛ GitHub لا يترجم الحقل، واللاتينية فيه تبقى كما كُتبت):

```text
تعلَّم كل دوال Excel التي توثّقها مايكروسوفت — عربي (RTL) وإنجليزي، مع محرك صيغ حقيقي يصحّح إجاباتك، و3 مستويات متدرّجة، ودروس فيديو مضمّنة، وتطبيقات تعمل دون إنترنت عبر GitHub Pages.
```

قواعد الحقل (GitHub → Settings → About): الحدّ **350 حرفًا**، سطر واحد بلا فقرة ثانية، لا رابط داخله (الرابط يذهب إلى *Website* وحده)، ولا إيموجي إن كنتَ تنوي أرشفته في محركات البحث.

## 2) الوسوم — Topics (حتى 20 وسمًا، اكتبها مفصولة بمسافة)

```text
excel microsoft-excel excel-formulas formula-engine learning-platform education arabic rtl i18n
react zustand tailwind express prisma postgresql github-pages open-data offline-first
```

## 3) شارات أعلى الـ README (اختيارية — استبدل `<user>` باسم حسابك)

```markdown
[![CI](https://github.com/<user>/excel-academy/actions/workflows/ci.yml/badge.svg)](https://github.com/<user>/excel-academy/actions/workflows/ci.yml)
[![Pages](https://github.com/<user>/excel-academy/actions/workflows/pages.yml/badge.svg)](https://github.com/<user>/excel-academy/actions/workflows/pages.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[498 functions](data/functions/catalog.json) · [487 simulated](docs/index.html) · [API contract](docs/api.md)
```

---

## 4) النشر — طريقان، وكلاهما مُهيّأ في المستودع

### أ) عبر GitHub Actions (موصى به)
```bash
cd excel-academy
git init -b main
git add -A
git commit -m "Excel Function Academy — 498 functions, RTL Arabic, real formula engine, GitHub-Pages ready"
git branch -M main
git remote add origin https://github.com/<user>/excel-academy.git
git push -u origin main
```
ثم: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
`.github/workflows/pages.yml` يعيد بناء CSS وحزمة React، ويتأكد أن `docs/index.html` غير قديم،
وينشر `docs/` كـ artifact. مع `.github/workflows/ci.yml` تُجرى 7 حِزم اختبارات (784 فحصًا) في كل push.

### ب) بدون Actions إطلاقًا (أسرع)
نفس أوامر `git push` أعلاه، ثم: **Settings → Pages → Source: Deploy from a branch → `main` → `/docs`**.
هذا يعمل لأن `docs/` مبنيّ ومُلتزَم في المستودع (بما فيه `docs/app/`)، ولأن `docs/.nojekyll` موجود
فيوقف Jekyll عن العبث بالملفات، و`docs/404.html` يعيد توجيه أيّ رابط خاطئ إلى التطبيق مع الحفاظ على `#hash`.

---

## 5) قائمة تحقّق قبل الرفع (كل بند متحقّق بالفعل في هذه النسخة)

- [x] `README.md` في الجذر — شرح، تشغيل، المعمارية، الحدود، رخصة البيانات.
- [x] `LICENSE` (MIT) + فقرة أصل البيانات (مايكروسوفت / يوتيوب / بيانات اصطناعية).
- [x] `.gitignore` — يُبقي `node_modules` وملفات الحالة المؤقتة خارج المستودع، ويُبقي `docs/app/` **داخله**.
- [x] `.github/workflows/ci.yml` + `.github/workflows/pages.yml` — الصيغة تحققت بـ YAML parser (8 و6 خطوات).
- [x] `docs/` قابل للنشر كما هو: `index.html` مكتفٍ بذاته (813.9 KB، بلا أيّ طلب خارجي باستثناء تضمين الفيديو)،
      `engine.js`، `data/*.json`، `app/`، `api.md`، `.nojekyll`، `404.html`.
- [x] `npm run check` يمرّ: `docs/index.html is current (833396 bytes)`.
- [x] `bash tools/run_tests.sh` يمرّ بالكامل (catalog 25 · engine 295 · datasets 185 · core 66 · site 103 · react 42 · api 68).
- [x] `scripts/package_zip.py` يعيد توليد الأرشيف ويتحقّق منه (`testzip()` + بنود مطلوبة + بيت التنفيذ لملفات `.sh`).
- [ ] استبدل `<user>` / `<اسم-حسابك>` في الروابط أعلاه — هذا كل ما يلزم تعديلُه.

## 6) لو أردت اسمًا مختلفًا للمستودع

الأسماء غير مكرّسة في الكود: `base: "./"` في `app/vite.config.js` يعني أن المسار الفرعي
(`/أي-اسم/`) يعمل دون تعديل. وحده رابط الـ Pages في README/هذا الملف يحتاج تغيير `excel-academy`.

## 7) تحديث المحتوى لاحقًا (متطلب «كل الدوال مع التجديد أولًا بأول»)

```bash
npm run refresh        # يعيد الجلب من صفحة مايكروسوفت ثم يبني الكتالوج/الذهبيات/البذرة/الموقع
bash tools/run_tests.sh
git add -A && git commit -m "refresh catalog" && git push
```
`tools/refetch_ms_catalog.mjs` يرفض أيّ جلب ناقص (أنكرات مفقودة أو حجم < 60 % من النسخة السابقة)
ويترك اللقطة السابقة سالمة كما هي، و`tools/tests/catalog.test.mjs` يفشل البناء لو خرجت دالة من صفحة مايكروسوفت
عن الكتالوج دون سبب موثّق — لذلك «النسيان» مستحيل عمليًا.
