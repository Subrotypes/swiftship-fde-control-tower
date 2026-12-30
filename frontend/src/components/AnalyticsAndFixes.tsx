import { ArrowUpRight } from "lucide-react";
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
  "SLA breach": {
    barClass: "bg-[#E11D48]",
    dotClass: "bg-[#E11D48]",
    hint: "Delivered late or missed delivery deadline",
  },
  "Billing overcharge": {
    barClass: "bg-[#D97706]",
    dotClass: "bg-[#D97706]",
    hint: "Over-rate, FX, duplicate & cancelled bills",
  },
  "Stalled shipment": {
    barClass: "bg-[#2563EB]",
    dotClass: "bg-[#2563EB]",
    hint: "No tracking scan for 48+ hours in transit",
  },
  "Orphan or conflict": {
    barClass: "bg-[#334155]",
    dotClass: "bg-[#334155]",
    hint: "Missing order match or conflicting status",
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
      onFilterType("SLA breach,Stalled shipment");
    }
  };

  return (
    <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Column 1 (4/12): Dollar Risk by Carrier */}
      <div className="flex flex-col justify-between rounded-xl border border-[#E2E8F0] bg-white p-5 lg:col-span-4">
        <div>
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-semibold text-[#0F172A]">Dollar Risk by Carrier</h2>
              <p className="mt-0.5 text-[13px] text-[#64748B]">
                Click a carrier to drill into its exceptions
              </p>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[12px] font-medium text-[#64748B]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#E11D48]" />
              SLA
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#D97706]" />
              Overcharge
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#2563EB]" />
              Stalled
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#334155]" />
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
                  className={`group w-full rounded-xl border p-3.5 text-left transition-all duration-150 ${
                    isSelected
                      ? "border-[#4F46E5] bg-[#EEF2FF]/60 ring-1 ring-[#4F46E5]/20"
                      : "border-[#E2E8F0] bg-[#F8FAFC]/60 hover:border-[#CBD5E1] hover:bg-white"
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-[13px] font-semibold text-[#0F172A] group-hover:text-[#4F46E5]">
                        {c.carrier_name}
                      </span>
                      <span className="shrink-0 rounded-md border border-[#E2E8F0] bg-white px-2 py-0.5 font-mono text-[11px] font-medium text-[#64748B] tabular-nums">
                        {c.count}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-[14px] font-bold text-[#0F172A] tabular-nums">
                      {formatUsd(c.total_usd)}
                    </span>
                  </div>

                  <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                    <div
                      className="flex h-full overflow-hidden rounded-full transition-all duration-300"
                      style={{ width: `${barScalePct}%` }}
                    >
                      {c.sla_usd > 0 && (
                        <div
                          className="h-full bg-[#E11D48]"
                          style={{ width: `${slaPct}%` }}
                          title={`SLA breach: ${formatUsd(c.sla_usd)}`}
                        />
                      )}
                      {c.overcharge_usd > 0 && (
                        <div
                          className="h-full bg-[#D97706]"
                          style={{ width: `${overPct}%` }}
                          title={`Overcharges: ${formatUsd(c.overcharge_usd)}`}
                        />
                      )}
                      {c.stalled_usd > 0 && (
                        <div
                          className="h-full bg-[#2563EB]"
                          style={{ width: `${stallPct}%` }}
                          title={`Stalled shipments: ${formatUsd(c.stalled_usd)}`}
                        />
                      )}
                      {c.orphan_usd > 0 && (
                        <div
                          className="h-full bg-[#334155]"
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

      {/* Column 2 (4/12): Dollar Risk by Problem Type */}
      <div className="flex flex-col justify-between rounded-xl border border-[#E2E8F0] bg-white p-5 lg:col-span-4">
        <div>
          <h2 className="text-[15px] font-semibold text-[#0F172A]">Dollar Risk by Problem Type</h2>
          <p className="mt-0.5 text-[13px] text-[#64748B]">
            Click a category to inspect affected orders
          </p>

          <div className="mt-4 space-y-3">
            {byType.map((item) => {
              const meta = TYPE_META[item.exception_type] || {
                barClass: "bg-[#334155]",
                dotClass: "bg-[#334155]",
                hint: "Verified reconciliation exception",
              };
              const isSelected = activeType === item.exception_type;
              const widthPct = Math.max(4, (item.total_usd / maxTypeUsd) * 100);

              return (
                <button
                  key={item.exception_type}
                  type="button"
                  onClick={() => onFilterType(item.exception_type)}
                  className={`group w-full rounded-xl border p-3.5 text-left transition-all duration-150 ${
                    isSelected
                      ? "border-[#4F46E5] bg-[#EEF2FF]/60 ring-1 ring-[#4F46E5]/20"
                      : "border-[#E2E8F0] bg-[#F8FAFC]/60 hover:border-[#CBD5E1] hover:bg-white"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${meta.dotClass}`} />
                        <span className="truncate text-[13px] font-semibold text-[#0F172A] group-hover:text-[#4F46E5]">
                          {item.exception_type}
                        </span>
                      </div>
                      <p className="mt-1 pl-4 text-[12px] text-[#64748B]">{meta.hint}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="font-mono text-[14px] font-bold text-[#0F172A] tabular-nums">
                        {formatUsd(item.total_usd)}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] font-medium text-[#64748B] tabular-nums">
                        {item.count} {item.count === 1 ? "issue" : "issues"}
                      </div>
                    </div>
                  </div>
                  <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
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

      {/* Column 3 (4/12): Top 3 Highest-Value Fixes */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 lg:col-span-4">
        <div>
          <h2 className="text-[15px] font-semibold text-[#0F172A]">Top 3 Highest-Value Fixes</h2>
          <p className="mt-0.5 text-[13px] text-[#64748B]">
            Ranked by exact verified dollar recovery
          </p>
        </div>

        <div className="mt-4 space-y-3">
          {top3Fixes.map((fix) => (
            <button
              key={fix.key}
              type="button"
              onClick={() => handleFixClick(fix)}
              className="group w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]/60 p-3.5 text-left transition-all duration-150 hover:border-[#4F46E5]/50 hover:bg-white hover:shadow-xs"
            >
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#0F172A] font-mono text-[11px] font-bold text-white tabular-nums">
                    {fix.rank}
                  </span>
                  <span className="text-[13px] font-semibold leading-snug text-[#0F172A] group-hover:text-[#4F46E5]">
                    {fix.title}
                  </span>
                </div>
                <span className="shrink-0 rounded-md border border-[#A7F3D0] bg-[#ECFDF5] px-2 py-0.5 font-mono text-[12px] font-bold text-[#059669] tabular-nums">
                  {formatUsd(fix.savings_usd)}
                </span>
              </div>
              <p className="mt-2 pl-7 text-[13px] leading-relaxed text-[#64748B]">
                {fix.action_plan}
              </p>
              <div className="mt-2.5 flex items-center justify-between pl-7 text-[12px]">
                <span className="font-mono font-medium text-[#64748B] tabular-nums">
                  {fix.exception_count} issues impacted
                </span>
                <span className="inline-flex items-center gap-1 font-semibold text-[#4F46E5] group-hover:underline">
                  Inspect {fix.category}
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
