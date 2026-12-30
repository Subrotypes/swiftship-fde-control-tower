"""Pipeline orchestration: bootstrap, idempotent re-run, dirty feed simulation, and UI query helpers."""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

from swiftship.config import CARRIER_METADATA, DEFAULT_AS_OF_DT
from swiftship.db import DEFAULT_DATA_DIR, get_connection, init_db, reset_db
from swiftship.diagnose import build_diagnosis_and_emails
from swiftship.ingest import ingest_records, load_seed_files, now_utc_iso, replay_quarantine_record
from swiftship.reconcile import compute_financial_summary, reconcile_all

ACTION_TO_STATUS = {
    "Approve Dispute": "dispute_approved",
    "Mark Resolved": "resolved",
    "Escalate": "escalated",
    "Reopen": "open",
}


def bootstrap_if_empty(db_path: Optional[Path] = None, data_dir: Optional[Path] = None) -> dict[str, Any]:
    """Initialize schema and load seed data only if the DB has not been seeded yet."""
    target_db = init_db(db_path)
    conn = get_connection(target_db)
    try:
        cnt = conn.execute("SELECT COUNT(*) AS c FROM ingestion_runs").fetchone()["c"]
        if cnt == 0:
            src_dir = data_dir or DEFAULT_DATA_DIR
            erp_rows, tracking_rows, billing_rows = load_seed_files(src_dir)
            ingest_stats = ingest_records(conn, erp_rows, tracking_rows, billing_rows, batch_label="seed_initial")
            summary = reconcile_all(conn)
            return {"seeded": True, "ingest_stats": ingest_stats, "summary": summary}
        return {"seeded": False, "summary": compute_financial_summary(conn)}
    finally:
        conn.close()


def reset_to_seed(db_path: Optional[Path] = None, data_dir: Optional[Path] = None) -> dict[str, Any]:
    """Reset SQLite database completely back to initial seed state."""
    target_db = reset_db(db_path)
    conn = get_connection(target_db)
    try:
        src_dir = data_dir or DEFAULT_DATA_DIR
        erp_rows, tracking_rows, billing_rows = load_seed_files(src_dir)
        ingest_stats = ingest_records(conn, erp_rows, tracking_rows, billing_rows, batch_label="seed_reset")
        summary = reconcile_all(conn)
        conn.execute(
            """
            INSERT INTO audit_log (timestamp, exception_id, order_id, action, actor, note, impact_usd)
            VALUES (?, 'SYSTEM', 'ALL', 'PIPELINE_RESET', 'System', 'Reset database to clean baseline seed snapshot', 0.0)
            """,
            (now_utc_iso(),),
        )
        conn.commit()
        return {"ingest_stats": ingest_stats, "summary": summary}
    finally:
        conn.close()


