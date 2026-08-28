#!/usr/bin/env python3
"""package_zip.py — build whatever form of this project you need to hand to GitHub.

    python3 scripts/package_zip.py                       # full project  → <parent>/excel-academy.zip
    python3 scripts/package_zip.py --site-only           # Pages payload → <parent>/excel-academy-pages.zip
    python3 scripts/package_zip.py --split build/upload-parts           # folders under GitHub's web limit

Why three shapes
----------------
GitHub's *web* uploader (Add file → Upload files) refuses more than 100 files in one go, and a repo
like this has 103 tracked files. So:

  • `--split`  writes part-1/, part-2/ … (each with at most `--max` files, default 90) with the real
               directory layout, and a zip of each part for downloading. Drag one part folder, commit,
               drag the next — no git needed, structure preserved.
  • `--site-only` ships ONLY what Pages needs to serve the app (the contents of `docs/` at the
               archive root, plus README/LICENSE = 29 files): drag it into a brand-new repo, set
               Pages to *Deploy from a branch / (root)*, and the site is live. The source stays here.
  • default    the whole runnable project as one zip, for a clone or an archive attachment.

Source of truth for "what belongs in the repo" is `git ls-files` when this checkout is a git repo —
so ignored junk (node_modules, app/public, seed/.xa-* scratch state) can never leak into a release by
forgetting to extend a list here. Without git we fall back to the explicit allow-list below.
"""
from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import time
import zipfile

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
NAME = os.path.basename(ROOT)

# An allow-list for the no-git fallback, so a stray scratch dir cannot ride along into a release.
TOP = ["README.md", "GITHUB.md", "CONTRIBUTING.md", "LICENSE", "package.json", "package-lock.json",
       ".gitignore", "docs", "app", "backend", "engine", "data", "seed", "tools", "scripts", ".github"]

SKIP_DIRS = {"node_modules", "__pycache__", ".pytest_cache", ".mypy_cache", ".git", ".dbg",
             ".venv", "venv", ".idea", ".vscode", "coverage", ".parcel-cache", ".turbo"}
SKIP_NAMES = {".DS_Store", "Thumbs.db", "npm-debug.log"}
SKIP_SUFFIX = (".log", ".pyc", ".tmp")
SKIP_START = (".xa-",)                     # backend scratch state: learner progress + content overlay

REQUIRED = ["README.md", "package.json", "docs/index.html", "docs/.nojekyll", "docs/404.html",
            "docs/api.md", "docs/engine.js", "docs/app/index.html", "docs/data/catalog.json",
            "data/functions/catalog.json", "engine/excelEngine.cjs", "backend/src/api.js",
            "tools/run_tests.sh", "tools/seedgen/build_site.py", "app/src/main.jsx", "LICENSE"]


def wanted(rel: str) -> bool:
    parts = rel.split("/")
    if any(p in SKIP_DIRS for p in parts):
        return False
    base = parts[-1]
    return not (base in SKIP_NAMES or base.endswith(SKIP_SUFFIX) or base.startswith(SKIP_START))


def tracked_files() -> list[str] | None:
    """The repository's own answer to 'which files exist' — preferred over the allow-list."""
    if not os.path.isdir(os.path.join(ROOT, ".git")):
        return None
    r = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, text=True)
    if r.returncode != 0:
        return None
    return sorted(x for x in r.stdout.split("\0") if x and wanted(x))


def all_files() -> list[str]:
    got = tracked_files()
    if got is not None:
        return got
    out = []
    for top in TOP:
        p = os.path.join(ROOT, top)
        if not os.path.exists(p):
            print("  ! missing from the repo, skipped:", top, file=sys.stderr)
            continue
        if os.path.isfile(p):
            if wanted(top):
                out.append(top)
            continue
        for dirpath, dirnames, filenames in os.walk(p):
            dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS)
            for f in sorted(filenames):
                rel = os.path.relpath(os.path.join(dirpath, f), ROOT).replace(os.sep, "/")
                if wanted(rel):
                    out.append(rel)
    return sorted(out)


SITE_ORDER = ["docs", "engine", "data", "seed", "(root)"]      # part 1 = a deployable site on its own


def top_of(rel: str) -> str:
    return rel.split("/")[0] if "/" in rel else "(root)"


