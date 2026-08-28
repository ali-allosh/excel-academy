# -*- coding: utf-8 -*-
"""Single source of truth for the sample datasets used by lessons, exercises and the
in-app Excel simulator. Derived columns are computed here (Excel-style rounding) so the
seed JSON, the JS engine goldens and the generated .xlsx files can never disagree.

Run:  python3 tools/seedgen/ds.py      -> data/datasets/index.json
"""
import json, math, os


def xr(x, nd=10):
    """Excel ROUND: half away from zero (mirrors xlRound() in engine.js)."""
    if x is None or (isinstance(x, float) and (math.isnan(x) or math.isinf(x))):
        return x
    f = 10 ** nd
    y = x * f
    y = math.floor(y + 0.5) if y >= 0 else math.ceil(y - 0.5)
    return y / f


def r2(x):
    v = xr(x, 2)
    return int(v) if abs(v - round(v)) < 1e-9 else round(v, 2)


DEFS = {}


def register(ds_id, en, ar, den, dar, scenario, coldefs, rows, derived=None, asof=None):
    cols = []
    for c in coldefs:
        d = {"k": c[0], "ar": c[1], "en": c[2], "t": c[3]}
        if len(c) > 4:
            d["fmt"] = c[4]
        cols.append(d)
    body = []
    for r in rows:
        assert len(r) == len(cols), f"{ds_id}: row {r} has {len(r)} cells, expected {len(cols)}"
        body.append([None if v == "" else v for v in r])
    out = {"id": ds_id, "en": en, "ar": ar, "desc_en": den, "desc_ar": dar,
           "scenario": scenario, "cols": cols, "rows": body,
           "derived": derived or [], "firstDataRow": 2, "headerRow": 1}
    if asof:
        out["asOf"] = asof
    DEFS[ds_id] = out


def parse(text, sep="|"):
    return [line.split(sep) for line in text.strip().split("\n")]


# 1) PAYROLL / TIMESHEET -----------------------------------------------------
PC = [("EmployeeID", "معرف الموظف", "Employee ID", "text"), ("Name", "الموظف", "Employee", "text"),
      ("Department", "القسم", "Department", "text"), ("Grade", "الدرجة", "Grade", "text"),
      ("BaseSalary", "الراتب الأساسي", "Base salary", "num", "SAR"), ("Date", "التاريخ", "Date", "date"),
      ("TimeIn", "بداية الدوام", "Time in", "time"), ("TimeOut", "نهاية الدوام", "Time out", "time"),
      ("StandardHours", "ساعات العمل", "Standard hours", "num"), ("HoursWorked", "الساعات الفعلية", "Hours worked", "num2"),
      ("NightHours", "ساعات ليلية", "Night hours", "num"), ("HoursPaid", "الساعات المدفوعة", "Hours paid", "num2"),
      ("OTHours", "ساعات إضافية", "OT hours", "num2"), ("OTRate", "معامل الإضافي", "OT multiplier", "num"),
      ("OTPay", "بدل الإضافي", "OT pay", "num", "SAR"), ("TaxRate", "نسبة الضريبة", "Tax rate", "pct"),
      ("TaxDeducted", "الضريبة المقتطعة", "Tax deducted", "num", "SAR"), ("NetPay", "الصافي المستحق", "Net pay", "num", "SAR"),
      ("Status", "الحالة", "Status", "text")]

_raw = parse("""
E-101|أحمد الغامدي|Operations|L3|9500|45306|8.35|17.07|8.0|1.5|1.5
E-102|سارة الحربي|Finance|L4|12000|45306|8.02|18.40|8.0|0.0|1.5
E-103|خالد العتيبي|Operations|L2|7200|45307|7.55|16.10|8.0|2.25|1.5
E-104|منى الشهري|HR|L3|8800|45307|8.00|16.02|8.0|0.0|1.5
E-105|فهد القحطاني|IT|L4|13500|45308|9.10|19.35|8.0|3.0|1.75
E-106|نورة السبيعي|Finance|L2|6900|45308|7.45|15.20|8.0|1.0|1.5
E-107|عبدالله الدوسري|Operations|L4|11000|45309|8.20|20.05|8.0|4.5|1.75
E-108|ريم الزهراني|HR|L2|6400|45309|12.00|17.45|8.0|0.75|1.5
E-109|ماجد المطيري|IT|L3|10200|45310|8.05|17.35|8.0|0.5|1.5
E-110|لمى العمري|Finance|L3|9100|45310|7.58|16.42|8.0|1.75|1.5
""")
STATUS = {0: "Active", 1: "Active", 2: "Active", 3: "Active", 4: "Active",
          5: "Active", 6: "OnLeave", 7: "Terminated", 8: "Active", 9: "Active"}
