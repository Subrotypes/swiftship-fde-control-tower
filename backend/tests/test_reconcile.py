"""Tests for Part B: all 4 exception types, Enterprise vs Standard flagging, and exact dollar math."""

from __future__ import annotations

from swiftship.reconcile import compute_financial_summary


def test_all_four_exception_types_raised(temp_db):
    _, conn = temp_db
    summary = compute_financial_summary(conn)
    types_present = {item["exception_type"] for item in summary["by_exception_type"]}
    assert types_present == {
        "SLA breach",
        "Billing overcharge",
        "Stalled shipment",
        "Orphan or conflict",
    }


def test_enterprise_vs_standard_sla_flags(temp_db):
    _, conn = temp_db
    sla_rows = conn.execute(
        "SELECT customer_tier, tier_flag, impact_usd FROM exceptions WHERE exception_type = 'SLA breach'"
    ).fetchall()
    tiers = {r["customer_tier"] for r in sla_rows}
    flags = {r["tier_flag"] for r in sla_rows}
    assert "Enterprise" in tiers and "Standard" in tiers
    assert "Enterprise SLA Breach" in flags and "Standard SLA Breach" in flags


def test_tolerance_fx_invoices_not_false_flagged(temp_db):
    _, conn = temp_db
    # ORD-1003, ORD-1017, ORD-1029 use EUR/GBP/INR within 2%/$5 tolerance -> must NOT raise Billing overcharge
    for oid in ("ORD-1003", "ORD-1017", "ORD-1029"):
        overcharges = conn.execute(
            "SELECT COUNT(*) FROM exceptions WHERE order_id = ? AND exception_type = 'Billing overcharge'",
            (oid,),
        ).fetchone()[0]
        assert overcharges == 0, f"{oid} was within tolerance and should not raise Billing overcharge"


def test_dollar_math_consistency_and_top_3_fixes(temp_db):
    _, conn = temp_db
    summary = compute_financial_summary(conn)
    kpis = summary["kpis"]

    sum_by_type = round(sum(x["total_usd"] for x in summary["by_exception_type"]), 2)
    sum_by_carrier = round(sum(x["total_usd"] for x in summary["by_carrier"]), 2)
    assert abs(kpis["total_at_risk_usd"] - sum_by_type) < 0.02
    assert abs(kpis["total_at_risk_usd"] - sum_by_carrier) < 0.02

    fixes = summary["top_3_fixes"]
    assert len(fixes) == 3
    assert fixes[0]["rank"] == 1 and fixes[1]["rank"] == 2 and fixes[2]["rank"] == 3
    assert fixes[0]["savings_usd"] >= fixes[1]["savings_usd"] >= fixes[2]["savings_usd"]
