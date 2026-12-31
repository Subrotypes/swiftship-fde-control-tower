import { useState } from "react";
import { AlertOctagon, CheckCircle2, Edit3, Play, RefreshCw, X } from "lucide-react";
import type { QuarantineItem } from "../types";
import { formatShortDate } from "../utils/format";

interface QuarantineTabProps {
  items: QuarantineItem[];
  onReplay: (quarantineId: string, editedPayload: Record<string, any>) => Promise<void>;
}

const QUICK_OPTIONS: Record<string, { label: string; value: string }[]> = {
  carrier_code: [
    { label: "Apex Freight", value: "APEX_FREIGHT" },
    { label: "Veloce Express", value: "VELOCE_EXPRESS" },
    { label: "SwiftLine Cargo", value: "SWIFTLINE_CARGO" },
  ],
  carrier: [
    { label: "Apex Freight", value: "APEX_FREIGHT" },
    { label: "Veloce Express", value: "VELOCE_EXPRESS" },
    { label: "SwiftLine Cargo", value: "SWIFTLINE_CARGO" },
  ],
  currency: [
    { label: "USD", value: "USD" },
    { label: "EUR", value: "EUR" },
    { label: "GBP", value: "GBP" },
    { label: "INR", value: "INR" },
    { label: "CAD", value: "CAD" },
  ],
  ccy: [
    { label: "USD", value: "USD" },
    { label: "EUR", value: "EUR" },
    { label: "GBP", value: "GBP" },
    { label: "INR", value: "INR" },
    { label: "CAD", value: "CAD" },
  ],
  customer_tier: [
    { label: "Enterprise", value: "Enterprise" },
    { label: "Standard", value: "Standard" },
  ],
  order_status: [
    { label: "Active", value: "Active" },
    { label: "Cancelled", value: "Cancelled" },
  ],
  status: [
    { label: "PickedUp", value: "PickedUp" },
    { label: "InTransit", value: "InTransit" },
    { label: "Delayed", value: "Delayed" },
    { label: "OutForDelivery", value: "OutForDelivery" },
    { label: "Delivered", value: "Delivered" },
  ],
};

function suggestFixHint(item: QuarantineItem): string {
  const reason = item.reason.toLowerCase();
  if (reason.includes("carrier_code")) return "Pick a carrier below or enter APEX_FREIGHT, VELOCE_EXPRESS, or SWIFTLINE_CARGO.";
  if (reason.includes("promised_date")) return "Enter a valid calendar date such as 2026-12-28T18:00:00Z.";
  if (reason.includes("order_value")) return "Enter a valid positive amount such as $5,400.00.";
  if (reason.includes("event_id")) return "Provide a unique tracking event ID such as EVT-ORD-1020-99.";
  if (reason.includes("status")) return "Pick PickedUp, InTransit, Delayed, OutForDelivery, or Delivered.";
  if (reason.includes("currency")) return "Pick USD, EUR, GBP, INR, or CAD.";
  if (reason.includes("invoice_id")) return "Provide a unique invoice ID such as INV-3993.";
  if (reason.includes("invoiced_amount")) return "Enter a positive invoice amount such as $450.00.";
  return "Correct the highlighted field below and replay cleanly into reconciliation.";
}

function summarizePayload(payload: Record<string, any>): { label: string; value: string }[] {
  const priorityKeys = [
    "customer_name",
    "client_name",
    "order_id",
    "shipment_id",
    "invoice_id",
    "inv_id",
    "carrier_code",
    "carrier",
    "currency",
    "ccy",
    "invoiced_amount",
    "billed_amount",
    "order_value",
    "promised_date",
    "status",
  ];
  const picks: { label: string; value: string }[] = [];
  for (const k of priorityKeys) {
    if (k in payload && picks.length < 4) {
      const raw = payload[k];
      picks.push({
        label: k,
        value: raw === null || raw === undefined || String(raw).trim() === "" ? "(blank)" : String(raw),
      });
    }
  }
  return picks;
}

