# -*- coding: utf-8 -*-
"""arlex — the controlled Arabic lexicon behind the auto-drafted function summaries.

Why this exists
---------------
`data/functions/catalog.json` carries 498 Microsoft rows. Thirteen flagship functions (plus the
newest / most-used ones) have hand-written Arabic in `tools/content/core.py` or in
`build_catalog.AR_SUMMARY`; the remaining ~480 get a *drafted* Arabic summary so the Arabic page is
never empty. The first drafting pass did naive substring replacement and produced hybrid garbage
("discounted" → "disعددed", "periodic" → "الفترةic") — visible on the site in Arabic.

The rule this module enforces is deliberately strict:

    translate word-by-word against a bounded dictionary, and if a single Latin word is left over
    that is not a proper noun, KEEP Microsoft's English sentence instead.

Broken Arabic is a defect; a clean English description under `machineTranslated: true` is honest
work-in-progress that the CMS review queue shows to editors. `MISSING` accumulates the terms the
lexicon could not translate, so `build_catalog.py` can print a real TODO list for translators.
"""
import re

# --------------------------------------------------------------------------- phrases (longest first)
AR_PHRASE = {
    "the number of": "عدد", "number of": "عدد", "list of": "قائمة من", "set of": "مجموعة من",
    "standard deviation": "الانحراف المعياري", "present value": "القيمة الحالية",
    "future value": "القيمة المستقبلية", "absolute value": "القيمة المطلقة",
    "internal rate of return": "معدل العائد الداخلي", "net present value": "صافي القيمة الحالية",
    "arithmetic mean": "الوسط الحسابي", "cumulative distribution": "التوزيع التراكمي",
    "probability distribution": "التوزيع الاحتمالي", "confidence interval": "فترة الثقة",
    "key performance indicator": "مؤشر أداء رئيسي", "real-time data": "بيانات آنية",
    "full-width": "العرض الكامل", "half-width": "نصف العرض", "double-byte": "بايتين",
    "single-byte": "بايت واحد", "square root": "الجذر التربيعي", "sum of squares": "مجموع المربعات",
    "sum of the squares": "مجموع مربعات", "linear regression": "الانحدار الخطي",
    "correlation coefficient": "معامل الارتباط", "data set": "مجموعة البيانات",
    "data sets": "مجموعات البيانات", "text string": "السلسلة النصية", "text strings": "السلاسل النصية",
    "character string": "السلسلة المحرفية", "at maturity": "عند الاستحقاق", "per period": "عن كل فترة",
    "face value": "القيمة الاسمية", "fixed-declining balance": "الرصيد الثابت التناقصي",
    "double-declining balance": "الرصيد المضاعف التناقصي", "sum-of-years": "مجاميع سنوات",
    "test for independence": "اختبار الاستقلالية", "serial number": "الرقم التسلسلي",
    "web service": "خدمة الويب", "operating environment": "بيئة التشغيل",
    "student's t-distribution": "توزيع طالب (t)", "student's t test": "اختبار طالب (t)",
    "student's t-test": "اختبار طالب (t)", "t distribution": "توزيع t",
    "normal distribution": "التوزيع الطبيعي", "lognormal distribution": "التوزيع اللوغاريتمي الطبيعي",
    "beta distribution": "توزيع بيتا", "gamma distribution": "توزيع غاما",
    "f distribution": "توزيع F", "chi-square": "كاي-تربيع", "p-value": "القيمة الاحتمالية",
    "one-tailed": "مفرد الذيل", "two-tailed": "مزدوج الذيل", "degrees of freedom": "درجات الحرية",
    "not case-sensitive": "غير حسّاس لحالة الأحرف", "case-sensitive": "حسّاس لحالة الأحرف",
    "case sensitive": "حسّاس لحالة الأحرف", "nonprintable characters": "المحارف غير القابلة للطباعة",
    "printable characters": "المحارف القابلة للطباعة", "network server": "خادم الشبكة",
    "first column": "العمود الأول", "last column": "العمود الأخير", "first row": "الصف الأول",
    "one or more": "واحداً أو أكثر من", "two or more": "اثنين أو أكثر من", "three or more": "ثلاثة أو أكثر من",
    "specified number": "العدد المُحدَّد", "given number": "العدد المُعطى", "given base": "الأساس المُعطى",
    "in the range": "في النطاق", "of numbers": "من الأرقام", "of values": "من القيم",
    "text value": "القيمة النصية", "numeric value": "القيمة الرقمية", "logical value": "القيمة المنطقية",
    "error value": "قيمة الخطأ", "the result": "النتيجة", "the value": "القيمة", "the numbers": "الأرقام",
    "the first": "الأول", "the last": "الأخير", "if there is no match": "وإن لم توجد مطابقة",
    "based on": "اعتماداً على", "by using": "باستخدام", "in a list": "في قائمة",
    "from a list": "من قائمة", "returns an array": "يعيد مصفوفة", "returns a": "يعيد",
    "number format": "تنسيق الأرقام", "date format": "تنسيق التاريخ", "as text": "على شكل نص",
    "to text": "إلى نص", "to a number": "إلى رقم", "from text": "من النص",
    "in a range": "في نطاق", "across the row": "عبر الصف", "down the column": "أسفل العمود",
    "one of": "أحد", "any of": "أيّ", "none of": "لا شيء من", "each of": "كل من",
    "the following": "التالي", "a specified": "مُحدَّد", "the specified": "المُحدَّد",
    "at least": "على الأقل", "at most": "في أقصى", "no more than": "لا يزيد على",
    "with the": "مع الـ", "for the": "لـ", "of the": "", "of a": "", "of an": "",
    "in a": "في", "on a": "في", "to a": "إلى", "from a": "من", "for a": "لـ",
    "and/or": "و/أو", "such as": "مثل", "as well as": "فضلاً عن", "so that": "بحيث",
    "the following values": "القيم التالية", "a number": "رقم", "the number": "الرقم",
    "the name": "الاسم", "the text": "النص", "the data": "البيانات", "the cell": "الخلية",
    "the cells": "الخلايا", "the array": "المصفوفة", "the range": "النطاق", "the formula": "الصيغة",
    "the current": "الحالي", "the given": "المُعطى", "the new": "الجديد", "the old": "القديم",
}

