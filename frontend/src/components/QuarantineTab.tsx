import { useState } from "react";
import { AlertOctagon, CheckCircle2, Edit3, Play, X } from "lucide-react";
import type { QuarantineItem } from "../types";
import { formatShortDate } from "../utils/format";

interface QuarantineTabProps {
  items: QuarantineItem[];
  onReplay: (quarantineId: string, editedPayload: Record<string, any>) => Promise<void>;
}

function suggestFixHint(item: QuarantineItem): string {
  const reason = item.reason.toLowerCase();
  if (reason.includes("carrier_code")) return "Set carrier_code to APEX_FREIGHT, VELOCE_EXPRESS, or SWIFTLINE_CARGO.";
  if (reason.includes("promised_date")) return "Use a valid date such as 2026-12-28T18:00:00Z.";
  if (reason.includes("order_value")) return "Enter a valid positive amount such as $5,400.00.";
  if (reason.includes("event_id")) return "Provide a unique event_id such as EVT-ORD-1020-99.";
  if (reason.includes("status")) return "Use PickedUp, InTransit, Delayed, OutForDelivery, or Delivered.";
  if (reason.includes("currency")) return "Use USD, EUR, GBP, INR, or CAD.";
  if (reason.includes("invoice_id")) return "Provide a unique invoice_id such as INV-3993.";
  if (reason.includes("invoiced_amount")) return "Enter a positive numeric amount such as $450.00.";
  return "Correct the invalid field and replay into the ingestion pipeline.";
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
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Quarantine Inbox — Unreadable &amp; Malformed Records
            </h2>
            <p className="text-xs text-slate-500">
              Nothing crashes, nothing silently drops. Edit any broken record below and replay it safely into the pipeline.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="rounded-full bg-rose-50 border border-rose-200 px-2.5 py-1 font-semibold text-rose-700">
              {pendingCount} Pending
            </span>
            <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 font-semibold text-emerald-700">
              {replayedCount} Replayed
            </span>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-2.5 pr-3">ID &amp; Source</th>
                <th className="py-2.5 px-3">Record Key</th>
                <th className="py-2.5 px-3">Exact Quarantine Reason</th>
                <th className="py-2.5 px-3">Raw Payload</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 pl-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item) => (
                <tr key={item.quarantine_id} className="hover:bg-slate-50/70">
                  <td className="py-3 pr-3 align-top">
                    <div className="font-mono text-[11px] font-semibold text-slate-900">{item.quarantine_id}</div>
                    <span className="mt-1 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                      {item.source_system}
                    </span>
                  </td>
                  <td className="py-3 px-3 align-top font-mono font-semibold text-slate-800">
                    {item.record_key}
                  </td>
                  <td className="py-3 px-3 align-top">
                    <div className="inline-flex items-start gap-1.5 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-800">
                      <AlertOctagon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
                      {item.reason}
                    </div>
                  </td>
                  <td className="py-3 px-3 align-top">
                    <pre className="max-w-xs overflow-x-auto rounded border border-slate-200 bg-slate-50 p-2 font-mono text-[10px] text-slate-700">
                      {JSON.stringify(item.raw_payload)}
                    </pre>
                  </td>
                  <td className="py-3 px-3 align-top">
                    {item.status === "replayed" ? (
                      <div>
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                          <CheckCircle2 className="h-3 w-3" />
                          Replayed
                        </span>
                        <div className="mt-1 text-[10px] text-slate-400">{formatShortDate(item.replayed_at)}</div>
                      </div>
                    ) : (
                      <span className="inline-flex items-center rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                        Pending
                      </span>
                    )}
                  </td>
                  <td className="py-3 pl-3 align-top text-right">
                    {item.status === "pending" && (
                      <button
                        type="button"
                        onClick={() => openEditor(item)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-600"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Fix &amp; Replay
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Inline Fix & Replay Modal */}
      {editingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Fix &amp; Replay Quarantined {editingItem.source_system.toUpperCase()} Record
                </h3>
                <p className="font-mono text-[11px] text-slate-500">{editingItem.quarantine_id}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-4">
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <div className="font-semibold">Failure Reason: {editingItem.reason}</div>
                <div className="mt-0.5 text-[11px] text-amber-800">Hint: {suggestFixHint(editingItem)}</div>
              </div>

              {errorMsg && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800">
                  Validation failed: {errorMsg}
                </div>
              )}

              <div className="grid max-h-72 grid-cols-1 gap-3 overflow-y-auto pr-1 sm:grid-cols-2">
                {Object.entries(editedFields).map(([key, val]) => (
                  <label key={key} className="block">
                    <span className="block font-mono text-[11px] font-semibold text-slate-600">{key}</span>
                    <input
                      type="text"
                      value={val}
                      onChange={(e) => setEditedFields((prev) => ({ ...prev, [key]: e.target.value }))}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                    />
                  </label>
                ))}
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  {submitting ? "Replaying…" : "Validate & Replay into Pipeline"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
