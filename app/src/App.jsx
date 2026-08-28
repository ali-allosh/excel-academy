import React, { useEffect, useState } from "react";
import { useStore, parseHash, lessonKey } from "./store.js";
import { data, evaluate } from "./data.js";
import { mkT } from "./i18n.js";
import Dashboard from "./screens/Dashboard.jsx";
import Category from "./screens/Category.jsx";
import FunctionDetail from "./screens/FunctionDetail.jsx";
import Practice from "./screens/Practice.jsx";
import Progress from "./screens/Progress.jsx";
import Content from "./screens/Content.jsx";
import Settings from "./screens/Settings.jsx";
import ApiDoc from "./screens/ApiDoc.jsx";

export const useT = () => mkT(useStore((s) => s.lang));

/* ------------------------------------------------------------ primitives */
export function Pill({ tone = "", children }) { return <span className={`pill ${tone}`}>{children}</span>; }
export function Levels({ levels, level }) {
  return [...new Set(levels || [level])].sort().map((n) => <Pill key={n} tone={`lv${n}`}>L{n}</Pill>);
}
export function Formula({ children, className = "" }) {
  const html = String(children ?? "")
    .replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c])
    .replace(/("[^"]*")/g, '<span class="str">$1</span>')
    .replace(/\b([A-Z][A-Z0-9_.]{1,})(?=\()/g, '<span class="fn">$1</span>')
    .replace(/\b(\d+(?:\.\d+)?)\b/g, '<span class="num">$1</span>');
  return <div className={`formula ${className}`} dangerouslySetInnerHTML={{ __html: html }} />;
}
export function SheetTable({ cols = [], rows = [], mark }) {
  const cname = (c) => (c == null ? "" : typeof c === "object" ? c.name || c.k || c.en || c.ar : String(c));
  const letter = (i) => { let s = ""; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = (i - m - 1) / 26; } return s; };
  return (
    <div className="grid-sheet" style={{ maxHeight: 360 }}>
      <table className="xl">
        <thead><tr><th />{cols.map((c, i) => <th key={cname(c)} title={cname(c)}><b>{letter(i)}</b> <span className="tiny">{cname(c)}</span></th>)}</tr></thead>
        <tbody>
          {rows.map((r, ri) => (
            <tr key={ri}><th>{ri + 2}</th>
              {r.map((v, ci) => <td key={ci} className={`${typeof v === "number" || /^\s-?[\d.,]+%?$/.test(String(v)) ? "num" : ""} ${mark && mark(ri, ci) ? "ok" : ""}`}>{String(v)}</td>)}
            </tr>))}
        </tbody>
      </table>
    </div>
  );
}
export function Video({ lesson, level }) {
  const T = useT();
  const vids = (lesson.videos || []).filter((v) => !v.level || v.level === level);
  const list = vids.length ? vids : (lesson.videos || []);
  const [i, setI] = useState(0);
  const v = list[i];
  if (!v) return null;
  const q = encodeURIComponent(v.query || `${lesson.name} excel`);
  return (
    <div className="card">
      <h3>📺 {T("video")}</h3>
      {v.kind === "video" && v.id ? (
        <div className="vidwrap"><iframe title={v.titleEn || lesson.name} loading="lazy" allowFullScreen
          src={`https://www.youtube-nocookie.com/embed/${v.id}?rel=0&modestbranding=1&playsinline=1`} /></div>
      ) : (
        <>
          <div className="vidwrap"><iframe title="search" loading="lazy" allowFullScreen
            src={`https://www.youtube.com/embed?listType=search&list=${q}&rel=0`} /></div>
          <div className="row between mt"><span className="tiny muted">ℹ️ {(T.lang === "ar"
            ? "لم يُتحقق معرّف هذا الفيديو بعد، لذا يعرض المشغّل نتائج بحث القناة."
            : "This id is not verified yet, so the player shows the channel's search results.")}</span>
            <a className="btn sm" target="_blank" rel="noopener" href={`https://www.youtube.com/results?search_query=${q}`}>YouTube ↗</a></div>
        </>
      )}
      <div className="vidmeta">
        <Pill tone={v.kind === "video" ? "ok" : "warn"}>{v.kind === "video" ? "✔ id" : "search"}</Pill>
        <span>{/khaled/i.test(v.channel || "") ? (T.lang === "ar" ? "قناة خالد شعبان" : "KhaledShaaban") : "ExcelIsFun"}</span>
      </div>
      {list.length > 1 && (
        <div className="row tight" style={{ marginTop: 8 }}>
          {list.map((x, n) => <button key={n} className="btn sm" onClick={() => setI(n)}>{/khaled/i.test(x.channel || "") ? "عربى" : "EN"}{x.level ? ` · L${x.level}` : ""}</button>)}
        </div>
      )}
    </div>
  );
}

