"""Tests for Part A: safe messy ingestion, idempotency, schema drift, and quarantine."""

from __future__ import annotations

import json
from pathlib import Path

from swiftship.db import DEFAULT_DATA_DIR, get_connection, init_db
from swiftship.ingest import (
    ingest_records,
    load_seed_files,
    parse_money,
    parse_timestamp,
    replay_quarantine_record,
)


def test_seed_meets_minimum_counts():
    erp_rows, tracking_rows, billing_rows = load_seed_files(DEFAULT_DATA_DIR)
    assert len(erp_rows) >= 50
    assert len(tracking_rows) >= 150
    assert len(billing_rows) >= 50


def test_safe_to_run_twice_zero_duplicates(tmp_path: Path):
    db_file = tmp_path / "idempotent.db"
    init_db(db_file)
    conn = get_connection(db_file)
    try:
        erp_rows, tracking_rows, billing_rows = load_seed_files(DEFAULT_DATA_DIR)
        first = ingest_records(conn, erp_rows, tracking_rows, billing_rows, batch_label="run_1")
        for feed in ("erp", "tracking", "billing"):
            s = first[feed]
            assert s["total"] == s["inserted"] + s["duplicates"] + s["quarantined"]
        assert first["erp"]["inserted"] >= 50
        assert first["tracking"]["inserted"] >= 150
        assert first["billing"]["inserted"] >= 50
        assert first["erp"]["quarantined"] > 0
        assert first["tracking"]["quarantined"] > 0
        assert first["billing"]["quarantined"] > 0

        counts_after_first = {
            "orders": conn.execute("SELECT COUNT(*) FROM orders").fetchone()[0],
            "events": conn.execute("SELECT COUNT(*) FROM tracking_events").fetchone()[0],
            "invoices": conn.execute("SELECT COUNT(*) FROM invoices").fetchone()[0],
            "quarantine": conn.execute("SELECT COUNT(*) FROM quarantine").fetchone()[0],
        }

        # Run exact same batch a second time
        second = ingest_records(conn, erp_rows, tracking_rows, billing_rows, batch_label="run_2")
        for feed in ("erp", "tracking", "billing"):
            s = second[feed]
            assert s["total"] == s["inserted"] + s["duplicates"] + s["quarantined"]
            assert s["duplicates"] == s["total"]
        assert second["erp"]["inserted"] == 0
        assert second["tracking"]["inserted"] == 0
        assert second["billing"]["inserted"] == 0
        assert second["erp"]["quarantined"] == 0
        assert second["tracking"]["quarantined"] == 0
        assert second["billing"]["quarantined"] == 0

        counts_after_second = {
            "orders": conn.execute("SELECT COUNT(*) FROM orders").fetchone()[0],
            "events": conn.execute("SELECT COUNT(*) FROM tracking_events").fetchone()[0],
            "invoices": conn.execute("SELECT COUNT(*) FROM invoices").fetchone()[0],
            "quarantine": conn.execute("SELECT COUNT(*) FROM quarantine").fetchone()[0],
        }
        assert counts_after_first == counts_after_second
    finally:
        conn.close()


def test_mixed_date_and_currency_parsers():
    ts_iso, err1 = parse_timestamp("2026-12-20T20:00:00+05:30")
    assert err1 is None and ts_iso == "2026-12-20T14:30:00Z"

    ts_slash, err2 = parse_timestamp("12/20/2026 14:30")
    assert err2 is None and ts_slash == "2026-12-20T14:30:00Z"

    ts_bad, err3 = parse_timestamp("2026-02-30")
    assert ts_bad is None and "Unparseable" in (err3 or "")

    usd_eur, ccy_eur, _, e1 = parse_money("1750.00", explicit_currency="EUR")
    assert e1 is None and ccy_eur == "EUR" and usd_eur == 1890.0

    usd_inr, ccy_inr, _, e2 = parse_money("INR 125,000", explicit_currency="INR")
    assert e2 is None and ccy_inr == "INR" and usd_inr == 1500.0

    bad_amt, _, _, e3 = parse_money("PENDING_AUDIT", explicit_currency="USD")
    assert bad_amt is None and "Unparseable" in (e3 or "")

    bad_ccy, _, _, e4 = parse_money("950.00", explicit_currency="XYZ")
    assert bad_ccy is None and "Unsupported currency" in (e4 or "")