export function QuarantineTab({ items, onReplay }: QuarantineTabProps) {
  const [editingItem, setEditingItem] = useState<QuarantineItem | null>(null);
  const [editedFields, setEditedFields] = useState<Record<string, string>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const openEditor = (item: QuarantineItem) => {
    const strMap: Record<string, string> = {};
    for (const [k, v] of Object.entries(item.raw_payload)) {
      strMap[k] = v === null || v === undefined ? "" : String(v);
    }
    setEditedFields(strMap);
    setErrorMsg(null);
    setEditingItem(item);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await onReplay(editingItem.quarantine_id, editedFields);
      setEditingItem(null);
    } catch (err: any) {
      setErrorMsg(err?.message || "Record still failed validation.");
    } finally {
      setSubmitting(false);
    }
  };

  const pendingCount = items.filter((i) => i.status === "pending").length;
  const replayedCount = items.filter((i) => i.status === "replayed").length;

  return (
    <div className="space-y-4">
      <div className="rounded-[10px] border border-[#E2E8F0] bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-4">
          <div>
            <h2 className="text-[15px] font-semibold text-[#0F172A]">
              Quarantine Inbox — Unreadable &amp; Malformed Records
            </h2>
            <p className="mt-0.5 text-[13px] text-[#64748B]">
              Broken spreadsheets never crash the pipeline or silently disappear. Edit any held record and replay it into reconciliation.
            </p>
          </div>
          <div className="flex items-center gap-2 font-mono text-[12px] tabular-nums">
            <span className="rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-3 py-1 font-semibold text-[#92400E]">
              {pendingCount} Pending
            </span>
            <span className="rounded-full border border-[#A7F3D0] bg-[#ECFDF5] px-3 py-1 font-semibold text-[#065F46]">
              {replayedCount} Replayed
            </span>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="border-b border-[#E2E8F0] text-[11px] font-semibold tracking-wider whitespace-nowrap text-[#64748B] uppercase">
                <th className="min-w-[165px] py-2.5 pr-3 whitespace-nowrap">ID &amp; Source</th>
                <th className="min-w-[165px] px-3 py-2.5 whitespace-nowrap">Record</th>
                <th className="px-3 py-2.5">Quarantine Reason</th>
                <th className="px-3 py-2.5">Key Fields</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="py-2.5 pl-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {items.map((item) => {
                const summaryFields = summarizePayload(item.raw_payload);
                return (
                  <tr key={item.quarantine_id} className="transition-colors duration-150 hover:bg-[#F8FAFC]">
                    <td className="min-w-[165px] py-3.5 pr-3 align-top whitespace-nowrap">
                      <div className="font-mono text-[12px] font-semibold whitespace-nowrap text-[#0F172A] tabular-nums">
                        {item.quarantine_id}
                      </div>
                      <span className="mt-1 inline-block rounded-[6px] border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 font-mono text-[11px] font-semibold whitespace-nowrap text-[#475569] uppercase">
                        {item.source_system}
                      </span>
                    </td>
                    <td className="min-w-[165px] px-3 py-3.5 align-top font-mono text-[13px] font-semibold whitespace-nowrap text-[#0F172A] tabular-nums">
                      {item.record_key}
                    </td>
                    <td className="px-3 py-3.5 align-top">
                      <div className="inline-flex items-start gap-1.5 rounded-[6px] border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-1.5 text-[12px] font-semibold text-[#92400E]">
                        <AlertOctagon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#D97706]" />
                        <span>{item.reason}</span>
                      </div>
                    </td>
                    <td className="px-3 py-3.5 align-top">
                      <div className="flex max-w-xs flex-wrap gap-1.5">
                        {summaryFields.map((f) => (
                          <span
                            key={f.label}
                            className={`rounded-[6px] border px-2 py-0.5 text-[11px] ${
                              f.value === "(blank)"
                                ? "border-[#FECDD3] bg-[#FFF1F2] font-semibold text-[#9F1239]"
                                : "border-[#E2E8F0] bg-[#F8FAFC] text-[#334155]"
                            }`}
                          >
                            <span className="text-[#64748B]">{f.label}:</span>{" "}
                            <span className="font-mono font-semibold tabular-nums">{f.value}</span>
                          </span>
                        ))}
                      </div>
                      <details className="mt-2">
                        <summary className="cursor-pointer text-[12px] font-medium text-[#4F46E5] hover:underline">
                          View raw JSON
                        </summary>
                        <pre className="mt-1.5 max-w-xs overflow-x-auto rounded-[6px] border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 font-mono text-[11px] text-[#334155]">
                          {JSON.stringify(item.raw_payload, null, 2)}
                        </pre>
                      </details>
                    </td>
                    <td className="px-3 py-3.5 align-top">
                      {item.status === "replayed" ? (
                        <div>
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#A7F3D0] bg-[#ECFDF5] px-2.5 py-0.5 text-[12px] font-semibold text-[#065F46]">
                            <CheckCircle2 className="h-3.5 w-3.5 text-[#059669]" />
                            <span>Replayed</span>
                          </span>
                          <div className="mt-1 font-mono text-[11px] text-[#64748B] tabular-nums">
                            {formatShortDate(item.replayed_at)}
                          </div>
                        </div>
                      ) : (
                        <span className="inline-flex items-center rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-0.5 text-[12px] font-semibold text-[#92400E]">
                          Pending
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 pl-3 align-top text-right">
                      {item.status === "pending" && (
                        <button
                          type="button"
                          onClick={() => openEditor(item)}
                          className="inline-flex items-center gap-1.5 rounded-[6px] bg-[#0B1120] px-3 py-1.5 text-[12px] font-semibold text-white transition-colors duration-150 hover:bg-[#4F46E5]"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          <span>Fix &amp; Replay</span>
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Inline Fix & Replay Modal */}
      {editingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1120]/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-2xl rounded-[10px] border border-[#E2E8F0] bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-4">
              <div>
                <h3 className="text-[15px] font-semibold text-[#0F172A]">
                  Fix &amp; Replay Held {editingItem.source_system.toUpperCase()} Record
                </h3>
                <p className="mt-0.5 font-mono text-[12px] text-[#64748B] tabular-nums">
                  {editingItem.quarantine_id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                aria-label="Close modal"
                className="rounded-[6px] p-1.5 text-[#64748B] transition-colors hover:bg-[#F8FAFC] hover:text-[#0F172A]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 p-5">
              <div className="rounded-[8px] border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-[13px] text-[#92400E]">
                <div className="font-semibold">Failure Reason: {editingItem.reason}</div>
                <div className="mt-1 text-[12px]">How to fix: {suggestFixHint(editingItem)}</div>
              </div>

              {errorMsg && (
                <div className="rounded-[8px] border border-[#FECDD3] bg-[#FFF1F2] p-3 text-[13px] font-medium text-[#9F1239]">
                  Validation failed: {errorMsg}
                </div>
              )}

              <div className="grid max-h-80 grid-cols-1 gap-3 overflow-y-auto pr-1 sm:grid-cols-2">
                {Object.entries(editedFields).map(([key, val]) => {
                  const isSuspect = editingItem.reason.toLowerCase().includes(key.toLowerCase());
                  const quickChoices = QUICK_OPTIONS[key.toLowerCase()];
                  return (
                    <div
                      key={key}
                      className={`rounded-[8px] border p-3 ${
                        isSuspect ? "border-[#FDE68A] bg-[#FFFBEB]/50" : "border-[#E2E8F0] bg-white"
                      }`}
                    >
                      <label className="block">
                        <span className="flex items-center justify-between font-mono text-[12px] font-semibold text-[#334155]">
                          {key}
                          {isSuspect && (
                            <span className="rounded bg-[#D97706] px-1.5 py-0.5 font-sans text-[10px] font-bold text-white uppercase">
                              Needs fix
                            </span>
                          )}
                        </span>
                        <input
                          type="text"
                          value={val}
                          onChange={(e) =>
                            setEditedFields((prev) => ({ ...prev, [key]: e.target.value }))
                          }
                          className="mt-1.5 w-full rounded-[6px] border border-[#CBD5E1] bg-white px-2.5 py-1.5 font-mono text-[13px] text-[#0F172A] focus:border-[#4F46E5] focus:ring-1 focus:ring-[#4F46E5] focus:outline-none"
                        />
                      </label>
                      {quickChoices && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {quickChoices.map((opt) => (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() =>
                                setEditedFields((prev) => ({ ...prev, [key]: opt.value }))
                              }
                              className={`rounded-[6px] border px-2 py-0.5 text-[11px] font-medium transition-colors duration-150 ${
                                val === opt.value
                                  ? "border-[#4F46E5] bg-[#EEF2FF] text-[#4F46E5]"
                                  : "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:bg-white"
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[#E2E8F0] pt-3.5">
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  className="rounded-[6px] border border-[#CBD5E1] bg-white px-3.5 py-1.5 text-[13px] font-semibold text-[#0F172A] transition-colors hover:bg-[#F8FAFC]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 rounded-[6px] bg-[#059669] px-4 py-1.5 text-[13px] font-semibold text-white transition-opacity duration-150 hover:opacity-90 disabled:opacity-50"
                >
                  {submitting ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                  <span>{submitting ? "Replaying…" : "Validate & Replay into Pipeline"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
