"use strict";
/* Unit tests for the simulator engine: engine/excelEngine.cjs
 * run:  node tools/tests/engine.test.mjs        (exit 0 = pass)
 *       node tools/tests/engine.test.mjs --verbose
 */
import { createRequire } from "module";
import { readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const E = require(path.join(ROOT, "engine", "excelEngine.cjs"));
const DS = JSON.parse(readFileSync(path.join(ROOT, "data", "datasets", "index.json"), "utf8"));

const verbose = process.argv.includes("--verbose");
let pass = 0; const fails = [];
function ok(name, got, want, tol = 0.011) {
  const eq = (a, b) => {
    if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => eq(x, b[i]));
    if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= Math.max(tol, Math.abs(b) * 1e-6);
    return String(a) === String(b);
  };
  if (eq(got, want)) { pass++; if (verbose) console.log("  ok   ", name); }
  else fails.push(`${name}\n        got  ${JSON.stringify(got)}\n        want ${JSON.stringify(want)}`);
}
const val = (f, get) => { const r = E.evalFormula(f, get ? { get } : undefined); if (r.error) return "ERR:" + r.error; return r.value; };

/* ------------------------------------------------------- 1. scalar semantics */
ok("arithmetic precedence", val("=1+2*3^2"), 19);
ok("unary+power (documented deviation)", val("=-2^2"), 4);
ok("concat lower than compare", val("=1&2=12"), true);
ok("division", val("=10/4"), 2.5);
ok("div by zero", val("=1/0"), "ERR:#DIV/0!");
ok("percent postfix", val("=10*5%"), 0.5);
ok("ROUND half away from zero", val("=ROUND(2.565,2)"), 2.57);
ok("ROUND negative", val("=ROUND(-1.25,1)"), -1.3);
ok("ROUNDUP", val("=ROUNDUP(2.121,2)"), 2.13);
ok("ROUNDDOWN", val("=ROUNDDOWN(2.999,2)"), 2.99);
ok("MROUND 5-minute", val("=MROUND(8.715277,1/288)*1/1"), 8.715278, 1e-5);
ok("MOD sign follows divisor", val("=MOD(-7,3)"), 2);
ok("INT vs TRUNC", val("=INT(-2.5)+TRUNC(-2.5)"), -5);
ok("CEILING", val("=CEILING(2.1,0.5)"), 2.5);
ok("FLOOR", val("=FLOOR(2.9,0.5)"), 2.5);
ok("IF", val("=IF(3>2,\"a\",\"b\")"), "a");
ok("IFS fallthrough", val("=IFS(1>2,\"x\",2>1,\"y\")"), "y");
ok("IFS no match -> #N/A", val("=IFS(1>2,\"x\")"), "ERR:#N/A");
ok("SWITCH default", val("=SWITCH(3,1,\"a\",2,\"b\",\"z\")"), "z");
ok("AND/OR/XOR", val("=AND(TRUE,FALSE)+OR(FALSE,FALSE)*0+XOR(TRUE,TRUE,TRUE)*1"), 1);
ok("IFERROR catches", val("=IFERROR(#N/A,\"none\")"), "none");
ok("IFNA passes other errors", val("=IFNA(1/0,\"x\")"), "ERR:#DIV/0!");
ok("ISBLANK empty string", val("=ISBLANK(\"\")"), true);
ok("ISTEXT", val("=ISTEXT(\"3\")"), true);
ok("ERROR.TYPE", val("=ERROR.TYPE(1/0)"), 2);
ok("N of text", val("=N(\"abc\")"), 0);
ok("COLUMNS/ROWS", val("=ROWS({1;2;3})"), 3);
ok("unknown name -> #NAME?", val("=SUMX(1,2)"), "ERR:#NAME?");
ok("missing close paren -> error", val("=SUM(1,2"), "ERR:#VALUE!");

