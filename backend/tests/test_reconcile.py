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
    count_by_type = sum(x["count"] for x in summary["by_exception_type"])
    count_by_carrier = sum(x["count"] for x in summary["by_carrier"])

    assert sum_by_type == kpis["total_at_risk_usd"]
    assert sum_by_carrier == kpis["total_at_risk_usd"]
    assert count_by_type == kpis["total_exceptions_count"]
    assert count_by_carrier == kpis["total_exceptions_count"]

    fixes = summary["top_3_fixes"]
    assert len(fixes) == 3
    assert fixes[0]["rank"] == 1 and fixes[1]["rank"] == 2 and fixes[2]["rank"] == 3
    assert fixes[0]["savings_usd"] >= fixes[1]["savings_usd"] >= fixes[2]["savings_usd"]
    assert round(sum(f["savings_usd"] for f in fixes), 2) == kpis["total_at_risk_usd"]
    assert sum(f["exception_count"] for f in fixes) == kpis["total_exceptions_count"]


    assert "Led by Veloce Express" in fixes[0]["title"] or "Led by" in fixes[0]["title"]


def test_unassigned_carrier_orphan_and_post_simulation_invariants(temp_db):
    from swiftship.diagnose import build_diagnosis_and_emails
    from swiftship.pipeline import get_dashboard_payload, simulate_dirty_feed
    from swiftship.reconcile import reconcile_all

    _, conn = temp_db
    # Inject an orphan invoice with empty/UNKNOWN carrier_code directly
    conn.execute(
        """
        INSERT INTO invoices (
            invoice_id, order_id, carrier_code, invoiced_usd,
            raw_amount, raw_currency, fx_rate_used, invoice_ts,
            raw_invoice_date, refund_claim_usd, raw_refund_claim, source_batch
        ) VALUES ('INV-9999', 'ORD-9999', 'UNKNOWN', 310.00, '310.00', 'USD', 1.0, '2026-12-29T12:00:00Z', '2026-12-29T12:00:00Z', 0.0, '0', 'test_orphan')
        """
    )
    conn.commit()
    summary = reconcile_all(conn)
    carrier_names = {c["carrier_code"]: c["carrier_name"] for c in summary["by_carrier"]}
    assert carrier_names.get("UNKNOWN") == "Unassigned / Unknown Carrier"

    for _ in range(2):
        before_sum = compute_financial_summary(conn)
        before_by_c = {c["carrier_code"]: c["total_usd"] for c in before_sum["by_carrier"]}

        sim_res = simulate_dirty_feed(conn)
        dash = get_dashboard_payload(conn)
        sim_summary = dash["summary"]
        kpis = sim_summary["kpis"]
        after_by_c = {c["carrier_code"]: c["total_usd"] for c in sim_summary["by_carrier"]}

        # Exact parity across Carrier, Type, Fixes, and Billing Overcharges
        assert round(sum(x["total_usd"] for x in sim_summary["by_carrier"]), 2) == kpis["total_at_risk_usd"]
        assert round(sum(x["total_usd"] for x in sim_summary["by_exception_type"]), 2) == kpis["total_at_risk_usd"]
        assert round(sum(f["savings_usd"] for f in sim_summary["top_3_fixes"]), 2) == kpis["total_at_risk_usd"]
        assert sum(x["count"] for x in sim_summary["by_carrier"]) == kpis["total_exceptions_count"]
        assert sum(x["count"] for x in sim_summary["by_exception_type"]) == kpis["total_exceptions_count"]
        assert sum(f["exception_count"] for f in sim_summary["top_3_fixes"]) == kpis["total_exceptions_count"]

        billing_row = next(t for t in sim_summary["by_exception_type"] if t["exception_type"] == "Billing overcharge")
        disputes = build_diagnosis_and_emails(conn)["emails"]["carrier_disputes"]
        assert kpis["overcharges_found_usd"] == billing_row["total_usd"]
        assert kpis["overcharges_count"] == billing_row["count"]
        assert round(sum(d["total_disputed_usd"] for d in disputes), 2) == billing_row["total_usd"]
        assert sum(d["item_count"] for d in disputes) == billing_row["count"]

        # Banner delta matches actual (after - before) per carrier
        delta_map = {cd["carrier_code"]: cd for cd in sim_res["delta_summary"]["carrier_deltas"]}
        for c_code in set(before_by_c) | set(after_by_c):
            expected_delta = round(after_by_c.get(c_code, 0.0) - before_by_c.get(c_code, 0.0), 2)
            if expected_delta != 0.0:
                assert delta_map[c_code]["delta_usd"] == expected_delta

        # All Orders count equals valid ERP + unique orphans
        assert kpis["total_orders_count"] + kpis["orphan_orders_count"] == len(dash["orders"])
        assert sim_summary["funnel"]["orders_reconciled"] == len(dash["orders"])
        assert sim_summary["valuation_rules"]["orphan_tracking_flat_liability_usd"] == 250.0


