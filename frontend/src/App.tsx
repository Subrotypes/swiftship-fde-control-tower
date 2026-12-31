import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  Calendar,
  CheckCircle2,
  Download,
  History,
  Info,
  MailCheck,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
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
  rerunSeed,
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
  formatShortDate,
  formatUsd,
} from "./utils/format";

type ActiveTab = "overview" | "exceptions" | "diagnosis" | "quarantine" | "audit" | "handover";
type InspectMode = "exceptions" | "orders";
type OrderHealthFilter = "ALL" | "flagged" | "clean" | "orphan";

const TYPE_PILL_FILTERS = [
  { value: "ALL", label: "All" },
  { value: "SLA breach", label: "SLA Breach" },
  { value: "Billing overcharge", label: "Overcharge" },
  { value: "Stalled shipment", label: "Stalled" },
  { value: "Orphan or conflict", label: "Conflict" },
];

const TAB_TITLES: Record<ActiveTab, string> = {
  overview: "Overview & Fixes",
  exceptions: "Exceptions & Side-by-Side Inspector",
  diagnosis: "Root Causes & Emails",
  quarantine: "Quarantine Inbox",
  audit: "Audit & Runs",
  handover: "30-Day Recovery Plan",
};

export default function App() {
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [carrierFilter, setCarrierFilter] = useState("ALL");
  const [tierFilter, setTierFilter] = useState("ALL");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  // Active tab, collapsible sidebar & inspector mode
  const [activeTab, setActiveTab] = useState<ActiveTab>("overview");
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [sidebarExpandedOverride, setSidebarExpandedOverride] = useState<boolean | null>(null);
  const [inspectMode, setInspectMode] = useState<InspectMode>("exceptions");
  const [orderHealthFilter, setOrderHealthFilter] = useState<OrderHealthFilter>("ALL");
  const [selectedExceptionId, setSelectedExceptionId] = useState<string | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ExceptionDetailPayload | null>(null);
  const [orderDetail, setOrderDetail] = useState<OrderDetailPayload | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailRefreshTick, setDetailRefreshTick] = useState(0);

  // Toast banner & action busy state
  const [banner, setBanner] = useState<{ kind: "success" | "info" | "error"; text: string } | null>(null);
  const [busyAction, setBusyAction] = useState<"simulate" | "reset" | "rerun" | null>(null);
  const [syncingFilters, setSyncingFilters] = useState(false);

  const dashboardAbortRef = useRef<AbortController | null>(null);
  const dashboardReqIdRef = useRef(0);
  const detailAbortRef = useRef<AbortController | null>(null);
  const detailReqIdRef = useRef(0);
  const excCacheRef = useRef<Map<string, ExceptionDetailPayload>>(new Map());
  const orderCacheRef = useRef<Map<string, OrderDetailPayload>>(new Map());

  const clearDetailCaches = useCallback(() => {
    excCacheRef.current.clear();
    orderCacheRef.current.clear();
  }, []);

  // Always fetch the full unfiltered workspace dataset once per load/mutation so client-side
  // pills, carrier bars, search, Inspect Slice ->, and Has Issues filter instantaneously without
  // network roundtrips or stale partial arrays.
  const loadDashboard = useCallback(async (keepSelection: boolean = true) => {
    dashboardAbortRef.current?.abort();
    const controller = new AbortController();
    dashboardAbortRef.current = controller;
    const reqId = ++dashboardReqIdRef.current;
    setSyncingFilters(true);
    try {
      setError(null);
      const data = await fetchDashboard(undefined, controller.signal);
      if (reqId !== dashboardReqIdRef.current || controller.signal.aborted) {
        return;
      }
      setDashboard(data);

      const ids = new Set(data.exceptions.map((e) => e.exception_id));
      setSelectedExceptionId((prev) =>
        keepSelection && prev && ids.has(prev) ? prev : data.exceptions[0]?.exception_id ?? null
      );

      const orderIds = new Set((data.orders || []).map((o) => o.order_id));
      setSelectedOrderId((prev) =>
        keepSelection && prev && orderIds.has(prev) ? prev : data.orders?.[0]?.order_id ?? null
      );
    } catch (err: any) {
      if (err?.name === "AbortError" || controller.signal.aborted) {
        return;
      }
      setError(err?.message || "Failed to load dashboard");
    } finally {
      if (reqId === dashboardReqIdRef.current) {
        setLoading(false);
        setSyncingFilters(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadDashboard(true);
    return () => {
      dashboardAbortRef.current?.abort();
    };
  }, [loadDashboard]);

  const activeTypeTokens = useMemo(
    () =>
      typeFilter === "ALL"
        ? []
        : typeFilter
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean),
    [typeFilter]
  );

  // Instant synchronous client-side safety filtering so tightening filters (e.g. 5 -> 0) never lags behind API roundtrips
  const displayedExceptions = useMemo(() => {
    const raw = dashboard?.exceptions ?? [];
    const q = searchQuery.trim().toLowerCase();
    return raw.filter((exc) => {
      if (carrierFilter !== "ALL" && exc.carrier_code !== carrierFilter) return false;
      if (tierFilter !== "ALL" && exc.customer_tier !== tierFilter) return false;
      if (activeTypeTokens.length > 0 && !activeTypeTokens.includes(exc.exception_type)) return false;
      if (q) {
        const hay = [
          exc.order_id,
          exc.summary,
          exc.customer_name || "",
          exc.carrier_name,
          exc.carrier_code,
          exc.exception_type,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [dashboard, carrierFilter, tierFilter, activeTypeTokens, searchQuery]);

  const displayedOrders = useMemo(() => {
    const raw = dashboard?.orders ?? [];
    const q = searchQuery.trim().toLowerCase();
    return raw.filter((ord) => {
      if (carrierFilter !== "ALL" && ord.carrier_code !== carrierFilter) return false;
      if (tierFilter !== "ALL" && ord.customer_tier !== tierFilter) return false;
      if (q) {
        const hay = [
          ord.order_id,
          ord.customer_name || "",
          ord.carrier_name,
          ord.carrier_code,
          ord.latest_tracking_status || "",
          ord.exception_types.join(" "),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [dashboard, carrierFilter, tierFilter, searchQuery]);

  const visibleOrders = useMemo(() => {
    if (orderHealthFilter === "ALL") return displayedOrders;
    if (orderHealthFilter === "orphan") return displayedOrders.filter((o) => !o.in_erp);
    return displayedOrders.filter((o) => o.health_status === orderHealthFilter);
  }, [displayedOrders, orderHealthFilter]);

  const effectiveExceptionId = useMemo(() => {
    if (displayedExceptions.length === 0) return null;
    if (selectedExceptionId && displayedExceptions.some((e) => e.exception_id === selectedExceptionId)) {
      return selectedExceptionId;
    }
    return displayedExceptions[0].exception_id;
  }, [displayedExceptions, selectedExceptionId]);

  const effectiveOrderId = useMemo(() => {
    if (visibleOrders.length === 0) return null;
    if (selectedOrderId && visibleOrders.some((o) => o.order_id === selectedOrderId)) {
      return selectedOrderId;
    }
    return visibleOrders[0].order_id;
  }, [visibleOrders, selectedOrderId]);

  // Keep inspector selection valid across filter/mode transitions so zombie selections are impossible
  useEffect(() => {
    if (!dashboard) return;
    if (inspectMode === "orders") {
      if (effectiveOrderId !== selectedOrderId) {
        setSelectedOrderId(effectiveOrderId);
      }
      if (!effectiveOrderId) {
        setOrderDetail(null);
        setDetailLoading(false);
      }
    } else if (inspectMode === "exceptions") {
      if (effectiveExceptionId !== selectedExceptionId) {
        setSelectedExceptionId(effectiveExceptionId);
      }
      if (!effectiveExceptionId) {
        setDetail(null);
        setDetailLoading(false);
      }
    }
  }, [dashboard, inspectMode, effectiveOrderId, effectiveExceptionId, selectedOrderId, selectedExceptionId]);

  useEffect(() => {
    if (inspectMode !== "exceptions") return;
    detailAbortRef.current?.abort();
    if (!effectiveExceptionId || displayedExceptions.length === 0) {
      setDetail(null);
      setDetailLoading(false);
      return;
    }
    const cached = excCacheRef.current.get(effectiveExceptionId);
    if (cached) {
      setDetail(cached);
      setDetailLoading(false);
      return;
    }
    const controller = new AbortController();
    detailAbortRef.current = controller;
    const reqId = ++detailReqIdRef.current;
    setDetail(null);
    setDetailLoading(true);
    fetchExceptionDetail(effectiveExceptionId, controller.signal)
      .then((res) => {
        if (reqId === detailReqIdRef.current && !controller.signal.aborted) {
          excCacheRef.current.set(effectiveExceptionId, res);
          setDetail(res);
        }
      })
      .catch((err: any) => {
        if (err?.name === "AbortError" || controller.signal.aborted) return;
        if (reqId === detailReqIdRef.current) setDetail(null);
      })
      .finally(() => {
        if (reqId === detailReqIdRef.current && !controller.signal.aborted) {
          setDetailLoading(false);
        }
      });
    return () => {
      controller.abort();
    };
  }, [effectiveExceptionId, inspectMode, detailRefreshTick]);

  useEffect(() => {
    if (inspectMode !== "orders") return;
    detailAbortRef.current?.abort();
    if (!effectiveOrderId || visibleOrders.length === 0) {
      setOrderDetail(null);
      setDetailLoading(false);
      return;
    }
    const cached = orderCacheRef.current.get(effectiveOrderId);
    if (cached) {
      setOrderDetail(cached);
      setDetailLoading(false);
      return;
    }
    const controller = new AbortController();
    detailAbortRef.current = controller;
    const reqId = ++detailReqIdRef.current;
    setOrderDetail(null);
    setDetailLoading(true);
    fetchOrderDetail(effectiveOrderId, controller.signal)
      .then((res) => {
        if (reqId === detailReqIdRef.current && !controller.signal.aborted) {
          orderCacheRef.current.set(effectiveOrderId, res);
          setOrderDetail(res);
        }
      })
      .catch((err: any) => {
        if (err?.name === "AbortError" || controller.signal.aborted) return;
        if (reqId === detailReqIdRef.current) setOrderDetail(null);
      })
      .finally(() => {
        if (reqId === detailReqIdRef.current && !controller.signal.aborted) {
          setDetailLoading(false);
        }
      });
    return () => {
      controller.abort();
    };
  }, [effectiveOrderId, inspectMode, detailRefreshTick]);

  const handleAction = async (
    exceptionId: string,
    action: "Approve Dispute" | "Mark Resolved" | "Escalate" | "Reopen",
    note: string
  ) => {
    const res = await postExceptionAction(exceptionId, action, note);
    if (res.unchanged) {
      setBanner({
        kind: "info",
        text: `${exceptionId} is already ${res.resolution_status} — no duplicate Audit Log entry created.`,
      });
      return;
    }
    setBanner({
      kind: "success",
      text: `${action} saved to Audit Log (${exceptionId} → ${res.resolution_status}).`,
    });
    detailAbortRef.current?.abort();
    dashboardAbortRef.current?.abort();
    const actionReqId = ++detailReqIdRef.current;
    const dashReqId = ++dashboardReqIdRef.current;
    clearDetailCaches();

    if (inspectMode === "orders" && effectiveOrderId) {
      const [freshDash, updatedOrder] = await Promise.all([
        fetchDashboard(),
        fetchOrderDetail(effectiveOrderId),
      ]);
      if (dashReqId === dashboardReqIdRef.current) {
        setDashboard(freshDash);
      }
      if (actionReqId === detailReqIdRef.current) {
        orderCacheRef.current.set(effectiveOrderId, updatedOrder);
        setOrderDetail(updatedOrder);
      }
    } else {
      const [freshDash, updatedDetail] = await Promise.all([
        fetchDashboard(),
        fetchExceptionDetail(exceptionId),
      ]);
      if (dashReqId === dashboardReqIdRef.current) {
        setDashboard(freshDash);
      }
      if (actionReqId === detailReqIdRef.current) {
        excCacheRef.current.set(exceptionId, updatedDetail);
        setSelectedExceptionId(exceptionId);
        setDetail(updatedDetail);
      }
    }
  };

  const handleReplay = async (quarantineId: string, editedPayload: Record<string, any>) => {
    const res = await replayQuarantine(quarantineId, editedPayload);
    setBanner({
      kind: "success",
      text: `Replayed ${res.record_key} cleanly (${res.status}) and updated all dollar figures.`,
    });
    clearDetailCaches();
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
      const deltaMsg = res.delta_summary?.explanation ? ` ${res.delta_summary.explanation}` : "";
      setBanner({
        kind: "info",
        text: `Live Dirty Feed #${res.batch_seq} processed: auto-mapped ${mapCount} renamed ${
          mapCount === 1 ? "column" : "columns"
        }, skipped ${dupCount} duplicate ${dupCount === 1 ? "scan" : "scans"}, quarantined ${qCount} invalid ${
          qCount === 1 ? "row" : "rows"
        }, added ${res.new_order_id}.${deltaMsg}`,
      });
      clearDetailCaches();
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
      clearDetailCaches();
      await loadDashboard(false);
      setDetailRefreshTick((t) => t + 1);
    } finally {
      setBusyAction(null);
    }
  };

  const handleRerunSeed = async () => {
    setBusyAction("rerun");
    try {
      const res = await rerunSeed();
      clearDetailCaches();
      await loadDashboard(true);
      setDetailRefreshTick((t) => t + 1);
      setBanner({
        kind: "success",
        text: `Idempotency Verified: Re-loaded seed batch → +${res.added.erp} orders, +${res.added.tracking} tracking events, +${res.added.billing} invoices added, +${res.added.new_quarantined} quarantine duplicates (${res.duplicates_skipped.total} duplicates safely skipped). Total $ at Risk unchanged (${formatUsd(
          res.total_at_risk_after_usd
        )}).`,
      });
    } catch (err: any) {
      setBanner({ kind: "error", text: err?.message || "Failed to verify idempotent seed re-run" });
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

  const selectCarrierSlice = (code: string) => {
    setCarrierFilter(code);
    setTypeFilter("ALL");
    setTierFilter("ALL");
    setOrderHealthFilter("ALL");
    setSearchQuery("");
    setInspectMode("exceptions");
    setActiveTab("exceptions");
    setSidebarExpandedOverride(null);
  };

  const selectTypeSlice = (excType: string) => {
    setCarrierFilter("ALL");
    setTierFilter("ALL");
    setOrderHealthFilter("ALL");
    setSearchQuery("");
    setTypeFilter(excType);
    setInspectMode("exceptions");
    setActiveTab("exceptions");
    setSidebarExpandedOverride(null);
  };

  if (loading && !dashboard) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC]">
        <div className="flex items-center gap-3 rounded-[10px] border border-[#E2E8F0] bg-white px-5 py-3.5">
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
        <div className="max-w-md rounded-[10px] border border-[#FECDD3] bg-white p-6 text-center">
          <AlertTriangle className="mx-auto h-7 w-7 text-[#E11D48]" />
          <h1 className="mt-2.5 text-[15px] font-semibold text-[#0F172A]">Unable to load dashboard</h1>
          <p className="mt-1 text-[13px] text-[#64748B]">{error}</p>
          <button
            type="button"
            onClick={() => void loadDashboard(false)}
            className="mt-4 rounded-[6px] bg-[#0B1120] px-4 py-2 text-[13px] font-semibold text-white hover:opacity-90"
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }

  const { summary, quarantine, diagnosis, audit_log, ingestion_runs, filter_options } = dashboard;
  const pendingQuarantine = quarantine.filter((q) => q.status === "pending").length;
  const flaggedOrdersCount = displayedOrders.filter((o) => o.health_status === "flagged").length;
  const cleanOrdersCount = displayedOrders.filter((o) => o.health_status === "clean").length;
  const orphanOrdersCount = displayedOrders.filter((o) => !o.in_erp).length;
  const totalExceptionsCount =
    summary.kpis.total_exceptions ?? summary.kpis.total_exceptions_count;
  const totalReconciledOrders =
    summary.kpis.total_reconciled_orders ??
    summary.cumulative_funnel?.orders_reconciled ??
    summary.funnel?.orders_reconciled ??
    summary.kpis.total_orders_count + (summary.kpis.orphan_orders_count ?? 0);

  const hasActiveFilters =
    carrierFilter !== "ALL" ||
    tierFilter !== "ALL" ||
    (inspectMode === "exceptions" ? activeTypeTokens.length > 0 : orderHealthFilter !== "ALL") ||
    searchQuery.trim() !== "";
  const carrierNameMap = new Map(filter_options.carriers.map((c) => [c.code, c.name]));

  // Strict synchronous invariant: Inspector MUST NEVER render an exception/order outside the active filtered list
  const resolvedExceptionDetail =
    inspectMode === "exceptions" && effectiveExceptionId
      ? detail?.exception.exception_id === effectiveExceptionId
        ? detail
        : excCacheRef.current.get(effectiveExceptionId) ?? null
      : null;
  const validDetail =
    resolvedExceptionDetail &&
    displayedExceptions.some((e) => e.exception_id === resolvedExceptionDetail.exception.exception_id)
      ? resolvedExceptionDetail
      : null;

  const resolvedOrderDetail =
    inspectMode === "orders" && effectiveOrderId
      ? orderDetail?.order_id === effectiveOrderId
        ? orderDetail
        : orderCacheRef.current.get(effectiveOrderId) ?? null
      : null;
  const validOrderDetail =
    resolvedOrderDetail && visibleOrders.some((o) => o.order_id === resolvedOrderDetail.order_id)
      ? resolvedOrderDetail
      : null;

  const isSidebarCollapsed =
    sidebarExpandedOverride !== null ? !sidebarExpandedOverride : activeTab === "exceptions";

  const switchInspectMode = (mode: InspectMode) => {
    if (mode === inspectMode) return;
    if (mode === "orders") {
      setInspectMode("orders");
      setTypeFilter("ALL");
      const currentOrd = detail?.exception?.order_id;
      const targetOrd =
        currentOrd && visibleOrders.some((o) => o.order_id === currentOrd)
          ? currentOrd
          : visibleOrders[0]?.order_id ?? null;
      setSelectedOrderId(targetOrd);
      if (targetOrd && orderCacheRef.current.has(targetOrd)) {
        setOrderDetail(orderCacheRef.current.get(targetOrd)!);
        setDetailLoading(false);
      } else if (!targetOrd) {
        setOrderDetail(null);
        setDetailLoading(false);
      }
    } else {
      setInspectMode("exceptions");
      const currentOrd = orderDetail?.order_id;
      const matchingExc = currentOrd
        ? displayedExceptions.find((e) => e.order_id === currentOrd)
        : undefined;
      const targetExcId = matchingExc?.exception_id ?? displayedExceptions[0]?.exception_id ?? null;
      setSelectedExceptionId(targetExcId);
      if (targetExcId && excCacheRef.current.has(targetExcId)) {
        setDetail(excCacheRef.current.get(targetExcId)!);
        setDetailLoading(false);
      } else if (!targetExcId) {
        setDetail(null);
        setDetailLoading(false);
      }
    }
  };

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    badge?: number;
    badgeAlert?: boolean;
    icon: typeof BarChart3;
  }> = [
    { id: "overview", label: "Overview & Fixes", icon: BarChart3 },
    { id: "exceptions", label: "Exceptions", badge: totalExceptionsCount, icon: AlertCircle },
    { id: "diagnosis", label: "Root Causes & Emails", icon: MailCheck },
    {
      id: "quarantine",
      label: "Quarantine",
      badge: pendingQuarantine,
      badgeAlert: pendingQuarantine > 0,
      icon: ShieldAlert,
    },
    { id: "audit", label: "Audit & Runs", badge: audit_log.length, icon: History },
    { id: "handover", label: "30-Day Plan", icon: Calendar },
  ];

  const handleNavClick = (id: ActiveTab) => {
    setActiveTab(id);
    setSidebarExpandedOverride(null);
    setMobileSidebarOpen(false);
  };

  return (
    <div className="print-shell flex min-h-screen bg-[#F8FAFC] text-[#0F172A] print:m-0 print:block print:h-auto print:min-h-0 print:overflow-visible print:bg-white print:p-0">
      {/* Mobile Drawer Backdrop */}
      {mobileSidebarOpen && (
        <button
          type="button"
          aria-label="Close navigation menu"
          onClick={() => setMobileSidebarOpen(false)}
          className="no-print print:hidden fixed inset-0 z-40 bg-[#0B1120]/50 lg:hidden"
        />
      )}

      {/* Left Obsidian Sidebar (auto-collapses to 64px icon rail on Exceptions & Inspector; 220px elsewhere) */}
      <aside
        aria-label="Primary Sidebar"
        className={`no-print print:hidden fixed inset-y-0 left-0 z-50 flex w-[220px] shrink-0 flex-col justify-between border-r border-[#1E293B] bg-[#0B1120] text-[#F8FAFC] transition-all duration-150 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 lg:transform-none ${
          isSidebarCollapsed ? "lg:w-[64px]" : "lg:w-[220px]"
        } ${mobileSidebarOpen ? "translate-x-0" : "-translate-x-full"}`}
      >
        <div className={`flex flex-col gap-5 ${isSidebarCollapsed ? "p-2.5 lg:items-center" : "p-4"}`}>
          {/* Brand + Glowing Verified Math Status + Expand/Collapse Rail Toggle */}
          <div className="flex flex-col gap-3">
            <div className={`flex items-center ${isSidebarCollapsed ? "flex-col gap-2" : "justify-between gap-2 px-1"}`}>
              <div className="flex items-center gap-2.5">
                <div
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] bg-[#4F46E5] text-white"
                  title="SwiftShip Control Tower"
                >
                  <svg viewBox="0 0 16 16" fill="none" className="h-4 w-4" aria-hidden="true">
                    <path
                      d="M2.5 4.5L8 1.5L13.5 4.5V11.5L8 14.5L2.5 11.5V4.5Z"
                      stroke="#FFFFFF"
                      strokeWidth="1.5"
                      strokeLinejoin="round"
                    />
                    <path d="M2.5 4.5L8 7.5L13.5 4.5" stroke="#FFFFFF" strokeWidth="1.5" strokeLinejoin="round" />
                    <path d="M8 7.5V14.5" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                </div>
                {!isSidebarCollapsed && (
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold leading-tight text-[#F8FAFC]">SwiftShip</div>
                    <div className="text-[11px] font-medium text-[#94A3B8]">Control Tower</div>
                  </div>
                )}
              </div>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileSidebarOpen(false)}
                className="rounded p-1 text-[#94A3B8] hover:bg-[#1E293B] hover:text-white lg:hidden"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label={isSidebarCollapsed ? "Expand sidebar" : "Collapse sidebar to icon rail"}
                title={isSidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
                onClick={() => setSidebarExpandedOverride(isSidebarCollapsed)}
                className="hidden rounded p-1 text-[#94A3B8] hover:bg-[#1E293B] hover:text-white lg:inline-flex"
              >
                {isSidebarCollapsed ? (
                  <PanelLeftOpen className="h-4 w-4" />
                ) : (
                  <PanelLeftClose className="h-4 w-4" />
                )}
              </button>
            </div>

            {!isSidebarCollapsed ? (
              <div
                role="status"
                title={`Deterministic SQLite reconciliation · Snapshot ${formatShortDate(summary.as_of_utc)}`}
                className="inline-flex items-center gap-2 self-start rounded-full border border-[#059669]/40 bg-[#059669]/15 px-2.5 py-1 text-[12px] font-medium text-[#6EE7B7]"
              >
                <span className="h-2 w-2 rounded-full bg-[#10B981] shadow-[0_0_8px_#10B981]" />
                <span>Verified Math</span>
              </div>
            ) : (
              <div
                role="status"
                title={`Verified Math · Snapshot ${formatShortDate(summary.as_of_utc)}`}
                className="hidden h-7 w-7 items-center justify-center rounded-full border border-[#059669]/40 bg-[#059669]/15 lg:flex"
              >
                <span className="h-2 w-2 rounded-full bg-[#10B981] shadow-[0_0_8px_#10B981]" />
              </div>
            )}
          </div>

          {/* 6 Navigation Links */}
          <nav aria-label="Primary navigation" className="flex w-full flex-col gap-1">
            {navItems.map(({ id, label, badge, badgeAlert, icon: Icon }) => {
              const isActive = activeTab === id;
              const tooltipLabel = badge !== undefined ? `${label} (${badge})` : label;
              return (
                <button
                  key={id}
                  type="button"
                  title={tooltipLabel}
                  aria-label={tooltipLabel}
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => handleNavClick(id)}
                  className={`relative flex w-full items-center rounded-[6px] text-[13px] font-medium transition-colors duration-150 ${
                    isSidebarCollapsed
                      ? "justify-center px-2 py-2.5"
                      : "justify-between gap-2 px-2.5 py-2 text-left"
                  } ${
                    isActive
                      ? "bg-[#4F46E5] text-white"
                      : "text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#F8FAFC]"
                  }`}
                >
                  {isSidebarCollapsed ? (
                    <>
                      <Icon className="h-4 w-4 shrink-0" />
                      {badge !== undefined && badge > 0 && (
                        <span
                          className={`absolute top-1 right-1 rounded-full px-1 font-mono text-[9px] leading-tight font-bold tabular-nums ${
                            isActive
                              ? "bg-[#0B1120]/70 text-white"
                              : badgeAlert
                              ? "bg-[#D97706] text-white"
                              : "bg-[#334155] text-[#F8FAFC]"
                          }`}
                        >
                          {badge}
                        </span>
                      )}
                    </>
                  ) : (
                    <>
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{label}</span>
                      </span>
                      {badge !== undefined && (
                        <span
                          className={`inline-flex shrink-0 items-center justify-center rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                            isActive
                              ? "bg-[#0B1120]/45 text-white"
                              : badgeAlert
                              ? "bg-[#D97706]/25 text-[#FCD34D]"
                              : "bg-[#1E293B] text-[#E2E8F0]"
                          }`}
                        >
                          {badge}
                        </span>
                      )}
                    </>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Sidebar Bottom Sync Footer */}
        {!isSidebarCollapsed && (
          <div className="flex flex-col gap-1 border-t border-[#1E293B] p-4">
            <span className="text-[11px] font-medium text-[#94A3B8]">Last Ledger Sync</span>
            <span className="font-mono text-[12px] font-medium whitespace-nowrap text-[#F8FAFC] tabular-nums">
              {formatShortDate(summary.as_of_utc)}
            </span>
          </div>
        )}
      </aside>

      {/* Main Workspace Column */}
      <div className="flex min-w-0 flex-1 flex-col print:m-0 print:block print:h-auto print:min-h-0 print:overflow-visible print:bg-white print:p-0">
        {/* Slim 56px Top Bar */}
        <header className="no-print print:hidden sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[#E2E8F0] bg-white px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileSidebarOpen(true)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] border border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC] lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="truncate text-[16px] font-semibold text-[#0F172A] sm:text-[18px]">
              {TAB_TITLES[activeTab]}
            </h1>
            <span className="hidden rounded-[6px] border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 font-mono text-[12px] whitespace-nowrap text-[#64748B] tabular-nums md:inline-block">
              {summary.kpis.total_orders_count}{" "}
              {summary.kpis.total_orders_count === 1 ? "ERP Order" : "ERP Orders"}
              {Boolean(summary.kpis.orphan_orders_count)
                ? ` · ${summary.kpis.orphan_orders_count} ${
                    summary.kpis.orphan_orders_count === 1 ? "Orphan" : "Orphans"
                  }`
                : ""}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <a
              href="/api/export/exceptions.csv"
              className="inline-flex items-center gap-1.5 rounded-[6px] border border-[#E2E8F0] bg-white px-3 py-1.5 text-[13px] font-medium text-[#0F172A] transition-colors duration-150 hover:border-[#CBD5E1] hover:bg-[#F1F5F9]"
            >
              <Download className="h-3.5 w-3.5 text-[#64748B]" />
              <span className="hidden sm:inline">Export CSV</span>
            </a>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 rounded-[6px] border border-[#E2E8F0] bg-white px-3 py-1.5 text-[13px] font-medium text-[#0F172A] transition-colors duration-150 hover:border-[#CBD5E1] hover:bg-[#F1F5F9] disabled:opacity-60"
            >
              {busyAction === "reset" ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#64748B]" />
              ) : (
                <RotateCcw className="h-3.5 w-3.5 text-[#64748B]" />
              )}
              <span className="hidden sm:inline">{busyAction === "reset" ? "Resetting…" : "Reset Seed"}</span>
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleSimulateDirty}
              className="inline-flex items-center gap-1.5 rounded-[6px] bg-[#6366F1] px-3.5 py-1.5 text-[13px] font-semibold text-white transition-colors duration-150 hover:bg-[#4F46E5] disabled:opacity-60"
            >
              {busyAction === "simulate" ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Zap className="h-3.5 w-3.5" />
              )}
              <span>{busyAction === "simulate" ? "Simulating…" : "Simulate Dirty Feed"}</span>
            </button>
          </div>
        </header>

        {/* Compact 40px Live Summary Ribbon (Shown on ALL non-Overview tabs) */}
        {activeTab !== "overview" && (
          <div className="no-print print:hidden flex min-h-[40px] flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] bg-[#F1F5F9] px-4 py-2 text-[12px] sm:px-6">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setActiveTab("overview");
                  setSidebarExpandedOverride(null);
                }}
                className="inline-flex items-center gap-1.5 font-medium text-[#0F172A] hover:text-[#4F46E5]"
              >
                <span className="h-2 w-2 rounded-full bg-[#E11D48]" />
                <span className="font-mono font-semibold tabular-nums">
                  {formatUsd(summary.kpis.total_at_risk_usd)}
                </span>
                <span className="text-[#475569]">at Risk</span>
              </button>
              <span className="text-[#CBD5E1]" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                onClick={() => selectTypeSlice("SLA breach")}
                className="inline-flex items-center gap-1.5 font-medium text-[#0F172A] hover:text-[#4F46E5]"
              >
                <span className="font-mono font-semibold tabular-nums">
                  {summary.kpis.sla_breach_rate_pct.toFixed(1)}%
                </span>
                <span className="text-[#475569]">SLA Breach</span>
              </button>
              <span className="text-[#CBD5E1]" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                onClick={() => selectTypeSlice("Billing overcharge")}
                className="inline-flex items-center gap-1.5 font-medium text-[#0F172A] hover:text-[#4F46E5]"
              >
                <span className="h-2 w-2 rounded-full bg-[#D97706]" />
                <span className="font-mono font-semibold tabular-nums">
                  {formatUsd(summary.kpis.overcharges_found_usd)}
                </span>
                <span className="text-[#475569]">Overcharges</span>
              </button>
              <span className="text-[#CBD5E1]" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                onClick={() => {
                  setActiveTab("quarantine");
                  setSidebarExpandedOverride(null);
                }}
                className="inline-flex items-center gap-1.5 font-medium text-[#0F172A] hover:text-[#4F46E5]"
              >
                <span className="font-mono font-semibold tabular-nums">
                  {summary.kpis.quarantined_records_count}
                </span>
                <span className="text-[#475569]">Quarantined</span>
              </button>
            </div>
            <span className="hidden font-mono text-[11px] text-[#64748B] tabular-nums xl:inline">
              3-Way ERP · Carrier · Ledger Sync Active
            </span>
          </div>
        )}

        {/* Main Workspace Canvas */}
        <main
          className={`flex-1 ${
            activeTab === "exceptions" ? "p-4 sm:px-5 sm:py-4" : "p-4 sm:p-6"
          } print:m-0 print:block print:h-auto print:min-h-0 print:overflow-visible print:bg-white print:p-0`}
        >
          {/* Live Feedback Banner */}
          {banner && (
            <div
              className={`no-print print:hidden mb-5 flex items-center justify-between gap-3 rounded-[8px] border px-4 py-2.5 text-[13px] font-medium ${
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
                <span>{banner.text}</span>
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

          {/* Tab 1: Overview & Fixes (Full 4-KPI Strip + 2-Col Analytics + 3-Col Fixes) */}
          {activeTab === "overview" && (
            <div className="no-print print:hidden flex flex-col gap-5">
              <KpiStrip
                kpis={summary.kpis}
                activeTypeFilter={typeFilter}
                onJumpToQuarantine={() => {
                  setActiveTab("quarantine");
                  setSidebarExpandedOverride(null);
                }}
                onFilterType={selectTypeSlice}
              />
              <AnalyticsAndFixes
                byCarrier={summary.by_carrier}
                byType={summary.by_exception_type}
                top3Fixes={summary.top_3_fixes}
                valuationRules={summary.valuation_rules}
                activeCarrier={carrierFilter}
                activeType={typeFilter}
                onFilterCarrier={selectCarrierSlice}
                onFilterType={selectTypeSlice}
              />
            </div>
          )}

          {/* Tab 2: Exceptions & Spacious Side-by-Side Inspector */}
          {activeTab === "exceptions" && (
            <section className="no-print flex flex-col gap-4">
              {/* Filter Bar */}
              <div className="flex flex-col gap-2.5 rounded-[10px] border border-[#E2E8F0] bg-white p-3.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  {/* Exceptions vs All Orders Mode Switcher */}
                  <div
                    role="tablist"
                    aria-label="Inspection View Mode"
                    className="inline-flex shrink-0 items-center rounded-[6px] border border-[#E2E8F0] bg-[#F1F5F9] p-0.5"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={inspectMode === "exceptions"}
                      onClick={() => switchInspectMode("exceptions")}
                      className={`inline-flex items-center gap-1.5 rounded-[5px] px-2.5 py-1 text-[12px] font-semibold transition-colors duration-150 ${
                        inspectMode === "exceptions"
                          ? "bg-[#0B1120] text-white"
                          : "text-[#475569] hover:text-[#0F172A]"
                      }`}
                    >
                      <span>Exceptions</span>
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[11px] tabular-nums ${
                          inspectMode === "exceptions"
                            ? "bg-white/20 text-white"
                            : "bg-white text-[#475569]"
                        }`}
                      >
                        {totalExceptionsCount}
                      </span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={inspectMode === "orders"}
                      onClick={() => switchInspectMode("orders")}
                      className={`inline-flex items-center gap-1.5 rounded-[5px] px-2.5 py-1 text-[12px] font-semibold transition-colors duration-150 ${
                        inspectMode === "orders"
                          ? "bg-[#4F46E5] text-white"
                          : "text-[#475569] hover:text-[#0F172A]"
                      }`}
                    >
                      <span>All Orders</span>
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[11px] tabular-nums ${
                          inspectMode === "orders"
                            ? "bg-white/20 text-white"
                            : "bg-white text-[#475569]"
                        }`}
                      >
                        {totalReconciledOrders}
                      </span>
                    </button>
                  </div>

                  <div className="relative min-w-[200px] flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search customer, Order ID, carrier, or issue…"
                      className="w-full rounded-[6px] border border-[#CBD5E1] bg-[#F8FAFC] py-1.5 pr-3 pl-8 text-[13px] text-[#0F172A] placeholder:text-[#64748B] focus:border-[#4F46E5] focus:bg-white focus:ring-1 focus:ring-[#4F46E5] focus:outline-none"
                    />
                  </div>

                  <select
                    value={carrierFilter}
                    onChange={(e) => setCarrierFilter(e.target.value)}
                    aria-label="Filter by Carrier"
                    className="rounded-[6px] border border-[#CBD5E1] bg-white px-3 py-1.5 text-[13px] font-medium text-[#0F172A] focus:border-[#4F46E5] focus:outline-none"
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
                    className="rounded-[6px] border border-[#CBD5E1] bg-white px-3 py-1.5 text-[13px] font-medium text-[#0F172A] focus:border-[#4F46E5] focus:outline-none"
                  >
                    <option value="ALL">All Tiers</option>
                    {filter_options.tiers.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Sub-filter Pills */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#F1F5F9] pt-2.5">
                  {inspectMode === "exceptions" ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {TYPE_PILL_FILTERS.map((pill) => {
                        const isPillActive = typeFilter === pill.value;
                        return (
                          <button
                            key={pill.value}
                            type="button"
                            onClick={() =>
                              setTypeFilter(isPillActive && pill.value !== "ALL" ? "ALL" : pill.value)
                            }
                            className={`rounded-[6px] border px-2.5 py-1 text-[12px] font-semibold transition-colors duration-150 ${
                              isPillActive
                                ? "border-[#0B1120] bg-[#0B1120] text-white"
                                : "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:border-[#CBD5E1] hover:bg-white hover:text-[#0F172A]"
                            }`}
                          >
                            {pill.label}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[
                        { value: "ALL" as const, label: `All Orders (${displayedOrders.length})` },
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
                            className={`rounded-[6px] border px-2.5 py-1 text-[12px] font-semibold transition-colors duration-150 ${
                              isPillActive
                                ? pill.value === "clean"
                                  ? "border-[#059669] bg-[#059669] text-white"
                                  : pill.value === "orphan"
                                  ? "border-[#334155] bg-[#334155] text-white"
                                  : "border-[#4F46E5] bg-[#4F46E5] text-white"
                                : "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:border-[#CBD5E1] hover:bg-white hover:text-[#0F172A]"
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
                          className="inline-flex items-center gap-1 rounded-[6px] border border-[#C7D2FE] bg-[#EEF2FF] px-2 py-0.5 font-medium text-[#4F46E5]"
                        >
                          <span>{carrierNameMap.get(carrierFilter) || carrierFilter}</span>
                          <X className="h-3 w-3" />
                        </button>
                      )}
                      {tierFilter !== "ALL" && (
                        <button
                          type="button"
                          onClick={() => setTierFilter("ALL")}
                          className="inline-flex items-center gap-1 rounded-[6px] border border-[#C7D2FE] bg-[#EEF2FF] px-2 py-0.5 font-medium text-[#4F46E5]"
                        >
                          <span>{tierFilter}</span>
                          <X className="h-3 w-3" />
                        </button>
                      )}
                      {inspectMode === "exceptions" &&
                        activeTypeTokens.map((tok) => (
                          <button
                            key={tok}
                            type="button"
                            onClick={() => {
                              const remaining = activeTypeTokens.filter((item) => item !== tok);
                              setTypeFilter(remaining.length > 0 ? remaining.join(",") : "ALL");
                            }}
                            className="inline-flex items-center gap-1 rounded-[6px] border border-[#C7D2FE] bg-[#EEF2FF] px-2 py-0.5 font-medium text-[#4F46E5]"
                          >
                            <span>{tok}</span>
                            <X className="h-3 w-3" />
                          </button>
                        ))}
                      {searchQuery.trim() !== "" && (
                        <button
                          type="button"
                          onClick={() => setSearchQuery("")}
                          className="inline-flex items-center gap-1 rounded-[6px] border border-[#C7D2FE] bg-[#EEF2FF] px-2 py-0.5 font-medium text-[#4F46E5]"
                        >
                          <span>&ldquo;{searchQuery}&rdquo;</span>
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

              {/* Split Layout: Compact 276-288px Left Queue + >=900px Spacious Right Inspector */}
              <div className="flex flex-col items-start gap-3.5 lg:flex-row">
                {/* Compact Left Queue */}
                <div className="w-full shrink-0 overflow-hidden rounded-[10px] border border-[#E2E8F0] bg-white lg:w-[276px] xl:w-[288px]">
                  <div className="flex items-center justify-between border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 text-[12px] font-semibold text-[#0F172A]">
                    <span>
                      {inspectMode === "exceptions" ? "Exceptions Queue" : "All Reconciled Orders"} (
                      <span className="font-mono tabular-nums">
                        {inspectMode === "exceptions" ? displayedExceptions.length : visibleOrders.length}
                      </span>
                      )
                    </span>
                    <span className="font-normal text-[#64748B]">
                      {syncingFilters ? "Filtering…" : "Click to inspect"}
                    </span>
                  </div>

                  <div className="max-h-[680px] space-y-2 overflow-y-auto p-2.5">
                    {inspectMode === "exceptions" ? (
                      displayedExceptions.length === 0 ? (
                        <div className="p-6 text-center">
                          <p className="text-[13px] font-semibold text-[#0F172A]">
                            No exceptions match your filters.
                          </p>
                          <button
                            type="button"
                            onClick={clearAllFilters}
                            className="mt-3 rounded-[6px] border border-[#CBD5E1] bg-white px-3 py-1.5 text-[12px] font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
                          >
                            Show All Exceptions
                          </button>
                        </div>
                      ) : (
                        displayedExceptions.map((exc) => {
                          const isSelected = exc.exception_id === effectiveExceptionId;
                          const resBadge =
                            RESOLUTION_BADGE_MAP[exc.resolution_status] ?? RESOLUTION_BADGE_MAP.open;
                          return (
                            <button
                              key={exc.exception_id}
                              type="button"
                              onClick={() => setSelectedExceptionId(exc.exception_id)}
                              className={`flex w-full flex-col gap-1.5 rounded-[8px] border p-3 text-left transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5] ${
                                isSelected
                                  ? "border-[#4F46E5] bg-[#EEF2FF]/60"
                                  : "border-[#E2E8F0] bg-white hover:border-[#CBD5E1] hover:bg-[#F8FAFC]"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate text-[13px] font-semibold text-[#0F172A]">
                                  {exc.customer_name ||
                                    (exc.order_status ? `Order ${exc.order_id}` : "Unmatched ERP (Orphan)")}
                                </span>
                                <span className="shrink-0 font-mono text-[13px] font-bold text-[#E11D48] tabular-nums">
                                  {formatUsd(exc.impact_usd)}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate font-mono text-[11px] text-[#64748B] tabular-nums">
                                  {exc.order_id} · {exc.carrier_name}
                                </span>
                                <span
                                  className={`shrink-0 rounded-[6px] border px-2 py-0.5 text-[11px] font-semibold ${
                                    EXCEPTION_BADGE_MAP[exc.exception_type] ||
                                    "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]"
                                  }`}
                                >
                                  {exc.exception_type}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2 text-[11px] text-[#64748B]">
                                <span>{exc.customer_tier}</span>
                                <span className={`rounded border px-1.5 py-0.5 font-medium ${resBadge.cls}`}>
                                  {resBadge.label}
                                </span>
                              </div>
                            </button>
                          );
                        })
                      )
                    ) : visibleOrders.length === 0 ? (
                      <div className="p-6 text-center">
                        <p className="text-[13px] font-semibold text-[#0F172A]">
                          No orders match your filters.
                        </p>
                        <button
                          type="button"
                          onClick={clearAllFilters}
                          className="mt-3 rounded-[6px] border border-[#CBD5E1] bg-white px-3 py-1.5 text-[12px] font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
                        >
                          Show All Orders
                        </button>
                      </div>
                    ) : (
                      visibleOrders.map((ord) => {
                        const isSelected = ord.order_id === effectiveOrderId;
                        const isClean = ord.health_status === "clean";
                        return (
                          <button
                            key={ord.order_id}
                            type="button"
                            onClick={() => setSelectedOrderId(ord.order_id)}
                            className={`flex w-full flex-col gap-1.5 rounded-[8px] border p-3 text-left transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5] ${
                              isSelected
                                ? "border-[#4F46E5] bg-[#EEF2FF]/60"
                                : "border-[#E2E8F0] bg-white hover:border-[#CBD5E1] hover:bg-[#F8FAFC]"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-[13px] font-semibold text-[#0F172A]">
                                {ord.customer_name ||
                                  (ord.in_erp ? `Order ${ord.order_id}` : "Unmatched ERP (Orphan)")}
                              </span>
                              <span
                                className={`shrink-0 font-mono text-[13px] font-bold tabular-nums ${
                                  isClean ? "text-[#059669]" : "text-[#E11D48]"
                                }`}
                              >
                                {formatUsd(ord.total_impact_usd)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate font-mono text-[11px] text-[#64748B] tabular-nums">
                                {ord.order_id} · {ord.carrier_name}
                              </span>
                              {isClean ? (
                                <span className="shrink-0 rounded-[6px] border border-[#A7F3D0] bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-semibold text-[#065F46]">
                                  Clean
                                </span>
                              ) : (
                                <span
                                  className={`shrink-0 rounded-[6px] border px-2 py-0.5 text-[11px] font-semibold ${
                                    EXCEPTION_BADGE_MAP[ord.exception_types[0]] ||
                                    "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]"
                                  }`}
                                >
                                  {ord.exception_types.length > 1
                                    ? `${ord.exception_types.length} Issues`
                                    : ord.exception_types[0]}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-[#64748B] tabular-nums">
                              <span>
                                {ord.tracking_count} {ord.tracking_count === 1 ? "scan" : "scans"} ·{" "}
                                {ord.invoice_count} {ord.invoice_count === 1 ? "bill" : "bills"}
                              </span>
                              <span>{ord.order_status}</span>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Spacious Remaining ~72% Inspector */}
                <div className="min-w-0 flex-1 w-full">
                  <SideBySideInspector
                    detail={validDetail}
                    orderDetail={validOrderDetail}
                    loading={detailLoading}
                    hasActiveFilters={hasActiveFilters}
                    onClearFilters={clearAllFilters}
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
              <AuditAndRunsTab
                runs={ingestion_runs}
                auditLog={audit_log}
                funnel={summary.funnel}
                cumulativeFunnel={summary.cumulative_funnel}
                onRerunSeed={handleRerunSeed}
                rerunningSeed={busyAction === "rerun"}
              />
            </div>
          )}

          {activeTab === "handover" && <HandoverPreviewTab summary={summary} runs={ingestion_runs} />}
        </main>
      </div>
    </div>
  );
}