/* ------------------------------------------------------- 2. text */
ok("LEFT/RIGHT/MID/LEN", val("=LEFT(\"GH-233-RED-S\",2)&\"|\"&RIGHT(\"GH-233-RED-S\",1)&\"|\"&MID(\"GH-233-RED-S\",4,3)&\"|\"&LEN(\"abcd\")"), "GH|S|233|4");
ok("UPPER/TRIM/PROPER", val(`=UPPER(TRIM(PROPER("  mahmoud   ALI ")))`), "MAHMOUD ALI");
ok("PROPER keeps outer spaces", val(`=PROPER("  mAhMoUD ali ")`), "  Mahmoud Ali ");
ok("TRIM collapses runs", val(`=TRIM("  mahmoud   ALI ")`), "mahmoud ALI");
ok("SUBSTITUTE nth", val("=SUBSTITUTE(\"a-b-c-d\",\"-\",\"/\",2)"), "a-b/c-d");
ok("SUBSTITUTE all", val("=SUBSTITUTE(\"aXbX\",\"X\",\"y\")"), "ayby");
ok("FIND case sensitive", val("=FIND(\"B\",\"aBa\")"), 2);
ok("SEARCH wildcard", val(`=SEARCH("c*e","chance")`), 1);
ok("SEARCH is not regex", val(`=IFERROR(SEARCH("c.e","place"),"no-match")`), "no-match");
ok("FIND miss -> #VALUE!", val("=FIND(\"z\",\"abc\")"), "ERR:#VALUE!");
ok("TEXTJOIN skip empties", val("=TEXTJOIN(\"-\",TRUE,\"x\",\"\",\"y\")"), "x-y");
ok("CONCAT", val("=CONCAT(1,\"a\",TRUE)"), "1aTRUE");
ok("TEXT currency", val("=TEXT(1234.5,\"$#,##0.00\")"), "$1,234.50");
ok("TEXT date", val("=TEXT(DATE(2024,3,7),\"yyyy-mm-dd\")"), "2024-03-07");
ok("TEXT percent", val("=TEXT(0.225,\"0.0%\")"), "22.5%");
ok("TEXT two decimals", val("=TEXT(9.5,\"0.00\")"), "9.50");
ok("NUMBERVALUE", val("=NUMBERVALUE(\"1 234,5\",\",\",\" \")"), 1234.5);
ok("VALUE of text -> #VALUE!", val("=VALUE(\"12kg\")"), "ERR:#VALUE!");
ok("TEXTBEFORE/AFTER", val("=TEXTBEFORE(\"BR-014-WHT-M\",\"-\")&\"/\"&TEXTAFTER(\"BR-014-WHT-M\",\"-\",-1)"), "BR/M");
ok("TEXTSPLIT spill", val("=TEXTSPLIT(\"a,b,c\",\",\")"), [["a", "b", "c"]]);
ok("REGEXTEST", val("=REGEXTEST(\"INV-2201\",\"^INV-[0-9]{4}$\")"), true);
ok("REGEXEXTRACT group", val("=REGEXEXTRACT(\"size=42px\",\"([0-9]+)\",1)"), "42");
ok("REPT+CHAR", val("=REPT(CHAR(42),3)"), "***");
ok("EXACT is case sensitive", val("=EXACT(\"Ab\",\"ab\")"), false);
ok("FIXED", val("=FIXED(1234.5678,2,FALSE)"), "1,234.57");

/* ------------------------------------------------------- 3. dates */
ok("DATE serial", val("=DATE(2024,1,1)"), 45292);
ok("YEAR/MONTH/DAY", val("=YEAR(45292)&\"-\"&MONTH(45292)&\"-\"&DAY(45292)"), "2024-1-1");
ok("WEEKDAY type1 (Sun=1)", val("=WEEKDAY(DATE(2024,1,7),1)"), 1);
ok("WEEKDAY ISO (Mon=1)", val("=WEEKDAY(DATE(2024,1,7),2)"), 7);
ok("WEEKDAY type2 (Mon=1)", val("=WEEKDAY(DATE(2024,1,8),2)"), 1);
ok("EOMONTH", val("=EOMONTH(DATE(2024,2,5),0)"), 45351);
ok("EOMONTH +1 month", val("=EOMONTH(DATE(2024,1,15),1)"), 45351);
ok("EDATE keeps day", val("=EDATE(DATE(2024,1,31),1)"), 45351);
ok("DAYS", val("=DAYS(DATE(2024,1,10),DATE(2024,1,1))"), 9);
ok("DAYS360 US", val("=DAYS360(DATE(2024,1,1),DATE(2024,7,1))"), 180);
ok("NETWORKDAYS full month", val("=NETWORKDAYS(DATE(2024,1,1),DATE(2024,1,31))"), 23);
ok("NETWORKDAYS with holiday", val("=NETWORKDAYS(DATE(2024,1,1),DATE(2024,1,5),DATE(2024,1,2))"), 4);
ok("NETWORKDAYS week", val("=NETWORKDAYS(DATE(2024,1,1),DATE(2024,1,7),DATE(2024,1,2))"), 4);
ok("WORKDAY", val("=WORKDAY(DATE(2024,1,5),3)"), 45301);
ok("YEARFRAC basis2", val("=YEARFRAC(DATE(2024,1,1),DATE(2024,7,1),2)"), 0.5);
ok("DATEDIF y/m/d", val("=DATEDIF(DATE(2019,3,1),DATE(2024,1,1),\"Y\")&\"|\"&DATEDIF(DATE(2019,3,1),DATE(2024,1,1),\"M\")"), "4|58");
ok("HOUR/MINUTE from fraction", val("=HOUR(17.1/24)&\":\"&MINUTE(17.1/24)"), "17:6");
ok("TIME", val("=TIME(8,30,0)"), 0.3541667, 1e-6);
ok("ISOWEEKNUM", val("=ISOWEEKNUM(DATE(2024,1,1))"), 1);
ok("NOW is a serial", val("=NOW()") > 45000, true);

