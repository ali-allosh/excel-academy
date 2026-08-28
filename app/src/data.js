/**
 * data.js — one loader for the generated payloads, two modes:
 *   • dev / deployed app  → fetch ./data/*.json (served from ../docs via Vite publicDir, or /api)
 *   • graded flow         → POST /api/… when the server answers, otherwise the SAME engine locally
 * The engine (engine/excelEngine.cjs) is the only evaluator; the server uses the identical file,
 * so an answer graded offline and an answer graded by the API get the same verdict.
 */
const FILES = ["catalog", "categories", "functions", "exercises", "lesson-manifest", "lesson-meta", "videos", "datasets", "dataset-meta"];
let XA = null, Engine = null;

export async function loadData() {
  if (XA) return XA;
  const base = (import.meta.env && import.meta.env.BASE_URL) || "./";
  const get = async (name) => (await fetch(`${base}data/${name}.json`)).json();
  const vals = await Promise.all(FILES.map(get));
  XA = {};
  FILES.forEach((f, i) => { XA[f.replace(/-(\w)/g, (m, c) => c.toUpperCase())] = vals[i]; });
  await new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = `${base}engine.js`; s.onload = res; s.onerror = () => rej(new Error("engine.js missing"));
    document.head.appendChild(s);
  });
  Engine = window.ExcelEngine;
  return XA;
}
export const load = loadData;
export const data = () => XA;
export const engine = () => Engine;
export const evaluate = (formula, sheet = "sales") => {
  if (!Engine || !XA?.datasets) return { ok: false, error: "#LOADING!", value: null };
  if (!String(formula || "").startsWith("=")) return { ok: false, error: "#VALUE!", value: null };
  const r = Engine.evalFormula(formula, Engine.sheetResolver(XA.datasets, sheet));
  return r;
};

/** thin fetch wrapper: `via:"local"` means "server unreachable — caller must degrade gracefully". */
export async function api(path, { method, body, token } = {}) {
  const init = { method: method || (body ? "POST" : "GET"), headers: { "content-type": "application/json" } };
  if (token) init.headers.authorization = `Bearer ${token}`;
  if (body) init.body = JSON.stringify(body);
  try {
    const r = await fetch(path, init);
    const text = await r.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
    if (r.status === 404 && json?.error === "no_route") return { via: "local", status: 404, body: null };
    return { via: "server", ok: r.ok, status: r.status, body: json };
  } catch {
    return { via: "local", ok: false, status: 0, body: null };
  }
}
export const GET = (path) => api(path);
export const POST = (path, body, token) => api(path, { body, token });

/* ---- grading: server first, deterministic local engine as the fallback ---- */
export async function gradeOnServer(exercise, answer) {
  const r = await api(`/api/exercises/${exercise.id}/validate`, { body: answer });
  if (r.via === "server" && r.body && (r.ok || r.status === 200)) return { ...r.body, source: "server" };
  const key = exercise.answer;
  const mode = answer.formula ? (key.mode === "cell" ? "value" : key.mode || "value") : "cell";
  let ok = false, got = null, err = null, hints = [];
  if (mode === "cell") {
    got = String(answer.cell ?? "").replace(/[,\s]/g, "");
    ok = got === String(key.value).replace(/[,\s]/g, "");
  } else {
    const res = evaluate(answer.formula, answer.sheet || exercise.dataset);
    got = res.value; err = res.error || null; hints = res.hints || [];
    if (!err) ok = Math.abs(Number(got) - Number(key.value)) < 1e-6 + Math.abs(Number(key.value)) * 1e-9;
    if (!err && (key.mode === "both" || answer.requireCheck)) {
      try {
        const used = (engine().functionsUsed(answer.formula) || []).map((x) => x.toUpperCase());
        const req = (key.require || [exercise.functionName]).map((x) => String(x).toUpperCase());
        if (!req.every((f) => used.includes(f))) { ok = false; err = err || `REQUIRE:${req.join("+")}`; }
      } catch { /* engine helper unavailable */ }
    }
  }
  const ar = [], en = [];
  const code = err && typeof err === "object" ? (err.ar || err.en || JSON.stringify(err)) : String(err ?? "");
  const show = (v) => (v && typeof v === "object" ? (v.ar || v.en || JSON.stringify(v)) : Array.isArray(v) ? `[${v.length}]` : String(v ?? ""));
  if (err) { ar.push(`صيغتك تُرجع ${code} — راجع الاقتباسات والأقواس ونطاق الأعمدة.`); en.push(`your formula returns ${code} — check quotes, parentheses and the column range.`); }
  else if (!ok) { ar.push(`القيمة الناتجة ${show(got)} لا تطابق المطلوب ${show(key.value)}.`); en.push(`you got ${show(got)}, the key expects ${show(key.value)}.`); }
  else if (mode !== "cell") { ar.push("ممتاز — الصيغة تُرجع القيمة الصحيحة وتستخدم الدوال المطلوبة."); en.push("correct — the formula returns the key value and uses the required functions."); }
  return { ok, mode, got, expected: key.value, error: err, hints, explainAr: ar, explainEn: en,
           require: key.require || null, formula: key.formula, source: "local-engine" };
}

/* ---- CMS write: validated on the server when it is up, mirrored locally always ---- */
export async function publishLesson(id, payload, token) {
  const r = await api(`/api/functions/${id}/lesson`, { body: payload, token });
  return { via: r.via, status: r.status, body: r.body, accepted: r.ok };
}
export async function pushProgress(payload, token) {
  const r = await api("/api/user/progress", { body: payload, token });
  return { via: r.via, status: r.status, body: r.body, accepted: r.ok };
}