# --------------------------------------------------------------------------- single words
AR_WORD = {
    # verbs that open Microsoft's summaries
    "returns": "يرجع", "return": "إرجاع", "returns the": "يرجع", "calculates": "يحسب",
    "compute": "يحسب", "computes": "يحسب", "provides": "يوفّر", "displays": "يعرض", "shows": "يعرض",
    "creates": "ينشئ", "converts": "يحوّل", "formats": "ينسّق", "finds": "يحدّد موقع", "locate": "يحدّد موقع",
    "locates": "يحدّد موقع", "counts": "يعدّ", "adds": "يضيف", "multiplies": "يضرب", "divide": "يقسّم",
    "divides": "يقسّم", "subtract": "يطرح", "subtracts": "يطرح", "averages": "يحسب متوسط",
    "estimates": "يقدّر", "test": "الاختبار", "tests": "يختبر", "check": "يفحص", "checks": "يفحص",
    "verify": "يتحقق من", "validates": "يتحقق من", "validate": "يتحقق من", "removes": "يزيل",
    "delete": "يحذف", "deletes": "يحذف", "extracts": "يستخرج", "replaces": "يستبدل", "inserts": "يدرج",
    "splits": "يقسّم", "join": "يوحّد", "joins": "يوحّد", "combines": "يوحّد", "sorts": "يرتّب",
    "filters": "يصفّي", "searches": "يبحث في", "looks": "يبحث", "compare": "يقارن", "compares": "يقارن",
    "assigns": "يُسند", "generates": "ينشئ", "retrieve": "يسترجع", "retrieves": "يسترجع", "defines": "يعرّف",
    "identify": "يتعرّف على", "identifies": "يتعرّف على", "determine": "يحدّد", "determines": "يحدّد",
    "specifies": "يحدّد", "exclude": "يستبعد", "excludes": "يستبعد", "include": "يتضمّن", "includes": "يتضمّن",
    "capitalize": "يحوّل إلى أحرف كبيرة", "capitalizes": "يحوّل إلى أحرف كبيرة", "translate": "يترجم",
    "translates": "يترجم", "truncates": "يبتر", "round": "يقرّب", "rounds": "يقرّب", "repeat": "يكرّر",
    "repeats": "يكرّر", "scan": "يمسح", "scans": "يمسح", "reduce": "يختزل", "reduces": "يختزل",
    "expand": "يوسّع", "expands": "يوسّع", "append": "يلحق", "appends": "يلحق", "wrap": "يلفّ",
    "wraps": "يلفّ", "change": "يغيّر", "changes": "يغيّر", "make": "يجعل", "makes": "يجعل", "give": "يعطي",
    "gives": "يعطي", "send": "يرسل", "sends": "يرسل", "store": "يخزّن", "stores": "يخزّن", "mirror": "يعكس",
    "reflect": "يعكس", "inverts": "يعكس", "negates": "يعكس الإشارة", "substitute": "يستبدل",
    "substitutes": "يستبدل", "monitor": "يراقب", "group": "يجمّع", "groups": "يجمّع", "aggregate": "يجمّع",
    "helps": "يساعد على", "allow": "يسمح بـ", "allows": "يسمح بـ", "enable": "يمكّن", "enables": "يمكّن",
    "prevent": "يمنع", "prevents": "يمنع", "evaluate": "يقيّم", "evaluates": "يقيّم", "parse": "يحلّل",
    "renders": "يعرض", "close": "يغلق", "closes": "يغلق", "open": "يفتح", "opens": "يفتح", "sums": "يجمع",
    "sum": "المجموع", "count": "العدد", "counts": "يعدّ", "average": "المتوسط", "mean": "الوسط",
    "median": "الوسيط", "mode": "المنوال", "maximum": "القصوى", "minimum": "الدُنيا", "largest": "الأكبر",
    "smallest": "الأصغر", "highest": "الأعلى", "lowest": "الأدنى", "total": "الإجمالي",
    "ignores": "يتجاهل", "ignore": "تجاهُل", "omit": "إهمال", "fills": "يعبّئ", "fill": "تعبئة",
    "pads": "يحشو", "pad": "حشو", "trims": "يزيل", "clean": "تنظيف", "uses": "يستخدم", "use": "استخدام",
    "used": "المستخدَم", "using": "باستخدام", "needs": "يحتاج", "need": "يحتاج", "supports": "يدعم",
    "support": "يدعم", "moves": "ينتقل", "occurs": "يحدث", "occur": "يحدث", "matching": "المطابق",
    "matches": "يطابق", "match": "المطابقة", "mismatch": "عدم تطابق", "duplicate": "مكرر",
    "duplicates": "التكرارات", "unique": "فريد", "distinct": "المغايرة", "repeated": "المكرّرة",
    "sort": "الترتيب", "sorted": "المرتّبة", "unsorted": "غير المرتّبة", "ordered": "المرتّبة",
    "filter": "التصفية", "reverse": "العكس", "trim": "إزالة المسافات",

    # nouns of the domain
    "number": "الرقم", "numbers": "أرقام", "numeric": "رقمي", "numerals": "أرقام", "num": "رقم",
    "value": "القيمة", "values": "القيم", "digit": "خانة", "digits": "أرقام", "places": "الخانات",
    "text": "النص", "strings": "السلاسل", "string": "السلسلة", "character": "محرف", "characters": "محارف",
    "letter": "حرف", "letters": "أحرف", "word": "كلمة", "words": "كلمات", "sentence": "جملة",
    "spaces": "المسافات", "space": "مسافة", "cell": "خلية", "cells": "خلايا", "range": "النطاق",
    "ranges": "نطاقات", "array": "مصفوفة", "arrays": "مصفوفات", "table": "جدول", "tables": "جداول",
    "list": "قائمة", "lists": "قوائم", "row": "صف", "rows": "صفوف", "column": "عمود", "columns": "أعمدة",
    "sheet": "ورقة", "sheets": "أوراق", "worksheet": "ورقة العمل", "worksheets": "أوراق العمل",
    "workbook": "المصنف", "workbooks": "المصنفات", "document": "المستند", "documents": "المستندات",
    "file": "الملف", "files": "الملفات", "folder": "المجلد", "page": "الصفحة", "pages": "الصفحات",
    "report": "التقرير", "note": "ملاحظة", "notes": "ملاحظات", "comment": "تعليق", "comments": "تعليقات",
    "date": "التاريخ", "dates": "التواريخ", "time": "الوقت", "times": "المرات", "day": "يوم", "days": "أيام",
    "week": "أسبوع", "weeks": "أسابيع", "month": "شهر", "months": "أشهر", "year": "سنة", "years": "سنوات",
    "weekday": "يوم من الأسبوع", "workday": "يوم عمل", "workdays": "أيام العمل", "weekend": "نهاية الأسبوع",
    "weekends": "نهايات الأسبوع", "holiday": "عطلة", "holidays": "عطلات", "calendar": "تقويم",
    "hour": "ساعة", "hours": "ساعات", "minutes": "دقائق", "seconds": "ثوانٍ", "timestamp": "طابع زمني",
    "interval": "فترة زمنية", "duration": "المدة", "period": "الفترة", "periods": "الفترات",
    "age": "العمر", "length": "الطول", "width": "العرض", "height": "الارتفاع", "size": "الحجم",
    "amount": "المبلغ", "money": "المال", "currency": "العملة", "currencies": "العملات",
    "field": "حقل", "fields": "الحقول", "record": "سجل", "records": "سجلات", "entry": "إدخال",
    "entries": "إدخالات", "database": "قاعدة البيانات", "databases": "قواعد البيانات",
    "cube": "التكعيبي", "cubes": "التكعيبات", "measure": "مقياس", "measures": "مقاييس", "member": "عضو",
    "members": "أعضاء", "tuple": "صف مرتّب", "tuples": "صفوف مرتّبة", "set": "مجموعة", "sets": "مجموعات",
    "item": "عنصر", "elements": "عناصر", "element": "عنصر", "component": "مكوّن", "components": "المكوّنات",
    "portion": "جزء", "part": "جزء", "parts": "أجزاء", "middle": "المنتصف", "interior": "الداخل",
    "exterior": "الخارج", "edges": "الحواف", "start": "البداية", "end": "النهاية", "beginning": "البداية",
    "top": "الأعلى", "bottom": "الأسفل", "left": "اليسار", "right": "اليمين", "rightmost": "الأقصى يميناً",
    "leftmost": "الأقصى يساراً", "position": "موقع", "positions": "مواقع", "location": "موقع",
    "locations": "المواقع", "address": "العنوان", "index": "فهرس", "reference": "مرجع",
    "references": "المراجع", "name": "الاسم", "names": "الأسماء", "title": "العنوان", "label": "التسمية",
    "type": "النوع", "types": "الأنواع", "kind": "النوع", "kinds": "الأنواع", "format": "التنسيق",
    "formats": "التنسيقات", "style": "النمط", "styles": "الأنماط", "color": "اللون", "colors": "الألوان",
    "border": "الحد", "font": "الخط", "content": "المحتوى", "contents": "المحتوى", "data": "البيانات",
    "dataset": "مجموعة البيانات", "information": "المعلومات", "status": "الحالة", "version": "الإصدار",
    "property": "خاصية", "properties": "الخصائص", "attribute": "سمة", "attributes": "السمات",
    "flag": "علَم", "mode": "النمط", "method": "الطريقة", "methods": "الطرق", "option": "خيار",
    "options": "الخيارات", "choice": "اختيار", "choices": "الاختيارات", "parameter": "مُعامل",
    "parameters": "المُعامِلات", "argument": "وسيط", "arguments": "الوسطاء", "coefficient": "مُعامِل",
    "coefficients": "المُعامِلات", "constant": "الثابت", "variable": "متغيّر", "variables": "المتغيّرات",
    "known": "المعلومة", "unknown": "المجهولة", "formula": "صيغة", "formulas": "الصيغ",
    "function": "الدالة", "functions": "الدوال", "expression": "تعبير", "expressions": "تعبيرات",
    "operator": "عامل", "operators": "العوامل", "condition": "شرط", "conditions": "شروط",
    "criteria": "المعايير", "criterion": "معيار", "threshold": "الحدّ", "limit": "الحدّ", "limits": "الحدود",
    "bounds": "الحدود", "range of": "نطاق", "pattern": "النمط", "patterns": "الأنماط", "query": "استعلام",
    "model": "النموذج", "models": "النماذج", "program": "البرنامج", "programs": "البرامج",
    "code": "الشيفرة", "library": "المكتبة", "libraries": "المكتبات", "resource": "المورد",
    "resources": "الموارد", "server": "الخادم", "servers": "الخوادم", "client": "العميل",
    "service": "الخدمة", "services": "الخدمات", "link": "الرابط", "links": "الروابط",
    "hyperlink": "رابط تشعبي", "shortcut": "اختصار", "jump": "انتقال", "web": "الويب", "site": "الموقع",
    "internet": "الإنترنت", "intranet": "الشبكة الداخلية", "network": "الشبكة", "online": "عبر الإنترنت",
    "offline": "دون اتصال", "connection": "الاتصال", "external": "خارجي", "internal": "داخلي",
    "live": "المباشر", "dynamic": "الديناميكي", "static": "الثابت", "environment": "البيئة",
    "pivot": "محوري", "pivot table": "جدول محوري", "report of": "تقرير عن", "image": "صورة",
    "images": "الصور", "picture": "الصورة", "video": "فيديو", "media": "وسائط", "path": "مسار",
    "url": "المسار", "language": "اللغة", "languages": "اللغات", "translation": "الترجمة",
    "delimiter": "الفاصل", "delimiters": "الفواصل", "separator": "الفاصل", "line": "الخط",
    "lines": "الخطوط", "curve": "منحنى", "curves": "منحنيات", "vector": "متجه", "matrix": "مصفوفة",
    "matrices": "مصفوفات", "product": "الجداء", "products": "الجداءات", "quotient": "خارج القسمة",
    "remainder": "باقي القسمة", "power": "القوة", "powers": "القوى", "exponent": "الأس",
    "logarithm": "اللوغاريتم", "root": "الجذر", "roots": "الجذور", "square": "مربّع", "squared": "المربّع",
    "cubed": "المكعّب", "factorial": "المضروب", "sum of": "مجموع", "difference": "الفرق",
    "differences": "الفروق", "deviation": "الانحراف", "deviations": "الانحرافات", "variance": "التباين",
    "probability": "الاحتمال", "distribution": "التوزيع", "distributions": "التوزيعات", "density": "الكثافة",
    "mass": "الكتلة", "sample": "العيّنة", "samples": "العيّنات", "population": "المجتمع",
    "frequency": "التكرار", "residuals": "البواقي", "slope": "الميل", "intercept": "التقاطع",
    "trend": "الاتجاه", "growth": "النمو", "forecast": "التوقّع", "regression": "الانحدار",
    "correlation": "الارتباط", "association": "الترابط", "relationship": "العلاقة", "independence": "الاستقلالية",
    "hypothesis": "الفرضية", "statistics": "الإحصاءات", "statistical": "الإحصائية", "percentile": "المئوية",
    "quartile": "الربيعي", "rank": "الترتيب", "ordering": "الترتيب", "k-th": "الـ k", "nth": "الـ n",
    "result": "النتيجة", "results": "النتائج", "outcome": "النتيجة", "combination": "التوافيق",
    "combinations": "التوافيق", "permutation": "التباديل", "permutations": "التباديل",
    "repetition": "التكرار", "repetitions": "التكرارات", "confidence": "الثقة", "degrees": "الدرجات",
    "freedom": "الحرية", "precision": "الدقة", "accuracy": "الصحة", "rounding": "التقريب",
    "truncation": "البتر", "significance": "الدلالة", "level": "المستوى", "levels": "المستويات",
    "scale": "المقياس", "weight": "الوزن", "weights": "الأوزان", "weighted": "المرجّح",
    "trimmed": "المُبتَّر", "percent": "النسبة المئوية", "percentage": "النسبة المئوية",
    "percentages": "النسب المئوية", "fraction": "كسر", "fractions": "الكسور", "ratio": "النسبة",
    "decimal": "العشري", "integer": "عدد صحيح", "whole": "الصحيحة", "natural": "الطبيعي",
    "common": "المشترك", "greatest": "الأكبر", "least": "الأصغر", "normal": "طبيعي", "standard": "القياسي",
    "cumulative": "التراكمي", "individual": "الفردي", "term": "الحد", "series": "سلسلة",
    "binomial": "ذي الحدين", "multinomial": "متعدد الحدود", "negative": "السالب", "positive": "الموجب",
    "sign": "الإشارة", "binary": "الثنائي", "hexadecimal": "السداسي عشر", "octal": "الثماني",
    "roman": "الروماني", "arabic": "العربي", "complex": "المركّب", "real": "الحقيقي",
    "imaginary": "التخيّلي", "bitwise": "على مستوى البت", "bit": "بت", "bits": "البتات",
    "shift": "إزاحة", "shifted": "مزاح", "base": "الأساس", "radix": "الأساس", "multiple": "مضاعف",
    "multiples": "مضاعفات", "units": "الوحدات", "unit": "الوحدة", "measurement": "القياس",
    "system": "النظام", "systems": "الأنظمة", "conversion": "التحويل", "cosine": "جيب التمام",
    "sine": "الجيب", "tangent": "الظل", "cotangent": "ظل التمام", "secant": "القاطع",
    "cosecant": "مقلوب الجيب", "arccosine": "جيب التمام العكسي", "arcsine": "الجيب العكسي",
    "arctangent": "الظل العكسي", "arccotangent": "ظل التمام العكسي", "hyperbolic": "الزائدي",
    "inverse": "معكوس", "radians": "الراديان", "angle": "الزاوية", "angles": "الزوايا", "pi": "π",
    "conditional": "شرطي", "blank": "فارغة", "empty": "فارغة", "nonblank": "غير الفارغة",
    "nonprintable": "غير القابلة للطباعة", "printable": "القابلة للطباعة", "hidden": "مخفي",
    "visible": "مرئي", "locked": "مقفل", "unlocked": "مفتوح", "protected": "محمي", "protection": "الحماية",
    "protects": "يحمي", "password": "كلمة المرور", "permission": "الإذن",
    "permissions": "الأذونات", "access": "الوصول", "error": "الخطأ", "errors": "الأخطاء",
    "invalid": "غير صالح", "valid": "صالح", "existing": "الموجود", "current": "الحالي", "new": "جديد",
    "old": "قديم", "modern": "الحديث", "legacy": "الإرثي", "available": "المتاح", "unavailable": "غير المتاح",
    "possible": "الممكن", "required": "المطلوب", "optional": "الاختياري", "default": "الافتراضي",
    "maximum of": "أقصى", "future": "المستقبلية", "past": "الماضية", "actual": "الفعلية",
    "expected": "المتوقّعة", "predicted": "المتنبّأ بها", "observed": "المرصودة", "measured": "المقاسة",
    "calculated": "المحسوبة", "computed": "المُستنتَجة", "estimated": "المقدَّرة", "approximate": "تقريبي",
    "exact": "دقيق", "closest": "الأقرب", "first": "الأول", "last": "الأخير", "next": "التالي",
    "following": "التالية", "preceding": "السابقة", "previous": "السابق", "prior": "السابق",
    "after": "بعد", "before": "قبل", "between": "بين", "among": "من بين", "within": "داخل",
    "outside": "خارج", "above": "أعلى", "below": "أسفل", "over": "فوق", "under": "تحت", "across": "عبر",
    "through": "عبر", "until": "حتى", "since": "منذ", "during": "أثناء", "while": "بينما",
    "ascending": "تصاعدي", "descending": "تنازلي", "order": "الترتيب", "sequence": "التتابع",
    "sequential": "متتابع", "random": "عشوائي", "contiguous": "المتصلة", "specified": "المُحدَّد",
    "designated": "المُعيَّن", "selected": "المُختار", "given": "المُعطى", "provided": "المُقدَّمة",
    "included": "المُتضمَّنة", "including": "بما في ذلك", "excluding": "باستبعاد", "instead": "بدلاً",
    "otherwise": "وإلا", "else": "وإلا", "whether": "ما إذا كان", "if": "إذا كان", "then": "عندها",
    "so": "وبالتالي", "and": "و", "or": "أو", "but": "لكن", "not": "غير", "no": "لا", "none": "لا شيء",
    "any": "أي", "all": "كل", "each": "كل", "every": "كل", "both": "كلا", "either": "أياً من",
    "neither": "لا هذا ولا ذاك", "one": "واحد", "two": "اثنين", "three": "ثلاثة", "four": "أربعة",
    "five": "خمسة", "six": "ستة", "more": "أكثر", "most": "الأكثر", "less": "أقل", "least": "الأقل",
    "many": "كم", "how many": "كم عدد", "much": "كم", "few": "قليل", "such": "مثل", "example": "مثال",
    "examples": "أمثلة", "like": "مثل", "than": "مقارنةً بـ", "equal": "مساوٍ", "equals": "يساوي",
    "equivalent": "المكافئ", "different": "مختلف", "same": "نفس", "another": "آخر", "other": "أخرى",
    "others": "أخرى", "only": "فقط", "just": "مجرد", "still": "لا يزال", "yet": "بعد", "also": "أيضاً",
    "about": "حول", "into": "إلى", "onto": "على", "of": "من", "in": "في", "on": "في", "at": "عند",
    "for": "لـ", "to": "إلى", "from": "من", "by": "بـ", "per": "لكل", "with": "مع", "without": "بدون",
    "as": "بوصفها", "is": "", "are": "", "be": "", "been": "", "was": "", "were": "", "am": "",
    "do": "", "does": "", "did": "", "done": "", "has": "", "have": "", "had": "", "will": "سي",
    "would": "قد", "should": "ينبغي", "must": "يجب", "can": "يمكن", "could": "يمكن", "may": "قد",
    "might": "قد", "shall": "سي", "need": "يحتاج", "needs": "يحتاج", "want": "يريد", "wants": "يريد",
    "get": "الحصول على", "put": "وضع", "make": "يجعل", "set": "مجموعة", "the": "", "a": "", "an": "",
    "it": "", "its": "", "this": "هذه", "that": "التي", "these": "هذه", "those": "تلك", "there": "هناك",
    "here": "هنا", "where": "حيث", "which": "التي", "who": "الذي", "whom": "الذي", "when": "عندما",
    "you": "", "your": "", "we": "", "our": "", "they": "", "their": "", "them": "", "i": "",
    "up": "لأعلى", "down": "لأسفل", "toward": "باتجاه", "away": "بعيداً", "near": "قرب",
    "nearest": "الأقرب", "based": "اعتماداً", "using": "باستخدام", "via": "عبر", "plus": "زائد",
    "minus": "ناقص", "times": "مضروباً في", "divided": "مقسوماً", "raised": "مرفوعاً",
    "true": "TRUE", "false": "FALSE", "null": "NULL", "na": "#N/A", "zero": "صفر", "one": "واحد",
}