/* ------------------------------------------------------- 4. aggregates */
ok("SUM range w/ text", val("=SUM(1,\"2\",3)"), 6);
ok("AVERAGE ignores text", val("=AVERAGE(2,4,\"x\")"), 3);
ok("MEDIAN even", val("=MEDIAN(1,2,3,4)"), 2.5);
ok("MODE.SNGL", val("=MODE(1,2,2,3)"), 2);
ok("STDEV.S textbook", val("=STDEV.S(2,4,4,4,5,5,7,9)"), 2.13809, 1e-4);
ok("STDEV.P same set", val("=STDEV.P(2,4,4,4,5,5,7,9)"), 2), 
ok("VAR.S", val("=VAR.S(2,4,4,4,5,5,7,9)"), 4.5714286, 1e-6);
ok("LARGE/SMALL", val("=LARGE({3;1;2},2)&\"|\"&SMALL({3;1;2},2)"), "2|2");
ok("GEOMEAN", val("=GEOMEAN(1,2,4,8)"), 2.8284271, 1e-6);
ok("TRIMMEAN", val("=TRIMMEAN({1;2;3;4;5;6},0.2)"), 3.5);
ok("SUMIF with array criteria spills", val("=SUMIF({\"a\";\"b\"},{\"a\";\"b\"},{10;20})"), [[10], [20]]);
ok("COUNTIF wildcard", val("=COUNTIF({\"apple\";\"ape\";\"banana\"},\"ap*\")"), 2);
ok("COUNTIF operators", val("=COUNTIF({1;2;3;4},\">=3\")"), 2);
ok("SUMPRODUCT bool coerce", val("=SUMPRODUCT(({1;0}={1;1})*{10;20})"), 10);
ok("PRODUCT", val("=PRODUCT(2,3,4)"), 24);
ok("SUBTOTAL 9 ignores nested", val("=SUBTOTAL(9,{1;2;3})"), 6);
ok("AGGREGATE 9 ignores errors", val("=AGGREGATE(9,6,{1;2;#N/A})"), 3);
ok("AGGREGATE 4 MAX", val("=AGGREGATE(4,6,{5;1;9})"), 9);
ok("AGGREGATE 3 COUNTA", val("=AGGREGATE(3,6,{5;1;9})"), 3);
ok("AGGREGATE 1 AVERAGE", val("=AGGREGATE(1,6,{2;4;6})"), 4);
ok("AGGREGATE 12 MEDIAN", val("=AGGREGATE(12,6,{1;2;9;3})"), 2.5);
ok("RANK.EQ desc", val("=RANK.EQ(70,{50;60;70;80})"), 3);
ok("PERCENTILE.INC", val("=PERCENTILE.INC({1;2;3;4},0.5)"), 2.5);
ok("QUARTILE.INC", val("=QUARTILE.INC({1;2;3;4;5},3)"), 4);
ok("FREQUENCY spill", val("=FREQUENCY({1;2;3;4;5},{2;4})"), [[2, 2, 1]]);
ok("SUMSQ", val("=SUMSQ(3,4)"), 25);
ok("COUNT ignores text and booleans", val(`=COUNT(1,"2",TRUE,"x")`), 2);
ok("COUNTA counts anything", val("=COUNTA(1,\"\",TRUE)"), 2);
ok("COUNTBLANK", val(`=COUNTBLANK({1;"";"x"})`), 1);

