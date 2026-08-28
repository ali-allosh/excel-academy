import { useEffect, useMemo, useRef, useState } from "react";
import { useStore, lessonKey } from "../store.js";
import { data, engine, evaluate, gradeOnServer } from "../data.js";
import { useT, Pill, Formula, SheetTable, Video } from "../App.jsx";
import { L, lvLabel, lessonFor } from "../lesson.js";

const letter = (i) => { let s = ""; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = (i - m - 1) / 26; } return s; };
const fmt = (v) => (Array.isArray(v) ? v.map(fmt).join("  |  ") : v == null ? "" : typeof v === "number" ? String(Math.round(v * 1e9) / 1e9) : String(v));

export default function FunctionDetail({ id, tab }) {
  const T = useT();
  const s = useStore();
  const lesson = useMemo(() => lessonFor(id, T.lang, s.overrides), [id, T.lang, s.overrides]);
  useEffect(() => { if (id) s.visit(id); }, [id]);
  if (!lesson) return <div className="notice">unknown function: {id}</div>;
  const cat = lesson.cat;
  const level = s.level || lesson.levels[0]?.level || cat.level;
  const lv = lesson.levels.find((x) => x.level === level) || lesson.levels[0];
  const TABS = [["lesson", T.lang === "ar" ? "الدرس" : "Lesson"], ["sim", T("simulator")], ["practice", T("practice")],
    ["mistakes", T.lang === "ar" ? "أخطاء شائعة" : "Common mistakes"], ["catalog", T.lang === "ar" ? "الفهرس" : "Catalog"]];
  const which = tab === "ex" ? "practice" : tab || "lesson";
  return (
    <div>
      <div className="row between mb">
        <div>
          <div className="row tight">
            <h1 className="mono" style={{ margin: 0 }}>{T.lang === "ar" && cat.nameAr ? `${cat.nameAr} ` : ""}{cat.name}</h1>
            <button className={`star ${s.favs.includes(id) ? "on" : ""}`} onClick={() => s.toggleFav(id)}>★</button>
            {cat.isDynamicArray && <Pill>spill</Pill>}
            {cat.isPreview && <Pill tone="warn">preview</Pill>}
            {cat.since && <span className="tag">Excel {cat.since}</span>}
            {lesson.hasContent ? <Pill tone="ok">{T.lang === "ar" ? "محتوى كامل" : "full content"}</Pill>
              : <Pill tone="warn">{T.lang === "ar" ? "صفحة مُولّدة آليًا" : "auto-generated shell"}</Pill>}
            {cat.supported === false ? <Pill tone="bad">{T.lang === "ar" ? "غير مدعومة في المحاكي" : "not in the simulator"}</Pill>
              : <Pill tone="ok">{T.lang === "ar" ? "تعمل في المحاكي" : "runs in the simulator"}</Pill>}
            {cat.machineTranslated && <Pill tone="warn">{T.lang === "ar" ? "ترجمة آلية — تنتظر مراجعة" : "machine translated — awaiting review"}</Pill>}
          </div>
          <div className="muted">{L({ ar: cat.summaryAr, en: cat.summaryEn }, T.lang)}</div>
        </div>
        <div className="row tight">
          <a className="btn sm" target="_blank" rel="noopener" href={cat.msUrl}>Microsoft ↗</a>
          <button className="btn sm primary" onClick={() => s.navigate("fn", id, "sim")}>{T("tryIt")}</button>
        </div>
      </div>
      <div className="tabs" role="tablist">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={which === k} onClick={() => s.navigate("fn", id, k)}>{label}</button>))}
      </div>
      {which === "sim" && <Simulator lesson={lesson} />}
      {which === "practice" && <Exercises lesson={lesson} />}
      {which === "mistakes" && <Mistakes lesson={lesson} />}
      {which === "catalog" && <CatalogTab lesson={lesson} />}
      {which === "lesson" && <Lesson lesson={lesson} lv={lv} level={level} />}
    </div>
  );
}

