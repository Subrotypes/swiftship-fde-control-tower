import { useState } from "react";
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
  Truck,
} from "lucide-react";
import type { ExceptionDetailPayload } from "../types";
import {
  EXCEPTION_BADGE_MAP,
  RESOLUTION_BADGE_MAP,
  TIER_BADGE_MAP,
  formatShortDate,
  formatUsd,
} from "../utils/format";

interface SideBySideInspectorProps {
  detail: ExceptionDetailPayload | null;
  loading: boolean;
  onAction: (
    exceptionId: string,
    action: "Approve Dispute" | "Mark Resolved" | "Escalate" | "Reopen",
    note: string
  ) => Promise<void>;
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

export function SideBySideInspector({ detail, loading, onAction }: SideBySideInspectorProps) {
  const [note, setNote] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);

  if (loading) {
    return (
      <div className="flex h-full min-h-[460px] items-center justify-center rounded-2xl border border-slate-200/90 bg-white p-8 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex items-center gap-2.5 text-sm font-medium text-slate-500">
          <RefreshCw className="h-4 w-4 animate-spin text-indigo-600" />
          Loading order, tracking, and invoice records…
        </div>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="flex h-full min-h-[460px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
          <Database className="h-5 w-5" />
        </div>
        <h3 className="mt-3 text-sm font-bold text-slate-800">Select an issue from the list</h3>
        <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500">
          Compare the original ERP order, carrier tracking scans, and billing invoice side by side to take action in one click.
        </p>
      </div>
    );
  }

  const {
    exception: exc,
    erp_record: erp,
    tracking_records: tracking,
    invoice_records: invoices,
    out_of_order_detected,
    audit_history,
  } = detail;
  const resMeta = RESOLUTION_BADGE_MAP[exc.resolution_status] ?? RESOLUTION_BADGE_MAP.open;
  const recommendedHint =
    RECOMMENDED_ACTION_MAP[exc.exception_type] ||
    "Recommended: Review all three systems below and log your decision.";

