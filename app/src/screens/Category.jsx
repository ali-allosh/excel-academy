import { useStore } from "../store.js";
import { data } from "../data.js";
import { useT, Pill, Levels } from "../App.jsx";
import { L } from "../lesson.js";

export default function Category({ id }) {
  const T = useT();
  const s = useStore();
  const d = data();
  const cat = d.categories.categories.find((c) => c.id === id);
  if (!cat) return <div className="notice">unknown category: {id}</div>;
  let list = (d.catalog.functions || []).filter((f) => f.canonicalCategory === id);
  if (s.level) list = list.filter((f) => (f.levels || [f.level]).includes(s.level));
  list = [...list].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div>
      <div className="row between mb">
        <div>
          <h1>{cat.emoji} {L({ ar: cat.nameAr, en: cat.nameEn }, T.lang)}</h1>
          <div className="muted">{L({ ar: cat.descAr, en: cat.descEn }, T.lang)}</div>
          <div className="row tight mt">
            <a className="tag" target="_blank" rel="noopener" href={cat.msAnchor}>Microsoft ↗</a>
            <a className="tag" target="_blank" rel="noopener" href={(cat.msAnchor || "").replace("/en-us/", "/ar-sa/")}>Microsoft (AR) ↗</a>
          </div>
        </div>
        <Pill>{list.length} {T("funcs")}</Pill>
      </div>
      <div className="grid g4">
        {list.map((f) => (
          <div key={f.id} className="card" style={{ padding: 11, cursor: "pointer" }} onClick={() => s.navigate("fn", f.id)}>
            <div className="row tight between">
              <b className="mono small">{f.name}</b>
              <button className={`star ${s.favs.includes(f.id) ? "on" : ""}`} onClick={(e) => { e.stopPropagation(); s.toggleFav(f.id); }}>★</button>
            </div>
            <div className="tiny muted">{f.nameAr}</div>
            <div className="row tight mt"><Levels levels={f.levels} level={f.level} />
              {d.functions.functions.some((x) => x.id === f.id) && <Pill tone="ok">★</Pill>}
              {f.supported === false && <Pill tone="warn">⚠</Pill>}
              {f.isPreview && <Pill tone="warn">preview</Pill>}
            </div>
          </div>))}
        {!list.length && <div className="muted">{T("empty")}</div>}
      </div>
    </div>
  );
}
