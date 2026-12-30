"""Command-line entry point to run the full SwiftShip pipeline locally."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from swiftship.db import DEFAULT_DATA_DIR, get_connection, init_db
from swiftship.diagnose import build_diagnosis_and_emails
from swiftship.ingest import ingest_records, load_seed_files
from swiftship.pipeline import reset_to_seed
from swiftship.reconcile import reconcile_all


def main() -> None:
    parser = argparse.ArgumentParser(description="SwiftShip Logistics FDE Pipeline CLI")
    parser.add_argument("command", choices=["run", "reset", "report"], help="Pipeline action")
    args = parser.parse_args()

    if args.command == "reset":
        res = reset_to_seed()
        print(json.dumps(res, indent=2))
        return

    init_db()
    conn = get_connection()
    try:
        if args.command == "run":
            erp_rows, tracking_rows, billing_rows = load_seed_files(DEFAULT_DATA_DIR)
            stats = ingest_records(conn, erp_rows, tracking_rows, billing_rows, batch_label="cli_run")
            summary = reconcile_all(conn)
            print("=== INGESTION STATS ===")
            print(json.dumps(stats, indent=2))
            print("\n=== RECONCILIATION SUMMARY ===")
            print(json.dumps(summary, indent=2))
        elif args.command == "report":
            summary = reconcile_all(conn)
            diagnosis = build_diagnosis_and_emails(conn)
            print(json.dumps({"summary": summary, "diagnosis": diagnosis}, indent=2))
    finally:
        conn.close()


if __name__ == "__main__":
    main()
