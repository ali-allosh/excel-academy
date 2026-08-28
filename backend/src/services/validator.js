/**
 * validator.js — the single grading path for the whole product.
 *
 * It loads the *same* engine file the browser loads (engine/excelEngine.cjs), so an answer that is
 * marked correct in the GitHub Pages build is correct on the server, byte for byte. No reimplementation,
 * no "close enough" second parser.
 *
 * Grading contract (mirrors tools/tests/datasets.test.mjs and docs/api.md):
 *   - parse/eval errors never throw: they come back as { ok: false, error, explain }
 *   - numbers compare with a relative tolerance (1e-9, floor 1e-6) because Excel itself rounds
 *   - arrays (spills) compare element-wise after flattening, order-sensitive
 *   - `require` lists functions the answer must contain (checked on the tokenised formula, so a
 *     function name inside a string literal does not count)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..", "..");
const require = createRequire(import.meta.url);

// engine/excelEngine.cjs is UMD: it works in the browser (window.ExcelEngine) and in Node (module.exports)
// engine/excelEngine.cjs is UMD; engine/package.json pins it to CommonJS so `require` from an
// ESM service always gets module.exports (never an empty ESM namespace).
const engine = require(path.join(ROOT, "engine", "excelEngine.cjs"));
const DATASETS = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "datasets", "index.json"), "utf8"));

const ERRORS = new Set(["#NULL!", "#DIV/0!", "#VALUE!", "#REF!", "#NAME?", "#NUM!", "#N/A", "#GETTING_DATA", "#SPILL!", "#CALC!", "#UNSUPPORTED"]);

function nearly(a, b, tol) {
  if (typeof a === "number" && typeof b === "number") {
    if (Number.isNaN(a) || Number.isNaN(b)) return false;
    return Math.abs(a - b) <= (tol ?? 1e-6) + Math.abs(b) * 1e-9;
  }
  return String(a) === String(b);
}
function flatten(v, out = []) {
  if (Array.isArray(v)) for (const x of v) flatten(x, out); else out.push(v);
  return out;
}
function sameValue(got, expect, tol) {
  if (Array.isArray(got) || Array.isArray(expect)) {
    const a = flatten(got), b = flatten(expect);
    if (a.length !== b.length) return false;
    return a.every((x, i) => nearly(normCell(x), normCell(b[i]), tol));
  }
  return nearly(normCell(got), normCell(expect), tol);
}
function normCell(v) {
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  return v;
}

/** @param {string} formula  @param {string} [sheet]  @param {object} [datasets] override (generated sheets) */
export function evaluate(formula, sheet = "sales", datasets = DATASETS) {
  const ctx = engine.sheetResolver(datasets, sheet);
  const r = engine.evalFormula(String(formula || ""), ctx);
  r.hints = r.hints || engine.contextHints(String(formula || ""), ctx);
  return r;
}
/** Bilingual, plain-text explanation of an engine error (UI-ready). */
export function errorText(r) {
  if (!r || !r.error) return { ar: "", en: "", fixes: [] };
  const d = engine.describeError(r.error, { hints: r.hints });
  return { code: d.code, ar: d.ar, en: d.en, fixes: d.fixes || [] };
}

/**
 * Grade one answer.
 * @param {{formula?:string, cell?:string, sheet?:string}} answer
 * @param {{formula?:string, value:any, mode?: "value"|"both"|"cell", require?:string[], tol?:number}} key
 */
export function grade(answer, key) {
  const mode = key.mode || (key.target ? "cell" : "both");
  const out = { ok: false, mode, got: null, expected: key.value ?? null, error: null,
                explainAr: [], explainEn: [], require: key.require || [], formula: null, fixes: [] };
  const say = (ar, en) => { out.explainAr.push(ar); out.explainEn.push(en); };
  if (mode === "cell") {
    const got = normCell(answer.cell ?? answer.value ?? "");
    const want = normCell(key.value ?? "");
    out.got = got;
    out.ok = nearly(num(got), num(want), key.tol);
    if (!out.ok && String(got) === String(want)) out.ok = true;
    if (!out.ok) say("القيمة المكتوبة في الخلية لا تطابق المطلوب.", "the cell value does not match the key.");
    return out;
  }
  const f = String(answer.formula || "").trim();
  if (!f) { out.error = "#EMPTY"; say("المعادلة فارغة.", "the formula is empty."); return out; }
  if (!f.startsWith("=")) say("يجب أن تبدأ المعادلة بعلامة =.", "a formula must start with =.");
  const r = evaluate(f, answer.sheet || "sales", answer.datasets);
  if (r.error) {
    out.error = r.error;
    const t = errorText(r);
    out.fixes = t.fixes;
    say(t.ar, t.en);
    for (const fx of t.fixes) { out.explainAr.push(fx); out.explainEn.push(fx); }
    out.steps = r.steps || [];
    return out;
  }
  out.got = r.value;
  out.formula = f;
  out.steps = r.steps || [];
  let problems = out.explainAr.length;           // anything already said counts against us
  if (key.value !== undefined && !sameValue(r.value, key.value, key.tol)) {
    problems++;
    say(`القيمة الناتجة ${show(r.value)} والمطلوب ${show(key.value)}.`,
        `your value is ${show(r.value)}, the key expects ${show(key.value)}.`);
  }
  if (mode !== "value") {
    const used = engine.functionsUsed(f).map((s) => String(s).toUpperCase());
    for (const want of (key.require || [])) {
      if (!used.includes(String(want).toUpperCase())) {
        problems++;
        say(`استخدم الدالة ${want} في الحل.`, `use the required function ${want}.`);
      }
    }
  }
  out.ok = problems === 0;
  if (out.ok && key.formula && clean(f) === clean(key.formula)) {
    out.exact = true;
    say("مطابقة حرفية للحل النموذجي.", "character-for-character match with the model solution.");
  }
  return out;
}
/** validate-only helper for the simulator UI: never grades, always explains. */
export function inspect(formula, sheet, datasets) {
  const r = evaluate(formula, sheet, datasets);
  const t = errorText(r);
  return { ok: !r.error, value: r.ok ? r.value : null, error: r.error || null,
           explain: r.error ? t.en : null, explainAr: r.error ? t.ar : "", explainEn: r.error ? t.en : "",
           fixes: t.fixes, functions: engine.functionsUsed(String(formula || "")), steps: r.steps || [],
           spill: !!r.spill };
}
function clean(f) { return String(f).replace(/\s+/g, "").replace(/^=/, ""); }
function num(v) { const n = typeof v === "number" ? v : parseFloat(String(v).replace(/,/g, "")); return Number.isFinite(n) ? n : v; }
function show(v) { return Array.isArray(v) ? flatten(v).join(" | ") : String(v); }

export { ERRORS, sameValue, engine, DATASETS };
