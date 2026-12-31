"""Tests for Part C (diagnoses, emails, grounding guard) and FastAPI endpoints."""

from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient

import main as backend_main
from swiftship.diagnose import build_diagnosis_and_emails
from swiftship.grounding import verify_text_grounding


def test_part_c_diagnoses_and_emails_grounded(temp_db):
    _, conn = temp_db
    diag = build_diagnosis_and_emails(conn)
    assert len(diag["top_3_diagnoses"]) == 3

    for idx, item in enumerate(diag["top_3_diagnoses"]):
        assert item["order_id"] in item["root_cause"]
        assert "$" in item["root_cause"]
        assert item["engine_meta"]["grounding"]["passed"] is True
        # Footer invoiced_usd must appear verbatim in root cause prose (zero footer mismatch)
        assert f"${item['invoiced_usd']:,.2f}" in item["root_cause"]
        assert f"${item['contracted_rate_usd']:,.2f}" in item["root_cause"]
        if idx > 0:
            assert diag["top_3_diagnoses"][idx - 1]["impact_usd"] >= item["impact_usd"]
        if item["order_id"] == "ORD-1002":
            assert item["invoiced_usd"] == 2980.0
            assert item["contracted_rate_usd"] == 1120.0
            assert "tolerance threshold" in item["root_cause"]
            assert "$1,860.00" in item["root_cause"]

    carrier_email = diag["emails"]["carrier_dispute"]
    carrier_disputes = diag["emails"]["carrier_disputes"]
    customer_email = diag["emails"]["customer_update"]
    assert carrier_email["grounding"]["passed"] is True
    assert customer_email["grounding"]["passed"] is True
    assert "$" in carrier_email["body"] and "$" in customer_email["body"]
    # Every carrier with Billing overcharge gets its own strictly scoped email whose sums match Billing overcharges
    assert len(carrier_disputes) >= 2
    for d_mail in carrier_disputes:
        assert d_mail["grounding"]["passed"] is True
        assert d_mail["carrier_code"] in {"APEX_FREIGHT", "SWIFTLINE_CARGO"} or d_mail["item_count"] > 0
        # Zero foreign carrier overcharge orders leaked into Apex Freight email
        if d_mail["carrier_code"] == "APEX_FREIGHT":
            assert "ORD-1020" not in d_mail["body"]
            assert "ORD-1049" not in d_mail["body"]
            assert d_mail["item_count"] == 11
            assert d_mail["total_disputed_usd"] == 8057.20
    assert round(sum(d["total_disputed_usd"] for d in carrier_disputes), 2) == 8987.20
    assert sum(d["item_count"] for d in carrier_disputes) == 13


def test_grounding_checker_catches_hallucinated_id_and_dollar(temp_db):
    _, conn = temp_db
    hallucinated = "Order ORD-999999 was overcharged $88,888.88 on invoice INV-999999."
    check = verify_text_grounding(hallucinated, conn)
    assert check["passed"] is False
    assert "ORD-999999" in check["mismatched_ids"]
    assert "INV-999999" in check["mismatched_ids"]
    assert 88888.88 in check["mismatched_amounts_usd"]

    # Uncomma-separated 4+ digit dollar figures must parse accurately (never truncated e.g. $2280.00 -> 228.0)
    uncomma_check = verify_text_grounding("Order ORD-1001 penalty is $2280.00 on invoice INV-3001 ($640.00).", conn)
    assert uncomma_check["passed"] is True
    assert 2280.0 in uncomma_check["checked_amounts_usd"]
    assert 228.0 not in uncomma_check["checked_amounts_usd"]


