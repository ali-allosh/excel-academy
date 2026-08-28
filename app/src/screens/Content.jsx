import { useEffect, useMemo, useState } from "react";
import { useStore, lessonKey } from "../store.js";
import { data, api, GET, evaluate, engine, publishLesson } from "../data.js";
import { useT, Pill, Formula, SheetTable } from "../App.jsx";
import { L, lessonFor } from "../lesson.js";

// the five patterns the backend actually implements (GET/POST /api/data-generator) — the list is
// refreshed from the server when it answers, so the UI can never offer a pattern that 400s.
const PATTERNS = [
  ["sum-range", "مجموع قيم العمود", "total of a column"], ["avg-all", "متوسط العمود", "average of a column"],
  ["count-over", "عدّ القيم فوق الوسيط", "count above the median"], ["max-min", "الفرق بين الأكبر والأصغر", "spread (max − min)"],
  ["top-1", "أكبر قيمة", "largest value"],
];

export default function Content({ tab }) {
  const T = useT();
  const s = useStore();
  tab = tab && tab !== "lesson" ? tab : "gen";
  return (
    <div>
      <h1>🛠 {T("admin")}</h1>
      <div className="tabs" role="tablist">{[["gen", `🎲 ${T("generator")}`], ["cms", `📝 ${T("cms")}`], ["auth", `🔐 ${T.lang === "ar" ? "الحساب" : "account"}`]]
        .map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => s.navigate("content", "", k)}>{l}</button>)}</div>
      {tab === "cms" ? <Cms /> : tab === "auth" ? <Account /> : <Generator />}
    </div>
  );
}

