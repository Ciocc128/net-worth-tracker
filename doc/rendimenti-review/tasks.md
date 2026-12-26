# Rendimenti — 25 implementation specifications for review

[Decisions and ATE](README.md) · [Audit and independent review](audit.md) ·
[Classification rules](../workflow-classificazione.md). The separate Movimenti FIX
is a prerequisite outside the 25. REN2 is folded into REN1. REN3, REN12, REN15 and
REN17 each split into a and b. Original case IDs below remain searchable.

## Roles and evidence

Since 2026-12-23 the roles follow [D-WF-25…31](../workflow-classificazione.md): Claude writes
specifications and code, Codex critiques the specification before any code, prepares cases with
their expected results and reviews the diff. REN11 and REN17a were completed under the earlier split.
The cited function, callers and impact give the classification reason.
D-REN32 confirms Critico for REN3a, REN6, REN17a and the separate FIX only.
D-REN36 confirms Critico e diffuso and the provider assignments for REN11.
Other categories and all implementation starts await approval.

| Category | Specification | Critique | Code | Independent review |
| --- | --- | --- | --- | --- |
| Critico e diffuso | Claude | Codex | Claude | Codex |
| Critico | Claude | Codex | Claude | Codex |

The 64 numbered cases are Claude's independent examples, checked by Codex by hand.
They specify target behaviour in EUR. Decimal results are rounded for display only.
Unless stated otherwise, assume unchanged prices, complete data, no additional flows,
a positive opening and a zero hurdle. Extra checks introduced by Codex are marked
**Additional**. Claude must complete independent cases for split tasks with fewer than
two and review any revised assumptions. The owner approves critical specifications and
the cases whenever Claude also implements. Write failing regressions first, including
the reference arithmetic in comments. No code, migration or launch is authorized here.

## Sequence and release boundaries

| Stage | Work in suggested order | Gate |
| --- | --- | --- |
| 0 | Separate FIX Movimenti, REN11, REN3a, REN9, REN12a | Reproduce FIX on emulators. Land independent corrections without waiting for the new engine. |
| 1 | REN17a → REN5 → REN6. REN15a can run alongside on disjoint files. | Preserve readers during the data upgrade. Gate consumption on compatible data or tested fallback. |
| 2 | REN15b → REN1 → REN16 → REN10 → REN17b → REN7 | D-REN27. One integration branch and one release of the complete core to main. |
| 3 | REN22 → REN20 → REN21 | Proposed coordinated activation of the two cost tasks. |
| 4 | REN18 → REN19 → REN4. REN8 can proceed after its own prerequisites. | Proposed coordinated activation of rates and ratios. |
| 5 | REN13 → REN14 → REN3b → REN12b | Cross-surface verification before declaring the epic complete. |

For stage 2 create the integration branch only when authorized, from updated fork main
after prerequisites land. One task branch and draft PR per task against that integration
branch. Confirm earlier dependencies merged there. No partial core goes to production.
Include cache identity/version changes and minimal accurate labels with the first change
they describe. Block the final draft to Ciocc128/net-worth-tracker:main on combined
regressions, coherent reports, compatibility and Mac checks. No independent deploy
of a reader expecting a new writer. Outside stage 2, coordinate shared files serially.
Pairing the two later releases is proposed, not covered by the core branch approval.

