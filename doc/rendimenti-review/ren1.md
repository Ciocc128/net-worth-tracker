# REN1 including REN2 — Reconcile flows between snapshots and convert them to euros

```
Categoria: Critico e diffuso (D-REN91)
Motivo: resolvePerformanceBase and both merges in performanceService change capital, gains,
        TWR and the series used by charts, attribution and reports.
Specifica: Codex | Critica: Claude (fresh session, 2026-12-30) | Codice: Codex (PR 1, owner assignment), Claude (PR 2) | Review: independent provider required
Verifica: independent arithmetic before code, failing regressions, UTC and Europe/Rome,
          emulator parity, read counts, cache replay and Mac checks.
```

2026-12-30 · **Specification approved by the owner at `459e92e821a11752aaad844838b45b52213ee17e`**.
Revised after Claude's critique of `9cd0faa3` and verification of `4a7b7e6b` · [Task and evidence](tasks.md#ren1--reconcile-flows-between-valuations-including-ren2) ·
Base `Ciocc128/net-worth-tracker:integrazione/rendimenti-nucleo` at `84f2ab2ed02b60130a9291e176f3b02c04b3550e`.

The owner assigned Codex the first implementation stage after specification approval (D-WF-25, D-WF-29).
Codex cannot review its own implementation. On 2026-12-30 the owner also confirmed [D-REN91–99](README.md#310-ren1-decisions)
and chose option A for Rendimenti, approving the sketches in §§ 4.1–4.6. Secondary copy was approved on 2026-12-31 (§ 4.7, D-REN101).

## 1. Outcome and scope (AFU)

A person opening Rendimenti after missing two snapshots can tell how much capital crossed the chosen boundary
and how much the investments earned. Buying and selling a position before the next snapshot still affects the
answer. A change in the number of foreign units uses their euro value. A person exporting the same period gets
the same capital, gross distributions and gain.

Include ledger, quantities, applied cash movements, contributions, trading fees, withholding, distributions,
coverage and traceability. Keep savings, gross purchases and net capital as distinct answers.
Preserve existing scope, valuation and pension entry, Italian dates, closed-month policy and REN15b's capture.
Leave timing and full cache precision to REN16, opening and invalid chain policy to REN10, XIRR to REN17b,
Previdenza parity to REN7, attribution redesign to REN22 and general costs to REN20/21. No repricing, edits to
source history, inferred daily valuations, new benchmark method or change to Cashflow.

### Evidence on the base

Line references below are relative to this SHA. The audit describes an earlier tree.

| Source | What actually happens and consequence |
| --- | --- |
| [Audit](audit.md) lines 25–26, 89 and [REN15b](ren15b.md) line 313 | R01 and R02 persist. `lib/utils/portfolioFlows.ts:155–171,208–213` visits only endpoint IDs and the closing ledger month. `lib/utils/cashFlowMap.ts:78–86,174–198,257–267` substitutes only that month, then sums every month. The gap sum itself is correct. |
| Audit line 31 and [guide](../guide/rendimenti.md) lines 122–139 | R07's old writer reference now points into a result type. `lib/server/portfolioSnapshot.ts:62–70` stores native price and calculated total separately. `lib/utils/portfolioFlows.ts:175–181` multiplies by native price. Even the total can lack FX evidence (`lib/services/assetService.ts:571–583`, `lib/utils/costBasisEur.ts:50–53`). |
| Guide lines 130–137 versus [task](tasks.md) lines 213–221 | Ignoring trades before the base saw a position protects imported history but loses a complete round trip. This is a requested change to the guide's rule. Also `portfolioFlows.ts:168` tests any money key, including a sale, although the comment says bought. |
| REN15b line 463 versus `app/api/performance/expenses/route.ts:36`, `lib/server/performanceExpenses.ts:83–100` | Daily cells are a future contract. The route still omits `dated`, as described in the guide at lines 356–363. REN15b § 4.2 line 205 supplies waiting rows but `lib/utils/runningMonth.ts:113–126` projects only counted receipts. |
| REN15b lines 111–113 versus `lib/utils/captureResolution.ts:40–65,94–116` | The stored copy is richer than the resolved answer. Transfer fee IDs, debt ID and dividend generation/type flags are absent from the reader allowlists. `expectedFrom` survives separately. `lib/utils/performanceAttribution.ts:257–274` and `lib/services/dividendReceiptsService.ts:41–48,61–74` omit the closed receipt ID. |
| [REN15a](ren15a.md) lines 160–171 versus `lib/utils/expenseDays.ts:44–47,60–74,157–178` and `lib/utils/performanceExpenses.ts:13–30` | Pending and foreign rows force originals, skipped legs and uncertain days do not. Neither the cell nor the closed wire guarantees skip information. The fee marker can be synthetic (`lib/utils/expenseTotals.ts:192–200`). Original identity cannot be recovered by grouping. |
| D-REN54 and REN15b line 330 versus `lib/utils/returnFlows.ts:105–134` | Only an existing expenseId suppresses the manual row. A closed unlinked receipt and manual row can both count. In a capture only the row counts while the receipt waits. |
| [Dossier](README.md) lines 365–373 versus `app/api/ai/analyze-performance/route.ts:369,384,395` | The prompt names the branch but supplies savings for a decomposition that needs external capital (`lib/services/performanceService.ts:1031–1036`). Pass F and G explicitly alongside separately labelled savings. |
| REN15a line 160 and REN15b lines 76–80 versus `lib/services/expenseTotalsClient.ts:36–43` and `lib/server/monthlyEmailService.ts:1611–1615` | A missing source date can become today in the SDK fallback or email. Preserve unknown precision before mapping, reject if even the month is unknown. |

## 2. The rule

In words, follow the same portfolio from one observed value to the next. Choose one source of capital for
that entire span. On measured spans reconstruct what moved in each included account, add the investment
and pension sides, then remove gross distributions earned inside. Explain the unexplained balance change
once. On savings spans use the savings evidence once. Keep the date and source of each part for the next task.

### 2.1 Coverage and time

Resolve `resolvePerformanceBase` on all history, including the existing exclusion backfill, roles, cash switch,
opaque assets and pension entry. Sort by Italian month. Use original breakdowns for coverage and projected
values for V. The interval I = (opening month end, closing month end] includes **every** intervening month.
For a ready running month use the day and sources of that capture only. Retain REN15b moves, exclusions,
waiting reasons and withholding of the whole running month. A withheld March after January and a missing
February ends in January. Never move February's events into January. A closed month counts whole even
after a late edit. Resolve identities before slicing a report, then select whole observed pairs only.

- M when the existing subset predicate (`performanceBase.ts:453–455`, including pension IDs) holds and
  both raw endpoints have usable nonempty breakdowns. A missing intermediate valuation makes no difference.
  No movement gives a measured zero in every covered month.
- C for the whole portfolio under today's predicate, or for the **entire** pair when either breakdown is
  missing or empty. Always display legacy subset C as an explicit Cashflow estimate.
  Resume M only at the next eligible pair.
  Missing identity or conversion within an otherwise measured pair is a data issue, never permission to
  silently switch methods. An unavailable input must stay distinct from a known zero.

### 2.2 Securities and FX

Index all trades by original ID, asset and effective Italian date, keeping stable replay order. Visit the union
of endpoint assets and all traded IDs in I. Resolve scope independently on each side of a trade. An excluded
security can still move included cash. If the asset card was deleted but the ledger was kept
(`lib/utils/assetUsage.ts:190`), use the projection's default for an unknown ID (inside unless explicitly
excluded). Flag the unknown classification. Never infer a cash link from it.

For an included trade at EUR unit price p, quantity q, EUR fee f and sale withholding t, use:

| Event | Security S | Applied cash inside L |
| --- | ---: | ---: |
| Buy | qp + f | −(qp + f) |
| Sell | −(qp − f) | qp − f − t |
| Migration baseline or adjustment | 0 | 0 |

Use stored `priceEur` and `computeCashDelta` after baseline, link and skip checks. A linked trade fee row is
informational. No cash link means no invented settlement. An external sale already removes the pre-tax proceeds
from the security, so never subtract t a second time on M. Resolve trade IDs even when net money is zero.