function Lesson({ lesson, lv, level }) {
  const T = useT();
  const s = useStore();
  const key = lessonKey(lesson.id, level);
  const done = !!s.lessons[key];
  const exs = (lesson.exercises || []).filter((e) => e.level === level);
  const idx = lesson.levels.findIndex((x) => x.level === level);
  return (
    <div className="split rev">
      <div className="col">
        <div className="card">
          <h3>{T("level")}</h3>
          <div className="lessons">
            {lesson.levels.map((l, i) => (
              <div key={l.level} role="button" tabIndex={0}
                className={`lesson ${l.level === level ? "active" : ""} ${s.lessons[lessonKey(lesson.id, l.level)] ? "done" : ""}`}
                onClick={() => s.set({ level: l.level })} onKeyDown={(e) => e.key === "Enter" && s.set({ level: l.level })}>
                <span className="no">{i + 1}</span>
                <span className="col" style={{ gap: 0, minWidth: 0 }}>
                  <span className="t">{T.lang === "ar" ? `المستوى ${l.level}` : `Level ${l.level}`} · {lvLabel(l.level, T.lang)}</span>
                  <span className="s">{L(l.goal, T.lang)}</span>
                </span>
                <Pill tone={`lv${l.level}`}>L{l.level}</Pill>
              </div>))}
          </div>
          <div className="row mt">
            <button className={`btn sm ${done ? "" : "primary"}`} onClick={() => s.markLesson(key, !done)}>
              {done ? `${T("done")} ✓` : T("markDone")}</button>
            <button className="btn sm" onClick={() => {
              const nx = lesson.levels[idx + 1] || lesson.levels[0];
              s.set({ level: nx.level }); s.notify(`${T.lang === "ar" ? "المستوى" : "Level"} ${nx.level}`);
            }}>{T("next")} →</button>
          </div>
        </div>
        <Video lesson={lesson} level={level} />
      </div>
      <div className="col">
        <div className="card">
          <div className="row between"><h3>{T.lang === "ar" ? "🎯 هدف المستوى" : "🎯 Level goal"}</h3><Pill tone={`lv${level}`}>L{level}</Pill></div>
          <p>{L(lv.goal, T.lang)}</p>
        </div>
        {(lv.examples || []).map((ex, i) => <Example key={i} ex={ex} lesson={lesson} i={i} exs={exs} />)}
        {!lesson.hasContent && (
          <div className="notice shell"><b>{T.lang === "ar" ? "صفحة مُولّدة آليًا" : "auto-generated shell"} — </b>
            {T.lang === "ar"
              ? "المحتوى التعليمي لهذه الدالة لم يُكتب بعد؛ الصفحة معروضة من الفهرس الرسمي وتُكملها لوحة المحتوى."
              : "the lesson text is not authored yet; this page comes from the official catalog and is finished in the content studio."}
            <div className="row mt"><button className="btn sm" onClick={() => s.navigate("content")}>{T("admin")}</button></div>
          </div>)}
      </div>
    </div>
  );
}

function Example({ ex, lesson, i }) {
  const T = useT();
  const s = useStore();
  const res = useMemo(() => (String(ex.formula).startsWith("=") ? evaluate(ex.formula, lesson.dataset) : { error: null, value: null }), [ex.formula, lesson.dataset]);
  const t = ex.table || { head: [], rows: [] };
  return (
    <div className="card" style={{ borderColor: "var(--line-2)" }}>
      <div className="row between">
        <h4>{i + 1}. {L(ex.title, T.lang)}</h4>
        <div className="row tight">
          <button className="btn sm" onClick={() => { navigator.clipboard?.writeText(ex.formula); s.notify(`📋 ${T("copy")}`); }}>{T("copy")}</button>
          <button className="btn sm" onClick={() => s.navigate("fn", lesson.id, "sim")}>{T("tryIt")}</button>
        </div>
      </div>
      <Formula>{ex.formula}</Formula>
      <div className="row between mt">
        <div className={`result ${res.error ? "err" : ""}`} style={{ flex: 1 }}>
          <span className="tiny">{T("result")}:</span><span className="v">{res.error ? L(res.error, T.lang) : fmt(res.value)}</span>
        </div>
        {res.ok && Array.isArray(res.value) && <span className="tag">spill</span>}
      </div>
      <div className="mt">
        <div className="grid-sheet" style={{ maxHeight: 230 }}>
          <table className="xl">
            <thead><tr><th>#</th>{(t.head || []).map((c) => <th key={c}>{c}</th>)}</tr></thead>
            <tbody>{(t.rows || []).map((r, ri) => (
              <tr key={ri}><th>{ri + 2}</th>{r.map((c, ci) => <td key={ci} className={typeof c === "number" ? "num" : ""}>{fmt(c)}</td>)}</tr>))}
            </tbody>
          </table>
        </div>
      </div>
      {(ex.noteAr || ex.noteEn) && <p className="small muted mt">{L({ ar: ex.noteAr, en: ex.noteEn }, T.lang)}</p>}
    </div>
  );
}