rows = []
for i, f in enumerate(_raw):
    eid, name, dept, grade, base, date, tin, tout, sh, night, otr = f
    base, date, tin, tout, sh, night, otr = map(float, (base, date, tin, tout, sh, night, otr))
    # hours worked rounded to the nearest 5 minutes  ==  MROUND(MOD(out-in,1),1/288)*288/288
    hrs = r2(xr((tout - tin) * 288, 0) / 288)
    paid = r2(hrs + 0.25 * night)          # night hours earn a 25% bonus
    ot = r2(max(0.0, paid - sh))
    otp = r2(base / sh * ot * otr)
    gross = r2(base + otp)
    taxrate = {"L2": 0.18, "L3": 0.22, "L4": 0.25}[grade] if grade != "L1" else 0.15
    tax = r2(gross * taxrate)
    rows.append([eid, name, dept, grade, base, date, tin, tout, sh, hrs, night, paid, ot, otr, otp,
                 taxrate, tax, r2(gross - tax), STATUS[i]])
register("payroll", "Monthly Payroll & Timesheet", "الرواتب والكشوف الشهرية",
         "Employee timesheet: hours rounded to 5-minute blocks, night-shift bonus hours, overtime, "
         "tax withholding and net pay. Modeled on the ExcelIsFun comprehensive payroll example.",
         "كشف رواتب واقعي: ساعات مُقرّبة لخمس دقائق، بدل ساعات ليلية، عمل إضافي، اقتطاع ضريبي وصافٍ مستحق — مستوحى من مثال الرواتب الشامل في ExcelIsFun.",
         "financial", PC, rows,
         ["HoursWorked", "HoursPaid", "OTHours", "OTPay", "TaxDeducted", "NetPay"])

# 2) SALES -------------------------------------------------------------------
SC = [("OrderID", "رقم الطلب", "Order #", "text"), ("Date", "التاريخ", "Date", "date"),
      ("Region", "المنطقة", "Region", "text"), ("Product", "المنتج", "Product", "text"),
      ("Rep", "المندوب", "Sales rep", "text"), ("Qty", "الكمية", "Qty", "num"),
      ("UnitPrice", "سعر الوحدة", "Unit price", "num", "SAR"), ("Amount", "الإجمالي", "Amount", "num", "SAR"),
      ("Cost", "التكلفة", "Cost", "num", "SAR"), ("Margin", "الهامش", "Margin", "pct"),
      ("Channel", "القناة", "Channel", "text")]
sales = []
for f in parse("""
S-1001|45292|Central|Laptop|Nadia|3|3200|Online
S-1002|45293|Western|Mouse|Faisal|40|55|Retail
S-1003|45295|Central|Monitor|Nadia|6|900|Online
S-1004|45297|Northern|Laptop|Omar|1|3200|Retail
S-1005|45299|Western|Keyboard|Faisal|25|180|Online
S-1006|45301|Central|Monitor|Layla|9|900|Corporate
S-1007|45303|Southern|Mouse|Omar|60|55|Retail
S-1008|45305|Northern|Laptop|Nadia|2|3200|Corporate
S-1009|45307|Western|Keyboard|Layla|12|180|Online
S-1010|45309|Central|Laptop|Faisal|4|3200|Corporate
S-1011|45311|Southern|Monitor|Omar|3|900|Retail
S-1012|45313|Northern|Mouse|Layla|35|55|Online
"""):
    oid, date, region, prod, rep, qty, price, chan = f
    amt = r2(float(qty) * float(price)); cost = r2(amt * 0.72)
    sales.append([oid, float(date), region, prod, rep, float(qty), float(price), amt, cost,
                  r2((amt - cost) / amt), chan])
