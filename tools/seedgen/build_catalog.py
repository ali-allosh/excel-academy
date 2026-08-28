# -*- coding: utf-8 -*-
"""Build the canonical function catalog from the scraped Microsoft Support page.

  python3 tools/seedgen/build_catalog.py            (uses tools/vendor/ms_categories.json)
  node tools/refetch_ms_catalog.mjs && python3 ...  (refresh from support.microsoft.com)

Design notes
------------
* Microsoft's official "Excel functions (by category)" page exposes 13 function categories
  (Cubes, Database, Date and time, Engineering, Financial, Information, Logical, Lookup and
  reference, Math and trigonometry, Statistical, Text, Web, Compatibility) plus add-ins.
* The academy shows 14 categories: "Dynamic arrays" is added as an explicit *view* because it
  is how Microsoft markets the modern engine, but every record keeps `canonicalCategory`
  exactly as Microsoft files it, so the classification stays auditable.
* Auto-generated Arabic strings are marked `machineTranslated: true`; editors overwrite them
  through the CMS and the flag is dropped (see tools/seedgen/i18n_audit.py).
"""
import json, os, re, subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
SRC = os.path.join(ROOT, "tools", "vendor", "ms_categories.json")

CATS = [
    # id, ms key, emoji, color, ar title, ar short, en blurb
    ("lookup", "lookup-and-reference-functions", "🔍", "#2563eb", "البحث والمراجع",
     "دوال البحث الأفقي والرأسي والمصفوفي وإرجاع المراجع مثل XLOOKUP وVLOOKUP وINDEX وMATCH.",
     "Find and return values, positions and references across ranges and tables."),
    ("logical", "logical-functions", "🧠", "#7c3aed", "الدوال المنطقية",
     "اختبار الشروط والتفريع ومعالجة الأخطاء: IF وIFS وIFERROR وSWITCH.",
     "Test conditions, branch results and trap errors."),
    ("text", "text-functions", "📝", "#0891b2", "الدوال النصية",
     "تقطيع النصوص وتنظيفها وتجميعها وتنسيقها، وتحليل الأكواد مثل TEXTSPLIT وTEXTJOIN وREGEXTEST.",
     "Extract, clean, combine, translate and format text."),
    ("statistical", "statistical-functions", "📊", "#059669", "الدوال الإحصائية",
     "الوسط والوسيط والانحراف والمواقع الترتيبية والاختبارات والارتباط والتوزيعات.",
     "Averages, spread, ranks, distributions, sampling and hypothesis tests."),
    ("math", "math-and-trigonometry-functions", "🧮", "#ea580c", "الرياضيات والمثلثات",
     "المجاميع الشرطية والتقريب والدوال المثلثية والمصفوفية وحلول المعادلات.",
     "Summation, rounding, trigonometry, matrices and solvers."),
    ("date", "date-and-time-functions", "📅", "#0d9488", "التاريخ والوقت",
     "توليد التواريخ وحساب الفترات وأيام العمل والاستحقاقات.",
     "Build dates, measure intervals, count workdays."),
    ("financial", "financial-functions", "💰", "#b45309", "الدوال المالية",
     "الأقساط والقيمة الحالية والمستقبلية والإهلاك والعائد والسندات.",
     "Payments, present/future value, depreciation, yields and securities."),
    ("dynamic", None, "✨", "#6366f1", "المصفوفات الديناميكية",
     "دوال الفيضان والإرجاع المصفوفي: FILTER وSORT وUNIQUE وSEQUENCE وLAMBDA وGROUPBY.",
     "Spill-aware dynamic array functions and the modern calculation engine."),
    ("information", "information-functions", "🔎", "#64748b", "الدوال المعلوماتية",
     "فحص نوع القيمة ووجودها وخطؤها وأوضاع الملف والخلايا.",
     "Inspect values, errors, blanks, formats and environment."),
    ("database", "database-functions", "🗄️", "#16a34a", "دوال قواعد البيانات",
     "تجميعات D* على نطاق مع معايير مكتوبة في جدول (DAVERAGE، DGET، DSUM…).",
     "Aggregate over a database range using a criteria block."),
    ("engineering", "engineering-functions", "🛠️", "#ca8a04", "الدالات الهندسية",
     "تحويل القواعد والأنظمة والعمليات المنطقية والأرقام المركبة وجداول Bessel وERF.",
     "Number bases, unit conversion, bit ops, complex numbers."),
    ("web", "web-functions", "🌐", "#0284c7", "دوال الويب",
     "استدعاء الخدمات الخارجية وترميز الروابط وتحليل XML.",
     "Call web services, encode URLs and parse XML."),
    ("compat", "compatibility-functions", "⏳", "#78716c", "دوال التوافق",
     "نسخ قديمة من الدوال محفوظة للتوافق مع ملفات Excel السابقة، ويفضل استخدام البدائل الحديثة.",
     "Legacy aliases kept for older workbooks; prefer the modern replacement."),
    ("cube", "cubes", "🧊", "#0f766e", "دوال المكعبات",
     "الاستعلام من نماذج Analysis Services (OLAP) مباشرة داخل ورقة العمل.",
     "Query OLAP cubes and data models from the worksheet."),
]
CAT_INDEX = {c[0]: c for c in CATS}
MS_TITLE = {
    "lookup-and-reference-functions": "Lookup and reference functions",
    "logical-functions": "Logical functions", "text-functions": "Text functions",
    "statistical-functions": "Statistical functions",
    "math-and-trigonometry-functions": "Math and trigonometry functions",
    "date-and-time-functions": "Date and time functions", "financial-functions": "Financial functions",
    "information-functions": "Information functions", "database-functions": "Database functions",
    "engineering-functions": "Engineering functions", "web-functions": "Web functions",
    "compatibility-functions": "Compatibility functions", "cubes": "Cube functions",
    "dynamic-arrays": "Dynamic array functions",
}
MS_TO_ID = {c[1]: c[0] for c in CATS if c[1]}

LEVEL_DEFAULT = {"engineering": 3, "cube": 3, "database": 2, "compat": 2, "web": 3, "date": 2}
L1_EXTRA = set("DEC2BIN DEC2HEX DEC2OCT BIN2DEC HEX2DEC OCT2DEC BIN2HEX HEX2BIN OCT2HEX CONVERT ROMAN ARABIC DELTA BITAND BITOR BITXOR BITLSHIFT BITRSHIFT COMPLEX IMREAL IMAGINARY IMABS IMSUM IMSUB IMPRODUCT IMDIV".split())
SKIP = {"our-10-featured-functions", "user-defined-functions-that-are-installed-with-add-ins",
        "global", "thank-you-for-your-feedback!"}

