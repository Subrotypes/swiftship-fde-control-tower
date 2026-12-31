export interface Kpis {
  total_at_risk_usd: number;
  sla_breach_rate_pct: number;
  breached_orders_count: number;
  active_orders_count: number;
  total_orders_count: number;
  orphan_orders_count?: number;
  total_reconciled_orders?: number;
  overcharges_found_usd: number;
  overcharges_count: number;
  quarantined_records_count: number;
  total_exceptions_count: number;
  total_exceptions?: number;
  enterprise_sla_breaches: number;
  enterprise_sla_usd: number;
  standard_sla_breaches: number;
  standard_sla_usd: number;
  under_dispute_usd?: number;
  resolved_usd?: number;
  escalated_usd?: number;
  actioned_exceptions_count?: number;
}

export interface TypeBreakdown {
  exception_type: string;
  count: number;
  total_usd: number;
}

export interface CarrierBreakdown {
  carrier_code: string;
  carrier_name: string;
  count: number;
  total_usd: number;
  sla_count: number;
  sla_usd: number;
  overcharge_count: number;
  overcharge_usd: number;
  stalled_count: number;
  stalled_usd: number;
  orphan_count: number;
  orphan_usd: number;
}

export interface TierBreakdown {
  customer_tier: string;
  count: number;
  total_usd: number;
}

export interface RankedFix {
  rank: number;
  key: string;
  title: string;
  category: string;
  savings_usd: number;
  exception_count: number;
  action_plan: string;
}

export interface ExceptionRow {
  exception_id: string;
  exception_type: "SLA breach" | "Billing overcharge" | "Stalled shipment" | "Orphan or conflict" | string;
  order_id: string;
  carrier_code: string;
  carrier_name: string;
  customer_tier: string;
  tier_flag: string;
  impact_usd: number;
  severity: string;
  summary: string;
  details: Record<string, any>;
  resolution_status: "open" | "dispute_approved" | "resolved" | "escalated" | string;
  created_at: string;
  updated_at: string;
  customer_name?: string | null;
  promised_ts?: string | null;
  contracted_rate_usd?: number | null;
  order_value_usd?: number | null;
  order_status?: string | null;
}

export interface QuarantineItem {
  quarantine_id: string;
  source_system: "erp" | "tracking" | "billing" | string;
  record_key: string;
  raw_payload: Record<string, any>;
  reason: string;
  status: "pending" | "replayed" | string;
  quarantined_at: string;
  replayed_at?: string | null;
  source_batch: string;
}

export interface GroundingResult {
  passed: boolean;
  checked_ids: string[];
  checked_amounts_usd: number[];
  mismatched_ids: string[];
  mismatched_amounts_usd: number[];
}

export interface RootCauseItem {
  rank: number;
  exception_id: string;
  exception_type: string;
  order_id: string;
  customer_name: string;
  customer_tier: string;
  carrier_code: string;
  carrier_name: string;
  impact_usd: number;
  invoiced_usd: number;
  contracted_rate_usd: number;
  timestamps: {
    created_ts?: string | null;
    promised_ts?: string | null;
    delivered_ts?: string | null;
    last_event_ts?: string | null;
    invoice_ts?: string | null;
  };
  root_cause: string;
  engine_meta: {
    engine: string;
    fallback_used: boolean;
    fallback_reason?: string | null;
    grounding: GroundingResult;
  };
}

export interface AuditLogEntry {
  id: number;
  timestamp: string;
  exception_id: string;
  order_id: string;
  action: string;
  actor: string;
  note: string;
  impact_usd: number;
}

export interface IngestionRun {
  id: number;
  run_at: string;
  batch_label: string;
  erp_total: number;
  erp_inserted: number;
  erp_duplicates: number;
  erp_quarantined: number;
  tracking_total: number;
  tracking_inserted: number;
  tracking_duplicates: number;
  tracking_quarantined: number;
  billing_total: number;
  billing_inserted: number;
  billing_duplicates: number;
  billing_quarantined: number;
  schema_mappings: Array<{
    source: string;
    original_column: string;
    mapped_to: string;
  }>;
}

export interface CarrierDisputeEmail {
  title: string;
  recipient_name: string;
  recipient_email: string;
  carrier_code: string;
  total_disputed_usd: number;
  item_count: number;
  subject: string;
  body: string;
  grounding: GroundingResult;
}

