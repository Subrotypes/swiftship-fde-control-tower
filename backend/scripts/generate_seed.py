"""Deterministic messy seed dataset generator for SwiftShip Logistics.

Generates realistic messy exports across 3 disconnected systems:
1. data/erp_orders.csv          (60 rows: 54 unique orders + 3 duplicates + 3 quarantine rows)
2. data/tracking_webhooks.json  (190+ events: out-of-order, repeated event_ids, orphans, conflicts, 2 quarantine)
3. data/billing_ledger.csv      (65 rows: EUR/GBP/INR/USD, rounding variances, overcharges, duplicates, cancelled, orphans, 2 quarantine)
"""

from __future__ import annotations

import csv
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parent.parent / "data"

CUSTOMERS_ENTERPRISE = [
    "Nordic Health Systems",
    "Vanguard BioLabs",
    "Crestline Pharma",
    "Kestrel Aerospace",
    "Apex MedTech Corp",
    "Beacon Semiconductor",
    "Orion Precision Mfg",
    "Meridian Life Sciences",
]

CUSTOMERS_STANDARD = [
    "Atlas Foodworks",
    "Harbor Supply Co",
    "Summit Hardware",
    "Cedar Packaging",
    "Brightline Retail",
    "Keystone Distributors",
    "Metro Office Goods",
    "Riverbend Textiles",
    "Solstice Homeware",
    "Ironwood Tools",
]

HUBS = [
    "Newark Hub, NJ",
    "Chicago Sort Facility, IL",
    "Dallas Gateway, TX",
    "Memphis Air Hub, TN",
    "Oakland Port Depot, CA",
    "Atlanta Linehaul, GA",
]


def fmt_date_mixed(dt: datetime, variant: int) -> str:
    """Format a UTC datetime in several realistic messy formats."""
    m = variant % 6
    if m == 0:
        return dt.strftime("%Y-%m-%dT%H:%M:%SZ")
    if m == 1:
        ist = dt + timedelta(hours=5, minutes=30)
        return ist.strftime("%Y-%m-%dT%H:%M:%S+05:30")
    if m == 2:
        return dt.strftime("%m/%d/%Y %H:%M")
    if m == 3:
        return dt.strftime("%d-%b-%Y %H:%M")
    if m == 4:
        return dt.strftime("%b %d, %Y %I:%M %p")
    return dt.strftime("%Y/%m/%d %H:%M:%S")


def fmt_usd_mixed(amount: float, variant: int) -> str:
    """Format USD currency in mixed messy styles."""
    m = variant % 4
    if m == 0:
        return f"${amount:,.2f}"
    if m == 1:
        return f"{amount:.2f}"
    if m == 2:
        return f"USD {amount:,.2f}"
    return f"${amount:.2f}"


