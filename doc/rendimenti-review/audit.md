# Rendimenti — audit evidence

2026-12-22 · fork main at `2e5903da`. [Target rules](README.md) · [Task proposals](tasks.md).
The review ran 548 tests in 20 targeted suites under Europe/Rome. Additional probes
used synthetic inputs and the real calculation functions in memory. Report and UI
observations trace the resulting values to callers. No live account, generated report,
external quote service, production Firebase, browser or emulator session was used.
Expected figures in this file describe the review baseline or a stated counterfactual.
Dated weighting and presentation may change the result under the target rules.

## 1. Numerical findings

Severity describes impact when the condition occurs. Frequency is unknown because
the review uses synthetic inputs. R01, R02, R05, R06, R13, R16 and M08 require at
least one missing monthly valuation. R07 needs the quantity fallback, R08 a foreign
basis and R10 incomplete FX. R15 depends on an instant crossing a month in different
time zones. None of these conditions is a measured prevalence estimate.

Paths below use U = lib/utils, S = lib/services, P = components/performance.
The last column names a proposed task. All monetary examples are invented EUR amounts
unless another currency is shown.

| ID | Severity and source | Reproduction, expected and observed | Task |
| --- | --- | --- | --- |
| R01 | High · U/portfolioFlows.ts:208–213, U/cashFlowMap.ts:80–83 | Subset with cash inside, Dec 1000 → Mar 1200, Jan deposit 200. Savings and balance both count it. Expected 0%, observed −200/1200 = −16.67%. | REN1 |
| R02 | High · U/portfolioFlows.ts:155–171 | Same endpoints, add two units to an existing holding at 100 in Jan from outside, no price move. Closing month lookup misses the purchase. Expected 0%, observed +20%. | REN1 |
| R03 | High · U/pdfTimeFilters.ts:34–35, components/pdf/PDFExportDialog.tsx:284–305, S/pdfDataService.ts:602–606 | Dec 1000, Jan 1100, flat through Dec. Expected +10% in 12 months. Annual filter discards opening December, giving 0% in 11 months. | REN3a |
| R04 | High · U/assetTransactionUtils.ts:238–240,554–561, components/assets/AssetMovementsDialog.tsx:101–104 | Buy 1000 plus 10, value 1000 after 365 days. Economic gain −10, −0.99%. Total shows 0, XIRR −0.99%. | REN5 |
| R05 | High · U/pensionReturn.ts:387–412, U/pensionSummary.ts:379 | Dec fund 1000, Jan contribution 200, next valuation Mar 1200. Expected 0%. Measured +20% with market gain 0. | REN7 |
| R06 | High · S/performanceService.ts:1617–1653 | Dec 1000, Jan 1100, flat except missing June, next Jan 1210. Last 12 months +10%. Twelve snapshot steps give +21%. At zero rates old Sharpe 1.56 versus 0.96 on the calendar window. Replace rolling CAGR and apply the new observation floor. | REN4 |
| R07 | High · lib/server/portfolioSnapshot.ts:46–53, U/portfolioFlows.ts:175–181 | Quantity fallback, add one unit at USD 100 worth EUR 80, 1000 → 1080. Expected flow 80 and 0%. Observed flow 100 and −1.90%. | REN1 |
| R08 | High · app/api/dividends/stats/route.ts:56–65,281–284, lib/server/dividendUseCase.ts:108 | Ten units cost USD 100 or EUR 80 each. Net distribution 80. Historical net component should be 80/800 = 10%, observed 8%. New gross total has a separate numerator. | REN6 |
| R09 | High · U/performanceSummary.ts:680–691 | Twelve portfolio months, only one model month +10%. Model annualized as +10% over twelve. Compare both for the shared month only. | REN8 |
| R10 | High · U/benchmarkPeriodReturn.ts:97–105, app/dashboard/performance/page.tsx:391–402 | Month one −10% after FX, month two +10% USD missing FX. Index ends at 99 labelled EUR. Full comparison unavailable. | REN8 |
| R11 | Medium · U/performanceSummary.ts:613–636, U/benchmarkPeriodReturn.ts:54–57 | Start 100, deposit 6000 at midpoint, end 2000. Cell −4100/3100, TWR unavailable. Growth of 100 ends at −32.26 instead of stopping. | REN10 |
| R12 | Medium · S/performanceService.ts:217–229,249–252 | Start zero, end 100. Also start 100, withdraw 300 at midpoint, end zero. No measurable factor, yet 0% returned. | REN10 |
| R13 | Medium · S/performanceService.ts:536–541, U/performanceSummary.ts:557–582, components/pdf/sections/PerformanceSection.tsx:79–80 | Dec 1000, Mar 900, Jun 1000. Page duration/recovery 6/3 calendar months. PDF payload 2/1 steps. | REN3a |
| R14 | Medium · S/performanceService.ts:1073–1075, components/pdf/sections/PerformanceSection.tsx:93–98 | Gross 100, tax 20, included account +80. External flow −20 on page, PDF uses raw +80. | REN3a |
| R15 | Medium · S/performanceService.ts:757–758,834–838, lib/server/monthlyEmailService.ts:1437–1439 | Italian Jan 1 at 00:30, income 100, 1000 → 1100. Rome 0%, UTC +10% with the same instant. | REN11 |
| R16 | Medium · U/performanceAttribution.ts:139–142,208–212 | R05 valuations. Expected fund effect 0, observed +200 and compensating residual −200. | REN7 |

