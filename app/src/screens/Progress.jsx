import { useState } from "react";
import { useStore } from "../store.js";
import { data } from "../data.js";
import { useT, Pill } from "../App.jsx";

export default function Progress() {
  const T = useT();
  const s = useStore();
  const d = data();
  const done = Object.keys(s.lessons).filter((k) => s.lessons[k]).length;
  const solved = Object.keys(s.exercises).filter((k) => s.exercises[k]?.solved).length;
  const [name, setName] = useState(s.user?.name || "");
  const stamp = `${(name + done).split("").reduce((a, c) => ((a * 31 + c.charCodeAt(0)) >>> 0), 0).toString(36).toUpperCase()}`;
  return (
    <div>
      <h1>📈 {T("progress")}</h1>
      <div className="grid g4">
        {[
          [T.lang === "ar" ? "دروس مكتملة" : "lessons done", done],
          [T.lang === "ar" ? "تمارين محلولة" : "exercises solved", solved],
          ["XP", done * 10 + solved * 25],
          [T.lang === "ar" ? "المفضلة" : "favourites", s.favs.length],
        ].map(([k, v]) => (
          <div key={k} className="card center"><div className="tiny muted">{k}</div><h2 style={{ margin: "2px 0 0" }}>{v}</h2></div>))}
      </div>
      <div className="card mt"><h3>{T.lang === "ar" ? "الأوسمة" : "Badges"}</h3>
        <div className="row mt">{d.categories.categories.map((c) => {
          const ids = new Set(c.functionIds);
          const n = Object.keys(s.lessons).filter((k) => ids.has(k.split(":")[0]) && s.lessons[k]).length;
          return <div key={c.id} className="col" style={{ alignItems: "center", gap: 4, minWidth: 74 }}>
            <div className={`badge ${n ? "on" : ""}`}>{c.emoji}</div>
            <span className="tiny muted center">{n}/{c.count}</span>
          </div>;
        })}</div></div>
      <div className="cert mt">
        <div className="tiny muted">{T.lang === "ar" ? "شهادة إتمام" : "Certificate of progress"}</div>
        <div className="nm">{name || (T.lang === "ar" ? "طالب أكاديمية إكسل" : "Excel Academy learner")}</div>
        <p className="muted">{T.lang === "ar" ? `أكمل ${done} درسًا في أكاديمية دوال إكسل` : `completed ${done} lessons at the Excel Function Academy`}</p>
        <div className="row center">{d.functions.functions.map((f) => <span key={f.id} className="tag">{f.name}</span>)}</div>
        <div className="id mt">ID {stamp} · {new Date().toISOString().slice(0, 10)} · {d.catalog.totalFunctions} functions / {d.categories.categories.length} categories</div>
      </div>
      <div className="row mt noprint">
        <input className="input" style={{ maxWidth: 280 }} placeholder={T.lang === "ar" ? "الاسم على الشهادة" : "name on the certificate"}
          value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn primary" onClick={() => window.print()}>{T("print")}</button>
        <button className="btn" onClick={() => navigator.clipboard?.writeText(JSON.stringify({ lessons: s.lessons, exercises: s.exercises }, null, 1))}>
          {T.lang === "ar" ? "تصدير" : "export"}</button>
      </div>
    </div>
  );
}