register("sales", "Sales Transactions 2025", "عمليات مبيعات 2025",
         "Twelve orders across four regions, five reps, four products and three channels; margin derived from a 72% cost ratio.",
         "اثنا عشر طلباً عبر أربع مناطق وخمسة مندوبين وأربعة منتجات وثلاث قنوات؛ الهامش مشتق من نسبة تكلفة 72%.",
         "analytical", SC, sales, ["Amount", "Cost", "Margin"])

# 3) HR MASTER ---------------------------------------------------------------
EC = [("Name", "الاسم", "Employee", "text"), ("Department", "القسم", "Department", "text"),
      ("HireDate", "تاريخ التعيين", "Hire date", "date"), ("Salary", "الراتب", "Salary", "num", "SAR"),
      ("Status", "الحالة", "Status", "text"), ("Years", "سنوات الخدمة", "Years of service", "num2"),
      ("VacationBalance", "رصيد الإجازات", "Vacation days", "num"), ("Bonus", "المنحة السنوية", "Annual bonus", "num", "SAR")]
ASOF = 45658.0
hr = []
for f in parse("""
Ahmed Al-Ghamdi|Operations|43129|9500|Active
Sara Al-Harbi|Finance|41800|12000|Active
Khaled Al-Otaibi|Operations|44900|7200|Active
Mona Al-Shehri|HR|42450|8800|Active
Fahad Al-Qahtani|IT|45650|13500|Active
Noura Al-Subaie|Finance|44000|6900|OnLeave
Abdullah Al-Dosari|Operations|40900|11000|Active
Reem Al-Zahrani|HR|45200|6400|Terminated
Majed Al-Mutairi|IT|43600|10200|Active
Lama Al-Amri|Finance|44500|9100|Active
"""):
    name, dept, hire, sal, st = f
    hire, sal = float(hire), float(sal)
    y = xr((ASOF - hire) / 365.25, 2)
    vac = 0 if st == "Terminated" else r2(21 + min(9, math.floor(y)))
    bon = r2(sal * 0.10) if (y >= 3 and st == "Active") else 0
    hr.append([name, dept, hire, sal, st, y, vac, bon])
register("employees", "HR Master Data", "البيانات الأساسية للموظفين",
         "Ten employees with hire dates as Excel serials, tenure in years, vacation entitlement (21 days + 1 per year, capped at 30) and a 10% bonus after three years.",
         "عشرة موظفين: تواريخ التعيين كقيم تسلسلية، سنوات الخدمة، رصيد الإجازات (21 يوماً + يوم عن كل سنة بحد أقصى 30) ومنحة 10% بعد ثلاث سنوات.",
         "administrative", EC, hr, ["Years", "VacationBalance", "Bonus"], ASOF)

# 4) GRADES ------------------------------------------------------------------
GC = [("Student", "الطالب", "Student", "text"), ("Section", "الشعبة", "Section", "text"),
      ("Q1", "اختبار 1", "Quiz 1", "num"), ("Q2", "اختبار 2", "Quiz 2", "num"),
      ("Q3", "اختبار 3", "Quiz 3", "num"), ("Q4", "اختبار 4", "Quiz 4", "num"),
      ("Exam", "النهائي", "Final exam", "num"), ("Best3", "مجموع أفضل 3", "Best 3 total", "num"),
      ("Weighted", "التقدير الموزون", "Weighted", "num2"), ("Letter", "التقدير", "Letter grade", "text"),
      ("Status", "الحالة", "Status", "text"), ("Rank", "الترتيب", "Rank", "num")]
EXAMS = [82, 90, 61, 95, 44, 88, 72]
gr = []
for i, f in enumerate(parse("""
Yousef|A|78|85|90|72
Dana|A|91|88|79|95
Salma|B|64|71|58|69
Tariq|A|100|94|88|97
Nawaf|B|55|62|49|58
Hessa|A|83|79|91|86
Bandar|B|70|66|74|61
""")):
    st, sec = f[0], f[1]
    qs = [float(x) for x in f[2:6]]
    best3 = sum(sorted(qs, reverse=True)[:3])
    w = r2(best3 / 3 * 0.6 + EXAMS[i] * 0.4)
    letter = "A" if w >= 90 else "B" if w >= 80 else "C" if w >= 70 else "D" if w >= 60 else "F"
    gr.append([st, sec, *qs, EXAMS[i], best3, w, letter, "Pass" if w >= 60 else "Fail", 0])
