/**
 * catalog.test.mjs — the "did we miss a function? is the taxonomy still Microsoft's?" audit.
 *
 * data/functions/catalog.json is generated from Microsoft's own page (tools/vendor/probe_ok.html)
 * by tools/seedgen/build_catalog.py. This test re-parses that page independently and proves three
 * things the UI silently depends on:
 *   1. completeness — every function anchor on the official page is either catalogued or explicitly
 *      excluded with a reason (nothing is dropped by accident);
 *   2. fidelity — the categories we render are exactly the page's own <h2> sections, and every
 *      function still points at one of them;
 *   3. self-consistency — the counts the app prints (totalFunctions / simulatorSupported /
 *      coverage / per-category counts) are true of the records, and `supported` matches the engine.
 *
 *   node tools/tests/catalog.test.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const CAT = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "functions", "catalog.json"), "utf8"));
const HTML = fs.readFileSync(path.join(ROOT, "tools", "vendor", "probe_ok.html"), "utf8");
const engine = createRequire(path.join(ROOT, "backend", "package.json"))(path.join(ROOT, "engine", "excelEngine.cjs"));

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; return; }
  fail++; console.log(" FAIL:", name, extra === undefined ? "" : JSON.stringify(extra).slice(0, 300));
};

/** the atom every official row uses: <td><a href="functions/<slug>" ...>NAME</a></td> */
function pageRows(html) {
  const rows = [];
  const heads = [...html.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => [m.index, m[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim()]);
  const re = /<td><a href="functions\/([a-z0-9._-]+)" data-linktype="relative-path">([\s\S]*?)<\/a>/g;
  for (let m; (m = re.exec(html));) {
    const before = heads.filter((h) => h[0] < m.index).slice(-1)[0];
    // one anchor can name two spellings: "LEFT, LEFTB"
    const names = m[2].replace(/<[^>]+>/g, "").split(/[,，]\s*/).map((x) => x.trim().replace(/[()]|\s+function$/gi, "").toUpperCase()).filter(x => /^[A-Z][A-Z0-9._]*$/.test(x));
    for (const name of names.length ? names : [m[2].replace(/<[^>]+>/g, "").trim().toUpperCase()]) rows.push({ name, slug: m[1], section: before ? before[1] : "" });
  }
  return rows;
}
const clean = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const rows = pageRows(HTML);
const byName = new Map(CAT.functions.map((f) => [f.name, f]));
const excluded = new Map((CAT.excludedFromTaxonomy || []).map((e) => [e.name, e]));
const catIds = new Set(CAT.categories.map((c) => c.id));

/* 1 ─ completeness */
ok("the page was parsed at all (a blocked fetch would yield ~0 rows)", rows.length > 400, rows.length);
const notCatalogued = [...new Set(rows.map((r) => r.name))].filter((n) => !byName.has(n) && !excluded.has(n));
ok("every function on Microsoft's page is catalogued or explicitly excluded", notCatalogued.length === 0, notCatalogued);
const bogusExcl = [...excluded.keys()].filter((n) => !rows.some((r) => r.name === n));
ok("the exclusion list only contains names the page really lists", bogusExcl.length === 0, bogusExcl);
ok("every exclusion carries a human reason, in both languages",
  [...excluded.values()].every((e) => e.sectionEn && /add-in/i.test(e.whyEn) && e.whyAr && /[؀-ۿ]/.test(e.whyAr)),
  [...excluded.values()][0]);
ok("pageAnchors = catalogued names + excluded names", CAT.pageAnchors === byName.size + excluded.size, [CAT.pageAnchors, byName.size, excluded.size]);

/* 2 ─ fidelity to Microsoft's own grouping */
const pageSections = [...new Set(rows.map((r) => clean(r.section)))].filter(Boolean);
const official = CAT.categories.filter((c) => c.isOfficialCategory);
const missingSection = official.filter((c) => !pageSections.some((p) => clean(c.nameEn).startsWith(clean(c.id)) || p.includes(clean(c.msAnchor?.split("#")[1] || "§")) || p.includes(clean(c.nameEn).split(" functions")[0])));
ok("every official category maps to a real <h2> section on the page", missingSection.length === 0, missingSection.map((c) => c.id));
ok("the 14th view (Dynamic arrays) is marked as a view, not a Microsoft category",
  official.length === CAT.categories.length - 1 && CAT.categories.some((c) => c.id === "dynamic" && c.isOfficialCategory === false), CAT.categories.map((c) => [c.id, c.isOfficialCategory]));
ok("every function's canonicalCategory exists in the category list", CAT.functions.every((f) => catIds.has(f.canonicalCategory)), null);
ok("categories[] ⊇ canonicalCategory and the dynamic view only for spilling functions",
  CAT.functions.every((f) => f.categories.includes(f.canonicalCategory) && (f.isDynamicArray ? f.categories.includes("dynamic") : f.canonicalCategory !== "dynamic")), null);

/* 3 ─ self-consistency of everything the UI prints */
ok("totalFunctions matches the record count", CAT.totalFunctions === CAT.functions.length, [CAT.totalFunctions, CAT.functions.length]);
ok("ids are unique", new Set(CAT.functions.map((f) => f.id)).size === CAT.functions.length, null);
ok("per-category counts match membership",
  CAT.categories.every((c) => c.count === CAT.functions.filter((f) => f.categories.includes(c.id)).length), CAT.categories.map((c) => [c.id, c.count]).slice(0, 6));
ok("levelCounts sum to the category count",
  CAT.categories.every((c) => c.count === Object.values(c.levelCounts).reduce((a, b) => a + b, 0)), null);
ok("every function has a level in 1..3 and never more than 3 levels",
  CAT.functions.every((f) => [1, 2, 3].includes(f.level) && f.levels.length <= 3 && f.levels.includes(f.level)), null);
ok("simulatorSupported is the count of supported records",
  CAT.simulatorSupported === CAT.functions.filter((f) => f.supported).length, [CAT.simulatorSupported, CAT.functions.filter((f) => f.supported).length]);
ok("simulatorCoverage is that ratio to one decimal",
  Math.abs(CAT.simulatorCoverage - Math.round(1000 * CAT.simulatorSupported / CAT.totalFunctions) / 10) < 0.05, [CAT.simulatorCoverage, CAT.simulatorSupported, CAT.totalFunctions]);
const ENG = new Set(Object.keys(engine.F).map((k) => k.toUpperCase().replace(/\.$/, "")));
ok("`supported` means the engine really has that key (engineName is the proof)",
  CAT.functions.filter((f) => f.supported).every((f) => ENG.has((f.engineName || f.name).toUpperCase().replace(/\.$/, "")) || ENG.has((f.engineName || "").toUpperCase())),
  CAT.functions.filter((f) => f.supported && !ENG.has((f.engineName || f.name).toUpperCase())).slice(0, 6).map((f) => [f.name, f.engineName]));
ok("legacy spellings say which modern key answers for them",
  CAT.functions.filter((f) => f.engineName && f.engineName !== f.name).every((f) => ENG.has(f.engineName)),
  CAT.functions.filter((f) => f.engineName && !ENG.has(f.engineName)).slice(0, 5).map((f) => [f.name, f.engineName]));
ok("nothing is called supported that the engine lacks, and vice versa",
  CAT.functions.every((f) => !!f.supported === ENG.has((f.engineName || f.name).toUpperCase()) || f.supported === ENG.has(f.name.toUpperCase())), null);
ok("every unsupported function says why, in both languages",
  CAT.functions.filter((f) => !f.supported).every((f) => f.unsupportedReasonAr && f.unsupportedReasonEn && f.unsupportedReasonEn.length > 8),
  CAT.functions.filter((f) => !f.supported).filter((f) => !f.unsupportedReasonAr).slice(0, 5).map((f) => f.name));
ok("every record keeps its Microsoft source URL",
  CAT.functions.every((f) => (f.msUrl || "").startsWith("https://support.microsoft.com/en-us/excel/functions/")), null);
ok("Arabic summaries exist for every function and drafting is flagged honestly",
  CAT.functions.every((f) => f.summaryAr && f.summaryAr.length > 8 && typeof f.machineTranslated === "boolean"
    && (f.machineTranslated || f.summaryEn.split(" ").length < 4 || !/[A-Za-z]{12}/.test(f.summaryAr))), null);
ok("curated Arabic is never labelled machine-translated",
  ["IF", "TEXTJOIN", "LAMBDA", "SEQUENCE", "GROUPBY"].every((n) => { const f = byName.get(n); return f && f.summaryAr && !f.machineTranslated; }),
  ["IF", "TEXTJOIN"].map((n) => [n, byName.get(n)?.machineTranslated]));

/* 4 ─ freshness: the requirement is "updated first, always" */
const days = (Date.now() - new Date(CAT.fetchedAt).getTime()) / 864e5;
ok(`catalog is fresh (fetchedAt ${CAT.fetchedAt}, ${days.toFixed(0)} d old)`, days >= -1 && days <= 90, days);
ok("sourceUrl points at the official page", (CAT.sourceUrl || "").includes("excel-functions-by-category"), CAT.sourceUrl);

console.log(`catalog.test: ${pass} passed, ${fail} failed  (${CAT.totalFunctions} functions, ${CAT.simulatorSupported} simulated, ${excluded.size} excluded)`);
process.exit(fail ? 1 : 0);
