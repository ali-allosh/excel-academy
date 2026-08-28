/** i18n.js — the Arabic-first string table. `L()` resolves the bilingual {ar,en} objects the
 *  seed carries; every visible label in the product goes through one of these two helpers. */
const STR = {
  appTitle: ["أكاديمية دوال إكسل", "Excel Function Academy"],
  appSub: ["منهج مايكروسوفت الرسمي · محاكي تفاعلي · تصحيح آلي", "Official Microsoft taxonomy · live simulator · auto-graded"],
  dash: ["الرئيسية", "Dashboard"], browse: ["الفئات", "Categories"], practice: ["التمارين", "Practice"],
  data: ["مولّد البيانات", "Data generator"], progress: ["تقدّمي", "My progress"],
  admin: ["لوحة المحتوى", "Content studio"], settings: ["الإعدادات", "Settings"],
  search: ["ابحث عن دالة، مثال: VLOOKUP أو بحث", "Search a function, e.g. VLOOKUP"],
  all: ["الكل", "All"], funcs: ["دالة", "functions"], of: ["من", "of"],
  level: ["المستوى", "Level"], simulator: ["المحاكي", "Simulator"], result: ["النتيجة", "Result"],
  hints: ["تلميحات التصحيح", "Fix-it hints"], exercise: ["تمرين", "Exercise"],
  submit: ["تحقّق من إجابتي", "Check my answer"], correct: ["إجابة صحيحة 🎉", "Correct 🎉"],
  wrong: ["ليست مطابقة", "Not matching"], reveal: ["أظهر حلاً", "Show a solution"],
  tryIt: ["جرّبها في المحاكي", "Try it in the simulator"], video: ["الشرح المصوّر", "Video lesson"],
  login: ["دخول", "Sign in"], logout: ["خروج", "Sign out"], print: ["اطبع / احفظ PDF", "Print / save PDF"],
  markDone: ["وسم كمكتمل", "Mark complete"], done: ["مكتمل", "Done"], next: ["التالي", "Next"],
  empty: ["لا نتائج مطابقة", "No matches"], copy: ["نسخ", "Copy"],
  rowsN: ["عدد الصفوف", "Rows"], seed: ["البذرة", "Seed"], generate: ["ولّد", "Generate"],
  api: ["واجهة البرمجة", "API"],
  generator: ["مولّد البيانات", "Data generator"], cms: ["محرّر المحتوى", "Content editor"],
  dataset: ["مجموعة البيانات", "Dataset"], preview: ["معاينة", "Preview"], export: ["تصدير", "Export"],
  check: ["تحقّق من الأمثلة", "Validate examples"], match: ["مطابق ✓", "matches ✓"],
  expected: ["القيمة المرجعية", "Expected value"], formula: ["الصيغة", "Formula"], syntax: ["الصيغة العامة", "Syntax"],
  goal: ["هدف المستوى", "Level goal"], function: ["الدالة", "Function"], local: ["حُفظ محليًا", "saved locally"],
  offline: ["الخادم غير متاح — تمت المعاينة بالمحرك المحلي", "server unavailable — previewed with the local engine"],
  genBtn: ["ولّد الآن", "Generate"], answer: ["نموذج الإجابة", "Answer template"],

};
export function mkT(lang) {
  const T = (k) => (STR[k] ? (lang === "ar" ? STR[k][0] : STR[k][1]) : k);
  T.L = (o) => {
    if (o == null) return "";
    if (typeof o === "string" || typeof o === "number") return String(o);
    if (Array.isArray(o)) return o.map(T.L).filter(Boolean).join(" · ");
    if (typeof o === "object") { const p = lang === "ar" ? [o.ar, o.en] : [o.en, o.ar];
      for (const v of p) if (typeof v === "string") return v;
      for (const v of p) if (v && typeof v === "object") { const r = T.L(v); if (r) return r; } }
    return "";
  };
  T.lv = (n) => (lang === "ar" ? ["مبتدئ", "متوسط", "احترافي"] : ["Beginner", "Intermediate", "Advanced"])[n - 1] || "";
  T.lang = lang;
  return T;
}