# Financial / statistical vocabulary. Kept in a second, explicit update block: the first pass of
# this dictionary silently lost its finance section (the corpus has ~90 financial summaries), and an
# update() is also the cheapest way for an editor to add terms without hunting for the right line.
AR_WORD.update({
    "interest": "الفائدة", "rate": "المعدّل", "rates": "المعدّلات", "payment": "القسط",
    "payments": "الأقساط", "principal": "أصل المبلغ", "depreciation": "الإهلاك", "asset": "الأصل",
    "assets": "الأصول", "investment": "الاستثمار", "investments": "الاستثمارات", "cash": "نقدية",
    "flow": "تدفق", "flows": "تدفقات", "coupon": "الكوبون", "coupons": "الكوبونات",
    "settlement": "التسوية", "maturity": "الاستحقاق", "securities": "الأدوات المالية",
    "bond": "السند", "bonds": "السندات", "annuity": "الريع", "price": "السعر", "prices": "الأسعار",
    "yield": "العائد", "discount": "الخصم", "discounted": "المخصوم", "currency": "العملة",
    "currencies": "العملات", "accrued": "المستحقة", "pays": "تدفع", "paid": "المدفوع",
    "payable": "المستحق", "periodic": "الدورية", "entire": "كامل", "corresponding": "المقابل",
    "specify": "يحدّد", "specifying": "بتحديد", "specified": "المُحدَّد", "exclusive": "باستثناء الطرفين",
    "inclusive": "شاملاً الطرفين", "annual": "السنوي", "annually": "سنوياً", "exponential": "أسي",
    "applying": "بتطبيق", "apply": "تطبيق", "odd": "فردي", "even": "زوجي", "single": "مفرد",
    "double": "مضاعف", "meet": "يستوفي", "meets": "يستوفي", "rounded": "مقرّباً", "objects": "كائنات",
    "object": "كائن", "how": "كيفية", "many": "كم", "specific": "مُعيَّن", "points": "نقاط",
    "point": "نقطة", "modified": "المُعدَّل", "covariance": "التباين المشترك", "variance": "التباين",
    "particular": "معين", "indicated": "المُشار إليه", "accounting": "المحاسبة",
    "representation": "التمثيل", "character": "محرف", "chi-squared": "كاي-تربيع", "chisq": "كاي-تربيع",
    "lambda": "LAMBDA", "katakana": "الكانا", "hiragana": "الهيراجانا", "english": "الإنجليزية",
    "chinese": "الصينية", "japanese": "اليابانية", "roman": "الروماني", "arabic": "العربي",
    "arabic numeral": "الرقم العربي", "numerals": "أرقام", "numeral": "رقم", "baht": "البات",
    "fraction": "كسر", "percentages": "النسب المئوية", "convertible": "قابل للتحويل",
    "computers": "الحواسيب", "computer": "الحاسوب", "code": "الشيفرة", "codes": "الرموز",
    "formats": "التنسيقات", "formatting": "التنسيق", "contents": "المحتوى", "content": "المحتوى",
    "argument": "وسيط", "arguments": "الوسطاء", "parameter": "مُعامل", "parameters": "المُعامِلات",
    "value": "القيمة", "values": "القيم", "kind": "النوع", "kinds": "الأنواع", "portion": "جزء",
    # third batch, harvested the same way (all of these still force an English fallback)
    "logical": "المنطقية", "expressed": "مُعبَّراً", "bill": "سند الخزانة", "items": "العناصر",
    "contains": "تحتوي", "contain": "تحتوي", "paired": "المتقابلة", "exists": "موجود", "form": "الشكل",
    "vertical": "العمودي", "horizontal": "الأفقي", "stored": "المخزَّنة", "user": "المستخدم",
    "along": "على طول", "larger": "أكبر", "smaller": "أصغر", "linear": "الخطي", "create": "إنشاء",
    "division": "القسمة", "moment": "العزم", "skewness": "الالتواء", "kurtosis": "التفلطح",
    "schedule": "جدول", "associated": "المرافق", "representing": "يمثّل", "necessarily": "بالضرورة",
    "areas": "المناطق", "area": "المنطقة", "trial": "المحاولة", "trials": "المحاولات",
    "complementary": "المتماس", "transformation": "التحويل", "regardless": "بغضّ النظر",
    "hypergeometric": "فائق الهندسية", "corresponds": "يقابل", "invested": "المستثمر", "fully": "كامل",
    "indicate": "يوضح", "indicates": "يوضح", "doesn't": "لا", "does not": "لا", "cannot": "لا يمكن",
    "specifies": "يحدّد", "provided": "المُقدَّمة", "portion": "الجزء", "base-10": "الأساس ١٠",
    "base-2": "الأساس ٢", "probability-value": "القيمة الاحتمالية", "f-test": "اختبار F",
    "z-test": "اختبار Z", "t-distribution": "توزيع t", "shift_amount": "مقدار الإزاحة",
    "amount": "المبلغ", "digits": "الخانات", "spaces": "المسافات", "empty": "الفارغة",
    "double": "المضاعف", "half": "نصف", "quarter": "الربع", "third": "الثالث", "fourth": "الرابع",
    "percent": "النسبة المئوية", "interior": "الداخل", "mean": "الوسط", "means": "الوسط",
    "portion of": "جزء من", "results": "النتائج", "result": "النتيجة", "amount": "المبلغ",
    "amounts": "المبالغ", "sums": "مجاميع", "sequence": "تتابع", "sequences": "تتابعات",
    "components": "المكوّنات", "component": "مكوّن", "structure": "البنية", "structures": "البنى",
    "method": "الطريقة", "methods": "الطرق", "coefficient": "المُعامِل", "coefficients": "المُعامِلات",
    "constant": "الثابت", "constants": "الثوابت", "distribution": "التوزيع", "distributions": "التوزيعات",
    "density": "الكثافة", "probability": "الاحتمال", "probabilities": "الاحتمالات",
    "sample": "العيّنة", "samples": "العيّنات", "population": "المجتمع", "populations": "المجتمعات",
    "statistics": "الإحصاءات", "statistic": "الإحصائية", "mean": "الوسط", "means": "الوسط",
    "deviations": "الانحرافات", "deviation": "الانحراف", "residuals": "البواقي", "squares": "المربعات",
    "cubes": "المكعبات", "sums of": "مجاميع", "trend": "الاتجاه", "trends": "الاتجاهات",
    "data": "البيانات", "datum": "بيانة", "series": "سلسلة", "serieses": "سلاسل",
})

