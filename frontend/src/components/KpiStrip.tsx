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
        className="group relative overflow-hidden rounded-2xl border border-rose-200/70 bg-gradient-to-br from-rose-50/70 via-white to-white p-5 text-left shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-rose-300 hover:shadow-md"
      >
        <span className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-rose-500 via-pink-500 to-orange-400" />
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wider text-rose-700/80">
            Total $ at Risk
          </span>
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-sm shadow-rose-500/25 transition group-hover:scale-105">
            <DollarSign className="h-4 w-4" />
          </span>
        </div>
        <div className="mt-2.5 text-2xl font-bold tracking-tight text-slate-950 tabular-nums sm:text-[28px]">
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
        className={`group relative overflow-hidden rounded-2xl border bg-gradient-to-br from-indigo-50/80 via-white to-white p-5 text-left transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${
          isSlaActive
            ? "border-indigo-500 ring-2 ring-indigo-500/25 shadow-md"
            : "border-indigo-200/70 shadow-sm hover:border-indigo-300"
        }`}
      >
        <span className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-indigo-600 via-blue-500 to-cyan-400" />
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-indigo-700/80">
            SLA Breach Rate
            {isSlaActive && (
              <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-bold text-white normal-case tracking-normal">
                Filtered
              </span>
            )}
          </span>
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-blue-600 text-white shadow-sm shadow-indigo-500/25 transition group-hover:scale-105">
            <Clock className="h-4 w-4" />
          </span>
        </div>
        <div className="mt-2.5 flex items-baseline gap-2">
          <span className="text-2xl font-bold tracking-tight text-slate-950 tabular-nums sm:text-[28px]">
            {kpis.sla_breach_rate_pct.toFixed(1)}%
          </span>
          <span className="text-xs font-medium text-slate-500 tabular-nums">
            ({kpis.breached_orders_count} of {kpis.active_orders_count} active)
          </span>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="inline-flex items-center rounded-md bg-gradient-to-r from-slate-900 to-indigo-950 px-2 py-0.5 font-semibold text-white tabular-nums">
            Enterprise: {kpis.enterprise_sla_breaches} ({formatUsd(kpis.enterprise_sla_usd)})
          </span>
          <span className="inline-flex items-center rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 font-medium text-indigo-800 tabular-nums">
            Standard: {kpis.standard_sla_breaches}
          </span>
        </div>
      </button>

      <button
        type="button"
        onClick={() => onFilterType(isOverchargeActive ? "ALL" : "Billing overcharge")}
        className={`group relative overflow-hidden rounded-2xl border bg-gradient-to-br from-amber-50/75 via-white to-white p-5 text-left transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${
          isOverchargeActive
            ? "border-amber-500 ring-2 ring-amber-500/25 shadow-md"
            : "border-amber-200/75 shadow-sm hover:border-amber-300"
        }`}
      >
        <span className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500" />
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-amber-800/80">
            Overcharges Found
            {isOverchargeActive && (
              <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white normal-case tracking-normal">
                Filtered
              </span>
            )}
          </span>
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-sm shadow-amber-500/25 transition group-hover:scale-105">
            <AlertTriangle className="h-4 w-4" />
          </span>
        </div>
        <div className="mt-2.5 text-2xl font-bold tracking-tight text-slate-950 tabular-nums sm:text-[28px]">
          {formatUsd(kpis.overcharges_found_usd)}
        </div>
        <p className="mt-2 text-xs leading-relaxed text-slate-600">
          <span className="font-semibold text-slate-900">{kpis.overcharges_count}</span> over-rate, FX, duplicate &amp; cancelled bills
        </p>
      </button>

      <button
        type="button"
        onClick={onJumpToQuarantine}
        className="group relative overflow-hidden rounded-2xl border border-purple-200/75 bg-gradient-to-br from-purple-50/75 via-white to-white p-5 text-left shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-purple-300 hover:shadow-md"
      >
        <span className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-violet-600 via-purple-500 to-fuchsia-500" />
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wider text-purple-800/80">
            Quarantined Records
          </span>
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 to-purple-600 text-white shadow-sm shadow-purple-500/25 transition group-hover:scale-105">
            <ShieldAlert className="h-4 w-4" />
          </span>
        </div>
        <div className="mt-2.5 flex items-baseline gap-2">
          <span className="text-2xl font-bold tracking-tight text-slate-950 tabular-nums sm:text-[28px]">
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