L1 = set("""ABS ADDRESS AGGREGATE AND ARRAYTOTEXT AVERAGE AVERAGEA AVERAGEIF AVERAGEIFS CHAR CHOOSE CLEAN COLUMN COLUMNS CONCAT CONCATENATE COUNT COUNTA COUNTBLANK COUNTIF COUNTIFS DATEDIF DAY DAYS DOLLAR EDATE EOMONTH ERROR.TYPE EVEN EXACT FACT FALSE FIND FIXED FORMULATEXT FV GCD HLOOKUP HOUR HYPERLINK IF IFERROR IFNA INDEX INT ISBLANK ISERR ISERROR ISFORMULA ISLOGICAL ISNA ISNUMBER ISREF ISTEXT LCM LEFT LEN LOOKUP LOWER MATCH MAX MAXA MAXIFS MEDIAN MID MIN MINA MINIFS MINUTE MOD MODE MONTH N NA NETWORKDAYS NOT NOW NPV NUMBERVALUE ODD OR PMT POWER PRODUCT PROPER PV RAND RANDBETWEEN RANK.EQ REPLACE REPT RIGHT ROUND ROUNDDOWN ROUNDUP ROW ROWS SEARCH SECOND SIGN SLN SQRT STDEV.P STDEV.S SUBSTITUTE SUBTOTAL SUM SUMIF SUMIFS SWITCH T TEXT TEXTJOIN TODAY TRANSPOSE TRIM TRUE TRUNC UNICHAR UPPER VALUE VALUETOTEXT VLOOKUP WEEKDAY WEEKNUM XOR YEAR YEARFRAC""".split())

# Dynamic-array / lambda families are a *working* skill (level 2); the newest 365-only ones are
# genuinely advanced (level 3).  Microsoft's own "featured" list is what makes level 1 non-random.
L2_SPILL = set("""SEQUENCE RANDARRAY UNIQUE SINGLE SORT SORTBY FILTER TAKE DROP TOCOL TOROW WRAPROWS
WRAPCOLS VSTACK HSTACK CHOOSECOLS CHOOSEROWS EXPAND BYROW BYCOL MAP SCAN LET TEXTSPLIT TEXTBEFORE
TEXTAFTER XMATCH""".split())
L3_MODERN = set("""GROUPBY PIVOTBY PERCENTOF STOCKHISTORY REGEXEXTRACT REGEXREPLACE REGEXTEST
DETECTLANGUAGE TRANSLATE IMAGE TRIMRANGE REDUCE MAKEARRAY ISOMITTED SORTBYWHERE LAMBDA XLOOKUP""".split())

# Patterns that are genuinely taught as "advanced" even when the family is basic: the
# array/mask spelling of SUM, approximate band lookups, and position-based helpers.
L3_ADV = {"SUM": 3, "VLOOKUP": 3, "HLOOKUP": 3, "AVERAGE": 3, "COUNTIF": 3, "OFFSET": 3,
          "INDIRECT": 3, "TEXT": 3, "DATE": 3, "MATCH": 3, "ROW": 2, "COLUMN": 2,
          "SUBTOTAL": 3, "AGGREGATE": 3}


def level_override(nm, cid):
    return L3_ADV.get(nm)


