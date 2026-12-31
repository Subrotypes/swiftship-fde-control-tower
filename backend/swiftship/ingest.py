"""Part A: Safe, idempotent ingestion with schema normalization and quarantine."""

from __future__ import annotations

import csv
import hashlib
import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

import sqlite3

from swiftship.config import (
    BILLING_COLUMN_ALIASES,
    CURRENCY_SYMBOLS,
    ERP_COLUMN_ALIASES,
    FX_RATES_TO_USD,
    VALID_CUSTOMER_TIERS,
    VALID_TRACKING_STATUSES,
)

DATE_PATTERNS = [
    "%Y-%m-%dT%H:%M:%SZ",
    "%Y-%m-%d %H:%M:%S",
    "%Y-%m-%d %H:%M",
    "%Y-%m-%d",
    "%Y/%m/%d %H:%M:%S",
    "%Y/%m/%d %H:%M",
    "%Y/%m/%d",
    "%m/%d/%Y %H:%M:%S",
    "%m/%d/%Y %H:%M",
    "%m/%d/%Y",
    "%d-%b-%Y %H:%M:%S",
    "%d-%b-%Y %H:%M",
    "%d-%b-%Y",
    "%b %d, %Y %I:%M %p",
    "%b %d, %Y %H:%M",
    "%b %d, %Y",
]

CARRIER_ALIASES = {
    "APEX": "APEX_FREIGHT",
    "APEX FREIGHT": "APEX_FREIGHT",
    "APEX_FREIGHT": "APEX_FREIGHT",
    "VELOCE": "VELOCE_EXPRESS",
    "VELOCE EXPRESS": "VELOCE_EXPRESS",
    "VELOCE_EXPRESS": "VELOCE_EXPRESS",
    "SWIFTLINE": "SWIFTLINE_CARGO",
    "SWIFTLINE CARGO": "SWIFTLINE_CARGO",
    "SWIFTLINE_CARGO": "SWIFTLINE_CARGO",
}


def now_utc_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_timestamp(raw_val: Any) -> tuple[Optional[str], Optional[str]]:
    """Parse mixed date/timestamp formats into canonical UTC ISO-8601 string."""
    if raw_val is None:
        return None, "Missing required timestamp/date"
    text = str(raw_val).strip()
    if not text:
        return None, "Empty timestamp/date"

    # Try standard ISO-8601 with offsets (+05:30, Z, etc.)
    try:
        normalized = text[:-1] + "+00:00" if text.endswith("Z") else text
        dt = datetime.fromisoformat(normalized)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        else:
            dt = dt.astimezone(timezone.utc)
        return dt.strftime("%Y-%m-%dT%H:%M:%SZ"), None
    except ValueError:
        pass

    for fmt in DATE_PATTERNS:
        try:
            dt = datetime.strptime(text, fmt).replace(tzinfo=timezone.utc)
            return dt.strftime("%Y-%m-%dT%H:%M:%SZ"), None
        except ValueError:
            continue

    return None, f"Unparseable date/timestamp: '{text}'"