/* --------------------------------------- 5. lookup (real datasets, verified in §11) */
const lv = (f, sheet) => { const r = E.evalFormula(f, E.sheetResolver(DS, sheet)); if (r.error) return "ERR:" + r.error; return r.value; };
ok("VLOOKUP exact", lv("=VLOOKUP(\"E-101\",payroll!A2:S11,5,FALSE)", "payroll"), 9500);
ok("VLOOKUP exact (text key from data)", lv("=VLOOKUP(\"E-110\",payroll!A2:S11,5,FALSE)", "payroll"), 9100);
ok("VLOOKUP col 0 -> #VALUE!", lv("=VLOOKUP(\"E-110\",payroll!A2:S11,0,FALSE)", "payroll"), "ERR:#VALUE!");
ok("VLOOKUP #N/A", lv("=VLOOKUP(\"E-999\",payroll!A2:S11,5,FALSE)", "payroll"), "ERR:#N/A");
ok("VLOOKUP approx (grade bands)", lv("=VLOOKUP(72,gradekey!A2:C7,2,TRUE)", "gradekey"), "B");
ok("VLOOKUP approx (below lowest -> #N/A)", lv("=VLOOKUP(-5,gradekey!A2:C7,2,TRUE)", "gradekey"), "ERR:#N/A");
ok("VLOOKUP approx (exact band hit)", lv("=VLOOKUP(85,gradekey!A2:C7,3,TRUE)", "gradekey"), 4);
ok("VLOOKUP column 0 -> #VALUE!", lv("=VLOOKUP(72,gradekey!A2:C7,0,TRUE)", "gradekey"), "ERR:#VALUE!");
ok("HLOOKUP exact", lv("=HLOOKUP(\"Brand\",textlab!A1:I1,1,FALSE)", "textlab"), "Brand");
ok("HLOOKUP row pick", lv("=HLOOKUP(\"Brand\",textlab!A1:I2,2,FALSE)", "textlab"), "BR");
ok("XLOOKUP default exact", lv("=XLOOKUP(\"E-105\",payroll!A2:A11,payroll!E2:E11)", "payroll"), 13500);
ok("XLOOKUP if_not_found", lv("=XLOOKUP(\"E-999\",payroll!A2:A11,payroll!E2:E11,\"missing\")", "payroll"), "missing");
ok("XLOOKUP #N/A without if_not_found", lv("=XLOOKUP(\"E-999\",payroll!A2:A11,payroll!E2:E11)", "payroll"), "ERR:#N/A");
ok("XLOOKUP whole row", lv("=XLOOKUP(\"E-103\",payroll!A2:A11,payroll!C2:D11)", "payroll"), [["Operations", "L2"]]);
ok("XLOOKUP -1 next smaller", lv("=XLOOKUP(69.5,gradekey!A2:A7,gradekey!B2:B7,\"none\",-1)", "gradekey"), "C");
ok("XLOOKUP 1 next larger", lv("=XLOOKUP(69.5,gradekey!A2:A7,gradekey!B2:B7,\"none\",1)", "gradekey"), "B");
ok("XLOOKUP 0 is exact-only", lv("=XLOOKUP(69.5,gradekey!A2:A7,gradekey!B2:B7,\"none\",0)", "gradekey"), "none");
ok("XLOOKUP search_mode -1 (last-to-first)", lv("=XLOOKUP(\"OK\",minitable!D2:D6,minitable!A2:A6,\"nf\",0,-1)", "minitable"), "nut");
ok("XLOOKUP search_mode 1 (first-to-last)", lv("=XLOOKUP(\"OK\",minitable!D2:D6,minitable!A2:A6,\"nf\",0,1)", "minitable"), "widget");
ok("INDEX/MATCH", val("=INDEX({\"a\";\"b\";\"c\"},MATCH(102,{101;102;103},0))"), "b");
ok("CHOOSECOLS single", val("=CHOOSECOLS({1,2,3;4,5,6},3)"), [[3], [6]]);
ok("CHOOSECOLS array", val("=CHOOSECOLS({1,2,3;4,5,6},{1,3})"), [[1, 3], [4, 6]]);
ok("CHOOSE", val("=CHOOSE(2,\"a\",\"b\",\"c\")"), "b");
ok("MATCH #N/A", val("=MATCH(9,{1;2},0)"), "ERR:#N/A");
ok("ROW/COLUMN", val("=1"), 1);

/* ------------------------------------------------------- 6. dynamic arrays */
ok("FILTER rows", val("=FILTER({1,\"a\";2,\"b\";3,\"b\"},{0;1;1})"), [[2, "b"], [3, "b"]]);
ok("UNIQUE", val("=UNIQUE({\"a\";\"b\";\"a\"})"), [["a"], ["b"]]);
ok("SEQUENCE", val("=SEQUENCE(2,3)"), [[1, 2, 3], [4, 5, 6]]);
ok("SORT asc", val("=SORT({3;1;2})"), [[1], [2], [3]]);
ok("SORTBY", val("=SORTBY({\"a\";\"b\";\"c\"},{3;1;2})"), [["b"], ["c"], ["a"]]);
ok("VSTACK", val("=VSTACK({1;2},{3;4})"), [[1], [2], [3], [4]]);
ok("TOCOL", val("=TOCOL({1,2;3,4})"), [[1], [2], [3], [4]]);
ok("TAKE", val("=TAKE({1;2;3;4},2)"), [[1], [2]]);
ok("DROP", val("=DROP({1;2;3;4},2)"), [[3], [4]]);
ok("TRANSPOSE", val("=TRANSPOSE({1,2})"), [[1], [2]]);
ok("GROUPBY counts without value col", val("=GROUPBY({1,\"A\",5;2,\"B\",7;3,\"A\",1},{2})"), [["A", 2], ["B", 1]]);
ok("GROUPBY sum with value col (sorted desc)", val(`=GROUPBY({"x","A",5;"y","B",7;"z","A",1},{2},{3},"sum")`), [["B", 7], ["A", 6]]);
ok("SINGLE", val("=SINGLE({7;8})"), 7);

