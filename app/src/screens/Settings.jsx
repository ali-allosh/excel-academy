import { useStore } from "../store.js";
import { useT } from "../App.jsx";

export default function Settings() {
  const T = useT();
  const s = useStore();
  return (
    <div className="col">
      <h1>⚙️ {T("settings")}</h1>
      <div className="card">
        <h3>{T.lang === "ar" ? "اللغة والمظهر" : "Language & theme"}</h3>
        <div className="row">
          <div className="seg">{["dark", "light"].map((th) => (
            <button key={th} aria-pressed={s.theme === th} onClick={() => s.set({ theme: th })}>{th === "dark" ? "🌙 داكن" : "☀️ فاتح"}</button>))}</div>
          <div className="seg">{["ar", "en"].map((l) => (
            <button key={l} aria-pressed={s.lang === l} onClick={() => s.setLang(l)}>{l === "ar" ? "عربي (RTL)" : "English (LTR)"}</button>))}</div>
          <div className="seg">{[0, 1, 2, 3].map((n) => (
            <button key={n} aria-pressed={s.level === n} onClick={() => s.set({ level: n })}>{n ? `L${n}` : T("all")}</button>))}</div>
        </div>
      </div>
      <div className="card">
        <h3>🔔 {T.lang === "ar" ? "تذكير يومي" : "Daily reminder"}</h3>
        <div className="row">
          <label className="row tight"><input type="checkbox" checked={s.reminders.on}
            onChange={(e) => s.set({ reminders: { ...s.reminders, on: e.target.checked } })} />
            <span>{T.lang === "ar" ? "فعّل" : "enable"}</span></label>
          <input className="input" type="time" style={{ maxWidth: 140 }} value={s.reminders.time}
            onChange={(e) => s.set({ reminders: { ...s.reminders, time: e.target.value } })} />
        </div>
        <p className="tiny muted mt">{T.lang === "ar" ? "رسالة يومية داخل الموقع في هذا الوقت — بلا خادم وبلا إشعارات نظام." : "an in-app card at that time — no server, no system notifications."}</p>
      </div>
      <div className="card">
        <h3>{T.lang === "ar" ? "البيانات المحلية" : "Local data"}</h3>
        <p className="small muted">{T.lang === "ar" ? "التقدّم والمفضلة والتعديلات تُحفظ في localStorage فقط (مفتاح واحد مشترك مع نسخة Pages)." : "progress, favourites and edits live only in localStorage (the same key the Pages build uses)."}</p>
        <div className="row">
          <button className="btn" onClick={() => navigator.clipboard?.writeText(JSON.stringify(s, null, 1))}>export JSON</button>
          <button className="btn" onClick={() => { if (confirm("reset?")) { localStorage.removeItem("excelAcademy.v1"); location.reload(); } }}>reset</button>
        </div>
      </div>
    </div>
  );
}