def parse_money(
    raw_val: Any,
    explicit_currency: Optional[str] = None,
    field_name: str = "amount",
    allow_zero: bool = False,
) -> tuple[Optional[float], Optional[str], float, Optional[str]]:
    """Parse mixed currency strings into (amount_usd, iso_currency, fx_rate, error)."""
    if raw_val is None:
        return None, None, 1.0, f"Missing required monetary field: {field_name}"

    text = str(raw_val).strip()
    if not text:
        return None, None, 1.0, f"Empty monetary field: {field_name}"

    detected_ccy: Optional[str] = None
    if explicit_currency and str(explicit_currency).strip():
        raw_ccy = str(explicit_currency).strip().upper()
        detected_ccy = CURRENCY_SYMBOLS.get(raw_ccy, raw_ccy)

    # Check prefix/suffix currency symbols or alpha codes in text
    cleaned = text.replace(",", "").strip()
    symbol_match = re.match(r"^(US\$|RS\.?|INR|USD|EUR|GBP|CAD|[A-Z]{3}|\$|€|£|₹)\s*(.+)$", cleaned, re.IGNORECASE)
    if symbol_match:
        token = symbol_match.group(1).upper()
        num_part = symbol_match.group(2).strip()
        parsed_ccy = CURRENCY_SYMBOLS.get(token, token)
        if not detected_ccy:
            detected_ccy = parsed_ccy
        elif parsed_ccy in FX_RATES_TO_USD:
            detected_ccy = parsed_ccy
        cleaned = num_part
    else:
        suffix_match = re.match(r"^([+-]?[0-9]*\.?[0-9]+)\s*(USD|EUR|GBP|INR|CAD|[A-Z]{3})$", cleaned, re.IGNORECASE)
        if suffix_match:
            cleaned = suffix_match.group(1)
            token = suffix_match.group(2).upper()
            detected_ccy = CURRENCY_SYMBOLS.get(token, token)

    # Handle sign before symbol like "$-125.00" -> cleaned is "-125.00"
    if not detected_ccy:
        detected_ccy = "USD"

    if detected_ccy not in FX_RATES_TO_USD:
        return None, None, 1.0, f"Unsupported currency code: '{detected_ccy}'"

    try:
        numeric_val = float(cleaned)
    except ValueError:
        return None, None, 1.0, f"Unparseable monetary amount for {field_name}: '{text}'"

    if numeric_val < 0 or (not allow_zero and numeric_val == 0):
        return None, None, 1.0, f"Invalid non-positive monetary amount for {field_name}: '{text}'"

    fx_rate = FX_RATES_TO_USD[detected_ccy]
    amount_usd = round(numeric_val * fx_rate, 2)
    return amount_usd, detected_ccy, fx_rate, None


def normalize_carrier(raw_carrier: Any) -> str:
    text = str(raw_carrier or "").strip()
    if not text:
        return ""
    return CARRIER_ALIASES.get(text.upper(), text.upper().replace(" ", "_"))


def normalize_row_columns(
    raw_row: dict[str, Any],
    alias_map: dict[str, str],
    source_name: str,
    seen_mappings: dict[tuple[str, str], dict[str, str]],
) -> dict[str, Any]:
    """Normalize incoming dict keys using alias map and record schema drift."""
    normalized: dict[str, Any] = {}
    for raw_k, val in raw_row.items():
        if raw_k is None:
            continue
        clean_k = str(raw_k).strip().lower().replace(" ", "_")
        canonical_k = alias_map.get(clean_k, clean_k)
        if clean_k != canonical_k and (source_name, clean_k) not in seen_mappings:
            seen_mappings[(source_name, clean_k)] = {
                "source": source_name,
                "original_column": str(raw_k),
                "mapped_to": canonical_k,
            }
        # Prefer exact canonical key if both exist; otherwise fill
        if canonical_k not in normalized or clean_k == canonical_k:
            normalized[canonical_k] = val
    return normalized


def make_quarantine_id(source_system: str, raw_payload_json: str) -> str:
    digest = hashlib.sha256(f"{source_system}|{raw_payload_json}".encode("utf-8")).hexdigest()[:12].upper()
    return f"QRN-{digest}"


def insert_quarantine(
    conn: sqlite3.Connection,
    source_system: str,
    record_key: str,
    raw_payload: dict[str, Any],
    reason: str,
    batch_label: str,
) -> bool:
    """Store unparseable/invalid record into quarantine table idempotently."""
    raw_json = json.dumps(raw_payload, sort_keys=True, ensure_ascii=False)
    q_id = make_quarantine_id(source_system, raw_json)
    cur = conn.execute(
        """
        INSERT OR IGNORE INTO quarantine (
            quarantine_id, source_system, record_key, raw_payload_json,
            reason, status, quarantined_at, replayed_at, source_batch
        ) VALUES (?, ?, ?, ?, ?, 'pending', ?, NULL, ?)
        """,
        (q_id, source_system, record_key or "UNKNOWN", raw_json, reason, now_utc_iso(), batch_label),
    )
    return cur.rowcount > 0