wv = [r[8] for r in gr]
gr = [r[:11] + [1 + sorted(wv, reverse=True).index(r[8])] for r in gr]
register("grades", "Student Assessment Sheet", "ورقة تقييم الطلاب",
         "Four quizzes with a drop-the-lowest rule, 60/40 weighting against the final exam, letter grade and class rank.",
         "أربعة اختبارات قصيرة مع إسقاط أقل درجة، توزيع 60/40 مع النهائي، تقدير حرفي وترتيب على مستوى الفصل.",
         "analytical", GC, gr, ["Best3", "Weighted", "Letter", "Status", "Rank"])

# 5) INVOICES ----------------------------------------------------------------
IC = [("InvoiceNo", "رقم الفاتورة", "Invoice", "text"), ("Client", "العميل", "Client", "text"),
      ("IssueDate", "تاريخ الإصدار", "Issue date", "date"), ("Amount", "المبلغ", "Amount", "num", "SAR"),
      ("TermsDays", "مدة السداد", "Terms (days)", "num"), ("VAT", "ضريبة القيمة المضافة", "VAT", "num", "SAR"),
      ("Total", "الإجمالي", "Total", "num", "SAR"), ("DueDate", "تاريخ الاستحقاق", "Due date", "date"),
      ("DaysOverdue", "أيام التأخير", "Days overdue", "num"), ("Status", "الحالة", "Status", "text"),
      ("Paid", "مدفوعة", "Paid", "text")]
TODAY = 45360.0
inv = []
for f in parse("""
INV-2201|شركة الأفق|45300|18400.00|30|No
INV-2202|Aramco Supplies|45305|9425.50|45|Yes
INV-2203|Jones Retail|45312|30110.00|30|No
INV-2204|مؤسسة النور|45318|5120.75|15|Yes
INV-2205|Cedar Trading|45321|12000.00|60|No
INV-2206|RedSea Foods|45325|4290.30|30|No
"""):
    no, client, issue, amt, terms, paid = f
    issue, amt, terms = float(issue), float(amt), float(terms)
    vat = r2(amt * 0.15); total = r2(amt + vat); due = issue + terms
    od = int(max(0, TODAY - due))
    st = "Paid" if paid == "Yes" else ("Overdue" if od > 0 else "Due soon")
    inv.append([no, client, issue, amt, terms, vat, total, due, od, st, paid])
register("invoices", "Receivables & Invoices", "الذمم المدينة والفواتير",
         "Six invoices with 15% VAT, due dates derived from payment terms, and an overdue status driven by a fixed reference date.",
         "ست فواتير بضريبة قيمة مضافة 15% وتواريخ استحقاق محسوبة من مدة السداد وحالة تأخير مبنية على تاريخ مرجعي.",
         "financial", IC, inv, ["VAT", "Total", "DueDate", "DaysOverdue", "Status"], TODAY)

# 6) LOANS -------------------------------------------------------------------
LC = [("LoanID", "رقم القرض", "Loan", "text"), ("Lender", "الجهة الممولة", "Lender", "text"),
      ("Principal", "أصل القرض", "Principal", "num", "SAR"), ("AnnualRate", "النسبة السنوية", "Annual rate", "pct"),
      ("Years", "المدة بالسنوات", "Term years", "num"), ("Nper", "عدد الأقساط", "Periods", "num"),
      ("Rate", "نسبة الفترة", "Period rate", "pct"), ("PMT", "القسط الشهري", "Monthly payment", "num", "SAR"),
      ("PeriodN", "الفترة محل التحليل", "Period #", "num"), ("IPMT", "فائدة الفترة", "Interest", "num", "SAR"),
      ("PPMT", "سداد الأصل", "Principal part", "num", "SAR")]
ln = []
for f in parse("""
L-01|Alin Bank|250000|0.084|5|12
L-02|Rajhi|180000|0.0765|3|10
L-03|SNB|420000|0.091|10|36
L-04|ANB|95000|0.102|2|8
"""):
    lid, lender, P, ar, yrs, k = f
    P, ar, yrs, k = float(P), float(ar), float(yrs), int(k)
    n = int(yrs * 12); i_ = ar / 12
    pmt = -P * i_ / (1 - (1 + i_) ** (-n))
    bal = P
    for j in range(1, k):
        bal = bal * (1 + i_) + pmt
    ip = -bal * i_
    ln.append([lid, lender, P, ar, yrs, n, r2(i_), r2(pmt), k, r2(ip), r2(pmt - ip)])
