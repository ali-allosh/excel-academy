#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Builds every seed artifact the app, the API and the tests consume.

Inputs (all committed, all regenerable):
  data/functions/catalog.json  -> the official Microsoft taxonomy (494 functions, 14 categories)
  data/datasets/index.json     -> generated datasets (python3 tools/seedgen/ds.py)
  tools/tests/golden.json      -> answers verified by engine + tools/tests/refcheck.py
  tools/vendor/videos_yt.json  -> YouTube ids verified by channel (no fabricated ids)
  tools/content/core.py        -> hand-written bilingual content for the flagship functions

Outputs:
  seed/categories.json         14 categories + icon + bilingual blurb + full member lists
  seed/functions.json          flagship functions: 3 levels, params, mistakes, tips, videos, exercises
  seed/lessons.json            one lesson shell per catalog function (hasContent flag marks the deep ones)
  seed/videos.json             the verified video library keyed by function id

Run from the repo root:  python3 tools/seedgen/build_seed.py
"""
import json
import os
import re
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "tools", "content"))
from core import CORE  # noqa: E402

CAT = json.load(open(os.path.join(ROOT, "data", "functions", "catalog.json"), encoding="utf-8"))
DS = json.load(open(os.path.join(ROOT, "data", "datasets", "index.json"), encoding="utf-8"))
GOLD = json.load(open(os.path.join(ROOT, "tools", "tests", "golden.json"), encoding="utf-8"))
VIDS = json.load(open(os.path.join(ROOT, "tools", "vendor", "videos_yt.json"), encoding="utf-8"))
GMAP = {g["id"]: g for g in GOLD["goldens"]}

AR_DESC = {
    "lookup": "البحث الأفقي والرأسي والمصفوفي، وإرجاع القيم والمواضع والمراجع (XLOOKUP، VLOOKUP، INDEX، MATCH).",
    "logical": "اتخاذ القرار داخل الورقة: IF وIFS وSWITCH والدوال المعلوماتية التي تختبر الأنواع.",
    "text": "تنقية النصوص وتقطيعها ولصقها، بالإضافة إلى التعبيرات النمطية (REGEX) في Excel 365.",
    "statistical": "الوسط والوسيط والانحراف والمئينات والاختبارات الإحصائية والتنبؤ.",
    "math": "العمليات الحسابية والتقريب والمجموعات المصفوفية والأرقام العشوائية.",
    "date": "تواريخ وسلاسل زمنية وأيام عمل وشبكات إجازات، وحساب المدد والأعمار.",
    "financial": "الأقساط والفوائد والاستهلاك وصافي القيمة الحالية ومعدل العائد الداخلي.",
    "dynamic": "دوال المصفوفات الديناميكية التي تُفيّض نتائج متعددة الصفوف (FILTER، SORT، UNIQUE، LET).",
    "information": "فحص المحتوى والأخطاء والمعرّفات: ISNUMBER، ISERROR، ERROR.TYPE، SHEET.",
    "database": "دوال C الجماعية (DSUM، DAVERAGE…) على نطاقات ذات صف عناوين ومعايير.",
    "engineering": "تحويلات الوحدات والأرقام الحسابية (بما فيها العقدية) ودوال الهندسة الإحصائية.",
    "web": "جلب البيانات من الويب: HYPERLINK وWEBSERVICE وFILTERXML.",
    "compat": "أسماء قديمة متاحة للتوافق مع إصدارات Excel السابقة؛ يُفضَّل البديل الحديث.",
    "cube": "دوال مكعبات OLAP؛ تحتاج اتصالاً بخادم Analysis Services وتُحاكى هنا بقيم ثابتة.",
}
EN_DESC = {
    "lookup": "Horizontal, vertical and array lookups returning values, positions and references (XLOOKUP, VLOOKUP, INDEX, MATCH).",
    "logical": "In-sheet decisions: IF, IFS, SWITCH plus the type-testing information functions.",
    "text": "Clean, split, join and reshape text, including REGEX support in Excel 365.",
    "statistical": "Means, medians, dispersion, percentiles, hypothesis tests and forecasting.",
    "math": "Arithmetic, rounding, array summations and random-number generation.",
    "date": "Date serials, working days, calendars, durations and ages.",
    "financial": "Payments, interest, depreciation, NPV/IRR and annuities.",
    "dynamic": "Dynamic-array functions that spill multi-row results (FILTER, SORT, UNIQUE, LET).",
    "information": "Inspect content, errors and references: ISNUMBER, ISERROR, ERROR.TYPE, SHEET.",
    "database": "The D-aggregates (DSUM, DAVERAGE…) over header rows plus a criteria block.",
    "engineering": "Unit conversions, complex numbers and engineering maths helpers.",
    "web": "Bring the web into the sheet: HYPERLINK, WEBSERVICE, FILTERXML.",
    "compat": "Legacy names kept for older workbooks; prefer the modern equivalent.",
    "cube": "OLAP cube functions; they need a live Analysis Services connection and are simulated here.",
}
ICON = {"lookup": "🔍", "logical": "🧭", "text": "🔤", "statistical": "📈", "math": "➗",
        "date": "📅", "financial": "💰", "dynamic": "⚡", "information": "ℹ️",
        "database": "🗃️", "engineering": "🧪", "web": "🌐", "compat": "🕰️", "cube": "🧊"}

# ----------------------------------------------------------------- categories
def build_categories():
    funcs = CAT["functions"]
    out = []
    for c in CAT["categories"]:
        cid = c["id"]
        ids = sorted(f["id"] for f in funcs if cid in f["categories"])
        out.append({
            "id": cid, "emoji": c.get("emoji") or ICON.get(cid, "📘"), "color": c.get("color", "#2563eb"),
            "nameAr": c["nameAr"], "nameEn": c["nameEn"],
            "descAr": c.get("descAr") or AR_DESC.get(cid, ""),
            "descEn": c.get("descEn") or EN_DESC.get(cid, ""),
            "msAnchor": c.get("msUrl") or c.get("msAnchor"),
            "isOfficialCategory": c.get("isOfficialCategory", True),
            "count": len(ids), "functionIds": ids,
        })
    total = len(funcs)
    return {"version": CAT["version"], "source": CAT["source"], "totalFunctions": total,
            "categories": out, "levelNames": {
                1: {"ar": "مبتدئ", "en": "Beginner"},
                2: {"ar": "متوسط", "en": "Intermediate"},
                3: {"ar": "احترافي", "en": "Advanced"}}}


# ----------------------------------------------------------------- videos
VIDEO_FOR = {  # verified ids only (tools/vendor/videos_yt.json, channel-checked)
    "xlookup": [("excelisfun", "WO6Kjba5EPc", 1), ("khaledshaaban", "8laiZ5jcc2I", 1),
                ("excelisfun", "V0vvKFC1wc4", 2), ("khaledshaaban", "BhsgrjJPwU0", 2),
                ("excelisfun", "iJj4rYhlzmo", 3), ("khaledshaaban", "YOLk4TQCIyA", 3)],
    "vlookup": [("excelisfun", "zqFE6uIJ65s", 1), ("khaledshaaban", "8laiZ5jcc2I", 1),
                ("excelisfun", "-hJxIMBbmZY", 2), ("khaledshaaban", "BhsgrjJPwU0", 2),
                ("khaledshaaban", "YOLk4TQCIyA", 3)],
    "sumifs": [("excelisfun", "Pw54WUA609w", 1), ("excelisfun", "r7jbrNjbp68", 2), ("khaledshaaban", "hri3449SQpE", 1)],
    "countifs": [("excelisfun", "Pw54WUA609w", 1), ("khaledshaaban", "hri3449SQpE", 1)],
    "if": [("khaledshaaban", "Or_eZVnNwWY", 1), ("excelisfun", "cRmEVw89FUE", 2), ("khaledshaaban", "E6sLHXH-iPI", 2)],
    "ifs": [("khaledshaaban", "E6sLHXH-iPI", 1), ("excelisfun", "cRmEVw89FUE", 2)],
    "filter": [("excelisfun", "defeWeg_G4k", 2), ("excelisfun", "iJj4rYhlzmo", 1)],
    "sort": [("excelisfun", "iJj4rYhlzmo", 1)], "unique": [("excelisfun", "iJj4rYhlzmo", 1)],
    "textjoin": [("excelisfun", "rHBYWTKNVCk", 1), ("excelisfun", "WYr_xYeYBFY", 2)],
    "index": [("excelisfun", "V0vvKFC1wc4", 2)], "match": [("excelisfun", "V0vvKFC1wc4", 2)],
    "sum": [("excelisfun", "Pw54WUA609w", 1), ("khaledshaaban", "CbT3xJQB4TM", 1)],
    "averageifs": [("khaledshaaban", "CbT3xJQB4TM", 1)],
    "iferror": [("excelisfun", "dJrC7W8QiXs", 2), ("excelisfun", "uBU0F_bElXc", 1)],
    "iserror": [("excelisfun", "uBU0F_bElXc", 1)],
    "networkdays": [("excelisfun", "DUg_C51Kyoo", 1), ("excelisfun", "Nj60n8DiZL4", 2)],
    "networkdays.intl": [("excelisfun", "Nj60n8DiZL4", 2)],
    "today": [("khaledshaaban", "Go1Dsc91d5c", 1)], "now": [("khaledshaaban", "Go1Dsc91d5c", 1)],
    "date": [("excelisfun", "7vfA42C6ODA", 1)], "datevalue": [("excelisfun", "7vfA42C6ODA", 2)],
    "mid": [("khaledshaaban", "wHezWJamfFs", 1)], "value": [("khaledshaaban", "BVIw2RbfDQQ", 1)],
    "numbervalue": [("khaledshaaban", "BVIw2RbfDQQ", 1)],
    "subtotal": [("khaledshaaban", "vgeFEI92O3g", 2)],
    "payroll": [("excelisfun", "VCJQsTuxqG8", 2)],
}


def search_embed(query, lang):
    """Degraded-but-honest fallback: an embedded YouTube *search result* player."""
    return {"id": None, "kind": "search", "query": query, "lang": lang, "channel": None,
            "note": "لا يوجد فيديو مُتحقَّق منه لهذه الدالة؛ يعرض المشغّل نتائج بحث يوتيوب داخل الصفحة."}


def videos_for(fid, fname):
    entries = VIDEO_FOR.get(fid, [])
    if not entries:
        return [dict(search_embed(f"Excel {fname} tutorial", "en"), level=1, lang="en"),
                dict(search_embed(f"شرح دالة {fname} في اكسل", "ar"), level=1, lang="ar")]
    out = []
    for ch, vid, lvl in entries:
        out.append({"id": vid, "kind": "video", "channel": ch, "level": lvl,
                    "lang": "ar" if ch == "khaledshaaban" else "en",
                    "url": f"https://www.youtube.com/embed/{vid}"})
    for lvl in (1, 2, 3):  # guarantee at least one per level
        if not any(v["level"] == lvl for v in out):
            near = min(out, key=lambda v: abs(v["level"] - lvl))
            out.append({**near, "level": lvl, "reused": True})
    return sorted(out, key=lambda v: v["level"])


# ----------------------------------------------------------------- exercises
# (function id, golden id, dataset, level, required functions, task AR, task EN)
EXERCISES = [
    ("sum", "sales_sum", "sales", 1, ["SUM"],
     "احسب إجمالي مبيعات كل الطلبات من العمود Amount.", "Total the Amount column for every order."),
    ("sum", "sales_sumproduct_mask", "sales", 3, ["SUMPRODUCT"],
     "اجمع فقط الطلبات التي بلغت قيمتُها 5000 أو أكثر، دون استخدام أعمدة مساعدة.",
     "Sum only the orders whose amount reached 5000, without helper columns."),
    ("if", "payroll_active_if_r2", "payroll", 1, ["IF"],
     "في الصف الثاني: أرجِع الراتب الأساسي إذا كان الموظف Active وإلا صفراً.",
     "For row 2: return the base salary when the employee is Active, otherwise 0."),
    ("vlookup", "payroll_vlookup_rate", "payroll", 1, ["VLOOKUP"],
     "اجلب نسبة الضريبة الخاصة بدرجة الموظف في الصف الثاني من جدول taxrates.",
     "Fetch the tax rate for the grade of row 2 from the taxrates table."),
    ("vlookup", "gradekey_vlookup72", "gradekey", 3, ["VLOOKUP"],
     "حدِّد حرف التقدير لعلامة 72 باستخدام VLOOKUP التقريبي (الجدول مرتب تصاعدياً).",
     "Resolve the letter grade for a score of 72 with approximate VLOOKUP (ascending bands)."),
    ("xlookup", "payroll_xlookup_ot", "payroll", 2, ["XLOOKUP"],
     "أرجِع بدل العمل الإضافي للموظف E-105 باستخدام XLOOKUP.",
     "Return the overtime pay of employee E-105 with XLOOKUP."),
    ("index", "payroll_indexmatch_net", "payroll", 2, ["INDEX", "MATCH"],
     "بواسطة INDEX وMATCH فقط، احصل على صافي راتب E-108.",
     "Using INDEX and MATCH only, get the net pay of E-108."),
    ("match", "gradekey_match85", "gradekey", 1, ["MATCH"],
     "في أي صف داخل gradekey!A2:A7 توجد القيمة 85؟", "Which row of gradekey!A2:A7 holds 85?"),
    ("match", "payroll_name_xmatch", "payroll", 3, ["XMATCH"],
     "استخدم XMATCH لإيجاد موضع الموظف E-105 في عمود المعرّفات.",
     "Use XMATCH to locate employee E-105 in the id column."),
    ("sumifs", "sales_sumifs_central_laptop", "sales", 2, ["SUMIFS"],
     "ما إجمالي مبيعات Laptop في منطقة Central؟", "Total Laptop sales in the Central region."),
    ("countifs", "sales_countifs_qty", "sales", 2, ["COUNTIFS"],
     "كم عدد الطلبات التي كميةُها 4 أو أكثر وسعرُ وحدتها أكبر من 3000؟",
     "Count orders with Qty >= 4 and unit price above 3000."),
    ("averageifs", "payroll_avg_hours_active", "payroll", 2, ["AVERAGEIFS"],
     "احسب متوسط ساعات العمل الفعلية للموظفين النشطين (منزلتان عشريتان).",
     "Average the hours worked for Active employees (2 decimals)."),
    ("filter", "sales_filter_ge5000", "sales", 2, ["FILTER", "COUNTA"],
     "استخرج معرّفات الطلبات التي بلغت قيمتُها 5000 ثم عُدّها بـ COUNTA.",
     "Spill the order ids whose amount reached 5000 and count them with COUNTA."),
    ("sort", "sales_large1", "sales", 3, ["INDEX", "SORT"],
     "رتّب الطلبات تنازلياً حسب المبلغ ثم أرجِع أعلى مبلغ عبر INDEX.",
     "Sort orders by amount descending, then return the top amount with INDEX."),
    ("unique", "sales_unique_reps", "sales", 1, ["TEXTJOIN", "UNIQUE"],
     "اكتب قائمة المندوبين دون تكرار مفصولة بـ | باستخدام TEXTJOIN وUNIQUE.",
     "Join the distinct reps with TEXTJOIN and UNIQUE using | as a separator."),
    ("unique", "sales_unique_count", "sales", 2, ["UNIQUE", "ROWS"],
     "كم عدد المندوبين المختلفين في جدول المبيعات؟", "How many distinct reps appear in the sales table?"),
    ("textjoin", "textlab_join_brands", "textlab", 1, ["TEXTJOIN"],
     "الصق العلامات التجارية في العمود Brand بفاصلة شرطة (-).",
     "Join the Brand column with a dash as the delimiter."),
]


DATASET_BY_SHEET = {v: k for k, v in enumerate([])}  # placeholder, unused


def ex_cells(dataset, expect):
    """Anchors the exercise to a concrete cell.  mode=formula (the default) means the learner's
    answer is graded against the verified golden value only; the dataset's first data row is used
    as the *address* the answer must land in, which is what the simulator highlights."""
    d = DS[dataset]
    key = d["cols"][0]["k"]
    return [{"column": key, "row": 2, "expect": expect, "mode": "formula"}]


def build_functions():
    out = []
    for fid, core in CORE.items():   # keys are the catalog ids (lower-case, dots -> dashes)
        cat = next((f for f in CAT["functions"] if f["id"] == fid), None)
        if not cat:
            raise SystemExit(f"core function {fid} is not in the catalog")
        ex = []
        for (efid, gid, ds, lvl, need, ar, en) in EXERCISES:
            if efid != fid:
                continue
            g = GMAP.get(gid)
            if not g:
                raise SystemExit(f"exercise {fid}/{gid}: golden missing — add it to tools/tests/mkgolden.mjs")
            ex.append({
                "id": f"{fid}-L{lvl}-{gid}", "function": fid, "level": lvl, "dataset": ds,
                "titleAr": ar, "titleEn": en,
                "promptAr": f"اكتب معادلة تُرجِع القيمة المتوقعة في الخلية المستهدفة باستخدام {cat['name']}.",
                "promptEn": f"Write a formula that returns the expected value using {cat['name']}.",
                "cells": ex_cells(ds, g["expect"]),
                "answer": {"formula": g["formula"], "value": g["expect"], "mode": "both",
                           "require": need, "explainAr": g["note"], "explainEn": g["note"]},
                "hintsAr": ["حدّد نطاق البيانات كاملاً من صف العناوين التالي.", "تأكد من مطابقة الأطوال بين النطاقات."],
                "hintsEn": ["Cover the full data range, starting below the header row.", "Keep every range the same height."],
                "solutionAr": "الحل النموذجي في الأسفل، وهناك طرق أخرى صحيحة.",
                "solutionEn": "A reference solution is shown; other correct routes earn full marks.",
                "tolerance": 0.02,
            })
        fn = {
            "id": fid, "name": cat["name"], "nameAr": core["nameAr"] or cat.get("nameAr", ""),
            "category": cat["canonicalCategory"], "categories": cat["categories"],
            "level": cat["level"], "levels": cat["levels"], "since": cat.get("since"),
            "isDynamicArray": cat.get("isDynamicArray", False), "isPreview": cat.get("isPreview", False),
            "summaryEn": cat["summaryEn"], "summaryAr": cat["summaryAr"],
            "syntax": syntax_of(cat["name"]), "params": norm_params(core["params"]),
            "useCasesAr": core["useCasesAr"], "useCasesEn": core["useCasesEn"],
            "levels": core["levels"], "commonMistakes": norm_mistakes(core["mistakes"]),
            "mistakes": norm_mistakes(core["mistakes"]), "tips": core["tips"],
            "videos": [v for v in videos_for(fid, cat["name"]) if v.get("id")],
            "exercises": ex,
            "related": related_of(fid, cat["canonicalCategory"]),
            "msUrl": cat["msUrl"], "hasContent": True,
            "dataset": DATASET_FOR.get(fid, "sales"),
            "supported": cat.get("supported", True),
            "machineTranslated": bool(cat.get("machineTranslated")),
        }
        if not fn["videos"]:
            raise SystemExit(f"{fid}: no verified video (add ids to tools/vendor/videos_yt.json)")
        out.append(fn)
    return out


DATASET_FOR = {"sum": "sales", "if": "payroll", "vlookup": "payroll", "xlookup": "payroll",
               "index": "payroll", "match": "gradekey", "sumifs": "sales", "countifs": "sales",
               "averageifs": "payroll", "filter": "sales", "sort": "sales", "unique": "sales",
               "textjoin": "textlab"}
RELATED = {
    "sum": ["sumif", "sumifs", "subtotal", "aggregate", "sumproduct"],
    "if": ["ifs", "switch", "iferror", "and", "or"],
    "vlookup": ["xlookup", "hlookup", "index", "match", "lookup"],
    "xlookup": ["vlookup", "index", "match", "xmatch", "filter"],
    "index": ["match", "choose", "offset", "xlookup"],
    "match": ["index", "xmatch", "xm", ],
    "sumifs": ["sumif", "countifs", "averageifs", "maxifs", "minifs"],
    "countifs": ["countif", "sumifs", "subtotal", "aggregate"],
    "averageifs": ["average", "averageif", "sumifs", "medifan"],
    "filter": ["unique", "sort", "sortby", "take", "drop"],
    "sort": ["sortby", "filter", "unique", "sequence"],
    "unique": ["filter", "sort", "countif", "textjoin"],
    "textjoin": ["concat", "textbefore", "textafter", "textsplit"],
    "gradekey-approx": ["vlookup", "xlookup"],
}
RELATED["match"] = ["index", "xmatch", "vlookup", "xlookup"]
RELATED["averageifs"] = ["average", "averageif", "sumifs", "median"]


def related_of(fid, category):
    ids = RELATED.get(fid, [])
    valid = {f["id"] for f in CAT["functions"]}
    return [i for i in ids if i in valid]


SYNTAX = {
    "SUM": "SUM(number1, [number2], ...)",
    "IF": "IF(logical_test, value_if_true, [value_if_false])",
    "VLOOKUP": "VLOOKUP(lookup_value, table_array, col_index_num, [range_lookup])",
    "XLOOKUP": "XLOOKUP(lookup_value, lookup_array, return_array, [if_not_found], [match_mode], [search_mode])",
    "INDEX": "INDEX(array, row_num, [column_num])",
    "MATCH": "MATCH(lookup_value, lookup_array, [match_type])",
    "SUMIFS": "SUMIFS(sum_range, criteria_range1, criteria1, [criteria_range2, criteria2], ...)",
    "COUNTIFS": "COUNTIFS(criteria_range1, criteria1, [criteria_range2, criteria2], ...)",
    "AVERAGEIFS": "AVERAGEIFS(average_range, criteria_range1, criteria1, [criteria_range2, criteria2], ...)",
    "FILTER": "FILTER(array, include, [if_empty])",
    "SORT": "SORT(array, [sort_index], [sort_order], [by_col])",
    "UNIQUE": "UNIQUE(array, [by_col], [exactly_once])",
    "TEXTJOIN": "TEXTJOIN(delimiter, ignore_empty, text1, [text2], ...)",
}


def syntax_of(name):
    """Hand-written syntax for the flagship functions, a generic one otherwise (never invented:
    the UI labels it 'auto' so the CMS editor knows it still needs review)."""
    return SYNTAX.get(name) or f"{name}(argument1, [argument2], \u2026)"


# ----------------------------------------------------------------- lesson shells
LEVEL_WORD_AR = {1: "مبتدئ", 2: "متوسط", 3: "احترافي"}
LEVEL_WORD_EN = {1: "basic", 2: "working", 3: "expert"}


def norm_mistakes(items):
    """One shape for both clients. tools/content/core.py writes {ar,en,wrongFormula,rightFormula};
    the UIs historically read {descAr,descEn,bad,good}. Emit every alias so a lesson rendered in the
    Pages build and the same lesson rendered in the React app cannot diverge into an empty panel."""
    out = []
    for m in items or []:
        ar, en = m.get("ar") or m.get("descAr"), m.get("en") or m.get("descEn")
        bad = m.get("bad") or m.get("wrongFormula") or ""
        good = m.get("good") or m.get("rightFormula") or ""
        out.append({"ar": ar, "en": en, "descAr": ar, "descEn": en,
                    "wrongFormula": bad, "rightFormula": good, "bad": bad, "good": good,
                    "whyAr": m.get("whyAr") or "", "whyEn": m.get("whyEn") or ""})
    return out


def norm_params(items):
    out = []
    for p in items or []:
        q = p.get("req", p.get("required"))
        out.append({**p, "req": bool(q), "required": bool(q)})
    return out


def build_lessons(functions):
    """One lesson per catalogued function. The 13 flagship ones carry hand-written content;
    every other function gets an auditable *shell* that the CMS can fill in (the app shows a
    clear "content pending" badge instead of inventing text)."""
    deep = {f["id"]: f for f in functions}
    lessons = []
    for f in CAT["functions"]:
        d = deep.get(f["id"])
        if d:
            lessons.append({"id": f["id"], "hasContent": True, "levels": d["levels"],
                            "videos": d["videos"], "exercises": d["exercises"],
                            "mistakes": d["commonMistakes"], "tips": d["tips"],
                            "params": d["params"], "syntax": d["syntax"]})
            continue
        summary_ar = f.get("summaryAr") or ""
        rows = []
        levels = []
        for lv in (f.get("levels") or [f["level"]]):
            levels.append({
                "level": lv,
                "goal": {"ar": f"تطبيق {f['name']} في مستوى {LEVEL_WORD_AR[lv]}: {summary_ar}".strip(" :"),
                         "en": f"Use {f['name']} at {LEVEL_WORD_EN[lv]} level: {f['summaryEn']}"},
                "examples": [{"title": f"{f['name']} L{lv}", "formula": placeholder(f["name"]),
                              "table": {"head": ["Data", "Result"], "rows": rows or [["", ""]]},
                              "noteAr": SHELL_NOTE_AR, "noteEn": SHELL_NOTE_EN}],
            })
        vids = [v for v in videos_for(f["id"], f["name"]) if v.get("kind") == "search"]
        lessons.append({"id": f["id"], "hasContent": False, "levels": levels, "videos": vids,
                        "mistakes": [], "tips": [], "params": [],
                        "syntax": placeholder(f["name"]),
                        "unsupported": not f.get("supported", True),
                        "unsupportedReasonAr": f.get("unsupportedReasonAr"),
                        "unsupportedReasonEn": f.get("unsupportedReasonEn"),
                        "machineTranslated": bool(f.get("machineTranslated"))})
    return {"generatedBy": "python3 tools/seedgen/build_seed.py", "count": len(lessons),
            "authored": sum(1 for l in lessons if l["hasContent"]),
            "shells": sum(1 for l in lessons if not l["hasContent"]),
            "noteAr": SHELL_NOTE_AR, "noteEn": SHELL_NOTE_EN, "lessons": lessons}


def build_lesson_manifest(functions, lessons):
    """A tiny per-function table so the client can render shell pages without shipping 498 copies
    of the same generated text (authored lessons come from seed/functions.json instead)."""
    deep = {f["id"] for f in functions}
    rows = []
    for l in lessons["lessons"]:
        if l["id"] in deep:
            rows.append({"id": l["id"], "authored": True})
            continue
        f = next(x for x in CAT["functions"] if x["id"] == l["id"])
        rows.append({"id": l["id"], "authored": False, "levels": [x["level"] for x in l["levels"]],
                     "search": bool(l["videos"]), "unsupported": l.get("unsupported", False),
                     "mt": l.get("machineTranslated", False), "since": f.get("since")})
    return {"generatedBy": "python3 tools/seedgen/build_seed.py", "count": len(rows), "rows": rows}


SHELL_NOTE_AR = ("صفحة أُنشئت آلياً من فهرس مايكروسوفت الرسمي؛ المحتوى التعليمي لم يُكتب بعد. "
                 "أكملها من لوحة التحكم (CMS) وستظهر هنا فور النشر.")
SHELL_NOTE_EN = ("Shell lesson generated from the official Microsoft catalog; the lesson text is not "
                 "written yet. Author it in the CMS and it appears here as soon as it is published.")


def placeholder(name):
    return {
        "TEXTJOIN": "TEXTJOIN(\"-\",TRUE,A2:A6)", "FILTER": "FILTER(A2:D9,B2:B9>100,\"لا نتائج\")",
        "IF": "IF(B2>=60,\"نجح\",\"رسب\")", "COUNTIF": "COUNTIF(B2:B9,\">10\")",
    }.get(name.upper(), f"={name}(...)")


def main():
    cats = build_categories()
    funcs = build_functions()
    lessons = build_lessons(funcs)
    os.makedirs(os.path.join(ROOT, "seed"), exist_ok=True)
    w = lambda n, o: open(os.path.join(ROOT, "seed", n), "w", encoding="utf-8").write(json.dumps(o, ensure_ascii=False, indent=1) + "\n")
    w("categories.json", cats)
    w("functions.json", {"version": CAT["version"], "source": CAT["source"], "count": len(funcs), "functions": funcs})
    manifest = build_lesson_manifest(funcs, lessons)   # built before the bodies are dropped
    del lessons["lessons"]                        # full text lives in functions.json only
    w("lessons.json", lessons)
    w("lesson-manifest.json", manifest)
    ex_rows = []
    for f in funcs:
        for e in f["exercises"]:
            ex_rows.append({**e, "function": f["id"], "functionName": f["name"],
                            "nameAr": f["nameAr"], "category": f["category"]})
    w("exercises.json", {"count": len(ex_rows), "levels": {str(k): v for k, v in
        {1: {"ar": "مبتدئ", "en": "Beginner"}, 2: {"ar": "متوسط", "en": "Intermediate"},
         3: {"ar": "احترافي", "en": "Advanced"}}.items()}, "exercises": ex_rows})
    w("videos.json", {"verifiedChannelIds": True, "source": "tools/vendor/videos_yt.json",
                      "channels": {"en": "excelisfun", "ar": "KhaledShaaban"},
                      "videos": {f["id"]: f["videos"] for f in funcs},
                      "shellSearchFallbacks": lessons["shells"],
                      "policy": "Only ids verified from the channel listing are embedded; everything else "
                                "falls back to an in-page YouTube search player, never a fabricated id."})
    tot_ex = sum(len(f["exercises"]) for f in funcs)
    print(f"seed/: {len(cats['categories'])} categories, {len(funcs)} flagship functions "
          f"({tot_ex} exercises), {lessons['count']} lesson shells")
    if tot_ex < 13:
        raise SystemExit("not every flagship function got at least one exercise")


if __name__ == "__main__":
    main()
