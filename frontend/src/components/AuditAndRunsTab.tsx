import { ArrowRightLeft, History, Layers } from "lucide-react";
import type { AuditLogEntry, IngestionRun } from "../types";
import { formatShortDate, formatUsd } from "../utils/format";

interface AuditAndRunsTabProps {
  runs: IngestionRun[];
  auditLog: AuditLogEntry[];
}

export function AuditAndRunsTab({ runs, auditLog }: AuditAndRunsTabProps) {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Ingestion Runs & Schema Drift */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7">
        <div className="border-b border-slate-100 pb-3">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <Layers className="h-4 w-4 text-indigo-600" />
            Ingestion Batch Runs &amp; Schema Drift Adapter Log
          </h2>
          <p className="text-xs text-slate-500">
            Demonstrates idempotency (duplicates skipped cleanly) and automatic column rename mapping.
          </p>
        </div>

        <div className="mt-3 space-y-3">
          {runs.map((run) => (
            <div key={run.id} className="rounded-lg border border-slate-200 bg-slate-50/50 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono font-bold text-slate-900">{run.batch_label}</span>
                <span className="font-mono text-[11px] text-slate-500">{formatShortDate(run.run_at)}</span>
              </div>

              <div className="mt-2 grid grid-cols-3 gap-2 text-[11px]">
                <div className="rounded bg-white p-2 border border-slate-200/70">
                  <div className="font-semibold text-slate-700">ERP ({run.erp_total})</div>
                  <div className="text-slate-600">
                    +{run.erp_inserted} new · {run.erp_duplicates} dup ·{" "}
                    <span className="text-rose-600 font-medium">{run.erp_quarantined} qrn</span>
                  </div>
                </div>
                <div className="rounded bg-white p-2 border border-slate-200/70">
                  <div className="font-semibold text-slate-700">Tracking ({run.tracking_total})</div>
                  <div className="text-slate-600">
                    +{run.tracking_inserted} new · {run.tracking_duplicates} dup ·{" "}
                    <span className="text-rose-600 font-medium">{run.tracking_quarantined} qrn</span>
                  </div>
                </div>
                <div className="rounded bg-white p-2 border border-slate-200/70">
                  <div className="font-semibold text-slate-700">Billing ({run.billing_total})</div>
                  <div className="text-slate-600">
                    +{run.billing_inserted} new · {run.billing_duplicates} dup ·{" "}
                    <span className="text-rose-600 font-medium">{run.billing_quarantined} qrn</span>
                  </div>
                </div>
              </div>

              {run.schema_mappings.length > 0 && (
                <div className="mt-2 rounded-md border border-indigo-200 bg-indigo-50/70 p-2">
                  <div className="flex items-center gap-1 text-[11px] font-semibold text-indigo-900">
                    <ArrowRightLeft className="h-3.5 w-3.5" />
                    Schema Drift Columns Auto-Mapped ({run.schema_mappings.length}):
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {run.schema_mappings.map((m, idx) => (
                      <span
                        key={`${m.source}-${m.original_column}-${idx}`}
                        className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-indigo-800 border border-indigo-200"
                      >
                        [{m.source}] {m.original_column} → {m.mapped_to}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Immutable Audit Log */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-5">
        <div className="border-b border-slate-100 pb-3">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <History className="h-4 w-4 text-emerald-600" />
            Operations Audit Log
          </h2>
          <p className="text-xs text-slate-500">
            Every Dispute Approval, Resolution, Escalation, and Quarantine Replay is persisted.
          </p>
        </div>

        {auditLog.length === 0 ? (
          <div className="mt-4 rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
            No operator actions logged yet. Click Approve Dispute, Mark Resolved, Escalate, or Replay Quarantine to see live audit trail entries.
          </div>
        ) : (
          <ul className="mt-3 space-y-2 max-h-[520px] overflow-y-auto pr-1">
            {auditLog.map((entry) => (
              <li key={entry.id} className="rounded-lg border border-slate-200 bg-slate-50/50 p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                    {entry.action}
                  </span>
                  <span className="font-mono text-[11px] font-semibold text-slate-700">
                    {entry.order_id}
                    {entry.impact_usd > 0 ? ` · ${formatUsd(entry.impact_usd)}` : ""}
                  </span>
                </div>
                <p className="mt-1.5 text-slate-700">{entry.note}</p>
                <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
                  <span>Actor: {entry.actor}</span>
                  <span className="font-mono">{formatShortDate(entry.timestamp)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