# Proper nouns, product names and statisticians' names stay in Latin — keeping them is not a failure.
AR_KEEP = {
    "excel", "vba", "xml", "html", "json", "xpath", "url", "uri", "sql", "com", "ole", "ado", "dde",
    "olap", "kpi", "rtd", "pdf", "csv", "unicode", "ascii", "ebcdic", "mac", "ios", "android",
    "windows", "office", "onedrive", "sharepoint", "outlook", "word", "powerpoint", "bing",
    "microsoft", "pivot", "pivottable", "powerpivot", "powerquery", "treasury", "treasurybill",
    "bessel", "fisher", "pearson", "gamma", "beta", "weibull", "laplace", "gauss", "cauchy",
    "macauley", "student", "erf", "gammaln", "skek", "kendall", "spearman", "kolmogorov",
    "x", "y", "z", "n", "k", "t", "e", "f", "i", "j", "q", "r", "s", "p", "a", "b", "c", "d", "g", "h",
    "bi", "j1", "kn", "xn", "yn", "lognorm", "lognormal", "poisson", "expon", "geom", "hypergeom",
    "nper", "pv", "fv", "pmt", "ipmt", "ppmt", "spx", "utf-8", "utf8", "id", "ids", "api", "http",
    "https", "www", "intranet", "internet", "wifi", "tcp", "ip", "dns",
    "kana", "dollar", "ß", "baht", "euro", "eur", "usd",     # Excel function names mentioned inside a
    "xlookup", "vlookup", "hlookup", "xmatch", "sumproduct", "textjoin", "lambda", "iferror",
    "choosecols", "chooserows",   # only names with no good Arabic equivalent; ordinary words like
                                  # "match"/"filter"/"sort" DO translate, so they are not kept
}

