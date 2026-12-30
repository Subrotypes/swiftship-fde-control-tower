"""Pytest fixtures providing isolated temporary SQLite databases."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from swiftship.db import DEFAULT_DATA_DIR, get_connection, init_db
from swiftship.ingest import ingest_records, load_seed_files
from swiftship.reconcile import reconcile_all


@pytest.fixture
def temp_db(tmp_path: Path):
    """Provide an initialized, seeded SQLite DB path and connection in a temp dir."""
    db_file = tmp_path / "test_swiftship.db"
    init_db(db_file)
    conn = get_connection(db_file)
    erp_rows, tracking_rows, billing_rows = load_seed_files(DEFAULT_DATA_DIR)
    ingest_records(conn, erp_rows, tracking_rows, billing_rows, batch_label="pytest_seed")
    reconcile_all(conn)
    try:
        yield db_file, conn
    finally:
        conn.close()