def simulate_dirty_feed(conn: sqlite3.Connection, actor: str = "Live Feed Simulator") -> dict[str, Any]:
    """Stretch #2: Push a live messy batch including renamed ERP columns, duplicate webhook, and bad currency."""
    sim_count = conn.execute(
        "SELECT COUNT(*) AS c FROM ingestion_runs WHERE batch_label LIKE 'live_dirty_feed_%'"
    ).fetchone()["c"]
    seq = int(sim_count) + 1
    oid = f"ORD-20{seq:02d}"
    inv_id = f"INV-40{seq:02d}"
    bad_oid = f"ORD-29{seq:02d}"
    orphan_oid = f"ORD-95{seq:02d}"

    promised_dt = DEFAULT_AS_OF_DT - timedelta(days=2)
    delivered_dt = DEFAULT_AS_OF_DT - timedelta(hours=4)

    # ERP batch with RENAMED COLUMNS (schema drift!)
    erp_batch = [
        {
            "shipment_id": oid,                 # renamed from order_id
            "client_name": f"Helios Biotech #{seq}",  # renamed from customer_name
            "service_tier": "Enterprise",       # renamed from customer_tier
            "carrier": "APEX_FREIGHT",          # renamed from carrier_code
            "promised_delivery": promised_dt.strftime("%d-%b-%Y %H:%M"),  # renamed + mixed date
            "order_amt": "$8,400.00",           # renamed from order_value
            "agreed_rate": "$540.00",           # renamed from contracted_rate
            "status": "Active",                 # renamed from order_status
            "order_date": (promised_dt - timedelta(days=4)).strftime("%m/%d/%Y %H:%M"),
        },
        {
            "shipment_id": bad_oid,             # broken row -> quarantine!
            "client_name": f"Broken Feed Co #{seq}",
            "service_tier": "Standard",
            "carrier": "",                      # missing carrier code!
            "promised_delivery": "2026-12-28T18:00:00Z",
            "order_amt": "$1,950.00",
            "agreed_rate": "$240.00",
            "status": "Active",
            "order_date": "2026-12-23T09:00:00Z",
        },
    ]

    # Out-of-order tracking + duplicate event_id + orphan tracking event
    tracking_batch = [
        {
            "event_id": "EVT-ORD-1001-1",  # Existing seed event_id -> must deduplicate!
            "order_id": "ORD-1001",
            "carrier_code": "VELOCE_EXPRESS",
            "status": "PickedUp",
            "timestamp": "2026-12-18T15:00:00Z",
            "location": "Newark Hub, NJ",
            "notes": "Replayed duplicate webhook from carrier retry",
        },
        {
            "event_id": f"EVT-{oid}-3",    # Delivered arrives BEFORE PickedUp in JSON!
            "order_id": oid,
            "carrier_code": "APEX_FREIGHT",
            "status": "Delivered",
            "timestamp": delivered_dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "location": "Customer Receiving Dock",
            "notes": "Delivered late after schema-drifted batch",
        },
        {
            "event_id": f"EVT-{oid}-1",
            "order_id": oid,
            "carrier_code": "APEX_FREIGHT",
            "status": "PickedUp",
            "timestamp": (promised_dt - timedelta(days=3)).strftime("%b %d, %Y %I:%M %p"),
            "location": "Chicago Sort Facility, IL",
            "notes": "Origin pickup scan (arrived out of order)",
        },
        {
            "event_id": f"EVT-{orphan_oid}-1",
            "order_id": orphan_oid,
            "carrier_code": "VELOCE_EXPRESS",
            "status": "InTransit",
            "timestamp": (DEFAULT_AS_OF_DT - timedelta(hours=10)).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "location": "Memphis Air Hub, TN",
            "notes": "Orphan live webhook with missing ERP order",
        },
    ]

    # Billing batch: 1 EUR overcharge + 1 unreadable currency -> quarantine!
    billing_batch = [
        {
            "inv_id": inv_id,
            "shipment_id": oid,
            "carrier": "APEX_FREIGHT",
            "billed_amount": "1450.00",
            "ccy": "EUR",  # EUR 1450 * 1.08 = $1,566.00 vs contracted $540.00 -> +$1,026.00!
            "billed_at": delivered_dt.strftime("%Y/%m/%d %H:%M:%S"),
            "customer_claim": "0",
        },
        {
            "inv_id": f"INV-BAD-{seq}",
            "shipment_id": oid,
            "carrier": "APEX_FREIGHT",
            "billed_amount": "920.00",
            "ccy": "ZZZ",  # Unsupported currency -> Quarantine!
            "billed_at": "2026-12-30T10:00:00Z",
            "customer_claim": "0",
        },
    ]

    ingest_stats = ingest_records(
        conn,
        erp_rows=erp_batch,
        tracking_rows=tracking_batch,
        billing_rows=billing_batch,
        batch_label=f"live_dirty_feed_{seq}",
    )
    summary = reconcile_all(conn)
    conn.execute(
        """
        INSERT INTO audit_log (timestamp, exception_id, order_id, action, actor, note, impact_usd)
        VALUES (?, ?, ?, 'DIRTY_FEED_SIMULATED', ?, ?, ?)
        """,
        (
            now_utc_iso(),
            f"SIM-{seq}",
            oid,
            actor,
            (
                f"Pushed live dirty feed #{seq} with {len(ingest_stats['schema_mappings'])} schema column mappings, "
                f"{ingest_stats['tracking']['duplicates']} duplicate webhook skipped, "
                f"{ingest_stats['erp']['quarantined'] + ingest_stats['billing']['quarantined']} records quarantined."
            ),
            summary["kpis"]["total_at_risk_usd"],
        ),
    )
    conn.commit()
    return {
        "batch_seq": seq,
        "new_order_id": oid,
        "ingest_stats": ingest_stats,
        "summary": summary,
    }


