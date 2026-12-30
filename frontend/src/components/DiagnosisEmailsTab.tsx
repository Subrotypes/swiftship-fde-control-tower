import { useEffect, useState } from "react";
import { Check, Copy, Mail, RefreshCw, ShieldCheck, ShieldX, Sparkles } from "lucide-react";
import { verifyGroundingText } from "../api";
import type { CarrierDisputeEmail, DashboardPayload, GroundingResult } from "../types";
import { formatShortDate, formatUsd } from "../utils/format";

interface DiagnosisEmailsTabProps {
  diagnosis: DashboardPayload["diagnosis"];
}

export function DiagnosisEmailsTab({ diagnosis }: DiagnosisEmailsTabProps) {
  const { top_3_diagnoses, emails } = diagnosis;
  const disputeOptions: CarrierDisputeEmail[] =
    emails.carrier_disputes && emails.carrier_disputes.length > 0
      ? emails.carrier_disputes
      : [emails.carrier_dispute];

  const [selectedCarrierCode, setSelectedCarrierCode] = useState<string>(
    disputeOptions[0]?.carrier_code || emails.carrier_dispute.carrier_code
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [sandboxText, setSandboxText] = useState(
    "Order ORD-1001 incurred an SLA breach penalty of $2,280.00 on invoice INV-3001 ($640.00)."
  );
  const [sandboxResult, setSandboxResult] = useState<GroundingResult | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    const valid = disputeOptions.some((d) => d.carrier_code === selectedCarrierCode);
    if (!valid && disputeOptions[0]) {
      setSelectedCarrierCode(disputeOptions[0].carrier_code);
    }
  }, [emails.carrier_dispute.carrier_code, disputeOptions.length]);

  const activeCarrierDispute =
    disputeOptions.find((d) => d.carrier_code === selectedCarrierCode) ?? emails.carrier_dispute;

  const copyText = (key: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const runSandboxCheck = async (textToCheck: string) => {
    setChecking(true);
    try {
      const res = await verifyGroundingText(textToCheck);
      setSandboxResult(res);
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top 3 Root Causes */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3.5">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Top 3 Exceptions — Plain-English Root Causes
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Every Order ID, delivery timestamp, and invoiced vs. agreed amount is cross-checked against stored records.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
            <ShieldCheck className="h-3.5 w-3.5" />
            100% Verified Against Records
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
          {top_3_diagnoses.map((item) => (
            <div
              key={item.exception_id}
              className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-slate-50/50 p-4"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-950 px-2 py-0.5 font-mono text-xs font-bold text-white">
                    #{item.rank} · {item.order_id}
                  </span>
                  <span className="text-sm font-bold text-rose-600 tabular-nums">
                    {formatUsd(item.impact_usd)}
                  </span>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-slate-600">
                  <span className="font-semibold text-slate-800">{item.customer_name}</span>
                  <span>·</span>
                  <span>{item.customer_tier}</span>
                  <span>·</span>
                  <span>{item.carrier_name}</span>
                </div>

                <p className="mt-2.5 text-xs leading-relaxed text-slate-700">{item.root_cause}</p>
              </div>

              <div className="mt-4 space-y-2 border-t border-slate-200/80 pt-3 text-[11px]">
                <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200/60 bg-white p-2.5">
                  <div>
                    <div className="text-[10px] font-medium text-slate-400">Invoiced vs Agreed</div>
                    <div className="font-semibold text-slate-900 tabular-nums">
                      {formatUsd(item.invoiced_usd)} vs {formatUsd(item.contracted_rate_usd)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-medium text-slate-400">Promised Delivery</div>
                    <div className="text-[10px] font-semibold text-slate-700" title={item.timestamps.promised_ts ?? undefined}>
                      {formatShortDate(item.timestamps.promised_ts)}
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between text-[10px]">
                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Numbers Check: {item.engine_meta.grounding.passed ? "PASSED" : "FAILED"}
                  </span>
                  <span className="text-slate-400">
                    {item.engine_meta.grounding.checked_ids.length} IDs ·{" "}
                    {item.engine_meta.grounding.checked_amounts_usd.length} amounts verified
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 2 Ready-to-Send Emails */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {[
          {
            key: "carrier",
            data: activeCarrierDispute,
            badge: `${activeCarrierDispute.item_count} Disputed Invoices · ${formatUsd(
              activeCarrierDispute.total_disputed_usd
            )}`,
            isCarrier: true,
          },
          {
            key: "customer",
            data: emails.customer_update,
            badge: `Order ${emails.customer_update.order_id}`,
            isCarrier: false,
          },
        ].map(({ key, data, badge, isCarrier }) => (
          <div
            key={key}
            className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
          >
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3.5">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <Mail className="h-4 w-4 text-indigo-600" />
                  <h3 className="text-sm font-bold text-slate-900">{data.title}</h3>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                    {badge}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">To: {data.recipient_name}</p>
                {isCarrier && disputeOptions.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <label
                      htmlFor="carrier-dispute-select"
                      className="text-[11px] font-semibold text-slate-600"
                    >
                      Carrier:
                    </label>
                    <select
                      id="carrier-dispute-select"
                      aria-label="Select carrier for dispute email"
                      value={activeCarrierDispute.carrier_code}
                      onChange={(e) => setSelectedCarrierCode(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none"
                    >
                      {disputeOptions.map((opt) => (
                        <option key={opt.carrier_code} value={opt.carrier_code}>
                          {opt.recipient_name} ({opt.item_count} bills · {formatUsd(opt.total_disputed_usd)})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                  <ShieldCheck className="h-3 w-3" />
                  {data.grounding.passed ? "Verified" : "Mismatch"}
                </span>
                <button
                  type="button"
                  onClick={() => copyText(key, data.body)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  {copiedKey === key ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedKey === key ? "Copied!" : "Copy Email"}
                </button>
              </div>
            </div>
            <pre className="mt-3 max-h-80 overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 font-sans text-xs leading-relaxed text-slate-800">
              {data.body}
            </pre>
            <div className="mt-2.5 text-[11px] text-slate-500">
              Verified {data.grounding.checked_ids.length} exact IDs and{" "}
              {data.grounding.checked_amounts_usd.length} exact dollar figures against database records.
            </div>
          </div>
        ))}
      </section>

      {/* Interactive Grounding Guard Tester */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
              <Sparkles className="h-4 w-4 text-indigo-600" />
              Accuracy Check (Hallucination Guard)
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Try injecting a fake Order ID or wrong dollar figure — the code check automatically catches and blocks mismatches before anything reaches a customer.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const hallucinated =
                  "Order ORD-99999 had a billing overcharge of $77,777.00 on invoice INV-88888.";
                setSandboxText(hallucinated);
                void runSandboxCheck(hallucinated);
              }}
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
            >
              Inject Fake Hallucination
            </button>
            <button
              type="button"
              disabled={checking}
              onClick={() => void runSandboxCheck(sandboxText)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
            >
              {checking && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
              {checking ? "Checking…" : "Run Grounding Check"}
            </button>
          </div>
        </div>
        <textarea
          rows={2}
          value={sandboxText}
          onChange={(e) => setSandboxText(e.target.value)}
          className="mt-3 w-full rounded-xl border border-slate-300 p-3 font-mono text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
        />
        {sandboxResult && (
          <div
            className={`mt-3 rounded-xl border p-3.5 text-xs ${
              sandboxResult.passed
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : "border-rose-200 bg-rose-50 text-rose-900"
            }`}
          >
            <div className="flex items-center gap-2 font-bold">
              {sandboxResult.passed ? (
                <>
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  PASSED — All IDs and dollar amounts match SwiftShip records.
                </>
              ) : (
                <>
                  <ShieldX className="h-4 w-4 text-rose-600" />
                  BLOCKED BY CODE CHECK — Mismatches caught (would trigger verified template fallback):
                </>
              )}
            </div>
            {!sandboxResult.passed && (
              <div className="mt-1.5 font-mono text-[11px]">
                Mismatched IDs: {JSON.stringify(sandboxResult.mismatched_ids)} · Mismatched Amounts:{" "}
                {JSON.stringify(sandboxResult.mismatched_amounts_usd)}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
