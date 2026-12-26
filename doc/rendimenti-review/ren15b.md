# REN15b — Movements aligned to the running month's snapshot

```
Categoria: Critico e diffuso (D-REN74)
Motivo: changes the evening snapshot writer, every flow of the running month (expenses, trades, taxes, receipts, pension)
        and the period used by the page, the custom period, the PDF, the attribution and the AI commentary.
Specifica: Claude | Critica: Codex | Codice: Claude | Review: Codex
Verifica: the cases of § 6 by hand, Vitest in Europe/Rome and UTC, emulator suite, perf:budget, read counts.
```

2026-12-26 · [Core task](tasks.md#ren15b--current-snapshot-coherence) · After REN12a (#382, on main) and REN15a (PR #397, code not on main yet).
[D-REN8](README.md) and D-REN27 apply. [D-REN74–82](README.md#38-ren15b-decisions-proposed) are **proposed**: they wait for Codex's
critique and Giorgio's approval. This document changes no code.

## 1. Outcome and scope (AFU)

The running month has a value taken at one instant, by the evening cron or by «Crea snapshot», and movements that keep changing after it.
Rendimenti compares the two. A purchase made the next morning is subtracted from a value that never contained it, and the page shows a loss that did not happen.

After REN15b the running month is measured with the movements **as they were when the snapshot was taken**. The page says which day the figures reach.

Included: the copy saved with the snapshot, its reader, the period shown, every consumer of § 5. Excluded: matching of trades, dividends and transfers (REN1), dated weights
(REN16), full period labels (REN14), closed months, which keep counting whole (D-RM4), Panoramica and Storico, which keep showing the live value.

### What happens today

Measured on 2026-12-26 by running the real functions of REN15a's branch on invented data. March 2025, value 1000 at the end of February, snapshot on 10 March at 19:00 in Italy, page opened on the 11th.

| Event | Value | Flow today | Return today | Correct |
| --- | --- | --- | --- | --- |
| Purchase of 300 with cash already held, after the snapshot | 1000 | +300 | −26.09% | 0% |
| Sale of 200 after the snapshot | 1000 | −200 | +22.22% | 0% |
| Salary of 500 dated the 27th | 1010 | 0 | +1.00% | +1% |
| Salary of 500 dated the 10th, saved at 21:00 | 1010 | +500 | −39.20% | +1% |
| Salary of 200 in the snapshot, corrected to 300 | 1200 | +300 | −8.70% | 0% |
| Same salary, deleted | 1200 | 0 | +20.00% | 0% |
| Expense of 100 dated the 8th, not debited yet | 1000 | −100 | +10.53% | 0% |
| TFR of 100 recorded after the snapshot (start 2000) | 2000 | +100 | −4.88% | 0% |
| Coupon of 50 (tax 13) due on the 10th, snapshot at 10:00, not credited yet | 1000 | −50 | +5.13% | 0% |

Two causes. Expenses, registry and sale taxes stop at the end of the capture **day** (`resolveFlowCutoff`), and trades and contributions do not stop at all
(`computeMonthlyPortfolioFlow`, `classifyContribution`). In every row the page also says that the period ends on 31 March (T07).

### Use cases

| # | Event | Result |
| --- | --- | --- |
| U1 | A movement is added, corrected or deleted after the snapshot | Rendimenti does not change until the next snapshot |
| U2 | «Crea snapshot», or the evening cron | Value and movements advance together |
| U3 | A closed month is corrected | It changes at once, as today |
| U4 | The running month has no usable copy | The period stops at the last closed month and the page says why |
| U5 | A movement is moved between a closed month and the running one | It is counted once, or the running month waits |

## 2. The rule

**When the server saves the snapshot of the running month, it saves in the same transaction a copy of that month's movements. Rendimenti reads that snapshot and
that copy together, never the live movements of the running month** (D-REN75).

Alternatives set aside:

- **Compare `createdAt` and `updatedAt` with the capture time.** The original date and amount of an edited row are lost, a deleted row leaves nothing, the browser writes `createdAt` with the
  device's clock, and the cron stamps the snapshot with the time its run started, before it reads the assets. It cannot repair the correction and deletion rows above.
- **Compare the snapshot with the live balances.** It says that something changed, not what, and a price change looks the same as a movement.
- **Never show the running month.** Simple and safe, but it hides up to a month every month. It stays as the fallback (§ 4.4).

The visible cost: a movement of the running month entered today reaches Rendimenti with the evening snapshot, or at once with «Crea snapshot».

### 2.1 What the copy holds and what counts

| Source | Copied | Counts in the running month (D-REN76) |
| --- | --- | --- |
| Expenses | Every row dated in the month by the Italian calendar, future and pending ones included | Italian day ≤ capture day **and** not `balancePending` |
| Trades (`assetTransactions`) | Every trade dated in the month | All: trade, holding and cash are written in one transaction |
| Dividends | Every one with a payment day in the month | Payment day before the capture day. On that day, only with `expenseId`, or when no dividend category is set |
| Pension contributions | Those with `valueEffectMonth` = the month | All |

Registry and sale taxes follow the trades and rows they come from. A future trade cannot be entered today; if one is found dated after the capture day, the month is withheld
(`future-trade`). The unlinked older receipts stay with REN1 (D-REN54): this task neither fixes nor worsens them.

## 3. Writing the copy (ATE)

One server-only document per account, `snapshot-captures/{userId}`, replaced at every snapshot of the running month:

```
userId, schemaVersion: 1, captureId, year, month, capturedAt, day (YYYY-MM-DD, Italian),
oversize: boolean, rows: { expenses, trades, dividends, contributions }
```

`rows` keeps the ids and the fields that the flow functions and REN1 read, not notes. The snapshot gains `captureId`. **The pair is valid only when the two ids are equal**, and year and month match.

- `createPortfolioSnapshot` settles the due rows and refreshes prices as today. Then **one transaction** reads assets, the month's rows, trades, dividends, contributions
  and the existing snapshot, builds both documents and writes both (D-REN77). A movement saved meanwhile is on both sides or on neither.
- `capturedAt` is taken inside the transaction. The cron's `run.startedAt` stays the run's identity and no longer stands for the time of the reading. `updatedAt` of the snapshot takes the same instant.
- Trades and contributions are queried by `userId` and filtered in memory: `assetTransactions` has no `(userId, date)` index and the snapshot must not depend on one published by hand.
- **The copy never blocks the snapshot.** If building it fails, the snapshot is written as today, without `captureId`, and the cron run is marked partial.
- Above 921,600 bytes (900 KiB) the document is saved with `oversize: true` and no rows. A row weighs about 370 bytes, so the limit is near 2,400 rows in a month.
- A closed month never gets a copy. The last copy of a month is ignored from the first instant of the next one, by the Italian clock.
- A manual snapshot of the running month and a write from the previous app version have no `captureId`. A restore brings the old id back, and the pair is valid again if the copy is still that one.

**Storage form, to be proven before the code.** Plain maps index every field, and 40,000 index entries may be reached before 900 KiB. A single JSON string avoids that, but Google's
[quota page](https://firebase.google.com/docs/firestore/quotas) says that long indexed values are truncated and its [error page](https://cloud.google.com/firestore/docs/understand-error-codes)
that the write fails. The proposal is therefore `Bytes` or an index exemption on `rows`, chosen by a test on the emulator **and** a write of invented data on a real project. An exemption is published by hand.

Access: the collection is not named in `firestore.rules`, so clients are denied by default and there is nothing to publish. It joins `scripts/lib/backup/registry.ts` (as a cache, not restored),
`account:remove`, and the seeds that write a running month.

Cost each evening: one read per movement of the month, trade of the account and contribution, and one more write. It must be measured on the seed and reported in the PR.

## 4. Reading it

### 4.1 Contract

`/api/performance/expenses`, owner and delegate as today:

- `fingerprint` also returns `capture: { state: 'none' | 'ready' | 'withheld', reason?, snapshot? }`, and the fingerprint string includes state and `captureId`. `none` means that the running month has no snapshot at all.
- `flows` returns the live rows unchanged, plus the copied `rows`, read in the same read-only transaction as the snapshot they belong to.
- The service resolves base, period and flows of the running month from **that answer**, never from the snapshot list that React Query already holds. A capture that changes between the two calls is `ExpensesMovedError`, retried as today.

The page's first figure now waits for the fingerprint call. The number of dependent calls stays two. Without the route (the client SDK fallback) the running month is withheld.

### 4.2 Calculation

For the running month the four sources are replaced by the copy, filtered by § 2.1, and passed to the existing functions. Midpoint weights and formulas do not change here.
`resolveFlowCutoff` and `capAtCutoff` go away with their token. `DividendReceipt` gains its `id`. `CACHE_MATH_VERSION` and `PERSIST_CACHE_VERSION` go up by one.
Creating, replacing or restoring a snapshot also invalidates the fingerprint query.

### 4.3 Movements that change month after the capture (D-REN78)

| Case | Result |
| --- | --- |
| A copied id is now live in a closed month | It counts there only and is removed from the running month |
| A live row of the running month, day ≤ capture day, `createdAt` before the capture, is missing from the copy | It came from another month: running month withheld (`moved`) |
| A copied row is edited inside the month, or deleted | The copy holds |
| A row is created after the capture | It waits for the next snapshot |

The same pure function serves the server (expenses) and the client (trades, dividends, contributions). `createdAt` is used here only to *withhold*, never to accept a figure:
a wrong device clock can hide the month until the evening, or miss this one conflict (§ 8), and cannot decide what counts.

### 4.4 When the month is withheld (D-REN79)

Reasons: `no-copy`, `mismatch`, `oversize`, `future-trade`, `moved`, `unreachable`. The period ends at the last closed month, for every metric of the page. The other months do not change.
In January, «Anno in corso» may have no closed month: it shows the existing «dati insufficienti» until the first snapshot with its copy.

## 5. Period and consumers

For a ready running month `metrics.endDate` is the end of the **capture day**. If withheld, it is the end of the last closed month (D-REN80).

| Consumer | After REN15b (D-REN82) |
| --- | --- |
| Header «misurati dal … al …», Durata, custom period chip | Actual day |
| Rolling and custom periods, heatmap, drawdown, attribution | Same running month as the page: copy or withheld |
| `computeInvestedCapital`, AI commentary | Actual day, and the copied trades |
| PDF, Rendimenti section | Same figures, and «fino al 10 marzo 2025». Its Cashflow section keeps the **live** rows |
| YOC, current yield, «Plusvalenze realizzate», `dividendEndDate` | Live: they describe today, not the measured period |
| Recap emails | Closed periods only. They need no copy, but must never include the running month |

### Text (oggi / proposta)

Sketch with invented figures: https://claude.ai/artifact/U8NamUDgd6tjYcKqSUJFQT

| Where | Oggi | Proposta |
| --- | --- | --- |
| Header, month ready | misurati dal 1 gennaio al 31 marzo 2025 | misurati dal 1 gennaio al 10 marzo 2025 |
| Header, month withheld | misurati dal 1 gennaio al 31 marzo 2025 | misurati dal 1 gennaio al 28 febbraio 2025 |
| Line below, only if withheld | — | Marzo non è ancora compreso: lo sarà dal prossimo snapshot automatico, oppure premi «Crea snapshot» in Panoramica. |

With `unreachable` the line says «Marzo non è compreso: non è stato possibile leggere i suoi movimenti. Riprova più tardi.» With `oversize` or `future-trade` a new snapshot would not help, and
the line says «Marzo non è compreso: i suoi movimenti non si possono allineare allo snapshot.»

## 6. Acceptance cases

Return r = (V1 − V0 − F) / (V0 + F/2), today's midpoint rule. Unless stated: V0 = 1000 at the end of February 2025, capture on 10 March at 19:00, page opened on the 11th.

### Alignment

| # | Case | Expected |
| --- | --- | --- |
| REN15.1 | Salary 500 dated the 27th, V1 = 1010 | F = 0, G = 10, +1% |
| REN15.2 | Internal purchase of 300 after capture, V1 = 1000 | F = 0, 0%. Never −300/1150 = −26.09% |
| REN15.2b | Same purchase on the capture day, page read before and after a new capture | 0% and 0% |
| A1 | After REN15.2, price 100 → 110 at the recapture: base 8 × 110 + 200 = 1080 | F = 0, G = 80, +8% |
| A2 | Internal sale of 200 after capture | 0% before and after the recapture at equal value |
| A3 | Salary 500 dated the 10th, saved at 21:00, V1 = 1010 | +1%. Recaptured with V1 = 1510: F = 500, G = 10, 10/1250 = 0.80% |
| A4 | Copied salary 200 (V1 = 1200) corrected to 300 | 0%. Recaptured, V1 = 1300, F = 300: 0% |
| A5 | Same salary deleted | 0%. Recaptured, V1 = 1000, F = 0: 0% |
| A6 | Expense −100 dated the 8th, `balancePending`, V1 = 1000 | F = 0, 0% |
| A7 | TFR 100 after capture, V0 = V1 = 2000 | F = 0, 0% |
| A8 | TFR 100 copied (V1 = 2100), then deleted | F = 100, G = 0, 0%. Today F = 0 and +5% |
| A9 | Coupon 50, tax 13, due on the 10th, captured at 10:00 before the credit, V1 = 1000 | F = 0, 0% |
| A10 | Same coupon credited and recaptured, V1 = 1037 | F = 37 − 50 = −13, G = 50, 50/993.5 = 5.03% |
| A11 | Dividend 50 on the 20th | Contributes 0 to flows and attribution |
| A12 | Balance 1500 at capture already includes a salary of 500, whose row is imported on the 11th | +50% until the next capture, then F = 500 and 0% (§ 8) |
| A13 | December 1000, no January and February, January deposit 200, March 1200 | F = 200, 0%, one interval |

### Moves, fallback and period

| # | Case | Expected |
| --- | --- | --- |
| B1 | Jan 1000, Feb 1000, Mar 1200. Copied salary 200 moved from 5 March to 25 February | Feb −200/1100 = −18.18%, Mar +20%. The 200 counts once |
| B2 | Jan 1000, Feb 900, Mar 900. Expense −100 moved from 25 February to 3 March after capture | `moved`: period ends on 28 February |
| B3 | Dec 1000, Jan 1100, Feb 1210, March without a copy | +21% on two months, ends on 28 February |
| B4 | Manual snapshot replaces the running month, then the old one is restored | Withheld, then ready with the first figures |
| B5 | The previous app version writes the snapshot | No `captureId`: withheld until the new version writes |
| B6 | January, nothing copied yet, «Anno in corso» | «dati insufficienti», no error |
| B7 | Ready month, header, Durata, chip, AI prompt, PDF | All say 10 March |
| B8 | Salary 500 saved on 31 March at 21:00, V1 = 1000 | Out until midnight. On 1 April the closed month counts whole: −500/1250 = −40% (D-RM4 limit, § 8) |
| B9 | Capture on 10 March 2025 at 23:30 UTC | Italian day 11 March, in both time zones of the suite |

### Writing, cache and access

| # | Case | Expected |
| --- | --- | --- |
| C1 | A purchase commits while the capture runs, V = 1000 | Holding, cash and trade all in, or all out |
| C2 | Copy building throws | Snapshot saved, no `captureId`, cron run partial |
| C3 | Document of 921,600 and 921,601 bytes | Saved whole. Saved as `oversize`, month withheld |
| C4 | Rows change after capture, same `captureId` | Equal figures of the running month |
| C5 | New capture with equal values to the euro | New `captureId`, new key, no stale figures |
| C6 | New capture between `fingerprint` and `flows` | One retry, then value and rows of the same capture |
| C7 | PDF exported on the 11th after a new expense | Cashflow section shows it, Rendimenti does not |
| C8 | February email sent on 1 March and on 7 March | Same figures, period ends in February |
| C9 | Owner, delegate, stranger; direct client read | Allowed, allowed, 403; denied |
| C10 | Account with no snapshot in the running month | `none`, figures as today |

Every case that changes a figure gets a test that fails on the code before it. The table of § 1 becomes the first of them.

## 7. Release and files

Two pull requests (D-REN81):

1. **Writer**, on main as soon as it is approved: collection, transaction, registry, seeds. Nobody reads it. Copies then already exist when the reader arrives.
2. **Reader**, only in the integration branch of the core (REN15b + REN1 + REN16, one release, D-REN27).

Rolling back the reader needs nothing. Rolling back the writer leaves copies without a matching id, which are ignored.

Main files: `lib/server/portfolioSnapshot.ts`, `lib/utils/snapshotDocument.ts`, new `lib/utils/runningMonthCapture.ts` and `lib/server/snapshotCapture.ts`; then
`lib/server/performanceExpenses.ts`, `app/api/performance/expenses/route.ts`, `lib/services/performanceService.ts`, `lib/utils/returnFlows.ts`, `lib/utils/portfolioFlows.ts`, `lib/utils/performanceBase.ts`,
`lib/services/pdfDataService.ts`, `lib/hooks/usePerformanceData.ts`, `lib/hooks/useSnapshots.ts`, `app/dashboard/performance/page.tsx`, `app/api/ai/analyze-performance/route.ts`.

Gates: `tsc`, eslint, Vitest in both time zones, emulator suite, `perf:build` and `perf:budget`, reads and document size on the largest seed.
On the Mac, with Giorgio's OK, a dry run of the real sizes and the look of the header at 1440 and 390.

**Contract for REN1 and REN16.** The running month arrives as real rows with ids, links and applied state. Closed months arrive from REN15a's `dated` cells. The last interval closes at `capturedAt`.

## 8. Limits

- In Cashflow the browser saves the row and then moves the balance, in two writes. A capture between them sees one side only, until the next one. Making them one write is another task.
- A12: a balance kept by hand and rows imported later agree only from the next capture.
- B8: a closed month counts whole, even if its value was taken on the last evening. This is D-RM4, unchanged.
- A correction to a closed month enters at once, while the balance it moves enters the running month at the next capture.
- A row created offline with an old device time can withhold the month although nothing moved. A device clock running ahead can miss case B2 until the next capture.

## 9. Open points for the critique

1. Storage form of `rows` (§ 3), to be settled by the test before the code.
2. Whether locking the month's rows, all trades and all assets in one transaction can make a user's write wait or fail at 19:00. Not verified here.
3. Whether the capture transaction fits the cron's time margin with every account.

## 10. Critique and disposition

To be filled after Codex's round.
