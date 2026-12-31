import type { DashboardPayload, ExceptionDetailPayload, GroundingResult, OrderDetailPayload } from "./types";

async function apiFetch<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  if (!res.ok) {
    let errMsg = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      if (body?.detail) errMsg = String(body.detail);
    } catch {
      // ignore json parse error
    }
    throw new Error(errMsg);
  }
  return res.json() as Promise<T>;
}

export async function fetchDashboard(
  filters?: {
    carrier?: string;
    tier?: string;
    exception_type?: string;
    search?: string;
  },
  signal?: AbortSignal
): Promise<DashboardPayload> {
  const params = new URLSearchParams();
  if (filters?.carrier && filters.carrier !== "ALL") params.set("carrier", filters.carrier);
  if (filters?.tier && filters.tier !== "ALL") params.set("tier", filters.tier);
  if (filters?.exception_type && filters.exception_type !== "ALL") params.set("exception_type", filters.exception_type);
  if (filters?.search?.trim()) params.set("search", filters.search.trim());
  const qs = params.toString();
  return apiFetch<DashboardPayload>(`/api/dashboard${qs ? `?${qs}` : ""}`, { signal });
}

export async function fetchExceptionDetail(
  exceptionId: string,
  signal?: AbortSignal
): Promise<ExceptionDetailPayload> {
  return apiFetch<ExceptionDetailPayload>(`/api/exceptions/${encodeURIComponent(exceptionId)}`, { signal });
}

export async function fetchOrderDetail(
  orderId: string,
  signal?: AbortSignal
): Promise<OrderDetailPayload> {
  return apiFetch<OrderDetailPayload>(`/api/orders/${encodeURIComponent(orderId)}`, { signal });
}

export async function postExceptionAction(
  exceptionId: string,
  action: "Approve Dispute" | "Mark Resolved" | "Escalate" | "Reopen",
  note: string = "",
  actor: string = "VP Operations"
): Promise<{ ok: boolean; unchanged?: boolean; resolution_status: string; updated_at: string }> {
  return apiFetch(`/api/exceptions/${encodeURIComponent(exceptionId)}/action`, {
    method: "POST",
    body: JSON.stringify({ action, note, actor }),
  });
}

export async function replayQuarantine(
  quarantineId: string,
  payload: Record<string, any>,
  actor: string = "Ops Engineer"
): Promise<{ ok: boolean; status: string; record_key: string }> {
  return apiFetch(`/api/quarantine/${encodeURIComponent(quarantineId)}/replay`, {
    method: "POST",
    body: JSON.stringify({ payload, actor }),
  });
}

export async function simulateDirtyFeed(): Promise<{
  batch_seq: number;
  new_order_id: string;
  ingest_stats: {
    batch_label: string;
    erp: { total: number; inserted: number; duplicates: number; quarantined: number };
    tracking: { total: number; inserted: number; duplicates: number; quarantined: number };
    billing: { total: number; inserted: number; duplicates: number; quarantined: number };
    schema_mappings: Array<{ source: string; original_column: string; mapped_to: string }>;
  };
  delta_summary?: {
    total_before_usd: number;
    total_after_usd: number;
    net_delta_usd: number;
    explanation: string;
  };
}> {
  return apiFetch(`/api/simulate-dirty-feed`, { method: "POST" });
}

export async function resetBaseline(): Promise<{ ok: boolean }> {
  return apiFetch(`/api/reset`, { method: "POST" });
}

export async function rerunSeed(): Promise<{
  ok: boolean;
  batch_label: string;
  added: { erp: number; tracking: number; billing: number; new_quarantined: number };
  duplicates_skipped: { erp: number; tracking: number; billing: number; total: number };
  total_at_risk_before_usd: number;
  total_at_risk_after_usd: number;
  risk_delta_usd: number;
}> {
  return apiFetch(`/api/rerun-seed`, { method: "POST" });
}

export async function verifyGroundingText(text: string): Promise<GroundingResult> {
  return apiFetch(`/api/grounding/verify`, {
    method: "POST",
    body: JSON.stringify({ text }),
  });
}
