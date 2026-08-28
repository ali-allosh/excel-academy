/** lesson.js — turns a catalog row into the lesson object the UI renders.
 *  Authored lessons come from seed/functions.json (written by hand in tools/content/core.py);
 *  everything else is derived, exactly like the standalone build does, so the two shapes agree. */
import { data } from "./data.js";

export const LV = { 1: ["مبتدئ", "Beginner"], 2: ["متوسط", "Intermediate"], 3: ["احترافي", "Advanced"] };
export const lvLabel = (n, lang) => (LV[n] || ["", ""])[lang === "ar" ? 0 : 1];
/** L() resolves the bilingual {ar,en} objects the seed carries. It is deliberately total: it
 *  flattens nested bilingual values, joins arrays and returns "" for anything unrenderable, so a
 *  React "objects are not valid as a child" crash can never reach a learner's screen. */
export function L(o, lang) {
  if (o == null || o === false) return "";
  if (typeof o === "string" || typeof o === "number" || typeof o === "boolean") return String(o);
  if (Array.isArray(o)) return o.map((x) => L(x, lang)).filter(Boolean).join(" · ");
  if (typeof o === "object") {
    const pick = lang === "ar" ? [o.ar, o.en] : [o.en, o.ar];
    for (const v of pick) { if (typeof v === "string" || typeof v === "number") return String(v); }
    for (const v of pick) { if (v && typeof v === "object") { const inner = L(v, lang); if (inner) return inner; } }
    for (const v of Object.values(o)) { if (typeof v === "string") return v; }
  }
  return "";
}

export function lessonFor(id, lang, overrides = {}) {
  const d = data();
  const cat = d.catalog.functions.find((f) => f.id === id);
  if (!cat) return null;
  const authored = d.functions.functions.find((f) => f.id === id);
  if (authored) {
    const o = overrides[authored.id] || {};
    return { ...authored, ...o, hasContent: true, cat, name: cat.name };
  }
  const man = (d.lessonManifest.rows || []).find((r) => r.id === id) || {};
  const levels = (man.levels || [cat.level || 2]).map((lv) => ({
    level: lv,
    goal: {
      ar: `تطبيق ${cat.name} في مستوى ${lvLabel(lv, "ar")}: ${cat.summaryAr || ""}`.replace(" : ", ": "),
      en: `Use ${cat.name} at ${lvLabel(lv, "en")} level: ${cat.summaryEn || ""}`,
    },
    examples: [{ title: `${cat.name} L${lv}`, formula: `${cat.name}(…)`, noteAr: d.lessonMeta.noteAr, noteEn: d.lessonMeta.noteEn,
      table: { head: ["Data", "Result"], rows: [["", ""]] } }],
  }));
  return { id, name: cat.name, nameAr: cat.nameAr, category: cat.canonicalCategory, level: cat.level, levels,
    syntax: `${cat.name}(argument1, [argument2], …)`, params: [], mistakes: [], tips: [], exercises: [],
    videos: man.search ? [{ kind: "search", query: `${cat.name} excel function`, channel: "excelisfun" }] : [],
    dataset: "sales", shell: true, hasContent: false, cat,
    unsupported: man.unsupported, machineTranslated: man.mt };
}
export const progressPct = (lessons) => {
  const d = data();
  const total = d.catalog.totalFunctions;
  return { done: Object.keys(lessons).filter((k) => lessons[k]).length, total, pct: Math.round(Object.keys(lessons).filter((k) => lessons[k]).length / total * 1000) / 10 };
};
