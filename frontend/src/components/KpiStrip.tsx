import { AlertTriangle, Clock, DollarSign, ShieldAlert } from "lucide-react";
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

  return (
    <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <button
        type="button"
        onClick={() => onFilterType("ALL")}
        className={`group rounded-2xl border bg-white p-5 text-left transition-all hover:-translate-y-0.5 hover:shadow-md ${
          activeTypeFilter === "ALL"
            ? "border-slate-200/90 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-slate-300"
            : "border-slate-200/90 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-slate-300"
        }`}
      >
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Total $ at Risk
          </span>
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-50 text-rose-600 transition group-hover:bg-rose-100">
            <DollarSign className="h-4 w-4" />
          </span>
        </div>
        <div className="mt-2.5 text-2xl font-bold tracking-tight text-slate-950 tabular-nums sm:text-[26px]">
          {formatUsd(kpis.total_at_risk_usd)}
        </div>
        <p className="mt-2 text-xs leading-relaxed text-slate-600">
          Across <span className="font-semibold text-slate-900">{kpis.total_exceptions_count}</span> verified issues on{" "}
          <span className="font-semibold text-slate-900">{kpis.total_orders_count}</span> orders
        </p>
      </button>

      <button
        type="button"
        onClick={() => onFilterType(isSlaActive ? "ALL" : "SLA breach")}
        className={`group rounded-2xl border bg-white p-5 text-left transition-all hover:-translate-y-0.5 hover:shadow-md ${
          isSlaActive
            ? "border-indigo-500 ring-2 ring-indigo-500/20 shadow-sm"
            : "border-slate-200/90 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-indigo-300"
        }`}
      >
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            SLA Breach Rate
            {isSlaActive && (
              <span className="rounded-full bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 normal-case tracking-normal">
                Filtered
              </span>
            )}
          </span>
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 transition group-hover:bg-indigo-100">
            <Clock className="h-4 w-4" />
          </span>
        </div>
        <div className="mt-2.5 flex items-baseline gap-2">
          <span className="text-2xl font-bold tracking-tight text-slate-950 tabular-nums sm:text-[26px]">
            {kpis.sla_breach_rate_pct.toFixed(1)}%
          </span>
          <span className="text-xs font-medium text-slate-500 tabular-nums">
            ({kpis.breached_orders_count} of {kpis.active_orders_count} active)
          </span>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="inline-flex items-center rounded-md bg-slate-900 px-2 py-0.5 font-semibold text-white tabular-nums">
            Enterprise: {kpis.enterprise_sla_breaches} ({formatUsd(kpis.enterprise_sla_usd)})
          </span>
          <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-700 tabular-nums">
            Standard: {kpis.standard_sla_breaches}
          </span>
        </div>
      </button>

      <button
        type="button"
        onClick={() => onFilterType(isOverchargeActive ? "ALL" : "Billing overcharge")}
        className={`group rounded-2xl border bg-white p-5 text-left transition-all hover:-translate-y-0.5 hover:shadow-md ${
          isOverchargeActive
            ? "border-rose-500 ring-2 ring-rose-500/20 shadow-sm"
            : "border-slate-200/90 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-rose-300"
        }`}
      >
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Overcharges Found
            {isOverchargeActive && (
              <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 normal-case tracking-normal">
                Filtered
              </span>
            )}
          </span>
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-50 text-amber-600 transition group-hover:bg-amber-100">
            <AlertTriangle className="h-4 w-4" />
          </span>
        </div>
        <div className="mt-2.5 text-2xl font-bold tracking-tight text-slate-950 tabular-nums sm:text-[26px]">
          {formatUsd(kpis.overcharges_found_usd)}
        </div>
        <p className="mt-2 text-xs leading-relaxed text-slate-600">
          <span className="font-semibold text-slate-900">{kpis.overcharges_count}</span> over-rate, FX, duplicate &amp; cancelled bills
        </p>
      </button>

      <button
        type="button"
        onClick={onJumpToQuarantine}
        className="group rounded-2xl border border-slate-200/90 bg-white p-5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all hover:-translate-y-0.5 hover:border-purple-300 hover:shadow-md"
      >
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Quarantined Records
          </span>
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-purple-50 text-purple-600 transition group-hover:bg-purple-100">
            <ShieldAlert className="h-4 w-4" />
          </span>
        </div>
        <div className="mt-2.5 flex items-baseline gap-2">
          <span className="text-2xl font-bold tracking-tight text-slate-950 tabular-nums sm:text-[26px]">
            {kpis.quarantined_records_count}
          </span>
          <span className="text-xs font-semibold text-purple-700 group-hover:underline">
            Review &amp; fix →
          </span>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-slate-600">
          Unreadable rows held safely so nothing crashes or drops
        </p>
      </button>
    </section>
  );
}