function Generator() {
  const T = useT();
  const s = useStore();
  const d = data();
  const [pats, setPats] = useState(PATTERNS);
  const [ds, setDs] = useState(null);
  const [p, setP] = useState({ dataset: "payroll", rows: 12, seed: 7, spread: 0.18, pattern: "sum-range", includeGrid: true, asExercise: false });
  const [out, setOut] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    GET("/api/data-generator").then((r) => {
      if (!live || r.via !== "server" || !r.body) return;
      const known = PATTERNS.map((x) => x[0]);
      const extra = (r.body.patterns || []).filter((x) => !known.includes(x)).map((x) => [x, x, x]);
      if (extra.length) setPats([...PATTERNS, ...extra]);
      if (r.body.datasets?.length) setDs(r.body.datasets);
    });
    return () => { live = false; };
  }, []);
  const local = useMemo(() => {
    // deterministic offline preview (same generator maths as the backend) so the screen never blocks
    const ds = d.datasets[p.dataset];
    if (!ds) return null;
    let a = (p.seed >>> 0) || 1;
    const rnd = () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296);
    const nRows = Array.isArray(ds.rows) ? ds.rows.length : (ds.rows || 0);
    const idx = [...Array(nRows).keys()].sort(() => rnd() - 0.5).slice(0, Math.min(p.rows, nRows));
    // dataset shape (identical to the Pages build): cols = [{k, ar, en, t}], rows = values[]
    const head = (ds.cols || []).map((c) => c.k || c.name || String(c));
    const isNum = (i) => { const c = (ds.cols || [])[i] || {}; return c.t === "num" || /Amount|Qty|Salary|Price|Total|Pay|Cost|Score/i.test(c.k || c.en || ""); };
    const rows = idx.map((ri) => (ds.rows[ri] || []).map((v, ci) => (typeof v === "number" && isNum(ci)
      ? Math.round(v * (1 + (rnd() - 0.5) * 2 * p.spread) * 100) / 100 : v)));
    return { head, rows, sheet: `${p.dataset}_gen${p.seed}` };
  }, [d, p]);
  const run = async () => {
    setBusy(true);
    const r = await api("/api/data-generator", { body: p });
    setBusy(false);
    if (r.via === "server" && r.body) { setOut({ ...r.body, patterns: r.body.question ? [r.body.question] : [] }); s.notify(`🎲 ${r.body.id}`); }
    else { setOut(null); s.notify(T("offline")); }
  };
  const grid = out?.grid || local;
  return (
    <div className="col">
      <div className="card">
        <div className="row between"><h3>🎲 {T("generator")}</h3><Pill>{out ? `POST /api/data-generator · ${out.id}` : "preview (offline)"}</Pill></div>
        <div className="row mt" style={{ alignItems: "flex-end" }}>
          <label className="field"><span>{T("dataset")}</span>
            <select className="input" value={p.dataset} onChange={(e) => setP({ ...p, dataset: e.target.value })}>
              {(ds || Object.keys(d.datasets)).map((k) => <option key={k}>{k}</option>)}</select></label>
          {[["rows", 1, 500], ["seed", 0, 99999]].map(([k, mn, mx]) => (
            <label key={k} className="field"><span>{k}</span>
              <input className="input" type="number" min={mn} max={mx} value={p[k]}
                onChange={(e) => setP({ ...p, [k]: +e.target.value || 0 })} /></label>))}
          <label className="field"><span>spread</span>
            <input className="input" type="number" step="0.01" min="0" max="0.9" value={p.spread}
              onChange={(e) => setP({ ...p, spread: +e.target.value || 0 })} /></label>
          <label className="field"><span>{T.lang === "ar" ? "النمط" : "pattern"}</span>
            <select className="input" value={p.pattern} onChange={(e) => setP({ ...p, pattern: e.target.value })}>
              {pats.map(([v, ar, en]) => <option key={v} value={v}>{T.lang === "ar" ? ar : en} · {v}</option>)}</select></label>
          <button className="btn primary" onClick={run} disabled={busy}>{busy ? "…" : T("genBtn")}</button>
        </div>
        {out && <p className="small mt">{L(out.question, T.lang)}</p>}
      </div>
      {out?.answerTemplate && (
        <div className="card"><h3>{T("answer")}</h3><Formula>{out.answerTemplate.formula}</Formula>
          <p className="tiny muted">{T.lang === "ar" ? "الصيغة المرجعية محسوبة على الورقة المولّدة نفسها — تُرسل مع /api/validate (datasets) لتصحيح فوري." : "the reference formula is computed on the generated sheet itself and is graded through /api/validate with the generated datasets."}</p></div>)}
      {grid && (
        <div className="card"><h3>🧾 {T("preview")} · {out?.id || local.sheet}</h3>
          <div className="grid-sheet" style={{ maxHeight: 420 }}>
            <table className="xl"><thead><tr><th>#</th>{grid.head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
              <tbody>{grid.rows.slice(0, 40).map((r, i) => <tr key={i}><th>{i + 2}</th>{r.map((v, j) => <td key={j} className={typeof v === "number" ? "num" : ""}>{String(v)}</td>)}</tr>)}</tbody></table>
          </div>
          <div className="row mt">
            <span className="tiny muted">{grid.rows.length} rows</span>
            <button className="btn sm" onClick={() => navigator.clipboard?.writeText(JSON.stringify(grid.rows))}>{T("export")}: JSON</button>
            <button className="btn sm" onClick={() => {
              const csv = [grid.head.join(","), ...grid.rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))].join("\n");
              const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = `${out?.id || "sheet"}.csv`; a.click();
            }}>CSV</button>
          </div>
        </div>)}
      {out?.patterns?.length > 0 && (
        <div className="card"><h3>{T.lang === "ar" ? "قوالب جاهزة" : "exercise templates"}</h3>
          <div className="col" style={{ gap: 8 }}>{out.patterns.map((x, i) => (
            <div key={i} className="notice small"><b>{L(x.prompt, T.lang)}</b>
              <div className="row tight mt"><Formula className="small">{x.formula}</Formula><Pill tone="ok">{x.answer}</Pill></div>
            </div>))}</div></div>)}
    </div>
  );
}

