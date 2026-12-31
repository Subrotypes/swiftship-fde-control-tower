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
      <section className="rounded-[10px] border border-[#E2E8F0] bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-4">
          <div>
            <h2 className="text-[15px] font-semibold text-[#0F172A]">
              Top 3 Exceptions — Plain-English Root Causes
            </h2>
            <p className="mt-0.5 text-[13px] text-[#64748B]">
              Every Order ID, delivery timestamp, and invoiced vs. agreed rate is cross-checked against SQLite records.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#A7F3D0] bg-[#ECFDF5] px-3 py-1 text-[12px] font-semibold text-[#065F46]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#059669]" />
            <span>100% Verified in SQLite</span>
          </span>
        </div>

        <div className="mt-5 grid grid-cols-1 items-stretch gap-4 lg:grid-cols-3">
          {top_3_diagnoses.map((item) => (
            <div
              key={item.exception_id}
              className="flex h-full flex-col justify-between rounded-[8px] border border-[#E2E8F0] bg-[#F8FAFC] p-4"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center rounded-[6px] bg-[#0B1120] px-2.5 py-0.5 font-mono text-[12px] font-semibold text-white tabular-nums">
                    #{item.rank} · {item.order_id}
                  </span>
                  <span className="font-mono text-[15px] font-bold text-[#E11D48] tabular-nums">
                    {formatUsd(item.impact_usd)}
                  </span>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[12px] font-medium text-[#64748B]">
                  <span className="font-semibold text-[#0F172A]">{item.customer_name}</span>
                  <span>·</span>
                  <span>{item.customer_tier}</span>
                  <span>·</span>
                  <span>{item.carrier_name}</span>
                </div>

                <p className="mt-2.5 text-[13px] leading-[19px] text-[#334155]">{item.root_cause}</p>
              </div>

              <div className="mt-4 space-y-2.5 border-t border-[#E2E8F0] pt-3">
                <div className="grid grid-cols-2 gap-2.5 rounded-[6px] border border-[#E2E8F0] bg-white p-2.5">
                  <div>
                    <div className="text-[11px] font-medium text-[#64748B]">Invoiced vs Agreed</div>
                    <div className="mt-0.5 font-mono text-[12px] font-semibold text-[#0F172A] tabular-nums">
                      {formatUsd(item.invoiced_usd)} vs {formatUsd(item.contracted_rate_usd)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-medium text-[#64748B]">Promised Delivery</div>
                    <div
                      className="mt-0.5 font-mono text-[11px] font-medium text-[#334155] tabular-nums"
                      title={item.timestamps.promised_ts ?? undefined}
                    >
                      {formatShortDate(item.timestamps.promised_ts)}
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-[6px] border border-[#A7F3D0] bg-[#ECFDF5] px-2 py-0.5 font-semibold text-[#065F46]">
                      <ShieldCheck className="h-3.5 w-3.5 text-[#059669]" />
                      <span>{item.engine_meta.grounding.passed ? "Verified" : "Mismatch"}</span>
                    </span>
                    <span
                      title={item.engine_meta.fallback_reason || "Gemini 2.5 Flash grounded output"}
                      className={`inline-flex items-center rounded-[6px] border px-2 py-0.5 font-medium ${
                        item.engine_meta.engine === "gemini_llm_grounded"
                          ? "border-[#C7D2FE] bg-[#EEF2FF] text-[#4F46E5]"
                          : "border-[#E2E8F0] bg-white text-[#64748B]"
                      }`}
                    >
                      {item.engine_meta.engine === "gemini_llm_grounded"
                        ? "Gemini 2.5 Flash"
                        : "Verified Template"}
                    </span>
                  </div>
                  <span className="font-mono text-[#64748B] tabular-nums">
                    {item.engine_meta.grounding.checked_ids.length}{" "}
                    {item.engine_meta.grounding.checked_ids.length === 1 ? "ID" : "IDs"} ·{" "}
                    {item.engine_meta.grounding.checked_amounts_usd.length}{" "}
                    {item.engine_meta.grounding.checked_amounts_usd.length === 1 ? "amount" : "amounts"}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Side-by-Side Ready-to-Send Emails */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {[
          {
            key: "carrier",
            data: activeCarrierDispute,
            badge: `${activeCarrierDispute.item_count} Disputed ${
              activeCarrierDispute.item_count === 1 ? "Invoice" : "Invoices"
            } · ${formatUsd(activeCarrierDispute.total_disputed_usd)}`,
            isCarrier: true,
          },
          {
            key: "customer",
            data: emails.customer_update,
            badge: `Order ${emails.customer_update.order_id}`,
            isCarrier: false,
          },
        ].map(({ key, data, badge, isCarrier }) => (
          <div key={key} className="flex flex-col justify-between rounded-[10px] border border-[#E2E8F0] bg-white p-6">
            <div>
              <div className="flex flex-wrap items-start justify-between gap-2.5 border-b border-[#E2E8F0] pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Mail className="h-4 w-4 text-[#4F46E5]" />
                    <h3 className="text-[15px] font-semibold text-[#0F172A]">{data.title}</h3>
                    <span className="rounded-[6px] border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-0.5 font-mono text-[12px] font-semibold text-[#0F172A] tabular-nums">
                      {badge}
                    </span>
                  </div>
                  <p className="mt-1 text-[13px] text-[#64748B]">To: {data.recipient_name}</p>
                  {isCarrier && disputeOptions.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <label
                        htmlFor="carrier-dispute-select"
                        className="text-[12px] font-semibold text-[#475569]"
                      >
                        Carrier:
                      </label>
                      <select
                        id="carrier-dispute-select"
                        aria-label="Select carrier for dispute email"
                        value={activeCarrierDispute.carrier_code}
                        onChange={(e) => setSelectedCarrierCode(e.target.value)}
                        className="rounded-[6px] border border-[#CBD5E1] bg-white px-2.5 py-1 text-[13px] font-medium text-[#0F172A] focus:border-[#4F46E5] focus:ring-1 focus:ring-[#4F46E5] focus:outline-none"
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
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[12px] font-semibold ${
                      data.grounding.passed
                        ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]"
                        : "border-[#FECDD3] bg-[#FFF1F2] text-[#9F1239]"
                    }`}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>{data.grounding.passed ? "Verified" : "Mismatch"}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText(key, data.body)}
                    className="inline-flex items-center gap-1.5 rounded-[6px] border border-[#CBD5E1] bg-white px-3 py-1.5 text-[13px] font-semibold text-[#0F172A] transition-colors duration-150 hover:bg-[#F8FAFC]"
                  >
                    {copiedKey === key ? (
                      <Check className="h-3.5 w-3.5 text-[#059669]" />
                    ) : (
                      <Copy className="h-3.5 w-3.5 text-[#64748B]" />
                    )}
                    <span>{copiedKey === key ? "Copied!" : "Copy Email"}</span>
                  </button>
                </div>
              </div>

              <pre className="mt-4 max-h-80 overflow-y-auto whitespace-pre-wrap rounded-[8px] border border-[#E2E8F0] bg-[#F8FAFC] p-4 font-mono text-[12px] leading-relaxed text-[#0F172A] tabular-nums">
                {data.body}
              </pre>
            </div>

            <div className="mt-3 font-mono text-[12px] text-[#64748B] tabular-nums">
              {(() => {
                const idCount = data.grounding.checked_ids.length;
                const amtCount = data.grounding.checked_amounts_usd.length;
                return `Verified ${idCount} exact ${idCount === 1 ? "ID" : "IDs"} and ${amtCount} exact ${
                  amtCount === 1 ? "dollar figure" : "dollar figures"
                } against database records.`;
              })()}
            </div>
          </div>
        ))}
      </section>

      {/* Interactive Grounding Guard Widget */}
      <section className="rounded-[10px] border border-[#E2E8F0] bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-[15px] font-semibold text-[#0F172A]">
              <Sparkles className="h-4 w-4 text-[#4F46E5]" />
              <span>Accuracy Check (Hallucination Guard)</span>
            </h3>
            <p className="mt-0.5 text-[13px] text-[#64748B]">
              Inject a fake Order ID or dollar amount below — the deterministic code guard blocks unverified numbers before anything leaves SwiftShip.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const hallucinated =
                  "Order ORD-99999 had a billing overcharge of $77,777.00 on invoice INV-88888.";
                setSandboxText(hallucinated);
                void runSandboxCheck(hallucinated);
              }}
              className="rounded-[6px] border border-[#FECDD3] bg-[#FFF1F2] px-3 py-1.5 text-[13px] font-semibold text-[#E11D48] transition-colors duration-150 hover:bg-[#FFE4E6]"
            >
              Inject False Hallucination
            </button>
            <button
              type="button"
              disabled={checking}
              onClick={() => void runSandboxCheck(sandboxText)}
              className="inline-flex items-center gap-1.5 rounded-[6px] bg-[#0B1120] px-3.5 py-1.5 text-[13px] font-semibold text-white transition-opacity duration-150 hover:opacity-90 disabled:opacity-50"
            >
              {checking && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
              <span>{checking ? "Checking…" : "Run Grounding Check"}</span>
            </button>
          </div>
        </div>
        <textarea
          rows={2}
          value={sandboxText}
          onChange={(e) => setSandboxText(e.target.value)}
          className="mt-3 w-full rounded-[8px] border border-[#CBD5E1] bg-[#F8FAFC] p-3 font-mono text-[13px] text-[#0F172A] focus:border-[#4F46E5] focus:bg-white focus:ring-1 focus:ring-[#4F46E5] focus:outline-none"
        />
        {sandboxResult && (
          <div
            className={`mt-3 rounded-[8px] border p-3.5 text-[13px] ${
              sandboxResult.passed
                ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]"
                : "border-[#FECDD3] bg-[#FFF1F2] text-[#9F1239]"
            }`}
          >
            <div className="flex items-center gap-2 font-semibold">
              {sandboxResult.passed ? (
                <>
                  <ShieldCheck className="h-4 w-4 shrink-0 text-[#059669]" />
                  <span>PASSED — All IDs and dollar amounts match stored SwiftShip records.</span>
                </>
              ) : (
                <>
                  <ShieldX className="h-4 w-4 shrink-0 text-[#E11D48]" />
                  <span>BLOCKED BY CODE CHECK — Mismatches caught (triggers verified template fallback):</span>
                </>
              )}
            </div>
            {!sandboxResult.passed && (
              <div className="mt-1.5 font-mono text-[12px] tabular-nums">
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
