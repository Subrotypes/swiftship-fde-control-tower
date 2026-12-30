import { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Database,
  FileWarning,
  Flag,
  Receipt,
  RefreshCw,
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

export function SideBySideInspector({ detail, loading, onAction }: SideBySideInspectorProps) {
  const [note, setNote] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);

  if (loading) {
    return (
      <div className="flex h-full min-h-[420px] items-center justify-center rounded-xl border border-slate-200 bg-white p-8">
        <div className="flex items-center gap-2.5 text-sm text-slate-500">
          <RefreshCw className="h-4 w-4 animate-spin text-indigo-600" />
          Loading 3-system side-by-side records…
        </div>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="flex h-full min-h-[420px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
        <Database className="h-8 w-8 text-slate-400" />
        <h3 className="mt-3 text-sm font-semibold text-slate-800">
          Select any exception on the left
        </h3>
        <p className="mt-1 max-w-sm text-xs text-slate-500">
          Inspect the exact ERP order, chronological Carrier Tracking webhooks, and Billing ledger records side by side.
        </p>
      </div>
    );
  }

  const { exception: exc, erp_record: erp, tracking_records: tracking, invoice_records: invoices, out_of_order_detected, audit_history } = detail;
  const resMeta = RESOLUTION_BADGE_MAP[exc.resolution_status] ?? RESOLUTION_BADGE_MAP.open;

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
    <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
      {/* Header Banner */}
      <div className="border-b border-slate-200 bg-slate-50/70 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-bold text-slate-950">{exc.order_id}</span>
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
                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${resMeta.cls}`}
              >
                {resMeta.label}
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-700">{exc.summary}</p>
          </div>

          <div className="text-right">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Exact Dollar Impact
            </div>
            <div className="text-xl font-bold text-rose-600 tabular-nums">
              {formatUsd(exc.impact_usd)}
            </div>
            <div className="text-[11px] text-slate-500">{exc.carrier_name}</div>
          </div>
        </div>

        {/* Stretch #4: Ops Workflow Buttons saved to Audit Log */}
        <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-slate-200/80 pt-3">
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional audit note (e.g., 'Confirmed credit memo with carrier')…"
            className="min-w-[200px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => triggerAction("Approve Dispute")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            Approve Dispute
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => triggerAction("Mark Resolved")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-50"
          >
            Mark Resolved
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => triggerAction("Escalate")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-orange-300 bg-orange-50 px-3 py-1.5 text-xs font-semibold text-orange-800 transition hover:bg-orange-100 disabled:opacity-50"
          >
            <Flag className="h-3.5 w-3.5" />
            Escalate
          </button>
        </div>
      </div>

      {/* 3-Column Side-by-Side System Records */}
      <div className="grid grid-cols-1 divide-y divide-slate-200 xl:grid-cols-3 xl:divide-x xl:divide-y-0">
        {/* System 1: ERP Order Export */}
        <div className="p-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700">
              <Database className="h-3.5 w-3.5 text-indigo-600" />
              1. ERP Order Export
            </span>
            <span className="text-[10px] font-medium text-slate-400">System of Record</span>
          </div>
          {erp ? (
            <dl className="mt-3 space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Customer</dt>
                <dd className="font-semibold text-slate-900 text-right">{erp.customer_name}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Tier / Status</dt>
                <dd className="font-medium text-slate-800">
                  {erp.customer_tier} ·{" "}
                  <span className={erp.order_status === "Cancelled" ? "font-bold text-rose-600" : "text-emerald-700"}>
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
                <dt className="text-slate-500">Contracted Rate</dt>
                <dd className="font-bold text-emerald-700 tabular-nums">{formatUsd(erp.contracted_rate_usd)}</dd>
              </div>
              <div className="rounded-lg bg-slate-50 p-2">
                <div className="text-[10px] font-semibold uppercase text-slate-400">Promised Window (UTC)</div>
                <div className="mt-0.5 font-mono text-[11px] font-semibold text-slate-800">
                  {formatShortDate(erp.promised_ts)}
                </div>
                <div className="mt-0.5 text-[10px] text-slate-400">
                  Raw ERP value: <span className="font-mono">{erp.raw_promised_date}</span>
                </div>
              </div>
              <div className="text-[10px] text-slate-400">
                Created: <span className="font-mono">{formatShortDate(erp.created_ts)}</span>
              </div>
            </dl>
          ) : (
            <div className="mt-3 rounded-lg border border-purple-200 bg-purple-50 p-3 text-xs text-purple-900">
              <div className="flex items-center gap-1.5 font-semibold">
                <FileWarning className="h-4 w-4 text-purple-600" />
                No Matching ERP Order
              </div>
              <p className="mt-1 text-[11px] text-purple-800">
                Order ID <span className="font-mono font-semibold">{exc.order_id}</span> does not exist in ERP orders.
                Pipeline preserved the record instead of crashing or dropping it.
              </p>
            </div>
          )}
        </div>

        {/* System 2: Carrier Tracking Webhooks */}
        <div className="p-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700">
              <Truck className="h-3.5 w-3.5 text-amber-600" />
              2. Tracking Webhooks ({tracking.length})
            </span>
            {out_of_order_detected && (
              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                Re-sorted by TS
              </span>
            )}
          </div>
          {tracking.length === 0 ? (
            <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
              No carrier tracking scans received for this order.
            </div>
          ) : (
            <ol className="mt-3 space-y-2.5">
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
                    {!isLast && <span className="absolute left-[5px] top-3 h-full w-px bg-slate-200" />}
                    <span className={`absolute left-0 top-1.5 h-2.5 w-2.5 rounded-full ${dotColor}`} />
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">{evt.status}</span>
                      <span className="font-mono text-[10px] text-slate-500">{evt.event_id}</span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-700">{formatShortDate(evt.event_ts)}</div>
                    <div className="text-[11px] text-slate-500">
                      {evt.location} — {evt.notes}
                    </div>
                    {evt.raw_timestamp !== evt.event_ts && (
                      <div className="text-[10px] text-slate-400">
                        Raw: <span className="font-mono">{evt.raw_timestamp}</span>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        {/* System 3: Billing & Invoice Ledger */}
        <div className="p-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700">
              <Receipt className="h-3.5 w-3.5 text-rose-600" />
              3. Billing Ledger ({invoices.length})
            </span>
            <span className="text-[10px] font-medium text-slate-400">FX Normalized</span>
          </div>
          {invoices.length === 0 ? (
            <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
              No carrier invoice matched to <span className="font-mono">{exc.order_id}</span> yet.
            </div>
          ) : (
            <div className="mt-3 space-y-2.5">
              {invoices.map((inv, idx) => {
                const contracted = erp ? Number(erp.contracted_rate_usd) : 0;
                const variance = erp ? inv.invoiced_usd - contracted : inv.invoiced_usd;
                return (
                  <div
                    key={inv.invoice_id}
                    className={`rounded-lg border p-2.5 text-xs ${
                      idx > 0 || variance > 5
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
                        Raw: <span className="font-mono">{inv.raw_currency} {inv.raw_amount}</span> (FX {inv.fx_rate_used})
                      </span>
                      {idx > 0 && (
                        <span className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                          DUPLICATE
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-[10px] text-slate-500">
                      Invoiced: <span className="font-mono">{formatShortDate(inv.invoice_ts)}</span>
                    </div>
                    {erp && (
                      <div className="mt-1.5 flex items-center justify-between border-t border-slate-200/70 pt-1 text-[11px]">
                        <span className="text-slate-500">vs Contracted ({formatUsd(contracted)})</span>
                        <span
                          className={`font-semibold tabular-nums ${
                            idx > 0 || variance > 5 ? "text-rose-600" : "text-emerald-700"
                          }`}
                        >
                          {idx > 0 ? `+${formatUsd(inv.invoiced_usd)} dup` : variance >= 0 ? `+${formatUsd(variance)}` : formatUsd(variance)}
                        </span>
                      </div>
                    )}
                    {inv.refund_claim_usd > 0 && (
                      <div className="mt-1 flex items-center gap-1 text-[11px] font-medium text-indigo-700">
                        <AlertCircle className="h-3 w-3" />
                        Customer SLA refund claim logged: {formatUsd(inv.refund_claim_usd)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Mini Audit Trail for this Exception */}
          {audit_history.length > 0 && (
            <div className="mt-4 border-t border-slate-200 pt-2.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Recent Audit Trail
              </div>
              <ul className="mt-1.5 space-y-1">
                {audit_history.slice(0, 3).map((a) => (
                  <li key={a.id} className="text-[11px] text-slate-600">
                    <span className="font-semibold text-slate-800">{a.action}</span> by {a.actor} —{" "}
                    <span className="text-slate-400">{formatShortDate(a.timestamp)}</span>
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
