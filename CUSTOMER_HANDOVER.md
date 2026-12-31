# SwiftShip Logistics — 30-Day Revenue & SLA Recovery Plan

**Prepared for:** VP of Operations, SwiftShip Logistics  
**Prepared by:** Forward Deployed Engineering Team  
**Audit Period:** Monthly Snapshot as of December 30, 2026 (12:00 UTC)

---

## 1. Diagnosis: Where the Money Is Going

SwiftShip estimated roughly **$18,000/month** in losses from SLA penalties, billing disputes, and manual spreadsheet reconciliation. Across our full three-system ingestion funnel (**60** raw ERP rows → **54** valid loaded ERP orders with **3** duplicates skipped and **3** malformed rows quarantined, representing **52** active + **2** cancelled orders; plus **5** orphan tracking/invoice order IDs = **59** reconciled Order IDs; **225** raw tracking events → **211** loaded with **12** duplicates skipped and **2** quarantined; **65** raw billing invoices → **61** loaded with **4** quarantined), we uncovered an exact **$21,998.90/month** exposure across **36 verified exceptions**.

### Breakdown of Monthly Loss ($21,998.90 Total across 36 Issues)

| Problem Area | Monthly Impact | Volume | Primary Cause |
| :--- | :---: | :---: | :--- |
| **SLA Breaches** | **$7,284.30** | 11 orders (21.2% rate of 52 active) | **Veloce Express** missed delivery deadlines on 5 Enterprise orders (**$6,487.50**) and 6 Standard orders (**$796.80**). |
| **Billing Overcharges** | **$8,987.20** | 13 invoices | **Apex Freight** (**$8,057.20** across 11 bills) & **SwiftLine Cargo** (**$930.00** across 2 bills) billed above contracted rates, issued 4 duplicate bills, and billed 2 cancelled orders. |
| **Stalled Shipments (>48h)** | **$2,859.00** | 5 shipments | **Veloce Express** shipments sat idle at sort hubs for 48+ hours with no outbound scan or proactive alert. |
| **Orphans & Status Conflicts** | **$2,868.40** | 7 records | 3 orphan invoices (**$1,730.00**, valued at 100% billed USD), 2 unbilled orphan tracking streams (**$500.00**, valued at **$250.00** fixed operational/misrouting reserve per stream), and 2 cancelled/inverted dispatches (**$638.40**). |

### Carrier Risk Reconciliation ($21,998.90 Total across 36 Issues)

| Carrier | Monthly Impact | Issue Count | Primary Breakdown |
| :--- | :---: | :---: | :--- |
| **Veloce Express** | **$11,005.70** | 19 issues | 11 SLA breaches (**$7,284.30**), 5 stalled >48h (**$2,859.00**), 3 orphans/conflicts (**$862.40**) |
| **Apex Freight** | **$8,817.20** | 12 issues | 11 billing overcharges (**$8,057.20**), 1 orphan invoice (**$760.00**) |
| **SwiftLine Cargo** | **$2,176.00** | 5 issues | 2 billing overcharges (**$930.00**), 3 orphans/conflicts (**$1,246.00**) |
| **Total Reconciled** | **$21,998.90** | **36 issues** | **Sum by Carrier == Sum by Category == $21,998.90** |

### Monthly Savings Opportunity — Top 3 Ranked Fixes

1. **Fix #1 — Proactive 24h Hub Rescue & SLA Routing ($10,143.30/month across 16 Veloce Express issues):** Eliminate **$6,487.50** in Enterprise SLA penalties (5 breaches), **$796.80** in Standard SLA exposure (6 breaches), and rescue 5 stalled shipments (**$2,859.00**) before crossing 48 hours.
2. **Fix #2 — Pre-Payment Invoice & Duplicate Gate ($8,987.20/month across 13 invoices):** Hold over-contract, FX-padded, duplicate, and cancelled bills pre-payout—recovering **$8,057.20** across 11 Apex Freight bills and **$930.00** across 2 SwiftLine Cargo bills.
3. **Fix #3 — Order-ID & Cancellation Sync Gate ($2,868.40/month across 7 exceptions):** Require a valid ERP order ID before dispatch and halt Cancelled shipments—eliminating **$1,730.00** (3 orphan invoices valued at 100% billed USD), **$500.00** (2 unbilled orphan tracking streams at **$250.00** flat operational reserve each), and **$638.40** (2 status conflicts).

