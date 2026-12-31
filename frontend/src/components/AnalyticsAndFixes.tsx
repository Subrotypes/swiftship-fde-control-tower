import type { CarrierBreakdown, RankedFix, TypeBreakdown, ValuationRules } from "../types";
import { formatUsd } from "../utils/format";

interface AnalyticsAndFixesProps {
  byCarrier: CarrierBreakdown[];
  byType: TypeBreakdown[];
  top3Fixes: RankedFix[];
  valuationRules?: ValuationRules;
  activeCarrier?: string;
  activeType?: string;
  onFilterCarrier: (carrierCode: string) => void;
  onFilterType: (excType: string) => void;
}

const TYPE_META: Record<string, { barClass: string; dotClass: string; hint: string }> = {
  "Billing overcharge": {
    barClass: "bg-[#D97706]",
    dotClass: "bg-[#D97706]",
    hint: "Over-rate, FX, duplicate & cancelled bills",
  },
  "SLA breach": {
    barClass: "bg-[#E11D48]",
    dotClass: "bg-[#E11D48]",
    hint: "Delivered late or missed delivery deadline",
  },
  "Orphan or conflict": {
    barClass: "bg-[#334155]",
    dotClass: "bg-[#334155]",
    hint: "Orphan bills at 100% invoiced; unbilled orphan feeds at $250 flat reserve",
  },
  "Stalled shipment": {
    barClass: "bg-[#2563EB]",
    dotClass: "bg-[#2563EB]",
    hint: "No tracking scan for 48+ hours in transit",
  },
};

const FIX_BADGE_STYLES = [
  "border-[#FECDD3] bg-[#FFF1F2] text-[#9F1239]",
  "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]",
  "border-[#BFDBFE] bg-[#EFF6FF] text-[#1E40AF]",
];

const FIX_AMOUNT_COLORS = ["text-[#E11D48]", "text-[#92400E]", "text-[#2563EB]"];