/* A screen that throws must never blank the app: this boundary shows the reason and recovers. */
export class Boundary extends React.Component {
  constructor(p) { super(p); this.state = { err: null }; }
  static getDerivedStateFromError(err) { return { err }; }
  componentDidCatch(err) { if (typeof console !== "undefined") console.error("[screen]", err && err.message); }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <div className="main"><div className="notice bad">
        <b>⚠ {(this.props.T && this.props.T.lang === "ar") ? "تعذّر عرض هذه الشاشة" : "this screen failed to render"}</b>
        <div className="mono small mt">{String(this.state.err && this.state.err.message)}</div>
        <div className="row mt"><button className="btn sm" onClick={() => this.setState({ err: null })}>
          {(this.props.T && this.props.T.lang === "ar") ? "إعادة المحاولة" : "retry"}</button></div>
      </div></div>
    );
  }
}

/* ------------------------------------------------------------------ shell */
// [hash view, tab, i18n key] — "content" hosts three tabs so the studio stays one screen family.
const NAV = [["dash", "", "dash"], ["practice", "", "practice"], ["progress", "", "progress"],
  ["content", "gen", "data"], ["content", "cms", "cms"], ["content", "auth", "login"],
  ["settings", "", "settings"]];

export default function App() {
  const s = useStore();
  const T = useT();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState([]);
  useEffect(() => {
    const on = () => s.set({ route: parseHash() });
    window.addEventListener("hashchange", on);
    const key = (e) => { if (e.key === "/" && !/input|textarea|select/i.test(document.activeElement.tagName)) { e.preventDefault(); document.getElementById("xa-search")?.focus(); } if (e.key === "Escape") setHits([]); };
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("hashchange", on); window.removeEventListener("keydown", key); };
  }, []);
  useEffect(() => {
    document.documentElement.lang = T.lang;
    document.documentElement.dir = T.lang === "ar" ? "rtl" : "ltr";
    document.documentElement.dataset.theme = s.theme;
  }, [T.lang, s.theme]);
  useEffect(() => {
    if (!q.trim()) return setHits([]);
    const d = data(); if (!d) return;
    const t = q.trim().toLowerCase();
    setHits(d.catalog.functions.map((f) => {
      const nm = f.name.toLowerCase();
      const score = nm === t ? 1e3 : !nm.indexOf(t) ? 700 : nm.indexOf(t) > 0 ? 400 : (f.nameAr || "").includes(t) ? 250 : (f.summaryEn || "").toLowerCase().indexOf(t) > 0 ? 80 : 0;
      return { f, score: s.level && (f.levels || [f.level]).indexOf(s.level) < 0 ? score * 0.4 : score };
    }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 24));
  }, [q, s.level]);

  const d = data();
  const r = s.route;
  const view = !d ? <div className="main center" style={{ padding: 60 }}><span className="spin" /> loading…</div>
    : r.view === "cat" ? <Category id={r.arg} />
      : r.view === "fn" ? <FunctionDetail id={r.arg} tab={r.tab} />
        : r.view === "practice" ? <Practice />
          : r.view === "data" ? <DataStudio />
            : r.view === "progress" ? <Progress />
              : r.view === "content" ? <Content tab={r.tab} />
                : r.view === "settings" ? <Settings />
                  : r.view === "api" ? <ApiDoc />
                    : <Dashboard />;

  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <div className="shell">
        <header className="topbar">
          <a className="brand" href="#/dash"><span className="logo">x</span>
            <span><div>{T("appTitle")}</div><small>{T("appSub")}</small></span></a>
          <div className="search" style={{ flex: "1 1 320px", maxWidth: 440 }}>
            <input id="xa-search" className="input" type="search" placeholder={T("search")} value={q}
              onChange={(e) => setQ(e.target.value)} />
            {hits.length > 0 && (
              <div className="card pad-0" style={{ position: "absolute", insetInline: 0, top: "calc(100% + 6px)", zIndex: 40, maxHeight: "60vh", overflow: "auto" }}>
                <div className="navlist">{hits.map(({ f }) => (
                  <div key={f.id} className="funcrow" tabIndex={0} onClick={() => { setQ(""); s.navigate("fn", f.id); }}
                    onKeyDown={(e) => e.key === "Enter" && (setQ(""), s.navigate("fn", f.id))}>
                    <span className="mono small">{f.name}</span><span className="tag">{f.nameAr}</span>
                    <Pill tone={`lv${f.level}`}>L{f.level}</Pill>
                    {d.functions.count && d.functions.functions.some((x) => x.id === f.id) && <Pill tone="ok">★</Pill>}
                  </div>))}</div>
              </div>
            )}
          </div>
          <span className="spacer" />
          <div className="seg" role="group" aria-label={T("level")}>
            {[0, 1, 2, 3].map((n) => (
              <button key={n} aria-pressed={s.level === n} onClick={() => s.set({ level: n })}>{n === 0 ? T("all") : `L${n} · ${T.lv(n)}`}</button>))}
          </div>
          <button className="btn sm icon" title="theme" onClick={s.toggleTheme}>{s.theme === "dark" ? "🌙" : "☀️"}</button>
          <button className="btn sm" onClick={() => s.setLang(T.lang === "ar" ? "en" : "ar")}>{T.lang === "ar" ? "English" : "عربي"}</button>
          <span className="tiny muted mono">{d ? `${d.catalog.functions.length} ƒ` : ""}</span>
        </header>
        <nav className="nav" aria-label="primary">
          <div className="navlist">{NAV.map(([v, tab, k], n) => (
            <div key={k + n} role="link" tabIndex={0}
              className={`navitem ${r.view === v && (r.tab || "lesson") === (tab || "lesson") ? "active" : ""}`}
              onClick={() => s.navigate(v, "", tab)} onKeyDown={(e) => e.key === "Enter" && s.navigate(v, "", tab)}>
              <span>{["🏠", "🏋️", "📈", "🎲", "📝", "🔐", "⚙️"][n]}</span><span className="txt">{T(k)}</span>
            </div>))}</div>
          <h4>{T("browse")}</h4>
          <div className="navlist">{(d?.categories.categories || []).map((c) => (
            <div key={c.id} role="link" tabIndex={0} className={`navitem ${r.view === "cat" && r.arg === c.id ? "active" : ""}`}
              onClick={() => s.navigate("cat", c.id)}>
              <span className="dot" style={{ background: c.color }} /><span className="txt">{c.nameAr || c.name}</span>
              <span className="n">{c.count}</span>
            </div>))}</div>
          <h4>⭐ {T.lang === "ar" ? "محتوى كامل" : "full content"}</h4>
          <div className="navlist">{(d?.functions.functions || []).map((f) => (
            <div key={f.id} className="funcrow" onClick={() => s.navigate("fn", f.id)}>
              <span className="nm">{f.name}</span><Pill tone={`lv${f.level}`}>L{f.level}</Pill>
            </div>))}</div>
        </nav>
        <main className="main" id="main"><Boundary T={T} key={r.view + "/" + r.arg}>{view}</Boundary></main>
        <footer className="footbar">
          <span>{T.lang === "ar" ? "آخر جلب للفهرس" : "catalog fetched"}: <b>{d?.catalog.fetchedAt}</b></span>
          <span>{T.lang === "ar" ? "تغطية المحاكي" : "simulator coverage"} <b>{d?.catalog.simulatorCoverage}%</b></span>
          <Pill tone="ok">{T.lang === "ar" ? "يعمل بلا خادم" : "runs with no server"}</Pill>
          <a href="#/api">{T("api")}</a>
        </footer>
      </div>
      {s.toast && <div className="toast">{s.toast}</div>}
    </>
  );
}
export { lessonKey, evaluate, useStore };