L3 = set("""BESSELI BESSELJ BESSELK BESSELY BINEWTONERATE BINOM.DIST.BETA CHITEST CHISQ.TEST CONFIDENCE.NORM
CONFIDENCE.T COVARIANCE.P COVARIANCE.S ERF ERF.PRECISE ERFC ERFC.PRECISE EXPON.DIST F.TEST FDIST FINV
FISHER GAMMA GAMMA.DIST GAMMA.INV GAMMALN GAUSS HYPGEOM.DIST LINEST LOGEST NEGBINOM.DIST NORM.S.DIST
NORM.S.INV PEARSON PERMUTATIONA PHI PROB RSQ SKEW SKEW.P SLOPE STEYX T.TEST TREND GROWTH TRIMMEAN WEIBULL.DIST
Z.TEST FORECAST.ETS FORECAST.ETS.CONFINT FORECAST.ETS.SEASONALITY FORECAST.ETS.STAT FORECAST.LINEAR
ODDFPRICE ODDFYIELD ODDLPRICE ODDLYIELD PRICE PRICEDISC PRICEMAT YIELD YIELDDISC YIELDMAT DISC INTRATE RECEIVED
DOLLARDE DOLLARFR RRI PDURATION DURATION MDURATION ACCRINT ACCRINTM COUPDAYBS COUPDAYS COUPDAYSNC COUPNCD
COUPPCD COUPNUM TBILLEQ TBILLPRICE TBILLYIELD VDB XIRR XNPV MIRR EFFECT NOMINAL SYD DB DDB
HEX2BIN HEX2OCT OCT2BIN OCT2HEX DEC2HEX DELTA CONVERT DELTA IMREAL IMAGINARY IMABS IMARGUMENT IMCONJUGATE
IMCOS IMEXP IMLN IMLOG10 IMLOG2 IMPower IMPRODUCT IMSIN IMSQRT IMSUB IMSUM IMARCTAN ARABIC ROMAN
LINEST TREND CUBEKPIMEMBER CUBEMEMBER CUBEMEMBERPROPERTY CUBERANKEDMEMBER CUBESET CUBESETCOUNT CUBEVALUE
CELL INFO ISOPERATOR SHEET SHEETS DOCUMENTPROPERTY SERVERPROPERTY REGISTER.ID CALL WEBSERVICE FILTERXML
REGEXEXTRACT REGEXREPLACE REGEXTEST TRANSLATE DETECTLANGUAGE LAMBDA LET REDUCE MAP SCAN BYROW BYCOL
MAKEARRAY ISOMITTED TOCOL TOROW WRAPROWS WRAPCOLS VSTACK HSTACK TAKE DROP CHOOSEROWS CHOOSECOLS GROUPBY PIVOTBY
GROUPBY PI SQRTPI COMBIN COMBINA MULTINOMIAL DEGREES RADIANS TAN SIN COS ACOS ASIN ATAN ATAN2 SINH COSH TANH
ACOSH ASINH ATANH SERIESSUM SUMXMY2 SUMX2PY2 SUMX2MY2 SUMPRODUCT MMULT MINVERSE MDETERM SUMIF SUMIFS
PERCENTILE.EXC QUARTILE.EXC BETA.DIST BETA.INV BINOM.DIST CHISQ.DIST LOGNORM.DIST T.DIST WEIBULL
CONFIDENCE EXPONDIST""").__class__(L3) if False else set("""BESSELI BESSELJ BESSELK BESSELY CHITEST CHISQ.TEST
CONFIDENCE.NORM CONFIDENCE.T COVARIANCE.P COVARIANCE.S ERF ERF.PERCISE ERFC ERFC.PRECISE EXPON.DIST F.TEST
FISHER GAMMA GAMMA.DIST GAMMA.INV GAMMALN GAUSS HYPGEOM.DIST LINEST LOGEST NEGBINOM.DIST NORM.S.DIST NORM.S.INV
PEARSON PERMUTATIONA PHI PROB RSQ SKEW SKEW.P SLOPE STEYX T.TEST TREND GROWTH TRIMMEAN WEIBULL.DIST Z.TEST
FORECAST.ETS FORECAST.ETS.CONFINT FORECAST.ETS.SEASONALITY FORECAST.ETS.STAT ODDFPRICE ODDFYIELD ODDLPRICE
ODDLYIELD PRICE PRICEDISC PRICEMAT YIELD YIELDDISC YIELDMAT DISC INTRATE RECEIVED RRI PDURATION DURATION
MDURATION ACCRINT ACCRINTM COUPDAYBS COUPDAYS COUPDAYSNC COUPNCD COUPPCD COUPNUM TBILLEQ TBILLPRICE TBILLYIELD
VDB XIRR XNPV MIRR EFFECT NOMINAL HEX2BIN HEX2OCT OCT2BIN OCT2HEX DELTA CONVERT IMREAL IMAGINARY IMABS
IMARGUMENT IMCONJUGATE IMCOS IMEXP IMLN IMLOG10 IMLOG2 IMPOWER IMPRODUCT IMSIN IMSQRT IMSUB IMSUM
CUBEKPIMEMBER CUBEMEMBER CUBEMEMBERPROPERTY CUBERANKEDMEMBER CUBESET CUBESETCOUNT CUBEVALUE CELL INFO
ISOPERATOR SHEET SHEETS DOCUMENTPROPERTY SERVERPROPERTY REGISTER.ID CALL WEBSERVICE FILTERXML REGEXEXTRACT
REGEXREPLACE REGEXTEST TRANSLATE DETECTLANGUAGE LAMBDA REDUCE SCAN BYROW BYCOL MAKEARRAY ISOMITTED
SERIESSUM MMULT MINVERSE MDETERM SUMXMY2 SUMX2PY2 SUMX2MY2 PERCENTILE.EXC QUARTILE.EXC BETA.INV BINOM.DIST
CHISQ.DIST LOGNORM.DIST T.INV NORMSINV NORMINV PERCENTOF STOCKHISTORY REGEXEXTRACT REGEXREPLACE REGEXTEST DETECTLANGUAGE TRANSLATE GROUPBY PIVOTBY BYCOL MAKEARRAY ISOMITTED IMAGE EXPAND TRIMRANGE""")

DYNAMIC = set("""FILTER SORT SORTBY SORTBYWHERE UNIQUE RANDARRAY SEQUENCE SINGLE TAKE DROP TOCOL TOROW
WRAPROWS WRAPCOLS VSTACK HSTACK CHOOSECOLS CHOOSEROWS GROUPBY PIVOTBY BYROW BYCOL MAP REDUCE SCAN MAKEARRAY
ISOMITTED LAMBDA LET ARRAYSPLIT ARRAYTOTEXT ARRAYROWTOTEXT ARRAYCOLTOTEXT TEXTSPLIT TEXTBEFOREAFTER MATCHALL
XMATCH INDEX TRANSPOSE SORT FILTER""".split())

TAGS = {
    "lookup": ["بحث", "مرجع", "جدول", "مطابقة", "عمود", "صف", "استرجاع"],
    "logical": ["شرط", "منطق", "خطأ", "تفريع", "اختبار"],
    "text": ["نص", "تقطيع", "تنظيف", "دمج", "تنسيق", "ترجمة"],
    "statistical": ["إحصاء", "متوسط", "انتشار", "ترتيب", "احتمال", "اختبار"],
    "math": ["حساب", "مجموع", "تقريب", "رياضيات", "مصفوفة", "شرطي"],
    "date": ["تاريخ", "وقت", "أيام", "عطلة", "فترة", "استحقاق"],
    "financial": ["قرض", "قسط", "فائدة", "إهلاك", "استثمار", "سند", "قيمة"],
    "dynamic": ["فيضان", "مصفوفة", "تصفية", "ترتيب", "تفريد", "تجميع"],
    "information": ["فحص", "نوع", "فراغ", "خطأ", "بيئة"],
    "database": ["قاعدة بيانات", "معايير", "تجميع", "جدول"],
    "engineering": ["قواعد", "تحويل وحدات", "أرقام مركبة", "ثنائي"],
    "web": ["ويب", "خدمة", "رابط", "XML"],
    "compat": ["قديم", "توافق", "إرثي"],
    "cube": ["OLAP", "مكعب", "نموذج بيانات", "قياسات"],
}
GLOSS = {"Returns": "يرجع", "Calculates": "يحسب", "Estimates": "يقدّر", "Counts": "يعُدّ",
         "Converts": "يحوّل", "Tests": "يختبر", "Finds": "يحدّد موقع", "Formats": "ينسّق",
         "Removes": "يزيل", "Checks": "يفحص", "Replaces": "يستبدل", "Adds": "يضيف",
         "Changes": "يغيّر", "Creates": "ينشئ", "Concatenates": "يوالي بين", "Rounds": "يقرّب",
         "Multiplies": "يضرب", "Divides": "يقسم", "Raises": "يرفع إلى", "Reverses": "يعكس",
         "Sorts": "يرتّب", "Filters": "يصفّي", "Counts the number": "يعدّ عدد",
         "Searches": "يبحث في", "Looks": "يبحث", "Verifies": "يتحقق من", "Truncates": "يبتر",
         "Pads": "يحشو", "Splits": "يقسّم", "Joins": "يجمع", "Extracts": "يستخرج", "Translates": "يترجم",
         "Encodes": "يرمّز", "Downloads": "ينزّل", "Displays": "يعرض", "Determines": "يحدّد",
         "Returns the value": "يرجع قيمة", "Returns a": "يرجع", "Returns the": "يرجع ال",
         "Returns the number of": "يرجع عدد", "Returns the sum": "يرجع مجموع",
         "Returns the average": "يرجع متوسط", "Returns the maximum": "يرجع أكبر قيمة",
         "Returns the minimum": "يرجع أصغر قيمة", "Returns the current": "يرجع الحالي",
         "the internal": "الداخلي", "of the": "من"}
