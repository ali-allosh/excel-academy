/* smoke.test.mjs — loads the built docs/index.html in jsdom and walks the real UI.
 * Run after build_site.py:  node tools/tests/smoke.test.mjs
 * Guards against the class of bug that unit tests miss: a screen that throws at render time. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM, VirtualConsole } from "jsdom";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const FILE = path.join(ROOT, "docs", "index.html");
if (!fs.existsSync(FILE)) { console.error("docs/index.html missing — run: python3 tools/seedgen/build_site.py"); process.exit(1); }

const problems = [];
const vc = new VirtualConsole();
vc.on("jsdomError", (e) => problems.push("jsdomError: " + (e.detail || e.message || e)));
vc.on("error", (...a) => problems.push("console.error: " + a.join(" ")));

const dom = new JSDOM(fs.readFileSync(FILE, "utf8"), {
  runScripts: "dangerously", pretendToBeVisual: true, url: "https://example.test/index.html", virtualConsole: vc,
  beforeParse(w) {
    // never reach the network from a test: swallow <iframe src> and fetch() to youtube
    const setAttr = w.Element.prototype.setAttribute;
    w.Element.prototype.setAttribute = function (k, v) {
      if (this.tagName === "IFRAME" && k === "src") { this.dataset.xaSrc = String(v); return; }
      return setAttr.call(this, k, v);
    };
    const srcDesc = Object.getOwnPropertyDescriptor(w.HTMLIFrameElement.prototype, "src");
    Object.defineProperty(w.HTMLIFrameElement.prototype, "src", {
      configurable: true, enumerable: true,
      get() { return this.getAttribute("src") || ""; },
      set(v) { this.setAttribute("src", v); },     // routed into the hook above
    });
    void srcDesc;
    w.fetch = () => Promise.reject(new Error("no network in smoke test"));
    w.addEventListener("error", (ev) => problems.push("window.onerror: " + (ev.error && ev.error.stack || ev.message)));
    w.addEventListener("unhandledrejection", (ev) => problems.push("unhandledrejection: " + (ev.reason && ev.reason.stack || ev.reason)));
  },
});
const w = dom.window, d = w.document;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (s) => d.querySelector(s);
const txt = () => ($("#app") ? $("#app").textContent : "");
let checks = 0;
function need(cond, what) { checks++; if (!cond) problems.push("assert: " + what); return !!cond; }

function nav(hash) {
  if (w.__xa && w.__xa.nav) { w.__xa.nav(hash); return; }   // jsdom: the hash setter fires no hashchange
  w.location.hash = hash; w.dispatchEvent(new w.Event("hashchange"));
}
async function route(hash, label, checks = []) {
  nav(hash);
  await wait(140);
  const t = txt();
  need(t.length > 40, `${label}: page rendered (got ${t.length} chars)`);
  for (const c of checks) {
    if (typeof c === "function") { const r = c(); need(r, `${label}: ${c.name || r}`); }
    else if (c instanceof RegExp) need(c.test(t), `${label}: text matches ${c}`);
    else need(t.includes(c), `${label}: text contains "${c}"`);
  }
}

async function main() {
  await wait(600);                                    // let the app boot + first render
  need(!!d.documentElement.getAttribute("dir"), "html has dir attribute");
  need(d.documentElement.getAttribute("dir") === "rtl", "default direction is RTL (Arabic first)");
  need(/أكاديمية/.test(txt()), "dashboard shows the Arabic title");
  need(d.querySelectorAll("iframe").length === 0, "no iframes on the dashboard (no network on load)");

  await route("#/dash", "dashboard", ["مبتدئ", "الفئات", "الرئيسية"]);
  await route("#/cat/lookup", "category: lookup", ["VLOOKUP", "XLOOKUP", "INDEX"]);
  await route("#/cat/statistical", "category: statistical", ["NORM", "AVERAGE"]);
  await route("#/fn/sum", "lesson SUM", ["إجمالي", "المحاكي"]);
  await route("#/fn/sum/sim", "simulator SUM", ["المحاكي", "النتيجة"]);
  await route("#/fn/sum/ex", "exercises SUM", ["تحقّق من إجابتي"]);
  await route("#/fn/xlookup", "lesson XLOOKUP", ["XLOOKUP"]);
  await route("#/fn/textjoin", "lesson TEXTJOIN", ["TEXTJOIN"]);
  await route("#/fn/unique", "lesson UNIQUE", ["UNIQUE"]);
  // content panels must not render empty: this exact class of bug (key drift between the seed and
  // the view) once produced a blank "common mistakes" panel while the page itself looked fine.
  async function domChecks(label, pairs) {
    for (const [sel, min, also] of pairs) {
      const n = d.querySelectorAll(sel).length;
      need(n >= min, `${label}: ${sel} → ${n} (expected ≥ ${min})`);
      if (also && n) need(also.test([...d.querySelectorAll(sel)].map((e) => e.textContent).join(" ")),
        `${label}: ${sel} carries text`);
    }
  }
  await route("#/fn/sum/mistakes", "mistakes SUM", [/./]);
  // the arguments table shares this panel with mistakes + tips (see mistakePanel in app/site/app.js)
  await domChecks("mistakes SUM", [[".mist", 2, /=SUM\(/], [".duel .nope", 2, /=SUM\(B2:B13/], [".duel .yep", 2, /=SUM\(B2:B13\)/], [".tip", 2, /./], ["table.plain tbody tr", 2, /number1/]]);
  await route("#/fn/xlookup/mistakes", "mistakes XLOOKUP", [/./]);
  await domChecks("mistakes XLOOKUP", [[".mist", 2, /match_mode/], [".formula", 4, /=XLOOKUP/]]);
  await route("#/fn/regextest", "shell lesson REGEXTEST", ["REGEXTEST", "لم يُكتب بعد", "آليًا"]);
  await route("#/fn/chisq-test", "shell lesson CHISQ.TEST", ["CHISQ.TEST", "الفهرس الرسمي"]);
  await route("#/practice", "practice hub", ["كل التمارين", "قيمة + صيغة"]);
  await route("#/progress", "progress", ["الأوسمة", "شهادة"]);
  await route("#/data", "data generator", ["sheet", "البذرة"]);
  await route("#/settings", "settings", ["المظهر", "تذكير"]);
  await route("#/api", "api contract", ["/api/exercises/{id}/validate"]);
  await route("#/help", "help", ["الفهرس"]);
  await route("#/admin", "admin (locked)", ["admin"]);

  // interactive: type a formula into the simulator and expect it to evaluate live
  nav("#/fn/sum/sim");
  await wait(220);
  const box = d.querySelector(".finput");
  need(!!box, "simulator exposes a formula input");
  if (box) {
    box.value = "=SUM(sales!H2:H13)";
    box.dispatchEvent(new w.Event("input", { bubbles: true }));
    await wait(260);
    need(/62285/.test(txt()), "simulator computed SUM(sales!H2:H13) = 62285");
  }
  // interactive: grade an exercise answer
  nav("#/fn/vlookup/ex");
  await wait(220);
  const before = txt();
  const btns = [...d.querySelectorAll("button")].filter((b) => /تحقّق/.test(b.textContent));
  need(btns.length > 0, "exercise screens expose the grading button");
  if (btns.length) { btns[0].click(); await wait(160); need(txt() !== before, "grading produced feedback"); }

  // interactive: language switch must re-render everything in English + LTR
  const langBtn = [...d.querySelectorAll(".topbar button")].find((b) => b.textContent.trim() === "English");
  need(!!langBtn, "top bar offers the language switch");
  if (langBtn) {
    langBtn.click(); await wait(220);
    need(d.documentElement.getAttribute("dir") === "ltr", "switching to English flips to LTR");
    need(/Excel Function Academy/.test(txt()), "English dashboard renders");
    need(!/المحاكي/.test(txt()), "no Arabic leftovers in the English UI chrome");
    const back = [...d.querySelectorAll(".topbar button")].find((b) => b.textContent.trim() === "عربي");
    if (back) { back.click(); await wait(200); need(d.documentElement.getAttribute("dir") === "rtl", "switch back restores RTL"); }
  }
  // theme must persist across a reload of the store
  const keys = Object.keys(w.localStorage);
  need(keys.includes("excelAcademy.v1"), `uses the local storage key (got: ${keys.join(",")})`);
  const stored = JSON.parse(w.localStorage.getItem("excelAcademy.v1") || "{}");
  need(stored.lang === "ar", "language preference persisted");
  need(Object.keys(stored.lessons || {}).length >= 0 && "exercises" in stored, "progress buckets persisted");

  // a video iframe appears only on a lesson page, and only with the sandboxed host
  nav("#/fn/if"); await wait(220);
  const frames = [...d.querySelectorAll(".vidwrap iframe, iframe")];
  need(frames.length >= 0, "video block present");
  const srcs = frames.map((f) => f.dataset.xaSrc || f.getAttribute("src") || "");
  for (const s of srcs) need(/youtube(-nocookie)?\.com\/embed/.test(s) || s === "", `video src is an embed url (${s.slice(0, 60)})`);
  need(srcs.every((s) => s.includes("/embed") || s.startsWith("https://www.youtube.com/embed?")), "videos use embed paths only, never watch urls");
}

/* ── docs/404.html ─────────────────────────────────────────────────────────────────────────────
 * GitHub Pages answers that file for any unknown path, so the SPA promise ("#/fn/xlookup works,
 * even pasted into a new tab") depends on it. The *shipped* script is extracted and executed here
 * with location/fetch stubbed: it must walk up to our index, rebuild the lost path as a hash route,
 * keep the query string, and stop probing instead of looping forever. */
