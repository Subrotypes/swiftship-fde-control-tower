import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  Filter,
  History,
  Info,
  MailCheck,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  X,
  Zap,
} from "lucide-react";
import {
  fetchDashboard,
  fetchExceptionDetail,
  postExceptionAction,
  replayQuarantine,
  resetBaseline,
  simulateDirtyFeed,
} from "./api";
import { AnalyticsAndFixes } from "./components/AnalyticsAndFixes";
import { AuditAndRunsTab } from "./components/AuditAndRunsTab";
import { DiagnosisEmailsTab } from "./components/DiagnosisEmailsTab";
import { HandoverPreviewTab } from "./components/HandoverPreviewTab";
import { KpiStrip } from "./components/KpiStrip";
import { QuarantineTab } from "./components/QuarantineTab";
import { SideBySideInspector } from "./components/SideBySideInspector";
import type { DashboardPayload, ExceptionDetailPayload } from "./types";
import {
  EXCEPTION_BADGE_MAP,
  RESOLUTION_BADGE_MAP,
  TIER_BADGE_MAP,
  formatShortDate,
  formatUsd,
} from "./utils/format";

type ActiveTab = "exceptions" | "diagnosis" | "quarantine" | "audit" | "handover";

export default function App() {
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [carrierFilter, setCarrierFilter] = useState("ALL");
  const [tierFilter, setTierFilter] = useState("ALL");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  // Active tab & selected exception detail
  const [activeTab, setActiveTab] = useState<ActiveTab>("exceptions");
  const [selectedExceptionId, setSelectedExceptionId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ExceptionDetailPayload | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Banner / Toast feedback & busy states
  const [banner, setBanner] = useState<{ kind: "success" | "info" | "error"; text: string } | null>(null);
  const [busyAction, setBusyAction] = useState<"simulate" | "reset" | null>(null);

  const loadDashboard = useCallback(
    async (keepSelection: boolean = true) => {
      try {
        setError(null);
        const data = await fetchDashboard({
          carrier: carrierFilter,
          tier: tierFilter,
          exception_type: typeFilter,
          search: searchQuery,
        });
        setDashboard(data);

        const ids = new Set(data.exceptions.map((e) => e.exception_id));
        const nextId =
          keepSelection && selectedExceptionId && ids.has(selectedExceptionId)
            ? selectedExceptionId
            : data.exceptions[0]?.exception_id ?? null;
        setSelectedExceptionId(nextId);
      } catch (err: any) {
        setError(err?.message || "Failed to load dashboard");
      } finally {
        setLoading(false);
      }
    },
    [carrierFilter, tierFilter, typeFilter, searchQuery, selectedExceptionId]
  );

  useEffect(() => {
    void loadDashboard(true);
  }, [carrierFilter, tierFilter, typeFilter, searchQuery]);

  useEffect(() => {
    if (!selectedExceptionId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    fetchExceptionDetail(selectedExceptionId)
      .then((res) => {
        if (!cancelled) setDetail(res);
      })
      .catch(() => {
        if (!cancelled) setDetail(null);
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedExceptionId]);

  const handleAction = async (
    exceptionId: string,
    action: "Approve Dispute" | "Mark Resolved" | "Escalate" | "Reopen",
    note: string
  ) => {
    const res = await postExceptionAction(exceptionId, action, note);
    setBanner({
      kind: "success",
      text: `${action} saved to Audit Log (${exceptionId} -> ${res.resolution_status}).`,
    });
    await loadDashboard(true);
    const updatedDetail = await fetchExceptionDetail(exceptionId);
    setDetail(updatedDetail);
  };

  const handleReplay = async (quarantineId: string, editedPayload: Record<string, any>) => {
    const res = await replayQuarantine(quarantineId, editedPayload);
    setBanner({
      kind: "success",
      text: `Replayed ${res.record_key} into the pipeline cleanly (${res.status}) and updated all dollar totals.`,
    });
    await loadDashboard(true);
  };

  const handleSimulateDirty = async () => {
    setBusyAction("simulate");
    try {
      const res = await simulateDirtyFeed();
      const mapCount = res.ingest_stats.schema_mappings.length;
      const dupCount = res.ingest_stats.tracking.duplicates;
      const qCount = res.ingest_stats.erp.quarantined + res.ingest_stats.billing.quarantined;
      setBanner({
        kind: "info",
        text: `Live Dirty Feed #${res.batch_seq} processed: mapped ${mapCount} renamed columns, skipped ${dupCount} duplicate scan, quarantined ${qCount} invalid row(s), and added ${res.new_order_id}.`,
      });
      await loadDashboard(false);
    } catch (err: any) {
      setBanner({ kind: "error", text: err?.message || "Failed to simulate dirty feed" });
    } finally {
      setBusyAction(null);
    }
  };

  const handleReset = async () => {
    setBusyAction("reset");
    try {
      await resetBaseline();
      setCarrierFilter("ALL");
      setTierFilter("ALL");
      setTypeFilter("ALL");
      setSearchQuery("");
      setBanner({
        kind: "info",
        text: "Restored dashboard to the clean baseline snapshot.",
      });
      await loadDashboard(false);
    } finally {
      setBusyAction(null);
    }
  };

  const clearAllFilters = () => {
    setCarrierFilter("ALL");
    setTierFilter("ALL");
    setTypeFilter("ALL");
    setSearchQuery("");
  };

  if (loading && !dashboard) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-6 py-4 shadow-sm">
          <RefreshCw className="h-5 w-5 animate-spin text-indigo-600" />
          <span className="text-sm font-semibold text-slate-800">
            Reconciling ERP orders, carrier scans, and billing invoices…
          </span>
        </div>
      </div>
    );
  }

  if (error || !dashboard) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="max-w-md rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm">
          <AlertTriangle className="mx-auto h-8 w-8 text-rose-600" />
          <h1 className="mt-2 text-base font-bold text-slate-900">Unable to load dashboard</h1>
          <p className="mt-1 text-xs text-slate-600">{error}</p>
          <button
            type="button"
            onClick={() => void loadDashboard(false)}
            className="mt-4 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }

  const { summary, exceptions, quarantine, diagnosis, audit_log, ingestion_runs, filter_options } = dashboard;
  const pendingQuarantine = quarantine.filter((q) => q.status === "pending").length;
  const hasActiveFilters =
    carrierFilter !== "ALL" || tierFilter !== "ALL" || typeFilter !== "ALL" || searchQuery.trim() !== "";
  const carrierNameMap = new Map(filter_options.carriers.map((c) => [c.code, c.name]));

  return (
    <div className="min-h-screen text-slate-900">
      {/* Top Sticky Executive Header */}
      <header className="no-print sticky top-0 z-30 border-b border-indigo-100/90 bg-white/85 backdrop-blur-lg">
        <div className="h-[3px] w-full bg-gradient-to-r from-indigo-600 via-violet-500 to-emerald-500" />
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 via-violet-600 to-blue-600 text-white shadow-md shadow-indigo-500/25">
              <Sparkles className="h-4.5 w-4.5 text-white" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-slate-950">
                  SwiftShip Operations Control Tower
                </h1>
                <span
                  className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700"
                  title="All dollar amounts are calculated deterministically in SQL and Python"
                >
                  Verified Math
                </span>
                <span
                  className="hidden rounded-full border border-indigo-200/70 bg-indigo-50/70 px-2.5 py-0.5 text-[10px] font-medium text-indigo-800 sm:inline-block"
                  title={summary.as_of_utc}
                >
                  Snapshot: {formatShortDate(summary.as_of_utc)}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Order, Shipment &amp; Carrier Billing Reconciliation
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleSimulateDirty}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-500/20 transition hover:brightness-110 disabled:opacity-60"
            >
              {busyAction === "simulate" ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Zap className="h-3.5 w-3.5" />
              )}
              {busyAction === "simulate" ? "Simulating…" : "Simulate Dirty Feed"}
            </button>
            <a
              href="/api/export/exceptions.csv"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </a>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
            >
              {busyAction === "reset" ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RotateCcw className="h-3.5 w-3.5" />
              )}
              {busyAction === "reset" ? "Resetting…" : "Reset Seed"}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] space-y-5 px-4 py-5 sm:px-6">
        {/* Live Feedback Banner */}
        {banner && (
          <div
            className={`no-print flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-medium shadow-xs ${
              banner.kind === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-950"
                : banner.kind === "error"
                ? "border-rose-200 bg-rose-50 text-rose-950"
                : "border-indigo-200 bg-indigo-50 text-indigo-950"
            }`}
          >
            <span className="flex items-center gap-2">
              {banner.kind === "success" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              ) : banner.kind === "error" ? (
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
              ) : (
                <Info className="h-4 w-4 shrink-0 text-indigo-600" />
              )}
              {banner.text}
            </span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="shrink-0 text-[11px] font-bold underline opacity-75 hover:opacity-100"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Row 1: 4 Executive KPIs */}
        <div className="no-print space-y-5">
          <KpiStrip
            kpis={summary.kpis}
            activeTypeFilter={typeFilter}
            onJumpToQuarantine={() => setActiveTab("quarantine")}
            onFilterType={(t) => {
              setActiveTab("exceptions");
              setTypeFilter(t);
            }}
          />

          {/* Row 2: Visual Carrier / Problem Type Breakdown + Clickable Top 3 Fixes */}
          <AnalyticsAndFixes
            byCarrier={summary.by_carrier}
            byType={summary.by_exception_type}
            top3Fixes={summary.top_3_fixes}
            activeCarrier={carrierFilter}
            activeType={typeFilter}
            onFilterCarrier={(code) => {
              setActiveTab("exceptions");
              setCarrierFilter((prev) => (prev === code ? "ALL" : code));
            }}
            onFilterType={(t) => {
              setActiveTab("exceptions");
              setTypeFilter((prev) => (prev === t ? "ALL" : t));
            }}
          />
        </div>

        {/* Row 3: Workspace Navigation Tabs */}
        <nav className="no-print inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-2xl border border-indigo-100/90 bg-white/90 p-1.5 shadow-sm backdrop-blur-xs">
          {[
            { id: "exceptions" as const, label: `Reconciliation & Side-by-Side (${exceptions.length})`, icon: Filter },
            { id: "diagnosis" as const, label: "Root Causes & Emails", icon: MailCheck },
            { id: "quarantine" as const, label: `Quarantine Inbox (${pendingQuarantine})`, icon: ShieldAlert },
            { id: "audit" as const, label: `Runs, Schema Drift & Audit (${audit_log.length})`, icon: History },
            { id: "handover" as const, label: "30-Day Recovery Plan", icon: FileText },
          ].map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all ${
                  active
                    ? "bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white shadow-sm"
                    : "text-slate-600 hover:bg-indigo-50/70 hover:text-indigo-950"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
                {id === "quarantine" && pendingQuarantine > 0 && !active && (
                  <span className="h-1.5 w-1.5 rounded-full bg-purple-600" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Tab 1: Exceptions Filter Table + 3-System Side-by-Side Inspector */}
        {activeTab === "exceptions" && (
          <section className="space-y-4">
            {/* Search & Filters Card */}
            <div className="rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative min-w-[220px] flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search by Order ID, customer name, or issue description…"
                    className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <select
                  value={carrierFilter}
                  onChange={(e) => setCarrierFilter(e.target.value)}
                  aria-label="Filter by Carrier"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="ALL">All Carriers</option>
                  {filter_options.carriers.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name}
                    </option>
                  ))}
                </select>

                <select
                  value={tierFilter}
                  onChange={(e) => setTierFilter(e.target.value)}
                  aria-label="Filter by Customer Tier"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="ALL">All Tiers</option>
                  {filter_options.tiers.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>

                <select
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value)}
                  aria-label="Filter by Exception Type"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="ALL">All Problem Types</option>
                  {filter_options.exception_types.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                  <option value="SLA breach,Stalled shipment">SLA breach + Stalled shipment</option>
                </select>
              </div>

              {hasActiveFilters && (
                <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5 text-[11px]">
                  <span className="font-semibold text-slate-500">Active filters:</span>
                  {carrierFilter !== "ALL" && (
                    <button
                      type="button"
                      onClick={() => setCarrierFilter("ALL")}
                      className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 font-semibold text-indigo-800 hover:bg-indigo-100"
                    >
                      Carrier: {carrierNameMap.get(carrierFilter) || carrierFilter}
                      <X className="h-3 w-3" />
                    </button>
                  )}
                  {tierFilter !== "ALL" && (
                    <button
                      type="button"
                      onClick={() => setTierFilter("ALL")}
                      className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 font-semibold text-indigo-800 hover:bg-indigo-100"
                    >
                      Tier: {tierFilter}
                      <X className="h-3 w-3" />
                    </button>
                  )}
                  {typeFilter !== "ALL" && (
                    <button
                      type="button"
                      onClick={() => setTypeFilter("ALL")}
                      className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 font-semibold text-indigo-800 hover:bg-indigo-100"
                    >
                      Type: {typeFilter}
                      <X className="h-3 w-3" />
                    </button>
                  )}
                  {searchQuery.trim() !== "" && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 font-semibold text-indigo-800 hover:bg-indigo-100"
                    >
                      Search: &ldquo;{searchQuery}&rdquo;
                      <X className="h-3 w-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="ml-auto font-semibold text-slate-600 underline hover:text-slate-900"
                  >
                    Clear Filters
                  </button>
                </div>
              )}
            </div>

            {/* Split Master-Detail Grid */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {/* Left: Clickable Exception List */}
              <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-5">
                <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/70 px-4 py-3 text-xs font-bold text-slate-800">
                  <span>Issues Requiring Attention ({exceptions.length})</span>
                  <span className="text-[11px] font-medium text-slate-500">Click any row →</span>
                </div>
                <div className="max-h-[660px] divide-y divide-slate-100 overflow-y-auto">
                  {exceptions.length === 0 ? (
                    <div className="p-8 text-center">
                      <p className="text-xs font-semibold text-slate-700">
                        No exceptions match the selected filters.
                      </p>
                      <button
                        type="button"
                        onClick={clearAllFilters}
                        className="mt-2.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Show All Exceptions
                      </button>
                    </div>
                  ) : (
                    exceptions.map((exc) => {
                      const isSelected = exc.exception_id === selectedExceptionId;
                      const resBadge = RESOLUTION_BADGE_MAP[exc.resolution_status] ?? RESOLUTION_BADGE_MAP.open;
                      return (
                        <button
                          key={exc.exception_id}
                          type="button"
                          onClick={() => setSelectedExceptionId(exc.exception_id)}
                          className={`w-full px-4 py-3.5 text-left transition ${
                            isSelected
                              ? "border-l-4 border-l-indigo-600 bg-indigo-50/60"
                              : "border-l-4 border-l-transparent hover:bg-slate-50/90"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate text-xs font-bold text-slate-950">
                                  {exc.customer_name || "Unmatched ERP"}
                                </span>
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700">
                                  {exc.order_id}
                                </span>
                              </div>
                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                    EXCEPTION_BADGE_MAP[exc.exception_type] || "bg-slate-100 text-slate-700"
                                  }`}
                                >
                                  {exc.exception_type}
                                </span>
                                <span
                                  className={`inline-flex rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${
                                    TIER_BADGE_MAP[exc.customer_tier] || TIER_BADGE_MAP.Unknown
                                  }`}
                                >
                                  {exc.customer_tier}
                                </span>
                              </div>
                            </div>
                            <span className="shrink-0 text-sm font-bold text-rose-600 tabular-nums">
                              {formatUsd(exc.impact_usd)}
                            </span>
                          </div>
                          <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-slate-600">
                            {exc.summary}
                          </p>
                          <div className="mt-2 flex items-center justify-between text-[10px] text-slate-500">
                            <span className="font-medium">{exc.carrier_name}</span>
                            <span className={`rounded-md border px-1.5 py-0.5 font-semibold ${resBadge.cls}`}>
                              {resBadge.label}
                            </span>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Right: Side-by-Side 3-System Inspector */}
              <div className="lg:col-span-7">
                <SideBySideInspector
                  detail={detail}
                  loading={detailLoading}
                  onAction={handleAction}
                />
              </div>
            </div>
          </section>
        )}

        {activeTab === "diagnosis" && <DiagnosisEmailsTab diagnosis={diagnosis} />}

        {activeTab === "quarantine" && <QuarantineTab items={quarantine} onReplay={handleReplay} />}

        {activeTab === "audit" && <AuditAndRunsTab runs={ingestion_runs} auditLog={audit_log} />}

        {activeTab === "handover" && <HandoverPreviewTab summary={summary} />}
      </main>
    </div>
  );
}