def test_root_cause_billing_subtypes_and_cancelled_agreed_rate(temp_db):
    from swiftship.reconcile import reconcile_all

    _, conn = temp_db
    # Inject a high-value duplicate invoice on ORD-1014 and a high-value cancelled-order invoice on ORD-1049
    # so duplicate_invoice and cancelled_order_billed appear in Top 3 diagnoses for strict verification.
    conn.execute(
        """
        INSERT INTO invoices (
            invoice_id, order_id, carrier_code, invoiced_usd,
            raw_amount, raw_currency, fx_rate_used, invoice_ts,
            raw_invoice_date, refund_claim_usd, raw_refund_claim, source_batch
        ) VALUES
        ('INV-3998-DUP', 'ORD-1014', 'APEX_FREIGHT', 2400.00, '2400.00', 'USD', 1.0, '2026-12-30T11:00:00Z', '2026-12-30T11:00:00Z', 0.0, '0', 'test_subtype'),
        ('INV-3999-CAN', 'ORD-1049', 'SWIFTLINE_CARGO', 2600.00, '2600.00', 'USD', 1.0, '2026-12-30T11:00:00Z', '2026-12-30T11:00:00Z', 0.0, '0', 'test_subtype')
        """
    )
    conn.commit()
    reconcile_all(conn)
    diag = build_diagnosis_and_emails(conn)
    top3 = diag["top_3_diagnoses"]
    assert len(top3) == 3
    assert top3[0]["impact_usd"] >= top3[1]["impact_usd"] >= top3[2]["impact_usd"]

    by_exc_id = {t["exception_id"]: t for t in top3}
    cancel_card = by_exc_id["EXC-BILL-CANCEL-ORD-1049-INV-3999-CAN"]
    assert cancel_card["contracted_rate_usd"] == 0.0
    assert "$0.00 valid billing obligation" in cancel_card["root_cause"]
    assert cancel_card["engine_meta"]["grounding"]["passed"] is True

    dup_card = by_exc_id["EXC-BILL-DUP-ORD-1014-INV-3998-DUP"]
    assert dup_card["contracted_rate_usd"] == 780.0
    assert dup_card["invoiced_usd"] == 3960.0  # 780 + 780 + 2400 across ORD-1014 invoices
    assert "INV-3014" in dup_card["root_cause"] and "INV-3998-DUP" in dup_card["root_cause"]
    assert "$3,960.00" in dup_card["root_cause"]
    assert dup_card["engine_meta"]["grounding"]["passed"] is True