# Word form matters: "formats" as a verb is ينسّق while the noun is التنسيقات. AR_WORD can only hold
# one answer, so the leading verb of the summary is resolved here first (Microsoft's summaries are
# all of the shape "<Verb> the <something> …").
AR_LEAD_VERB = {
    "returns": "يرجع", "return": "يعيد", "adds": "يضيف", "calculates": "يحسب", "computes": "يحسب",
    "counts": "يعدّ", "converts": "يحوّل", "formats": "ينسّق", "finds": "يحدّد موقع", "checks": "يفحص",
    "tests": "يختبر", "creates": "ينشئ", "removes": "يزيل", "replaces": "يستبدل", "splits": "يقسّم",
    "combines": "يوحّد", "joins": "يوحّد", "sorts": "يرتّب", "filters": "يصفّي", "searches": "يبحث في",
    "displays": "يعرض", "stores": "يخزّن", "retrieves": "يسترجع", "defines": "يعرّف", "inserts": "يدرج",
    "estimates": "يقدّر", "compares": "يقارن", "identifies": "يتعرّف على", "determines": "يحدّد",
    "truncates": "يبتر", "rounds": "يقرّب", "repeats": "يكرّر", "translates": "يترجم", "sums": "يجمع",
    "multiplies": "يضرب", "divides": "يقسّم", "subtracts": "يطرح", "averages": "يحسب متوسط",
    "changes": "يغيّر", "validates": "يتحقق من", "verifies": "يتحقق من", "extracts": "يستخرج",
    "assigns": "يُسند", "generates": "ينشئ", "capitalizes": "يحوّل إلى أحرف كبيرة", "excludes": "يستبعد",
    "includes": "يتضمّن", "expands": "يوسّع", "appends": "يلحق", "wraps": "يلفّ", "scans": "يمسح",
    "reduces": "يختزل", "groups": "يجمّع", "aggregates": "يجمّع", "evaluates": "يقيّم", "applies": "يطبّق",
    "monitors": "يراقب", "helps": "يساعد على", "allows": "يسمح بـ", "enables": "يمكّن", "prevents": "يمنع",
    "makes": "يجعل", "gives": "يعطي", "shows": "يُظهر", "opens": "يفتح", "closes": "يغلق", "sends": "يرسل",
    "provides": "يوفّر", "supports": "يدعم", "protects": "يحمي", "deletes": "يحذف", "ignores": "يتجاهل",
    "moves": "ينتقل", "looks": "يبحث", "substitutes": "يستبدل", "trims": "يزيل", "mirrors": "يعكس",
    "inverts": "يعكس", "negates": "يعكس الإشارة", "locates": "يحدّد موقع", "uses": "يستخدم", "needs": "يحتاج",
}

