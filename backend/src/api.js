/**
 * api.js — Excel Function Academy REST API.
 *
 * Run with no database at all (uses seed/*.json through store.js):
 *     cd backend && npm install && npm start
 * With Postgres:
 *     export DATABASE_URL=postgres://… && npx prisma migrate deploy && npm run db:seed && npm start
 *
 * Contracts are documented in ../docs/api.md and are asserted by backend/tests/api.test.mjs.
 * Grading is delegated to services/validator.js, i.e. the very file the browser build ships with,
 * so client-side and server-side verdicts cannot drift.
 */
import express from "express";
import helmet from "helmet";
import cors from "cors";
import rateLimit from "express-rate-limit";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { z } from "zod";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as store from "./services/store.js";
import { grade, inspect } from "./services/validator.js";
import { generate, PATTERNS, graderDatasets } from "./services/generator.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
// backend/src/api.js → repository root (engine/, docs/, seed/, data/ all live there, NOT inside backend/)
const ROOT = path.resolve(HERE, "..", "..");
const PORT = Number(process.env.PORT || 4000);
const JWT_SECRET = process.env.JWT_SECRET || "dev-only-secret-change-me";
const DEMO_USERS = {
  // demo accounts so a reviewer can sign in without a database (never enable in production)
  "admin@excel.academy": { password: "demo1234", name: "Admin", role: "ADMIN" },
  "demo@excel.academy": { password: "demo1234", name: "Demo Learner", role: "USER" },
};

const app = express();
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: process.env.CORS_ORIGIN?.split(",") ?? true }));
app.use(express.json({ limit: "2mb" }));
app.use("/api", rateLimit({ windowMs: 60_000, max: Number(process.env.RATE_MAX || 300), standardHeaders: true }));
if (process.env.SERVE_SITE !== "0") app.use(express.static(path.join(ROOT, "docs"), { maxAge: "1h" }));

/* ------------------------------------------------------------------ helpers */
const asyncH = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const badRequest = (res, issues) => res.status(400).json({ error: "validation", issues });

function sign(user) {
  return jwt.sign({ sub: user.id, email: user.email, role: user.role, name: user.name },
    JWT_SECRET, { expiresIn: process.env.JWT_TTL || "30d" });
}
/** like auth() but anonymous-friendly: used on grading routes so a signed-in learner's result is
 *  attached to their progress while an anonymous visit still gets graded (as "guest"). */
function authOptional(req, res, next) {
  const raw = req.headers.authorization || "";
  const token = raw.startsWith("Bearer ") ? raw.slice(7) : (req.query.token || "");
  if (token) { try { req.user = jwt.verify(token, JWT_SECRET); } catch { req.user = null; } }
  next();
}
function auth(required = true, roles = null) {
  return (req, res, next) => {
    const raw = req.headers.authorization || "";
    const token = raw.startsWith("Bearer ") ? raw.slice(7) : (req.query.token || "");
    if (!token) {
      if (required) return res.status(401).json({ error: "unauthorized", explainAr: "يلزم تسجيل الدخول.", explainEn: "sign-in required" });
      req.user = null; return next();
    }
    try {
      req.user = jwt.verify(token, JWT_SECRET);
      if (roles && !roles.includes(req.user.role)) return res.status(403).json({ error: "forbidden" });
      return next();
    } catch {
      return res.status(401).json({ error: "invalid_token" });
    }
  };
}

/* --------------------------------------------------------------- health/meta */
app.get("/api/health", (req, res) => res.json({ ok: true, uptimeSec: Math.round(process.uptime()), backend: store.isDb() ? "postgres" : "seed-files" }));
app.get("/api/meta", (req, res) => res.json(store.meta()));
app.get("/api/categories", asyncH(async (req, res) => res.json({ categories: await store.listCategories() })));
app.get("/api/videos", asyncH(async (req, res) => res.json(store.videos())));
app.get("/api/datasets", asyncH(async (req, res) => {
  const ds = store.datasets();
  res.json({ datasets: Object.fromEntries(Object.entries(ds).map(([k, v]) => [k, { id: v.id, en: v.en, ar: v.ar, cols: v.cols.length, rows: v.rows.length }])) });
}));

