"""Deterministic business rules, FX rates, tolerances, and schema mappings."""

from __future__ import annotations

from datetime import datetime, timezone

# Fixed deterministic evaluation clock matching SwiftShip's Dec 30, 2026 audit snapshot.
# Using a pinned evaluation baseline keeps dashboard/handover totals 100% reproducible.
DEFAULT_AS_OF_UTC = "2026-12-30T12:00:00Z"
DEFAULT_AS_OF_DT = datetime(2026, 12, 30, 12, 0, 0, tzinfo=timezone.utc)
PIPELINE_VERSION = "2026.12.31.v4"

# Deterministic FX conversion rates to USD
FX_RATES_TO_USD: dict[str, float] = {
    "USD": 1.00,
    "EUR": 1.08,
    "GBP": 1.26,
    "INR": 0.012,
    "CAD": 0.74,
}

# Currency symbols mapped to ISO codes
CURRENCY_SYMBOLS: dict[str, str] = {
    "$": "USD",
    "US$": "USD",
    "€": "EUR",
    "£": "GBP",
    "₹": "INR",
    "RS": "INR",
    "RS.": "INR",
    "INR": "INR",
    "USD": "USD",
    "EUR": "EUR",
    "GBP": "GBP",
    "CAD": "CAD",
}

# Billing tolerance: invoices within max($5.00, 2% of contracted rate) are accepted as rounding/FX variance
BILLING_TOLERANCE_FIXED_USD = 5.00
BILLING_TOLERANCE_PCT = 0.02

# SLA Penalty Rates (% of order value, with minimum floor)
ENTERPRISE_SLA_PENALTY_PCT = 0.15
ENTERPRISE_SLA_PENALTY_MIN_USD = 250.00
STANDARD_SLA_PENALTY_PCT = 0.08
STANDARD_SLA_PENALTY_MIN_USD = 75.00

# Stalled shipment threshold (> 48 hours in transit with no update)
STALLED_THRESHOLD_HOURS = 48.0
STALLED_EXPEDITE_RISK_PCT = 0.10
STALLED_EXPEDITE_MIN_USD = 180.00

# Orphan tracking reserve: flat operational/misrouting exposure per unbilled orphan carrier stream
ORPHAN_TRACKING_FLAT_LIABILITY_USD = 250.00

# Allowed tracking lifecycle statuses
VALID_TRACKING_STATUSES = {
    "PickedUp",
    "InTransit",
    "Delayed",
    "OutForDelivery",
    "Delivered",
}

STATUS_PROGRESSION_RANK = {
    "PickedUp": 1,
    "InTransit": 2,
    "Delayed": 2,
    "OutForDelivery": 3,
    "Delivered": 4,
}

VALID_CUSTOMER_TIERS = {"Enterprise", "Standard"}

CARRIER_METADATA: dict[str, dict[str, str]] = {
    "APEX_FREIGHT": {
        "name": "Apex Freight",
        "billing_email": "billing-disputes@apexfreight.example.com",
        "ops_rep": "Apex Carrier Billing Desk",
    },
    "VELOCE_EXPRESS": {
        "name": "Veloce Express",
        "billing_email": "ar-resolution@veloceexpress.example.com",
        "ops_rep": "Veloce Enterprise Operations",
    },
    "SWIFTLINE_CARGO": {
        "name": "SwiftLine Cargo",
        "billing_email": "accounts@swiftlinecargo.example.com",
        "ops_rep": "SwiftLine Account Support",
    },
}

# Schema drift column aliases (Stretch #2: handles renamed columns cleanly!)
ERP_COLUMN_ALIASES: dict[str, str] = {
    "order_id": "order_id",
    "shipment_id": "order_id",
    "erp_order_id": "order_id",
    "order_ref": "order_id",
    "customer_name": "customer_name",
    "client_name": "customer_name",
    "account_name": "customer_name",
    "customer_tier": "customer_tier",
    "service_tier": "customer_tier",
    "tier": "customer_tier",
    "account_tier": "customer_tier",
    "carrier_code": "carrier_code",
    "carrier": "carrier_code",
    "carrier_id": "carrier_code",
    "promised_date": "promised_date",
    "promised_delivery": "promised_date",
    "sla_deadline": "promised_date",
    "due_date": "promised_date",
    "order_value": "order_value",
    "order_amt": "order_value",
    "shipment_value": "order_value",
    "contracted_rate": "contracted_rate",
    "contract_amount": "contracted_rate",
    "agreed_rate": "contracted_rate",
    "order_status": "order_status",
    "status": "order_status",
    "created_at": "created_at",
    "order_date": "created_at",
}

BILLING_COLUMN_ALIASES: dict[str, str] = {
    "invoice_id": "invoice_id",
    "inv_id": "invoice_id",
    "bill_id": "invoice_id",
    "order_id": "order_id",
    "shipment_id": "order_id",
    "carrier_code": "carrier_code",
    "carrier": "carrier_code",
    "invoiced_amount": "invoiced_amount",
    "billed_amount": "invoiced_amount",
    "charge_amount": "invoiced_amount",
    "amount": "invoiced_amount",
    "currency": "currency",
    "ccy": "currency",
    "invoice_date": "invoice_date",
    "billed_at": "invoice_date",
    "refund_claim": "refund_claim",
    "customer_claim": "refund_claim",
}
