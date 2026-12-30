export function formatUsd(val: number | null | undefined): string {
  const num = Number(val ?? 0);
  return num.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return iso.replace("T", " ").replace("Z", " UTC");
  }
  const datePart = d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  const timePart = d.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  });
  return `${datePart} · ${timePart} UTC`;
}

export const EXCEPTION_BADGE_MAP: Record<string, string> = {
  "SLA breach": "bg-indigo-50 text-indigo-700 border-indigo-200",
  "Billing overcharge": "bg-rose-50 text-rose-700 border-rose-200",
  "Stalled shipment": "bg-amber-50 text-amber-800 border-amber-200",
  "Orphan or conflict": "bg-purple-50 text-purple-700 border-purple-200",
};

export const RESOLUTION_BADGE_MAP: Record<string, { label: string; cls: string }> = {
  open: { label: "Open", cls: "bg-slate-100 text-slate-700 border-slate-200" },
  dispute_approved: { label: "Dispute Approved", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  resolved: { label: "Resolved", cls: "bg-teal-50 text-teal-700 border-teal-200" },
  escalated: { label: "Escalated", cls: "bg-orange-50 text-orange-700 border-orange-200" },
};

export const TIER_BADGE_MAP: Record<string, string> = {
  Enterprise: "bg-slate-900 text-white border-slate-900",
  Standard: "bg-slate-100 text-slate-700 border-slate-300",
  Unknown: "bg-purple-100 text-purple-800 border-purple-200",
};