function Simulator({ lesson }) {
  const T = useT();
  const s = useStore();
  const d = data();
  const [sheet, setSheet] = useState(lesson.dataset || "sales");
  const [f, setF] = useState(`=${lesson.name}(`);
  const box = useRef(null);
  const res = useMemo(() => evaluate(f, sheet), [f, sheet]);
  const grid = useMemo(() => engine().datasetGrid(d.datasets[sheet] || d.datasets.sales, {}), [d, sheet]);
  const used = useMemo(() => { try { return engine().functionsUsed(f); } catch { return []; } }, [f]);
  const hints = useMemo(() => { try { return engine().contextHints(f, engine().sheetResolver(d.datasets, sheet)).slice(0, 14); } catch { return []; } }, [f, sheet, d]);
  const mark = (ri, ci) => new RegExp(`\\b${letter(ci)}[0-9]`).test(f.toUpperCase());
  const insert = (i) => {
    const L1 = letter(i);
    const p = box.current?.selectionStart ?? f.length;
    const nx = f.slice(0, p) + `${L1}2:${L1}${grid.rows.length + 1}` + f.slice(p);
    setF(nx); box.current?.focus();
  };
  return (
    <div className="col">
      <div className="card">
        <div className="row between">
          <h3>🧮 {T("simulator")}</h3>
          <div className="row tight">
            <select className="input" style={{ maxWidth: 240 }} value={sheet} onChange={(e) => setSheet(e.target.value)}>
              {Object.keys(d.datasets).map((k) => <option key={k} value={k}>{k} · {d.datasetMeta[k].rows}×{d.datasetMeta[k].cols.length}</option>)}
            </select>
            <button className="btn sm" onClick={() => { navigator.clipboard?.writeText(f); s.notify(`📋 ${T("copy")}`); }}>📋</button>
          </div>
        </div>
        <div className="mt"><textarea ref={box} className="finput" rows={2} spellCheck={false} value={f}
          onChange={(e) => setF(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} /></div>
        <div className="mt"><div className={`result ${res.error ? "err" : ""}`}>
          <span className="tiny">{T("result")}</span><span className="v">{res.error ? L(res.error, T.lang) : fmt(res.value)}</span>
          {res.ok && res.spill && <span className="tag">spill</span>}
        </div></div>
        {res.ok && res.steps?.length > 0 && (
          <details className="mt"><summary className="small muted">{T.lang === "ar" ? "خطوات الحل" : "Steps"} ({res.steps.length})</summary>
            <ol className="small mono">{res.steps.slice(0, 40).map((x, i) => <li key={i}>{x}</li>)}</ol></details>)}
      </div>
      <div className="card pad-0">
        <div className="card-hd"><h3>{T.lang === "ar" ? "ورقة البيانات" : "Sheet"} · {sheet}</h3>
          <span className="tiny muted">{T.lang === "ar" ? "اضغط رأس العمود لإدراج نطاقه" : "click a column header to insert its range"}</span></div>
        <div style={{ padding: 0 }}>
          <div className="grid-sheet" style={{ maxHeight: 420, border: 0, borderRadius: 0 }}>
            <table className="xl">
              <thead><tr><th />{grid.cols.map((c, i) => <th key={c.name} style={{ cursor: "pointer" }} onClick={() => insert(i)}><b>{letter(i)}</b> <span className="tiny">{c.name}</span></th>)}</tr></thead>
              <tbody>{grid.rows.map((r, ri) => <tr key={ri}><th>{ri + 2}</th>{r.map((v, ci) => <td key={ci} className={`${/^-?[\d.,]+%?$/.test(String(v)) ? "num" : ""} ${mark(ri, ci) ? "ok" : ""}`}>{String(v)}</td>)}</tr>)}</tbody>
            </table>
          </div>
        </div>
      </div>
      <div className="card">
        <h3>{T("hints")}</h3>
        <div className="row tight">
          <b className="small">{T.lang === "ar" ? "الدوال المستخدمة:" : "Functions used:"}</b>
          {used.length ? used.map((u) => {
            const c = d.catalog.functions.find((f2) => f2.name.toUpperCase() === u.toUpperCase());
            return c ? <a key={u} className="tag" href={`#/fn/${c.id}`}>{u}</a> : <Pill key={u} tone="bad">{u} ✗</Pill>;
          }) : <span className="muted small">—</span>}
        </div>
        <div className="col" style={{ gap: 8, marginTop: 8 }}>
          {hints.length ? hints.map((x, i) => <div key={i} className="notice small">• {x}</div>)
            : <div className="notice small">✅ {T.lang === "ar" ? "لا أخطاء — الصيغة صحيحة." : "no errors — the formula parses."}</div>}
        </div>
      </div>
    </div>
  );
}

function Exercises({ lesson }) {
  const T = useT();
  const s = useStore();
  const list = lesson.exercises || [];
  if (!list.length) return <div className="notice">{T.lang === "ar" ? "لا تمارين لهذا المستوى بعد." : "No exercises for this function yet."}</div>;
  return <div className="col">{list.map((e, i) => <Exercise key={e.id} ex={e} lesson={lesson} i={i} />)}</div>;
}
function Exercise({ ex, lesson, i }) {
  const T = useT();
  const s = useStore();
  const rec = s.exercises[ex.id] || { attempts: 0, solved: false };
  const mode = ex.answer.mode || "value";
  const [v, setV] = useState(rec.last ?? (mode === "cell" ? "" : "="));
  const [fb, setFb] = useState(null);
  const check = async () => {
    const out = await gradeOnServer(ex, mode === "cell" ? { cell: v } : { formula: v, sheet: ex.dataset });
    s.recordAttempt(ex.id, { ok: out.ok, attempts: (rec.attempts || 0) + 1 });
    if (out.ok) s.markLesson(lessonKey(lesson.id, ex.level), true);
    setFb(out);
  };
  return (
    <div className="card">
      <div className="row tight between">
        <div className="row tight">
          <Pill>#{i + 1}</Pill><Pill tone={`lv${ex.level}`}>L{ex.level}</Pill>
          <span className="tag">{ex.dataset}</span>
          {rec.solved && <Pill tone="ok">✔ {T.lang === "ar" ? "تم حلّه" : "solved"}</Pill>}
        </div>
        <span className="tiny muted">{T.lang === "ar" ? "محاولات" : "attempts"}: {rec.attempts || 0}</span>
      </div>
      <p>{L({ ar: ex.promptAr, en: ex.promptEn }, T.lang)}</p>
      <textarea className="finput" rows={2} value={v} onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); check(); } }} />
      <div className="row mt">
        <button className="btn primary" onClick={check}>{T("submit")}</button>
        <button className="btn ghost" onClick={() => { setV(mode === "cell" ? "" : "="); setFb(null); }}>{T.lang === "ar" ? "تصفير" : "reset"}</button>
      </div>
      {fb && (
        <div className="mt">
          <div className={`result ${fb.ok ? "" : "err"}`}>
            <b>{fb.ok ? `✔ ${T("correct")}` : `✗ ${T("wrong")}`}</b>
            <span className="tag" style={{ marginInlineStart: "auto" }}>{fb.source}</span>
            {!fb.ok && <span className="small">{fb.expected !== undefined ? `${T.lang === "ar" ? "المطلوب" : "expected"}: ${fmt(fb.expected)} · ${T.lang === "ar" ? "حصلت على" : "you got"}: ${fmt(fb.got)}${fb.error ? ` · ${L(fb.error, T.lang)}` : ""}` : (fb.error ? L(fb.error, T.lang) : "")}</span>}
            <span className="tag" style={{ marginInlineStart: "auto" }}>{fb.source}</span>
          </div>
          {(fb.explainAr || []).length > 0 && (
            <div className="col" style={{ gap: 6, marginTop: 8 }}>
              {(T.lang === "ar" ? fb.explainAr : fb.explainEn).map((x, n) => <div key={n} className="notice small">{L(x, T.lang)}</div>)}
            </div>)}
          <details className="mt"><summary className="small muted">{T("reveal")}</summary>
            <Formula>{fb.formula || ex.answer.formula}</Formula>
            <p className="small muted">{L({ ar: ex.answer.explainAr, en: ex.answer.explainEn }, T.lang)}</p></details>
        </div>)}
    </div>
  );
}

