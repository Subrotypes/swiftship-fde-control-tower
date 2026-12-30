import { CheckCircle2, ClipboardList, Compass, Printer, TrendingUp } from "lucide-react";
import type { DashboardPayload } from "../types";
import { formatUsd } from "../utils/format";

interface HandoverPreviewTabProps {
  summary: DashboardPayload["summary"];
}

export function HandoverPreviewTab({ summary }: HandoverPreviewTabProps) {
  const { kpis, top_3_fixes, by_exception_type, by_carrier } = summary;
  const recoverableTotal = top_3_fixes.reduce((acc, f) => acc + f.savings_usd, 0);

  return (
    <div className="print-sheet space-y-6 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <span className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-0.5 text-[11px] font-semibold text-indigo-700">
            Executive Handover Brief · CUSTOMER_HANDOVER.md
          </span>
          <h2 className="mt-2.5 text-lg font-bold tracking-tight text-slate-950">
            SwiftShip Logistics — 30-Day Revenue &amp; SLA Recovery Plan
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Prepared for VP of Operations · Plain-English action plan backed by verified reconciliation figures
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => window.print()}
            className="no-print inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" />
            Print / Save PDF
          </button>
          <div className="rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2.5 text-right text-white shadow-md shadow-emerald-500/20">
            <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-50">
              Verified Monthly Opportunity
            </div>
            <div className="text-xl font-bold tabular-nums">
              {formatUsd(recoverableTotal)}
            </div>
          </div>
        </div>
      </div>

      {/* 1. Diagnosis */}
      <section className="space-y-3">
        <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <TrendingUp className="h-4 w-4 text-rose-600" />
          1. Diagnosis: Where the Money Is Actually Going
        </h3>
        <p className="text-xs leading-relaxed text-slate-700">
          SwiftShip estimated roughly $18,000/month in losses from disconnected spreadsheets. Reconciling{" "}
          <strong>{kpis.total_orders_count}</strong> customer orders uncovered an exact{" "}
          <strong>{formatUsd(kpis.total_at_risk_usd)}</strong> at risk across{" "}
          <strong>{kpis.total_exceptions_count}</strong> verified exceptions—all 100% reconciled across problem categories and carriers:
        </p>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              By Problem Category ({kpis.total_exceptions_count} issues)
            </div>
            <table className="mt-2 w-full text-xs">
              <tbody className="divide-y divide-slate-200/70">
                {by_exception_type.map((t) => (
                  <tr key={t.exception_type}>
                    <td className="py-1 font-medium text-slate-800">{t.exception_type}</td>
                    <td className="py-1 text-center text-slate-500 tabular-nums">{t.count}</td>
                    <td className="py-1 text-right font-semibold text-slate-900 tabular-nums">
                      {formatUsd(t.total_usd)}
                    </td>
                  </tr>
                ))}
                <tr className="border-t-2 border-slate-300 font-bold text-slate-950">
                  <td className="pt-1.5">Total Reconciled</td>
                  <td className="pt-1.5 text-center tabular-nums">{kpis.total_exceptions_count}</td>
                  <td className="pt-1.5 text-right tabular-nums">{formatUsd(kpis.total_at_risk_usd)}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              By Carrier ({by_carrier.length} carriers)
            </div>
            <table className="mt-2 w-full text-xs">
              <tbody className="divide-y divide-slate-200/70">
                {by_carrier.map((c) => (
                  <tr key={c.carrier_code}>
                    <td className="py-1 font-medium text-slate-800">{c.carrier_name}</td>
                    <td className="py-1 text-center text-slate-500 tabular-nums">{c.count}</td>
                    <td className="py-1 text-right font-semibold text-slate-900 tabular-nums">
                      {formatUsd(c.total_usd)}
                    </td>
                  </tr>
                ))}
                <tr className="border-t-2 border-slate-300 font-bold text-slate-950">
                  <td className="pt-1.5">Total Reconciled</td>
                  <td className="pt-1.5 text-center tabular-nums">{kpis.total_exceptions_count}</td>
                  <td className="pt-1.5 text-right tabular-nums">{formatUsd(kpis.total_at_risk_usd)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-3">
          {top_3_fixes.map((f) => (
            <div key={f.key} className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
                <span>Fix #{f.rank}</span>
                <span>{f.exception_count} issues</span>
              </div>
              <div className="mt-1 text-xs font-semibold leading-snug text-slate-900">{f.title}</div>
              <div className="mt-1.5 text-sm font-bold text-emerald-700 tabular-nums">
                {formatUsd(f.savings_usd)}/mo
              </div>
              <p className="mt-1 text-[11px] leading-snug text-slate-600">{f.action_plan}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 2. Day 1 vs Weeks 2-4 */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-emerald-950">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            2A. What Works Today (Day 1 — Zero IT Changes)
          </h3>
          <ul className="mt-2.5 list-disc space-y-1.5 pl-4 text-xs text-slate-700">
            <li>Safe loading of ERP, carrier tracking, and billing sheets without crashing or duplicating rows.</li>
            <li>Immediate detection of over-rate, FX-padded, duplicate, and cancelled-order carrier invoices.</li>
            <li>Clear Enterprise vs. Standard late-delivery tracking plus &gt;48h stalled hub alerts.</li>
            <li>Ready-to-send carrier dispute notices and customer updates 100% matched to records.</li>
          </ul>
        </div>
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-indigo-950">
            <Compass className="h-4 w-4 text-indigo-600" />
            2B. Weeks 2–4 Roadmap (Needs IT &amp; ERP Access)
          </h3>
          <ul className="mt-2.5 list-disc space-y-1.5 pl-4 text-xs text-slate-700">
            <li>Read-only ERP connection to replace manual CSV uploads and stop dispatch on cancelled orders.</li>
            <li>Direct live carrier tracking sync requiring valid ERP Order IDs before printing labels.</li>
            <li>Accounts Payable payout block on any invoice exceeding contracted rate beyond 2% or $5.</li>
            <li>Automated 24-hour hub stall alerts before Enterprise shipments cross SLA deadlines.</li>
          </ul>
        </div>
      </section>

      {/* 3. Ops Runbook & 4. 30-Day KPIs */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <ClipboardList className="h-4 w-4 text-amber-600" />
            3. Operations Team Runbook
          </h3>
          <div className="mt-2.5 space-y-2.5 text-xs text-slate-700">
            <div>
              <strong className="text-slate-900">When a carrier feed goes silent (4+ hours):</strong>
              <p className="mt-0.5 leading-relaxed text-slate-600">
                1) Filter dashboard to that carrier&apos;s Enterprise orders. 2) Check carrier web portal manually for orders due within 24h. 3) Email carrier account rep with missing order IDs until updates resume.
              </p>
            </div>
            <div>
              <strong className="text-slate-900">When quarantined records pile up (&gt;5 pending):</strong>
              <p className="mt-0.5 leading-relaxed text-slate-600">
                1) Open Quarantine Inbox and review exact error reasons. 2) Fix &amp; replay urgent Enterprise rows inline in the UI. 3) Ask Finance/ERP owner to fix recurring template errors at the source.
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
          <h3 className="text-sm font-bold text-slate-900">4. 30-Day KPIs Proving Money Is Coming Back</h3>
          <ul className="mt-2.5 space-y-2 text-xs text-slate-700">
            <li className="flex justify-between gap-2 border-b border-slate-200/70 pb-1.5">
              <span>Carrier Credit Recovery Rate</span>
              <strong className="text-emerald-700">&ge; 90% credited within 15 days</strong>
            </li>
            <li className="flex justify-between gap-2 border-b border-slate-200/70 pb-1.5">
              <span>Enterprise SLA Breach Rate</span>
              <strong className="text-indigo-700">Cut from {kpis.sla_breach_rate_pct}% to &lt; 8%</strong>
            </li>
            <li className="flex justify-between gap-2 border-b border-slate-200/70 pb-1.5">
              <span>Duplicate Invoices Paid</span>
              <strong className="text-slate-900">$0.00 (100% held pre-payout)</strong>
            </li>
            <li className="flex justify-between gap-2">
              <span>Quarantine Resolution Speed</span>
              <strong className="text-slate-900">&lt; 24 hours · Backlog &lt; 3 rows</strong>
            </li>
          </ul>
        </div>
      </section>
    </div>
  );
}