def build_seed() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    base_created = datetime(2026, 12, 7, 9, 0, 0, tzinfo=timezone.utc)

    # Order definitions for ORD-1001 .. ORD-1054 (54 valid orders)
    erp_rows: list[dict[str, str]] = []
    orders_meta: list[dict] = []

    # Special scenario assignments so every fault type and top-3 exception is clean and realistic
    # Carriers: APEX_FREIGHT (overcharge heavy), VELOCE_EXPRESS (SLA & stall heavy), SWIFTLINE_CARGO (mixed)
    for idx in range(1, 55):
        order_id = f"ORD-{1000 + idx}"

        # Tier & carrier distribution
        if idx in {1, 2, 5, 6, 7, 11, 13, 14, 15, 19, 21, 25, 29, 31, 35, 38, 42, 46, 49, 52}:
            tier = "Enterprise"
            customer = CUSTOMERS_ENTERPRISE[idx % len(CUSTOMERS_ENTERPRISE)]
        else:
            tier = "Standard"
            customer = CUSTOMERS_STANDARD[idx % len(CUSTOMERS_STANDARD)]

        if idx in {2, 6, 10, 13, 14, 18, 21, 24, 27, 30, 33, 36, 37, 40, 43, 45, 48, 51, 54}:
            carrier = "APEX_FREIGHT"
        elif idx in {1, 5, 7, 8, 11, 15, 16, 19, 22, 26, 28, 31, 34, 39, 41, 44, 47, 50, 53}:
            carrier = "VELOCE_EXPRESS"
        else:
            carrier = "SWIFTLINE_CARGO"

        created_dt = base_created + timedelta(hours=idx * 6)
        promised_dt = created_dt + timedelta(days=4 if tier == "Enterprise" else 5)

        # Keep late/stalled orders within Dec 18..Dec 28 promised windows relative to 2026-12-30T12:00Z
        if idx in {1, 5, 7, 8, 11, 15, 16, 19, 22, 28, 31, 34, 39, 41, 44}:
            created_dt = datetime(2026, 12, 18, 10, 0, 0, tzinfo=timezone.utc) + timedelta(hours=(idx % 8) * 6)
            promised_dt = created_dt + timedelta(days=4)

        if tier == "Enterprise":
            order_val = round(3800.0 + (idx % 7) * 650.0, 2)
            contracted = round(420.0 + (idx % 6) * 65.0, 2)
        else:
            order_val = round(1100.0 + (idx % 8) * 210.0, 2)
            contracted = round(165.0 + (idx % 5) * 35.0, 2)

        # Hero scenarios for crystal-clear Top 3 Exceptions & realistic ~$18k monthly loss:
        if idx == 1:
            # #1 Enterprise SLA Breach (94h late) on Veloce Express -> 15% of $15,200 = $2,280.00
            order_val = 15200.00
            contracted = 640.00
            created_dt = datetime(2026, 12, 18, 10, 0, 0, tzinfo=timezone.utc)
            promised_dt = datetime(2026, 12, 22, 18, 0, 0, tzinfo=timezone.utc)
        elif idx == 2:
            # #2 Huge Billing Overcharge on Apex Freight -> invoiced $2,980 vs contracted $1,120 -> $1,860.00
            order_val = 7800.00
            contracted = 1120.00
            created_dt = datetime(2026, 12, 14, 9, 0, 0, tzinfo=timezone.utc)
            promised_dt = datetime(2026, 12, 18, 18, 0, 0, tzinfo=timezone.utc)
        elif idx == 5:
            # #3 Enterprise SLA Breach (past promised, still undelivered) on Veloce Express -> 15% of $10,800 = $1,620.00
            order_val = 10800.00
            contracted = 580.00
            created_dt = datetime(2026, 12, 20, 8, 0, 0, tzinfo=timezone.utc)
            promised_dt = datetime(2026, 12, 25, 18, 0, 0, tzinfo=timezone.utc)
        elif idx == 6:
            # Billing Overcharge (Apex Freight EUR currency inflation) -> contracted $720, billed EUR 1,750 ($1,890) -> $1,170.00
            order_val = 5400.00
            contracted = 720.00
        elif idx == 7:
            # Stalled Enterprise shipment (> 48h silent in transit) -> 10% of $9,600 = $960.00
            order_val = 9600.00
            contracted = 520.00
            created_dt = datetime(2026, 12, 23, 8, 0, 0, tzinfo=timezone.utc)
            promised_dt = datetime(2026, 12, 31, 18, 0, 0, tzinfo=timezone.utc)  # Not SLA breached yet, purely stalled!
        elif idx == 14:
            # Duplicate invoice on Apex Freight -> contracted $780, billed twice -> $780.00 dup!
            order_val = 6200.00
            contracted = 780.00
        elif idx == 13:
            # INR billing overcharge on Apex Freight -> contracted $680, billed INR 125,000 ($1,500) -> $820.00 overcharge
            order_val = 5900.00
            contracted = 680.00

        order_status = "Cancelled" if idx in {48, 49} else "Active"

        row = {
            "order_id": order_id,
            "customer_name": customer,
            "customer_tier": tier,
            "carrier_code": carrier,
            "promised_date": fmt_date_mixed(promised_dt, idx),
            "order_value": fmt_usd_mixed(order_val, idx),
            "contracted_rate": fmt_usd_mixed(contracted, idx + 1),
            "order_status": order_status,
            "created_at": fmt_date_mixed(created_dt, idx + 2),
        }
        erp_rows.append(row)
        orders_meta.append(
            {
                "idx": idx,
                "order_id": order_id,
                "customer_name": customer,
                "tier": tier,
                "carrier": carrier,
                "created_dt": created_dt,
                "promised_dt": promised_dt,
                "order_val": order_val,
                "contracted": contracted,
                "order_status": order_status,
            }
        )

    # Plant 3 duplicate ERP rows (same order_id, varied date formatting) -> deduplicated cleanly by ingest!
    for dup_idx in (3, 12, 25):
        orig = dict(erp_rows[dup_idx - 1])
        orig["promised_date"] = fmt_date_mixed(orders_meta[dup_idx - 1]["promised_dt"], dup_idx + 3)
        erp_rows.append(orig)

    # Plant 3 unreadable/corrupt ERP rows -> Quarantine!
    erp_rows.extend(
        [
            {
                "order_id": "ORD-1055",
                "customer_name": "Kestrel Aerospace",
                "customer_tier": "Enterprise",
                "carrier_code": "",  # Missing carrier code!
                "promised_date": "2026-12-28T18:00:00Z",
                "order_value": "$5,400.00",
                "contracted_rate": "$420.00",
                "order_status": "Active",
                "created_at": "2026-12-23T09:00:00Z",
            },
            {
                "order_id": "ORD-1056",
                "customer_name": "Summit Hardware",
                "customer_tier": "Standard",
                "carrier_code": "SWIFTLINE_CARGO",
                "promised_date": "2026-02-30",  # Impossible calendar date!
                "order_value": "$2,100.00",
                "contracted_rate": "$210.00",
                "order_status": "Active",
                "created_at": "2026-12-22T11:00:00Z",
            },
            {
                "order_id": "ORD-1057",
                "customer_name": "Beacon Semiconductor",
                "customer_tier": "Enterprise",
                "carrier_code": "APEX_FREIGHT",
                "promised_date": "2026-12-29T18:00:00Z",
                "order_value": "TBD_PRICE",  # Non-numeric order value!
                "contracted_rate": "$510.00",
                "order_status": "Active",
                "created_at": "2026-12-24T10:00:00Z",
            },
        ]
    )

    erp_path = DATA_DIR / "erp_orders.csv"
    with erp_path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(
            f,
            fieldnames=[
                "order_id",
                "customer_name",
                "customer_tier",
                "carrier_code",
                "promised_date",
                "order_value",
                "contracted_rate",
                "order_status",
                "created_at",
            ],
        )
        writer.writeheader()
        writer.writerows(erp_rows)

    # 2. Generate Tracking Webhooks (190+ events)
    webhooks: list[dict] = []
    out_of_order_indices = {4, 9, 17, 26, 33, 42}
    late_delivered_indices = {1, 8, 16, 22, 31}
    undelivered_breach_indices = {5, 19, 44}
    stalled_only_indices = {7, 15, 28, 34}

    for meta in orders_meta:
        idx = meta["idx"]
        oid = meta["order_id"]
        carrier = meta["carrier"]
        c_dt = meta["created_dt"]
        p_dt = meta["promised_dt"]
        hub_a = HUBS[idx % len(HUBS)]
        hub_b = HUBS[(idx + 2) % len(HUBS)]

        if idx == 48:
            # Cancelled cleanly before pickup -> no tracking events
            continue

        if idx == 49:
            # Contradictory status: ERP says Cancelled, yet carrier tracked PickedUp + Delivered!
            webhooks.extend(
                [
                    {
                        "event_id": f"EVT-{oid}-1",
                        "order_id": oid,
                        "carrier_code": carrier,
                        "status": "PickedUp",
                        "timestamp": fmt_date_mixed(c_dt + timedelta(hours=4), idx),
                        "location": hub_a,
                        "notes": "Picked up despite ERP cancellation notice",
                    },
                    {
                        "event_id": f"EVT-{oid}-2",
                        "order_id": oid,
                        "carrier_code": carrier,
                        "status": "Delivered",
                        "timestamp": fmt_date_mixed(c_dt + timedelta(days=2), idx + 1),
                        "location": "Customer Dock",
                        "notes": "POD signed at customer receiving dock",
                    },
                ]
            )
            continue

        if idx == 50:
            # Contradictory timestamps: Delivered recorded BEFORE PickedUp!
            webhooks.extend(
                [
                    {
                        "event_id": f"EVT-{oid}-1",
                        "order_id": oid,
                        "carrier_code": carrier,
                        "status": "PickedUp",
                        "timestamp": fmt_date_mixed(c_dt + timedelta(days=2, hours=10), idx),
                        "location": hub_a,
                        "notes": "Late origin scan received",
                    },
                    {
                        "event_id": f"EVT-{oid}-2",
                        "order_id": oid,
                        "carrier_code": carrier,
                        "status": "InTransit",
                        "timestamp": fmt_date_mixed(c_dt + timedelta(days=2, hours=18), idx + 1),
                        "location": hub_b,
                        "notes": "Linehaul scan",
                    },
                    {
                        "event_id": f"EVT-{oid}-3",
                        "order_id": oid,
                        "carrier_code": carrier,
                        "status": "Delivered",
                        "timestamp": fmt_date_mixed(c_dt + timedelta(hours=6), idx + 2),
                        "location": "Customer Dock",
                        "notes": "Clock skew or misrouted POD timestamp before pickup",
                    },
                ]
            )
            continue

        if idx in late_delivered_indices:
            # Delivered AFTER promised_dt!
            delay_hours = 94 if idx == 1 else (36 + (idx % 4) * 14)
            del_dt = p_dt + timedelta(hours=delay_hours)
            evts = [
                ("PickedUp", c_dt + timedelta(hours=5), hub_a, "Origin scan completed"),
                ("InTransit", c_dt + timedelta(days=2), hub_b, "Linehaul hub arrival"),
                ("Delayed", p_dt - timedelta(hours=4), hub_b, "Carrier missed linehaul dispatch window"),
                ("OutForDelivery", del_dt - timedelta(hours=5), "Local Delivery Depot", "Loaded on final-mile truck"),
                ("Delivered", del_dt, "Customer Receiving Dock", "Delivered past SLA deadline"),
            ]
        elif idx in undelivered_breach_indices:
            # Promised date ALREADY passed before 2026-12-30T12:00Z, still NOT delivered!
            # Note: idx 5 & 11 also stalled (>48h), idx 19 & 44 had recent scan within 24h so only SLA breach
            last_dt = (
                datetime(2026, 12, 26, 14, 0, 0, tzinfo=timezone.utc)
                if idx in {5, 11}
                else datetime(2026, 12, 29, 18, 0, 0, tzinfo=timezone.utc)
            )
            evts = [
                ("PickedUp", c_dt + timedelta(hours=4), hub_a, "Origin scan completed"),
                ("InTransit", c_dt + timedelta(days=2), hub_b, "Arrived at regional hub"),
                ("Delayed", last_dt, hub_b, "Held at carrier sort hub past promised window"),
            ]
        elif idx in stalled_only_indices:
            # Promised window still in future (or not breached), but >48h with NO tracking update before 2026-12-30T12:00Z
            last_dt = datetime(2026, 12, 26, 9, 15, 0, tzinfo=timezone.utc) + timedelta(hours=idx % 12)
            evts = [
                ("PickedUp", c_dt + timedelta(hours=4), hub_a, "Origin scan completed"),
                ("InTransit", c_dt + timedelta(hours=26), hub_b, "Entered carrier hub"),
                ("Delayed", last_dt, hub_b, "No outbound scan after hub arrival (>48h silence)"),
            ]
        else:
            # Healthy on-time delivery!
            del_dt = p_dt - timedelta(hours=8 + (idx % 12))
            evts = [
                ("PickedUp", c_dt + timedelta(hours=4), hub_a, "Origin scan completed"),
                ("InTransit", c_dt + timedelta(days=1, hours=12), hub_b, "In transit via scheduled linehaul"),
                ("OutForDelivery", del_dt - timedelta(hours=4), "Local Delivery Depot", "Out for scheduled delivery"),
                ("Delivered", del_dt, "Customer Receiving Dock", "Delivered on time"),
            ]

        order_webhooks = []
        for step_no, (st, ts, loc, note) in enumerate(evts, start=1):
            order_webhooks.append(
                {
                    "event_id": f"EVT-{oid}-{step_no}",
                    "order_id": oid,
                    "carrier_code": carrier,
                    "status": st,
                    "timestamp": fmt_date_mixed(ts, idx + step_no),
                    "location": loc,
                    "notes": note,
                }
            )

        # Reverse order in JSON payload for out_of_order_indices to test timestamp sorting!
        if idx in out_of_order_indices:
            order_webhooks.reverse()

        webhooks.extend(order_webhooks)

        # Plant duplicate webhooks with exact same event_id on 14 events!
        if idx % 4 == 0 and order_webhooks:
            webhooks.append(dict(order_webhooks[0]))

    # Plant 4 Orphan tracking webhooks (valid JSON, no matching ERP order)
    webhooks.extend(
        [
            {
                "event_id": "EVT-ORPHAN-9001-1",
                "order_id": "ORD-9001",
                "carrier_code": "VELOCE_EXPRESS",
                "status": "PickedUp",
                "timestamp": "2026-12-24T10:15:00Z",
                "location": "Newark Hub, NJ",
                "notes": "Unregistered shipment label scanned at dock",
            },
            {
                "event_id": "EVT-ORPHAN-9001-2",
                "order_id": "ORD-9001",
                "carrier_code": "VELOCE_EXPRESS",
                "status": "InTransit",
                "timestamp": "2026-12-25T16:40:00Z",
                "location": "Chicago Sort Facility, IL",
                "notes": "Unmatched ERP order reference",
            },
            {
                "event_id": "EVT-ORPHAN-9002-1",
                "order_id": "ORD-9002",
                "carrier_code": "SWIFTLINE_CARGO",
                "status": "PickedUp",
                "timestamp": "12/26/2026 09:30",
                "location": "Dallas Gateway, TX",
                "notes": "Manual airbill missing from ERP export",
            },
            {
                "event_id": "EVT-ORPHAN-9002-2",
                "order_id": "ORD-9002",
                "carrier_code": "SWIFTLINE_CARGO",
                "status": "Delivered",
                "timestamp": "2026-12-28T15:20:00Z",
                "location": "Austin Dock",
                "notes": "Delivered without ERP order entry",
            },
        ]
    )

    # Plant 2 Unreadable/Corrupt tracking webhooks -> Quarantine!
    webhooks.extend(
        [
            {
                "event_id": "",
                "order_id": "ORD-1020",
                "carrier_code": "APEX_FREIGHT",
                "status": "InTransit",
                "timestamp": "2026-12-24T11:00:00Z",
                "location": "Atlanta Linehaul, GA",
                "notes": "Webhook arrived without event_id",
            },
            {
                "event_id": "EVT-BAD-STATUS-99",
                "order_id": "ORD-1023",
                "carrier_code": "SWIFTLINE_CARGO",
                "status": "Teleported",
                "timestamp": "2026-12-24T14:00:00Z",
                "location": "Unknown",
                "notes": "Corrupt status code from legacy webhook mapper",
            },
        ]
    )

    webhooks_path = DATA_DIR / "tracking_webhooks.json"
    webhooks_path.write_text(json.dumps(webhooks, indent=2), encoding="utf-8")

    # 3. Generate Billing & Invoice Ledger (65 rows)
    billing_rows: list[dict[str, str]] = []

    # Overcharge specs: order_idx -> (amount_str, currency, inv_date_dt, refund_claim)
    overcharge_map: dict[int, tuple[str, str, datetime, str]] = {
        2: ("$2,980.00", "USD", datetime(2026, 12, 20, 10, 0, tzinfo=timezone.utc), "0"),  # Contracted 1120 -> +1860
        6: ("1750.00", "EUR", datetime(2026, 12, 21, 14, 0, tzinfo=timezone.utc), "0"),    # Contracted 720, EUR 1750=$1890 -> +1170
        13: ("INR 125,000", "INR", datetime(2026, 12, 22, 11, 0, tzinfo=timezone.utc), "0"),  # Contracted 680, INR 125k=$1500 -> +820
        18: ("$1,090.00", "USD", datetime(2026, 12, 23, 9, 0, tzinfo=timezone.utc), "0"),   # Apex overcharge
        24: ("£720.00", "GBP", datetime(2026, 12, 24, 15, 0, tzinfo=timezone.utc), "0"),    # GBP 720 = $907.20 vs contracted
        30: ("$885.00", "USD", datetime(2026, 12, 25, 16, 0, tzinfo=timezone.utc), "0"),    # Apex overcharge
        20: ("$610.00", "USD", datetime(2026, 12, 24, 10, 0, tzinfo=timezone.utc), "0"),    # SwiftLine overcharge
    }

    # Tolerance-safe mixed currency rows (diff <= max($5, 2%)) -> must NOT trigger Billing overcharge!
    tolerance_fx_map: dict[int, tuple[str, str]] = {
        3: ("EUR", "1.005"),   # ~0.5% diff due to rounding -> accepted
        17: ("GBP", "0.992"),  # ~0.8% diff -> accepted
        29: ("INR", "1.004"),  # ~0.4% diff -> accepted
    }

    for meta in orders_meta:
        idx = meta["idx"]
        oid = meta["order_id"]
        carrier = meta["carrier"]
        contracted = meta["contracted"]
        inv_id = f"INV-{3000 + idx}"
        inv_dt = meta["created_dt"] + timedelta(days=3)

        if idx in overcharge_map:
            amt_str, ccy, dt_val, claim = overcharge_map[idx]
            billing_rows.append(
                {
                    "invoice_id": inv_id,
                    "order_id": oid,
                    "carrier_code": carrier,
                    "invoiced_amount": amt_str,
                    "currency": ccy,
                    "invoice_date": fmt_date_mixed(dt_val, idx),
                    "refund_claim": claim,
                }
            )
            continue

        if idx in tolerance_fx_map:
            ccy, factor = tolerance_fx_map[idx]
            from swiftship.config import FX_RATES_TO_USD

            raw_ccy_amt = round((contracted * float(factor)) / FX_RATES_TO_USD[ccy], 2)
            billing_rows.append(
                {
                    "invoice_id": inv_id,
                    "order_id": oid,
                    "carrier_code": carrier,
                    "invoiced_amount": f"{ccy} {raw_ccy_amt:,.2f}",
                    "currency": ccy,
                    "invoice_date": fmt_date_mixed(inv_dt, idx),
                    "refund_claim": "0",
                }
            )
            continue

        # Standard matching invoice (including cancelled orders 48 & 49 which get wrongly billed!)
        refund_claim = "0"
        if idx in {1, 5}:
            refund_claim = fmt_usd_mixed(round(meta["order_val"] * 0.15, 2), idx)

        billing_rows.append(
            {
                "invoice_id": inv_id,
                "order_id": oid,
                "carrier_code": carrier,
                "invoiced_amount": fmt_usd_mixed(contracted, idx),
                "currency": "USD",
                "invoice_date": fmt_date_mixed(inv_dt, idx),
                "refund_claim": refund_claim,
            }
        )

    # Plant 4 Duplicate Invoices (different invoice_id billing the exact same order a 2nd time!)
    for dup_oidx in (14, 21, 37, 45):
        meta = orders_meta[dup_oidx - 1]
        billing_rows.append(
            {
                "invoice_id": f"INV-{3100 + dup_oidx}",
                "order_id": meta["order_id"],
                "carrier_code": meta["carrier"],
                "invoiced_amount": fmt_usd_mixed(meta["contracted"], dup_oidx + 2),
                "currency": "USD",
                "invoice_date": fmt_date_mixed(meta["created_dt"] + timedelta(days=5), dup_oidx + 1),
                "refund_claim": "0",
            }
        )

    # Plant 3 Orphan Invoices (no matching ERP order!)
    billing_rows.extend(
        [
            {
                "invoice_id": "INV-3903",
                "order_id": "ORD-9003",
                "carrier_code": "APEX_FREIGHT",
                "invoiced_amount": "$760.00",
                "currency": "USD",
                "invoice_date": "2026-12-26T10:00:00Z",
                "refund_claim": "0",
            },
            {
                "invoice_id": "INV-3904",
                "order_id": "ORD-9004",
                "carrier_code": "SWIFTLINE_CARGO",
                "invoiced_amount": "EUR 500.00",
                "currency": "EUR",
                "invoice_date": "12/27/2026 14:00",
                "refund_claim": "0",
            },
            {
                "invoice_id": "INV-3905",
                "order_id": "ORD-9005",
                "carrier_code": "VELOCE_EXPRESS",
                "invoiced_amount": "$430.00",
                "currency": "USD",
                "invoice_date": "27-Dec-2026 11:30",
                "refund_claim": "0",
            },
        ]
    )

    # Plant 4 Unreadable/Corrupt Invoice rows -> Quarantine!
    billing_rows.extend(
        [
            {
                "invoice_id": "INV-3991",
                "order_id": "ORD-1032",
                "carrier_code": "APEX_FREIGHT",
                "invoiced_amount": "PENDING_AUDIT",
                "currency": "USD",
                "invoice_date": "2026-12-27T09:00:00Z",
                "refund_claim": "0",
            },
            {
                "invoice_id": "INV-3992",
                "order_id": "ORD-1035",
                "carrier_code": "SWIFTLINE_CARGO",
                "invoiced_amount": "950.00",
                "currency": "XYZ",
                "invoice_date": "2026-12-27T12:00:00Z",
                "refund_claim": "0",
            },
            {
                "invoice_id": "",
                "order_id": "ORD-1038",
                "carrier_code": "VELOCE_EXPRESS",
                "invoiced_amount": "$410.00",
                "currency": "USD",
                "invoice_date": "2026-12-28T08:00:00Z",
                "refund_claim": "0",
            },
            {
                "invoice_id": "INV-3994",
                "order_id": "ORD-1040",
                "carrier_code": "APEX_FREIGHT",
                "invoiced_amount": "$-125.00",
                "currency": "USD",
                "invoice_date": "2026-12-28T09:00:00Z",
                "refund_claim": "0",
            },
        ]
    )

    billing_path = DATA_DIR / "billing_ledger.csv"
    with billing_path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(
            f,
            fieldnames=[
                "invoice_id",
                "order_id",
                "carrier_code",
                "invoiced_amount",
                "currency",
                "invoice_date",
                "refund_claim",
            ],
        )
        writer.writeheader()
        writer.writerows(billing_rows)

    print(
        f"Generated seed data: ERP={len(erp_rows)} rows, "
        f"Tracking={len(webhooks)} events, Billing={len(billing_rows)} rows"
    )


if __name__ == "__main__":
    import sys

    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    build_seed()