function Cms() {
  const T = useT();
  const s = useStore();
  const d = data();
  const [id, setId] = useState(d.functions.functions[0]?.id || "sum");
  const lesson = useMemo(() => lessonFor(id, T.lang, s.overrides), [id, T.lang, s.overrides]);
  const [form, setForm] = useState({ syntax: "", goal: "", formula: "", expected: "" });
  useEffect(() => {
    const lv = lesson.levels[0];
    setForm({ syntax: lesson.syntax || "", goal: L(lv?.goal, T.lang), formula: lv?.examples?.[0]?.formula || "", expected: "" });
    const r = evaluate(lv?.examples?.[0]?.formula || "", lesson.dataset);
    setForm((f) => ({ ...f, expected: r.ok ? String(Math.round(r.value * 1e6) / 1e6) : "" }));
  }, [id, T.lang]);
  const [checks, setChecks] = useState([]);
  const cat = lesson.cat || {};
  const cat_name = cat.name || id;
  const runChecks = async () => {
    const out = [];
    for (const lv of lesson.levels) for (const ex of lv.examples || []) {
      const body = { formula: ex.formula, sheet: lesson.dataset, ...(ex.expect ? { expect: ex.expect } : {}) };
      const r = await api("/api/validate", { body });
      const local = evaluate(ex.formula, lesson.dataset);
      out.push({ formula: ex.formula, ok: r.via === "server" && r.body ? !!r.body.ok : !!local.ok,
                 value: r.via === "server" && r.body ? r.body.value : local.value,
                 note: r.via === "server" && r.body ? (r.body.error || r.body.explainEn?.[0] || "ok") : (local.error ? `local: ${local.error}` : "local engine") });
    }
    setChecks(out);
  };
  const save = async () => {
    s.saveLesson(id, { syntax: form.syntax, levelPatch: { goal: { ar: form.goal, en: form.goal }, examples: [{ title: `${cat_name} · ${T("formula")}`, formula: form.formula, expect: form.expected }] } });
    const payload = { level: lesson.levels[0]?.level || 1, goal: { ar: form.goal, en: form.goal },
                      examples: [{ title: `${cat.name} L${lesson.levels[0]?.level || 1}`, formula: form.formula, noteEn: form.expected ? `expected ${form.expected}` : "" }], published: true };
    const r = await publishLesson(id, payload, s.token);
    if (r.accepted) s.notify("✔ published via API");
    else if (r.status === 422) s.notify(`✗ ${T.lang === "ar" ? "الصيغة لا تُقيَّم على البيانات" : "formula does not evaluate on the data"}: ${JSON.stringify(r.body?.detail)}`);
    else if (r.status === 401 || r.status === 403) s.notify(`✗ ${T.lang === "ar" ? "يلزم تسجيل دخول بصلاحية AUTHOR/ADMIN" : "needs an AUTHOR/ADMIN login"}`);
    else s.notify(`✔ ${T("local")}`);
  };
  const preview = useMemo(() => evaluate(form.formula, lesson.dataset), [form.formula, lesson.dataset]);
  return (
    <div className="split">
      <div className="card">
        <h3>{T("cms")}</h3>
        <div className="col" style={{ gap: 10 }}>
          <label className="field"><span>{T("function")}</span>
            <select className="input" value={id} onChange={(e) => setId(e.target.value)}>
              {[...new Set([...d.functions.functions.map((f) => f.id), ...(d.catalog.functions || []).slice(0, 80).map((f) => f.id)])].map((x) => <option key={x}>{x}</option>)}</select></label>
          <label className="field"><span>{T("syntax")}</span>
            <input className="input mono" value={form.syntax} onChange={(e) => setForm({ ...form, syntax: e.target.value })} /></label>
          <label className="field"><span>{T("goal")}</span>
            <textarea className="input" rows={2} value={form.goal} onChange={(e) => setForm({ ...form, goal: e.target.value })} /></label>
          <label className="field"><span>{T("formula")}</span>
            <textarea className="finput" rows={2} value={form.formula} onChange={(e) => setForm({ ...form, formula: e.target.value })} /></label>
          <div className="row">
            <span className="tiny muted">{T("result")}:</span>
            <span className="mono small">{preview.error || JSON.stringify(preview.value)}</span>
          </div>
          <div className="field"><span>{T("expected")}</span>
            <div className="row tight"><input className="input" style={{ maxWidth: 180 }} value={form.expected}
              onChange={(e) => setForm({ ...form, expected: e.target.value })} />
              <Pill tone={preview.ok && String(preview.value) === String(form.expected) ? "ok" : preview.ok ? "warn" : "bad"}>
                {preview.ok && String(preview.value) === String(form.expected) ? T("match") : "≠"}</Pill></div></div>
          <div className="row">
            <button className="btn primary" onClick={save}>💾 {T("save")}</button>
            <button className="btn" onClick={runChecks}>{T("check")}</button>
          </div>
          <p className="tiny muted">{s.user ? `→ ${s.user.role} · POST /api/functions/${id}/lesson` : `→ ${T("local")}`}</p>
        </div>
      </div>
      <div className="col">
        <div className="card"><h3>{T("preview")}</h3>
          <Formula>{form.formula}</Formula>
          <p className="small">{form.goal}</p>
        </div>
        <div className="card"><h3>✔ {T("check")}</h3>
          {(checks.length ? checks : lesson.levels.flatMap((l) => l.examples || []).map((ex) => ({ ...ex, ok: null }))).map((c, i) => (
            <div key={i} className="row tight" style={{ marginBottom: 6 }}>
              <Pill tone={c.ok === true ? "ok" : c.ok === false ? "bad" : ""}>{c.ok === null ? "—" : c.ok ? "✓" : "✗"}</Pill>
              <code className="small">{c.formula}</code>
              <span className="tiny muted">{Array.isArray(c.value) ? "[ ]" : typeof c.value === "number" ? Math.round(c.value * 100) / 100 : ""} · {typeof c.note === "string" ? c.note : ""}</span>
            </div>))}
          <p className="tiny muted">{T.lang === "ar" ? "كل مثال تُحقَّق قيمته على مجموعة البيانات الحقيقية الخاصة به قبل النشر." : "every example is evaluated against its own real dataset before publishing."}</p>
        </div>
      </div>
    </div>
  );
}