# Fourth batch: the long-tail terms that were still forcing an English fallback.
AR_WORD.update({
    "security": "الأداة المالية", "starting": "بدءاً", "absolute": "المطلقة", "chooses": "يختار",
    "provide": "يوفّر", "provide the": "يوفّر الـ", "ignoreempty": "IgnoreEmpty", "pair": "زوج",
    "pairs": "أزواج", "quantifiable": "قابل للقياس", "monthly": "الشهري", "gross": "الإجمالي",
    "profit": "الربح", "quarterly": "الربعي", "employee": "الموظف", "employees": "الموظفين",
    "turnover": "معدل دوران العمالة", "performance": "الأداء", "ranked": "المرتّب", "sales": "المبيعات",
    "performer": "الأداء", "students": "الطلاب", "sending": "بإرسال", "aggregated": "المجمَّعة",
    "loan": "القرض", "loans": "القروض", "useful": "مفيد", "calculate": "حساب", "some": "بعض",
    "effective": "الفعّال", "integrated": "المكامل", "infinity": "اللانهاية", "see": "معرفة",
    "identical": "متطابقة", "dimensions": "الأبعاد", "dimension": "البُعد", "define": "تعريف",
    "fixed": "ثابت", "decimals": "الخانات العشرية", "decimal": "العشري", "initial": "الأولي",
    "compound": "المركّب", "divisor": "المقسوم عليه", "dividend": "المقسوم", "geometric": "الهندسي",
    "greater": "أكبر", "lesser": "أصغر", "coordinates": "الإحداثيات", "x-": "سـ", "y-coordinates": "صـ",
    "organization's": "المؤسسة", "student's": "طالب", "one-tail": "مفرد الذيل", "two-tail": "مزدوج الذيل",
    "url-encoded": "مشفّر بصيغة URL", "encoded": "مشفّر", "encryption": "التشفير",
    "within the": "داخل", "for each": "لكل", "of the following": "مما يلي",
    "harmonic": "التوافقية", "horizontally": "أفقياً", "vertically": "رأسياً", "perform": "تنفيذ",
    "performs": "ينفّذ", "resolves": "يحلّ", "met": "مستوفاة", "modulus": "القيمة المطلقة",
    "source": "المصدر", "theta": "θ", "conjugate": "المترافق", "choose": "يختار", "missing": "ناقصة",
    "iso": "ISO", "custom": "مخصّصة", "reusable": "قابلة لإعادة الاستخدام", "call": "استدعاء",
    "friendly": "معروف", "calculation": "الحساب", "calculations": "العمليات الحسابية",
    "lowercase": "أحرف صغيرة", "uppercase": "أحرف كبيرة", "formed": "مُشكَّلة", "mapping": "الربط",
    "determinant": "المحدد", "assumed": "مُفترضة", "par": "القيمة الاسمية", "minute": "الدقيقة",
    "financed": "مموَّلة", "frequently": "بتكرار", "occurring": "الواردة", "repetitive": "المتكررة",
    "desired": "المطلوب", "converted": "مُحوَّلاً", "nominal": "الاسمي", "reverses": "يعكس",
    "logic": "المنطق", "manner": "الطريقة", "offset": "الإزاحة", "reach": "الوصول إلى",
    "subset": "مجموعة فرعية", "phonetic": "الصوتية", "however": "غير أنه", "received": "المستلَم",
    "accumulated": "المتراكم", "returning": "معيداً", "locale-independent": "مستقل عن اللغة",
    "independently": "بشكل مستقل", "installed": "المُثبَّت", "supports": "يدعم", "supports": "يدعم",
    "j1": "J1", "jn": "Jn", "in(x)": "In(x)",
    "second": "الثانية", "around": "حول", "against": "مقابل", "returned": "المُعادة",
    "transpose": "النقل", "historical": "التاريخية", "financial": "المالية", "instrument": "الأداة",
    "subtotal": "الإجمالي الفرعي", "normalized": "مُطبَّعاً", "today's": "اليوم", "balance": "الرصيد",
    "declining": "التناقصي", "partial": "جزئي", "indicating": "فيما يشير إلى", "exist": "توجد",
    "exists": "موجودة", "relative": "النسبي", "accumulator": "المُجمِّع", "replacement": "البديل",
    "automation": "الأتمتة", "intermediate": "الوسيطة", "referenced": "المُشار إليها",
    "characterization": "وصف", "degree": "درجة", "asymmetry": "عدم التماثل",
    "straight-line": "خط المستقيم", "bond-equivalent": "المعادل للسندات", "y-value": "قيمة y",
    "t-value": "قيمة t", "non-blank": "غير الفارغة", "furigana": "الفوريغانا",
    "numerically": "رقمياً", "falls": "يقع", "start_date": "تاريخ البداية", "end_date": "تاريخ النهاية",
    "s": "",
})

