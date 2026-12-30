import { ArrowRightLeft, History, Layers } from "lucide-react";
import type { AuditLogEntry, IngestionRun } from "../types";
import { formatShortDate, formatUsd } from "../utils/format";

interface AuditAndRunsTabProps {
  runs: IngestionRun[];
  auditLog: AuditLogEntry[];
}

export function AuditAndRunsTab({ runs, auditLog }: AuditAndRunsTabProps) {
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Left: Ingestion Runs & Schema Drift */}
      <section className="rounded-[10px] border border-[#E2E8F0] bg-white p-6 lg:col-span-7">
        <div className="border-b border-[#E2E8F0] pb-4">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold text-[#0F172A]">
            <Layers className="h-4 w-4 text-[#4F46E5]" />
            <span>Data Load History &amp; Column Auto-Mapping</span>
          </h2>
          <p className="mt-0.5 text-[13px] text-[#64748B]">
            Every ingested feed safely skips duplicate rows, isolates malformed lines, and adapts automatically to renamed spreadsheet columns.
          </p>
        </div>

        <div className="mt-4 space-y-3">
          {runs.map((run) => (
            <div key={run.id} className="rounded-[8px] border border-[#E2E8F0] bg-[#F8FAFC] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[13px] font-bold text-[#0F172A]">{run.batch_label}</span>
                <span className="font-mono text-[12px] font-medium text-[#64748B] tabular-nums">
                  {formatShortDate(run.run_at)}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-2.5 text-[12px] sm:grid-cols-3">
                <div className="rounded-[6px] border border-[#E2E8F0] bg-white p-3">
                  <div className="font-semibold text-[#0F172A]">
                    ERP Orders (<span className="font-mono tabular-nums">{run.erp_total}</span>)
                  </div>
                  <div className="mt-1 font-mono text-[12px] text-[#64748B] tabular-nums">
                    <span className="font-semibold text-[#059669]">+{run.erp_inserted} added</span> ·{" "}
                    {run.erp_duplicates} dup ·{" "}
                    <span className="font-semibold text-[#D97706]">{run.erp_quarantined} held</span>
                  </div>
                </div>
                <div className="rounded-[6px] border border-[#E2E8F0] bg-white p-3">
                  <div className="font-semibold text-[#0F172A]">
                    Tracking (<span className="font-mono tabular-nums">{run.tracking_total}</span>)
                  </div>
                  <div className="mt-1 font-mono text-[12px] text-[#64748B] tabular-nums">
                    <span className="font-semibold text-[#059669]">+{run.tracking_inserted} added</span> ·{" "}
                    {run.tracking_duplicates} dup ·{" "}
                    <span className="font-semibold text-[#D97706]">{run.tracking_quarantined} held</span>
                  </div>
                </div>
                <div className="rounded-[6px] border border-[#E2E8F0] bg-white p-3">
                  <div className="font-semibold text-[#0F172A]">
                    Billing (<span className="font-mono tabular-nums">{run.billing_total}</span>)
                  </div>
                  <div className="mt-1 font-mono text-[12px] text-[#64748B] tabular-nums">
                    <span className="font-semibold text-[#059669]">+{run.billing_inserted} added</span> ·{" "}
                    {run.billing_duplicates} dup ·{" "}
                    <span className="font-semibold text-[#D97706]">{run.billing_quarantined} held</span>
                  </div>
                </div>
              </div>

              {run.schema_mappings.length > 0 && (
                <div className="mt-3 rounded-[6px] border border-[#C7D2FE] bg-[#EEF2FF]/70 p-3">
                  <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#312E81]">
                    <ArrowRightLeft className="h-3.5 w-3.5 text-[#4F46E5]" />
                    <span>
                      Renamed Spreadsheet Columns Auto-Mapped (
                      <span className="font-mono tabular-nums">{run.schema_mappings.length}</span>):
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {run.schema_mappings.map((m, idx) => (
                      <span
                        key={`${m.source}-${m.original_column}-${idx}`}
                        className="rounded-[6px] border border-[#C7D2FE] bg-white px-2 py-0.5 font-mono text-[11px] font-medium text-[#4F46E5]"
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

      {/* Right: Immutable Audit Log */}
      <section className="rounded-[10px] border border-[#E2E8F0] bg-white p-6 lg:col-span-5">
        <div className="border-b border-[#E2E8F0] pb-4">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold text-[#0F172A]">
            <History className="h-4 w-4 text-[#059669]" />
            <span>Operations Audit Log</span>
          </h2>
          <p className="mt-0.5 text-[13px] text-[#64748B]">
            Permanent trail of every dispute approval, resolution, escalation, and replayed quarantine fix.
          </p>
        </div>

        {auditLog.length === 0 ? (
          <div className="mt-4 rounded-[8px] border border-dashed border-[#CBD5E1] p-6 text-center text-[13px] leading-relaxed text-[#64748B]">
            No operator decisions recorded yet. Use Approve Dispute, Mark Resolved, Escalate, or Fix &amp; Replay to log activity here.
          </div>
        ) : (
          <ul className="mt-4 max-h-[580px] space-y-2.5 overflow-y-auto pr-1">
            {auditLog.map((entry) => (
              <li
                key={entry.id}
                className="rounded-[8px] border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-[13px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-[6px] bg-[#0B1120] px-2 py-0.5 font-mono text-[11px] font-semibold text-white">
                    {entry.action}
                  </span>
                  <span className="font-mono text-[12px] font-semibold text-[#0F172A] tabular-nums">
                    {entry.order_id}
                    {entry.impact_usd > 0 ? ` · ${formatUsd(entry.impact_usd)}` : ""}
                  </span>
                </div>
                <p className="mt-2 text-[13px] text-[#334155]">{entry.note}</p>
                <div className="mt-2 flex items-center justify-between text-[12px] text-[#64748B]">
                  <span>By {entry.actor}</span>
                  <span className="font-mono tabular-nums">{formatShortDate(entry.timestamp)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