AR_NAME = {"VLOOKUP": "البحث الرأسي", "XLOOKUP": "البحث المطلق", "HLOOKUP": "البحث الأفقي",
           "SUM": "المجموع", "SUMIF": "المجموع الشرطي", "SUMIFS": "المجموع بشرط متعدد",
           "AVERAGE": "الوسط الحسابي", "IF": "الشرط", "IFERROR": "معالجة الخطأ", "IFS": "الشروط المتعددة",
           "TEXTJOIN": "لصق النص", "TEXTSPLIT": "تقسيم النص", "COUNTIF": "العد الشرطي",
           "COUNTIFS": "العد بشرط متعدد", "EOMONTH": "آخر يوم في الشهر", "EDATE": "نفس اليوم بعد شهور",
           "PMT": "القسط الشهري", "PV": "القيمة الحالية", "FV": "القيمة المستقبلية", "NPV": "صافي القيمة الحالية",
           "FILTER": "التصفية", "SORT": "الترتيب", "UNIQUE": "التفريد", "SEQUENCE": "التسلسل",
           "LAMBDA": "الدالة المعرّفة", "LET": "تسمية الأجزاء", "INDEX": "الفهرس", "MATCH": "المطابقة",
           "AGGREGATE": "التجميع الذكي", "SUBTOTAL": "المجموع الفرعي", "XNPV": "صافي القيمة الحالية بتواريخ",
           "XIRR": "معدل العائد الداخلي بتواريخ", "OFFSET": "الإزاحة", "INDIRECT": "المرجع غير المباشر",
           "REGEXTEST": "اختبار التعابير النمطية", "GROUPBY": "التجميع الديناميكي",
           "PIVOTBY": "التجميع المحوري", "NETWORKDAYS": "أيام العمل", "WEEKDAY": "يوم في الأسبوع",
           "UNIQUE": "التفريد", "DAYS360": "الأيام على أساس 360", "MROUND": "التقريب لمضاعف", "CEILING": "السقف",
           "FLOOR": "الأرضية", "SUMPRODUCT": "مجموع الجداء", "MMULT": "ضرب المصفوفات",
           "FREQUENCY": "توزيع التكرارات", "MEDIAN": "الوسيط", "MODE.SNGL": "المنوال",
           "STDEV.S": "الانحراف المعياري للعيّنة", "PERCENTILE.INC": "المئين", "RANK.EQ": "الترتيب",
           "FORECAST.ETS": "التنبؤ الأُسّي", "DAVERAGE": "متوسط قاعدة البيانات", "DGET": "جلب من قاعدة البيانات",
           "DSUM": "مجموع قاعدة البيانات", "CUBEVALUE": "قيمة من المكعب", "WEBSERVICE": "استدعاء خدمة ويب",
           "ENCODEURL": "ترميز الرابط", "ISBLANK": "هل فارغ؟", "ISERROR": "هل هناك خطأ؟",
           "ISFORMULA": "هل معادلة؟", "TEXTBEFORE": "النص قبل", "TEXTAFTER": "النص بعد",
           "TOCOL": "تحويل لعمود", "VSTACK": "رصّ الأعمدة رأسياً", "HSTACK": "رصّ الصفوف أفقياً",
           "DATEVALUE": "تحويل نص إلى تاريخ", "TIMEVALUE": "تحويل نص إلى وقت", "YEARFRAC": "الكسر السنوي",
           "DETECTLANGUAGE": "كشف اللغة", "TRANSLATE": "الترجمة", "DOLLAR": "تنسيق عملة",
           "NUMBERVALUE": "تحليل رقم نصي", "VALUE": "تحويل لرقم", "TRIM": "حذف المسافات",
           "CLEAN": "حذف المحارف الخفية", "SUBSTITUTE": "الإبدال", "REPT": "التكرار",
           "CHAR": "محرف برمز", "UNICHAR": "محرف يونيكود", "BASE": "تحويل لقاعدة",
           "DECIMAL": "من قاعدة لعشري", "HEX2DEC": "من سداسي لعشري", "BIN2DEC": "من ثنائي لعشري",
           "CONVERT": "تحويل الوحدات", "DELTA": "تطابق قيمتين", "BITAND": "عملية AND الثنائية",
           "ACOT": "ظل التمام العكسي", "ATAN2": "ظل الزاوية من إحداثيين", "SQRTPI": "جذر π",
           "EVEN": "أقرب زوجي", "ODD": "أقرب فردي", "GCD": "القاسم المشترك الأكبر", "LCM": "المضاعف المشترك الأصغر",
           "SERIESSUM": "مجموع متسلسلة", "SUMSQ": "مجموع المربعات", "EXP": "الأُس الطبيعي", "LN": "اللوغاريتم الطبيعي",
           "LOG10": "اللوغاريتم العشري", "STDEV": "الانحراف المعياري للعيّنة", "STDEVP": "الانحراف المعياري للمجتمع",
           "VAR": "التباين للعيّنة", "VAR.P": "التباين للمجتمع", "PEARSON": "معامل ارتباط بيرسون",
           "RSQ": "معامل التحديد", "SLOPE": "ميل الخط", "INTERCEPT": "تقاطع الخط", "STEYX": "خطأ معاينة Regression",
           "LINEST": "انحدار خطي كامل", "TREND": "اتجاه مستقبلي", "GROWTH": "نمو أُسّي", "PROB": "احتمال مدى",
           "DAYS": "عدد الأيام", "WEEKDAY": "يوم الأسبوع", "WEEKNUM": "رقم الأسبوع", "TIME": "بناء وقت",
           "HOUR": "الساعة", "MINUTE": "الدقائق", "SECOND": "الثواني", "AMORDEGRC": "إهلاك فرنسي",
           "TBILLPRICE": "سعر أذينة الخزانة", "YIELDDISC": "عائد الخصم", "DOLLARDE": "كسر لعشري",
           "DOLLARFR": "عشري لكسر", "EFFECT": "المعدل الفعلي", "NOMINAL": "المعدل الاسمي",
           "MOD": "باقي القسمة", "SIGN": "الإشارة", "PRODUCT": "الجداء", "SUMX2MY2": "مجموع فارق المربعات"}


