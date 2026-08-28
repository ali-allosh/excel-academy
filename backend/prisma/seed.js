/**
 * prisma/seed.js — copy the generated seed files into Postgres.
 *
 *   node backend/prisma/seed.js          (or: npm run db:seed)
 *
 * Idempotent: every row is upserted by its natural key, so re-running after
 * `python3 tools/seedgen/build_seed.py` only changes what actually changed.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => JSON.parse(fs.readFileSync(path.join(ROOT, ...p), "utf8"));
const prisma = new PrismaClient();

const cats = read("seed", "categories.json").categories;
const fns = read("seed", "functions.json").functions;
const ex = read("seed", "exercises.json").exercises;
const catalog = read("data", "functions", "catalog.json");

async function main() {
  let c = 0, f = 0, l = 0, e = 0;
  for (const cat of cats) {
    await prisma.category.upsert({ where: { id: cat.id }, update: cat, create: cat }); c++;
  }
  for (const fn of fns) {
    const meta = catalog.functions.find((x) => x.id === fn.id) || {};
    await prisma.function.upsert({
      where: { id: fn.id },
      create: { id: fn.id, name: fn.name, nameAr: fn.nameAr, canonicalCat: fn.category, categories: fn.categories || [fn.category],
        level: fn.level, levels: fn.levels || [fn.level], since: fn.since || null, isDynamicArray: !!fn.isDynamicArray,
        isPreview: !!fn.isPreview, summaryAr: fn.summaryAr || "", summaryEn: fn.summaryEn || "",
        machineTranslated: !!fn.machineTranslated, supported: fn.supported !== false,
        reasonAr: fn.unsupportedReasonAr || null, reasonEn: fn.unsupportedReasonEn || null,
        msSlug: fn.msSlug || null, msUrl: fn.msUrl || null, tags: fn.tags || [], hasContent: true },
      update: { nameAr: fn.nameAr, levels: fn.levels || [fn.level], summaryAr: fn.summaryAr || "", summaryEn: fn.summaryEn || "",
        supported: fn.supported !== false, hasContent: true, tags: fn.tags || [] },
    });
    f++;
    for (const lv of fn.levels || []) {
      await prisma.lesson.upsert({
        where: { functionId_level: { functionId: fn.id, level: lv.level } },
        create: { functionId: fn.id, level: lv.level, goalAr: lv.goal?.ar || "", goalEn: lv.goal?.en || "",
                  body: { examples: lv.examples || [], params: fn.params || [] }, published: true },
        update: { goalAr: lv.goal?.ar || "", goalEn: lv.goal?.en || "", body: { examples: lv.examples || [], params: fn.params || [] } },
      });
      l++;
    }
  }
  for (const x of ex) {
    await prisma.exercise.upsert({ where: { id: x.id },
      create: { id: x.id, functionId: x.function, level: x.level, dataset: x.dataset, promptAr: x.promptAr, promptEn: x.promptEn, answer: x.answer },
      update: { level: x.level, dataset: x.dataset, promptAr: x.promptAr, promptEn: x.promptEn, answer: x.answer } });
    e++;
  }
  await prisma.refreshRun.create({ data: { source: catalog.source || "seed", fetchedAt: new Date(catalog.fetchedAt || Date.now()),
    total: catalog.totalFunctions || f, note: `seeded ${c} categories / ${f} functions / ${l} lessons / ${e} exercises` } });
  console.log(`seeded: ${c} categories, ${f} functions, ${l} lessons, ${e} exercises`);
}
main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