def apply_exception_action(
    conn: sqlite3.Connection,
    exception_id: str,
    action: str,
    actor: str = "VP Operations",
    note: str = "",
) -> dict[str, Any]:
    """Stretch #4: Record Approve Dispute / Mark Resolved / Escalate in DB and audit log."""
    if action not in ACTION_TO_STATUS:
        return {"ok": False, "error": f"Invalid action '{action}'. Allowed: {list(ACTION_TO_STATUS)}"}

    exc = conn.execute("SELECT * FROM exceptions WHERE exception_id = ?", (exception_id,)).fetchone()
    if not exc:
        return {"ok": False, "error": f"Exception '{exception_id}' not found."}

    new_status = ACTION_TO_STATUS[action]
    now_iso = now_utc_iso()
    conn.execute(
        "UPDATE exceptions SET resolution_status = ?, updated_at = ? WHERE exception_id = ?",
        (new_status, now_iso, exception_id),
    )
    conn.execute(
        """
        INSERT INTO audit_log (timestamp, exception_id, order_id, action, actor, note, impact_usd)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (
            now_iso,
            exception_id,
            exc["order_id"],
            action.upper().replace(" ", "_"),
            actor.strip() or "VP Operations",
            note.strip() or f"Changed status to {new_status}",
            float(exc["impact_usd"]),
        ),
    )
    conn.commit()
    return {
        "ok": True,
        "exception_id": exception_id,
        "resolution_status": new_status,
        "updated_at": now_iso,
    }


def get_exception_detail(conn: sqlite3.Connection, exception_id: str) -> Optional[dict[str, Any]]:
    """Return side-by-side ERP, chronological Tracking, and Billing records for an exception."""
    exc_row = conn.execute("SELECT * FROM exceptions WHERE exception_id = ?", (exception_id,)).fetchone()
    if not exc_row:
        return None
    exc = dict(exc_row)
    exc["details"] = json.loads(exc["details_json"])
    exc["carrier_name"] = CARRIER_METADATA.get(exc["carrier_code"], {}).get("name", exc["carrier_code"])

    oid = exc["order_id"]
    order_row = conn.execute("SELECT * FROM orders WHERE order_id = ?", (oid,)).fetchone()
    erp_record = dict(order_row) if order_row else None

    tracking_rows = conn.execute(
        "SELECT * FROM tracking_events WHERE order_id = ? ORDER BY event_ts ASC, arrival_seq ASC",
        (oid,),
    ).fetchall()
    tracking_records = [dict(r) for r in tracking_rows]
    # Check if events arrived out of order relative to arrival_seq
    out_of_order_detected = False
    for idx in range(1, len(tracking_records)):
        if tracking_records[idx]["arrival_seq"] < tracking_records[idx - 1]["arrival_seq"]:
            out_of_order_detected = True
            break

    invoice_rows = conn.execute(
        "SELECT * FROM invoices WHERE order_id = ? ORDER BY invoice_ts ASC, invoice_id ASC",
        (oid,),
    ).fetchall()
    invoice_records = [dict(r) for r in invoice_rows]

    audit_rows = conn.execute(
        "SELECT * FROM audit_log WHERE exception_id = ? OR order_id = ? ORDER BY id DESC LIMIT 20",
        (exception_id, oid),
    ).fetchall()

    return {
        "exception": exc,
        "erp_record": erp_record,
        "tracking_records": tracking_records,
        "out_of_order_detected": out_of_order_detected,
        "invoice_records": invoice_records,
        "audit_history": [dict(r) for r in audit_rows],
    }


def get_dashboard_payload(
    conn: sqlite3.Connection,
    carrier: Optional[str] = None,
    tier: Optional[str] = None,
    exception_type: Optional[str] = None,
    search: Optional[str] = None,
) -> dict[str, Any]:
    """Assemble full single-screen dashboard state from SQLite."""
    summary = compute_financial_summary(conn)

    clauses = []
    params: list[Any] = []
    if carrier and carrier != "ALL":
        clauses.append("e.carrier_code = ?")
        params.append(carrier)
    if tier and tier != "ALL":
        clauses.append("e.customer_tier = ?")
        params.append(tier)
    if exception_type and exception_type != "ALL":
        type_items = [t.strip() for t in exception_type.split(",") if t.strip()]
        if len(type_items) == 1:
            clauses.append("e.exception_type = ?")
            params.append(type_items[0])
        elif len(type_items) > 1:
            placeholders = ",".join("?" for _ in type_items)
            clauses.append(f"e.exception_type IN ({placeholders})")
            params.extend(type_items)
    if search and search.strip():
        q = f"%{search.strip()}%"
        clauses.append("(e.order_id LIKE ? OR e.summary LIKE ? OR COALESCE(o.customer_name, '') LIKE ?)")
        params.extend([q, q, q])

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    exc_rows = conn.execute(
        f"""
        SELECT e.*, o.customer_name, o.promised_ts, o.contracted_rate_usd, o.order_value_usd, o.order_status
        FROM exceptions e
        LEFT JOIN orders o ON o.order_id = e.order_id
        {where_sql}
        ORDER BY e.impact_usd DESC, e.exception_id ASC
        """,
        params,
    ).fetchall()

    exceptions = []
    for r in exc_rows:
        d = dict(r)
        d["details"] = json.loads(d["details_json"])
        d["carrier_name"] = CARRIER_METADATA.get(d["carrier_code"], {}).get("name", d["carrier_code"])
        exceptions.append(d)

    quarantine_rows = conn.execute(
        "SELECT * FROM quarantine ORDER BY CASE WHEN status='pending' THEN 0 ELSE 1 END, quarantined_at DESC"
    ).fetchall()
    quarantine_list = []
    for q in quarantine_rows:
        qd = dict(q)
        qd["raw_payload"] = json.loads(qd["raw_payload_json"])
        quarantine_list.append(qd)

    audit_rows = conn.execute("SELECT * FROM audit_log ORDER BY id DESC LIMIT 60").fetchall()
    run_rows = conn.execute("SELECT * FROM ingestion_runs ORDER BY id DESC LIMIT 15").fetchall()
    ingestion_runs = []
    for run in run_rows:
        rd = dict(run)
        rd["schema_mappings"] = json.loads(rd["schema_mappings_json"])
        ingestion_runs.append(rd)

    diagnosis = build_diagnosis_and_emails(conn)

    # Distinct filter options
    carriers = [
        {"code": r["carrier_code"], "name": CARRIER_METADATA.get(r["carrier_code"], {}).get("name", "Unassigned / Unknown Carrier" if r["carrier_code"] in ("UNKNOWN", "") else r["carrier_code"])}
        for r in conn.execute("SELECT DISTINCT carrier_code FROM exceptions ORDER BY carrier_code").fetchall()
    ]
    tiers = [r["customer_tier"] for r in conn.execute("SELECT DISTINCT customer_tier FROM exceptions ORDER BY customer_tier").fetchall()]
    types = [r["exception_type"] for r in conn.execute("SELECT DISTINCT exception_type FROM exceptions ORDER BY exception_type").fetchall()]

    return {
        "summary": summary,
        "exceptions": exceptions,
        "quarantine": quarantine_list,
        "diagnosis": diagnosis,
        "audit_log": [dict(r) for r in audit_rows],
        "ingestion_runs": ingestion_runs,
        "filter_options": {
            "carriers": carriers,
            "tiers": tiers,
            "exception_types": types,
        },
    }
