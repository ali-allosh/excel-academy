/* Content contract for the hand-authored flagship lessons (tools/content/core.py):
 *  - every example formula must evaluate in the bundled engine against the generated datasets
 *  - Arabic strings must contain no mojibake / untranslated Latin fragments
 * run: node tools/tests/core.test.mjs
 */
import { createRequire } from "module"; import { readFileSync } from "fs"; import path from "path";
import { fileURLToPath } from "url"; import { execFileSync } from "child_process";
const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const E = require(path.join(ROOT, "engine", "excelEngine.cjs"));
const DS = JSON.parse(readFileSync(path.join(ROOT, "data", "datasets", "index.json"), "utf8"));
const map = JSON.parse(execFileSync("python3", ["-c", `
import sys,json;sys.path.insert(0,'${ROOT}/tools/content')
from core import CORE
out={}
for k,v in CORE.items():
    out[k]=[ex['formula'] for lv in v['levels'] for ex in lv['examples']]
print(json.dumps(out,ensure_ascii=False))
`], { encoding: "utf8" }));
let bad = 0, n = 0, warn = 0;
const latinInAr = /[A-Za-z]{4,}/;
for (const [fid, forms] of Object.entries(map)) {
  for (const f of forms) {
    n++;
    const r = E.evalFormula(f, E.sheetResolver(DS, "sales"));
    if (!r.ok) { bad++; console.log(`BAD ${fid}: ${f} -> ${r.error}${r.thrown ? " thrown:" + r.thrown : ""}`); }
    else console.log(`ok  ${fid}: ${f} -> ${JSON.stringify(r.value).slice(0, 52)}`);
  }
}
// untranslated Arabic / mojibake scan across every AR string in core.py
const src = readFileSync(path.join(ROOT, "tools", "content", "core.py"), "utf8");
const arLines = src.split("\n").map((l, i) => [i + 1, l]).filter(([, l]) => /[\u0600-\u06FF]/.test(l));
for (const [ln, l] of arLines) {
  if (/[\u0080-\u00FF\uFFFD]/.test(l.replace(/[“”‘’،؛؛\u060C]/g, "")) && /[\u0600-\u06FF]/.test(l)) {
    if (/[A-Za-z]{3,}\u0600|[[a-z]{3,}]/.test(l)) { /* ignore */ }
    const junk = /[A-Za-z]{2}\u0600|[\u0600-\u06FF][a-z]{3,}/.test(l);
    if (junk) { warn++; console.log(`SUSPECT core.py:${ln}: ${l.trim().slice(0, 100)}`); }
  }
  if (/\?\?\?|\uFFFD/.test(l)) { warn++; console.log(`MOJIBAKE core.py:${ln}: ${l.trim().slice(0, 100)}`); }
}
// english strings polluted with Arabic
const enPolluted = src.split("\n").map((l, i) => [i + 1, l]).filter(([, l]) => /en["']?\s*[:=]|En["']?\s*[:=]|\ben\b/.test(l) && /[\u0600-\u06FF]/.test(l) && !/ar/i.test(l));
for (const [ln, l] of enPolluted.slice(0, 20)) console.log(`EN-AR-MIX core.py:${ln}: ${l.trim().slice(0, 110)}`);
console.log(`\ncore formulas: ${n} checked, ${bad} broken; AR-text suspects: ${warn}, EN/AR mixes: ${enPolluted.length}`);