SPILL = set("""UNIQUE XLOOKUP XMATCH LOOKUP FILTER SORT SORTBY SORTBYWHERE UNIQUE RANDOMIZE RANDARRAY SEQUENCE SINGLE
TAKE DROP TOCOL TOROW WRAPROWS WRAPCOLS VSTACK HSTACK CHOOSECOLS CHOOSEROWS GROUPBY PIVOTBY BYROW BYCOL MAP
REDUCE SCAN MAKEARRAY ISOMITTED LAMBDA LET TEXTSPLIT TEXTBEFORE TEXTAFTER MATCHALL ARRAYTOTEXT VALUETOTEXT
FORMULA.FIND ARRAYSPLIT ARRAYROWTOTEXT ARRAYCOLTOTEXT INDEX TRANSPOSE MMULT SORTBY CHOOSE""".split())

VERB_AR = {"Returns":"يرجع","Calculated":"يُحسب","Calculates":"يحسب","Estimates":"يقدّر","Counts":"يعدّ",
 "Converts":"يحوّل","Tests":"يختبر","Finds":"يحدّد موقع","Formats":"ينسّق","Removes":"يزيل","Checks":"يفحص",
 "Replaces":"يستبدل","Adds":"يضيف","Changes":"يغيّر","Creates":"ينشئ","Concatenates":"يوالي بين","Rounds":"يقرّب",
 "Multiplies":"يضرب","Divides":"يقسم","Raises":"يرفع إلى","Reverses":"يعكس","Sorts":"يرتّب","Filters":"يصفّّي",
 "Searches":"يبحث في","Looks":"يبحث في","Verifies":"يتحقق من","Truncates":"يبتر","Pads":"يحشو","Splits":"يقسّم",
 "Joins":"يجمع","Extracts":"يستخرج","Translates":"يترجم","Encodes":"يُرمّز","Displays":"يعرض","Determines":"يحدّد",
 "Puts":"يضع","Copies":"ينسخ","Inserts":"يُدخل","Deletes":"يحذف","Compares":"يقارن","Produces":"ينتج",
 "Rearranges":"يعيد ترتيب","Reorders":"يعيد ترتيب","Lists":"يسرد","Gives":"يعطي","Interprets":"يفسّر",
 "Applies":"يطبّق","Evaluates":"يقيّم","Returns all":"يرجع كل","Returns a":"يرجع","Returns the":"يرجع ال"}


# --- Arabic drafting ------------------------------------------------------------
# The lexicon and the drafting rules live in tools/seedgen/arlex.py: it translates word-by-word
# against a controlled dictionary and refuses to ship half-translated text (in that case the clean
# English summary is kept and the row stays flagged for review). `AR_SUMMARY` below is the curated
# layer that always wins over a draft.
from arlex import draft as _ar_draft, MISSING as _AR_MISSING       # noqa: E402


def ar_draft(en):
    return _ar_draft(en)


def split_name(name):
    """'LEFT, LEFTB' -> ['LEFT', 'LEFTB']  (Excel double-byte aliases are separate entries)."""
    parts = [p.strip() for p in name.split(",")]
    return [p for p in parts if re.match(r"^[A-Za-z][A-Za-z0-9_.]{0,23}$", p)]



HTML_SRC = os.path.join(ROOT, "tools", "vendor", "probe_ok.html")