MISSING = []          # terms the lexicon could not translate, collected during a build


def draft(en):
    """Return (arabic_or_original_english, machine_translated)."""
    if not en:
        return "", True
    src = re.sub(r"\s+", " ", en.strip())
    t = src
    lead = re.match(r"[A-Za-z][A-Za-z0-9'-]+", t)
    if lead:
        rep = AR_LEAD_VERB.get(lead.group(0).lower())
        if rep:
            t = rep + t[lead.end():]
    for a, b in sorted(AR_PHRASE.items(), key=lambda kv: -len(kv[0])):
        t = re.sub(r"(?<![A-Za-z])" + re.escape(a) + r"(?![A-Za-z])", " " + b + " ", t, flags=re.I)

    def sub(m):
        w = m.group(0)
        key = w.lower().strip(".,;:!?'’")
        if key in AR_WORD and (len(key) == 1 or key not in AR_KEEP):
            return " " + AR_WORD[key] + " "
        if key in AR_KEEP:
            return " " + w + " "
        if "-" in key and key.replace("-", " ") in AR_WORD:
            return " " + AR_WORD[key.replace("-", " ")] + " "
        MISSING.append(key)
        return "\x00" + w + "\x00"

    t = re.sub(r"[A-Za-z][A-Za-z0-9._'\-]*", sub, t)
    if "\x00" in t:
        return src, True                       # leave the English sentence intact — never word-salad
    t = re.sub(r"\s*،\s*", "، ", re.sub(r"\s*,\s*", "، ", t))
    t = re.sub(r"\(\s+", "(", re.sub(r"\s+\)", ")", t))
    t = re.sub(r"\s+([.)])", r"\1", t)
    t = re.sub(r"\s{2,}", " ", t).strip(" .،")
    # Arabic typography: لـ/بـ/و attach to the following word, "و " never stands alone
    t = re.sub(r"لـ\s+(ال)", r"لل\1", t)
    t = re.sub(r"بـ\s+(ال)", r"بال\1", t)
    t = re.sub(r"(?<![\u0600-\u06FF])و\s+(?=[\u0600-\u06FF])", "و", t)
    t = re.sub(r"\s{2,}", " ", t).strip()
    if not re.search(r"[\u0600-\u06FF]", t) or len(t) < 8:
        return src, True
    # Drafted text is drafted, even when the lexicon covered every word: the review badge in the UI
    # and the CMS queue must keep pointing at it. Only AR_SUMMARY / tools/content/core.py are curated.
    return t + ".", True