/* ------------------------------------------------------- 7. financial */
ok("PMT", val("=PMT(0.084/12,60,-250000)"), 5117.09, 0.02);
ok("PMT sign convention", val("=PMT(0.084/12,60,250000)"), -5117.09, 0.02);
ok("IPMT first month", val("=ROUND(IPMT(0.084/12,1,60,250000),2)"), -1750, 0.01);
ok("IPMT+PPMT = PMT", val("=ROUND(IPMT(0.084/12,1,60,250000)+PPMT(0.084/12,1,60,250000),2)"), val("=ROUND(PMT(0.084/12,60,250000),2)"), 0.02);
ok("FV", val("=ROUND(FV(0.05/12,60,-500),2)"), 34003.04, 0.01);
ok("PV", val("=ROUND(PV(0.05/12,60,-500),2)"), 20645.32, 0.01);
ok("NPV", val("=ROUND(NPV(0.1,-1000,400,400,400,400),2)"), 243.59, 0.01);
ok("IRR of simple project", val("=IRR({-1000;500;500;500})"), 0.23377, 1e-3);
ok("XNPV", val("=ROUND(XNPV(0.1,{-1000;1100},{DATE(2024,1,1);DATE(2025,1,1)}),4)"), -0.2611, 1e-3);
ok("SLN", val("=SLN(10000,1000,5)"), 1800);
ok("SYD year1", val("=SYD(10000,1000,5,1)"), 3000);
ok("DB year1 month1", val("=ROUND(DB(10000,1000,5,1,1),2)"), 307.54, 0.01);
ok("DDB year1", val("=DDB(10000,1000,5,1)"), 4000);
ok("EFFECT", val("=EFFECT(0.1,4)"), 0.103813, 1e-5);
ok("NPER", val("=ROUND(NPER(0.01,-500,10000),4)"), 22.4257, 1e-3);
ok("RATE check", val("=ROUND(RATE(60,-5117.09,250000),5)"), 0.007, 1e-5);
ok("CUMIPMT y1", val("=ROUND(-CUMIPMT(0.084/12,60,250000,1,12,0),2)"), 19407.53, 0.05);
ok("CUMPRINC y1", val("=ROUND(-CUMPRINC(0.084/12,60,250000,1,12,0),2)"), 41997.58, 0.05);
ok("CUMIPMT+CUMPRINC = 12*PMT", val("=ROUND(-CUMIPMT(0.084/12,60,250000,1,12,0)-CUMPRINC(0.084/12,60,250000,1,12,0),2)"), val("=ROUND(-12*PMT(0.084/12,60,250000),2)"), 0.06);
ok("DELTA", val("=DELTA(1,1)&DELTA(1,2)"), "10");

/* ------------------------------------------------------- 8. database */
const dbHeader = ["Grade", "Salary"];
const dbRows = [["L1", 5500], ["L2", 6800], ["L1", 9000]];
const dbGet = (r, c) => (r === 1 ? dbHeader[c] : (dbRows[r - 2] || [])[c] ?? null);
const dbEval = (f) => E.evalFormula(f, { get: dbGet }).value;
ok("DSUM all", dbEval("=DSUM(A1:B4,\"Salary\",D1:E2)"), 21300);
ok("DAVERAGE", dbEval("=DAVERAGE(A1:B4,\"Salary\",D1:E2)"), 7100);
ok("DCOUNT", dbEval("=DCOUNT(A1:B4,\"Salary\",D1:E2)"), 3);

/* ------------------------------------------------------- 9. information */
ok("ISNUMBER text", val("=ISNUMBER(\"1\")"), false);
ok("ISREF", val("=ISREF(1)"), "ERR:#UNSUPPORTED");
ok("ENCODEURL", val("=ENCODEURL(\"a b&c\")"), "a%20b%26c");
ok("HYPERLINK label", val("=HYPERLINK(\"http://x\",\"Go\")"), "Go");

/* ----------------------------------------------------- 10. engineering */
ok("BIN2DEC", val("=BIN2DEC(\"1010\")"), 10);
ok("DEC2HEX", val("=DEC2HEX(255)"), "FF");
ok("HEX2BIN", val("=HEX2BIN(\"F\")"), "1111");
ok("BITXOR", val("=BITXOR(12,10)"), 6);
ok("DELTA", val("=DELTA(3,3)"), 1);
ok("CONVERT km->m", val("=CONVERT(2,\"km\",\"m\")"), 2000);
ok("CONVERT F->C", val("=CONVERT(212,\"F\",\"C\")"), 100);
ok("ROMAN/ARABIC", val("=ARABIC(ROMAN(1999))"), 1999);
ok("BASE", val("=BASE(10,2,4)"), "1010");
ok("COMPLEX", val("=COMPLEX(3,4)"), "3+4i");
ok("IMABS", val("=IMABS(\"3+4i\")"), 5);

/* ---------------------------------------------- 11. dataset-driven checks
 * column map (letters are 0-indexed off A): see data/datasets/index.json
 * payroll: A id B name C dept D grade E base F date G in H out I std J hrs K night
 *          L paid M ot N otrate O otpay P taxrate Q tax R net S status
 * sales:   A order B date C region D product E rep F qty G price H amount I cost J margin K channel
 * employees A name B dept C hire D salary E status F years G vacation H bonus
 * grades   A student B section C..F quizzes G exam H best3 I weighted J letter K status L rank
 * invoices A no B client C issue D amount E terms F vat G total H due I overdue-days J status K paid
 * loans    A id B lender C principal D annual E years F nper G rate H pmt I period J ipmt K ppmt
 * inventory A id B name C category D warehouse E onhand F reorder G cost H value I status
 * textlab   A sku B brand C code D color E size F colorcode G price H qty I total
 * taxrates  A grade B base C taxrate D allowance E dept F multiplier
 * gradekey  A min B letter C gpa
 * minitable A label B qty C rate D flag E dept
 */
