/* =============================================================================
 * excelEngine.cjs — tiny Excel-compatible formula engine used by
 *   • app/site/index.template.html      (the single-file GitHub Pages build, inlined)
 *   • app/src/data.js + app/src/screens (the React app, loaded as window.ExcelEngine)
 *   • backend/src/services/validator.js (server-side grading — the identical file, same code path)
 *   • tools/tests/*.test.mjs            (golden fixtures + regression suites)
 * No dependencies. Node + browser safe.
 *
 * Supported: arithmetic, comparison, concatenation, precedence, unary minus,
 * % postfix, cell refs, ranges, whole-column refs, arrays + spill, ~90 functions,
 * Excel error semantics (#VALUE! #DIV/0! #N/A #REF! #NAME? #NUM! #NULL! #GETTING_DATA)
 * and contextual error explanations.
 * Deliberately NOT supported (shown as "simulator limitation", never as a wrong answer):
 *   LET/LAMBDA named args, structured table refs, multi-sheet unions, IM- and BESSEL-family.
 * ========================================================================== */
(function (root, factory) {
  // CJS (validator.js via createRequire, tools/tests/*.mjs) → module.exports.
  // Some Node module contexts (ESM → createRequire, `node -e`) expose `exports` but not `module`,
  // so both are probed; anything else (browser, worker) gets the global. All three yield the same API.
  var api = factory();
  if (typeof module === "object" && module && module.exports) module.exports = api;
  else if (typeof exports === "object" && exports) exports.ExcelEngine = api;
  else root.ExcelEngine = api;
  if (root) root.ExcelEngine = api;
})(typeof self !== "undefined" ? self : typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  /* ---------------------------------------------------------------- errors */
  const ERR = {
    "#VALUE!": { ar: "قيمة غير صحيحة — وسيط من نوع لا تقبله الدالة (نص في موضع رقم مثلاً).",
                 en: "Wrong type of argument — e.g. text where a number is required.",
                 fix: ["تأكد أن كل وسيط رقمي حيث يُطلب رقم.", "Check ranges are single ranges (A1:A9, not A1:C9)."] },
    "#DIV/0!": { ar: "القسمة على صفر أو على خلية فارغة.", en: "Division by zero or by an empty cell.",
                 fix: ["استخدم IFERROR أو IF لمعالجة الحالة.", "Guard denominators: =IF(den=0,0,num/den)"] },
    "#N/A":    { ar: "لا توجد قيمة مطابقة (بحث فاشل).", en: "No matching value found by a lookup.",
                 fix: ["أضف الوسيط الرابع في VLOOKUP (FALSE/0) للبحث التام.", "غلّف بـ IFERROR أو استخدم الوسيط if_not_found في XLOOKUP."] },
    "#REF!":   { ar: "مرجع خلايا لم يعد صالحاً (حُذف صف/عمود كان داخل المعادلة).",
                 en: "A cell reference is no longer valid (row/column was deleted).",
                 fix: ["أعد كتابة النطاق.", "استخدم جداول Excel (Ctrl+T) لتصبح المراجع تلقائية التمدد."] },
    "#NAME?":  { ar: "اسم دالة أو نطاق غير معروف — خطأ إملائي غالباً.", en: "Unknown function or defined name (usually a typo).",
                 fix: ["دقق اسم الدالة بالعربية/الإنجليزية.", "Function names must stay in English even in an Arabic UI."] },
    "#NUM!":   { ar: "رقم غير صالح لعملية رياضية (سالب في SQRT، أو IRR لم يتقارب).",
                 en: "Invalid numeric result (e.g. negative under SQRT, IRR not converging).",
                 fix: ["تحقق من مجال القيم.", "Add ABS() or MAX(0,...) guards."] },
    "#NULL!":  { ar: "تقاطع نطاقين لا يتقاطعان (المسافة بين نطاقين).", en: "Intersection of two ranges that do not intersect.",
                 fix: ["استخدم الفاصلة (,) للفصل بين النطاقات.", "A space between two references means INTERSECTION — remove it or use overlapping ranges."] },
    "#GETTING_DATA": { ar: "بيانات المكعب قيد التحميل — يتطلب اتصالاً بخادم Analysis Services.",
                 en: "Cube data is being retrieved; requires a live OLAP connection.",
                 fix: ["في بيئة العرض التجريبي تُستخدم قيم ثابتة توضيحية."] }
  };
  const err = (t) => ({ __xlerr: t });
  const isErr = (v) => v && typeof v === "object" && typeof v.__xlerr === "string";
  const UNSUP = () => err("#UNSUPPORTED");

  /* --------------------------------------------------------------- rounding */
  function xlRound(x, nd = 0) {
    if (!isFinite(x)) return x;
    const f = Math.pow(10, nd), y = x * f;
    return (y >= 0 ? Math.floor(y + 0.5) : Math.ceil(y - 0.5)) / f;
  }
  const r2 = (x) => xlRound(x, 2);

  /* ------------------------------------------------------------ coercion ---- */
  const BLANK = null;
  function toNum(v, strict) {
    if (isErr(v)) return v;
    if (v === null || v === undefined || v === "") return strict ? err("#VALUE!") : 0;
    if (typeof v === "number") return isFinite(v) ? v : err("#NUM!");
    if (typeof v === "boolean") return strict ? err("#VALUE!") : (v ? 1 : 0);
    const t = String(v).replace(/[, ]/g, "").replace(/^(SAR|﷼|\$|ر\.س)\s?/i, "");
    if (/^-?\d*\.?\d+(e-?\d+)?%$/i.test(t)) return parseFloat(t) / (t.endsWith("%") ? 100 : 1);
    const n = Number(t);
    return isNaN(n) ? err("#VALUE!") : n;
  }
  function toStr(v) {
    if (isErr(v)) return v;
    if (v === null || v === undefined) return "";
    if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
    if (typeof v === "number") return String(Math.round(v * 1e10) / 1e10);
    return String(v);
  }
  function toBool(v) {
    if (isErr(v)) return v;
    if (typeof v === "boolean") return v;
    if (typeof v === "number") return v !== 0;
    if (v === null || v === undefined || v === "") return false;
    const s = String(v).toUpperCase();
    if (s === "TRUE") return true;
    if (s === "FALSE") return false;
    const n = Number(v);
    return isNaN(n) ? err("#VALUE!") : n !== 0;
  }
  /* Excel compare: numbers < text; booleans highest */
  function cmp(a, b) {
    const rank = (v) => (v === null || v === undefined || v === "") ? 0 : typeof v === "number" ? 1
      : typeof v === "boolean" ? 3 : 2;
    const ra = rank(a), rb = rank(b);
    if (ra !== rb) return ra < rb ? -1 : 1;
    if (ra === 0) return 0;
    if (ra === 1) return a < b ? -1 : a > b ? 1 : 0;
    if (ra === 2) { const x = String(a).toLowerCase(), y = String(b).toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; }
    return (a ? 1 : 0) - (b ? 1 : 0);
  }
  const isScalar = (v) => !(v && v.__xlarray);

  /* ------------------------------------------------------------- tokenizer */
  const RE = {
    ws: /^\s+/,
    num: /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/,
    str: /^"((?:[^"]|"")*)"/,
    func: /^[A-Za-z][A-Za-z0-9_.]*(?=\()/,
    ref: /^(?:(?:'([^']+)'|([A-Za-z_][A-Za-z0-9_.\u00C0-\u06FF]{0,30}))!)?(\$?[A-Za-z]{1,3}\$?\d{1,7})(?::(\$?[A-Za-z]{1,3}\$?\d{1,7}))?/,
    op: /^(<=|>=|<>|[<>=+\-*/^&()%,;:{}])/,
    xlerr: /^#(?:VALUE!|DIV\/0!|N\/A|REF!|NAME\?|NUM!|NULL!|GETTING_DATA)/,
    bang: /^[A-Za-z]+!/,
  };
  function __dbgTokens(src) { const r = tokenize(src); return r.tokens ? r.tokens.map((x, i) => i + ":" + x.t + "(" + (x.v ?? x.rr ?? "") + ")").join(" ") : "ERR " + r.error.__xlerr; }
  function __dbgParse(src) { const r = tokenize(src); if (r.error) return "tok-err"; const pr = parse(r.tokens); return pr.error ? "parse-err " + pr.error.__xlerr : JSON.stringify(pr.ast); }
  function tokenize(src) {
    const out = []; let i = 0; let s = src.trim().replace(/^=/, "").replace(/؛/g, ",").replace(/[\u060C]/g, ",");
    while (i < s.length) {
      let m;
      if ((m = RE.ws.exec(s.slice(i)))) { i += m[0].length; continue; }
      if ((m = RE.xlerr.exec(s.slice(i)))) { out.push({ t: "xlerr", v: m[0] }); i += m[0].length; continue; }
      if (s[i] === "@") { out.push({ t: "at" }); i += 1; continue; }
      if ((m = RE.str.exec(s.slice(i)))) { out.push({ t: "str", v: m[1].replace(/""/g, '"') }); i += m[0].length; continue; }
      if ((m = RE.func.exec(s.slice(i)))) { out.push({ t: "func", v: m[0].toUpperCase() }); i += m[0].length; continue; }
      { const cc = /^([A-Za-z]{1,3}):([A-Za-z]{1,3})(?![\w(])/.exec(s.slice(i));
        if (cc) { out.push({ t: "ref", v: cc[1] + "1", v2: cc[2] + "1048576", sheet: null }); i += cc[0].length; continue; } }
      if ((m = RE.ref.exec(s.slice(i)))) {
        out.push({ t: "ref", v: m[3], v2: m[4] || null, sheet: m[1] || m[2] || null }); i += m[0].length; continue;
      }
      if ((m = RE.num.exec(s.slice(i)))) { out.push({ t: "num", v: parseFloat(m[0]) }); i += m[0].length; continue; }
      if ((m = RE.op.exec(s.slice(i)))) {
        const o = m[0]; i += o.length;
        if (o === ";") { out.push({ t: "semi" }); continue; }
        if (o === ",") { out.push({ t: "sep" }); continue; }
        if (o === "(") { out.push({ t: "lp" }); continue; }
        if (o === ")") { out.push({ t: "rp" }); continue; }
        if (o === "%") { out.push({ t: "pct" }); continue; }
        if (o === "{") { out.push({ t: "lc" }); continue; }
        if (o === "}") { out.push({ t: "rc" }); continue; }
        if (o === ":") { out.push({ t: "colon" }); continue; }
        out.push({ t: "op", v: o }); continue;
      }
      if ((m = /^[@A-Za-z_\u0600-\u06FF][\w.]{0,30}/.exec(s.slice(i)))) { out.push({ t: "name", v: m[0] }); i += m[0].length; continue; }
      return { error: err("#NAME?"), at: i };
    }
    out.push({ t: "eof" });
    return { tokens: out };
  }

  /* --------------------------------------------------------------- parser */
  function parse(tokens) {
    let p = 0;
    const peek = () => tokens[p], next = () => tokens[p++];
    /* NOTE: `next()` returns the token without advancing a counter elsewhere, so a match must
       consume it exactly once — the callers test `.error` on the returned token. */
    const expect = (t) => (peek().t === t ? next() : { error: err("#VALUE!") });
    function expr(minPrec = 0) {
      let left = unary();
      if (left && left.error) return left;
      for (;;) {
        const tk = peek();
        if (tk.t !== "op") break;
        const prec = { "^": 6, "*": 5, "/": 5, "+": 4, "-": 4, "&": 3 }[tk.v];
        const cprec = { "<": 2, ">": 2, "<=": 2, ">=": 2, "=": 2, "<>": 2 }[tk.v];
        const P = prec || cprec;
        if (!P || P < minPrec) break;
        next();
        const right = expr(P + (prec ? 1 : 0));
        if (right && right.error) return right;
        left = { kind: "bin", op: tk.v, a: left, b: right };
      }
      return left;
    }
    function unary() {
      const tk = peek();
      if (tk.t === "op" && (tk.v === "-" || tk.v === "+")) { next(); const a = unary(); return { kind: "un", op: tk.v, a }; }
      return postfix();
    }
    function postfix() {
      let a = atom();
      if (a && a.error) return a;
      while (peek().t === "pct") { next(); a = { kind: "bin", op: "/", a, b: { kind: "num", v: 100 } }; }
      return a;
    }
    function atom() {
      const tk = peek();
      if (tk.t === "num") { next(); return { kind: "num", v: tk.v }; }
      if (tk.t === "str") { next(); return { kind: "str", v: tk.v }; }
      if (tk.t === "xlerr") { next(); return { kind: "literalerr", v: tk.v }; }
      if (tk.t === "at") { next(); const a0 = atom(); return { kind: "scalarize", a: a0 }; }
      if (tk.t === "lc") {
        next(); const rows = []; let row = [];
        for (;;) {
          if (peek().t === "rc") { next(); break; }
          const cell = expr(0); if (cell.error) return cell; row.push(cell);
          if (peek().t === "sep") { next(); continue; }
          if (peek().t === "semi") { next(); rows.push(row); row = []; continue; }
          if (peek().t === "rc") { next(); rows.push(row); break; }
          return { error: err("#VALUE!") };
        }
        if (!rows.length) rows.push(row);
        const w = Math.max(...rows.map((r) => r.length));
        if (!rows.every((r) => r.length === w)) return { error: err("#VALUE!") };
        return { kind: "arrayconst", rows };
      }
      if (tk.t === "lp") { next(); const a = expr(); if (expect("rp").error) return { error: err("#VALUE!") }; return a; }
      if (tk.t === "func") {
        next();
        if (expect("lp").error) return { error: err("#VALUE!") };
        const args = [];
        if (peek().t !== "rp") {
          for (;;) {
            const a = expr();
            if (a && a.error) return a;
            args.push(a);
            if (peek().t === "sep") { next(); continue; }
            break;
          }
        }
        if (expect("rp").error) return { error: err("#VALUE!") };
        return { kind: "call", name: tk.v, args };
      }
      /* LET(name, value, …, calculation). The tokenizer pre-pass has already turned the *name*
         slots into t="var" tokens, so the grammar is unambiguous at parse time: while the slot is
         a var token *and* more arguments follow, it is a name; the final slot is the body, parsed
         by the normal expression parser (the scope stack makes its bare names resolve). */
      if (tk.t === "ref") {
        next();
        if (tk.v2) return { kind: "range", a: tk.v, b: tk.v2, sheet: tk.sheet };
        if (peek().t === "colon") { next(); const b = peek(); if (b.t !== "ref") return { error: err("#REF!") }; next(); return { kind: "range", a: tk.v, b: b.v, sheet: tk.sheet }; }
        return { kind: "ref", v: tk.v, sheet: tk.sheet };
      }
      if (tk.t === "name") {
        next(); const n = String(tk.v).toUpperCase();
        if (n === "TRUE") return { kind: "bool", v: true };
        if (n === "FALSE") return { kind: "bool", v: false };
        return { error: err("#NAME?") };
      }
      return { error: err("#VALUE!") };
    }
    const ast = expr();
    if (ast && ast.error) return ast;
    if (p < tokens.length && tokens[p].t !== "eof") return { error: err("#VALUE!") };
    return { ast };
  }

  /* -------------------------------------------------------------- helpers */
  function colIdx(letters) { let n = 0; for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; }
  function refParts(ref) {
    const m = /^\$?([A-Za-z]{1,3})\$?(\d{0,7})$/.exec(ref);
    if (!m) return null;
    /* rows are EXCEL-STYLE 1-based for the context getter; columns are 0-based letters */
    return { c: colIdx(m[1]), r: m[2] ? parseInt(m[2], 10) : 1048576 };
  }
  function expandRange(a, b) { const pa = refParts(a), pb = refParts(b); if (!pa || !pb) return null; return { c1: Math.min(pa.c, pb.c), c2: Math.max(pa.c, pb.c), r1: Math.min(pa.r, pb.r), r2: Math.max(pa.r, pb.r) }; }
  const flatten = (arr) => { const out = []; (function walk(x) { if (x && x.__xlarray) { for (let i = 0; i < x.rr; i++) for (let j = 0; j < x.cc; j++) out.push(x.data[i] ? x.data[i][j] : null); } else if (Array.isArray(x)) x.forEach(walk); else out.push(x); })(arr); return out; };
  const arr = (data, rr, cc) => ({ __xlarray: true, data: data || [[null]], rr: rr || (data ? data.length : 1), cc: cc || (data && data[0] ? data[0].length : 1) });
  /* Excel semantics: one-value functions broadcast across arrays element-wise. */
  const MAP1 = (fn) => (x, ...rest) => {
    if (x && x.__xlarray) { const d = [];
      for (let i = 0; i < x.rr; i++) { const row = []; for (let c = 0; c < x.cc; c++) row.push(fn(x.data[i][c], ...rest)); d.push(row); }
      return arr(d, x.rr, x.cc); }
    return fn(x, ...rest);
  };
  const colVector = (vals) => arr(vals.map((v) => [v]), vals.length, 1);
  /* numeric coercion that also accepts booleans (AVERAGEA / MAXA / MINA family) */
  const _anyNum = (v) => (typeof v === "boolean" ? (v ? 1 : 0) : (v === null || v === undefined || v === "" ? 0 : (typeof v === "number" ? v : (isNaN(Number(v)) ? 0 : Number(v)))));
  const _nCr = (n, r) => { if (r < 0 || r > n) return 0; let out = 1; for (let i = 0; i < r; i++) out = out * (n - i) / (i + 1); return Math.round(out); };
  const FALSE_ = false;
  function _cov(A, B, sample) { const n = A.length; if (n < 2) return 0; const ma = A.reduce((a, b) => a + b, 0) / n, mb = B.reduce((a, b) => a + b, 0) / n; let s = 0; for (let i = 0; i < n; i++) s += (A[i] - ma) * (B[i] - mb); return s / (sample ? n - 1 : n); }
  /* Abramowitz-Stegun 26.2.17 erf approximation -> normal cdf, good to ~1e-7 */
  function _erf1(x) { const s = x < 0 ? -1 : 1; x = Math.abs(x); const t = 1 / (1 + 0.3275911 * x); const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return s * y; }
  const _stdCdf = (z) => 0.5 * (1 + _erf1(z / Math.SQRT2));
  /* Acklam's rational inverse of the standard normal CDF (~1e-9 relative) */
  function _stdInv(p) { const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
    const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
    const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
    const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
    const pl = 0.02425; let q, r;
    if (p < pl) { q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    if (p > 1 - pl) { q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    q = p - 0.5; r = q * q;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1); }
  function _betacf(a, b, x) { const MAXIT = 300, EPS = 3e-12, FPMIN = 1e-300; let qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - qab * x / qap;
    if (Math.abs(d) < FPMIN) d = FPMIN; d = 1 / d; let h = d;
    for (let m = 1; m <= MAXIT; m++) { const m2 = 2 * m; let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
      d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN; c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN; d = 1 / d; h *= d * c;
      aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2)); d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN; c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN; d = 1 / d; const del = d * c; h *= del;
      if (Math.abs(del - 1) < EPS) break; } return h; }
  function _betaPdf(x, a, b) { if (x < 0 || x > 1) return 0; return Math.exp(_lg(a + b) - _lg(a) - _lg(b) + (a - 1) * Math.log(x || 1e-300) + (b - 1) * Math.log((1 - x) || 1e-300)); }
  function _betaCdf(x, a, b) { if (x <= 0) return 0; if (x >= 1) return 1; const bt = Math.exp(_lg(a + b) - _lg(a) - _lg(b) + a * Math.log(x) + b * Math.log(1 - x)); return x < (a + 1) / (a + b + 2) ? bt * _betacf(a, b, x) / a : 1 - bt * _betacf(b, a, 1 - x) / b; }
  function _betaInv(p, a, b, A = 0, B = 1) { let lo = 0, hi = 1; for (let i = 0; i < 100; i++) { const m = (lo + hi) / 2; if (_betaCdf(m, a, b) < p) lo = m; else hi = m; } return A + (B - A) * (lo + hi) / 2; }
  function _gamPdf(x, a, b) { if (x < 0 || a <= 0 || b <= 0) return err("#NUM!"); return Math.exp((a - 1) * Math.log(x || 1e-300) - x / b - a * Math.log(b) - _lg(a)); }
  function _gamCdf(x, a, b) { if (x <= 0) return 0; const ax = a * Math.log(x / b) - x / b - _lg(a); return x < a + 1 ? Math.exp(ax) * _gser(a, x / b) : 1 - Math.exp(ax) * _gcf(a, x / b); }
  function _gser(a, x) { let ap = a, sum = 1 / a, del = sum; for (let n = 0; n < 500; n++) { ap++; del *= x / ap; sum += del; if (Math.abs(del) < Math.abs(sum) * 3e-12) break; } return sum;   /* caller supplies exp(-x + a ln x - lnΓ(a)) */ }
  function _gcf(a, x) { const FPMIN = 1e-300; let b = x + 1 - a, c = 1 / FPMIN, d = 1 / b, h = d; for (let i = 1; i < 500; i++) { const an = -i * (i - a); b += 2; d = an * d + b; if (Math.abs(d) < FPMIN) d = FPMIN; c = b + an / c; if (Math.abs(c) < FPMIN) c = FPMIN; d = 1 / d; const del = d * c; h *= del; if (Math.abs(del - 1) < 3e-12) break; } return h; }
  function _gamQ(p, a, b) { let lo = 1e-9, hi = Math.max(50, a * b * 60); for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2; if (_gamCdf(m, a, b) < p) lo = m; else hi = m; } return (lo + hi) / 2; }
  function _studentQ(t, df) { const x = df / (df + t * t); return _betaCdf(x, df / 2, 0.5) / 2;   /* I_x is the TWO-tailed area */ }
  function _studentP(p, df) { let lo = 0, hi = 50; for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2; if (_studentQ(m, df) > 1 - p) lo = m; else hi = m; } return (lo + hi) / 2; }
  function _fTail(x, d1, d2) { if (x <= 0) return 1; return _betaCdf(d2 / (d2 + d1 * x), d2 / 2, d1 / 2); }
  function _fCdf(x, d1, d2) { return 1 - _fTail(x, d1, d2); }
  function _fTailQ(p, d1, d2) { let lo = 0, hi = 1000; for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2; if (_fTail(m, d1, d2) > p) lo = m; else hi = m; } return (lo + hi) / 2; }
  function _det(m) { const A = m.map((r) => r.map((v) => toNum(v))), n = A.length; let d = 1; for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r; if (A[p][i] === 0) return 0; if (p !== i) { [A[i], A[p]] = [A[p], A[i]]; d = -d; } d *= A[i][i]; const piv = A[i][i]; for (let r = i + 1; r < n; r++) { const f = A[r][i] / piv; for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]; } } return d; }
  function _prank(rng, k, inc) { const X = numList(flatten([rng]), false).slice().sort((a, b) => a - b); const K = toNum(k); if (isErr(K)) return err("#VALUE!"); const n = X.length; if (!n) return err("#N/A");
    /* k is a value from the range (Excel) - not a probability; rank = position/(n-1 or n+1) */
    if (K < X[0] || K > X[n - 1]) return err("#N/A");
    let i = 0; while (i < n && X[i] < K) i++;
    if (i >= n) return inc ? 1 : n / (n + 1);                       /* K equals the maximum */
    if (X[i] === K) {                                               /* ties: the MS example needs this */
      let eq = 0; while (eq + i < n && X[i + eq] === K) eq++;
      const idx = eq > 1 ? i + (eq - 1) / eq : i;
      return inc ? idx / (n - 1) : idx / (n + 1);
    }
    const idx = i - 1 + (K - X[i - 1]) / (X[i] - X[i - 1]); return inc ? idx / (n - 1) : idx / (n + 1); }

  const numList = (vals, nonEmpty) => { const out = []; for (const raw of vals) { const v = isErr(raw) ? raw : raw; if (isErr(v)) return v; if (v === null || v === undefined || v === "") { if (nonEmpty) out.push(0); continue; } if (typeof v === "number") { out.push(v); continue; } if (typeof v === "boolean") continue; const n = Number(String(v).replace(/[,\s]/g, "")); if (!isNaN(n) && String(v).trim() !== "") out.push(n); else if (nonEmpty) out.push(0); } return out; };

  function criteriaMatch(v, crit) {
    if (isErr(v)) return false;
    if (typeof crit === "number") return toNum(v) === crit;
    let s = String(crit).trim();
    let m = /^(<=|>=|<>|=|<|>)(.*)$/.exec(s);
    let op = "=", target = s;
    if (m) { op = m[1]; target = m[2].trim(); }
    if (/^".*"$/.test(target)) target = target.slice(1, -1);
    if (target.includes("*") || target.includes("?")) {
      const rx = new RegExp("^" + target.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$", "i");
      const ok = rx.test(toStr(v));
      return op === "<>" ? !ok : op === "=" ? ok : ok;
    }
    const tn = Number(target);
    const isNum = target !== "" && !isNaN(tn);
    if (isNum) {
      const a = toNum(v); if (isErr(a)) return false;
      switch (op) { case "=": return a === tn; case "<>": return a !== tn; case "<": return a < tn; case ">": return a > tn; case "<=": return a <= tn; case ">=": return a >= tn; }
    }
    const A = toStr(v).toLowerCase(), B = String(target).toLowerCase();
    switch (op) { case "=": return A === B; case "<>": return A !== B; case "<": return A < B; case ">": return A > B; case "<=": return A <= B; case ">=": return A >= B; }
    return false;
  }

  /* ------------------------------------------------------------- Excel date */
  const EPOCH_1900 = Date.UTC(1899, 11, 30);
  const ser2date = (s) => new Date(EPOCH_1900 + Math.floor(s) * 86400000);
  const date2ser = (d) => Math.round((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - EPOCH_1900) / 86400000);
  const pad2 = (n) => String(n).padStart(2, "0");
  const isoOf = (s) => { const d = ser2date(s); return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`; };
  const dowOf = (s) => (ser2date(s).getUTCDay() + 6) % 7; // 0=Mon..6=Sun
  const isoWeek = (s) => {
    const d = ser2date(s), t = new Date(d); const day = (t.getUTCDay() + 6) % 7;
    t.setUTCDate(t.getUTCDate() - day + 3);
    const firstThu = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
    return 1 + Math.round(((t - firstThu) / 86400000 - 3 + ((firstThu.getUTCDay() + 6) % 7)) / 7);
  };

  /* ------------------------------------------------------------ functions */
  const F = {};
  const sumOf = (vals) => { let t = 0; for (const v of vals) { if (isErr(v)) return v; if (typeof v === "number") t += v; else if (typeof v === "boolean") t += v ? 1 : 0; else if (v !== null && v !== undefined && v !== "") { const n = toNum(v, true); if (isErr(n)) return err("#VALUE!"); t += n; } } return t; };
  const collect = (args, ctx) => { const out = []; for (const a of args) out.push(...(a && a.__xlarray ? flatten([a]) : (Array.isArray(a) ? a : [a]))); return out; };

  F.SUM = (...a) => sumOf(collect(a));
  F.AVERAGE = (...a) => { const v = numList(collect(a), false); if (isErr(v)) return v; if (!v.length) return err("#DIV/0!"); return v.reduce((x, y) => x + y, 0) / v.length; };
  F.MAX = (...a) => { const v = numList(collect(a), false); if (isErr(v)) return v; return v.length ? Math.max(...v) : 0; };
  F.MIN = (...a) => { const v = numList(collect(a), false); if (isErr(v)) return v; return v.length ? Math.min(...v) : 0; };
  F.COUNT = (...a) => numList(collect(a), false).length;
  F.COUNTA = (...a) => collect(a).filter((v) => !(v === null || v === undefined || v === "")).length;
  F.COUNTBLANK = (...a) => collect(a).filter((v) => v === null || v === undefined || v === "").length;
  F.PRODUCT = (...a) => { const v = numList(collect(a), false); if (isErr(v)) return v; return v.reduce((x, y) => x * y, 1); };
  F.SUMSQ = (...a) => { const v = numList(collect(a), false); if (isErr(v)) return v; return v.reduce((x, y) => x + y * y, 0); };
  F.GEOMEAN = (...a) => { const v = numList(collect(a), false); if (isErr(v)) return v; if (!v.length || v.some((x) => x <= 0)) return err("#NUM!"); return Math.exp(v.reduce((s, x) => s + Math.log(x), 0) / v.length); };
  F.HARMEAN = (...a) => { const v = numList(collect(a), false); if (isErr(v)) return v; if (!v.length || v.some((x) => x <= 0)) return err("#NUM!"); return v.length / v.reduce((s, x) => s + 1 / x, 0); };
  F.TRIMMEAN = (rng, pct) => { let v = numList(collect([rng]), false); if (isErr(v)) return v; const k = Math.floor((toNum(pct) || 0) * v.length); v = v.slice().sort((a, b) => a - b).slice(k, v.length - k); if (!v.length) return err("#NUM!"); return v.reduce((a, b) => a + b, 0) / v.length; };

  const ifsWith = (ctx) => (pairs, op) => {
    // pairs: [range1, crit1, range2, crit2 ...] (+ optional sumRange)
    const n = pairs.length; const ranges = []; const crits = [];
    for (let i = 0; i < n; i += 2) { ranges.push(flatten([pairs[i]])); crits.push(pairs[i + 1]); }
    const len = ranges[0] ? ranges[0].length : 0;
    let total = 0, cnt = 0; const found = [];
    for (let r = 0; r < len; r++) {
      let ok = true;
      for (let i = 0; i < ranges.length; i++) { if (!criteriaMatch(ranges[i][r], crits[i])) { ok = false; break; } }
      if (ok) { cnt++; found.push(r); }
    }
    return { cnt, found, ranges };
  };
  F.COUNTIFS = (...pairs) => { const { cnt } = ifsWith()(pairs); return cnt; };
  const ifSpill = (fn) => (rng, crit, x) => (crit && crit.__xlarray) ? colVector(flatten([crit]).map((c) => fn(rng, c, x))) : fn(rng, crit, x);
  F.COUNTIF = ifSpill((rng, crit) => flatten([rng]).filter((v) => criteriaMatch(v, crit)).length);
  F.SUMIF = ifSpill((rng, crit, sumRng) => { const src = flatten([rng]); const tgt = sumRng ? flatten([sumRng]) : src; let t = 0; for (let i = 0; i < src.length; i++) if (criteriaMatch(src[i], crit)) { const n = toNum(tgt[i]); if (isErr(n)) return n; t += (tgt[i] === null || typeof tgt[i] === "number") ? (tgt[i] || 0) : (isNaN(n) ? 0 : n); } return t; });
  F.SUMIFS = (...a) => { const sumRng = a[0]; const { found } = ifsWith()(a.slice(1)); const tgt = flatten([sumRng]); let t = 0; for (const i of found) t += (typeof tgt[i] === "number" ? tgt[i] : 0); return t; };
  F.AVERAGEIFS = (...a) => { const sumRng = a[0]; const { found } = ifsWith()(a.slice(1)); if (!found.length) return err("#DIV/0!"); const tgt = flatten([sumRng]); const v = found.map((i) => tgt[i]).filter((x) => typeof x === "number"); return v.reduce((s, x) => s + x, 0) / v.length; };
  const minmaxIfs = (which) => (...a) => { const tgt = flatten([a[0]]); const { found } = ifsWith()(a.slice(1)); if (!found.length) return 0; const v = found.map((i) => tgt[i]).filter((x) => typeof x === "number"); return v.length ? (which === "max" ? Math.max(...v) : Math.min(...v)) : 0; };
  F.MAXIFS = minmaxIfs("max"); F.MINIFS = minmaxIfs("min");
  F.AVERAGEIF = (rng, crit, avgRng) => { const src = flatten([rng]); const tgt = avgRng ? flatten([avgRng]) : src; const v = []; for (let i = 0; i < src.length; i++) if (criteriaMatch(src[i], crit) && typeof tgt[i] === "number") v.push(tgt[i]); if (!v.length) return err("#DIV/0!"); return v.reduce((a, b) => a + b, 0) / v.length; };
  F.SUMPRODUCT = (...a) => { const cols = a.map((x) => flatten([x])); const n = cols[0] ? cols[0].length : 0; let t = 0;
    for (let i = 0; i < n; i++) { let p = 1; for (const c of cols) { const v = c[i];
      let x; if (typeof v === "boolean") x = v ? 1 : 0; else if (typeof v === "number") x = v; else if (v === null || v === undefined || v === "") x = 0; else x = toNum(v);
      if (isErr(x)) return x; p *= x; } t += p; } return t; };
  F.RANDARRAY = (rows = 1, cols = 1) => arr(Array.from({ length: rows }, () => Array.from({ length: cols }, () => Math.random())), rows, cols);

  /* statistics */
  const variance = (v, population) => { if (v.length < (population ? 1 : 2)) return err("#DIV/0!"); const m = v.reduce((a, b) => a + b, 0) / v.length; const s = v.reduce((a, b) => a + (b - m) ** 2, 0); return s / (population ? v.length : v.length - 1); };
  F["VAR.S"] = (...a) => { const v = numList(collect(a), false); if (isErr(v)) return v; return variance(v, false); };
  F.VAR = F["VAR.S"];
  F.VARP = F["VAR.P"] = (...a) => { const v = numList(collect(a), false); if (isErr(v)) return v; return variance(v, true); };
  F["STDEV.S"] = (...a) => { const v = numList(collect(a), false); if (isErr(v)) return v; const x = variance(v, false); return isErr(x) ? x : Math.sqrt(x); };
  F.STDEV = F["STDEV.S"]; F.STDEVA = F["STDEV.S"];
  F.STDEVP = F["STDEV.P"] = (...a) => { const v = numList(collect(a), false); if (isErr(v)) return v; const x = variance(v, true); return isErr(x) ? x : Math.sqrt(x); };
  F.MEDIAN = (...a) => { const v = numList(collect(a), false).sort((x, y) => x - y); if (!v.length) return err("#NUM!"); const h = v.length >> 1; return v.length % 2 ? v[h] : (v[h - 1] + v[h]) / 2; };
  F["MODE.SNGL"] = (...a) => { const v = numList(collect(a), false); const c = new Map(); v.forEach((x) => c.set(x, (c.get(x) || 0) + 1)); let best = 0, n = 0; for (const [k, q] of c) if (q > n) { n = q; best = k; } return n > 1 ? best : err("#N/A"); };
  const percentile = (aArr, k, mode) => {
    const v = numList(flatten([aArr]), false).slice().sort((x, y) => x - y);
    if (v.length < 2 || isErr(k)) return err("#NUM!");
    if (k < 0 || k > 1) return err("#NUM!");
    const rank = mode === "INC" ? 1 + k * (v.length - 1) : k * (v.length + 1);
    if (rank < 1 || rank > v.length) return err("#NUM!");
    const lo = Math.floor(rank), hi = Math.ceil(rank);
    if (lo === hi) return v[lo - 1];
    return v[lo - 1] + (rank - lo) * (v[hi - 1] - v[lo - 1]);
  };
  F["PERCENTILE.INC"] = (r, k) => percentile(r, toNum(k), "INC");
  F["PERCENTILE.EXC"] = (r, k) => percentile(r, toNum(k), "EXC");
  F["QUARTILE.INC"] = (r, q) => percentile(r, [0, 0.25, 0.5, 0.75, 1][toNum(q)], "INC");
  F["QUARTILE.EXC"] = (r, q) => percentile(r, [0.25, 0.5, 0.75][(toNum(q) | 0) - 1], "EXC");
  const rankOf = (x, rng, order, avg) => { const v = numList(flatten([rng]), false); if (!v.length) return err("#N/A"); const asc = order !== 0; const s = v.slice().sort((a, b) => (asc ? a - b : b - a)); const eq = s.filter((y) => y === x).length; if (!eq) return err("#N/A"); const first = s.indexOf(x) + 1; if (!avg) return first; return first + (eq - 1) / 2; };
  F.RANK = (x, r, o) => rankOf(toNum(x), r, o, false);
  F["MODE"] = F["MODE.SNGL"];
  F["RANK.EQ"] = (x, r, o) => rankOf(toNum(x), r, o, false);
  F["RANK.AVG"] = (x, r, o) => rankOf(toNum(x), r, o, true);
  const nthVal = (vals, kk) => vals[kk - 1] === undefined ? err("#NUM!") : vals[kk - 1];
  const kSpill = (fn) => (r, k) => { if (k && k.__xlarray) { const ks = flatten([k]).map((x) => Math.trunc(toNum(x))); if (ks.length === 1) return fn(r, ks[0]); return colVector(ks.map((kk) => fn(r, kk))); } return fn(r, Math.trunc(toNum(k))); };
  F.LARGE = kSpill((r, kk) => nthVal(numList(flatten([r]), false).slice().sort((x, y) => y - x), kk));
  F.SMALL = kSpill((r, kk) => nthVal(numList(flatten([r]), false).slice().sort((x, y) => x - y), kk));
  F.FREQUENCY = (data, bins) => { const d = numList(flatten([data]), false), b = numList(flatten([bins]), false); const out = b.map((mx, i) => d.filter((x) => i === 0 ? x <= mx : (x > b[i - 1] && x <= mx)).length); out.push(d.filter((x) => x > b[b.length - 1]).length); return arr([out], 1, out.length); };
  ["FORECAST.ETS", "FORECAST.ETS.CONFINT", "FORECAST.ETS.SEASONALITY", "FORECAST.ETS.STAT", "BESSELI",
   "BESSELJ", "BESSELK", "BESSELY", "DURATIONS", "ERFC.PRECISE", "FISHERINV"].forEach((n) => {
    F[n] = () => ({ __xlerr: "#UNSUPPORTED", reason: "advanced-stat" }); });
  /* ERF/ERFC/FISHER are exact-enough for teaching and are wired below with the same helpers. */
  F.SLOPE = (y, x) => { const Y = numList(flatten([y]), false), X = numList(flatten([x]), false); if (X.length < 2 || X.length !== Y.length) return err("#N/A"); const mx = X.reduce((a, b) => a + b, 0) / X.length, my = Y.reduce((a, b) => a + b, 0) / Y.length; let num = 0, den = 0; for (let i = 0; i < X.length; i++) { num += (X[i] - mx) * (Y[i] - my); den += (X[i] - mx) ** 2; } return den ? num / den : err("#DIV/0!"); };
  F.FORECAST = (x, y, k) => { const Y = numList(flatten([y]), false), X = numList(flatten([k]), false); const s = F.SLOPE(Y, X); if (isErr(s)) return s; const mx = X.reduce((a, b) => a + b, 0) / X.length, my = Y.reduce((a, b) => a + b, 0) / Y.length; return my + s * (toNum(x) - mx); };
  /* replaced by the real implementations in batch 3 below */
  F["PERMUT"] = (n, k) => { let t = 1; for (let i = 0; i < k; i++) t *= (n - i); return t; };
  F.COMBIN = (n, k) => { let t = 1; for (let i = 1; i <= k; i++) t = t * (n - i + 1) / i; return Math.round(t); };
  F.FACT = MAP1((n) => { let t = 1; for (let i = 2; i <= n; i++) t *= i; return t; });
  F["MULTINOMIAL"] = (...a) => { const v = numList(collect(a), false); const tot = v.reduce((x, y) => x + y, 0); return F.FACT(tot) / v.reduce((s, x) => s * F.FACT(x), 1); };

  /* math & trig */
  F.ABS = MAP1((x) => Math.abs(toNum(x)));
  F.ROUND = (x, n = 0) => { const v = toNum(x); return isErr(v) ? v : xlRound(v, Math.trunc(toNum(n))); };
  F.ROUNDUP = MAP1((x, n = 0) => { const f = 10 ** Math.trunc(toNum(n)); return Math.sign(toNum(x)) * Math.ceil(Math.abs(toNum(x)) * f - 1e-9) / f; });
  F.ROUNDDOWN = MAP1((x, n = 0) => { const f = 10 ** Math.trunc(toNum(n)); return Math.sign(toNum(x)) * Math.floor(Math.abs(toNum(x)) * f + 1e-9) / f; });
  F.TRUNC = MAP1((x, n = 0) => { const f = 10 ** Math.trunc(toNum(n)); return Math.trunc(toNum(x) * f + (toNum(x) < 0 ? 1e-9 : -1e-9)) / f; });
  F.INT = MAP1((x) => Math.floor(toNum(x)));
  F.CEILING = MAP1((x, s = 1, sig = 1) => { const n = toNum(x), sgn = toNum(s) || 1; if (sgn === 0) return 0; if (n > 0 && sgn < 0) return err("#NUM!"); return Math.ceil(n / sgn - 1e-12) * sgn; });
  F["CEILING.MATH"] = MAP1((x, s = 1) => { const n = toNum(x), sg = toNum(s) || 1; return (n >= 0 ? Math.ceil(n / sg) : Math.floor(n / sg)) * sg; });
  F.FLOOR = MAP1((x, s = 1, sig) => { const n = toNum(x), sg = toNum(s) || 1; if (sg === 0) return 0; if (n > 0 && sg < 0) return err("#NUM!"); return Math.floor(n / sg + 1e-12) * sg; });
  F["FLOOR.MATH"] = MAP1((x, s = 1) => { const n = toNum(x), sg = toNum(s) || 1; return (n >= 0 ? Math.floor(n / sg) : Math.ceil(n / sg)) * sg; });
  F.MROUND = MAP1((x, m) => { const n = toNum(x), mult = toNum(m); if (n === 0 || mult === 0) return 0; if (Math.sign(n) !== Math.sign(mult)) return err("#NUM!"); return xlRound(n / mult, 0) * mult; });
  F.MOD = (a, b) => { const x = toNum(a), y = toNum(b); if (y === 0) return err("#DIV/0!"); return x - y * Math.floor(x / y); };
  F.POWER = (a, b) => Math.pow(toNum(a), toNum(b));
  F.SQRT = MAP1((x) => (toNum(x) < 0 ? err("#NUM!") : Math.sqrt(toNum(x))));
  F["PI"] = () => Math.PI;
  F.EXP = MAP1((x) => Math.exp(toNum(x)));
  F.LN = MAP1((x) => (toNum(x) <= 0 ? err("#NUM!") : Math.log(toNum(x))));
  F.LOG = (x, b = 10) => (toNum(x) <= 0 ? err("#NUM!") : Math.log(toNum(x)) / Math.log(toNum(b)));
  F.LOG10 = MAP1((x) => (toNum(x) <= 0 ? err("#NUM!") : Math.log10(toNum(x))));
  F.SIGN = MAP1((x) => Math.sign(toNum(x)));
  F.EVEN = MAP1((x) => { const n = toNum(x); const r = Math.ceil(Math.abs(n) / 2) * 2; return n < 0 ? -r : r; });
  F.ODD = MAP1((x) => { const n = Math.trunc(toNum(x)); const r = n >= 0 ? (n % 2 ? n : n + 1) : (n % -2 ? n : n - 1); return n >= 0 ? (Math.ceil(Math.abs(n)) % 2 ? Math.ceil(Math.abs(n)) : Math.ceil(Math.abs(n)) + 1) : -r; });
  F.GCD = (...a) => { let v = numList(collect(a), false).map((x) => Math.abs(Math.trunc(x))); const g = (x, y) => (y ? g(y, x % y) : x); return v.reduce(g, 0); };
  F.LCM = (...a) => { let v = numList(collect(a), false).map((x) => Math.abs(Math.trunc(x))); const g = (x, y) => (y ? g(y, x % y) : x); return v.reduce((p, q) => (p * q) / (g(p, q) || 1), 1); };
  F["SQRTPI"] = (x) => Math.sqrt(toNum(x) * Math.PI);
  F["SERIESSUM"] = () => UNSUP();
  const trig = (fn, toRad) => (x) => { const v = toNum(x); if (isErr(v)) return v; return fn(toRad ? v * Math.PI / 180 : v); };
  F.SIN = trig(Math.sin, 1); F.COS = trig(Math.cos, 1); F.TAN = trig(Math.tan, 1);
  F.ASIN = (x) => Math.asin(toNum(x)) * 180 / Math.PI; F.ACOS = (x) => Math.acos(toNum(x)) * 180 / Math.PI;
  F.ATAN = (x) => Math.atan(toNum(x)) * 180 / Math.PI;
  F.ATAN2 = (x, y) => Math.atan2(toNum(y), toNum(x)) * 180 / Math.PI;
  F.RADIANS = (x) => toNum(x) * Math.PI / 180; F.DEGREES = (x) => toNum(x) * 180 / Math.PI;
  F.SINH = (x) => Math.sinh(toNum(x)); F.COSH = (x) => Math.cosh(toNum(x)); F.TANH = (x) => Math.tanh(toNum(x));
  F.MMULT = (a, b) => { const A = a.__xlarray ? a.data : [[toNum(a)]], B = b.__xlarray ? b.data : [[toNum(b)]]; const out = A.map((row) => B[0].map((_, j) => row.reduce((s, v, k) => s + toNum(v) * toNum(B[k][j]), 0))); return arr(out, out.length, out[0].length); };
  F.SUMXMY2 = (a, b) => { const x = numList(flatten([a]), false), y = numList(flatten([b]), false); return x.reduce((s, v, i) => s + (v - y[i]) ** 2, 0); };
  F.SUMX2MY2 = (a, b) => { const x = numList(flatten([a]), false), y = numList(flatten([b]), false); return x.reduce((s, v, i) => s + v * v - y[i] * y[i], 0); };
  F.SUMX2PY2 = (a, b) => { const x = numList(flatten([a]), false), y = numList(flatten([b]), false); return x.reduce((s, v, i) => s + v * v + y[i] * y[i], 0); };
  const ROM = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
  F.ROMAN = (x) => { let n = Math.trunc(toNum(x)), s = ""; for (const [v, r] of ROM) while (n >= v) { s += r; n -= v; } return s; };
  F.ARABIC = (s) => { const t = toStr(s).toUpperCase(); const map = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 }; let n = 0; for (let i = 0; i < t.length; i++) { const a = map[t[i]] || 0, b = map[t[i + 1]] || 0; n += a < b ? -a : a; } return n; };
  F.AGGREGATE = (...args) => { const fn = args[0]; let opt = 0, a = args.slice(1);
    if (args.length > 1 && typeof args[1] === "number") { opt = args[1]; a = args.slice(2); }
    if (fn === undefined || fn === null) return err("#VALUE!");
    let v = []; for (const x of a) v.push(...(x && x.__xlarray ? flatten([x]) : (Array.isArray(x) ? x : [x]))); v = v.filter((x) => x !== null && x !== undefined && x !== "");
    if (toNum(opt) & 6) v = v.filter((x) => !isErr(x));
    const keep = Math.trunc(toNum(opt));
    const isText = (x) => typeof x === "string";
    const nums = [];
    for (const x of v) {
      if (typeof x === "boolean") { nums.push(x ? 1 : 0); continue; }
      if (typeof x === "number") { nums.push(x); continue; }
      if (x === null || x === undefined || x === "") continue;
      if (isErr(x)) { if (!(keep & 6)) return x; continue; }
      if (isText(x)) { if (keep & 8) continue; const n = toNum(x); if (isErr(n)) continue; nums.push(n); }
    }
    switch (Math.trunc(toNum(fn))) {      /* AGGREGATE function numbers (Excel order) */
      case 1: return F.AVERAGE(...nums); case 2: return F.COUNT(...nums); case 3: return F.COUNTA(...v);
      case 4: return F.MAX(...nums); case 5: return F.MIN(...nums); case 6: return F.PRODUCT(...nums);
      case 7: return F["STDEV.S"](...nums); case 8: return F["VAR.S"](...nums); case 9: return F.SUM(...nums);
      case 10: return F.AVERAGE(...nums); case 11: return F.GEOMEAN(...nums); case 12: return F.MEDIAN(...nums);
      case 13: return F.SMALL(...nums, 1); case 14: return F.LARGE(...nums, nums.length);
      default: return UNSUP(); }
  };
  F.SUBTOTAL = (...args) => { const fn = args[0]; const a = args.slice(1); const flat = [];
    for (const x of a) for (const v of (x && x.__xlarray ? flatten([x]) : [x])) if (!(typeof v === "string" && toNum(v) && isErr(toNum(v)))) flat.push(v);
    const nums = flat.filter((v) => typeof v === "number");
    switch (Math.trunc(toNum(fn))) { case 1: return F.AVERAGE(...nums); case 2: return F.COUNT(...nums); case 3: return F.MAX(...nums); case 4: return F.MIN(...nums); case 5: return nums.length; case 9: return sumOf(nums); case 12: return F.MEDIAN(...nums); default: return UNSUP(); } };

  /* logical & info */
  const SCALAR = (v) => (v && v.__xlarray ? (v.data[0] ? (v.data[0][0] === undefined ? null : v.data[0][0]) : null) : v);
  F.IF = (t, a, b) => { const c = toBool(SCALAR(t)); if (isErr(c)) return c; const th = SCALAR(a), fa = SCALAR(b);
    return c ? (a === undefined ? true : th) : (b === undefined ? false : fa); };
  F.IFS = (...a) => { for (let i = 0; i < a.length; i += 2) { const c = toBool(a[i]); if (isErr(c)) return c; if (c) return a[i + 1]; } return err("#N/A"); };
  F.SWITCH = (v, ...a) => { const n = toNum(v); const isNum = !isErr(n) && typeof v === "number";
    for (let i = 0; i + 1 < a.length; i += 2) { const ok = isNum ? a[i] === n : cmp(v, a[i]) === 0; if (ok) return a[i + 1]; }
    return a.length % 2 ? a[a.length - 1] : err("#N/A"); };
  F.ISEVEN = MAP1((x) => { const n = Math.trunc(toNum(x)); return isErr(n) ? n : n % 2 === 0; });
  F.ISODD = MAP1((x) => { const n = Math.trunc(toNum(x)); return isErr(n) ? n : Math.abs(n % 2) === 1; });
  F.FACTDOUBLE = (x) => { const n = Math.trunc(toNum(x)); if (isErr(n) || n < 0) return err("#NUM!"); let r = 1; for (let k = n; k > 1; k -= 2) r *= k; return r; };
  F.AND = (...a) => { const v = collect(a); if (!v.length) return false; for (const x of v) { const b = toBool(x); if (isErr(b)) return b; if (!b) return false; } return true; };
  F.OR = (...a) => { const v = collect(a); for (const x of v) { const b = toBool(x); if (isErr(b)) return b; if (b) return true; } return false; };
  F.XOR = (...a) => { let t = 0; for (const x of collect(a)) { const b = toBool(x); if (isErr(b)) return b; if (b) t++; } return t % 2 === 1; };
  F.NOT = (x) => { const b = toBool(x); return isErr(b) ? b : !b; };
  F.IFERROR = (v, alt) => (isErr(v) ? alt : v);
  F.IFNA = (v, alt) => ((isErr(v) && v.__xlerr === "#N/A") ? alt : v);
  F["ERROR.TYPE"] = (v) => ({ "#NULL!": 1, "#DIV/0!": 2, "#VALUE!": 3, "#REF!": 4, "#NAME?": 5, "#NUM!": 6, "#N/A": 7 }[isErr(v) ? v.__xlerr : ""] ?? err("#N/A"));
  F.ISERR = MAP1((v) => isErr(v) && v.__xlerr !== "#N/A");
  F.ISERROR = MAP1((v) => isErr(v));
  F.ISNA = (v) => isErr(v) && v.__xlerr === "#N/A";
  F.ISBLANK = MAP1((v) => v === null || v === undefined || v === "");
  F.ISTEXT = MAP1((v) => typeof v === "string");
  F.ISNUMBER = MAP1((v) => typeof v === "number");
  F.ISNONTEXT = MAP1((v) => typeof v !== "string");
  F.ISLOGICAL = MAP1((v) => typeof v === "boolean");
  F.ISREF = MAP1(() => err("#UNSUPPORTED"));
  F.ISFORMULA = () => err("#UNSUPPORTED");
  F.N = (v) => (typeof v === "number" ? v : (typeof v === "boolean" ? (v ? 1 : 0) : 0));
  F.T = (v) => (typeof v === "string" ? v : "");
  F.TRUE = () => true; F.FALSE = () => false;
  F.NA = () => err("#N/A");
  F["SHEET"] = () => 1; F["CELL"] = () => err("#UNSUPPORTED");
  F.COLUMNS = (r) => (r && r.__xlarray ? r.cc : 1);
  F.ROWS = (r) => (r && r.__xlarray ? r.rr : 1);
  /* RAND / RANDBETWEEN are volatile: the simulator returns a fresh value but keeps the cell
   addressable, which is what the "generate your own data" exercises rely on. */
  F.RAND = () => Math.random();
  F.RANDBETWEEN = (lo, hi) => { const a = toNum(lo), b2 = toNum(hi); if (isErr(a) || isErr(b2)) return err("#VALUE!");
    if (a > b2) return err("#NUM!"); return Math.floor(a + Math.random() * (Math.floor(b2) - Math.ceil(a) + 1)); };
  /* ROW / COLUMN: the engine evaluates refs to values, so these accept a reference *string*
     ("A5" or "B2:B9") as well as an array, mirroring the spreadsheet behaviour for a range. */
  const refRowCol = (v, which) => {
    if (typeof v === "string") { const m = /^\$?([A-Za-z]{1,3})\$?(\d{1,7})/.exec(v.trim()); if (!m) return err("#VALUE!");
      return which === "r" ? parseInt(m[2], 10) : colIdx(m[1]) + 1; }
    if (v && v.__xlarray) return which === "r" ? 1 : 1;      // an evaluated range has no anchor here
    return err("#VALUE!");
  };
  F.ROW = (v) => refRowCol(v, "r");
  F.COLUMN = (v) => refRowCol(v, "c");

  /* text */
  const textArgs = (v) => { const x = isErr(v) ? v : (v === null || v === undefined ? "" : toStr(v)); return x; };
  F.LEFT = (s, n = 1) => toStr(textArgs(s)).slice(0, Math.max(0, toNum(n) || 0));
  F.RIGHT = (s, n = 1) => { const t = toStr(textArgs(s)); n = Math.max(0, toNum(n) || 0); return n ? t.slice(-n) : ""; };
  F.MID = (s, st, n) => { const t = toStr(textArgs(s)); st = toNum(st); n = toNum(n); if (st < 1 || n < 0) return err("#VALUE!"); return t.substr(st - 1, n); };
  F.LEN = MAP1((s) => toStr(textArgs(s)).length);
  F.LOWER = MAP1((s) => toStr(textArgs(s)).toLowerCase());
  F.UPPER = MAP1((s) => toStr(textArgs(s)).toUpperCase());
  F.PROPER = MAP1((s) => toStr(textArgs(s)).replace(/\S+/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase()));
  F.TRIM = MAP1((s) => toStr(textArgs(s)).replace(/\s+/g, " ").trim());
  F.CLEAN = MAP1((s) => toStr(textArgs(s)).replace(/[\x00-\x1F\x7F]/g, ""));
  F.REPT = (s, n) => toStr(textArgs(s)).repeat(Math.max(0, toNum(n) || 0));
  F.CONCAT = F.CONCATENATE = (...a) => { let s = ""; for (const v of collect(a)) { if (isErr(v)) return v; s += toStr(v); } return s; };
  F.TEXTJOIN = (delim, ignore, ...a) => { const parts = []; for (const v of collect(a)) { if (isErr(v)) return v; const s = toStr(v); if (ignore && (s === "" || v === null)) continue; parts.push(s); } return parts.join(toStr(delim)); };
  F.TEXTSPLIT = (s, cd, rd) => { const rows = toStr(s).split(toStr(rd) === "" ? "\n" : String(rd)).map((r) => r.split(String(cd))); return arr(rows, rows.length, Math.max(...rows.map((r) => r.length))); };
  const nthIndexOf = (t, dd, inst) => { if (!dd) return null; const n = inst === undefined || inst === null || inst === "" ? 1 : Math.trunc(toNum(inst));
    if (n === 0) return null; const occ = []; let k = t.indexOf(dd); while (k >= 0) { occ.push(k); k = t.indexOf(dd, k + dd.length); }
    if (!occ.length) return -1; return n < 0 ? occ[occ.length + n] ?? -1 : occ[n - 1] ?? -1; };
  F.TEXTBEFORE = (s, d, inst, ifMissing, matchMode, pad) => { const t = toStr(s), dd = toStr(d);
    const i = nthIndexOf(matchMode === 0 ? t : t, dd, inst); if (i === null || i < 0) return ifMissing !== undefined ? ifMissing : err("#N/A"); return t.slice(0, i); };
  F.TEXTAFTER = (s, d, inst, ifMissing, matchMode, pad) => { const t = toStr(s), dd = toStr(d);
    const i = nthIndexOf(t, dd, inst); if (i === null || i < 0) return ifMissing !== undefined ? ifMissing : err("#N/A"); return t.slice(i + dd.length); };
  F.FIND = (find, within, start = 1) => { const t = toStr(within), f = toStr(find); const i = t.indexOf(f, Math.max(0, toNum(start) - 1)); return i < 0 ? err("#VALUE!") : i + 1; };
  F.SEARCH = (find, within, start = 1) => { const off = Math.max(0, Math.trunc(toNum(start) || 1) - 1); const hay = toStr(within), pat = String(toStr(find));
    if (/[?*]/.test(pat)) { const rx = new RegExp(pat.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, "."), "i");
      const mm = rx.exec(hay.slice(off)); if (mm) return off + mm.index + 1; return err("#VALUE!"); }
    const t = hay.toLowerCase(); const f = pat.toLowerCase();
    const i0 = t.indexOf(f, off); return i0 < 0 ? err("#VALUE!") : i0 + 1; };
  F.SEARCHLEGACY = (find, within, start = 1) => { const t = toStr(within).toLowerCase(); let f = toStr(find).toLowerCase();
    if (/[*?]/.test(f)) { try { f = new RegExp(f.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")); } catch (e) { f = null; } }
    const i = f instanceof RegExp ? t.search(f) : t.indexOf(f, Math.max(0, toNum(start) - 1));
    return i < 0 ? err("#VALUE!") : i + 1; };
  F.REPLACE = (s, st, n, nw) => { const t = toStr(s); return t.slice(0, Math.max(0, toNum(st) - 1)) + toStr(nw) + t.slice(Math.max(0, toNum(st) - 1 + toNum(n))); };
  F.SUBSTITUTE = (s, oldT, newT, n) => { let t = toStr(s); const a = toStr(oldT), b = toStr(newT); if (a === "") return err("#VALUE!");
    if (n === undefined) return t.split(a).join(b);
    let k = toNum(n), idx = -1; for (let i = 0; i < k; i++) { idx = t.indexOf(a, idx + 1); if (idx < 0) return t; }
    return t.slice(0, idx) + b + t.slice(idx + a.length); };
  F.EXACT = (a, b) => toStr(a) === toStr(b);
  F.VALUE = MAP1((v) => { if (typeof v === "number") return v; const t = toStr(v).trim().replace(/,/g, "").replace(/^(SAR|﷼)/i, ""); const n = Number(t); return n === "" || isNaN(n) ? err("#VALUE!") : n; });
  F.NUMBERVALUE = (v, dec, grp) => { let str = String(toStr(v));
    if (dec && dec !== ".") { if (grp) str = str.split(String(grp)).join(""); str = str.replace(String(dec), "."); } else { str = str.replace(/[\s\u00a0,]/g, ""); }
    const num = Number(str); return isNaN(num) ? err("#VALUE!") : num; };
  F["TEXT"] = (v, fmt) => {
    let n = toNum(v);
    if (isErr(n)) n = v;
    if (typeof n === "number") {
      const m = /^0*\.?0*(?:%;?)?$|^[$#0,\. ]+%?$/.test(String(fmt)) ? String(fmt) : null;
      if (fmt === "0" || fmt === "General") return String(Math.round(n * 1e6) / 1e6);
      const dmm = /^0\.(0+)$/.exec(fmt); if (dmm) return n.toFixed(dmm[1].length);
      if (fmt === "0") return String(Math.round(n));
      const p2 = /^(0\.00%|0%|0\.0%)$/.exec(fmt); if (p2) return (n * 100).toFixed(p2[1] === "0%" ? 0 : p2[1] === "0.0%" ? 1 : 2) + "%";
      if (/[\$#,0]/.test(fmt) && typeof n === "number") {
        const dm = /\.(0+)/.exec(fmt); const dec = dm ? dm[1].length : (/\./.test(fmt) ? 2 : 0);
        const neg = n < 0, red = /\[Red\]/i.test(String(fmt));
        let ss = Math.abs(n).toFixed(/%/.test(fmt) ? dec : dec);
        if (/%/.test(fmt)) ss = (Math.abs(n) * 100).toFixed(dec) + "%";
        else { if (/,/.test(fmt)) { const [aa, bb] = ss.split("."); ss = aa.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (bb ? "." + bb : ""); }
          if (/\$/.test(fmt)) ss = "$" + ss; else if (/SAR|﷼/.test(fmt)) ss = ss + " SAR"; }
        if (/%/.test(fmt) && /\$/.test(fmt)) ss = "$" + ss;
        return (neg && red) ? "[" + ss + "]" : neg ? "-" + ss : ss; }
      const cur = /^(\$|#,##0|[$#]?0(?:,##0)?(?:\.00)?)( ?SAR| ?﷼)?$/.exec(fmt);
      if (cur) { const dec = /\.00/.test(fmt) ? 2 : 0; let s = n.toFixed(dec); if (/,#|,/.test(fmt)) { const [a, b] = s.split("."); s = a.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (b ? "." + b : ""); } return s + (/SAR|﷼/.test(fmt) ? " SAR" : ""); }
      const dateM = /^([dmyDMY\/\-.]{2,12})(\\[^\\]*\\| [ampAMPmM\.]{0,4})?$/.exec(fmt || "");
      if (dateM && n > 1 && n < 100000) {
        const isT = n < 1 && n > 0;
        const d = isT ? new Date(EPOCH_1900 + Math.round(n * 86400000)) : ser2date(n);
        const f = fmt; let out = f;
        const pad = (x) => String(x).padStart(2, "0");
        out = out.replace(/yyyy/gi, d.getUTCFullYear()).replace(/yy/gi, pad(d.getUTCFullYear() % 100))
          .replace(/mmmm/g, ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][d.getUTCMonth()])
          .replace(/mmm/g, ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()])
          .replace(/\bdd\b/g, pad(d.getUTCDate())).replace(/\bd\b/g, d.getUTCDate())
          .replace(/\bmm\b/g, pad(d.getUTCMonth() + 1)).replace(/\bm\b/g, d.getUTCMonth() + 1)
          .replace(/\bhh\b/g, pad(d.getUTCHours())).replace(/\bhh:mi\b/g, pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes()))
          .replace(/\bmi\b/g, pad(d.getUTCMinutes())).replace(/\bss\b/g, pad(d.getUTCSeconds()));
        return out;
      }
      if (/^[$]?#,##0\.00/.test(fmt)) return n.toFixed(2);
    }
    return toStr(v);
  };
  F.DOLLAR = (v, dec = 2) => "$" + Number(toNum(v)).toFixed(Math.max(0, toNum(dec)));
  F.FIXED = (v, dec = 2, noComma) => { const s = Number(toNum(v)).toFixed(Math.max(0, toNum(dec))); return noComma ? s : s.replace(/\B(?=(\d{3})+(?!\d))/g, ","); };
  F.CHAR = (n) => String.fromCharCode(toNum(n));
  F.UNICHAR = (n) => String.fromCodePoint(toNum(n));
  F.CODE = MAP1((s) => toStr(s).charCodeAt(0));
  F.UNICODE = MAP1((s) => toStr(s).codePointAt(0) || err("#VALUE!"));
  F.VALUETOTEXT = (v) => toStr(v);
  F.ARRAYTOTEXT = (...a) => collect(a).map(toStr).join(", ");
  F["REGEXTEST"] = (s, rx) => { try { return new RegExp(rx, "i").test(toStr(s)); } catch (e) { return err("#VALUE!"); } };
  F["REGEXEXTRACT"] = (s, rx, nr) => { try { const m = toStr(s).match(new RegExp(rx, "i")); if (!m) return err("#VALUE!"); return nr === undefined ? m[0] : (m[Math.trunc(toNum(nr))] ?? err("#VALUE!")); } catch (e) { return err("#VALUE!"); } };
  F["REGEXREPLACE"] = (s, rx, rep, oc) => { try { return toStr(s).replace(new RegExp(rx, "i" + (oc === undefined ? "g" : "")), toStr(rep)); } catch (e) { return err("#VALUE!"); } };
  F["TRANSLATE"] = (s, from, to) => ({ __xlerr: "#UNSUPPORTED", reason: "translate-needs-cloud" });
  F["DETECTLANGUAGE"] = (s) => ({ __xlerr: "#UNSUPPORTED", reason: "needs-cloud" });
  F["PHONETIC"] = (x) => toStr(flatten([x])[0] || "");

  /* date & time */
  F.TODAY = () => date2ser(CTX.today || new Date());
  F.NOW = () => date2ser(CTX.today || new Date()) + 0.5;
  F.DATE = (y, m, d) => date2ser(new Date(Date.UTC(toNum(y), toNum(m) - 1, toNum(d))));
  F.YEAR = (s) => ser2date(toNum(s)).getUTCFullYear();
  F.MONTH = (s) => ser2date(toNum(s)).getUTCMonth() + 1;
  F.DAY = (s) => ser2date(toNum(s)).getUTCDate();
  F.HOUR = (t) => Math.floor(toNum(t) * 24);
  F.MINUTE = (t) => Math.floor(toNum(t) * 1440) % 60;
  F.SECOND = (t) => Math.floor(toNum(t) * 86400) % 60;
  F.TIME = (h, m, s) => (toNum(h) * 3600 + toNum(m) * 60 + toNum(s)) / 86400;
  F.TIMEVALUE = (t) => { const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(toStr(t)); return m ? (+m[1] * 3600 + +m[2] * 60 + +(m[3] || 0)) / 86400 : err("#VALUE!"); };
  F.DATEVALUE = (t) => { const d = new Date(toStr(t) + "T00:00:00Z"); return isNaN(d) ? err("#VALUE!") : date2ser(d); };
  F.DAYS = (a, b) => toNum(a) - toNum(b);
  F["DAYS360"] = (a, b, eur) => { a = toNum(a); b = toNum(b); const D = (s) => ser2date(s); let d1 = D(a), d2 = D(b); let dd1 = d1.getUTCDate(), dd2 = d2.getUTCDate();
    if (!eur) { if (dd1 === 31) dd1 = 30; if (dd2 === 31 && dd1 === 30) dd2 = 30; } else { if (dd1 === 31) dd1 = 30; if (dd2 === 31) dd2 = 30; }
    return (d2.getUTCFullYear() - d1.getUTCFullYear()) * 360 + (d2.getUTCMonth() - d1.getUTCMonth()) * 30 + (dd2 - dd1); };
  F.EDATE = (s, m) => { const d = ser2date(toNum(s)); const day = d.getUTCDate(); const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + toNum(m), 1)); const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); t.setUTCDate(Math.min(day, last)); return date2ser(t); };
  F.EOMONTH = (s, m) => { const d = ser2date(toNum(s)); return date2ser(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + toNum(m) + 1, 0))); };
  F.DATEDIF = (a, b, unit) => { const d1 = ser2date(toNum(a)), d2 = ser2date(toNum(b)); if (d2 < d1) return err("#NUM!");
    let y = d2.getUTCFullYear() - d1.getUTCFullYear(), mo = d2.getUTCMonth() - d1.getUTCMonth(), dd = d2.getUTCDate() - d1.getUTCDate();
    if (dd < 0) { mo--; const prev = new Date(Date.UTC(d2.getUTCFullYear(), d2.getUTCMonth(), 0)).getUTCDate(); dd += prev; }
    if (mo < 0) { y--; mo += 12; }
    switch (toStr(unit).toUpperCase()) { case "Y": return y; case "M": return y * 12 + mo; case "D": return Math.round((d2 - d1) / 86400000); case "MD": return dd; case "YM": return mo; case "YD": { const anniv = new Date(Date.UTC(d1.getUTCFullYear(), d1.getUTCMonth(), d1.getUTCDate())); let a2 = anniv; if (a2 < d1) a2 = new Date(Date.UTC(a2.getUTCFullYear() + 1, a2.getUTCMonth(), a2.getUTCDate())); return Math.round((d2 - a2) / 86400000); } }
    return err("#NUM!"); };
  F.WEEKDAY = (s, t = 1) => { const sun = ser2date(toNum(s)).getUTCDay(); const d = (sun + 6) % 7; switch (toNum(t)) { case 1: return sun + 1; case 2: return d + 1; case 3: return d; case 11: return d + 1; case 12: return (d + 6) % 7 + 1; case 13: return (d + 5) % 7 + 1; case 14: return (d + 4) % 7 + 1; case 15: return (d + 3) % 7 + 1; case 16: return (d + 2) % 7 + 1; case 17: return (d + 1); } return d + 1; };
  F.WEEKNUM = (s, t) => { const d = ser2date(toNum(s)); if (t === 2 || t === 21) return isoWeek(toNum(s)); const jan1 = Date.UTC(d.getUTCFullYear(), 0, 1); return Math.floor((d - jan1) / 86400000 / 7) + 1; };
  F["ISOWEEKNUM"] = (s) => isoWeek(toNum(s));
  const netdays = (a, b, hol, we) => { let s = Math.min(toNum(a), toNum(b)), e = Math.max(toNum(a), toNum(b)); const H = new Set(flatten([hol || []]).map((x) => Math.trunc(toNum(x))));
    let n = 0; for (let d = s; d <= e; d++) { const dw = ((ser2date(d).getUTCDay() + 6) % 7); const wknd = we ? we.includes(dw) : dw >= 5; if (!wknd && !H.has(d)) n++; } return (toNum(a) <= toNum(b) ? 1 : -1) * n; };
  F.NETWORKDAYS = (a, b, hol) => netdays(a, b, hol);
  F["NETWORKDAYS.INTL"] = (a, b, we, hol) => { let mask = null; if (typeof we === "string" && /^[01]{7}$/.test(we)) { mask = []; for (let i = 0; i < 7; i++) if (we[i] === "1") mask.push(i); } else if (typeof we === "number") { const m = { 1: [5, 6], 2: [0], 3: [1], 4: [2], 5: [3], 6: [4], 7: [5], 11: [6] }[we]; mask = m || [5, 6]; } else if (Array.isArray(we) || (we && we.__xlarray)) { mask = flatten([hol]).map(() => 0); }
    return netdays(a, b, (typeof we === "number" || typeof we === "string") ? hol : we, mask); };
  F.WORKDAY = (a, n, hol) => F["WORKDAY.INTL"](a, n, [5, 6], hol);
  F["WORKDAY.INTL"] = (a, n, we, hol) => { let d = toNum(a), k = toNum(n); const H = new Set(flatten([hol || []]).map((x) => Math.trunc(toNum(x)))); let mask = Array.isArray(we) ? we : null;
    if (!mask) { mask = [5, 6]; }
    const step = k < 0 ? -1 : 1; k = Math.abs(Math.trunc(k));
    while (k > 0) { d += step; const dw = (ser2date(d).getUTCDay() + 6) % 7; if (!mask.includes(dw) && !H.has(d)) k--; }
    return d; };
  F.YEARFRAC = (a, b, basis = 0) => { const d1 = toNum(a), d2 = toNum(b); const days = d2 - d1;
    const Y = (s) => ser2date(s).getUTCFullYear();
    const yearDays = (s) => ((Y(s) % 4 === 0 && Y(s) % 100 !== 0) || Y(s) % 400 === 0) ? 366 : 365;
    switch (basis) { case 0: return days / ((yearDays(d1) + yearDays(d2)) / 2); case 1: return F["DAYS360"](d1, d2, true) / 360; case 2: return days / 360; case 3: return days / 365; case 4: return F["DAYS360"](d1, d2, false) / 360; } return days / 365.25; };
  F.SERIAL2ISO = (s) => isoOf(toNum(s));   // simulator-only helper for the UI
  F["QUARTILE"] = F["QUARTILE.INC"]; F["PERCENTILE"] = F["PERCENTILE.INC"];
  F["EOMONTH"] = F["EOMONTH"];

  /* lookup & reference */
  const vlookup = (lk, tbl, col, approx, rt) => {
    if (!tbl || !tbl.__xlarray) return err("#VALUE!");
    const A = tbl.data, n = colNum(rt); if (n < 1) return err("#VALUE!");
    let bestV = null;
    for (let r = 0; r < A.length; r++) {
      const k = A[r] ? A[r][0] : null;
      if (!approx) { const hit = (typeof k === "number" && typeof lk === "number") ? k === lk : (k === lk || (k !== null && lk !== null && cmp(k, lk) === 0)); if (hit) return A[r][n - 1] ?? null; continue; }
      if (typeof k === "number" && typeof lk === "number") { if (k <= lk && (bestV === null || k > bestV.v)) bestV = { r, v: k }; continue; }
      if (typeof lk === "number" || typeof k === "number") continue;
      if (cmp(k, lk) <= 0 && (bestV === null || cmp(k, bestV.c) > 0)) bestV = { r, c: k };
    }
    if (bestV) return A[bestV.r][n - 1] ?? null;
    return err("#N/A");
  };
  const vlookupLegacyX = (lk, tbl, col, approx, rt) => {
    if (!tbl || !tbl.__xlarray) return err("#VALUE!");
    const A = tbl.data, n = colNum(rt);
    const target = toNum(lk), isNumTarget = typeof lk === "number" && !isNaN(target);
    let best = null;
    for (let r = 0; r < A.length; r++) {
      const firstCell = A[r][0];
      if (approx && isNumTarget && typeof cell === "number") { if (cell <= target && (best === null || cell > best.v)) best = { r, v: cell }; continue; }
      if (approx && !isNumTarget) { if (cmp(cell, lk) <= 0 && (best === null || cmp(cell, best.c) > 0)) best = { r, c: cell }; continue; }
      if (!approx) { const ok = typeof cell === "number" && typeof lk === "number" ? cell === lk : cmp(cell, lk) === 0; if (ok) return A[r][n - 1]; }
    }
    if (approx && best) return A[best.r][n - 1];
    return err("#N/A");
  };
  const colNum = (rt) => { const n = toNum(rt); if (isErr(n)) return 0; return Math.trunc(n); };
  /* NB: a real function (not an arrow) so that `arguments` refers to THIS call:
   * VLOOKUP's 4th argument is optional and defaults to TRUE (approximate). */
  F.VLOOKUP = function (lk, tbl, rt, approx) {
    if (!tbl || !tbl.__xlarray) return err("#VALUE!");
    const ap = arguments.length >= 4 ? toBool(approx) === true : true;
    return vlookup(lk, tbl, rt, ap, rt);
  };
  F.HLOOKUP = (lk, tbl, rt, approx = false) => { if (!tbl || !tbl.__xlarray) return err("#VALUE!");
    const row = tbl.data[0]; const idx = findIdx(row, lk, approx); if (idx < 0) return err("#N/A");
    return tbl.data[Math.trunc(toNum(rt)) - 1] ? tbl.data[Math.trunc(toNum(rt)) - 1][idx] : err("#REF!"); };
  const findIdx = (cells, lk, approx) => {
    if (!approx) { for (let i = 0; i < cells.length; i++) { const c = cells[i]; const ok = (typeof c === "number" && typeof lk === "number") ? c === lk : cmp(c, lk) === 0; if (ok) return i; } return -1; }
    let best = -1; for (let i = 0; i < cells.length; i++) { const c = cells[i]; const le = (typeof c === "number" && typeof lk === "number") ? c <= lk : cmp(c, lk) <= 0; if (le && (best < 0 || (typeof c === "number" ? c > cells[best] : cmp(c, cells[best]) > 0))) best = i; }
    return best; };
  F.MATCH = (lk, rng, t = 1) => { const cells = flatten([rng]); const i = findIdx(cells, lk, t === 1); return i < 0 ? err("#N/A") : i + 1; };
  F.XMATCH = (lk, rng, m = 0, s = 1) => { const cells = flatten([rng]);
    if (m === 2) { const rx = new RegExp(String(lk).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"); for (let i = 0; i < cells.length; i++) if (rx.test(toStr(cells[i]))) return i + 1; return err("#N/A"); }
    if (m === -1 || m === 0 || m === 1 || m === -1) { const i = findIdx(cells, lk, m === -1); if (i >= 0) return i + 1; return err("#N/A"); }
    return err("#N/A"); };
  F.INDEX = (a, r, c) => { if (!a || !a.__xlarray) { return err("#REF!"); } const A = a.data; const rr = (toNum(r) || 1) - 1; const cc = c === undefined ? 0 : (toNum(c) || 1) - 1;
    if (a.rr === 1 && A.length === 1 && a.cc > 1 && c === undefined) return A[0][rr] ?? err("#REF!");
    if (a.cc === 1 && cc !== 0) return err("#REF!");
    if (rr < 0 || rr >= a.rr || cc < 0 || cc >= a.cc) return err("#REF!");
    return A[rr][cc]; };
  F.LOOKUP = (lk, v, res) => { const cells = flatten([v || []]); const i = findIdx(cells, lk, true); if (i < 0) return err("#N/A"); return (res ? flatten([res])[i] : cells[i]); };
  F.XLOOKUP = (lk, la, ra, nf, mt, sm) => {
    const cells = flatten([la]); const out = ra && ra.__xlarray ? ra.data.flat() : flatten([ra]);
    mt = mt === undefined || mt === null || mt === "" ? 0 : Math.trunc(toNum(mt));
    /* search_mode: 1 = first-to-last (default), -1 = last-to-first */
    let dir = 1; if (sm !== undefined && sm !== null && sm !== "") { const d0 = toNum(sm); dir = (!isErr(d0) && d0 < 0) ? -1 : 1; }
    let idx = -1;
    if (mt === 2) { const rx = new RegExp(String(lk).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"); for (let i = 0; i < cells.length; i++) if (rx.test(toStr(cells[i]))) { idx = i; break; } }
    else if (mt === 3 || mt === -3) { const t = toStr(lk).toLowerCase(); for (let i = 0; i < cells.length; i++) if (toStr(cells[i]).toLowerCase().includes(t)) { idx = i; break; } }
    else if (mt === 0) { const ord = dir === 1 ? cells.map((v, i) => i) : cells.map((v, i) => i).reverse();
      for (const i of ord) { const c = cells[i]; const hit = (typeof c === "number" && typeof lk === "number") ? c === lk : cmp(c, lk) === 0; if (hit) { idx = i; break; } } }
    else if (mt === -1 || mt === 1) {
      /* exact match, otherwise the next smaller (-1) / next larger (1) item */
      for (let i = 0; i < cells.length; i++) { const c = cells[i]; const hit = (typeof c === "number" && typeof lk === "number") ? c === lk : cmp(c, lk) === 0; if (hit) { idx = i; break; } }
      if (idx < 0) { let best = -1;
        for (let i = 0; i < cells.length; i++) { const c = cells[i]; if (c === null || c === undefined) continue;
          const rel = (typeof c === "number" && typeof lk === "number") ? c - lk : cmp(c, lk);
          if (mt === -1 ? rel <= 0 : rel >= 0) { if (best < 0 || Math.abs(rel) < Math.abs((typeof cells[best] === "number" && typeof lk === "number") ? cells[best] - lk : cmp(cells[best], lk))) best = i; } }
        idx = best; } }
    if (idx < 0) return nf === undefined ? err("#N/A") : nf;
    const w = ra && ra.__xlarray ? ra.cc : 1;
    if (w > 1) return arr([out.slice(idx * w, idx * w + w)], 1, w);
    return out[idx]; };
  F.CHOOSE = (n, ...a) => a[Math.trunc(toNum(n)) - 1] ?? err("#VALUE!");
  F.OFFSET = (ref, rows, cols, h, w) => (ref && ref.__xlarray) ? ref : err("#REF!");
  F.INDIRECT = (s) => err("#UNSUPPORTED");
  F.ADDRESS = (r, c, a = 1, t = false, sh) => { const abs = Math.trunc(toNum(a)); const cl = String.fromCharCode(64 + Math.trunc(toNum(c)));
    return (sh ? toStr(sh) + "!" : "") + (toBool(t) ? "$" + cl : cl) + (abs === 2 || abs === 3 ? "" : "$") + Math.trunc(toNum(r)); };
  F.HYPERLINK = (url, name) => toStr(name) || toStr(url);
  F.FILTERXML = () => err("#UNSUPPORTED");
  F.WEBSERVICE = () => ({ __xlerr: "#UNSUPPORTED", reason: "network-disabled-in-simulator" });
  F.ENCODEURL = (s) => encodeURIComponent(toStr(s));
  F.FORMULATEXT = () => err("#UNSUPPORTED");

  /* dynamic arrays (subset implemented in the simulator) */
  const sortCells = (cells, by, keysOf) => cells.map((row, i) => ({ row, i })).sort((x, y) => {
    for (const b of by) {
      const a = b.key ? b.key[x.i] : x.row[b.col], z = b.key ? b.key[y.i] : y.row[b.col];
      if (b.nullsLast) { if (a === z) continue; if (a === null || a === undefined) return 1; if (z === null || z === undefined) return -1; }
      const d = cmp(a, z); if (d) return d * b.dir;
    }
    return x.i - y.i;
  }).map((o) => o.row);
  F.FILTER = (inc, m, ifEmpty) => { const src = (inc && inc.__xlarray) ? inc.data : (Array.isArray(inc) ? inc : [[inc]]); const mask = (m && m.__xlarray) ? (m.cc === 1 ? m.data.map((r) => r[0]) : m.data.map((r) => r.every((x) => toBool(x) === true))) : flatten([m]); const rows = src.filter((_, i) => { const v = mask[i % mask.length]; return toBool(v) === true; });
    if (!rows.length) return ifEmpty === undefined ? err("#N/A") : (ifEmpty.__xlarray ? ifEmpty : arr([[ifEmpty]], 1, 1));
    return arr(rows, rows.length, rows[0].length); };
  F.SORT = (a, idx = 1, ord = 1) => { const src = a && a.__xlarray ? a.data.map((r) => r.slice()) : [[a]]; const by = (Array.isArray(idx) ? idx : [idx]).map((x, i) => ({ col: Math.trunc(toNum(x)) - 1, dir: toNum(Array.isArray(ord) ? ord[i] : ord) < 0 ? -1 : 1 }));
    return arr(sortCells(src.map((r) => r.slice()), by), src.length, src[0].length); };
  F.SORTBY = (a, ...ko) => { const src = a && a.__xlarray ? a.data.map((r) => r.slice()) : [[a]];
    const by = []; for (let i = 0; i < ko.length; i += 2) by.push({ col: 0, dir: toNum(ko[i + 1]) < 0 ? -1 : 1, key: flatten([ko[i]]) });
    const rows = src.map((r, j) => ({ r, j }));
    rows.sort((x, y) => { for (const b of by) { const d = cmp(b.key[x.j], b.key[y.j]); if (d) return d * b.dir; } return 0; });
    return arr(rows.map((o) => o.r), rows.length, src[0].length); };
  F.UNIQUE = (a, byCol = true, exactly = false) => { const src = a && a.__xlarray ? a.data : [[a]]; const seen = new Set(); const out = [];
    for (const r of src) { const k = r.map(toStr).join("\u0001"); if (!seen.has(k)) { seen.add(k); out.push(r.slice()); } }
    return arr(out, out.length, out[0].length); };
  F.SEQUENCE = (rows, cols = 1, start = 1, step = 1) => { const R = Math.trunc(toNum(rows)), C = Math.trunc(toNum(cols)); const data = []; let n = toNum(start); const st = toNum(step);
    for (let i = 0; i < R; i++) { const row = []; for (let j = 0; j < C; j++) row.push(n++); data.push(row); } return arr(data, R, C); };
  F.SINGLE = (v) => (v && v.__xlarray ? v.data[0][0] : v);
  F.TOCOL = (a) => colVector(flatten([a]).filter((x) => x !== "" && x !== null && x !== undefined));
  F.TOROW = (a) => arr([flatten([a])], 1, flatten([a]).length);
  F.VSTACK = (...a) => { const rows = []; a.forEach((x) => { const d = x && x.__xlarray ? x.data : [[x]]; d.forEach((r) => rows.push(r.slice())); }); const w = Math.max(...rows.map((r) => r.length)); rows.forEach((r) => { while (r.length < w) r.push(null); }); return arr(rows, rows.length, w); };
  F.HSTACK = (...a) => { const cols = a.map((x) => (x && x.__xlarray ? x.data : [[x]])); const h = Math.max(...cols.map((c) => c.length)); const rows = [];
    for (let i = 0; i < h; i++) { let r = []; for (const c of cols) r = r.concat(c[i] || []); rows.push(r); } return arr(rows, rows.length, rows[0].length); };
  F.TAKE = (a, r, c) => { const d = a.data || [[a]]; const n = Math.trunc(toNum(r)); const rows = n >= 0 ? d.slice(0, n) : d.slice(n); return arr(rows, rows.length, rows[0].length); };
  F.DROP = (a, r, c) => { const d = a.data || [[a]]; const n = Math.trunc(toNum(r)); const rows = n >= 0 ? d.slice(n) : d.slice(0, n); return arr(rows, rows.length, rows[0].length); };
  F.CHOOSECOLS = (a, ...idx) => { const d = (a && a.__xlarray) ? a.data : [[a]];
    const cols = flatten(idx.length === 1 && idx[0] && idx[0].__xlarray ? [idx[0]] : idx).map((i) => Math.trunc(toNum(i)) - 1);
    const rows = d.map((r) => cols.map((i) => (i >= 0 && i < r.length) ? r[i] : err("#REF!"))); return arr(rows, rows.length, cols.length); };
  F.LET = () => err("#UNSUPPORTED");   /* LET needs a name-binding evaluator; see docs/ENGINE.md */
  F.LAMBDA = () => err("#UNSUPPORTED");   /* lambda *definitions* need a closure evaluator */
  /* The lambda-consuming family (MAP/REDUCE/SCAN/BYROW/BYCOL/MAKEARRAY/FILTER-with-lambda) needs a
     closure evaluator; they resolve to #UNSUPPORTED so the UI can explain instead of guessing. */
  F.MAP = F.REDUCE = F.SCAN = F.BYROW = F.BYCOL = F.MAKEARRAY = () => err("#UNSUPPORTED");
  const groupby = (rowVals, keyCols, valCol, op) => { const m = new Map();
    rowVals.forEach((r) => { const k = keyCols.map((c) => toStr(r[c])).join(" | "); const v = (valCol === undefined || valCol === null) ? null : r[valCol];
      const cur = m.get(k) || { n: 0, sum: 0, max: -Infinity, min: Infinity, vals: [] };
      cur.n++; if (typeof v === "number") { cur.sum += v; cur.max = Math.max(cur.max, v); cur.min = Math.min(cur.min, v); cur.vals.push(v); }
      m.set(k, cur); });
    const out = [];
    for (const [k, c] of m) out.push([k, (op === "count" || op === "rowcount") ? c.n : op === "avg" ? c.sum / (c.vals.length || 1) : op === "max" ? c.max : op === "min" ? c.min : c.sum]);
    out.sort((a, b) => cmp(b[1], a[1]));
    return arr(out, out.length, 2); };
  F.GROUPBY = (rows, keyCols, valCols, op) => { const data = rows && rows.__xlarray ? rows.data : [rows];
    const keys = flatten([keyCols]).map((x) => Math.trunc(toNum(x)) - 1);
    const vf = flatten(valCols === undefined ? [] : [valCols]);
    const vals = vf.length ? Math.trunc(toNum(vf[0])) - 1 : null;
    const o = typeof op === "string" ? op.toLowerCase() : (vals === null ? "count" : "sum");
    return groupby(data, keys, vals, o); };
  F.PIVOTBY = (rows, rk, ck, v) => err("#UNSUPPORTED");
  F.TRANSPOSE = (a) => { const d = a && a.__xlarray ? a.data : [[a]]; const out = []; for (let c = 0; c < (d[0] || []).length; c++) out.push(d.map((r) => r[c] ?? null)); return arr(out, out.length, out[0].length); };
  F["ARRAYTOTEXT"] = F["ARRAYTOTEXT"];

  /* database */
  const dbMatch = (row, cols, crit) => { for (const [field, value] of crit) { const idx = field ? cols.indexOf(field) : -1; if (idx < 0) continue; if (!criteriaMatch(row[idx], value)) return false; } return true; };
  const dbAgg = (fn, database, fieldOrNum, criteria) => {
    const d = database && database.__xlarray ? database.data : [];
    const header = d[0] || []; const body = d.slice(1);
    const c = criteria && criteria.__xlarray ? criteria.data : [];
    const fields = c[0] || [];
    const critRows = c.slice(1).map((r) => fields.map((f, i) => [f, r[i]]).filter((p) => p[1] !== "" && p[1] !== null && p[1] !== undefined));
    const colIdx = typeof fieldOrNum === "number" || (typeof fieldOrNum === "string" && /^\d+$/.test(fieldOrNum))
      ? Math.trunc(toNum(fieldOrNum)) - 1 : header.indexOf(toStr(fieldOrNum));
    const rows = body.filter((r) => !critRows.length || critRows.some((cr) => dbMatch(r, header, cr)));
    const vals = rows.map((r) => r[colIdx]).filter((v) => typeof v === "number");
    switch (fn) {
      case "sum": return vals.reduce((a, b) => a + b, 0);
      case "count": return vals.length;
      case "counta": return rows.filter((r) => r[colIdx] !== "" && r[colIdx] !== null).length;
      case "avg": return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : err("#DIV/0!");
      case "max": return vals.length ? Math.max(...vals) : 0;
      case "min": return vals.length ? Math.min(...vals) : 0;
      case "dget": { if (rows.length !== 1) return err(rows.length ? "#NUM!" : "#N/A"); const v = rows[0][colIdx]; return v === "" || v === null ? err("#NUM!") : v; }
      case "var": return variance(vals, false);
      case "varp": return variance(vals, true);
      case "stdev": { const x = variance(vals, false); return isErr(x) ? x : Math.sqrt(x); }
      case "stdevp": { const x = variance(vals, true); return isErr(x) ? x : Math.sqrt(x); }
      case "product": return vals.reduce((a, b) => a * b, 1);
    }
    return err("#NAME?");
  };
  F.DSUM = (d, f, c) => dbAgg("sum", d, f, c); F.DCOUNT = (d, f, c) => dbAgg("count", d, f, c);
  F.DCOUNTA = (d, f, c) => dbAgg("counta", d, f, c); F.DAVERAGE = (d, f, c) => dbAgg("avg", d, f, c);
  F.DMAX = (d, f, c) => dbAgg("max", d, f, c); F.DMIN = (d, f, c) => dbAgg("min", d, f, c);
  F.DGET = (d, f, c) => dbAgg("dget", d, f, c); F.DVAR = (d, f, c) => dbAgg("var", d, f, c);
  F.DVARP = (d, f, c) => dbAgg("varp", d, f, c); F.DSTDEV = (d, f, c) => dbAgg("stdev", d, f, c);
  F.DSTDEVP = (d, f, c) => dbAgg("stdevp", d, f, c); F.DPRODUCT = (d, f, c) => dbAgg("product", d, f, c);

  /* financial */
  const finErr = () => err("#NUM!");
  const pow = (x, n) => Math.pow(x, n);
  F.PMT = (rate, nper, pv, fv = 0, type = 0) => {
    const i = toNum(rate), n = toNum(nper), p = toNum(pv);
    if (isErr(i) || isErr(n) || isErr(p)) return finErr();
    if (n === 0) return finErr();
    const t = toNum(type);
    const r = i === 0 ? -(p + fv) / n : -(p * pow(1 + i, n) + fv) * i / ((pow(1 + i, n) - 1) * (1 + i * t));
    return isFinite(r) ? r : finErr();
  };
  const amort = (i, n, pv, fv, t) => { const rate = toNum(i), pmt = F.PMT(i, n, pv, fv, t); if (isErr(pmt)) return pmt;
    return { pmt, rate, balAt: (k) => { let bal = toNum(pv); for (let j = 1; j < k; j++) bal = bal * (1 + rate) + pmt; return bal; } }; };
  /* IPMT(rate, per, nper, pv, [fv], [type]) */
  F.IPMT = (i, per, n, pv, fv = 0, t = 0) => { const a = amort(i, n, pv, fv, t); if (isErr(a)) return a;
    const k = Math.trunc(toNum(per)); if (k < 1 || k > Math.trunc(toNum(n))) return err("#NUM!");
    return -a.balAt(k) * a.rate; };
  F.PPMT = (i, per, n, pv, fv = 0, t = 0) => { const a = amort(i, n, pv, fv, t); if (isErr(a)) return a;
    const k = Math.trunc(toNum(per)); if (k < 1 || k > Math.trunc(toNum(n))) return err("#NUM!");
    return a.pmt + a.balAt(k) * a.rate; };
  F.CUMPRINC = (i, n, pv, s, e, t = 0) => { let acc = 0; for (let k = Math.trunc(toNum(s)); k <= Math.trunc(toNum(e)); k++) { const x = F.PPMT(i, k, toNum(n), toNum(pv), 0, t); if (isErr(x)) return x; acc += x; } return acc; };
  F.CUMIPMT = (i, n, pv, s, e, t = 0) => { let ssum = 0; for (let k = Math.trunc(toNum(s)); k <= Math.trunc(toNum(e)); k++) { const x = F.IPMT(i, k, toNum(n), toNum(pv), 0, t); if (isErr(x)) return x; ssum += x; } return ssum; };
  F.FV = (i, n, pmt, pv = 0, t = 0) => { const r = toNum(i); return r === 0 ? -(toNum(pv) + toNum(pmt) * toNum(n)) : -(toNum(pv) * pow(1 + r, toNum(n)) + toNum(pmt) * (pow(1 + r, toNum(n)) - 1) / r * (1 + r * toNum(t))); };
  F.PV = (i, n, pmt, fv = 0, t = 0) => { const r = toNum(i); return r === 0 ? -(toNum(fv) + toNum(pmt) * toNum(n)) : -(toNum(fv) + toNum(pmt) * (1 + r * toNum(t)) * (1 - pow(1 + r, -toNum(n))) / r) / pow(1 + r, toNum(n)); };
  F.RATE = (n, pmt, pv, fv = 0, t = 0) => {
    const N = Math.trunc(toNum(n)), P = toNum(pmt), V = toNum(pv), T = toNum(t), FVv = toNum(fv);
    if (isErr(N) || isErr(P) || isErr(V)) return err("#NUM!");
    const f = (r) => { if (Math.abs(r) < 1e-12) return V + P * N + FVv;
      const g = Math.pow(1 + r, N); return V + P * (1 + r * T) * (1 - 1 / g) / r + FVv / g; };
    let a = null, b = null, fa = null, prevR = null, prevF = null;
    const N2 = Math.max(1, N), lo = Math.max(-0.999999, -20 / N2), hi = 20 / N2 + 5, steps = 4000;
    for (let k = 0; k <= steps; k++) { const r = lo + (hi - lo) * k / steps, fr = f(r);
      if (!isFinite(fr)) { prevR = null; prevF = null; continue; }
      if (prevF !== null && (fr === 0 || (fr < 0) !== (prevF < 0))) { a = prevR; b = r; fa = prevF; break; }
      prevR = r; prevF = fr; }
    if (a === null) return finErr();
    for (let k = 0; k < 200; k++) { const mid = (a + b) / 2, fm = f(mid); if ((fm < 0) === (fa < 0)) { a = mid; fa = fm; } else b = mid; if (Math.abs(b - a) < 1e-15) break; }
    return (a + b) / 2; };
  F.NPER = (i, pmt, pv, fv = 0, t = 0) => { const r = toNum(i); if (r === 0) return -(toNum(pv) + toNum(fv)) / toNum(pmt);
    const num = (toNum(pmt) * (1 + r * toNum(t)) / r - toNum(fv)) / (toNum(pv) + toNum(pmt) * (1 + r * toNum(t)) / r);
    return num <= 0 ? finErr() : Math.log(num) / Math.log(1 + r); };
  F.NPV = (rate, ...cf) => { const r = toNum(rate); const vals = collect(cf).filter((v) => v !== null && v !== ""); let t = 0;
    for (let i = 0; i < vals.length; i++) { const v = toNum(vals[i]); if (isErr(v)) return v; t += v / pow(1 + r, i + 1); } return t; };
  F.XNPV = (rate, vals, dates) => { const r = toNum(rate); const v = flatten([vals]), d = flatten([dates]); const d0 = toNum(d[0]); let t = 0;
    for (let i = 0; i < v.length; i++) t += toNum(v[i]) / pow(1 + r, (toNum(d[i]) - d0) / 365); return t; };
  F.IRR = (vals, guess = 0.1) => { const v = flatten([vals]).map(toNum); const npvAt = (r) => v.reduce((s, x, i) => s + x / pow(1 + r, i), 0);
    let lo = -0.9999, hi = 10; if (npvAt(lo) * npvAt(hi) > 0) return err("#NUM!");
    for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2; if (npvAt(m) > 0) lo = m; else hi = m; } return (lo + hi) / 2; };
  F.XIRR = (vals, dates, guess) => { const v = flatten([vals]).map(toNum), d = flatten([dates]).map(toNum); const d0 = d[0];
    const npvAt = (r) => v.reduce((s, x, i) => s + x / pow(1 + r, (d[i] - d0) / 365), 0); let lo = -0.99, hi = 10; if (npvAt(lo) * npvAt(hi) > 0) return err("#NUM!");
    for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2; if (npvAt(m) > 0) lo = m; else hi = m; } return (lo + hi) / 2; };
  F.MIRR = (v, fin, rein) => { const a = flatten([v]).map(toNum); const n = a.length;
    const npvNeg = a.reduce((s, x, i) => s + (x < 0 ? x : 0) / pow(1 + toNum(fin), i), 0);
    const npvPos = a.reduce((s, x, i) => s + (x > 0 ? x : 0) / pow(1 + toNum(rein), n - 1 - i), 0);
    return npvNeg === 0 ? finErr() : Math.pow(-npvPos / npvNeg, 1 / (n - 1)) - 1; };
  F.SLN = (cost, salvage, life) => (toNum(cost) - toNum(salvage)) / toNum(life);
  F.SYD = (cost, salvage, life, per) => { const n = toNum(life), p = toNum(per); return (cost - salvage) * (n - p + 1) * 2 / (n * (n + 1)); };
  F.DB = (cost, salvage, life, month, start = 1) => {
    const C = toNum(cost), S = toNum(salvage), N = toNum(life), mo = toNum(month), st = toNum(start) || 1;
    const rate = 1 - Math.pow(S / C, 1 / N);
    if (mo === 1 && st === 1) return C * rate / 12;
    const tot = (t) => C * (1 - Math.pow(1 - rate, t));
    return tot(st - 1 + mo / 12) - tot(st - 1 + (mo - 1) / 12); };
  F.DDB = (cost, salvage, life, per, f = 2) => { let bal = toNum(cost); const fac = toNum(f) / toNum(life);
    for (let i = 1; i <= toNum(per); i++) { const d = Math.min(bal * fac, bal - (i === toNum(per) ? Math.max(0, toNum(salvage)) : 0)); bal -= d; if (i === toNum(per)) return d; } return 0; };
  F.VDB = () => err("#UNSUPPORTED");
  F["EFFECT"] = (nom, n) => Math.pow(1 + toNum(nom) / toNum(n), toNum(n)) - 1;
  F["NOMINAL"] = (eff, n) => (Math.pow(1 + toNum(eff), 1 / toNum(n)) - 1) * toNum(n);
  F.RRI = (n, pv, fv) => Math.pow(toNum(fv) / toNum(pv), 1 / toNum(n)) - 1;
  F.PDURATION = (pv, fv, rate) => Math.log(toNum(fv) / toNum(pv)) / Math.log(1 + toNum(rate));
  F["DOLLARDE"] = (x, f) => { const n = toNum(x), fr = toNum(f); const whole = Math.floor(n); const frac = Math.round((n - whole) * pow(10, String(fr).length + 1)); return whole + (frac / fr); };
  F["DOLLARFR"] = (x, f) => { const fr = toNum(f); const whole = Math.floor(toNum(x)); return whole + Math.round((toNum(x) - whole) * fr) / pow(10, String(fr).length + 1); };
  ["DURATION", "MDURATION", "ACCRINT", "ACCRINTM", "COUPNUM", "COUPDAYBS", "COUPDAYS", "COUPDAYSNC", "COUPNCD", "COUPPCD", "DISC", "INTRATE", "RECEIVED", "YIELD", "YIELDDISC", "YIELDMAT", "PRICE", "PRICEDISC", "PRICEMAT", "TBILLEQ", "TBILLPRICE", "TBILLYIELD", "ODDFPRICE", "ODDFYIELD", "ODDLPRICE", "ODDLYIELD"].forEach((n) => { F[n] = () => err("#UNSUPPORTED"); });

  /* engineering / cube / web */
  const base = (v, to, places) => { const n = Math.trunc(toNum(v)); if (isErr(n)) return err("#VALUE!"); if (n < 0) return (to === 10 ? String(n) : "-" + Math.abs(n).toString(to)); return n.toString(to).padStart(places ? Math.trunc(toNum(places)) : 0, "0"); };
  F.DEC2BIN = (v, p) => base(v, 2, p); F.DEC2OCT = (v, p) => base(v, 8, p); F.DEC2HEX = (v, p) => base(v, 16, p).toUpperCase();
  const fromBase = (s, b) => { const t = toStr(s).toUpperCase(); let neg = t.startsWith("-"); const v = parseInt(neg ? t.slice(1) : t, b); if (isNaN(v)) return err("#VALUE!"); if (t.length > 10) return err("#NUM!"); return neg ? v - 512 : v; };
  F.BIN2DEC = (s) => fromBase(s, 2); F.OCT2DEC = (s) => fromBase(s, 8); F.HEX2DEC = (s) => fromBase(s, 16);
  F.BIN2OCT = (s) => { const n = F.BIN2DEC(s); return isErr(n) ? n : base(n, 8); };
  F.BIN2HEX = (s) => { const n = F.BIN2DEC(s); return isErr(n) ? n : base(n, 16).toUpperCase(); };
  F.HEX2BIN = (s) => { const n = F.HEX2DEC(s); return isErr(n) ? n : base(n, 2); };
  F.HEX2OCT = (s) => { const n = F.HEX2DEC(s); return isErr(n) ? n : base(n, 8); };
  F.OCT2BIN = (s) => { const n = F.OCT2DEC(s); return isErr(n) ? n : base(n, 2); };
  F.OCT2HEX = (s) => { const n = F.OCT2DEC(s); return isErr(n) ? n : base(n, 16).toUpperCase(); };
  F.BASE = (n, r, m) => base(n, r, m); F.DECIMAL = (s, r) => parseInt(toStr(s), r);
  F.BITAND = (a, b) => toNum(a) & toNum(b); F.BITOR = (a, b) => toNum(a) | toNum(b); F.BITXOR = (a, b) => toNum(a) ^ toNum(b);
  F.BITLSHIFT = (a, n) => toNum(a) * pow(2, toNum(n)); F.BITRSHIFT = (a, n) => Math.floor(toNum(a) / pow(2, toNum(n)));
  F.DELTA = (a, b = 0) => (toNum(a) === toNum(b) ? 1 : 0);
  const CONV = { in2m: 0.0254, ft2m: 0.3048, yd2m: 0.9144, mi2m: 1609.344, in2ft: 1 / 12, ft2in: 12, mi2ft: 5280,
    cm2in: 0.3937007874, m2ft: 3.280839895, kg2lb: 2.2046226218, lb2kg: 0.45359237, g2oz: 0.0352739619,
    l2gal: 0.264172052, gal2l: 3.785411784, C2F: null, F2C: null, C2K: null, K2C: null, day2hr: 24, hr2min: 60, min2sec: 60 };
  F.CONVERT = (n, from, to) => { const v = toNum(n); const a = toStr(from), b = toStr(to);
    const map = { m: 1, km: 1000, cm: 0.01, mm: 0.001, in: 0.0254, ft: 0.3048, yd: 0.9144, mi: 1609.344, nmi: 1852,
      g: 1, kg: 1000, mg: 0.001, lbm: 453.59237, oz: 28.34952, ton: 907184.74,
      L: 1, mL: 0.001, gal: 3.785412, qt: 0.946353, pt: 0.473176, cup: 0.24, floz: 0.0295735,
      s: 1, mn: 60, hr: 3600, day: 86400, yr: 31557600,
      W: 1, kW: 1000, HP: 745.6999, BTU: 1055.056, cal: 4.184, kcal: 4184, eV: 1.60218e-19,
      C: "T", F: "T", K: "T", Pa: 1, atm: 101325, psi: 6894.76, bar: 1e5,
      Byte: 1, KB: 1024, MB: 1048576, GB: 1073741824, TB: 1099511627776 };
    if (a === b) return v;
    if (map[a] === "T" && map[b] === "T") {
      const toC = (x, u) => u === "C" ? x : u === "F" ? (x - 32) * 5 / 9 : x - 273.15;
      const fromC = (x, u) => u === "C" ? x : u === "F" ? x * 9 / 5 + 32 : x + 273.15;
      return fromC(toC(v, a), b);
    }
    if (!map[a] || !map[b]) return err("#N/A");
    return v * map[a] / map[b]; };
  F["COMPLEX"] = (r, i, su = "i") => `${toNum(r)}${toNum(i) >= 0 ? "+" : ""}${toNum(i)}${su}`;
  const cx = (s) => { const t = toStr(s).replace(/\s+/g, "").replace(/i$/, ""); const m = /^(-?[\d.]+)?([+-]-?[\d.]+)?$/.exec(t) || [];
    const re = m[1] ? parseFloat(m[1]) : 0; const imStr = (m[2] || "+0").replace(/i$/, "").replace(/[+]/, ""); const im = parseFloat(imStr) || 0; return { re, im }; };
  const cxs = (re, im) => `${Math.round(re * 1e6) / 1e6}${im >= 0 ? "+" : ""}${Math.round(im * 1e6) / 1e6}i`;
  F.IMREAL = (s) => cx(s).re; F.IMAGINARY = (s) => cx(s).im;
  F.IMABS = (s) => { const { re, im } = cx(s); return Math.hypot(re, im); };
  F.IMSUM = (...a) => { let re = 0, im = 0; for (const v of collect(a)) { const c = cx(v); re += c.re; im += c.im; } return cxs(re, im); };
  F.IMSUB = (a, b) => { const x = cx(a), y = cx(b); return cxs(x.re - y.re, x.im - y.im); };
  F.IMPRODUCT = (...a) => { let re = 1, im = 0; for (const v of collect(a)) { const c = cx(v); const nr = re * c.re - im * c.im, ni = re * c.im + im * c.re; re = nr; im = ni; } return cxs(re, im); };
  F.IMDIV = (a, b) => { const x = cx(a), y = cx(b); const d = y.re * y.re + y.im * y.im; if (!d) return err("#NUM!"); return cxs((x.re * y.re + x.im * y.im) / d, (x.im * y.re - x.re * y.im) / d); };
  F.IMCONJUGATE = (s) => { const c = cx(s); return cxs(c.re, -c.im); };
  ["IMCOS", "IMSIN", "IMTAN", "IMEXP", "IMLN", "IMLOG10", "IMLOG2", "IMPOWER", "IMSQRT", "IMARGUMENT", "IMEFF", "IMCOSH", "IMCOT", "IMCSC", "IMSEC", "IMSINH", "IMTANH", "ERF", "ERFC", "ERF.PRECISE", "ERFC.PRECISE", "BESSELJ", "BESSELK", "BESSELY"].forEach((n) => { F[n] = () => err("#UNSUPPORTED"); });
  F.CUBEVALUE = () => err("#GETTING_DATA"); F.CUBEMEMBER = () => err("#GETTING_DATA");
  F.CUBESET = () => err("#GETTING_DATA"); F.CUBESETCOUNT = () => err("#GETTING_DATA");
  F.CUBEKPIMEMBER = () => err("#GETTING_DATA"); F.CUBERANKEDMEMBER = () => err("#GETTING_DATA");
  F.CUBEMEMBERPROPERTY = () => err("#GETTING_DATA");

  /* ------------------------------------------------------------- evaluator */
  let CTX = { get: () => err("#REF!"), today: new Date(), sheet: () => err("#REF!") };

  const SINGLE = (v) => (v && v.__xlarray && !isErr(v) ? (v.data[0] ? (v.data[0][0] === undefined ? null : v.data[0][0]) : null) : v);
  function evalNode(n) {
    switch (n.kind) {
      case "num": return n.v;
      case "str": return n.v;
      case "literalerr": return err(n.v);
      case "arrayconst": {
        const data = n.rows.map((r) => r.map((x) => { const v = evalNode(x); return v && v.__xlarray ? v.data[0][0] : v; }));
        if (data.length === 1 && data[0].length === 1) return data[0][0];
        return arr(data, data.length, data[0].length); }
      case "scalarize": { const v = evalNode(n.a); return v && v.__xlarray ? SINGLE(v) : v; }
      case "bool": return n.v;
      case "un": { const v = evalNode(n.a);
        if (v && v.__xlarray) { const data = v.data.map((r) => r.map((x) => { const t = toNum(x); if (isErr(t)) return t; return n.op === "-" ? -t : t; })); return arr(data, v.rr, v.cc); }
        const t = toNum(v); if (isErr(t)) return t; return n.op === "-" ? -t : t; }
      case "ref": { const p = refParts(n.v); if (!p) return err("#REF!");
        if (n.sheet) return (CTX.getSheet ? CTX.getSheet(n.sheet) : CTX.get)(p.r, p.c);
        return CTX.get(p.r, p.c); }
      case "range": { const box = expandRange(n.a, n.b); if (!box) return err("#REF!");
        const g = n.sheet ? (CTX.getSheet ? CTX.getSheet(n.sheet) : CTX.get) : CTX.get;
        const rows = []; for (let r = box.r1; r <= box.r2; r++) { const row = []; for (let c = box.c1; c <= box.c2; c++) row.push(g(r, c)); rows.push(row); }
        const rr = box.r2 - box.r1 + 1, cc = box.c2 - box.c1 + 1;
        if (rr === 1 && cc === 1) return rows[0][0];
        return arr(rows, rr, cc); }
      case "bin": { const va = evalNode(n.a), vb = evalNode(n.b);
        const one = (x) => (x && x.__xlarray && x.rr === 1 && x.cc === 1 ? x.data[0][0] : x);
        return binop(n.op, one(va), one(vb)); }
      case "call": {
        const fn = F[n.name];
        if (!fn) return err("#NAME?");
        const raw = n.args.map((a) => a); // lazy: array args must not be flattened by evalNode
        const one = (v) => (v && v.__xlarray && v.rr === 1 && v.cc === 1 ? v.data[0][0] : v);
        /* Ranges arrive as arrays (functions flatten them); only 1x1 results collapse to a scalar. */
        const args = n.args.map((a) => one(evalNode(a)));
        return fn(...args);
      }
    }
    return err("#VALUE!");
  }
  function binop(op, a, b) {
    if (isErr(a)) return a; if (isErr(b)) return b;
    if ((a && a.__xlarray) || (b && b.__xlarray)) {
      const A = (a && a.__xlarray) ? a : null, B = (b && b.__xlarray) ? b : null;
      const rr = Math.max(A ? A.rr : 1, B ? B.rr : 1), cc = Math.max(A ? A.cc : 1, B ? B.cc : 1);
      const atCell = (x, i, j) => {
        if (!(x && x.__xlarray)) return (x === undefined ? null : x);   // scalar operand broadcasts unchanged
        if (x.rr === 1 && x.cc === 1) return x.data[0][0];
        if (x.rr === 1) return x.data[0][Math.min(j, x.cc - 1)];          // row vector broadcasts horizontally
        if (x.cc === 1) return x.data[Math.min(i, x.rr - 1)][0];           // column vector broadcasts vertically
        return x.data[Math.min(i, x.rr - 1)][Math.min(j, x.cc - 1)]; };
      const data = [];
      const left = (i, j) => (A ? atCell(A, i, j) : (a === undefined ? null : a));
      const right = (i, j) => (B ? atCell(B, i, j) : (b === undefined ? null : b));
      for (let i = 0; i < rr; i++) { const row = []; for (let j = 0; j < cc; j++) {
        const v = binop(op, left(i, j), right(i, j)); if (isErr(v)) return v; row.push(v); } data.push(row); }
      return arr(data, rr, cc);
    }
    if (op === "&") return toStr(a) + toStr(b);
    if (["=", "<>", "<", ">", "<=", ">="].includes(op)) {
      let x = a, y = b;
      if ((typeof x === "number" || x === null) && (typeof y === "string") ) { const n = Number(y); if (!isNaN(n)) y = n; }
      if ((typeof y === "number" || y === null) && (typeof x === "string") ) { const n = Number(x); if (!isNaN(n)) x = n; }
      const c = cmp(x, y);
      return op === "=" ? c === 0 : op === "<>" ? c !== 0 : op === "<" ? c < 0 : op === ">" ? c > 0 : op === "<=" ? c <= 0 : c >= 0;
    }
    let x = toNum(a), y = toNum(b);
    if (isErr(x)) x = (a === null || a === undefined || a === "") ? 0 : x;
    if (isErr(y)) y = (b === null || b === undefined || b === "") ? 0 : y;
    if (isErr(x)) return err("#VALUE!"); if (isErr(y)) return err("#VALUE!");
    switch (op) { case "+": return x + y; case "-": return x - y; case "*": return x * y;
      case "/": return y === 0 ? err("#DIV/0!") : x / y; case "^": return Math.pow(x, y); }
    return err("#VALUE!");
  }

  /* --------------------------------------------------------------- public API */
  function evalFormula(formula, opts = {}) {
    const t = tokenize(String(formula || ""));
    if (t.error) return { ok: false, error: t.error.__xlerr, value: null };
    const parsed = parse(t.tokens);
    if (parsed.error) return { ok: false, error: parsed.error.__xlerr || "#VALUE!", value: null };
    CTX = { get: opts.get || (() => err("#REF!")), getSheet: opts.getSheet, sheet: opts.sheet, today: opts.today || new Date() };
    let v;
    try { v = evalNode(parsed.ast); } catch (e) { return { ok: false, error: "#VALUE!", value: null, thrown: String(e && e.message || e) }; }
    const out = { ok: !isErr(v), value: isErr(v) ? null : (v && v.__xlarray ? v.data.map((r) => r.slice()) : v), error: isErr(v) ? v.__xlerr : null };
    if (v && v.reason) out.unsupported = v.reason;
    if (v && v.__xlarray) out.spill = { rows: v.rr, cols: v.cc };
    return out;
  }

  function datasetGrid(ds, opts = {}) {
    const fmt = (v, c) => {
      if (v === null || v === undefined) return "";
      if (c.fmt === "date" || c.t === "date") return (typeof v === "number") ? isoOf(v) : String(v);
      if (c.fmt === "date") return (typeof v === "number") ? isoOf(v) : String(v);
      if (c.t === "time" || c.fmt === "time") return typeof v === "number" ? hmsOf(v) : String(v);
      if (c.t === "pct") return typeof v === "number" ? (Math.round(v * 1e4) / 100) + "%" : String(v);
      if (typeof v === "number" && !Number.isInteger(v)) return String(Math.round(v * 100) / 100);
      return String(v);
    };
    return {
      id: ds.id, en: ds.en, ar: ds.ar,
      cols: ds.cols.map((c) => ({ ...c })),
      rows: ds.rows.map((r) => r.map((v, i) => fmt(v, ds.cols[i]))),
      raw: ds.rows
    };
  }
  const hmsOf = (dayFrac) => { const mins = Math.round(dayFrac * 1440); const h = Math.floor(mins / 60) % 24, m = mins % 60; return `${pad2(h)}:${pad2(m)}`; };

  function sheetResolver(map, activeSheet) {
    const single = map && !map.__multi && map.cols ? { [map.id || "Sheet1"]: map } : map;
    const getters = {}; for (const [k, d] of Object.entries(single || {})) getters[k.toLowerCase()] = cellsFromDataset(d);
    const def = getters[(activeSheet || Object.keys(getters)[0] || "").toLowerCase()];
    return { get: (r, c) => (def ? def(r, c) : err("#REF!")),
             getSheet: (name) => { const g = getters[String(name).toLowerCase().replace(/'!/g, "").replace(/'/g, "")]; return g || null; } };
  }
  function cellsFromDataset(ds, cellFormatMap = {}) {
    const get = (r, c) => {
      /* 1-based Excel coordinates: row 1 holds headers, data starts at row 2 */
      if (r < 1 || r > ds.rows.length + 1) return null;
      if (r === 1) return ds.cols[c] ? ds.cols[c].en : null;
      const row = ds.rows[r - 2];
      if (!row || c < 0 || c >= ds.cols.length) return null;
      const v = row[c];
      return v === undefined ? null : v;
    };
    return get;
  }

  function rangeOfColumns(ds, colKeys, rowStart = 2, rowEnd = null) {
    const idxs = colKeys.map((k) => ds.cols.findIndex((c) => c.k === k)).filter((i) => i >= 0);
    return idxs;
  }

  function describeError(errTok, ctx) {
    const info = ERR[errTok] || { ar: "خطأ في الصيغة.", en: "Formula error.", fix: [] };
    const hints = (ctx && ctx.hints) || [];
    return { code: errTok, ar: info.ar, en: info.en, fixes: info.fix.concat(hints) };
  }

  function contextHints(formula, ds) {
    const f = String(formula).toUpperCase(); const out = [];
    const need = (rx, msg) => { if (!rx.test(f)) out.push(msg); };
    if (/VLOOKUP\s*\([^,]+,[^,]+,\s*[^,]+\)\s*$/.test(f.trim())) out.push({ ar: "وسيط range_lookup غائب: بدون FALSE سيجري Excel بحثاً تقريبياً.", en: "range_lookup omitted → approximate match." });
    if (/VLOOKUP\s*\([^)]*\bTRUE\b/.test(f) && /ID|CODE|SKU|NO\b/.test(f)) out.push({ ar: "البحث عن نص/معرف لا يُستخدم معه TRUE.", en: "Do not use TRUE for text keys." });
    if (/SUMIF\s*\([^,]+,[^,]+,[^,]+,[^,]+\)/.test(f)) out.push({ ar: "SUMIF يقبل 3 وسائط فقط — استخدم SUMIFS للشروط المتعددة.", en: "SUMIF takes 3 args; use SUMIFS." });
    if (/VLOOKUP\s*\([^)]+,\s*\d+\s*,\s*FALSE\s*,/.test(f)) out.push({ ar: "عدد الوسائط في VLOOKUP هو 4 فقط.", en: "VLOOKUP has 4 arguments." });
    if (/^=/.test(f) === false) out.push({ ar: "لا تنسَ علامة = في بداية المعادلة.", en: "Formulas must start with =." });
    if (/؛/.test(f)) out.push({ ar: "الفاصلة العربية (؛) مقبولة، لكن الأسماء يجب أن تبقى إنجليزية.", en: "Arabic separators are accepted." });
    if (/\bTEXTJOIN\b/.test(f) && !/,"/.test(f)) out.push({ ar: "TEXTJOIN:Delimiter أول وسيط هو الفاصل.", en: "TEXTJOIN's first argument is the delimiter." });
    return out;
  }

  function functionsUsed(formula) {
    const names = new Set(); const src = String(formula);
    const rx = /([A-Za-z][A-Za-z0-9_.]{0,20})\s*\(/g; let m;
    while ((m = rx.exec(src))) names.add(m[1].toUpperCase());
    return [...names].filter((n) => F[n] || true);
  }

  /* grading: value compare with Excel-ish tolerance, plus required/forbidden functions */
  function validate({ formula, expected, ds, cell, require, forbid, tolerance, mode = "value" }) {
    const res = evalFormula(formula, { get: ds ? cellsFromDataset(ds) : undefined });
    const used = functionsUsed(formula);
    const report = { ok: false, score: 0, computed: res.ok ? res.value : null, error: res.error, usedFunctions: used, notes: [] };
    if (res.unsupported) { report.unsupported = res.unsupported; report.notes.push("simulator-limitation"); }
    if (require && require.length) { const miss = require.filter((f) => !used.includes(f.toUpperCase())); if (miss.length) { report.missingFunctions = miss; report.notes.push("missing-functions"); } }
    if (forbid && forbid.length) { const hit = forbid.filter((f) => used.includes(f.toUpperCase())); if (hit.length) { report.forbiddenUsed = hit; report.notes.push("forbidden-functions"); } }
    if (res.error) { report.reportError = describeError(res.error); report.notes.push("formula-error"); return { ...report, score: 0 }; }
    const close = (a, b) => {
      const tol = tolerance === undefined ? 0.011 : tolerance;
      if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= Math.max(tol, Math.abs(b) * 1e-6);
      return toStr(a) === toStr(b);
    };
    let valueOk = true;
    if (expected !== undefined) {
      if (Array.isArray(expected) && Array.isArray(res.value)) {
        valueOk = expected.every((row, i) => row === undefined || res.value[i] === undefined || row.every((v, j) => v === undefined || close(res.value[i][j], v)));
      } else if (res.value && res.value.__xlarray) valueOk = close(res.value.data[0][0], expected);
      else valueOk = close(res.value, expected);
    }
    report.valueMatched = valueOk;
    if (!valueOk) report.notes.push("value-mismatch");
    if (report.missingFunctions) report.notes.push("wrong-approach");
    const ok = valueOk && !report.missingFunctions && !report.forbiddenUsed;
    report.ok = ok;
    report.score = ok ? 100 : valueOk ? 70 : report.missingFunctions ? 35 : 0;
    report.feedbackAr = ok ? "أحسنت — الصيغة صحيحة والنتيجة مطابقة." : valueOk ? "النتيجة صحيحة لكن استخدم الدوال المطلوبة في التمرين." : report.forbiddenUsed ? "تجنّب الدوال المُستبعَدة في هذا التمرين." : "النتيجة لا تطابق المتوقع — راجع الخطوة 4.";
    report.feedbackEn = ok ? "Correct formula and matching result." : valueOk ? "Result matches; use the required function(s)." : report.forbiddenUsed ? "Avoid the disallowed function(s)." : "Result does not match — revisit step 4.";
    return report;
  }

  /* ---- batch 3: trigonometric helpers, real statistical & matrix functions ---- */
  const _trig1 = (f) => MAP1((x) => { const t = toNum(x); if (isErr(t)) return t; const v = f(t * Math.PI / 180); return Math.abs(v) < 1e-14 ? 0 : v; });
  F.COT = _trig1((x) => 1 / Math.tan(x));
  F.SEC = _trig1((x) => 1 / Math.cos(x));
  F.CSC = _trig1((x) => 1 / Math.sin(x));
  F.COTH = (x) => { const t = toNum(x); const e = Math.exp(2 * t); return (e + 1) / (e - 1); };
  F.SECH = (x) => 2 / (Math.exp(toNum(x)) + Math.exp(-toNum(x)));
  F.CSCH = (x) => { const t = toNum(x); if (t === 0) return err("#NUM!"); return 2 / (Math.exp(t) - Math.exp(-t)); };
  F.ACOSH = MAP1((x) => { const t = toNum(x); if (t < 1) return err("#NUM!"); return Math.log(t + Math.sqrt(t * t - 1)); });
  F.ASINH = MAP1((x) => { const t = toNum(x); return Math.log(t + Math.sqrt(t * t + 1)); });
  F.ACOTH = MAP1((x) => { const t = toNum(x); if (Math.abs(t) <= 1) return err("#NUM!"); return 0.5 * Math.log((t + 1) / (t - 1)); });
  F.ASIN = MAP1((x) => { const t = toNum(x); if (t < -1 || t > 1) return err("#NUM!"); return Math.asin(t) * 180 / Math.PI; });
  F.ACOS = MAP1((x) => { const t = toNum(x); if (t < -1 || t > 1) return err("#NUM!"); return Math.acos(t) * 180 / Math.PI; });
  F.QUOTIENT = (a, b) => { const x = toNum(a), y = toNum(b); if (isErr(x) || isErr(y)) return err("#VALUE!"); if (y === 0) return err("#DIV/0!"); return Math.trunc(x / y); };
  F.GESTEP = (a, b = 0) => ((toNum(a) >= toNum(b)) ? 1 : 0);
  F.COMBINA = (n, k) => { const N = toNum(n), K = toNum(k); if (N < 0 || K < 0 || N !== Math.trunc(N) || K !== Math.trunc(K)) return err("#NUM!"); const f = (m) => { let t = 1; for (let i = 2; i <= m; i++) t *= i; return t; }; if (K === 0) return 1; return f(N + K - 1) / (f(K) * f(N - 1)); };
  F.PERMUTATIONA = (n, k) => { const N = toNum(n), K = toNum(k); if (N < 0 || K < 0 || N !== Math.trunc(N) || K !== Math.trunc(K)) return err("#NUM!"); return K === 0 ? 1 : N ** K; };
  F.TYPE = (v) => (typeof v === "number" ? 1 : typeof v === "string" ? 2 : typeof v === "boolean" ? 4 : (v && v.__xlerr) ? 16 : (v && v.__xlarray) ? 64 : 1);
  F.SHEETS = () => (CTX.sheetNames ? CTX.sheetNames.length : 1);
  F.SHEET = () => (CTX.sheetNames ? (CTX.sheetNames.indexOf(CTX.sheet) + 1) || 1 : 1);
  const _lg = (t) => { const g = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5]; let x = t, y = t, tmp = x + 5.5; tmp -= (x + 0.5) * Math.log(tmp); let ser = 1.000000000190015; for (let j = 0; j < 6; j++) ser += g[j] / ++y; return -tmp + Math.log(2.5066282746310005 * ser / x); };
  F.GAMMA = (x) => { const t = toNum(x); if (t <= 0 && t === Math.trunc(t)) return err("#NUM!"); return Math.exp(_lg(t)); };
  F.GAMMALN = (x) => { const t = toNum(x); if (t <= 0) return err("#NUM!"); return _lg(t); };
  F.GAMMALN.PRECISE = F.GAMMALN;
  F["GAMMA.DIST"] = (x, a, b, cum) => { const X = toNum(x), A = toNum(a), B = toNum(b); if (X < 0 || A <= 0 || B <= 0) return err("#NUM!"); return cum === FALSE_ || toBool(cum) === false ? _gamPdf(X, A, B) : _gamCdf(X, A, B); };
  F["GAMMA.INV"] = (p, a, b) => { const P = toNum(p), A = toNum(a), B = toNum(b); if (P <= 0 || P >= 1 || A <= 0 || B <= 0) return err("#NUM!"); let lo = 1e-9, hi = Math.max(50, A * B * 50); for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2; if (_gamCdf(m, A, B) < P) lo = m; else hi = m; } return (lo + hi) / 2; };
  F.CORREL = (a, b) => { const A = numList(flatten([a]), false), B = numList(flatten([b]), false); if (isErr(A) || isErr(B)) return err("#N/A"); if (!A.length || A.length !== B.length) return err("#N/A"); return _cov(A, B, 1) / (Math.sqrt(_cov(A, A, 1)) * Math.sqrt(_cov(B, B, 1))); };
  F["COVARIANCE.P"] = (a, b) => { const A = numList(flatten([a]), false), B = numList(flatten([b]), false); if (isErr(A) || isErr(B)) return err("#N/A"); if (!A.length || A.length !== B.length) return err("#N/A"); return _cov(A, B, 0); };
  F.COVAR = F["COVARIANCE.P"];
  F["SKEW.P"] = (a) => { const X = numList(flatten([a]), false); if (isErr(X)) return X; const n = X.length; if (n < 2) return err("#DIV/0!"); const m = X.reduce((p, c) => p + c, 0) / n; const s = Math.sqrt(X.reduce((p, c) => p + (c - m) ** 2, 0) / n); if (!s) return err("#DIV/0!"); return X.reduce((p, c) => p + ((c - m) / s) ** 3, 0) / n; };
  F.AVEDEV = (a) => { const X = numList(flatten([a]), false); if (isErr(X)) return X; if (!X.length) return err("#DIV/0!"); const m = X.reduce((p, c) => p + c, 0) / X.length; return X.reduce((p, c) => p + Math.abs(c - m), 0) / X.length; };
  F.DEVSQ = (a) => { const X = numList(flatten([a]), false); if (isErr(X)) return X; const m = X.reduce((p, c) => p + c, 0) / (X.length || 1); return X.reduce((p, c) => p + (c - m) ** 2, 0); };
  F.STANDARDIZE = (x, m, s) => { const X = toNum(x), M = toNum(m), S = toNum(s); if (isErr(X) || isErr(M) || isErr(S)) return err("#VALUE!"); if (S <= 0) return err("#N/A"); return (X - M) / S; };
  F["PERCENTRANK.INC"] = (rng, k) => _prank(rng, k, true);
  F["PERCENTRANK.EXC"] = (rng, k) => _prank(rng, k, false);
  F.PERCENTRANK = F["PERCENTRANK.INC"];
  F["MODE.MULT"] = (a) => { const X = numList(flatten([a]), false); if (!X.length) return err("#N/A");
    const c = new Map(); for (const v of X) c.set(v, (c.get(v) || 0) + 1);
    let best = 0; for (const n of c.values()) best = Math.max(best, n);
    /* all values equally frequent (best === 1): Excel returns the first value, not an error */
    const vals = best > 1 ? [...c.entries()].filter(([, n]) => n === best).map(([v]) => v) : [X[0]];
    return arr(vals.map((v) => [v]), vals.length, 1); };
  F["MODE.SNGL"] = (a) => { const r = F["MODE.MULT"](a); return isErr(r) ? r : r.data[0][0]; };
  F["T.DIST"] = (x, df, tails) => (toBool(tails) ? F["T.DIST.2T"](Math.abs(x), df) : 1 - F["T.DIST.RT"](x, df));
  F["T.DIST.RT"] = (x, df) => _studentQ(toNum(x), toNum(df));
  F["T.DIST.2T"] = (x, df) => _studentQ(Math.abs(toNum(x)), toNum(df)) * 2;
  F["T.INV"] = (p, df) => _studentP(toNum(p), toNum(df));
  F["T.INV.2T"] = (p, df) => _studentP(Math.max(0, Math.min(1, 1 - (toNum(p) || 0) / 2)), toNum(df));
  F["F.DIST"] = (x, d1, d2, cum) => (toBool(cum) ? _fCdf(toNum(x), toNum(d1), toNum(d2)) : _fTail(toNum(x), toNum(d1), toNum(d2)));
  F["F.DIST.RT"] = (x, d1, d2) => _fTail(toNum(x), toNum(d1), toNum(d2));
  F["F.INV.RT"] = (p, d1, d2) => _fTailQ(toNum(p), toNum(d1), toNum(d2));
  F["F.INV"] = (p, d1, d2) => _fTailQ(1 - toNum(p), toNum(d1), toNum(d2));
  F["F.TEST"] = (a, b) => { const A = numList(flatten([a]), false), B = numList(flatten([b]), false); if (A.length < 2 || B.length < 2) return err("#N/A"); const v1 = _cov(A, A, 1), v2 = _cov(B, B, 1); const Fv = v1 / v2; const x = Fv > 1 ? Fv : 1 / Fv; const n1 = Fv > 1 ? A.length - 1 : B.length - 1, n2 = Fv > 1 ? B.length - 1 : A.length - 1; return 2 * Math.min(1, _fTail(x, n1, n2)); };
  F.FTEST = F["F.TEST"];
  F["CHISQ.DIST"] = (x, df, cum) => (toBool(cum) ? _gamCdf(toNum(x), toNum(df) / 2, 2) : _gamPdf(toNum(x), toNum(df) / 2, 2));
  F["CHISQ.DIST.RT"] = (x, df) => 1 - _gamCdf(toNum(x), toNum(df) / 2, 2);
  F["CHISQ.INV"] = (p, df) => _gamQ(toNum(p), toNum(df) / 2, 2);
  F["CHISQ.INV.RT"] = (p, df) => _gamQ(1 - toNum(p), toNum(df) / 2, 2);
  F.CHIDIST = F["CHISQ.DIST.RT"]; F.CHIINV = F["CHISQ.INV.RT"];
  F["CHISQ.TEST"] = (act, exp) => { const A = flatten([act]).filter((v) => typeof v === "number"), E = flatten([exp]).filter((v) => typeof v === "number"); if (!A.length || A.length !== E.length) return err("#N/A"); let x = 0; for (let i = 0; i < A.length; i++) { if (!E[i]) return err("#DIV/0!"); x += (A[i] - E[i]) ** 2 / E[i]; } return 1 - _gamCdf(x, (A.length - 1) / 2, 2); };
  F["COVARIANCE.S"] = (a, b) => { const A = numList(flatten([a]), false), B = numList(flatten([b]), false); if (isErr(A) || isErr(B)) return err("#N/A"); if (A.length < 2 || A.length !== B.length) return err("#N/A"); return _cov(A, B, 1); };
  F.PEARSON = (a, b) => F.CORREL(a, b);
  F.RSQ = (a, b) => { const c = F.CORREL(a, b); return isErr(c) ? c : c * c; };
  F.INTERCEPT = (a, b) => { const Y = numList(flatten([a]), false), X = numList(flatten([b]), false); if (isErr(Y) || isErr(X)) return err("#N/A"); const n = X.length; if (n < 2) return err("#DIV/0!"); const mx = X.reduce((p, c) => p + c, 0) / n, my = Y.reduce((p, c) => p + c, 0) / n; let num = 0, den = 0; for (let i = 0; i < n; i++) { num += (X[i] - mx) * (Y[i] - my); den += (X[i] - mx) ** 2; } if (!den) return err("#DIV/0!"); const s = num / den; return my - s * mx; };
  F.STEYX = (a, b) => { const Y = numList(flatten([a]), false), X = numList(flatten([b]), false); const n = X.length; if (n < 3) return err("#N/A"); const s = F.SLOPE(Y, X), i0 = F.INTERCEPT(Y, X); if (isErr(s) || isErr(i0)) return err("#N/A"); let ss = 0; for (let k = 0; k < n; k++) ss += (Y[k] - (s * X[k] + i0)) ** 2; return Math.sqrt(ss / (n - 2)); };
  F["FORECAST.LINEAR"] = F.FORECAST;
  F.SKEW = (a) => { const X = numList(flatten([a]), false); const n = X.length; if (n < 3) return err("#DIV/0!"); const m = X.reduce((p, c) => p + c, 0) / n; const sd = Math.sqrt(_cov(X, X, 1)); if (!sd) return err("#DIV/0!"); return n / ((n - 1) * (n - 2)) * X.reduce((p, c) => p + ((c - m) / sd) ** 3, 0); };
  F.KURT = (a) => { const X = numList(flatten([a]), false); const n = X.length; if (n < 4) return err("#DIV/0!"); const m = X.reduce((p, c) => p + c, 0) / n; const sd = Math.sqrt(_cov(X, X, 1)); if (!sd) return err("#DIV/0!"); const s4 = X.reduce((p, c) => p + ((c - m) / sd) ** 4, 0); return n * (n + 1) / ((n - 1) * (n - 2) * (n - 3)) * s4 - 3 * (n - 1) ** 2 / ((n - 2) * (n - 3)); };
  F.ERF = (x) => _erf1(toNum(x));
  F["ERF.PRECISE"] = F.ERF;
  F.ERFC = (x) => 1 - _erf1(toNum(x));
  F.FISHER = (x) => { const t = toNum(x); if (t <= -1 || t >= 1) return err("#NUM!"); return 0.5 * Math.log((1 + t) / (1 - t)); };
  F.FISHERINV = (y) => { const t = 2 * toNum(y); return (Math.exp(t) - 1) / (Math.exp(t) + 1); };
  F.GAUSS = (z) => _stdCdf(toNum(z)) - 0.5;
  F.PHI = (z) => Math.exp(-(toNum(z) ** 2) / 2) / Math.sqrt(2 * Math.PI);
  F.PROB = (xr, ps, lo, hi) => { const X = numList(flatten([xr]), false), P = numList(flatten([ps]), false); const L = toNum(lo), H = hi === undefined ? L : toNum(hi); let s = 0, tot = P.reduce((a, b) => a + b, 0); for (let i = 0; i < X.length; i++) if (X[i] >= L && X[i] <= H) s += P[i]; return tot ? s / tot : 0; };
  F.CORREL_ALIAS = undefined; delete F.CORREL_ALIAS;
  F["BETA.INV"] = (p, a, b, A = 0, B = 1) => _betaInv(toNum(p), toNum(a), toNum(b), toNum(A), toNum(B));
  F.BETAINV = F["BETA.INV"];
  F["BETA.DIST"] = (x, a, b, cum, A = 0, B = 1) => { const X = (toNum(x) - toNum(A)) / (toNum(B) - toNum(A)); return toBool(cum) ? _betaCdf(X, toNum(a), toNum(b)) : _betaPdf(X, toNum(a), toNum(b)) / (toNum(B) - toNum(A)); };
  F.BETADIST = (x, a, b) => _betaCdf(toNum(x), toNum(a), toNum(b));
  F["BINOM.DIST.RANGE"] = (tr, su, f, t) => { const n = toNum(tr), p = toNum(su) / toNum(tr); const k1 = toNum(f), k2 = t === undefined ? k1 : toNum(t); let s = 0; for (let k = k1; k <= k2; k++) s += _nCr(n, k) * p ** k * (1 - p) ** (n - k); return s; };
  F["BINOM.INV"] = (tr, su, a) => { const n = toNum(tr), p = toNum(su), A = toNum(a); let cum = 0; for (let k = 0; k <= n; k++) { cum += _nCr(n, k) * p ** k * (1 - p) ** (n - k); if (cum >= A) return k; } return n; };
  F.CRITBINOM = F["BINOM.INV"];
  F["NEGBINOM.DIST"] = (f, t, p, cum) => { const K = toNum(f), N = toNum(t), P = toNum(p); const pmf = _nCr(K + N - 1, N - 1) * P ** N * (1 - P) ** K; if (toBool(cum)) { let s = 0; for (let i = 0; i <= K; i++) s += _nCr(i + N - 1, N - 1) * P ** N * (1 - P) ** i; return s; } return pmf; };
  F.NEGBINOMDIST = (f, t, p) => F["NEGBINOM.DIST"](f, t, p, true);
  F["LOGINV"] = (p, mu, sd) => { const P = toNum(p); if (P <= 0 || P >= 1) return err("#NUM!"); return Math.exp(toNum(mu) + toNum(sd) * _stdInv(P)); };
  F["LOGNORM.INV"] = F.LOGINV;
  F["LOGNORM.DIST"] = (x, mu, sd, cum) => { const X = toNum(x); if (X <= 0) return err("#FIND/0!"); return toBool(cum) ? _stdCdf((Math.log(X) - toNum(mu)) / toNum(sd)) : Math.exp(-((Math.log(X) - toNum(mu)) ** 2) / (2 * toNum(sd) ** 2)) / (X * toNum(sd) * Math.sqrt(2 * Math.PI)); };
  F.LOGNORMDIST = (x, mu, sd) => F["LOGNORM.DIST"](x, mu, sd, true);
  F["NORM.INV"] = (p, mu, sd) => { const P = toNum(p); if (P <= 0 || P >= 1) return err("#NUM!"); return toNum(mu) + toNum(sd) * _stdInv(P); };
  F["NORM.S.INV"] = (p) => { const P = toNum(p); if (P <= 0 || P >= 1) return err("#NUM!"); return _stdInv(P); };
  F.NORMSINV = F["NORM.S.INV"]; F.NORMINV = F["NORM.INV"];
  F["NORM.DIST"] = (x, mu, sd, cum) => (toBool(cum) ? _stdCdf((toNum(x) - toNum(mu)) / toNum(sd)) : Math.exp(-((toNum(x) - toNum(mu)) ** 2) / (2 * toNum(sd) ** 2)) / (toNum(sd) * Math.sqrt(2 * Math.PI)));
  F["NORM.S.DIST"] = (z, cum) => (toBool(cum) ? _stdCdf(toNum(z)) : Math.exp(-(toNum(z) ** 2) / 2) / Math.sqrt(2 * Math.PI));
  F.NORMSDIST = (z) => _stdCdf(toNum(z)); F.NORMDIST = (x, m, s, c) => F["NORM.DIST"](x, m, s, c);
  F["POISSON.DIST"] = (x, mean, cum) => { const k = Math.trunc(toNum(x)), L = toNum(mean); if (k < 0 || L <= 0) return err("#NUM!"); const pmf = Math.exp(-L + k * Math.log(L) - _lg(k + 1)); if (!toBool(cum)) return pmf; let s = 0; for (let i = 0; i <= k; i++) s += Math.exp(-L + i * Math.log(L || 1e-300) - _lg(i + 1)); return Math.min(1, s); };
  F.POISSON = (x, mean, cum) => F["POISSON.DIST"](x, mean, cum);
  F["EXPON.DIST"] = (x, lambda, cum) => (toBool(cum) ? 1 - Math.exp(-toNum(lambda) * toNum(x)) : toNum(lambda) * Math.exp(-toNum(lambda) * toNum(x)));
  F.EXPONDIST = (x, l, c) => F["EXPON.DIST"](x, l, c);
  F["WEIBULL.DIST"] = (x, a, b, cum) => { const X = toNum(x); if (X < 0 || toNum(a) <= 0 || toNum(b) <= 0) return err("#NUM!"); return toBool(cum) ? 1 - Math.exp(-((X / toNum(b)) ** toNum(a))) : (toNum(a) / toNum(b)) * (X / toNum(b)) ** (toNum(a) - 1) * Math.exp(-((X / toNum(b)) ** toNum(a))); };
  F.WEIBULL = (x, a, b) => 1 - Math.exp(-((toNum(x) / toNum(b)) ** toNum(a)));
  F["HYPGEOM.DIST"] = (ss, ns, sf, np, cum) => { const pmf = (k) => _nCr(sf, k) * _nCr(np - sf, ns - k) / _nCr(np, ns); if (!toBool(cum)) return pmf(toNum(ss)); let s = 0; for (let k = 0; k <= toNum(ss); k++) s += pmf(k); return s; };
  F.HYPGEOMDIST = (ss, ns, sf, np) => F["HYPGEOM.DIST"](ss, ns, sf, np, true);
  F["BINOM.DIST"] = (s, t, p, cum) => { const n = toNum(t), k = toNum(s), P = toNum(p); const one = _nCr(n, k) * P ** k * (1 - P) ** (n - k); if (!toBool(cum)) return one; let s2 = 0; for (let i = 0; i <= k; i++) s2 += _nCr(n, i) * P ** i * (1 - P) ** (n - i); return s2; };
  F.BINOMDIST = (s, t, p) => { const n = toNum(t), k = toNum(s), P = toNum(p); let s2 = 0; for (let i = 0; i <= k; i++) s2 += _nCr(n, i) * P ** i * (1 - P) ** (n - i); return s2; };
  F["CONFIDENCE.NORM"] = (a, sd, n) => toNum(a) > 0 ? toNum(sd) * 2 * _stdInv(1 - toNum(a) / 2) / Math.sqrt(toNum(n)) : err("#NUM!");
  F.CONFIDENCE = F["CONFIDENCE.NORM"];
  F["CONFIDENCE.T"] = (a, sd, n) => toNum(sd) * 2 * _studentP(1 - toNum(a) / 2, toNum(n) - 1) / Math.sqrt(toNum(n));
  F["T.TEST"] = (a, b, tails, type) => { const A = numList(flatten([a]), false), B = numList(flatten([b]), false); const na = A.length, nb = B.length; const ma = A.reduce((p, c) => p + c, 0) / na, mb = B.reduce((p, c) => p + c, 0) / nb; const va = _cov(A, A, 1), vb = _cov(B, B, 1); const t = Math.abs(ma - mb) / Math.sqrt(va / na + vb / nb); const df = (va / na + vb / nb) ** 2 / ((va / na) ** 2 / (na - 1) + (vb / nb) ** 2 / (nb - 1)); return Math.min(1, _studentQ(t, df) * (toBool(tails) ? 2 : 1)); };
  F.TTEST = F["T.TEST"];
  /* RSQ / STEYX / INTERCEPT companions of LINEST (were stubs) */
  F["Z.TEST"] = (rng, x, sig) => { const A = numList(flatten([rng]), false); const mu = A.reduce((p, c) => p + c, 0) / A.length; const s = sig === undefined ? Math.sqrt(_cov(A, A, 1)) : toNum(sig); return 1 - _stdCdf((x - mu) / (s / Math.sqrt(A.length))); };
  F.LINEST = (y, x) => { const Y = numList(flatten([y]), false), X = numList(flatten([x]), false); const s = F.SLOPE(Y, X), i0 = F.INTERCEPT(Y, X); const mx = X.reduce((p, c) => p + c, 0) / X.length, my = Y.reduce((p, c) => p + c, 0) / Y.length; const sst = Y.reduce((p, c) => p + (c - my) ** 2, 0); const sse = Y.reduce((p, c, k) => p + (c - (s * X[k] + i0)) ** 2, 0); return arr([[s, i0], [Math.max(0, 1 - sse / (sst || 1)), 0]], 2, 2); };
  F.LOGEST = (y, x) => { const L = F.LINEST(flatten([y]).map((v) => (typeof v === "number" && v > 0 ? Math.log(v) : null)), x); return L; };
  F.TREND = (knownY, knownX, newX) => { const Y = numList(flatten([knownY]), false); const X = knownX ? numList(flatten([knownX]), false) : Y.map((_, i) => i + 1); const s = F.SLOPE(Y, X), i0 = F.INTERCEPT(Y, X); const list = newX ? flatten([newX]) : X.map((_, i) => i + Y.length + 1); return arr(list.map((v) => [s * toNum(v) + i0]), list.length, 1); };
  F.GROWTH = (knownY, knownX, newX) => { const L = F.TREND(flatten([knownY]).map((v) => (v > 0 ? Math.log(v) : 1)), knownX, newX); return arr(L.data.map((r) => [Math.exp(r[0])]), L.rr, 1); };
  F.MDETERM = (m) => { const A = (m && m.__xlarray ? m.data : m).map((r) => r.slice()); const n = A.length; if (!n || A.some((r) => r.length !== n)) return err("#VALUE!"); return _det(A); };
  F.MINVERSE = (m) => { const A = (m && m.__xlarray ? m.data : [[m]]).map((r) => r.slice()); const n = A.length; if (!n || A.some((r) => r.length !== n)) return err("#VALUE!"); if (Math.abs(_det(A)) < 1e-12) return err("#NUM!");
    const I = A.map((_, i) => A[0].map((__, j) => (i === j ? 1 : 0))); const M = A.map((r, i) => r.concat(I[i]));
    for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r; [M[i], M[p]] = [M[p], M[i]];
      const piv = M[i][i]; for (let c = 0; c < 2 * n; c++) M[i][c] /= piv;
      for (let r = 0; r < n; r++) { if (r === i) continue; const f = M[r][i]; for (let c = 0; c < 2 * n; c++) M[r][c] -= f * M[i][c]; } }
    return arr(M.map((r) => r.slice(n).map((v) => -v * -1 * (r.length ? 1 : 1))), n, n); };
  F.MUNIT = (n, d = 1) => { const N = toNum(n); const dim = N * d; return arr(Array.from({ length: dim }, (_, i) => Array.from({ length: dim }, (_, j) => (i === j ? 1 : 0))), dim, dim); };
  F.MMULT = F.MMULT || ((a, b) => { const A = (a && a.__xlarray ? a.data : [[a]]), B = (b && b.__xlarray ? b.data : [[b]]); const n = A.length, m = B[0].length, k = B.length; const out = []; for (let i = 0; i < n; i++) { const row = []; for (let j = 0; j < m; j++) { let s = 0; for (let t = 0; t < k; t++) s += toNum(A[i][t]) * toNum(B[t][j]); row.push(s); } out.push(row); } return arr(out, n, m); });
  F.WRAPROWS = (a, n, pad) => { const v = flatten([a]); const N = toNum(n); if (N <= 0) return err("#VALUE!"); const rows = []; for (let i = 0; i < v.length; i += N) { const r = v.slice(i, i + N); while (r.length < N) r.push(pad === undefined ? "#N/A" : pad); if (r.length === N) rows.push(r); } return arr(rows, rows.length, N); };
  F.WRAPCOLS = (a, n, pad) => { const v = flatten([a]); const N = toNum(n); if (N <= 0) return err("#VALUE!"); const cols = []; for (let i = 0; i < v.length; i += N) { const c = v.slice(i, i + N); while (c.length < N) c.push(pad === undefined ? "#N/A" : pad); if (c.length === N) cols.push(c); } const out = Array.from({ length: N }, (_, r) => cols.map((c) => c[r])); return arr(out, N, cols.length); };
  F.CHOOSEROWS = (a, ...idx) => { const A = (a && a.__xlarray ? a.data : [[a]]); const picked = []; for (const raw of flatten([idx.length === 1 && Array.isArray(idx[0]) ? idx[0] : idx])) { let i = toNum(raw); if (isErr(i)) return i; i = i > 0 ? i - 1 : A.length + i; if (i < 0 || i >= A.length) return err("#VALUE!"); picked.push(A[i].slice()); } return arr(picked, picked.length, picked[0] ? picked[0].length : 1); };
  F.EXPAND = (a, r, c, pad) => { const A = (a && a.__xlarray ? a.data : [[a]]); const R = toNum(r), C = toNum(c); if (R < A.length || C < (A[0] || []).length) return err("#VALUE!"); const out = Array.from({ length: R }, (_, i) => Array.from({ length: C }, (_, j) => (i < A.length && j < (A[i] || []).length) ? A[i][j] : (pad === undefined ? 0 : pad))); return arr(out, R, C); };
  F["ISO.CEILING"] = MAP1((x, s = 1) => { const n = toNum(x), sg = toNum(s) || 1; return Math.ceil(n / sg - 1e-12) * Math.abs(sg); });
  F["CEILING.PRECISE"] = F["ISO.CEILING"];
  F["FLOOR.PRECISE"] = MAP1((x, s = 1) => { const n = toNum(x), sg = Math.abs(toNum(s) || 1); return Math.floor(n / sg + 1e-12) * sg; });
  F.MAXA = (a, ...rest) => { const v = collect([a, ...rest]).map(_anyNum); return Math.max(...v); };
  F.MINA = (a, ...rest) => { const v = collect([a, ...rest]).map(_anyNum); return Math.min(...v); };
  F.AVERAGEA = (a, ...rest) => { const v = collect([a, ...rest]).map(_anyNum); return v.reduce((p, c) => p + c, 0) / v.length; };
  F.RANDARRAY = (r = 1, c = 1) => arr(Array.from({ length: toNum(r) }, () => Array.from({ length: toNum(c) }, () => Math.random())), toNum(r), toNum(c));
  F.RAND = F.RAND || (() => Math.random());
  F.ACOT = (x) => { const t = toNum(x); return (Math.atan2(1, t)) * 180 / Math.PI; };
  F.ATANH = (x) => { const t = toNum(x); if (t <= -1 || t >= 1) return err("#NUM!"); return 0.5 * Math.log((1 + t) / (1 - t)); };
  F["GAMMALN.PRECISE"] = (x) => { const t = toNum(x); if (t <= 0) return err("#NUM!"); return _lg(t); };
  F.VARA = (a, ...rest) => { const v = collect([a, ...rest]).map(_anyNum); const n = v.length; if (n < 2) return err("#DIV/0!"); const m = v.reduce((p, c) => p + c, 0) / n; return v.reduce((p, c) => p + (c - m) ** 2, 0) / (n - 1); };
  F.VARPA = (a, ...rest) => { const v = collect([a, ...rest]).map(_anyNum); const n = v.length; if (!n) return err("#DIV/0!"); const m = v.reduce((p, c) => p + c, 0) / n; return v.reduce((p, c) => p + (c - m) ** 2, 0) / n; };
  F.STDEVPA = (a, ...rest) => { const r = F.VARPA(a, ...rest); return isErr(r) ? r : Math.sqrt(r); };
  F.AREAS = (r) => { if (r && r.__xlareas) return r.n; return 1; };
  F.ISOMITTED = (v) => v === undefined || (typeof v === "string" && v === "#ISOMITTED!") ? true : false;
  F.TRIMRANGE = (r) => { const A = (r && r.__xlarray ? r.data : [[r]]); let top = 0, bot = A.length - 1; const blank = (row) => !row || row.every((c) => c === null || c === undefined || c === "");
    while (top <= bot && blank(A[top])) top++; while (bot >= top && blank(A[bot])) bot--;
    if (top > bot) return arr([[null]], 1, 1); return arr(A.slice(top, bot + 1), bot - top + 1, A[0].length); };

  return { evalFormula, validate, datasetGrid, cellsFromDataset, sheetResolver, describeError, contextHints, functionsUsed, F, xlRound, isoOf, hmsOf, date2ser, ser2date, ERR, isErr, err, cmp, toNum, toStr, toBool };
});
