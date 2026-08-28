/**
 * api.test.mjs — contract test for the REST API, run against the real server.
 *   node backend/tests/api.test.mjs
 * Uses seed-file mode (no DATABASE_URL), so it works in CI without Postgres.
 * It asserts the *contract* in docs/api.md, including that grading is engine-true: every shipped
 * exercise key must be accepted by the server, and every wrong answer must be rejected.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const PORT = Number(process.env.TEST_PORT || 4321);
const BASE = `http://127.0.0.1:${PORT}`;
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; } else { fail++; console.log(" FAIL:", name, extra === undefined ? "" : JSON.stringify(extra).slice(0, 240)); } };
const jget = async (p, init = {}) => {
  const opt = { method: init.method || "GET", ...init };
  const r = await fetch(BASE + p, opt);
  return { status: r.status, body: await r.json().catch(() => null) };
};

const child = spawn(process.execPath, [path.join(ROOT, "backend", "src", "api.js")], {
  cwd: ROOT, env: { ...process.env, PORT: String(PORT), SERVE_SITE: "0", NODE_ENV: "test" }, stdio: ["ignore", "pipe", "pipe"],
});
let out = "";
child.stdout.on("data", (d) => { out += d; });
child.stderr.on("data", (d) => { out += d; });

async function waitFor() {
  for (let i = 0; i < 120; i++) {
    try { const r = await fetch(`${BASE}/api/health`); if (r.ok) return true; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 120));
  }
  return false;
}

/** answerTemplate → /api/validate body, exactly as a client would do it. */
function toRequest(gen) {
  const t = gen.answerTemplate;
  return { formula: t.formula, sheet: t.sheet, expect: gen.question.answer,
           datasets: { [t.sheet]: { id: t.sheet, cols: gen.grid.head.map((name) => ({ name })), rows: gen.grid.rows } } };
}

