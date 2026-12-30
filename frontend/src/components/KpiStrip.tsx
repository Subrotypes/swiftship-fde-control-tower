import { AlertTriangle, Clock, DollarSign, ShieldAlert } from "lucide-react";
import type { Kpis } from "../types";
import { formatUsd } from "../utils/format";

interface KpiStripProps {
  kpis: Kpis;
  onJumpToQuarantine: () => void;
  onFilterType: (excType: string) => void;
}

export function KpiStrip({ kpis, onJumpToQuarantine, onFilterType }: KpiStripProps) {
  return (
    <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <button
        type="button"
        onClick={() => onFilterType("ALL")}
        className="group text-left rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-slate-300 hover:shadow-sm"
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Total $ at Risk
          </span>
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-50 text-rose-600">
            <DollarSign className="h-4 w-4" />
          </span>
        </div>
        <div className="mt-2 text-2xl font-bold tracking-tight text-slate-950 tabular-nums">
          {formatUsd(kpis.total_at_risk_usd)}
        </div>
        <p className="mt-1.5 text-xs text-slate-600">
          Across <span className="font-semibold text-slate-800">{kpis.total_exceptions_count}</span> verified exceptions on{" "}
          <span className="font-semibold text-slate-800">{kpis.total_orders_count}</span> ERP orders
        </p>
      </button>

      <button
        type="button"
        onClick={() => onFilterType("SLA breach")}
        className="group text-left rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-indigo-300 hover:shadow-sm"
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            SLA Breach Rate
          </span>
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
            <Clock className="h-4 w-4" />
          </span>
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="text-2xl font-bold tracking-tight text-slate-950 tabular-nums">
            {kpis.sla_breach_rate_pct.toFixed(1)}%
          </span>
          <span className="text-xs font-medium text-slate-500 tabular-nums">
            ({kpis.breached_orders_count}/{kpis.active_orders_count} active)
          </span>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="inline-flex items-center rounded-md bg-slate-900 px-1.5 py-0.5 font-medium text-white tabular-nums">
            Enterprise: {kpis.enterprise_sla_breaches} ({formatUsd(kpis.enterprise_sla_usd)})
          </span>
          <span className="inline-flex items-center rounded-md bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700 tabular-nums">
            Standard: {kpis.standard_sla_breaches}
          </span>
        </div>
      </button>

      <button
        type="button"
        onClick={() => onFilterType("Billing overcharge")}
        className="group text-left rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-rose-300 hover:shadow-sm"
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Overcharges Found
          </span>
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
            <AlertTriangle className="h-4 w-4" />
          </span>
        </div>
        <div className="mt-2 text-2xl font-bold tracking-tight text-slate-950 tabular-nums">
          {formatUsd(kpis.overcharges_found_usd)}
        </div>
        <p className="mt-1.5 text-xs text-slate-600">
          <span className="font-semibold text-slate-800">{kpis.overcharges_count}</span> over-rate, FX-padded, duplicate &amp; cancelled bills
        </p>
      </button>

      <button
        type="button"
        onClick={onJumpToQuarantine}
        className="group text-left rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-purple-300 hover:shadow-sm"
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Quarantined Records
          </span>
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-purple-50 text-purple-600">
            <ShieldAlert className="h-4 w-4" />
          </span>
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="text-2xl font-bold tracking-tight text-slate-950 tabular-nums">
            {kpis.quarantined_records_count}
          </span>
          <span className="text-xs font-medium text-purple-700">awaiting review →</span>
        </div>
        <p className="mt-1.5 text-xs text-slate-600">
          Isolated safely with exact error reasons — click to edit &amp; replay
        </p>
      </button>
    </section>
  );
}