def load_items():
    """Return {ms_section_key: [{name, slug, en, since}]} parsed from the *raw* Microsoft page.

    The earlier hand-written JSON was generated row-by-row and silently swallowed rows whose
    cell contained extra markup, which is how UNIQUE / TRIMRANGE / SEQUENCE / PERCENTOF /
    GROUPBY / PIVOTBY / STOCKHISTORY / the REGEX trio / TEXTSPLIT neighbours were lost.
    Anchors are the only reliable atom: every official entry is
        <td><a href="functions/<slug>-function" ...>NAME</a></td>\n<td>summary</td>
    so we scan anchors and read the following <td> as the summary.
    """
    if not os.path.exists(HTML_SRC):
        return None
    html = open(HTML_SRC, encoding="utf-8", errors="ignore").read()
    heads = [(m.start(), re.sub(r"[^a-z0-9-]", "", re.sub(r"<[^>]+>", "", m.group(1)).lower().replace(" ", "-").strip(":")))
             for m in re.finditer(r"<h2[^>]*>(.*?)</h2>", html, re.S)]
    # same anchors, but with the printed heading kept for the audit trail (readable, not slugged)
    heads_raw = [(m.start(), re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", m.group(1))).strip())
                 for m in re.finditer(r"<h2[^>]*>(.*?)</h2>", html, re.S)]
    wanted = {c[1] for c in CATS if c[1]} | {k for k, *_ in [(c[1],) for c in CATS] if k}
    def sect_of(pos):
        cur = None
        for p, t in heads:
            if p < pos: cur = t
            else: break
        return cur
    out, raw_names = {}, []
    off_topic = []                                   # anchors outside the taxonomy, with the <h2> they sit under
    for m in re.finditer(r'<td><a href="functions/([a-z0-9._-]+)" data-linktype="relative-path">(.*?)</a>', html, re.S):
        sec = sect_of(m.start())
        if sec not in wanted:                       # "compatibility" -> "compatibility-functions"
            if sec + "-functions" in wanted: sec = sec + "-functions"
            else:
                label = next((t for p2, t in reversed(heads_raw) if p2 < m.start()), "")
                for nm in split_name(re.sub(r"<[^>]+>", "", m.group(2)).strip()) or [m.group(2)]:
                    off_topic.append({"name": nm.upper().strip(), "msSlug": m.group(1),
                                      "section": label or sec or "unsectioned"})
                continue
        tail = html[m.end():m.end() + 900]
        mt = re.search(r"</td>\s*<td>(.*?)</td>", tail, re.S)
        summary = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", mt.group(1))).strip() if mt else ""
        summary = re.sub(r"\s+", " ", summary).strip(" .") + "."
        msince = re.search(r"\((\d{4})\)", summary) or re.search(r"\((\d{4})\)", m.group(2))
        _names = split_name(re.sub(r"<[^>]+>", "", m.group(2)).strip().rstrip("()")) or [re.sub(r"<[^>]+>", "", m.group(2)).strip()]
        for nm in _names:
            raw_names.append((sec, m.group(1), m.group(2)))
            slug = m.group(1)[:-len("-function")] if m.group(1).endswith("-function") else m.group(1)
            out.setdefault(sec, []).append({"name": nm.upper(), "slug": slug, "en": summary,
                                            "since": msince.group(1) if msince else None})
    # Microsoft lists N() and T() in Information / Text *without* a hyperlink, so an anchor scan
    # cannot see them: add them from the same page's table text (verified manually, kept in ONE
    # place — this block used to be pasted twice, which is harmless for the dedupe below but made
    # the intent impossible to read).
    for nm, slug, en, key in (("N", "n", "Returns the number value specified by an argument.", "information-functions"),
                              ("T", "t", "If the value is text, returns the value; otherwise returns empty text.", "text-functions")):
        out.setdefault(key, []).append({"name": nm, "slug": slug, "en": en, "since": None})
    out["__off_topic__"] = off_topic
    # dedupe by slug+name keeping first occurrence (the audit list is not a category — skip it)
    for sec, items in ((k, v) for k, v in out.items() if not k.startswith("__")):
        seen, kept = set(), []
        for it in items:
            k = (it["name"], it["slug"])
            if k in seen: continue
            seen.add(k); kept.append(it)
        out[sec] = kept
    return out


ENGINE_LIST_CMD = ["node", "-e",
    "const E=require(process.argv[1]);console.log(Object.keys(E.F).join('\\n'))",
    os.path.join(ROOT, "engine", "excelEngine.cjs")]


# Legacy / dotted spellings Excel still accepts. The engine stores one implementation per
# modern name (NORM.S.INV, CEILING.MATH, VAR.S, CHISQ.TEST, ...), so coverage must follow suit.
LEGACY_ALIAS = {
    "NORMSDIST": "NORM.S.DIST", "NORMSINV": "NORM.S.INV", "NORMDIST": "NORM.DIST",
    "NORMINV": "NORM.INV", "LOGNORMDIST": "LOGNORM.DIST", "LOGNORMINV": "LOGNORM.INV",
    "BETADIST": "BETA.DIST", "BETAINV": "BETA.INV", "CHIDIST": "CHISQ.DIST.RT",
    "CHIINV": "CHISQ.INV.RT", "CHITEST": "CHISQ.TEST", "EXPONDIST": "EXPON.DIST",
    "FDIST": "F.DIST.RT", "FINV": "F.INV.RT", "FTEST": "F.TEST", "GAMMADIST": "GAMMA.DIST",
    "GAMMAINV": "GAMMA.INV", "HYPGEOMDIST": "HYPGEOM.DIST", "NEGBINOMDIST": "NEGBINOM.DIST",
    "POISSON": "POISSON.DIST", "TDIST": "T.DIST", "TINV": "T.INV", "TTEST": "T.TEST",
    "ZTEST": "Z.TEST", "COVAR": "COVARIANCE.P", "CRITBINOM": "BINOM.INV", "MODE": "MODE.SNGL",
    "RANK": "RANK.EQ", "PERCENTRANK": "PERCENTRANK.INC", "QUARTILE": "QUARTILE.INC",
    "PERCENTILE": "PERCENTILE.INC", "CEILINGPRECISE": "CEILING.MATH", "FLOORPRECISE": "FLOOR.MATH",
    "STDEV": "STDEV.S", "STDEVP": "STDEV.P", "VAR": "VAR.S", "VARP": "VAR.P",
    "LEFTB": "LEFT", "RIGHTB": "RIGHT", "MIDB": "MID", "LENB": "LEN", "DBCS": "LEN",
    "REPLACEB": "REPLACE", "SEARCHB": "SEARCH", "FIND B": "FINDB", "BAHTTEXT": "TEXT",
    "ASC": "UNICODE", "DOLLAR": "TEXT", "FIXED": "TEXT", "NUMBERVALUE": "VALUE",
    "FORMULA.FIND": "FIND", "RANDBETWEEN": "RANDBETWEEN", "ISOMITTED": "ISOMITTED",
    "CONFIDENCE": "CONFIDENCE.NORM", "FVSCHEDULE": "FV", "ISPMT": "PMT",
    "CUMIPMT": "CUMIPMT", "MDETERM": "MDETERM", "MINVERSE": "MINVERSE", "MMULT": "MMULT",
}


# Hand-written Arabic summaries for rows the machine drafter cannot produce (the very common
# functions and the newest ones, whose English text is too terse or too new to translate
# word-for-word). Anything listed here is marked machineTranslated=False by build() and
# tools/tests/catalog.test.mjs fails if a function ever ends up with an empty Arabic summary —
# a half-translated Arabic page is exactly what this academy promised not to ship.
AR_SUMMARY = {
    "CHOOSE": "يختار قيمة من قائمة القيم بحسب رقمها التسلسلي.",
    "CONCAT": "يوحّد النصوص القادمة من نطاقات أو سلاسل متعددة، دون فاصل أو خيارات تجاهل الفراغات.",
    "CUBESET": "يعرّف مجموعة محسوبة من الأعضاء بإرسال تعبير مجموعة إلى التكعيبي على الخادم، ثم يعيدها إلى Excel.",
    "DETECTLANGUAGE": "يتعرّف على لغة النص المُعطى.",
    "DROP": "يستبعد عددًا محددًا من الصفوف أو الأعمدة من بداية المصفوفة أو من نهايتها.",
    "EXPAND": "يوسّع المصفوفة أو يملؤها حتى أبعاد الصفوف والأعمدة المحددة.",
    "GROUPBY": "يجمّع البيانات ويرتّبها ويصفّيها بحسب الحقول التي تحدّدها.",
    "HSTACK": "يلحق المصفوفات أفقيًّا وبتتابعها ليعيد مصفوفة أكبر.",
    "IF": "يختبر شرطًا منطقيًا ويعيد قيمة عند تحقّقه وقيمة أخرى عند عدم تحقّقه.",
    "INDEX": "يعيد قيمة من نطاق أو مصفوفة باستخدام رقم الموقع (الفهرس).",
    "LAMBDA": "ينشئ دوال مخصّصة قابلة لإعادة الاستخدام ويستدعيها باسم معروف.",
    "LET": "يمنح أسماءً لنتائج الحسابات داخل الصيغة لتبسيطها وتسريعها.",
    "PERCENTOF": "يجمع قيم مجموعة فرعية ثم يقسمها على مجموع القيم كلها.",
    "PIVOTBY": "يجمّع البيانات ويرتّبها ويصفّيها بحسب حقول الصفوف والأعمدة التي تحدّدها.",
    "PROPER": "يحوّل الحرف الأول من كل كلمة إلى حرف كبير.",
    "REDUCE": "يختزل المصفوفة إلى قيمة تراكمية بتطبيق LAMBDA على كل عنصر.",
    "REPT": "يكرّر النصّ عددًا محددًا من المرات.",
    "RTD": "يسترجع البيانات الآنية من برنامج يدعم أتمتة COM.",
    "SCAN": "يمسح المصفوفة بتطبيق LAMBDA على كل عنصر ويعيد مصفوفة بالقيم التراكمية الوسيطة.",
    "SEQUENCE": "ينشئ قائمة بأرقام متتابعة داخل مصفوفة، مثل ١، ٢، ٣، ٤.",
    "STOCKHISTORY": "يسترجع البيانات التاريخية عن أداة مالية.",
    "SUBSTITUTE": "يستبدل نصًا قديمًا بنص جديد داخل السلسلة النصية.",
    "TEXTJOIN": "يوحّد النصوص من نطاقات أو سلاسل متعددة مع فاصل اختياري وخيار تجاهل الفراغات.",
    "TRIMRANGE": "يمسح من حواف النطاق أو المصفوفة حتى يجد أول خلية غير فارغة، ثم يستبعد صفوف أو أعمدة الفراغات.",
    "VSTACK": "يلحق المصفوفات رأسيًّا وبتتابعها ليعيد مصفوفة أكبر.",
    "WRAPCOLS": "يلفّ القيم المعطاة في أعمدة بعد عدد محدد من العناصر.",
    "WRAPROWS": "يلفّ القيم المعطاة في صفوف بعد عدد محدد من العناصر.",
}


def engine_names():
    """Names the bundled simulator actually evaluates (engine/excelEngine.cjs exports F)."""
    try:
        out = subprocess.run(ENGINE_LIST_CMD, capture_output=True, text=True, timeout=60).stdout
    except Exception:
        return set()
    return {l.strip().upper() for l in out.splitlines() if l.strip()}


def build():
    src = load_items()
    off_topic = []
    if src is None:
        src = json.load(open(SRC, encoding="utf-8"))
        src = {k: v["items"] for k, v in src.items()}
    else:
        off_topic = src.pop("__off_topic__", [])
        src = {k: {"items": v, "title": k} for k, v in src.items()}
    funcs, seen = {}, {}
    for mskey, block in src.items():
        if mskey in SKIP:
            continue
        cid = MS_TO_ID.get(mskey, "compat")
        for it in block["items"] if isinstance(block, dict) else block:
            for nm in split_name(it["name"]):
                if nm in seen:
                    continue
                if nm in L1 or nm in L1_EXTRA and cid != "engineering": lvl = 1
                elif nm in L3_MODERN: lvl = 3
                elif nm in L3 or cid in ("cube", "web") or cid == "engineering": lvl = 3 if cid in ("cube", "web") else 2
                elif re.search(r"(\.(DIST|INV|TEST|RT|2T)$)|^(BESSEL|ERF|FISHER|GAUSS|PHI|PEARSON|RSQ|SKEW|KURT|TRIMMEAN|COVARIANCE|HYPGEOM|CHISQ|LINEST|LOGEST|TREND|GROWTH|FORECAST\.ETS|PERCENTILE\.EXC|QUARTILE\.EXC|ACCRINT|COUP|ODD|PRICE|PRICEDISC|PRICEMAT|YIELD|DISC|INTRATE|RECEIVED|TBILL|DURATION|MDURATION|XIRR|XNPV|MIRR|EFFECT|NOMINAL|PDURATION|RRI|VDB|MMULT|MINVERSE|MDETERM|SERIESSUM)", nm):
                    lvl = 3
                elif nm in L2_SPILL: lvl = 2
                else: lvl = LEVEL_DEFAULT.get(cid, 2)
                is_dyn = nm in SPILL
                ar, machine = ar_draft(it["en"])
                if nm in AR_SUMMARY:                      # curated beats drafted
                    ar, machine = AR_SUMMARY[nm], False
                rec = {
                    "id": nm.lower().replace(".", "-").replace("!", "bang").replace("?", "q"),
                    "name": nm, "nameAr": AR_NAME.get(nm, ""),
                    "canonicalCategory": cid,
                    "categories": ([cid] + (["dynamic"] if is_dyn and cid != "dynamic" else [])),
                    "level": lvl,
                    # `levelExtra` lists further levels the function is taught at (its
                    # advanced spellings), so `levels` is the union and never random.
                    "levelExtra": sorted({x for x in [level_override(nm, cid)] if x and x != lvl}),
                    "levels": sorted({lvl} | ({lvl - 1} if lvl > 1 else set()) | ({lvl + 1} if lvl < 3 else set())
                                     | {x for x in [level_override(nm, cid)] if x}),
                    "since": it.get("since") or None,
                    "isDynamicArray": bool(is_dyn),
                    "isPreview": False,
                    "summaryEn": it["en"], "summaryAr": ar, "machineTranslated": bool(machine),
                    "msSlug": it["slug"], "msUrl": f"https://support.microsoft.com/en-us/excel/functions/{it['slug']}-function",
                    "tags": sorted(set(TAGS.get(cid, []) + TAGS.get("dynamic" if is_dyn and cid != "dynamic" else cid, [])[:0])),
                    "hasContent": False,
                }
                if nm in ("REGEXTEST", "REGEXEXTRACT", "REGEXREPLACE", "TRANSLATE", "DETECTLANGUAGE",
                          "ARRAYTOTEXT", "GROUPBY", "PIVOTBY", "ARRAYSPLIT", "ARRAYROWTOTEXT", "ARRAYCOLTOTEXT"):
                    rec["isPreview"] = True
                funcs[rec["id"]] = rec
                seen[nm] = cid
    cats = []
    for c in CATS:
        cid, mskey, emoji, color, ar, ardesc, endesc = c
        members = [f for f in funcs.values() if cid in f["categories"]]
        cats.append({"id": cid, "emoji": emoji, "color": color, "nameAr": ar, "nameEn": MS_TITLE.get(mskey, (src.get(mskey) or {}).get("title", "Dynamic arrays") if isinstance(src.get(mskey), dict) else "Dynamic arrays"),
                     "descAr": ardesc, "descEn": endesc,
                     "msAnchor": f"https://support.microsoft.com/en-us/excel/excel-functions-by-category#{mskey}" if mskey else None,
                     "count": len(members), "isOfficialCategory": mskey is not None,
                     "levelCounts": {str(k): sum(1 for m in members if m["level"] == k) for k in (1, 2, 3)},
                     "functionIds": [m["id"] for m in members]})
    ENG = engine_names()
    EXTERNAL = {
        "GETPIVOTDATA": "يتطلب جدولاً محورياً حياً في المصنف.",
        "RTD": "يتطلب خادماً real-time data خارجياً.",
        "INFO": "تعتمد على بيئة Excel، لا تتوفر في المحاكي.",
        "IMAGE": "تُحمّل الصورة من الإنترنت، وهذا غير متاح في وضع عدم الاتصال.",
        "STOCKHISTORY": "تحتاج اتصالاً ببيانات الأسهم من Microsoft.",
        "PERCENTOF": "لم تصل هذه الدالة إلى نسخة المحاكي بعد — استخدم SUM/SUMPRODUCT.",
        "AMORDEGRC": "حساب إهلاك فرنسي معقد، غير مُطبَّق في المحاكي.",
        "AMORLINC": "حساب إهلاك فرنسي معقد، غير مُطبَّق في المحاكي.",
        "WEBSERVICE": "يتطلب اتصالاً بالشبكة (محظور في وضع عدم الاتصال).",
        "FILTERXML": "يتطلب اتصالاً بالشبكة لتحليل XML خارجي.",
        "ENCODEURL": "يتطلب اتصالاً بالشبكة.",
        "RANDBETWEEN": "قيمة عشوائية: لا يمكن تثبيت إجابة مُتوقَّعة لها.",
    }
    for f in funcs.values():
        n = f["name"].upper()
        cand = {n, n.replace(".", "_"), LEGACY_ALIAS.get(n, n), LEGACY_ALIAS.get(n, n).replace(".", "_")}
        hit = sorted(cand & ENG)
        f["supported"] = bool(hit)
        # Record WHICH engine key answers to this name: `supported` is otherwise an unexplained
        # boolean, and tools/tests/catalog.test.mjs can re-verify it against the engine itself.
        if hit:
            f["engineName"] = hit[0]
        if not f["supported"]:
            f["unsupportedReasonAr"] = EXTERNAL.get(f["name"], "لم تُنفَّذ بعد في محرك المحاكي؛ أضفها من لوحة التحكم عند الحاجة.")
            f["unsupportedReasonEn"] = ("Needs live Excel/online data, so the offline simulator cannot evaluate it."
                                        if f["name"] in EXTERNAL else
                                        "Not implemented in the bundled simulator engine yet.")
    total = len(funcs)
    covered = sum(1 for f in funcs.values() if f["hasContent"])
    import datetime, os as _os
    # freshness = mtime of the raw page we scraped (not "today"): that is the honest date of the
    # snapshot, and it is what drives the "catalog is stale" warning in the CMS.
    _raw = os.path.join(HERE, "..", "vendor", "probe_ok.html")
    fetched = datetime.datetime.fromtimestamp(_os.path.getmtime(_raw), datetime.timezone.utc).strftime("%Y-%m-%d") if _os.path.exists(_raw) else "unknown"
    return {"version": "1.0.0", "source": f"Microsoft Support - Excel functions (by category), fetched {fetched}",
            "fetchedAt": fetched,
            "sourceUrl": "https://support.microsoft.com/en-us/excel/excel-functions-by-category",
            "totalFunctions": total, "coveredFunctions": covered,
            "simulatorSupported": sum(1 for f in funcs.values() if f["supported"]),
            "simulatorCoverage": round(100.0 * sum(1 for f in funcs.values() if f["supported"]) / max(1, total), 1),
            "note": "13 official categories + Dynamic arrays view",
            # Audit trail for "did the scrape miss anything?": every function-name anchor on the
            # official page is either in `functions` or named here with the heading it lives under
            # (add-in / XLL automation functions are deliberately not part of the taxonomy).
            # tools/tests/catalog.test.mjs fails the build if the two sets stop covering the page.
            "pageAnchors": total + len({o["name"] for o in off_topic} - set(seen)),
            "excludedFromTaxonomy": sorted(
                [{"name": o["name"], "msSlug": o["msSlug"], "msUrl": f"https://support.microsoft.com/en-us/excel/functions/{o['msSlug']}",
                  "sectionEn": o["section"],
                  "whyEn": 'listed by Microsoft under "%s" — installed with an add-in, not an Excel worksheet function' % o["section"],
                  "whyAr": 'مدرجة في صفحة مايكروسوفت تحت «%s» — تأتي مع add-in وليست من دوال أوراق Excel' % o["section"],
                  "implemented": o["name"] in ENG}
                 for o in off_topic if o["name"] not in seen],
                key=lambda x: x["name"]),
            "categories": cats, "functions": [funcs[k] for k in sorted(funcs)]}


if __name__ == "__main__":
    out = build()
    dst = os.path.join(ROOT, "data", "functions", "catalog.json")
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    json.dump(out, open(dst, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"catalog: {out['totalFunctions']} functions across {len(out['categories'])} categories")
    for c in out["categories"]:
        print(f"  {c['emoji']} {c['id']:11s} {c['count']:3d}  L1={c['levelCounts']['1']:3d} L2={c['levelCounts']['2']:3d} L3={c['levelCounts']['3']:3d}  {c['nameAr']}")
    print("untranslated (auto gloss):", sum(1 for f in out['functions'] if f['machineTranslated']))
