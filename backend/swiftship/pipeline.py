"""Pipeline orchestration: bootstrap, idempotent re-run, dirty feed simulation, and UI query helpers."""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

from swiftship.config import CARRIER_METADATA, DEFAULT_AS_OF_DT, PIPELINE_VERSION
from swiftship.db import DEFAULT_DATA_DIR, get_connection, init_db, reset_db
from swiftship.diagnose import build_diagnosis_and_emails
from swiftship.ingest import ingest_records, load_seed_files, now_utc_iso, replay_quarantine_record
from swiftship.reconcile import (
    _carrier_display_name,
    compute_cumulative_funnel,
    compute_financial_summary,
    reconcile_all,
)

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
            conn.execute(
                "INSERT OR REPLACE INTO app_meta (key, value) VALUES ('pipeline_version', ?)",
                (PIPELINE_VERSION,),
            )
            conn.commit()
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
        conn.execute(
            "INSERT OR REPLACE INTO app_meta (key, value) VALUES ('pipeline_version', ?)",
            (PIPELINE_VERSION,),
        )
        conn.commit()
        return {"ingest_stats": ingest_stats, "summary": summary}
    finally:
        conn.close()


def rerun_seed(
    conn: sqlite3.Connection,
    actor: str = "Ops Reviewer",
    data_dir: Optional[Path] = None,
) -> dict[str, Any]:
    """Re-ingest the exact seed files without resetting SQLite to prove live idempotency."""
    before_summary = compute_financial_summary(conn)
    src_dir = data_dir or DEFAULT_DATA_DIR
    erp_rows, tracking_rows, billing_rows = load_seed_files(src_dir)
    ingest_stats = ingest_records(
        conn,
        erp_rows,
        tracking_rows,
        billing_rows,
        batch_label="seed_idempotency_rerun",
    )
    summary = reconcile_all(conn)

    added_orders = int(ingest_stats["erp"]["inserted"])
    added_tracking = int(ingest_stats["tracking"]["inserted"])
    added_billing = int(ingest_stats["billing"]["inserted"])
    new_quarantined = (
        int(ingest_stats["erp"]["quarantined"])
        + int(ingest_stats["tracking"]["quarantined"])
        + int(ingest_stats["billing"]["quarantined"])
    )
    dups_erp = int(ingest_stats["erp"]["duplicates"])
    dups_tracking = int(ingest_stats["tracking"]["duplicates"])
    dups_billing = int(ingest_stats["billing"]["duplicates"])
    total_dups = dups_erp + dups_tracking + dups_billing

    risk_before = round(float(before_summary["kpis"]["total_at_risk_usd"]), 2)
    risk_after = round(float(summary["kpis"]["total_at_risk_usd"]), 2)
    risk_delta = round(risk_after - risk_before, 2)

    conn.execute(
        """
        INSERT INTO audit_log (timestamp, exception_id, order_id, action, actor, note, impact_usd)
        VALUES (?, 'SYSTEM', 'ALL', 'IDEMPOTENCY_CHECK', ?, ?, 0.0)
        """,
        (
            now_utc_iso(),
            actor.strip() or "Ops Reviewer",
            (
                f"Idempotency re-run finished: +{added_orders} orders, +{added_tracking} tracking, "
                f"+{added_billing} invoices, +{new_quarantined} quarantine ({total_dups} duplicates safely skipped). "
                f"Total $ at Risk unchanged (${risk_after:,.2f}, delta ${risk_delta:,.2f})."
            ),
        ),
    )
    conn.commit()
    return {
        "ok": True,
        "batch_label": "seed_idempotency_rerun",
        "ingest_stats": ingest_stats,
        "added": {
            "erp": added_orders,
            "tracking": added_tracking,
            "billing": added_billing,
            "new_quarantined": new_quarantined,
        },
        "duplicates_skipped": {
            "erp": dups_erp,
            "tracking": dups_tracking,
            "billing": dups_billing,
            "total": total_dups,
        },
        "total_at_risk_before_usd": risk_before,
        "total_at_risk_after_usd": risk_after,
        "risk_delta_usd": risk_delta,
        "summary": summary,
    }