## 2. Method, wording and integration risks

| Review item | Source and evidence | Disposition |
| --- | --- | --- |
| M01, M05, T07 | U/cashFlowMap.ts:279–289, S/performanceService.ts:832–838, app/dashboard/performance/page.tsx:256–258. Deposit 1000 on 1000 ending at 2200 gives 13.33% at midpoint, 10% at opening. Capture on day 10 can display month end. | REN15b, REN16, REN14 |
| M02, M03, T05, T06 | components/assets/AssetMovementsDialog.tsx:185–194, components/dividends/DividendiDettaglio.tsx:222–223. Flat price with dividend 100 on 1000 gives 0% in Movimenti. Another 1000 purchase leaves the per-payment sum at 10% rather than 5% of purchases. | REN5, REN6 |
| M04 | app/api/benchmarks/returns/route.ts:174–181, lib/constants/benchmarks.ts:22, P/PerformanceDettaglio.tsx:526–528. 60/40, equities double then halve in the same year, bonds flat. Monthly reset gives 1.6 × 0.7 = 1.12 against 1.00 under annual reset. | REN9 |
| M06 | U/pensionReturn.ts:391–394. 1000 + 200 at midpoint → 1310. Fund +11% versus +10% on Dietz. | REN7 |
| M07, T03 | S/performanceService.ts:145–184, P/PerformanceDettaglio.tsx:318–325. 1000 + 1000 → 2200 in one year gives ROI 20%, CAGR 10%. Both use external capital although help names savings. | REN13 |
| M08 | U/performanceSummary.ts:421–429. Dec 1000 → Mar 1100 counted as a single positive March. Only the interval is known. | REN10 |
| M09 | S/performanceService.ts:408–414, U/performanceSummary.ts:500–530. Geometric return and zero downside threshold differ from the new monthly excess basis. | REN18, REN19 |
| T01, T02 | P/AIAnalysisDialog.tsx:313–315, P/PerformanceDettaglio.tsx:493–494. One month +1% becomes +12.68% labelled period. Detail states six months while headline uses twelve. | REN14 |
| T04 | components/pdf/sections/PerformanceSection.tsx:91–92. Net cash receipt 80 labelled gross when gross is 100. | REN3a |
| T08 | P/PerformanceDettaglio.tsx:332, S/performanceService.ts:262–264,390–396. 1000 → 2000 in one month has a root, 2^12 − 1, outside solver bounds. Missing value cannot establish no solution. | REN17a, REN13 |
| T09 | P/PerformanceDettaglio.tsx:389. Cost 100, price 200, dividend 10 gives YOC 10%, current yield 5%. This comparison alone says nothing about dividend growth. | REN13 |
| Cache | S/performanceService.ts:1311–1384, U/returnFlows.ts:209–218. A 0.40 valuation change or moving payment from day 9 to 11 around a day-10 capture can preserve the key. Verified key collisions only. | REN12a, REN12b |
| Attribution | U/performanceAttribution.ts:203–243. A known receipt on a new position without opening quantity can disappear into the residual. | REN22 |

## 3. Separate operation defect

