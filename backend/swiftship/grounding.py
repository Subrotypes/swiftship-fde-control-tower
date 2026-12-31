"""Code-level grounding checker & optional LLM prose generator with template fallback."""

from __future__ import annotations

import json
import os
import re
import sqlite3
from typing import Any, Optional

import httpx

ID_PATTERN = re.compile(r"\b(?:ORD|INV|EVT|QRN)-[A-Z0-9-]+\b")
DOLLAR_PATTERN = re.compile(r"\$((?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]{1,2})?)")


def collect_grounding_facts(conn: sqlite3.Connection) -> dict[str, Any]:
    """Build exact set of valid IDs and dollar amounts directly from SQLite."""
    valid_ids: set[str] = set()
    valid_amounts: set[float] = set()

    for r in conn.execute("SELECT order_id, order_value_usd, contracted_rate_usd FROM orders").fetchall():
        valid_ids.add(r["order_id"])
        valid_amounts.add(round(float(r["order_value_usd"]), 2))
        valid_amounts.add(round(float(r["contracted_rate_usd"]), 2))

    for r in conn.execute("SELECT event_id, order_id FROM tracking_events").fetchall():
        valid_ids.add(r["event_id"])
        valid_ids.add(r["order_id"])

    for r in conn.execute("SELECT invoice_id, order_id, invoiced_usd, refund_claim_usd FROM invoices").fetchall():
        valid_ids.add(r["invoice_id"])
        valid_ids.add(r["order_id"])
        valid_amounts.add(round(float(r["invoiced_usd"]), 2))
        valid_amounts.add(round(float(r["refund_claim_usd"]), 2))

    for r in conn.execute("SELECT quarantine_id FROM quarantine").fetchall():
        valid_ids.add(r["quarantine_id"])

    # Also include per-order summed invoice totals and per-exception / per-carrier / per-type sums
    for r in conn.execute(
        "SELECT COALESCE(ROUND(SUM(invoiced_usd), 2), 0.0) AS s FROM invoices GROUP BY order_id"
    ).fetchall():
        valid_amounts.add(round(float(r["s"]), 2))

    for r in conn.execute("SELECT impact_usd, details_json FROM exceptions").fetchall():
        valid_amounts.add(round(float(r["impact_usd"]), 2))
        try:
            details = json.loads(r["details_json"])
            for k in ("invoiced_usd", "contracted_rate_usd", "order_value_usd", "overcharge_usd", "tolerance_usd", "refund_claim_usd"):
                if k in details and details[k] is not None:
                    valid_amounts.add(round(float(details[k]), 2))
        except Exception:
            pass

    for r in conn.execute(
        "SELECT COALESCE(ROUND(SUM(impact_usd), 2), 0.0) AS s FROM exceptions GROUP BY carrier_code"
    ).fetchall():
        valid_amounts.add(round(float(r["s"]), 2))

    for r in conn.execute(
        "SELECT COALESCE(ROUND(SUM(impact_usd), 2), 0.0) AS s FROM exceptions WHERE exception_type = 'Billing overcharge' GROUP BY carrier_code"
    ).fetchall():
        valid_amounts.add(round(float(r["s"]), 2))

    for r in conn.execute(
        "SELECT COALESCE(ROUND(SUM(impact_usd), 2), 0.0) AS s FROM exceptions GROUP BY exception_type"
    ).fetchall():
        valid_amounts.add(round(float(r["s"]), 2))

    sla_stall_row = conn.execute(
        "SELECT COALESCE(ROUND(SUM(impact_usd), 2), 0.0) AS s FROM exceptions WHERE exception_type IN ('SLA breach', 'Stalled shipment')"
    ).fetchone()
    if sla_stall_row:
        valid_amounts.add(round(float(sla_stall_row["s"]), 2))

    tot_row = conn.execute("SELECT COALESCE(ROUND(SUM(impact_usd), 2), 0.0) AS s FROM exceptions").fetchone()
    if tot_row:
        valid_amounts.add(round(float(tot_row["s"]), 2))

    # Add common threshold constants explicitly referenced in prose (e.g., $5.00 tolerance, $250 floor, $0.00)
    valid_amounts.update({0.0, 5.0, 75.0, 180.0, 250.0})

    return {
        "valid_ids": valid_ids,
        "valid_amounts": valid_amounts,
    }


