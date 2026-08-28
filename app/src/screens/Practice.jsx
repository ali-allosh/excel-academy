import { useMemo, useState } from "react";
import { useStore, lessonKey } from "../store.js";
import { data, evaluate, gradeOnServer } from "../data.js";
import { useT, Pill, Formula } from "../App.jsx";
import { L } from "../lesson.js";

const fmt = (v) => (Array.isArray(v) ? v.map(fmt).join(" | ") : v == null ? "" : String(v));

export default function Practice() {
  const T = useT();
  const s = useStore();
  const d = data();
  const all = d.exercises.exercises;
  const [f, setF] = useState("");
  const list = useMemo(() => all.filter((e) => !f.trim() || (e.functionName + " " + e.id + " " + (e.promptEn || "")).toLowerCase().includes(f.toLowerCase())), [all, f]);
  const due = all.filter((e) => !s.exercises[e.id]?.solved).slice(0, 6);
  return (
    <div>
      <h1>🏋️ {T("practice")}</h1>
      <p className="muted">{T.lang === "ar"
        ? "كل تمرين مربوط ببيانات حقيقية وقيمة مرجعية محسوبة في Python (tools/tests/refcheck.py) ومتطابقة مع محرك المتصفح — لا تصحيح بالحدس."
        : "every exercise is bound to real data with a reference value computed in Python (tools/tests/refcheck.py) and cross-checked against the browser engine — nothing is graded by guesswork."}</p>
      <h2>📌 {T.lang === "ar" ? "تمارين اليوم" : "Today's set"}</h2>
      <div className="grid g2 mt">
        {due.map((e) => (
          <div key={e.id} className="card">
            <div className="row tight between">
              <b className="mono">{e.functionName}</b>
              <Pill tone={`lv${e.level}`}>L{e.level}</Pill><span className="tag">{e.dataset}</span>
            </div>
            <p className="small mt">{L({ ar: e.promptAr, en: e.promptEn }, T.lang)}</p>
            <div className="row"><button className="btn sm primary" onClick={() => s.navigate("fn", e.function, "practice")}>
              {T.lang === "ar" ? "حلّ الآن" : "Solve now"}</button>
              <span className="tiny muted">{T.lang === "ar" ? "المطلوب" : "expected"}: {e.answer.mode === "cell" ? "—" : fmt(e.answer.value)}</span></div>
          </div>))}
        {!due.length && <div className="notice">🏅 {T.lang === "ar" ? "أتممت كل التمارين." : "All exercises solved."}</div>}
      </div>
      <div className="row between mt"><h2>📚 {T.lang === "ar" ? "كل التمارين" : "All exercises"}</h2>
        <input className="input" style={{ maxWidth: 260 }} placeholder={T("search")} value={f} onChange={(e) => setF(e.target.value)} /></div>
      <div className="card pad-0 mt">
        <table className="plain">
          <thead><tr><th>#</th><th>{T("exercise")}</th><th>ID</th><th>{T("level")}</th><th>{T.lang === "ar" ? "التصحيح" : "grading"}</th><th>{T.lang === "ar" ? "الحالة" : "status"}</th></tr></thead>
          <tbody>{list.map((e, i) => {
            const r = s.exercises[e.id] || {};
            return (
              <tr key={e.id} style={{ cursor: "pointer" }} onClick={() => s.navigate("fn", e.function, "practice")}>
                <td>{i + 1}</td><td>{L({ ar: e.promptAr, en: e.promptEn }, T.lang)}</td>
                <td><code>{e.id}</code></td><td>L{e.level}</td>
                <td>{e.answer.mode === "cell" ? (T.lang === "ar" ? "بالخلية" : "by cell") : e.answer.mode === "value" ? (T.lang === "ar" ? "بالقيمة" : "by value") : (T.lang === "ar" ? "قيمة + صيغة" : "value + formula")}</td>
                <td><Pill tone={r.solved ? "ok" : "warn"}>{r.solved ? (T.lang === "ar" ? "تم حلّه" : "solved") : (T.lang === "ar" ? "غير مكتمل" : "to do")}</Pill></td>
              </tr>);
          })}</tbody>
        </table>
      </div>
    </div>
  );
}
