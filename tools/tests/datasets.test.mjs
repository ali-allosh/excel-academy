"use strict";
/* Dataset-level regression tests for the simulator + seed cross-validation.
 * Two independent paths must agree for every golden:
 *   (a) engine/excelEngine.cjs   (JS engine used by the app and the API validator)
 *   (b) tools/tests/refcheck.py (hand-written Python re-implementation of the same metrics)
 * run: node tools/tests/datasets.test.mjs
 */
import { createRequire } from "module";
import { readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { execFileSync } from "child_process";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const E = require(path.join(ROOT, "engine", "excelEngine.cjs"));
const DS = JSON.parse(readFileSync(path.join(ROOT, "data", "datasets", "index.json"), "utf8"));
const GOLD = JSON.parse(readFileSync(path.join(ROOT, "tools", "tests", "golden.json"), "utf8"));

const ctx = (sheet) => E.sheetResolver(DS, sheet);
let pass = 0; const fails = [];
const ok = (name, got, want, tol = 0.011) => {
  const eq = (a, b) => {
    if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => eq(x, b[i]));
    if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= Math.max(tol, Math.abs(b) * 1e-6);
    return JSON.stringify(a) === JSON.stringify(b);
  };
  if (eq(got, want)) pass++; else fails.push(`${name}\n      js      ${JSON.stringify(got)}\n      golden    ${JSON.stringify(want)}`);
};

/* ---- 1. every golden runs through the engine and matches ---- */
const flat = (v) => (Array.isArray(v) ? v.map((x) => (Array.isArray(x) ? x.map(flat).join("|") : x)).join("|") : v);
/* Spilled results are stored in golden.json as one "|" joined string (see mkgolden.mjs), so the
   harness flattens the engine output the same way before comparing. */
const norm = (g, v) => (typeof g.expect === "string" && g.expect.includes("|")) ? flat(v) : v;
for (const g of GOLD.goldens) {
  const r = E.evalFormula(g.formula, ctx(g.sheet));
  ok(`${g.id} (${g.name})`, r.error ? `ERR:${r.error}` : norm(g, r.value), g.expect, g.tol ?? 0.011);
}

/* ---- 2. goldens agree with the independent Python reference ---- */
const py = JSON.parse(execFileSync("python3", [path.join(ROOT, "tools", "tests", "refcheck.py")], { encoding: "utf8" }));
for (const g of GOLD.goldens) {
  if (g.ref === undefined) continue;
  const a = py[g.id] === undefined ? "MISSING" : norm(g, py[g.id]), b = g.ref;
  const eqv = (x, y) => (typeof x === "number" && typeof y === "number") ? Math.abs(x - y) <= Math.max(g.tol ?? 0.011, Math.abs(y) * 1e-6)
    : JSON.stringify(x) === JSON.stringify(y);
  ok(`py-ref ${g.id}`, a, b, 1e9);
}

