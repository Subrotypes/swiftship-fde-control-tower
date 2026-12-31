import { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Database,
  FileWarning,
  Flag,
  Lightbulb,
  Receipt,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Truck,
} from "lucide-react";
import type { ExceptionDetailPayload, OrderDetailPayload } from "../types";
import {
  EXCEPTION_BADGE_MAP,
  RESOLUTION_BADGE_MAP,
  TIER_BADGE_MAP,
  formatShortDate,
  formatUsd,
} from "../utils/format";

interface SideBySideInspectorProps {
  detail: ExceptionDetailPayload | null;
  orderDetail?: OrderDetailPayload | null;
  loading: boolean;
  hasActiveFilters?: boolean;
  onClearFilters?: () => void;
  onAction: (
    exceptionId: string,
    action: "Approve Dispute" | "Mark Resolved" | "Escalate" | "Reopen",
    note: string
  ) => Promise<void>;
}

function formatRawMoney(rawCurrency: string, rawAmount: string): string {
  const ccy = String(rawCurrency || "USD").trim().toUpperCase() || "USD";
  let amt = String(rawAmount || "").trim();
  const leadingCcy = /^(?:US\$|RS\.?|INR|USD|EUR|GBP|CAD|\$|€|£|₹)\s*/i;
  while (leadingCcy.test(amt)) {
    amt = amt.replace(leadingCcy, "").trim();
  }
  return amt ? `${ccy} ${amt}` : ccy;
}

const RECOMMENDED_ACTION_MAP: Record<string, string> = {
  "Billing overcharge":
    "Recommended: Hold carrier invoice payment, click Approve Dispute, and send the formal dispute notice from Root Causes & Emails.",
  "SLA breach":
    "Recommended: Click Approve Dispute or Escalate, notify the customer proactively, and file for contractual carrier service credit.",
  "Stalled shipment":
    "Recommended: Click Escalate and request an immediate sort-hub trace from the carrier representative before delivery slips further.",
  "Orphan or conflict":
    "Recommended: Freeze payment settlement until the order ID or ERP cancellation status is confirmed with Finance/Warehouse.",
};