def validate_and_insert_erp(
    conn: sqlite3.Connection,
    row: dict[str, Any],
    batch_label: str,
) -> tuple[str, Optional[str]]:
    """Validate normalized ERP row and insert idempotently. Returns ('inserted'|'duplicate'|'quarantined', reason)."""
    order_id = str(row.get("order_id") or "").strip()
    if not order_id:
        return "quarantined", "Missing required field: order_id"

    customer_name = str(row.get("customer_name") or "").strip()
    if not customer_name:
        return "quarantined", "Missing required field: customer_name"

    raw_tier = str(row.get("customer_tier") or "").strip()
    tier = raw_tier.title()
    if tier not in VALID_CUSTOMER_TIERS:
        return "quarantined", f"Invalid customer_tier: '{raw_tier}'"

    carrier_code = normalize_carrier(row.get("carrier_code"))
    if not carrier_code:
        return "quarantined", "Missing required field: carrier_code"

    promised_ts, p_err = parse_timestamp(row.get("promised_date"))
    if p_err or not promised_ts:
        return "quarantined", f"Unparseable promised_date: '{row.get('promised_date')}'"

    created_raw = row.get("created_at") or row.get("promised_date")
    created_ts, c_err = parse_timestamp(created_raw)
    if c_err or not created_ts:
        return "quarantined", f"Unparseable created_at: '{row.get('created_at')}'"

    order_val_usd, _, _, ov_err = parse_money(row.get("order_value"), field_name="order_value")
    if ov_err or order_val_usd is None:
        return "quarantined", ov_err or "Invalid order_value"

    contracted_usd, _, _, cr_err = parse_money(row.get("contracted_rate"), field_name="contracted_rate")
    if cr_err or contracted_usd is None:
        return "quarantined", cr_err or "Invalid contracted_rate"

    order_status = str(row.get("order_status") or "Active").strip().title()
    if order_status not in {"Active", "Cancelled"}:
        return "quarantined", f"Invalid order_status: '{order_status}'"

    cur = conn.execute(
        """
        INSERT OR IGNORE INTO orders (
            order_id, customer_name, customer_tier, carrier_code,
            promised_ts, raw_promised_date, order_value_usd, raw_order_value,
            contracted_rate_usd, raw_contracted_rate, order_status,
            created_ts, raw_created_at, source_batch
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            order_id,
            customer_name,
            tier,
            carrier_code,
            promised_ts,
            str(row.get("promised_date") or ""),
            order_val_usd,
            str(row.get("order_value") or ""),
            contracted_usd,
            str(row.get("contracted_rate") or ""),
            order_status,
            created_ts,
            str(created_raw or ""),
            batch_label,
        ),
    )
    if cur.rowcount == 0:
        return "duplicate", None
    return "inserted", None


def validate_and_insert_tracking(
    conn: sqlite3.Connection,
    row: dict[str, Any],
    arrival_seq: int,
    batch_label: str,
) -> tuple[str, Optional[str]]:
    """Validate tracking webhook and insert idempotently by event_id."""
    event_id = str(row.get("event_id") or "").strip()
    if not event_id:
        return "quarantined", "Missing required field: event_id"

    order_id = str(row.get("order_id") or "").strip()
    if not order_id:
        return "quarantined", "Missing required field: order_id"

    carrier_code = normalize_carrier(row.get("carrier_code"))
    if not carrier_code:
        return "quarantined", "Missing required field: carrier_code"

    status = str(row.get("status") or "").strip()
    if status not in VALID_TRACKING_STATUSES:
        return "quarantined", f"Invalid tracking status: '{status}'"

    event_ts, ts_err = parse_timestamp(row.get("timestamp"))
    if ts_err or not event_ts:
        return "quarantined", f"Unparseable tracking timestamp: '{row.get('timestamp')}'"

    location = str(row.get("location") or "Unknown Hub").strip()
    notes = str(row.get("notes") or "").strip()

    cur = conn.execute(
        """
        INSERT OR IGNORE INTO tracking_events (
            event_id, order_id, carrier_code, status, event_ts,
            raw_timestamp, location, notes, arrival_seq, source_batch
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            event_id,
            order_id,
            carrier_code,
            status,
            event_ts,
            str(row.get("timestamp") or ""),
            location,
            notes,
            arrival_seq,
            batch_label,
        ),
    )
    if cur.rowcount == 0:
        return "duplicate", None
    return "inserted", None