**Which trades enter S.** For each security take q₀ and q₁ from the two breakdowns. An absent
line in a complete breakdown and a zero quantity are both zero. Missing breakdowns instead select C.
Let n be actual units bought minus actual units sold in I. Exclude baselines and resets from n and S.
Compare quantities using the ledger's EPSILON (`lib/utils/assetTransactionUtils.ts:28`), never by rounded euro value.

| Opening | Closing | Security flow on M |
| --- | --- | --- |
| Zero | Positive | Take S for all real operations in I. Add only the entry Q calculated below. |
| Zero | Zero | Take S only for a cycle that replays from zero back to zero within I. Otherwise take S = Q = 0 and record “never observed”. Retain any independent applied account side. |
| Positive | Either | Keep ledger money from coverage onward, zero when covered with no trades. On the uncovered part only, take Q = change in units × reference unit value. A baseline can establish the quantity at the boundary (B14). Never add the full endpoint change on top of S. |

**First appearance (zero to positive only).** Replay the asset's full eligible ledger before
slicing the report. Let qᴸ₀ and qᴸ₁ be ledger units at opening and close. Include late trades by
economic date for whole closed months and only eligible copied trades for a running close.
Baselines and absolute resets affect replayed quantities but never n or S. Apply these tests in order.

| Ledger evidence through the close | Entry Q |
| --- | --- |
| No records yet | q₁ × u₁. A trade dated after this close cannot establish coverage here. |
| Ledger present, qᴸ₀ = 0 and no baseline in I | 0. Take S alone, even when a late trade or split changes the observed quantity. |
| Positive qᴸ₀ or a baseline in I | (qᴸ₁ − n) × u₁. Value the pre-existing units once at entry. |

Never subtract n from the observed closing quantity to reconcile a lagging snapshot. For a baseline
of 10 plus a purchase of 2 at 100, qᴸ₁ = 12 and n = 2. At u₁ = 100, Q = (12 − 2) × 100 = 1000,
S = 200 and F = 1200. The positive-opening case B14 and the zero-to-zero cycle test stay separate.

For the zero-to-zero row require adjusted n = 0 and no negative intermediate holding. A sale followed by a buy
of the same size cannot open a long cycle. Only in this row, allow a documented adjustment **between**
real trades to change replayed units. An adjustment is an absolute reset (`types/assetTransactions.ts:36`).
Use reset quantity minus replay quantity as the change for this test alone. Buying 5, resetting to 10
and selling 10 gives 5 + (10 − 5) − 10 = 0. No money for the reset. A baseline cannot open a cycle.
Manual noncash values, property, debt and pension have no Q. A baseline or a first appearance never
supplies a dated purchase. Keep Q at interval precision.

**Unit value.** For linear positions use u = sum of snapshot totalValue / sum of snapshot quantity
for that asset at the close, or at opening for a complete exit. Apply the same unit used in V even
when the valuation itself may be wrong. Skip division for a zero change. Combine duplicate rows before
division. A missing or nonfinite required total, zero reference quantity or nonfinite result makes the
required amount unavailable. There is no native-price fallback, second GBp conversion or new FX lookup.
If a known foreign unit equals the native quote (or GBp divided by 100), flag possible missing FX.
A true rate of one can trigger this warning. Without currency metadata mark provenance unknown.
Neither warning changes the figure. No new snapshot FX fields. This rule only reconciles to the stored
valuation. Real foreign expense amounts still require conversion under REN15a § 3.
If unavailable, leave an uncertain cash leg in R on M. If the money itself is needed for C or D,
apply B08 only to dependent figures.

### 2.3 Cash, distributions and funds

For each included cash account a let b be its balance in account units. Use ΔBₐ = (b₁ − b₀) × u₁,
using the opening unit on exit and zero flow for unchanged units. A missing account endpoint means zero
only with a complete breakdown. The change in value of the opening units due to FX remains gain.
Collect signed, applied legs Lₐ. Use `appliedBalanceEffectsOf` on eligible rows,
including both sides of transfers, excluding skipped sides and pending effects. A positive income adds,
a payment subtracts. On original rows resolve transfer fees and debt instalments by their own IDs.
Count an actual separate debit once. No inheritance of a link from an earlier instalment.

**Payer eligibility.** Apply exclusions first. An excluded payer stays outside. For each other
security, inspect the raw opening valuation before slicing history. The opening controls this test
regardless of the branch or the availability of closing detail.

- **No usable opening breakdown** (missing or empty under `hasAssetBreakdown`). Keep the payer
  inside as in `lib/utils/returnFlows.ts:108–120`. Flag incomplete payer history. Apply this to
  whole-portfolio C as well as legacy subset C. Missing detail supplies no evidence of pre-entry.
- **Usable opening breakdown.** Require positive units in a valuation up to and including opening,
  or an admitted real purchase in I before payment. Use § 2.2 for admission when both breakdowns
  exist. If only closing detail is missing, a real purchase in I before payment still qualifies.
  A backdated purchase before I alone is insufficient. A later sale preserves earlier observation.
  For same-day events without proven order, rely on prior observations and flag uncertain timing.

Use this one result for D, C withholding, attributed receipts and printed gross/net totals.
A pre-entry receipt has no included gross or withholding. Its applied credit inside is external capital,
even on C when the dividend category removed that income from savings. If already in ordinary savings,
never add it again. Keep the existing account rule for standalone interest.

For a receipt the income row supplies the applied net leg once. The registry supplies gross, net and payer.
Subtract gross only for a payer inside, even with outside destination. Unnamed dividend-category income
remains interest under the existing account rule until explicitly matched. For an unlinked settlement retain
the observed change in the residual. Never add an unlinked income or expense to M. Do not erase an unlinked
security trade. Flag unresolved funding even when the residual happens to offset it.

Use the fund's `valueEffectMonth` (createdAt, else date) and actual effect day when proven. Link the
voluntary transfer by `linkedExpenseId`, checking source, destination and ownership. The fund is never a
second cash destination. On M the applied account debit belongs to L, the included fund gets +amount once.
On C transfers are absent from savings, so use only the crossing. TFR, employer and payroll voluntary
payments originate outside. Retain the existing missing-source toggle convention only as a flagged estimate.

| After entry, cash / fund | M cash, fund | C pension |
| --- | --- | --- |
| in / in | −x, +x | 0 |
| out / in | 0, +x | +x |
| in / out | −x, 0 | −x |
| out / out | 0, 0 | 0 |

Before and during entry treat the destination as outside for individual contributions. At entry add E,
the entire projected fund value, once with zero weight. Keep any included source debit. A subsequent
contribution in a gap uses the pair's branch even if its own month has no snapshot.

### 2.4 Formula

All sums refer to I. Positive F enters the base. D is gross paid by included payers. P is the pension
channel excluding E. Amounts below are EUR after § 3 grouping.

```
Rₐ = ΔBₐ − Σ Lₐ
Fᴍ = Σ S + Σ Q + Σₐ(Σ Lₐ + Rₐ) + Pᴍ + E − Σ D
Fᴄ = savings + trade fee rows already expensed − sale withholding
     − included-payer withholding under the category rule
     + outside-payer credits inside omitted from savings + Pᴄ + E
G  = V₁ − V₀ − F
r  = G / (V₀ + (F − E)/2)
```

Since Σ Lₐ + Rₐ = ΔBₐ, **Fᴍ = Σ S + Σ Q + Σₐ ΔBₐ + Pᴍ + E − Σ D**. Assert both forms agree.
Uncertain settlement timing alone never removes a REN1 figure. Missing money or unresolved duplication
is a separate issue. The ledger, fund and distribution classifications must still be correct.

C keeps the existing F08 savings convention (income excluding dividend-category income minus spending,
transfers omitted, fee add-back once). An unlinked ordinary row enters C once. Never add ledger purchases
to savings. C cannot reconstruct outside funding missing from savings. Flag this limitation where applicable.
A missing savings row and an unrelated salary must lead to the same coverage classification (A03).
Show the estimate even with zero ordinary income. Carry the estimate label into any period containing
such a pair, including mixed M/C windows. Whole-portfolio C is unaffected. A genuinely missing amount
still follows B08.
Keep the existing guards of `subPeriodReturn`. The residual belongs at the
**interval** midpoint, separately per account. Keep dated legs even if they cancel. For REN16 only,
day precision allows (Ddays − d)/Ddays, month precision the midpoint of the measured part of that month,
interval precision the midpoint of I. No 15th from a synthetic monthly row, no capture hour, no new weights here.