def test_cross_carrier_invoice_flags_mismatch_and_routes_dispute_to_billing_carrier(temp_db):
    from swiftship.diagnose import build_diagnosis_and_emails
    from swiftship.reconcile import reconcile_all

    _, conn = temp_db
    # ERP order ORD-1003 belongs to SWIFTLINE_CARGO ($270 contracted).
    # Inject a second invoice from APEX_FREIGHT billing $990.00 -> must flag carrier mismatch AND attribute dispute strictly to APEX_FREIGHT.
    conn.execute(
        """
        INSERT INTO invoices (
            invoice_id, order_id, carrier_code, invoiced_usd,
            raw_amount, raw_currency, fx_rate_used, invoice_ts,
            raw_invoice_date, refund_claim_usd, raw_refund_claim, source_batch
        ) VALUES ('INV-CROSS-1003', 'ORD-1003', 'APEX_FREIGHT', 990.00, '990.00', 'USD', 1.0, '2026-12-30T10:00:00Z', '2026-12-30T10:00:00Z', 0.0, '0', 'test_cross_carrier')
        """
    )
    conn.commit()
    summary = reconcile_all(conn)
    kpis = summary["kpis"]
    assert round(sum(x["total_usd"] for x in summary["by_carrier"]), 2) == kpis["total_at_risk_usd"]
    assert round(sum(x["total_usd"] for x in summary["by_exception_type"]), 2) == kpis["total_at_risk_usd"]

    mismatch_exc = conn.execute(
        "SELECT * FROM exceptions WHERE exception_id = 'EXC-CONFLICT-CARRIER-ORD-1003-INV-CROSS-1003'"
    ).fetchone()
    assert mismatch_exc is not None
    assert mismatch_exc["exception_type"] == "Orphan or conflict"

    dup_bill_exc = conn.execute(
        "SELECT * FROM exceptions WHERE exception_id = 'EXC-BILL-DUP-ORD-1003-INV-CROSS-1003'"
    ).fetchone()
    assert dup_bill_exc is not None
    assert dup_bill_exc["carrier_code"] == "APEX_FREIGHT"

    diag = build_diagnosis_and_emails(conn)
    disputes_by_code = {d["carrier_code"]: d for d in diag["emails"]["carrier_disputes"]}
    assert "INV-CROSS-1003" in disputes_by_code["APEX_FREIGHT"]["body"]
    assert "INV-CROSS-1003" not in disputes_by_code["SWIFTLINE_CARGO"]["body"]
    assert disputes_by_code["APEX_FREIGHT"]["grounding"]["passed"] is True
    assert disputes_by_code["SWIFTLINE_CARGO"]["grounding"]["passed"] is True


