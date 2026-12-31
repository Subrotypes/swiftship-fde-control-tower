"""Part B: Deterministic 3-system reconciliation, dollar sizing, and Top 3 Fixes."""

from __future__ import annotations

import json
import re
import sqlite3
from datetime import datetime, timezone
from typing import Any, Optional

from swiftship.config import (
    BILLING_TOLERANCE_FIXED_USD,
    BILLING_TOLERANCE_PCT,
    CARRIER_METADATA,
    DEFAULT_AS_OF_DT,
    ENTERPRISE_SLA_PENALTY_MIN_USD,
    ENTERPRISE_SLA_PENALTY_PCT,
    ORPHAN_TRACKING_FLAT_LIABILITY_USD,
    STALLED_EXPEDITE_MIN_USD,
    STALLED_EXPEDITE_RISK_PCT,
    STALLED_THRESHOLD_HOURS,
    STANDARD_SLA_PENALTY_MIN_USD,
    STANDARD_SLA_PENALTY_PCT,
    STATUS_PROGRESSION_RANK,
)


def _parse_iso(ts: str) -> datetime:
    normalized = ts[:-1] + "+00:00" if ts.endswith("Z") else ts
    return datetime.fromisoformat(normalized).astimezone(timezone.utc)


def _now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _severity_from_usd(impact_usd: float) -> str:
    if impact_usd >= 1500.0:
        return "critical"
    if impact_usd >= 600.0:
        return "high"
    if impact_usd >= 200.0:
        return "medium"
    return "low"


def _effective_as_of(conn: sqlite3.Connection) -> datetime:
    """Use pinned evaluation baseline unless newer live events arrive beyond it."""
    row = conn.execute("SELECT MAX(event_ts) AS max_ts FROM tracking_events").fetchone()
    if row and row["max_ts"]:
        max_dt = _parse_iso(row["max_ts"])
        if max_dt > DEFAULT_AS_OF_DT:
            return max_dt
    return DEFAULT_AS_OF_DT


_LEADING_CURRENCY_RE = re.compile(
    r"^(?:US\$|RS\.?|INR|USD|EUR|GBP|CAD|\$|€|£|₹)\s*",
    re.IGNORECASE,
)


def format_raw_currency_amount(raw_currency: Any, raw_amount: Any) -> str:
    """Format raw currency + amount cleanly without duplicating leading currency prefixes."""
    ccy = str(raw_currency or "USD").strip().upper() or "USD"
    amt_text = str(raw_amount or "").strip()
    while True:
        stripped = _LEADING_CURRENCY_RE.sub("", amt_text).strip()
        if stripped == amt_text:
            break
        amt_text = stripped
    return f"{ccy} {amt_text}".strip() if amt_text else ccy


def _carrier_display_name(carrier_code: Optional[str]) -> str:
    code = (carrier_code or "").strip()
    if not code or code.upper() == "UNKNOWN":
        return "Unassigned / Unknown Carrier"
    return CARRIER_METADATA.get(code, {}).get("name", code)


def get_orphan_order_ids(conn: sqlite3.Connection) -> list[str]:
    """Return sorted distinct non-ERP Order IDs present across tracking, invoices, or exceptions."""
    rows = conn.execute(
        """
        SELECT DISTINCT oid
        FROM (
            SELECT order_id AS oid FROM tracking_events
            UNION
            SELECT order_id AS oid FROM invoices
            UNION
            SELECT order_id AS oid FROM exceptions
        )
        WHERE oid NOT IN (SELECT order_id FROM orders)
        ORDER BY oid ASC
        """
    ).fetchall()
    return [r["oid"] for r in rows if r["oid"]]


