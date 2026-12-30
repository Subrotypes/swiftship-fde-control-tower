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
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-7">
        <div className="border-b border-slate-100 pb-3.5">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <Layers className="h-4 w-4 text-indigo-600" />
            Data Load History &amp; Column Auto-Mapping
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Every uploaded feed safely skips duplicate rows, isolates malformed lines, and adapts automatically to renamed spreadsheet columns.
          </p>
        </div>

        <div className="mt-3.5 space-y-3">
          {runs.map((run) => (
            <div key={run.id} className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono font-bold text-slate-900">{run.batch_label}</span>
                <span className="text-[11px] font-medium text-slate-500">{formatShortDate(run.run_at)}</span>
              </div>

              <div className="mt-2.5 grid grid-cols-1 gap-2 text-[11px] sm:grid-cols-3">
                <div className="rounded-lg border border-slate-200/70 bg-white p-2.5">
                  <div className="font-bold text-slate-800">ERP Orders ({run.erp_total})</div>
                  <div className="mt-0.5 text-slate-600">
                    <span className="font-semibold text-emerald-700">+{run.erp_inserted} added</span> ·{" "}
                    {run.erp_duplicates} duplicate skipped ·{" "}
                    <span className="font-semibold text-rose-600">{run.erp_quarantined} held</span>
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200/70 bg-white p-2.5">
                  <div className="font-bold text-slate-800">Tracking ({run.tracking_total})</div>
                  <div className="mt-0.5 text-slate-600">
                    <span className="font-semibold text-emerald-700">+{run.tracking_inserted} added</span> ·{" "}
                    {run.tracking_duplicates} duplicate skipped ·{" "}
                    <span className="font-semibold text-rose-600">{run.tracking_quarantined} held</span>
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200/70 bg-white p-2.5">
                  <div className="font-bold text-slate-800">Billing ({run.billing_total})</div>
                  <div className="mt-0.5 text-slate-600">
                    <span className="font-semibold text-emerald-700">+{run.billing_inserted} added</span> ·{" "}
                    {run.billing_duplicates} duplicate skipped ·{" "}
                    <span className="font-semibold text-rose-600">{run.billing_quarantined} held</span>
                  </div>
                </div>
              </div>

              {run.schema_mappings.length > 0 && (
                <div className="mt-2.5 rounded-lg border border-indigo-200 bg-indigo-50/70 p-2.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-indigo-950">
                    <ArrowRightLeft className="h-3.5 w-3.5 text-indigo-600" />
                    Renamed Spreadsheet Columns Auto-Mapped ({run.schema_mappings.length}):
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {run.schema_mappings.map((m, idx) => (
                      <span
                        key={`${m.source}-${m.original_column}-${idx}`}
                        className="rounded-md border border-indigo-200 bg-white px-2 py-0.5 font-mono text-[10px] text-indigo-900"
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
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-5">
        <div className="border-b border-slate-100 pb-3.5">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <History className="h-4 w-4 text-emerald-600" />
            Operations Audit Log
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Permanent record of every dispute approval, resolution, escalation, and replayed quarantine fix.
          </p>
        </div>

        {auditLog.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs leading-relaxed text-slate-500">
            No operator decisions recorded yet. Click Approve Dispute, Mark Resolved, Escalate, or Fix &amp; Replay to log activity here.
          </div>
        ) : (
          <ul className="mt-3.5 max-h-[540px] space-y-2.5 overflow-y-auto pr-1">
            {auditLog.map((entry) => (
              <li
                key={entry.id}
                className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-md bg-slate-950 px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                    {entry.action}
                  </span>
                  <span className="font-mono text-[11px] font-semibold text-slate-800">
                    {entry.order_id}
                    {entry.impact_usd > 0 ? ` · ${formatUsd(entry.impact_usd)}` : ""}
                  </span>
                </div>
                <p className="mt-1.5 text-slate-700">{entry.note}</p>
                <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-400">
                  <span>By {entry.actor}</span>
                  <span>{formatShortDate(entry.timestamp)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