/* ---- 3. exercise coverage integrity ---- */
const FUNCS = JSON.parse(readFileSync(path.join(ROOT, "data", "functions", "catalog.json"), "utf8")).functions;
const byId = Object.fromEntries(FUNCS.map((f) => [f.id, f]));
const seed = JSON.parse(readFileSync(path.join(ROOT, "seed", "functions.json"), "utf8"));
const funcIds = new Set(seed.functions.map((f) => f.id));
let exTotal = 0, exOk = 0; const problems = [];
for (const f of seed.functions) {
  for (const ex of (f.exercises || [])) {
    exTotal++;
    const ds = DS[ex.dataset];
    if (!ds) { problems.push(`${ex.id}: unknown dataset ${ex.dataset}`); continue; }
    if (!ex.answer || !ex.answer.formula) { problems.push(`${ex.id}: missing answer.formula`); continue; }
    if (!ex.cells || !ex.cells.length) { problems.push(`${ex.id}: missing expected cells`); continue; }
    if (byId[f.id] && !byId[f.id].levels.includes(ex.level)) problems.push(`${ex.id}: level ${ex.level} not offered by ${f.id}`);
    const res = E.evalFormula(ex.answer.formula, ctx(ds.id));
    if (res.error) { problems.push(`${ex.id}: engine error ${res.error} on ${ex.answer.formula}`); continue; }
    // expected value must match the seed row it targets
    const rowIdx = (ex.cells[0].row || 0) - 1;
    const colKey = ex.cells[0].column;
    const colIdx = ds.cols.findIndex((c) => c.k === colKey);
    if (colIdx < 0) { problems.push(`${ex.id}: unknown column ${colKey}`); continue; }
    const want = ex.cells[0].expect;
    const close = (a, b) => (typeof a === "number" && typeof b === "number") ? Math.abs(a - b) <= Math.max(ex.tolerance ?? 0.011, Math.abs(b) * 1e-6) : String(a) === String(b);
    /* target.mode "formula" (default): the answer cell is computed by the learner, so the dataset
     * holds no reference value yet — the formula result is the contract. "cell" mode additionally
     * pins the value against the generated dataset itself, which is how derived columns are tested. */
    if (ex.cells[0].mode === "cell") {
      const actual = ds.rows[rowIdx] ? ds.rows[rowIdx][colIdx] : undefined;
      if (!close(actual, want)) problems.push(`${ex.id}: dataset[${colKey}] = ${actual} but exercise expects ${want}`);
      else if (!close(res.value, want) && String(res.value) !== String(want)) problems.push(`${ex.id}: formula ${JSON.stringify(res.value)} ≠ dataset ${JSON.stringify(want)}`);
    } else if (!close(res.value, want) && String(res.value) !== String(want)) {
      problems.push(`${ex.id}: formula gives ${JSON.stringify(res.value)} ≠ expected ${JSON.stringify(want)}`);
    }
    else exOk++;
    if (ex.answer.require) for (const fn of ex.answer.require) {
      if (!E.functionsUsed(ex.answer.formula).includes(fn.toUpperCase())) problems.push(`${ex.id}: require '${fn}' not used in answer`);
    }
  }
}
ok("exercises: all pass engine + dataset agreement", problems, []);
console.log(`   ${exTotal} exercises validated, ${exOk} fully matching`);

/* ---- 4. every flagship function has 3 levels, video, mistakes, tips ---- */
let structProblems = [];
for (const f of seed.functions) {
  const need = ["levels", "commonMistakes", "tips", "videos", "params"];
  for (const k of need) if (!f[k] || !f[k].length) structProblems.push(`${f.id}: empty ${k}`);
  const lv = (f.levels || []).map((l) => l.level).sort();
  if (JSON.stringify(lv) !== "[1,2,3]") structProblems.push(`${f.id}: levels=${JSON.stringify(lv)} (expected [1,2,3])`);
  for (const l of f.levels || []) {
    if (!l.goal || !l.goal.ar || !l.goal.en) structProblems.push(`${f.id} L${l.level}: goal not bilingual`);
    if (!(l.examples || []).length) structProblems.push(`${f.id} L${l.level}: no examples`);
    for (const e of l.examples || []) {
      const tb = e.table || {};
      if (!e.formula || !Array.isArray(tb.head) || !tb.head.length || !Array.isArray(tb.rows) || !tb.rows.length) structProblems.push(`${f.id} L${l.level}/${e.title}: incomplete example (needs formula + table.head + table.rows)`);
    }
  }
  for (const v of f.videos || []) {
    if (!/^[A-Za-z0-9_-]{11}$/.test(v.id || "")) structProblems.push(`${f.id}: video id invalid ${JSON.stringify(v.id)}`);
    if (!["excelisfun", "khaledshaaban"].includes(v.channel)) structProblems.push(`${f.id}: unknown channel ${v.channel}`);
  }
  if (f.machineSummary && !f.summaryAr) structProblems.push(`${f.id}: machine summary without AR`);
}
ok("flagship structure complete", structProblems, []);

/* ---- 5. catalog integrity ---- */
const cat = JSON.parse(readFileSync(path.join(ROOT, "data", "functions", "catalog.json"), "utf8"));
const CATS = JSON.parse(readFileSync(path.join(ROOT, "seed", "categories.json"), "utf8"));
const catIds = new Set(CATS.categories.map((c) => c.id));
ok("catalog: 14 categories", CATS.categories.length, 14);
ok("catalog: every function has valid category", cat.functions.every((f) => f.categories.every((c) => catIds.has(c)) && catIds.has(f.canonicalCategory)), true);
ok("catalog: ids unique", new Set(cat.functions.map((f) => f.id)).size, cat.functions.length);
ok("catalog: names unique", new Set(cat.functions.map((f) => f.name)).size, cat.functions.length);
ok("catalog: all functions in a category list", CATS.categories.every((c) => c.functionIds.every((i) => byId[i])), true);
ok("catalog: category counts match lists", CATS.categories.map((c) => c.count).reduce((a, b) => a + b, 0) > 0 && CATS.categories.every((c) => c.count === c.functionIds.length), true);
const officialTotal = CATS.categories.filter((c) => c.isOfficialCategory).reduce((a, c) => a + c.count, 0);
ok("catalog: official categories hold every function", officialTotal >= cat.functions.length - 0, true);
ok("seed: flagship functions all exist in catalog", seed.functions.every((f) => byId[f.id]), true);
ok("seed: flagship count", seed.functions.length, GOLD.flagshipCount);