register("loans", "Loan & Annuity Schedule", "جدول القروض والدفعات",
         "Four amortizing loans: period rate, PMT and the interest/principal split for a chosen period.",
         "أربعة قروض مستهلكة: نسبة الفترة، القسط الشهري PMT وتوزيع الفائدة وأصل الدين لفترة محددة.",
         "financial", LC, ln, ["Nper", "Rate", "PMT", "IPMT", "PPMT"])

# 7) TEXT LAB ----------------------------------------------------------------
TC = [("SKU", "رمز الصنف", "SKU", "text"), ("Brand", "العلامة", "Brand", "text"),
      ("Code", "الكود", "Code", "text"), ("ColorName", "اسم اللون", "Color", "text"),
      ("Size", "المقاس", "Size", "text"), ("ColorCode", "كود اللون", "Color code", "text"),
      ("Price", "السعر", "Price", "num", "SAR"), ("Qty", "الكمية", "Qty", "num"),
      ("LineTotal", "الإجمالي", "Line total", "num", "SAR")]
PRICES = {"BR": 149.0, "GH": 289.5}
tl = []
for f in parse("""
BR-014-WHT-M|White|12
BR-027-BLK-L|Black|7
GH-101-GRN-XL|Green|3
GH-233-RED-S|Red|25
BR-005-BLU-M|Blue|9
"""):
    sku, color, q = f
    p = sku.split("-"); price = PRICES[p[0]]
    tl.append([sku, p[0], p[1], color, p[3], p[2], price, float(q), r2(price * float(q))])
register("textlab", "SKU Text Cleaning Lab", "مختبر تنظيف نصوص الأكواد",
         "Composite product codes (BRAND-CODE-COLOR-SIZE) for parsing with LEFT / MID / TEXTBEFORE / FIND / SUBSTITUTE / TEXTJOIN.",
         "أكواد منتجات مركبة (العلامة-الكود-اللون-المقاس) للتحليل باستخدام LEFT / MID / TEXTBEFORE / FIND / SUBSTITUTE / TEXTJOIN.",
         "administrative", TC, tl, ["Brand", "Code", "ColorName", "Size", "ColorCode", "LineTotal"])

# 8) INVENTORY ---------------------------------------------------------------
VC = [("ItemID", "رقم الصنف", "Item", "text"), ("Name", "الصنف", "Name", "text"),
      ("Category", "الفئة", "Category", "text"), ("Warehouse", "المستودع", "Warehouse", "text"),
      ("OnHand", "المتوفر", "On hand", "num"), ("ReorderPt", "نقطة إعادة الطلب", "Reorder point", "num"),
      ("UnitCost", "تكلفة الوحدة", "Unit cost", "num", "SAR"), ("StockValue", "قيمة المخزون", "Stock value", "num", "SAR"),
      ("Status", "الحالة", "Status", "text")]
stock = []
for f in parse("""
V-01|USB-C Cable|Accessories|JED|1200|500|6.5
V-02|24in Monitor|Displays|RUH|85|120|210
V-03|Mech Keyboard|Accessories|JED|310|150|48
V-04|14in Laptop|Computers|DMM|45|60|2650
V-05|Webcam FHD|Accessories|RUH|0|80|95
V-06|Dock Station|Computers|JED|150|90|310
V-07|Laser Printer|Computers|DMM|22|25|780
"""):
    iid, name, cat, wh, oh, rp, uc = f
    oh, rp, uc = float(oh), float(rp), float(uc)
    st = "Out" if oh == 0 else ("Reorder" if oh <= rp else "OK")
    stock.append([iid, name, cat, wh, oh, rp, uc, r2(oh * uc), st])
register("inventory", "Inventory & Stock Levels", "المخزون ومستويات الأصناف",
         "Stock on hand against reorder points, warehouse locations and inventory valuation.",
         "أرصدة المخزون مقارنة بنقطة إعادة الطلب والمستودعات وتقييم قيمة المخزون.",
         "operations", VC, stock, ["StockValue", "Status"])