function Account() {
  const T = useT();
  const s = useStore();
  const [em, setEm] = useState("demo@excel.academy");
  const [pw, setPw] = useState("demo1234");
  return (
    <div className="col" style={{ maxWidth: 460 }}>
      <div className="card">
        <h3>{s.user ? `👤 ${s.user.name}` : T("login")}</h3>
        {s.user ? (
          <div className="col">
            <div className="row tight"><Pill tone="ok">{s.user.role}</Pill><span className="tiny muted">{s.user.email}</span></div>
            <div className="row"><button className="btn" onClick={() => s.login(null, null)}>{T("logout")}</button></div>
          </div>
        ) : (
          <div className="col">
            <input className="input" value={em} onChange={(e) => setEm(e.target.value)} placeholder="email" />
            <input className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="password" />
            <button className="btn primary" onClick={async () => {
              const r = await api("/api/auth/login", { body: { email: em, password: pw } });
              if (r.via === "server" && r.body?.token) { s.login(r.body.token, r.body.user); s.notify(`✔ ${r.body.user.name} · ${r.body.user.role}`); }
              else s.notify(T("offline"));
            }}>{T("login")}</button>
            <p className="tiny muted">{T.lang === "ar" ? "حسابات تجريبية: demo@excel.academy / admin@excel.academy — كلمة السر demo1234" : "demo accounts: demo@excel.academy / admin@excel.academy — password demo1234"}</p>
          </div>
        )}
      </div>
    </div>
  );
}