  const triggerAction = async (act: "Approve Dispute" | "Mark Resolved" | "Escalate" | "Reopen") => {
    setBusyAction(act);
    try {
      await onAction(exc.exception_id, act, note);
      setNote("");
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white/95 shadow-sm backdrop-blur-xs">
      {/* Header Banner */}
      <div className="border-b border-slate-200 bg-gradient-to-r from-slate-50/90 via-indigo-50/40 to-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              {exc.customer_name && (
                <span className="text-sm font-bold text-slate-950">{exc.customer_name}</span>
              )}
              <span className="rounded-md bg-slate-200/80 px-2 py-0.5 font-mono text-xs font-bold text-slate-900">
                {exc.order_id}
              </span>
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                  EXCEPTION_BADGE_MAP[exc.exception_type] || "bg-slate-100 text-slate-700 border-slate-200"
                }`}
              >
                {exc.exception_type}
              </span>
              <span
                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                  TIER_BADGE_MAP[exc.customer_tier] || TIER_BADGE_MAP.Unknown
                }`}
              >
                {exc.tier_flag}
              </span>
              <span
                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${resMeta.cls}`}
              >
                {resMeta.label}
              </span>
            </div>

            <p className="mt-2.5 text-xs leading-relaxed text-slate-700">{exc.summary}</p>

            <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-indigo-200/70 bg-indigo-50/60 px-3 py-2 text-[11px] text-indigo-950">
              <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600" />
              <span>{recommendedHint}</span>
            </div>
          </div>

          <div className="shrink-0 rounded-xl border border-rose-200/80 bg-white px-3.5 py-2.5 text-right shadow-xs">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Dollar Exposure
            </div>
            <div className="mt-0.5 text-xl font-bold text-rose-600 tabular-nums">
              {formatUsd(exc.impact_usd)}
            </div>
            <div className="text-[11px] font-medium text-slate-600">{exc.carrier_name}</div>
          </div>
        </div>

        {/* Ops Workflow Buttons saved to Audit Log */}
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200/80 pt-3.5">
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Add optional note for your team (saved to Audit Log)…"
            className="min-w-[200px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => triggerAction("Approve Dispute")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
          >
            {busyAction === "Approve Dispute" ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5" />
            )}
            Approve Dispute
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => triggerAction("Mark Resolved")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-50"
          >
            {busyAction === "Mark Resolved" && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
            Mark Resolved
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => triggerAction("Escalate")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-orange-300 bg-orange-50 px-3 py-1.5 text-xs font-semibold text-orange-800 transition hover:bg-orange-100 disabled:opacity-50"
          >
            {busyAction === "Escalate" ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Flag className="h-3.5 w-3.5" />
            )}
            Escalate
          </button>
          {exc.resolution_status !== "open" && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => triggerAction("Reopen")}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reopen
            </button>
          )}
        </div>
      </div>

      {/* 3-Column Side-by-Side System Records */}
      <div className="grid grid-cols-1 divide-y divide-slate-200 xl:grid-cols-3 xl:divide-x xl:divide-y-0">
        {/* System 1: ERP Order Export */}
        <div className="border-t-2 border-t-indigo-500 p-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
            <span className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <Database className="h-3.5 w-3.5 text-indigo-600" />
              1. Original Order (ERP)
            </span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
              Promise
            </span>
          </div>
          {erp ? (
            <dl className="mt-3 space-y-2.5 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Customer</dt>
                <dd className="text-right font-semibold text-slate-900">{erp.customer_name}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Tier &amp; Status</dt>
                <dd className="font-medium text-slate-800">
                  {erp.customer_tier} ·{" "}
                  <span
                    className={
                      erp.order_status === "Cancelled"
                        ? "font-bold text-rose-600"
                        : "font-semibold text-emerald-700"
                    }
                  >
                    {erp.order_status}
                  </span>
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Carrier</dt>
                <dd className="font-mono text-[11px] font-medium text-slate-800">{erp.carrier_code}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Order Value</dt>
                <dd className="font-semibold text-slate-900 tabular-nums">{formatUsd(erp.order_value_usd)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Agreed Rate</dt>
                <dd className="font-bold text-emerald-700 tabular-nums">{formatUsd(erp.contracted_rate_usd)}</dd>
              </div>
              <div className="rounded-xl border border-slate-200/70 bg-slate-50 p-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Promised Delivery
                </div>
                <div
                  className="mt-0.5 text-[11px] font-semibold text-slate-900"
                  title={erp.promised_ts}
                >
                  {formatShortDate(erp.promised_ts)}
                </div>
                <div className="mt-0.5 text-[10px] text-slate-400">
                  Source value: <span className="font-mono">{erp.raw_promised_date}</span>
                </div>
              </div>
              <div className="text-[10px] text-slate-400" title={erp.created_ts}>
                Order created: {formatShortDate(erp.created_ts)}
              </div>
            </dl>
          ) : (
            <div className="mt-3 rounded-xl border border-purple-200 bg-purple-50 p-3 text-xs text-purple-900">
              <div className="flex items-center gap-1.5 font-semibold">
                <FileWarning className="h-4 w-4 text-purple-600" />
                No Matching ERP Order
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-purple-800">
                Order <span className="font-mono font-semibold">{exc.order_id}</span> is missing from ERP exports. Held for verification instead of being dropped.
              </p>
            </div>
          )}
        </div>

        {/* System 2: Carrier Tracking Webhooks */}
        <div className="border-t-2 border-t-amber-500 p-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
            <span className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <Truck className="h-3.5 w-3.5 text-amber-600" />
              2. Carrier Tracking ({tracking.length})
            </span>
            {out_of_order_detected && (
              <span
                className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800"
                title="Webhooks arrived out of sequence and were automatically sorted chronologically"
              >
                Auto-sorted
              </span>
            )}
          </div>
          {tracking.length === 0 ? (
            <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
              No carrier tracking updates received for this shipment yet.
            </div>
          ) : (
            <ol className="mt-3 space-y-3">
              {tracking.map((evt, idx) => {
                const isLast = idx === tracking.length - 1;
                const dotColor =
                  evt.status === "Delivered"
                    ? "bg-emerald-500"
                    : evt.status === "Delayed"
                    ? "bg-rose-500"
                    : "bg-indigo-500";
                return (
                  <li key={evt.event_id} className="relative pl-4 text-xs">
                    {!isLast && <span className="absolute left-[4.5px] top-3 h-full w-px bg-slate-200" />}
                    <span className={`absolute left-0 top-1.5 h-2.5 w-2.5 rounded-full ${dotColor}`} />
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">{evt.status}</span>
                      <span className="font-mono text-[10px] text-slate-400">{evt.event_id}</span>
                    </div>
                    <div className="text-[11px] font-medium text-slate-700" title={evt.event_ts}>
                      {formatShortDate(evt.event_ts)}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {evt.location} — {evt.notes}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        {/* System 3: Billing & Invoice Ledger */}
        <div className="border-t-2 border-t-rose-500 p-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
            <span className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <Receipt className="h-3.5 w-3.5 text-rose-600" />
              3. Billing Ledger ({invoices.length})
            </span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
              USD Converted
            </span>
          </div>
          {invoices.length === 0 ? (
            <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
              No carrier invoice linked to <span className="font-mono">{exc.order_id}</span> yet.
            </div>
          ) : (
            <div className="mt-3 space-y-2.5">
              {invoices.map((inv, idx) => {
                const contracted = erp ? Number(erp.contracted_rate_usd) : 0;
                const variance = erp ? Number((inv.invoiced_usd - contracted).toFixed(2)) : inv.invoiced_usd;
                const toleranceUsd = Number(Math.max(5.0, contracted * 0.02).toFixed(2));
                const isDuplicate = idx > 0;
                const isCancelled = erp?.order_status === "Cancelled";
                const exceedsTol = Boolean(erp && !isDuplicate && !isCancelled && variance > toleranceUsd);
                const isFlaggedBill = isDuplicate || isCancelled || exceedsTol;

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

                return (
                  <div
                    key={inv.invoice_id}
                    className={`rounded-xl border p-3 text-xs ${
                      isFlaggedBill
                        ? "border-rose-200 bg-rose-50/50"
                        : "border-slate-200 bg-slate-50/60"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-slate-900">{inv.invoice_id}</span>
                      <span className="font-bold text-slate-950 tabular-nums">{formatUsd(inv.invoiced_usd)}</span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-slate-600">
                      <span>
                        Original bill: <span className="font-mono">{inv.raw_currency} {inv.raw_amount}</span> (FX {inv.fx_rate_used})
                      </span>
                      {isDuplicate && (
                        <span className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                          DUPLICATE
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-[10px] text-slate-500" title={inv.invoice_ts}>
                      Billed: {formatShortDate(inv.invoice_ts)}
                    </div>
                    {erp && (
                      <div className="mt-2 space-y-1 border-t border-slate-200/70 pt-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-500">vs Agreed ({formatUsd(contracted)})</span>
                          <span
                            className={`font-bold tabular-nums ${
                              isFlaggedBill ? "text-rose-600" : "text-emerald-700"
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
                          className={`text-[10px] leading-snug font-medium ${
                            isFlaggedBill ? "text-rose-700" : "text-slate-500"
                          }`}
                        >
                          {toleranceNote}
                        </p>
                      </div>
                    )}
                    {inv.refund_claim_usd > 0 && (
                      <div className="mt-1.5 flex items-center gap-1 text-[11px] font-medium text-indigo-700">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        Customer refund claim: {formatUsd(inv.refund_claim_usd)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Mini Audit Trail */}
          {audit_history.length > 0 && (
            <div className="mt-4 border-t border-slate-200 pt-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Recent Decisions
              </div>
              <ul className="mt-1.5 space-y-1">
                {audit_history.slice(0, 3).map((a) => (
                  <li key={a.id} className="text-[11px] text-slate-600">
                    <span className="font-semibold text-slate-800">{a.action}</span> · {formatShortDate(a.timestamp)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