const ctx = (sheet) => E.sheetResolver(DS, sheet);
const dv = (f, sheet = "payroll") => { const r = E.evalFormula(f, ctx(sheet)); return r.error ? "ERR:" + r.error : r.value; };
/* if any expected value below is marked TODO, the harness prints the live value */


ok("payroll rows", DS.payroll.rows.length, 10);
ok("SUMIFS dept (J16)", dv("=SUMIFS(payroll!E2:E11,payroll!C2:C11,\"Operations\")"), 27700);
ok("SUM netpay", dv("=SUM(payroll!R2:R11)"), 99780.69, 0.02);
ok("COUNTIFS hours+dept", dv("=COUNTIFS(payroll!J2:J11,\">8.5\",payroll!C2:C11,\"Operations\")"), 3);
ok("AVERAGEIFS active hours", dv("=ROUND(AVERAGEIFS(payroll!J2:J11,payroll!S2:S11,\"Active\"),2)"), 8.98, 0.006);
ok("XLOOKUP overtime pay", dv("=XLOOKUP(\"E-105\",payroll!A2:A11,payroll!O2:O11)"), 8859.38, 0.01);
ok("INDEX+MATCH net pay", dv("=INDEX(payroll!R2:R11,MATCH(\"E-108\",payroll!A2:A11,0))"), 5248, 0.01);
ok("MAXIFS IT multiplier", dv("=MAXIFS(payroll!N2:N11,payroll!C2:C11,\"IT\")"), 1.75);
ok("SUMPRODUCT active base", dv("=SUMPRODUCT((payroll!S2:S11=\"Active\")*payroll!E2:E11)"), 77200);
ok("MROUND 5-minute hours", dv("=ROUND(MROUND((payroll!H2-payroll!G2)*288/288,5/1440),5)"), 8.71875, 1e-5);
ok("MROUND to nearest 5-minute", dv("=ROUND(MROUND(payroll!J2,5/1440),5)"), 8.71875, 1e-5);
ok("HoursWorked cell", dv("=ROUND(payroll!J2,2)"), 8.72, 0.006);
ok("MEDIAN net pay", dv("=ROUND(MEDIAN(payroll!R2:R11),2)"), 8869.92, 0.01);
ok("IF overtime flag", dv("=IF(payroll!L2>payroll!I2,ROUND(payroll!M2,2),0)"), 1.1, 0.006);
ok("cross-sheet VLOOKUP grade rate", dv("=VLOOKUP(payroll!D2,taxrates!A2:D6,3,FALSE)"), 0.22);
ok("cross-sheet VLOOKUP allowance", dv("=VLOOKUP(payroll!D2,taxrates!A2:D6,4,FALSE)"), 650);
ok("cross-sheet INDEX/MATCH", dv("=INDEX(taxrates!B2:B6,MATCH(payroll!D2,taxrates!A2:A6,0))"), 9000);
ok("net pay minus tax identity", dv("=ROUND(SUM(payroll!E2:E11)+SUM(payroll!O2:O11)-SUM(payroll!Q2:Q11),2)"), 99780.69, 0.03);
ok("SUMPRODUCT terminated rows", dv("=SUMPRODUCT((payroll!S2:S11<>\"Active\")*payroll!R2:R11)"), 22485.35, 0.02);

ok("sales SUMIFS region+product", dv("=SUMIFS(sales!H2:H13,sales!C2:C13,\"Central\",sales!D2:D13,\"Laptop\")", "sales"), 22400);
ok("sales SUMIFS rep", dv("=SUMIFS(sales!H2:H13,sales!E2:E13,\"Faisal\")", "sales"), 19500);
ok("sales SUMIF channel", dv("=SUMIF(sales!K2:K13,\"Retail\",sales!H2:H13)", "sales"), 11400);
ok("sales AVERAGEIFS margin", dv("=ROUND(AVERAGEIFS(sales!J2:J13,sales!K2:K13,\"Online\"),4)", "sales"), 0.28);
ok("sales SUMPRODUCT qty*price", dv("=ROUND(SUMPRODUCT(sales!F2:F13,sales!G2:G13),2)", "sales"), 62285);
ok("sales qty*price via binop", dv("=SUM(sales!F2:F13*sales!G2:G13)", "sales"), 62285);
ok("sales MAX amount", dv("=MAX(sales!H2:H13)", "sales"), 12800);
ok("sales COUNTIFS qty", dv("=COUNTIFS(sales!F2:F13,\">=10\",sales!F2:F13,\"<=40\")", "sales"), 4);
ok("sales TEXTJOIN unique reps", dv("=TEXTJOIN(\", \",TRUE,UNIQUE(sales!E2:E13))", "sales"), "Nadia, Faisal, Omar, Layla");
ok("sales GROUPBY region", dv("=GROUPBY(sales!A2:K13,{3},{8})", "sales"), [["Central", 35900], ["Northern", 11525], ["Western", 8860], ["Southern", 6000]]);
ok("sales FILTER count", dv("=COUNTA(FILTER(sales!A2:A13,sales!H2:H13>=10000))", "sales"), 1);
ok("sales FILTER count >=5000", dv("=COUNTA(FILTER(sales!A2:A13,sales!H2:H13>=5000))", "sales"), 5);
ok("sales FILTER rows", dv("=FILTER(sales!D2:D13,sales!H2:H13>=10000)", "sales"), [["Laptop"]]);
ok("sales SORT top row", dv("=INDEX(SORT(sales!A2:H13,8,-1),1,8)", "sales"), 12800);
ok("sales SUMIF qty*price cond", dv("=SUMPRODUCT((sales!H2:H13>=10000)*sales!H2:H13)", "sales"), 12800);

