# Excel Function Academy · أكاديمية دوال إكسل

> ### ▶ افتح التطبيق · Open the app
> 1. في GitHub: **Settings → Pages → Source: “Deploy from a branch” → Branch: `main` → folder: `/ (root)` → Save**.
> 2. بعد دقيقة تقريبًا افتح `https://<اسم-حسابك>.github.io/<اسم-المستودع>/` — ستجد التطبيق.
> 3. بلا إنترنت: نزّل المستودع وافتح الملف `docs/index.html` بنقر مزدوج (لا تنصيب، لا أوامر، لا خادم).
>
> **ما تراه الآن هو `README.md` — صفحة وصف المستودع، وليست التطبيق.** التطبيق لا يعمل داخل صفحة GitHub؛
> يعمل من رابط Pages في الخطوة 2، أو من الملف في الخطوة 3. (الجذر `index.html` في المستودع يتولّى التحويل
> إلى `docs/index.html`، لذلك لا يهم أي مجلد تختاره في الخطوة 1.)

**Learn every Excel function the way Microsoft classifies them — in Arabic and in English, with a real
formula engine that grades your answers, one embedded video lesson per level, and auto-graded
exercises whose model solutions are machine-verified against real data.**

| | |
|---|---|
| Live demo | the URL from step 2 above — GitHub Pages, no backend needed, no secrets to configure |
| The app | `docs/index.html` — a **single self-contained file** (814 KB): no CDN, no build, no login, works from `file://` and offline |
| React app | same features + Zustand + Tailwind (RTL/LTR), served by the Express backend or by Vite (`app/`) |
| Backend | Express + Prisma (PostgreSQL) REST API — `docs/api.md` documents every route |
| Catalog | **498 functions** in Microsoft's own 13 categories + a Dynamic-arrays view, re-scrapable from the official page |
| Simulator | **487 of 498** functions evaluate in the bundled engine (**97.8 %** coverage) |
| Tests | 7 suites · **784 checks**, all green (`bash tools/run_tests.sh`): catalog 25 · engine 295 · datasets 185 · content 66 · site 103 · react 42 · api 68 |
| Languages | العربية (RTL) · English (LTR), dark/light theme, preference persisted |

---

## 1. What is in the box

```
excel-academy/
├── docs/                    GitHub Pages site — this folder IS the deployed artifact
│   ├── index.html             the entire dependency-free app (Tailwind CSS compiled in, data inlined)
│   ├── engine.js              the formula simulator, loaded by the React app too
│   ├── data/*.json            catalog, categories, functions, exercises, videos, datasets, manifests
│   ├── app/                   the React + Zustand build (also served at /app/)
│   └── api.md                 the REST contract, asserted by backend/tests/api.test.mjs
├── engine/excelEngine.cjs   one engine for everything: browser, React app, API, tests
├── app/                     React 18 + Vite + Tailwind (RTL) — the "stack" front end
│   ├── src/screens/*.jsx      Dashboard · Category · FunctionDetail · Practice · Progress · Content(CMS) · ApiDoc · Settings
│   └── site/                  the dependency-free Pages build source (same design system)
├── backend/                 Express + Prisma API
│   ├── src/api.js             routes, auth (JWT), rate limiting, static site serving
│   ├── src/services/          store (seed files | Postgres), grading, catalog, generator, errors
│   └── prisma/{schema,seed}   PostgreSQL schema + seed importer
├── data/                    generated, committed, and auditable
│   ├── functions/catalog.json   498 rows: name, categories, level, summary (ar/en), msUrl, supported…
│   └── datasets/index.json      12 real sheets (10–120 rows) used by lessons, exercises and goldens
├── seed/                    the same payload split for the API (categories/functions/lessons/exercises/videos)
├── tools/
│   ├── seedgen/               ds.py · build_catalog.py · build_seed.py · build_site.py · core.py · arlex.py
│   ├── tests/                 engine · datasets · core · catalog · smoke · react · refcheck.py · mkgolden.mjs
│   ├── vendor/                the raw Microsoft page + verified YouTube ids + refetch_youtube.sh
│   ├── refetch_ms_catalog.mjs refresh the ONE official source, safely
│   ├── compile_css.mjs        Tailwind → the CSS inlined into docs/index.html
│   ├── sync_app_public.mjs    mirror docs/{data,engine.js} into app/public (dev app reads the same bytes)
│   └── run_tests.sh           the whole suite, in the order that makes failures readable
└── scripts/package_zip.py     build the distributable zip
```

