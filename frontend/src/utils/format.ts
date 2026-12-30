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
  "SLA breach": "bg-[#FFF1F2] text-[#E11D48] border-[#FECDD3]",
  "Billing overcharge": "bg-[#FFFBEB] text-[#D97706] border-[#FDE68A]",
  "Stalled shipment": "bg-[#EFF6FF] text-[#2563EB] border-[#BFDBFE]",
  "Orphan or conflict": "bg-[#F1F5F9] text-[#334155] border-[#CBD5E1]",
};

export const RESOLUTION_BADGE_MAP: Record<string, { label: string; cls: string }> = {
  open: { label: "Open", cls: "bg-[#F8FAFC] text-[#475569] border-[#E2E8F0]" },
  dispute_approved: { label: "Dispute Approved", cls: "bg-[#ECFDF5] text-[#059669] border-[#A7F3D0]" },
  resolved: { label: "Resolved", cls: "bg-[#ECFDF5] text-[#059669] border-[#A7F3D0]" },
  escalated: { label: "Escalated", cls: "bg-[#FFF1F2] text-[#E11D48] border-[#FECDD3]" },
};

export const TIER_BADGE_MAP: Record<string, string> = {
  Enterprise: "bg-[#0F172A] text-white border-[#0F172A]",
  Standard: "bg-[#F8FAFC] text-[#475569] border-[#E2E8F0]",
  Unknown: "bg-[#FFFBEB] text-[#D97706] border-[#FDE68A]",
};