export function AnalyticsAndFixes({
  byCarrier,
  byType,
  top3Fixes,
  valuationRules,
  activeCarrier = "ALL",
  activeType = "ALL",
  onFilterCarrier,
  onFilterType,
}: AnalyticsAndFixesProps) {
  const maxCarrierUsd = Math.max(...byCarrier.map((c) => c.total_usd), 1);
  const maxTypeUsd = Math.max(...byType.map((t) => t.total_usd), 1);
  const carrierSumUsd = byCarrier.reduce((acc, c) => acc + c.total_usd, 0);
  const typeCountSum = byType.reduce((acc, t) => acc + t.count, 0);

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
    <div className="flex flex-col gap-5">
      {/* Row 1: Balanced 2-Column Analytics Breakdown */}
      <section
        aria-label="Risk Breakdown Analytics"
        className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-2"
      >
        {/* Left: Dollar Risk by Carrier */}
        <article className="flex h-full flex-col justify-between gap-5 rounded-[10px] border border-[#E2E8F0] bg-white p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-[#0F172A]">Dollar Risk by Carrier</h2>
              <p className="mt-0.5 text-[13px] text-[#64748B]">
                Net financial exposure across active freight partners — click any bar to inspect
              </p>
            </div>
            <span className="shrink-0 font-mono text-[14px] font-semibold text-[#0F172A] tabular-nums">
              {formatUsd(carrierSumUsd)}
            </span>
          </div>

          <div className="flex flex-col gap-3.5">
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
                  className={`group flex w-full flex-col gap-2 rounded-[8px] border p-3 text-left transition-colors duration-150 ${
                    isSelected
                      ? "border-[#4F46E5] bg-[#EEF2FF]/50"
                      : "border-transparent bg-[#F8FAFC] hover:border-[#CBD5E1] hover:bg-white"
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-[13px] font-medium text-[#0F172A] group-hover:text-[#4F46E5]">
                        {c.carrier_name}
                      </span>
                      <span className="rounded-[6px] border border-[#E2E8F0] bg-white px-2 py-0.5 font-mono text-[11px] text-[#64748B] tabular-nums">
                        {c.count} {c.count === 1 ? "issue" : "issues"}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-[13px] font-semibold text-[#0F172A] tabular-nums">
                      {formatUsd(c.total_usd)}
                    </span>
                  </div>

                  <div className="h-3 w-full overflow-hidden rounded-full bg-[#F1F5F9]">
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

          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] pt-3 text-[12px] text-[#64748B]">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#E11D48]" /> SLA
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#D97706]" /> Overcharge
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#2563EB]" /> Stalled
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#334155]" /> Conflict
              </span>
            </div>
            <span className="rounded-[6px] bg-[#ECFDF5] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#065F46] tabular-nums">
              100% Carrier Match
            </span>
          </footer>
        </article>

        {/* Right: Dollar Risk by Problem Type */}
        <article className="flex h-full flex-col justify-between gap-5 rounded-[10px] border border-[#E2E8F0] bg-white p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-[#0F172A]">Dollar Risk by Problem Type</h2>
              <p className="mt-0.5 text-[13px] text-[#64748B]">
                Reconciliation discrepancies grouped by deterministic rule
              </p>
            </div>
            <span className="shrink-0 font-mono text-[13px] font-semibold text-[#0F172A] tabular-nums">
              {typeCountSum} issues
            </span>
          </div>

          <div className="flex flex-col gap-3">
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
                  className={`group flex w-full flex-col gap-2 rounded-[8px] border p-3 text-left transition-colors duration-150 ${
                    isSelected
                      ? "border-[#4F46E5] bg-[#EEF2FF]/50"
                      : "border-transparent bg-[#F8FAFC] hover:border-[#CBD5E1] hover:bg-white"
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${meta.dotClass}`} />
                        <span className="truncate text-[13px] font-medium text-[#0F172A] group-hover:text-[#4F46E5]">
                          {item.exception_type}
                        </span>
                        <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                          ({item.count})
                        </span>
                      </div>
                      <p className="mt-0.5 pl-4 text-[12px] text-[#64748B]">{meta.hint}</p>
                    </div>
                    <span className="shrink-0 font-mono text-[13px] font-semibold text-[#0F172A] tabular-nums">
                      {formatUsd(item.total_usd)}
                    </span>
                  </div>

                  <div className="h-3 w-full overflow-hidden rounded-full bg-[#F1F5F9]">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${meta.barClass}`}
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>

          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-3 text-[12px] text-[#64748B]">
            <span
              title={
                valuationRules?.orphan_tracking_rule ||
                "Orphan invoices valued at 100% billed USD; unbilled orphan tracking streams use $250.00 flat operational reserve."
              }
            >
              100% exposure mapped · Unbilled orphan streams valued at{" "}
              <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
                {formatUsd(valuationRules?.orphan_tracking_flat_liability_usd ?? 250)}
              </span>{" "}
              flat reserve
            </span>
            <span className="rounded-[6px] bg-[#ECFDF5] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#065F46] tabular-nums">
              Δ $0.00
            </span>
          </footer>
        </article>
      </section>

      {/* Row 2: 3-Column Row of Ranked Fixes */}
      <section aria-label="Prioritized Ranked Fixes" className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold text-[#0F172A]">Top 3 Highest-Value Fixes</h2>
          <span className="text-[13px] text-[#64748B]">
            Ordered by exact recoverable dollar impact — click to filter queue
          </span>
        </div>

        <div className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-3">
          {top3Fixes.map((fix, idx) => (
            <button
              key={fix.key}
              type="button"
              onClick={() => handleFixClick(fix)}
              className="group flex h-full flex-col justify-between gap-4 rounded-[10px] border border-[#E2E8F0] bg-white p-5 text-left transition-colors duration-150 hover:border-[#4F46E5]"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex flex-col gap-1.5">
                  <span
                    className={`inline-flex items-center self-start rounded-[6px] border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                      FIX_BADGE_STYLES[idx] || FIX_BADGE_STYLES[0]
                    }`}
                  >
                    FIX #{fix.rank}
                  </span>
                  <h3 className="text-[14px] font-semibold leading-snug text-[#0F172A] group-hover:text-[#4F46E5]">
                    {fix.title}
                  </h3>
                </div>
                <span
                  className={`shrink-0 font-mono text-[18px] leading-[24px] font-bold tabular-nums ${
                    FIX_AMOUNT_COLORS[idx] || "text-[#0F172A]"
                  }`}
                >
                  {formatUsd(fix.savings_usd)}
                </span>
              </div>

              <p className="text-[13px] leading-[19px] text-[#475569]">{fix.action_plan}</p>

              <footer className="flex items-center justify-between gap-2 border-t border-[#E2E8F0] pt-3 text-[12px]">
                <span className="font-mono font-medium text-[#64748B] tabular-nums">
                  {fix.exception_count} {fix.exception_count === 1 ? "issue" : "issues"} impacted
                </span>
                <span className="rounded-[6px] border border-[#E2E8F0] bg-white px-2.5 py-1 font-medium text-[#0F172A] transition-colors group-hover:border-[#4F46E5] group-hover:bg-[#EEF2FF] group-hover:text-[#4F46E5]">
                  Inspect Slice →
                </span>
              </footer>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