# 9) HELPER TABLES -----------------------------------------------------------
register("taxrates", "Tax & Grade Lookup Tables", "جداول البحث للضرائب والدرجات",
         "Two side-by-side helper tables (grade->salary/tax/allowance and department->OT multiplier) for lookup exercises.",
         "جدولا بحث متجاوران (الدرجة→راتب/ضريبة/بدل والقسم→معامل الإضافي) لتمارين البحث.",
         "helper",
         [("Grade", "الدرجة", "Grade", "text"), ("BaseSalary", "راتب أساسي", "Base salary", "num", "SAR"),
          ("TaxRate", "نسبة الضريبة", "Tax rate", "pct"), ("Allowance", "بدل", "Allowance", "num", "SAR"),
          ("Dept", "القسم", "Department", "text"), ("Multiplier", "معامل الإضافي", "OT multiplier", "num")],
         [["L1", 5500, 0.15, 400, "Operations", 1.5], ["L2", 6800, 0.18, 500, "Finance", 1.5],
          ["L3", 9000, 0.22, 650, "HR", 1.5], ["L4", 12000, 0.25, 900, "IT", 1.75],
          ["L5", 16000, 0.28, 1200, "Executive", 2.0]])
register("gradekey", "Grading Scale", "مقياس التقديرات",
         "Ascending lower bounds for approximate lookups: VLOOKUP(...,TRUE) and XLOOKUP match modes -1 / 0.",
         "حدود دنيا تصاعدية للبحث التقريبي: VLOOKUP(...,TRUE) وأنماط المطابقة في XLOOKUP.",
         "helper",
         [("MinScore", "أدنى درجة", "Min score", "num"), ("Letter", "التقدير", "Letter", "text"),
          ("GPA", "المعدل", "GPA", "num")],
         [[0, "F", 0.0], [50, "D", 1.0], [60, "C", 2.0], [70, "B", 3.0], [85, "A", 4.0], [95, "A+", 4.0]])
register("eng", "Engineering & Cube Sandbox", "صندوق أدوات الهندسية والمكعبات",
         "A tiny grid for base/bit/engineering checks plus a mock OLAP member table for CUBE* demos.",
         "جدول صغير لمعايرة القواعد والعمليات الهندسية، مع جدول أعضاء مكعب OLAP وهمي لعرض دوال CUBE.",
         "operations",
         [("Dec", "عدد عشري", "Decimal", "num"), ("Mask", "قناع", "Mask", "num"),
          ("Member", "عضو المكعب", "Cube member", "text"), ("Measure", "المقياس", "Measure", "text"),
          ("Amount", "المبلغ", "Amount", "num", "SAR")],
         [[255, 15, "[Measures].[Sales]", "Sales", 12500], [64, 8, "[Date].[Month].&[7]", "July", 9800],
          [12, 3, "[Product].[Category].&[Displays]", "Monitors", 4200], [7, 127, "[Geography].[City].&[Jeddah]", "Jeddah", 7300]])
register("minitable", "Mini Calc Table", "جدول الحسابات الصغير",
         "A hand-sized table for beginner lessons (SUM, PRODUCT, SUMPRODUCT, AGGREGATE, ROUND) that intentionally contains a blank and a text cell.",
         "جدول صغير لدروس المبتدئين (SUM, PRODUCT, SUMPRODUCT, AGGREGATE, ROUND) ويتضمن عمداً خلية فارغة وأخرى نصية.",
         "analytical",
         [("Label", "اسم الصنف", "Label", "text"), ("Qty", "الكمية", "Qty", "num"),
          ("Rate", "السعر", "Rate", "num"), ("Flag", "مؤشر", "Flag", "text"), ("Dept", "القسم", "Dept", "text")],
         [["widget", 2, 10, "OK", "A"], ["gadget", 5, 4, "HOLD", "B"], ["bolt", 3, 20, "OK", "A"],
          ["nut", 8, 2.5, "OK", "B"], ["gear", None, 7, "n/a", "A"]])

if __name__ == "__main__":
    out = os.path.join(os.path.dirname(__file__), "..", "..", "data", "datasets", "index.json")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    json.dump(DEFS, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    for k, v in DEFS.items():
        print(f"{k:12s} {len(v['rows']):2d} rows x {len(v['cols']):2d} cols  derived={len(v['derived'])}")