def test_quarantine_reasons_and_replay(temp_db):
    _, conn = temp_db
    pending = conn.execute("SELECT * FROM quarantine WHERE status = 'pending'").fetchall()
    assert len(pending) >= 9
    for row in pending:
        assert row["reason"] and len(row["reason"]) > 5

    # Fix missing carrier_code on ORD-1055 and replay it cleanly!
    missing_carrier_row = conn.execute(
        "SELECT * FROM quarantine WHERE record_key = 'ORD-1055'"
    ).fetchone()
    assert missing_carrier_row is not None
    payload = json.loads(missing_carrier_row["raw_payload_json"])
    payload["carrier_code"] = "APEX_FREIGHT"

    res = replay_quarantine_record(conn, missing_carrier_row["quarantine_id"], payload, actor="TestOps")
    assert res["ok"] is True
    assert res["replay_accounting"]["total"] == 1
    assert (
        res["replay_accounting"]["inserted"]
        + res["replay_accounting"]["duplicates"]
        + res["replay_accounting"]["quarantined"]
        == 1
    )

    inserted_order = conn.execute("SELECT * FROM orders WHERE order_id = 'ORD-1055'").fetchone()
    assert inserted_order is not None
    assert inserted_order["carrier_code"] == "APEX_FREIGHT"


def test_blank_and_dirty_feed_zero_silent_drops(tmp_path: Path):
    from swiftship.pipeline import reset_to_seed, simulate_dirty_feed

    db_file = tmp_path / "dirty_acct.db"
    seed_res = reset_to_seed(db_file)
    for feed in ("erp", "tracking", "billing"):
        s = seed_res["ingest_stats"][feed]
        assert s["total"] == s["inserted"] + s["duplicates"] + s["quarantined"]

    conn = get_connection(db_file)
    try:
        # Push dirty feed + extra blank rows to prove zero silent drops
        sim = simulate_dirty_feed(conn)
        for feed in ("erp", "tracking", "billing"):
            s = sim["ingest_stats"][feed]
            assert s["total"] == s["inserted"] + s["duplicates"] + s["quarantined"]

        blank_stats = ingest_records(
            conn,
            erp_rows=[{}],
            tracking_rows=[{"event_id": "", "order_id": ""}],
            billing_rows=[{}],
            batch_label="blank_test",
        )
        for feed in ("erp", "tracking", "billing"):
            s = blank_stats[feed]
            assert s["total"] == 1
            assert s["total"] == s["inserted"] + s["duplicates"] + s["quarantined"]
            assert s["quarantined"] == 1
    finally:
        conn.close()


def test_schema_drift_renamed_columns(tmp_path: Path):
    db_file = tmp_path / "drift.db"
    init_db(db_file)
    conn = get_connection(db_file)
    try:
        erp_drift = [
            {
                "shipment_id": "ORD-8801",
                "client_name": "Helios Biotech",
                "service_tier": "Enterprise",
                "carrier": "Veloce Express",
                "promised_delivery": "2026-12-28T18:00:00Z",
                "order_amt": "$4,500.00",
                "agreed_rate": "$420.00",
                "status": "Active",
                "order_date": "2026-12-24T09:00:00Z",
            }
        ]
        stats = ingest_records(conn, erp_drift, [], [], batch_label="drift_test")
        assert stats["erp"]["inserted"] == 1
        assert len(stats["schema_mappings"]) >= 5
        row = conn.execute("SELECT * FROM orders WHERE order_id = 'ORD-8801'").fetchone()
        assert row is not None and row["order_value_usd"] == 4500.0
    finally:
        conn.close()