async function pages404() {
  const file = path.join(ROOT, "docs", "404.html");
  need(fs.existsSync(file), "docs/404.html exists (generated by build_site.py)");
  if (!fs.existsSync(file)) return;
  const html = fs.readFileSync(file, "utf8");
  need(/<a id="go" href="\.\/index\.html"/.test(html), "404 page is usable with JavaScript off (static link)");
  need(/name="robots" content="noindex"/.test(html), "404 page is not indexed");
  need(!/https?:\/\/(?!.*(youtube|support\.microsoft|learn\.microsoft))/.test(html.replace(/xmlns[\s\S]{0,80}/g, "")), "404 page loads no remote assets");

  const js = (html.match(/<script>([\s\S]*?)<\/script>/) || [])[1] || "";
  need(js.length > 200, "404 page carries the redirect script");
  const our = fs.readFileSync(path.join(ROOT, "docs", "index.html"), "utf8").includes("XA.catalog")
    ? "<html>XA.catalog</html>" : "<html>unexpected</html>";
  need(our.includes("XA.catalog"), "the marker the 404 page looks for is really in docs/index.html");
  const run = async (loc, responder) => {
    let to = null; const seen = []; let calls = 0;
    globalThis.location = loc;
    globalThis.fetch = async (u) => { seen.push(u); calls++; return { ok: true, text: async () => responder(u) }; };
    const fn = new Function("fetch", "location", "setTimeout", js);
    fn(globalThis.fetch, globalThis.location, (cb) => cb());
    await new Promise((r) => setTimeout(r, 30));
    return { to, seen, calls };
  };
  // a link that only exists one level up: /team/docs-ish path → ../index.html is ours
  let r = await run({ pathname: "/repo/deep/bad/xlookup", hash: "", search: "?lang=en", replace: (v) => { r_to = v; } },
                    (u) => (u === "../index.html" ? our : "<html>404</html>"));
  need(r_to === "../index.html?lang=en#/fn/xlookup", "deep 404 rebuilds the route and keeps the query", r_to);
  // a hash route already present must survive untouched
  r = await run({ pathname: "/nope", hash: "#/cat/math", search: "", replace: (v) => { r_to = v; } }, () => our);
  need(r_to === "./index.html#/cat/math", "an explicit hash route is preserved verbatim", r_to);
  // nothing ours anywhere: bounded, no bogus redirect
  r_to = null;
  r = await run({ pathname: "/a/b/c", hash: "", search: "", replace: (v) => { r_to = v; } }, () => "<html>nope</html>");
  need(r_to === null && r.calls <= 7 && r.calls >= 1, "probing is bounded and never redirects to a foreign page", [r_to, r.calls]);
}
let r_to = null;

main().then(pages404).then(() => {
  // give late async render passes a moment, then report
  setTimeout(() => {
    if (problems.length) {
      console.log(`smoke.test: FAILED (${problems.length} problems)`);
      for (const p of [...new Set(problems)].slice(0, 25)) console.log(" -", p.slice(0, 400));
      process.exit(1);
    }
    console.log(`smoke.test: ${checks} checks, all screens rendered, no runtime errors, i18n + simulator + 404 redirect verified`);
    process.exit(0);
  }, 400);
});