**Separate FIX Movimenti · Critico · D-REN32.** See [approved specification and cases](fix-movimenti.md) and [audit § 3](audit.md#3-separate-operation-defect).
Verify live transaction data and selected asset freshness in the open dialog on an
emulator. Buy two units at 100 on ten held at 100, then sell one at 100. Balances
1200 then 1100, zero gain both before and after reopening. Repeat on edit. Keep
the portfolio snapshot issue in REN15b. Coordinate Fable minori · Calcoli B5 with
REN11, B8 with REN5 and D3 with REN6. The latter two overlap only in part. Do not
silently change realized fiscal results or per-share yield annualization.

## REN11 — Italian measurement boundaries

**Merged 2026-12-23 (#364).** [Detailed specification and acceptance cases](ren11.md)

**Critico e diffuso** · D-REN8, D-REN36–41 · R15 · No prerequisites.
Claude’s critique integrated. See the draft for approved variants and C1–C9,
periodic comparisons, AI context, cache rollover and the weekly budget exclusion.

Use Italian civil months for selection, cutoffs and IRR across performanceService,
monthlyEmailService, indexLedger, cashFlowMap.monthKeyOf and valueEffectMonth.
Distinguish true instants from synthesized month labels. Exercise UTC and Europe/Rome.

- **REN11.1** Income 50 on 1 March 2025 at 00:30 Rome (28 February 23:30 UTC).
  Jan, Feb, Mar values 1000, 1000, 1050. February gain 0, March 50 − 50 = 0. Both 0%.
- **REN11.2** Cash excluded, buy 200 at 00:00 Rome on 1 August (31 July 22:00 UTC).
  1000 → 1200, August gain 200 − 200 = 0 and return 0%.

## REN3a — Correct current annual PDF

[Approved specification and acceptance cases](ren3a.md) · after REN12a, which changes the same `pdfDataService.ts`.

**Critico** · D-REN8, D-REN32 · R03, R13–14, T04 · After REN11.

Limit the change to the performance inputs and mapping in PDFExportDialog,
preparePerformanceData and PerformanceSection. Resolve the base on complete history,
then select the requested year and prior December. Preserve every other report filter.
Use existing calendar spans, adjusted capital and registry gross receipts.

- **REN3.1** December 2000, January 2200 then flat to December. 2200/2000 − 1 = +10% in 12 months.
- **REN3.2** December 1000, February 800, May 1000. Peak to recovery 5 months, trough to recovery 3.
- **REN3.3** Gross 50, tax 13, account +37. F = 37 − 50 = −13, gross 50, net 37.

## REN9 — Annual model rebalancing

[Approved specification and acceptance cases](ren9.md)

**Critico** · D-REN2 · M04 · No prerequisites.

Change computeBenchmarkReturns to chain adjusted prices from an anchored inception.
Reset after December close. Require component coverage. Version benchmark-cache
and invalidate old persisted estimates. Preserve full precision in buildIndexedSeries
and downstream calculations, rounding only for display. Tests use a synthetic 50/50
model, second leg flat. Refresh misleading cadence labels with the change.

- **REN9.1** Equities +20% in June then −10% in July. 50 → 60 → 54, plus 50 = 104.
  Monthly reset would yield 110 × 0.95 = 104.5.
- **REN9.2** Move the decline to January, flat through December. Reset 110 to 55/55,
  then 49.5 + 55 = 104.5. Without the December reset the result would be 104.
- **REN9.3** Select July alone in case 1. Opening weights already drifted, 104/110 − 1 = −5.45%.

## REN12a — Cache dependency on expenses

[Approved specification and acceptance cases](ren12a.md)

**Critico e diffuso** · D-REN8 · After REN11.

buildCacheKey currently precedes the expense read. Make relevant expense changes
observable before a cache hit, including historical edits, deletions and failed rebuilds.
Verify source freshness or bypass reuse. Align React Query, persisted payloads and
Firestore. Invalidate the previous shape. REN16 adds exact dated-event precision.

- **REN12.1** Savings branch, 1000 → 1300, midpoint income 200. Gain 100 on 1100
  = 9.09%. Correct the closed-month row to 300. Next normal read gives 0% without refresh.
- **REN12.2** Restore an old version. Reject the complete obsolete payload before display.
- **Additional** Delete the 300 row. Same endpoints now yield 300/1000 = 30%.

## REN17a — Independent XIRR solver

**Critico** · D-REN6–7, D-REN32–34 · T08 · No prerequisites.

[Detailed specification and additional regressions](ren17a.md) · Revised after Claude's
critique. Spec and all cases approved (D-REN35). REN5 and REN17b own integration.
The first two cases use days 0, 365, 730.

- **REN17.1** −1000, −1000, +2310. At 10%, 1000 × 1.21 + 1000 × 1.10 = 2310.
  The other annual factor is negative. Unique annual rate 10%, period-equivalent return 21%.
- **REN17.2** −1000, +2300, −1320. Annual factor z solves
  −1000(z−1.1)(z−1.2) = 0. Both 10% and 20% fit. Report «non univoco».
  Signed cash sum −20. Keep this as a solver case, not a required UI transaction sequence.
- **REN17.3** 1000 → 2000 in 30 days. q = 2, period +100%, no annual figure.
- **Additional** −1000, +2200, −1210 has a repeated factor 1.1. One distinct root
  even without a sign crossing. Test zero duration, no root and an indeterminate stream.

## REN5 — Economic instrument total and holding cycles

[Specification and acceptance cases](ren5.md) · approved by Giorgio on 2026-12-26 (D-REN55–64).

**Critico e diffuso** · D-REN1, D-REN6–7, D-REN11, D-REN18, D-REN20 · R04, M02,
T05 · After REN17a and FIX Movimenti.

Share computeAssetTotalReturn and dated flows across Movimenti and future REN6.
Use all reliable cycles and gross payouts. Preserve fiscal PMC, realized reporting
and Patrimonio's open holding. Keep missing history distinct from zero.
Supply integer cents to REN17a (D-REN33), preserve its classification (D-REN34)
and run [N6](ren17a.md#41-independent-additions-from-claude) through the instrument adapter.

- **REN5.1** Buy 10 at 100 plus 10, sell 4 at 120 less 5, remaining 6 at 110,
  gross coupon 30. Gain 660 + 475 + 30 − 1010 = 155. Return 155/1010 = 15.35%.
- **REN5.2** Buy 1000, sell 1000, rebuy 1000, value 1100. History 100/2000 = 5%,
  current holding 100/1000 = 10%.
- **REN5.3** Only a migration opening, cost 1000, value 1200. Gain on cost 20%, no historical XIRR.

## REN6 — Dividendi totals in EUR

[Specification and acceptance cases](ren6.md) · approved by Giorgio on 2026-12-26 (D-REN73–79), Codex waived.

**Critico** · D-REN1, D-REN11, D-REN18, D-REN20, D-REN30, D-REN32 · R08, M03,
T06 · After REN5.

Limit to the dividends stats route and its total-return reader using REN5. Include
all cycles in the total. Keep holdingStartDate for current YOC. Avoid mixing a
native historical cost with EUR receipts. Preserve separate net components and DPS.

- **REN6.1** Cost 800, gross 40, tax 10.40, unchanged price. Total 40/800 = 5%,
  net component 29.60/800 = 3.7%.
- **REN6.2** Gross dividend 100 on 1000, then buys 3000. Total 100/4000 = 2.5%.
- **REN6.3** USD cost without reliable EUR conversion. No percentage based on native cost.
- **Additional** Two 1000 purchases separated by a flat sale, gross 100 paid only
  before the sale. History 100/2000 = 5%. That receipt contributes nothing to current YOC.

## REN15a — Closed-month daily totals by account

[Approved specification and acceptance cases](ren15a.md)

**Critico e diffuso** · D-REN25 · After REN11 and REN12a.

Version types/expenseTotals.ts and expenseTotals builders, readers, server rebuild
and verification. Keep original Italian day, both account dimensions and the
unlinked bucket. Preserve existing grouping dimensions, fee identity where required
and safe fallback per README § 4.1. Measure encoded yearly size for dense synthetic
histories against D-TM2 and the storage limit before migration. Block oversize writes.
Validate the migration on emulators only. Preserve D-TM1 for unrelated readers.

- **REN15.3** Import today three historical monthly deposits of 100. Values 1000,
  1100, 1200, 1300. Each gain 100 − 100 = 0. Import timestamp must not remove them.
- **Additional** Version 1 has one 200 cell. Source rows are 100 each on days 1
  and 29 in different accounts. Rebuild to two distinct dated cells. Same total
  200 and count 2, unchanged originals. Repeating the rebuild is idempotent.
- **Additional** Missing or old schema reads source rows once. Verify other readers
  within D-TM1 tolerance, rollback, missing account, transfer and child categories.

## REN15b — Current snapshot coherence

**Critico e diffuso** · D-REN8 · M05, T07 · After REN15a, REN12a.

First core task. Resolve evidence consistently for expenses, ledger, tax, receipts,
pension and the date shown. Closed months count whole. Preserve current partial-month
metadata and reject irreconcilable combinations. Do not use createdAt as universal proof.

- **REN15.1** Capture day 10, salary 500 dated day 27, 1000 → 1010. F = 0, gain 10, +1%.
- **REN15.2** Internal purchase 300 after capture, unchanged value 1000. Return 0%.
  Miscounting only the buy at midpoint yields −300/1150 = −26.09%.
- **Additional** Repeat on capture day after the write, then after coherent recapture.
  A matched internal transaction has zero net effect at both readings.

## REN1 — Reconcile flows between valuations, including REN2

**Critico e diffuso** · D-REN5, D-REN8–9, D-REN25 · R01–02, R07 · After REN15b.

Apply README § 4.1 to buildPortfolioBoundaryFlows, mergePortfolioFlows, subPeriodFlow
and contribution classification. Cover all trades, including instruments absent at both
endpoints, FX, signed linked legs, residual timing, unlinked cash and legacy coverage.

- **REN1.1** 1000, January +300, February −100, next valuation March 1200.
  F = 200, G = 1200 − 1000 − 200 = 0, return 0%.
- **REN1.2** Cash excluded, buy 500 and sell for 550 inside a gap. Both endpoints
  1000, F = −50, G = 50. Only with both legs at midpoint is the return 50/975 = 5.13%.
  With different known dates use 50/(1000 + 500wBuy − 550wSell).
- **REN1.3** Transfer 400 between included accounts. At the same instant +400 and
  −400 cancel in simple and weighted flows, giving 0% at unchanged value.
- **REN2.1** Add two units at USD 50 worth EUR 40 each, 1000 → 1080. F = 80, 0%.
- **REN2.2** Dispose of five units worth EUR 40 each, 1000 → 800. F = −200, 0%.
- **REN2.3** Add ten units at 2500 GBp worth EUR 30 each. F = EUR 300, never 25000.
- **Additional** Check the R01 double count and R02 lost trade on both fallback paths.
  Unlinked events cannot be matched solely by amount.
- **Additional (D-REN54)** Receipt gross 50, net 37 without `expenseId`, plus a manual dividend row of 37.
  Require an explicit reconciliation. Once reconciled: gross 50, net 37, never 87 and 74, on the page and in the PDF.
- **Additional (REN15a)** On one day an account pays 100 applied and 50 still `balancePending`, and its balance falls by 100. Dated leg −100, residual 0.
  Counting both gives −150 and a false +50 at the midpoint.
- **Additional (REN15a)** Voluntary pension contribution of 400 from an included account to an included fund, values unchanged.
  −400 + 400 = 0, return 0%. The destination is a fund, not a cash account, and the contribution is not counted twice.

## REN16 — Dated Modified Dietz and cache precision

**Critico e diffuso** · D-REN5, D-REN9 · M01 · After REN1.

Replace the midpoint-only subPeriodReturn across TWR, risk, index and charts.
Consume reconciled events. Version the cache using cents, actual day, precision,
scope, source, capture and adjustments. Test different timings at identical monthly
sums and a 0.40 correction on 1000 changing return by 0.04 points without flows.
Cases use 30 days, day-end flows and opening 1000.

- **REN16.1** Deposit 300 day 10, end 1390. G = 90, base 1000 + 300 × 20/30 = 1200, 7.5%.
- **REN16.2** Deposit 300 day 10, withdraw 300 day 20, end 1060. Base
  1000 + 200 − 100 = 1100. 60/1100 = 5.45%. Netting first would give 6%.
- **Additional** Case 1 with the deposit on day 20. Base 1000 + 300 × 10/30 = 1100. 90/1100 = 8.18%.
- **REN16.3** Case 1 with unknown day. Base 1000 + 150 = 1150. 90/1150 = 7.83%.

## REN10 — Opening, invalid intervals and consistency

**Critico e diffuso** · D-REN9–10, D-REN26 · R11–12, M08 · After REN16.

Share validity, coverage and true opening across calculateTimeWeightedReturn,
buildGrowthOfHundred, buildTwrIndex and computeReturnConsistency. Do not display
a negative index, restart after failure or turn an empty product into zero.

- **REN10.1** 1000 → 0 (F −1000) → 500 (F +500) → 550. The interval beginning
  at zero invalidates the window. Last cell 50/500 = +10%.
- **REN10.2** December 1000, March 1100, April 1210. 1.1 × 1.1 − 1 = 21%.
  Two observations, only April eligible, positive count 1/1. Respect any display floor.
- **REN10.3** ALL with 0, 1000 deposited, 1100. Show the positive opening date
  and +10% from 1000. No automatic trimming of a fixed window.

## REN17b — Portfolio XIRR integration

**Critico e diffuso** · D-REN5–7, D-REN10, D-REN20 · T08 · After REN17a and REN10.

Wire the solver into performanceService and standard/custom readers with the same
effective dates and reconciled cents as Dietz (D-REN33). Preserve the solver's
classification (D-REN34). Replace misleading failure labels now. Run REN17.1–3
and [N6](ren17a.md#41-independent-additions-from-claude)
through the dated adapter where representable and check root residuals.

- **Additional** At day 0 open 1000, day 365 contribute 100, day 730 close 1320.
  1000 × 1.1² + 100 × 1.1 = 1320. Annual 10%, period equivalent 21%.
- **Additional** Open 1000, close 1100 after 90 days. Period +10% only.
  Missing TWR must not hide a uniquely solvable XIRR.

## REN7 — Pension parity

**Critico e diffuso** · D-REN9, D-REN12, D-REN19 · R05, R16, M06 · After REN17b.

Align computePensionReturn, pensionSummary and classifyContribution to the same
value-effect dates and snapshot endpoints as the portfolio. Preserve coverage warnings
and personal benefit. Fix the fund contribution over gaps in the current attribution
path here. REN22 must preserve this behaviour when replacing that path.

- **REN7.1** Opening 2000, employer 100 and external voluntary 100 at midpoint,
  closing 2310. G = 110, both views 110/2100 = 5.24%.
- **REN7.2** December 2000, February +100, March 2100. G = 0, return 0%, fund
  effect 0, residual 0. Repeat after REN22.

## REN22 — Ledger attribution and separate costs

**Critico e diffuso** · D-REN19, D-REN21–24 · After REN5 and REN7.

Use ledger fees once in attributePeriodReturn. Cap sumDividendsByAsset at coherent
capture and restrict it to attributed intervals. Include new, sold and round-trip
holdings. Preserve fallback, signed residual and REN7.2. Supply a separate general
cost input, initially zero until REN21. Reconcile before rounding.

- **REN22.1** Buy 10 at 100 plus 5, close at 108. 1080 − 1005 = 75, residual 0.
- **REN22.2** A rises from 2000 to 2100. B opens at 1000, sells at 950 less 5
  and pays gross 20. B contributes 945 + 20 − 1000 = −35. With general cost 40
  the result is 100 − 35 − 40 = 25, residual 0. Repeat end to end after REN21.
- **REN22.3** Dividend 50 day 20, capture day 10. With no other moves contribution
  and residual are both 0.

## REN20 — Configurable cost categories

**Critico e diffuso** · D-REN21–23, D-REN29, D-REN31 · After REN22.

Use one historical classifier across settings, validation, expense totals and
buildReturnFlowAdjustments. Distinguish refunds from unrelated income. Warn that
bollo is tax at category selection. Do not activate settings ahead of REN21.
Change selection without rewriting source rows. Invalidate all affected history.

- **REN20.1** Select parent and child. One child expense 80 counts once as 80.
- **REN20.2** General 60 plus linked trading fee 5 in the same category.
  General 60, instrument 5. No second charge.
- **REN20.3** Deselect a category containing only general costs. Its general cost
  becomes 0 throughout history. Original rows are identical.
- **Additional** Historical expense 80 and identified refund 20 produce 60.
  Unrelated receipts remain outside this calculation. Verify warning and tax handling.

## REN21 — Charge explicit investment costs

**Critico e diffuso** · D-REN21–24, D-REN29, D-REN31 · After REN20 and REN16.

Apply the signed adjustment in both branches of externalFlowOf per README § 4.1.
Deduplicate trade fees and preserve excluded instrument scope. Include the separate
REN22 row. Test both payment paths with opening 10000 and market gain 300.

- **REN21.1** Cost 50 inside. End 10250, F = −50 + 50 = 0, G = 250, 2.5%.
- **REN21.2** Cost 50 outside. End 10300, F = +50, G = 250. At midpoint
  250/10025 = 2.49%. The euro gain matches case 1.
- **REN21.3** Bollo 50 inside. End 10250, F = −50, G = 10250 − 10000 + 50 = 300.
- **Additional** Refunding 20 of the 50 cost increases gain to 270, once. A specific
  fee on an excluded asset does not reduce included performance. Never charge TER again.

## REN18 — Historical ECB deposit rate

**Critico e diffuso** · D-REN16, D-REN28 · After REN11.

Use ecbRatesService and the existing ECBDFR reader. Keep the Rendimenti override
separate from resolveRiskFreeRate's Allocazione input. Verify series provenance,
annual percent conversion, missing months and valid zero/negative rates. Include
series revision and override in caches. Do not enable the new mode before REN19.

- **REN18.1** For effective annual conversion, 1.01^12 = 1.1268250301…
  so 12.6825% annual gives approximately 1% monthly. Use full precision in the test.
- **REN18.2** Twelve months with March unavailable after source validation leave
  eleven matched observations. Missing March never becomes zero. Ratios unavailable.
- **REN18.3** Switch REN19's 1% monthly hurdle to fixed zero. Sharpe changes from
  √11/2 to √11. TWR stays unchanged. Allocazione retains its own rate.

## REN19 — Risk ratios and observation floors

**Critico e diffuso** · D-REN9, D-REN14–16 · M09 · After REN10 and REN18.

Coordinate calculateVolatility, calculateSharpeRatio, computeSortinoRatio,
summarizePerformance and narratives. Review verdict thresholds against the new
definition before release. Exercise coverage gaps and unavailable explanations.
Use percentage points consistently in the following derivations.

- **REN19.1** Six +4% months and six flat, zero rate. Mean 2, sample deviation
  √(48/11), Sharpe √12 × 2 / √(48/11) = √11 ≈ 3.317. No downside, Sortino absent.
- **REN19.2** Same returns with 1% monthly rate. Excess +3 and −1 six times each.
  Mean 1, same deviation. Sharpe √11/2 ≈ 1.658. Downside √(6/12),
  Sortino √24 ≈ 4.899.
- **REN19.3** At 5 observations no volatility or ratios. At 6 and 11 only indicative
  volatility. At 12 ratios become eligible subject to coverage and denominators.
  Use case 2 for both ratios to be defined.

## REN4 — Calendar rolling windows

**Critico e diffuso** · D-REN13, D-REN17 · R06 · After REN19.

Replace step-based slicing and rolling CAGR in calculateRollingPeriods, page smoothing,
RollingLineChart, Dettaglio and persisted types. Require 13 consecutive monthly
valuations for 12 Sharpe returns. Do not smooth across a missing value silently.

- **REN4.1** Twelve +1% months, constant zero hurdle. TWR 1.01^12 − 1 ≈ 12.68%.
  Zero excess deviation, Sharpe absent.
- **REN4.2** Missing June, June deposit 200, endpoints 1000 → 1200. With flat prices
  and no other flows, all interval gains zero. TWR 0%, Sharpe absent.
- **REN4.3** Missing opening valuation. Both measures absent, no longer window substituted.

## REN8 — Common EUR comparison

**Critico e diffuso** · D-REN3–4, D-REN7 · R09–10 · After REN9 and REN10.

Align applyFxConversion, computeBenchmarkRanking, resolveBenchmarkGap and
buildGrowthOfHundred on comparable dates. Keep the headline separate. Check every
required FX pair including the predecessor and every model component.

- **REN8.1** Portfolio +6%, model +4% over ten common months. Gap +2 points on that
  period. The main figure remains on its full twelve months.
- **REN8.2** USD +5%, EUR per USD 0.80 → 0.84. 1.05 × (0.84/0.80) − 1 = +10.25%.
- **REN8.3** Missing internal FX quote. Suppress the affected comparison, retain
  the portfolio. Service failure suppresses all dependent comparisons.

## REN13 — Retire return ROI and CAGR

**Critico e diffuso** · D-REN13 · M07, T03, T08–09 · After REN4 and REN17b.

Remove obsolete return metrics from types, service, Dettaglio, PDF, AI validation,
prompt and tests. Preserve unrelated growth measures and planning. Clarify failure
messages and YOC versus current yield without inferring dividend growth.

- **REN13.1** 1000 plus 1000 invested, end 2200. Neither ROI nor CAGR in Rendimenti,
  its PDF or AI request.
- **REN13.2** Storico 1000 → 1210 in 24 months. Wealth CAGR √1.21 − 1 = 10%.
- **REN13.3** Annual dividend per share 1.00 → 1.21 across two years.
  Growth √1.21 − 1 = 10% remains in Dividendi.

## REN14 — Period, annual and scope labels

**Critico e diffuso** · D-REN7–8, D-REN15 · T01–02, T07 · After REN13, REN8 and REN6.

Complete the shared presentation across resolveHeroReturn, instruments, narratives,
AI, benchmark, PDF and email. Core delivery already requires correct minimal labels.
Preserve indicative volatility and explicit measured dates.

- **REN14.1** Eleven months +10%. Only +10%, no annual extrapolation.
- **REN14.2** 36 months +33.1% cumulative. 1.1³ = 1.331, so show 10% annual and 33.1% cumulative.
- **REN14.3** Capture on day 10 of the current month. Label the actual day 10.

## REN3b — Final report parity

**Critico e diffuso** · D-REN7–8, D-REN13 · After REN3a, REN14 and REN21.

Repeat REN3.1–3 through the final PDF, captured email and AI request with the new
engine. Render synthetic outputs without sending. Preserve unrelated PDF filters.
Compare equal scopes and methods, including partial windows and drawdown spans.

- **Additional** Six months 1000 → 1100, no flows. Page, PDF, email and AI expose
  +10% period return, no annual rate. An unavailable value stays absent.
- **Additional** Repeat REN22.2 in the output contracts. Reconcile gain 25 and the
  separate 40 cost wherever the breakdown is displayed.

## REN12b — Cache and cross-surface regression

**Critico e diffuso** · D-REN8, D-REN16, D-REN22 · After REN12a and REN3b.

Repeat REN12.1–2 on emulators across old and new persisted versions. Audit
buildCacheKey, returnFlowTokens, invalidations, risk and benchmark caches.

- **REN12.3** Cold, warm, reopened and forced reads of the same version agree.
  Repeat the closed-month edit in REN12.1. All four must show 0% after correction.
- **Additional** Move an eligible receipt of 100 from day 9 to day 11 around a
  day-10 capture. It leaves the measured window. Verify cache invalidation even
  with the same monthly sum. Repeat the rate and category changes in REN18 and REN20.

## Completion gates

Follow [WORKFLOW](../../WORKFLOW.md) and each affected area guide. Confirm prerequisites
merged, independently reviewed fixtures, owner approvals and regression failures before
fixing. Verify UTC and Europe/Rome, type check after tests, lint, applicable emulator
checks and Mac budgets. Update the shipped guide and chronology with implementation.
The FIX and UI review retain separate scopes. No task here authorizes code changes,
Git publication, external updates or production reads.
