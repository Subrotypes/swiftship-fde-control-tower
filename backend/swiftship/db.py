"""SQLite database layer with optional Vercel Blob state persistence for serverless."""

from __future__ import annotations

import os
import sqlite3
import time
from pathlib import Path
from typing import Optional

BACKEND_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DATA_DIR = BACKEND_DIR / "data"
DEFAULT_DB_PATH = Path(os.environ.get("SWIFTSHIP_DB_PATH", str(DEFAULT_DATA_DIR / "swiftship.db")))
BLOB_SNAPSHOT_PREFIX = "swiftship/snap_"
_LAST_SYNCED_BLOB_PATH: Optional[str] = None

SCHEMA_SQL = """
PRAGMA foreign_keys = OFF;

CREATE TABLE IF NOT EXISTS orders (
    order_id TEXT PRIMARY KEY,
    customer_name TEXT NOT NULL,
    customer_tier TEXT NOT NULL,
    carrier_code TEXT NOT NULL,
    promised_ts TEXT NOT NULL,
    raw_promised_date TEXT NOT NULL,
    order_value_usd REAL NOT NULL,
    raw_order_value TEXT NOT NULL,
    contracted_rate_usd REAL NOT NULL,
    raw_contracted_rate TEXT NOT NULL,
    order_status TEXT NOT NULL,
    created_ts TEXT NOT NULL,
    raw_created_at TEXT NOT NULL,
    source_batch TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tracking_events (
    event_id TEXT PRIMARY KEY,
    order_id TEXT NOT NULL,
    carrier_code TEXT NOT NULL,
    status TEXT NOT NULL,
    event_ts TEXT NOT NULL,
    raw_timestamp TEXT NOT NULL,
    location TEXT NOT NULL,
    notes TEXT NOT NULL,
    arrival_seq INTEGER NOT NULL,
    source_batch TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tracking_order_ts ON tracking_events(order_id, event_ts);

CREATE TABLE IF NOT EXISTS invoices (
    invoice_id TEXT PRIMARY KEY,
    order_id TEXT NOT NULL,
    carrier_code TEXT NOT NULL,
    invoiced_usd REAL NOT NULL,
    raw_amount TEXT NOT NULL,
    raw_currency TEXT NOT NULL,
    fx_rate_used REAL NOT NULL,
    invoice_ts TEXT NOT NULL,
    raw_invoice_date TEXT NOT NULL,
    refund_claim_usd REAL NOT NULL DEFAULT 0.0,
    raw_refund_claim TEXT NOT NULL DEFAULT '0',
    source_batch TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_invoices_order ON invoices(order_id);

CREATE TABLE IF NOT EXISTS quarantine (
    quarantine_id TEXT PRIMARY KEY,
    source_system TEXT NOT NULL,
    record_key TEXT NOT NULL,
    raw_payload_json TEXT NOT NULL,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    quarantined_at TEXT NOT NULL,
    replayed_at TEXT,
    source_batch TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS exceptions (
    exception_id TEXT PRIMARY KEY,
    exception_type TEXT NOT NULL,
    order_id TEXT NOT NULL,
    carrier_code TEXT NOT NULL,
    customer_tier TEXT NOT NULL,
    tier_flag TEXT NOT NULL,
    impact_usd REAL NOT NULL,
    severity TEXT NOT NULL,
    summary TEXT NOT NULL,
    details_json TEXT NOT NULL,
    resolution_status TEXT NOT NULL DEFAULT 'open',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_exceptions_type ON exceptions(exception_type);
CREATE INDEX IF NOT EXISTS idx_exceptions_carrier ON exceptions(carrier_code);

CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    timestamp TEXT NOT NULL,
    exception_id TEXT NOT NULL,
    order_id TEXT NOT NULL,
    action TEXT NOT NULL,
    actor TEXT NOT NULL,
    note TEXT NOT NULL,
    impact_usd REAL NOT NULL DEFAULT 0.0
);

CREATE TABLE IF NOT EXISTS ingestion_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_at TEXT NOT NULL,
    batch_label TEXT NOT NULL,
    erp_total INTEGER NOT NULL DEFAULT 0,
    erp_inserted INTEGER NOT NULL DEFAULT 0,
    erp_duplicates INTEGER NOT NULL DEFAULT 0,
    erp_quarantined INTEGER NOT NULL DEFAULT 0,
    tracking_total INTEGER NOT NULL DEFAULT 0,
    tracking_inserted INTEGER NOT NULL DEFAULT 0,
    tracking_duplicates INTEGER NOT NULL DEFAULT 0,
    tracking_quarantined INTEGER NOT NULL DEFAULT 0,
    billing_total INTEGER NOT NULL DEFAULT 0,
    billing_inserted INTEGER NOT NULL DEFAULT 0,
    billing_duplicates INTEGER NOT NULL DEFAULT 0,
    billing_quarantined INTEGER NOT NULL DEFAULT 0,
    schema_mappings_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS app_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""


def get_runtime_db_path(custom_path: Optional[Path] = None) -> Path:
    """Return writable SQLite DB path (uses /tmp on Vercel serverless)."""
    if custom_path is not None:
        custom_path.parent.mkdir(parents=True, exist_ok=True)
        return custom_path
    if os.environ.get("VERCEL"):
        tmp_path = Path("/tmp/swiftship.db")
        tmp_path.parent.mkdir(parents=True, exist_ok=True)
        return tmp_path
    DEFAULT_DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    return DEFAULT_DB_PATH


def get_connection(db_path: Optional[Path] = None) -> sqlite3.Connection:
    """Open a SQLite connection configured with Row factory and DELETE journal mode."""
    target = get_runtime_db_path(db_path)
    conn = sqlite3.connect(str(target), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = DELETE;")
    return conn


def init_db(db_path: Optional[Path] = None) -> Path:
    """Create all tables if they do not exist and return the DB path."""
    target = get_runtime_db_path(db_path)
    conn = get_connection(target)
    try:
        conn.executescript(SCHEMA_SQL)
        conn.commit()
    finally:
        conn.close()
    return target


def reset_db(db_path: Optional[Path] = None) -> Path:
    """Wipe all data and reinitialize clean schema."""
    target = get_runtime_db_path(db_path)
    if target.exists():
        target.unlink()
    return init_db(target)


def has_blob_storage() -> bool:
    """Return True if Vercel Blob token or OIDC blob credentials are configured."""
    return bool(os.environ.get("BLOB_READ_WRITE_TOKEN") or (os.environ.get("VERCEL") and os.environ.get("BLOB_STORE_ID")))


async def pull_db_from_blob(db_path: Optional[Path] = None) -> bool:
    """Download latest immutable SQLite snapshot from Vercel Blob catalog (avoids CDN overwrite lag)."""
    global _LAST_SYNCED_BLOB_PATH
    if not has_blob_storage():
        return False
    target = get_runtime_db_path(db_path)
    try:
        from vercel import blob

        access_mode = os.environ.get("SWIFTSHIP_BLOB_ACCESS", "private")
        entries = [entry async for entry in blob.query_blobs(prefix=BLOB_SNAPSHOT_PREFIX)]
        if not entries:
            return False
        latest = max(entries, key=lambda b: (b.pathname, b.uploaded_at))
        if target.exists() and _LAST_SYNCED_BLOB_PATH == latest.pathname:
            return True
        result = await blob.get_blob(latest.url, access=access_mode)
        if result and result.body:
            tmp_file = target.with_suffix(".db.tmp")
            tmp_file.write_bytes(result.body)
            os.replace(tmp_file, target)
            _LAST_SYNCED_BLOB_PATH = latest.pathname
            return True
    except Exception:
        return False
    return False


async def push_db_to_blob(db_path: Optional[Path] = None) -> bool:
    """Persist new immutable SQLite snapshot to Vercel Blob and prune old snapshots."""
    global _LAST_SYNCED_BLOB_PATH
    if not has_blob_storage():
        return False
    target = get_runtime_db_path(db_path)
    if not target.exists():
        return False
    try:
        from vercel import blob

        access_mode = os.environ.get("SWIFTSHIP_BLOB_ACCESS", "private")
        data = target.read_bytes()
        snap_name = f"{BLOB_SNAPSHOT_PREFIX}{time.time_ns():020d}.db"
        put_res = await blob.put_blob(
            snap_name,
            data,
            access=access_mode,
            content_type="application/x-sqlite3",
            add_random_suffix=True,
            allow_overwrite=False,
            cache_control_max_age=0,
        )
        _LAST_SYNCED_BLOB_PATH = put_res.pathname

        # Best-effort prune of older snapshots (keep latest 2 so catalog stays tiny)
        try:
            entries = sorted(
                [entry async for entry in blob.query_blobs(prefix=BLOB_SNAPSHOT_PREFIX)],
                key=lambda b: (b.pathname, b.uploaded_at),
            )
            stale = entries[:-2]
            if stale:
                await blob.delete_blob([b.url for b in stale])
        except Exception:
            pass
        return True
    except Exception:
        return False
