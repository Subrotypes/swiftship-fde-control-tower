# SwiftShip Logistics — Forward Deployed Engineer Take-Home Solution

Connecting three broken B2B logistics systems (**ERP Order Exports**, **Carrier Tracking Webhooks**, and **Billing & Invoice Ledgers**) into a deterministic reconciliation pipeline, public Operations Control Tower, and 30-day customer recovery plan.

- **Live Dashboard:** https://swiftship-fde-control-tower.vercel.app *(Public access — zero login and zero API key required)*
- **VP Operations Handover Pack:** [`CUSTOMER_HANDOVER.md`](./CUSTOMER_HANDOVER.md)

---

## Exact Findings Summary (Computed in SQLite + Python)

- **Evaluation Snapshot (`AS_OF_UTC`):** `2026-12-30T12:00:00Z`
- **Ingested Seed Volume:** `60` ERP rows (`54` unique valid, `3` duplicates skipped, `3` quarantined) · `225` tracking webhooks (`211` unique valid, `12` duplicate `event_id`s skipped, `2` quarantined) · `65` billing rows (`61` valid, `4` quarantined)
- **Total Monthly Dollars at Risk:** **`$21,998.90`** across **`36` exceptions** (uncovering **$3,998.90** more than SwiftShip's estimated $18,000/mo manual guess)
- **SLA Breach Rate:** **`21.2%`** (`11 / 52` active orders — `5` Enterprise breaches = `$6,487.50`, `6` Standard breaches = `$796.80`)
- **Billing Overcharges Found:** **`$8,987.20`** across `13` invoices (rate/FX padding, `4` duplicate invoices, `2` cancelled-order bills)
- **Stalled Shipments (>48h silent):** **`$2,859.00`** across `5` orders
- **Orphan or Conflict Records:** **`$2,868.40`** across `7` records (unmatched ERP IDs, cancelled order delivered, timestamp inversion)
- **Quarantined Records:** **`9`** isolated cleanly with exact failure reasons

### Top 3 Highest-Value Fixes (Ranked by Code)
1. **#1 — 24-Hour Proactive Hub Rescue & SLA Routing (Led by Veloce Express, 3 carriers):** **`$10,143.30`** (`16` exceptions)
2. **#2 — Block Carrier Overcharges, FX Padding & Duplicate Invoices (Led by Apex Freight):** **`$8,987.20`** (`13` invoices)
3. **#3 — Enforce ERP Order-ID Validation & Status Sync Gate:** **`$2,868.40`** (`7` exceptions)

---

## Implemented Scope (All Must-Haves + Stretch Items #1–#4)

### Must-Haves
- **Part A — Safe Messy Ingestion ([`backend/swiftship/ingest.py`](./backend/swiftship/ingest.py)):**
  - Seed dataset exceeds minimums (`60` ERP rows, `225` webhooks, `65` invoices).
  - Handles duplicate webhooks (`event_id` primary key), out-of-order events (sorted by normalized UTC `event_ts`), mixed date/timezone formats, mixed currencies (`USD`, `EUR`, `GBP`, `INR`, `CAD`), and orphan records without crashing.
  - **Idempotent:** Re-running the same batch adds `0` duplicates (`INSERT OR IGNORE` + deterministic `quarantine_id` hashes).
  - **Quarantine, don't drop:** Unparseable/missing-field rows go to SQLite `quarantine` with exact error reasons.
- **Part B — Deterministic Reconciliation ([`backend/swiftship/reconcile.py`](./backend/swiftship/reconcile.py)):**
  - Raises all 4 exception types (`SLA breach` flagging `Enterprise` vs `Standard`, `Billing overcharge` respecting `$5 / 2%` tolerance, `Stalled shipment >48h`, `Orphan or conflict`).
  - All dollar calculations run in deterministic Python + SQLite SQL.
- **Part C — Diagnosis, Emails & Grounding Check ([`backend/swiftship/diagnose.py`](./backend/swiftship/diagnose.py), [`backend/swiftship/grounding.py`](./backend/swiftship/grounding.py)):**
  - Plain-English root causes for the Top 3 exceptions citing exact Order IDs, UTC timestamps, and Invoiced vs. Contracted amounts.
  - 2 ready-to-send emails (Carrier Dispute Notice for Apex Freight `$8,057.20`, and Proactive SLA Update for Vanguard BioLabs `$2,280.00` on `ORD-1001`).
  - Code-level grounding verifier validates every Order/Invoice ID and dollar amount against SQLite before display.
- **Part D — Customer Handover Pack ([`CUSTOMER_HANDOVER.md`](./CUSTOMER_HANDOVER.md)):**
  - 1–2 page VP of Operations brief covering Diagnosis, Day 1 vs. Weeks 2–4 roadmap, Ops Runbooks, and 30-day KPIs.
- **Live Public Dashboard (`frontend/`):**
  - KPI strip (`Total $ at risk`, `SLA breach rate`, `Overcharges found`, `Quarantined records`), interactive charts, filters (`Carrier`, `Customer Tier`, `Exception Type`, search), and **3-System Side-by-Side Inspector** (`ERP` | `Chronological Tracking` | `Billing Ledger`).

### Stretch Items Included
1. **Edit & Replay Quarantine in UI:** Edit any quarantined record's fields inline and replay it directly through the ingestion validator & reconciler.
2. **Simulate Dirty Feed (with Schema Drift):** Live button pushes a messy batch including an ERP feed with **renamed columns** (`shipment_id`, `order_amt`, `promised_delivery`, `service_tier`, etc.), duplicate webhook retry, out-of-order scans, EUR overcharge, and invalid currency.
3. **LLM Diagnosis + Grounding Check + Template Fallback:** Optional server-side Gemini call guarded by `verify_text_grounding()`, falling back seamlessly to 100% DB-verified templates when no API key is configured or if a mismatch occurs (plus an interactive Grounding Sandbox tab).
4. **Workflow Actions Saved to Audit Log:** `Approve Dispute`, `Mark Resolved`, and `Escalate` buttons persist status transitions and immutable audit records (synced to Vercel Blob in production).

---

## Project Structure

```text
ANT_BOX_FDE_PROJECT/
├── backend/
│   ├── main.py                     # FastAPI REST API + local static serving
│   ├── requirements.txt
│   ├── data/                       # Messy seed inputs (erp_orders.csv, tracking_webhooks.json, billing_ledger.csv)
│   ├── scripts/generate_seed.py    # Deterministic messy seed generator
│   ├── swiftship/
│   │   ├── config.py               # Fixed rules, FX rates, tolerances, SLA penalties, schema aliases
│   │   ├── db.py                   # SQLite schema + optional Vercel Blob state persistence
│   │   ├── ingest.py               # Part A: parsers, deduplication, schema drift mapper, quarantine & replay
│   │   ├── reconcile.py            # Part B: 3-system rules, dollar math, carrier/type breakdowns, Top 3 fixes
│   │   ├── diagnose.py             # Part C: Top 3 root causes + 2 ready-to-send emails
│   │   ├── grounding.py            # Grounding guard checking all IDs & $ figures + template fallback
│   │   ├── pipeline.py             # Orchestrator, dirty feed simulator, ops actions, dashboard payloads
│   │   └── cli.py                  # CLI: `python -m swiftship.cli run|reset|report`
│   └── tests/                      # 19 automated pytest tests
├── frontend/                       # React + TypeScript + Vite + Tailwind + Recharts UI
├── CUSTOMER_HANDOVER.md            # Part D executive handover pack
└── vercel.json                     # Vercel Services deployment config (frontend + FastAPI backend)
```

---

## Running Locally

### 1. Run Backend Tests & CLI
```bash
cd backend
pip install -r requirements.txt
python -m pytest -v
python -m swiftship.cli reset
```

### 2. Run Full App Locally (Single Command)
```bash
cd frontend
npm install && npm run build
cd ../backend
uvicorn main:app --host 127.0.0.1 --port 8000
```
Then open `http://127.0.0.1:8000` in your browser!