def reconcile_all(conn: sqlite3.Connection) -> dict[str, Any]:
    """Run deterministic reconciliation across ERP, Tracking, and Billing tables."""
    now_iso = _now_iso()
    as_of_dt = _effective_as_of(conn)

    # Preserve ops resolution statuses (dispute_approved / resolved / escalated) across re-runs
    existing_statuses = {
        r["exception_id"]: r["resolution_status"]
        for r in conn.execute("SELECT exception_id, resolution_status FROM exceptions").fetchall()
    }

    orders = {
        r["order_id"]: dict(r)
        for r in conn.execute("SELECT * FROM orders ORDER BY order_id").fetchall()
    }

    # Group tracking events chronologically by event_ts (NOT arrival order!)
    events_by_order: dict[str, list[dict[str, Any]]] = {}
    for r in conn.execute(
        "SELECT * FROM tracking_events ORDER BY order_id, event_ts ASC, arrival_seq ASC"
    ).fetchall():
        events_by_order.setdefault(r["order_id"], []).append(dict(r))

    invoices_by_order: dict[str, list[dict[str, Any]]] = {}
    for r in conn.execute(
        "SELECT * FROM invoices ORDER BY order_id, invoice_ts ASC, invoice_id ASC"
    ).fetchall():
        invoices_by_order.setdefault(r["order_id"], []).append(dict(r))

    raised: list[dict[str, Any]] = []

    def add_exception(
        exception_id: str,
        exception_type: str,
        order_id: str,
        carrier_code: str,
        customer_tier: str,
        tier_flag: str,
        impact_usd: float,
        summary: str,
        details: dict[str, Any],
    ) -> None:
        impact = round(float(impact_usd), 2)
        raised.append(
            {
                "exception_id": exception_id,
                "exception_type": exception_type,
                "order_id": order_id,
                "carrier_code": carrier_code or "UNKNOWN",
                "customer_tier": customer_tier,
                "tier_flag": tier_flag,
                "impact_usd": impact,
                "severity": _severity_from_usd(impact),
                "summary": summary,
                "details_json": json.dumps(details, ensure_ascii=False),
                "resolution_status": existing_statuses.get(exception_id, "open"),
                "created_at": now_iso,
                "updated_at": now_iso,
            }
        )

    # 1. Reconcile all valid ERP orders against Tracking & Billing
    for order_id, order in orders.items():
        tier = order["customer_tier"]
        carrier = order["carrier_code"]
        promised_dt = _parse_iso(order["promised_ts"])
        order_val = float(order["order_value_usd"])
        contracted = float(order["contracted_rate_usd"])
        evts = events_by_order.get(order_id, [])
        invs = invoices_by_order.get(order_id, [])

        primary_invoiced = float(invs[0]["invoiced_usd"]) if invs else 0.0
        total_invoiced = round(sum(float(i["invoiced_usd"]) for i in invs), 2)

        # --- Check A: Contradictory Status (Orphan or conflict) ---
        if order["order_status"] == "Cancelled" and evts:
            latest_evt = evts[-1]
            conflict_impact = round(max(150.0, order_val * 0.12), 2)
            add_exception(
                exception_id=f"EXC-CONFLICT-CANCELLED-{order_id}",
                exception_type="Orphan or conflict",
                order_id=order_id,
                carrier_code=carrier,
                customer_tier=tier,
                tier_flag=tier,
                impact_usd=conflict_impact,
                summary=f"Order cancelled in ERP but carrier recorded {latest_evt['status']} ({latest_evt['event_ts']}).",
                details={
                    "conflict_kind": "cancelled_order_shipped",
                    "erp_status": order["order_status"],
                    "latest_tracking_status": latest_evt["status"],
                    "latest_tracking_ts": latest_evt["event_ts"],
                    "promised_ts": order["promised_ts"],
                    "invoiced_usd": total_invoiced,
                    "contracted_rate_usd": contracted,
                    "order_value_usd": order_val,
                    "as_of_ts": as_of_dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
                },
            )

        # Check timestamp/status progression inversion (e.g., Delivered before PickedUp)
        max_rank_seen = 0
        max_rank_status = ""
        max_rank_ts = ""
        inversion_found: Optional[dict[str, Any]] = None
        for evt in evts:
            rank = STATUS_PROGRESSION_RANK.get(evt["status"], 0)
            if rank < max_rank_seen and max_rank_status == "Delivered":
                inversion_found = {
                    "earlier_ts": max_rank_ts,
                    "earlier_status": max_rank_status,
                    "later_ts": evt["event_ts"],
                    "later_status": evt["status"],
                }
                break
            if rank > max_rank_seen:
                max_rank_seen = rank
                max_rank_status = evt["status"]
                max_rank_ts = evt["event_ts"]

        if inversion_found:
            conflict_impact = round(max(150.0, order_val * 0.12), 2)
            add_exception(
                exception_id=f"EXC-CONFLICT-TIMELINE-{order_id}",
                exception_type="Orphan or conflict",
                order_id=order_id,
                carrier_code=carrier,
                customer_tier=tier,
                tier_flag=tier,
                impact_usd=conflict_impact,
                summary=(
                    f"Contradictory timeline: {inversion_found['earlier_status']} at "
                    f"{inversion_found['earlier_ts']} before {inversion_found['later_status']} at "
                    f"{inversion_found['later_ts']}."
                ),
                details={
                    "conflict_kind": "status_timeline_inversion",
                    **inversion_found,
                    "promised_ts": order["promised_ts"],
                    "invoiced_usd": primary_invoiced,
                    "contracted_rate_usd": contracted,
                    "order_value_usd": order_val,
                    "as_of_ts": as_of_dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
                },
            )

        # --- Check B: SLA Breach & Stalled Shipment (Active orders only) ---
        if order["order_status"] == "Active":
            delivered_evts = [e for e in evts if e["status"] == "Delivered"]
            delivered_evt = delivered_evts[-1] if delivered_evts else None

            if delivered_evt:
                del_dt = _parse_iso(delivered_evt["event_ts"])
                if del_dt > promised_dt:
                    hours_late = round((del_dt - promised_dt).total_seconds() / 3600.0, 1)
                    if tier == "Enterprise":
                        sla_penalty = max(ENTERPRISE_SLA_PENALTY_MIN_USD, order_val * ENTERPRISE_SLA_PENALTY_PCT)
                    else:
                        sla_penalty = max(STANDARD_SLA_PENALTY_MIN_USD, order_val * STANDARD_SLA_PENALTY_PCT)
                    add_exception(
                        exception_id=f"EXC-SLA-{order_id}",
                        exception_type="SLA breach",
                        order_id=order_id,
                        carrier_code=carrier,
                        customer_tier=tier,
                        tier_flag=f"{tier} SLA Breach",
                        impact_usd=sla_penalty,
                        summary=(
                            f"[{tier}] Delivered {hours_late}h after promised deadline "
                            f"({order['promised_ts']} -> {delivered_evt['event_ts']})."
                        ),
                        details={
                            "breach_mode": "delivered_late",
                            "tier_flag": tier,
                            "hours_late": hours_late,
                            "promised_ts": order["promised_ts"],
                            "delivered_ts": delivered_evt["event_ts"],
                            "last_event_ts": evts[-1]["event_ts"] if evts else None,
                            "invoiced_usd": primary_invoiced,
                            "contracted_rate_usd": contracted,
                            "order_value_usd": order_val,
                            "refund_claim_usd": float(invs[0]["refund_claim_usd"]) if invs else 0.0,
                        },
                    )
            else:
                # Still undelivered as of as_of_dt
                if as_of_dt > promised_dt:
                    hours_overdue = round((as_of_dt - promised_dt).total_seconds() / 3600.0, 1)
                    if tier == "Enterprise":
                        sla_penalty = max(ENTERPRISE_SLA_PENALTY_MIN_USD, order_val * ENTERPRISE_SLA_PENALTY_PCT)
                    else:
                        sla_penalty = max(STANDARD_SLA_PENALTY_MIN_USD, order_val * STANDARD_SLA_PENALTY_PCT)
                    last_evt = evts[-1] if evts else None
                    add_exception(
                        exception_id=f"EXC-SLA-{order_id}",
                        exception_type="SLA breach",
                        order_id=order_id,
                        carrier_code=carrier,
                        customer_tier=tier,
                        tier_flag=f"{tier} SLA Breach",
                        impact_usd=sla_penalty,
                        summary=(
                            f"[{tier}] Past promised window by {hours_overdue}h and still undelivered "
                            f"(last status: {last_evt['status'] if last_evt else 'No Scans'})."
                        ),
                        details={
                            "breach_mode": "overdue_undelivered",
                            "tier_flag": tier,
                            "hours_late": hours_overdue,
                            "promised_ts": order["promised_ts"],
                            "delivered_ts": None,
                            "last_event_ts": last_evt["event_ts"] if last_evt else None,
                            "last_status": last_evt["status"] if last_evt else "None",
                            "invoiced_usd": primary_invoiced,
                            "contracted_rate_usd": contracted,
                            "order_value_usd": order_val,
                            "as_of_ts": as_of_dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
                        },
                    )

                # Stalled shipment check: still in transit, no update > 48h
                if evts:
                    latest_evt = evts[-1]
                    latest_dt = _parse_iso(latest_evt["event_ts"])
                    silent_hours = round((as_of_dt - latest_dt).total_seconds() / 3600.0, 1)
                    if silent_hours > STALLED_THRESHOLD_HOURS:
                        stall_risk = max(STALLED_EXPEDITE_MIN_USD, order_val * STALLED_EXPEDITE_RISK_PCT)
                        add_exception(
                            exception_id=f"EXC-STALLED-{order_id}",
                            exception_type="Stalled shipment",
                            order_id=order_id,
                            carrier_code=carrier,
                            customer_tier=tier,
                            tier_flag=tier,
                            impact_usd=stall_risk,
                            summary=(
                                f"No tracking update for {silent_hours}h (>48h) while in transit "
                                f"(last scan: {latest_evt['status']} at {latest_evt['location']})."
                            ),
                            details={
                                "silent_hours": silent_hours,
                                "threshold_hours": STALLED_THRESHOLD_HOURS,
                                "last_status": latest_evt["status"],
                                "last_event_ts": latest_evt["event_ts"],
                                "last_location": latest_evt["location"],
                                "promised_ts": order["promised_ts"],
                                "invoiced_usd": primary_invoiced,
                                "contracted_rate_usd": contracted,
                                "order_value_usd": order_val,
                                "as_of_ts": as_of_dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
                            },
                        )

        # --- Check C: Billing Overcharges (rate variance beyond tolerance, cancelled bill, duplicate bill) ---
        tolerance_usd = round(max(BILLING_TOLERANCE_FIXED_USD, contracted * BILLING_TOLERANCE_PCT), 2)
        for inv_idx, inv in enumerate(invs):
            inv_id = inv["invoice_id"]
            inv_amt = float(inv["invoiced_usd"])
            inv_carrier = (inv.get("carrier_code") or "").strip()
            billing_carrier = inv_carrier or carrier

            if inv_carrier and carrier and inv_carrier != carrier:
                add_exception(
                    exception_id=f"EXC-CONFLICT-CARRIER-{order_id}-{inv_id}",
                    exception_type="Orphan or conflict",
                    order_id=order_id,
                    carrier_code=billing_carrier,
                    customer_tier=tier,
                    tier_flag=tier,
                    impact_usd=inv_amt,
                    summary=(
                        f"Carrier mismatch on invoice {inv_id} (${inv_amt:,.2f}): ERP assigned "
                        f"{_carrier_display_name(carrier)} but billed by {_carrier_display_name(inv_carrier)}."
                    ),
                    details={
                        "conflict_kind": "carrier_mismatch_erp_vs_billing",
                        "erp_carrier_code": carrier,
                        "invoice_carrier_code": inv_carrier,
                        "invoice_id": inv_id,
                        "invoice_ts": inv["invoice_ts"],
                        "invoiced_usd": inv_amt,
                        "contracted_rate_usd": contracted,
                        "promised_ts": order["promised_ts"],
                        "order_value_usd": order_val,
                    },
                )

            if order["order_status"] == "Cancelled":
                add_exception(
                    exception_id=f"EXC-BILL-CANCEL-{order_id}-{inv_id}",
                    exception_type="Billing overcharge",
                    order_id=order_id,
                    carrier_code=billing_carrier,
                    customer_tier=tier,
                    tier_flag=tier,
                    impact_usd=inv_amt,
                    summary=f"Invoice {inv_id} billed ${inv_amt:,.2f} for a Cancelled ERP order.",
                    details={
                        "overcharge_kind": "cancelled_order_billed",
                        "invoice_id": inv_id,
                        "invoice_ts": inv["invoice_ts"],
                        "raw_amount": inv["raw_amount"],
                        "raw_currency": inv["raw_currency"],
                        "invoiced_usd": inv_amt,
                        "contracted_rate_usd": contracted,
                        "promised_ts": order["promised_ts"],
                        "order_value_usd": order_val,
                    },
                )
            elif inv_idx > 0:
                first_inv = invs[0]
                add_exception(
                    exception_id=f"EXC-BILL-DUP-{order_id}-{inv_id}",
                    exception_type="Billing overcharge",
                    order_id=order_id,
                    carrier_code=billing_carrier,
                    customer_tier=tier,
                    tier_flag=tier,
                    impact_usd=inv_amt,
                    summary=(
                        f"Duplicate invoice {inv_id} (${inv_amt:,.2f}) billed after primary invoice "
                        f"{first_inv['invoice_id']}."
                    ),
                    details={
                        "overcharge_kind": "duplicate_invoice",
                        "invoice_id": inv_id,
                        "original_invoice_id": first_inv["invoice_id"],
                        "invoice_ts": inv["invoice_ts"],
                        "raw_amount": inv["raw_amount"],
                        "raw_currency": inv["raw_currency"],
                        "invoiced_usd": inv_amt,
                        "contracted_rate_usd": contracted,
                        "promised_ts": order["promised_ts"],
                        "order_value_usd": order_val,
                    },
                )
            else:
                overcharge_amt = round(inv_amt - contracted, 2)
                if overcharge_amt > tolerance_usd:
                    add_exception(
                        exception_id=f"EXC-BILL-RATE-{order_id}-{inv_id}",
                        exception_type="Billing overcharge",
                        order_id=order_id,
                        carrier_code=billing_carrier,
                        customer_tier=tier,
                        tier_flag=tier,
                        impact_usd=overcharge_amt,
                        summary=(
                            f"Invoice {inv_id} charged ${inv_amt:,.2f} ({format_raw_currency_amount(inv['raw_currency'], inv['raw_amount'])}) "
                            f"vs contracted ${contracted:,.2f} (+${overcharge_amt:,.2f} above ${tolerance_usd:,.2f} tolerance)."
                        ),
                        details={
                            "overcharge_kind": "above_contracted_rate",
                            "invoice_id": inv_id,
                            "invoice_ts": inv["invoice_ts"],
                            "raw_amount": inv["raw_amount"],
                            "raw_currency": inv["raw_currency"],
                            "fx_rate_used": float(inv["fx_rate_used"]),
                            "invoiced_usd": inv_amt,
                            "contracted_rate_usd": contracted,
                            "tolerance_usd": tolerance_usd,
                            "overcharge_usd": overcharge_amt,
                            "promised_ts": order["promised_ts"],
                            "order_value_usd": order_val,
                        },
                    )

    # 2. Orphan Tracking & Orphan Billing records (no matching ERP order)
    orphan_tracking_ids = sorted(oid for oid in events_by_order if oid not in orders)
    orphan_invoice_ids = sorted(oid for oid in invoices_by_order if oid not in orders)
    all_orphan_orders = sorted(set(orphan_tracking_ids) | set(orphan_invoice_ids))

    for oid in all_orphan_orders:
        evts = events_by_order.get(oid, [])
        invs = invoices_by_order.get(oid, [])
        if invs:
            for inv in invs:
                inv_amt = float(inv["invoiced_usd"])
                add_exception(
                    exception_id=f"EXC-ORPHAN-INV-{oid}-{inv['invoice_id']}",
                    exception_type="Orphan or conflict",
                    order_id=oid,
                    carrier_code=inv["carrier_code"],
                    customer_tier="Unknown",
                    tier_flag="Orphan",
                    impact_usd=inv_amt,
                    summary=(
                        f"Orphan invoice {inv['invoice_id']} (${inv_amt:,.2f}) for unknown order {oid} "
                        f"with no ERP match."
                    ),
                    details={
                        "conflict_kind": "orphan_invoice",
                        "invoice_id": inv["invoice_id"],
                        "invoice_ts": inv["invoice_ts"],
                        "raw_amount": inv["raw_amount"],
                        "raw_currency": inv["raw_currency"],
                        "invoiced_usd": inv_amt,
                        "contracted_rate_usd": 0.0,
                        "tracking_events_count": len(evts),
                    },
                )
        elif evts:
            latest_evt = evts[-1]
            evt_word = "event" if len(evts) == 1 else "events"
            # Unmatched carrier movement creates unbilled / disputed freight liability reserve
            add_exception(
                exception_id=f"EXC-ORPHAN-TRK-{oid}",
                exception_type="Orphan or conflict",
                order_id=oid,
                carrier_code=latest_evt["carrier_code"],
                customer_tier="Unknown",
                tier_flag="Orphan",
                impact_usd=ORPHAN_TRACKING_FLAT_LIABILITY_USD,
                summary=(
                    f"{len(evts)} carrier tracking {evt_word} for unknown order {oid} "
                    f"(latest: {latest_evt['status']} at {latest_evt['event_ts']}) with no ERP order "
                    f"(${ORPHAN_TRACKING_FLAT_LIABILITY_USD:,.2f} fixed orphan reserve)."
                ),
                details={
                    "conflict_kind": "orphan_tracking",
                    "tracking_events_count": len(evts),
                    "first_event_ts": evts[0]["event_ts"],
                    "last_event_ts": latest_evt["event_ts"],
                    "last_status": latest_evt["status"],
                    "invoiced_usd": 0.0,
                    "contracted_rate_usd": 0.0,
                    "valuation_rule": (
                        f"Fixed operational & misrouting reserve (${ORPHAN_TRACKING_FLAT_LIABILITY_USD:,.2f} "
                        "per unbilled orphan tracking stream)"
                    ),
                },
            )

    # Replace exceptions table atomically with freshly computed rows
    conn.execute("DELETE FROM exceptions")
    for exc in raised:
        conn.execute(
            """
            INSERT INTO exceptions (
                exception_id, exception_type, order_id, carrier_code,
                customer_tier, tier_flag, impact_usd, severity, summary,
                details_json, resolution_status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                exc["exception_id"],
                exc["exception_type"],
                exc["order_id"],
                exc["carrier_code"],
                exc["customer_tier"],
                exc["tier_flag"],
                exc["impact_usd"],
                exc["severity"],
                exc["summary"],
                exc["details_json"],
                exc["resolution_status"],
                exc["created_at"],
                exc["updated_at"],
            ),
        )
    conn.commit()
    return compute_financial_summary(conn)


def compute_cumulative_funnel(conn: sqlite3.Connection) -> dict[str, Any]:
    """Compute canonical cumulative funnel across all ingestion_runs and live SQLite tables."""
    total_orders_row = conn.execute(
        "SELECT COUNT(*) AS total, SUM(CASE WHEN order_status='Active' THEN 1 ELSE 0 END) AS active_cnt FROM orders"
    ).fetchone()
    total_orders = int(total_orders_row["total"] or 0)
    active_orders = int(total_orders_row["active_cnt"] or 0)
    orphan_orders_count = len(get_orphan_order_ids(conn))

    run_agg = conn.execute(
        """
        SELECT COUNT(*) AS run_count,
               SUM(CASE WHEN batch_label = 'seed_idempotency_rerun' THEN 1 ELSE 0 END) AS rerun_count,
               COALESCE(SUM(erp_total), 0) AS erp_total,
               COALESCE(SUM(erp_inserted), 0) AS erp_inserted,
               COALESCE(SUM(erp_duplicates), 0) AS erp_duplicates,
               COALESCE(SUM(erp_quarantined), 0) AS erp_quarantined,
               COALESCE(SUM(tracking_total), 0) AS tracking_total,
               COALESCE(SUM(tracking_inserted), 0) AS tracking_inserted,
               COALESCE(SUM(tracking_duplicates), 0) AS tracking_duplicates,
               COALESCE(SUM(tracking_quarantined), 0) AS tracking_quarantined,
               COALESCE(SUM(billing_total), 0) AS billing_total,
               COALESCE(SUM(billing_inserted), 0) AS billing_inserted,
               COALESCE(SUM(billing_duplicates), 0) AS billing_duplicates,
               COALESCE(SUM(billing_quarantined), 0) AS billing_quarantined
        FROM ingestion_runs
        """
    ).fetchone()
    replay_dup_agg = conn.execute(
        """
        SELECT
          SUM(CASE WHEN note LIKE 'Fixed & replayed ERP record (duplicate)%' THEN 1 ELSE 0 END) AS erp_replay_dups,
          SUM(CASE WHEN note LIKE 'Fixed & replayed TRACKING record (duplicate)%' THEN 1 ELSE 0 END) AS trk_replay_dups,
          SUM(CASE WHEN note LIKE 'Fixed & replayed BILLING record (duplicate)%' THEN 1 ELSE 0 END) AS bill_replay_dups
        FROM audit_log
        WHERE action = 'QUARANTINE_REPLAYED'
        """
    ).fetchone()
    q_agg = conn.execute(
        """
        SELECT SUM(CASE WHEN source_system='erp' AND status='pending' THEN 1 ELSE 0 END) AS erp_pending,
               SUM(CASE WHEN source_system='erp' AND status='replayed' THEN 1 ELSE 0 END) AS erp_replayed,
               SUM(CASE WHEN source_system='tracking' AND status='pending' THEN 1 ELSE 0 END) AS tracking_pending,
               SUM(CASE WHEN source_system='tracking' AND status='replayed' THEN 1 ELSE 0 END) AS tracking_replayed,
               SUM(CASE WHEN source_system='billing' AND status='pending' THEN 1 ELSE 0 END) AS billing_pending,
               SUM(CASE WHEN source_system='billing' AND status='replayed' THEN 1 ELSE 0 END) AS billing_replayed
        FROM quarantine
        """
    ).fetchone()
    trk_loaded_cnt = int(conn.execute("SELECT COUNT(*) FROM tracking_events").fetchone()[0] or 0)
    inv_loaded_cnt = int(conn.execute("SELECT COUNT(*) FROM invoices").fetchone()[0] or 0)
    cancelled_orders = max(0, total_orders - active_orders)

    erp_raw_received = int(run_agg["erp_total"] or 0)
    erp_dups = int(run_agg["erp_duplicates"] or 0) + int(replay_dup_agg["erp_replay_dups"] or 0)
    erp_pending_q = int(q_agg["erp_pending"] or 0)
    erp_replayed_q = int(q_agg["erp_replayed"] or 0)

    trk_raw_received = int(run_agg["tracking_total"] or 0)
    trk_dups = int(run_agg["tracking_duplicates"] or 0) + int(replay_dup_agg["trk_replay_dups"] or 0)
    trk_pending_q = int(q_agg["tracking_pending"] or 0)
    trk_replayed_q = int(q_agg["tracking_replayed"] or 0)

    bill_raw_received = int(run_agg["billing_total"] or 0)
    bill_dups = int(run_agg["billing_duplicates"] or 0) + int(replay_dup_agg["bill_replay_dups"] or 0)
    bill_pending_q = int(q_agg["billing_pending"] or 0)
    bill_replayed_q = int(q_agg["billing_replayed"] or 0)

    return {
        "run_count": int(run_agg["run_count"] or 0),
        "idempotency_rerun_count": int(run_agg["rerun_count"] or 0),
        "erp": {
            "raw_received": erp_raw_received,
            "loaded": total_orders,
            "active": active_orders,
            "cancelled": cancelled_orders,
            "duplicates": erp_dups,
            "active_quarantine": erp_pending_q,
            "replayed": erp_replayed_q,
            "_inserted_runs": int(run_agg["erp_inserted"] or 0),
            "_quarantined_runs": int(run_agg["erp_quarantined"] or 0),
        },
        "tracking": {
            "raw_received": trk_raw_received,
            "loaded": trk_loaded_cnt,
            "duplicates": trk_dups,
            "active_quarantine": trk_pending_q,
            "replayed": trk_replayed_q,
            "_inserted_runs": int(run_agg["tracking_inserted"] or 0),
            "_quarantined_runs": int(run_agg["tracking_quarantined"] or 0),
        },
        "billing": {
            "raw_received": bill_raw_received,
            "loaded": inv_loaded_cnt,
            "duplicates": bill_dups,
            "active_quarantine": bill_pending_q,
            "replayed": bill_replayed_q,
            "_inserted_runs": int(run_agg["billing_inserted"] or 0),
            "_quarantined_runs": int(run_agg["billing_quarantined"] or 0),
        },
        "orders_orphan": orphan_orders_count,
        "orders_reconciled": total_orders + orphan_orders_count,
        "total_quarantine_pending": erp_pending_q + trk_pending_q + bill_pending_q,
        "total_quarantine_replayed": erp_replayed_q + trk_replayed_q + bill_replayed_q,
    }


def compute_financial_summary(conn: sqlite3.Connection) -> dict[str, Any]:
    """Calculate exact KPIs, SQL breakdowns, and ranked Top 3 Fixes from SQLite."""
    as_of_dt = _effective_as_of(conn)
    total_orders_row = conn.execute(
        "SELECT COUNT(*) AS total, SUM(CASE WHEN order_status='Active' THEN 1 ELSE 0 END) AS active_cnt FROM orders"
    ).fetchone()
    total_orders = int(total_orders_row["total"] or 0)
    active_orders = int(total_orders_row["active_cnt"] or 0)

    orphan_orders_count = len(get_orphan_order_ids(conn))

    quarantine_row = conn.execute(
        "SELECT COUNT(*) AS pending_cnt FROM quarantine WHERE status = 'pending'"
    ).fetchone()
    quarantined_pending = int(quarantine_row["pending_cnt"] or 0)

    total_risk_row = conn.execute(
        "SELECT COALESCE(ROUND(SUM(impact_usd), 2), 0.0) AS total_usd, COUNT(*) AS exc_cnt FROM exceptions"
    ).fetchone()
    total_at_risk_usd = float(total_risk_row["total_usd"] or 0.0)
    total_exceptions = int(total_risk_row["exc_cnt"] or 0)

    status_progress_row = conn.execute(
        """
        SELECT
            COALESCE(ROUND(SUM(CASE WHEN resolution_status = 'dispute_approved' THEN impact_usd ELSE 0 END), 2), 0.0) AS under_dispute_usd,
            COALESCE(ROUND(SUM(CASE WHEN resolution_status = 'resolved' THEN impact_usd ELSE 0 END), 2), 0.0) AS resolved_usd,
            COALESCE(ROUND(SUM(CASE WHEN resolution_status = 'escalated' THEN impact_usd ELSE 0 END), 2), 0.0) AS escalated_usd,
            SUM(CASE WHEN resolution_status != 'open' THEN 1 ELSE 0 END) AS actioned_cnt
        FROM exceptions
        """
    ).fetchone()
    under_dispute_usd = float(status_progress_row["under_dispute_usd"] or 0.0)
    resolved_usd = float(status_progress_row["resolved_usd"] or 0.0)
    escalated_usd = float(status_progress_row["escalated_usd"] or 0.0)
    actioned_exceptions_count = int(status_progress_row["actioned_cnt"] or 0)

    sla_row = conn.execute(
        """
        SELECT COUNT(DISTINCT order_id) AS breached_orders,
               COALESCE(ROUND(SUM(impact_usd), 2), 0.0) AS sla_usd,
               SUM(CASE WHEN customer_tier = 'Enterprise' THEN 1 ELSE 0 END) AS ent_cnt,
               COALESCE(ROUND(SUM(CASE WHEN customer_tier = 'Enterprise' THEN impact_usd ELSE 0 END), 2), 0.0) AS ent_usd,
               SUM(CASE WHEN customer_tier = 'Standard' THEN 1 ELSE 0 END) AS std_cnt,
               COALESCE(ROUND(SUM(CASE WHEN customer_tier = 'Standard' THEN impact_usd ELSE 0 END), 2), 0.0) AS std_usd
        FROM exceptions
        WHERE exception_type = 'SLA breach'
        """
    ).fetchone()
    breached_orders = int(sla_row["breached_orders"] or 0)
    sla_breach_rate_pct = round((breached_orders / active_orders) * 100.0, 1) if active_orders > 0 else 0.0

    # Breakdown by Exception Type (single authoritative source for KPI + Charts + Fixes)
    by_type_rows = conn.execute(
        """
        SELECT exception_type,
               COUNT(*) AS count,
               COALESCE(ROUND(SUM(impact_usd), 2), 0.0) AS total_usd
        FROM exceptions
        GROUP BY exception_type
        ORDER BY total_usd DESC
        """
    ).fetchall()
    by_exception_type = [dict(r) for r in by_type_rows]

    billing_type_row = next(
        (t for t in by_exception_type if t["exception_type"] == "Billing overcharge"),
        None,
    )
    overcharges_count = int(billing_type_row["count"]) if billing_type_row else 0
    overcharges_usd = round(float(billing_type_row["total_usd"]), 2) if billing_type_row else 0.0

    # Breakdown by Carrier
    by_carrier_rows = conn.execute(
        """
        SELECT carrier_code,
               COUNT(*) AS count,
               COALESCE(ROUND(SUM(impact_usd), 2), 0.0) AS total_usd,
               SUM(CASE WHEN exception_type = 'SLA breach' THEN 1 ELSE 0 END) AS sla_count,
               COALESCE(ROUND(SUM(CASE WHEN exception_type = 'SLA breach' THEN impact_usd ELSE 0 END), 2), 0.0) AS sla_usd,
               SUM(CASE WHEN exception_type = 'Billing overcharge' THEN 1 ELSE 0 END) AS overcharge_count,
               COALESCE(ROUND(SUM(CASE WHEN exception_type = 'Billing overcharge' THEN impact_usd ELSE 0 END), 2), 0.0) AS overcharge_usd,
               SUM(CASE WHEN exception_type = 'Stalled shipment' THEN 1 ELSE 0 END) AS stalled_count,
               COALESCE(ROUND(SUM(CASE WHEN exception_type = 'Stalled shipment' THEN impact_usd ELSE 0 END), 2), 0.0) AS stalled_usd,
               SUM(CASE WHEN exception_type = 'Orphan or conflict' THEN 1 ELSE 0 END) AS orphan_count,
               COALESCE(ROUND(SUM(CASE WHEN exception_type = 'Orphan or conflict' THEN impact_usd ELSE 0 END), 2), 0.0) AS orphan_usd
        FROM exceptions
        GROUP BY carrier_code
        ORDER BY total_usd DESC
        """
    ).fetchall()
    by_carrier = []
    for r in by_carrier_rows:
        d = dict(r)
        d["carrier_name"] = _carrier_display_name(d["carrier_code"])
        by_carrier.append(d)

    # Breakdown by Customer Tier
    by_tier_rows = conn.execute(
        """
        SELECT customer_tier,
               COUNT(*) AS count,
               COALESCE(ROUND(SUM(impact_usd), 2), 0.0) AS total_usd
        FROM exceptions
        GROUP BY customer_tier
        ORDER BY total_usd DESC
        """
    ).fetchall()
    by_tier = [dict(r) for r in by_tier_rows]

    # Top 3 Fixes worth the most money (every sub-count & dollar figure computed from the exact filtered rows!)
    all_exc_rows = [dict(r) for r in conn.execute("SELECT * FROM exceptions").fetchall()]

    fix1_rows = [r for r in all_exc_rows if r["exception_type"] in ("SLA breach", "Stalled shipment")]
    fix1_ent_rows = [r for r in fix1_rows if r["exception_type"] == "SLA breach" and r["customer_tier"] == "Enterprise"]
    fix1_std_rows = [r for r in fix1_rows if r["exception_type"] == "SLA breach" and r["customer_tier"] != "Enterprise"]
    fix1_stall_rows = [r for r in fix1_rows if r["exception_type"] == "Stalled shipment"]
    ent_usd = round(sum(float(r["impact_usd"]) for r in fix1_ent_rows), 2)
    std_usd = round(sum(float(r["impact_usd"]) for r in fix1_std_rows), 2)
    stall_usd = round(sum(float(r["impact_usd"]) for r in fix1_stall_rows), 2)
    sla_and_stall_savings = round(ent_usd + std_usd + stall_usd, 2)

    fix1_by_carrier: dict[str, float] = {}
    for r in fix1_rows:
        c_code = r["carrier_code"] or "UNKNOWN"
        fix1_by_carrier[c_code] = round(fix1_by_carrier.get(c_code, 0.0) + float(r["impact_usd"]), 2)
    if len(fix1_by_carrier) >= 1:
        fix1_sorted = sorted(fix1_by_carrier.items(), key=lambda kv: kv[1], reverse=True)
        lead_name = _carrier_display_name(fix1_sorted[0][0])
        if len(fix1_sorted) == 1:
            fix1_scope_label = f"Led by {lead_name}"
            fix1_carrier_note = ""
        else:
            fix1_scope_label = f"Led by {lead_name}, {len(fix1_sorted)} carriers"
            fix1_carrier_note = " Carrier split: " + ", ".join(
                f"{_carrier_display_name(code)} ${amt:,.2f}" for code, amt in fix1_sorted
            ) + "."
    else:
        fix1_scope_label = "Carrier Network"
        fix1_carrier_note = ""

    fix2_rows = [r for r in all_exc_rows if r["exception_type"] == "Billing overcharge"]
    billing_savings = round(sum(float(r["impact_usd"]) for r in fix2_rows), 2)
    fix2_by_carrier: dict[str, dict[str, Any]] = {}
    for r in fix2_rows:
        c_code = r["carrier_code"] or "UNKNOWN"
        entry = fix2_by_carrier.setdefault(c_code, {"name": _carrier_display_name(c_code), "count": 0, "usd": 0.0})
        entry["count"] += 1
        entry["usd"] = round(entry["usd"] + float(r["impact_usd"]), 2)
    fix2_sorted_carriers = sorted(fix2_by_carrier.values(), key=lambda x: x["usd"], reverse=True)
    fix2_scope_label = (
        f"Led by {fix2_sorted_carriers[0]['name']}" if fix2_sorted_carriers else "Carriers"
    )
    fix2_breakdown_text = " + ".join(
        f"${c['usd']:,.2f} across {c['count']} {c['name']} {'bill' if c['count'] == 1 else 'bills'}"
        for c in fix2_sorted_carriers
    ) or "$0.00"

    fix3_rows = [r for r in all_exc_rows if r["exception_type"] == "Orphan or conflict"]
    orphan_conflict_savings = round(sum(float(r["impact_usd"]) for r in fix3_rows), 2)
    orphan_inv_cnt = 0
    orphan_inv_usd = 0.0
    orphan_trk_cnt = 0
    orphan_trk_usd = 0.0
    conflict_cnt = 0
    conflict_usd = 0.0
    for r in fix3_rows:
        kind = json.loads(r["details_json"]).get("conflict_kind", "")
        amt = float(r["impact_usd"])
        if kind == "orphan_invoice":
            orphan_inv_cnt += 1
            orphan_inv_usd = round(orphan_inv_usd + amt, 2)
        elif kind == "orphan_tracking":
            orphan_trk_cnt += 1
            orphan_trk_usd = round(orphan_trk_usd + amt, 2)
        else:
            conflict_cnt += 1
            conflict_usd = round(conflict_usd + amt, 2)

    raw_fixes = [
        {
            "key": "pre_audit_billing",
            "title": f"Block Carrier Overcharges, FX Padding & Duplicate Invoices ({fix2_scope_label})",
            "category": "Billing overcharge",
            "savings_usd": billing_savings,
            "exception_count": len(fix2_rows),
            "action_plan": (
                f"Hold over-rate, FX, duplicate & cancelled bills pre-payout: {fix2_breakdown_text} "
                f"(${billing_savings:,.2f} across {len(fix2_rows)} flagged invoices)."
            ),
        },
        {
            "key": "sla_and_stall_intervention",
            "title": f"24-Hour Proactive Hub Rescue & SLA Routing ({fix1_scope_label})",
            "category": "SLA breach + Stalled shipment",
            "savings_usd": sla_and_stall_savings,
            "exception_count": len(fix1_rows),
            "action_plan": (
                f"Recover ${sla_and_stall_savings:,.2f} across {len(fix1_rows)} issues: "
                f"${ent_usd:,.2f} Enterprise SLA ({len(fix1_ent_rows)} breaches), "
                f"${std_usd:,.2f} Standard SLA ({len(fix1_std_rows)} breaches), "
                f"and ${stall_usd:,.2f} stalled >48h ({len(fix1_stall_rows)} shipments).{fix1_carrier_note}"
            ),
        },
        {
            "key": "erp_webhook_sync",
            "title": "Enforce ERP Order-ID Validation & Status Sync Gate",
            "category": "Orphan or conflict",
            "savings_usd": orphan_conflict_savings,
            "exception_count": len(fix3_rows),
            "action_plan": (
                f"Block missing Order IDs & Cancelled dispatches across {len(fix3_rows)} issues: "
                f"${orphan_inv_usd:,.2f} ({orphan_inv_cnt} orphan invoices at 100% billed), "
                f"${orphan_trk_usd:,.2f} ({orphan_trk_cnt} orphan streams at ${ORPHAN_TRACKING_FLAT_LIABILITY_USD:,.2f} flat reserve each), and "
                f"${conflict_usd:,.2f} ({conflict_cnt} status conflicts)."
            ),
        },
    ]
    raw_fixes.sort(key=lambda item: item["savings_usd"], reverse=True)
    top_3_fixes = []
    for idx, fix in enumerate(raw_fixes[:3], start=1):
        fix["rank"] = idx
        top_3_fixes.append(fix)

    cf_full = compute_cumulative_funnel(conn)
    cumulative_funnel = {
        "run_count": cf_full["run_count"],
        "idempotency_rerun_count": cf_full["idempotency_rerun_count"],
        "erp": {k: v for k, v in cf_full["erp"].items() if not k.startswith("_")},
        "tracking": {k: v for k, v in cf_full["tracking"].items() if not k.startswith("_")},
        "billing": {k: v for k, v in cf_full["billing"].items() if not k.startswith("_")},
        "orders_orphan": cf_full["orders_orphan"],
        "orders_reconciled": cf_full["orders_reconciled"],
        "total_quarantine_pending": cf_full["total_quarantine_pending"],
        "total_quarantine_replayed": cf_full["total_quarantine_replayed"],
    }

    funnel = {
        "run_count": cumulative_funnel["run_count"],
        "erp_raw_total": cf_full["erp"]["raw_received"],
        "erp_inserted_runs": cf_full["erp"]["_inserted_runs"],
        "erp_duplicates": cf_full["erp"]["duplicates"],
        "erp_quarantined_runs": cf_full["erp"]["_quarantined_runs"],
        "orders_valid_loaded": cf_full["erp"]["loaded"],
        "orders_active": cf_full["erp"]["active"],
        "orders_cancelled": cf_full["erp"]["cancelled"],
        "orders_orphan": cf_full["orders_orphan"],
        "orders_reconciled": cf_full["orders_reconciled"],
        "tracking_raw_total": cf_full["tracking"]["raw_received"],
        "tracking_loaded": cf_full["tracking"]["loaded"],
        "tracking_duplicates": cf_full["tracking"]["duplicates"],
        "tracking_quarantined_runs": cf_full["tracking"]["_quarantined_runs"],
        "billing_raw_total": cf_full["billing"]["raw_received"],
        "billing_loaded": cf_full["billing"]["loaded"],
        "billing_duplicates": cf_full["billing"]["duplicates"],
        "billing_quarantined_runs": cf_full["billing"]["_quarantined_runs"],
        "quarantine_pending": cumulative_funnel["total_quarantine_pending"],
        "quarantine_replayed": cumulative_funnel["total_quarantine_replayed"],
        "quarantine_total": (
            cumulative_funnel["total_quarantine_pending"] + cumulative_funnel["total_quarantine_replayed"]
        ),
        "erp_pending": cf_full["erp"]["active_quarantine"],
        "erp_replayed": cf_full["erp"]["replayed"],
        "tracking_pending": cf_full["tracking"]["active_quarantine"],
        "tracking_replayed": cf_full["tracking"]["replayed"],
        "billing_pending": cf_full["billing"]["active_quarantine"],
        "billing_replayed": cf_full["billing"]["replayed"],
    }

    return {
        "as_of_utc": as_of_dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "kpis": {
            "total_at_risk_usd": total_at_risk_usd,
            "sla_breach_rate_pct": sla_breach_rate_pct,
            "breached_orders_count": breached_orders,
            "active_orders_count": active_orders,
            "total_orders_count": total_orders,
            "orphan_orders_count": orphan_orders_count,
            "total_reconciled_orders": total_orders + orphan_orders_count,
            "overcharges_found_usd": overcharges_usd,
            "overcharges_count": overcharges_count,
            "quarantined_records_count": quarantined_pending,
            "total_exceptions_count": total_exceptions,
            "total_exceptions": total_exceptions,
            "enterprise_sla_breaches": int(sla_row["ent_cnt"] or 0),
            "enterprise_sla_usd": float(sla_row["ent_usd"] or 0.0),
            "standard_sla_breaches": int(sla_row["std_cnt"] or 0),
            "standard_sla_usd": float(sla_row["std_usd"] or 0.0),
            "under_dispute_usd": under_dispute_usd,
            "resolved_usd": resolved_usd,
            "escalated_usd": escalated_usd,
            "actioned_exceptions_count": actioned_exceptions_count,
        },
        "funnel": funnel,
        "cumulative_funnel": cumulative_funnel,
        "valuation_rules": {
            "billing_tolerance_fixed_usd": BILLING_TOLERANCE_FIXED_USD,
            "billing_tolerance_pct": BILLING_TOLERANCE_PCT,
            "orphan_tracking_flat_liability_usd": ORPHAN_TRACKING_FLAT_LIABILITY_USD,
            "orphan_tracking_rule": (
                f"Orphan invoices are valued at 100% of invoiced USD; unbilled orphan tracking streams use a fixed "
                f"${ORPHAN_TRACKING_FLAT_LIABILITY_USD:,.2f} operational & misrouting reserve per stream."
            ),
        },
        "by_exception_type": by_exception_type,
        "by_carrier": by_carrier,
        "by_tier": by_tier,
        "top_3_fixes": top_3_fixes,
    }