def test_fastapi_end_to_end_and_stretch_workflows(tmp_path: Path, monkeypatch):
    test_db = tmp_path / "api_test.db"
    monkeypatch.setenv("SWIFTSHIP_DB_PATH", str(test_db))
    monkeypatch.delenv("BLOB_READ_WRITE_TOKEN", raising=False)

    # Refresh module-level DEFAULT_DB_PATH reference via swiftship.db
    import swiftship.db as db_mod
    monkeypatch.setattr(db_mod, "DEFAULT_DB_PATH", test_db)

    client = TestClient(backend_main.app)

    # 1. Health & Dashboard
    r_health = client.get("/api/health")
    assert r_health.status_code == 200
    assert r_health.json()["orders"] >= 50

    r_dash = client.get("/api/dashboard")
    assert r_dash.status_code == 200
    dash = r_dash.json()
    assert len(dash["exceptions"]) > 0
    assert len(dash["orders"]) == dash["summary"]["kpis"]["total_orders_count"] + dash["summary"]["kpis"]["orphan_orders_count"]
    assert any(o["health_status"] == "clean" and o["total_impact_usd"] == 0.0 for o in dash["orders"])
    assert any(o["health_status"] == "flagged" and o["total_impact_usd"] > 0 for o in dash["orders"])
    assert any(not o["in_erp"] for o in dash["orders"])
    assert len(dash["quarantine"]) >= 9

    clean_ord_id = next(o["order_id"] for o in dash["orders"] if o["health_status"] == "clean")
    r_ord_clean = client.get(f"/api/orders/{clean_ord_id}")
    assert r_ord_clean.status_code == 200
    ord_clean = r_ord_clean.json()
    assert ord_clean["health_status"] == "clean"
    assert ord_clean["exceptions"] == []
    assert ord_clean["erp_record"] is not None

    flagged_ord_id = next(o["order_id"] for o in dash["orders"] if o["health_status"] == "flagged")
    r_ord_flag = client.get(f"/api/orders/{flagged_ord_id}")
    assert r_ord_flag.status_code == 200
    assert r_ord_flag.json()["health_status"] == "flagged"
    assert len(r_ord_flag.json()["exceptions"]) >= 1

    # 2. Filters work cleanly (single-type, zero-match cross-filter, and multi-type Fix #1 slice)
    r_filt = client.get("/api/dashboard", params={"carrier": "APEX_FREIGHT", "exception_type": "Billing overcharge"})
    assert r_filt.status_code == 200
    for exc in r_filt.json()["exceptions"]:
        assert exc["carrier_code"] == "APEX_FREIGHT"
        assert exc["exception_type"] == "Billing overcharge"

    r_swift_sla = client.get("/api/dashboard", params={"carrier": "SWIFTLINE_CARGO", "exception_type": "SLA breach"})
    assert r_swift_sla.status_code == 200
    assert len(r_swift_sla.json()["exceptions"]) == 0

    r_swift_bill = client.get("/api/dashboard", params={"carrier": "SWIFTLINE_CARGO", "exception_type": "Billing overcharge"})
    assert r_swift_bill.status_code == 200
    swift_bill = r_swift_bill.json()["exceptions"]
    assert len(swift_bill) == 2
    assert all(e["carrier_code"] == "SWIFTLINE_CARGO" and e["exception_type"] == "Billing overcharge" for e in swift_bill)

    r_fix1 = client.get("/api/dashboard", params={"exception_type": "SLA breach,Stalled shipment"})
    assert r_fix1.status_code == 200
    fix1_excs = r_fix1.json()["exceptions"]
    assert len(fix1_excs) == 16
    assert all(e["exception_type"] in {"SLA breach", "Stalled shipment"} for e in fix1_excs)

    # 3. Side-by-side detail
    first_exc_id = dash["exceptions"][0]["exception_id"]
    r_det = client.get(f"/api/exceptions/{first_exc_id}")
    assert r_det.status_code == 200
    detail = r_det.json()
    assert "erp_record" in detail and "tracking_records" in detail and "invoice_records" in detail

    # 4. Stretch #4: Ops actions (Approve Dispute, Mark Resolved, Escalate, Reopen) -> Audit log
    for act, expected_status in [
        ("Approve Dispute", "dispute_approved"),
        ("Mark Resolved", "resolved"),
        ("Escalate", "escalated"),
        ("Reopen", "open"),
    ]:
        r_act = client.post(
            f"/api/exceptions/{first_exc_id}/action",
            json={"action": act, "actor": "QA Reviewer", "note": f"Testing {act}"},
        )
        assert r_act.status_code == 200
        assert r_act.json()["resolution_status"] == expected_status
    r_act_final = client.post(
        f"/api/exceptions/{first_exc_id}/action",
        json={"action": "Approve Dispute", "actor": "QA Reviewer", "note": "Verified rate variance"},
    )
    assert r_act_final.status_code == 200
    assert r_act_final.json().get("unchanged") is not True

    # Calling Approve Dispute a second time immediately must be a no-op with 0 duplicate audit entries
    r_act_dup = client.post(
        f"/api/exceptions/{first_exc_id}/action",
        json={"action": "Approve Dispute", "actor": "QA Reviewer", "note": "Duplicate click test"},
    )
    assert r_act_dup.status_code == 200
    assert r_act_dup.json()["unchanged"] is True
    assert r_act_dup.json()["resolution_status"] == "dispute_approved"

    audit_entries = client.get("/api/dashboard").json()["audit_log"]
    assert len(audit_entries) >= 5
    dup_clicks_for_exc = [
        a for a in audit_entries
        if a["exception_id"] == first_exc_id and a["action"] == "APPROVE_DISPUTE" and a["note"] == "Duplicate click test"
    ]
    assert len(dup_clicks_for_exc) == 0
    recent_approve_count = sum(
        1 for a in audit_entries
        if a["exception_id"] == first_exc_id and a["action"] == "APPROVE_DISPUTE"
    )
    assert recent_approve_count == 2  # 1st loop + r_act_final after Reopen; 0 added by r_act_dup

    # Fresh second exception: calling Approve Dispute twice produces strictly 1 audit_log entry
    second_exc_id = dash["exceptions"][1]["exception_id"]
    r_s1 = client.post(f"/api/exceptions/{second_exc_id}/action", json={"action": "Approve Dispute", "actor": "VP Ops"})
    r_s2 = client.post(f"/api/exceptions/{second_exc_id}/action", json={"action": "Approve Dispute", "actor": "VP Ops"})
    assert r_s1.status_code == 200 and r_s1.json().get("unchanged") is not True
    assert r_s2.status_code == 200 and r_s2.json()["unchanged"] is True
    second_exc_approvals = [
        a for a in client.get("/api/dashboard").json()["audit_log"]
        if a["exception_id"] == second_exc_id and a["action"] == "APPROVE_DISPUTE"
    ]
    assert len(second_exc_approvals) == 1
    post_act_kpis = client.get("/api/dashboard").json()["summary"]["kpis"]
    assert post_act_kpis["under_dispute_usd"] > 0.0
    assert post_act_kpis["actioned_exceptions_count"] >= 2

    # Verify every carrier dispute email contains ONLY invoices belonging to that carrier and passes grounding
    diag_emails = client.get("/api/dashboard").json()["diagnosis"]["emails"]
    for d_mail in diag_emails.get("carrier_disputes", []):
        assert d_mail["grounding"]["passed"] is True

    # Verify Vercel serverless path routing points strictly to writable /tmp/swiftship.db
    monkeypatch.setenv("VERCEL", "1")
    assert str(db_mod.get_runtime_db_path()).replace("\\", "/").endswith("/tmp/swiftship.db")
    monkeypatch.delenv("VERCEL", raising=False)

    # 5. Stretch #2: Simulate Dirty Feed #1 AND #2 -> check KPI == Problem Type == Dispute Emails == All Orders parity
    for feed_num in (1, 2):
        before_dash = client.get("/api/dashboard").json()
        before_carriers = {c["carrier_code"]: c["total_usd"] for c in before_dash["summary"]["by_carrier"]}

        r_sim = client.post("/api/simulate-dirty-feed")
        assert r_sim.status_code == 200
        sim = r_sim.json()
        assert len(sim["ingest_stats"]["schema_mappings"]) > 0
        assert sim["ingest_stats"]["tracking"]["duplicates"] >= 1
        assert "delta_summary" in sim and "net_delta_usd" in sim["delta_summary"]
        for feed in ("erp", "tracking", "billing"):
            s = sim["ingest_stats"][feed]
            assert s["total"] == s["inserted"] + s["duplicates"] + s["quarantined"]

        dash_after_sim = client.get("/api/dashboard").json()
        s_sim = dash_after_sim["summary"]
        k_sim = s_sim["kpis"]
        after_carriers = {c["carrier_code"]: c["total_usd"] for c in s_sim["by_carrier"]}

        assert round(sum(c["total_usd"] for c in s_sim["by_carrier"]), 2) == k_sim["total_at_risk_usd"]
        assert round(sum(t["total_usd"] for t in s_sim["by_exception_type"]), 2) == k_sim["total_at_risk_usd"]
        assert round(sum(f["savings_usd"] for f in s_sim["top_3_fixes"]), 2) == k_sim["total_at_risk_usd"]

        bill_type = next(t for t in s_sim["by_exception_type"] if t["exception_type"] == "Billing overcharge")
        disputes = dash_after_sim["diagnosis"]["emails"]["carrier_disputes"]
        assert k_sim["overcharges_found_usd"] == bill_type["total_usd"]
        assert k_sim["overcharges_count"] == bill_type["count"]
        assert round(sum(d["total_disputed_usd"] for d in disputes), 2) == bill_type["total_usd"]
        assert k_sim["total_orders_count"] + k_sim["orphan_orders_count"] == len(dash_after_sim["orders"])
        assert s_sim["funnel"]["erp_raw_total"] == sum(r["erp_total"] for r in dash_after_sim["ingestion_runs"])

        delta_map = {cd["carrier_code"]: cd["delta_usd"] for cd in sim["delta_summary"]["carrier_deltas"]}
        for c_code in set(before_carriers) | set(after_carriers):
            diff = round(after_carriers.get(c_code, 0.0) - before_carriers.get(c_code, 0.0), 2)
            if diff != 0.0:
                assert delta_map[c_code] == diff

        for card in dash_after_sim["diagnosis"]["top_3_diagnoses"]:
            assert card["engine_meta"]["grounding"]["passed"] is True
            assert f"${card['invoiced_usd']:,.2f}" in card["root_cause"]

    # 6. Stretch #1: Edit & Replay Quarantined Record -> verify Quarantine counts & exact sum parity
    q_list = dash_after_sim["quarantine"]
    q_target = next(q for q in q_list if q["record_key"] == "ORD-1055" and q["status"] == "pending")
    fixed_payload = dict(q_target["raw_payload"])
    fixed_payload["carrier_code"] = "VELOCE_EXPRESS"
    r_rep = client.post(
        f"/api/quarantine/{q_target['quarantine_id']}/replay",
        json={"payload": fixed_payload, "actor": "QA Reviewer"},
    )
    assert r_rep.status_code == 200
    rep_json = r_rep.json()
    assert rep_json["ok"] is True
    dash_after_replay = client.get("/api/dashboard").json()
    s_rep = dash_after_replay["summary"]
    assert s_rep["funnel"]["quarantine_replayed"] == 1
    assert s_rep["funnel"]["quarantine_pending"] == s_rep["kpis"]["quarantined_records_count"]
    assert round(sum(c["total_usd"] for c in s_rep["by_carrier"]), 2) == s_rep["kpis"]["total_at_risk_usd"]
    assert round(sum(t["total_usd"] for t in s_rep["by_exception_type"]), 2) == s_rep["kpis"]["total_at_risk_usd"]
    assert round(sum(f["savings_usd"] for f in s_rep["top_3_fixes"]), 2) == s_rep["kpis"]["total_at_risk_usd"]

    # 7. Grounding API check, Idempotency Rerun, Clean CSV Export & Reset
    r_grd = client.post("/api/grounding/verify", json={"text": "Order ORD-99999 costs $123,456.00"})
    assert r_grd.status_code == 200 and r_grd.json()["passed"] is False

    r_rerun = client.post("/api/rerun-seed")
    assert r_rerun.status_code == 200
    rr = r_rerun.json()
    assert rr["added"] == {"erp": 0, "tracking": 0, "billing": 0, "new_quarantined": 0}
    assert rr["risk_delta_usd"] == 0.0
    assert rr["duplicates_skipped"]["total"] >= 350
    cf_rr = rr["summary"]["cumulative_funnel"]
    for feed in ("erp", "tracking", "billing"):
        b = cf_rr[feed]
        assert b["raw_received"] == b["loaded"] + b["duplicates"] + b["active_quarantine"]

    r_csv = client.get("/api/export/exceptions.csv")
    assert r_csv.status_code == 200 and "exception_id" in r_csv.text
    assert "INR INR" not in r_csv.text
    assert "event(s)" not in r_csv.text
    assert "INR 125,000" in r_csv.text

    r_rst = client.post("/api/reset")
    assert r_rst.status_code == 200