The existing FIX card describes an instrument summary that recovers on close and reopen.
A plausible explanation is the selected asset object retained in app/dashboard/assets/page.tsx
lines 318 and 958. AssetMovementsDialog.tsx lines 74–104 read refetched transactions
but value the asset prop. lib/hooks/useAssetTransactions.ts lines 60–66 invalidate the
queries. Verify on an emulator before assigning cause. Start with ten units at 100,
buy two at 100, compare the open dialog with its reopened state. Both should show zero
gain and twelve units. Repeat on a partial sale and edit. Keep this on its original card.

A separate portfolio probe reproduced an inconsistent snapshot. With 1000 including
500 cash and a held instrument, a new internal purchase of 200 counted against old
balances gives −200/1100 = −18.18%. A sale gives +200/900 = +22.22%. With refreshed
balances both are zero. U/portfolioFlows.ts:112–125,168–181 reads ledger months
while U/returnFlows.ts:93–99 caps other data. This supports D-REN8 and REN15b.
It does not establish the cause of the dialog symptom.

## 4. Independent review

Claude reported no false positives in the initial audit. Codex rechecked the following
against the same base. These are engineering findings, with owner choices recorded
separately in [§ 3.1](README.md#31-follow-up-decisions-after-independent-review).
The 64 independent cases are embedded by original ID in [tasks](tasks.md). A hand
check establishes the reference result, not a passing implementation test.

| Finding | Evidence and disposition |
| --- | --- |
| B1 · Data granularity | U/expenseTotals.ts:86–101,191–211 and types/expenseTotals.ts:17,36–63. Two 100 receipts on days 1 and 29 in separate accounts became a single 200 row dated the 15th with no account. Confirmed for aggregated rows. The current month, real dividend rows and raw fallbacks are exceptions. REN15a must also handle identity, migration and size. |
| B2 · Capture evidence | S/expenseImportService.ts:138–144 writes the original date and today's import timestamp. U/snapshotDocument.ts:174–181 gives the last valuation write. Neither proves which individual rows were reflected. Preserve whole closed months and explicitly handle uncertain current evidence in REN15b. |
| B3 · Internal settlement | U/portfolioFlows.ts:155–181 aggregates by closing month. types/assetTransactions.ts:57 allows no settlement account. U/tradeFeeExpense.ts:60–72 creates a fee row without a second debit. REN1 must separate linked legs and unmatched residual before weighting. |
| B4 · Opening | components/performance/PerformancePeriodPicker.tsx:15 identifies «Storico» as ALL. S/performanceService.ts:217–229 currently skips invalid intervals. REN10 trims only the leading nonpositive history of ALL and preserves internal failures. |
| B5 · Release | S/performanceService.ts:1024–1119 feeds several metrics from one series. The page also derives risk and charts independently. Stage 2 ships together per D-REN27. Pairing costs and rates separately remains a proposal. |
| B6 · Cache | S/performanceService.ts:1311–1388,1466,1491–1523. With valuations 1000 → 1100, adding income 100 changed old ROI from 10% to 0% but the same key was built. A key collision is verified, stale UI duration is unmeasured. REN12a precedes dated precision in REN16 and verification in REN12b. |
| B7 · Multiple solutions | U/assetTransactionUtils.ts:495–530 returns the first converged rate. For −1000, +2300, −1320 at yearly intervals it returned 10% although both 10% and 20% have zero NPV. A repeated root can also be missed by sign-crossing checks. REN17a isolates the solver, REN17b integrates it. |
| B8 · Rate source | lib/server/ecbRatesService.ts:21–62 builds the last monthly ECBDFR observation from 1999, initializes at 0 and carries forward. types/benchmarks.ts:41–45 defines annual percent. The cached shape alone cannot distinguish an initial missing rate from observed zero. REN18 must preserve that distinction. Production coverage was not inspected. |

**Boundaries of the review.** Adding the net cost correction works in both branches
when the raw flows represent their intended scope. In the measured branch an
outside payment changes the denominator. The equal-gain example in README § 4.1
was reproduced at 4% inside versus 3.9801% outside. A missing link alone proves
neither internal nor external funding. The FX and expense cache probes are local.
A real monthly rate of zero and an unavailable source need separate tests.

**Case assumptions.** REN1.2 needs equal midpoint weights for its quoted 5.13%.
REN16 uses end-of-day timing as a fixture. REN18.1 is an approximate annual input.
REN18.2 means unavailable after source validation. REN19.3 and REN4.1 depend on
nonzero or zero denominators respectively. REN12.1 fixes the date at midpoint.
The independent checks for the original REN3 and REN17 also run on the split readers.
