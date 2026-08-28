import { useStore } from "../store.js";
import { data, evaluate } from "../data.js";
import { useT, Pill, Levels } from "../App.jsx";
import { L } from "../lesson.js";

export default function Dashboard() {
  const T = useT();
  const s = useStore();
  const d = data();
  const done = Object.keys(s.lessons).filter((k) => s.lessons[k]).length;
  const total = d.catalog.totalFunctions;
  const pct = Math.round((done / total) * 1000) / 10;
  const solved = Object.keys(s.exercises).filter((k) => s.exercises[k]?.solved).length;
  const byCat = d.categories.categories.map((c) => {
    const ids = new Set(c.functionIds);
    const n = Object.keys(s.lessons).filter((k) => { const id = k.split(":")[0]; return ids.has(id) && s.lessons[k]; }).length;
    return { c, n, t: c.count, pct: c.count ? Math.round((n / c.count) * 100) : 0 };
  });
  const recents = s.recents.map((id) => d.catalog.functions.find((f) => f.id === id)).filter(Boolean);
  const flags = d.functions.functions.map((f) => d.catalog.functions.find((x) => x.id === f.id) || f);
  const Card = ({ f }) => (
    <div className="card catcard" onClick={() => s.navigate("fn", f.id)}>
      <div className="emoji">{d.categories.categories.find((c) => c.id === f.canonicalCategory)?.emoji || icon || "📘"}</div>
      <div style={{ minWidth: 0 }}>
        <div className="row tight"><b className="mono">{f.name}</b>
          {flags.some((x) => x.id === f.id) && <Pill tone="ok">★</Pill>}
          {f.supported === false && <Pill tone="warn">⚠</Pill>}</div>
        <div className="small muted">{f.nameAr}</div>
        <div className="tiny muted" style={{ marginTop: 4 }}>{L({ ar: f.summaryAr, en: f.summaryEn }, T.lang)}</div>
        <div className="row tight mt"><Levels levels={f.levels} level={f.level} /></div>
      </div>
    </div>
  );
  return (
    <div className="col">
      <div className="grid g2">
        <div className="card split" style={{ gridTemplateColumns: "auto 1fr", alignItems: "center" }}>
          <div className="ring" style={{ "--p": Math.min(100, pct) }}><div><span>{pct}%</span></div></div>
          <div>
            <h2>{T.lang === "ar" ? "نسبة الإنجاز" : "Progress"}</h2>
            <div className="muted small">{done} {T("of")} {total} {T("funcs")}</div>
            <div className="row mt">
              <Pill>🏅 {solved}</Pill><Pill>⚡ {done * 10 + solved * 25}</Pill>
              <button className="btn sm primary" onClick={() => {
                const nx = d.catalog.functions.find((f) => !s.lessons[f.id]);
                if (nx) s.navigate("fn", nx.id);
              }}>{T.lang === "ar" ? "أكمل من حيث توقفت" : "Continue"}</button>
            </div>
          </div>
        </div>
        <div className="card">
          <h3>{T.lang === "ar" ? "حسب الفئة" : "By category"}</h3>
          <div className="col" style={{ gap: 7 }}>
            {byCat.map(({ c, n, t, pct: p }) => (
              <div key={c.id}>
                <div className="row between tiny"><span>{c.emoji} {c.nameAr}</span><span className="muted">{n}/{t}</span></div>
                <div className="bar"><i style={{ width: `${p}%` }} /></div>
              </div>))}
          </div>
        </div>
      </div>
      {recents.length > 0 && (<div><h2>🎬 {T.lang === "ar" ? "الأخيرة" : "Recent"}</h2>
        <div className="grid g3 mt">{recents.map((f) => <Card key={f.id} f={f} />)}</div></div>)}
      <div><h2>⭐ {T.lang === "ar" ? "الدوال الأساسية (محتوى كامل + تمارين مصححة)" : "Flagship functions (full content + graded exercises)"}</h2>
        <div className="grid g3 mt">{flags.map((f) => <Card key={f.id} f={f} />)}</div></div>
      <div><h2>🗂 {T("browse")}</h2>
        <div className="grid g3 mt">{d.categories.categories.map((c) => (
          <div key={c.id} className="card catcard" onClick={() => s.navigate("cat", c.id)}>
            <div className="emoji">{c.emoji}</div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <b>{c.nameAr}</b> <Pill>{c.count} {T("funcs")}</Pill>
              <div className="tiny muted" style={{ margin: "3px 0 6px" }}>{L({ ar: c.descAr, en: c.descEn }, T.lang)}</div>
              <div className="bar"><i style={{ width: `${byCat.find((x) => x.c.id === c.id).pct}%` }} /></div>
            </div>
          </div>))}</div></div>
    </div>
  );
}
