import type { Kpis } from "../types";
import { formatUsd } from "../utils/format";

interface KpiStripProps {
  kpis: Kpis;
  activeTypeFilter?: string;
  onJumpToQuarantine: () => void;
  onFilterType: (excType: string) => void;
}

export function KpiStrip({
  kpis,
  activeTypeFilter = "ALL",
  onJumpToQuarantine,
  onFilterType,
}: KpiStripProps) {
  const isSlaActive = activeTypeFilter === "SLA breach";
  const isOverchargeActive = activeTypeFilter === "Billing overcharge";
  const hasQuarantine = kpis.quarantined_records_count > 0;

  return (
    <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
      {/* KPI 1: Total $ at Risk */}
      <button
        type="button"
        onClick={() => onFilterType("ALL")}
        className="group relative flex flex-col justify-between rounded-xl border border-[#E2E8F0] border-l-[3px] border-l-[#E11D48] bg-white px-4 py-3.5 text-left transition-all duration-150 hover:border-[#CBD5E1] hover:border-l-[#E11D48] hover:shadow-xs"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-[12px] font-semibold tracking-wide text-[#64748B] uppercase">
            <span className="h-2 w-2 rounded-full bg-[#E11D48]" />
            Total $ at Risk
          </span>
          <span className="text-[11px] font-medium text-[#4F46E5] opacity-0 transition-opacity duration-150 group-hover:opacity-100">
            View all →
          </span>
        </div>
        <div className="mt-2 font-mono text-[28px] leading-tight font-bold tracking-tight text-[#0F172A] tabular-nums">
          {formatUsd(kpis.total_at_risk_usd)}
        </div>
        <p className="mt-2 text-[13px] text-[#64748B]">
          <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
            {kpis.total_exceptions_count}
          </span>{" "}
          issues across{" "}
          <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
            {kpis.total_orders_count}
          </span>{" "}
          ERP orders
          {Boolean(kpis.orphan_orders_count) && (
            <>
              {" "}
              +{" "}
              <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
                {kpis.orphan_orders_count}
              </span>{" "}
              orphan IDs
            </>
          )}
        </p>
      </button>

      {/* KPI 2: SLA Breach Rate */}
      <button
        type="button"
        onClick={() => onFilterType(isSlaActive ? "ALL" : "SLA breach")}
        className={`group relative flex flex-col justify-between rounded-xl border bg-white px-4 py-3.5 text-left transition-all duration-150 hover:shadow-xs ${
          isSlaActive
            ? "border-[#4F46E5] border-l-[3px] border-l-[#4F46E5] bg-[#EEF2FF]/35 ring-1 ring-[#4F46E5]/20"
            : "border-[#E2E8F0] border-l-[3px] border-l-[#E11D48] hover:border-[#CBD5E1] hover:border-l-[#E11D48]"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-[12px] font-semibold tracking-wide text-[#64748B] uppercase">
            <span className="h-2 w-2 rounded-full bg-[#E11D48]" />
            SLA Breach Rate
          </span>
          {isSlaActive ? (
            <span className="rounded-md bg-[#4F46E5] px-2 py-0.5 text-[11px] font-semibold text-white">
              Filtered
            </span>
          ) : (
            <span className="text-[11px] font-medium text-[#4F46E5] opacity-0 transition-opacity duration-150 group-hover:opacity-100">
              Inspect →
            </span>
          )}
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="font-mono text-[28px] leading-tight font-bold tracking-tight text-[#0F172A] tabular-nums">
            {kpis.sla_breach_rate_pct.toFixed(1)}%
          </span>
          <span className="font-mono text-[12px] font-medium text-[#64748B] tabular-nums">
            ({kpis.breached_orders_count}/{kpis.active_orders_count} active)
          </span>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[12px]">
          <span className="inline-flex items-center rounded-md border border-[#FECDD3] bg-[#FFF1F2] px-2 py-0.5 font-mono font-semibold text-[#E11D48] tabular-nums">
            Ent: {kpis.enterprise_sla_breaches} ({formatUsd(kpis.enterprise_sla_usd)})
          </span>
          <span className="inline-flex items-center rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 font-mono font-medium text-[#475569] tabular-nums">
            Std: {kpis.standard_sla_breaches}
          </span>
        </div>
      </button>

      {/* KPI 3: Overcharges Found */}
      <button
        type="button"
        onClick={() => onFilterType(isOverchargeActive ? "ALL" : "Billing overcharge")}
        className={`group relative flex flex-col justify-between rounded-xl border bg-white px-4 py-3.5 text-left transition-all duration-150 hover:shadow-xs ${
          isOverchargeActive
            ? "border-[#4F46E5] border-l-[3px] border-l-[#4F46E5] bg-[#EEF2FF]/35 ring-1 ring-[#4F46E5]/20"
            : "border-[#E2E8F0] border-l-[3px] border-l-[#D97706] hover:border-[#CBD5E1] hover:border-l-[#D97706]"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-[12px] font-semibold tracking-wide text-[#64748B] uppercase">
            <span className="h-2 w-2 rounded-full bg-[#D97706]" />
            Overcharges Found
          </span>
          {isOverchargeActive ? (
            <span className="rounded-md bg-[#4F46E5] px-2 py-0.5 text-[11px] font-semibold text-white">
              Filtered
            </span>
          ) : (
            <span className="text-[11px] font-medium text-[#4F46E5] opacity-0 transition-opacity duration-150 group-hover:opacity-100">
              Inspect →
            </span>
          )}
        </div>
        <div className="mt-2 font-mono text-[28px] leading-tight font-bold tracking-tight text-[#0F172A] tabular-nums">
          {formatUsd(kpis.overcharges_found_usd)}
        </div>
        <p className="mt-2 text-[13px] text-[#64748B]">
          <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
            {kpis.overcharges_count}
          </span>{" "}
          over-rate, FX, duplicate &amp; cancelled bills
        </p>
      </button>

      {/* KPI 4: Quarantined Records */}
      <button
        type="button"
        onClick={onJumpToQuarantine}
        className={`group relative flex flex-col justify-between rounded-xl border bg-white px-4 py-3.5 text-left transition-all duration-150 hover:border-[#CBD5E1] hover:shadow-xs ${
          hasQuarantine
            ? "border-[#E2E8F0] border-l-[3px] border-l-[#D97706] hover:border-l-[#D97706]"
            : "border-[#E2E8F0] border-l-[3px] border-l-[#059669] hover:border-l-[#059669]"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-[12px] font-semibold tracking-wide text-[#64748B] uppercase">
            <span
              className={`h-2 w-2 rounded-full ${hasQuarantine ? "bg-[#D97706]" : "bg-[#059669]"}`}
            />
            Quarantined Records
          </span>
          <span className="text-[12px] font-semibold text-[#4F46E5] group-hover:underline">
            Review &amp; fix →
          </span>
        </div>
        <div className="mt-2 font-mono text-[28px] leading-tight font-bold tracking-tight text-[#0F172A] tabular-nums">
          {kpis.quarantined_records_count}
        </div>
        <p className="mt-2 text-[13px] text-[#64748B]">
          {hasQuarantine
            ? "Malformed rows isolated safely for replay"
            : "All quarantined feeds cleared & replayed"}
        </p>
      </button>
    </section>
  );
}
