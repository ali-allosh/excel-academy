#!/usr/bin/env python3
"""Independent reference implementation of every golden metric.

This file deliberately shares NO code with engine/excelEngine.cjs: it re-derives each number
straight from data/datasets/index.json using plain Python arithmetic, so a disagreement with
the JS engine means one of the two is wrong -- that is the point of the cross-check.

Rounding follows Excel's ROUND (half away from zero), not Python's banker's rounding.

    python3 tools/tests/refcheck.py              -> all values as JSON on stdout
    python3 tools/tests/refcheck.py --key sales_sum
"""
import calendar
import datetime as dt
import json
import math
import os
import sys
from decimal import Decimal, ROUND_HALF_UP

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DS = json.load(open(os.path.join(ROOT, "data", "datasets", "index.json"), encoding="utf-8"))
EPOCH = dt.date(1899, 12, 30)               # Excel 1900 date system


# ---------------------------------------------------------------- primitives
def r(x, n=2):                              # Excel ROUND
    return float(Decimal(repr(float(x))).quantize(Decimal(1).scaleb(-n), rounding=ROUND_HALF_UP))


def r2(x):
    return r(x, 2)


def xr(x):                                  # ROUND(x,0)
    return r(x, 0)


def ser(v):
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return int(round(v))
    return (dt.date.fromisoformat(str(v)[:10]) - EPOCH).days


def eom(serial, months=0):
    d = EPOCH + dt.timedelta(days=int(serial))
    m = d.month - 1 + months
    y, mo = d.year + m // 12, m % 12 + 1
    return (dt.date(y, mo, calendar.monthrange(y, mo)[1]) - EPOCH).days


def eadd(serial, months=0):
    d = EPOCH + dt.timedelta(days=int(serial))
    m = d.month - 1 + months
    y, mo = d.year + m // 12, m % 12 + 1
    day = min(d.day, calendar.monthrange(y, mo)[1])
    return (dt.date(y, mo, day) - EPOCH).days


def col(sheet, key):
    d = DS[sheet]
    if len(key) == 1:
        i = ord(key.upper()) - 65
    else:
        keys = [c["k"] for c in d["cols"]]
        if key not in keys:
            raise SystemExit(f"refcheck: dataset {sheet!r} has no column {key!r}; known: {keys}")
        i = keys.index(key)
    return [row[i] for row in d["rows"]]


def nums(sheet, key):
    return [v for v in col(sheet, key) if isinstance(v, (int, float)) and not isinstance(v, bool)]


def median(v):
    v = sorted(v)
    h = len(v) // 2
    return float(v[h]) if len(v) % 2 else (v[h - 1] + v[h]) / 2


def pmt(rate, nper, pv, fv=0.0, typ=0):
    if rate == 0:
        return -(pv + fv) / nper
    return -(rate * (fv + pv * (1 + rate) ** nper)) / ((1 + rate * typ) * ((1 + rate) ** nper - 1))


def unique_in_order(seq):
    return list(dict.fromkeys(seq))