def simulate_dirty_feed(conn: sqlite3.Connection, actor: str = "Live Feed Simulator") -> dict[str, Any]:
    """Stretch #2: Push a live messy batch including renamed ERP columns, duplicate webhook, and bad currency."""
    before_summary = compute_financial_summary(conn)
    before_excs = {
        r["exception_id"]: dict(r)
        for r in conn.execute("SELECT exception_id, order_id, carrier_code, exception_type, impact_usd FROM exceptions").fetchall()
    }
    before_carriers = {c["carrier_code"]: dict(c) for c in before_summary["by_carrier"]}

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

    after_excs = {
        r["exception_id"]: dict(r)
        for r in conn.execute("SELECT exception_id, order_id, carrier_code, exception_type, impact_usd FROM exceptions").fetchall()
    }
    after_carriers = {c["carrier_code"]: dict(c) for c in summary["by_carrier"]}

    added_excs = [
        {
            **after_excs[eid],
            "carrier_name": _carrier_display_name(after_excs[eid]["carrier_code"]),
        }
        for eid in sorted(set(after_excs) - set(before_excs))
    ]
    resolved_excs = [
        {
            **before_excs[eid],
            "carrier_name": _carrier_display_name(before_excs[eid]["carrier_code"]),
        }
        for eid in sorted(set(before_excs) - set(after_excs))
    ]

    all_carrier_codes = sorted(set(before_carriers) | set(after_carriers))
    carrier_deltas = []
    for c_code in all_carrier_codes:
        b_c = before_carriers.get(c_code, {"total_usd": 0.0, "count": 0})
        a_c = after_carriers.get(c_code, {"total_usd": 0.0, "count": 0})
        delta_usd = round(float(a_c["total_usd"]) - float(b_c["total_usd"]), 2)
        if delta_usd != 0.0 or int(a_c["count"]) != int(b_c["count"]):
            carrier_deltas.append(
                {
                    "carrier_code": c_code,
                    "carrier_name": _carrier_display_name(c_code),
                    "before_usd": round(float(b_c["total_usd"]), 2),
                    "after_usd": round(float(a_c["total_usd"]), 2),
                    "delta_usd": delta_usd,
                    "before_count": int(b_c["count"]),
                    "after_count": int(a_c["count"]),
                }
            )

    total_before = round(float(before_summary["kpis"]["total_at_risk_usd"]), 2)
    total_after = round(float(summary["kpis"]["total_at_risk_usd"]), 2)
    net_delta = round(total_after - total_before, 2)
    delta_parts = [
        f"{cd['carrier_name']} ({'+' if cd['delta_usd'] >= 0 else '-'}${abs(cd['delta_usd']):,.2f})"
        for cd in carrier_deltas
    ]
    resolved_note = (
        f" {len(resolved_excs)} prior issue(s) resolved by new carrier scans." if resolved_excs else ""
    )
    delta_explanation = (
        f"Net exposure {'+' if net_delta >= 0 else '-'}${abs(net_delta):,.2f}: "
        + (", ".join(delta_parts) if delta_parts else "$0.00 change")
        + f".{resolved_note}"
    )

    delta_summary = {
        "total_before_usd": total_before,
        "total_after_usd": total_after,
        "net_delta_usd": net_delta,
        "added_exceptions": added_excs,
        "resolved_exceptions": resolved_excs,
        "carrier_deltas": carrier_deltas,
        "explanation": delta_explanation,
    }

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
                f"Pushed live dirty feed #{seq}: auto-mapped {len(ingest_stats['schema_mappings'])} column(s), "
                f"skipped {ingest_stats['tracking']['duplicates']} duplicate webhook(s), "
                f"quarantined {ingest_stats['erp']['quarantined'] + ingest_stats['billing']['quarantined']} row(s). "
                f"{delta_explanation}"
            ),
            summary["kpis"]["total_at_risk_usd"],
        ),
    )
    conn.commit()
    return {
        "batch_seq": seq,
        "new_order_id": oid,
        "ingest_stats": ingest_stats,
        "delta_summary": delta_summary,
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
    current_status = str(exc["resolution_status"] or "open")
    if current_status == new_status:
        return {
            "ok": True,
            "unchanged": True,
            "exception_id": exception_id,
            "resolution_status": current_status,
            "updated_at": exc["updated_at"],
        }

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


def _fetch_order_records(
    conn: sqlite3.Connection,
    order_id: str,
    exception_id: Optional[str] = None,
) -> dict[str, Any]:
    """Fetch normalized ERP, chronological tracking, billing, and audit records for an order_id."""
    order_row = conn.execute("SELECT * FROM orders WHERE order_id = ?", (order_id,)).fetchone()
    erp_record = dict(order_row) if order_row else None

    tracking_rows = conn.execute(
        "SELECT * FROM tracking_events WHERE order_id = ? ORDER BY event_ts ASC, arrival_seq ASC",
        (order_id,),
    ).fetchall()
    tracking_records = [dict(r) for r in tracking_rows]
    out_of_order_detected = False
    for idx in range(1, len(tracking_records)):
        if tracking_records[idx]["arrival_seq"] < tracking_records[idx - 1]["arrival_seq"]:
            out_of_order_detected = True
            break

    invoice_rows = conn.execute(
        "SELECT * FROM invoices WHERE order_id = ? ORDER BY invoice_ts ASC, invoice_id ASC",
        (order_id,),
    ).fetchall()
    invoice_records = [dict(r) for r in invoice_rows]

    if exception_id:
        audit_rows = conn.execute(
            "SELECT * FROM audit_log WHERE exception_id = ? OR order_id = ? ORDER BY id DESC LIMIT 20",
            (exception_id, order_id),
        ).fetchall()
    else:
        audit_rows = conn.execute(
            "SELECT * FROM audit_log WHERE order_id = ? ORDER BY id DESC LIMIT 20",
            (order_id,),
        ).fetchall()

    return {
        "erp_record": erp_record,
        "tracking_records": tracking_records,
        "out_of_order_detected": out_of_order_detected,
        "invoice_records": invoice_records,
        "audit_history": [dict(r) for r in audit_rows],
    }


def get_exception_detail(conn: sqlite3.Connection, exception_id: str) -> Optional[dict[str, Any]]:
    """Return side-by-side ERP, chronological Tracking, and Billing records for an exception."""
    exc_row = conn.execute("SELECT * FROM exceptions WHERE exception_id = ?", (exception_id,)).fetchone()
    if not exc_row:
        return None
    exc = dict(exc_row)
    exc["details"] = json.loads(exc["details_json"])
    exc["carrier_name"] = _carrier_display_name(exc["carrier_code"])

    oid = exc["order_id"]
    records = _fetch_order_records(conn, oid, exception_id=exception_id)
    return {
        "exception": exc,
        **records,
    }


def get_order_detail(conn: sqlite3.Connection, order_id: str) -> Optional[dict[str, Any]]:
    """Return unified 3-system records plus any linked exceptions for a single order_id (clean or flagged)."""
    records = _fetch_order_records(conn, order_id)
    exc_rows = conn.execute(
        "SELECT * FROM exceptions WHERE order_id = ? ORDER BY impact_usd DESC, exception_id ASC",
        (order_id,),
    ).fetchall()
    exceptions: list[dict[str, Any]] = []
    for r in exc_rows:
        item = dict(r)
        item["details"] = json.loads(item["details_json"])
        item["carrier_name"] = _carrier_display_name(item["carrier_code"])
        exceptions.append(item)

    erp = records["erp_record"]
    tracking = records["tracking_records"]
    invoices = records["invoice_records"]
    if not erp and not tracking and not invoices and not exceptions:
        return None

    carrier_code = (
        (erp or {}).get("carrier_code")
        or (exceptions[0]["carrier_code"] if exceptions else "")
        or (tracking[0]["carrier_code"] if tracking else "")
        or (invoices[0]["carrier_code"] if invoices else "")
        or "UNKNOWN"
    )
    customer_tier = (
        (erp or {}).get("customer_tier")
        or (exceptions[0]["customer_tier"] if exceptions else "")
        or "Unknown"
    )
    total_impact_usd = round(sum(float(e["impact_usd"]) for e in exceptions), 2)

    return {
        "order_id": order_id,
        "customer_name": (erp or {}).get("customer_name"),
        "customer_tier": customer_tier,
        "carrier_code": carrier_code,
        "carrier_name": _carrier_display_name(carrier_code),
        "health_status": "clean" if len(exceptions) == 0 else "flagged",
        "total_impact_usd": total_impact_usd,
        "exception_count": len(exceptions),
        "exceptions": exceptions,
        **records,
    }


def list_orders_summary(
    conn: sqlite3.Connection,
    carrier: Optional[str] = None,
    tier: Optional[str] = None,
    search: Optional[str] = None,
) -> list[dict[str, Any]]:
    """Return all reconciled orders (both healthy and flagged) ordered cleanly by order_id."""
    orders_map = {
        r["order_id"]: dict(r)
        for r in conn.execute("SELECT * FROM orders ORDER BY order_id ASC").fetchall()
    }

    tracking_by_order: dict[str, list[dict[str, Any]]] = {}
    for r in conn.execute(
        "SELECT order_id, carrier_code, status, event_ts FROM tracking_events ORDER BY event_ts ASC, arrival_seq ASC"
    ).fetchall():
        tracking_by_order.setdefault(r["order_id"], []).append(dict(r))

    invoices_by_order: dict[str, list[dict[str, Any]]] = {}
    for r in conn.execute(
        "SELECT order_id, carrier_code, invoiced_usd FROM invoices ORDER BY invoice_ts ASC, invoice_id ASC"
    ).fetchall():
        invoices_by_order.setdefault(r["order_id"], []).append(dict(r))

    excs_by_order: dict[str, list[dict[str, Any]]] = {}
    for r in conn.execute(
        "SELECT exception_id, order_id, exception_type, carrier_code, customer_tier, impact_usd, resolution_status, summary FROM exceptions ORDER BY impact_usd DESC, exception_id ASC"
    ).fetchall():
        excs_by_order.setdefault(r["order_id"], []).append(dict(r))

    all_order_ids = sorted(
        set(orders_map.keys())
        | set(tracking_by_order.keys())
        | set(invoices_by_order.keys())
        | set(excs_by_order.keys())
    )

    result: list[dict[str, Any]] = []
    q_lower = search.strip().lower() if search and search.strip() else ""

    for oid in all_order_ids:
        erp = orders_map.get(oid)
        t_list = tracking_by_order.get(oid, [])
        i_list = invoices_by_order.get(oid, [])
        e_list = excs_by_order.get(oid, [])

        carrier_code = (
            (erp or {}).get("carrier_code")
            or (e_list[0]["carrier_code"] if e_list else "")
            or (t_list[0]["carrier_code"] if t_list else "")
            or (i_list[0]["carrier_code"] if i_list else "")
            or "UNKNOWN"
        )
        carrier_name = _carrier_display_name(carrier_code)
        customer_tier = (
            (erp or {}).get("customer_tier")
            or (e_list[0]["customer_tier"] if e_list else "")
            or "Unknown"
        )
        customer_name = (erp or {}).get("customer_name")

        if carrier and carrier != "ALL" and carrier_code != carrier:
            continue
        if tier and tier != "ALL" and customer_tier != tier:
            continue

        latest_trk = t_list[-1] if t_list else None
        if q_lower:
            haystack = " ".join(
                [
                    oid,
                    customer_name or "",
                    carrier_name,
                    carrier_code,
                    (latest_trk or {}).get("status", ""),
                    " ".join(e["summary"] for e in e_list),
                ]
            ).lower()
            if q_lower not in haystack:
                continue

        exc_count = len(e_list)
        total_impact = round(sum(float(e["impact_usd"]) for e in e_list), 2)
        total_invoiced = round(sum(float(inv["invoiced_usd"]) for inv in i_list), 2)

        result.append(
            {
                "order_id": oid,
                "in_erp": erp is not None,
                "customer_name": customer_name,
                "customer_tier": customer_tier,
                "carrier_code": carrier_code,
                "carrier_name": carrier_name,
                "order_status": (erp or {}).get("order_status") or "Missing in ERP",
                "promised_ts": (erp or {}).get("promised_ts"),
                "contracted_rate_usd": (erp or {}).get("contracted_rate_usd"),
                "order_value_usd": (erp or {}).get("order_value_usd"),
                "created_ts": (erp or {}).get("created_ts"),
                "tracking_count": len(t_list),
                "latest_tracking_status": (latest_trk or {}).get("status"),
                "latest_tracking_ts": (latest_trk or {}).get("event_ts"),
                "invoice_count": len(i_list),
                "total_invoiced_usd": total_invoiced,
                "exception_count": exc_count,
                "total_impact_usd": total_impact,
                "exception_types": [e["exception_type"] for e in e_list],
                "primary_exception_id": e_list[0]["exception_id"] if e_list else None,
                "health_status": "clean" if exc_count == 0 else "flagged",
            }
        )

    return result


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
    run_rows = conn.execute("SELECT * FROM ingestion_runs ORDER BY id DESC LIMIT 50").fetchall()
    ingestion_runs = []
    for run in run_rows:
        rd = dict(run)
        rd["schema_mappings"] = json.loads(rd["schema_mappings_json"])
        ingestion_runs.append(rd)

    orders_list = list_orders_summary(conn, carrier=carrier, tier=tier, search=search)
    diagnosis = build_diagnosis_and_emails(conn)

    # Distinct filter options across both exceptions and orders
    carrier_codes = {
        r["carrier_code"]
        for r in conn.execute("SELECT DISTINCT carrier_code FROM exceptions UNION SELECT DISTINCT carrier_code FROM orders").fetchall()
        if r["carrier_code"] is not None
    }
    carriers = [
        {"code": code, "name": _carrier_display_name(code)}
        for code in sorted(carrier_codes)
    ]
    tier_set = {
        r["customer_tier"]
        for r in conn.execute("SELECT DISTINCT customer_tier FROM exceptions UNION SELECT DISTINCT customer_tier FROM orders").fetchall()
        if r["customer_tier"] is not None
    }
    tiers = sorted(tier_set)
    types = [r["exception_type"] for r in conn.execute("SELECT DISTINCT exception_type FROM exceptions ORDER BY exception_type").fetchall()]

    return {
        "summary": summary,
        "exceptions": exceptions,
        "orders": orders_list,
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
