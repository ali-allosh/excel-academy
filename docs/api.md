# Excel Function Academy — REST API

Base URL: `/api` (in development Vite proxies `/api` → `http://127.0.0.1:4000`; in production the
same Express process serves both the API and the static site, so the client only ever uses
relative URLs — no CORS, no localhost strings in the bundle).

* Every response is JSON (`content-type: application/json`).
* Errors are JSON too: `400 {error:"validation",issues[]}`, `401 {error:"unauthorized"|"invalid_credentials"}`,
  `403 {error:"forbidden"}`, `404 {error:"no_route"|"not_found"}`, `422 {error:"unverifiable_formulas"}`,
  `500 {error:"server_error"}` (`detail` is omitted when `NODE_ENV=production`).
* Requests are rate limited (`RATE_MAX`, default 300/min per IP) on `/api/*`.
* **Nothing here re-implements Excel.** Grading calls `engine/excelEngine.cjs` — the identical file the
  browser loads. A correct answer cannot be "right in the app, wrong on the server".

## Auth

`POST /api/auth/login` → `{ token, user:{ id,name,role,email } }`; send it back as
`Authorization: Bearer <token>`.

Without `DATABASE_URL` the server runs in **seed-file mode** with two built-in accounts (password
`demo1234`): `demo@excel.academy` (`USER`) and `admin@excel.academy` (`ADMIN`). With Postgres the
same credentials come from the `User` table (`backend/prisma/seed.js`). Roles: `USER` < `AUTHOR` ≤ `ADMIN`.

| endpoint | who | notes |
|---|---|---|
| `GET /api/auth/me` | anyone | `{ user: null }` when anonymous |
| `POST /api/auth/login` | anyone | `{ email, password }` |

## Catalog & content

### `GET /api/health`
`{ ok: true, uptimeSec, backend: "postgres" | "seed-files" }`

### `GET /api/meta`
Freshness + coverage of the generated catalog — what the footer of the UI shows.
```json
{ "backend": "seed-files", "catalogVersion": "1.0.0",
  "catalogSource": "Microsoft Support - Excel functions (by category), fetched 2026-08-28",
  "catalogSourceUrl": "https://support.microsoft.com/en-us/excel/excel-functions-by-category",
  "fetchedAt": "2026-08-28", "totalFunctions": 498, "simulatorSupported": 487,
  "simulatorCoverage": 97.8, "authoredLessons": 13, "exercises": 17, "categories": 14,
  "staleDays": 0 }
```
`staleDays` is how old the raw Microsoft snapshot on disk is (`fetchedAt` is *not* "today": it is the
mtime of the page we scraped, so a stale catalog is visible instead of being papered over).
`authoredLessons` counts hand-written lessons; every other function still has a full auto-generated
page (`"shell": true`) built from the same catalog row.

