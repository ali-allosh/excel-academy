/**
 * compile_css.mjs — build app/site/app.css from app/tailwind-content/* + app/tailwind.css.
 *
 * One stylesheet, two products: `npm run dev` in app/ serves it through the Vite Tailwind plugin,
 * and tools/seedgen/build_site.py inlines the compiled output into the zero-dependency Pages build.
 * The content glob matters: Tailwind drops utilities nobody uses, and the standalone build has no
 * JIT watcher, so we scan both the React sources and the vanilla Pages script.
 *
 *   node tools/compile_css.mjs            # writes app/site/app.css
 *   node tools/compile_css.mjs --min      # smaller (used by the zip build)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import tailwind from "tailwindcss";
import autoprefixer from "autoprefixer";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const min = process.argv.includes("--min");

const css = `@tailwind base;\n@tailwind components;\n@tailwind utilities;\n` +
  fs.readFileSync(path.join(ROOT, "app", "tailwind.css"), "utf8")
    .replace(/@import "tailwindcss\/(base|components|utilities)";\n?/g, "");

const out = await postcss([
  tailwind({ content: { files: ["app/**/*.js", "app/**/*.jsx", "app/**/*.html"] },
             safelist: [{ pattern: /^(pill|badge|result|notice|catcard|btn|card|grid|split|seg|tabs|lessons|lesson|formula|finput|grid-sheet|vidwrap|vidmeta|mist|tip|duel|navlist|navitem|funcrow|cert|modal|toast|bar|ring|tag|kbd|mono|muted|tiny|small|center|row|col|mt|mb|tight|between|pad-0|primary|ghost|icon|sm|input|fld|search|spacer|shell|topbar|brand|nav|main|footbar|skip|scroll-x)$/ }] }),
  autoprefixer,
]).process(css, { from: path.join(ROOT, "app", "tailwind.css"), to: path.join(ROOT, "app", "site", "app.css") });

let text = out.css;
if (min) text = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s*\n\s*/g, "").replace(/\s{2,}/g, " ");
fs.writeFileSync(path.join(ROOT, "app", "site", "app.css"), text);
console.log(`app/site/app.css: ${(text.length / 1024).toFixed(1)} KB (tailwind ${min ? "minified" : "unminified"})`);
