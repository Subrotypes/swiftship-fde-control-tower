import { CheckCircle2, ClipboardList, Compass, Printer, TrendingUp } from "lucide-react";
import type { DashboardPayload } from "../types";
import { formatUsd } from "../utils/format";

interface HandoverPreviewTabProps {
  summary: DashboardPayload["summary"];
  runs?: DashboardPayload["ingestion_runs"];
}

export function HandoverPreviewTab({ summary, runs = [] }: HandoverPreviewTabProps) {
  const { kpis, funnel, cumulative_funnel, valuation_rules, top_3_fixes, by_exception_type, by_carrier } = summary;
  const recoverableTotal = top_3_fixes.reduce((acc, f) => acc + f.savings_usd, 0);

  // Compute dynamic footer totals directly from the table rows so Total Reconciled never diverges
  const categorySumCount = by_exception_type.reduce((acc, t) => acc + t.count, 0);
  const categorySumUsd = Number(
    by_exception_type.reduce((acc, t) => acc + t.total_usd, 0).toFixed(2)
  );
  const carrierSumCount = by_carrier.reduce((acc, c) => acc + c.count, 0);
  const carrierSumUsd = Number(
    by_carrier.reduce((acc, c) => acc + c.total_usd, 0).toFixed(2)
  );

  // Pull exclusively from backend summary.cumulative_funnel so 30-Day Plan and Audit & Runs match 100% verbatim
  const erpRawTotal =
    cumulative_funnel?.erp.raw_received ??
    funnel?.erp_raw_total ??
    runs.reduce((acc, r) => acc + r.erp_total, 0);
  const erpLoaded = cumulative_funnel?.erp.loaded ?? kpis.total_orders_count;
  const erpActive = cumulative_funnel?.erp.active ?? kpis.active_orders_count;
  const cancelledOrdersCount =
    cumulative_funnel?.erp.cancelled ??
    funnel?.orders_cancelled ??
    Math.max(0, erpLoaded - erpActive);
  const erpDuplicates =
    cumulative_funnel?.erp.duplicates ??
    funnel?.erp_duplicates ??
    runs.reduce((acc, r) => acc + r.erp_duplicates, 0);
  const erpPendingHeld =
    cumulative_funnel?.erp.active_quarantine ??
    funnel?.erp_pending ??
    runs.reduce((acc, r) => acc + r.erp_quarantined, 0);
  const totalQuarantinePending =
    cumulative_funnel?.total_quarantine_pending ??
    funnel?.quarantine_pending ??
    kpis.quarantined_records_count;
  const totalQuarantineReplayed =
    cumulative_funnel?.total_quarantine_replayed ?? funnel?.quarantine_replayed ?? 0;

  const trkRawTotal =
    cumulative_funnel?.tracking.raw_received ??
    funnel?.tracking_raw_total ??
    runs.reduce((acc, r) => acc + r.tracking_total, 0);
  const trkLoaded =
    cumulative_funnel?.tracking.loaded ??
    funnel?.tracking_loaded ??
    runs.reduce((acc, r) => acc + r.tracking_inserted, 0);

  const billRawTotal =
    cumulative_funnel?.billing.raw_received ??
    funnel?.billing_raw_total ??
    runs.reduce((acc, r) => acc + r.billing_total, 0);
  const billLoaded =
    cumulative_funnel?.billing.loaded ??
    funnel?.billing_loaded ??
    runs.reduce((acc, r) => acc + r.billing_inserted, 0);

  const orphanOrderCount = cumulative_funnel?.orders_orphan ?? kpis.orphan_orders_count ?? 0;
  const totalReconciledOrders =
    cumulative_funnel?.orders_reconciled ?? funnel?.orders_reconciled ?? erpLoaded + orphanOrderCount;

  return (
    <div className="print-sheet handover-print-root mx-auto max-w-[900px] space-y-6 rounded-[10px] border border-[#E2E8F0] bg-white p-6 md:p-8 print:m-0 print:max-w-full print:space-y-3 print:rounded-none print:border-0 print:p-0">
      {/* Executive Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E2E8F0] pb-6 print:flex-nowrap print:pb-3">
        <div>
          <span className="inline-flex items-center rounded-[6px] border border-[#C7D2FE] bg-[#EEF2FF] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#4F46E5]">
            EXECUTIVE HANDOVER BRIEF · CUSTOMER_HANDOVER.md
          </span>
          <h2 className="mt-2.5 text-[22px] font-bold tracking-tight text-[#0F172A]">
            SwiftShip Logistics — 30-Day Revenue &amp; SLA Recovery Plan
          </h2>
          <p className="mt-1 text-[13px] text-[#64748B]">
            Prepared for VP of Operations · Plain-English action plan backed by verified 3-system reconciliation
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => window.print()}
            className="no-print print:hidden inline-flex items-center gap-1.5 rounded-[6px] border border-[#CBD5E1] bg-white px-3.5 py-2 text-[13px] font-semibold text-[#0F172A] transition-colors duration-150 hover:bg-[#F8FAFC]"
          >
            <Printer className="h-4 w-4 text-[#4F46E5]" />
            <span>Print / Save PDF</span>
          </button>
          <div className="rounded-[8px] border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-2.5 text-right">
            <div className="text-[11px] font-semibold tracking-wide text-[#065F46] uppercase">
              Verified Monthly Opportunity
            </div>
            <div className="font-mono text-[22px] font-bold text-[#0F172A] tabular-nums">
              {formatUsd(recoverableTotal)}
            </div>
          </div>
        </div>
      </div>

      {/* 1. Diagnosis */}
      <section className="space-y-4">
        <h3 className="flex items-center gap-2 text-[16px] font-semibold text-[#0F172A]">
          <TrendingUp className="h-4 w-4 text-[#E11D48]" />
          <span>1. Diagnosis: Where the Money Is Actually Going</span>
        </h3>
        <p className="text-[14px] leading-relaxed text-[#334155]">
          SwiftShip estimated roughly <span className="font-mono font-semibold">$18,000/month</span> in losses from disconnected spreadsheets. Across our live three-system ingestion funnel (
          <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
            {erpRawTotal || kpis.total_orders_count}
          </span>{" "}
          raw ERP rows →{" "}
          <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
            {erpLoaded}
          </span>{" "}
          valid loaded ERP orders (
          <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
            {erpActive}
          </span>{" "}
          active +{" "}
          <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
            {cancelledOrdersCount}
          </span>{" "}
          cancelled, with{" "}
          <span className="font-mono font-semibold text-[#0F172A] tabular-nums">{erpDuplicates}</span>{" "}
          duplicates skipped and{" "}
          <span className="font-mono font-semibold text-[#0F172A] tabular-nums">{erpPendingHeld}</span>{" "}
          pending ERP quarantine, {totalQuarantinePending} active quarantined across all feeds
          {totalQuarantineReplayed > 0 ? `, ${totalQuarantineReplayed} replayed` : ""}) +{" "}
          <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
            {orphanOrderCount}
          </span>{" "}
          unique orphan Order IDs ={" "}
          <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
            {totalReconciledOrders}
          </span>{" "}
          reconciled Order IDs;{" "}
          <span className="font-mono font-semibold text-[#0F172A] tabular-nums">{trkRawTotal}</span> tracking →{" "}
          <span className="font-mono font-semibold text-[#0F172A] tabular-nums">{trkLoaded}</span> loaded;{" "}
          <span className="font-mono font-semibold text-[#0F172A] tabular-nums">{billRawTotal}</span> billing →{" "}
          <span className="font-mono font-semibold text-[#0F172A] tabular-nums">{billLoaded}</span> loaded), we uncovered an exact{" "}
          <span className="font-mono font-bold text-[#0F172A] tabular-nums">
            {formatUsd(kpis.total_at_risk_usd)}
          </span>{" "}
          at risk across{" "}
          <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
            {kpis.total_exceptions_count}
          </span>{" "}
          verified exceptions (
          {valuation_rules?.orphan_tracking_rule ||
            "Orphan invoices valued at 100% invoiced USD; unbilled orphan tracking streams use a fixed $250.00 operational reserve per stream"}
          ):
        </p>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 print:grid-cols-2 print:gap-2.5">
          <div className="print-card rounded-[8px] border border-[#E2E8F0] bg-[#F8FAFC] p-4">
            <div className="text-[11px] font-semibold tracking-wider text-[#64748B] uppercase">
              By Problem Category ({categorySumCount} issues)
            </div>
            <table className="mt-2.5 w-full text-[13px]">
              <tbody className="divide-y divide-[#E2E8F0]">
                {by_exception_type.map((t) => (
                  <tr key={t.exception_type}>
                    <td className="py-1.5 font-medium text-[#0F172A]">{t.exception_type}</td>
                    <td className="py-1.5 text-center font-mono text-[#64748B] tabular-nums">{t.count}</td>
                    <td className="py-1.5 text-right font-mono font-semibold text-[#0F172A] tabular-nums">
                      {formatUsd(t.total_usd)}
                    </td>
                  </tr>
                ))}
                <tr className="border-t-2 border-[#CBD5E1] font-bold text-[#0F172A]">
                  <td className="pt-2">Total Reconciled</td>
                  <td className="pt-2 text-center font-mono tabular-nums">{categorySumCount}</td>
                  <td className="pt-2 text-right font-mono tabular-nums">{formatUsd(categorySumUsd)}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="print-card rounded-[8px] border border-[#E2E8F0] bg-[#F8FAFC] p-4">
            <div className="text-[11px] font-semibold tracking-wider text-[#64748B] uppercase">
              By Carrier ({by_carrier.length} carriers)
            </div>
            <table className="mt-2.5 w-full text-[13px]">
              <tbody className="divide-y divide-[#E2E8F0]">
                {by_carrier.map((c) => (
                  <tr key={c.carrier_code}>
                    <td className="py-1.5 font-medium text-[#0F172A]">{c.carrier_name}</td>
                    <td className="py-1.5 text-center font-mono text-[#64748B] tabular-nums">{c.count}</td>
                    <td className="py-1.5 text-right font-mono font-semibold text-[#0F172A] tabular-nums">
                      {formatUsd(c.total_usd)}
                    </td>
                  </tr>
                ))}
                <tr className="border-t-2 border-[#CBD5E1] font-bold text-[#0F172A]">
                  <td className="pt-2">Total Reconciled</td>
                  <td className="pt-2 text-center font-mono tabular-nums">{carrierSumCount}</td>
                  <td className="pt-2 text-right font-mono tabular-nums">{formatUsd(carrierSumUsd)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3.5 pt-1 sm:grid-cols-3 print:grid-cols-3 print:gap-2.5">
          {top_3_fixes.map((f) => (
            <div key={f.key} className="print-card rounded-[8px] border border-[#E2E8F0] bg-white p-4">
              <div className="flex items-center justify-between font-mono text-[12px] font-semibold text-[#64748B] tabular-nums">
                <span>FIX #{f.rank}</span>
                <span>{f.exception_count} issues</span>
              </div>
              <div className="mt-1.5 text-[14px] font-semibold leading-snug text-[#0F172A]">{f.title}</div>
              <div className="mt-2 font-mono text-[16px] font-bold text-[#059669] tabular-nums">
                {formatUsd(f.savings_usd)}/mo
              </div>
              <p className="mt-1.5 text-[13px] leading-relaxed text-[#475569]">{f.action_plan}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 2. Day 1 vs Weeks 2-4 */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2 print:grid-cols-2 print:gap-2.5">
        <div className="print-card rounded-[8px] border border-[#A7F3D0] bg-[#ECFDF5]/40 p-4">
          <h3 className="flex items-center gap-2 text-[15px] font-semibold text-[#065F46]">
            <CheckCircle2 className="h-4 w-4 text-[#059669]" />
            <span>2A. What Works Today (Day 1 — Zero IT Changes)</span>
          </h3>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-[13px] leading-relaxed text-[#334155]">
            <li>Safe loading of ERP, carrier tracking, and billing sheets without crashing or duplicating rows.</li>
            <li>Immediate detection of over-rate, FX-padded, duplicate, and cancelled-order carrier invoices.</li>
            <li>Clear Enterprise vs. Standard late-delivery tracking plus &gt;48h stalled hub alerts.</li>
            <li>Ready-to-send carrier dispute notices and customer updates 100% matched to records.</li>
          </ul>
        </div>
        <div className="print-card rounded-[8px] border border-[#C7D2FE] bg-[#EEF2FF]/40 p-4">
          <h3 className="flex items-center gap-2 text-[15px] font-semibold text-[#312E81]">
            <Compass className="h-4 w-4 text-[#4F46E5]" />
            <span>2B. Weeks 2–4 Roadmap (Needs IT &amp; ERP Access)</span>
          </h3>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-[13px] leading-relaxed text-[#334155]">
            <li>Read-only ERP connection to replace manual CSV uploads and stop dispatch on cancelled orders.</li>
            <li>Direct live carrier tracking sync requiring valid ERP Order IDs before printing labels.</li>
            <li>Accounts Payable payout block on any invoice exceeding contracted rate beyond 2% or $5.</li>
            <li>Automated 24-hour hub stall alerts before Enterprise shipments cross SLA deadlines.</li>
          </ul>
        </div>
      </section>

      {/* 3. Ops Runbook & 4. 30-Day KPIs */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2 print:grid-cols-2 print:gap-2.5">
        <div className="print-card rounded-[8px] border border-[#E2E8F0] bg-[#F8FAFC] p-4">
          <h3 className="flex items-center gap-2 text-[15px] font-semibold text-[#0F172A]">
            <ClipboardList className="h-4 w-4 text-[#D97706]" />
            <span>3. Operations Team Runbook</span>
          </h3>
          <div className="mt-3 space-y-3 text-[13px] text-[#334155]">
            <div>
              <strong className="font-semibold text-[#0F172A]">When a carrier feed goes silent (4+ hours):</strong>
              <p className="mt-1 leading-relaxed text-[#475569]">
                1) Filter dashboard to that carrier&apos;s Enterprise orders. 2) Check carrier portal manually for orders due within 24h. 3) Email carrier rep with missing Order IDs until updates resume.
              </p>
            </div>
            <div>
              <strong className="font-semibold text-[#0F172A]">When quarantined records pile up (&gt;5 pending):</strong>
              <p className="mt-1 leading-relaxed text-[#475569]">
                1) Open Quarantine Inbox and review exact error reasons. 2) Fix &amp; replay urgent Enterprise rows inline in the UI. 3) Ask Finance/ERP owner to fix recurring template errors at the source.
              </p>
            </div>
          </div>
        </div>

        <div className="print-card rounded-[8px] border border-[#E2E8F0] bg-[#F8FAFC] p-4">
          <h3 className="text-[15px] font-semibold text-[#0F172A]">
            4. 30-Day KPIs Proving Money Is Coming Back
          </h3>
          <ul className="mt-3 space-y-2.5 text-[13px] text-[#334155]">
            <li className="flex items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2">
              <span>Carrier Credit Recovery Rate</span>
              <strong className="font-mono font-semibold text-[#059669] tabular-nums">
                &ge; 90% within 15 days
              </strong>
            </li>
            <li className="flex items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2">
              <span>Enterprise SLA Breach Rate</span>
              <strong className="font-mono font-semibold text-[#4F46E5] tabular-nums">
                Cut {kpis.sla_breach_rate_pct}% → &lt; 8%
              </strong>
            </li>
            <li className="flex items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2">
              <span>Duplicate Invoices Paid</span>
              <strong className="font-mono font-semibold text-[#0F172A] tabular-nums">
                $0.00 (100% held pre-payout)
              </strong>
            </li>
            <li className="flex items-center justify-between gap-2">
              <span>Quarantine Resolution Speed</span>
              <strong className="font-mono font-semibold text-[#0F172A] tabular-nums">
                &lt; 24h · Backlog &lt; 3 rows
              </strong>
            </li>
          </ul>
        </div>
      </section>
    </div>
  );
}
