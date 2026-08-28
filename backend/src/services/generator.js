/**
 * generator.js — server-side exercise data generation + self-answered keys.
 *
 * `tools/seedgen/ds.py` is the source of truth for the *shipped* datasets (the goldens and the
 * Python reference are computed from it). This module does the runtime job: take one of those
 * datasets, derive a fresh deterministic variant, and compute the reference answer for a question
 * pattern using the SAME engine that grades answers — so a generated question can never have a
 * key that the grader would reject.
 *
 * Deterministic: same (dataset, rows, seed, spread) ⇒ same grid, in Node and in the browser
 * (app/site/app.js carries the identical mulberry32 + jitter). "Regenerate my exercise" is safe.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const engine = createRequire(path.join(ROOT, "backend", "package.json"))(path.join(ROOT, "engine", "excelEngine.cjs"));
const BASE = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "datasets", "index.json"), "utf8"));

const NUMERIC = /Amount|Qty|Salary|Price|Total|Hours|Pay|Value|Margin|Cost|Score|Exam|Bonus|Balance|Paid|Overdue|LineTotal|Nper|Principal/i;
/* Datasets describe a column as { k, ar, en, t, fmt } (k is the machine key, t the type) — the
   generator must read THAT shape, not a hypothetical `name`. Reading c.name used to make every
   column look non-numeric, which silently killed `spread` and pushed the question onto the last
   (text) column, so the shipped "answer template" evaluated to #VALUE!. */
const keyOf = (c) => (c ? c.k || c.name || c.en || "" : "");
const labelOf = (c) => (c ? c.en || c.k || c.name || "" : "");
const isNum = (c) => c && (c.t === "num" || (NUMERIC.test(keyOf(c)) && c.t !== "date" && c.t !== "text"));
const letter = (i) => { let s = ""; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = (i - m - 1) / 26; } return s; };
const xround = (x, nd = 2) => { const f = 10 ** nd, y = x * f; return (y >= 0 ? Math.floor(y + 0.5) : Math.ceil(y - 0.5)) / f; };
function mulberry32(a) {
  let t = a >>> 0;
  return () => {
    t = (t + 0x6D2B79F5) | 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** Question shapes the generator can both build and answer. */
export const PATTERNS = {
  "sum-range":  { ar: "مجموع القيم في العمود",           en: "total of a column" },
  "avg-all":    { ar: "متوسط العمود",                     en: "average of a column" },
  "count-over": { ar: "عدّ القيم الأعلى من الوسيط",      en: "count the values above the median" },
  "max-min":    { ar: "الفرق بين أكبر وأصغر قيمة",        en: "spread (largest minus smallest)" },
  "top-1":      { ar: "أكبر قيمة في العمود",              en: "the largest value" },
};

export function generate({ dataset = "sales", rows = 12, seed = 1, spread = 0.3, pattern = "sum-range" } = {}) {
  const tpl = BASE[dataset] || BASE.sales;
  const rnd = mulberry32(seed >>> 0);
  const grid = [];
  for (let i = 0; i < rows; i++) {
    const src = tpl.rows[i % tpl.rows.length];
    grid.push(src.map((v, ci) => {
      const col = tpl.cols[ci] || {};
      if (typeof v !== "number") return v;
      if (col.t === "date" || col.fmt === "date") return Math.round(v + (rnd() * 60 - 30));
      if (col.t === "pct" || /Rate/i.test(keyOf(col))) return Math.round(Math.max(0, v + (rnd() - 0.5) * 0.02) * 1e4) / 1e4;
      if (!isNum(col)) return v;                                 // keys and ids stay intact
      const j = v * (1 + (rnd() - 0.5) * spread);
      return Number.isInteger(v) ? Math.max(1, Math.round(j)) : xround(j, 2);
    }));
  }
  const id = `${dataset}_${seed & 0xffff}`;
  const sheet = { id, en: `${dataset} (generated, seed ${seed})`, ar: `${dataset} (مُولّد, بذرة ${seed})`,
                  cols: tpl.cols, rows: grid, headerRow: tpl.headerRow || 1, firstDataRow: tpl.firstDataRow || 2 };
  return { ...sheet, basedOn: dataset, seed, rows_count: rows, question: questionFor(sheet, pattern) };
}

/** Build the formula for a pattern and compute its key with the grading engine. */
export function questionFor(sheet, pattern = "sum-range") {
  const p = PATTERNS[pattern] ? pattern : "sum-range";
  const cols = sheet.cols.map((c, i) => ({ ...c, i }));
  const num = cols.filter((c) => isNum(c) && typeof (sheet.rows[0] || [])[c.i] === "number");
  const target = num.find((c) => /Amount|Total|Pay|Salary|Value|Cost/i.test(keyOf(c))) || num[0] || cols[cols.length - 1];
  const r1 = sheet.firstDataRow;
  const r2 = sheet.firstDataRow + sheet.rows.length - 1;
  const L = letter(target.i);
  const R = `${sheet.id}!${L}${r1}:${L}${r2}`;
  const med = medianOf(sheet, target.i);
  const formula = {
    "sum-range": `=SUM(${R})`,
    "avg-all": `=ROUND(AVERAGE(${R}),2)`,
    "count-over": `=COUNTIF(${R},">"&${Math.round(med || 0)})`,
    "max-min": `=LARGE(${R},1)-SMALL(${R},1)`,
    "top-1": `=LARGE(${R},1)`,
  }[p];
  const res = evaluateOn(sheet, formula);
  return { pattern: p, sheet: sheet.id, column: labelOf(target), columnKey: keyOf(target), columnLetter: L, range: `${L}${r1}:${L}${r2}`,
           formula, answer: res.error ? null : res.value, error: res.error || null,
           median: med,
           prompt: { ar: `احسب ${PATTERNS[p].ar} للعمود «${labelOf(target)}» (${L}) في ورقة ${sheet.id}.`,
                     en: `Compute the ${PATTERNS[p].en} of the "${labelOf(target)}" column (${L}) on sheet ${sheet.id}.` } };
}

function medianOf(sheet, ci) {
  const v = sheet.rows.map((r) => r[ci]).filter((x) => typeof x === "number").sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** Evaluate a formula against an ad-hoc generated grid (the engine takes the same dataset shape). */
export function evaluateOn(sheet, formula) {
  const ctx = engine.sheetResolver({ [sheet.id]: sheet, [sheet.basedOn]: BASE[sheet.basedOn] }, sheet.id);
  return engine.evalFormula(formula, ctx);
}
/** The dataset map a grader needs to evaluate answers against this generated sheet. */
export const graderDatasets = (sheet) => ({ [sheet.id]: sheet, [sheet.basedOn]: BASE[sheet.basedOn] });

export default { generate, questionFor, evaluateOn, PATTERNS };
