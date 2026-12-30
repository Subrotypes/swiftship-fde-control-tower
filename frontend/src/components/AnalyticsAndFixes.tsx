import { ArrowUpRight, Sparkles } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { CarrierBreakdown, RankedFix, TypeBreakdown } from "../types";
import { formatUsd } from "../utils/format";

interface AnalyticsAndFixesProps {
  byCarrier: CarrierBreakdown[];
  byType: TypeBreakdown[];
  top3Fixes: RankedFix[];
  onFilterCarrier: (carrierCode: string) => void;
  onFilterType: (excType: string) => void;
}

const TYPE_COLORS: Record<string, string> = {
  "Billing overcharge": "#e11d48",
  "SLA breach": "#4f46e5",
  "Stalled shipment": "#d97706",
  "Orphan or conflict": "#7c3aed",
};

export function AnalyticsAndFixes({
  byCarrier,
  byType,
  top3Fixes,
  onFilterCarrier,
  onFilterType,
}: AnalyticsAndFixesProps) {
  return (
    <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Left: Carrier Stacked Impact */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Dollar Risk by Carrier</h2>
            <p className="text-xs text-slate-500">Click bar or legend to filter exceptions</p>
          </div>
        </div>
        <div className="mt-3 h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={byCarrier} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis
                dataKey="carrier_name"
                tick={{ fontSize: 11, fill: "#475569" }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tickFormatter={(v) => (v === 0 ? "$0" : `$${Number((v / 1000).toFixed(1))}k`)}
                tick={{ fontSize: 11, fill: "#64748b" }}
                axisLine={false}
                tickLine={false}
                width={46}
              />
              <Tooltip
                formatter={(value: number) => formatUsd(value)}
                contentStyle={{
                  borderRadius: "10px",
                  border: "1px solid #e2e8f0",
                  fontSize: "12px",
                  boxShadow: "0 4px 12px rgba(15, 23, 42, 0.08)",
                }}
              />
              <Bar
                dataKey="sla_usd"
                name="SLA breach"
                stackId="a"
                fill="#4f46e5"
                radius={[0, 0, 0, 0]}
                onClick={(d) => d?.carrier_code && onFilterCarrier(d.carrier_code)}
                className="cursor-pointer"
              />
              <Bar
                dataKey="overcharge_usd"
                name="Billing overcharge"
                stackId="a"
                fill="#e11d48"
                onClick={(d) => d?.carrier_code && onFilterCarrier(d.carrier_code)}
                className="cursor-pointer"
              />
              <Bar
                dataKey="stalled_usd"
                name="Stalled shipment"
                stackId="a"
                fill="#d97706"
                onClick={(d) => d?.carrier_code && onFilterCarrier(d.carrier_code)}
                className="cursor-pointer"
              />
              <Bar
                dataKey="orphan_usd"
                name="Orphan or conflict"
                stackId="a"
                fill="#7c3aed"
                radius={[4, 4, 0, 0]}
                onClick={(d) => d?.carrier_code && onFilterCarrier(d.carrier_code)}
                className="cursor-pointer"
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="mt-2 grid grid-cols-3 gap-2 border-t border-slate-100 pt-2.5 text-center">
          {byCarrier.map((c) => (
            <button
              key={c.carrier_code}
              type="button"
              onClick={() => onFilterCarrier(c.carrier_code)}
              className="rounded-lg px-2 py-1 text-left transition hover:bg-slate-50"
            >
              <div className="truncate text-[11px] font-medium text-slate-600">{c.carrier_name}</div>
              <div className="text-xs font-bold text-slate-900 tabular-nums">{formatUsd(c.total_usd)}</div>
            </button>
          ))}
        </div>
      </div>

      {/* Middle: Breakdown by Exception Type */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Dollar Risk by Exception Type</h2>
          <p className="text-xs text-slate-500">Fixed SQL/Python rules across 4 exception types</p>
        </div>
        <div className="mt-3 h-40 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={byType}
              layout="vertical"
              margin={{ top: 4, right: 16, left: 4, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
              <XAxis
                type="number"
                tickFormatter={(v) => (v === 0 ? "$0" : `$${Number((v / 1000).toFixed(1))}k`)}
                tick={{ fontSize: 11, fill: "#64748b" }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                type="category"
                dataKey="exception_type"
                width={118}
                tick={{ fontSize: 11, fill: "#334155" }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                formatter={(value: number) => formatUsd(value)}
                contentStyle={{
                  borderRadius: "10px",
                  border: "1px solid #e2e8f0",
                  fontSize: "12px",
                }}
              />
              <Bar
                dataKey="total_usd"
                name="Total at Risk"
                radius={[0, 4, 4, 0]}
                className="cursor-pointer"
                onClick={(d) => d?.exception_type && onFilterType(d.exception_type)}
              >
                {byType.map((entry) => (
                  <Cell key={entry.exception_type} fill={TYPE_COLORS[entry.exception_type] || "#475569"} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="mt-2 space-y-1.5 border-t border-slate-100 pt-2.5">
          {byType.map((item) => (
            <button
              key={item.exception_type}
              type="button"
              onClick={() => onFilterType(item.exception_type)}
              className="flex w-full items-center justify-between rounded-md px-2 py-1 text-xs transition hover:bg-slate-50"
            >
              <span className="flex items-center gap-2 font-medium text-slate-700">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: TYPE_COLORS[item.exception_type] || "#64748b" }}
                />
                {item.exception_type}
              </span>
              <span className="font-semibold text-slate-900 tabular-nums">
                {formatUsd(item.total_usd)}{" "}
                <span className="font-normal text-slate-400">({item.count})</span>
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Right: Top 3 Fixes Worth the Most Money */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
              <Sparkles className="h-4 w-4 text-indigo-600" />
              Top 3 Highest-Value Fixes
            </h2>
            <p className="text-xs text-slate-500">Ranked by exact monthly dollar recovery</p>
          </div>
        </div>
        <div className="mt-3 space-y-2.5">
          {top3Fixes.map((fix) => (
            <div
              key={fix.key}
              className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 transition hover:border-indigo-200 hover:bg-indigo-50/30"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-bold text-white">
                    #{fix.rank}
                  </span>
                  <span className="text-xs font-semibold text-slate-900 leading-snug">
                    {fix.title}
                  </span>
                </div>
                <span className="shrink-0 rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-700 border border-emerald-200 tabular-nums">
                  {formatUsd(fix.savings_usd)}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">
                {fix.action_plan}
              </p>
              <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                <span>{fix.exception_count} exceptions impacted</span>
                <span className="inline-flex items-center gap-0.5 font-medium text-indigo-600">
                  {fix.category} <ArrowUpRight className="h-3 w-3" />
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