/* ---------------------------------------------------------------- functions */
const listSchema = z.object({
  category: z.string().optional(), level: z.coerce.number().int().min(1).max(3).optional(),
  q: z.string().max(80).optional(), supported: z.enum(["true", "false"]).optional(),
  hasContent: z.enum(["true", "false"]).optional(),
  page: z.coerce.number().int().min(1).default(1), size: z.coerce.number().int().min(1).max(500).default(50),
  sort: z.enum(["name", "level", "-count"]).default("name"),
});
app.get("/api/functions", asyncH(async (req, res) => {
  const p = listSchema.safeParse(req.query);
  if (!p.success) return badRequest(res, p.error.issues);
  res.json(await store.listFunctions(p.data));
}));
app.get("/api/functions/:id", asyncH(async (req, res) => {
  const f = await store.getFunction(req.params.id);
  if (!f) return res.status(404).json({ error: "not_found", id: req.params.id });
  res.json(f);
}));

/* ---------------------------------------------------------------- exercises */
app.get("/api/exercises", asyncH(async (req, res) => {
  res.json({ exercises: await store.listExercises({ func: req.query.function, level: req.query.level }) });
}));
app.get("/api/exercises/:id", asyncH(async (req, res) => {
  const e = await store.getExercise(req.params.id);
  if (!e) return res.status(404).json({ error: "not_found", id: req.params.id });
  const { answer, ...pub } = e;                       // never leak the key
  res.json({ ...pub, grading: { mode: answer.mode, require: answer.require, expectedType: typeof answer.value } });
}));

/**
 * POST /api/exercises/:id/validate  { formula?, cell?, sheet? }
 * → 200 { ok, mode, got, expected, error, explainAr[], explainEn[], exact?, steps? }
 * A wrong answer is still a 200 — it is a graded result, not a failure of the API.
 */
// `generated` is the ad-hoc sheet (from /api/data-generator) a learner's answer must be graded on.
// It has to be declared: zod strips unknown keys, so without it the generated variant was silently
// dropped and answers were graded against the shipped dataset.
const answerSchema = z.object({ formula: z.string().max(2000).optional(), cell: z.union([z.string(), z.number()]).optional(),
  sheet: z.string().max(40).optional(), generated: z.record(z.any()).optional() })
  .refine((a) => (a.formula || a.formula === "") || a.cell !== undefined, { message: "formula or cell required" });
app.post("/api/exercises/:id/validate", authOptional, asyncH(async (req, res) => {
  const p = answerSchema.safeParse(req.body);
  if (!p.success) return badRequest(res, p.error.issues);
  const ex = await store.getExercise(req.params.id);
  if (!ex) return res.status(404).json({ error: "not_found", id: req.params.id });
  const started = Date.now();
  // a generated sheet is graded against that sheet, not the shipped one
  const dyn = p.data.generated ? graderDatasets(p.data.generated) : undefined;
  const result = grade({ ...p.data, datasets: dyn }, { ...ex.answer, mode: ex.answer.mode });
  result.durationMs = Date.now() - started;
  const who = req.user?.sub || "guest";
  const mark = await store.markExerciseSolved(who, ex.id, result.ok);
  if (req.user) await recordAttempt(req.user.sub, ex.id, p.data, result);
  if (process.env.XA_DEBUG) console.log("[debug] who=", who, "ok=", result.ok, "mark=", JSON.stringify(mark));
  res.json({ exercise: ex.id, ...result });
}));
/** Free-form grading for the simulator: no exercise needed. */
app.post("/api/validate", asyncH(async (req, res) => {
  // Ad-hoc sheets: `datasets` = { payroll_7: {cols, rows, …} }, or `generated` = the sheet object
  // /api/data-generator returned (sugar for datasets:{[generated.id]: generated}).
  const p = z.object({ formula: z.string().max(2000), sheet: z.string().max(40).default("sales"),
                       expect: z.any().optional(), require: z.array(z.string()).optional(),
                       mode: z.enum(["value", "both", "cell"]).default("value"),
                       datasets: z.record(z.any()).optional(), generated: z.any().optional() })
    .safeParse(req.body);
  if (!p.success) return badRequest(res, p.error.issues);
  const { formula, sheet, expect, require: req_fns, mode } = p.data;
  const datasets = p.data.datasets || (p.data.generated && p.data.generated.cols
    ? graderDatasets({ ...p.data.generated, basedOn: p.data.generated.basedOn || sheet.split("_")[0] }) : undefined);
  if (expect === undefined) return res.json(inspect(formula, sheet, datasets));
  res.json(grade({ formula, sheet, datasets }, { value: expect, require: req_fns, mode }));
}));

