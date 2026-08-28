/* =============================================================================
   Excel Function Academy — front end (zero dependencies, works offline)
   Vanilla DOM + a 30-line reactive store. The same `evalFormula` from
   engine/excelEngine.cjs grades exercises here and in the Node/Express backend,
   so an answer can never be "correct in the browser, wrong on the server".
   ============================================================================= */
(function () {
"use strict";

/* ---------------------------------------------------------------- data boot */
var XA = window.XA || null, ready = false;
function fetchJSON(u) { return fetch(u).then(function (r) { return r.json(); }); }
function boot(done) {
  if (XA && XA.catalog) { done(); return; }
  if (!XA) window.XA = XA = {};
  var keys = ["catalog", "categories", "functions", "exercises", "lesson-manifest", "lesson-meta", "videos", "datasets"];
  Promise.all(keys.map(function (k) { return fetchJSON("data/" + k + ".json"); })).then(function (vals) {
    XA = {}; keys.forEach(function (k, i) { XA[k.replace(/-(\w)/g, function (m, c) { return c.toUpperCase(); })] = vals[i]; });
    var s = document.createElement("script"); s.src = "engine.js"; s.onload = done; document.body.appendChild(s);
  }).catch(function (e) {
    document.getElementById("app").innerHTML =
      '<div style="padding:40px;font:16px system-ui">Failed to load data files: ' + e + "</div>";
  });
}
function eng() { return window.ExcelEngine || XA.engine; }

/* ------------------------------------------------------------------ helpers */
function h(tag, props) {
  var n = document.createElement(tag); props = props || {};
  var kids = Array.prototype.slice.call(arguments, 2);
  for (var k in props) {
    var v = props[k];
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "html") n.innerHTML = v;
    else if (k === "text") n.textContent = v;
    else if (k === "style") n.setAttribute("style", v);
    else if (k.slice(0, 2) === "on") n.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "dataset") { for (var d in v) n.dataset[d] = v[d]; }
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (var i = 0; i < kids.length; i++) add(n, kids[i]);
  return n;
}
function add(n, c) {
  /* variadic: add(node, child, child, …) — and a child may be an array (or contain nulls). */
  for (var a = 1; a < arguments.length; a++) one(n, arguments[a]);
  function one(node, c) {
    if (c === null || c === undefined || c === false || c === "") return;
    if (Array.isArray(c)) { for (var q = 0; q < c.length; q++) one(node, c[q]); return; }
    node.appendChild(typeof c === "object" && c.nodeType ? c : node.ownerDocument.createTextNode(String(c)));
  }
}
function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); return n; }
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
  return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
function colLetter(i) { var s = ""; i++; while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = (i - m - 1) / 26; } return s; }
function fmtVal(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return String(Math.round(v * 1e9) / 1e9);
  if (Array.isArray(v)) return v.map(fmtVal).join("  |  ");
  return String(v);
}
function debounce(fn, ms) { var t; return function () { var a = arguments, s = this; clearTimeout(t); t = setTimeout(function () { fn.apply(s, a); }, ms || 120); }; }

/* -------------------------------------------------------------------- store */
var KEY = "excelAcademy.v1";
var state = null, subs = [];
function defaults() {
  return { lang: "ar", theme: "dark", level: 0, user: null, favs: [], recents: [], seen: {},
           lessons: {}, exercises: {}, reminders: { on: false, time: "19:30", last: "" },
           overrides: {}, note: "" };
}
function load() {
  try { var raw = JSON.parse(localStorage.getItem(KEY) || "{}"); var d = defaults();
    for (var k in d) if (raw[k] !== undefined) d[k] = raw[k];
    return d; } catch (e) { return defaults(); }
}
function set(patch) {
  Object.keys(patch).forEach(function (k) { state[k] = patch[k]; });
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* private mode */ }
  subs.forEach(function (f) { f(); });
}
function saveDebounced() { debounce(function () { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} }, 250)(); }

/* ------------------------------------------------------------- i18n strings */
var UI = {
  appTitle: ["أكاديمية دوال إكسل", "Excel Function Academy"],
  appSub: ["منهج مايكروسوفت الرسمي · محاكي تفاعلي · تصحيح آلي", "Official Microsoft taxonomy · live simulator · auto-graded"],
  dash: ["الرئيسية", "Dashboard"], browse: ["الفئات", "Categories"], allfn: ["كل الدوال", "All functions"],
  practice: ["التمارين", "Practice"], data: ["مولّد البيانات", "Data generator"],
  progress: ["تقدّمي", "My progress"], admin: ["لوحة المحتوى", "Content studio"], settings: ["الإعدادات", "Settings"],
  api: ["واجهة البرمجة", "API"], help: ["مساعدة", "Help"],
  search: ["ابحث عن دالة، مثال: VLOOKUP أو بحث", "Search a function, e.g. VLOOKUP"],
  level: ["المستوى", "Level"], lv: ["مبتدئ", "متوسط", "احترافي"],
  lvEn: ["Beginner", "Intermediate", "Advanced"],
  allLevels: ["كل المستويات", "All levels"],
  funcs: ["دالة", "functions"], cats: ["فئة", "categories"],
  continue: ["أكمل من حيث توقفت", "Continue where you left off"],
  startLearn: ["ابدأ التعلّم", "Start learning"], next: ["التالي", "Next"], prev: ["السابق", "Previous"],
  markDone: ["وسم كمكتمل", "Mark complete"], done: ["مكتمل", "Done"], todo: ["غير مكتمل", "To do"],
  syntax: ["الصيغة", "Syntax"], args: ["الوسائط", "Arguments"], examples: ["أمثلة على بيانات حقيقية", "Worked examples on real data"],
  mistakes: ["أخطاء شائعة", "Common mistakes"], tips: ["حِرف ومختصرات", "Pro tips"],
  tryIt: ["جرّبها في المحاكي", "Try it in the simulator"],
  video: ["الشرح المصوّر", "Video lesson"], videoEn: ["قناة ExcelIsFun (إنجليزي)", "ExcelIsFun channel (English)"],
  videoAr: ["قناة خالد شعبان (عربي)", "KhaledShaaban channel (Arabic)"],
  fallback: ["لم يُتحقق معرّف هذا الفيديو بعد، لذا يعرض المشغّل نتائج بحث القناة بدل تضمين رابط خاطئ.",
             "This video id is not verified yet, so the player shows the channel's search results instead of embedding a wrong link."],
  simulator: ["المحاكي", "Simulator"], formula: ["المعادلة", "Formula"],
  run: ["احسب", "Evaluate"], reset: ["تصفير", "Reset"], check: ["افحص", "Check"],
  result: ["النتيجة", "Result"], steps: ["خطوات الحل", "Steps"], hints: ["تلميحات التصحيح", "Fix-it hints"],
  noError: ["لا أخطاء — الصيغة صحيحة نحويًا وتعمل على هذه البيانات.", "No errors — the formula parses and works on this data."],
  exercise: ["تمرين", "Exercise"], task: ["المطلوب", "Task"], yourAnswer: ["معادلتك", "Your formula"],
  submit: ["تحقّق من إجابتي", "Check my answer"], correct: ["إجابة صحيحة 🎉", "Correct 🎉"],
  wrong: ["ليست مطابقة", "Not matching"], expected: ["القيمة المطلوبة", "Expected value"],
  youGot: ["حصلت على", "You got"], reveal: ["أظهر حلاً", "Show a solution"], hint: ["تلميح", "Hint"],
  solved: ["تم حلّه", "Solved"], attempts: ["محاولات", "Attempts"],
  grade: ["التصحيح", "Grading"], gradeValue: ["بالقيمة", "By value"], gradeBoth: ["قيمة + صيغة", "Value + formula"],
  login: ["دخول", "Sign in"], logout: ["خروج", "Sign out"], email: ["البريد الإلكتروني", "Email"],
  pass: ["كلمة المرور", "Password"], signIn: ["ادخل", "Sign in"], demoNote:
    ["نسخة GitHub Pages تعمل بلا خادم؛ الحسابات محفوظة محليًا. في النسخة الكاملة يُستخدم JWT عبر /api/auth/login.",
     "The Pages build runs with no server, so accounts live in this browser. The full app uses JWT via /api/auth/login."],
  adminEmail: ["admin@excel.academy"],
  cert: ["شهادة إتمام", "Certificate"], certText: ["أكمل {n} درسًا في أكاديمية دوال إكسل", "completed {n} lessons at Excel Function Academy"],
  print: ["اطبع / احفظ PDF", "Print / save PDF"], name: ["الاسم", "Name"],
  generator: ["منشئ أسئلة", "Question generator"], rowsN: ["عدد الصفوف", "Rows"], seed: ["البذرة", "Seed"],
  generate: ["ولّد", "Generate"], copyCsv: ["انسخ CSV", "Copy CSV"], sendSim: ["أرسل للمحاكي", "Send to simulator"],
  shell: ["صفحة مُولّدة آليًا", "auto-generated shell"],
  shellText: ["المحتوى التعليمي لهذه الدالة لم يُكتب بعد؛ الصفحة معروضة من الفهرس الرسمي وتُكملها لوحة المحتوى.",
              "The lesson text is not authored yet; this page comes from the official catalog and is finished in the content studio."],
  supported: ["تعمل في المحاكي", "runs in the simulator"], unsupported: ["غير مدعومة في المحاكي", "not in the simulator"],
  mt: ["ترجمة آلية — تنتظر مراجعة", "machine translated — awaiting review"],
  publish: ["انشر", "Publish"], exportJson: ["صدّر JSON للبذرة", "Export seed JSON"],
  refresh: ["تحديث الفهرس", "Refresh catalog"], freshness: ["آخر جلب للفهرس", "Catalog last fetched"],
  engineFns: ["دوال المحرك", "engine functions"], coverage: ["تغطية المحاكي", "simulator coverage"],
  empty: ["لا نتائج مطابقة", "No matches"], favorites: ["المفضلة", "Favorites"], recent: ["الأخيرة", "Recent"],
  reminder: ["تذكير يومي", "Daily reminder"], reminderOn: ["فعّل التذكير", "Enable reminder"],
  theme: ["المظهر", "Theme"], dark: ["داكن", "Dark"], light: ["فاتح", "Light"],
  langBtn: ["English", "عربي"], dir: ["rtl", "ltr"], langTag: ["ar", "en"],
  all: ["الكل", "All"], of: ["من", "of"], close: ["إغلاق", "Close"], ok: ["حسناً", "OK"],
  copy: ["نسخ", "Copy"], copied: ["نُسخت", "Copied"], preview: ["معاينة", "Preview"],
  dataTab: ["البيانات", "Data"], myEx: ["تمارين اليوم", "Today's set"], due: ["مطلوب", "due"],
  progressPct: ["نسبة الإنجاز", "Progress"], streak: ["أيام متتالية", "Streak"], xp: ["نقاط", "XP"],
  badges: ["الأوسمة", "Badges"], byCat: ["حسب الفئة", "By category"],
  online: ["متصل — يمكنك المزامنة مع الخادم", "online — server sync available"],
  offline: ["غير متصل — كل شيء يعمل محليًا من ملف واحد", "offline — everything runs from this single file"],
};
function T(k) { var a = UI[k]; if (!a) return k; return state.lang === "ar" ? a[0] : a[1]; }
function L(o) {  /* bilingual object {ar,en} or plain string */
  if (o === null || o === undefined) return "";
  if (typeof o === "string") return o;
  return (state.lang === "ar" ? o.ar : o.en) || o.ar || o.en || "";
}
function lvlName(n) { return (state.lang === "ar" ? T("lv") : T("lvEn")).split("/")[n - 1] || T("lv")[n - 1]; }
function lvLabel(n) { var ar = ["مبتدئ", "متوسط", "احترافي"], en = ["Beginner", "Intermediate", "Advanced"];
  return state.lang === "ar" ? ar[n - 1] : en[n - 1]; }