## 2. Run it

**Just open the site** — no install, no network:

```bash
open docs/index.html                     # or double-click it; it also works from a static host
python3 -m http.server 8081 --directory docs   # → http://localhost:8081
```

**The full stack** (React dev server + API + Prisma optional):

```bash
npm install --legacy-peer-deps           # root installs the app/ and backend/ workspaces
npm run build:all                        # Tailwind → Pages bundle → React build → app/public mirror
npm run api                              # Express on :4000, serves docs/ AND /api (seed-file mode, no DB)
npm run dev                              # Vite on :5173, proxies /api → :4000
# demo accounts (seed-file mode and prisma/seed.js): demo@excel.academy / admin@excel.academy · demo1234
```

With PostgreSQL instead of the JSON seed files:

```bash
cd backend && npx prisma migrate dev && node prisma/seed.js
DATABASE_URL=postgresql://… npm start    # store.js then answers from Prisma, same routes
```

**Verify everything** (`npm test`):

```bash
bash tools/run_tests.sh          # catalog → engine → datasets → core → site → react → api
bash tools/run_tests.sh --quick  # data + content only
npm run check                    # docs/index.html is not stale relative to seed/ (CI runs this too)
```

## 3. The pedagogy (why the levels are not a random split)

Each function is taught across **three cumulative levels** — and a function may appear in several
levels because the *skill* accumulates, not the name:

| level | goal | example for `TEXTJOIN` |
|---|---|---|
| **L1 · أساسيات** | use the function on a plain range | `=TEXTJOIN("-",TRUE,textlab!B2:B6)` |
| **L2 · احترافي** | combine it with a second idea | build a SKU from three columns; `ROWS(UNIQUE(…))` |
| **L3 · متقدم** | compose it with the dynamic-array engine | `=TEXTJOIN("، ",TRUE,UNIQUE(FILTER(sales!E2:E13,sales!H2:H13>=5000)))` |

13 functions are **fully authored** (SUM, IF, VLOOKUP, XLOOKUP, INDEX, MATCH, SUMIFS, COUNTIFS,
AVERAGEIFS, FILTER, SORT, UNIQUE, TEXTJOIN): 39 level-lessons, 17 exercises, common-mistake panels,
tips, and one verified YouTube lesson per level for the English channel (excelisfun) and the Arabic
channel (KhaledShaaban) — embedded in the page, never a click-out link.
The remaining 485 functions get a complete auto-generated page (definition, syntax from Microsoft,
level, category, related functions, simulator shortcut) and are marked as such: the academy never
pretends a stub is a lesson.

**Grading is honest.** Every exercise key is a formula the engine evaluates on the real dataset —
`answer.require` also lists the functions the learner must use, checked on the tokenised formula (so
`=SUM(...)` inside a string does not count). `tools/tests/refcheck.py` re-derives every golden
number in independent pure-Python arithmetic; `mkgolden.mjs` re-derives them from the engine, and
the two must agree — a lesson whose answer is wrong cannot ship.

## 4. "All functions, kept up to date" — the refresh pipeline

The catalog is not hand-maintained. `data/functions/catalog.json` is parsed from Microsoft's own
[*Excel functions (by category)*](https://support.microsoft.com/en-us/excel/excel-functions-by-category)
page, and the raw HTML snapshot is committed (`tools/vendor/probe_ok.html`) because the freshness
date the UI shows is derived from it. To refresh everything:

```bash
npm run refresh       # refetch → build_catalog → mkgolden → build_seed → build:all
bash tools/run_tests.sh
```

Guarantees, each of them tested:

* `refetch_ms_catalog.mjs` **refuses a bad fetch** (missing `XLOOKUP`/`REGEXTEST`/`TRIMRANGE` anchors,
  or < 60 % of the previous size) and leaves the last good snapshot in place.
* `tools/tests/catalog.test.mjs` re-parses the page independently and proves **every** function link
  on it is either in the catalog or explicitly excluded with a reason — today the only 3 excluded are
  Microsoft's *"User defined functions that are installed with add-ins"* (`CALL`, `EUROCONVERT`,
  `REGISTER.ID`). It also verifies the counts the UI prints, the category membership, and that
  `supported` matches the keys the engine really implements.