export interface IngestionFunnel {
  run_count: number;
  erp_raw_total: number;
  erp_inserted_runs: number;
  erp_duplicates: number;
  erp_quarantined_runs: number;
  orders_valid_loaded: number;
  orders_active: number;
  orders_cancelled: number;
  orders_orphan: number;
  orders_reconciled: number;
  tracking_raw_total: number;
  tracking_loaded: number;
  tracking_duplicates: number;
  tracking_quarantined_runs: number;
  billing_raw_total: number;
  billing_loaded: number;
  billing_duplicates: number;
  billing_quarantined_runs: number;
  quarantine_pending: number;
  quarantine_replayed: number;
  quarantine_total: number;
  erp_pending: number;
  erp_replayed: number;
  tracking_pending: number;
  tracking_replayed: number;
  billing_pending: number;
  billing_replayed: number;
}

export interface ValuationRules {
  billing_tolerance_fixed_usd: number;
  billing_tolerance_pct: number;
  orphan_tracking_flat_liability_usd: number;
  orphan_tracking_rule: string;
}

export interface CumulativeFeedBucket {
  raw_received: number;
  loaded: number;
  active?: number;
  cancelled?: number;
  duplicates: number;
  active_quarantine: number;
  replayed: number;
}

export interface CumulativeFunnel {
  run_count: number;
  idempotency_rerun_count: number;
  erp: CumulativeFeedBucket;
  tracking: CumulativeFeedBucket;
  billing: CumulativeFeedBucket;
  orders_orphan: number;
  orders_reconciled: number;
  total_quarantine_pending: number;
  total_quarantine_replayed: number;
}

export interface DashboardPayload {
  summary: {
    as_of_utc: string;
    kpis: Kpis;
    funnel?: IngestionFunnel;
    cumulative_funnel?: CumulativeFunnel;
    valuation_rules?: ValuationRules;
    by_exception_type: TypeBreakdown[];
    by_carrier: CarrierBreakdown[];
    by_tier: TierBreakdown[];
    top_3_fixes: RankedFix[];
  };
  exceptions: ExceptionRow[];
  orders: OrderRow[];
  quarantine: QuarantineItem[];
  diagnosis: {
    top_3_diagnoses: RootCauseItem[];
    emails: {
      carrier_dispute: CarrierDisputeEmail;
      carrier_disputes?: CarrierDisputeEmail[];
      customer_update: {
        title: string;
        recipient_name: string;
        order_id: string;
        credit_usd: number;
        subject: string;
        body: string;
        grounding: GroundingResult;
      };
    };
  };
  audit_log: AuditLogEntry[];
  ingestion_runs: IngestionRun[];
  filter_options: {
    carriers: Array<{ code: string; name: string }>;
    tiers: string[];
    exception_types: string[];
  };
}

export interface OrderRow {
  order_id: string;
  in_erp: boolean;
  customer_name?: string | null;
  customer_tier: string;
  carrier_code: string;
  carrier_name: string;
  order_status: string;
  promised_ts?: string | null;
  contracted_rate_usd?: number | null;
  order_value_usd?: number | null;
  created_ts?: string | null;
  tracking_count: number;
  latest_tracking_status?: string | null;
  latest_tracking_ts?: string | null;
  invoice_count: number;
  total_invoiced_usd: number;
  exception_count: number;
  total_impact_usd: number;
  exception_types: string[];
  primary_exception_id?: string | null;
  health_status: "clean" | "flagged";
}

export interface OrderDetailPayload {
  order_id: string;
  customer_name?: string | null;
  customer_tier: string;
  carrier_code: string;
  carrier_name: string;
  health_status: "clean" | "flagged";
  total_impact_usd: number;
  exception_count: number;
  exceptions: ExceptionRow[];
  erp_record: Record<string, any> | null;
  tracking_records: ExceptionDetailPayload["tracking_records"];
  out_of_order_detected: boolean;
  invoice_records: ExceptionDetailPayload["invoice_records"];
  audit_history: AuditLogEntry[];
}

export interface ExceptionDetailPayload {
  exception: ExceptionRow;
  erp_record: Record<string, any> | null;
  tracking_records: Array<{
    event_id: string;
    order_id: string;
    carrier_code: string;
    status: string;
    event_ts: string;
    raw_timestamp: string;
    location: string;
    notes: string;
    arrival_seq: number;
    source_batch: string;
  }>;
  out_of_order_detected: boolean;
  invoice_records: Array<{
    invoice_id: string;
    order_id: string;
    carrier_code: string;
    invoiced_usd: number;
    raw_amount: string;
    raw_currency: string;
    fx_rate_used: number;
    invoice_ts: string;
    raw_invoice_date: string;
    refund_claim_usd: number;
    source_batch: string;
  }>;
  audit_history: AuditLogEntry[];
}