def validate_and_insert_invoice(
    conn: sqlite3.Connection,
    row: dict[str, Any],
    batch_label: str,
) -> tuple[str, Optional[str]]:
    """Validate invoice ledger row and insert idempotently by invoice_id."""
    invoice_id = str(row.get("invoice_id") or "").strip()
    if not invoice_id:
        return "quarantined", "Missing required field: invoice_id"

    order_id = str(row.get("order_id") or "").strip()
    if not order_id:
        return "quarantined", "Missing required field: order_id"

    carrier_code = normalize_carrier(row.get("carrier_code"))
    if not carrier_code:
        return "quarantined", "Missing required field: carrier_code"

    explicit_ccy = str(row.get("currency") or "").strip() or None
    invoiced_usd, iso_ccy, fx_rate, amt_err = parse_money(
        row.get("invoiced_amount"),
        explicit_currency=explicit_ccy,
        field_name="invoiced_amount",
    )
    if amt_err or invoiced_usd is None or not iso_ccy:
        return "quarantined", amt_err or "Invalid invoiced_amount"

    inv_ts, dt_err = parse_timestamp(row.get("invoice_date"))
    if dt_err or not inv_ts:
        return "quarantined", f"Unparseable invoice_date: '{row.get('invoice_date')}'"

    raw_claim = row.get("refund_claim", "0")
    claim_usd, _, _, claim_err = parse_money(
        raw_claim if str(raw_claim).strip() else "0",
        explicit_currency="USD",
        field_name="refund_claim",
        allow_zero=True,
    )
    if claim_err or claim_usd is None:
        return "quarantined", claim_err or "Invalid refund_claim"

    cur = conn.execute(
        """
        INSERT OR IGNORE INTO invoices (
            invoice_id, order_id, carrier_code, invoiced_usd,
            raw_amount, raw_currency, fx_rate_used, invoice_ts,
            raw_invoice_date, refund_claim_usd, raw_refund_claim, source_batch
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            invoice_id,
            order_id,
            carrier_code,
            invoiced_usd,
            str(row.get("invoiced_amount") or ""),
            iso_ccy,
            fx_rate,
            inv_ts,
            str(row.get("invoice_date") or ""),
            claim_usd,
            str(raw_claim or "0"),
            batch_label,
        ),
    )
    if cur.rowcount == 0:
        return "duplicate", None
    return "inserted", None


def _is_blank_row(raw_row: Any) -> bool:
    if not isinstance(raw_row, dict) or not raw_row:
        return True
    for k, v in raw_row.items():
        if k is None and not v:
            continue
        if isinstance(v, list):
            if any(str(item).strip() for item in v if item is not None):
                return False
        elif v is not None and str(v).strip() != "":
            return False
    return True


def ingest_records(
    conn: sqlite3.Connection,
    erp_rows: list[dict[str, Any]],
    tracking_rows: list[dict[str, Any]],
    billing_rows: list[dict[str, Any]],
    batch_label: str = "seed_batch",
) -> dict[str, Any]:
    """Ingest raw lists from all 3 systems idempotently with strict accounting and quarantine."""
    seen_mappings: dict[tuple[str, str], dict[str, str]] = {}

    stats: dict[str, Any] = {
        "batch_label": batch_label,
        "erp": {"total": len(erp_rows), "inserted": 0, "duplicates": 0, "quarantined": 0},
        "tracking": {"total": len(tracking_rows), "inserted": 0, "duplicates": 0, "quarantined": 0},
        "billing": {"total": len(billing_rows), "inserted": 0, "duplicates": 0, "quarantined": 0},
        "schema_mappings": [],
    }

    for raw_row in erp_rows:
        if _is_blank_row(raw_row):
            status, reason, norm = "quarantined", "Empty or blank ERP row", {}
        else:
            norm = normalize_row_columns(raw_row, ERP_COLUMN_ALIASES, "erp", seen_mappings)
            try:
                status, reason = validate_and_insert_erp(conn, norm, batch_label)
            except Exception as exc:
                status, reason = "quarantined", f"Unexpected ERP validation error: {exc}"
        if status == "inserted":
            stats["erp"]["inserted"] += 1
        elif status == "duplicate":
            stats["erp"]["duplicates"] += 1
        else:
            safe_payload = raw_row if isinstance(raw_row, dict) else {"raw_value": str(raw_row)}
            inserted_q = insert_quarantine(
                conn,
                source_system="erp",
                record_key=str(norm.get("order_id") or safe_payload.get("order_id") or "MISSING_ORDER_ID"),
                raw_payload=safe_payload,
                reason=reason or "Validation failed",
                batch_label=batch_label,
            )
            if inserted_q:
                stats["erp"]["quarantined"] += 1
            else:
                stats["erp"]["duplicates"] += 1

    existing_max_seq_row = conn.execute("SELECT COALESCE(MAX(arrival_seq), 0) AS mx FROM tracking_events").fetchone()
    base_seq = int(existing_max_seq_row["mx"]) if existing_max_seq_row else 0

    for idx, raw_evt in enumerate(tracking_rows, start=1):
        if _is_blank_row(raw_evt):
            status, reason = "quarantined", "Empty or blank tracking event"
        else:
            try:
                status, reason = validate_and_insert_tracking(conn, raw_evt, base_seq + idx, batch_label)
            except Exception as exc:
                status, reason = "quarantined", f"Unexpected tracking validation error: {exc}"
        if status == "inserted":
            stats["tracking"]["inserted"] += 1
        elif status == "duplicate":
            stats["tracking"]["duplicates"] += 1
        else:
            safe_evt = raw_evt if isinstance(raw_evt, dict) else {"raw_value": str(raw_evt)}
            inserted_q = insert_quarantine(
                conn,
                source_system="tracking",
                record_key=str(safe_evt.get("event_id") or safe_evt.get("order_id") or "MISSING_EVENT_ID"),
                raw_payload=safe_evt,
                reason=reason or "Validation failed",
                batch_label=batch_label,
            )
            if inserted_q:
                stats["tracking"]["quarantined"] += 1
            else:
                stats["tracking"]["duplicates"] += 1

    for raw_inv in billing_rows:
        if _is_blank_row(raw_inv):
            status, reason, norm_inv = "quarantined", "Empty or blank billing row", {}
        else:
            norm_inv = normalize_row_columns(raw_inv, BILLING_COLUMN_ALIASES, "billing", seen_mappings)
            try:
                status, reason = validate_and_insert_invoice(conn, norm_inv, batch_label)
            except Exception as exc:
                status, reason = "quarantined", f"Unexpected billing validation error: {exc}"
        if status == "inserted":
            stats["billing"]["inserted"] += 1
        elif status == "duplicate":
            stats["billing"]["duplicates"] += 1
        else:
            safe_inv = raw_inv if isinstance(raw_inv, dict) else {"raw_value": str(raw_inv)}
            inserted_q = insert_quarantine(
                conn,
                source_system="billing",
                record_key=str(norm_inv.get("invoice_id") or safe_inv.get("invoice_id") or "MISSING_INVOICE_ID"),
                raw_payload=safe_inv,
                reason=reason or "Validation failed",
                batch_label=batch_label,
            )
            if inserted_q:
                stats["billing"]["quarantined"] += 1
            else:
                stats["billing"]["duplicates"] += 1

    for feed in ("erp", "tracking", "billing"):
        s = stats[feed]
        if s["inserted"] + s["duplicates"] + s["quarantined"] != s["total"]:
            raise AssertionError(
                f"Ingestion accounting invariant violated for {feed}: "
                f"{s['inserted']} + {s['duplicates']} + {s['quarantined']} != {s['total']}"
            )

    mappings_list = list(seen_mappings.values())
    stats["schema_mappings"] = mappings_list

    conn.execute(
        """
        INSERT INTO ingestion_runs (
            run_at, batch_label,
            erp_total, erp_inserted, erp_duplicates, erp_quarantined,
            tracking_total, tracking_inserted, tracking_duplicates, tracking_quarantined,
            billing_total, billing_inserted, billing_duplicates, billing_quarantined,
            schema_mappings_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            now_utc_iso(),
            batch_label,
            stats["erp"]["total"],
            stats["erp"]["inserted"],
            stats["erp"]["duplicates"],
            stats["erp"]["quarantined"],
            stats["tracking"]["total"],
            stats["tracking"]["inserted"],
            stats["tracking"]["duplicates"],
            stats["tracking"]["quarantined"],
            stats["billing"]["total"],
            stats["billing"]["inserted"],
            stats["billing"]["duplicates"],
            stats["billing"]["quarantined"],
            json.dumps(mappings_list),
        ),
    )
    conn.commit()
    return stats


