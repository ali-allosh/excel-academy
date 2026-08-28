/* Builds tools/tests/golden.json and cross-validates every value against BOTH
 *   - the JS engine (engine/excelEngine.cjs, the one shipped in the app), and
 *   - tools/tests/refcheck.py (independent Python re-derivation from the raw rows).
 * Any triangle disagreement is printed and the script exits non-zero, so this doubles
 * as the authoring tool for new goldens: add a row here, run, fix, repeat.
 *
 *   node tools/tests/mkgolden.mjs            # regenerate + verify
 *   node tools/tests/mkgolden.mjs --no-write # verify only
 */
import { createRequire } from "module";
import { readFileSync, writeFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { execFileSync } from "child_process";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const E = require(path.join(ROOT, "engine", "excelEngine.cjs"));
const DS = JSON.parse(readFileSync(path.join(ROOT, "data", "datasets", "index.json"), "utf8"));
/* The functions with hand-authored bilingual content (tools/content/core.py). Every one of them
   must also appear in the seed, and the seed test asserts the counts agree. */
const FLAGSHIPS = ["SUM", "IF", "VLOOKUP", "XLOOKUP", "INDEX", "MATCH", "SUMIFS", "COUNTIFS",
                   "AVERAGEIFS", "FILTER", "SORT", "UNIQUE", "TEXTJOIN"];

/* id === the key produced by refcheck.py, so the cross-check is automatic */
const G = [
  ["payroll", "payroll_rows", '=COUNTA(payroll!A2:A11)', 10],
  ["payroll", "payroll_active_if_r2", '=IF(payroll!S2="Active",payroll!E2,0)', null],
  ["sales", "sales_sumproduct_mask", '=SUMPRODUCT((sales!H2:H13>=5000)*sales!H2:H13)', null],
  ["payroll", "payroll_sumifs_dept", '=SUMIFS(payroll!E2:E11,payroll!C2:C11,"Operations")', null],
  ["payroll", "payroll_sum_net", '=ROUND(SUM(payroll!R2:R11),2)', null],
  ["payroll", "payroll_avg_hours_active", '=ROUND(AVERAGEIFS(payroll!J2:J11,payroll!S2:S11,"Active"),2)', null],
  ["payroll", "payroll_median_net", '=ROUND(MEDIAN(payroll!R2:R11),2)', null],
  ["payroll", "payroll_countifs_hours", '=COUNTIFS(payroll!J2:J11,">8.5",payroll!C2:C11,"Operations")', 3],
  ["payroll", "payroll_xlookup_ot", '=XLOOKUP("E-105",payroll!A2:A11,payroll!O2:O11)', null],
  ["payroll", "payroll_indexmatch_net", '=INDEX(payroll!R2:R11,MATCH("E-108",payroll!A2:A11,0))', null],
  ["payroll", "payroll_maxifs_it", '=MAXIFS(payroll!J2:J11,payroll!C2:C11,"IT",payroll!M2:M11,">0")', null],
  ["payroll", "payroll_sumproduct_active", '=SUMPRODUCT((payroll!S2:S11="Active")*payroll!E2:E11)', null],
  ["payroll", "payroll_sumproduct_terminated", '=SUMPRODUCT((payroll!S2:S11<>"Active")*payroll!R2:R11)', null],
  ["payroll", "payroll_hoursworked_r2", '=ROUND(payroll!J2,2)', null],
  ["payroll", "payroll_mround_hours", '=ROUND(MROUND((payroll!H2-payroll!G2)*288/288,5/1440),5)', null],
  ["payroll", "payroll_vlookup_rate", '=VLOOKUP(payroll!D2,taxrates!A2:D6,3,FALSE)', null],
  ["payroll", "payroll_vlookup_allow", '=VLOOKUP(payroll!D2,taxrates!A2:D6,4,FALSE)', null],
  ["payroll", "payroll_tax_identity", '=ROUND(SUM(payroll!E2:E11)+SUM(payroll!O2:O11)-SUM(payroll!Q2:Q11),2)', null],

  ["sales", "sales_sum", '=SUM(sales!H2:H13)', null],
  ["sales", "sales_unique_count", '=ROWS(UNIQUE(sales!E2:E13))', null],
  ["payroll", "payroll_name_xmatch", '=XMATCH("E-105",payroll!A2:A11)', null],
  ["sales", "sales_sumifs_central_laptop", '=SUMIFS(sales!H2:H13,sales!C2:C13,"Central",sales!D2:D13,"Laptop")', null],
  ["sales", "sales_sumifs_faisal", '=SUMIFS(sales!H2:H13,sales!E2:E13,"Faisal")', null],
  ["sales", "sales_sumif_retail", '=SUMIF(sales!K2:K13,"Retail",sales!H2:H13)', null],
  ["sales", "sales_avgifs_online_margin", '=ROUND(AVERAGEIFS(sales!J2:J13,sales!K2:K13,"Online"),4)', null],
  ["sales", "sales_countifs_qty", '=COUNTIFS(sales!F2:F13,">=4",sales!G2:G13,">3000")', null],
  ["sales", "sales_large1", '=INDEX(SORT(sales!A2:H13,8,-1),1,8)', null],
  ["sales", "sales_groupby", '=GROUPBY(sales!A2:K13,{3},{8},"sum")', null],
  ["sales", "sales_unique_reps", '=TEXTJOIN("|",TRUE,UNIQUE(sales!E2:E13))', null],
  ["sales", "sales_filter_ge10000", '=COUNTA(FILTER(sales!A2:A13,sales!H2:H13>=10000))', null],
  ["sales", "sales_filter_ge5000", '=COUNTA(FILTER(sales!A2:A13,sales!H2:H13>=5000))', null],
  ["sales", "sales_sumproduct_qxpr", '=SUMPRODUCT(sales!F2:F13,sales!G2:G13)', null],
  ["sales", "sales_mask_sum", '=SUMPRODUCT((sales!H2:H13>=10000)*sales!H2:H13)', null],

  ["employees", "employees_edate6", '=EDATE(employees!C2,6)', null],
  ["employees", "employees_datedif_y", '=DATEDIF(employees!C2,DATE(2024,12,31),"Y")', null],
  ["employees", "employees_sumif_bonus_finance", '=SUMIF(employees!B2:B11,"Finance",employees!H2:H11)', null],
  ["employees", "employees_eomonth_hire6", '=EOMONTH(employees!C6,1)', null],
  ["employees", "employees_sum_salary", '=SUM(employees!D2:D11)', null],

  ["grades", "grades_best3_row2", '=SUM(LARGE(grades!C2:F2,{1,2,3}))', null],
  ["grades", "grades_rank_row2", '=RANK.EQ(grades!I2,grades!I2:I8)', null],
  ["grades", "grades_avg_weighted", '=ROUND(AVERAGE(grades!I2:I8),2)', null],
  ["grades", "grades_pass", '=COUNTIF(grades!K2:K8,"Pass")', null],
  ["grades", "grades_fail", '=COUNTIF(grades!K2:K8,"Fail")', null],

  ["invoices", "invoices_vat_sum", '=ROUND(SUM(invoices!F2:F7),2)', null],
  ["invoices", "invoices_vat_from_amount", '=ROUND(SUM(invoices!D2:D7)*0.15,2)', null],
  ["invoices", "invoices_overdue_total", '=ROUND(SUMIFS(invoices!G2:G7,invoices!J2:J7,"Overdue"),2)', null],
  ["invoices", "invoices_unpaid_total", '=ROUND(SUMIFS(invoices!G2:G7,invoices!K2:K7,"No"),2)', null],
  ["invoices", "invoices_max_overdue", '=MAX(invoices!I2:I7)', null],
  ["invoices", "invoices_eomonth_maxdue", '=EOMONTH(MAX(invoices!H2:H7),1)', null],

  ["loans", "loans_pmt", '=ROUND(-PMT(loans!D2/12,loans!F2,loans!C2),2)', null],
  ["loans", "loans_ipmt", '=ROUND(-IPMT(loans!D2/12,loans!I2,loans!F2,loans!C2),2)', null],
  ["loans", "loans_ppmt", '=ROUND(-PPMT(loans!D2/12,loans!I2,loans!F2,loans!C2),2)', null],
  ["loans", "loans_total_principal", '=SUM(loans!C2:C5)', null],
  ["loans", "loans_all_payments", '=ROUND(SUMPRODUCT(ABS(loans!H2:H5),loans!F2:F5),2)', null],
  ["loans", "loans_nper", '=ROUND(NPER(loans!D2/12,loans!H2,loans!C2),0)', null],

  ["inventory", "inventory_reorder_count", '=COUNTIF(inventory!I2:I8,"Reorder")', null],
  ["inventory", "inventory_stock_value", '=SUM(inventory!H2:H8)', null],
  ["inventory", "inventory_jed_value", '=SUMIFS(inventory!H2:H8,inventory!D2:D8,"JED")', null],
  ["inventory", "inventory_below_reorder_value", '=SUMPRODUCT((inventory!E2:E8<=inventory!F2:F8)*inventory!H2:H8)', null],
  ["inventory", "inventory_unique_categories", '=TEXTJOIN("|",TRUE,UNIQUE(inventory!C2:C8))', null],

  ["textlab", "textlab_brand_first", '=TEXTBEFORE(textlab!A2,"-")', null],
  ["textlab", "textlab_code_part", '=TEXTBEFORE(TEXTAFTER(textlab!A2,"-"),"-")', null],
  ["textlab", "textlab_color_part", '=TEXTBEFORE(TEXTAFTER(textlab!A2,"-",2),"-")', null],
  ["textlab", "textlab_price_sum", '=ROUND(SUM(textlab!G2:G6),2)', null],
  ["textlab", "textlab_line_sum", '=ROUND(SUM(textlab!I2:I6),2)', null],
  ["textlab", "textlab_join_brands", '=TEXTJOIN("-",TRUE,textlab!B2:B6)', null],

  ["minitable", "minitable_qty_sum", '=SUM(minitable!B2:B6)', null],
  ["minitable", "minitable_qty_count", '=AGGREGATE(2,6,minitable!B2:B6)', null],
  ["minitable", "minitable_blank_count", '=COUNTBLANK(minitable!B2:B6)', null],
  ["minitable", "minitable_sumproduct", '=SUMPRODUCT(minitable!B2:B6,minitable!C2:C6)', null],

  ["gradekey", "gradekey_vlookup72", '=VLOOKUP(72,gradekey!A2:C7,2,TRUE)', null],
  ["gradekey", "gradekey_xlookup_neg", '=XLOOKUP(69.5,gradekey!A2:A7,gradekey!B2:B7,"none",-1)', null],
  ["gradekey", "gradekey_xlookup_pos", '=XLOOKUP(69.5,gradekey!A2:A7,gradekey!B2:B7,"none",1)', null],
  ["gradekey", "gradekey_match85", '=MATCH(85,gradekey!A2:A7,0)', null],
];

const py = JSON.parse(execFileSync("python3", [path.join(ROOT, "tools", "tests", "refcheck.py")], { encoding: "utf8" }));
const joiner = (v) => (Array.isArray(v) ? v.map((x) => (Array.isArray(x) ? x.join("|") : String(x))).join("|") : v);
const close = (a, b, tol) => (typeof a === "number" && typeof b === "number") ? Math.abs(a - b) <= Math.max(tol, Math.abs(b) * 1e-6) : JSON.stringify(a) === JSON.stringify(b);

const goldens = [];
const problems = [];
for (const [sheet, id, formula, fixed] of G) {
  const res = E.evalFormula(formula, E.sheetResolver(DS, sheet));
  if (res.error) { problems.push(`${id}: engine ${res.error} on ${formula}`); continue; }
  const got = joiner(res.value);
  const want = fixed !== null && fixed !== undefined ? fixed : joiner(py[id]);
  if (want === undefined) { problems.push(`${id}: refcheck.py has no key`); continue; }
  if (!close(got, want, 0.02)) { problems.push(`${id}: engine=${JSON.stringify(got)} vs python=${JSON.stringify(want)}`); }
  goldens.push({ id, name: id.replace(/_/g, " "), sheet, formula, expect: got, ref: want, tol: 0.02,
    note: `engine+python agree; derived from data/datasets/index.json` });
}
if (problems.length) { console.error("MISMATCHES:\n - " + problems.join("\n - ")); process.exit(1); }

const out = {
  generatedBy: "node tools/tests/mkgolden.mjs",
  datasets: "data/datasets/index.json (regenerate with: python3 tools/seedgen/ds.py)",
  reference: "tools/tests/refcheck.py",
  flagshipCount: FLAGSHIPS.length,
  flagships: FLAGSHIPS,
  count: goldens.length,
  goldens,
};
if (!process.argv.includes("--no-write")) {
  writeFileSync(path.join(ROOT, "tools", "tests", "golden.json"), JSON.stringify(out, null, 1) + "\n");
  console.log(`golden.json: ${goldens.length} goldens, engine and Python reference agree on all of them.`);
} else console.log("verified", goldens.length, "goldens");