---

## 2. Day 1 and the Next 30 Days

### What Works Today (Day 1 — Zero IT Changes Required)
- **Live Control Tower Dashboard:** Your operations and finance teams can immediately inspect all **36** exceptions side by side—seeing the original order promise, carrier scan timeline, and carrier invoice in one place.
- **Immediate Cash Recovery:** Send the ready-to-go **Apex Freight Dispute Notice ($8,057.20)** today and approve payment holds directly in the dashboard (every approval and escalation is recorded in the audit log).
- **Proactive Enterprise Protection:** Send the pre-verified **Vanguard BioLabs SLA Update ($2,280.00 credit on ORD-1001)** and launch hub traces on the **5 stalled shipments** today.
- **Safe Data Quarantine:** **9** unreadable records (missing carrier codes, impossible dates, corrupt currencies) are safely isolated with exact error explanations—zero crashes and zero silent drops.

### Weeks 2 to 4 Roadmap (Requires SwiftShip IT / ERP Access)
- **Week 2 (Read-Only ERP Connection):** Connect directly to the ERP database or scheduled export to replace manual CSV uploads and catch Cancelled orders before carrier dispatch.
- **Week 3 (Live Carrier Feed & Pre-Pay Hold):** Connect carrier status updates directly and link invoice flags to Accounts Payable so over-contract and duplicate invoices are automatically paused before payout.
- **Week 4 (Source Format Guardrails):** Standardize date and currency entry rules in the ERP and carrier portals so malformed rows drop to near zero.

---

## 3. Operations Team Runbook

### Playbook A: When a Carrier Tracking Feed Goes Down (No Updates for 4+ Hours)
1. **Confirm the gap:** Open the live dashboard, filter by the affected carrier, and sort by last update time.
2. **Protect Enterprise customers first:** Export the list of active **Enterprise** orders due within the next 24 hours.
3. **Manual portal check:** Have an ops coordinator pull current tracking status directly from the carrier’s web portal for those priority orders and update customer contacts proactively.
4. **Escalate to carrier support:** Email the carrier’s account representative with the list of silent order IDs and request feed restoration within 2 hours. Once restored, reload the missed batch safely—duplicates will be skipped automatically.

### Playbook B: When Quarantined Records Pile Up (More Than 5 Pending)
1. **Open Quarantine Inbox:** Review the exact error reason listed next to each isolated record (for example, *missing carrier code*, *unparseable date*, or *unsupported currency*).
2. **Fix urgent Enterprise records immediately:** Click **Fix & Replay** in the dashboard, enter the corrected field from the carrier portal or order sheet, and replay it straight into reconciliation.
3. **Fix recurring source errors:** If the same error repeats (such as a carrier switching currency formatting or renaming a spreadsheet column), notify Finance/ERP Admin to correct the export template at the source.

---

## 4. 30-Day KPIs Proving the Money Is Coming Back

| KPI | Baseline (Today) | 30-Day Target | How It Proves Recovery |
| :--- | :---: | :---: | :--- |
| **Overcharges Blocked Pre-Pay** | $0 blocked automatically | **100% of >2% variances held** | Stops the **$8,987.20/mo** billing leak before cash leaves the bank. |
| **Carrier Credit Recovery Rate** | Unclaimed | **≥ 90% credited within 15 days** | Tracks actual credit memos received from Apex Freight & SwiftLine. |
| **Enterprise SLA Breach Rate** | 21.2% overall (5 Enterprise) | **Under 8% (< 2 Enterprise/mo)** | Cuts Enterprise penalty payouts by >65% (**$4,000+/mo** saved). |
| **48h Stalled Shipments Rescued** | 5 silent shipments | **≥ 85% flagged before 36h** | Converts late surprises into on-time saves. |
| **Quarantine Backlog Age** | 9 pending records | **< 3 pending; resolved in < 24h** | Proves zero orders or invoices vanish into broken spreadsheets. |
