import { ArrowUpRight, Sparkles } from "lucide-react";
import type { CarrierBreakdown, RankedFix, TypeBreakdown } from "../types";
import { formatUsd } from "../utils/format";

interface AnalyticsAndFixesProps {
  byCarrier: CarrierBreakdown[];
  byType: TypeBreakdown[];
  top3Fixes: RankedFix[];
  activeCarrier?: string;
  activeType?: string;
  onFilterCarrier: (carrierCode: string) => void;
  onFilterType: (excType: string) => void;
}

const TYPE_META: Record<string, { color: string; hint: string }> = {
  "Billing overcharge": {
    color: "#e11d48",
    hint: "Over-rate, FX, duplicate & cancelled bills",
  },
  "SLA breach": {
    color: "#4f46e5",
    hint: "Delivered late or missed delivery deadline",
  },
  "Orphan or conflict": {
    color: "#7c3aed",
    hint: "Missing order match or conflicting status",
  },
  "Stalled shipment": {
    color: "#d97706",
    hint: "No tracking scan for 48+ hours in transit",
  },
};

export function AnalyticsAndFixes({
  byCarrier,
  byType,
  top3Fixes,
  activeCarrier = "ALL",
  activeType = "ALL",
  onFilterCarrier,
  onFilterType,
}: AnalyticsAndFixesProps) {
  const maxCarrierUsd = Math.max(...byCarrier.map((c) => c.total_usd), 1);
  const maxTypeUsd = Math.max(...byType.map((t) => t.total_usd), 1);

  const handleFixClick = (fix: RankedFix) => {
    if (fix.key === "pre_audit_billing") {
      onFilterType("Billing overcharge");
    } else if (fix.key === "erp_webhook_sync") {
      onFilterType("Orphan or conflict");
    } else {
      onFilterCarrier("VELOCE_EXPRESS");
    }
  };

  return (
    <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Left: Carrier Breakdown (Crisp Stacked Proportional Tracks) */}
      <div className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-4">
        <div>
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Dollar Risk by Carrier</h2>
              <p className="mt-0.5 text-xs text-slate-500">Click any carrier to filter issues</p>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-indigo-600" />
              SLA
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-rose-600" />
              Overcharge
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-amber-600" />
              Stalled
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-purple-600" />
              Conflict
            </span>
          </div>

          <div className="mt-4 space-y-3">
            {byCarrier.map((c) => {
              const isSelected = activeCarrier === c.carrier_code;
              const barScalePct = Math.max(4, (c.total_usd / maxCarrierUsd) * 100);
              const total = Math.max(c.total_usd, 0.01);
              const slaPct = (c.sla_usd / total) * 100;
              const overPct = (c.overcharge_usd / total) * 100;
              const stallPct = (c.stalled_usd / total) * 100;
              const orphanPct = (c.orphan_usd / total) * 100;

              return (
                <button
                  key={c.carrier_code}
                  type="button"
                  onClick={() => onFilterCarrier(c.carrier_code)}
                  className={`w-full rounded-xl border p-3 text-left transition ${
                    isSelected
                      ? "border-indigo-500 bg-indigo-50/40 ring-2 ring-indigo-500/20"
                      : "border-slate-200/80 bg-slate-50/50 hover:border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="truncate text-xs font-bold text-slate-900">{c.carrier_name}</span>
                      <span className="shrink-0 rounded-full bg-white border border-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                        {c.count} issues
                      </span>
                    </div>
                    <span className="shrink-0 text-sm font-bold text-slate-950 tabular-nums">
                      {formatUsd(c.total_usd)}
                    </span>
                  </div>

                  {/* Outer proportional bar vs largest carrier */}
                  <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-200/70">
                    <div
                      className="flex h-full overflow-hidden rounded-full transition-all duration-300"
                      style={{ width: `${barScalePct}%` }}
                    >
                      {c.sla_usd > 0 && (
                        <div
                          className="h-full bg-indigo-600"
                          style={{ width: `${slaPct}%` }}
                          title={`SLA breach: ${formatUsd(c.sla_usd)}`}
                        />
                      )}
                      {c.overcharge_usd > 0 && (
                        <div
                          className="h-full bg-rose-600"
                          style={{ width: `${overPct}%` }}
                          title={`Overcharges: ${formatUsd(c.overcharge_usd)}`}
                        />
                      )}
                      {c.stalled_usd > 0 && (
                        <div
                          className="h-full bg-amber-500"
                          style={{ width: `${stallPct}%` }}
                          title={`Stalled shipments: ${formatUsd(c.stalled_usd)}`}
                        />
                      )}
                      {c.orphan_usd > 0 && (
                        <div
                          className="h-full bg-purple-600"
                          style={{ width: `${orphanPct}%` }}
                          title={`Orphans/conflicts: ${formatUsd(c.orphan_usd)}`}
                        />
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Middle: Breakdown by Problem Type (Clean Proportional Horizontal Bars) */}
      <div className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-4">
        <div>
          <h2 className="text-sm font-bold text-slate-900">Dollar Risk by Problem Type</h2>
          <p className="mt-0.5 text-xs text-slate-500">Click any category to filter the review list</p>

          <div className="mt-4 space-y-2.5">
            {byType.map((item) => {
              const meta = TYPE_META[item.exception_type] || {
                color: "#475569",
                hint: "Verified reconciliation exception",
              };
              const isSelected = activeType === item.exception_type;
              const widthPct = Math.max(4, (item.total_usd / maxTypeUsd) * 100);

              return (
                <button
                  key={item.exception_type}
                  type="button"
                  onClick={() => onFilterType(item.exception_type)}
                  className={`w-full rounded-xl border p-2.5 text-left transition ${
                    isSelected
                      ? "border-indigo-500 bg-indigo-50/40 ring-2 ring-indigo-500/20"
                      : "border-transparent hover:border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: meta.color }}
                        />
                        <span className="truncate text-xs font-bold text-slate-900">
                          {item.exception_type}
                        </span>
                      </div>
                      <p className="mt-0.5 pl-4 text-[11px] text-slate-500">{meta.hint}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-xs font-bold text-slate-950 tabular-nums">
                        {formatUsd(item.total_usd)}
                      </div>
                      <div className="text-[10px] font-medium text-slate-400">
                        {item.count} {item.count === 1 ? "issue" : "issues"}
                      </div>
                    </div>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{ width: `${widthPct}%`, backgroundColor: meta.color }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Right: Top 3 Highest-Value Fixes (Now Genuinely Clickable) */}
      <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-4">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <Sparkles className="h-4 w-4 text-indigo-600" />
            Top 3 Highest-Value Fixes
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">Ranked by exact monthly dollar recovery</p>
        </div>

        <div className="mt-4 space-y-2.5">
          {top3Fixes.map((fix) => (
            <button
              key={fix.key}
              type="button"
              onClick={() => handleFixClick(fix)}
              className="group w-full rounded-xl border border-slate-200/80 bg-slate-50/60 p-3 text-left transition hover:border-indigo-300 hover:bg-indigo-50/30"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-950 text-[11px] font-bold text-white">
                    {fix.rank}
                  </span>
                  <span className="text-xs font-semibold leading-snug text-slate-900 group-hover:text-indigo-950">
                    {fix.title}
                  </span>
                </div>
                <span className="shrink-0 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-700 tabular-nums">
                  {formatUsd(fix.savings_usd)}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">{fix.action_plan}</p>
              <div className="mt-2 flex items-center justify-between text-[11px]">
                <span className="text-slate-500">{fix.exception_count} issues impacted</span>
                <span className="inline-flex items-center gap-0.5 font-semibold text-indigo-600 group-hover:underline">
                  View {fix.category} <ArrowUpRight className="h-3 w-3" />
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