/* ---------------------------------------------------------------- progress */
app.get("/api/user/progress", auth(), asyncH(async (req, res) => res.json(await store.getProgress(req.user.sub))));
app.post("/api/user/progress", auth(), asyncH(async (req, res) => {
  const p = z.object({ functionId: z.string().min(1), level: z.coerce.number().int().min(1).max(3),
                       completed: z.boolean().default(true), seconds: z.coerce.number().int().min(0).max(86400).default(0) })
    .safeParse(req.body);
  if (!p.success) return badRequest(res, p.error.issues);
  res.json(await store.saveProgress(req.user.sub, p.data));
}));

/* ------------------------------------------------------- data generator */
app.post("/api/data-generator", asyncH(async (req, res) => {
  const p = z.object({ dataset: z.string().max(40).default("sales"), rows: z.coerce.number().int().min(1).max(500).default(12),
                      seed: z.coerce.number().int().min(0).max(1e9).default(1), spread: z.coerce.number().min(0).max(2).default(0.3),
                      pattern: z.enum(Object.keys(PATTERNS)).default("sum-range"), includeGrid: z.boolean().default(true),
                      asExercise: z.boolean().default(false) })
    .safeParse(req.body);
  if (!p.success) return badRequest(res, p.error.issues);
  const out = generate(p.data);
  const { cols, rows, question, ...head } = out;
  res.json({ ...head, question, patterns: Object.keys(PATTERNS),
             grid: p.data.includeGrid ? { head: cols.map((c) => c.en || c.name || c.k), keys: cols.map((c) => c.k || c.name), types: cols.map((c) => c.t), rows } : undefined,
             // ready-to-POST answer shape: pass `generated` back to /validate to grade on this sheet
             answerTemplate: { formula: question.formula, sheet: out.id, generated: out },
             exerciseStub: p.data.asExercise ? { id: `gen_${out.id}_${question.pattern}`, level: 2, dataset: out.id,
               promptAr: question.prompt.ar, promptEn: question.prompt.en,
               answer: { formula: question.formula, value: question.answer, mode: "both",
                 require: [...new Set((question.formula.match(/[A-Z][A-Z0-9.]*\(/g) || []).map((m) => m.slice(0, -1).replace(/\.$/, "")))],
                 sheet: out.id } } : undefined });
}));
app.get("/api/data-generator", asyncH(async (req, res) => {
  res.json({ patterns: Object.keys(PATTERNS), datasets: Object.keys(store.datasets()),
             usage: "POST /api/data-generator {dataset,rows,seed,spread,pattern}" });
}));
async function recordAttempt(userId, exerciseId, answer, result) {
  try { await store.recordAttempt(userId, exerciseId, answer, result); } catch { /* analytics never break grading */ }
}

/* --------------------------------------------------------------- CMS (admin) */
app.post("/api/functions/:id/lesson", auth(true, ["ADMIN", "AUTHOR"]), asyncH(async (req, res) => {
  const p = z.object({ level: z.coerce.number().int().min(1).max(3), goal: z.object({ ar: z.string(), en: z.string() }),
                       examples: z.array(z.object({ title: z.string(), formula: z.string(), noteAr: z.string().optional(), noteEn: z.string().optional(),
                                                     table: z.object({ head: z.array(z.string()), rows: z.array(z.array(z.any())) }).optional() })).default([]),
                       published: z.boolean().default(true) }).safeParse(req.body);
  if (!p.success) return badRequest(res, p.error.issues);
  // guard: never publish an example the engine cannot evaluate on the real datasets
  const broken = p.data.examples.filter((e) => e.formula && e.formula.startsWith("=") && inspect(e.formula, "sales").error);
  if (broken.length) return res.status(422).json({ error: "unverifiable_formulas", detail: broken.map((b) => ({ formula: b.formula, error: inspect(b.formula, "sales").error })) });
  res.json(await store.saveLesson(req.params.id, p.data, req.user.sub));
}));
app.post("/api/admin/refresh", auth(true, ["ADMIN"]), asyncH(async (req, res) => {
  // Deliberately the *real* commands, in the real order, every one of them a file in this repo:
  // an admin endpoint that names scripts nobody wrote is worse than no endpoint at all.
  res.json({
    queued: false,
    note: "refreshing the catalog is a build-time pipeline (it needs the network and Python). Run it on the deploy host, then deploy docs/.",
    commands: [
      "node tools/refetch_ms_catalog.mjs      // re-scrape Microsoft's page; refuses a truncated fetch",
      "bash tools/vendor/refetch_youtube.sh   // refresh video candidates into tools/vendor/videos_yt.json",
      "python3 tools/seedgen/build_catalog.py // rebuild data/functions/catalog.json (+ Arabic audit trail)",
      "node tools/tests/mkgolden.mjs          // recompute every golden answer straight from the datasets",
      "python3 tools/seedgen/build_seed.py    // rebuild seed/*.json (lessons, exercises, videos, datasets)",
      "node backend/prisma/seed.js            // optional: push the same payload into Postgres",
      "python3 tools/seedgen/build_site.py    // regenerate docs/ for GitHub Pages",
      "node tools/compile_css.mjs && npm --workspace app run build   // Tailwind + the React bundle",
      "bash tools/run_tests.sh                // the whole suite, in dependency order",
    ],
  });
}));

/* --------------------------------------------------------------------- auth */
app.post("/api/auth/login", asyncH(async (req, res) => {
  const p = z.object({ email: z.string().email(), password: z.string().min(6).max(200) }).safeParse(req.body);
  if (!p.success) return badRequest(res, p.error.issues);
  const { email, password } = p.data;
  if (store.isDb()) {
    const { PrismaClient } = await import("@prisma/client");
    const db = new PrismaClient();
    const u = await db.user.findUnique({ where: { email } });
    await db.$disconnect();
    if (!u || !(await bcrypt.compare(password, u.passwordHash))) return res.status(401).json({ error: "invalid_credentials" });
    return res.json({ token: sign({ id: u.id, email: u.email, role: u.role, name: u.name }), user: { id: u.id, name: u.name, role: u.role, email } });
  }
  const d = DEMO_USERS[email.toLowerCase()];
  if (!d || d.password !== password) return res.status(401).json({ error: "invalid_credentials", hint: "demo accounts: admin@excel.academy / demo@excel.academy, password demo1234" });
  res.json({ token: sign({ id: email, email, role: d.role, name: d.name }), user: { name: d.name, role: d.role, email },
             note: "seed-file mode: accounts are the built-in demo users; set DATABASE_URL to use Postgres" });
}));
app.get("/api/auth/me", auth(false), (req, res) => res.json({ user: req.user || null }));

/* -------------------------------------------------------------------- errors */
app.use((req, res) => res.status(404).json({ error: "no_route", path: req.path, docs: "/api/health, /api/meta, see docs/api.md" }));
app.use((err, req, res, next) => {
  console.error("[api]", err.message);
  res.status(err.status || 500).json({ error: "server_error", detail: process.env.NODE_ENV === "production" ? undefined : err.message });
});

if (import.meta.url === `file://${process.argv[1]}`) {
  app.listen(PORT, "0.0.0.0", () => console.log(`Excel Academy API on :${PORT}  (data: ${store.isDb() ? "Postgres" : "seed files"})`));
}
export default app;