function Mistakes({ lesson }) {
  const T = useT();
  // the seed stores the same list under `mistakes` and `commonMistakes`, with bilingual aliases for
  // every field (see norm_mistakes in tools/seedgen/build_seed.py) — read it tolerantly so a panel
  // can never silently render blank.
  const list = lesson.mistakes || lesson.commonMistakes || [];
  const bad = (m) => m.bad || m.wrongFormula || "";
  const good = (m) => m.good || m.rightFormula || "";
  return (
    <div className="grid g2">
      <div className="card">
        <h3>⛔ {T.lang === "ar" ? "أخطاء شائعة" : "Common mistakes"}</h3>
        {list.length ? list.map((m, i) => (
          <div key={i} className="mist">
            <b>{i + 1}. </b>{L({ ar: m.descAr || m.ar, en: m.descEn || m.en }, T.lang)}
            <div className="duel mt">
              <div className="nope"><div className="tiny muted">✗ {T.lang === "ar" ? "خطأ" : "wrong"}</div><Formula>{bad(m)}</Formula></div>
              <div className="yep"><div className="tiny muted">✓ {T.lang === "ar" ? "صحيح" : "right"}</div><Formula>{good(m)}</Formula></div>
            </div>
            {(m.whyAr || m.whyEn) && <p className="small muted mt">{L({ ar: m.whyAr, en: m.whyEn }, T.lang)}</p>}
          </div>)) : <div className="muted small">{T("empty")}</div>}
      </div>
      <div className="card">
        <h3>✨ {T.lang === "ar" ? "حِرف ومختصرات" : "Pro tips"}</h3>
        {(lesson.tips || []).length ? lesson.tips.map((t, i) => <div key={i} className="tip">{L(t, T.lang)}</div>)
          : <div className="muted small">{T("empty")}</div>}
        <h3 className="mt">🧩 {T.lang === "ar" ? "الوسائط" : "Arguments"}</h3>
        <table className="plain">
          <thead><tr><th>{T.lang === "ar" ? "الوسيط" : "Argument"}</th><th>{T.lang === "ar" ? "إلزامي؟" : "Required"}</th><th>{T.lang === "ar" ? "الوصف" : "Description"}</th></tr></thead>
          <tbody>{(lesson.params || []).map((p) => (
            <tr key={p.name}><td><code>{p.name}</code></td>
              <td><Pill tone={(p.req === undefined ? p.required : p.req) ? "bad" : ""}>{(p.req === undefined ? p.required : p.req) ? (T.lang === "ar" ? "نعم" : "yes") : (T.lang === "ar" ? "اختياري" : "optional")}</Pill></td>
              <td className="small">{L({ ar: p.descAr, en: p.descEn }, T.lang)}</td></tr>))}
            {!lesson.params?.length && <tr><td colSpan={3} className="muted small">{T("empty")}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
function CatalogTab({ lesson }) {
  const T = useT();
  const cat = lesson.cat;
  return (
    <div className="col">
      <div className="card"><h3>📖 {T.lang === "ar" ? "الصيغة" : "Syntax"}</h3><Formula>{lesson.syntax}</Formula>
        <div className="row tight mt">
          <span className="tag">category: {cat.canonicalCategory}</span>
          {cat.since && <span className="tag">since: {cat.since}</span>}
          {lesson.syntaxAuto !== false && !lesson.hasContent && <Pill tone="warn">{T.lang === "ar" ? "صيغة عامة — تنتظر مراجعة" : "generic syntax — awaiting review"}</Pill>}
        </div></div>
      <div className="card"><h3>{T.lang === "ar" ? "مصادر رسمية" : "Official sources"}</h3>
        <ul className="small">
          <li><a href={cat.msUrl} target="_blank" rel="noopener">Microsoft Learn · {cat.name} (EN)</a></li>
          <li><a href={(cat.msUrl || "").replace("/en-us/", "/ar-sa/")} target="_blank" rel="noopener">Microsoft Learn (AR)</a></li>
          <li><a href={`https://www.youtube.com/results?search_query=${encodeURIComponent(cat.name + " excelisfun")}`} target="_blank" rel="noopener">ExcelIsFun · {cat.name}</a></li>
        </ul></div>
    </div>
  );
}
