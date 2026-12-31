"""Part C: Top 3 plain-English root causes & 2 DB-grounded ready-to-send emails."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
import sqlite3
from typing import Any

from swiftship.config import CARRIER_METADATA, PIPELINE_VERSION
from swiftship.grounding import try_llm_polish_diagnosis, verify_text_grounding
from swiftship.reconcile import format_raw_currency_amount


def _resolve_order_amounts(
    exc: dict[str, Any],
    order: dict[str, Any] | None,
    invoices: list[dict[str, Any]],
) -> tuple[float, float, str, float]:
    """Return (total_invoiced_usd, effective_agreed_usd, primary_inv_id, primary_inv_usd)."""
    details = json.loads(exc["details_json"])
    is_cancelled = bool(order and order.get("order_status") == "Cancelled")
    # Effective agreed rate is $0.00 ONLY for orphan orders (no ERP record) or Cancelled ERP orders.
    effective_agreed = (
        0.0 if (order is None or is_cancelled) else round(float(order["contracted_rate_usd"]), 2)
    )
    if invoices:
        total_invoiced = round(sum(float(inv["invoiced_usd"]) for inv in invoices), 2)
        primary_inv_id = invoices[0]["invoice_id"]
        primary_inv_usd = round(float(invoices[0]["invoiced_usd"]), 2)
    else:
        total_invoiced = round(float(details.get("invoiced_usd", 0.0)), 2)
        primary_inv_id = details.get("invoice_id", "No Invoice")
        primary_inv_usd = total_invoiced
    return total_invoiced, effective_agreed, primary_inv_id, primary_inv_usd


def _format_root_cause_template(exc: dict[str, Any], order: dict[str, Any] | None, events: list[dict[str, Any]], invoices: list[dict[str, Any]]) -> str:
    """Build exact plain-English root cause citing order ID, timestamps, and invoiced vs contracted amount."""
    oid = exc["order_id"]
    details = json.loads(exc["details_json"])
    carrier_name = CARRIER_METADATA.get(exc["carrier_code"], {}).get("name", exc["carrier_code"])
    customer = order["customer_name"] if order else "Unknown Customer"
    tier = order["customer_tier"] if order else exc["customer_tier"]

    total_invoiced, contracted, inv_id, _ = _resolve_order_amounts(exc, order, invoices)
    impact = round(float(exc["impact_usd"]), 2)

    if exc["exception_type"] == "SLA breach":
        promised_ts = details.get("promised_ts") or (order["promised_ts"] if order else "N/A")
        delivered_ts = details.get("delivered_ts")
        last_ts = details.get("last_event_ts") or (events[-1]["event_ts"] if events else "N/A")
        hours_late = details.get("hours_late", 0)
        timing_phrase = (
            f"delivered on {delivered_ts} ({hours_late} hours after the promised deadline of {promised_ts})"
            if delivered_ts
            else f"still undelivered past the promised deadline of {promised_ts} (last scan recorded at {last_ts})"
        )
        return (
            f"Order {oid} for {tier} customer {customer} ({carrier_name}) was {timing_phrase}. "
            f"On invoice {inv_id}, SwiftShip was invoiced ${total_invoiced:,.2f} against a contracted rate of ${contracted:,.2f}, "
            f"while the SLA miss triggered a contractual {tier} penalty exposure of ${impact:,.2f}. "
            f"Next step: issue proactive customer update and claim service credit recovery from {carrier_name}."
        )

    if exc["exception_type"] == "Billing overcharge":
        overcharge_kind = details.get("overcharge_kind", "above_contracted_rate")
        inv_ts = details.get("invoice_ts", invoices[0]["invoice_ts"] if invoices else "N/A")
        promised_ts = details.get("promised_ts") or (order["promised_ts"] if order else "N/A")
        target_inv_id = details.get("invoice_id", inv_id)
        target_inv_amt = round(float(details.get("invoiced_usd", total_invoiced)), 2)

        if overcharge_kind == "duplicate_invoice":
            orig_id = details.get("original_invoice_id", inv_id)
            return (
                f"Order {oid} for {tier} account {customer} (promised {promised_ts}) was double-billed by {carrier_name} "
                f"across invoices {orig_id} and {target_inv_id} (dated {inv_ts}), totaling ${total_invoiced:,.2f} invoiced "
                f"against the contracted rate of ${contracted:,.2f}. Duplicate invoice {target_inv_id} adds a ${impact:,.2f} "
                f"unauthorized duplicate charge. Next step: void duplicate {target_inv_id} (${impact:,.2f} credit due) and hold AP payout."
            )
        if overcharge_kind == "cancelled_order_billed":
            created_ts = (order or {}).get("created_ts") or promised_ts
            return (
                f"Order {oid} for {tier} account {customer} (created {created_ts}, scheduled {promised_ts}) was Cancelled in ERP "
                f"with $0.00 valid billing obligation, yet {carrier_name} issued invoice {target_inv_id} on {inv_ts} for "
                f"${target_inv_amt:,.2f}. SwiftShip faces ${impact:,.2f} in invalid cancelled-order charges. "
                f"Next step: reject invoice {target_inv_id} (${impact:,.2f} credit due) and require cancellation confirmation from {carrier_name}."
            )
        tolerance_usd = round(float(details.get("tolerance_usd", max(5.0, contracted * 0.02))), 2)
        return (
            f"Order {oid} for {tier} customer {customer} (promised {promised_ts}) was overbilled by {carrier_name} on "
            f"invoice {target_inv_id} dated {inv_ts}. {carrier_name} billed ${target_inv_amt:,.2f} "
            f"({format_raw_currency_amount(details.get('raw_currency', 'USD'), details.get('raw_amount', ''))}) against the contracted rate of "
            f"${contracted:,.2f} (tolerance threshold ${tolerance_usd:,.2f}), creating a ${impact:,.2f} overcharge delta. "
            f"Next step: short-pay {target_inv_id} to ${contracted:,.2f} and send the formal dispute notice."
        )

    if exc["exception_type"] == "Stalled shipment":
        last_ts = details.get("last_event_ts", "N/A")
        promised_ts = details.get("promised_ts") or (order["promised_ts"] if order else "N/A")
        silent_hours = details.get("silent_hours", 0)
        last_loc = details.get("last_location", "carrier hub")
        return (
            f"Order {oid} for {tier} customer {customer} ({carrier_name}, promised {promised_ts}) has gone silent in transit "
            f"for {silent_hours} hours since its last scan at {last_loc} on {last_ts}. "
            f"Invoice {inv_id} reflects ${total_invoiced:,.2f} invoiced against ${contracted:,.2f} contracted, while "
            f"${impact:,.2f} in expedite and replacement risk is exposed. "
            f"Next step: escalate hub trace with {carrier_name} immediately before the delivery window is missed."
        )

    # Orphan or conflict
    return (
        f"Order {oid} ({carrier_name}) has an unresolved cross-system conflict: {exc['summary']} "
        f"Recorded invoiced amount is ${total_invoiced:,.2f} against valid agreed rate ${contracted:,.2f}, "
        f"putting ${impact:,.2f} at risk. Next step: reconcile order ID with ERP and freeze settlement."
    )


def _build_carrier_dispute_email(carrier_code: str, total_overcharge: float, conn: sqlite3.Connection) -> dict[str, Any]:
    """Build a strictly single-carrier dispute notice verified 100% against SQLite."""
    default_name = "Unassigned / Unknown Carrier" if carrier_code in ("UNKNOWN", "") else carrier_code
    carrier_info = CARRIER_METADATA.get(
        carrier_code,
        {"name": default_name, "billing_email": "billing@carrier.example.com", "ops_rep": "Carrier Billing Team"},
    )

    dispute_items = conn.execute(
        """
        SELECT e.order_id, e.impact_usd, e.summary, e.details_json
        FROM exceptions e
        WHERE e.exception_type = 'Billing overcharge' AND e.carrier_code = ?
        ORDER BY e.impact_usd DESC, e.order_id ASC
        """,
        (carrier_code,),
    ).fetchall()

    dispute_total = round(sum(float(item["impact_usd"]) for item in dispute_items), 2)
    if abs(dispute_total - round(float(total_overcharge), 2)) > 0.01:
        dispute_total = round(float(total_overcharge), 2)

    line_items_text = []
    for item in dispute_items:
        det = json.loads(item["details_json"])
        inv_id = det.get("invoice_id", "N/A")
        inv_usd = float(det.get("invoiced_usd", 0.0))
        con_usd = float(det.get("contracted_rate_usd", 0.0))
        kind = det.get("overcharge_kind", "above_contracted_rate")
        impact_amt = float(item["impact_usd"])
        if kind == "duplicate_invoice":
            orig_id = det.get("original_invoice_id", "primary invoice")
            line_items_text.append(
                f"- Order {item['order_id']} | Invoice {inv_id} (Duplicate of {orig_id}): "
                f"Contracted ${con_usd:,.2f} already billed; Duplicate Invoiced ${inv_usd:,.2f} -> Credit Due: ${impact_amt:,.2f}"
            )
        elif kind == "cancelled_order_billed":
            line_items_text.append(
                f"- Order {item['order_id']} | Invoice {inv_id} (Cancelled Order Billed): "
                f"Cancelled in ERP (Agreed ${con_usd:,.2f}); Invoiced ${inv_usd:,.2f} -> Credit Due: ${impact_amt:,.2f}"
            )
        else:
            line_items_text.append(
                f"- Order {item['order_id']} | Invoice {inv_id} (Above Contracted Rate): "
                f"Invoiced ${inv_usd:,.2f} vs. Contracted ${con_usd:,.2f} -> Credit Due: ${impact_amt:,.2f}"
            )

    carrier_email_subject = (
        f"Formal Billing Dispute & Credit Memo Request (${dispute_total:,.2f}) — {carrier_info['name']}"
    )
    carrier_email_body = (
        f"To: {carrier_info['ops_rep']} ({carrier_info['billing_email']})\n"
        f"Subject: {carrier_email_subject}\n\n"
        f"Hello {carrier_info['name']} Billing Team,\n\n"
        f"Our automated three-way freight audit has identified {len(dispute_items)} billing discrepancies "
        f"totalling ${dispute_total:,.2f} across recent shipments under our contracted rate agreement. "
        f"We are placing the disputed variance amounts on payment hold pending credit memo issuance:\n\n"
        + "\n".join(line_items_text)
        + f"\n\nTotal Credit Requested: ${dispute_total:,.2f}\n\n"
        "Please issue revised invoices or credit memos referencing the exact Invoice IDs and Order IDs above "
        "within 5 business days so we can release undisputed balances promptly.\n\n"
        "Regards,\n"
        "SwiftShip Logistics — Freight Audit & Operations Team"
    )
    carrier_email_grounding = verify_text_grounding(carrier_email_body, conn)
    return {
        "title": "Carrier Dispute Notice",
        "recipient_name": carrier_info["name"],
        "recipient_email": carrier_info["billing_email"],
        "carrier_code": carrier_code,
        "total_disputed_usd": dispute_total,
        "item_count": len(dispute_items),
        "subject": carrier_email_subject,
        "body": carrier_email_body,
        "grounding": carrier_email_grounding,
    }


def _build_carrier_disputes(conn: sqlite3.Connection) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    carrier_rows = conn.execute(
        """
        SELECT carrier_code, COALESCE(ROUND(SUM(impact_usd), 2), 0.0) AS total_overcharge
        FROM exceptions
        WHERE exception_type = 'Billing overcharge'
        GROUP BY carrier_code
        ORDER BY total_overcharge DESC, carrier_code ASC
        """
    ).fetchall()
    if not carrier_rows:
        fallback = _build_carrier_dispute_email("APEX_FREIGHT", 0.0, conn)
        return fallback, [fallback]
    disputes = [
        _build_carrier_dispute_email(r["carrier_code"], float(r["total_overcharge"]), conn)
        for r in carrier_rows
    ]
    return disputes[0], disputes


def build_diagnosis_and_emails(conn: sqlite3.Connection) -> dict[str, Any]:
    """Generate Top 3 grounded root causes and 2 ready-to-send emails from SQLite."""
    top_exc_rows = conn.execute(
        """
        SELECT * FROM exceptions
        ORDER BY impact_usd DESC, exception_id ASC
        LIMIT 3
        """
    ).fetchall()

    gemini_enabled = bool(os.environ.get("GEMINI_API_KEY", "").strip())
    prepared_items: list[dict[str, Any]] = []
    for rank, row in enumerate(top_exc_rows, start=1):
        exc = dict(row)
        oid = exc["order_id"]
        order_row = conn.execute("SELECT * FROM orders WHERE order_id = ?", (oid,)).fetchone()
        order = dict(order_row) if order_row else None
        events = [
            dict(e)
            for e in conn.execute(
                "SELECT * FROM tracking_events WHERE order_id = ? ORDER BY event_ts ASC, arrival_seq ASC",
                (oid,),
            ).fetchall()
        ]
        invoices = [
            dict(i)
            for i in conn.execute(
                "SELECT * FROM invoices WHERE order_id = ? ORDER BY invoice_ts ASC, invoice_id ASC",
                (oid,),
            ).fetchall()
        ]

        details = json.loads(exc["details_json"])
        total_invoiced, effective_agreed, primary_inv_id, _ = _resolve_order_amounts(exc, order, invoices)
        template_prose = _format_root_cause_template(exc, order, events, invoices)
        structured_ctx = {
            "order_id": oid,
            "exception_type": exc["exception_type"],
            "carrier": exc["carrier_code"],
            "customer_tier": exc["customer_tier"],
            "impact_usd": exc["impact_usd"],
            "promised_ts": details.get("promised_ts") or (order["promised_ts"] if order else None),
            "delivered_ts": details.get("delivered_ts"),
            "last_event_ts": details.get("last_event_ts"),
            "invoice_id": details.get("invoice_id") or primary_inv_id,
            "invoiced_usd": total_invoiced,
            "contracted_rate_usd": effective_agreed,
        }
        cache_sig = hashlib.sha256(
            json.dumps(
                {
                    "v": PIPELINE_VERSION,
                    "exc_id": exc["exception_id"],
                    "ctx": structured_ctx,
                    "tpl": template_prose,
                },
                sort_keys=True,
            ).encode("utf-8")
        ).hexdigest()[:20]
        cache_key = f"llm_diag_v2:{cache_sig}"

        cached_entry = None
        if gemini_enabled:
            c_row = conn.execute("SELECT value FROM app_meta WHERE key = ?", (cache_key,)).fetchone()
            if c_row:
                try:
                    cached_entry = json.loads(c_row["value"])
                except Exception:
                    cached_entry = None

        prepared_items.append(
            {
                "rank": rank,
                "exc": exc,
                "oid": oid,
                "order": order,
                "events": events,
                "invoices": invoices,
                "details": details,
                "total_invoiced": total_invoiced,
                "effective_agreed": effective_agreed,
                "template_prose": template_prose,
                "structured_ctx": structured_ctx,
                "cache_key": cache_key,
                "cached_entry": cached_entry,
            }
        )

    uncached_indices = [idx for idx, it in enumerate(prepared_items) if it["cached_entry"] is None]
    llm_results: dict[int, tuple[str, dict[str, Any]]] = {}
    if uncached_indices:
        if gemini_enabled and len(uncached_indices) > 1:
            # Execute uncached LLM calls concurrently with a thread-local SQLite guard so latency stays under ~1s
            def _worker(idx: int) -> tuple[int, tuple[str, dict[str, Any]]]:
                it = prepared_items[idx]
                return idx, try_llm_polish_diagnosis(it["structured_ctx"], it["template_prose"], conn)

            with ThreadPoolExecutor(max_workers=len(uncached_indices)) as pool:
                for idx, res_pair in pool.map(_worker, uncached_indices):
                    llm_results[idx] = res_pair
        else:
            for idx in uncached_indices:
                it = prepared_items[idx]
                llm_results[idx] = try_llm_polish_diagnosis(it["structured_ctx"], it["template_prose"], conn)

    top_3_diagnoses: list[dict[str, Any]] = []
    cache_dirty = False
    for idx, it in enumerate(prepared_items):
        exc = it["exc"]
        oid = it["oid"]
        order = it["order"]
        events = it["events"]
        invoices = it["invoices"]
        details = it["details"]
        total_invoiced = it["total_invoiced"]
        effective_agreed = it["effective_agreed"]
        template_prose = it["template_prose"]

        if it["cached_entry"] is not None:
            final_prose = str(it["cached_entry"]["root_cause"])
            engine_meta = dict(it["cached_entry"]["engine_meta"])
        else:
            final_prose, engine_meta = llm_results[idx]
            if (
                gemini_enabled
                and not engine_meta.get("fallback_used")
                and engine_meta.get("engine") == "gemini_llm_grounded"
            ):
                # Enforce that exact formatted invoiced & agreed figures and order_id survive rewrite
                required_tokens = (
                    oid,
                    f"${total_invoiced:,.2f}",
                    f"${effective_agreed:,.2f}",
                )
                if not all(tok in final_prose for tok in required_tokens):
                    final_prose = template_prose
                    engine_meta = {
                        "engine": "deterministic_template_after_token_guard",
                        "fallback_used": True,
                        "fallback_reason": "LLM omitted a required ID or dollar amount; enforced verified template.",
                        "grounding": verify_text_grounding(template_prose, conn),
                    }

        footer_and_body_check = verify_text_grounding(
            f"{final_prose}\nInvoiced: ${total_invoiced:,.2f} vs Agreed: ${effective_agreed:,.2f} (Exposure: ${exc['impact_usd']:,.2f})",
            conn,
        )
        if not footer_and_body_check["passed"]:
            final_prose = template_prose
            footer_and_body_check = verify_text_grounding(
                f"{template_prose}\nInvoiced: ${total_invoiced:,.2f} vs Agreed: ${effective_agreed:,.2f} (Exposure: ${exc['impact_usd']:,.2f})",
                conn,
            )
            engine_meta = {
                "engine": "deterministic_template_after_footer_grounding",
                "fallback_used": True,
                "fallback_reason": "Footer or body failed SQLite grounding; enforced verified template fallback.",
                "grounding": footer_and_body_check,
            }
        else:
            engine_meta = {**engine_meta, "grounding": footer_and_body_check}

        if (
            gemini_enabled
            and it["cached_entry"] is None
            and not engine_meta.get("fallback_used")
            and engine_meta.get("engine") == "gemini_llm_grounded"
        ):
            conn.execute(
                "INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)",
                (
                    it["cache_key"],
                    json.dumps({"root_cause": final_prose, "engine_meta": engine_meta}, ensure_ascii=False),
                ),
            )
            cache_dirty = True

        top_3_diagnoses.append(
            {
                "rank": it["rank"],
                "exception_id": exc["exception_id"],
                "exception_type": exc["exception_type"],
                "order_id": oid,
                "customer_name": order["customer_name"] if order else "Unmatched ERP Order",
                "customer_tier": exc["customer_tier"],
                "carrier_code": exc["carrier_code"],
                "carrier_name": CARRIER_METADATA.get(exc["carrier_code"], {}).get("name", exc["carrier_code"]),
                "impact_usd": exc["impact_usd"],
                "invoiced_usd": total_invoiced,
                "contracted_rate_usd": effective_agreed,
                "timestamps": {
                    "created_ts": order["created_ts"] if order else None,
                    "promised_ts": details.get("promised_ts") or (order["promised_ts"] if order else None),
                    "delivered_ts": details.get("delivered_ts"),
                    "last_event_ts": details.get("last_event_ts") or (events[-1]["event_ts"] if events else None),
                    "invoice_ts": details.get("invoice_ts") or (invoices[0]["invoice_ts"] if invoices else None),
                },
                "root_cause": final_prose,
                "engine_meta": engine_meta,
            }
        )
    if cache_dirty:
        conn.commit()
    top_3_diagnoses.sort(key=lambda item: (-float(item["impact_usd"]), item["exception_id"]))
    for idx, item in enumerate(top_3_diagnoses, start=1):
        item["rank"] = idx

    primary_carrier_dispute, all_carrier_disputes = _build_carrier_disputes(conn)

    # --- Email 2: Ready-to-Send Customer Update Email ---
    top_cust_exc_row = conn.execute(
        """
        SELECT e.*, o.customer_name, o.promised_ts, o.contracted_rate_usd
        FROM exceptions e
        JOIN orders o ON o.order_id = e.order_id
        WHERE e.exception_type IN ('SLA breach', 'Stalled shipment')
        ORDER BY CASE WHEN e.customer_tier = 'Enterprise' THEN 0 ELSE 1 END, e.impact_usd DESC
        LIMIT 1
        """
    ).fetchone()

    if top_cust_exc_row:
        c_exc = dict(top_cust_exc_row)
        c_det = json.loads(c_exc["details_json"])
        c_oid = c_exc["order_id"]
        c_name = c_exc["customer_name"]
        c_tier = c_exc["customer_tier"]
        c_promised = c_exc["promised_ts"]
        c_carrier = CARRIER_METADATA.get(c_exc["carrier_code"], {}).get("name", c_exc["carrier_code"])
        c_credit = float(c_exc["impact_usd"])
        c_delivered = c_det.get("delivered_ts")
        c_last_ts = c_det.get("last_event_ts") or "latest hub scan"

        if c_delivered:
            status_line = (
                f"Your {c_tier} shipment {c_oid} (via {c_carrier}) was promised for delivery by {c_promised} "
                f"and completed delivery at {c_delivered} ({c_det.get('hours_late', 0)} hours behind schedule)."
            )
            action_line = (
                f"Because delivery missed our {c_tier} SLA window, we have automatically approved an SLA service credit "
                f"of ${c_credit:,.2f} to your account—no ticket or claim form is needed from your team."
            )
        else:
            status_line = (
                f"Your {c_tier} shipment {c_oid} (via {c_carrier}, promised {c_promised}) is currently delayed in transit "
                f"(last carrier scan recorded at {c_last_ts})."
            )
            action_line = (
                f"Our operations team has opened a priority trace with {c_carrier} for immediate dispatch, and we have "
                f"pre-authorized an SLA protection credit of ${c_credit:,.2f} on your account."
            )

        customer_email_subject = f"Proactive Delivery Update & SLA Credit (${c_credit:,.2f}) — Order {c_oid}"
        customer_email_body = (
            f"To: Operations & Supply Chain Lead, {c_name}\n"
            f"Subject: {customer_email_subject}\n\n"
            f"Dear {c_name} Team,\n\n"
            f"We are writing to proactively update you on {c_tier} Order {c_oid}.\n\n"
            f"{status_line}\n\n"
            f"{action_line}\n\n"
            f"Your dedicated SwiftShip account team is monitoring {c_oid} through final reconciliation and will confirm "
            "credit posting on your next statement.\n\n"
            "Thank you for your partnership,\n"
            "SwiftShip Logistics — Customer Operations"
        )
    else:
        c_oid = "N/A"
        c_name = "Valued Customer"
        c_credit = 0.0
        customer_email_subject = "SwiftShip Delivery Status Update"
        customer_email_body = "All active customer shipments are currently on schedule with zero SLA breaches."

    customer_email_grounding = verify_text_grounding(customer_email_body, conn)

    return {
        "top_3_diagnoses": top_3_diagnoses,
        "emails": {
            "carrier_dispute": primary_carrier_dispute,
            "carrier_disputes": all_carrier_disputes,
            "customer_update": {
                "title": "Customer Proactive SLA Update",
                "recipient_name": c_name,
                "order_id": c_oid,
                "credit_usd": c_credit,
                "subject": customer_email_subject,
                "body": customer_email_body,
                "grounding": customer_email_grounding,
            },
        },
    }
