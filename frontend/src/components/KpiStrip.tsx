import { Clock, Lock, ShieldCheck } from "lucide-react";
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
  const underDisputeUsd = kpis.under_dispute_usd ?? 0;
  const resolvedUsd = kpis.resolved_usd ?? 0;
  const escalatedUsd = kpis.escalated_usd ?? 0;
  const hasWorkflowProgress =
    (kpis.actioned_exceptions_count ?? 0) > 0 ||
    underDisputeUsd > 0 ||
    resolvedUsd > 0 ||
    escalatedUsd > 0;

  return (
    <section
      aria-label="Executive KPI Summary"
      className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-4"
    >
      {/* KPI 1: Total $ at Risk */}
      <button
        type="button"
        onClick={() => onFilterType("ALL")}
        className="group flex h-full flex-col justify-between gap-2 rounded-[10px] border border-[#E2E8F0] bg-white p-4 text-left transition-colors duration-150 hover:border-[#CBD5E1] hover:bg-[#F8FAFC]/40 xl:p-5"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-medium text-[#475569]">Total $ at Risk</span>
          <span className="inline-flex items-center rounded-[6px] border border-[#FECDD3] bg-[#FFF1F2] px-2 py-0.5 text-[11px] font-semibold text-[#9F1239]">
            Critical
          </span>
        </div>
        <div className="font-mono text-[28px] leading-[34px] font-bold tracking-tight text-[#E11D48] tabular-nums">
          {formatUsd(kpis.total_at_risk_usd)}
        </div>
        <p className="text-[13px] leading-[18px] text-[#64748B]">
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
              {" + "}
              <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
                {kpis.orphan_orders_count}
              </span>{" "}
              orphans
            </>
          )}
        </p>
        {hasWorkflowProgress && (
          <div className="border-t border-[#F1F5F9] pt-1.5 font-mono text-[11px] font-medium whitespace-nowrap text-[#475569] tabular-nums">
            <span className="font-semibold text-[#059669]">{formatUsd(underDisputeUsd)}</span> under dispute ·{" "}
            <span className="font-semibold text-[#0F172A]">{formatUsd(resolvedUsd)}</span> resolved
            {escalatedUsd > 0 ? (
              <>
                {" "}· <span className="font-semibold text-[#E11D48]">{formatUsd(escalatedUsd)}</span> escalated
              </>
            ) : null}
          </div>
        )}
      </button>

      {/* KPI 2: SLA Breach Rate */}
      <button
        type="button"
        onClick={() => onFilterType(isSlaActive ? "ALL" : "SLA breach")}
        className={`group flex h-full flex-col justify-between gap-2 rounded-[10px] border bg-white p-4 text-left transition-colors duration-150 xl:p-5 ${
          isSlaActive
            ? "border-[#4F46E5] ring-1 ring-[#4F46E5]/30"
            : "border-[#E2E8F0] hover:border-[#CBD5E1] hover:bg-[#F8FAFC]/40"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-[12px] font-medium text-[#475569]">
            SLA Breach Rate
            {isSlaActive && (
              <span className="rounded bg-[#4F46E5] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                Filtered
              </span>
            )}
          </span>
          <Clock className="h-[18px] w-[18px] shrink-0 text-[#E11D48]" />
        </div>
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="font-mono text-[26px] leading-[32px] font-bold tracking-tight whitespace-nowrap text-[#0F172A] tabular-nums xl:text-[28px] xl:leading-[34px]">
            {kpis.sla_breach_rate_pct.toFixed(1)}%
          </span>
          <span className="font-mono text-[11px] whitespace-nowrap text-[#64748B] tabular-nums xl:text-[12px]">
            ({kpis.breached_orders_count}/{kpis.active_orders_count} active)
          </span>
        </div>
        <div className="flex flex-col gap-1 border-t border-[#F1F5F9] pt-2 text-[11px] xl:text-[12px]">
          <div className="flex items-center justify-between gap-1.5">
            <span className="shrink-0 font-medium text-[#475569]">Enterprise</span>
            <span className="font-mono font-semibold whitespace-nowrap text-[#E11D48] tabular-nums">
              {kpis.enterprise_sla_breaches} ({formatUsd(kpis.enterprise_sla_usd)})
            </span>
          </div>
          <div className="flex items-center justify-between gap-1.5">
            <span className="shrink-0 font-medium text-[#475569]">Standard</span>
            <span className="font-mono font-medium whitespace-nowrap text-[#0F172A] tabular-nums">
              {kpis.standard_sla_breaches} ({formatUsd(kpis.standard_sla_usd)})
            </span>
          </div>
        </div>
      </button>

      {/* KPI 3: Overcharges Found */}
      <button
        type="button"
        onClick={() => onFilterType(isOverchargeActive ? "ALL" : "Billing overcharge")}
        className={`group flex h-full flex-col justify-between gap-2 rounded-[10px] border bg-white p-4 text-left transition-colors duration-150 xl:p-5 ${
          isOverchargeActive
            ? "border-[#4F46E5] ring-1 ring-[#4F46E5]/30"
            : "border-[#E2E8F0] hover:border-[#CBD5E1] hover:bg-[#F8FAFC]/40"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-[12px] font-medium text-[#475569]">
            Overcharges Found
            {isOverchargeActive && (
              <span className="rounded bg-[#4F46E5] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                Filtered
              </span>
            )}
          </span>
          <span className="inline-flex items-center rounded-[6px] border border-[#FDE68A] bg-[#FFFBEB] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#92400E] tabular-nums">
            {kpis.overcharges_count} {kpis.overcharges_count === 1 ? "bill" : "bills"}
          </span>
        </div>
        <div className="font-mono text-[28px] leading-[34px] font-bold tracking-tight text-[#0F172A] tabular-nums">
          {formatUsd(kpis.overcharges_found_usd)}
        </div>
        <p className="text-[13px] leading-[18px] text-[#64748B]">
          Over-rate, FX, duplicate &amp; cancelled bills
        </p>
      </button>

      {/* KPI 4: Quarantined Records */}
      <button
        type="button"
        onClick={onJumpToQuarantine}
        className="group flex h-full flex-col justify-between gap-2 rounded-[10px] border border-[#E2E8F0] bg-white p-4 text-left transition-colors duration-150 hover:border-[#CBD5E1] hover:bg-[#F8FAFC]/40 xl:p-5"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-medium text-[#475569]">Quarantined Records</span>
          {hasQuarantine ? (
            <Lock className="h-[18px] w-[18px] shrink-0 text-[#D97706]" />
          ) : (
            <ShieldCheck className="h-[18px] w-[18px] shrink-0 text-[#059669]" />
          )}
        </div>
        <div className="flex items-baseline justify-between gap-1.5">
          <span className="font-mono text-[24px] leading-[30px] font-bold tracking-tight whitespace-nowrap text-[#0F172A] tabular-nums xl:text-[28px] xl:leading-[34px]">
            {kpis.quarantined_records_count}
          </span>
          <span className="shrink-0 text-[11px] font-semibold whitespace-nowrap text-[#4F46E5] group-hover:underline xl:text-[12px]">
            Review &amp; fix →
          </span>
        </div>
        <p className="text-[13px] leading-[18px] text-[#64748B]">
          {hasQuarantine
            ? "Auto-payout paused pending review"
            : "All malformed feeds cleanly replayed"}
        </p>
      </button>
    </section>
  );
}