## 3. Technical design (ATE)

### 3.1 Pure pipeline and types

1. Split scope and pair planning from money in `lib/utils/performanceBase.ts`. Preserve
   `resolvePerformanceBase` as the only scope authority. Replace the closing-month set passed to
   `classifyContribution` (lines 378–401, 457–467) with membership of the effect month in its pair.
   Return a plan even before expenses arrive. No calculation from incomplete setup on a cache hit.
2. In `lib/utils/portfolioFlows.ts` replace the month-only `indexLedger` and
   `computeMonthlyPortfolioFlow` with an ordered per-asset index and `securityLegsForInterval`.
   `buildPortfolioBoundaryFlows` walks pairs once with advancing event cursors. Use pure
   `snapshotUnitEur` for Q. Index replayed endpoint quantities, baseline presence and real net units
   with the existing order and replay effects (`lib/utils/assetTransactionUtils.ts:98,181–300`).
   Distinguish no ledger records from zero units. Preserve precision until conversion. No Firebase here.
3. In `lib/utils/returnFlows.ts` make one `resolveDistributions` feed both corrections and printed totals.
   In a new `lib/utils/reconcilePortfolioFlows.ts`, `resolveRowLegs` checks IDs, side, effective date,
   currency, settlement and scope before grouping. `reconcileInterval` adds per-account residuals,
   fund flows and the selected corrections. Retain the rejected evidence and reason separately.
4. Suggested contracts in `types/performance.ts` (names illustrative):

| Type | Required information |
| --- | --- |
| IntervalPlan | opening/closing keys, inclusive end day, months, V₀/V₁, scope key, M or C and why, pension entry, captureKey |
| FlowLeg | signed integer EUR cents, interval ID, day, month or interval precision with matching bounds and timing confidence, source kind, channel, asset/account, original IDs or cell provenance, operation ID if proven, side and scope |
| IntervalResult | plan, ordered legs, F, E, G, grouped gross/net, coverage (complete, estimate, unavailable), reason codes, per-account residual trace |
| Period result | ordered pair references, monthly CashFlowData view, totals and coverage, version and captureKey. Unavailable money is nullable with reason |

Sort by interval, effective time, stable source ID and side, retaining the precision tag. Deduplicate by
owner, source, original ID and side. Multiple legitimate sides of one operation survive. Two versions
of one ID require REN15b precedence or failure. Validate reciprocal links when present. A confirmed income group follows § 3.3.
An anonymous daily group never claims an original ID. No matching by amount, date plus amount, proximity
or list order, even for one candidate.

D-REN71 applies after row checks. For each resolved channel and side group by Italian day, account,
destination, type, category, subcategory, trade-fee flag and sign. Keep the contributing identities.
Apply `roundToCents` once per group, convert to integer cents, then sum. Keep month-only and residual
groups separate. Use the same keys for real rows and daily cells. Derive a trade's opposite principal
from the same rounded amount, check against the actual booked settlement. Report any observed difference
through the residual. Keep precise totals upstream of display rounding.

### 3.2 One projection for all callers

`mergePortfolioFlows` in `lib/utils/cashFlowMap.ts` should materialize one row per covered month,
including empty M months with portfolioFlow = 0. Keep savings on their own fields. Place known legs in
their month and interval-only amounts in the closing bucket **for compatibility only**. Never label that
bucket as the economic date. Store S, Q and cash in portfolioFlow, −D in measuredAdjustment, C corrections
in cashflowAdjustment and pension including entry in pensionFlow (entry also tagged in pensionEntryFlow).
Do not feed reconciled totals through the old adjustment merge again. Preserve
`externalFlowOf` as the single monthly sum. Assert Σ monthly external = F and Σ entry = E per pair.
Do not answer a partial pair by slicing compatibility buckets.

`buildFlowIndex` and `subPeriodFlow` return the reconciled sum, entry and span for exactly one observed
pair, with a coverage check before numeric use. Keep month summation for legacy callers only where
equivalent. Preserve `buildCashFlowMap`'s chart fallback without adding opening flows.
The measured month count includes zero months, while the observation count stays one per pair.
`summarizeCapitalEntered` (`performanceSummary.ts:770–801`) and metrics use the same channels.
Keep the existing display convention for whole euros, never feed rounded labels into math.

| Caller on the base | Change |
| --- | --- |
| `lib/services/performanceService.ts:987–996,1639–1651` | Replace both independent pipelines in calculatePerformanceForPeriod and calculateRollingPeriods with one period projection. Prepare once, reuse across all windows. Keep existing window selection. |
| Same file lines 221–228, 368, 462–467, 1036, 1730–1738, 1780–1789 | TWR, current monthly IRR adapter, volatility, gain/ROI/CAGR, chart and heatmap consume that view. No new IRR dates. Risk, consistency and growth follow the same series. |
| `lib/utils/drawdownSeries.ts:67–80`, `lib/utils/performanceAttribution.ts:154–211` | Index, drawdown and underwater chart, attribution gap gain and residual use the identical pair. Preserve price attribution and existing fund attribution limits. |
| `lib/services/performanceService.ts:1434–1544`, `lib/query/performanceQueries.ts:299–302` | Standard and custom setup reconcile after measuredInputs and the resolved expense reading. Supply the same result to hooks and page. |
| `lib/services/pdfDataService.ts:622–690`, `lib/server/monthlyEmailService.ts:1535–1553,1663–1683` | Resolve full relevant history before projection. Provide the same IDs and applicable pair sources, including links outside the requested window. |

### 3.3 Explicit reconciliation (D-REN54)

**Find candidates.** Keep `expenseId` for generated income. For an otherwise unlinked receipt,
inspect unclaimed dividend-category income in its Italian payment month and the adjacent month on
each side. Use the same search in reverse for income at a window edge. A candidate is only an invitation
to review. Never infer identity from amount, dates or uniqueness. Resolve explicit IDs across the entire
history, including outside this search range. Count the distribution on the payment date, the cash
effect on the row's effective date. Never shift either to make the dates agree.

**Confirm.** Propose an owner-only server action. Write optional `matchedExpenseId` on each selected
dividend in one transaction. Each dividend can refer to one income. Several dividends may refer to
the same income only as an explicitly confirmed group. Read the stored receipts, income and existing
claims in the transaction. Reject a foreign owner, wrong row type, missing row, stale selection,
existing generated link or competing group. Validate the entire selected net sum against the income
in compatible currency and cents after explicit selection. This is a consistency check only. Reject
partial allocation. Serialize competing claims on the same row, including disjoint selections, and
prove the race on emulators before enabling writes. Repeated identical requests are idempotent.

**Remember “Distinti”.** The server must persist the answer on the dividend document, for example
in `distinctIncomeReviews` keyed by income ID. In an owner-authorized transaction verify both IDs,
ownership and the reviewed economic versions. Bind the answer to that pair and those versions,
excluding review metadata itself from the comparison. Repeated answers are idempotent.
A valid dismissal suppresses only that candidate, including after reload. It leaves amounts,
payment eligibility and other candidates untouched. Reopen review after a relevant edit, replacement
or explicit undo. A confirmed match supersedes any dismissal for the pair.

Read the dismissal as warning metadata on every surface, including SDK fallback and email.
For the running month compare the reviewed versions to the captured inputs. Only the warning may
clear immediately for an identical pair. Never substitute live amounts or promote a waiting receipt.
Invalidate cached warnings on save and undo even if the numeric metrics are identical.

**Prevent another payment.** `lib/services/dividendIncomeService.ts:356–398` runs manual sync via
`createExpenseFromDividend` (169–179). The cron calls `payDividend` directly
(`lib/server/dividendProcessor.ts:289–327`). In `payDividend` after the owner check and before any
credit (100–145), check the stored manual link in the same transaction as the existing expenseId guard.
A match returns a distinct skipped outcome. Update callers and counters so a skip cannot be reported
as a newly created or generated row. Check list filters too, including `dividendLedgerSync.ts:49`.
If payment commits first, confirmation must re-read and refuse the already linked receipt. If confirmation
wins, both payment paths skip. No automatic reversal of an already posted duplicate.

