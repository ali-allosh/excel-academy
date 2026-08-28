import { useT } from "../App.jsx";
const ROWS = [
  ["GET", "/api/functions", "?category=&level=&q=&page=&size=&sort="],
  ["GET", "/api/functions/{id}", ""],
  ["GET", "/api/exercises", "?function=&level="],
  ["GET", "/api/exercises/{id}", "never leaks the key"],
  ["POST", "/api/exercises/{id}/validate", '{"formula":"=SUM(H2:H13)","sheet":"sales"}'],
  ["POST", "/api/validate", '{"formula","sheet","expect?","require?","datasets?"}'],
  ["GET", "/api/user/progress", "auth"],
  ["POST", "/api/user/progress", '{"functionId","level","completed"}'],
  ["POST", "/api/data-generator", '{"dataset","rows","seed","spread","pattern"}'],
  ["GET", "/api/categories", ""], ["GET", "/api/videos", ""], ["GET", "/api/datasets", ""],
  ["POST", "/api/auth/login", '{"email","password"} → {token,user}'],
  ["POST", "/api/functions/{id}/lesson", "ADMIN|AUTHOR; rejects unverifiable formulas"],
  ["GET", "/api/meta", "catalog version + freshness"],
];
export default function ApiDoc() {
  const T = useT();
  return (
    <div>
      <h1>🔌 {T("api")}</h1>
      <p className="muted">{T.lang === "ar" ? "العقد الكامل في docs/api.md؛ هذا جدول سريع." : "the full contract is docs/api.md; this is the quick table."}</p>
      <div className="card pad-0"><table className="plain">
        <thead><tr><th>method</th><th>path</th><th>notes</th></tr></thead>
        <tbody>{ROWS.map(([m, p, n]) => (
          <tr key={p + m}><td><span className={`pill ${m === "GET" ? "ok" : "warn"}`}>{m}</span></td>
            <td><code>{p}</code></td><td className="small">{n}</td></tr>))}</tbody>
      </table></div>
    </div>
  );
}
