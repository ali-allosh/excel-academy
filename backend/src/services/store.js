/**
 * store.js — one data access surface, two backings.
 *
 *   • DATABASE_URL set   → Prisma/Postgres (the deployment shape: CMS edits persist, reports scale)
 *   • DATABASE_URL unset → the generated seed files, read once into memory (the "clone and run"
 *     shape, and what `npm run dev` uses so a contributor never needs a database)
 *
 * Every method is async in both modes so callers never branch on the backend. The JSON mode is
 * intentionally read-only except for `saveLesson`, which writes to `.xa-content-overlay.json` so
 * a reviewer can diff what the CMS changed.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..", "..");   // …/excel-academy  (backend/src/services → repo root)
const SEED = (n) => path.join(ROOT, "seed", n);
const readJSON = (p) => JSON.parse(fs.readFileSync(p, "utf8"));

const HAS_DB = !!process.env.DATABASE_URL;
let prisma = null;
if (HAS_DB) {
  const { PrismaClient } = await import("@prisma/client");
  prisma = new PrismaClient();
}

const OVERLAY = path.join(ROOT, "seed", ".xa-content-overlay.json");
const db = {
  categories: readJSON(SEED("categories.json")).categories,
  functions: readJSON(SEED("functions.json")).functions,
  exercises: readJSON(SEED("exercises.json")).exercises,
  lessonMeta: readJSON(SEED("lessons.json")),
  lessonManifest: readJSON(SEED("lesson-manifest.json")).rows,
  videos: readJSON(SEED("videos.json")),
  catalog: readJSON(path.join(ROOT, "data", "functions", "catalog.json")),
};
try { Object.assign(db, applyOverlay(JSON.parse(fs.readFileSync(OVERLAY, "utf8")))); } catch { /* no overlay yet */ }
function applyOverlay(ov) {
  const out = { overlay: ov };
  out.functions = db.functions.map((f) => (ov[f.id] ? { ...f, ...ov[f.id] } : f));
  return out;
}

export const meta = () => ({
  backend: HAS_DB ? "postgres" : "seed-files",
  catalogVersion: db.catalog.version,
  catalogSource: db.catalog.source,
  catalogSourceUrl: db.catalog.sourceUrl,
  fetchedAt: db.catalog.fetchedAt,
  totalFunctions: db.catalog.totalFunctions,
  simulatorSupported: db.catalog.simulatorSupported,
  simulatorCoverage: db.catalog.simulatorCoverage,
  authoredLessons: db.functions.length,
  exercises: db.exercises.length,
  categories: db.categories.length,
  staleDays: Math.floor((Date.now() - new Date(db.catalog.fetchedAt).getTime()) / 864e5),
});

export async function listCategories() {
  if (prisma) {
    const rows = await prisma.category.findMany({ orderBy: { sortOrder: "asc" } });
    return rows.map((c) => ({ ...c, name: { ar: c.nameAr, en: c.nameEn } }));
  }
  return db.categories;
}

export async function listFunctions(q = {}) {
  const { category, level, q: text, supported, hasContent, page = 1, size = 50, sort = "name" } = q;
  let rows;
  if (prisma) {
    rows = await prisma.function.findMany({ where: {
      ...(category ? { canonicalCat: category } : {}), ...(level ? { levels: { has: Number(level) } } : {}),
      ...(supported !== undefined ? { supported: supported === "true" } : {}),
      ...(hasContent !== undefined ? { hasContent: hasContent === "true" } : {}),
      ...(text ? { OR: [{ name: { contains: text, mode: "insensitive" } }, { nameAr: { contains: text } }] } : {}),
    }, include: { category: true }, skip: (page - 1) * size, take: Number(size) });
  } else {
    let all = db.catalog.functions.map((f) => ({ ...f, name: f.name }));
    const auth = new Set(db.functions.map((f) => f.id));
    all = all.map((f) => ({ ...f, hasContent: auth.has(f.id) }));
    if (category) all = all.filter((f) => f.canonicalCategory === category || (f.categories || []).includes(category));
    if (level) all = all.filter((f) => (f.levels || [f.level]).includes(Number(level)));
    if (supported !== undefined) all = all.filter((f) => !!f.supported === (supported === "true"));
    if (hasContent !== undefined) all = all.filter((f) => !!f.hasContent === (hasContent === "true"));
    if (text) {
      const t = String(text).toLowerCase();
      all = all.filter((f) => f.name.toLowerCase().includes(t) || (f.nameAr || "").includes(t)
        || (f.summaryEn || "").toLowerCase().includes(t) || (f.summaryAr || "").includes(t));
    }
    all.sort((a, b) => (sort === "level" ? a.level - b.level || a.name.localeCompare(b.name)
      : sort === "-count" ? (db.catById?.[a.canonicalCategory]?.count || 0) - (db.catById?.[b.canonicalCategory]?.count || 0)
      : a.name.localeCompare(b.name)));
    const s = (Number(page) - 1) * Number(size);
    rows = all.slice(s, s + Number(size));
  }
  return { total: rows.length, page: Number(page), size: Number(size), results: rows };
}

export async function getFunction(id) {
  if (prisma) {
    const f = await prisma.function.findUnique({ where: { id }, include: { lessons: true, exercises: true, category: true } });
    if (!f) return null;
    const lessons = f.lessons.sort((a, b) => a.level - b.level).map((l) => ({ level: l.level, published: l.published, ...l.body, goal: { ar: l.goalAr, en: l.goalEn } }));
    return { ...f, lessons, exercises: f.exercises };
  }
  const cat = db.catalog.functions.find((f) => f.id === id);
  if (!cat) return null;
  const authored = db.functions.find((f) => f.id === id);
  if (authored) return { ...cat, ...authored, lessons: authored.levels, exercises: authored.exercises };
  const man = db.lessonManifest.find((r) => r.id === id) || {};
  return { ...cat, lessons: (man.levels || [cat.level]).map((lv) => ({ level: lv, published: false,
    goal: { ar: `تطبيق ${cat.name} في المستوى ${lv}`, en: `Use ${cat.name} at level ${lv}: ${cat.summaryEn}` },
    examples: [] })), exercises: [], shell: true };
}