**Undo and edits.** Remove a group's manual links together on explicit undo. Warn first that this
makes receipts payable again. Never create, edit or delete the manual income or touch balances through
confirmation, correction, receipt deletion or undo. Revalidate claims after edits and restores. Flag
broken groups for review and keep the payment guard until explicit release. No separate assertion
collection or new client permission (`firestore.rules:136–144`). Confirmation and its UI are required
for A05 and K5–K7 before REN1 can close. Implementation requires a separate go-ahead.

**Read.** Preserve document ID and the new field in `lib/services/dividendReceiptsService.ts:41–48,61–74`,
the Admin and SDK mappings, receipt types and `captureResolution.ts`. Extend `closedRowsNamed`
(`lib/server/runningMonthReader.ts:75–77`) and `countMovements` to check manual links as well.
Only a counted row or an eligible named closed row supplies D-REN76 evidence. Use the resolved
`waiting` list for review candidates only. A confirmation blocks live payment immediately. Running
performance changes **at the next capture**, never by joining a live confirmation to an older copy.
Closed history uses stored links. If a closed receipt refers to a running row, apply suppression in the
running month only when the link is evidenced at capture. Freeze those cross-month IDs in the server-only
copy at the same read instant (including explicit empty coverage). The existing serializer lists
only the four monthly sources (`lib/utils/runningMonthCapture.ts:102–109`). An April copy does
not itself contain a March dividend. Use an owner-filtered lookup for links to copied income IDs
and count its bytes against the existing oversize limit. A legacy copy lacking this
information defers this cross-month correction until a compatible capture or month close. Do not query
live running rows to fill a missing copy. No promotion of pending, future or skipped credits.

**Project.** Consume the manual row once across the group. Suppress standalone interest, retain the
single actual cash effect, sum eligible gross and net by receipt. On C classify the net shares by payer
without duplicating the credit. Carry all manual links through `returnFlowTokens` and invalidation.

**Before confirmation (B6).** Keep the existing calculation visible with a review warning. In a closed
month both eligible sources count separately. In a ready running month the waiting receipt still waits
and the eligible manual row counts. A candidate alone never removes a figure, invalidates a window
or establishes a match. Keep the warning on affected results until the effective reading resolves
the candidate. A distinct answer clears that candidate without changing the amounts. Confirmation
of the same income corrects the totals when the link enters the reading. Recompute the warning
even if the amounts are unchanged.

### 3.4 Reads and cost

Keep `/api/performance/expenses` and the read-only transaction. Both modes return REN15b capture state,
key and waiting evidence. Extend the resolved allowlists and wire in § 1, including skipped sides,
uncertain dates, fee and debt links. Reuse schema 1 where fields exist. Do not recover missing running
fields from live documents. Use `dated: true` for the performance flow read, with verified REN15a yearly
pairs and the existing category carve-out (`lib/utils/expenseTotals.ts:474–517`). Preserve the live
PDF sections separately. Use the captured rows only for running performance.

Use the existing REN15a pairs. No certification, schema change or full-month query triggered by a
trade-fee flag. A grouped trade fee has zero settlement effect. Transfer fees and debt instalments
with ordinary applied debits can use their cash effects without inventing operation IDs. Match a
voluntary contribution from its own link and fund destination, never from a cell amount. Where the
link is needed, fetch only that original for classification. Do not add its cash side to the group
again. Retain the real dividend category carve-out. If a named original is already represented by a
cell, use it for identity only. Existing verification failures, incompatible data, oversize, pending
and foreign rows follow REN15a's whole-month fallback. No direct client reads of daily data.
On route failure use closed SDK originals with null fingerprint and withhold the running month.

A legacy cell cannot certify a certain day or an unskipped side. Keep its timing provisional where
that matters. For an unresolved leg leave the unexplained amount in the account residual. Do not
invent precision or change M's total. On real rows retain the exact skip and no-day rules. Before
REN16 uses these dates, prove equivalence or provide a coordinated versioned reader, writer and
repair path for `no-day` and `skipped`. Unknown reasons currently mean broken
(`lib/utils/expenseDays.ts:137–138`). Older pairs cannot prove either check. This dependency
authorizes no separate deployment to main.

Email must read original expenses for the actual span, plus candidates at its boundaries. Extend
`readReturnReceipts` (`monthlyEmailService.ts:1535–1558`) to resolve both link fields outside the
window, deduplicate by receipt ID and retrieve all members of a confirmed group. Never use send
time as a missing effect date. Restrict numeric projection to the report's own pairs.

Relative to REN12a/15b checks budget one daily document per eligible year on a flow miss, U additional
unique named lookups, H additional boundary or group documents and N originals in genuine fallback
ranges. Coalesce ranges. Two years + three lookups + one boundary document + 40 originals = 46
lookups before query minima, retries and overlap. Five years of monthly purchases with fees alone
need up to five daily documents beyond existing totals and checks. A forced fallback on 3600 rows
per year would instead return 5 × 3600 = 18000 rows. These are synthetic scenarios, not measurements.
Count cross-month capture link reads separately on the writer. No query per pair. Measure cold, warm, forced, custom, PDF and email separately.

### 3.5 Versions and cache

Use a versioned performance wire, `CACHE_MATH_VERSION` v13-fork → v15-fork and
`PERSIST_CACHE_VERSION` 4 → 6 (including the review fix after v14-fork and 5). Reject old shapes. Keep schema 1 readable, with an optional cross-month link list in the capture payload.
Verify that old decoders ignore this extension. Leave the monthly totals schema unchanged. Old daily data remains readable by other consumers. Include receipt IDs, manual links, group
membership and distinct review versions in the receipt signature, including on warm reads.
Include opening breakdown availability and ledger replay inputs before the selected period. Keep actual calculation inputs in the key,
including scope, quantities and EUR evidence, signs, source identity, applied state, links, coverage,
adjustments, entry and captureKey. The existing rounded monthly signatures
(`performanceService.ts:1331–1351`) alone cannot distinguish these. If no verified pre-read key is
possible, bypass shared metric reuse until the full reading is available. REN16 owns the final day,
precision and cent-sensitive key and weights.