* `simulatorSupported` / `unsupportedReasonAr` / `unsupportedReasonEn` are **diffed against the engine
  on every build**, so a page never claims a function works when it does not (11 are external-data
  functions such as `STOCKHISTORY`, `WEBSERVICE`, `GETPIVOTDATA`).
* Arabic summaries: 27 are hand-written; the other 471 are drafted by a controlled lexicon
  (`tools/seedgen/arlex.py`) and honestly flagged `machineTranslated: true`, which the UI renders as a
  "ترجمة آلية — تنتظر مراجعة" pill and the CMS lists as a review queue. `arlex` **keeps the English
  sentence when it cannot translate a row cleanly** — a half-translated page reads as broken, and the
  academy deliberately never produces that.

## 5. Videos: verified or labelled, never invented

`tools/vendor/videos_yt.json` holds the YouTube ids that were verified against the channel listings
(48 embeds across the 13 flagships, EN + AR, one per level where the channel has a matching lesson).
Everything else uses the documented `listType=search` player *and* an explicit badge saying the id is
unverified, plus a real search link. No id is ever fabricated, and `npm run refresh` can re-derive
candidates with `bash tools/vendor/refetch_youtube.sh`.

## 6. Arabic-first, RTL-correct

`dir="rtl"` with a logical-property stylesheet, an `en`/`ltr` toggle that flips the whole layout, and
**every** string — buttons, tabs, error messages, engine diagnostics — exists in both languages.
Error text is generated bilingually (`describeError`), so `#N/A` explains itself in Arabic to an
Arabic learner. Numbers, formulas and function names stay LTR inside RTL paragraphs
(`unicode-bidi: isolate`), tables keep Excel's row/column order, and the theme (dark/light) is
persisted with the language in `localStorage["excelAcademy.v1"]`.

## 7. API (`docs/api.md` is the contract, `backend/tests/api.test.mjs` enforces it)

```
GET  /api/health · /api/meta · /api/categories · /api/videos · /api/datasets
GET  /api/functions?category=&level=&q=&supported=&hasContent=&page=&size=&sort=
GET  /api/functions/:id                       lesson if authored, catalog row + "shell": true otherwise
GET  /api/exercises · /api/exercises/:id       the key is never leaked (grading metadata only)
POST /api/exercises/:id/validate               {formula|cell, sheet, generated?} → graded verdict, 200 even when wrong
POST /api/validate                             free-form grading/inspection for the simulator
POST /api/data-generator                       deterministic exercise variant + self-computed key
POST /api/user/progress · GET  /api/user/progress            (auth)
POST /api/functions/:id/lesson                 (ADMIN/AUTHOR) refuses unverifiable formulas with 422
POST /api/admin/refresh                        (ADMIN) the real regeneration commands, in order
POST /api/auth/login · GET /api/auth/me
```

The React client treats *"the API is not there"* as normal: every call degrades to the local engine
(`via: "local"`), so the Pages build and `file://` are fully functional without a server, and progress
is mirrored to `localStorage` first and simply caught up when a server is reachable.

## 8. Deploy to GitHub Pages

Two supported paths — both are wired:

1. **Actions (recommended).** Settings → Pages → *Source: GitHub Actions*. `.github/workflows/pages.yml`
   rebuilds the CSS and the React bundle, checks that the site is self-contained, and uploads `docs/`.
2. **Branch.** Settings → Pages → *Source: Deploy from a branch* → `main` / `/docs`. `docs/` is committed
   (including `docs/app/` and `docs/.nojekyll`), so this works with no CI at all.

`.github/workflows/ci.yml` runs the full suite plus a freshness check on every push and pull request.

Publishing the repo itself:

```bash
cd excel-academy
git init -b main && git add -A && git commit -m "Excel Function Academy — 498 functions, RTL Arabic, real formula engine"
git remote add origin https://github.com/<your-user>/excel-academy.git && git push -u origin main
# then: Settings → Pages → Source: GitHub Actions (the workflow does the rest) — or Deploy from a branch → main /docs
```

## 9. License and data provenance

MIT for the code. Function names, categories, syntax and summaries come from Microsoft's official
documentation (each row keeps its `msUrl` and the snapshot it was parsed from); lesson/exercise video
ids reference public YouTube videos and are embedded, not copied. The 12 datasets are synthetic
business data (payroll, sales, inventory, grades, loans, …) generated by `tools/seedgen/ds.py`.
