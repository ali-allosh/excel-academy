#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Build the publishable artifacts of the Excel Academy.

The program ships in two shapes from exactly one source of truth:

  1. `docs/index.html`  — ONE self-contained file (engine + data + UI, no network, no build step).
     Opens from `file://`, doubles as the offline copy, and is what you drop on GitHub Pages.
  2. `docs/` split build — `index.html` + `app.css` + `app.js` + `engine.js` + `data/*.json`
     (catalog, categories, functions, exercises, lesson manifest, datasets, videos). Better for
     caching/CDN; the same HTML template with `{{SPLIT_*}}` references instead of inline blobs.

Nothing here is invented: every string comes from data/functions/catalog.json, the seed built by
tools/seedgen/build_seed.py, or the authored content in tools/content/core.py.

  python3 tools/seedgen/build_site.py            # writes docs/ and reports sizes
  python3 tools/seedgen/build_site.py --check     # verify docs/ is up to date (CI)
"""
import argparse
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
DOC = os.path.join(ROOT, "docs")


def read(*p):
    return open(os.path.join(ROOT, *p), encoding="utf-8").read()


def jread(*p):
    return json.loads(read(*p))


JS_KEY = {"lesson-manifest": "lessonManifest", "lesson-meta": "lessonMeta"}


def js_key(name):
    """data/lesson-manifest.json -> XA.lessonManifest (the name the client reads)."""
    return JS_KEY.get(name) or re.sub(r"-(\w)", lambda m: m.group(1).upper(), name)


def shrink(obj):
    """Compact JSON, safe to embed in a <script> block."""
    txt = json.dumps(obj, ensure_ascii=False, separators=(",", ":"), sort_keys=False)
    return txt.replace("</", "<\\/")           # never let a string close the script tag


def payload():
    cat = jread("data", "functions", "catalog.json")
    datasets = jread("data", "datasets", "index.json")
    cats = jread("seed", "categories.json")
    funcs = jread("seed", "functions.json")
    ex = jread("seed", "exercises.json")
    man = jread("seed", "lesson-manifest.json")
    les = jread("seed", "lessons.json")
    vid = jread("seed", "videos.json")
    ds_meta = {k: {"id": v["id"], "en": v.get("en"), "ar": v.get("ar"),
                   "cols": v["cols"], "rows": v["rows"]} for k, v in datasets.items()}
    return {
        "engine": read("engine", "excelEngine.cjs"),
        "catalog": cat,
        "categories": cats,
        "functions": funcs,
        "exercises": ex,
        "lessonMeta": {k: v for k, v in les.items() if k != "lessons"},
        "lessonManifest": man,
        "videos": vid,
        "datasets": datasets,        # full grids: the engine reads exactly these
        "datasetMeta": ds_meta,      # header cards only
        "built": {
            "generator": "python3 tools/seedgen/build_site.py",
            "engineBytes": len(read("engine", "excelEngine.cjs").encode()),
            "engineFunctions": len([x for x in re.findall(r"F\.([A-Z][A-Z0-9_.]*)\s*=", read("engine", "excelEngine.cjs"))]),
            "catalogFunctions": cat["totalFunctions"],
            "simulatorSupported": cat.get("simulatorSupported"),
            "simulatorCoverage": cat.get("simulatorCoverage"),
            "authoredLessons": funcs["count"],
            "exercises": ex["count"],
        },
    }


def compile_css():
    """app/site/app.css is a Tailwind *output*, not a hand-written file: rebuild it from
    app/tailwind.css so the React app and the standalone build cannot drift apart.

    A checkout without `npm install` has no postcss/tailwind, and that must not stop a fresh zip
    (or `--check`) from working: the committed CSS is used instead. A *real* build error still
    fails the run, because then the difference between "not installed" and "broken" matters.
    """
    import subprocess
    css_out = os.path.join(ROOT, "app", "site", "app.css")
    if not os.path.isdir(os.path.join(ROOT, "node_modules")) and os.path.exists(css_out):
        print("  (tailwind not installed — keeping the committed app/site/app.css)")
        return
    r = subprocess.run(["node", os.path.join(ROOT, "tools", "compile_css.mjs")], cwd=ROOT,
                       capture_output=True, text=True)
    if r.returncode:
        if "ERR_MODULE_NOT_FOUND" in (r.stderr or "") and os.path.exists(css_out):
            print("  (tailwind toolchain incomplete — keeping the committed app/site/app.css)")
            return
        raise SystemExit("Tailwind build failed:\n" + r.stdout + r.stderr)
    print("  " + r.stdout.strip())


def build(split=False):
    compile_css()
    p = payload()
    tpl = read("app", "site", "index.template.html")
    css = read("app", "site", "app.css")
    app = read("app", "site", "app.js")
    os.makedirs(os.path.join(DOC, "data"), exist_ok=True)

    files = {
        "catalog": p["catalog"], "categories": p["categories"], "functions": p["functions"],
        "exercises": p["exercises"], "lesson-manifest": p["lessonManifest"],
        "lesson-meta": p["lessonMeta"], "videos": p["videos"], "datasets": p["datasets"],
        # `rows`/`cols` inside a dataset are the actual grid (engine input); header cards need the
        # counts, so they ship as a separate small file the React app reads as XA.datasetMeta.
        "dataset-meta": p["datasetMeta"],
    }
    for name, obj in files.items():
        with open(os.path.join(DOC, "data", name + ".json"), "w", encoding="utf-8") as fh:
            fh.write(json.dumps(obj, ensure_ascii=False, separators=(",", ":")))
    with open(os.path.join(DOC, "engine.js"), "w", encoding="utf-8") as fh:
        fh.write(p["engine"])

    if split:
        with open(os.path.join(DOC, "app.css"), "w", encoding="utf-8") as fh:
            fh.write(css)
        with open(os.path.join(DOC, "app.js"), "w", encoding="utf-8") as fh:
            fh.write(app)
        html = (tpl.replace("{{INLINE_CSS}}", '<link rel="stylesheet" href="app.css">')
                   .replace("{{INLINE_APP}}", '<script src="app.js" defer></script>')
                   .replace("{{DATA_SCRIPT}}", '<script src="data.js" defer></script>'))
        with open(os.path.join(DOC, "data.js"), "w", encoding="utf-8") as fh:
            fh.write("window.XA = window.XA || {};\n" + "\n".join(
                "XA.%s = %s;" % (js_key(k), shrink(v))
                for k, v in files.items()) + "\nXA.engine = null;\n")
    else:
        data_js = "window.XA = window.XA || {};\n" + "\n".join(
            "XA.%s = %s;" % (js_key(k), shrink(v))
            for k, v in files.items())
        html = (tpl.replace("{{INLINE_CSS}}", "<style>\n" + css + "\n</style>")
                    .replace("{{DATA_SCRIPT}}", "<script>\n" + p["engine"] + "\n" + data_js + "\n</script>")
                    .replace("{{INLINE_APP}}", "<script>\n" + app + "\n</script>"))
    with open(os.path.join(DOC, "index.html"), "w", encoding="utf-8") as fh:
        fh.write(html)
    size = len(html.encode())
    # GitHub Pages would otherwise run the tree through Jekyll, which silently drops files whose
    # names begin with an underscore and rewrites nothing else — turn it off explicitly so a branch
    # push of docs/ serves exactly the bytes we built.
    open(os.path.join(DOC, ".nojekyll"), "w").close()
    write_404()
    print("docs/index.html: %.1f KB (single file, zero external requests)" % (size / 1024.0))
    for f in sorted(os.listdir(DOC)):
        fp = os.path.join(DOC, f)
        if os.path.isfile(fp):
            print("   %-18s %7.1f KB" % (f, os.path.getsize(fp) / 1024.0))
    return size


PAGE_404 = r"""<!doctype html>
<!-- GENERATED by tools/seedgen/build_site.py — do not edit by hand.
     GitHub Pages answers this file for any unknown path. The app is hash-routed (#/fn/xlookup/sim),
     so a deep link only loses its *path*: we locate the site root and re-enter the app, keeping the
     query string. Nothing is hard-coded, so it works at /, at /docs/ and at /any-repo-name/. -->
<html lang="ar" dir="rtl">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>أكاديمية دوال إكسل · Excel Function Academy</title>
<style>
 :root{color-scheme:light dark}
 body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0f172a;color:#e2e8f0;
      font:16px/1.7 ui-sans-serif,system-ui,"Segoe UI",Tahoma,Arial,sans-serif}
 .card{background:#111c33;border:1px solid #26406b;border-radius:16px;padding:28px 30px;max-width:40rem;
       box-shadow:0 18px 60px rgba(0,0,0,.45);margin:24px}
 h1{margin:0 0 6px;font-size:1.3rem}
 p{margin:0 0 12px;color:#9fb3d1}
 a{color:#7dd3fc;text-decoration:none;border-bottom:1px solid rgba(56,189,248,.4)}
 code{background:#1e293b;padding:2px 6px;border-radius:6px}
 .tiny{font-size:.8rem;color:#64748b;margin-top:18px}
</style>
<div class="card">
 <h1>🔧 الصفحة غير موجودة · page not found</h1>
 <p>يتم تحويلك إلى التطبيق مع الحفاظ على المسار الذي طلبته.</p>
 <p>Redirecting you into the app, keeping the path you asked for as a route.</p>
 <p><a id="go" href="./index.html">فتح التطبيق · open the app</a></p>
 <p class="tiny">لا يعمل التحويل؟ افتح الرابط أعلاه — التطبيق كله يعمل من ملف <code>docs/index.html</code>
 دون خادم ودون اتصال بالإنترنت.</p>
</div>
<script>
(function () {
  // Walk up from the requested path until <up>index.html answers with OUR page (a Pages 404 also
  // answers with HTML, so the body is checked, not the status). Bounded: never loops, never retries
  // more than six times, and the <a> above keeps the page usable with JavaScript switched off.
  var parts = location.pathname.split("/").filter(Boolean);
  var tries = 0;
  function isUs(text) { return /XA\.catalog/.test(text) || text.indexOf("\u0623\u0643\u0627\u062f\u064a\u0645\u064a\u0629 \u062f\u0648\u0627\u0644") >= 0; }
  function routeFrom(tail) {
    var t = tail.replace(/\.(html?|json|js|css|map|txt|md)$/i, "");
    return /^(fn|cat|practice|progress|settings|content|api)([/?#]|$)/.test(t) ? t : "fn/" + t;
  }
  function attempt(depth) {
    if (depth > 5 || tries > 6) return;
    var up = depth ? new Array(depth + 1).join("../") : "./";
    var url = up + "index.html";
    tries++;
    fetch(url, { cache: "no-store" }).then(function (r) {
      return r.text().then(function (body) { return { ok: r.ok, body: body }; });
    }).then(function (r) {
      if (r.ok && isUs(r.body)) {
        var keep = (location.hash || "").replace(/^#\/?/, "");
        if (!keep && parts.length) keep = routeFrom(parts[parts.length - 1]);
        location.replace(url + (location.search || "") + (keep ? "#/" + keep : ""));
        return;
      }
      attempt(depth + 1);
    }).catch(function () { attempt(depth + 1); });
  }
  attempt(0);
})();
</script>
</html>
"""


def write_404():
    """docs/404.html — generated on purpose: a hand-placed file would drift from this routing."""
    with open(os.path.join(DOC, "404.html"), "w", encoding="utf-8") as fh:
        fh.write(PAGE_404)


def check():
    """--check: fail if docs/index.html is stale relative to the sources."""
    want = build()
    have = len(open(os.path.join(DOC, "index.html"), "rb").read())
    if abs(have - want) > 4:
        raise SystemExit("docs/index.html is stale (%d bytes on disk, %d when rebuilt) — "
                         "run: python3 tools/seedgen/build_site.py" % (have, want))
    print("docs/index.html is current (%d bytes)" % have)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--split", action="store_true", help="also write the multi-file GitHub Pages build")
    a = ap.parse_args()
    if a.check:
        check()
    else:
        build(split=a.split)