Preserve [REN15b § 4.2](ren15b.md#42-one-answer-one-capture) ordering even with null fingerprint.
A new capture or changed effective receipt signature between calls restarts setup and key construction before storage. Null
fingerprint forbids shared metric storage. Keep compact monthly projections, coverage and required
attribution inputs on cache hits. Keep full ID traces out of persisted reports. Check Firestore payload
size and bypass oversize writes. Invalidate standard, custom, comparison results, PDF inputs and AI
commentary on relevant trades, assets, receipts, expenses, contributions, matches, snapshot and
settings changes. Retain raw benchmark quote caches. Refresh at Italian midnight and on return.

## 4. Consumers

| Surface | Expected change at equal scope and dates |
| --- | --- |
| Rendimenti, standard and custom | R01 capital falls from 400 to 200, gain from −200 to 0 and interval return from −16.67% to 0%. R02 measured capital rises from 0 to 200. Contributi reports three covered months for that gap. Savings and trade volume stay separate. Growth, risk, rolling, drawdown, heatmap and attribution take the corrected series. No invented monthly cells. |
| PDF | Same pair and totals, including annual baseline and grouped receipt links. A29 once the confirmation is effective shows gross 50, net 37 and gain 50, with the same period rate as the page. Cashflow and FIRE sections retain live inputs. Monthly PDF still has no performance section. |
| Periodic email | Closed pairs only, including confirmed links and cross-month groups. The existing resolveEmailPeriodReturn hero gets 0% for R01, with its own horizon label. Missing performance omits that figure. No new dividend line or change to spending, sales or wealth drivers. |
| AI commentary | AIAnalysisDialog and `app/api/ai/analyze-performance` validation and prompt use the same period, coverage and corrected metrics. For R02 explain zero gain, never +20%. Send only permitted aggregates, no IDs or traces. Omit unsupported claims, discard old text on a new result and test with intercepted requests. |

Carry the C1 estimate label and B6 review warning independently through cached results, the page,
PDF, closed email and AI context wherever the affected result is used. Both can apply at once.
Neither flag means missing money. No new figure is required on a surface that does not show it.

### 4.1 Rendimenti — option A under the verdict

The owner approved §§ 4.1–4.6 on 2026-12-30. Names, dates and amounts illustrate the approved Italian copy.

In `app/dashboard/performance/page.tsx`, use the `scope` of `PageVerdict` alongside `withheldLine`.
Show applicable notices at every width, in the order below, followed by «Base: …». Option B hid the
reasons behind «3 avvisi su queste cifre». Option A shows them without a tap.

| Notice | Presentation | Copy | PR |
| --- | --- | --- | --- |
| Receipt (B6) | Amber box with `--warning*` tokens, icon and «Controlla» (44px below `desktop:`). On phones keep the title and button on one line. | «Un incasso può essere contato due volte.» Only at 1440px add «Cedola di BTP Ghiandaia del 10 giugno: c'è anche un'entrata manuale. Finché non controlli, le cifre possono non essere esatte.» | 2 |
| Estimate (C1) | 12px line without amber | «**3 mesi su 12 sono una stima dal Cashflow:** manca il dettaglio per strumento.» | 1 |
| FX (B4) | 12px line without amber | «**Cambio di giugno non verificato per Nibbio USA:** il valore in euro coincide con il prezzo in dollari.» | 1 |

### 4.2 Contributi (PR 1)

In `components/performance/tiles/ContributiTile.tsx`, when estimated C contributes to the total,
replace «entrati nella base misurata» below it with «entrati nella base · in parte stimati».
On «Risparmio del cashflow» replace «nei 3 mesi senza dettaglio per strumento» with
«stima: 3 mesi senza dettaglio per strumento». Whole-portfolio C stays unchanged.

After a missing snapshot only the figures change, from 400 € in one of three months to 200 € across
all three months. Omit the old sketch's «1 intervallo tra snapshot» row.

### 4.3 Dividendi — Pagamenti (PR 2)

Use the `notice` slot of `PagamentiTile` for a box styled like `ProvisionalCouponBanner`.
Show «Un incasso può essere contato due volte.», «BTP Ghiandaia, 37,00 € del 10/06/2026: c'è anche un'entrata manuale.»
and «Controlla». At every width place «Da verificare» beside the name in the payment row,
using the style of «Attesa» and «Provvisoria».

### 4.4 Confirmation (PR 2)

«Controlla» in Rendimenti and Dividendi opens the same `ResponsiveModal` at width `md`.
The eyebrow reads «Dividendi · Incasso da verificare».

- **One receipt.** Title «Sono lo stesso incasso?». Show «Dal registro» (instrument, date, gross, net)
  and «Dal Cashflow» (income entry, date, account, amount) in separate blocks. Below them show
  «**Se è lo stesso,** conta una volta sola e la cedola non verrà accreditata di nuovo. Il saldo del conto non cambia. Rendimenti si aggiorna con il prossimo snapshot.»
  Actions are «Sono due incassi» (outline) and «È lo stesso incasso» (filled).
- **Several coupons, one income entry.** Title «Quali cedole comprende?». Show a checklist,
  «Scelte 2 cedole · 74,00 €» and «Il totale coincide con l'entrata.».
  Actions are «Sono incassi distinti» (outline) and «Conferma il collegamento» (filled).

### 4.5 Coupon details (PR 2)

For a linked coupon, put «Accredito» first in `DividendRecordDetailsDialog`, above «Date» so it is
visible without scrolling on phones. Omit the box when there is no link.

| State | Copy | Actions |
| --- | --- | --- |
| Linked | «Entrata manuale del 10/06/2026, 37,00 €» · «Collegata da te: conta una volta sola.» | «Scollega» |
| After «Scollega» | «Senza collegamento questa cedola può essere accreditata di nuovo sul conto.» | «Mantieni» and «Scollega» (red) |
| Changed income | Amber box with «L'entrata collegata è cambiata: ora è di 40,00 €» and «La cedola è di 37,00 € netti. Controlla se sono ancora lo stesso incasso.» | «Controlla» |

### 4.6 Other surfaces

PDF and email place the applicable estimate and receipt sentences below the affected figure without
buttons. AI receives the same notices within the aggregate limits above. Without notices, keep the
existing presentation on every surface.

### 4.7 Secondary states

The owner approved the secondary copy on 2026-12-31 (D-REN101). This does not move receipt confirmation into stage 1.

1. **Several receipts.** Show «N incassi possono essere contati due volte.» and let «Controlla» open
   the first case, advancing to the next after each answer.
2. **Update timing.** Use «con il prossimo snapshot» only if the coupon or income falls in the running
   month. Otherwise show «Rendimenti si aggiorna subito.»
3. **Unequal totals.** Disable the filled button and show «Mancano 10,00 €» or «10,00 € in più dell'entrata».
4. **Group link.** State how many coupons «Scollega» will unlink. The action covers the whole group (§ 3.3).
5. **Estimate coverage.** Use «1 mese su 12 è una stima…» for one month or
   «Tutto il periodo è una stima dal Cashflow: manca il dettaglio per strumento.» for full coverage.
6. **Several unverified exchange rates.** Use one line, «Cambio non verificato per 3 strumenti: …».
7. **Incomplete payer history, deleted card or unlinked account.** Put a sentence in «Come si calcola»
   in the affected tile. Add no line under the verdict.
8. **Missing money.** «Manca un importo in euro per calcolare il rendimento.»
9. **Uncertain timing.** In Contributi under «Come si calcola» show «Acquisto e incasso sono dello stesso giorno. Senza un ordine certo conta solo il possesso già documentato.»

## 5. Acceptance cases

Invented EUR, unchanged prices unless stated. Percentages are single-interval fractions converted to
percent, rounded only at the end. Default V₀ = 1000, E = 0. For † use the [REN15b fixtures](ren15b.md#6-acceptance-cases)
(February 2025 close to 10 March capture, viewed on 11 March, except A13). Run both a verified daily read
and original-row fallback for closed fixtures, then replay equivalent eligible movements in a ready copy.

### 5.1 Task examples

| ID | Input and independent arithmetic |
| --- | --- |
| REN1.1 | December 1000, January +300, February −100, March 1200. F = 300 − 100 = 200. On M, R = 200 − 200 = 0. On C the savings are 200. G = 1200 − 1000 − 200 = 0. r = 0/1100 = 0%. One pair. |
| REN1.2 | Cash outside, no position at either end, buy 500, sell 550. F = 500 − 550 = −50. G = 1000 − 1000 + 50 = 50. Midpoint base = 1000 − 25 = 975. 50/975 = 5.13%. Keep both dates. REN16 alone will use 50/(1000 + 500wBuy − 550wSell), e.g. weights ¾ and ¼ give 50/(1000 + 375 − 137.50) = 4.04%. |
| REN1.3 | Two included accounts move 400 together. ΔA = −400, ΔB = +400, both residuals zero. F = −400 + 400 = 0. Same-time weighted sum = −400w + 400w = 0. G = 1000 − 1000 = 0, r = 0/1000 = 0%. |
| REN2.1 | No ledger. Two more units at USD 50 × 0.80 EUR/USD = EUR 40. Closing 10 units worth 400 confirm 400/10 = 40. F = 2 × 40 = 80. G = 1080 − 1000 − 80 = 0, 0/1040 = 0%. |
| REN2.2 | Full exit of five units, opening total 200. Last unit = 200/5 = 40. F = −5 × 40 = −200. G = 800 − 1000 + 200 = 0, 0/900 = 0%. Also sell five of ten with five left worth 200, same result. |
| REN2.3 | Ten new units, 2500 GBp / 100 = GBP 25, × 1.20 EUR/GBP = EUR 30. Frozen 300/10 = 30. F = 10 × 30 = 300. G = 1300 − 1000 − 300 = 0, 0/1150 = 0%. Raw 25000 is pence. |

All six quoted expectations in [tasks.md](tasks.md) lines 217–226 agree under their stated assumptions.
The R07 audit variant is one USD 100 unit × 0.80 = EUR 80, same as REN2.1. The old calculation gives
(1080 − 1000 − 100)/(1000 + 50) = −20/1050 = −1.90%.

### 5.2 Additional cases and all eight † reruns

| ID | Input and independent arithmetic |
| --- | --- |
| A01 · R01 · A13 † | December 1000, January deposit 200, March 1200. M has L = +200, R = 200 − 200 = 0. Without link L = 0, R = 200. C with either endpoint missing its breakdown has savings 200. Each gives F = 200, G = 200 − 200 = 0, 0/1100 = 0%. Old M summed 200 + 200, giving −200/1200 = −16.67%. |
| A02 · R02 | Same dates and values, existing holding, two units bought externally in January at 100. M ledger = 2 × 100 = 200, or M uncovered quantity = 2 × 100 = 200 without ledger. G = 200 − 200 = 0, 0/1100 = 0%. Old closing lookup gave 200/1000 = +20%. Repeat with a savings row +200, M still 200. |
| A03 · R02 legacy | Remove either breakdown. C with the +200 savings evidence gives F = 200, G = 0, 0/1100 = 0%. With **only** the trade (known excluded source account), C has savings 0. Raw 200/1000 = +20% cannot establish a return. With an unrelated salary of 1 and close 1201, F = 1, G = 1201 − 1000 − 1 = 200, 200/1000.50 = 19.99%. Show 0%, +20% and +19.99% respectively, each labelled as a Cashflow estimate. |
| A04 · no guessed links | Separate income 200 and purchase 200, same day, neither linked, included account unchanged. M has L = 0, R = 0, S = 200. At 1200, G = 200 − 200 = 0, 0/1100 = 0%. C takes income 200 once. Assert no match ID and no synthetic debit even when totals agree. |
| A05 · D-REN54 · A29 † | Inside payer, receipt 50 gross, 37 net, no expenseId, manual income 37 inside. Old ready M gives 37 − 37 = 0 and 37/1000 = 3.70%. Old closed sums 50 + 37 = 87 and 37 + 37 = 74. Closed before confirmation M gives F = 37 − 87 = −50, G = 37 + 50 = 87, 87/975 = 8.92%. Display both pre-confirmation results (3.70% running, 8.92% closed) with a review warning. Confirmation leaves the existing capture at its old calculation until recapture. Then tax = 50 − 37 = 13, M F = 37 − 50 = −13, C with category F = 0 − 13 = −13. G = 1037 − 1000 + 13 = 50, 50/993.50 = 5.03%. Page and PDF gross 50, net 37. Repeat with two equal rows, no automatic choice. |
| A06 · REN15a pending | Same account, same day, −100 applied and −50 pending, balance 1000 → 900. L = −100, R = −100 − (−100) = 0. F = −100, G = −100 + 100 = 0, 0/950 = 0%. Wrong grouping makes L = −150, R = +50. Assert legs, since their sum conceals the error. |
| A07 · REN15a · A21 † | Inside cash 1000 → 600, included fund 1000 → 1400. V₀ = V₁ = 2000. M F = −400 + 400 = 0, C internal transfer = 0. G = 2000 − 2000 = 0, 0/2000 = 0%. No third destination leg. Repeat in January of a gap ending March. |
| A08 · A22 † | Same fund, outside cash. F = 0 + 400 = 400. G = 1400 − 1000 − 400 = 0, 0/1200 = 0%. |
| A09 · A16 † | Included coupon payer, linked 50 credited outside. F = 0 − 50 = −50. G = 1000 − 1000 + 50 = 50. 50/975 = 5.13%. |
| A10 · A17 † | Outside payer, inside net credit 37. F = 37 − 0 = 37, G = 1037 − 1000 − 37 = 0, 0/1018.50 = 0%. |
| A11 · A23 † | Inside sale 200, fee 10, withholding 20. S = −(200 − 10) = −190. L = 200 − 10 − 20 = 170, R = 170 − 170 = 0. F = −20, G = 970 − 1000 + 20 = −10. −10/990 = −1.01%. |
| A12 · A33 † | Transfer 400 from included A to deleted B, B skipped. Only −400 applied, R = −400 + 400 = 0. F = −400, G = 600 − 1000 + 400 = 0, 0/800 = 0%. Undo restores 600 + 400 = 1000 on A alone. |

### 5.3 Further regressions

| ID | Input and independent arithmetic |
| --- | --- |
| X13 | Internal buy 200 plus 10, fee row present. S = 210, L = −210, F = 0. Closing 990, G = −10, −10/1000 = −1%. C savings −10 + fee reversal 10 = 0. |
| X14 | Included gross 100, tax 20, cash +80. F = 80 − 100 = −20, G = 1080 − 1000 + 20 = 100, 100/990 = 10.10%. Outside destination with unchanged 1000 gives F = −100, G = 100, 100/950 = 10.53%. |
| X15 | Deposit 300, observed rise 250, no other evidence. R = 250 − 300 = −50 at interval midpoint. F = 300 − 50 = 250, G = 1250 − 1000 − 250 = 0, 0/1125 = 0%. |
| X16 | Fund enters at 500 including payroll 100, closing 1600. E = F = 500. G = 1600 − 1000 − 500 = 100, base = 1000 + (500 − 500)/2 = 1000, +10%. |
| X17 | First appearance, older buy, ten units now worth 100 each. Entry Q = 10 × 100 = 1000. At 2000, G = 2000 − 1000 − 1000 = 0, 0/1500 = 0%. A baseline on an unchanged existing position gives F = 0, 0/1000 = 0%. |
| X18 | Two same-key +0.004 EUR rows on one day give 0.008 → 0.01 once. Separate days give 0 + 0 = 0. Check real rows against cells at cent precision. |
| X19 | Capture A 1000, F = 0, replaced by B 1500, F = 500. Each G = 0, respectively 0/1000 and 0/1250. Mixed A with B flows would be −500/1250 = −40%. Reject even with null fingerprint. |

### 5.4 Transport and coverage matrix

Run A01 and A02 on verified cells, forced server originals and the SDK route-failure path (closed March).
Repeat on legacy C with the savings evidence of A01/A03, removing each endpoint breakdown in turn.
For an open March repeat the server paths with the same ready copy. On SDK failure expect the last
closed valuation only, insufficient if December stands alone. No accidental March F of zero.
For an M → C → M sequence use December 1000, March 1200, April 1300 without breakdown, May 1300
with breakdown and June 1300 with breakdown. January deposit 200 and April savings 100 give
M +200, C +100, C 0, M 0. Total F = 300, G = 1300 − 1000 − 300 = 0. All four returns are zero
(denominators 1100, 1250, 1300 and 1300). Four measured months out of six, four observed pairs.

### 5.5 Independent cases from Claude's critique, recalculated for this revision

Use M unless specified. In K1–K3 cash is outside and another holding stays at 1000.

| ID | Input, calculation and checks |
| --- | --- |
| K1 | Imported savings plan, 10 older units and 10 new at 100, first close 20 at 100. qᴸ₀ = 10, qᴸ₁ = 20, n = 10. S = 1000, Q = (20 − 10) × 100 = 1000. F = 2000, G = 3000 − 1000 − 2000 = 0, 0/2000 = 0%. Variant with 4 old units sold at 110 and 6 left at 110 gives −440 + (6 + 4) × 110 = 660. At 1660, G = 0, 0/1330 = 0%. |
| K2 | January purchase, May and June both without X, June sale of 10 at 120. n = −10. No admitted cycle, F = 0, G = 1000 − 1000 = 0, 0/1000 = 0%. Same for 4 sold (n = −4). Including the sale would give 1200/400 = 300% or 480/760 = 63.16%. |
| K3 | Usable opening breakdown, never observed X, no admitted buy in I, coupon 50/37 outside. D = 0, C withholding = 0. M and C with category give F = 0, G = 0, 0/1000 = 0%. Credit inside instead gives F = 37, G = 1037 − 1000 − 37 = 0, 0/1018.50 = 0%. Repeat with a previously observed and sold X, cash outside, expect A09. |
| K4 | Ten new USD units recorded at a total of 1000 with a native quote of 100. u₁ = 1000/10 = 100. F = 1000, G = 2000 − 1000 − 1000 = 0, 0/1500 = 0% with FX warning. Substituting 800 gives a false 200/1400 = 14.29%. Separately, USD 1000 unchanged, valued at 800 then 900 plus 200 unchanged. F = (1000 − 1000) × 0.90 = 0, G = 1100 − 1000 = 100, 100/1000 = 10%. |
| K5 | Confirm A05, run «Sincronizza» and cron, then retry. One manual row, zero new credits. Existing running copy still computes 37/1000 = 3.70%. Next capture and closed history give F = 37 − 50 = −13, 50/993.50 = 5.03%. Compare page and PDF, then closed email at identical horizon. Race both serialization orders and undo. |
| K6 | Confirm 31 March coupon 50/37 against 2 April credit. March 1000 → 1000, F = −50, G = 50, 50/975 = 5.13%. April 1000 → 1037, F = 37, G = 37 − 37 = 0, 0/1018.50 = 0%. Total G = 50. Repeat with each month selected alone, email included. Before confirmation April alone shows 37/1000 = 3.70% with a warning. |
| K7 | Two explicitly grouped 50/37 receipts, one manual 74. One cash leg, F = 74 − 2 × 50 = −26. G = 1074 − 1000 + 26 = 100, 100/987 = 10.13%. Gross 100 and net 74 once. Reject concurrent competing claims. |
| K8 | Retained ledger, deleted card. Buy 5 at 100, reset to 10, sell 10 at 55. Adjusted cycle closes, S = 500 − 550 = −50, Q = 0. At unchanged 1000, 50/975 = 5.13%, with scope warning. |
| K9 | Closed month, included coupon 50/37 with no expenseId and unrelated account interest 2. Included cash rises by 39. M gives D = 50 + 2 = 52, F = 39 − 52 = −13, G = 1039 − 1000 + 13 = 52, 52/993.50 = 5.23%. Show the rate with a warning and keep the interval in Storico. Marking the two distinct clears the warning alone. Verify after reload, warm and cold reads. Edit the income amount and expect review again. |
| K10 · N1 | C, neither valuation has a breakdown. A non-excluded long-held security pays 50 gross, 37 net into included cash, in the dividend category. Savings = 0, withholding = 50 − 37 = 13, F = −13, G = 1037 − 1000 + 13 = 50. Show 50/993.50 = 5.03%, gross 50, net 37 and incomplete payer history. Repeat for whole-portfolio C and legacy subset C, then with only the opening breakdown missing. Contrast K3. |
| K11 · N2a | M, cash outside, other holding 1000. Buy 6 at 100 on 10 March and 4 at 100 dated 31 March but recorded in April. Closed February, March and April show 0, 6 and 10 units. March starts with zero ledger units and no baseline. S = 600 + 400 = 1000, Q = 0. G = 1600 − 1000 − 1000 = −400, r = −400/1500 = −26.67%. April opens positive, no trade, F = 0. G = 2000 − 1600 = 400, r = 400/1600 = 25%. Total F = 1000, total G = −400 + 400 = 0. Linked return is (1100/1500) × 1.25 − 1 = −8.33%. Only the euro gains cancel. |
| K12 · N2b | M, cash outside. Zero opening units, no baseline. Buy 10 at 100, then split two for one, closing 20 at 50. Repeat with and without a recorded reset to 20. S = 10 × 100 = 1000, Q = 0. G = 2000 − 1000 − 1000 = 0, r = 0/1500 = 0%. Adding 10 × 50 again would give −500/1250 = −40%. |

## 6. Edge cases and expected behaviour

Classes describe the consequence of getting the case wrong. A blocker requires a reproducible failure
under the review rules. They do not grant approval to implement.

| ID | Class if violated | Case and expected behaviour |
| --- | --- | --- |
| B01 | Blocking | An intermediate month has savings but no valuation. Cover all months of the M pair including zeros, never splice C into it. No interpolation. |
| B02 | Blocking | Trade inside, absent at both ends. Retain all proven cycles, even if the net is zero. A deleted card with retained ledger uses the default scope with a warning. |
| B03 | Blocking | Same date and amount, different records. No pairing without ID evidence. Reject competing claims and flag inconsistent stored links for review. |
| B04 | Blocking | Missing valuation provenance alone gives a warning. A missing required numeric amount follows B08. No native substitution, silent zero or fresh market lookup. Keep unrelated figures available. |
| B05 | Blocking | Use originals for pending or stale months. Respect skipped sides on originals. Uncertain timing in legacy cells cannot change F or supply a certified REN16 day. |
| B06 | Blocking | Running source edited, deleted, moved, added after capture or read under another key. Respect REN15b precedence and withholding including SDK fallback. Never mix versions. |
| B07 | Blocking | Voluntary contribution in a gap, transfer and fund both present. Prove destination identity, count the debit and only one fund credit. A skipped source gives no debit. |
| B08 | Blocking | Required numeric input absent. Apply the window guard below. A timing warning alone never triggers this guard. |
| B09 | Realistic corner case | An unlinked sale is followed by an equal manual credit. Keep security leg, no synthetic cash leg. Balance movement stays in R, timing unknown. |
| B10 | Realistic corner case | Real day absent in closed history. Keep month precision for an otherwise eligible row. In the running month a no-day expense waits. |
| B11 | Realistic corner case | Receipt names a different month's income. Mark the ID consumed across the full list, keep actual payment and settlement dates. No second interest. |
| B12 | Realistic corner case | Previously linked recurring series loses links. Later unlinked rows remain in C savings or M residual. Never copy the first link. |
| B13 | Realistic corner case | Account inside, fund outside, 400 transferred. M cash −400, C withdrawal −400. At 600, G = 600 − 1000 + 400 = 0, 0/800 = 0%. Both outside give F = 0. |
| B14 | Realistic corner case | Baseline in a gap followed by a buy. From 5 units to baseline 7 then buy 1 at 100, close 8 at 100. With a proven uncovered increase, Q = 2 × 100 = 200 and S = 100. F = 300, never 400. A pure reset on covered units has Q = 0. |
| B15 | Realistic corner case | Linked trade paid by excluded account, or excluded trade paid inside. Keep only the included side. A skipped trade settlement contributes no cash. |
| B16 | Unlikely corner case | Combine duplicate rows by totals and units. If a necessary unit value cannot be computed use B08. Never take the last native price. |
| B17 | Unlikely corner case | Duplicate valuation keys or reversed interval after sorting. Reject the ambiguous pair, never create a zero-day observation. |
| B18 | Unlikely corner case | A restored match references changed evidence. Require revalidation, maintain the payment guard. |

**B08 window guard.** If a required amount cannot be computed, propagate an explicit missing-money
reason before entering any reducer. Return null for the affected pair's F, G and return. Withhold
dependent period capital, gain, ROI, CAGR, IRR, TWR, volatility, ratios, consistency, growth index,
drawdown, underwater chart, rolling windows containing that pair and dependent attribution. Use the
existing unavailable paths across page, PDF, email and AI. Keep independent pairs, savings and
valuations. Do not let `performanceService.ts:231` skip the pair. Two valid +10% pairs around a
missing amount must never yield 1.10 × 1.10 − 1 = 21% for that window. This guard covers missing
money only. REN10 retains opening, denominator failures and other chain validity rules.

## 7. Release and reversal

Plan two successive implementation PRs targeting only
`Ciocc128/net-worth-tracker:integrazione/rendimenti-nucleo`. Start the second from the integration
branch after the first merges there. This split isolates payment writes and confirmation UI for review.

1. **PR 1 — Engine, reads and consumers.** Start with failing § 5 regressions for this stage. Change
   `types/performance.ts`, the pure modules in § 3.1–2, `lib/utils/{performanceExpenses,captureResolution,runningMonth}.ts`,
   `lib/server/performanceExpenses.ts`, the expenses route and
   `lib/services/{performanceReadingClient,dividendReceiptsService}.ts`. Test rows against cells,
   missed observations and replay. Switch both service paths and § 4 together, including
   `lib/constants/persistCache.ts`, hooks/queries, `performanceSummary.ts`, page, tiles, AI dialog,
   validator and prompt, PDF, email, E2E and the guide. Cover A03 and the C1 estimate label.
   Include K10–K12 and contrast K3 with K10.
   Reject old cache shapes. On the Mac run `mobile:census` and `mobile:budget` at 390px for the
   first screen with the C1 estimate and B4 FX notices (§§ 4.1–4.2).
2. **PR 2 — Manual reconciliation.** Test A05, K5–K7 and K9 first.
   Include B6 warnings and persistent answers for distinct receipts (§ 4.4) before confirmation. Add the owner action under
   `app/api/dividends/`, dividend types, guard and caller changes in § 3.3, the confirmed link in
   receipt readers, cross-month capture evidence in `lib/server/snapshotCapture.ts` and
   `lib/utils/runningMonthCapture.ts`, return tokens, approved UI (§§ 4.1, 4.3–4.5), PDF, email and AI parity.
   Repeat the Mac 390px first-screen census and `mobile:budget` with B6 alongside C1 and B4.
   Advance cache versions again when changing payloads. Test authorization, concurrency, retries
   and undo. No change to snapshot FX storage or REN15a schema. Both stages are required for REN1.

   **What the code of PR 2 settles (2027-01-02).**
   - One question per income row, newest first. A row that two months could claim is asked once.
   - A link whose income was corrected, moved out of the category or deleted stays in force and becomes a question. A deleted
     or recategorized income can only be released.
   - Two receipts that name one income count the sum of their nets (noted by the review of PR 1).
   - The warning is measured with the figures, the dialog asks on the live documents.
   - The AI request carries the number of questions, no name, day or id.
   - Copy beyond the sketches, to be confirmed by the owner: «Un incasso collegato è cambiato.»,
     «L'entrata collegata non c'è più», «Risposta salvata: Rendimenti si aggiorna con il prossimo snapshot.»,
     «Se è lo stesso incasso, correggi prima l'importo sbagliato.», «Annulla» after «Sono due incassi»,
     «Può rispondere solo il titolare del conto.», «Se confermi, …» under a choice of several payments,
     «Non riesco a leggere l'entrata collegata dal Cashflow.» with «Riprova».

   **After Codex's review of `f62b04ee` (2027-01-02).**
   - Every action carries the versions on screen, those of the payments it frees included.
   - A link moved or undone after the copy keeps its old income out of the interest until the next copy
     (`releasedMatchId`), and the page, the PDF and the AI say that the answer waits.
   - A closed row is D-REN76 evidence only if it moved its account: pending and skipped credits are not.
     Such an income can still be linked, so that a closed month does not count it beside its payment.
   - Generated payouts are found and deleted in one transaction.

Undo in reverse order. Stop new confirmations first. Keep compatible readers and the payment guard
while any manual links remain, including in rollback builds. Prove a safe backward path before release.
Never delete user rows or silently re-enable payouts. Revert the consumer switch with its adapters
and advance the cache namespace again. Then disconnect pure helpers and additive readers.
After release revert the compatible core together.

D-REN27 binds REN15b → REN1 → REN16 → REN10 → REN17b → REN7. **Nothing from this core reaches main
until the single combined release** with compatible writers, readers, reports, labels, cache and checks.
No push, draft, promotion or merge follows from approval of the specification.

## 8. Proof before code, limits and owner choices

### 8.1 Adopted decisions

The owner confirmed all nine decisions on 2026-12-30. See the [dossier register](README.md#310-ren1-decisions).

| ID | Decision | Alternative set aside and reason |
| --- | --- | --- |
| D-REN91 | Classify as Critico e diffuso. | A local arithmetic classification misses shared service, identity, report and cache dependencies. |
| D-REN92 | Choose M or C once per pair. Always show legacy subset C as a labelled estimate, regardless of incidental income. | Combining savings and measured months repeats R01. A salary cannot prove trade funding. |
| D-REN93 | Use replayed entry units and require payer observation only with usable opening detail. Keep deleted IDs under the existing scope default with a warning. | Endpoint-only lookup loses REN1.2. Counting unseen disposals or pre-entry coupons creates gains in unobserved positions. |
| D-REN94 | Derive the unit from the snapshot total and quantity. Use cash unit changes at the reference unit. Warn on uncertain FX. | Repricing a flow independently of V invents gain. A difference of cash totals removes FX gain. |
| D-REN95 | Use signed applied legs, separate account residuals and one fund destination. Keep the existing daily reader. | Netting first loses future timing. Routine full-month reads for trading fees defeat D-REN25. |
| D-REN96 | Confirm one or several receipts against one manual income via a separate field on each dividend. Persist distinct answers per reviewed pair. Guard all payments transactionally. Apply running money changes at recapture. | An independent collection adds lookups. Overloading expenseId risks modifying a manual row. Matching by amount or date conflates unrelated payments. |
| D-REN97 | Use one interval result with a compatible monthly view, versioned readers and cache bypass when evidence cannot be verified. | Parallel formulas diverge in rolling windows and reports. Reusing the old monthly key can hide a corrected link. |
| D-REN98 | Keep ambiguous figures visible with a warning. Label legacy subset estimates. Use the [approved sketches](#41-rendimenti--option-a-under-the-verdict) in §§ 4.1–4.6 for copy, placement and controls (option A). | An unexplained gap or an apparently exact estimate hides how the figure was obtained. |
| D-REN99 | Split REN1 into two successive integration PRs as requested in C6. First deliver the engine, readers and consumers, then manual confirmation and payment guards. Keep the single D-REN27 release. | One large PR would combine calculation review with payment writes, concurrency and UI review. |
| D-REN100 | With 5 opening units, one documented purchase at 100 and 8 closing units without a baseline, F = 100. A buy of 5 at 100, sale of 5 at 110 and final adjustment to 0 remains excluded when absent at both endpoints. | Unexplained units are not a second purchase. Only intermediate adjustments are admissible. |
| D-REN101 | Use the secondary copy in § 4.7, including the missing-euro headline and uncertain-order note. | Keep calculation details below the verdict when no action is required. |

### 8.2 Before implementation

**Owner feedback incorporated into the specification (2026-12-30).** B6 keeps the figure with a warning
(§ 3.3, A05 and K9). C1 always shows the labelled legacy estimate (§ 2.4, A03). C6 separates engine
and confirmation into two integration PRs (§ 7). Approval of the specification, decisions and
sketches does not authorize implementation, a push or a PR.

Claude supplied K1–K7 against the original draft and N1–N5 against `4a7b7e6b`.
On 2026-12-30 Claude verified the changes through `b83e9b61`, closed N1–N5 and confirmed the
arithmetic in K10–K12 with no new findings.

Before implementation, trace synthetic positions, FX, skipped legs and missing dates through
all readers. Prove cross-month eligibility, same-owner checks, duplicate payment prevention, concurrent
group claims and safe reversal. Include a missing category, identical unrelated credits and restored IDs.

Establish baseline reader counts and routes on invented emulator fixtures only. Determine whether
  extra lookups fit the read transaction, whether pre-read cache reuse is safe and which aggregates the
  AI validator allows. No production, mirror, real AI request or email delivery.

### 8.3 Implementation gates and remaining limits

Write each failing regression before its correction with the arithmetic in comments. Run Vitest in UTC
and Europe/Rome, type check after tests, lint, rules tests if applicable, emulator E2E with intercepted
AI and email, annual PDF comparison, and Mac production build and performance budgets before requesting
a PR. Verify fresh, persisted, forced and failed reads, custom periods, reversed response order, midnight,
new capture with equal totals and a changed manual link with equal money. Compare ordinary REN15a readers
including row counts. Confirm no change to savings or unrelated reports. Recheck all combined core gates.

An unexplained residual has no observable day. A split can still resemble a purchase, an omitted covered
trade can still disappear and old balances cannot prove how a transaction was funded. Closed months count
whole, even across a late edit. Keep [REN15b § 8](ren15b.md#8-limits) limitations including non-atomic
Cashflow saves, late answers and restore timestamps. A backdated transaction can shift gain between
months. A manual balance can move before its receipt is countable. No amount of timing precision repairs
missing evidence. The midpoint results here remain transitional until REN16.

**First-appearance limit (N2).** With previously unobserved older units, a purchase and a split
in the same first observed interval, qᴸ₁ and n can describe different unit scales. The entry
remainder can then include split units. Flag the estimate where detectable. REN1 does not
reconstruct historical corporate actions.

**Unobserved cycle across two pairs (N5).** Buy 10 at 100 dated late March, entered in April,
then sell all 10 at 110 in April. No valuation contains the security. March n = +10 and April
n = −10. Neither pair is a complete zero-to-zero cycle. Both security flows are excluded. If included
cash reflects both settlements in April, ΔB = −1000 + 1100 = +100. M treats that 100 as capital,
so G = 100 − 100 = 0 despite the trading gain. This existing limitation remains. Do not join
operations across an observed boundary to manufacture a cycle.

**REN16 handoff (C7).** A 10 March debit of 100 entered in April against an unchanged March balance
gives L = −100 and R = +100. F = 0 here. With day weights the artificial capital adjustment would be
−100 × 21/31 + 100/2 = −17.74. Test this before adopting dates. The closed balance alone cannot
establish when that payment actually moved.