/* --------------------------------------------------------------- derived DB */
var DB = {};
function normCat(c) {
  /* Both the catalog and the seed store flat nameAr/nameEn — normalise to the bilingual shape
     the UI reads, and derive the Arabic Microsoft link from the official anchor. */
  var anchor = c.msAnchor || c.msUrl || "";
  return { id: c.id, icon: c.emoji || c.icon || "📘", color: c.color, count: c.count,
           name: c.name || { ar: c.nameAr, en: c.nameEn },
           desc: c.desc || { ar: c.descAr, en: c.descEn },
           msUrlEn: anchor, msUrlAr: anchor ? anchor.replace("/en-us/", "/ar-sa/") : "" };
}
function buildDB() {
  DB.catalog = XA.catalog; DB.cats = (XA.categories.categories || []).map(normCat);
  DB.fnList = XA.functions.functions;
  DB.authored = {}; DB.fnById = {}; DB.fnByName = {};
  DB.fnList.forEach(function (f) { DB.authored[f.id] = f; DB.fnById[f.id] = f; });
  (XA.catalog.functions || []).forEach(function (f) { DB.fnById[f.id] = f; DB.fnByName[f.name.toUpperCase()] = f; });
  DB.lessons = XA.functions.functions.map(function (f) { return f.id; });
  DB.manifest = {}; (XA.lessonManifest.rows || []).forEach(function (r) { DB.manifest[r.id] = r; });
  DB.exercises = XA.exercises.exercises;
  DB.datasets = XA.datasets;
  DB.byId = {}; DB.exercises.forEach(function (e) { DB.byId[e.id] = e; });
  DB.catById = {}; DB.cats.forEach(function (c) { DB.catById[c.id] = c; });
  DB.meta = XA.datasetMeta || {};
  DB.fnsByCat = {};
  (XA.catalog.functions || []).forEach(function (f) { (DB.fnsByCat[f.canonicalCategory] = DB.fnsByCat[f.canonicalCategory] || []).push(f); });
}
function catOf(id) { return DB.catById[id] || { name: { ar: id, en: id }, icon: "•", color: "#64748b" }; }
function lessonFor(fid) {
  var o = DB.authored[fid];
  if (o) { var ov = state.overrides[fid]; return ov ? Object.assign({}, o, ov) : o; }
  var cat = (XA.catalog.functions || []).filter(function (f) { return f.id === fid; })[0];
  if (!cat) return null;
  var man = DB.manifest[fid] || {};
  var levels = (man.levels || [cat.level || 2]).map(function (lv) {
    return { level: lv, goal: {
        ar: "تطبيق " + cat.name + " في مستوى " + lvLabel(lv) + ": " + (cat.summaryAr || ""),
        en: "Use " + cat.name + " at " + lvLabel(lv) + " level: " + (cat.summaryEn || "") },
      examples: [{ title: cat.name + " L" + lv, formula: cat.name + "(…)",
        table: { head: ["Data", "Result"], rows: [["", ""]] }, noteAr: L(XA.lessonMeta) && XA.lessonMeta.noteAr,
        noteEn: XA.lessonMeta && XA.lessonMeta.noteEn }],
      exercises: [] };
  });
  return { id: fid, name: cat.name, nameAr: cat.nameAr, category: cat.canonicalCategory,
    level: cat.level, levels: levels, syntax: cat.name + "(argument1, [argument2], …)",
    syntaxAuto: true, params: [], videos: man.search ? [{ kind: "search", query: cat.name + " excel function",
      channel: "excelisfun", titleEn: "ExcelIsFun · search: " + cat.name, titleAr: "خالد شعبان · بحث: " + cat.name }] : [],
    exercises: [], mistakes: [], tips: [], dataset: "sales", shell: true,
    unsupported: man.unsupported, machineTranslated: man.mt, hasContent: false };
}