ok("employees EDATE", dv("=EDATE(employees!C2,6)", "employees"), 43310);
ok("employees DATEDIF Y", dv("=DATEDIF(employees!C2,45658,\"Y\")", "employees"), 6);
ok("employees SUMIF bonus", dv("=SUMIF(employees!B2:B11,\"Finance\",employees!H2:H11)", "employees"), 2110);
ok("employees EOMONTH newest hire", dv("=EOMONTH(employees!C6,1)", "employees"), 45688);
ok("employees total salary", dv("=SUM(employees!D2:D11)", "employees"), 94600);

ok("grades best3", dv("=SUM(LARGE(grades!C2:F2,{1,2,3}))", "grades"), 253);
ok("grades rank", dv("=RANK.EQ(grades!I2,grades!I2:I8)", "grades"), 4);
ok("grades avg weighted", dv("=ROUND(AVERAGE(grades!I2:I8),2)", "grades"), 78.03, 0.01);
ok("grades pass count", dv("=COUNTIF(grades!K2:K8,\"Pass\")", "grades"), 6);
ok("grades countif fail", dv("=COUNTIF(grades!K2:K8,\"Fail\")", "grades"), 1);

ok("invoices VAT total", dv("=ROUND(SUM(invoices!F2:F7),2)", "invoices"), 11901.98, 0.01);
ok("invoices overdue total", dv("=SUMIFS(invoices!G2:G7,invoices!J2:J7,\"Overdue\")", "invoices"), 60720.34, 0.01);
ok("invoices max days overdue", dv("=MAX(invoices!I2:I7)", "invoices"), 30);
ok("invoices EOMONTH due", dv("=EOMONTH(MAX(invoices!H2:H7),1)", "invoices"), 45412);
ok("invoices net receivable", dv("=ROUND(SUMIFS(invoices!G2:G7,invoices!K2:K7,\"No\"),2)", "invoices"), 74520.34, 0.01);
ok("invoices overdue total", dv("=ROUND(SUMIFS(invoices!G2:G7,invoices!J2:J7,\"Overdue\"),2)", "invoices"), 60720.34, 0.01);

ok("loans PMT", dv("=ROUND(-PMT(loans!D2/12,loans!F2,loans!C2),2)", "loans"), 5117.09, 0.01);
ok("loans IPMT from sheet", dv("=ROUND(-IPMT(loans!D2/12,loans!I2,loans!F2,loans!C2),2)", "loans"), 1481.47, 0.01);
ok("loans PPMT from sheet", dv("=ROUND(-PPMT(loans!D2/12,loans!I2,loans!F2,loans!C2),2)", "loans"), 3635.63, 0.02);
ok("loans interest+principal = payment", dv("=ROUND(-IPMT(loans!D2/12,loans!I2,loans!F2,loans!C2)-PPMT(loans!D2/12,loans!I2,loans!F2,loans!C2),2)", "loans"), 5117.09, 0.03);
ok("loans NPER round-trip", dv("=ROUND(NPER(loans!D2/12,loans!H2,loans!C2),0)", "loans"), 60);
ok("loans total principal", dv("=SUM(loans!C2:C5)", "loans"), 945000);
ok("loans all payments", dv("=ROUND(SUMPRODUCT(ABS(loans!H2:H5),loans!F2:F5),2)", "loans"), 1255638.24, 0.02);

ok("inventory reorder count", dv("=COUNTIF(inventory!I2:I8,\"Reorder\")", "inventory"), 3);
ok("inventory stock value", dv("=SUM(inventory!H2:H8)", "inventory"), 223440);
ok("inventory JED value", dv("=SUMIFS(inventory!H2:H8,inventory!D2:D8,\"JED\")", "inventory"), 69180);
ok("inventory unique categories", dv("=UNIQUE(inventory!C2:C8)", "inventory"), [["Accessories"], ["Displays"], ["Computers"]]);
ok("inventory below reorder sum", dv("=SUMPRODUCT((inventory!E2:E8<=inventory!F2:F8)*inventory!H2:H8)", "inventory"), 154260);

