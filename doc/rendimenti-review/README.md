# Rendimenti — calculation review

2026-12-22 · FEAT: review calcoli rendimenti · Coordinator Codex (A), counterpart Claude (B).
The owner confirmed 24 initial decisions and eight follow-ups in § 3. Claude reviewed
the first draft. See [review disposition](audit.md#4-independent-review) and the
[25 revised tasks](tasks.md). D-REN32 and D-REN36 record approved classifications.
D-REN33–35 cover the XIRR input, root domain and REN17a approval. Remaining proposals in § 5 still require review.

## 1. Objective and scope (AFU)

Give an Italian investor three answers in EUR. How did the portfolio perform independently
of deposits? What did the investor earn given the timing of the money? Which positions and
costs explain the gain in euros? Equal scope, dates, currency and method must give the same
answer in Rendimenti, Patrimonio, Panoramica, Dividendi, Previdenza, the PDF, email and AI.
Name any different basis next to the figure. Keep the wealth growth measure in Storico.

The [audit](audit.md) describes the behaviour at `2e5903da`. The [current guide](../guide/rendimenti.md)
describes the shipped implementation. This dossier specifies the target. No rewriting of
historical transactions, tax accounting, inferred purchase dates or general layout redesign.
The open Movimenti defect has its own card and investigation (audit § 3).

## 2. Use cases

- An investor buys from cash already inside the portfolio. A transfer between included
  holdings must cancel even when trade dates are known and balances arrive later.
- A saver compares the same holding across Patrimonio, Movimenti and Dividendi after a
  sale, a distribution and a repurchase. Each figure identifies its holding period.
- A reader opens a partial year with a missing snapshot and a lagging model. The page
  keeps its own measured return and identifies the shorter comparison window separately.
- A pension member checks a contribution against the fund's market gain and personal
  benefit. A report reader can reconcile every euro to the same figures as the page.

## 3. Decisions

All taken by the owner on 2026-12-22. Letters identify the alternatives in the review.
The operative rules below take precedence over conflicting parts of
[F08 § 8](../rendimenti-misura/README.md). Historical examples there remain regression
references only where their assumptions still hold.

| ID | Choice | Rule and reason | Alternatives set aside |
| --- | --- | --- | --- |
| D-REN1 | A | Instrument total return includes gross dividends and coupons and deducts trading fees. Align with the portfolio before tax. | After-tax return or price-only total |
| D-REN2 | A | Rebalance each model at the end of December. Let weights drift between resets to match the stated strategy. | Monthly reset or permanent buy-and-hold |
| D-REN3 | B | Recompute both sides for their common window and show its dates. Preserve the portfolio headline on its full window. | Suppress every partial overlap or compare unequal spans |
| D-REN4 | A | Compare in EUR only. Trim unavailable edges, suppress a comparison with an internal FX gap or unavailable service. Avoid invented rates. | Carry-forward, interpolation or USD fallback |
| D-REN5 | B | Use dated Modified Dietz for known flows and a midpoint estimate for undated flows. Keep one observed valuation per month and improve flow timing within each interval. | Uniform midpoint or exact TWR requiring valuations at every flow |
| D-REN6 | A | Use XIRR for the portfolio too, with actual dates, 365-day years and mid-month for month-only flows. Keep investor timing comparable. | Monthly IRR |
| D-REN7 | A | Below 12 months show period returns only, including the period equivalent of XIRR. From 12 months show annualized and cumulative returns. Apply to instruments, portfolio, models, PDF, email and AI. | Six-month threshold or always showing both |
| D-REN8 | A | End at the latest coherent snapshot. Include only operations reflected in that valuation and disclose the actual date. | Live repricing or closed months only |
| D-REN9 | A | A gap is one observed interval. Count flows once, link one return, use one monthly equivalent for volatility and omit multi-month cells from best, worst and positive-month statistics. | Interpolation or breaking every chain at gaps |
| D-REN10 | A | An unmeasurable interval invalidates the whole window's TWR. Preserve valid cells, euro amounts and independently valid XIRR. | Skipping the interval or restarting silently |
| D-REN11 | A | Instrument total percentage divides economic gain by cumulative investment including purchase fees. Later purchases change that denominator. Keep XIRR and YOC separate. | Summed payment yields or two competing totals |
| D-REN12 | A | Apply the same dated Dietz to Previdenza for equal fund, dates and valuations. Show employer benefit separately in personal return. | Retain separate formulas or always assume month-end flows |
| D-REN13 | A | Retire ROI and CAGR from Rendimenti and related summaries. Replace rolling CAGR with rolling TWR. Preserve wealth CAGR in Storico and dividend-per-share growth CAGR in Dividendi. | Keep one or both in Dettaglio |
| D-REN14 | A | Sharpe and Sortino use arithmetic monthly excess returns. Downside risk uses the same risk-free threshold. Make risk measures comparable. | Geometric numerator or removing ratios |
| D-REN15 | B | Annualized volatility from six observations, indicative through eleven. Ratios require twelve monthly observations. No qualitative risk assessment before twelve. Drawdown from the first measurable interval. | Common 12-month floor, 24-month ratios or three observations |
| D-REN16 | C | Default to historical risk-free rates for each period. Allow an explicit fixed override for a personal hurdle. | Mandatory historical series or one current rate for all history |
| D-REN17 | A | Rolling windows span 12 calendar months. Require both endpoints. Allow internal gaps for TWR with complete flows, require 13 consecutive monthly valuations for 12 Sharpe observations. | Require all snapshots for both or interpolate |
| D-REN18 | C | Patrimonio shows the current holding. Movimenti includes all cycles in historical total and XIRR. Dividendi keeps current-holding YOC and all receipts. | One scope for every question |
| D-REN19 | B | Attribute by ledger where covered, with price-based fallback for incomplete history. Include partial and complete sales and gross distributions. Preserve unexplained residuals. | Price-only or ledger-only attribution |
| D-REN20 | B | Show only reconstructible figures. Known basis supports a gain on cost. Withhold historical XIRR until actual dates and flows are reliable. | Treat migration as purchase or substitute first snapshot for purchase |
| D-REN21 | B | Deduct all identified explicit investing costs before tax. Embedded costs such as TER are already in prices. | Trading fees alone or dual cost presentations |
| D-REN22 | B | Configure expense categories and subcategories, including historical matches. Recognize linked trading fees automatically and exactly once. | One compulsory category or per-row tagging |
| D-REN23 | B | Charge general investing costs even when paid outside the base. Specific fees follow the included instrument. Payment account must not change economic gain. | In-base payments only |
| D-REN24 | A | Show general costs as a separate signed attribution row. Specific fees stay with the instrument. Keep management cost visible. | Allocate by weight or bury in residual |

### 3.1 Follow-up decisions after independent review

The numbers in the second column refer to the owner's eight replies, in order.

| ID | Reply | Adopted scope and reason | Alternative set aside |
| --- | --- | --- | --- |
| D-REN25 | 1 | REN15a adds closed-month totals by Italian day and account. Preserve the existing dimensions and other readers' results. Dated flows need actual days. | Monthly-only cells or routinely rereading all expenses |
| D-REN26 | 2 | Only the Rendimenti period «Storico» (ALL) opens at the first positive projected valuation. State its date. Keep D-REN10 for any later break. | Invalidating the entire leading history or fabricating an opening from a deposit |
| D-REN27 | 3 | Release the calculation core once to the fork's main from an integration branch. Keep formulas, cache and consumers consistent at deploy. | Independent production releases of partial engine changes |
| D-REN28 | 4 | Use the existing ECB deposit facility series for automatic historical rates. Store a separate Rendimenti override to preserve Allocazione. | Sharing Allocazione's current rate or setting |
| D-REN29 | 5 | Treat «bollo» as tax, hence a withdrawal under F08. Warn when categories are selected to prevent classifying it as a general expense of investing. | Deducting it from gross performance |
| D-REN30 | 6 | Dividendi total return spans every holding cycle like Movimenti. Keep YOC on the current holding to reflect its cost. | Filtering historical total receipts at the last repurchase |
| D-REN31 | 7 | Identified refunds reduce general costs. Apply the current category selection to all history, including after a change. Keep source records intact. | Gross costs ignoring refunds or prospective-only selection |
| D-REN32 | 8 | REN6, REN3a, REN17a and the separate FIX Movimenti are Critico. Each affects a decision figure and has a bounded contract in the revised plan. | Wider classification for the three scoped tasks or Normale for the FIX |

F08 crosswalk. D-RM1 is extended by D-REN1 and D-REN21–24. D-RM2 and D-RM3 retain
gross treatment, payer scope and the dividend-category interest rule. D-REN8 supersedes
the day-only cutoff in D-RM4 where it admits unreflected rows. D-REN9 and D-REN17
extend D-RM5. D-REN5, D-REN6 and D-REN10 supersede D-RM6 timing, monthly IRR and
skipping invalid intervals. Keep the neutral pension opening. D-RM7 concerned F08 delivery only.

### 3.2 REN17a decisions after independent critique

2026-12-23 · Giorgio confirmed the following decisions for the [dated solver](ren17a.md).

| ID | Adopted scope and reason | Alternative set aside |
| --- | --- | --- |
| D-REN33 | REN5 and REN17b supply signed safe integer EUR cents (`amountCents`). Convert once in the adapters and reuse reconciled cents. Exact netting prevents floating-point noise from creating a spurious root. | Decimal EUR at the solver boundary |
| D-REN34 | Count all distinct positive factors after exact netting, including extreme ones. Two certified distinct factors suffice for «non univoco». A repeated root counts once. | Filtering by economic plausibility or rate caps |
| D-REN35 | Giorgio approved the revised REN17a specification, REN17.1–3, N1–N6 and all additional regression cases. Verify performance limits during implementation. Approval covers specification and tests only. | Deferring specification approval |

### 3.3 REN11 decisions

2026-12-23 · [Revised specification and critique disposition](ren11.md).

| ID | Adopted scope and reason | Alternative set aside |
| --- | --- | --- |
| D-REN36 | Giorgio confirmed [REN11](ren11.md) as Critico e diffuso. Calendar boundaries affect returns across the page, email, ledger and pension flows. Codex writes the specification and implementation. Claude critiques the specification and independently reviews the implementation in a fresh session. | Critico with a single bounded calculation path |
| D-REN37 | Giorgio approved the REN11 functional specification, all seven cases in § 4 and the +5% control. The current caps remain in place pending REN15b. Implementation needs separate approval. | Expanding REN11 to decide same-day valuation evidence |
| D-REN38 | Include the periodic email comparisons and the data context used for its AI commentary. All three views must use the same Italian boundaries. | Correcting the main table alone |
| D-REN39 | Include the reference month in Europe/Rome in the performance cache key. A rollover changes the requested windows even with unchanged inputs. | Waiting for the six-hour TTL |
| D-REN40 | Track the weekly budget email calendar correction separately. Its year boundary is outside REN11. | Broadening REN11 to weekly budget delivery |
| D-REN41 | Giorgio approved the variants and Claude’s C1–C9 in addition to D-REN37. Retain the original controls and assert intermediate keys and flows. Implementation still requires authorization. | Relying on final percentages alone |
| D-REN42 | Giorgio authorized the REN11 implementation commit, push and draft PR for the independent Opus review. Keep the pre-existing gzip and mobile budget violations in their separate slimming work (2026-12-20). Retain justified ceiling increases introduced by REN11. | Expanding REN11 to fix the pre-existing performance budgets |

### 3.4 REN12a, REN9 and REN3a decisions

2026-12-24, revised 2026-12-25 after Codex's critique. **D-REN43–54 taken** by Giorgio on 2026-12-25. For REN12a Codex checks the
R1 correction in the code review, with its own sequence as a test (A4d).
Specifications: [REN12a](ren12a.md) · [REN9](ren9.md) · [REN3a](ren3a.md).

| ID | Decision and reason | Alternative set aside |
| --- | --- | --- |
| D-REN43 | REN12a is Critico e diffuso, REN9 is Critico. Order: REN12a before REN3a (shared PDF service), REN9 independent. | Starting REN12a and REN3a together |
| D-REN44 | The cache key contains a fingerprint of the expenses: last nightly check, row count, content of the rows changed since, with a 24-hour margin for slow clocks. A server route returns fingerprint and rows from one read-only transaction, so the key always names the rows it was computed with. It finds edits and deletions with few reads and needs no new index. | Rereading all rows at every visit. A revision counter or server timestamps, which about twenty writers must adopt. Two fingerprints around the read, which compensating writes can deceive. Count plus latest `updatedAt`, which needs an index and misses an edit from a slow clock |
| D-REN45 | Rendimenti uses a year's monthly totals only when no closed month of it changed recently and the row count agrees, otherwise it reads that year's rows. Device and server clocks are never compared. | Trusting the totals until the nightly check. Comparing `updatedAt` with `builtAt` |
| D-REN46 | The nightly check advances `lastVerifiedAt` only if it rebuilt the months of the changed rows, read with the same 24-hour margin. | Advancing it after a failure, as today |
| D-REN47 | The custom range and the PDF follow expense changes in the same task. | Leaving them stale until REN12b |
| D-REN48 | Models start at target weights in the first month common to all components and return to target after each December close. | Restarting the weights at the beginning of the selected window |
| D-REN49 | A model with a missing component or an internal gap has no figure. If the latest quotes are of different days, the series stops at the last closed month they all cover. An expired complete copy is served with its date. | Renormalizing the remaining weights |
| D-REN50 | Index values keep full precision and the model cache carries a calculation version and expires when the month changes. | Two-decimal index values and expiry after seven days |
| D-REN51 | The annual PDF resolves the base on the full history, then selects the year. Without the prior December it opens on the first snapshot of the year. | Refusing the year, or opening on an older snapshot |
| D-REN52 | The PDF takes drawdown months and capital entered from the page's own functions. | Correcting the service metric, which other readers use |
| D-REN53 | «Dividendi incassati» prints the registry gross, with the net in its note. | Relabelling today's net figure |
| D-REN54 | An unlinked dividend receipt next to a manual row for the same payment is reconciled in REN1, for page and PDF together. | Correcting only the PDF in REN3a. Matching by date and amount |

### 3.5 REN5 decisions

2026-12-26 · [Specification](ren5.md). Taken by Giorgio after Codex's critique and a check of the corrections.

| ID | Decision and reason | Alternative set aside |
| --- | --- | --- |
| D-REN55 | Distributions count gross from the first recorded operation to today. Earlier ones stay out and their sum is named: they may belong to units sold before the ledger existed. | Counting every receipt of the registry against a cost that covers only the units left |
| D-REN56 | An instrument with an opening position shows «Guadagno sul costo» and no XIRR for the whole life of its ledger. Its cost has no purchase date. | Dating that cost to the migration, as today. XIRR on later trades only, which leaves most of the money out |
| D-REN57 | XIRR is annual from 365 days with an open position. Below, «XIRR del periodo» only if the days without units, pauses and wait for a last payment included, are at most 10% of the span. | Elapsed days since the first trade, which annualize two short holdings far apart. No limit after the last sale |
| D-REN58 | The measurement ends today for an open position, at the last sale or later distribution for a closed one. | The day the window is opened |
| D-REN59 | An adjustment that moves quantity and average cost by more than 0.1% each and keeps the native cost within 0.1% is a split and changes nothing. Any other corrects the cost in proportion, at the exchange rate paid, and removes the XIRR. One that clears the position also removes the total. | Ignoring the cost it changes, as today. The euro cost of the adjustment day |
| D-REN60 | A missing, inconsistent or uncertain euro amount withholds total and XIRR, with the reason. An edited payment no longer keeps the euros of its old currency. | Adding native or net amounts to gross euros, or silently leaving out the row |
| D-REN61 | Two possible rates, no rate or an unproven one give a line of text, never a number. | A dash or the total's percentage in the XIRR cell |
| D-REN62 | Movimenti reads instrument, trades and receipts together from the server at every opening, trade and change of day, never from a cache. If that read fails, total and XIRR are hidden and trades stay possible. If the server cannot update the scheduled payments after a trade, a notice says so. | Rendimenti's cache with invalidations, which can return a request older than the trade. A live subscription |
| D-REN63 | A new module serves Movimenti. The dividends route changes in REN6, which follows immediately. | Changing Movimenti and Dividendi together |
| D-REN64 | XIRR runs on the main thread if every instrument fixture stays within 50 ms on Giorgio's iPhone, otherwise in a Web Worker. | A Web Worker regardless |

### 3.6 REN15a decisions

2026-12-26 · [Specification](ren15a.md). Taken by Giorgio after Codex's critique and its check of the corrections.

| ID | Decision and reason | Alternative set aside |
| --- | --- | --- |
| D-REN65 | REN15a is Critico e diffuso. It writes historical derived data and changes the shared rebuild. | Diffuso, because no figure changes in this task |
| D-REN66 | Day and account of closed months live in a separate server-only collection, written in the same batch as the monthly totals and carrying the same rebuild identifier. Existing pages keep their figures and download almost nothing more. | A new version of the monthly document, which reaches 952 KiB at 3,600 rows a year. Relying on equal `builtAt` and counts, which do not prove that the two match |
| D-REN67 | REN15a writes and checks the data. Production readers start using it with the new core, under the contract of § 3 of the specification. | Feeding it to the current engine now, without any benefit to the figures |
| D-REN68 | Any doubt about a month means reading its rows: different identifier, sums or counts that disagree, a currency other than EUR, a row that has not moved its account yet, a year above 900 KiB. | Currency and pending state as dimensions of the cell. A query for pending rows at every read |
| D-REN69 | A last phase of the nightly cron creates and repairs the daily data, newest year first. All historical work shares 10,000 rows a night and stops at 260 seconds. | A manual migration. The whole history in one night, which can use most of the free daily quota |
| D-REN70 | The nightly check rebuilds the previous month once after it closes, and D-REN69 recovers the older ones. Today a month without late changes stays on its rows forever. | A separate fix |
| D-REN71 | Cells keep euro sums (D-TM10). The core first settles what belongs to each row (applied effects, currency, identity), then groups by the full daily key and rounds each group to cents once with `roundToCents`, for cells and rows alike. | Cents in the cells, which can differ from the monthly totals on amounts with fractions of a cent |
| D-REN72 | Browser writes of an expense stamp `updatedAt` with the server's time. A change made offline and sent days later is then seen as recent, and its month is rebuilt. | Asking for a rebuild after «Collega la serie», which is lost if the browser closes. A separate revision field |

### 3.7 REN6 decision

2026-12-26 · Taken by Giorgio. Specification in [REN6](ren6.md). He also waived Codex's critique and review for this task.

| ID | Decision and reason | Alternative set aside |
| --- | --- | --- |
| D-REN73 | «Rendimento totale per strumento» is removed from Dividendi. He does not use it, and Movimenti gives the correct total. Supersedes the first half of D-REN30; YOC stays on the current holding. | Aligning the tile to REN5, specified in detail and then set aside: more code to maintain for the same figure in two places |

### 3.8 REN15b decisions

2026-12-26 · [Specification](ren15b.md). Taken by Giorgio on 2026-12-26, after Codex's critique and its check (REN15b § 10).

| ID | Decision and reason | Alternative set aside |
| --- | --- | --- |
| D-REN74 | REN15b is Critico e diffuso: it changes the evening snapshot and every flow of the running month. | — |
| D-REN75 | The snapshot of the running month is saved with a copy of its movements, and Rendimenti reads the two together. New or corrected movements arrive with the next snapshot. | Comparing `createdAt` and `updatedAt`, which loses edits and deletions. Comparing live balances. Never showing the running month |
| D-REN76 | A movement counts only with the trace of its effect: rows up to the capture day, applied and with a certain day; dividends with their income row; trades; contributions. A payment without a row waits for it, or for the end of the month, and stays available to REN1. | The day alone, as today. Reading a missing dividend category as a proof of payment |
| D-REN77 | Balances and movements are read at one instant, without locks, then saved together in a short transaction. If the copy fails, a second path saves the snapshot alone. | One large transaction, which can hold up the user's writes. Failing the snapshot |
| D-REN78 | A movement moved to a closed month counts only there. One brought into the running month from another withholds it until the next snapshot. The server decides, by original id and Firestore's creation time. | Counting it twice or never. Trusting the device's clock |
| D-REN79 | Without a usable copy the period stops at the last closed valuation, and the page says why. | Falling back to today's calculation, which can be wrong without a sign |
| D-REN80 | The period shown ends on the day of the snapshot. That day, not the hour, also closes the weights of REN16. | The end of the month, as today |
| D-REN81 | Three pull requests: the complete writes of D-REN83, then the writer of the copy, with no visible effect, then the reader, which ships with the core (D-REN27). | One pull request, with no copies on the day of the release |
| D-REN82 | Page, custom periods, attribution, AI commentary and PDF follow the copy. YOC, current yield and «Plusvalenze realizzate» stay live. Emails cover closed periods only. | Freezing every figure of the page |
| D-REN83 | First of all, a pension contribution and the correction of a paid dividend become one save each, on the server and with the server's time. A settlement that finds no account leaves a mark. | Declaring the limit, with a false +5% if the snapshot falls in between. One save from the browser, which could no longer delete a contribution whose fund is gone |

### 3.9 REN18 decisions

2026-12-26 · [Specification](ren18.md). Taken by Giorgio after Codex's critique and its check of the corrections.

| ID | Decision and reason | Alternative set aside |
| --- | --- | --- |
| D-REN84 | REN18 ships data and calculation, with no visible change. REN19 switches the rate on together with the new ratios. | Switching the rate on first, which moves the same figure twice |
| D-REN85 | The deposit rate comes directly from the ECB, day by day, in a new document. Same series, no key. The FRED reader and its unused route go. | Staying on FRED, which needs a key. A new shape for the old document, which a rollback would misread |
| D-REN86 | An ECB answer is accepted whole or refused whole. It must have one row per day from 1999 and a rate of the last 31 days. A truncated or implausible one never becomes the stored copy. A value the ECB withdraws becomes a missing day. | Skipping only the unreadable rows |
| D-REN87 | The hurdle of a month is the mean of its daily rates, converted with (1 + p)^(1/12) − 1. The running month counts for the days elapsed. A fixed rate follows the same conversion. | The last rate of the month. p/12 |
| D-REN88 | A missing day leaves the month without a rate. Only a late source is bridged, with the last known rate and for at most 31 days. A day published without a value is missing, not late. No other rate takes its place. | Zero, unlimited carry-forward, the 10-year yield. No carry at all, which hides every ratio after one failed night |
| D-REN89 | The fixed rate of Rendimenti is a new setting. A rate already typed stays with Allocazione and is not copied. | Copying it, which would keep a single rate for the whole history |
| D-REN90 | The rate of a period compounds the hurdles of all its calendar months. If one is missing there is no figure. Portfolio and rate are compared on cumulative figures between the same valuations, and annualized over the same duration. | The mean of the available months. Comparing annual figures, which can reverse the answer in a partial month |

### 3.10 REN1 decisions

2026-12-30 · The owner confirmed all nine decisions. [REN1 § 8.1](ren1.md#81-adopted-decisions)
records the full rules, alternatives and reasons. The owner subsequently authorized the first implementation stage.

| ID | Decision | Alternative set aside |
| --- | --- | --- |
| D-REN91 | Classify REN1 including REN2 as Critico e diffuso. | Treating it as a local arithmetic fix |
| D-REN92 | Choose M or C once per valuation pair. Always label legacy subset C as an estimate. | Mixing measured months with savings or inferring funding from income |
| D-REN93 | Replay entry units. Require payer observation only with usable opening detail. Keep deleted IDs under the existing scope default with a warning. | Looking only at endpoints or counting unobserved positions |
| D-REN94 | Derive the unit from snapshot total and quantity. Value cash unit changes at the reference unit. Warn on uncertain FX. | Repricing flows independently or treating FX gains as capital |
| D-REN95 | Use signed applied legs, separate account residuals, one fund destination and the existing daily reader. | Netting before checking timing or routinely reading full months for fees |
| D-REN96 | Link one or more receipts to one manual income in a separate field per dividend. Persist distinct answers per pair, guard all payments transactionally and reflect running money changes at recapture. | Automatic matching, a separate collection or reusing `expenseId` |
| D-REN97 | Use one interval result, a compatible monthly view and versioned readers. Bypass cache when evidence cannot be verified. | Parallel formulas and stale monthly keys |
| D-REN98 | Keep ambiguous figures visible with warnings and label legacy subset estimates. Follow the [approved sketches](ren1.md#41-rendimenti--option-a-under-the-verdict) in REN1 §§ 4.1–4.6, including option A under the verdict. | Hiding the reasons behind a tap (option B) |
| D-REN99 | Deliver the engine, readers and consumers first, then manual confirmation and payment guards in a second integration PR. Retain the single D-REN27 release. | Reviewing calculation and payment writes in one PR |
| D-REN100 | 2026-12-31 · Keep the ledger-only purchase when opening inventory lacks a baseline. A trailing adjustment still disqualifies an unobserved cycle, including a reset from zero to zero. | Inferring unexplained purchases or ignoring a trailing adjustment |
| D-REN101 | 2026-12-31 · Approve secondary copy in [REN1 § 4.7](ren1.md#47-secondary-states), including missing euro amounts and uncertain order in the method note. | Leaving copy provisional or adding another first-screen warning |

## 4. Calculation rules and proposed technical design (ATE)

### 4.1 Valuation, scope and flows

Keep `resolvePerformanceBase` as the shared scope resolver. Select a baseline before
the first measured month when available. Resolve scope and pension entry on full history
before slicing a report. Expose requested dates, actual opening and closing valuations,
coverage, source and reason for unavailable figures. Use Italian civil dates in every runtime.
Keep a closed month's label separate from the actual capture timestamp.

For ALL use the first strictly positive valuation **after** base projection. Exclude
earlier flows already embodied in it. If there is no such value or no later valuation,
report insufficient data. Never restart after a later invalid interval. This exception
does not move fixed windows or change the separate Storico page. Use the same opening
for charts, period labels, yields, comparisons and reports on that scope.

**Capture.** Closed months remain whole under D-RM4. Late or backdated records may
move gain between closed months because historical inclusion cannot be inferred.
For the final snapshot of the current Italian month use actual capture metadata
(`snapshotCapturedAt`) across ledger, expenses, pension, receipts, tax and attribution.
Reject future dates, unapplied rows and operations known to post after capture.
Creation time alone cannot establish inclusion. An import can represent an earlier
balance, and edits may replace a previously included amount. On conflicting evidence
retain the last coherent valuation or mark unavailable, never silently combine
versions. [REN15b](ren15b.md) specifies the evidence rules (D-REN74–83): the snapshot
is saved with a copy of the movements it contains.

**Dated totals.** Storage in [REN15a](ren15a.md), D-REN66–68. Extend the expense totals to Italian day, settlement account (including
an explicit unlinked bucket), transfer destination and existing type, category,
subcategory, trade-fee flag and sign. Separate dates where precision matters. For
identities use ledger records, real dividend rows and targeted source reads where a
cell cannot distinguish events. In particular a grouped fee flag is not an operation ID.
Keep the current month on original rows. Rebuild derived data server-side from originals,
fall back to real rows for missing or incompatible months, never sum both representations.
Test D-TM1 equivalence for all other readers, including row counts. See
[monthly totals](../totali-mensili/README.md) and REN15a for migration and size gates.

**Reconciliation algorithm (proposed).** Produce one ordered set of economic flows per
pair of valuations. Keep signed EUR cents, effective day or known month, precision,
source, scope and matching identity. Positive F adds capital, negative F withdraws it.
Keep reported Cashflow savings and ledger purchases distinct from this stream.

1. Choose measured coverage or the savings fallback for the whole interval and same
   scope. Match every trade in the interval, including round trips. Use EUR unit values
   for uncovered quantity changes. Preserve manual, excluded and pension boundaries.
   A baseline or adjustment cannot manufacture an actual dated purchase.
2. For each included cash account form signed dated legs L from linked deposits, payments,
   both transfer sides, net receipts and actual trade settlements. Deduplicate linked
   records first. Cash change ΔB = ΣL + residual. Put only ΔB − ΣL at the interval
   midpoint. This replaces the raw balance change. A January deposit of 200 reflected
   in March's +200 supplies a dated +200 and a zero residual.
3. Combine legs with the securities and pension channels at identical times before
   weighting. A buy of 200 plus 10 fee funded inside gives +210 and −210. Its linked
   expense is informational. A sale for 200 less 10 fee and 20 tax gives −190 and
   +170, leaving −20. Excluded cash provides no internal leg. Do not invent a debit
   for an unlinked trade. Preserve observed residuals and flag unresolved matching.
   An unlinked Cashflow row cannot be added again to a measured balance. Use it once
   in a savings interval. Never assume equal amounts establish a link.
4. Adjust distributions and costs once. Gross 100, withholding 20, included cash +80
   gives F = −20 and gain 100. With cash outside and payer inside F = −100 for an
   unchanged included position. Excluded payer receipts into the base are external.
   Keep the linked dividend row out of a second count.
5. For general costs let C = eligible costs − identified refunds. Add +C in both
   branches to the unadjusted flow, at each event's date. Count each source row once
   across parent/child matches. Exclude linked fees, taxes including bollo, transfers
   and embedded costs. The adjustment itself needs no account lookup. The measured
   balance already reflects whether cash was inside. At midpoint on 10000 with market
   gain 500 and cost 100, inside ends 10400 with F = −100 + 100 = 0, outside ends
   10500 with F = 0 + 100 = 100. Gain is 400 in both, Dietz is 4% versus 400/10050
   (3.9801%). A savings-only fallback cannot infer a missing balance leg. Disclose
   incomplete coverage instead of promising parity with inconsistent inputs.

### 4.2 Portfolio and investor returns

For interval opening V0, closing V1 and external flows Fi, gain G = V1 − V0 − ΣFi.
Modified Dietz r = G / (V0 + ΣwiFi). A known date has weight equal to the fraction of
the interval remaining. For the REN16 examples, a day-d flow in a D-day interval
uses the end-of-day convention (D−d)/D. A month-only flow uses that month's midpoint,
an interval-only estimate uses its midpoint. Pension entry at its opening valuation
has zero exposure for the entry interval. The linked estimate is Π(1+r) − 1.
Keep the distinction between estimated TWR and an exact flow-time valuation.

If V0 or the weighted base is nonpositive, or 1+r ≤ 0, return an unavailable TWR for
every containing window. Never link an empty product as 0% or draw a negative index.
Retain valid standalone observations and F08's raw diagnostic cell where defined.
Reconcile drawdown, growth of 100 and commentary on the same validity information.

Dietz and XIRR consume the **same reconciled events at the same instants**,
including estimates and the pension opening. Net simultaneous investor legs first.
XIRR solves Σ Cj / (1+x)^(days_j/365) = 0 with −V0, −Fi and +V1 on investor dates.
For an instrument use purchases including fees, sales net of fees before tax, gross
distributions and the open position's terminal EUR value. A closed position has no
fictitious terminal receipt. Solve for positive period factor q over D elapsed days
using Σ Cj / q^(days_j/D) = 0. Period return is q − 1. Annual XIRR is q^(365/D) − 1
when needed. Reject zero duration. Count distinct valid positive roots including
tangencies and check residuals. Multiple roots yield «non univoco». Distinguish no
solution, indeterminate zero stream, insufficient dates and unresolved numerical search.
Never pick the first Newton result. Only show a rate when uniqueness is established.
Compute linked cumulative TWR directly. For complete
calendar months its annual equivalent is (1+TWR)^(12/months) − 1. Apply D-REN7 to
presentation, including model deltas and narratives. Proposed instrument display floor
is 365 elapsed civil days on the actual investment span, independent of dialog age.
Never extrapolate a short period
in a report. D-REN15 explicitly allows annualized volatility below one year.

### 4.3 Instruments, attribution and pension

In Movimenti use every holding cycle. Dividendi no longer shows a total (D-REN73).
For a complete ledger, total gain = open value + gross distributions + sales net of
fees − purchases including fees. Divide by positive cumulative purchases for total
percentage. A known opening cost supports a labelled gain on cost even when full
history cannot be reconstructed. Keep fee-free fiscal PMC, taxable gain and realized
reporting distinct. Do not change tax calculations. Use EUR on both sides. A native
PMC without dependable conversion cannot serve as EUR cost.

Respect the actual attributed interval and capture for receipts. Include only payments
inside covered intervals, even when the selected period is longer. Read fees from the
trade ledger once. Never allocate general costs to an instrument.

For each covered instrument use closing value − opening value − buys including fees
+ sales net of fees + gross distributions. Include instruments present only in events.
For uncovered periods use the existing opening quantity × EUR price change where
available and count known receipts once. For pension funds subtract all contributions
in the gap after entry, including employer payments. Market gain excludes employer
benefit. Use the contribution's value-effect date (currently createdAt falling back
to date in valueEffectMonth), in Italy. For comparison use the same fund opening and
snapshot closing in both views. Keep a live balance separate from measured performance.
Check Σinstrument contributions − general costs + signed residual = G
on the same coverage. Keep the current YOC and current yield engines separate
(annualized gross or net distributions per unit on today's quantity divided by cost
or value). A repurchase starts a new YOC holding period.

### 4.4 Risk and comparison

Use monthly returns in decimals. For volatility use one equivalent (1+r)^(1/k) − 1
per k-month gap. Annual volatility = sample standard deviation × √12.
Require at least six observations for volatility.
Proposed strict coverage for ratios requires twelve or more actual consecutive monthly
returns and no gap anywhere in the requested window. A gap equivalent is eligible for
volatility alone. For matched monthly observations use excess ei = ri − risk-free rate for month i.
Proposed Sharpe = √12 × mean(e) / sample standard deviation of e. Proposed Sortino =
√12 × mean(e) / √mean(min(e,0)²), including zeros. A zero denominator yields no
ratio. Require full monthly observations for rolling Sharpe. Keep the separate
Allocazione rate consumer intact. Count drawdown duration by calendar distance.

Use the ECB deposit facility rate as specified in [REN18](ren18.md) (D-REN84–90):
monthly hurdle (1+p/100)^(1/12) − 1 on the mean p of the month's daily rates, with the same
conversion for a fixed override. Distinguish observed zero or negative, limited carry-forward
and missing data.
Never seed an unknown series with zero. Withhold affected ratios when coverage cannot
be established. Clearing the independent Rendimenti override restores automatic mode.
Keep Allocazione's saved rate and default unchanged.

Reconstruct each benchmark's holdings from an anchored history before filtering.
Chain adjusted component prices, let weights drift, reset after December's return.
For each USD month multiply (1+rUSD) by current EUR per USD / previous EUR per USD,
then subtract one. Require both quotes and every component. Recompute the portfolio
on the same common endpoints, using full precision until display. No fabricated
monthly portfolio point inside a gap. A shared ranking needs comparable dates.
An unavailable FX series disables comparison, leaving the portfolio visible.

### 4.5 Delivery and compatibility

Use a shared period result from `performanceService` for standard and custom ranges,
the page, `pdfDataService` and `monthlyEmailService`. Coordinate types, validation,
AI request and prompt, persisted React Query payloads, Firestore metric cache and
benchmark cache with every change of semantics or shape. Invalidate affected readers
on writes. Version changed payloads in the task introducing the change. Verify warm,
cold and forced reads. Preserve report sections unrelated to performance and the
separate wealth series. Do not rewrite source history as part of a cache refresh.

## 5. Open technical questions

The following items remain open for specification or implementation as indicated.

- [REN15a](ren15a.md) — code written (D-REN65–72), measures in its § 9. Left: the real document sizes, with the dry run on the Mac.
- [REN15b](ren15b.md) — specified (D-REN74–83). It settles same-day edits and imports. Its § 9 lists what to prove before the code.
- REN16 — confirm unresolved links, day weights and partial window annualization. Historical completeness remains a disclosed limitation.
- [REN17a](ren17a.md) — verify the approved cases and measure performance limits during implementation (D-REN35).
  [REN5](ren5.md) settles closed-position end dates (D-REN58) and the 365-day instrument display
  threshold (D-REN57). REN17b must verify the shared flow timeline and portfolio eligibility.
- REN9 — inception anchor and missing components are settled in D-REN48–49.
- REN8 — different model horizons in one ranking and partial-month quotes.
- [REN18](ren18.md) — specified (D-REN84–90). It settles conversion, carry-forward and source.
- REN19 — strict gap rule for non-rolling ratios, running month proposed out of the ratios and recalibrated verdict thresholds.
- REN20/21 — define refund identification and mixed tax/cost category handling.
  Review settings and wording with before/after sketches.
- Release gates — confirm the two proposed paired releases outside the approved
  calculation core and complete independent coverage of the split tasks in addition to the 64 supplied cases.

## 6. Acceptance and next step

[Task specifications and verification](tasks.md) map the [audit findings](audit.md)
to their owners in the plan. Validate one shared synthetic account across the page,
custom range, PDF, email and AI payload, then compare the same single-fund scope in
Previdenza. Run in Europe/Rome and UTC. Failure and stale-data paths must preserve
the difference between zero, unavailable and incomplete. The owner approves critical
scope and categories before implementation. No task has been moved on Todoist.