# ---------------------------------------------------------------- build
def build():
    o = {}

    # ---- payroll -------------------------------------------------------
    dept, base, status = col("payroll", "Department"), nums("payroll", "BaseSalary"), col("payroll", "Status")
    net, hrs, ot_pay = nums("payroll", "NetPay"), nums("payroll", "HoursWorked"), nums("payroll", "OTPay")
    grade, paid, std, ot_h = col("payroll", "Grade"), nums("payroll", "HoursPaid"), nums("payroll", "StandardHours"), nums("payroll", "OTHours")
    eid, night, otrate, taxrate = col("payroll", "EmployeeID"), nums("payroll", "NightHours"), nums("payroll", "OTRate"), nums("payroll", "TaxRate")
    tax, tin, tout = nums("payroll", "TaxDeducted"), col("payroll", "TimeIn"), col("payroll", "TimeOut")

    o["payroll_rows"] = len(DS["payroll"]["rows"])
    o["payroll_sumifs_dept"] = sum(b for b, d in zip(base, dept) if d == "Operations")
    o["payroll_sum_net"] = r2(sum(net))
    o["payroll_avg_hours_active"] = r(sum(h for h, t in zip(hrs, status) if t == "Active") / len([1 for t in status if t == "Active"]))
    o["payroll_median_net"] = r2(median(net))
    o["payroll_countifs_hours"] = len([1 for h, d in zip(hrs, dept) if h > 8.5 and d == "Operations"])
    o["payroll_xlookup_ot"] = [x for e, x in zip(eid, ot_pay) if e == "E-105"][0]
    o["payroll_indexmatch_net"] = [n for e, n in zip(eid, net) if e == "E-108"][0]
    o["payroll_maxifs_it"] = max(h for h, d, x in zip(hrs, dept, ot_h) if d == "IT" and x > 0)
    o["payroll_sumproduct_active"] = sum(b for b, t in zip(base, status) if t == "Active")
    o["payroll_sumproduct_terminated"] = r2(sum(n for n, t in zip(net, status) if t != "Active"))
    o["payroll_hoursworked_r2"] = r(hrs[0])
    o["payroll_mround_hours"] = r(xr((tout[0] - tin[0]) * 288) / 288, 5)
    table = {row[0]: row for row in DS["taxrates"]["rows"]}
    o["payroll_vlookup_rate"] = table[grade[0]][2]
    o["payroll_vlookup_allow"] = table[grade[0]][3]
    o["payroll_tax_identity"] = r2(sum(base) + sum(ot_pay) - sum(tax))
    # derived-column identities (the generator must be self-consistent)
    o["payroll_derived_hours"] = all(abs(r(xr((x - i) * 288) / 288) - h) <= 0.011 for i, x, h in zip(tin, tout, hrs))
    o["payroll_derived_paid"] = all(abs(r2(h + 0.25 * q) - p) <= 0.011 for h, q, p in zip(hrs, night, paid))
    o["payroll_derived_ot"] = all(abs(r2(max(0.0, p - s)) - x) <= 0.011 for p, s, x in zip(paid, std, ot_h))
    o["payroll_derived_otpay"] = all(abs(r2(b / s * x * m) - y) <= 0.02 for b, s, x, m, y in zip(base, std, ot_h, otrate, ot_pay))
    o["payroll_derived_tax"] = all(r2((b + y) * t) == d for b, y, t, d in zip(base, ot_pay, taxrate, tax))
    o["payroll_derived_net"] = all(r2(b + y - d) == n for b, y, d, n in zip(base, ot_pay, tax, net))

    # ---- sales ---------------------------------------------------------
    amt, region = nums("sales", "Amount"), col("sales", "Region")
    product, rep, channel = col("sales", "Product"), col("sales", "Rep"), col("sales", "Channel")
    qty, price, margin = nums("sales", "Qty"), nums("sales", "UnitPrice"), nums("sales", "Margin")
    o["sales_sum"] = sum(amt)
    o["sales_sumifs_central_laptop"] = sum(a for a, g, p in zip(amt, region, product) if g == "Central" and p == "Laptop")
    o["sales_sumifs_faisal"] = sum(a for a, x in zip(amt, rep) if x == "Faisal")
    o["sales_sumif_retail"] = sum(a for a, x in zip(amt, channel) if x == "Retail")
    o["sales_avgifs_online_margin"] = r(sum(m for m, x in zip(margin, channel) if x == "Online") / len([1 for x in channel if x == "Online"]), 4)
    o["sales_countifs_qty"] = len([1 for q, p in zip(qty, price) if q >= 4 and p > 3000])
    o["sales_large1"] = max(amt)
    o["sales_groupby"] = sorted(([g, sum(a for a, x in zip(amt, region) if x == g)] for g in unique_in_order(region)), key=lambda t: -t[1])
    o["sales_unique_reps"] = unique_in_order(rep)
    o["sales_filter_ge10000"] = len([a for a in amt if a >= 10000])
    o["sales_filter_ge5000"] = len([a for a in amt if a >= 5000])
    o["sales_filter_rows_ge10000"] = [a for a in amt if a >= 10000]
    o["sales_sumproduct_qxpr"] = sum(q * p for q, p in zip(qty, price))
    o["sales_mask_sum"] = sum(a for a in amt if a >= 10000)

    # ---- employees -----------------------------------------------------
    hire, sal, bon, edept = col("employees", "HireDate"), nums("employees", "Salary"), nums("employees", "Bonus"), col("employees", "Department")
    o["employees_edate6"] = eadd(ser(hire[0]), 6)
    hd = EPOCH + dt.timedelta(days=int(ser(hire[0])))
    ref = dt.date(2024, 12, 31)
    o["employees_datedif_y"] = (ref.year - hd.year) - ((ref.month, ref.day) < (hd.month, hd.day))
    o["employees_sumif_bonus_finance"] = sum(b for b, d in zip(bon, edept) if d == "Finance")
    o["employees_eomonth_hire6"] = eom(ser(hire[4]), 1)
    o["employees_sum_salary"] = sum(sal)

    # ---- grades --------------------------------------------------------
    g_rows = DS["grades"]["rows"]
    quiz = [[v for v in row[2:6] if isinstance(v, (int, float))] for row in g_rows]
    weighted, stat = nums("grades", "Weighted"), col("grades", "Status")
    o["grades_best3_row2"] = sum(sorted(quiz[0])[-3:])
    o["grades_rank_row2"] = 1 + len([w for w in weighted if w > weighted[0]])
    o["grades_avg_weighted"] = r(sum(weighted) / len(weighted))
    o["grades_pass"] = stat.count("Pass")
    o["grades_fail"] = stat.count("Fail")

    # ---- invoices ------------------------------------------------------
    inv_amt, inv_total = nums("invoices", "Amount"), nums("invoices", "Total")
    inv_vat = nums("invoices", "VAT")
    odays, istat, ipaid, due = nums("invoices", "DaysOverdue"), col("invoices", "Status"), col("invoices", "Paid"), col("invoices", "DueDate")
    o["invoices_vat_sum"] = r2(sum(inv_vat))
    o["invoices_vat_from_amount"] = r2(sum(inv_amt) * 0.15)
    o["invoices_overdue_total"] = r2(sum(t for t, x in zip(inv_total, istat) if x == "Overdue"))
    o["invoices_unpaid_total"] = r2(sum(t for t, p in zip(inv_total, ipaid) if p == "No"))
    o["invoices_max_overdue"] = max(odays)
    o["invoices_eomonth_maxdue"] = eom(max(ser(d) for d in due), 1)

    # ---- loans ---------------------------------------------------------
    pr, an = nums("loans", "Principal"), nums("loans", "AnnualRate")
    nper, pmt_col, kper = nums("loans", "Nper"), nums("loans", "PMT"), nums("loans", "PeriodN")
    i, n, pv = an[0] / 12, int(nper[0]), pr[0]
    pay = pmt(i, n, pv)
    o["loans_pmt"] = r2(-pay)
    bal = pv
    for _ in range(1, int(kper[0])):
        bal = bal * (1 + i) + pay
    o["loans_ipmt"] = r2(bal * i)               # shown as a positive deduction
    o["loans_ppmt"] = r2(-(pay + bal * i))      # principal repaid in that period
    o["loans_total_principal"] = sum(pr)
    o["loans_all_payments"] = r2(sum(-pmt(a / 12, int(nv), x) * int(nv) for a, nv, x in zip(an, nper, pr)))
    o["loans_nper"] = int(round(math.log(pay / (pay + i * pv)) / math.log1p(i)))
    o["loans_pmt_identity"] = all(abs(r2(pmt(a / 12, int(nv), x)) + abs(p)) <= 0.02 for a, nv, x, p in zip(an, nper, pr, pmt_col))

    # ---- inventory -----------------------------------------------------
    onhand, reorder = nums("inventory", "OnHand"), nums("inventory", "ReorderPt")
    svalue, wh = nums("inventory", "StockValue"), col("inventory", "Warehouse")
    icat, istat = col("inventory", "Category"), col("inventory", "Status")
    o["inventory_reorder_count"] = istat.count("Reorder")
    o["inventory_stock_value"] = sum(svalue)
    o["inventory_jed_value"] = sum(v for v, w in zip(svalue, wh) if w == "JED")
    o["inventory_below_reorder_value"] = sum(v for q, rp, v in zip(onhand, reorder, svalue) if q <= rp)
    o["inventory_unique_categories"] = unique_in_order(icat)

    # ---- textlab -------------------------------------------------------
    sku, brand = col("textlab", "SKU"), col("textlab", "Brand")
    price, line = nums("textlab", "Price"), nums("textlab", "LineTotal")
    o["textlab_brand_first"] = sku[0].split("-")[0]
    o["textlab_code_part"] = sku[0].split("-")[1]
    o["textlab_color_part"] = sku[0].split("-")[2]
    o["textlab_price_sum"] = r2(sum(price))
    o["textlab_line_sum"] = r2(sum(line))
    o["textlab_join_brands"] = "-".join(brand)
    o["textlab_regex_numbers"] = sum(int("".join(ch for ch in str(p) if ch.isdigit()) or 0) for p in price)

    # ---- helper tables -------------------------------------------------
    q = col("minitable", "Qty")
    qn = [v for v in q if isinstance(v, (int, float))]
    o["minitable_qty_sum"] = sum(qn)
    o["minitable_qty_count"] = len(qn)
    o["minitable_blank_count"] = len([v for v in q if v is None or v == ""])
    n0 = lambda v: v if isinstance(v, (int, float)) and not isinstance(v, bool) else 0
    o["minitable_sumproduct"] = sum(n0(a) * n0(b) for a, b in zip(col("minitable", "Qty"), col("minitable", "Rate")))
    gk = sorted(DS["gradekey"]["rows"], key=lambda row: row[0])
    band = lambda x: [row for row in gk if row[0] <= x][-1]
    o["gradekey_vlookup72"] = band(72)[1]
    o["gradekey_xlookup_neg"] = band(69.5)[1]
    o["gradekey_xlookup_pos"] = min((row for row in gk if row[0] >= 69.5), key=lambda row: row[0])[1]
    o["gradekey_match85"] = 1 + [row[0] for row in gk].index(85)
    o["percentile_check"] = r2(sorted(amt)[len(amt) // 2])
    # --- flagship exercise goldens (the seed builder looks these up by id) ---
    o["sales_unique_count"] = len(unique_in_order(rep))
    ps = DS["payroll"]["rows"]; pk = {c["k"]: i for i, c in enumerate(DS["payroll"]["cols"])}
    o["payroll_active_if_r2"] = ps[0][pk["BaseSalary"]] if ps[0][pk["Status"]] == "Active" else 0
    o["sales_sumproduct_mask"] = sum(a for a in amt if a >= 5000)
    o["sales_large1"] = max(amt)                     # highest amount == SORT desc then INDEX
    o["payroll_name_xmatch"] = 1 + [row[pk["EmployeeID"]] for row in ps].index("E-105")
    return o


def main():
    data = build()
    if "--key" in sys.argv:
        print(json.dumps(data[sys.argv[sys.argv.index("--key") + 1]], ensure_ascii=False))
        return
    print(json.dumps(data, ensure_ascii=False, indent=1, sort_keys=True))


if __name__ == "__main__":
    main()