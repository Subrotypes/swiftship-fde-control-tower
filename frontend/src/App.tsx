import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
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
  X,
  Zap,
} from "lucide-react";
import {
  fetchDashboard,
  fetchExceptionDetail,
  fetchOrderDetail,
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
import type { DashboardPayload, ExceptionDetailPayload, OrderDetailPayload } from "./types";
import {
  EXCEPTION_BADGE_MAP,
  RESOLUTION_BADGE_MAP,
  TIER_BADGE_MAP,
  formatShortDate,
  formatUsd,
} from "./utils/format";

type ActiveTab = "overview" | "exceptions" | "diagnosis" | "quarantine" | "audit" | "handover";
type InspectMode = "exceptions" | "orders";
type OrderHealthFilter = "ALL" | "flagged" | "clean" | "orphan";

const TYPE_PILL_FILTERS = [
  { value: "ALL", label: "All Types" },
  { value: "SLA breach", label: "SLA Breach" },
  { value: "Billing overcharge", label: "Overcharge" },
  { value: "Stalled shipment", label: "Stalled" },
  { value: "Orphan or conflict", label: "Conflict" },
];

export default function App() {
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [carrierFilter, setCarrierFilter] = useState("ALL");
  const [tierFilter, setTierFilter] = useState("ALL");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  // Active tab, inspection mode & selected detail
  const [activeTab, setActiveTab] = useState<ActiveTab>("overview");
  const [inspectMode, setInspectMode] = useState<InspectMode>("exceptions");
  const [orderHealthFilter, setOrderHealthFilter] = useState<OrderHealthFilter>("ALL");
  const [selectedExceptionId, setSelectedExceptionId] = useState<string | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ExceptionDetailPayload | null>(null);
  const [orderDetail, setOrderDetail] = useState<OrderDetailPayload | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailRefreshTick, setDetailRefreshTick] = useState(0);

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

        const orderIds = new Set((data.orders || []).map((o) => o.order_id));
        const nextOrderId =
          keepSelection && selectedOrderId && orderIds.has(selectedOrderId)
            ? selectedOrderId
            : data.orders?.[0]?.order_id ?? null;
        setSelectedOrderId(nextOrderId);
      } catch (err: any) {
        setError(err?.message || "Failed to load dashboard");
      } finally {
        setLoading(false);
      }
    },
    [carrierFilter, tierFilter, typeFilter, searchQuery, selectedExceptionId, selectedOrderId]
  );

  useEffect(() => {
    void loadDashboard(true);
  }, [carrierFilter, tierFilter, typeFilter, searchQuery]);

  useEffect(() => {
    if (inspectMode !== "exceptions") return;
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
  }, [selectedExceptionId, inspectMode, detailRefreshTick]);

  useEffect(() => {
    if (inspectMode !== "orders") return;
    if (!selectedOrderId) {
      setOrderDetail(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    fetchOrderDetail(selectedOrderId)
      .then((res) => {
        if (!cancelled) setOrderDetail(res);
      })
      .catch(() => {
        if (!cancelled) setOrderDetail(null);
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedOrderId, inspectMode, detailRefreshTick]);

  const handleAction = async (
    exceptionId: string,
    action: "Approve Dispute" | "Mark Resolved" | "Escalate" | "Reopen",
    note: string
  ) => {
    const res = await postExceptionAction(exceptionId, action, note);
    setBanner({
      kind: "success",
      text: `${action} saved to Audit Log (${exceptionId} → ${res.resolution_status}).`,
    });
    await loadDashboard(true);
    if (inspectMode === "orders" && selectedOrderId) {
      const updatedOrder = await fetchOrderDetail(selectedOrderId);
      setOrderDetail(updatedOrder);
    } else {
      const updatedDetail = await fetchExceptionDetail(exceptionId);
      setDetail(updatedDetail);
    }
  };

  const handleReplay = async (quarantineId: string, editedPayload: Record<string, any>) => {
    const res = await replayQuarantine(quarantineId, editedPayload);
    setBanner({
      kind: "success",
      text: `Replayed ${res.record_key} cleanly (${res.status}) and updated all dollar figures.`,
    });
    await loadDashboard(true);
    setDetailRefreshTick((t) => t + 1);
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
        text: `Live Dirty Feed #${res.batch_seq} processed: auto-mapped ${mapCount} renamed columns, skipped ${dupCount} duplicate scan, quarantined ${qCount} invalid row(s), added ${res.new_order_id}.`,
      });
      await loadDashboard(false);
      setDetailRefreshTick((t) => t + 1);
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
      setOrderHealthFilter("ALL");
      setSearchQuery("");
      setBanner({
        kind: "info",
        text: "Restored dashboard to clean baseline snapshot.",
      });
      await loadDashboard(false);
      setDetailRefreshTick((t) => t + 1);
    } finally {
      setBusyAction(null);
    }
  };

  const clearAllFilters = () => {
    setCarrierFilter("ALL");
    setTierFilter("ALL");
    setTypeFilter("ALL");
    setOrderHealthFilter("ALL");
    setSearchQuery("");
  };

  if (loading && !dashboard) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC]">
        <div className="flex items-center gap-3 rounded-xl border border-[#E2E8F0] bg-white px-5 py-3.5">
          <RefreshCw className="h-4 w-4 animate-spin text-[#4F46E5]" />
          <span className="text-[13px] font-semibold text-[#0F172A]">
            Reconciling ERP orders, carrier tracking, and billing invoices…
          </span>
        </div>
      </div>
    );
  }

  if (error || !dashboard) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] p-4">
        <div className="max-w-md rounded-xl border border-[#FECDD3] bg-white p-6 text-center">
          <AlertTriangle className="mx-auto h-7 w-7 text-[#E11D48]" />
          <h1 className="mt-2.5 text-[15px] font-semibold text-[#0F172A]">Unable to load dashboard</h1>
          <p className="mt-1 text-[13px] text-[#64748B]">{error}</p>
          <button
            type="button"
            onClick={() => void loadDashboard(false)}
            className="mt-4 rounded-lg bg-[#0F172A] px-4 py-2 text-[13px] font-semibold text-white hover:bg-[#1E293B]"
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }

  const { summary, exceptions, orders = [], quarantine, diagnosis, audit_log, ingestion_runs, filter_options } =
    dashboard;
  const pendingQuarantine = quarantine.filter((q) => q.status === "pending").length;
  const visibleOrders =
    orderHealthFilter === "ALL"
      ? orders
      : orderHealthFilter === "orphan"
      ? orders.filter((o) => !o.in_erp)
      : orders.filter((o) => o.health_status === orderHealthFilter);
  const flaggedOrdersCount = orders.filter((o) => o.health_status === "flagged").length;
  const cleanOrdersCount = orders.filter((o) => o.health_status === "clean").length;
  const orphanOrdersCount = orders.filter((o) => !o.in_erp).length;

  const hasActiveFilters =
    carrierFilter !== "ALL" ||
    tierFilter !== "ALL" ||
    (inspectMode === "exceptions" ? typeFilter !== "ALL" : orderHealthFilter !== "ALL") ||
    searchQuery.trim() !== "";
  const carrierNameMap = new Map(filter_options.carriers.map((c) => [c.code, c.name]));

  const switchInspectMode = (mode: InspectMode) => {
    if (mode === inspectMode) return;
    if (mode === "orders") {
      setInspectMode("orders");
      setTypeFilter("ALL");
      const currentOrd = detail?.exception?.order_id;
      if (currentOrd && orders.some((o) => o.order_id === currentOrd)) {
        setSelectedOrderId(currentOrd);
      } else if (orders[0]) {
        setSelectedOrderId(orders[0].order_id);
      }
    } else {
      setInspectMode("exceptions");
      const currentOrd = orderDetail?.order_id;
      const matchingExc = currentOrd
        ? exceptions.find((e) => e.order_id === currentOrd)
        : undefined;
      if (matchingExc) {
        setSelectedExceptionId(matchingExc.exception_id);
      } else if (exceptions[0]) {
        setSelectedExceptionId(exceptions[0].exception_id);
      }
    }
  };

  const tabs: Array<{
    id: ActiveTab;
    label: string;
    badge?: string | number;
    icon: typeof BarChart3;
  }> = [
    { id: "overview", label: "Overview & Fixes", icon: BarChart3 },
    { id: "exceptions", label: "Exceptions & Inspector", badge: exceptions.length, icon: Filter },
    { id: "diagnosis", label: "Root Causes & Emails", icon: MailCheck },
    { id: "quarantine", label: "Quarantine Inbox", badge: pendingQuarantine, icon: ShieldAlert },
    { id: "audit", label: "Audit & Runs", badge: audit_log.length, icon: History },
    { id: "handover", label: "30-Day Recovery Plan", icon: FileText },
  ];

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      {/* Slim 56px Sticky Glassmorphic Header */}
      <header className="no-print sticky top-0 z-30 h-14 border-b border-[#E2E8F0] bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            {/* Minimal Geometric Logo Mark */}
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0F172A] text-white">
              <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4" aria-hidden="true">
                <path
                  d="M3 6.5L10 3L17 6.5V13.5L10 17L3 13.5V6.5Z"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinejoin="round"
                />
                <path d="M10 10L17 6.5M10 10V17M10 10L3 6.5" stroke="#818CF8" strokeWidth="1.5" />
              </svg>
            </div>
            <div className="flex min-w-0 items-center gap-2.5">
              <h1 className="truncate text-[15px] font-bold tracking-tight text-[#0F172A]">
                SwiftShip Control Tower
              </h1>
              <span
                className="hidden items-center gap-1.5 rounded-full border border-[#A7F3D0] bg-[#ECFDF5] px-2.5 py-0.5 text-[11px] font-semibold text-[#059669] sm:inline-flex"
                title={`Deterministic SQLite math · Snapshot: ${formatShortDate(summary.as_of_utc)}`}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[#059669]" />
                Verified Math
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleSimulateDirty}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#4F46E5] px-3 py-1.5 text-[13px] font-semibold text-white transition-all duration-150 hover:bg-[#4338CA] disabled:opacity-60"
            >
              {busyAction === "simulate" ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Zap className="h-3.5 w-3.5" />
              )}
              <span>{busyAction === "simulate" ? "Simulating…" : "Simulate Dirty Feed"}</span>
            </button>
            <a
              href="/api/export/exceptions.csv"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-[13px] font-medium text-[#0F172A] transition-all duration-150 hover:border-[#CBD5E1] hover:bg-[#F8FAFC]"
            >
              <Download className="h-3.5 w-3.5 text-[#64748B]" />
              <span className="hidden sm:inline">Export CSV</span>
            </a>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-[13px] font-medium text-[#0F172A] transition-all duration-150 hover:border-[#CBD5E1] hover:bg-[#F8FAFC] disabled:opacity-60"
            >
              {busyAction === "reset" ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#64748B]" />
              ) : (
                <RotateCcw className="h-3.5 w-3.5 text-[#64748B]" />
              )}
              <span className="hidden sm:inline">{busyAction === "reset" ? "Resetting…" : "Reset Seed"}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] space-y-4 px-4 py-5 sm:px-6">
        {/* Live Toast / Status Banner */}
        {banner && (
          <div
            className={`no-print flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-[13px] font-medium ${
              banner.kind === "success"
                ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]"
                : banner.kind === "error"
                ? "border-[#FECDD3] bg-[#FFF1F2] text-[#9F1239]"
                : "border-[#C7D2FE] bg-[#EEF2FF] text-[#312E81]"
            }`}
          >
            <span className="flex items-center gap-2">
              {banner.kind === "success" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#059669]" />
              ) : banner.kind === "error" ? (
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#E11D48]" />
              ) : (
                <Info className="h-4 w-4 shrink-0 text-[#4F46E5]" />
              )}
              {banner.text}
            </span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="shrink-0 text-[12px] font-semibold underline opacity-80 hover:opacity-100"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Compact 4-KPI Executive Strip (Persistent Above Tabs) */}
        <div className="no-print">
          <KpiStrip
            kpis={summary.kpis}
            activeTypeFilter={typeFilter}
            onJumpToQuarantine={() => setActiveTab("quarantine")}
            onFilterType={(t) => {
              setInspectMode("exceptions");
              setActiveTab("exceptions");
              setTypeFilter(t);
            }}
          />
        </div>

        {/* Sleek Segmented 6-Tab Navigation Bar */}
        <nav
          aria-label="Workspace Sections"
          className="no-print flex w-full items-center gap-1 overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white p-1"
        >
          {tabs.map(({ id, label, badge, icon: Icon }) => {
            const active = activeTab === id;
            const showPendingWarn = id === "quarantine" && pendingQuarantine > 0;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-1.5 text-[13px] font-semibold transition-all duration-150 ${
                  active
                    ? "bg-[#4F46E5] text-white"
                    : "text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{label}</span>
                {badge !== undefined && (
                  <span
                    className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                      active
                        ? "bg-white/20 text-white"
                        : showPendingWarn
                        ? "bg-[#FFFBEB] text-[#D97706]"
                        : "bg-[#F1F5F9] text-[#475569]"
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Tab 1: Overview & Fixes (Analytics + Ranked Fixes Above the Fold) */}
        {activeTab === "overview" && (
          <div className="no-print">
            <AnalyticsAndFixes
              byCarrier={summary.by_carrier}
              byType={summary.by_exception_type}
              top3Fixes={summary.top_3_fixes}
              activeCarrier={carrierFilter}
              activeType={typeFilter}
              onFilterCarrier={(code) => {
                setInspectMode("exceptions");
                setActiveTab("exceptions");
                setCarrierFilter((prev) => (prev === code ? "ALL" : code));
              }}
              onFilterType={(t) => {
                setInspectMode("exceptions");
                setActiveTab("exceptions");
                setTypeFilter((prev) => (prev === t ? "ALL" : t));
              }}
            />
          </div>
        )}

        {/* Tab 2: Exceptions & Inspector (Full-Height Dedicated Workspace) */}
        {activeTab === "exceptions" && (
          <section className="no-print space-y-4">
            {/* Search & Filter Pills Bar */}
            <div className="space-y-3 rounded-xl border border-[#E2E8F0] bg-white p-3.5">
              <div className="flex flex-wrap items-center gap-2.5">
                {/* Exceptions vs All Orders Mode Switcher */}
                <div
                  role="tablist"
                  aria-label="Inspection View Mode"
                  className="inline-flex shrink-0 items-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={inspectMode === "exceptions"}
                    onClick={() => switchInspectMode("exceptions")}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[12px] font-semibold transition-all duration-150 ${
                      inspectMode === "exceptions"
                        ? "bg-[#0F172A] text-white"
                        : "text-[#64748B] hover:text-[#0F172A]"
                    }`}
                  >
                    <span>Exceptions</span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                        inspectMode === "exceptions"
                          ? "bg-white/20 text-white"
                          : "bg-white text-[#475569]"
                      }`}
                    >
                      {exceptions.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={inspectMode === "orders"}
                    onClick={() => switchInspectMode("orders")}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[12px] font-semibold transition-all duration-150 ${
                      inspectMode === "orders"
                        ? "bg-[#4F46E5] text-white"
                        : "text-[#64748B] hover:text-[#0F172A]"
                    }`}
                  >
                    <span>All Orders</span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                        inspectMode === "orders"
                          ? "bg-white/20 text-white"
                          : "bg-white text-[#475569]"
                      }`}
                    >
                      {orders.length}
                    </span>
                  </button>
                </div>

                <div className="relative min-w-[210px] flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search Order ID, customer, carrier, or issue…"
                    className="w-full rounded-lg border border-[#CBD5E1] bg-white py-1.5 pr-3 pl-9 text-[13px] text-[#0F172A] placeholder:text-[#94A3B8] transition-all duration-150 focus:border-[#4F46E5] focus:ring-2 focus:ring-[#4F46E5]/15 focus:outline-none"
                  />
                </div>

                <select
                  value={carrierFilter}
                  onChange={(e) => setCarrierFilter(e.target.value)}
                  aria-label="Filter by Carrier"
                  className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-[13px] font-medium text-[#0F172A] focus:border-[#4F46E5] focus:outline-none"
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
                  className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-[13px] font-medium text-[#0F172A] focus:border-[#4F46E5] focus:outline-none"
                >
                  <option value="ALL">All Tiers</option>
                  {filter_options.tiers.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              {/* Sub-filter Pills: Problem Type in Exceptions mode OR Order Health in All Orders mode */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#F1F5F9] pt-2.5">
                {inspectMode === "exceptions" ? (
                  <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-1">
                    {TYPE_PILL_FILTERS.map((pill) => {
                      const isPillActive = typeFilter === pill.value;
                      return (
                        <button
                          key={pill.value}
                          type="button"
                          onClick={() =>
                            setTypeFilter(isPillActive && pill.value !== "ALL" ? "ALL" : pill.value)
                          }
                          className={`rounded-md px-2.5 py-1 text-[12px] font-semibold transition-all duration-150 ${
                            isPillActive
                              ? "bg-[#4F46E5] text-white"
                              : "text-[#64748B] hover:bg-white hover:text-[#0F172A]"
                          }`}
                        >
                          {pill.label}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-1">
                    {[
                      { value: "ALL" as const, label: `All Orders (${orders.length})` },
                      { value: "flagged" as const, label: `Has Issues (${flaggedOrdersCount})` },
                      { value: "clean" as const, label: `Clean / Verified (${cleanOrdersCount})` },
                      { value: "orphan" as const, label: `Missing in ERP (${orphanOrdersCount})` },
                    ].map((pill) => {
                      const isPillActive = orderHealthFilter === pill.value;
                      return (
                        <button
                          key={pill.value}
                          type="button"
                          onClick={() =>
                            setOrderHealthFilter(
                              isPillActive && pill.value !== "ALL" ? "ALL" : pill.value
                            )
                          }
                          className={`rounded-md px-2.5 py-1 font-sans text-[12px] font-semibold transition-all duration-150 ${
                            isPillActive
                              ? pill.value === "clean"
                                ? "bg-[#059669] text-white"
                                : pill.value === "orphan"
                                ? "bg-[#334155] text-white"
                                : "bg-[#4F46E5] text-white"
                              : "text-[#64748B] hover:bg-white hover:text-[#0F172A]"
                          }`}
                        >
                          {pill.label}
                        </button>
                      );
                    })}
                  </div>
                )}

                {hasActiveFilters && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
                    {carrierFilter !== "ALL" && (
                      <button
                        type="button"
                        onClick={() => setCarrierFilter("ALL")}
                        className="inline-flex items-center gap-1 rounded-md border border-[#C7D2FE] bg-[#EEF2FF] px-2 py-0.5 font-medium text-[#4F46E5] hover:bg-[#E0E7FF]"
                      >
                        Carrier: {carrierNameMap.get(carrierFilter) || carrierFilter}
                        <X className="h-3 w-3" />
                      </button>
                    )}
                    {tierFilter !== "ALL" && (
                      <button
                        type="button"
                        onClick={() => setTierFilter("ALL")}
                        className="inline-flex items-center gap-1 rounded-md border border-[#C7D2FE] bg-[#EEF2FF] px-2 py-0.5 font-medium text-[#4F46E5] hover:bg-[#E0E7FF]"
                      >
                        Tier: {tierFilter}
                        <X className="h-3 w-3" />
                      </button>
                    )}
                    {inspectMode === "exceptions" && typeFilter !== "ALL" && (
                      <button
                        type="button"
                        onClick={() => setTypeFilter("ALL")}
                        className="inline-flex items-center gap-1 rounded-md border border-[#C7D2FE] bg-[#EEF2FF] px-2 py-0.5 font-medium text-[#4F46E5] hover:bg-[#E0E7FF]"
                      >
                        Type: {typeFilter}
                        <X className="h-3 w-3" />
                      </button>
                    )}
                    {searchQuery.trim() !== "" && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery("")}
                        className="inline-flex items-center gap-1 rounded-md border border-[#C7D2FE] bg-[#EEF2FF] px-2 py-0.5 font-medium text-[#4F46E5] hover:bg-[#E0E7FF]"
                      >
                        Search: &ldquo;{searchQuery}&rdquo;
                        <X className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={clearAllFilters}
                      className="font-semibold text-[#64748B] underline hover:text-[#0F172A]"
                    >
                      Clear All
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Split Master-Detail Grid */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {/* Left: Scrollable Exception List OR All Orders List */}
              <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white lg:col-span-5">
                <div className="flex items-center justify-between border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-[13px] font-semibold text-[#0F172A]">
                  {inspectMode === "exceptions" ? (
                    <span>
                      Issues Requiring Attention (
                      <span className="font-mono tabular-nums">{exceptions.length}</span>)
                    </span>
                  ) : (
                    <span>
                      All Reconciled Orders (
                      <span className="font-mono tabular-nums">{visibleOrders.length}</span>)
                    </span>
                  )}
                  <span className="text-[12px] font-medium text-[#64748B]">Select row to compare</span>
                </div>

                <div className="max-h-[680px] divide-y divide-[#F1F5F9] overflow-y-auto">
                  {inspectMode === "exceptions" ? (
                    exceptions.length === 0 ? (
                      <div className="p-8 text-center">
                        <p className="text-[13px] font-semibold text-[#0F172A]">
                          No exceptions match your active filters.
                        </p>
                        <button
                          type="button"
                          onClick={clearAllFilters}
                          className="mt-3 rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-[13px] font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
                        >
                          Show All Exceptions
                        </button>
                      </div>
                    ) : (
                      exceptions.map((exc) => {
                        const isSelected = exc.exception_id === selectedExceptionId;
                        const resBadge =
                          RESOLUTION_BADGE_MAP[exc.resolution_status] ?? RESOLUTION_BADGE_MAP.open;
                        return (
                          <button
                            key={exc.exception_id}
                            type="button"
                            onClick={() => setSelectedExceptionId(exc.exception_id)}
                            className={`w-full border-l-[3px] px-4 py-3.5 text-left transition-all duration-150 ${
                              isSelected
                                ? "border-l-[#4F46E5] bg-[#EEF2FF]/75"
                                : "border-l-transparent hover:bg-[#F8FAFC]"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="truncate text-[13px] font-semibold text-[#0F172A]">
                                    {exc.customer_name || "Unmatched ERP"}
                                  </span>
                                  <span className="rounded border border-[#E2E8F0] bg-white px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#334155] tabular-nums">
                                    {exc.order_id}
                                  </span>
                                </div>
                                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                                      EXCEPTION_BADGE_MAP[exc.exception_type] ||
                                      "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]"
                                    }`}
                                  >
                                    {exc.exception_type}
                                  </span>
                                  <span
                                    className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                                      TIER_BADGE_MAP[exc.customer_tier] || TIER_BADGE_MAP.Unknown
                                    }`}
                                  >
                                    {exc.customer_tier}
                                  </span>
                                </div>
                              </div>
                              <span className="shrink-0 font-mono text-[14px] font-bold text-[#E11D48] tabular-nums">
                                {formatUsd(exc.impact_usd)}
                              </span>
                            </div>
                            <p className="mt-2 line-clamp-2 text-[12px] leading-relaxed text-[#64748B]">
                              {exc.summary}
                            </p>
                            <div className="mt-2 flex items-center justify-between text-[11px] text-[#64748B]">
                              <span className="font-medium">{exc.carrier_name}</span>
                              <span className={`rounded-md border px-2 py-0.5 font-semibold ${resBadge.cls}`}>
                                {resBadge.label}
                              </span>
                            </div>
                          </button>
                        );
                      })
                    )
                  ) : visibleOrders.length === 0 ? (
                    <div className="p-8 text-center">
                      <p className="text-[13px] font-semibold text-[#0F172A]">
                        No orders match your active filters.
                      </p>
                      <button
                        type="button"
                        onClick={clearAllFilters}
                        className="mt-3 rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-[13px] font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
                      >
                        Show All Orders
                      </button>
                    </div>
                  ) : (
                    visibleOrders.map((ord) => {
                      const isSelected = ord.order_id === selectedOrderId;
                      const isClean = ord.health_status === "clean";
                      return (
                        <button
                          key={ord.order_id}
                          type="button"
                          onClick={() => setSelectedOrderId(ord.order_id)}
                          className={`w-full border-l-[3px] px-4 py-3.5 text-left transition-all duration-150 ${
                            isSelected
                              ? "border-l-[#4F46E5] bg-[#EEF2FF]/75"
                              : "border-l-transparent hover:bg-[#F8FAFC]"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="truncate text-[13px] font-semibold text-[#0F172A]">
                                  {ord.customer_name || "Unmatched ERP"}
                                </span>
                                <span className="rounded border border-[#E2E8F0] bg-white px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#334155] tabular-nums">
                                  {ord.order_id}
                                </span>
                              </div>
                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                {isClean ? (
                                  <span className="inline-flex rounded-full border border-[#A7F3D0] bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-semibold text-[#059669]">
                                    Clean / Verified
                                  </span>
                                ) : (
                                  ord.exception_types.map((t, i) => (
                                    <span
                                      key={`${ord.order_id}-${t}-${i}`}
                                      className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                                        EXCEPTION_BADGE_MAP[t] ||
                                        "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]"
                                      }`}
                                    >
                                      {t}
                                    </span>
                                  ))
                                )}
                                <span
                                  className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                                    TIER_BADGE_MAP[ord.customer_tier] || TIER_BADGE_MAP.Unknown
                                  }`}
                                >
                                  {ord.customer_tier}
                                </span>
                              </div>
                            </div>
                            <span
                              className={`shrink-0 font-mono text-[14px] font-bold tabular-nums ${
                                isClean ? "text-[#059669]" : "text-[#E11D48]"
                              }`}
                            >
                              {formatUsd(ord.total_impact_usd)}
                            </span>
                          </div>
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#64748B]">
                            <span className="font-mono tabular-nums">
                              Billed {formatUsd(ord.total_invoiced_usd)} vs{" "}
                              {ord.contracted_rate_usd !== null && ord.contracted_rate_usd !== undefined
                                ? formatUsd(ord.contracted_rate_usd)
                                : "—"}
                            </span>
                            <span className="font-mono text-[11px] tabular-nums">
                              {ord.latest_tracking_status || "No scans"}
                            </span>
                          </div>
                          <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#64748B]">
                            <span className="font-medium">{ord.carrier_name}</span>
                            <span className="font-mono tabular-nums">
                              {ord.order_status} · {ord.tracking_count}{" "}
                              {ord.tracking_count === 1 ? "scan" : "scans"} · {ord.invoice_count}{" "}
                              {ord.invoice_count === 1 ? "bill" : "bills"}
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
                  detail={inspectMode === "exceptions" ? detail : null}
                  orderDetail={inspectMode === "orders" ? orderDetail : null}
                  loading={detailLoading}
                  onAction={handleAction}
                />
              </div>
            </div>
          </section>
        )}

        {activeTab === "diagnosis" && (
          <div className="no-print">
            <DiagnosisEmailsTab diagnosis={diagnosis} />
          </div>
        )}

        {activeTab === "quarantine" && (
          <div className="no-print">
            <QuarantineTab items={quarantine} onReplay={handleReplay} />
          </div>
        )}

        {activeTab === "audit" && (
          <div className="no-print">
            <AuditAndRunsTab runs={ingestion_runs} auditLog={audit_log} />
          </div>
        )}

        {activeTab === "handover" && <HandoverPreviewTab summary={summary} />}
      </main>
    </div>
  );
}