def verify_text_grounding(text: str, conn: sqlite3.Connection) -> dict[str, Any]:
    """Verify every ID and dollar figure in text matches the SQLite database."""
    facts = collect_grounding_facts(conn)
    found_ids = sorted(set(ID_PATTERN.findall(text)))
    raw_dollars = DOLLAR_PATTERN.findall(text)
    found_amounts = sorted({round(float(d.replace(",", "")), 2) for d in raw_dollars})

    mismatched_ids = [item for item in found_ids if item not in facts["valid_ids"]]
    mismatched_amounts = [
        amt
        for amt in found_amounts
        if not any(abs(amt - valid) <= 0.01 for valid in facts["valid_amounts"])
    ]

    passed = len(mismatched_ids) == 0 and len(mismatched_amounts) == 0
    return {
        "passed": passed,
        "checked_ids": found_ids,
        "checked_amounts_usd": found_amounts,
        "mismatched_ids": mismatched_ids,
        "mismatched_amounts_usd": mismatched_amounts,
    }


def try_llm_polish_diagnosis(
    structured_context: dict[str, Any],
    fallback_text: str,
    conn: sqlite3.Connection,
) -> tuple[str, dict[str, Any]]:
    """Optionally enhance prose using Gemini/OpenAI if configured, with strict grounding check + template fallback."""
    gemini_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not gemini_key:
        check = verify_text_grounding(fallback_text, conn)
        return fallback_text, {
            "engine": "deterministic_template",
            "fallback_used": True,
            "fallback_reason": "No server LLM key configured (public zero-key mode)",
            "grounding": check,
        }

    prompt = (
        "You are a Forward Deployed Engineer writing 3 crisp, complete plain-English sentences for a VP of Operations.\n"
        "Rules:\n"
        "1. Preserve every exact Order ID, Invoice ID, UTC timestamp, and comma-formatted dollar figure (e.g. $2,280.00) verbatim.\n"
        "2. Keep every exact dollar value from the facts (invoiced amount, contracted rate, exposure impact). Do NOT invent or round any number.\n"
        "3. Use plain business English only — NEVER include code/JSON field names such as impact_usd, invoiced_usd, or contracted_rate_usd.\n"
        "4. Always end with a complete sentence ending in a period.\n\n"
        f"REFERENCE SUMMARY:\n{fallback_text}\n\n"
        f"FACTS:\n{json.dumps(structured_context, indent=2)}"
    )
    try:
        resp = httpx.post(
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
            params={"key": gemini_key},
            json={
                "contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": {
                    "temperature": 0.1,
                    "maxOutputTokens": 450,
                    "thinkingConfig": {"thinkingBudget": 0},
                },
            },
            timeout=10.0,
        )
        resp.raise_for_status()
        data = resp.json()
        cand0 = data["candidates"][0]
        finish_reason = cand0.get("finishReason", "STOP")
        candidate = cand0["content"]["parts"][0]["text"].strip()
        leaked_field_names = ("impact_usd", "invoiced_usd", "contracted_rate_usd", "promised_ts", "delivered_ts")
        if (
            finish_reason == "MAX_TOKENS"
            or not candidate.endswith((".", "!", "?"))
            or any(tok in candidate for tok in leaked_field_names)
        ):
            fb_check = verify_text_grounding(fallback_text, conn)
            return fallback_text, {
                "engine": "deterministic_template_after_quality_guard",
                "fallback_used": True,
                "fallback_reason": f"LLM response incomplete or leaked field name ({finish_reason}); used verified template fallback.",
                "grounding": fb_check,
            }
        check = verify_text_grounding(candidate, conn)
        if check["passed"]:
            return candidate, {
                "engine": "gemini_llm_grounded",
                "fallback_used": False,
                "fallback_reason": None,
                "grounding": check,
            }
        # LLM failed grounding -> reject and fall back safely!
        fb_check = verify_text_grounding(fallback_text, conn)
        return fallback_text, {
            "engine": "deterministic_template_after_grounding_rejection",
            "fallback_used": True,
            "fallback_reason": (
                f"LLM output rejected by grounding check: mismatched_ids={check['mismatched_ids']}, "
                f"mismatched_amounts={check['mismatched_amounts_usd']}"
            ),
            "grounding": fb_check,
        }
    except Exception as exc:
        fb_check = verify_text_grounding(fallback_text, conn)
        return fallback_text, {
            "engine": "deterministic_template_after_api_error",
            "fallback_used": True,
            "fallback_reason": f"LLM API unavailable ({type(exc).__name__}); used verified template fallback.",
            "grounding": fb_check,
        }
