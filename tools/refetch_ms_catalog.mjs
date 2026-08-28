#!/usr/bin/env node
/* refetch_ms_catalog.mjs — refresh the ONE official source of the taxonomy.
 *
 * The catalog is not hand-maintained: data/functions/catalog.json is parsed by
 * tools/seedgen/build_catalog.py out of Microsoft's own "Excel functions (by category)" page, and the
 * freshness date the UI shows is the mtime of the raw HTML we keep in tools/vendor/probe_ok.html.
 * So the whole "keep every function up to date, all the time" requirement reduces to:
 *
 *     node tools/refetch_ms_catalog.mjs && python3 tools/seedgen/build_catalog.py
 *
 * Safety rules, because a silent scrape failure is worse than a stale catalog:
 *   • the page must contain the category anchors we expect (LOOKUP/XLOOKUP/SUM/REGEXTEST …);
 *   • it must be at least 60 % of the size of the copy we already have (a consent wall or a
 *     403 page is small);
 *   • on any failure we exit non-zero and leave the previous snapshot untouched.
 *
 *   node tools/refetch_ms_catalog.mjs                 # fetch + verify + write
 *   node tools/refetch_ms_catalog.mjs --dry-run       # verify only, report the diff in function count
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "tools", "vendor", "probe_ok.html");
const URL_ = process.env.MS_CATALOG_URL || "https://support.microsoft.com/en-us/excel/excel-functions-by-category";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const MUST_APPEAR = ["XLOOKUP", "LOOKUP", "SUM", "IF", "TEXTJOIN", "REGEXTEST", "TRIMRANGE", "FILTER", "SORT", "UNIQUE", "SEQUENCE"];

const fetchPage = async (u) => {
  const r = await fetch(u, { headers: { "user-agent": UA, "accept-language": "en-US,en;q=0.9", accept: "text/html" }, redirect: "follow" });
  if (!r.ok) throw new Error(`HTTP ${r.status} for ${u}`);
  return await r.text();
};

const rowsIn = (html) => {
  // same atom build_catalog.py uses: <a href="…/functions/<slug>-function…>NAME</a>
  const re = /functions\/([a-z0-9][a-z0-9-]*?)(?:-function)?["'][^>]*>\s*([A-Z][A-Z0-9_.]{1,23})\s*<\/a>/g;
  const seen = new Set(); let m;
  while ((m = re.exec(html))) seen.add(m[2]);
  return seen;
};

async function main() {
  const dry = process.argv.includes("--dry-run");
  const html = await fetchPage(URL_);
  const names = rowsIn(html);
  const missing = MUST_APPEAR.filter((n) => !names.has(n));
  if (missing.length) throw new Error(`page is missing expected anchors: ${missing.join(", ")} — refusing to overwrite the snapshot`);
  const prev = fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8") : "";
  if (prev && html.length < prev.length * 0.6) {
    throw new Error(`fetched page is ${html.length} B vs ${prev.length} B on disk — looks truncated, refusing`);
  }
  const prevNames = prev ? rowsIn(prev) : new Set();
  const added = [...names].filter((n) => !prevNames.has(n)).sort();
  const removed = [...prevNames].filter((n) => !names.has(n)).sort();
  console.log(`${URL_}\n  rows: ${names.size} (previously ${prevNames.size})  html: ${(html.length / 1024).toFixed(0)} kB`);
  if (added.length) console.log(`  + new functions: ${added.join(", ")}`);
  if (removed.length) console.log(`  - gone from the page: ${removed.join(", ")}`);
  if (!added.length && !removed.length) console.log("  no change in the function list");
  if (dry) { console.log("(--dry-run: nothing written)"); return; }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, html);
  console.log(`wrote ${path.relative(ROOT, OUT)} — now run: python3 tools/seedgen/build_catalog.py`);
}

main().catch((e) => { console.error("refetch failed:", e.message); process.exit(1); });
