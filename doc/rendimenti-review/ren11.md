# REN11 — Italian measurement boundaries

Revised after independent critique · 2026-12-23 · Base `d9dd1ba8` · [Phase 0](tasks.md#ren11--italian-measurement-boundaries)
· No prerequisites · [D-REN8](README.md) · [Audit R15](audit.md).

```
Categoria: Critico e diffuso (D-REN36)
Motivo: performanceService and monthlyEmailService select events using host-local bounds.
        indexLedger, monthKeyOf and valueEffectMonth also depend on host-local months.
Specifica: Codex | Critica: Claude | Codice: Codex | Review: Claude (fresh session)
Verifica: Independent hand calculations and UTC / Europe/Rome regression tests.
```

Implemented by Codex, reviewed by Claude and merged on 2026-12-23
([PR #364](https://github.com/Ciocc128/net-worth-tracker/pull/364)). Giorgio completed the guided tour the same day.

Giorgio approved the functional specification, all seven cases and the +5% control
(D-REN37), then the scope clarifications and additional cases after Claude
Opus’s critique ([D-REN38–41](README.md#33-ren11-decisions)). D-REN42
authorized the implementation.

## 1. Outcome and scope (AFU)

A receipt at 00:30 in Italy belongs to the new month even when the server
still sees yesterday in UTC. Given the same valuations, scope and eligible
events, Rendimenti and the periodic email must agree on which events belong
to the period. Moving the calculation between hosts must preserve the opening
snapshot, month count, flow amounts and measured returns.

The opening snapshot supplies capital. The first measured month follows it.
Include the first instant of that month and stop before the first instant of
the month following the closing snapshot. Use Europe/Rome for both boundaries.
For a current month keep the existing caps inside this window. D-REN8 remains
the target. REN15b owns proof that a same-day operation is reflected in the
valuation. A calendar match alone cannot establish that proof.

Preserve each source's choice of effective date, flow sign, fees, exclusions
and timing weights. No historical rewrites, UI changes or changes to email
scheduling. REN3a owns annual PDF corrections, REN12a expense invalidation,
REN15a daily aggregates and REN17b portfolio XIRR integration.

The periodic report, both comparisons and the input to the AI commentary
share the same calendar. Weekly budget email is a separate fix (D-REN40).
REN11 covers the periodic email UTC defect tracked as Fable minori · Calcoli
B5. Check the original B5 scope against the tests before closing that item.

## 2. Calendar contract (ATE)

### Month labels and instants (R1, R2, R6)

- Pass CUSTOM as a pair of inclusive `PeriodMonth` values (year, month 1–12).
  Extract the picker fields before converting to an instant. Email supplies
  report coordinates directly. Never infer intent from a midnight timestamp.
  Compare snapshot month indexes, allowing the preceding baseline and excluding
  months after the requested end. Preserve ALL, short histories and gaps.
- Distinguish the requested range from the actual measured range. Expose
  `startMonth` and `endMonth` for the latter on measurable metrics. Preserve
  nominal start and the insufficient-data state without inventing measured
  months. Count months by index difference plus one. Re-select snapshots using
  the nominal start and actual closing month.
- Keep `metrics.startDate` and `endDate` as Italian boundary instants (inclusive
  JS dates). Keep `dividendEndDate` capped. Use instants for event filters,
  capital, sales and attribution. Use explicit months for benchmarkPeriodReturn,
  performanceSummary, performanceNarrative, formatters, page labels, chart
  windows, heatmap, TWR and monthly IRR offsets. Format actual dates in
  Europe/Rome in PerformanceDettaglio, the page and the analysis API prompt.
  Carry months through API validation and serialization wherever labels need
  them. Preserve midpoint and pension end-of-month weights.
- Store a required YYYY-MM key on every monthly CashFlowData row, including
  rows synthesized by cashFlowMap and returnFlows. Merge, sort, serialize and
  restore by key, including nested metrics. Never recover a label from the
  host zone of a cached Timestamp. For actual event instants use the Italian
  helpers in dateHelpers, including dividend and sale-tax cache tokens.

### Bounds and clock (R7, R10)

Reuse `italyMonthStart`, `monthIndex` and `monthFromIndex` from
`lib/utils/expenseTotals.ts` as the single source. Compute the next month’s
start independently. Use `italyMonthEnd` for inclusive Date adapters. Make
`growthDrivers.italyRangeOf` delegate when sharing this logic. No fixed offsets.
Periodic Admin queries use `>= start` and `< nextStart` before conversion to
Date. The existing inclusive client expense reader ends one millisecond before
nextStart and cannot promise sub-millisecond coverage. Test that distinction.

Capture one reference instant per read and thread it from usePerformanceData
through setup, key, yields, prefetch, each preset, CUSTOM, rolling periods,
cutoffs and refresh. Use the same rule for standalone service calls. Derive
the reference month in Italy. Report coordinates remain independent of send time.
The PDF inherits the preset clock. Its separate pdfTimeFilters cashflow year
filters remain unchanged and need separate triage. REN15a reuses the bounds.
REN16 and REN17b need civil day differences, outside this task. Elapsed hours
divided by 24 cannot supply those days.

## 3. Integration and regression boundaries

### Periodic reports (R3, R9)

Apply the window to expenses and dividend payments in monthlyEmailService,
sales (inclusive adapter), previous period and prior year in emailPeriodComparison,
and `buildAssistantPeriodRangeContext` in assistantMonthContextService. Check
monthly, quarterly, half-year and annual reports including January rollover.
Verify the context payload without invoking AI or sending mail. The range
builder also serves vaultExport. Assistant context/stream routes and
goalEvaluationService use other builders in the same module. Regression-test
their existing ranges if changing shared fetchExpenses semantics.

The page has the full dividend registry. Email must also resolve links from
in-window income rows to receipts paid outside the window. Scope lookups to
the owner and deduplicate by receipt ID. Pass the extra links to returnFlows
for classification only. Restrict income, gross distributions, tax and
report totals to payments in their respective periods. Test both a linked
row and a genuine unlinked interest row.

### Ledger and pension (R4, R5, R8)

- In indexLedger use the Italian trade month for coveredFrom and flows.
  Baselines and adjustments establish coverage without adding cash. Assert
  source as well as value because quantity fallback can mask a missed trade.
- resolvePensionReturnStart respects the configured month first, then the
  earliest Italian accounting month of date, otherwise null. valueEffectMonth
  uses the Italian month of createdAt, falling back to date. Preserve absent
  createdAt in pensionContributionService as assetAdminRepository does.
  Avoid calling toDate(undefined), which supplies the read time.
- Check performanceBase, email, Panoramica, Storico and Previdenza, including
  pensionSummary accounting months and year comparisons. Keep taxYear intact.

### Cache (R6, R7)

Add the Italian reference YYYY-MM to buildCacheKey including empty history.
Propagate it to Firestore and React Query on the first read after rollover,
including an already mounted page. Refresh memoized setup and never present
previous-month placeholder data as current. Use the Italian day for the
yield key. Bump CACHE_MATH_VERSION, DASHBOARD_OVERVIEW_SOURCE_VERSION (26)
and PERSIST_CACHE_VERSION (1) because the required payload changes. Reject
obsolete entries before use. Verify warm, cold, restored and forced reads.
Expense mutation invalidation stays with REN12a.

## 4. Acceptance cases (D-REN37 and D-REN41)

Use fixed instants in both UTC and Europe/Rome processes. Build expected
values by hand before implementation and reproduce R15 against the old code.

| Case | Input | Expected |
| --- | --- | --- |
| REN11.1 | January, February and March 2025 close at 1000, 1000 and 1050. Income 50 at 2025-02-28T23:30Z. | Rome 1 March 00:30. February gain 1000 − 1000 = 0. March gain 1050 − 1000 − 50 = 0. Both 0%. |
| REN11.2 | Cash excluded. Buy 200 at 2025-07-31T22:00Z, first trade for the asset. July 1000, August 1200. | Rome 1 August 00:00. Coverage starts in August. August gain 1200 − 1000 − 200 = 0, return 0%. |
| R15 | December 1000, January 1100. Income 100 at 2024-12-31T23:30Z. | January YTD measures one month. 1100 − 1000 − 100 = 0. Omitting income gives the erroneous 100/1000 = +10%. |
| Boundary pair | Separate expense and dividend probes at 2025-03-31T21:59:59.999Z and 22:00:00Z. | First in March, second in April, each exactly once. March starts 28 February 23:00Z and spans 31 × 24 − 1 = 743 hours. |
| Autumn | Two receipts of 50 at 2025-10-26T00:30Z and 01:30Z. | Both read 02:30 in Italy. Two distinct receipts total 100. October spans 31 × 24 + 1 = 745 hours. |
| Pension | Contribution dated 31 July, created 2025-07-31T22:00Z. Repeat without createdAt. | August effect with creation evidence, July without it. |
| Monthly labels | Merge an August flow of 200 into an empty series. Opening July 1000, closing August 1200. | One August row. IRR at zero balances −1000 − 200 + 1200 = 0. Repeat on a host east of Rome to catch a shifted synthetic label. |

Assert intermediate month keys, row counts and sums even when the final
percentage is zero. Exercise both email queries on emulators without sending
mail. Verify a nonzero control by removing the March income in REN11.1.
The March gain becomes 50 and the return 50/1000 = +5%.

### Variants required by the critique

- Run REN11.1 both across January–March and for March alone with February
  as baseline. The broader read already groups the receipt correctly. The
  narrower UTC filter loses it. Assert March income 50 in both.
- REN11.2 requires coveredFrom = 2025-08 and ledger source. Repeat with an
  existing holding (C2). Keep both autumn receipts and also test C7.
- R15 asserts the one-month result. The bad +10% period return corresponds
  to (1.1^12 − 1) × 100 = +213.84% annualized. Correct values are both zero.
- For the pension effect case use an already included fund, contribution
  100 and no market movement. With August creation, June/July/August values
  are 1000/1000/1100. Without it use 1000/1100/1100. The affected month gains
  1100 − 1000 − 100 = 0, the other 1000 − 1000 or 1100 − 1100 = 0.
- Repeat the March boundary with a Firestore timestamp strictly between
  21:59:59.999Z and 22:00Z. Admin queries must retain it in March.
- R9: June and July close at 1000. Use a measured July flow of zero, a
  dividend of 100 paid 2025-06-30T21:30Z and linked cash at 22:30Z.
  Both readers must give July 0% and no July payment. Removing the link
  makes the row interest in the included account. The measured adjustment
  is −100 and July returns 100/(1000 − 50) = +10.53%.

### Independent cases from Opus

| ID | Input and expected result |
| --- | --- |
| C1 | January–March close at 1000/1100/1100 with no flows. March email opens at 1100, one month, 0%. Include April 2200 as a decoy. Exclude January and April on every host. With benchmark February +10%, March flat, March closes at index 100, never 110. Check labels and AI dates. A Tokyo picker selection of August stays August. |
| C2 | June and July hold 10 units at 100. Buy 2 at 100 at 2025-07-31T22:00Z. August closes at 1200. July/August flows 0/200, returns 0%/0%. A shifted trade produces −200/1100 = −18.18% and 200/1000 = +20%. |
| C3 | Expenses 50 each at 2025-02-28T12:00Z and 23:30Z. March and February each show 50, change 0%. A stale comparison counts 100 in February and reports 50/100 − 1 = −50%. Verify the AI context and repeat for prior-year comparison with matching prior-year data. |
| C4 | July 1000, August 1300, midpoint deposit 200. For monthly rate r and y = (1+r)^(-1/2), 1300y² − 200y − 1000 = 0. Positive y = (200 + √5240000)/2600 ≈ 0.957347934. Monthly y^(-2) − 1 ≈ 9.109%, annual y^(-24) − 1 ≈ 184.66%. Dropping the deposit gives 30% monthly. Assert the current solver’s annual output separately. |
| C5 | Other wealth 1000 constant. Fund June–August 2000/2000/2130. No configured start. Contribution 100 dated 2025-07-31T22:00Z, created 2025-08-20T10:00Z. Entry in August carries 2130 once. Gain 3130 − 1000 − 2130 = 0, return 0%. July entry would give August 30/3050 = +0.98%. |
| C6 | Read a 2025-07-31T00:00Z contribution without createdAt in December through both client and Admin adapters. Both preserve absence and assign July. |
| C7 | 2025-10-31T22:59:59.999Z belongs to October, 23:00Z to November. 2025-12-31T23:00Z starts January 2026. February 2028 runs from 2028-01-31T23:00Z up to 2028-02-29T23:00Z exclusive, 29 × 24 = 696 hours. |
| C8 | Keep history through November 2025 and a warm cache. At 2025-12-31T22:59:59.999Z use YTD 2025. At 23:00Z require a different key and YTD 2026 with no measured month. Never reuse 2025 results. |
| C9 | July 1000, August 1200, August flow 200. Write in Europe/Rome and restore in UTC and America/New_York via Firestore and browser persistence. August gain 1200 − 1000 − 200 = 0. Heatmap and presets must agree. Losing the flow gives +20%. |

## 5. Evidence and implementation gates

The reviewed draft at base `d9dd1ba8` matched Opus’s SHA-256
`99ea017f9685a1290a772573d505c7805203965e926a989c27fb408eeaa1617a`.
All ten findings were checked against that code. R1 and R2 describe hazards
of a partial conversion. Passing Italian instants into existing CUSTOM
parameters in UTC selected January through March, and in Tokyo February
through April. These probes simulate the proposed boundary change.

Separate Vitest processes in Europe/Rome, UTC, America/New_York and Asia/Tokyo
also exercised the March-only income, ledger coverage and amounts, monthly
IRR anchor, pension start and effect, YTD selection, restored timestamp in the
heatmap and linked dividend adjustment. C8 tested the reference year and C9
the decoded timestamp only. The queries, adapters and cache lifecycle were
inspected in source. Real persistence and email integration remain to test.

Before changing production code, add failing regressions with independent
arithmetic in comments. Run the four zones in separate processes in CI
(the existing job sets Europe/Rome). Use emulators for Admin windows,
account isolation, linked receipts and cache round trips. Capture report
data and prompts locally. No live AI, email or production access is needed.

## 6. Implementation evidence (Codex)

The implementation started from `b97f6768` (PR #356 merged, all checks green).
Before editing production code, a regression suite reproduced the lost March income,
R15's lost January income, the August ledger month, the shifted month label,
CUSTOM baseline selection, IRR anchor and the unchanged cache key in UTC and
America/New_York. The Tokyo process also reproduced the shifted bounds and
CUSTOM selection. The pension test's argument order was corrected so the
Rome run's initial pension assertion is excluded from that evidence.
The branch was fast-forwarded to `5d814c2c` after subsequent merges into `origin/main`; their changed files did not overlap the REN11 implementation.

The later emulator regressions were also run against the untouched updated base
under `TZ=UTC`. C3 returned March expenses 0 instead of 50. R9 lost the
unlinked interest adjustment (absent instead of −100). C6 fabricated a
creation date at read time instead of preserving absence. All three are
independent red reproductions of the old runtime behavior.

Regression destinations:

- `__tests__/ren11.test.ts`: arithmetic, explicit measured months, Italian
  boundary/rollover instants, trade source, pension entry and accounting month,
  heatmap, midpoint IRR, cache-key rollover and rolling gaps.
- `__tests__/ren11Emulator.test.ts`: real Admin expense/dividend windows and
  sub-ms precision, inclusive client distinction, both comparisons, assistant
  context, report lengths, isolated dividend links and legacy pension readers.
- `__tests__/ren11CacheEmulator.test.ts` and `scripts/checkRen11Emulator.sh`:
  old/cold/warm/forced cache paths and a Rome write read by separate UTC and
  New York processes using Firestore and the persisted-query codec.
- `__tests__/performanceQueries.test.ts` and `__tests__/analyzePerformanceRoute.test.ts`:
  shared clock and placeholders, measured month labels and actual AI prompt
  dates. The provider is mocked.
- `e2e/performance.degraded.spec.ts`: mounted rollover, Tokyo picker selection
  and restoration of the real IndexedDB payload in UTC and New York.

The additional integration tests exercise the periodic report B5 scope,
including the comparisons and its commentary context. No mail is sent and no
AI provider is called in these regression tests. Weekly budget remains D-REN40.

### Verification on the implementation worktree

- Dependencies: Node 24, Java 21, clean `npm ci`; dependency tree valid.
  The #356 checks (CI, rules and Vercel) passed.
- `tsc --noEmit` and ESLint over the workflow's source directories: passed.
- Full Vitest under `TZ=Europe/Rome`: 9,351 passed, 8 skipped (461 files
  passed, 3 skipped). The focused suite passed all 39 tests in each of the
  four separate timezone processes.
- Firestore rules: 57 passed. REN11 emulator integration: three tests in
  Rome, three in UTC, then one Rome writer and one reader each in UTC and
  New York, all passed. Browser persistence is covered separately in Playwright.
- Production build with demo configuration and `perf:build`: passed.
- Full emulator Playwright pass before the final clock/placeholder refinements:
  479 passed, 1 skipped, 6 failed. All Rendimenti and Previdenza tests passed.
  The final focused run (including all six previously failing cases) recorded
  26 passed and 1 failed. All tested Rendimenti and Previdenza cases passed,
  including the three new browser regressions.
- The remaining failure was the advanced settings legacy format notice after
  a successful v2 write. A repeated run on the unchanged base `5d814c2c`
  reproduced the exact assertion failure once in four attempts. The other
  five failures passed individually both on the base and in the final run.
  Two of the full-run mobile failures followed the desktop dividend test's
  focus assertion failure, which left a synthetic paid dividend in the seed
  account (28.44 EUR), changing the row count and cashflow total. The FIRE
  geometry and settings dividend-sync timeout also passed on both replays;
  their intermittent full-run failures were not reproduced on the base.
- Bundle budget on the updated base already exceeded the ceilings for
  Panoramica (660.8 / 644 KB gz), Allocazione (716.5 / 688) and Cashflow
  (840.8 / 804). The implementation measures 660.7, 716.6 and 841.3 KB
  respectively. The three ceilings already belong to the outstanding slimming
  work (see `doc/cronologia.md`, 2026-12-20). Five newly crossed ceilings
  were adjusted with `raisedBy` and recorded in the speed guide; after the
  adjustment, only those three pre-existing budget violations remain.
- Mobile census on the same implementation snapshot (production-format emulator
  build): all 66 measurements, 390/768/1024, completed. Rendimenti and Previdenza
  passed at every viewport. Mobile budget remains red in Cashflow › Tracciamento,
  Allocazione and Allocazione › Strategia, the three surfaces recorded on
  2026-12-20. The mobile ceilings were left at their existing values.

During the subsequent pause #355 (TB4, Analisi) and #360 (Buste paga) landed.
The branch was fast-forwarded to `6b360c17` and the three overlapping local
changes (one formatter test and two documentation files) were reapplied,
retaining the additions from main. The REN11 production changes are unchanged.
The new baseline was also built and measured independently. On `6b360c17`
Panoramica, Allocazione and Cashflow already measure 661.0, 717.0 and 840.9 KB
gz. REN11 measures 661.0, 717.1 and 840.5 KB gz respectively. The final budget
ratchet replaces the earlier snapshot's five increases: Analisi stays within
706 KB after TB4; Settings instead crosses its ceiling by 0.2 KB. Traguardi,
Hall of Fame, Storico and Rendimenti still need their 1 KB ceiling increases.
The final gzip check is red only on the same three pre-existing routes.

On the new baseline, TypeScript, ESLint, full Vitest (9,356 passed, 8 skipped),
the 39 focused tests in each of the four timezone processes, and `perf:build`
were repeated successfully. The emulator and browser results above refer to
`5d814c2c` plus the same REN11 runtime changes. The owner's guided tour
was completed on 2026-12-23. The final base `6595d0e3` incorporates #363, a
documentation-only change with no overlap with REN11. On 2026-12-23 Giorgio authorized the implementation commit, push
and draft PR for Opus review (D-REN42), keeping the pre-existing gzip and mobile
budget violations in the separate slimming work. No existing red ceiling is
increased by this implementation.

### Independent implementation review (Opus, round 1)

[PR #364 review](https://github.com/Ciocc128/net-worth-tracker/pull/364#issuecomment-8005927595)
reviewed `7f52779e` on base `6595d0e3`: no blocking findings. TypeScript and
24 focused tests each in UTC and Asia/Tokyo were independently rerun. The PR's
`check`, `rules` and Vercel checks subsequently passed on that SHA.

1. Rolling CAGR and Sharpe annualize over the actual calendar-month span of
   the selected snapshots, which can exceed 12 months if a snapshot is
   missing. The reviewer reproduced R06 with December 1000, January 1100,
   then flat, June missing, and next January 1210, at zero risk-free rate:
   CAGR 21.00% → 19.24%, Sharpe 1.56 → 1.43. With complete histories the
   values are unchanged. Keep this calendar correction; selecting the actual
   last 12 calendar months (10% in R06) remains REN4.
2. If a system clock correction makes the midnight timer fire before Italian
   midnight, the unchanged clock can prevent rescheduling until focus,
   visibility change or reopening. Inferred from source, not reproduced. The
   existing browser rollover test uses focus. A fake-clock regression and
   rescheduling are tracked separately in [the backlog](https://app.todoist.com/app/task/6jFcHV8vqf738JPr).
3. The specification index and decision register now reflect D-REN42.

The review calls for documentation changes only in this PR, with no second
review round. The owner's guided tour was completed on 2026-12-23, and the PR is merged.