def parts_for(entries, per):
    """Chunk the file list into parts of at most `per` files, never splitting a directory.

    Two macro-groups first: the *site* (docs/, engine/, data/, seed/ and the root metadata) and the
    *source* (app/, backend/, tools/, scripts/, .github/). Each is then packed with the `per` limit.
    That ordering is not cosmetic: part-1 alone is a repository you can publish with Pages right
    away, and part-2 adds the generators, the React app and CI — so an interrupted upload still
    leaves something live rather than half a project.
    """
    groups: dict[str, list[str]] = {}
    for rel in sorted(entries):
        groups.setdefault(top_of(rel), []).append(rel)
    site = [t for t in SITE_ORDER if t in groups]
    rest = sorted(t for t in groups if t not in site)

    parts, cur = [], []
    for order, first_break in ((site, True), (rest, False)):
        for t in order:
            block = groups[t]
            if cur and len(cur) + len(block) > per:
                parts.append(cur)
                cur = []
            cur.extend(block)
        if first_break and cur:            # always start a fresh part when the site ends
            parts.append(cur)
            cur = []
    if cur:
        parts.append(cur)
    return parts


def write_zip(entries, out_path, prefix="", label="files", base=ROOT):
    """Write and then *re-read* the archive: a release script that cannot verify itself is theatre."""
    if not entries:
        print("nothing to package", file=sys.stderr)
        return 1
    os.makedirs(os.path.dirname(os.path.abspath(out_path)) or ".", exist_ok=True)
    if os.path.exists(out_path):
        os.remove(out_path)
    with zipfile.ZipFile(out_path, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for rel in entries:
            src = os.path.join(base, rel)          # base=ROOT normally; a part folder for --split
            info = zipfile.ZipInfo(prefix + rel, date_time=time.gmtime(os.path.getmtime(src))[:6])
            # the execute bit matters: tools/run_tests.sh and tools/vendor/refetch_youtube.sh are
            # invoked directly, and a zip that strips them makes "permission denied" the first error.
            info.external_attr = ((0o755 if (rel.endswith(".sh") or os.access(src, os.X_OK)) else 0o644) & 0o777) << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            with open(src, "rb") as fh, z.open(info, "w") as dst:
                dst.write(fh.read())

    with zipfile.ZipFile(out_path) as z:
        bad = z.testzip()
        if bad:
            print("CORRUPT entry in the archive:", bad, file=sys.stderr)
            return 3
        names = {n[len(prefix):] for n in z.namelist()}
        if names != set(entries):
            print("archive contents differ from what was requested:", sorted(names ^ set(entries))[:5], file=sys.stderr)
            return 4
        leaked = [x for x in names if any(p2 in SKIP_DIRS for p2 in x.split("/")) or x.split("/")[-1].startswith(SKIP_START)]
        if leaked:
            print("archive leaked excluded paths:", leaked[:5], file=sys.stderr)
            return 5
        sh = [x for x in names if x.endswith(".sh")]
        dead = [x for x in sh if (z.getinfo(prefix + x).external_attr >> 16) & 0o111 == 0]
        if dead:
            print("scripts lost their execute bit:", dead, file=sys.stderr)
            return 6
        if label.startswith("full"):
            miss = [r for r in REQUIRED if r not in names]
            if miss:
                print("archive is missing:", ", ".join(miss), file=sys.stderr)
                return 7
    size = os.path.getsize(out_path)
    print("%s\n  %d %s · %.2f MB%s" % (out_path, len(entries), label, size / 1048576.0,
                                       "  (prefix %s)" % prefix if prefix else ""))
    return 0


def do_split(entries, outdir, per):
    """Write part-1/, part-2/ … plus a zip per part, each part under GitHub's 100-file web limit."""
    parts = parts_for(entries, per)
    shutil.rmtree(outdir, ignore_errors=True)
    os.makedirs(outdir, exist_ok=True)
    total, rc = 0, 0
    for i, rels in enumerate(parts, 1):
        dest = os.path.join(outdir, "part-%d" % i)
        for rel in rels:
            d = os.path.join(dest, rel)
            os.makedirs(os.path.dirname(d) or dest, exist_ok=True)
            shutil.copy2(os.path.join(ROOT, rel), d)
        note = os.path.join(dest, "UPLOAD-THIS-FOLDER.txt")
        with open(note, "w", encoding="utf-8") as fh:
            fh.write(
                "This is part %d of %d for GitHub's web uploader (Add file -> Upload files),\n"
                "which refuses more than 100 files at once.\n\n"
                "1. Drag the CONTENTS of this folder onto the upload page (the folder's own name must\n"
                "   not become a prefix: if a \"part-%d\" directory shows up in the tree, delete it in\n"
                "   the web editor afterwards - these files belong at the repository root.\n"
                "2. Commit this part before uploading the next one.\n"
                "   (This UPLOAD-THIS-FOLDER.txt is instructions, not project code: leave it out of the\n"
                "    selection, or delete it from the repository once every part is uploaded.)\n"
                "3. After the last part: Settings -> Pages -> Deploy from a branch -> main / (root)\n"
                % (i, len(parts), i) +
                ("   …only for THIS part: it already contains docs/ as the site; if you stop here,\n"
                 "     set the Pages source to main / docs instead, and the site is live.\n" if i == 1 else "") +
                "\nPart 1 = docs/ + engine/ + data/ + seed/ + root metadata  → the published site.\n"
                "Part 2 = app/ + backend/ + tools/ + scripts/ + .github     → the source and CI.\n")
        rc |= write_zip(sorted(rels + ["UPLOAD-THIS-FOLDER.txt"]), os.path.join(outdir, "part-%d.zip" % i),
                        label="files in part %d" % i, base=dest) or 0
        total += len(rels)
        print("  part-%d: %3d files  → %s" % (i, len(rels), dest))
    if total != len(entries):
        print("split lost files! %d of %d" % (total, len(entries)), file=sys.stderr)
        return 9
    if any(len(p) > 99 for p in parts):
        print("a part still exceeds GitHub's 100-file web limit", file=sys.stderr)
        return 10
    print("  all %d tracked files distributed, every part < 100" % total)
    return rc


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="")
    ap.add_argument("--prefix", default=NAME, help="folder the archive unpacks into (GitHub does the same)")
    ap.add_argument("--flat", action="store_true", help="no top-level folder")
    ap.add_argument("--site-only", action="store_true",
                    help="only what GitHub Pages must serve: the contents of docs/ at the archive root (+ README/LICENSE)")
    ap.add_argument("--split", metavar="DIR", help="write web-uploadable parts (<100 files each) into DIR")
    ap.add_argument("--max", type=int, default=90, help="files per part for --split (default 90 < GitHub's 100)")
    ap.add_argument("--top", action="store_true", help="print the largest entries")
    a = ap.parse_args()

    entries = all_files()
    if not entries:
        print("nothing to package — is the CWD the repository?", file=sys.stderr)
        return 2

    if a.site_only:
        keep = [e for e in entries if e.startswith("docs/")] + [e for e in ("README.md", "LICENSE") if e in entries]
        # de-prefix: Pages serves the repo ROOT, so the app must sit at index.html, not docs/index.html
        entries = keep
        out = os.path.abspath(a.out or os.path.join(os.path.dirname(ROOT), "%s-pages.zip" % NAME))
        if os.path.exists(out):
            os.remove(out)
        os.makedirs(os.path.dirname(out), exist_ok=True)
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
            for rel in entries:
                src = os.path.join(ROOT, rel)
                arc = rel[len("docs/"):] if rel.startswith("docs/") else rel
                info = zipfile.ZipInfo(arc, date_time=time.gmtime(os.path.getmtime(src))[:6])
                info.external_attr = (0o644 & 0o777) << 16
                info.compress_type = zipfile.ZIP_DEFLATED
                with open(src, "rb") as fh, z.open(info, "w") as dst:
                    dst.write(fh.read())
        with zipfile.ZipFile(out) as z:
            assert z.testzip() is None
            n = z.namelist()
        need = ["index.html", ".nojekyll", "404.html", "engine.js", "api.md", "data/catalog.json", "app/index.html"]
        miss = [x for x in need if x not in n]
        print("%s\n  %d files · %.2f MB · served from the repo ROOT (no docs/ prefix)" % (out, len(n), os.path.getsize(out) / 1048576.0))
        print("  layout check:", "OK — " + ", ".join(sorted(need)) if not miss else "MISSING " + str(miss))
        print("  Pages setting: Settings → Pages → Deploy from a branch → main / (root)")
        return 0 if not miss else 4

    if a.split:
        src = os.path.abspath(a.split if os.path.isabs(a.split) else os.path.join(ROOT, a.split))
        return do_split(entries, src, max(1, min(a.max, 99)))

    out = os.path.abspath(a.out or os.path.join(os.path.dirname(ROOT), "%s.zip" % NAME))
    prefix = "" if a.flat or not a.prefix else a.prefix.strip("/") + "/"
    rc = write_zip(entries, out, prefix, label="full project files")
    if rc == 0 and a.top:
        with zipfile.ZipFile(out) as z:
            for i in sorted(z.infolist(), key=lambda x: -x.file_size)[:15]:
                print("   %-58s %7.1f kB → %6.1f kB" % (i.filename[len(prefix):], i.file_size / 1024, i.compress_size / 1024))
    if rc == 0:
        print("  unpack and open %sdocs/index.html — needs no install and no network" % prefix)
    return rc


if __name__ == "__main__":
    raise SystemExit(main())