def load_seed_files(data_dir: Path) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    """Read ERP CSV/JSON, tracking JSON, and billing CSV/JSON from disk."""
    erp_csv = data_dir / "erp_orders.csv"
    tracking_json = data_dir / "tracking_webhooks.json"
    billing_csv = data_dir / "billing_ledger.csv"

    with erp_csv.open("r", encoding="utf-8", newline="") as f:
        erp_rows = list(csv.DictReader(f))

    tracking_rows = json.loads(tracking_json.read_text(encoding="utf-8"))

    with billing_csv.open("r", encoding="utf-8", newline="") as f:
        billing_rows = list(csv.DictReader(f))

    return erp_rows, tracking_rows, billing_rows


def replay_quarantine_record(
    conn: sqlite3.Connection,
    quarantine_id: str,
    edited_payload: dict[str, Any],
    actor: str = "Ops Engineer",
) -> dict[str, Any]:
    """Edit and replay a quarantined record through the real ingestion validator."""
    q_row = conn.execute(
        "SELECT * FROM quarantine WHERE quarantine_id = ?",
        (quarantine_id,),
    ).fetchone()
    if not q_row:
        return {"ok": False, "error": f"Quarantine record '{quarantine_id}' not found."}

    source_system = q_row["source_system"]
    seen_mappings: dict[tuple[str, str], dict[str, str]] = {}
    batch_label = f"replay:{quarantine_id}"

    if source_system == "erp":
        norm = normalize_row_columns(edited_payload, ERP_COLUMN_ALIASES, "erp", seen_mappings)
        status, reason = validate_and_insert_erp(conn, norm, batch_label)
        rec_key = str(norm.get("order_id") or q_row["record_key"])
    elif source_system == "tracking":
        mx_row = conn.execute("SELECT COALESCE(MAX(arrival_seq), 0) AS mx FROM tracking_events").fetchone()
        next_seq = (int(mx_row["mx"]) if mx_row else 0) + 1
        status, reason = validate_and_insert_tracking(conn, edited_payload, next_seq, batch_label)
        rec_key = str(edited_payload.get("event_id") or edited_payload.get("order_id") or q_row["record_key"])
    elif source_system == "billing":
        norm = normalize_row_columns(edited_payload, BILLING_COLUMN_ALIASES, "billing", seen_mappings)
        status, reason = validate_and_insert_invoice(conn, norm, batch_label)
        rec_key = str(norm.get("invoice_id") or q_row["record_key"])
    else:
        return {"ok": False, "error": f"Unsupported source system '{source_system}'"}

    if status == "quarantined":
        # Still invalid — update raw payload and reason so user gets exact feedback
        conn.execute(
            """
            UPDATE quarantine
            SET raw_payload_json = ?, reason = ?, record_key = ?
            WHERE quarantine_id = ?
            """,
            (json.dumps(edited_payload, sort_keys=True, ensure_ascii=False), reason, rec_key, quarantine_id),
        )
        conn.commit()
        return {
            "ok": False,
            "error": reason,
            "quarantine_id": quarantine_id,
            "replay_accounting": {"feed": source_system, "total": 1, "inserted": 0, "duplicates": 0, "quarantined": 1},
        }

    now_iso = now_utc_iso()
    conn.execute(
        """
        UPDATE quarantine
        SET status = 'replayed', raw_payload_json = ?, replayed_at = ?, record_key = ?
        WHERE quarantine_id = ?
        """,
        (json.dumps(edited_payload, sort_keys=True, ensure_ascii=False), now_iso, rec_key, quarantine_id),
    )
    conn.execute(
        """
        INSERT INTO audit_log (timestamp, exception_id, order_id, action, actor, note, impact_usd)
        VALUES (?, ?, ?, 'QUARANTINE_REPLAYED', ?, ?, 0.0)
        """,
        (
            now_iso,
            quarantine_id,
            str(edited_payload.get("order_id") or rec_key),
            actor,
            f"Fixed & replayed {source_system.upper()} record ({status})",
        ),
    )
    conn.commit()
    return {
        "ok": True,
        "status": status,
        "quarantine_id": quarantine_id,
        "record_key": rec_key,
        "replay_accounting": {
            "feed": source_system,
            "total": 1,
            "inserted": 1 if status == "inserted" else 0,
            "duplicates": 1 if status == "duplicate" else 0,
            "quarantined": 0,
        },
    }