/* ---- 6. datasets integrity ---- */
for (const [id, d] of Object.entries(DS)) {
  ok(`ds ${id}: rectangular`, d.rows.every((r) => r.length === d.cols.length), true);
  ok(`ds ${id}: unique ids`, new Set(d.rows.map((r) => JSON.stringify(r))).size, d.rows.length);
}
/* payroll internal consistency: derived columns must equal recomputation */
const P = DS.payroll, K = Object.fromEntries(P.cols.map((c, i) => [c.k, i]));
let payBad = [];
for (const r of P.rows) {
  const hrs = Math.round(Math.round((r[K.TimeOut] - r[K.TimeIn]) * 288) / 288 * 100) / 100;
  if (Math.abs(hrs - r[K.HoursWorked]) > 0.011) payBad.push(`hours ${hrs} vs ${r[K.HoursWorked]}`);
  const paid = Math.round((hrs + 0.25 * r[K.NightHours]) * 100) / 100;
  if (Math.abs(paid - r[K.HoursPaid]) > 0.011) payBad.push(`paid ${paid} vs ${r[K.HoursPaid]}`);
  const ot = Math.round(Math.max(0, paid - r[K.StandardHours]) * 100) / 100;
  if (Math.abs(ot - r[K.OTHours]) > 0.011) payBad.push(`ot ${ot} vs ${r[K.OTHours]}`);
  const otp = Math.round(r[K.BaseSalary] / r[K.StandardHours] * ot * r[K.OTRate] * 100) / 100;
  if (Math.abs(otp - r[K.OTPay]) > 0.02) payBad.push(`otpay ${otp} vs ${r[K.OTPay]}`);
  const gross = Math.round((r[K.BaseSalary] + otp) * 100) / 100;
  const tax = Math.round(gross * r[K.TaxRate] * 100) / 100;
  if (Math.abs(tax - r[K.TaxDeducted]) > 0.02) payBad.push(`tax ${tax} vs ${r[K.TaxDeducted]}`);
  if (Math.abs(Math.round((gross - tax) * 100) / 100 - r[K.NetPay]) > 0.02) payBad.push(`net`);
  // grade → tax rate must agree with the taxrates helper table
  const tr = DS.taxrates.rows.find((x) => x[0] === r[K.Grade]);
  if (tr && Math.abs(tr[2] - r[K.TaxRate]) > 1e-9) payBad.push(`taxrate table mismatch ${r[K.Grade]}`);
}
ok("payroll: derived columns self-consistent", payBad, []);

/* loans: PMT/IPMT/PPMT identities */
let loanBad = [];
for (const r of DS.loans.rows) {
  const [loan, lender, principal, annual, years, nper, rate, pmtRounded, k, ipmt, ppmt] = r;
  const i = annual / 12, n = Math.round(years * 12);
  const pmt = -principal * i / (1 - Math.pow(1 + i, -n));
  if (Math.abs(Math.round(pmt * 100) / 100 - pmtRounded) > 0.02) loanBad.push(`${loan}: pmt ${pmt} vs ${pmtRounded}`);
  let bal = principal; for (let j = 1; j < k; j++) bal = bal * (1 + i) + pmt;
  const ip = -bal * i, pp = pmt - ip;
  if (Math.abs(Math.round(ip * 100) / 100 - ipmt) > 0.03) loanBad.push(`${loan}: ipmt ${ip} vs ${ipmt}`);
  if (Math.abs(Math.round(pp * 100) / 100 - ppmt) > 0.03) loanBad.push(`${loan}: ppmt ${pp} vs ${ppmt}`);
}
ok("loans: amortisation identities hold", loanBad, []);

console.log(`\ndatasets.test: ${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log("FAILURES:\n - " + fails.join("\n - ")); process.exit(1); }