def test_clean_summary_text_formatting_and_funnel_replay_rerun(tmp_path):
    from swiftship.db import get_connection
    from swiftship.ingest import replay_quarantine_record
    from swiftship.pipeline import rerun_seed, reset_to_seed, simulate_dirty_feed
    from swiftship.reconcile import reconcile_all

    db_path = tmp_path / "funnel_verify.db"
    reset_to_seed(db_path)
    conn = get_connection(db_path)
    try:
        # Zero INR INR or event(s) text leaks
        summaries = [r["summary"] for r in conn.execute("SELECT summary FROM exceptions").fetchall()]
        assert all("INR INR" not in s for s in summaries)
        assert all("event(s)" not in s for s in summaries)
        assert any("INR 125,000" in s for s in summaries)

        def assert_funnel_invariants(summary_obj):
            cf = summary_obj["cumulative_funnel"]
            f_legacy = summary_obj["funnel"]
            kpis = summary_obj["kpis"]
            assert cf["tracking"]["loaded"] == conn.execute("SELECT COUNT(*) FROM tracking_events").fetchone()[0]
            assert cf["billing"]["loaded"] == conn.execute("SELECT COUNT(*) FROM invoices").fetchone()[0]
            assert cf["erp"]["loaded"] == conn.execute("SELECT COUNT(*) FROM orders").fetchone()[0]
            assert f_legacy["billing_raw_total"] == cf["billing"]["raw_received"]
            assert f_legacy["billing_loaded"] == cf["billing"]["loaded"]
            assert kpis["total_reconciled_orders"] == kpis["total_orders_count"] + kpis["orphan_orders_count"]
            for feed in ("erp", "tracking", "billing"):
                b = cf[feed]
                assert b["raw_received"] == b["loaded"] + b["duplicates"] + b["active_quarantine"]

        seed_sum = compute_financial_summary(conn)
        assert_funnel_invariants(seed_sum)
        seed_bill_raw = seed_sum["cumulative_funnel"]["billing"]["raw_received"]
        seed_bill_loaded = seed_sum["cumulative_funnel"]["billing"]["loaded"]

        # Dirty Feed #1 -> must log billing.total == 2 (+1 added, 0 dup, 1 held INV-BAD-1)
        dirty_res = simulate_dirty_feed(conn)
        bill_stats = dirty_res["ingest_stats"]["billing"]
        assert bill_stats == {"total": 2, "inserted": 1, "duplicates": 0, "quarantined": 1}
        dirty_run = conn.execute(
            "SELECT billing_total, billing_inserted, billing_duplicates, billing_quarantined "
            "FROM ingestion_runs WHERE batch_label = 'live_dirty_feed_1'"
        ).fetchone()
        assert dict(dirty_run) == {
            "billing_total": 2,
            "billing_inserted": 1,
            "billing_duplicates": 0,
            "billing_quarantined": 1,
        }
        assert_funnel_invariants(dirty_res["summary"])

        # Replay ORD-2901 (ERP) and INV-BAD-1 (Billing) -> verify duplicate +$920 intact and funnel exact
        q_rows = {r["record_key"]: dict(r) for r in conn.execute("SELECT * FROM quarantine WHERE status='pending'").fetchall()}
        import json as _json
        p_erp = _json.loads(q_rows["ORD-2901"]["raw_payload_json"])
        p_erp["carrier"] = "APEX_FREIGHT"
        r1 = replay_quarantine_record(conn, q_rows["ORD-2901"]["quarantine_id"], p_erp)
        assert r1["ok"] is True

        p_bill = _json.loads(q_rows["INV-BAD-1"]["raw_payload_json"])
        p_bill["ccy"] = "USD"
        r2 = replay_quarantine_record(conn, q_rows["INV-BAD-1"]["quarantine_id"], p_bill)
        assert r2["ok"] is True

        after_replay = reconcile_all(conn)
        assert_funnel_invariants(after_replay)
        assert after_replay["cumulative_funnel"]["billing"]["raw_received"] == seed_bill_raw + 2
        assert after_replay["cumulative_funnel"]["billing"]["loaded"] == seed_bill_loaded + 2
        assert after_replay["cumulative_funnel"]["billing"]["active_quarantine"] == 4
        assert after_replay["cumulative_funnel"]["billing"]["duplicates"] == 0
        inv_bad_exc = conn.execute(
            "SELECT * FROM exceptions WHERE exception_id = 'EXC-BILL-DUP-ORD-2001-INV-BAD-1'"
        ).fetchone()
        assert inv_bad_exc is not None and float(inv_bad_exc["impact_usd"]) == 920.0

        # Idempotency Re-run WITHOUT wipe
        rerun_res = rerun_seed(conn)
        assert rerun_res["added"] == {"erp": 0, "tracking": 0, "billing": 0, "new_quarantined": 0}
        assert rerun_res["risk_delta_usd"] == 0.0
        assert_funnel_invariants(rerun_res["summary"])
    finally:
        conn.close()


