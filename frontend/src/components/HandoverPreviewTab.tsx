import { CheckCircle2, ClipboardList, Compass, TrendingUp } from "lucide-react";
import type { DashboardPayload } from "../types";
import { formatUsd } from "../utils/format";

interface HandoverPreviewTabProps {
  summary: DashboardPayload["summary"];
}

export function HandoverPreviewTab({ summary }: HandoverPreviewTabProps) {
  const { kpis, top_3_fixes } = summary;
  const recoverableTotal = top_3_fixes.reduce((acc, f) => acc + f.savings_usd, 0);

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
            Part D · Executive Handover Brief (CUSTOMER_HANDOVER.md)
          </span>
          <h2 className="mt-2 text-lg font-bold text-slate-950">
            SwiftShip Logistics — 30-Day Revenue &amp; SLA Recovery Plan
          </h2>
          <p className="text-xs text-slate-600">
            Prepared for VP of Operations · Plain-English Operational Summary backed by exact reconciliation numbers
          </p>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-right">
          <div className="text-[11px] font-semibold uppercase text-emerald-700">
            Verified Monthly Opportunity
          </div>
          <div className="text-xl font-bold text-emerald-900 tabular-nums">
            {formatUsd(recoverableTotal)}
          </div>
        </div>
      </div>

      {/* 1. Diagnosis */}
      <section className="space-y-2">
        <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <TrendingUp className="h-4 w-4 text-rose-600" />
          1. Diagnosis: Where the Money Is Actually Going
        </h3>
        <p className="text-xs leading-relaxed text-slate-700">
          SwiftShip estimated ~$18,000/month in losses from disconnected spreadsheets. Our reconciliation across{" "}
          <strong>{kpis.total_orders_count}</strong> orders uncovered an exact{" "}
          <strong>{formatUsd(kpis.total_at_risk_usd)}</strong> at risk across{" "}
          <strong>{kpis.total_exceptions_count}</strong> verified exceptions—meaning actual leakage is higher than manual estimates due to hidden foreign-currency overcharges, duplicate invoices, and silent shipments stuck over 48 hours.
        </p>
        <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-3">
          {top_3_fixes.map((f) => (
            <div key={f.key} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-bold text-slate-500">Fix #{f.rank}</div>
              <div className="mt-0.5 text-xs font-semibold text-slate-900">{f.title}</div>
              <div className="mt-1 text-sm font-bold text-emerald-700 tabular-nums">{formatUsd(f.savings_usd)}/mo</div>
            </div>
          ))}
        </div>
      </section>

      {/* 2. Day 1 vs Weeks 2-4 */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-emerald-950">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            2A. What Works Today (Day 1)
          </h3>
          <ul className="mt-2 space-y-1.5 text-xs text-slate-700 list-disc pl-4">
            <li>Safe loading of ERP, carrier webhooks, and billing exports without crashing or duplicating records.</li>
            <li>Automatic hold &amp; credit calculation on over-rate, FX-padded, duplicate, and cancelled-order bills.</li>
            <li>Real-time Enterprise vs. Standard SLA breach flagging and &gt;48h stalled shipment alerts.</li>
            <li>Ready-to-send carrier dispute notices and proactive customer updates checked 100% against records.</li>
          </ul>
        </div>
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-indigo-950">
            <Compass className="h-4 w-4 text-indigo-600" />
            2B. Weeks 2–4 Roadmap (Needs IT &amp; ERP Access)
          </h3>
          <ul className="mt-2 space-y-1.5 text-xs text-slate-700 list-disc pl-4">
            <li>Read-only ERP API connection to replace manual CSV exports and stop shipments on Cancelled orders.</li>
            <li>Direct carrier webhook endpoint with mandatory ERP Order ID check at label creation.</li>
            <li>Accounts Payable pre-payment block holding any invoice exceeding contracted rate by &gt;2% or $5.</li>
            <li>Automated 24-hour carrier hub escalation alerts before Enterprise orders cross SLA deadlines.</li>
          </ul>
        </div>
      </section>

      {/* 3. Ops Runbook & 4. 30-Day KPIs */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <ClipboardList className="h-4 w-4 text-amber-600" />
            3. Ops Team Runbook
          </h3>
          <div className="mt-2 space-y-2 text-xs text-slate-700">
            <div>
              <strong className="text-slate-900">When a carrier feed goes down (0 updates &gt;4h):</strong>
              <p className="mt-0.5 text-slate-600">
                1) Filter dashboard to that carrier’s active Enterprise orders. 2) Pull manual CSV status from carrier portal for orders due within 24h. 3) Escalate to Carrier Ops Rep with order list until webhook feed resumes.
              </p>
            </div>
            <div>
              <strong className="text-slate-900">When quarantined records pile up (&gt;5 pending):</strong>
              <p className="mt-0.5 text-slate-600">
                1) Open Quarantine Inbox and group by failure reason (missing carrier, invalid date, unsupported currency). 2) Fix &amp; replay urgent Enterprise rows directly in the UI. 3) Notify Finance/ERP owner to fix source export template.
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
          <h3 className="text-sm font-bold text-slate-900">4. 30-Day KPIs Proving Money Is Coming Back</h3>
          <ul className="mt-2 space-y-1.5 text-xs text-slate-700">
            <li className="flex justify-between border-b border-slate-200/70 pb-1">
              <span>Carrier Overcharge Recovery Rate</span>
              <strong className="text-emerald-700">&ge; 90% credited within 15 days</strong>
            </li>
            <li className="flex justify-between border-b border-slate-200/70 pb-1">
              <span>Enterprise SLA Breach Rate</span>
              <strong className="text-indigo-700">Cut from {kpis.sla_breach_rate_pct}% to &lt; 8%</strong>
            </li>
            <li className="flex justify-between border-b border-slate-200/70 pb-1">
              <span>Duplicate Invoices Paid</span>
              <strong className="text-slate-900">$0.00 (100% blocked pre-pay)</strong>
            </li>
            <li className="flex justify-between">
              <span>Quarantine Resolution SLA</span>
              <strong className="text-slate-900">&lt; 24 hours · Backlog &lt; 3 rows</strong>
            </li>
          </ul>
        </div>
      </section>
    </div>
  );
}