export function SideBySideInspector({
  detail,
  orderDetail = null,
  loading,
  hasActiveFilters = false,
  onClearFilters,
  onAction,
}: SideBySideInspectorProps) {
  const [note, setNote] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [selectedOrderExcId, setSelectedOrderExcId] = useState<string | null>(null);

  useEffect(() => {
    setSelectedOrderExcId(orderDetail?.exceptions?.[0]?.exception_id ?? null);
  }, [orderDetail?.order_id, orderDetail?.exceptions?.length]);

  const activeOrderExc =
    orderDetail && orderDetail.exceptions.length > 0
      ? orderDetail.exceptions.find((e) => e.exception_id === selectedOrderExcId) ??
        orderDetail.exceptions[0]
      : null;

  const isOrderMode = orderDetail !== null;
  const hasRenderedContent = isOrderMode ? orderDetail !== null : detail !== null;
  if (loading && !hasRenderedContent) {
    return (
      <div className="flex h-full min-h-[520px] items-center justify-center rounded-[10px] border border-[#E2E8F0] bg-white p-8">
        <div className="flex items-center gap-2.5 text-[13px] font-medium text-[#64748B]">
          <RefreshCw className="h-4 w-4 animate-spin text-[#4F46E5]" />
          Loading order, tracking, and invoice records…
        </div>
      </div>
    );
  }
  const activeException = isOrderMode ? activeOrderExc : detail?.exception ?? null;
  const erp = isOrderMode ? orderDetail.erp_record : detail?.erp_record ?? null;
  const tracking = isOrderMode ? orderDetail.tracking_records : detail?.tracking_records ?? [];
  const invoices = isOrderMode ? orderDetail.invoice_records : detail?.invoice_records ?? [];
  const out_of_order_detected = isOrderMode
    ? orderDetail.out_of_order_detected
    : detail?.out_of_order_detected ?? false;
  const audit_history = isOrderMode ? orderDetail.audit_history : detail?.audit_history ?? [];

  if (!isOrderMode && !detail) {
    return (
      <div className="flex h-full min-h-[520px] flex-col items-center justify-center rounded-[10px] border border-dashed border-[#CBD5E1] bg-white p-8 text-center">
        <div className="flex h-11 w-11 items-center justify-center rounded-[8px] border border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]">
          <Database className="h-5 w-5" />
        </div>
        <h3 className="mt-3 text-[15px] font-semibold text-[#0F172A]">
          {hasActiveFilters ? "No exceptions match the current filters" : "Select an item from the queue"}
        </h3>
        <p className="mt-1 max-w-sm text-[13px] leading-relaxed text-[#64748B]">
          {hasActiveFilters
            ? "Adjust the carrier, tier, or exception-type pills above, or reset filters to inspect all open exceptions."
            : "Compare the original ERP order, chronological tracking events, and carrier billing ledger side by side."}
        </p>
        {hasActiveFilters && onClearFilters && (
          <button
            type="button"
            onClick={onClearFilters}
            className="mt-4 rounded-[6px] border border-[#CBD5E1] bg-white px-3.5 py-1.5 text-[13px] font-semibold text-[#0F172A] transition-colors hover:bg-[#F8FAFC]"
          >
            Clear Filters
          </button>
        )}
      </div>
    );
  }

  const orderId = isOrderMode ? orderDetail.order_id : activeException!.order_id;
  // Bug fix: prefer erp_record.customer_name (because GET /api/exceptions/{id} omits joined customer_name);
  // only show "Unmatched ERP (Orphan)" when there is genuinely no matching ERP record.
  const resolvedErpName = erp?.customer_name ? String(erp.customer_name) : null;
  const fallbackName = isOrderMode ? orderDetail.customer_name : activeException!.customer_name;
  const customerName =
    resolvedErpName || fallbackName || (erp ? `Order ${orderId}` : "Unmatched ERP (Orphan)");
  const customerTier =
    erp?.customer_tier || (isOrderMode ? orderDetail.customer_tier : activeException!.customer_tier);
  const carrierName = isOrderMode ? orderDetail.carrier_name : activeException!.carrier_name;
  const isCleanOrder = isOrderMode && orderDetail.exceptions.length === 0;

  const resMeta = activeException
    ? RESOLUTION_BADGE_MAP[activeException.resolution_status] ?? RESOLUTION_BADGE_MAP.open
    : null;
  const recommendedHint = activeException
    ? RECOMMENDED_ACTION_MAP[activeException.exception_type] ||
      "Recommended: Review all three systems below and log your decision."
    : null;

  const promisedMs = erp?.promised_ts ? new Date(erp.promised_ts).getTime() : NaN;
  const isSlaBreach = activeException?.exception_type === "SLA breach";
  const isOvercharge = activeException?.exception_type === "Billing overcharge";
  const isStalled = activeException?.exception_type === "Stalled shipment";
  const isOrphanOrConflict = activeException?.exception_type === "Orphan or conflict";
  const isCancelledOrder = erp?.order_status === "Cancelled";

  const targetExc = isOrderMode ? activeOrderExc : detail?.exception ?? null;
  const currentStatus = targetExc?.resolution_status || "open";
  const isDisputeApproved = currentStatus === "dispute_approved";
  const isResolved = currentStatus === "resolved";
  const isEscalated = currentStatus === "escalated";

  const triggerAction = async (act: "Approve Dispute" | "Mark Resolved" | "Escalate" | "Reopen") => {
    if (!targetExc || loading || busyAction !== null) return;
    if (
      (act === "Approve Dispute" && isDisputeApproved) ||
      (act === "Mark Resolved" && isResolved) ||
      (act === "Escalate" && isEscalated) ||
      (act === "Reopen" && currentStatus === "open")
    ) {
      return;
    }
    setBusyAction(act);
    try {
      await onAction(targetExc.exception_id, act, note);
      setNote("");
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="rounded-[10px] border border-[#E2E8F0] bg-white">
      {/* Sticky Top Action Bar */}
      <div className="sticky top-14 z-10 rounded-t-[10px] border-b border-[#E2E8F0] bg-white px-5 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h2 className="text-[15px] font-semibold text-[#0F172A]">
              {customerName}
              <span className="mx-1.5 text-[#CBD5E1]">·</span>
              <span className="font-mono text-[13px] font-semibold whitespace-nowrap text-[#0F172A] tabular-nums">
                {orderId}
              </span>
            </h2>
            {isCleanOrder ? (
              <span className="inline-flex items-center gap-1 rounded-[6px] border border-[#A7F3D0] bg-[#ECFDF5] px-2 py-0.5 text-[12px] font-semibold text-[#065F46]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#059669]" />
                Verified Clean
              </span>
            ) : (
              activeException && (
                <span
                  className={`inline-flex items-center rounded-[6px] border px-2 py-0.5 text-[12px] font-semibold ${
                    EXCEPTION_BADGE_MAP[activeException.exception_type] ||
                    "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]"
                  }`}
                >
                  {activeException.exception_type}
                </span>
              )
            )}
            <span
              className={`inline-flex items-center rounded-[6px] border px-2 py-0.5 text-[11px] font-semibold ${
                TIER_BADGE_MAP[customerTier] || TIER_BADGE_MAP.Unknown
              }`}
            >
              {activeException?.tier_flag || customerTier}
            </span>
            {resMeta && (
              <span
                className={`inline-flex items-center rounded-[6px] border px-2 py-0.5 text-[11px] font-semibold ${resMeta.cls}`}
              >
                {resMeta.label}
              </span>
            )}
          </div>

          <div className="flex items-center gap-3">
            {loading && (
              <span className="inline-flex items-center gap-1 rounded-[6px] border border-[#C7D2FE] bg-[#EEF2FF] px-2 py-0.5 text-[11px] font-medium text-[#4F46E5]">
                <RefreshCw className="h-3 w-3 animate-spin" />
                Updating…
              </span>
            )}
            <div className="text-right">
              <div className="text-[11px] font-medium text-[#64748B]">
                {isOrderMode && !isCleanOrder && orderDetail.exceptions.length > 1
                  ? "Order Exposure"
                  : "Exposure"}
              </div>
              <div
                className={`font-mono text-[18px] leading-tight font-bold whitespace-nowrap tabular-nums ${
                  isCleanOrder ? "text-[#059669]" : "text-[#E11D48]"
                }`}
              >
                {isCleanOrder
                  ? "$0.00"
                  : formatUsd(isOrderMode ? orderDetail.total_impact_usd : activeException?.impact_usd)}
              </div>
            </div>
          </div>
        </div>

        {/* Sticky Ops Actions & Audit Note Input */}
        {activeException && (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#F1F5F9] pt-3">
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional note for Audit Log…"
              className="min-w-[180px] flex-1 rounded-[6px] border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-[13px] text-[#0F172A] placeholder:text-[#64748B] focus:border-[#4F46E5] focus:bg-white focus:ring-1 focus:ring-[#4F46E5] focus:outline-none"
            />
            <button
              type="button"
              disabled={busyAction !== null || loading || isDisputeApproved}
              title={isDisputeApproved ? "Already Dispute Approved" : "Approve carrier dispute"}
              onClick={() => triggerAction("Approve Dispute")}
              className={`inline-flex items-center gap-1.5 rounded-[6px] px-3 py-1.5 text-[13px] font-semibold transition-opacity duration-150 ${
                isDisputeApproved
                  ? "cursor-not-allowed border border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]"
                  : "bg-[#059669] text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              }`}
            >
              {busyAction === "Approve Dispute" ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className={`h-3.5 w-3.5 ${isDisputeApproved ? "text-[#059669]" : ""}`} />
              )}
              <span>{isDisputeApproved ? "Dispute Approved ✓" : "Approve Dispute"}</span>
            </button>
            <button
              type="button"
              disabled={busyAction !== null || loading || isResolved}
              title={isResolved ? "Already Marked Resolved" : "Mark exception resolved"}
              onClick={() => triggerAction("Mark Resolved")}
              className={`inline-flex items-center gap-1.5 rounded-[6px] px-3 py-1.5 text-[13px] font-semibold transition-opacity duration-150 ${
                isResolved
                  ? "cursor-not-allowed border border-[#CBD5E1] bg-[#F1F5F9] text-[#475569]"
                  : "bg-[#0B1120] text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              }`}
            >
              {busyAction === "Mark Resolved" ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : isResolved ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-[#059669]" />
              ) : null}
              <span>{isResolved ? "Resolved ✓" : "Mark Resolved"}</span>
            </button>
            <button
              type="button"
              disabled={busyAction !== null || loading || isEscalated}
              title={isEscalated ? "Already Escalated" : "Escalate exception"}
              onClick={() => triggerAction("Escalate")}
              className={`inline-flex items-center gap-1.5 rounded-[6px] border px-3 py-1.5 text-[13px] font-semibold transition-colors duration-150 ${
                isEscalated
                  ? "cursor-not-allowed border-[#FECDD3] bg-[#FFF1F2] text-[#9F1239]"
                  : "border-[#FECDD3] bg-white text-[#E11D48] hover:bg-[#FFF1F2] disabled:cursor-not-allowed disabled:opacity-50"
              }`}
            >
              {busyAction === "Escalate" ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : isEscalated ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-[#E11D48]" />
              ) : (
                <Flag className="h-3.5 w-3.5" />
              )}
              <span>{isEscalated ? "Escalated ✓" : "Escalate"}</span>
            </button>
            {activeException.resolution_status !== "open" && (
              <button
                type="button"
                disabled={busyAction !== null || loading}
                onClick={() => triggerAction("Reopen")}
                className="inline-flex items-center gap-1.5 rounded-[6px] border border-[#CBD5E1] bg-white px-3 py-1.5 text-[13px] font-semibold text-[#0F172A] transition-colors duration-150 hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reopen</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Inspector Body */}
      <div className="flex flex-col gap-5 rounded-b-[10px] bg-[#F8FAFC]/50 p-5">
        {/* Multi-Issue Order Pills & Finding Summary */}
        <div className="flex flex-col gap-2.5">
          {isOrderMode && orderDetail.exceptions.length > 1 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold tracking-wide text-[#64748B] uppercase">
                {orderDetail.exceptions.length} linked issues:
              </span>
              {orderDetail.exceptions.map((linked) => {
                const isCurrent = linked.exception_id === activeException?.exception_id;
                return (
                  <button
                    key={linked.exception_id}
                    type="button"
                    onClick={() => setSelectedOrderExcId(linked.exception_id)}
                    className={`rounded-[6px] border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors duration-150 tabular-nums ${
                      isCurrent
                        ? "border-[#4F46E5] bg-[#4F46E5] text-white"
                        : "border-[#CBD5E1] bg-white text-[#0F172A] hover:border-[#4F46E5]"
                    }`}
                  >
                    {linked.exception_type} · {formatUsd(linked.impact_usd)}
                  </button>
                );
              })}
            </div>
          )}

          {isCleanOrder ? (
            <div className="flex items-start gap-2.5 rounded-[8px] border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3 text-[13px] text-[#065F46]">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#059669]" />
              <span>
                All 3 systems match cleanly: ERP order promise, chronological tracking delivery, and carrier billing within contracted tolerance (max $5.00 or 2%). No remediation required.
              </span>
            </div>
          ) : (
            activeException && (
              <div className="flex flex-col gap-2 rounded-[8px] border border-[#E2E8F0] bg-white px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[#0F172A]">
                    Automated Audit Finding · {carrierName}
                  </span>
                  <span className="font-mono text-[11px] whitespace-nowrap text-[#64748B] tabular-nums">
                    {activeException.exception_id}
                  </span>
                </div>
                <p className="text-[13px] leading-[19px] text-[#334155]">{activeException.summary}</p>
                {Boolean(activeException.details?.valuation_rule) && (
                  <div className="flex flex-wrap items-center gap-2 rounded-[6px] border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-1.5 text-[12px] text-[#334155]">
                    <span className="rounded bg-[#334155] px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap text-white uppercase">
                      Valuation Rule
                    </span>
                    <span>{String(activeException.details.valuation_rule)}</span>
                  </div>
                )}
                <div className="flex items-start gap-2 rounded-[6px] border border-[#E0E7FF] bg-[#EEF2FF]/70 px-3 py-2 text-[12px] text-[#312E81]">
                  <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#4F46E5]" />
                  <span>{recommendedHint}</span>
                </div>
              </div>
            )
          )}
        </div>

        {/* 3-Column Comparison Cards */}
        <div className="grid grid-cols-1 items-stretch gap-3 xl:grid-cols-3">
          {/* Panel 1: ERP Order */}
          <article className="flex h-full min-w-0 flex-col gap-3 rounded-[10px] border border-[#E2E8F0] bg-white p-3.5">
            <header className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[#E2E8F0] pb-2.5">
              <div className="min-w-0">
                <h3 className="flex items-center gap-1.5 text-[13px] font-semibold whitespace-nowrap text-[#0F172A]">
                  <Database className="h-3.5 w-3.5 shrink-0 text-[#4F46E5]" />
                  <span>1. ERP Order</span>
                </h3>
                <span className="block truncate font-mono text-[11px] whitespace-nowrap text-[#64748B] tabular-nums">
                  {orderId}
                </span>
              </div>
              <span className="shrink-0 rounded-[6px] bg-[#F1F5F9] px-2 py-0.5 font-mono text-[11px] font-semibold whitespace-nowrap text-[#475569]">
                ERP
              </span>
            </header>

            {erp ? (
              <dl className="flex flex-col gap-2.5 text-[13px]">
                <div className="flex items-baseline justify-between gap-2">
                  <dt className="shrink-0 text-[#64748B]">Customer</dt>
                  <dd className="text-right font-semibold text-[#0F172A]">{erp.customer_name}</dd>
                </div>

                <div
                  className={`flex items-center justify-between gap-2 ${
                    isCancelledOrder
                      ? "rounded-[6px] border border-[#FECDD3] bg-[#FFF1F2] px-2.5 py-1.5"
                      : ""
                  }`}
                >
                  <dt className={isCancelledOrder ? "font-semibold text-[#9F1239]" : "text-[#64748B]"}>
                    Tier &amp; Status
                  </dt>
                  <dd className="flex items-center gap-1.5 font-medium whitespace-nowrap text-[#0F172A]">
                    <span>{erp.customer_tier} ·</span>
                    <span
                      className={
                        isCancelledOrder
                          ? "rounded bg-[#E11D48] px-1.5 py-0.5 font-mono text-[11px] font-bold text-white"
                          : "font-semibold text-[#059669]"
                      }
                    >
                      {erp.order_status}
                    </span>
                  </dd>
                </div>

                <div className="flex items-baseline justify-between gap-2">
                  <dt className="shrink-0 text-[#64748B]">Carrier Code</dt>
                  <dd className="font-mono text-[12px] font-medium whitespace-nowrap text-[#0F172A]">
                    {erp.carrier_code}
                  </dd>
                </div>

                <div className="flex items-baseline justify-between gap-2">
                  <dt className="shrink-0 text-[#64748B]">Order Value</dt>
                  <dd className="font-mono font-semibold whitespace-nowrap text-[#0F172A] tabular-nums">
                    {formatUsd(erp.order_value_usd)}
                  </dd>
                </div>

                <div className="flex items-baseline justify-between gap-2">
                  <dt className="shrink-0 text-[#64748B]">Agreed Rate</dt>
                  <dd className="font-mono font-bold whitespace-nowrap text-[#059669] tabular-nums">
                    {formatUsd(erp.contracted_rate_usd)}
                  </dd>
                </div>

                <div
                  className={`rounded-[8px] border p-3 ${
                    isSlaBreach || isStalled
                      ? "border-[#FECDD3] bg-[#FFF1F2]"
                      : isCleanOrder
                      ? "border-[#A7F3D0] bg-[#ECFDF5]/60"
                      : "border-[#E2E8F0] bg-[#F8FAFC]"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span
                      className={`text-[11px] font-semibold tracking-wide whitespace-nowrap uppercase ${
                        isSlaBreach || isStalled
                          ? "text-[#9F1239]"
                          : isCleanOrder
                          ? "text-[#065F46]"
                          : "text-[#64748B]"
                      }`}
                    >
                      Promised Delivery
                    </span>
                    {(isSlaBreach || isStalled) && (
                      <span className="shrink-0 rounded bg-[#E11D48] px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap text-white uppercase">
                        {isSlaBreach ? "Missed Deadline" : "SLA At Risk"}
                      </span>
                    )}
                    {isCleanOrder && (
                      <span className="shrink-0 rounded bg-[#059669] px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap text-white uppercase">
                        Promise Met
                      </span>
                    )}
                  </div>
                  <div
                    className={`mt-1 font-mono text-[12px] font-bold whitespace-nowrap tabular-nums ${
                      isSlaBreach || isStalled ? "text-[#E11D48]" : "text-[#0F172A]"
                    }`}
                    title={erp.promised_ts}
                  >
                    {formatShortDate(erp.promised_ts)}
                  </div>
                  <div className="mt-1 text-[11px] text-[#64748B]">
                    Raw ERP: <span className="font-mono whitespace-nowrap">{erp.raw_promised_date}</span>
                  </div>
                </div>

                <div
                  className="font-mono text-[11px] whitespace-nowrap text-[#64748B] tabular-nums"
                  title={erp.created_ts}
                >
                  Created: {formatShortDate(erp.created_ts)}
                </div>
              </dl>
            ) : (
              <div className="rounded-[8px] border border-[#FECDD3] bg-[#FFF1F2] p-3.5 text-[13px] text-[#9F1239]">
                <div className="flex items-center gap-1.5 font-semibold text-[#E11D48]">
                  <FileWarning className="h-4 w-4 shrink-0" />
                  <span>No Matching ERP Order</span>
                </div>
                <p className="mt-1.5 text-[12px] leading-relaxed">
                  Order <span className="font-mono font-bold text-[#0F172A]">{orderId}</span> is missing from ERP exports and held safely for review instead of being dropped.
                </p>
              </div>
            )}
          </article>

          {/* Panel 2: Carrier Tracking Webhooks */}
          <article
            className={`flex h-full min-w-0 flex-col gap-3 rounded-[10px] border bg-white p-3.5 ${
              isSlaBreach ? "border-[#FECDD3]" : isStalled ? "border-[#BFDBFE]" : "border-[#E2E8F0]"
            }`}
          >
            <header className="flex items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2.5">
              <div className="min-w-0">
                <h3 className="flex items-center gap-1.5 text-[13px] font-semibold whitespace-nowrap text-[#0F172A]">
                  <Truck className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" />
                  <span>2. Carrier Tracking ({tracking.length})</span>
                </h3>
                <span className="block truncate font-mono text-[11px] whitespace-nowrap text-[#64748B] tabular-nums">
                  {tracking[tracking.length - 1]?.event_id || "No scan IDs"}
                </span>
              </div>
              {out_of_order_detected ? (
                <span
                  className="shrink-0 rounded-[6px] border border-[#FDE68A] bg-[#FFFBEB] px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap text-[#92400E]"
                  title="Webhooks arrived out of sequence and were automatically sorted chronologically"
                >
                  Auto-sorted
                </span>
              ) : isSlaBreach ? (
                <span className="shrink-0 rounded-[6px] border border-[#FECDD3] bg-[#FFF1F2] px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap text-[#9F1239]">
                  Mismatch
                </span>
              ) : null}
            </header>

            {tracking.length === 0 ? (
              <div className="rounded-[8px] border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-[13px] text-[#64748B]">
                No carrier tracking updates received for this shipment yet.
              </div>
            ) : (
              <ol className="space-y-2.5">
                {tracking.map((evt, idx) => {
                  const isLast = idx === tracking.length - 1;
                  const evtMs = new Date(evt.event_ts).getTime();
                  const isLateDelivery =
                    evt.status === "Delivered" &&
                    !Number.isNaN(promisedMs) &&
                    !Number.isNaN(evtMs) &&
                    evtMs > promisedMs;
                  const isOnTimeDelivery =
                    evt.status === "Delivered" &&
                    !Number.isNaN(promisedMs) &&
                    !Number.isNaN(evtMs) &&
                    evtMs <= promisedMs;
                  const isDelayScan = evt.status === "Delayed";
                  const isStalledLastScan = isStalled && isLast && evt.status !== "Delivered";
                  const isActiveAfterCancel = isOrphanOrConflict && isCancelledOrder && isLast;

                  const isHighlighted =
                    isLateDelivery || isDelayScan || isStalledLastScan || isActiveAfterCancel;

                  const dotColor =
                    isLateDelivery || isDelayScan || isActiveAfterCancel
                      ? "bg-[#E11D48]"
                      : isStalledLastScan
                      ? "bg-[#2563EB]"
                      : evt.status === "Delivered"
                      ? "bg-[#059669]"
                      : "bg-[#64748B]";

                  const highlightCardClass = isStalledLastScan
                    ? "rounded-[8px] border border-[#BFDBFE] bg-[#EFF6FF] p-2.5"
                    : isHighlighted
                    ? "rounded-[8px] border border-[#FECDD3] bg-[#FFF1F2] p-2.5"
                    : isCleanOrder && isOnTimeDelivery
                    ? "rounded-[8px] border border-[#A7F3D0] bg-[#ECFDF5]/60 p-2.5"
                    : "";

                  return (
                    <li key={evt.event_id} className="relative pl-4 text-[13px]">
                      {!isLast && (
                        <span className="absolute top-3 left-[4.5px] h-full w-px bg-[#E2E8F0]" />
                      )}
                      <span className={`absolute top-2 left-0 h-2.5 w-2.5 rounded-full ${dotColor}`} />
                      <div className={highlightCardClass}>
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold whitespace-nowrap text-[#0F172A]">{evt.status}</span>
                            {isLateDelivery && (
                              <span className="shrink-0 rounded bg-[#E11D48] px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap text-white uppercase">
                                Late vs Promise
                              </span>
                            )}
                            {isCleanOrder && isOnTimeDelivery && (
                              <span className="shrink-0 rounded bg-[#059669] px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap text-white uppercase">
                                On Time
                              </span>
                            )}
                            {isDelayScan && (
                              <span className="shrink-0 rounded bg-[#E11D48] px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap text-white uppercase">
                                Delayed Scan
                              </span>
                            )}
                            {isStalledLastScan && (
                              <span className="shrink-0 rounded bg-[#2563EB] px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap text-white uppercase">
                                Silent 48h+
                              </span>
                            )}
                            {isActiveAfterCancel && (
                              <span className="shrink-0 rounded bg-[#E11D48] px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap text-white uppercase">
                                Active Scan on Cancelled
                              </span>
                            )}
                          </div>
                          <span className="font-mono text-[11px] whitespace-nowrap text-[#64748B] tabular-nums">
                            {evt.event_id}
                          </span>
                        </div>
                        <div
                          className={`mt-0.5 font-mono text-[12px] font-medium whitespace-nowrap tabular-nums ${
                            isHighlighted
                              ? isStalledLastScan
                                ? "font-semibold text-[#2563EB]"
                                : "font-semibold text-[#E11D48]"
                              : isCleanOrder && isOnTimeDelivery
                              ? "font-semibold text-[#059669]"
                              : "text-[#0F172A]"
                          }`}
                          title={evt.event_ts}
                        >
                          {formatShortDate(evt.event_ts)}
                        </div>
                        <div className="mt-0.5 text-[12px] text-[#64748B]">
                          {evt.location} — {evt.notes}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </article>

          {/* Panel 3: Billing & Invoice Ledger */}
          <article
            className={`flex h-full min-w-0 flex-col gap-3 rounded-[10px] border bg-white p-3.5 ${
              isOvercharge ? "border-[#FDE68A]" : "border-[#E2E8F0]"
            }`}
          >
            <header className="flex items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2.5">
              <div className="min-w-0">
                <h3 className="flex items-center gap-1.5 text-[13px] font-semibold whitespace-nowrap text-[#0F172A]">
                  <Receipt className="h-3.5 w-3.5 shrink-0 text-[#D97706]" />
                  <span>3. Billing Ledger ({invoices.length})</span>
                </h3>
                <span className="block truncate font-mono text-[11px] whitespace-nowrap text-[#64748B] tabular-nums">
                  {invoices[0]?.invoice_id || "No invoice linked"}
                </span>
              </div>
              <span className="shrink-0 rounded-[6px] bg-[#F1F5F9] px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-[#475569]">
                USD Converted
              </span>
            </header>

            {invoices.length === 0 ? (
              <div className="rounded-[8px] border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-[13px] text-[#64748B]">
                No carrier invoice linked to{" "}
                <span className="font-mono whitespace-nowrap text-[#0F172A]">{orderId}</span> yet.
              </div>
            ) : (
              <div className="space-y-2.5">
                {invoices.map((inv, idx) => {
                  const contracted = erp ? Number(erp.contracted_rate_usd) : 0;
                  const variance = erp
                    ? Number((inv.invoiced_usd - contracted).toFixed(2))
                    : inv.invoiced_usd;
                  const toleranceUsd = Number(Math.max(5.0, contracted * 0.02).toFixed(2));
                  const isDuplicate = idx > 0;
                  const isCancelled = erp?.order_status === "Cancelled";
                  const hasCarrierMismatch = Boolean(
                    erp && inv.carrier_code && erp.carrier_code && inv.carrier_code !== erp.carrier_code
                  );
                  const exceedsTol = Boolean(
                    erp && !isDuplicate && !isCancelled && variance > toleranceUsd
                  );
                  const isFlaggedBill = isDuplicate || isCancelled || exceedsTol || hasCarrierMismatch;
                  const isOrphanBill = !erp && isOrphanOrConflict;

                  let toleranceNote = "";
                  if (erp) {
                    if (isDuplicate) {
                      toleranceNote = `Duplicate bill — 100% disputed (primary invoice already recorded).`;
                    } else if (isCancelled) {
                      toleranceNote = `Cancelled ERP order — 100% billing disallowed under contract.`;
                    } else if (exceedsTol) {
                      toleranceNote = `Flagged: +${formatUsd(variance)} exceeds max($5.00, 2%) = ${formatUsd(toleranceUsd)} tolerance.`;
                    } else if (variance > 0) {
                      toleranceNote = `Accepted: +${formatUsd(variance)} variance is within FX/rounding tolerance <= ${formatUsd(toleranceUsd)} (max $5.00 or 2%).`;
                    } else if (variance === 0) {
                      toleranceNote = `Matched contracted rate ($0.00 variance · tolerance max($5.00, 2%) = ${formatUsd(toleranceUsd)}).`;
                    } else {
                      toleranceNote = `Accepted: billed ${formatUsd(Math.abs(variance))} below contracted rate (tolerance ${formatUsd(toleranceUsd)}).`;
                    }
                  }

                  const cardSurface =
                    isDuplicate || isCancelled || isOrphanBill
                      ? "border-[#FECDD3] bg-[#FFF1F2]/75"
                      : exceedsTol
                      ? "border-[#FDE68A] bg-[#FFFBEB]/80"
                      : isCleanOrder
                      ? "border-[#A7F3D0] bg-[#ECFDF5]/40"
                      : "border-[#E2E8F0] bg-[#F8FAFC]";

                  return (
                    <div key={inv.invoice_id} className={`rounded-[8px] border p-3.5 text-[13px] ${cardSurface}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[13px] font-bold whitespace-nowrap text-[#0F172A] tabular-nums">
                          {inv.invoice_id}
                        </span>
                        <span
                          className={`font-mono text-[14px] font-bold whitespace-nowrap tabular-nums ${
                            isFlaggedBill || isOrphanBill ? "text-[#E11D48]" : "text-[#0F172A]"
                          }`}
                        >
                          {formatUsd(inv.invoiced_usd)}
                        </span>
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#64748B]">
                        <span className="whitespace-nowrap">
                          Raw:{" "}
                          <span className="font-mono font-medium whitespace-nowrap text-[#0F172A] tabular-nums">
                            {formatRawMoney(inv.raw_currency, inv.raw_amount)}
                          </span>{" "}
                          <span className="font-mono whitespace-nowrap tabular-nums">(FX {inv.fx_rate_used})</span>
                        </span>
                        {isDuplicate && (
                          <span className="shrink-0 rounded bg-[#E11D48] px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap text-white uppercase">
                            DUPLICATE
                          </span>
                        )}
                        {exceedsTol && !isDuplicate && !isCancelled && isOvercharge && (
                          <span className="shrink-0 rounded bg-[#D97706] px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap text-white uppercase">
                            OVER RATE
                          </span>
                        )}
                        {hasCarrierMismatch && (
                          <span className="shrink-0 rounded bg-[#E11D48] px-1.5 py-0.5 font-mono text-[10px] font-bold whitespace-nowrap text-white uppercase">
                            CARRIER MISMATCH ({inv.carrier_code} vs {erp?.carrier_code})
                          </span>
                        )}
                      </div>

                      <div
                        className="mt-1 font-mono text-[11px] whitespace-nowrap text-[#64748B] tabular-nums"
                        title={inv.invoice_ts}
                      >
                        Billed: {formatShortDate(inv.invoice_ts)}
                      </div>

                      {erp && (
                        <div className="mt-2.5 space-y-1.5 border-t border-[#E2E8F0] pt-2">
                          <div className="flex flex-wrap items-center justify-between gap-1.5 text-[12px]">
                            <span className="whitespace-nowrap text-[#64748B]">
                              vs Agreed (
                              <span className="font-mono whitespace-nowrap tabular-nums">
                                {formatUsd(contracted)}
                              </span>
                              )
                            </span>
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[12px] font-bold whitespace-nowrap tabular-nums ${
                                isFlaggedBill
                                  ? exceedsTol && !isDuplicate && !isCancelled
                                    ? "bg-[#FEF3C7] text-[#92400E]"
                                    : "bg-[#FFE4E6] text-[#E11D48]"
                                  : "bg-[#ECFDF5] text-[#059669]"
                              }`}
                            >
                              {isDuplicate
                                ? `+${formatUsd(inv.invoiced_usd)} duplicate`
                                : isCancelled
                                ? `+${formatUsd(inv.invoiced_usd)} cancelled`
                                : variance >= 0
                                ? `+${formatUsd(variance)}`
                                : `-${formatUsd(Math.abs(variance))}`}
                            </span>
                          </div>
                          <p
                            className={`text-[12px] leading-snug font-medium ${
                              isFlaggedBill
                                ? exceedsTol && !isDuplicate && !isCancelled
                                  ? "text-[#92400E]"
                                  : "text-[#E11D48]"
                                : "text-[#059669]"
                            }`}
                          >
                            {toleranceNote}
                          </p>
                        </div>
                      )}

                      {inv.refund_claim_usd > 0 && (
                        <div className="mt-2 flex items-center gap-1.5 font-mono text-[12px] font-semibold text-[#4F46E5] tabular-nums">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                          <span>Customer refund claim: {formatUsd(inv.refund_claim_usd)}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {audit_history.length > 0 && (
              <div className="mt-auto border-t border-[#E2E8F0] pt-3">
                <div className="text-[11px] font-semibold tracking-wide text-[#64748B] uppercase">
                  Recent Decisions
                </div>
                <ul className="mt-1.5 space-y-1">
                  {audit_history.slice(0, 3).map((a) => (
                    <li key={a.id} className="text-[12px] text-[#64748B]">
                      <span className="font-semibold text-[#0F172A]">{a.action}</span> ·{" "}
                      <span className="font-mono tabular-nums">{formatShortDate(a.timestamp)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </article>
        </div>
      </div>
    </div>
  );
}