/* ------------------------------------------------------------------ engine */
function ctxFor(sheet) { return eng().sheetResolver(XA.datasets, sheet || "sales"); }
function evaluate(f, sheet) {
  try { return eng().evalFormula(f, ctxFor(sheet)); }
  catch (e) { return { ok: false, value: null, error: "#ERROR!", explain: String(e && e.message || e), steps: [] }; }
}
function fnHtml(f) {
  var s = esc(f), t = s
    .replace(/(&quot;[^&]*?&quot;|"[^"]*")/g, "\u0001$1\u0002")
    .replace(/([A-Z][A-Z0-9_.]{1,})(\()/g, '<span class="fn">$1</span>$2')
    .replace(/(\d+(?:\.\d+)?)/g, '<span class="num">$1</span>')
    .replace(/\u0001/g, '<span class="str">').replace(/\u0002/g, "</span>");
  return t;
}
function Fx(code, cls) { return h("div", { class: "formula " + (cls || ""), html: fnHtml(code) }); }

/* ----------------------------------------------------------------- router */
var route = { view: "dash", arg: null, tab: null };
function parseHash() {
  var raw = (location.hash || "#/dash").replace(/^#\/?/, ""), p = raw.split("/");
  route = { view: p[0] || "dash", arg: decodeURIComponent(p[1] || ""), tab: p[2] || null };
}
function go(hash) { if (location.hash === hash) render(); else location.hash = hash; }
window.addEventListener("hashchange", function () { parseHash(); render(); });

/* ------------------------------------------------------------------- shell */
var els = {};
function mount() {
  var app = clear(document.getElementById("app"));
  els.top = h("header", { class: "topbar" });
  els.nav = h("nav", { class: "nav", "aria-label": "main navigation" });
  els.main = h("main", { class: "main", id: "main" });
  els.foot = h("footer", { class: "footbar" });
  app.appendChild(h("div", { class: "shell" }, els.top, els.nav, els.main, els.foot));
  buildTop(); buildFoot();
}
function buildTop() {
  var t = clear(els.top);
  var menu = h("button", { class: "btn icon", title: "menu", onclick: function () {
    els.nav.dataset.collapsed = els.nav.dataset.collapsed === "1" ? "0" : "1"; } }, "☰");
  var sb = h("div", { class: "search", style: "flex:1 1 320px;max-width:460px" },
    (els.searchIn = h("input", { class: "input", type: "search", placeholder: T("search"),
      oninput: debounce(onGlobalSearch, 140), onkeydown: function (e) { if (e.key === "Escape") { e.target.value = ""; onGlobalSearch(); } } })));
  els.searchBox = h("div", { style: "position:relative" }, sb, (els.searchPop = h("div", {
    style: "position:absolute;inset-inline:0;top:calc(100% + 6px);z-index:40;display:none;max-height:60vh;overflow:auto",
    class: "card pad-0" })));
  var lang = h("button", { class: "btn sm", onclick: function () { set({ lang: state.lang === "ar" ? "en" : "ar" }); } }, T("langBtn"));
  var theme = h("button", { class: "btn sm icon", title: T("theme"), onclick: function () {
    set({ theme: state.theme === "dark" ? "light" : "dark" }); } }, state.theme === "dark" ? "🌙" : "☀️");
  var lvl = h("div", { class: "seg", role: "group", "aria-label": T("level") },
    [0, 1, 2, 3].map(function (n) { return h("button", {
      text: n === 0 ? T("all") : "L" + n + " · " + lvLabel(n), "aria-pressed": state.level === n ? "true" : "false",
      title: n === 0 ? T("allLevels") : lvLabel(n),
      onclick: function () { set({ level: n }); } }); }));
  var user = state.user
    ? h("div", { class: "row tight" }, h("span", { class: "pill", text: "👤 " + state.user.name }),
        h("button", { class: "btn sm ghost", text: T("logout"), onclick: function () { set({ user: null }); } }))
    : h("button", { class: "btn sm", text: T("login"), onclick: openLogin });
  add(t, [h("a", { class: "brand", href: "#/dash" },
        h("span", { class: "logo", text: "x" }),
        h("span", {}, h("div", { text: T("appTitle") }), h("small", { text: T("appSub") }))),
      menu, els.searchBox, h("span", { class: "spacer" }), lvl, theme, lang, user]);
}
function buildFoot() {
  var f = clear(els.foot), b = XA.catalog;
  add(f, [
    h("span", { text: T("freshness") + ": " }), h("b", { text: b.fetchedAt }),
    h("span", { text: "·" }),
    h("span", {}, T("engineFns") + " ", h("b", { text: String((b.built && b.built.engineFunctions) || (window.XA_BUILT && XA_BUILT.engineFunctions) || "470+") })),
    h("span", { text: "·" }),
    h("span", {}, T("coverage") + " ", h("b", { text: (b.simulatorCoverage || "—") })),
    h("span", { text: "·" }),
    h("span", { class: navigator.onLine ? "pill ok" : "pill warn", text: navigator.onLine ? T("online") : T("offline") }),
    h("a", { href: "#/api", text: T("api") }), h("a", { href: "#/help", text: T("help") })]);
}

/* ------------------------------------------------------------- global search */
function searchFns(q) {
  q = (q || "").trim().toLowerCase();
  if (!q) return [];
  return (XA.catalog.functions || []).map(function (f) {
    var nm = f.name.toLowerCase(), ar = (f.nameAr || "").toLowerCase(), s1 = (f.summaryEn || "").toLowerCase();
    var score = nm === q ? 1000 : nm.indexOf(q) === 0 ? 700 : nm.indexOf(q) > 0 ? 400
      : ar.indexOf(q) === 0 ? 350 : ar.indexOf(q) > 0 ? 250 : s1.indexOf(q) > 0 ? 80 : 0;
    if (score && state.level && (f.levels || [f.level]).indexOf(state.level) < 0) score = Math.round(score * 0.4);
    return { f: f, score: score };
  }).filter(function (x) { return x.score > 0; })
    .sort(function (a, b) { return b.score - a.score || a.f.name.length - b.f.name.length; })
    .slice(0, 40);
}
function onGlobalSearch() {
  var q = els.searchIn.value, res = searchFns(q), pop = clear(els.searchPop);
  if (!q.trim()) { pop.style.display = "none"; return; }
  pop.style.display = "block";
  if (!res.length) { add(pop, h("div", { class: "card-bd muted small", text: T("empty") })); return; }
  add(pop, h("div", { class: "navlist" }, res.map(function (r) {
    var authored = !!DB.authored[r.f.id];
    return h("div", { class: "funcrow", tabindex: "0", role: "button",
      onclick: function () { pop.style.display = "none"; els.searchIn.value = ""; go("#/fn/" + r.f.id); },
      onkeydown: function (e) { if (e.key === "Enter") { pop.style.display = "none"; go("#/fn/" + r.f.id); } } },
      h("span", { class: "mono small", text: r.f.name }),
      h("span", { class: "tag", text: r.f.nameAr || "" }),
      h("span", { class: "pill lv" + r.f.level, text: "L" + r.f.level }),
      authored ? h("span", { class: "pill ok", text: "★" }) : null,
      h("span", { class: "muted tiny", style: "margin-inline-start:auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:36%",
        text: state.lang === "ar" ? r.f.summaryAr : r.f.summaryEn }));
  })));
}

/* ---------------------------------------------------------------- dashboard */
function progStats() {
  var done = Object.keys(state.lessons).filter(function (k) { return state.lessons[k]; }).length;
  var solved = Object.keys(state.exercises).filter(function (k) { return state.exercises[k] && state.exercises[k].solved; }).length;
  var total = (XA.catalog.functions || []).length;
  var byCat = {};
  Object.keys(state.lessons).forEach(function (id) {
    var f = DB.fnById[id]; if (!f) return;
    byCat[f.canonicalCategory] = (byCat[f.canonicalCategory] || 0) + 1;
  });
  var xp = done * 10 + solved * 25;
  var days = {}; (function () { var l = state.levelLog || []; })();
  return { done: done, solved: solved, total: total, pct: Math.round(done / total * 1000) / 10, byCat: byCat, xp: xp };
}
function viewDash() {
  var st = progStats(), wrap = h("div", { class: "col" });

  var ring = h("div", { class: "ring", style: "--p:" + Math.min(100, st.pct) },
    h("div", {}, h("span", { text: st.pct + "%" })));
  var ringTxt = h("div", {},
    h("h2", { text: T("progressPct") }),
    h("div", { class: "muted small", text: st.done + " " + T("of") + " " + st.total + " " + T("funcs") }),
    h("div", { class: "row mt" },
      h("span", { class: "pill", text: "\u{1F3C5} " + st.solved + " " + T("solved") }),
      h("span", { class: "pill", text: "\u26A1 " + st.xp + " " + T("xp") }),
      h("button", { class: "btn sm primary", text: T("continue"), onclick: function () {
        var nx = (XA.catalog.functions || []).filter(function (f) { return !state.lessons[f.id]; })[0];
        if (nx) go("#/fn/" + nx.id);
      } })));
  var byCat = h("div", { class: "card" }, h("h3", { text: T("byCat") }),
    h("div", { class: "col", style: "gap:7px" }, DB.cats.map(function (c) {
      var n = st.byCat[c.id] || 0, tot = (DB.fnsByCat[c.id] || []).length;
      var pct = tot ? Math.round(n / tot * 100) : 0;
      var line = h("div", {},
        h("div", { class: "row between tiny" },
          h("span", { text: c.icon + " " + L(c.name) }),
          h("span", { class: "muted", text: n + "/" + tot })),
        h("div", { class: "bar" }, h("i", { style: "width:" + pct + "%" })));
      return line;
    })));
  wrap.appendChild(h("div", { class: "grid g2" },
    h("div", { class: "card split", style: "grid-template-columns:auto 1fr;align-items:center" }, ring, ringTxt),
    byCat));

  var rec = state.recents.slice(0, 6).map(function (id) {
    var f = DB.fnById[id]; return f ? fnCard(f) : null;
  }).filter(Boolean);
  var recBox = h("div", {}, h("h2", { text: "\u{1F3AC} " + T("continue") }));
  recBox.appendChild(rec.length ? h("div", { class: "grid g3 mt" }, rec)
    : h("div", { class: "notice", text: state.lang === "ar" ? "لا دروس مفتوحة بعد — ابدأ من أسئلة اليوم." : "Nothing opened yet — start with today's shortlist." }));
  wrap.appendChild(recBox);

  var flags = h("div", { class: "grid g3 mt" }, DB.fnList.map(function (f) {
    return fnCard(DB.fnById[f.id] || f);
  }));
  wrap.appendChild(h("div", {}, h("h2", { text: "\u2B50 " + (state.lang === "ar" ? "الدوال الأساسية (محتوى كامل + تمارين مصححة)" : "Flagship functions (full content + graded exercises)") }), flags));

  var cats = h("div", { class: "grid g3 mt" }, DB.cats.map(catCard));
  wrap.appendChild(h("div", {}, h("h2", { text: "\u{1F5C2} " + T("browse") }), cats));

  if (!state.reminders.on) {
    wrap.appendChild(h("div", { class: "notice info row between" },
      h("span", { text: state.lang === "ar" ? "\u{1F514} فعّل التذكير اليومي لتصلك 5 دروس يوميًا في الوقت الذي تحدده." : "\u{1F514} Turn on the daily reminder to get 5 lessons a day at your chosen time." }),
      h("button", { class: "btn sm", text: T("reminderOn"), onclick: function () { go("#/settings"); } })));
  }
  return wrap;
}

function fnCard(f) {
  var a = DB.authored[f.id];
  return h("div", { class: "card catcard", onclick: function () { go("#/fn/" + f.id); } },
    h("div", { class: "emoji", text: catOf(f.canonicalCategory).icon }),
    h("div", { style: "min-width:0" },
      h("div", { class: "row tight" }, h("b", { class: "mono", text: f.name }),
        a ? h("span", { class: "pill ok", text: "★" }) : null,
        f.supported === false ? h("span", { class: "pill warn", text: "⚠" }) : null),
      h("div", { class: "small muted", text: f.nameAr }),
      h("div", { class: "tiny muted", style: "margin-top:4px", text: (state.lang === "ar" ? f.summaryAr : f.summaryEn) || "" }),
      h("div", { class: "row tight mt" }, (f.levels || [f.level]).map(function (n) { return h("span", { class: "pill lv" + n, text: "L" + n }); }))));
}
function catCard(c) {
  var l = DB.fnsByCat[c.id] || [], done = l.filter(function (f) { return state.lessons[f.id]; }).length;
  return h("div", { class: "card catcard", onclick: function () { go("#/cat/" + c.id); } },
    h("div", { class: "emoji", text: c.icon }),
    h("div", { style: "min-width:0;flex:1" },
      h("b", { text: L(c.name) }), h("span", { class: "pill", text: l.length + " " + T("funcs"), style: "margin-inline-start:6px" }),
      h("div", { class: "tiny muted", style: "margin:3px 0 6px", text: L(c.desc) }),
      h("div", { class: "bar" }, h("i", { style: "width:" + (l.length ? Math.round(done / l.length * 100) : 0) + "%" }))));
}

/* ------------------------------------------------------------------ browser */
function viewCat(cid) {
  var c = DB.catById[cid], list = (DB.fnsByCat[cid] || []).slice();
  if (state.level) list = list.filter(function (f) { return (f.levels || [f.level]).indexOf(state.level) >= 0; });
  list.sort(function (a, b) { return a.name.localeCompare(b.name); });
  var box = h("div", {});
  add(box, h("div", { class: "row between mb" },
      h("div", {}, h("h1", { text: (c.icon || "") + " " + L(c.name) }),
        h("div", { class: "muted", text: L(c.desc) }),
        h("div", { class: "row tight mt" },
          h("a", { class: "tag", href: c.msUrlEn || "#", target: "_blank", rel: "noopener", text: "Microsoft EN ↗" }),
          h("a", { class: "tag", href: c.msUrlAr || "#", target: "_blank", rel: "noopener", text: "Microsoft AR ↗" }))),
      h("div", { class: "row tight" }, h("span", { class: "pill", text: list.length + " " + T("funcs") }))),
    h("div", { class: "grid g4" }, list.length ? list.map(function (f) {
      var a = DB.authored[f.id];
      return h("div", { class: "card", style: "padding:11px;cursor:pointer", onclick: function () { go("#/fn/" + f.id); } },
        h("div", { class: "row tight between" }, h("b", { class: "mono small", text: f.name }),
          h("button", { class: "star " + (state.favs.indexOf(f.id) >= 0 ? "on" : ""), text: "★", title: T("favorites"),
            onclick: function (e) { e.stopPropagation(); toggleFav(f.id); } })),
        h("div", { class: "tiny muted", text: f.nameAr }),
        h("div", { class: "row tight mt" },
          (f.levels || [f.level]).map(function (n) { return h("span", { class: "pill lv" + n, text: "L" + n }); }),
          a ? h("span", { class: "pill ok", text: "★" }) : null,
          f.supported === false ? h("span", { class: "pill warn", text: "⚠" }) : null));
    }) : [h("div", { class: "muted", text: T("empty") })]));
  return box;
}
function toggleFav(id) {
  var f = state.favs.slice(), i = f.indexOf(id);
  if (i >= 0) f.splice(i, 1); else f.push(id);
  set({ favs: f });
}
function viewFavs() {
  var box = h("div", {});
  var fav = state.favs.map(function (id) { return DB.fnById[id]; }).filter(Boolean);
  var rec = state.recents.map(function (id) { return DB.fnById[id]; }).filter(Boolean);
  add(box, h("h1", { text: "⭐ " + T("favorites") }),
    h("div", { class: "grid g4 mb" }, fav.length ? fav.map(fnMini) : [h("div", { class: "muted small", text: T("empty") })]),
    h("h2", { text: "🕘 " + T("recent") }),
    h("div", { class: "grid g4 mt" }, rec.length ? rec.map(fnMini) : [h("div", { class: "muted small", text: T("empty") })]));
  return box;
}
function fnMini(f) {
  return h("div", { class: "card", style: "padding:10px;cursor:pointer", onclick: function () { go("#/fn/" + f.id); } },
    h("b", { class: "mono small", text: f.name }), h("div", { class: "tiny muted", text: f.nameAr }));
}

/* ------------------------------------------------------------- function page */
function lessonKey(fid, lv) { return fid + ":" + lv; }
function viewFn(fid) {
  var lesson = lessonFor(fid);
  if (!lesson) return h("div", { class: "notice", text: "unknown function: " + esc(fid) });
  state.recents = [fid].concat(state.recents.filter(function (x) { return x !== fid; })).slice(0, 12); saveDebounced();
  var cat = DB.fnById[fid] || {}, authored = DB.authored[fid];
  var lv = state.level || (lesson.levels[0] && lesson.levels[0].level) || cat.level || 1;
  var lvl = lesson.levels.filter(function (x) { return x.level === lv; })[0] || lesson.levels[0];
  var box = h("div", {});

  var head = h("div", { class: "row between mb" },
    h("div", {},
      h("div", { class: "row tight" },
        h("h1", { class: "mono", text: (state.lang === "ar" && cat.nameAr ? cat.nameAr + " " : "") + cat.name, style: "margin:0" }),
        h("button", { class: "star " + (state.favs.indexOf(fid) >= 0 ? "on" : ""), text: "★", onclick: function () { toggleFav(fid); render(); } }),
        cat.isDynamicArray ? h("span", { class: "pill", text: "spill" }) : null,
        cat.isPreview ? h("span", { class: "pill warn", text: "preview" }) : null,
        cat.since ? h("span", { class: "tag", text: "Excel " + cat.since }) : null,
        authored ? h("span", { class: "pill ok", text: state.lang === "ar" ? "محتوى كامل" : "full content" })
                  : h("span", { class: "pill warn", text: T("shell") }),
        cat.supported === false ? h("span", { class: "pill bad", text: T("unsupported") }) : h("span", { class: "pill ok", text: T("supported") }),
        cat.machineTranslated ? h("span", { class: "pill warn", text: T("mt") }) : null),
      h("div", { class: "muted", text: L(cat.summaryEn) ? (state.lang === "ar" ? cat.summaryAr : cat.summaryEn) : "" })),
    h("div", { class: "row tight" },
      h("a", { class: "btn sm", href: cat.msUrl, target: "_blank", rel: "noopener", text: "Microsoft ↗" }),
      h("button", { class: "btn sm primary", text: T("tryIt"), onclick: function () { simSet("=" + cat.name + "(", lesson.dataset || "sales"); go("#/sim/" + fid); } })));

  var tabs = h("div", { class: "tabs", role: "tablist" },
    [["lesson", state.lang === "ar" ? "الدرس" : "Lesson"], ["sim", T("simulator")],
     ["ex", T("practice")], ["mistakes", T("mistakes")], ["all", state.lang === "ar" ? "الفهرس" : "Catalog"]]
      .map(function (t) { return h("button", { role: "tab", text: t[0] === (route.tab || "lesson") ? t[1] : t[1],
        "aria-selected": (route.tab || "lesson") === t[0] ? "true" : "false",
        onclick: function () { go("#/fn/" + fid + "/" + t[0]); } }); }));

  var body = h("div", { class: "mt" });
  var tab = route.tab || "lesson";
  if (tab === "sim") add(body, simPanel(fid, lesson));
  else if (tab === "ex") add(body, exPanel(lesson));
  else if (tab === "mistakes") add(body, mistakePanel(lesson));
  else if (tab === "all") add(body, catTable(cat));
  else add(body, lessonPanel(lesson, lvl, lv, cat));
  add(box, head, tabs, body);
  return box;
}
function lessonPanel(lesson, lvl, lv, cat) {
  var left = h("div", { class: "col" });
  var list = h("div", { class: "lessons" }, lesson.levels.map(function (l, i) {
    var donek = !!state.lessons[lessonKey(lesson.id, l.level)];
    return h("div", { class: "lesson " + (l.level === lv ? "active " : "") + (donek ? "done" : ""),
      onclick: function () { go("#/fn/" + lesson.id + "/lesson?l=" + l.level); set({ level: l.level }); },
      role: "button", tabindex: "0" },
      h("span", { class: "no", text: String(i + 1) }),
      h("span", { class: "col", style: "gap:0;min-width:0" },
        h("span", { class: "t", text: (state.lang === "ar" ? "المستوى " + l.level : "Level " + l.level) + " · " + lvLabel(l.level) }),
        h("span", { class: "s", text: L(l.goal) })),
      h("span", { class: "pill lv" + l.level, text: "L" + l.level, style: "margin-inline-start:auto" }));
  }));
  add(left, h("div", { class: "card" }, h("h3", { text: T("level") }), list,
    h("div", { class: "row mt" },
      h("button", { class: "btn sm " + (state.lessons[lessonKey(lesson.id, lv)] ? "" : "primary"),
        text: state.lessons[lessonKey(lesson.id, lv)] ? T("done") + " ✓" : T("markDone"),
        onclick: function () { var k = lessonKey(lesson.id, lv); var o = Object.assign({}, state.lessons); o[k] = !o[k]; set({ lessons: o }); } }),
      h("button", { class: "btn sm", text: T("next") + " →", onclick: function () {
        var i = lesson.levels.findIndex(function (x) { return x.level === lv; });
        var nx = lesson.levels[i + 1] || lesson.levels[0]; set({ level: nx.level }); go("#/fn/" + lesson.id + "/lesson"); } })) ),
    videoCard(lesson, lv));

  var exs = (lesson.exercises || []).filter(function (e) { return e.level === lv; });
  var right = h("div", { class: "col" });
  add(right, h("div", { class: "card" },
      h("div", { class: "row between" }, h("h3", { text: "🎯 " + (state.lang === "ar" ? "هدف المستوى" : "Level goal") }),
        h("span", { class: "pill lv" + lv, text: "L" + lv })),
      h("p", { text: L(lvl.goal) })),
    (lvl.examples || []).map(function (ex, i) { return exampleCard(ex, lesson, i, exs); }),
    !lesson.hasContent ? h("div", { class: "notice shell" },
      h("b", { text: T("shell") + " — " }), T("shellText"),
      h("div", { class: "row mt" }, h("a", { class: "btn sm", href: "#/admin", text: T("admin") }))) : null,
    cat.supported === false ? h("div", { class: "notice", style: "border-color:var(--bad)", text: L({ ar: cat.unsupportedReasonAr, en: cat.unsupportedReasonEn }) }) : null);
  return h("div", { class: "split rev" }, left, right);
}
function exampleCard(ex, lesson, i, exs) {
  var t = ex.table || {};
  var grid = h("div", { class: "grid-sheet", style: "max-height:230px" },
    h("table", { class: "xl" },
      h("thead", {}, h("tr", {}, h("th", { text: "#" }), (t.head || []).map(function (c) { return h("th", { text: c }); }))),
      h("tbody", {}, (t.rows || []).map(function (r, ri) {
        return h("tr", {}, h("th", { text: String(ri + (t.headerless ? 1 : 2)) }),
          r.map(function (c) { return h("td", { class: typeof c === "number" ? "num" : "", text: fmtVal(c) }); })); })))
  );
  var out = evaluate(ex.formula, lesson.dataset);
  var card = h("div", { class: "card", style: "border-color:var(--line-2)" },
    h("div", { class: "row between" }, h("h4", { text: (i + 1) + ". " + L(ex.title) }),
      h("div", { class: "row tight" },
        h("button", { class: "btn sm", text: T("copy"), onclick: function () { copy(ex.formula); } }),
        h("button", { class: "btn sm", text: T("tryIt"), onclick: function () { simSet(ex.formula, lesson.dataset); go("#/sim/" + lesson.id); } }))),
    Fx(ex.formula),
    h("div", { class: "row between mt" },
      h("div", { class: "result " + (out.error ? "err" : ""), style: "flex:1" },
        h("span", { class: "tiny", text: T("result") + ":" }), h("span", { class: "v", text: out.error ? out.error : fmtVal(out.value) })),
      out.ok && Array.isArray(out.value) ? h("span", { class: "tag", text: "spill" }) : null),
    h("div", { class: "mt" }, grid),
    (L(ex.note) || ex.noteAr) ? h("p", { class: "small muted mt", text: (state.lang === "ar" ? ex.noteAr : ex.noteEn) || ex.note }) : null);
  return card;
}
function videoCard(lesson, lv) {
  var vids = (lesson.videos || []).filter(function (v) { return !v.level || v.level === lv; });
  if (!vids.length) vids = lesson.videos || [];
  var box = h("div", { class: "card" }, h("h3", { text: "📺 " + T("video") }));
  if (!vids.length) { add(box, h("div", { class: "muted small", text: state.lang === "ar" ? "لم يُضف فيديو لهذا المستوى بعد." : "No video for this level yet." })); return box; }
  var sel = vids[0], popup = h("div");
  function renderV() {
    clear(popup);
    if (sel.kind === "video" && sel.id) {
      add(popup, h("div", { class: "vidwrap" }, h("iframe", {
        src: "https://www.youtube-nocookie.com/embed/" + sel.id + "?rel=0&modestbranding=1&playsinline=1",
        title: L({ ar: sel.titleAr, en: sel.titleEn }), loading: "lazy", allowfullscreen: true,
        allow: "accelerometer; encrypted-media; picture-in-picture" })));
    } else {
      var q = encodeURIComponent(sel.query || (lesson.name + " excel"));
      var host = sel.channel === "KhaledShaaban" ? "www.youtube.com" : "www.youtube.com";
      add(popup,
        h("div", { class: "vidwrap" }, h("iframe", {
          src: "https://" + host + "/embed?listType=search&list=" + q + "&rel=0",
          title: "search", loading: "lazy", allowfullscreen: true })),
        h("div", { class: "row between mt" },
          h("span", { class: "tiny muted", text: "ℹ " + T("fallback") }),
          h("a", { class: "btn sm", target: "_blank", rel: "noopener",
            href: "https://www.youtube.com/results?search_query=" + q, text: "YouTube ↗" })));
    }
    var badge = h("span", { class: "pill " + (sel.kind === "video" ? "ok" : "warn"),
      text: sel.kind === "video" ? "✔ id" : "search" });
    clear(clear2); add(clear2, badge);
  }
  var clear2 = h("div", { class: "row tight" });
  var switcher = vids.length > 1 ? h("div", { class: "row tight", style: "margin-top:8px" },
    vids.map(function (v) { return h("button", { class: "btn sm", text: (v.channel === "KhaledShaaban" ? "عربى" : "EN") + (v.level ? " · L" + v.level : ""),
      onclick: function () { sel = v; renderV(); } }); })) : null;
  add(box, popup, h("div", { class: "vidmeta" }, clear2,
      h("span", { text: (sel.channel === "KhaledShaaban" ? T("videoAr") : T("videoEn")) }),
      sel.at || sel.atStart ? h("span", { class: "tag", text: "⏱ " + (sel.at ? sel.at + "s" : sel.atStart + "→" + sel.atEnd + "s") }) : null),
    switcher);
  renderV();
  return box;
}
function mistakePanel(lesson) {
  var box = h("div", { class: "grid g2" });
  var mist = h("div", { class: "card" }, h("h3", { text: "⛔ " + T("mistakes") }));
  if ((lesson.mistakes || []).length) {
    lesson.mistakes.forEach(function (m, i) {
      mist.appendChild(h("div", { class: "mist" },
        h("b", { text: (i + 1) + ". " }),
        h("span", { text: L({ ar: m.descAr || m.ar, en: m.descEn || m.en }) }),
        h("div", { class: "duel mt" },
          h("div", { class: "nope" }, h("div", { class: "tiny muted", text: "✗ " + (state.lang === "ar" ? "خطأ" : "wrong") }), Fx(m.bad || m.wrongFormula)),
          h("div", { class: "yep" }, h("div", { class: "tiny muted", text: "✓ " + (state.lang === "ar" ? "صحيح" : "right") }), Fx(m.good || m.rightFormula))),
        (m.whyAr || m.whyEn) ? h("p", { class: "small muted mt", text: L({ ar: m.whyAr, en: m.whyEn }) }) : null));
    });
  } else {
    mist.appendChild(h("div", { class: "muted small", text: T("empty") }));
  }
  var tips = h("div", { class: "card" }, h("h3", { text: "✨ " + T("tips") }));
  if ((lesson.tips || []).length) {
    lesson.tips.forEach(function (t) { tips.appendChild(h("div", { class: "tip", text: L({ ar: t.ar, en: t.en }) })); });
  } else {
    tips.appendChild(h("div", { class: "muted small", text: T("empty") }));
  }
  var argh = state.lang === "ar" ? "الوسيط" : "Argument";
  var tbd = state.lang === "ar" ? "إلزامي؟" : "Required";
  var dsc = state.lang === "ar" ? "الوصف" : "Description";
  tips.appendChild(h("h3", { class: "mt", text: "🧩 " + T("args") }));
  tips.appendChild(h("table", { class: "plain" },
    h("thead", {}, h("tr", {}, h("th", { text: argh }), h("th", { text: tbd }), h("th", { text: dsc }))),
    h("tbody", {}, (lesson.params || []).map(function (p) {
      var yes = state.lang === "ar" ? "نعم" : "yes", no = state.lang === "ar" ? "اختياري" : "optional";
      return h("tr", {},
        h("td", {}, h("code", { text: p.name })),
        h("td", {}, h("span", { class: "pill " + ((p.req === undefined ? p.required : p.req) ? "bad" : ""), text: (p.req === undefined ? p.required : p.req) ? yes : no })),
        h("td", { class: "small", text: L({ ar: p.descAr, en: p.descEn }) }));
    }))));
  box.appendChild(mist); box.appendChild(tips);
  return box;
}
function catTable(cat) {
  var box = h("div", { class: "col" });
  add(box, h("div", { class: "card" }, h("h3", { text: "📖 " + T("syntax") }), Fx(cat.syntax || (cat.name + "(…)")),
      h("div", { class: "row tight mt" },
        h("span", { class: "tag", text: T("syntax") + ": " + (cat.name) }),
        h("span", { class: "tag", text: "category: " + cat.canonicalCategory }),
        cat.since ? h("span", { class: "tag", text: "since: " + cat.since }) : null)),
    h("div", { class: "card" }, h("h3", { text: "🔗 " + (state.lang === "ar" ? "مصادر رسمية" : "Official sources") }),
      h("ul", { class: "small" },
        h("li", {}, h("a", { href: cat.msUrl, target: "_blank", rel: "noopener", text: "Microsoft Learn · " + cat.name + " (EN)" })),
        h("li", {}, h("a", { href: (cat.msUrl || "").replace(/\/en-us\//, "/ar-sa/"), target: "_blank", rel: "noopener", text: "Microsoft Learn (AR)" })),
        h("li", {}, h("a", { href: "https://www.youtube.com/results?search_query=" + encodeURIComponent(cat.name + " excelisfun"), target: "_blank", rel: "noopener", text: "ExcelIsFun · " + cat.name }))),
      h("p", { class: "tiny muted mt", text: state.lang === "ar" ? "الفهرس يجلب من صفحة «دوال حسب الفئة» الرسمية؛ راجع docs/refresh-catalog.md لأوامر التجديد." : "The catalog is scraped from the official “functions by category” page; see docs/refresh-catalog.md for the refresh commands." })),
    h("div", { class: "card" }, h("h3", { text: "🧪 " + T("grade") }),
      h("p", { class: "small", text: state.lang === "ar" ? "يعتمد التصحيح على نفس محرّك المعادلات المستخدم في الخادم (backend/src/services/validator.js): مقارنة القيمة مع تسامح 1e-6، وفحص الدوال المطلوبة، ورسالة تصحيح عربية/إنجليزية." : "Grading uses the same engine as the server (backend/src/services/validator.js): value compare with 1e-6 tolerance, required-function check, and bilingual fix-it messages." })));
  return box;
}

/* ---------------------------------------------------------------- simulator */
var sim = { fid: null, sheet: "sales", formula: "", box: null, grid: null, out: null };
function simSet(f, sheet) { sim.formula = f || ""; sim.sheet = sheet || sim.sheet; sim.fid = null; }
function simPanel(fid, lesson) {
  sim.fid = fid; sim.lesson = lesson;
  if (lesson && !sim._seededFor) { sim.formula = "=" + lesson.name + "("; sim.sheet = lesson.dataset || "sales"; sim._seededFor = fid; }
  var box = h("div", { class: "col" });
  var inp = h("textarea", { class: "finput", rows: 2, spellcheck: "false", oninput: function (e) { sim.formula = e.target.value; runSim(); },
    onkeydown: function (e) { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); runSim(); } } });
  inp.value = sim.formula; sim.box = inp;
  var sheetSel = h("select", { class: "input", style: "max-width:220px", onchange: function (e) { sim.sheet = e.target.value; renderSimGrid(); runSim(); } },
    Object.keys(XA.datasets).map(function (k) { return h("option", { value: k, selected: k === sim.sheet, text: k + " · " + XA.datasets[k].rows + "×" + XA.datasets[k].cols }); }));
  add(box,
    h("div", { class: "card" },
      h("div", { class: "row between" }, h("h3", { text: "🧮 " + T("simulator") }),
        h("div", { class: "row tight" }, sheetSel,
          h("button", { class: "btn sm", text: "📋", title: T("copy"), onclick: function () { copy(sim.formula); } }),
          h("button", { class: "btn sm", text: T("check"), onclick: runSim }))),
      h("div", { class: "mt" }, inp),
      (sim.out = h("div", { class: "mt" })),
      (sim.steps = h("div", { class: "mt" }))),
    h("div", { class: "card pad-0" }, h("div", { class: "card-hd" }, h("h3", { text: (state.lang === "ar" ? "ورقة البيانات" : "Sheet") + " · " + sim.sheet }),
        h("span", { class: "tiny muted", text: state.lang === "ar" ? "اضغط رأس العمود لإدراج حروفه في المعادلة" : "click a column header to insert its letters" })),
      (sim.grid = h("div", { class: "grid-sheet", style: "max-height:420px;border:0;border-radius:0" })))),
    h("div", { class: "card" }, h("h3", { text: T("hints") }), (sim.hints = h("div", { class: "col", style: "gap:8px" })));
  renderSimGrid(); setTimeout(runSim, 0);
  return box;
}
function renderSimGrid() {
  var g = clear(sim.grid);
  var ds = XA.datasets[sim.sheet] || XA.datasets.sales;
  var grid = eng().datasetGrid(ds, {});
  var table = h("table", { class: "xl" });
  var head = h("tr", {}, h("th", { text: "" }));
  grid.cols.forEach(function (c, i) {
    head.appendChild(h("th", { style: "cursor:pointer", title: c.name, onclick: function () { insertCol(colLetter(i)); } },
      h("div", { class: "row tight" }, h("b", { text: colLetter(i) }), h("span", { class: "tiny", text: c.name }))));
  });
  var tbody = h("tbody", {});
  grid.rows.forEach(function (r, ri) {
    var tr = h("tr", {}, h("th", { text: String(ri + 2) }));
    r.forEach(function (c, ci) {
      var hot = new RegExp("\b" + colLetter(ci) + (ri + 2) + "\b|\b" + colLetter(ci) + (ri + 2) + ":").test(sim.formula);
      tr.appendChild(h("td", { class: (/[\d.\-]+$/.test(String(c)) ? "num" : "") + (hot ? " ok" : ""), text: String(c) }));
    });
    tbody.appendChild(tr);
  });
  add(table, h("thead", {}, head), tbody);
  add(g, table);
}
function insertCol(letter) {
  var i = sim.box.selectionStart == null ? sim.box.value.length : sim.box.selectionStart;
  var v = sim.box.value;
  sim.box.value = v.slice(0, i) + letter + "2:" + letter + "11" + v.slice(i);
  sim.formula = sim.box.value; sim.box.focus(); runSim();
}
function runSim() {
  sim.formula = sim.box.value;
  var f = sim.formula.trim();
  if (!f) { clear(sim.out); return; }
  var res = evaluate(f, sim.sheet);
  clear(sim.out);
  if (res.ok) {
    add(sim.out, h("div", { class: "result" }, h("span", { class: "tiny", text: T("result") }),
      h("span", { class: "v", text: fmtVal(res.value) }),
      res.spill ? h("span", { class: "tag", text: "spill " + (Array.isArray(res.value) ? res.value.length + "×" + (res.value[0] || []).length : "1×1") }) : null,
      h("button", { class: "btn sm ghost", style: "margin-inline-start:auto", text: T("copy"), onclick: function () { copy(fmtVal(res.value)); } })));
  } else {
    add(sim.out, h("div", { class: "result err" }, h("span", { class: "tiny", text: T("result") }),
      h("span", { class: "v", text: res.error }), h("span", { class: "small", text: res.explain || "" })));
  }
  clear(sim.steps);
  if (res.ok && res.steps && res.steps.length) {
    add(sim.steps, h("details", {}, h("summary", { class: "small muted", text: T("steps") + " (" + res.steps.length + ")" }),
      h("ol", { class: "small mono" }, res.steps.slice(0, 40).map(function (s) { return h("li", { text: s }); }))));
  }
  var hints = eng().contextHints(f, ctxFor(sim.sheet)).slice(0, 14);
  clear(sim.hints);
  var used = eng().functionsUsed(f);
  add(sim.hints,
    h("div", { class: "row tight" }, h("b", { class: "small", text: (state.lang === "ar" ? "الدوال المستخدمة: " : "Functions used: ") }),
      used.length ? used.map(function (u) { var c = DB.fnByName[u]; return c ? h("a", { class: "tag", href: "#/fn/" + c.id, text: u }) : h("span", { class: "pill bad", text: u + " ✗" }); })
        : h("span", { class: "muted small", text: "—" })),
    hints.length ? hints.map(function (x) { return h("div", { class: "notice small", text: "• " + x }); })
      : h("div", { class: "notice small", text: "✅ " + T("noError") }));
  renderSimGrid();
}

/* ---------------------------------------------------------------- exercises */
function exPanel(lesson) {
  var box = h("div", { class: "col" });
  var exs = lesson.exercises || [];
  if (!exs.length) { add(box, h("div", { class: "notice", text: state.lang === "ar" ? "لا تمارين لهذا المستوى بعد." : "No exercises for this function yet." })); return box; }
  exs.forEach(function (ex, i) { add(box, exCard(ex, lesson, i)); });
  return box;
}
function exCard(ex, lesson, i) {
  var st = state.exercises[ex.id] || { attempts: 0, solved: false };
  var mode = ex.answer.mode || "value";
  var inp = h("textarea", { class: "finput", rows: 2, text: st.last || (mode === "cell" ? "" : "="),
    placeholder: mode === "cell" ? (state.lang === "ar" ? "اكتب القيمة المطلوبة في الخلية B12" : "type the value into cell B12") : "=…",
    oninput: function (e) { st.last = e.target.value; saveDebounced(); } });
  var fb = h("div", { class: "mt" });
  function grade() {
    st.attempts++; var rec = { attempts: st.attempts, solved: st.solved, last: inp.value };
    clear(fb);
    var val, okv, expl = [];
    if (mode === "cell") {
      val = inp.value.trim();
      okv = String(val).replace(/,/g, "") === String(ex.answer.value).replace(/,/g, "");
      if (!okv && val === "") expl.push(state.lang === "ar" ? "الخلية فارغة." : "The cell is empty.");
    } else {
      var r = evaluate(inp.value, lesson.dataset || ex.dataset);
      if (r.error) { okv = false; expl.push("⛔ " + r.error + (r.explain ? " — " + r.explain : "")); }
      else {
        var e = ex.answer.value;
        okv = sameVal(r.value, e);
        if (!okv) expl.push((state.lang === "ar" ? "القيمة الناتجة " : "Your value is ") + fmtVal(r.value) + " والمطلوب " + fmtVal(e));
      }
      var need = ex.answer.require || (lesson.name ? [lesson.name] : []);
      if (mode !== "value") {
        var used = eng().functionsUsed(inp.value);
        need.forEach(function (fn) { if (used.indexOf(fn.toUpperCase()) < 0) { okv = false; expl.push("🔧 " + (state.lang === "ar" ? "استخدم الدالة " : "use the function ") + fn); } });
      }
      if (inp.value.replace(/\s/g, "") === String(ex.answer.formula).replace(/\s/g, "")) expl.push(state.lang === "ar" ? "مطابقة حرفية للحل النموذجي ✔" : "exact match with the model solution ✔");
    }
    rec.solved = !!okv; state.exercises[ex.id] = rec; saveDebounced();
    add(fb, h("div", { class: "result " + (okv ? "" : "err") },
      h("b", { text: okv ? "✔ " + T("correct") : "✗ " + T("wrong") }),
      !okv ? h("span", { class: "small", text: T("expected") + ": " + fmtVal(ex.answer.value) + " · " + T("youGot") + ": " + (mode === "cell" ? fmtVal(inp.value) : fmtVal(evaluate(inp.value, lesson.dataset || ex.dataset).value)) }) : null));
    if (!okv && expl.length) add(fb, h("div", { class: "col mt", style: "gap:6px" }, expl.map(function (x) { return h("div", { class: "notice small", text: x }); })));
    if (okv) {
      var t = XA.catalog.functions.filter(function (f) { return f.id === lesson.id; })[0];
      if (t) { var o = Object.assign({}, state.lessons); o[lessonKey(lesson.id, t.level || ex.level)] = true; set({ lessons: o }); }
      toast("🏅 " + T("correct"));
    }
    var rv = h("details", { class: "mt" }, h("summary", { class: "small muted", text: T("reveal") }),
      Fx(ex.answer.formula), h("p", { class: "small muted", text: (state.lang === "ar" ? ex.answer.explainAr : ex.answer.explainEn) || "" }));
    add(fb, rv);
  }
  var card = h("div", { class: "card" },
    h("div", { class: "row between" },
      h("div", { class: "row tight" }, h("span", { class: "pill", text: "#" + (i + 1) }),
        h("span", { class: "pill lv" + ex.level, text: "L" + ex.level }),
        h("span", { class: "tag", text: ex.dataset }),
        h("span", { class: "tag", text: T("grade") + ": " + (mode === "cell" ? "cell" : mode) }),
        st.solved ? h("span", { class: "pill ok", text: "✔ " + T("solved") }) : null),
      h("span", { class: "tiny muted", text: T("attempts") + ": " + (st.attempts || 0) })),
    h("p", { text: L({ ar: ex.promptAr, en: ex.promptEn }) }),
    inp,
    h("div", { class: "row mt" }, h("button", { class: "btn primary", text: T("submit"), onclick: grade }),
      h("button", { class: "btn", text: T("hint"), onclick: function () {
        toast("💡 " + (state.lang === "ar" ? "ابدأ بـ " + ((ex.answer.require || ["?"])[0]) + " على النطاق الصحيح." : "start with " + ((ex.answer.require || ["?"])[0]) + " over the right range.")); } }),
      h("button", { class: "btn ghost", text: T("reset"), onclick: function () { inp.value = mode === "cell" ? "" : "="; clear(fb); } })),
    fb);
  if (mode === "cell") {
    add(card, h("div", { class: "mt" }, h("div", { class: "muted tiny", text: state.lang === "ar" ? "الخلية المستهدفة" : "target cell" }),
      Fx("=" + ex.answer.target), h("div", { class: "result", style: "margin-top:8px" },
        h("span", { class: "tiny", text: ex.answer.target }), h("span", { class: "v", text: "( )" }))));
  }
  return card;
}
function sameVal(a, b) {
  if (Array.isArray(a) || Array.isArray(b)) {
    var fa = [].concat.apply([], [a].flat ? [a].flat(9) : [a]), fb = [].concat.apply([], [b].flat ? [b].flat(9) : [b]);
    if (fa.length !== fb.length) return false;
    return fa.every(function (x, i) { return sameVal(x, fb[i]); });
  }
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) < 1e-6 + Math.abs(b) * 1e-9;
  return String(a) === String(b);
}

/* ----------------------------------------------------------- practice hub */
function viewPractice() {
  var box = h("div", {});
  var all = DB.exercises;
  var due = all.filter(function (e) { var r = state.exercises[e.id]; return !r || !r.solved; }).slice(0, 6);
  add(box, h("h1", { text: "🏋️ " + T("practice") }),
    h("p", { class: "muted", text: state.lang === "ar"
      ? "كل تمرين مربوط ببيانات حقيقية وقيمة مرجعية محسوبة في Python (tools/tests/refcheck.py) ومتطابقة مع محرك المتصفح — لا تصحيح بالحدس."
      : "Every exercise is bound to real data with a reference value computed in Python (tools/tests/refcheck.py) and cross-checked against the browser engine — no guessed grading." }),
    h("h2", { text: "📌 " + T("myEx") }),
    h("div", { class: "grid g2 mt" }, due.map(function (e) {
      var lesson = DB.authored[e.function];
      return h("div", { class: "card" },
        h("div", { class: "row tight between" }, h("b", { class: "mono", text: e.functionName }),
          h("span", { class: "pill lv" + e.level, text: "L" + e.level }),
          h("span", { class: "tag", text: e.dataset })),
        h("p", { class: "small mt", text: L({ ar: e.promptAr, en: e.promptEn }) }),
        h("div", { class: "row" }, h("a", { class: "btn sm primary", href: "#/fn/" + e.function + "/ex", text: state.lang === "ar" ? "حلّ الآن" : "Solve now" }),
          h("span", { class: "tiny muted", text: T("expected") + ": " + (e.answer.mode === "cell" ? "—" : fmtVal(e.answer.value)) })));
    })),
    h("h2", { class: "mt", text: "📚 " + (state.lang === "ar" ? "كل التمارين" : "All exercises") }),
    h("div", { class: "card pad-0 mt" }, h("table", { class: "plain" },
      h("thead", {}, h("tr", {}, h("th", { text: "#" }), h("th", { text: T("exercise") }), h("th", { text: "ID" }),
        h("th", { text: T("level") }), h("th", { text: T("grade") }), h("th", { text: T("status") }))),
      h("tbody", {}, all.map(function (e, i) {
        var r = state.exercises[e.id] || {};
        return h("tr", { style: "cursor:pointer", onclick: function () { go("#/fn/" + e.function + "/ex"); } },
          h("td", { text: String(i + 1) }), h("td", { text: L({ ar: e.promptAr, en: e.promptEn }) }),
          h("td", {}, h("code", { text: e.id })), h("td", { text: "L" + e.level }),
          h("td", { text: e.answer.mode === "cell" ? (state.lang === "ar" ? "بالخلية" : "by cell") : e.answer.mode === "value" ? T("gradeValue") : T("gradeBoth") }),
          h("td", {}, h("span", { class: "pill " + (r.solved ? "ok" : "warn"), text: r.solved ? T("solved") : T("todo") })));
      })))));
  return box;
}

/* -------------------------------------------------------------- progress */
function viewProgress() {
  var st = progStats();
  var box = h("div", {});
  box.appendChild(h("h1", { text: "📈 " + T("progress") }));

  var kpis = h("div", { class: "grid g4" });
  kpis.appendChild(kpi(T("done"), st.done));
  kpis.appendChild(kpi(T("solved"), st.solved));
  kpis.appendChild(kpi(T("xp"), st.xp));
  kpis.appendChild(kpi(T("favorites"), state.favs.length));
  box.appendChild(kpis);

  var badges = h("div", { class: "card mt" }, h("h3", { text: T("badges") }));
  var brow = h("div", { class: "row mt" });
  DB.cats.forEach(function (c) {
    var l = DB.fnsByCat[c.id] || [];
    var n = l.filter(function (f) { return state.lessons[f.id]; }).length;
    var col = h("div", { class: "col", style: "align-items:center;gap:4px;min-width:74px" });
    col.appendChild(h("div", { class: "badge " + (n ? "on" : ""), text: c.icon }));
    col.appendChild(h("span", { class: "tiny muted center", text: n + "/" + l.length }));
    brow.appendChild(col);
  });
  badges.appendChild(brow);
  box.appendChild(badges);

  var nm = (state.user && state.user.name) || "";
  var cert = h("div", { class: "cert mt", id: "cert" });
  cert.appendChild(h("div", { class: "tiny muted", text: T("cert") }));
  var nameEl = h("div", { class: "nm", text: nm || (state.lang === "ar" ? "طالب أكاديمية إكسل" : "Excel Academy learner") });
  cert.appendChild(nameEl);
  cert.appendChild(h("p", { class: "muted", text: T("certText").replace("{n}", String(st.done)) }));
  cert.appendChild(h("div", { class: "row center" }, DB.fnList.map(function (f) { return h("span", { class: "tag", text: f.name }); })));
  cert.appendChild(h("div", { class: "id mt", text: "ID " + hashStr(nm + st.done) + " · " + new Date().toISOString().slice(0, 10) + " · " + XA.catalog.totalFunctions + " functions / " + DB.cats.length + " categories" }));
  box.appendChild(cert);

  var tools = h("div", { class: "row mt noprint" });
  var nameIn = h("input", { class: "input", style: "max-width:280px", placeholder: T("name"), value: nm,
    oninput: function (e) { nm = e.target.value; } });
  tools.appendChild(nameIn);
  tools.appendChild(h("button", { class: "btn primary", text: T("print"), onclick: function () {
    nameEl.textContent = nm || nameEl.textContent;
    window.print();
  } }));
  tools.appendChild(h("button", { class: "btn", text: state.lang === "ar" ? "تصدير سجل التقدّم" : "export progress log", onclick: function () {
    copy(JSON.stringify({ lessons: state.lessons, exercises: state.exercises, exportedAt: new Date().toISOString() }, null, 1));
  } }));
  box.appendChild(tools);
  return box;
}
function kpi(label, v) { return h("div", { class: "card center" }, h("div", { class: "tiny muted", text: label }), h("h2", { text: String(v), style: "margin:2px 0 0" })); }
function hashStr(s) { var x = 0; for (var i = 0; i < s.length; i++) x = (x * 31 + s.charCodeAt(i)) >>> 0; return x.toString(36).toUpperCase(); }

/* --------------------------------------------------------- data generator */
function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function viewData() {
  var sheet = "sales", rows = 12, seedv = 2026;
  var out = h("div", {});
  function build() {
    var rnd = mulberry(seedv);
    var grid = eng().datasetGrid(XA.datasets[sheet] || XA.datasets.sales, {});
    var cols = grid.cols, raw = grid.raw;
    function jitter(v, c) {
      if (typeof v === "number") {
        if (c && (c.t === "date" || c.fmt === "date")) return v + Math.floor(rnd() * 30) - 15;
        var j = v * (1 + (rnd() - 0.5) * 0.3);
        return Number.isInteger(v) ? Math.max(1, Math.round(j)) : Math.round(j * 100) / 100;
      }
      return v;
    }
    var body = [];
    for (var i = 0; i < rows; i++) {
      var src = raw[i % raw.length];
      body.push(src.map(function (v, ci) { return jitter(v, cols[ci]); }));
    }
    var csvRows = [cols.map(function (c) { return c.name; }).join(",")];
    body.forEach(function (r) { csvRows.push(r.map(function (v) { return String(v).replace(/,/g, " "); }).join(",")); });
    var csv = csvRows.join("\n");

    clear(out);
    var table = h("table", { class: "xl" });
    var head = h("tr", {}, h("th", { text: "#" }));
    cols.forEach(function (c, i) { head.appendChild(h("th", { text: colLetter(i) + " · " + c.name })); });
    var tbody = h("tbody", {});
    body.forEach(function (r, ri) {
      var tr = h("tr", {}, h("th", { text: String(ri + 2) }));
      r.forEach(function (v) {
        var txt = (typeof v === "number" && cols.length && /Date|Due/i.test("")) ? new Date(Math.round(v) * 864e5).toISOString().slice(0, 10) : String(v);
        if (typeof v === "number" && v > 40000 && v < 60000 && /date|due/i.test((cols[r.indexOf(v)] || {}).name || "")) txt = isoDate(v);
        tr.appendChild(h("td", { class: typeof v === "number" ? "num" : "", text: txt }));
      });
      tbody.appendChild(tr);
    });
    add(table, h("thead", {}, head), tbody);
    out.appendChild(h("div", { class: "grid-sheet", style: "max-height:340px" }, table));
    var bar = h("div", { class: "row mt" });
    bar.appendChild(h("span", { class: "tag", text: rows + " × " + cols.length }));
    bar.appendChild(h("button", { class: "btn sm", text: T("copyCsv"), onclick: function () { copy(csv); } }));
    bar.appendChild(h("button", { class: "btn sm", text: T("sendSim"), onclick: function () {
      XA.datasets = Object.assign({}, XA.datasets);
      XA.datasets.gen = { id: "gen", en: "generated · " + sheet, ar: "مُولّد · " + sheet, cols: cols, rows: body };
      sim.sheet = "gen"; sim._seededFor = null; go("#/sim/" + (sim.fid || "sum"));
    } }));
    out.appendChild(bar);
  }
  var box = h("div", {});
  box.appendChild(h("h1", { text: "🎲 " + T("generator") }));
  box.appendChild(h("p", { class: "muted", text: state.lang === "ar"
    ? "يولّد من نفس مولّد البيانات (tools/seedgen/ds.py): بذرة واحدة = نفس الصفوف في المتصفح والخادم، والقيم المحوّلة تُحسب من الأعمدة المشتقة نفسها."
    : "Built on the same generator as the shipped data (tools/seedgen/ds.py): one seed = identical rows in browser and server, and derived columns stay consistent." }));
  var controls = h("div", { class: "card" }, h("div", { class: "grid g3" }));
  var sheetSel = h("select", { class: "input", onchange: function (e) { sheet = e.target.value; build(); } });
  Object.keys(XA.datasets).forEach(function (k) {
    sheetSel.appendChild(h("option", { value: k, text: k + " · " + (L(XA.datasets[k].ar) || k) }));
  });
  sheetSel.value = sheet;
  var rowsIn = h("input", { class: "input", type: "number", min: "3", max: "500", value: String(rows),
    oninput: function (e) { rows = Math.max(3, Math.min(500, +e.target.value || 3)); build(); } });
  var seedIn = h("input", { class: "input", type: "number", value: String(seedv),
    oninput: function (e) { seedv = +e.target.value | 0; build(); } });
  add(controls.children[0],
    h("label", { class: "fld" }, h("span", { text: "sheet" }), sheetSel),
    h("label", { class: "fld" }, h("span", { text: T("rowsN") }), rowsIn),
    h("label", { class: "fld" }, h("span", { text: T("seed") }), seedIn));
  box.appendChild(controls);
  box.appendChild(out);
  build();
  return box;
}
function isoDate(serial) {
  var ms = Math.round((Number(serial) - 25569) * 864e5);
  return new Date(ms).toISOString().slice(0, 10);
}
function viewAdmin() {
  if (!state.user || state.user.role !== "admin") {
    return h("div", { class: "card" }, h("h2", { text: "🔐 " + T("admin") }),
      h("p", { class: "muted", text: state.lang === "ar" ? "هذه الشاشة تتطلب دور admin." : "This screen requires the admin role." }),
      h("button", { class: "btn primary", text: T("login"), onclick: openLogin }));
  }
  var box = h("div", {});
  var pick = h("select", { class: "input" }, (XA.catalog.functions || []).map(function (f) { return h("option", { value: f.id, text: f.name + " — " + (f.nameAr || "") }); }));
  var ed = h("div");
  function loadEd() {
    var f = DB.fnById[pick.value]; var l = DB.authored[pick.value];
    var lv = (l && l.levels[0]) || { level: f.level, goal: {} };
    clear(ed);
    var taAr = h("textarea", { class: "input", rows: 3, value: l ? (lv.goal.ar || "") : (f.summaryAr || "") });
    var taEn = h("textarea", { class: "input", rows: 3, value: l ? (lv.goal.en || "") : (f.summaryEn || "") });
    var taF = h("textarea", { class: "finput", rows: 2, value: l ? ((lv.examples[0] || {}).formula || "") : "=" + f.name + "(" });
    var taNoteAr = h("textarea", { class: "input", rows: 2, value: l ? (((lv.examples[0] || {}).noteAr) || "") : "" });
    var taNoteEn = h("textarea", { class: "input", rows: 2, value: l ? (((lv.examples[0] || {}).noteEn) || "") : "" });
    var chk = h("input", { type: "checkbox", "checked": l ? true : false });
    add(ed, h("div", { class: "grid g2 mt" },
      h("label", { class: "fld" }, h("span", { text: state.lang === "ar" ? "هدف المستوى (عربي)" : "Level goal (AR)" }), taAr),
      h("label", { class: "fld" }, h("span", { text: state.lang === "ar" ? "Level goal (EN)" : "Level goal (EN)" }), taEn),
      h("label", { class: "fld" }, h("span", { text: state.lang === "ar" ? "المعادلة — تُفحص مباشرة على بيانات payroll/sales" : "Formula — validated live against payroll/sales data" }), taF),
      h("label", { class: "fld" }, h("span", { text: state.lang === "ar" ? "حقل (نشر)" : "Publish" }),
        h("label", { class: "row tight" }, chk, h("span", { class: "small", text: state.lang === "ar" ? "مراجعة يدويًا (يزيل وسم الترجمة الآلية)" : "human-reviewed (clears the machine-translation flag)" }))),
      h("label", { class: "fld" }, h("span", { text: state.lang === "ar" ? "شرح (عربي)" : "Note (AR)" }), taNoteAr),
      h("label", { class: "fld" }, h("span", { text: state.lang === "ar" ? "Note (EN)" : "Note (EN)" }), taNoteEn)));
    add(ed, h("div", { class: "row" },
      h("button", { class: "btn primary", text: "▶ " + T("check"), onclick: function () {
        var r = evaluate(taF.value, (DB.authored[pick.value] || {}).dataset || "sales");
        toast((r.ok ? "✔ " : "⛔ ") + (r.ok ? fmtVal(r.value) : r.error + (r.explain ? " — " + r.explain : ""))); } }),
      h("button", { class: "btn", text: T("publish"), onclick: function () {
        var o = Object.assign({}, state.overrides);
        o[pick.value] = { hasContent: true, levels: [{ level: lv.level, goal: { ar: taAr.value, en: taEn.value },
          examples: [{ title: f.name + " L" + lv.level, formula: taF.value, noteAr: taNoteAr.value, noteEn: taNoteEn.value,
            table: (l && l.levels[0] && l.levels[0].examples[0] && l.levels[0].examples[0].table) || { head: ["A", "B"], rows: [["", ""]] } }]
        }] };
        set({ overrides: o }); toast("✔ " + T("publish"));
      } }),
      h("button", { class: "btn ghost", text: state.lang === "ar" ? "تراجع عن التعديل" : "revert override", onclick: function () {
        var o2 = Object.assign({}, state.overrides); delete o2[pick.value]; set({ overrides: o2 }); toast("↩"); loadEd();
      } })));
  }
  pick.onchange = loadEd;
  var fresh = XA.catalog.fetchedAt, days = Math.floor((Date.now() - new Date(fresh).getTime()) / 864e5);
  add(box, h("h1", { text: "🛠 " + T("admin") }),
    h("div", { class: "grid g4" },
      kpi(T("funcs"), XA.catalog.totalFunctions), kpi(T("authoredLessons") || "authored", XA.functions.count),
      kpi(T("exercises"), XA.exercises.count), kpi("stale (days)", days)),
    days > 21 ? h("div", { class: "notice mt", style: "border-color:var(--accent)", text: state.lang === "ar"
      ? "⚠️ الفهرس أقدم من 21 يومًا — شغّل: python3 tools/seedgen/build_catalog.py --fetch ثم أعد توليد البذرة والموقع."
      : "⚠️ Catalog is older than 21 days — run: python3 tools/seedgen/build_catalog.py --fetch, then rebuild the seed and site." }) : null,
    h("div", { class: "card mt" }, h("h3", { text: state.lang === "ar" ? "تحرير درس" : "Edit a lesson" }),
      h("div", { class: "row" }, pick, h("span", { class: "tiny muted", text: state.lang === "ar" ? "الحفظ محلي في هذه النسخة؛ في الخادم يُحفظ عبر POST /api/functions/{id}" : "saved locally in this build; the server saves via POST /api/functions/{id}" })),
      ed),
    h("div", { class: "card mt" }, h("h3", { text: T("exportJson") }),
      h("p", { class: "small muted", text: state.lang === "ar" ? "ينتج ملف seed/functions.json محدثًا (نفس بنية البذرة) ليُرفَع إلى المستودع." : "Produces the updated seed/functions.json (same shape as the seed) to commit back to the repo." }),
      h("div", { class: "row" },
        h("button", { class: "btn", text: "seed/functions.json", onclick: function () {
          var merged = XA.functions.functions.map(function (f) { return Object.assign({}, f, state.overrides[f.id] || {}); });
          copy(JSON.stringify({ version: XA.catalog.version, count: merged.length, functions: merged }, null, 1)); } }),
        h("button", { class: "btn", text: "seed/catalog.json", onclick: function () {
          copy(JSON.stringify(XA.catalog, null, 1)); } }),
        h("button", { class: "btn", text: "overrides", onclick: function () { copy(JSON.stringify(state.overrides, null, 1)); } }))),
    h("div", { class: "card mt" }, h("h3", { text: "🔄 " + T("refresh") }),
      h("ol", { class: "small mono" },
        h("li", { text: "python3 tools/seedgen/build_catalog.py --fetch" }),
        h("li", { text: "node tools/vendor/vids.mjs && python3 tools/seedgen/build_catalog.py --merge-videos" }),
        h("li", { text: "node tools/tests/mkgolden.mjs" }),
        h("li", { text: "python3 tools/seedgen/build_seed.py" }),
        h("li", { text: "python3 tools/seedgen/build_site.py" }),
        h("li", { text: "node tools/tests/engine.test.mjs && node tools/tests/datasets.test.mjs && node tools/tests/core.test.mjs" })),
      h("p", { class: "tiny muted", text: "source: " + XA.catalog.source + " · fetchedAt " + fresh })));
  loadEd();
  return box;
}

/* ---------------------------------------------------------------- settings */
function viewSettings() {
  var box = h("div", { class: "col" });
  var r = state.reminders;
  add(box, h("h1", { text: "⚙️ " + T("settings") }),
    h("div", { class: "card" }, h("h3", { text: T("theme") + " / " + T("langBtn") }),
      h("div", { class: "row" },
        h("div", { class: "seg" }, [0, 1].map(function (i) { return h("button", { text: i ? T("light") : T("dark"),
          "aria-pressed": (i ? "light" : "dark") === state.theme ? "true" : "false",
          onclick: function () { set({ theme: i ? "light" : "dark" }); } }); })),
        h("div", { class: "seg" }, [0, 1].map(function (i) { return h("button", { text: i ? "EN" : "عربي",
          "aria-pressed": (i ? "en" : "ar") === state.lang ? "true" : "false",
          onclick: function () { set({ lang: i ? "en" : "ar" }); } }); })))),
    h("div", { class: "card" }, h("h3", { text: "🔔 " + T("reminder") }),
      h("div", { class: "row" },
        h("label", { class: "row tight" }, h("input", { type: "checkbox", checked: r.on, onchange: function (e) {
          set({ reminders: Object.assign({}, r, { on: e.target.checked }) }); } }), h("span", { text: T("reminderOn") })),
        h("input", { class: "input", type: "time", value: r.time, style: "max-width:140px", onchange: function (e) {
          set({ reminders: Object.assign({}, r, { time: e.target.value }) }); } })),
      h("p", { class: "tiny muted mt", text: state.lang === "ar" ? "يعرض الموقع رسالة يومية في هذا الوقت (لا يتطلب خادمًا أو إشعارات نظام)." : "The site shows a daily card at this time (no server, no system notifications needed)." })),
    h("div", { class: "card" }, h("h3", { text: state.lang === "ar" ? "مستوى العرض" : "Display level" }),
      h("div", { class: "seg" }, [0, 1, 2, 3].map(function (n) { return h("button", { text: n ? "L" + n : T("all"),
        "aria-pressed": state.level === n ? "true" : "false", onclick: function () { set({ level: n }); } }); }))),
    h("div", { class: "card" }, h("h3", { text: state.lang === "ar" ? "البيانات المحلية" : "Local data" }),
      h("p", { class: "small muted", text: state.lang === "ar" ? "التقدّم والمفضلة والتعديلات تُحفظ في localStorage فقط." : "progress, favorites and edits live only in localStorage." }),
      h("div", { class: "row" },
        h("button", { class: "btn", text: "export JSON", onclick: function () { copy(JSON.stringify(state, null, 1)); } }),
        h("button", { class: "btn", text: "reset", onclick: function () { if (confirm("reset?")) { localStorage.removeItem(KEY); location.reload(); } } }))));
  return box;
}

/* ------------------------------------------------------------------ login */
function openLogin() {
  var em = h("input", { class: "input", type: "email", value: "admin@excel.academy" });
  var pw = h("input", { class: "input", type: "password", value: "demo1234" });
  var err = h("div", { class: "tiny", style: "color:var(--bad)" });
  function submit() {
    var known = { "admin@excel.academy": { name: "Admin", role: "admin" }, "demo@excel.academy": { name: "Demo Learner", role: "user" } };
    var u = known[em.value.trim().toLowerCase()];
    if (u && pw.value.length >= 6) { set({ user: Object.assign({ email: em.value.trim() }, u) }); closeModal(); toast("👋 " + u.name); }
    else err.textContent = state.lang === "ar" ? "بيانات غير صحيحة. جرّب admin@excel.academy / demo1234" : "invalid. try admin@excel.academy / demo1234";
  }
  showModal(h("div", { class: "card-bd" }, h("h2", { text: T("login") }),
    h("label", { class: "fld" }, h("span", { text: T("email") }), em),
    h("label", { class: "fld" }, h("span", { text: T("pass") }), pw),
    err,
    h("div", { class: "row" }, h("button", { class: "btn primary", text: T("signIn"), onclick: submit }),
      h("button", { class: "btn ghost", text: T("close"), onclick: closeModal })),
    h("p", { class: "tiny muted mt", text: T("demoNote") })));
  setTimeout(function () { pw.focus(); }, 30);
}
var modalEl = null;
function showModal(box) { closeModal(); modalEl = h("div", { class: "modal", onclick: function (e) { if (e.target === modalEl) closeModal(); } }, h("div", { class: "box" }, box)); document.body.appendChild(modalEl); }
function closeModal() { if (modalEl) { modalEl.remove(); modalEl = null; } }
function toast(msg) {
  var t = h("div", { class: "toast", text: msg }); document.body.appendChild(t);
  setTimeout(function () { t.style.opacity = "0"; t.style.transition = ".3s"; setTimeout(function () { t.remove(); }, 320); }, 2600);
}
function copy(s) { try { navigator.clipboard.writeText(s); toast("📋 " + T("copied")); } catch (e) {
  var ta = document.body.appendChild(h("textarea", { value: s })); ta.select(); document.execCommand("copy"); ta.remove(); toast("📋 " + T("copied")); } }

/* ------------------------------------------------------------------ api/help */
function viewApi() {
  var L1 = state.lang === "ar";
  var rows = [
    ["GET", "/api/functions", L1 ? "قائمة الدوال مع الفلترة" : "list with filters",
     "?category=text&level=2&q=join&page=1&size=50&sort=name"],
    ["GET", "/api/functions/{id}", L1 ? "تفاصيل دالة + الدروس" : "function + lessons", ""],
    ["GET", "/api/exercises", L1 ? "تمارين حسب الدالة/المستوى" : "exercises by function/level", "?function=sum&level=2"],
    ["POST", "/api/exercises/{id}/validate", L1 ? "تصحيح المعادلة بنفس المحرك" : "grade a formula with the same engine",
     '{"formula":"=SUM(A2:A9)","sheet":"sales"} -> {ok,value,explainAr,explainEn,steps[]}'],
    ["GET", "/api/user/progress", L1 ? "تقدّم المستخدم" : "learner progress", ""],
    ["POST", "/api/user/progress", L1 ? "تسجيل إتمام درس" : "record lesson completion", '{"functionId":"sum","level":2}'],
    ["POST", "/api/data-generator", L1 ? "توليد بيانات للتمرين" : "generate exercise data", '{"dataset":"payroll","rows":25,"seed":7}'],
    ["GET", "/api/categories", L1 ? "الفئات الرسمية" : "the official categories", ""],
    ["POST", "/api/auth/login", L1 ? "دخول (JWT)" : "login (JWT)", '{"email":"","password":""} -> {token,user}'],
    ["GET", "/api/meta", L1 ? "إصدار الفهرس وتاريخ الجلب" : "catalog version + freshness", ""]
  ];
  var box = h("div", {});
  box.appendChild(h("h1", { text: "🔌 " + T("api") }));
  box.appendChild(h("p", { class: "muted", text: L1
    ? "عقد واجهة النسخة الكاملة (Node + Express + Prisma). هذا الموقع يعمل بدونه."
    : "Contract for the full deployment (Node + Express + Prisma). This site runs without it." }));
  var tbody = h("tbody", {});
  rows.forEach(function (r) {
    tbody.appendChild(h("tr", {}
      , h("td", {}
        , h("span", { class: "pill " + (r[0] === "GET" ? "ok" : "warn"), text: r[0] }))
      , h("td", {}, h("code", { text: r[1] }))
      , h("td", { class: "small", text: r[2] })
      , h("td", {}, h("code", { class: "tiny", text: r[3] }))
    ));
  });
  box.appendChild(h("div", { class: "card pad-0" }, h("table", { class: "plain" }
    , h("thead", {}, h("tr", {}, h("th", { text: "method" }), h("th", { text: "path" })
      , h("th", { text: L1 ? "الوظيفة" : "purpose" }), h("th", { text: "payload / query" })))
    , tbody
  )));
  return box;
}
function viewHelp() {
  return h("div", {}, h("h1", { text: T("help") }),
    h("div", { class: "grid g2" },
      h("div", { class: "card" }, h("h3", { text: state.lang === "ar" ? "كيف أتعلم هنا؟" : "How do I learn here?" }),
        h("ol", { class: "small" },
          h("li", { text: state.lang === "ar" ? "اختر فئة من القائمة الجانبية أو ابحث (اضغط /)." : "pick a category in the sidebar or press / to search." }),
          h("li", { text: state.lang === "ar" ? "اقرأ المستوى المطلوب، ثم شاهد الفيديو المضمّن." : "read the level, watch the embedded video." }),
          h("li", { text: state.lang === "ar" ? "جرّب المعادلة في المحاكي على بيانات حقيقية." : "try the formula in the simulator on real data." }),
          h("li", { text: state.lang === "ar" ? "حلّ التمرين ليُصحَّح آليًا ويُسجَّل تقدّمك." : "solve the exercise — graded instantly, recorded." }))),
      h("div", { class: "card" }, h("h3", { text: state.lang === "ar" ? "اختصارات" : "Shortcuts" }),
        h("table", { class: "plain" }, [
          ["/", state.lang === "ar" ? "بحث" : "search"], ["1 2 3", state.lang === "ar" ? "المستوى" : "level"],
          ["Enter", state.lang === "ar" ? "احسب في المحاكي" : "evaluate in simulator"], ["Ctrl/⌘ + Enter", state.lang === "ar" ? "تحقق من الإجابة" : "check answer"],
          ["Esc", state.lang === "ar" ? "إغلاق" : "close"]].map(function (r) { return h("tr", {}, h("td", {}, h("kbd", { text: r[0] })), h("td", { class: "small", text: r[1] })); })))),
    h("div", { class: "card mt" }, h("h3", { text: state.lang === "ar" ? "من أين تأتي البيانات؟" : "Where does the data come from?" }),
      h("p", { class: "small", text: state.lang === "ar"
        ? "الفهرس: صفحة «دوال حسب الفئة» من learn.microsoft.com (تُجلب بأمر تحديث). المحتوى: tools/content/core.py مكتوب يدويًا بالعربية والإنجليزية. الأمثلة والتمارين: تعمل على مولّد بيانات حقيقي (tools/seedgen/ds.py) وتُتحقق مقابل مرجع بايثون (tools/tests/refcheck.py) في CI. الفيديوهات: معرّفات موثّقة فقط من قناتَي excelisfun و KhaledShaaban."
        : "Catalog: the official learn.microsoft.com “functions by category” page. Lesson text: hand-written bilingual source in tools/content/core.py. Examples and exercises run on real generated data and are cross-checked against a Python reference in CI. Videos: only ids verified from the excelisfun and KhaledShaaban channels." })));
}

/* ------------------------------------------------------------------- keys */
document.addEventListener("keydown", function (e) {
  if (e.key === "/" && !/input|textarea|select/i.test(document.activeElement.tagName)) { e.preventDefault(); els.searchIn.focus(); }
  if (e.key === "Escape") { closeModal(); }
  if (/input|textarea|select/i.test(document.activeElement.tagName)) return;
  if (e.key === "1" || e.key === "2" || e.key === "3") set({ level: +e.key });
  if (e.key === "0") set({ level: 0 });
});

/* ------------------------------------------------------------------ render */
function applyChrome() {
  document.documentElement.lang = T("langTag");
  document.documentElement.dir = T("dir");
  document.documentElement.dataset.theme = state.theme;
  document.title = state.lang === "ar" ? "أكاديمية دوال إكسل" : "Excel Function Academy";
}
var VIEWS = { dash: viewDash, cat: viewCat, fn: viewFn, fav: viewFavs, sim: function () { return simViewStandalone(); },
  practice: viewPractice, progress: viewProgress, data: viewData, admin: viewAdmin, settings: viewSettings,
  api: viewApi, help: viewHelp };
function simViewStandalone() {
  var fid = route.arg || "sum"; var l = lessonFor(fid) || { name: "SUM", dataset: "sales", hasContent: false };
  var box = h("div", {});
  add(box, h("h1", { text: "🧮 " + T("simulator") }),
    h("div", { class: "row mb" }, h("span", { class: "tag", text: fid }),
      h("a", { class: "btn sm", href: "#/fn/" + fid + "/lesson", text: state.lang === "ar" ? "عودة للدرس" : "back to lesson" })),
    simPanel(fid, l));
  return box;
}
function render() {
  if (!ready) return;
  applyChrome(); buildTop(); buildFoot();
  var nav = clear(els.nav);
  add(nav,
    h("div", { class: "navlist" },
      [["dash", "🏠", T("dash")], ["practice", "🏋️", T("practice")], ["progress", "📈", T("progress")],
       ["data", "🎲", T("data")], ["fav", "⭐", T("favorites")], ["admin", "🛠", T("admin")],
       ["settings", "⚙️", T("settings")]].map(function (r) {
        return h("div", { class: "navitem " + (route.view === r[0] ? "active" : ""), onclick: function () { go("#/" + r[0]); }, role: "link", tabindex: "0" },
          h("span", { text: r[1] }), h("span", { class: "txt", text: r[2] })); })),
    h("h4", { text: T("browse") }),
    h("div", { class: "navlist" }, DB.cats.map(function (c) {
      var n = (DB.fnsByCat[c.id] || []).length;
      return h("div", { class: "navitem " + (route.view === "cat" && route.arg === c.id ? "active" : ""),
        onclick: function () { go("#/cat/" + c.id); }, role: "link", tabindex: "0" },
        h("span", { class: "dot", style: "background:" + (c.color || "var(--brand-2)") }),
        h("span", { class: "txt", text: L(c.name) }), h("span", { class: "n", text: String(n) })); })),
    h("h4", { text: "⭐ " + (state.lang === "ar" ? "محتوى كامل" : "full content") }),
    h("div", { class: "navlist" }, DB.fnList.map(function (f) {
      return h("div", { class: "funcrow " + (route.arg === f.id ? "active" : ""), onclick: function () { go("#/fn/" + f.id); }, role: "link", tabindex: "0" },
        h("span", { class: "nm", text: f.name }), h("span", { class: "pill lv" + f.level, text: "L" + f.level })); })),
    h("h4", { text: T("reminder") }),
    reminderCard());
  var v = VIEWS[route.view] || viewDash;
  clear(els.main).appendChild(v(route.arg));
  if (state.reminders.on) maybeRemind();
}
function reminderCard() {
  var r = state.reminders;
  var st = progStats(), left = st.total - st.done;
  return h("div", { class: "card", style: "padding:11px" },
    h("div", { class: "tiny muted", text: r.on ? ("⏰ " + r.time) : "🔕 " + T("reminder") }),
    h("div", { class: "small", text: state.lang === "ar" ? "بقي " + left + " درسًا لإتمام الفهرس" : left + " lessons left to finish the catalog" }),
    h("div", { class: "bar", style: "margin-top:6px" }, h("i", { style: "width:" + st.pct + "%" })),
    h("button", { class: "btn sm mt", style: "width:100%", text: state.lang === "ar" ? "5 دروس اليوم" : "5 for today",
      onclick: function () {
        var nx = (XA.catalog.functions || []).filter(function (f) { return !state.lessons[f.id]; }).slice(0, 5).map(function (f) { return f.id; });
        if (nx[0]) go("#/fn/" + nx[0]); } }));
}
function maybeRemind() {
  var today = new Date().toISOString().slice(0, 10);
  if (state.reminders.last === today) return;
  var now = new Date(), t = (state.reminders.time || "19:30").split(":");
  if (now.getHours() * 60 + now.getMinutes() >= (+t[0]) * 60 + (+t[1])) {
    set({ reminders: Object.assign({}, state.reminders, { last: today }) });
    toast(state.lang === "ar" ? "🔔 موعدك اليومي — افتح 5 دروس." : "🔔 daily time — open 5 lessons.");
  }
}

/* --------------------------------------------------------------------- init */
/* tiny hook so the headless smoke test (and nothing in the product path) can drive the router:
   jsdom never fires hashchange from a location.hash assignment. */
window.__xa = { h: h, add: add, T: T, clear: clear, L: L, DB: function () { return DB; },
                nav: function (hash) { location.hash = hash; parseHash(); render(); },
                state: function () { return state; }, render: render, evaluate: evaluate, XA: function () { return XA; } };
state = load();
boot(function () {
  ready = true; buildDB(); subs.push(function () { render(); });
  mount(); parseHash(); render();
});
})();