export async function listExercises({ func, level } = {}) {
  if (prisma) {
    return prisma.exercise.findMany({ where: { ...(func ? { functionId: func } : {}), ...(level ? { level: Number(level) } : {}) } });
  }
  return db.exercises.filter((e) => (!func || e.function === func) && (!level || e.level === Number(level)));
}
export const getExercise = async (id) => (await listExercises()).find((e) => e.id === id) || null;

/** Progress/overlay files are created on first write, and a missing file is never an error. */
function readMaybeJSON(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")) || {}; } catch { return {}; }
}
function writeMaybeJSON(file, obj) {
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(obj, null, 1)); return true; }
  catch (e) { console.error("[store] write failed:", file, e.message); return false; }
}

export async function getProgress(userId) {
  if (prisma) {
    const rows = await prisma.progress.findMany({ where: { userId } });
    const attempts = await prisma.attempt.groupBy({ by: ["exerciseId"], where: { userId, ok: true }, _count: true });
    return { completed: rows.filter((r) => r.completed).map((r) => ({ functionId: r.functionId, level: r.level })),
             solvedExercises: attempts.map((a) => a.exerciseId).filter(Boolean) };
  }
  const file = path.join(ROOT, "seed", ".xa-progress.json");
  const u = readMaybeJSON(file)[userId];
  return { completed: u?.completed || [], solvedExercises: u?.solvedExercises || [] };
}
export async function saveProgress(userId, { functionId, level, completed = true, seconds = 0 }) {
  if (prisma) {
    return prisma.progress.upsert({ where: { userId_functionId_level: { userId, functionId, level: Number(level) } },
      create: { userId, functionId, level: Number(level), completed, seconds }, update: { completed, seconds } });
  }
  const file = path.join(ROOT, "seed", ".xa-progress.json");
  const all = readMaybeJSON(file);
  const u = all[userId] || { completed: [], solvedExercises: [] };
  const key = `${functionId}:${level}`;
  const i = u.completed.findIndex((c) => `${c.functionId}:${c.level}` === key);
  if (completed && i < 0) u.completed.push({ functionId, level: Number(level) });
  if (!completed && i >= 0) u.completed.splice(i, 1);
  all[userId] = u;
  writeMaybeJSON(file, all);
  return u;
}

/** CMS write path. `body` is the level object from the authored content shape. */
export async function saveLesson(id, body, authorId) {
  if (prisma) {
    return prisma.lesson.upsert({ where: { functionId_level: { functionId: id, level: Number(body.level || 1) } },
      create: { functionId: id, level: Number(body.level || 1), goalAr: body.goal?.ar || "", goalEn: body.goal?.en || "",
                body, published: body.published !== false, authorId },
      update: { goalAr: body.goal?.ar || "", goalEn: body.goal?.en || "", body, published: body.published !== false } });
  }
  const ov = readMaybeJSON(OVERLAY);
  ov[id] = { ...(ov[id] || {}), ...(body || {}) };
  writeMaybeJSON(OVERLAY, ov);
  db.functions = db.functions.map((f) => (f.id === id ? { ...f, ...ov[id] } : f));
  return { ok: true, wroteTo: path.relative(ROOT, OVERLAY) };
}

/** A solved exercise is progress, not analytics: it is remembered in the file too, so
 *  GET /api/user/progress stays truthful without a database. Idempotent + never throws. */
export async function markExerciseSolved(userId, exerciseId, ok = true) {
  if (!userId || !exerciseId) return { recorded: false, reason: "anonymous" };
  if (prisma) {
    try {
      await prisma.progress.upsert({ where: { userId_functionId_level: { userId, functionId: `exercise:${exerciseId}`, level: 1 } },
        create: { userId, functionId: `exercise:${exerciseId}`, level: 1, completed: !!ok, seconds: 0 },
        update: { completed: ok ? true : undefined } });
      return { recorded: true };
    } catch { return { recorded: false, reason: "db" }; }
  }
  const file = path.join(ROOT, "seed", ".xa-progress.json");
  const all = readMaybeJSON(file);
  const u = all[userId] || { completed: [], solvedExercises: [] };
  const before = new Set(u.solvedExercises || []);
  if (ok) before.add(exerciseId); else before.delete(exerciseId);
  u.solvedExercises = [...before];
  all[userId] = u;
  const wrote = writeMaybeJSON(file, all);
  return { recorded: wrote, total: u.solvedExercises.length };
}

/** Attempts are only persisted when a database is attached (analytics, not grading). */
export async function recordAttempt(userId, exerciseId, answer, result) {
  if (!prisma) return { recorded: false, reason: "no database attached (seed-file mode)" };
  await prisma.attempt.create({ data: { userId: userId || null, exerciseId, formula: answer.formula || `CELL ${answer.cell ?? ""}`,
    ok: !!result.ok, got: String(result.got ?? ""), expected: String(result.expected ?? ""),
    error: result.error || null, durationMs: result.durationMs ?? null } });
  return { recorded: true };
}

export const videos = () => db.videos;
export const datasets = () => readJSON(path.join(ROOT, "data", "datasets", "index.json"));
export const isDb = () => !!prisma;
