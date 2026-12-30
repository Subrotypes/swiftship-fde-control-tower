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

const TYPE_META: Record<string, { barClass: string; dotClass: string; hint: string }> = {
  "Billing overcharge": {
    barClass: "bg-gradient-to-r from-rose-500 to-pink-500",
    dotClass: "bg-rose-500",
    hint: "Over-rate, FX, duplicate & cancelled bills",
  },
  "SLA breach": {
    barClass: "bg-gradient-to-r from-indigo-600 to-blue-500",
    dotClass: "bg-indigo-600",
    hint: "Delivered late or missed delivery deadline",
  },
  "Orphan or conflict": {
    barClass: "bg-gradient-to-r from-violet-600 to-purple-500",
    dotClass: "bg-violet-600",
    hint: "Missing order match or conflicting status",
  },
  "Stalled shipment": {
    barClass: "bg-gradient-to-r from-amber-500 to-orange-500",
    dotClass: "bg-amber-500",
    hint: "No tracking scan for 48+ hours in transit",
  },
};

const RANK_BADGE_CLASSES = [
  "bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-xs shadow-indigo-500/30",
  "bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-xs shadow-rose-500/30",
  "bg-gradient-to-br from-teal-500 to-emerald-600 text-white shadow-xs shadow-emerald-500/30",
];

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
      onFilterType("SLA breach,Stalled shipment");
    }
  };

  return (
    <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Left: Carrier Breakdown */}
      <div className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-sm backdrop-blur-xs lg:col-span-4">
        <div>
          <h2 className="text-sm font-bold text-slate-900">Dollar Risk by Carrier</h2>
          <p className="mt-0.5 text-xs text-slate-500">Click any carrier to filter issues</p>

          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-indigo-500" />
              SLA
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
              Overcharge
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
              Stalled
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-violet-500" />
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
                  className={`w-full rounded-xl border p-3 text-left transition-all ${
                    isSelected
                      ? "border-indigo-500 bg-indigo-50/70 ring-2 ring-indigo-500/20"
                      : "border-slate-200/80 bg-slate-50/70 hover:border-indigo-200 hover:bg-indigo-50/30"
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-xs font-bold text-slate-900">{c.carrier_name}</span>
                      <span className="shrink-0 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                        {c.count} issues
                      </span>
                    </div>
                    <span className="shrink-0 text-sm font-bold text-slate-950 tabular-nums">
                      {formatUsd(c.total_usd)}
                    </span>
                  </div>

                  <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-200/70">
                    <div
                      className="flex h-full overflow-hidden rounded-full transition-all duration-300"
                      style={{ width: `${barScalePct}%` }}
                    >
                      {c.sla_usd > 0 && (
                        <div
                          className="h-full bg-gradient-to-r from-indigo-600 to-blue-500"
                          style={{ width: `${slaPct}%` }}
                          title={`SLA breach: ${formatUsd(c.sla_usd)}`}
                        />
                      )}
                      {c.overcharge_usd > 0 && (
                        <div
                          className="h-full bg-gradient-to-r from-rose-500 to-pink-500"
                          style={{ width: `${overPct}%` }}
                          title={`Overcharges: ${formatUsd(c.overcharge_usd)}`}
                        />
                      )}
                      {c.stalled_usd > 0 && (
                        <div
                          className="h-full bg-gradient-to-r from-amber-400 to-orange-500"
                          style={{ width: `${stallPct}%` }}
                          title={`Stalled shipments: ${formatUsd(c.stalled_usd)}`}
                        />
                      )}
                      {c.orphan_usd > 0 && (
                        <div
                          className="h-full bg-gradient-to-r from-violet-500 to-purple-600"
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

      {/* Middle: Breakdown by Problem Type */}
      <div className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-sm backdrop-blur-xs lg:col-span-4">
        <div>
          <h2 className="text-sm font-bold text-slate-900">Dollar Risk by Problem Type</h2>
          <p className="mt-0.5 text-xs text-slate-500">Click any category to filter the review list</p>

          <div className="mt-4 space-y-2.5">
            {byType.map((item) => {
              const meta = TYPE_META[item.exception_type] || {
                barClass: "bg-slate-600",
                dotClass: "bg-slate-600",
                hint: "Verified reconciliation exception",
              };
              const isSelected = activeType === item.exception_type;
              const widthPct = Math.max(4, (item.total_usd / maxTypeUsd) * 100);

              return (
                <button
                  key={item.exception_type}
                  type="button"
                  onClick={() => onFilterType(item.exception_type)}
                  className={`w-full rounded-xl border p-2.5 text-left transition-all ${
                    isSelected
                      ? "border-indigo-500 bg-indigo-50/60 ring-2 ring-indigo-500/20"
                      : "border-slate-100 bg-slate-50/50 hover:border-slate-200 hover:bg-white"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${meta.dotClass}`} />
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
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200/70">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${meta.barClass}`}
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Right: Top 3 Highest-Value Fixes */}
      <div className="rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-sm backdrop-blur-xs lg:col-span-4">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <Sparkles className="h-4 w-4 text-indigo-600" />
            Top 3 Highest-Value Fixes
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">Ranked by exact monthly dollar recovery</p>
        </div>

        <div className="mt-4 space-y-2.5">
          {top3Fixes.map((fix, idx) => (
            <button
              key={fix.key}
              type="button"
              onClick={() => handleFixClick(fix)}
              className="group w-full rounded-xl border border-slate-200/80 bg-gradient-to-br from-white via-white to-emerald-50/40 p-3 text-left transition-all hover:border-indigo-300 hover:shadow-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <span
                    className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                      RANK_BADGE_CLASSES[idx] || RANK_BADGE_CLASSES[0]
                    }`}
                  >
                    {fix.rank}
                  </span>
                  <span className="text-xs font-semibold leading-snug text-slate-900 group-hover:text-indigo-950">
                    {fix.title}
                  </span>
                </div>
                <span className="shrink-0 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-600 px-2.5 py-0.5 text-xs font-bold text-white shadow-xs shadow-emerald-500/20 tabular-nums">
                  {formatUsd(fix.savings_usd)}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">{fix.action_plan}</p>
              <div className="mt-2 flex items-center justify-between text-[11px]">
                <span className="font-medium text-slate-500">{fix.exception_count} issues impacted</span>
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