def test_seed_rerun_dirty1_dirty2_tracking_sum_and_audit_dups(tmp_path):
    from swiftship.db import get_connection
    from swiftship.pipeline import compute_cumulative_funnel, rerun_seed, reset_to_seed, simulate_dirty_feed

    db_path = tmp_path / "sequence_check.db"
    reset_to_seed(db_path)
    conn = get_connection(db_path)
    try:
        rr = rerun_seed(conn)
        expected_rerun_dups = (
            rr["ingest_stats"]["erp"]["duplicates"]
            + rr["ingest_stats"]["tracking"]["duplicates"]
            + rr["ingest_stats"]["billing"]["duplicates"]
        )
        assert rr["duplicates_skipped"]["total"] == expected_rerun_dups
        audit_row = conn.execute(
            "SELECT note FROM audit_log WHERE action = 'IDEMPOTENCY_CHECK' ORDER BY id DESC LIMIT 1"
        ).fetchone()
        assert audit_row is not None
        assert f"({expected_rerun_dups} duplicates safely skipped)" in audit_row["note"]

        simulate_dirty_feed(conn)
        simulate_dirty_feed(conn)

        cf = compute_cumulative_funnel(conn)
        runs = conn.execute("SELECT tracking_total, tracking_duplicates FROM ingestion_runs").fetchall()
        assert cf["tracking"]["raw_received"] == sum(int(r["tracking_total"]) for r in runs)
        assert cf["tracking"]["duplicates"] == sum(int(r["tracking_duplicates"]) for r in runs)
        assert (
            cf["tracking"]["loaded"] + cf["tracking"]["duplicates"] + cf["tracking"]["active_quarantine"]
            == cf["tracking"]["raw_received"]
        )
        for feed in ("erp", "tracking", "billing"):
            assert cf[feed]["loaded"] + cf[feed]["duplicates"] + cf[feed]["active_quarantine"] == cf[feed]["raw_received"]
    finally:
        conn.close()


def test_handover_doc_clean_seed_parity_and_kpi_workflow_tracker(tmp_path):
    from pathlib import Path
    from swiftship.db import get_connection
    from swiftship.pipeline import apply_exception_action, reset_to_seed
    from swiftship.reconcile import compute_financial_summary

    db_path = tmp_path / "handover_parity.db"
    reset_to_seed(db_path)
    conn = get_connection(db_path)
    try:
        summary = compute_financial_summary(conn)
        kpis = summary["kpis"]
        assert kpis["total_at_risk_usd"] == 21998.90
        assert kpis["total_exceptions_count"] == 36
        assert kpis["sla_breach_rate_pct"] == 21.2
        assert kpis["overcharges_found_usd"] == 8987.20
        assert kpis["quarantined_records_count"] == 9
        assert kpis["actioned_exceptions_count"] == 0
        assert kpis["under_dispute_usd"] == 0.0

        # Approving a dispute updates under_dispute_usd tracker WITHOUT changing total_at_risk_usd
        first_exc = conn.execute("SELECT exception_id, impact_usd FROM exceptions ORDER BY impact_usd DESC LIMIT 1").fetchone()
        apply_exception_action(conn, first_exc["exception_id"], "Approve Dispute", actor="VP Ops")
        after_sum = compute_financial_summary(conn)
        assert after_sum["kpis"]["total_at_risk_usd"] == 21998.90
        assert after_sum["kpis"]["under_dispute_usd"] == round(float(first_exc["impact_usd"]), 2)
        assert after_sum["kpis"]["actioned_exceptions_count"] == 1

        handover_path = Path(__file__).resolve().parents[2] / "CUSTOMER_HANDOVER.md"
        handover_text = handover_path.read_text(encoding="utf-8")
        for token in (
            "$21,998.90",
            "36 verified exceptions",
            "21.2%",
            "$8,987.20",
            "$11,005.70",
            "$8,817.20",
            "$2,176.00",
            "$10,143.30",
            "$2,868.40",
            "$250.00",
            "**59** reconciled Order IDs",
        ):
            assert token in handover_text, f"Expected '{token}' in CUSTOMER_HANDOVER.md"
        assert "SQLite" not in handover_text and "FastAPI" not in handover_text
    finally:
        conn.close()