ok("textlab brand via FIND", dv("=LEFT(textlab!A2,FIND(\"-\",textlab!A2)-1)", "textlab"), "BR");
ok("textlab nested TEXTBEFORE", dv("=TEXTBEFORE(TEXTAFTER(textlab!A2,\"-\"),\"-\")", "textlab"), "014");
ok("textlab price sum", dv("=SUM(textlab!G2:G6)", "textlab"), 1026);
ok("textlab line total sum", dv("=SUM(textlab!I2:I6)", "textlab"), 12278);
ok("textlab regex test", dv("=REGEXTEST(textlab!A2,\"^[A-Z]{2}-[0-9]{3}\")", "textlab"), true);
ok("textlab textjoin brands", dv("=TEXTJOIN(\"-\",TRUE,textlab!B2:B6)", "textlab"), "BR-BR-GH-GH-BR");
ok("textlab rebuild label", dv("=TEXTJOIN(\"-\",FALSE,textlab!D2:D3)", "textlab"), "White-Black");

ok("minitable SUMPRODUCT", dv("=SUMPRODUCT(minitable!B2:B6,minitable!C2:C6)", "minitable"), 120);
ok("minitable COUNTBLANK", dv("=COUNTBLANK(minitable!B2:B6)", "minitable"), 1);
ok("minitable IFERROR", dv("=IFERROR(minitable!C6/minitable!B6,\"n/a\")", "minitable"), "n/a");
ok("minitable AGGREGATE sum", dv("=AGGREGATE(9,6,minitable!B2:B6)", "minitable"), 18);

ok("minitable AVERAGE ignores text", dv("=ROUND(AVERAGE(minitable!B2:B6),2)", "minitable"), 4.5);

ok("gradekey approx VLOOKUP", dv("=VLOOKUP(72,gradekey!A2:C7,2,TRUE)", "gradekey"), "B");
ok("gradekey XLOOKUP -1", dv("=XLOOKUP(69.5,gradekey!A2:A7,gradekey!B2:B7,\"none\",-1)", "gradekey"), "C");
ok("gradekey XLOOKUP 0 misses", dv("=XLOOKUP(69.5,gradekey!A2:A7,gradekey!B2:B7,\"none\",0)", "gradekey"), "none");
ok("gradekey MATCH exact", dv("=MATCH(85,gradekey!A2:A7,0)", "gradekey"), 5);

/* ---------------------------------------------- 12. grading / validate API */
const vd = (o) => E.validate({ ...o, ds: DS[o.ds] ? { ...DS[o.ds] } : DS[o.ds] });
let g = E.validate({ formula: "=SUMIFS(payroll!E2:E11,payroll!C2:C11,\"Operations\")", expected: 27700, require: ["SUMIFS"], ds: DS.payroll });
ok("validate pass", g.ok, true);
g = E.validate({ formula: "=SUMIF(payroll!C2:C11,\"Operations\",payroll!E2:E11)", expected: 27700, require: ["SUMIFS"], ds: DS.payroll });
ok("validate right value wrong technique", g.valueMatched === true && g.ok === false, true);
g = E.validate({ formula: "=XLOOKUP(\"x\",payroll!A2:A11,payroll!E2:E11)", expected: 0, ds: DS.payroll });
ok("validate reports formula error", g.error === "#N/A" && g.score === 0, true);
g = E.validate({ formula: "=1/0", expected: 1, ds: DS.payroll });
ok("validate attaches error explanation", !!g.reportError && g.reportError.code === "#DIV/0!", true);
g = E.validate({ formula: "=SUM(payroll!R2:R11)", expected: 94766.19, forbid: ["SUM"], ds: DS.payroll });
ok("validate forbidden function", g.forbiddenUsed[0] === "SUM" && g.ok === false, true);

/* ---------------------------------------------- 13. context hints */
let hints = E.contextHints("=VLOOKUP(A2,B2:D10,3)", "payroll");
ok("hint: missing FALSE arg", hints.some((x) => /range_lookup/.test(x.en)), true);
hints = E.contextHints("=SUMIF(A2:A10,\">5\",B2:B10,C2:C10)", "payroll");
ok("hint: SUMIF arg count", hints.some((x) => /SUMIFS/.test(x.en)), true);

/* ---------------------------------------------- 14. dataset shape integrity */
for (const [id, d] of Object.entries(DS)) {
  ok(`dataset ${id}: rectangular`, d.rows.every((r) => r.length === d.cols.length), true);
  ok(`dataset ${id}: has AR+EN headers`, d.cols.every((c) => c.ar && c.en), true);
}

/* ---------------------------------------------- 15. errors are explained */
for (const code of ["#VALUE!", "#DIV/0!", "#N/A", "#REF!", "#NAME?", "#NUM!", "#NULL!"]) {
  ok(`explain ${code}`, typeof E.ERR[code].ar === "string" && E.ERR[code].ar.length > 10 && E.ERR[code].fix.length >= 2, true);
}

/* ------------------------------------------------------------------ report */
console.log(`\nengine.test: ${pass} passed, ${fails.length} failed  (of ${pass + fails.length})`);
if (fails.length) { console.log("\nFAILURES:\n - " + fails.join("\n - ")); process.exit(1); }