The completeness of the taxonomy is auditable, not asserted: `data/functions/catalog.json` also
carries `pageAnchors` (501 = every function link on the official page) and
`excludedFromTaxonomy` (the 3 rows Microsoft files under *"User defined functions that are
installed with add-ins"*: `CALL`, `EUROCONVERT`, `REGISTER.ID`, each with `whyAr` / `whyEn`).
`node tools/tests/catalog.test.mjs` fails when those two sets stop covering the page.

### `GET /api/categories`
`{ categories: [{ id, nameAr, nameEn, descAr, descEn, emoji, color, count, msAnchor, functionIds }] }`
The 14 categories are Microsoft's own grouping (`note: "13 official categories + Dynamic arrays view"`).

### `GET /api/functions`
Query params (validated, unknown keys ignored):

| param | meaning |
|---|---|
| `category` | category id — `math`, `lookup`, `logical`, `text`, `statistical`, `date`, `financial`, `information`, `database`, `engineering`, `web`, `cube`, `dynamic`, `compat` |
| `level` | `1`\|`2`\|`3` — matches if the function is taught at that level |
| `q` | substring of name / nameAr / summary (Arabic-aware) |
| `supported` | `true`\|`false` — runs in the simulator? |
| `hasContent` | `true`\|`false` — authored lesson exists (13 do) |
| `page`,`size` | 1-based paging, `size ≤ 500` |
| `sort` | `name` (default) \| `level` \| `-count` |

→ `{ total, page, size, results: [functionRow] }`, where a row carries
`{ id, name, nameAr, canonicalCategory, level, levels[], since, isDynamicArray, isPreview, supported,
unsupportedReasonAr, unsupportedReasonEn, msUrl, summaryAr, summaryEn, machineTranslated, hasContent }`.

### `GET /api/functions/{id}`
The full lesson if it is authored (`syntax`, `params[]`, `levels[]` with `goal`/`examples[]`,
`mistakes[]` with bad/good formulas, `tips[]`, `videos[]`, `exercises[]`, `dataset`), otherwise the
catalog row plus `"shell": true` so the client can render an honest auto-generated page.

### `GET /api/exercises?function=&level=`
`{ exercises: [{ id, function, functionName, level, dataset, cell, promptAr, promptEn, answer:{mode,require} }] }`

### `GET /api/exercises/{id}`
**Never leaks the key** — `answer` is stripped and replaced by
`grading: { mode: "value"|"both"|"cell", require: ["SUM", …], expectedType: "number" }`.

### `GET /api/videos`
```json
{ "verifiedChannelIds": true, "source": "tools/vendor/videos_yt.json",
  "channels": { "en": "excelisfun", "ar": "KhaledShaaban" },
  "videos": { "sum": [ { "id": "Pw54WUA609w", "kind": "video", "channel": "excelisfun",
                        "level": 1, "lang": "en", "url": "https://www.youtube.com/embed/Pw54WUA609w" }, … ] },
  "shellSearchFallbacks": 485,
  "policy": "Only ids verified from the channel listing are embedded; …" }
```
Only ids verified against the channel listing are embedded; everything else uses the documented
`listType=search` player and the UI labels it as such. Ids are never invented.

### `GET /api/datasets`
`{ datasets: { sales: { id, en, ar, cols, rows }, … } }` — the 12 real sheets (12 datasets: payroll,
sales, employees, grades, invoices, loans, textlab, inventory + 4 tiny lookup sheets) the engine and
the Python reference both read.

## Grading

### `POST /api/exercises/{id}/validate`
Body: `{ formula?: "=SUM(sales!H2:H13)", cell?: 9500, sheet?: "sales", generated?: <generated sheet> }`
(`formula` **or** `cell` is required; `generated` — the `answerTemplate.generated` object from the
data generator, cols and rows included — grades the answer on that sheet instead of the shipped one,
which is what a generated variant exercise needs. `generated` is a declared schema key: it used to be
stripped by validation, so a generated answer was silently graded against the base dataset).

→ `200` **always**, even for wrong answers — a wrong answer is a graded result, not an API failure:
```json
{ "exercise": "sum-L1-sales_sum", "ok": true, "mode": "both", "got": 62285, "expected": 62285,
  "error": null, "explainAr": ["مطابقة حرفية للحل النموذجي."], "explainEn": ["…"],
  "require": ["SUM"], "formula": "=SUM(sales!H2:H13)", "steps": [], "durationMs": 3 }
```
Rules: numbers compare with tolerance `1e-6` (plus `1e-9` relative); spills flatten and compare
element-wise in order; `require` is checked on the **tokenised** formula, so naming a function inside
a string literal does not pass. On success, progress is updated (`solvedExercises` when signed in).

### `POST /api/validate` — free-form grading for the simulator (no exercise needed)
Body: `{ formula, sheet = "sales", expect?, require?, mode = "value", datasets? , generated? }`
* no `expect` → inspection: `{ ok, value, error, explain, explainAr, explainEn, fixes[], functions[], steps[], spill }`
* with `expect` → the graded verdict object shown above
* `datasets` lets a client grade against its own sheet: `{ payroll_7: { cols, rows, … } }`, and
  `generated: <sheet>` is sugar for `datasets: { [generated.id]: generated }`

## Data generator

### `POST /api/data-generator`
Body: `{ dataset="sales", rows=12, seed=1, spread=0.3, pattern="sum-range", includeGrid=true, asExercise=false }`
(`rows ≤ 500`, `spread 0…2`, `pattern` from `GET /api/data-generator`).

`pattern` is one of: `sum-range` (total of a column), `avg-all`, `count-over` (values above the
median), `max-min` (largest minus smallest), `top-1` — the same five the UI offers, read from
`GET /api/data-generator` so the client can never request a pattern the server would reject.

```json
{ "id": "sales_7", "en": "sales (generated, seed 7)", "ar": "sales (مُولّد, بذرة 7)",
  "basedOn": "sales", "seed": 7, "rows_count": 12,
  "question": { "pattern": "sum-range", "sheet": "sales_7", "column": "Amount",
                "columnKey": "Amount", "columnLetter": "H", "range": "H2:H13",
                "formula": "=SUM(sales_7!H2:H13)", "answer": 64076, "error": null,
                "median": 4065, "prompt": { "ar": "…", "en": "…" } },
  "grid": { "head": ["Order #", "Date", …], "keys": ["OrderID", "Date", …],
            "types": ["text", "date", …], "rows": [[…], …] },
  "patterns": ["sum-range", "avg-all", "count-over", "max-min", "top-1"],
  "answerTemplate": { "formula": "=SUM(sales_7!H2:H13)", "sheet": "sales_7", "generated": { …full sheet… } },
  "exerciseStub": { "id": "gen_sales_7_sum-range", "level": 2, "dataset": "sales_7",
                    "answer": { "formula": "…", "value": 64076, "mode": "both", "require": ["SUM"] } } }
```

Deterministic: the same `{dataset,rows,seed,spread,pattern}` yields a byte-identical sheet (a
`mulberry32` stream the browser reproduces exactly), and `spread` genuinely jitters the numeric
columns — dates shift, percentages stay in range, ids and keys are never touched. The key is computed
by the same engine that grades it, so a question can never ship a wrong answer: `answer` is a finite
number for every pattern and `error` is null. The template is gradable as-is —
`POST /api/validate { formula, sheet, expect: answer, generated: answerTemplate.generated }`
returns `ok: true`, and the identical formula against the base `sales` dataset returns `ok: false`.

### `GET /api/data-generator`
`{ patterns[], datasets[], usage }`

## Learner state

### `GET /api/user/progress` *(auth)*
`{ completed: [{ functionId, level }], solvedExercises: ["sum-L1-sales_sum", …] }`

### `POST /api/user/progress` *(auth)*
`{ functionId, level, completed = true, seconds = 0 }` → the updated progress object.
The React app mirrors everything to `localStorage["excelAcademy.v1"]` first, so a learner keeps
progress offline and the server copy simply catches up.

## Authoring (CMS)

### `POST /api/functions/{id}/lesson` *(ADMIN or AUTHOR)*
Body: `{ level: 1, goal: { ar, en }, examples: [{ title, formula, noteAr?, noteEn?, table?: { head[], rows[][] } }], published = true }`
`422 { error:"unverifiable_formulas", detail:[{formula,error}] }` if any example does not evaluate on
the real datasets — the server refuses to publish content it cannot check.

### `POST /api/admin/refresh` *(ADMIN)*
Returns `queued: false` plus the **real** pipeline, in order, every entry a file that exists in this
repo (an admin endpoint naming scripts nobody wrote would be worse than none). The refresh needs the
network and Python, so it runs on the deploy host rather than inside a request:

```
node tools/refetch_ms_catalog.mjs       re-scrape Microsoft's page; refuses a truncated/blocked fetch
bash tools/vendor/refetch_youtube.sh     refresh video candidates (only verified ids are embedded)
python3 tools/seedgen/build_catalog.py   rebuild data/functions/catalog.json (+ Arabic audit trail)
node tools/tests/mkgolden.mjs            recompute every golden answer from the datasets
python3 tools/seedgen/build_seed.py      rebuild seed/*.json
node backend/prisma/seed.js              optional: push the same payload into Postgres
python3 tools/seedgen/build_site.py      regenerate docs/ (GitHub Pages)
node tools/compile_css.mjs && npm --workspace app run build
bash tools/run_tests.sh                  the whole suite
```

`npm run refresh` is the same chain. Nothing is ever overwritten on a failed fetch:
`refetch_ms_catalog.mjs` checks the page for the anchors it expects (`XLOOKUP`, `REGEXTEST`,
`TRIMRANGE`, …) and that it is at least 60 % the size of the snapshot on disk, and exits non-zero
leaving the previous copy in place — a silently empty catalog would be much worse than a stale one.

## Environment

| var | default | meaning |
|---|---|---|
| `PORT` | `4000` | listen port (bound to `0.0.0.0`) |
| `DATABASE_URL` | — | set to use Postgres/Prisma instead of `seed/*.json` |
| `SERVE_SITE` | on | `0` disables serving `docs/` (API only) |
| `JWT_SECRET` | dev value | **must** be set in production |
| `JWT_TTL` | `30d` | token lifetime |
| `CORS_ORIGIN` | reflected | comma-separated allow-list |
| `RATE_MAX` | `300` | requests per minute per IP |
| `NODE_ENV` | — | `production` hides error `detail` |

The contract above is asserted by `backend/tests/api.test.mjs` (68 checks, including
"all 17 shipped model solutions are accepted", "wrong answers are rejected and remove progress",
"the key the generator ships is a finite number for every pattern", "spread>0 actually rewrites the
numeric cells", "a generated key is graded on the generated sheet", RBAC 401/403 and `SERVE_SITE`
serving the Pages bundle). It spawns its own server on `TEST_PORT` in seed-file mode, so it needs no
database — CI runs it exactly like this. The full local gate is `bash tools/run_tests.sh`.
