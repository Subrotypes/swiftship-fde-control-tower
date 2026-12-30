"""Part B: Deterministic 3-system reconciliation, dollar sizing, and Top 3 Fixes."""

from __future__ import annotations

import json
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
            if order["order_status"] == "Cancelled":
                add_exception(
                    exception_id=f"EXC-BILL-CANCEL-{order_id}-{inv_id}",
                    exception_type="Billing overcharge",
                    order_id=order_id,
                    carrier_code=carrier,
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
                    carrier_code=carrier,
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
                        carrier_code=carrier,
                        customer_tier=tier,
                        tier_flag=tier,
                        impact_usd=overcharge_amt,
                        summary=(
                            f"Invoice {inv_id} charged ${inv_amt:,.2f} ({inv['raw_currency']} {inv['raw_amount']}) "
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
            # Unmatched carrier movement creates unbilled / disputed freight liability estimate
            add_exception(
                exception_id=f"EXC-ORPHAN-TRK-{oid}",
                exception_type="Orphan or conflict",
                order_id=oid,
                carrier_code=latest_evt["carrier_code"],
                customer_tier="Unknown",
                tier_flag="Orphan",
                impact_usd=250.00,
                summary=(
                    f"{len(evts)} carrier tracking event(s) for unknown order {oid} "
                    f"(latest: {latest_evt['status']} at {latest_evt['event_ts']}) with no ERP order."
                ),
                details={
                    "conflict_kind": "orphan_tracking",
                    "tracking_events_count": len(evts),
                    "first_event_ts": evts[0]["event_ts"],
                    "last_event_ts": latest_evt["event_ts"],
                    "last_status": latest_evt["status"],
                    "invoiced_usd": 0.0,
                    "contracted_rate_usd": 0.0,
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


def compute_financial_summary(conn: sqlite3.Connection) -> dict[str, Any]:
    """Calculate exact KPIs, SQL breakdowns, and ranked Top 3 Fixes from SQLite."""
    as_of_dt = _effective_as_of(conn)
    total_orders_row = conn.execute(
        "SELECT COUNT(*) AS total, SUM(CASE WHEN order_status='Active' THEN 1 ELSE 0 END) AS active_cnt FROM orders"
    ).fetchone()
    total_orders = int(total_orders_row["total"] or 0)
    active_orders = int(total_orders_row["active_cnt"] or 0)

    quarantine_row = conn.execute(
        "SELECT COUNT(*) AS pending_cnt FROM quarantine WHERE status = 'pending'"
    ).fetchone()
    quarantined_pending = int(quarantine_row["pending_cnt"] or 0)

    total_risk_row = conn.execute(
        "SELECT COALESCE(ROUND(SUM(impact_usd), 2), 0.0) AS total_usd, COUNT(*) AS exc_cnt FROM exceptions"
    ).fetchone()
    total_at_risk_usd = float(total_risk_row["total_usd"] or 0.0)
    total_exceptions = int(total_risk_row["exc_cnt"] or 0)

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

    overcharge_row = conn.execute(
        """
        SELECT COUNT(*) AS cnt, COALESCE(ROUND(SUM(impact_usd), 2), 0.0) AS total_usd
        FROM exceptions
        WHERE exception_type = 'Billing overcharge'
        """
    ).fetchone()
    overcharges_count = int(overcharge_row["cnt"] or 0)
    overcharges_usd = float(overcharge_row["total_usd"] or 0.0)

    # Breakdown by Exception Type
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
        d["carrier_name"] = CARRIER_METADATA.get(d["carrier_code"], {}).get("name", d["carrier_code"])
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

    # Top 3 Fixes worth the most money (dynamically calculated & ranked from SQLite!)
    type_totals = {r["exception_type"]: float(r["total_usd"]) for r in by_exception_type}
    type_counts = {r["exception_type"]: int(r["count"]) for r in by_exception_type}

    top_billing_carrier = max(
        by_carrier, key=lambda c: c["overcharge_usd"], default={"carrier_name": "Carriers", "overcharge_usd": 0.0}
    )
    top_sla_carrier = max(
        by_carrier, key=lambda c: c["sla_usd"] + c["stalled_usd"], default={"carrier_name": "Carriers", "sla_usd": 0.0}
    )

    billing_savings = round(type_totals.get("Billing overcharge", 0.0), 2)
    sla_and_stall_savings = round(
        type_totals.get("SLA breach", 0.0) + type_totals.get("Stalled shipment", 0.0), 2
    )
    orphan_conflict_savings = round(type_totals.get("Orphan or conflict", 0.0), 2)

    raw_fixes = [
        {
            "key": "pre_audit_billing",
            "title": f"Block Carrier Overcharges, FX Padding & Duplicate Invoices (Led by {top_billing_carrier['carrier_name']})",
            "category": "Billing overcharge",
            "savings_usd": billing_savings,
            "exception_count": type_counts.get("Billing overcharge", 0),
            "action_plan": (
                "Enforce automated rate-card & duplicate-invoice gate before AP payout; "
                f"recover ${billing_savings:,.2f} across {type_counts.get('Billing overcharge', 0)} flagged invoices."
            ),
        },
        {
            "key": "sla_and_stall_intervention",
            "title": f"24-Hour Proactive Hub Rescue & Enterprise SLA Routing ({top_sla_carrier['carrier_name']})",
            "category": "SLA breach + Stalled shipment",
            "savings_usd": sla_and_stall_savings,
            "exception_count": type_counts.get("SLA breach", 0) + type_counts.get("Stalled shipment", 0),
            "action_plan": (
                f"Eliminate ${float(sla_row['ent_usd'] or 0.0):,.2f} in Enterprise SLA penalties "
                f"({int(sla_row['ent_cnt'] or 0)} breaches) and rescue "
                f"{type_counts.get('Stalled shipment', 0)} stalled shipments before crossing 48h."
            ),
        },
        {
            "key": "erp_webhook_sync",
            "title": "Enforce ERP Order-ID Validation & Status Sync Gate",
            "category": "Orphan or conflict",
            "savings_usd": orphan_conflict_savings,
            "exception_count": type_counts.get("Orphan or conflict", 0),
            "action_plan": (
                "Require valid ERP order_id before carrier label creation and stop warehouse dispatch on "
                f"Cancelled orders (${orphan_conflict_savings:,.2f} across "
                f"{type_counts.get('Orphan or conflict', 0)} exceptions)."
            ),
        },
    ]
    raw_fixes.sort(key=lambda item: item["savings_usd"], reverse=True)
    top_3_fixes = []
    for idx, fix in enumerate(raw_fixes[:3], start=1):
        fix["rank"] = idx
        top_3_fixes.append(fix)

    return {
        "as_of_utc": as_of_dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "kpis": {
            "total_at_risk_usd": total_at_risk_usd,
            "sla_breach_rate_pct": sla_breach_rate_pct,
            "breached_orders_count": breached_orders,
            "active_orders_count": active_orders,
            "total_orders_count": total_orders,
            "overcharges_found_usd": overcharges_usd,
            "overcharges_count": overcharges_count,
            "quarantined_records_count": quarantined_pending,
            "total_exceptions_count": total_exceptions,
            "enterprise_sla_breaches": int(sla_row["ent_cnt"] or 0),
            "enterprise_sla_usd": float(sla_row["ent_usd"] or 0.0),
            "standard_sla_breaches": int(sla_row["std_cnt"] or 0),
            "standard_sla_usd": float(sla_row["std_usd"] or 0.0),
        },
        "by_exception_type": by_exception_type,
        "by_carrier": by_carrier,
        "by_tier": by_tier,
        "top_3_fixes": top_3_fixes,
    }