async function run() {
  if (!await waitFor()) { console.log("server never came up:\n" + out); process.exit(1); }

  const health = await jget("/api/health");
  ok("GET /api/health", health.status === 200 && health.body.ok === true, health.body);
  ok("health reports the seed-file backend", health.body.backend === "seed-files", health.body);

  const meta = await jget("/api/meta");
  ok("GET /api/meta", meta.body.totalFunctions >= 490 && meta.body.fetchedAt, meta.body);
  ok("meta exposes simulator coverage", typeof meta.body.simulatorCoverage === "number", meta.body);

  const cats = await jget("/api/categories");
  ok("GET /api/categories = 14", cats.body.categories?.length === 14, cats.body.categories?.length);
  ok("categories are bilingual", cats.body.categories.every((c) => c.nameAr && c.nameEn), null);

  const list = await jget("/api/functions?category=lookup&size=100");
  ok("GET /api/functions?category=lookup", list.body.results?.length === 40, list.body.total);
  const filt = await jget("/api/functions?q=xlookup&size=10");
  ok("search by name finds XLOOKUP", filt.body.results?.some((f) => f.name === "XLOOKUP"), filt.body.results?.map((f) => f.name));
  const lv = await jget("/api/functions?level=3&category=lookup&size=100");
  ok("level filter narrows results", lv.body.results.every((f) => (f.levels || [f.level]).includes(3)), lv.body.results.slice(0, 3));
  const bad = await jget("/api/functions?level=9");
  ok("invalid level is a 400 with issues", bad.status === 400 && Array.isArray(bad.body.issues), bad.body);

  const one = await jget("/api/functions/sum");
  ok("GET /api/functions/sum has 3 levels", one.body.lessons?.length === 3, one.body.lessons?.map((l) => l.level));
  ok("lesson examples carry real formulas", one.body.lessons.every((l) => (l.examples || []).every((e) => /^=/.test(e.formula))), null);
  const shell = await jget("/api/functions/regextest");
  ok("a shell function resolves with isPreview + no content", shell.status === 200 && shell.body.shell === true, shell.body && { id: shell.body.id, shell: shell.body.shell });
  ok("unknown function is 404", (await jget("/api/functions/nope_nope")).status === 404);

  const ex = await jget("/api/exercises?function=sum");
  ok("GET /api/exercises?function=sum", ex.body.exercises?.length >= 2, ex.body.exercises?.length);
  const exId = ex.body.exercises[0].id;
  const pub = await jget(`/api/exercises/${exId}`);
  ok("exercise GET never leaks the answer formula", pub.body.answer === undefined, Object.keys(pub.body || {}));
  ok("exercise GET exposes grading mode", !!pub.body.grading?.mode, pub.body.grading);

  // every shipped key must be accepted by the server
  const all = JSON.parse(fs.readFileSync(path.join(ROOT, "seed", "exercises.json"), "utf8")).exercises;
  let accepted = 0, rejected = [];
  for (const e of all) {
    const body = e.answer.mode === "cell" ? { cell: String(e.answer.value) } : { formula: e.answer.formula, sheet: e.dataset };
    const r = await jget(`/api/exercises/${e.id}/validate`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (r.status === 200 && r.body.ok) accepted++; else rejected.push([e.id, r.status, r.body?.error, (r.body?.explainEn || []).join(";")]);
  }
  ok(`server accepts all ${all.length} model solutions`, accepted === all.length, rejected.slice(0, 6));

  // wrong answers must be rejected, with a bilingual explanation
  const w1 = await jget(`/api/exercises/${exId}/validate`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ formula: "=1+1", sheet: "sales" }) });
  ok("wrong value rejected", w1.status === 200 && w1.body.ok === false, w1.body);
  ok("rejection explains itself in both languages", w1.body.explainAr?.length > 0 && w1.body.explainEn?.length > 0, w1.body);
  const w2 = await jget(`/api/exercises/${exId}/validate`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ formula: "not a formula" }) });
  ok("unparseable input is a graded failure, not a 500", w2.status === 200 && w2.body.ok === false && w2.body.error, w2.body);
  const w3 = await jget(`/api/exercises/${exId}/validate`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({}) });
  ok("empty body is a 400", w3.status === 400, w3.body);

  // require[] must be enforced: same value, wrong function
  const both = all.find((e) => e.answer.mode !== "cell" && (e.answer.require || []).length);
  const rw = await jget(`/api/exercises/${both.id}/validate`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ formula: String(both.answer.formula).replace(`${both.answer.require[0]}(`, "SUM("), sheet: both.dataset }) });
  ok(`require '${both.answer.require[0]}' enforced on ${both.id}`, !rw.body.ok || both.answer.require[0] === "SUM", rw.body.explainEn);

  const insp = await jget("/api/validate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ formula: "=SUM(sales!H2:H13)", sheet: "sales" }) });
  ok("free-form validate computes the truth", insp.body.ok && Math.abs(insp.body.value - 62285) < 1e-9, insp.body);
  const insp2 = await jget("/api/validate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ formula: "=NOPE(A2:A9)", sheet: "sales" }) });
  ok("unknown function → #NAME? with bilingual text", insp2.body.error === "#NAME?" && insp2.body.explainAr && insp2.body.explainEn, insp2.body);
  ok("fix suggestions are returned", Array.isArray(insp2.body.fixes), insp2.body.fixes);

  // data generator: deterministic, and self-answered (the key it ships must pass its own grader)
  const g1 = await jget("/api/data-generator", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ dataset: "payroll", rows: 9, seed: 77, pattern: "count-over" }) });
  ok("generator returns a grid", g1.body.grid?.rows?.length === 9 && g1.body.grid.head.length >= 10, g1.body.grid?.rows?.length);
  ok("generator ships a computed key", g1.body.question?.answer !== null && /^=/.test(g1.body.question.formula), g1.body.question);
  const g2 = await jget("/api/data-generator", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ dataset: "payroll", rows: 9, seed: 77, pattern: "count-over" }) });
  ok("same seed ⇒ same grid", JSON.stringify(g1.body.grid) === JSON.stringify(g2.body.grid), null);
  const g3 = await jget("/api/data-generator", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ dataset: "payroll", rows: 9, seed: 78 }) });
  ok("different seed ⇒ different grid", JSON.stringify(g1.body.grid) !== JSON.stringify(g3.body.grid), null);
  const back = await jget("/api/validate", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ formula: g1.body.question.formula, sheet: g1.body.id, expect: g1.body.question.answer,
                           datasets: { [g1.body.id]: { id: g1.body.id, cols: g1.body.grid.head.map((n) => ({ name: n })), rows: g1.body.grid.rows } } }) });
  ok("generated key is engine-true", back.body.ok === true, back.body);
  ok("the answer template the generator ships is itself gradable",
    (await jget("/api/validate", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify(toRequest(g1.body)) })
    ).body.ok === true, g1.body.answerTemplate && toRequest(g1.body));

  // every advertised pattern must ship a usable key on a *numeric* column: this caught a real bug
  // where the generator read a non-existent `col.name`, so questions landed on a text column.
  const pats = (await jget("/api/data-generator")).body.patterns;
  ok("GET /api/data-generator advertises the patterns", Array.isArray(pats) && pats.length >= 5, pats);
  for (const pattern of pats) {
    const g = await jget("/api/data-generator", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ dataset: "sales", rows: 12, seed: 7, pattern }) });
    ok(`pattern ${pattern}: numeric key on a real column`,
      Number.isFinite(g.body.question?.answer) && /^[A-Z]+$/.test(g.body.question.columnLetter || "") && !!g.body.question.column && !g.body.question.error,
      g.body.question);
    ok(`pattern ${pattern}: the key answers the prompt about the stated column`,
      new RegExp(g.body.question.columnLetter).test(g.body.question.range) && g.body.question.formula.includes(`${g.body.question.sheet}!${g.body.question.range}`),
      g.body.question);
  }
  // a key computed on a GENERATED sheet must be graded on that sheet (regression: `generated` was
  // stripped by zod, so the answer was checked against the shipped dataset).
  const gv = await jget("/api/data-generator", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ dataset: "sales", rows: 12, seed: 31, spread: 0.35, pattern: "sum-range" }) });
  const post = (body) => jget("/api/validate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const sheetOf = (g) => g.answerTemplate.generated;      // the only place cols/rows survive
  const withGen = await post({ formula: gv.body.question.formula, sheet: gv.body.id, expect: gv.body.question.answer,
                               generated: sheetOf(gv.body) });
  ok("generated sheet is honoured by /api/validate", withGen.body.ok === true && withGen.body.got === gv.body.question.answer, withGen.body);
  ok("the same key is NOT true on the base dataset",
    (await post({ formula: gv.body.question.formula, sheet: "sales", expect: gv.body.question.answer })).body.ok === false, null);
  ok("an unknown sheet without a generated payload fails loudly",
    ["#REF!", "#NAME?", "#VALUE!"].includes((await post({ formula: "=SUM(nope_1!H2:H13)" })).body.error), null);
  ok("the answer template the generator ships is self-consistent",
    (await post({ formula: gv.body.answerTemplate.formula, sheet: gv.body.answerTemplate.sheet,
                  expect: gv.body.question.answer, generated: sheetOf(gv.body) })).body.ok === true, null);

  // spread must actually move the numbers (jitter was silently a no-op once)
  const flat = await jget("/api/data-generator", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ dataset: "payroll", rows: 12, seed: 11, spread: 0 }) });
  const jitter = await jget("/api/data-generator", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ dataset: "payroll", rows: 12, seed: 11, spread: 0.4 }) });
  ok("spread>0 rewrites the numeric cells", JSON.stringify(flat.body.grid.rows) !== JSON.stringify(jitter.body.grid.rows), null);
  ok("grid head carries readable labels, not undefined", flat.body.grid.head.every((h) => typeof h === "string" && h && h !== "undefined"), flat.body.grid.head);

  // auth + RBAC
  const noTok = await jget("/api/user/progress");
  ok("progress requires a token", noTok.status === 401, noTok.body);
  const login = await jget("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "demo@excel.academy", password: "demo1234" }) });
  ok("demo login issues a JWT", !!login.body.token && login.body.user.role === "USER", login.body);
  const H = { authorization: `Bearer ${login.body.token}`, "content-type": "application/json" };
  const AH = { authorization: `Bearer ${(await jget("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "admin@excel.academy", password: "demo1234" }) })).body.token}`, "content-type": "application/json" };
  ok("bad password is 401", (await jget("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "demo@excel.academy", password: "nope12345" }) })).status === 401);
  const prog = await jget("/api/user/progress", { headers: H });
  ok("learner can read progress", prog.status === 200 && Array.isArray(prog.body.completed), prog.body);
  const wr = await jget("/api/user/progress", { method: "POST", headers: H, body: JSON.stringify({ functionId: "sum", level: 1, completed: true }) });
  ok("learner can record a lesson", wr.status === 200, wr.body);
  ok("recorded lesson is readable", (await jget("/api/user/progress", { headers: H })).body.completed.some((c) => c.functionId === "sum"));
  // progress bookkeeping (and the "never leak the key" rule) for the first shipped exercise
  const seedEx = JSON.parse(fs.readFileSync(path.join(ROOT, "seed", "exercises.json"), "utf8")).exercises;
  const pId = seedEx[0].id;
  const pOne = (await jget(`/api/exercises/${pId}`)).body;
  ok("GET /api/exercises/:id never leaks the answer key", !("answer" in pOne) && !!pOne.grading?.mode, pOne);
  const pSolved = await jget(`/api/exercises/${pId}/validate`, { method: "POST", headers: H,
    body: JSON.stringify({ formula: seedEx[0].answer.formula, sheet: seedEx[0].dataset }) });
  const pAfter = (await jget("/api/user/progress", { headers: H })).body;
  ok("solved exercise is written into progress", pSolved.body.ok === true && (pAfter.solvedExercises || []).includes(pId), pAfter);
  const pWrong = await jget(`/api/exercises/${pId}/validate`, { method: "POST", headers: H,
    body: JSON.stringify({ formula: "=1+1", sheet: seedEx[0].dataset }) });
  ok("a wrong answer leaves progress unsolved (the solved set is the current truth, not a badge)",
     pWrong.body.ok === false &&
     !(await jget("/api/user/progress", { headers: H })).body.solvedExercises.includes(pId), pWrong.body);
  await jget(`/api/exercises/${pId}/validate`, { method: "POST", headers: H,
    body: JSON.stringify({ formula: seedEx[0].answer.formula, sheet: seedEx[0].dataset }) });
  ok("solving it again puts it back", (await jget("/api/user/progress", { headers: H })).body.solvedExercises.includes(pId));
  ok("learner cannot write lessons", (await jget("/api/functions/sum/lesson", { method: "POST", headers: H, body: JSON.stringify({ level: 1, goal: { ar: "x", en: "x" } }) })).status === 403);
  ok("admin can publish a lesson", (await jget("/api/functions/sum/lesson", { method: "POST", headers: AH, body: JSON.stringify({ level: 1, goal: { ar: "اختبار", en: "smoke test", }, examples: [{ title: "t", formula: "=SUM(sales!H2:H13)" }], published: false }) })).status === 200);
  ok("admin can queue a catalog refresh", (await jget("/api/admin/refresh", { method: "POST", headers: AH })).body.commands?.length >= 6);
  ok("bogus token is 401", (await jget("/api/user/progress", { headers: { authorization: "Bearer junk" } })).status === 401);
  ok("unknown route is a JSON 404", (await jget("/api/nope")).body.error === "no_route");
}

/** SERVE_SITE=1: the same process must also serve the GitHub-Pages bundle (single-origin deploys). */
async function siteServeTest() {
  const port = PORT + 1;
  const child2 = spawn(process.execPath, [path.join(ROOT, "backend", "src", "api.js")], {
    cwd: ROOT, env: { ...process.env, PORT: String(port), SERVE_SITE: "1", NODE_ENV: "test" }, stdio: ["ignore", "ignore", "ignore"],
  });
  const up = await (async () => { for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) return true; } catch { /* up */ } await new Promise((r) => setTimeout(r, 100)); } return false; })();
  ok("SERVE_SITE=1 boots", up);
  if (up) {
    const r = await fetch(`http://127.0.0.1:${port}/`);
    const html = await r.text();
    ok("serves the single-file Pages build at /", r.ok && /أكاديمية دوال إكسل/.test(html) && html.length > 400_000, `${r.status} ${html.length}B`);
    ok("and its split data files", (await fetch(`http://127.0.0.1:${port}/data/catalog.json`)).ok);
    ok("pages build inlines the engine (no external requests)", /window\.ExcelEngine|excelEngine/.test(html) && !/<script[^>]+src="https?:/.test(html));
  }
  child2.kill("SIGKILL");
}

run().then(async () => {
  child.kill("SIGTERM");
  await siteServeTest();
  console.log(`api.test: ${pass} passed, ${fail} failed`);
  if (fail) console.log(out.slice(-1500));
  process.exit(fail ? 1 : 0);
}).catch((e) => { child.kill("SIGTERM"); console.error(e); console.log(out.slice(-1500)); process.exit(1); });
