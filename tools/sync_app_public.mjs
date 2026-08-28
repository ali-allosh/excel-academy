#!/usr/bin/env node
/* sync_app_public.mjs — copies the built data payloads + engine into app/public so the
   React dev server and the Vite build can load them without a backend. Run after any
   `python3 tools/seedgen/build_site.py` (the same files already live in docs/). */
import { cpSync, mkdirSync, rmSync, statSync, readdirSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const from = resolve(ROOT, "docs"), to = resolve(ROOT, "app", "public");
/* Never rm -rf the tree: a running `vite dev` holds the publicDir open and a vanished directory
   makes it answer /engine.js with the SPA index.html until it is restarted. Sync file-by-file
   instead (create, overwrite, drop stale), so the copy can be refreshed mid-dev-session safely. */
mkdirSync(to, { recursive: true });
cpSync(resolve(from, "data"), resolve(to, "data"), { recursive: true });
cpSync(resolve(from, "engine.js"), resolve(to, "engine.js"));
for (const rel of ["data", "engine.js"]) {
  const dst = resolve(to, rel);
  if (existsSync(dst) && statSync(dst).isDirectory()) {
    const keep = new Set(readdirSync(resolve(from, rel)));
    for (const f of readdirSync(dst)) if (!keep.has(f)) rmSync(resolve(dst, f), { recursive: true, force: true });
  }
}
const size = (p) => { const st = statSync(p); if (st.isFile()) return st.size;
  return readdirSync(p).reduce((a, f) => a + size(p + "/" + f), 0); };
const kb = (p) => (size(p) / 1024).toFixed(1);
console.log(`app/public ← docs/  (engine ${kb(resolve(to, "engine.js"))} kB + data/${kb(resolve(to, "data"))} kB of files)`);
