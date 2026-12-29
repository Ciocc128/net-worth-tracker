# REN15b — Movements aligned to the running month's snapshot

```
Categoria: Critico e diffuso (D-REN74)
Motivo: changes the evening snapshot writer, every flow of the running month (expenses, trades, taxes, receipts, pension)
        and the period used by the page, the custom period, the PDF, the attribution and the AI commentary.
Specifica: Claude | Critica: Codex | Codice: Claude | Review: Codex
Verifica: the cases of § 6 by hand, Vitest in Europe/Rome and UTC, emulator suite, perf:budget, read counts.
```

2026-12-26, revised the same day after Codex's critique and its check (§ 10) · [Core task](tasks.md#ren15b--current-snapshot-coherence) · After REN12a (#382, on main) and REN15a (PR #397, code not on main yet).
[D-REN8](README.md) and D-REN27 apply. [D-REN74–83](README.md#38-ren15b-decisions) are
taken: Giorgio approved them with this specification on 2026-12-26, after Codex's check (§ 10). The code starts on his go.

## 1. Outcome and scope (AFU)

The running month has a value taken at one instant, by the evening cron or by «Crea snapshot», and movements that keep changing after it.
Rendimenti compares the two. A purchase made the next morning is subtracted from a value that never contained it, and the page shows a loss that did not happen.

After REN15b the running month is measured with the movements **as they were when the snapshot was taken**. The page says which day the figures reach.

Included: the copy saved with the snapshot, its reader, the period shown, every consumer of § 5, and the writes of § 3.4 made complete: pension contributions, corrections of a paid dividend, settlements with no account. Excluded: matching of trades, dividends and transfers (REN1), dated weights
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

The salary and expense rows are measured on the Cashflow branch, the trades and the coupon on the measured one, the TFR with a fund already in the base: no single portfolio reproduces them all.

Two causes. Expenses, registry and sale taxes stop at the end of the capture **day** (`resolveFlowCutoff`), and trades and contributions do not stop at all
(`computeMonthlyPortfolioFlow`, `classifyContribution`). In every row the page also says that the period ends on 31 March (T07).

### Use cases

| # | Event | Result |
| --- | --- | --- |
| U1 | A movement is added, corrected or deleted after the snapshot | Rendimenti does not change until the next snapshot |
| U2 | «Crea snapshot», or the evening cron | Value and movements advance together |
| U3 | A closed month is corrected | It changes at once, as today |
| U4 | The running month has no usable copy | The period stops at the last closed valuation and the page says why |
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

### 2.1 What the copy holds and what counts (D-REN76)

The copy holds **every** document of the month. What counts is decided afterwards, by one pure function. A date that has passed proves nothing by itself: the rule looks for the trace the
app leaves when the money moves.

| Source | Counts in the running month | Does not count |
| --- | --- | --- |
| Expenses, income, transfers | Italian day ≤ capture day, and none of the reasons beside | `balancePending`. No certain day (`hasNoDay`, D-IM9): its date is technical. A row that is not a transfer, whose own account was skipped because it is missing (§ 3.4) |
| Trades | All: trade, holding and cash are written in one transaction | — |
| Dividends and coupons | `expenseId` is set, and its row is in the copy and counts, or is dated in a closed month | No `expenseId`, whatever the date and the category |
| Pension contributions | Those with `valueEffectMonth` = the month | — |

For a dividend, two questions stay apart. *Was it paid?* `expenseId` answers, because the row is born with the payment. *Did an account of the base receive it?* The row's `linkedCashAssetId` answers, and may be absent
or point outside the base: the existing `insideBase` rule then treats the payment as return that left the base. The missing category is no longer read as a proof of payment.

The consequence is deliberate. A payment with no row (no dividend category set, a late scraped dividend, a coupon the cron still has to recover) **waits**: it is left out of the running month and enters
when the row is written, or when the month closes and counts whole (D-RM4). What waits is the **distribution**. If a balance kept by hand already contains the money, the value shows it at once (A30).

A row typed by hand in the dividend category, with no record naming it, keeps counting by itself as today (A29). Reconciling it with a payment that has no row stays with REN1 (D-REN54), which therefore
receives the excluded payments too (§ 4.2).

Registry and sale taxes follow the trades and dividends they come from. A future trade cannot be entered today; if one is found dated after the capture day, the month is withheld (`future-trade`).
Closed months do not change: a row with no certain day still counts there (D-IM8).

## 3. Writing the copy (ATE)

### 3.1 Document

One server-only document per account, `snapshot-captures/{userId}`, replaced at every snapshot of the running month:

```
userId, schemaVersion: 1, captureId (random), year, month, capturedAt, captureDay (YYYY-MM-DD, Italian),
oversize: boolean, rows: string   // JSON: { expenses, trades, dividends, contributions }
```

The snapshot gains `captureId`, assigned **only** by the writer that publishes the pair: `buildSnapshotDocument` never carries it over from the document it replaces.

Schema 1 keeps each source document whole, with its id and Firestore's `createTime`, minus free text (`notes`, `note`, `link`). An allowlist would have to guess what REN1 needs. These fields are guaranteed:

| Source | Fields REN1 and REN16 can rely on |
| --- | --- |
| Expenses | id, date, type, amount, currency, category and subcategory, `linkedCashAssetId`, `transferCashAssetId`, `balancePending`, `expectedFrom`, `settlementSkipped`, `feeOfTradeId`, `feeOfTransferId`, `transferFeeExpenseId`, `debtAssetId` |
| Trades | id, `assetId`, date, type, quantity, `pricePerUnit`, `priceEur`, fees, `withheldTaxEur`, `linkedCashAssetId`, `feeExpenseId`, `isBaseline`, `settlementSkipped` |
| Dividends | id, `assetId`, payment day, gross, net and tax in currency and EUR, `expenseId`, `isAutoGenerated`, `dividendType` |
| Contributions | id, `assetId`, source, amount, date, `createdAt`, `sourceCashAssetId`, `linkedExpenseId` |

Dates travel as ISO instants. Amounts and prices keep the stored precision.

`rows` is one JSON string **exempt from indexing** (`fieldOverrides` in `firestore.indexes.json`, as REN15a does for `expense-days`). Codex checked the official pages, which this environment cannot open: for
Firestore Standard the [quotas](https://firebase.google.com/docs/firestore/quotas), the [data types](https://firebase.google.com/docs/firestore/manage-data/data-types) and the
[REST `Value`](https://firebase.google.com/docs/firestore/reference/rest/v1/Value) agree that a long indexed value is stored whole and truncated only in the index. The
[error page](https://cloud.google.com/firestore/docs/understand-error-codes) still says that the write can fail. The exemption makes the question irrelevant, so **it is published before the writer goes live**.

Above 921,600 bytes (900 KiB) for the whole document, names and overhead included, it is saved with `oversize: true` and empty `rows`. The limit leaves 124 KiB of margin. At about 370 bytes a row it is near 2,400 rows a month.
`firestoreDocumentBytes` of REN15a must first learn timestamps.

### 3.2 Sequence (D-REN77)

1. Settle the due rows and refresh prices, as today.
2. A first read of the snapshot document gives a server time (`DocumentSnapshot.readTime`). **One read-only transaction fixed at that `readTime`** then reads assets, the month's four sources and the existing snapshot. It takes no locks, so
   no write of the user waits for it. That time is `capturedAt` and the snapshot's `updatedAt`. Year, month, `captureDay` and document ids all derive from it, never from the clock of the process.
3. If the Italian day of the read time is not the day the settlement ran for, or the query's month, everything starts again from 1, once. A second miss is an error. April is never written under March.
4. Build the snapshot and the copy, in memory.
5. **One short transaction** reads the snapshot document again and writes both. If its `captureId` or `updatedAt` are not those read in 2, somebody else wrote: go back to 2, at most twice, then leave theirs and
   report `superseded`. An old reading never replaces a newer one.
   The copy is one per account and serves two months at midnight, so the transaction reads **it** too: if the stored one has a later `capturedAt`, it stays, and only the snapshot of the month that was read is written, without `captureId`. The note and the `previous` pointer are taken from this second reading.

A movement saved after the read time is in neither document, and one saved before is in both. `capturedAt` and every `createTime` keep Firestore's full precision until they are compared: a `Date` would lose what is below the millisecond.

**A failed copy does not cost the snapshot.** If reading the sources, building or publishing fails:

- first the snapshot is read again. If it carries this attempt's `captureId`, the commit had succeeded and only its answer was lost: done;
- otherwise a smaller transaction writes the snapshot alone, without `captureId`, from the assets of step 2 or from a new reading, under the same check of step 5. This path never touches the copy.

`createPortfolioSnapshot` returns `capture: 'saved' | 'oversize' | 'failed' | 'superseded'`, and `failed` marks the cron run partial. If Firestore itself is down nothing can be saved, as today.

### 3.3 Queries, cost and access

- Trades need a new index `assetTransactions(userId, date)`, dividends and expenses have theirs, contributions are few and read by `userId`. If an index is missing the copy fails and the snapshot survives.
- Each evening: the movements of the month, the contributions, one more write. The cron gives 300 seconds to all accounts and all phases, so the time of § 7 is a gate and not an estimate.
- The collection is not named in `firestore.rules`: clients are denied by default. It joins `scripts/lib/backup/registry.ts` (as a cache, not restored), `account:remove`, and the seeds that write a running month.
- A closed month never gets a copy. From the first instant of the next month the last copy is ignored.

### 3.4 Writes that leave no trace today (D-REN83)

A consistent photograph can still catch an operation half done. Three cases are closed here, because § 2.1 depends on them.

**Pension contributions.** `recordPensionContribution` raises the fund and then writes the record, `deletePensionContribution` does the opposite. A capture between the two reads +5% or −4.88% on a TFR of 100 over 2000. Both move to a server
route, for owner and delegate, with **one** transaction: balances, transfer row if voluntary, contribution.

- `createdAt` is the server's timestamp, written in the same transaction. Today it is the device's, and `valueEffectMonth` depends on it: a clock one hour ahead on the evening of 31 March puts the contribution in April and gives March a false +5%.
  Contributions already recorded keep their date, and the accounting date stays a separate field.
- A contribution stays deletable when the fund, the source account or the transfer row no longer exist, as today: the missing legs are skipped, the others reversed, the contribution removed. This is why the route is on the server: the rules
  refuse a browser the read of a document that does not exist, and the whole transaction would fail. A linked document of another account is left untouched.
- The checks of today stay (fund valued by quantity, source that is a cash account). The route joins the authorization table of [sicurezza](../sicurezza/README.md).

**Correction of a paid dividend.** The route saves the record, then updates row and balance in a second transaction whose failure is only logged. A capture in between pairs the new gross with the old credit: coupon corrected from 50 to 100,
account still at +37, +10.33%. Record, row and balance are updated in **one** transaction. The row keeps the currency the account received, and a correction with no net in that currency is refused. The row is updated also when the dividend category is no longer set, keeping the names it has.

**A settlement with no account.** `cashSettlement.ts` and `assetTransactionUseCase.ts` skip an account that no longer exists and leave no sign. They will write `settlementSkipped`, the list of the account ids skipped. It describes single legs:

- `appliedBalanceEffectsOf` leaves out the legs listed, so an edit, a deletion or a restore never gives back money that did not move. A transfer with one missing account keeps the leg that was executed;
- an expense or an income whose own account is listed does not count. For transfers and trades the list is evidence for REN1;
- every new settlement of the row or of the trade writes the list again, or removes it;
- an id that now belongs to another owner counts as missing, and a fee follows the mark of its row.

Cashflow rows typed in the browser stay in two writes (§ 8).

## 4. Reading it

### 4.1 Validity

| Situation | State |
| --- | --- |
| No snapshot of the running month, or a document with only a note | `none` |
| Snapshot and copy with equal `captureId`, all checks passed | `ready` |
| Snapshot without `captureId`: manual, previous app version, failed copy, dummy | `withheld / no-copy` |
| Ids differ, for instance an old snapshot restored after a newer capture; a snapshot or a copy of another month or account | `withheld / mismatch` |
| Unknown `schemaVersion`, JSON that does not parse, invalid or impossible dates, a row of another month, a missing name or figure (a trade's `priceEur` included), a duplicate id in one source | `withheld / unreadable` |
| `oversize`, a trade after the capture day, a moved movement (§ 4.3) | `withheld / oversize`, `future-trade`, `moved` |
| The route does not answer | `withheld / unreachable`, decided by the client |

The checks are: owner, year and month of both documents, version, the month of `capturedAt`, `captureDay` equal to the Italian day of `capturedAt`, `captureId`, and the snapshot's `updatedAt` equal to `capturedAt`. Editing the note alone does not break a pair.

### 4.2 One answer, one capture

`/api/performance/expenses`, owner and delegate as today, resolves the capture on the server in one read-only transaction. **Both** modes return it:

```
capture: { state, reason?, captureKey, snapshot?, sources?, waiting? }
// sources: the four lists after §§ 2.1 and 4.3 · waiting: the copied documents left out by § 2.1, each with its reason
```

- `captureKey` = hash of account, month, state, reason, `captureId` and the ids removed by § 4.3. It is **independent of the expense fingerprint** and always present, also when `fingerprint` is null.
- The sources come with the first call, so base, flows, attribution and invested capital are complete **even when the metrics come from the cache** and `flows` never runs.
- `waiting` feeds no figure of REN15b. REN1 needs it to match a payment without a row with a row typed by hand (D-REN54).
- `flows` returns the live rows, unchanged, and the capture of that same instant.
- The setup is always built from the capture in hand, never from the snapshot list alone: the running month of `monthly-snapshots` is replaced by `capture.snapshot`, or dropped if withheld.

**Rules for the caches** (memory, disk and `performance-cache`):

1. The key of every metric, standard or custom, contains `captureKey`.
2. `readUnderKey` compares `captureKey` before it looks at the fingerprint, and also when the fingerprint is null. Today a null one accepts any answer.
3. If the capture has changed, setup, period, flows and key are rebuilt from the new one **before** anything is stored. Figures of A are never kept under the key of B.
4. A payload carries its `captureKey`. Charts, attribution and capital are drawn only with the capture of the same key.
5. If the route fails, what was read before for the running month is not reused: the month is withheld, `unreachable`. While the first reading is on its way, figures restored from disk stay on screen as «Aggiornato alle…», as today.
6. The query is keyed by the Italian day. At midnight, and at the return to a page left open, it is asked again. Creating, replacing or restoring a snapshot, «Aggiorna» included, does the same.
7. The closed months come from the page's lists. When a reading brings another `captureKey`, the lists of snapshots, trades, dividends and contributions read before it was asked are read again before anything is measured. Until then the last view stays, or the skeleton. What counts is when a list was asked, not when its answer arrived: a request still out from before is dropped and made again. Every answer that names the running month counts, the day's reading as the metrics and the custom range, and all are put in the order they were asked: one continues only the last asked before it, and none while another is still out. A late one that names another running month makes the lists read until then old. What was restored from the disk comes before anything asked in this opening, whatever the clock says.

`CACHE_MATH_VERSION` and `PERSIST_CACHE_VERSION` go up by one. The dependent calls stay two, but the first one now holds back the base: it is measured before and after.
Without the route (the client SDK fallback) the running month is withheld.

`resolveFlowCutoff`, `capAtCutoff` and their token go away in the same change that gives every consumer the new contract, not before. Midpoint weights and formulas do not change here.

### 4.3 Movements that change month after the capture (D-REN78)

Resolved on the server for the four sources, by **original id** and by the `createTime` that Firestore itself assigns. The daily cells of REN15a have synthetic ids and are never used for this, and the documents read here are never added to them.

| What is found | Result |
| --- | --- |
| A copied id is now dated in a closed month | It counts there only, with its present amount, and leaves the running month |
| A copied id is deleted, edited inside the month, or moved to a future month | The copy holds until the next capture |
| A document now in the running month, **whatever its day**, created before `capturedAt` and not in the copy | The copy held every row of the month, so it came from elsewhere: `moved` |
| A document created after `capturedAt` | New: it waits for the next capture |
| A movement leaves a closed month for the future, or for another closed month | Like any correction to a closed month: at once (§ 8) |

The third row looks at the day only after the origin, so a cost moved from 25 February to 15 March is caught with a capture on the 10th. A row brought back from a future month is caught too: this is cautious, and lasts until the evening.
Contributions cannot move: their month is the one of `createdAt`, and they are only created and deleted.

Reads: for expenses, the documents changed since the capture, with the 24-hour margin and the index of REN12a. The rows already read for the fingerprint are reused **only** if they reach back beyond the capture and the
list is complete. When `changedRows` is null, for instance above the limit of the query, a query of its own reads them all, in pages. A month is never admitted on a partial reading. For trades and dividends, those of the
month, plus the copied ids that are no longer there.

### 4.4 When the month is withheld (D-REN79)

The period ends at the **last closed valuation available**: with January, no February and March withheld, on 31 January. The other months do not change. If fewer than two valuations are left, the page shows the existing
«dati insufficienti». In January this can happen to «Anno in corso» until the first snapshot with its copy.

## 5. Period and consumers

Three times that must not be confused:

| Name | What it is | Used for |
| --- | --- | --- |
| `capturedAt` | The instant of the reading | Which version of the data counts |
| `captureDay` | Its Italian day | The end of the period, and the calendar of the weights |
| `dividendEndDate` | min(now, end of the month asked) | Dividend yields only. Today it derives from `endDate`: it becomes independent |

For a ready running month `metrics.endDate` is the end of `captureDay`, otherwise the end of the last closed valuation (D-REN80).

The page receives **two** sets of trades and dividends: the measured ones (closed months live, running month from the copy) and the live ones.

| Consumer | After REN15b (D-REN82) |
| --- | --- |
| Five periods, custom period, rolling, heatmap, drawdown, growth of 100 | Same capture, same last point |
| Attribution (dividends and pension), `computeInvestedCapital` | Measured set |
| Header, Durata, custom chip, PDF text | Actual day |
| «Oggi» in the chart and «Presente» in the drawdown | «al 10 marzo» if ready, the month if withheld |
| «100 €…» in «Rendimento (TWR)» | «di dicembre 2025 al 10 marzo valgono», or «a novembre valgono» if withheld; the year only from twelve months on. Two lines at 390 (`mobile:budget`) |
| AI commentary | Actual day, measured set. A report already written is discarded when account, period or `captureKey` change (today it survives a close) |
| PDF | Same figures. Its Cashflow section keeps the **live** rows |
| YOC, current yield, «Plusvalenze realizzate» | Live set, `dividendEndDate` |
| Recap emails | Closed periods only. They need no copy, but must never include the running month |
| Benchmarks and ranking | Not changed: they compare whole months, and a partial last month is owned by REN8. If March is withheld it leaves both sides |

### Text (oggi / proposta)

Sketch with invented figures: https://claude.ai/artifact/U8NamUDgd6tjYcKqSUJFQT

| Where | Oggi | Proposta |
| --- | --- | --- |
| Header, month ready | misurati dal 1 gennaio al 31 marzo 2025 | misurati dal 1 gennaio al 10 marzo 2025 |
| Header, month withheld | misurati dal 1 gennaio al 31 marzo 2025 | misurati dal 1 gennaio al 28 febbraio 2025 |
| End of the chart and of the drawdown | Oggi, Presente | 10 marzo |
| Line below, only if withheld | — | Marzo non è ancora compreso: lo sarà dal prossimo snapshot automatico, oppure premi «Crea snapshot» in Panoramica. |

With `unreachable` the line says «Marzo non è compreso: non è stato possibile leggere i suoi movimenti. Riprova più tardi.» With `oversize`, `future-trade` or `unreadable` a new snapshot may not help, and
the line says «Marzo non è compreso: i suoi movimenti non si possono allineare allo snapshot.»

## 6. Acceptance cases

Return of one interval r = (V1 − V0 − F) / (V0 + F/2), today's midpoint rule, **not** the annualized TWR. Unless stated: V0 = 1000 at the end of February 2025, capture on 10 March at 19:00, page opened on the 11th.
Branch: **C** Cashflow (`netCashFlow`), **M** measured (`portfolioFlow`), **P** a fund already in the base. Cases marked † are run again on the core with REN1.

### Inclusion

| # | Branch | Case | Expected |
| --- | --- | --- | --- |
| REN15.1 | C | Salary 500 dated the 27th, V1 = 1010 | F = 0, G = 10, +1% |
| REN15.2 | M | Internal purchase of 300 after capture, V1 = 1000 | F = 0, 0%. Never −300/1150 = −26.09% |
| REN15.2b | M | Same purchase on the capture day, page read before and after a new capture | 0% and 0% (after: 300 − 300 = 0) |
| A1 | M | 5 units at 100 and 500 cash. 3 more bought after capture, price 110 at the recapture: 880 + 200 = 1080 | F = 0, G = 80, +8% |
| A2 | M | Internal sale of 200 after capture | 0% before and after the recapture at equal value |
| A3 | C | Salary 500 dated the 10th, saved at 21:00, V1 = 1010 | +1%. Recaptured with V1 = 1510: F = 500, G = 10, 10/1250 = 0.80% |
| A4 | C | Copied salary 200 (V1 = 1200) corrected to 300 | 0%. Recaptured, V1 = 1300, F = 300: 0% |
| A5 | C | Same salary deleted | 0%. Recaptured, V1 = 1000, F = 0: 0% |
| A6 | C | Expense −100 dated the 8th, `balancePending`, V1 = 1000 | F = 0, 0% |
| A7 | P | TFR 100 after capture, V0 = V1 = 2000 | F = 0, 0% |
| A8 | P | TFR 100 copied (V1 = 2100), then deleted | F = 100, G = 0, 0%. Today F = 0 and +5% |
| A9 | M | Coupon 50, tax 13, due on the 10th, captured at 10:00 before the credit, V1 = 1000 | F = 0, 0% |
| A10 | M | Same coupon credited and recaptured, V1 = 1037 | F = 37 − 50 = −13, G = 50, 50/993.5 = 5.03% |
| A11 | M | Dividend 50 on the 20th | 0 in flows and attribution |
| A12 | C | Balance 1500 at capture already includes a salary of 500, whose row is imported on the 11th | +50% until the next capture, then F = 500 and 0% (§ 8) |
| A13 † | C | December 1000, no January and February, January deposit 200, March 1200 | F = 200, 0%. On M the rise is counted twice until REN1: F = 400, −200/1200 = −16.67% |
| A14 | M | Coupon of A9 due on the 9th, the cron failed, V1 = 1000 | No `expenseId`: F = 0, 0% until it is paid |
| A15 | M | Coupon of A9, no dividend category | F = 0, 0%, nothing in the attribution |
| A16 † | M | Coupon 50 with `expenseId` and its row, credited to an account outside the base, payer inside, V1 = 1000 | F = −50, G = 50, 50/975 = 5.13% |
| A17 † | M | Coupon of 37 net paid to an account of the base, payer outside, V1 = 1037 | F = 37, G = 0, 0% |
| A18 | C | Expense 100 with no certain day, technical date 31 March, captured on the 31st, V1 = 1000 | F = 0, 0%. Today 100/950 = +10.53% |
| A19 | P | TFR 100, capture while it is being recorded | Both or neither: 2100 and F = 100, or 2000 and F = 0. Never +5% |
| A20 | P | The same while it is being deleted | Both or neither. Never −100/2050 = −4.88% |
| A21 † | P | Voluntary 400, account 1000 → 600, fund 1000 → 1400, both inside | F = −400 + 400 = 0, 0% |
| A22 † | P | Same, account outside: V0 = 1000, V1 = 1400 | F = 400, G = 0, 0% |
| A23 † | M | Internal sale 200, fee 10, tax 20, V1 = 970 | F = −190 + 170 = −20, G = −10, −10/990 = −1.01% |
| A24 | M | Same sale after the capture, V1 = 1000 | F = 0, 0%, no tax anticipated |
| A25 | M | Transfer of 400 between included accounts after the capture | 0% before and after, never one leg |
| A26 | C | Expense −100 due on the 8th, its account deleted: settled with `settlementSkipped`, V1 = 1000 | F = 0, 0% |
| A27 | C | Salary 500 written, account not yet credited, captured in between: V1 = 1000 | −500/1250 = −40% until the next capture. Declared limit, pinned by a test |

| A28 | M | Coupon of A10 corrected to 100, tax 26, captured during the correction | Before: V1 = 1037, 5.03%. After: V1 = 1074, F = 74 − 100 = −26, 100/987 = 10.13%. Never 100/968.5 = 10.33% |
| A29 † | M | Coupon 50/37 without `expenseId`, a row of 37 typed by hand in the dividend category, V1 = 1037 | F = 37 − 37 = 0, 37/1000 = +3.70%, and the record is in `waiting`. With REN1: 5.03% |
| A30 | both | Same coupon with no row at all, balance updated by hand, V1 = 1037 | M: F = 37, 0%. C: F = 0, +3.70% |
| A31 | P | Voluntary 400 (account 600, fund 1400) deleted when the fund, the account or the transfer row is missing | Three tests with the rules active: contribution removed, account back to 1000 and fund to 1000 where they exist |
| A32 | P | TFR 100 at 23:30 on 31 March, device one hour ahead, fund 2000 → 2100, captured at 23:40 | March F = 100, 0%. Never +5% |
| A33 † | M | Transfer 400 from A (inside, 1000 → 600) to B, deleted: `settlementSkipped` = [B] | The leg of A counts: F = −400, G = 0, 0%. Deleting the row gives 400 back to A only |

### Moves, fallback and period

| # | Case | Expected |
| --- | --- | --- |
| B1 | C. Jan 1000, Feb 1000, Mar 1200. Copied salary 200 moved from 5 March to 25 February | Feb −200/1100 = −18.18%, Mar +20%. The 200 counts once. The two linked give −1.82% with no gain: a consequence of D-RM4 and of the midpoint |
| B2 | C. Jan 1000, Feb 900, Mar 900. Expense −100 moved from 25 February to 3 March after capture | `moved`: Feb −100/1000 = −10%, period ends on 28 February |
| B3 | Dec 1000, Jan 1100, Feb 1210, March without a copy | +21% on the period (annualized 1.21⁶ − 1 = +213.84%), ends on 28 February |
| B4 | Manual snapshot over A, then A restored at once | Withheld, then ready with the first figures |
| B5 | The previous app version writes the snapshot | `no-copy` until the new version writes |
| B6 | January, nothing copied yet, «Anno in corso» | «dati insufficienti», no error |
| B7 | Ready month: header, Durata, chip, chart, drawdown, AI prompt, PDF | All say 10 March |
| B8 | C. Salary 500 saved on 31 March at 21:00, V1 = 1000 | 0% until midnight. On 1 April the closed month counts whole: −500/1250 = −40% (§ 8) |
| B9 | Capture on 10 March 2025 at 23:30 UTC | Italian day 11 March, in both time zones of the suite |
| B10 | B2 with the expense moved to **15** March | `moved` all the same. Never Feb −10% and Mar 0% in silence |
| B11 | B1 with February read from the daily cells of REN15a | Same figures as B1: total F = 200, never 400 |
| B12 | B1 with the salary also corrected to 300 | Feb −300/1150 = −26.09%, Mar +20%, one occurrence |
| B13 | C. Copied salary 200 deleted, an equal one typed again with a new id | The copy holds, the new one waits. F = 200, never 400 |
| B14 | A new salary after capture, written by a device whose clock is one hour behind | It waits, month still ready: `createTime` decides, not `createdAt` |
| B14b | B2 on a device whose clock is one hour ahead | `moved` all the same |
| B15 | Capture A, manual, capture B, A restored | `mismatch` |
| B16 | Jan 1000, no February, March withheld | Period ends on 31 January, «dati insufficienti» if it is the only valuation |
| B17 | Capture on 31 March, page open across midnight | From 1 April March is whole and the copy ignored, without a reload |
| B18 | Capture on 30 March 2025 at 22:30 UTC, summer time in force | Italian day 31 March, in both time zones |
| B19 | M. Deposit 300 on 10 March already in the value, captured that day, V1 = 1390 | Now 90/1150 = +7.83%. With REN16 weight (10 − 10)/10 = 0: +9% |
| B20 | Capture on 10 March, an instalment of 20 April brought to 20 March | `moved` until the evening |

| B21 | B2 with more changed rows than the fingerprint's query allows (`changedRows` null) | `moved` all the same |
| B22 | REN16. Opening 1000 on 31 January, capture on 10 March 2025, deposit 300 in March with no known day, V1 = 1390 | D = 28 + 10 = 38, weight 5/38, 90/(1000 + 300 × 5/38) = +8.66% |

### Writing, cache and access

| # | Case | Expected |
| --- | --- | --- |
| C1 | A purchase of 300 commits while the capture runs | 500 + 500 without the trade, or 800 + 200 with it. V = 1000, F = 0 in both |
| C2 | Reading the sources, or building the copy, throws | Snapshot saved without `captureId`, cron run partial |
| C3 | Document of 921,600 and 921,601 bytes | Saved whole. Saved as `oversize`, month withheld |
| C4 | Rows edited, deleted or added after capture, no change of month | Equal figures of the running month |
| C5 | New capture with equal values to the euro | New `captureId`, new key |
| C6 | New capture between the two calls | Everything rebuilt on the new one, nothing of the old stored under its key |
| C7 | PDF exported after a new expense of 100 and a new trade of 300 | Cashflow section shows the expense, return and invested capital do not change |
| C8 | February email sent on 1 March and on 7 March, same closed data | Same figures, period ends in February |
| C9 | Owner, delegate, stranger, no token; any client that reads or writes the collection directly | 200, 200, 403, 401; always denied |
| C10 | Account with no snapshot in the running month | `none`, figures as today |
| C11 | C. `fingerprint` null. A = 1000 with F = 0, then B = 1500 with F = 500 arrives with `flows` | 0%. Never −40% (base A, rows B) or +50% |
| C12 | A8 reopened, metrics from the cache, `flows` not called | 0% and 0 € attributed to the fund. Today's inputs give +100 € |
| C13 | The commit of the pair is refused because of the copy | Snapshot without `captureId`, run partial |
| C14 | The commit succeeds and its answer is lost | The pair stays, no second write |
| C15 | Slow capture A, capture B already published | A reads again. B is never replaced by the older reading |
| C16 | Started on 31 March at 23:59:58, read on 1 April at 00:00:03 | Starts again: month, day, id and queries all of April |
| C17 | Unknown `schemaVersion`; broken JSON | `unreadable`, closed periods available |
| C18 | `rows` over 1,500 bytes with accented letters and emoji | Saved and read back whole, size counted in bytes. On a real test project too |
| C19 | Only the note of the snapshot is edited | Same `captureId`, same figures |
| C20 | A and B with equal end values and different flows | New key, attribution updated |
| C21 | The route fails after a good reading | `unreachable`, never the running month of before |
| C22 | AI report written on A, dialog reopened after B | The old text is gone |
| C23 | Two captures in the same millisecond | Two different ids |
| C24 | A reads on 31 March at 23:59:58, B reads and publishes April, A publishes at 00:00:06 | April stays `ready` with copy B. March keeps the value read by A |

Every case that changes a figure gets a test that fails on the code before it. The table of § 1 becomes the first of them.

## 7. Release and files

Three pull requests (D-REN81):

1. **Complete writes** (§ 3.4), useful by itself: pension contributions, correction of a paid dividend, `settlementSkipped`. Code written 2026-12-27.
2. **Writer**, on main when approved. Code written 2026-12-28. Nobody reads it, so no figure changes, and copies already exist when the reader arrives. It touches the evening snapshot, so it has its own gates below.
3. **Reader**, only in the integration branch of the core, `integrazione/rendimenti-nucleo` (REN15b + REN1 + REN16, one release, D-REN27). Code written 2026-12-29.

Published by hand by Giorgio **before 2**: the index `assetTransactions(userId, date)` and the exemption of `rows`. Done on 2026-12-28.

What the code of 2 settles, beyond the text above:

- `superseded` also covers C24: the snapshot of the month that was read is written, without `captureId`, because the stored copy is later.
- The two rereadings of step 5 are counted once per photo, the snapshot alone included.
- For the calendar an instant is cut to the millisecond, never rounded: the SDK's `Timestamp.toDate()` rounds, and gives the last instant of March to April.
- `createTime` is written with nine decimals always, so two of them sort as strings. A date keeps the ordinary ISO form unless it has something below the millisecond.
- A figure that is not finite makes the copy fail, instead of becoming `null` in silence. The snapshot is saved.
- The transaction that publishes recognises its own `captureId`: the SDK runs it again by itself when a commit's answer is lost.
- The cron's record keeps, per account, `capture` and `snapshotMs` (`npm run cron:status`).
- `mirror:seed` copies the document and `mirror:remove` deletes it. The other seeds write no copy: until task 3 nobody reads it, and they join there. `account:remove` does not exist yet: when it does, it reads the backup registry.
- `npm run snapshot-capture:check` measures the gates below: `--email` on one account, reading only; `--prova` on an invented one, written and deleted.

What the code of 3 settles, beyond the text above:

- `captureKey` also covers the payments that wait and the rows left out of the copy: a row that is written moves the figures at the next opening.
- The yields wait for the first reading too, because their windows depend on it. They still leave together with the metrics.
- The last day of a dividend is the earlier of now and the end of the closing measured month.
- When the server does not answer, the line of § 5 appears only if the list holds a snapshot of the running month. Otherwise nothing is missing.
- An AI report open while its figures change is hidden, with the reason and «Rigenera». It is never asked again by itself, because it costs: only a click asks, also when the dialog is mounted again after a wait.
- A reading keeps `since`, when its running month was first found (rule 7). An older list is read again once per new running month, not at every opening.
- The order of two requests does not depend on the device's clock (`lib/query/listReads.ts`), and lists read again on purpose count as aligned: a clock set back never leaves the page waiting.
- The page draws a view only whole: metrics, inputs and yields of the same windows. When the route stops answering, a view that measured the running month goes at once.
- The PDF reads the complete series of snapshots itself. The list of the page that opens the dialog may be older than the reading.
- More than 500 expenses changed since the copy are read in pages, never cut (B21).
- The seeds that write a snapshot of the running month write its copy too (`scripts/lib/pairRunningMonth.ts`).

- What only Rendimenti reads stays out of `expenseTotalsClient.ts`, which most pages load: with it inside, Impostazioni, Hall of Fame, FIRE and Traguardi went over their ceiling.

Measured on 2026-12-29 (`perf:build` in the cloud, integration branch before and after, same session): `/dashboard/performance` 694.6 → 696.6 KB gz, 698.2 after the reviews, ceiling 697 → 699; the other routes within 0.3 KB. Mac round done on 2026-12-29 on `0b3cc8bc`: same figure, ceiling confirmed by Giorgio, `mobile:budget` green on Rendimenti (390: 1.75 screens, 2 tiles); its other reds, on Cashflow and Allocazione, are the same on the base.

Gates of the writer, with invented data:

| Measure | Where |
| --- | --- |
| Time per account and of the whole cron, before and after, with the seconds left at the end | Logs of the first nights, and a real test project |
| Reads and document size: small account, large one, long ledger | Emulator, then a dry run on the Mac with Giorgio's OK |
| Expense, trade and contribution written during a capture: waits and retries | Real test project: the emulator proves the logic, not the contention |
| Copy failing with the snapshot saved; manual, restore and previous writer | Emulator |
| `account:remove`, backup registry | Emulator |

The test project does not exist yet: creating one, or using a quiet moment of the real one, is Giorgio's choice before task 2.

Measured on 2026-12-28, production project, invented account with 300 expenses: a whole snapshot 485 ms (median of 5, most 542); a trade alone 112 ms (most 184), during a snapshot 135 ms (most 260).
On a real account, one reading 266 ms and a copy at 3.6% of the limit. The nights are still to be read from `npm run cron:status`.

Rolling back the reader needs nothing. Rolling back the writer leaves valid pairs usable until the next snapshot, which has no `captureId`.

Main files. Writes: `lib/services/pensionContributionService.ts` and its new route, `lib/hooks/usePensionContributions.ts`, `app/api/dividends/[dividendId]/route.ts`, `lib/services/dividendIncomeService.ts`, `lib/utils/cashSettlement.ts`, `lib/server/cashSettlement.ts`, `lib/server/assetTransactionUseCase.ts`. Writer: `lib/server/portfolioSnapshot.ts`, `lib/utils/snapshotDocument.ts`,
`app/api/cron/monthly-snapshot/route.ts`, new `lib/utils/runningMonthCapture.ts` and `lib/server/snapshotCapture.ts`. Reader: `lib/server/performanceExpenses.ts`, `lib/utils/performanceExpenses.ts`,
`app/api/performance/expenses/route.ts`, `lib/services/performanceReadingClient.ts`, `lib/query/performanceQueries.ts`, `lib/hooks/usePerformanceData.ts`, `lib/hooks/useSnapshots.ts`, `lib/services/performanceService.ts`,
`lib/utils/returnFlows.ts`, `lib/utils/portfolioFlows.ts`, `lib/utils/performanceBase.ts`, `lib/utils/performanceAttribution.ts`, `lib/services/pdfDataService.ts`, `components/pdf/sections/PerformanceSection.tsx`,
`app/dashboard/performance/page.tsx`, `components/performance/AIAnalysisDialog.tsx`, `app/api/ai/analyze-performance/route.ts`.

Gates of all three: `tsc`, eslint, Vitest in both time zones, emulator suite, `perf:build` and `perf:budget`. For the reader also the look at 1440 and 390 on the Mac.

### Contract for REN1 and REN16

- The running month arrives as real rows, schema 1 of § 3.1, already resolved. Closed months arrive from REN15a's `dated` cells; identities are read from the originals (README § 4.1).
- The last interval has D = the days from the previous valuation to `captureDay`, both on the Italian calendar. A flow of day d weighs (D − d)/D, so one of the capture day weighs 0. `capturedAt` never enters a weight.
- A flow known only by month falls in the middle of the part of that month which is measured: capture on the 10th, so on the 5th and not on the 15th. Over several months the weight is still a fraction of the whole interval: 5/38 in B22, not 1/2.
- TWR, risk, charts and rolling windows read the same reconciled sequence, and their key contains `captureKey`.

## 8. Limits

- In Cashflow the browser saves the row and then moves the balance, in two writes. A capture between them sees one side only until the next one (A27). Making them one write is another task.
- Payments with no row wait for the row or for the end of the month (§ 2.1). Without a dividend category that means every month. Only the distribution waits: a balance already updated by hand changes the return at once on the Cashflow branch (A30).
- An income row of a dividend edited by hand in Cashflow, or left behind by an old failed correction, can differ from its record. The record's gross counts, as today.
- A12: a balance kept by hand and rows imported later agree only from the next capture.
- B8: a closed month counts whole, even if its value was taken on the last evening, and rows with no certain day count there. This is D-RM4 and D-IM8, unchanged.
- A correction to a closed month, a deletion or a move to the future included, enters at once, while the balance it moves enters the running month at the next capture.
- Accounts settled as missing before § 3.4 have no mark. A tab still open on the previous version can record a contribution in several writes.
- A list and the reading asked together are not one instant: a movement that changes month in the seconds between the two can be counted twice, or not at all, until the running month changes again or «Aggiorna». The same if the page is reloaded in the instant between a late answer and its new request.
- A running month that changes and comes back between two readings leaves no trace: a list read by another page in between is taken as good until the next change or «Aggiorna».
- R3c, its own task: a question out over midnight answers late with another running month, the metrics answered in between, the movement goes and comes back, and the app is reopened before the next reading. The late answer corrects the log in memory but not the reading on the disk, and a movement can count twice until the next change or «Aggiorna».
- Documents recreated by a restore of the backup have a new `createTime`: a conflict older than the restore is not seen.

## 9. To prove before the code

1. A read-only transaction fixed at a `readTime` behaves the same for documents, queries and empty queries, on the emulator and on the test project. Codex checked in SDK 9.3.1 that `readTime` is exposed by document and query snapshots and accepted
   as an option. **Proved on 2026-12-28** on the emulator (`ren15bEmulator.test.ts`) and on the production project with an invented account (`snapshot-capture:check -- --prova`).
2. The storage of `rows` on a real test project (C18).
3. The weight of the first answer: about 110 KB of JSON for 300 rows, before compression. If the page slows down, fields that only REN1 needs may be left out, never those that build the measure on a cache hit: C12 and C7 must stay green.

## 10. Critique and disposition

Codex, round 1 on `7ade253c`, 2026-12-26. Verdict: not approvable in that form, with the idea of the copy confirmed. All figures of § 1 and of the first cases confirmed. The code claims were checked here on the sources (`b51ba205`): all hold.

| Finding | Class | Disposition |
| --- | --- | --- |
| R01 A past due coupon may still be unpaid | Blocking | Accepted. Only `expenseId` proves a payment, § 2.1, A14 |
| R02 No category is not a proof | Blocking | Accepted, same rule. Paid and credited are two questions, A15–A17 |
| R03 Expense with no certain day | Blocking | Accepted. `hasNoDay`, A18 |
| R04 Pension contribution in several writes | Blocking | Accepted with the first remedy, one transaction. § 3.4, D-REN83, A19–A20 |
| R05 Moved to a day after the capture | Blocking | Accepted. Origin before day, B10, B20 |
| R06 Identities lost in the daily cells | Blocking | Accepted. Original ids, B11, B12 |
| R07 `createdAt` is the device's | Blocking | Accepted. Firestore's `createTime`, resolved on the server for the four sources, B14, B14b |
| R08 A failed transaction loses the snapshot | Blocking | Accepted. Second path and check of the first commit, § 3.2, C13, C14 |
| R09 Two captures mixed in the cache | Blocking | Accepted. `captureKey`, § 4.2, C6, C11 |
| R10 Sources missing on a cache hit | Blocking | Accepted with the first remedy: they travel in the first answer, C12 |
| R11 Change of month during the capture | Blocking | Accepted. One time reference, C16, B17 |
| R12 Two ends of the interval | Blocking | Accepted. § 5 and the contract of § 7, B19 |
| R13, R15 Settlement with no account | Realistic corner case | Accepted. `settlementSkipped`, A26. Its use for trades is REN1's |
| R14 Row before balance | Realistic corner case | Limit kept, pinned by A27 |
| R16 Restore after a newer capture | Realistic corner case | Accepted, B15 |
| R17 Last closed valuation | Realistic corner case | Accepted, B16 |
| R18 Old AI report | Realistic corner case | Accepted, C22 |
| R19 Benchmark on a partial month | Realistic corner case | Border made explicit: REN8 |
| R20 «Oggi» and «Presente» | Realistic corner case | Accepted, B7 |
| R21, R22 Dummy or note-only document, unknown version | Realistic corner case | Accepted, § 4.1, C17 |
| R23 Id from the clock | Unlikely corner case | Accepted, C23 |
| R24 Wording of C4 | Style | Accepted |
| § 3.2 Reading and publishing apart | Proposal | Adopted: it removes the locks and gives one time reference |
| § 5 JSON string exempt from the index | Proposal | Adopted |
| D-REN76, 77, 78 | Disagreement | Rewritten as above |

**Check of the corrections**: Codex, on `7d1e7342`, 2026-12-26. Verdict: approvable with corrections. R01–R24 closed, except R14 which stays a declared limit. All figures of the new cases confirmed. D-REN77 and 78 agreed, 76 and 83 only with the corrections below.
The code claims were checked here on the sources: all hold.

| Finding | Class | Disposition |
| --- | --- | --- |
| R25 Corrected dividend, old credit | Blocking | Accepted with the second remedy, one transaction. Excluding the month at every difference would also hide it when the owner adjusts the row by a few cents. § 3.4, § 8, A28 |
| R26 Payment without a row, row typed by hand | Realistic corner case | Accepted. `waiting` reaches REN1, § 4.2, A29 |
| R27 Contribution no longer deletable | Blocking | Accepted with the preferred remedy, a server route. A31 |
| R28 Month of effect from the device | Blocking | Accepted. Server timestamp, A32 |
| R29 Late publication of the previous month | Blocking | Accepted. The publication checks the shared copy, § 3.2, C24 |
| R30 Single legs of `settlementSkipped` | Realistic corner case | Accepted. A33 |
| R31 Partial list of changed rows | Realistic corner case | Accepted. § 4.3, B21 |
| § 3.2 Server read time, full precision | Proposal | Adopted, the one-minute margin is gone |
| § 3.6 Weight over several months | Precision | B22 |
| A16, § 8, D-REN81 | Internal contradictions | Corrected |

This last text has not been reviewed again (D-WF-27): the review of the diffs covers it, § 3.4 first.

Codex, review of the code of PR 1 (#409) on `674dbf28`, 2026-12-27. Verdict: not approvable. All six blocking findings confirmed on the code and fixed, each with a test that fails without the fix:

| Finding | Disposition |
| --- | --- |
| D1 Delete from a list read before the settlement | Every delete of one row is a transaction on the row as stored (`deleteExpenseWithFee`); a row moved or gone is refused |
| D2 New fee on a row whose account was skipped | The fee takes the mark of its row and moves nothing |
| B1 Account id now of another owner | Counts as missing in the trade's transaction: not moved, mark kept |
| B2 Dividend credited in dollars, corrected with a rate | Row and account stay in the credited currency; another currency is refused whole |
| B3 Payslip over a row settled meanwhile | Refused with nothing written; «Riprova» starts from the row read again |
| B4 Fractions of a cent in a contribution | Taken to the cent once, before any document; an amount that rounds to zero is refused (0.004), 0.005 is one cent |

Its one check, on `010987b5` the same day: the six findings closed, three new ones on the corrections.

| Finding | Class | Disposition |
| --- | --- | --- |
| R1 «Riprova» with two rows in the month creates a third | Blocking | `applyPayslipToIncome` takes an explicit `create` or `update`, never a missing row; after a refusal the choice opens and «Riprova» waits for it |
| R2 A row already deleted answers `permission-denied` | Not blocking | Read as a row gone: refused, and the list reloads |
| R3 Threshold of one cent | Not blocking | The text above follows the code |

A new Claude session checked `010987b5..6642db53`: R1–R3 closed, one more on the correction of B3.

| Finding | Class | Disposition |
| --- | --- | --- |
| S1 «Sostituisci» unlinks the row, and the payslip then finds it changed | Blocking | `deletePayslip` says which row it unlinked and the comparison expects that one without its link; any other change is still refused |
| S2 A value date in the month after the period: the written row is not found again | Not blocking, already on main | Backlog |
| S3 «Elimina», then the same PDF without reloading: a second income | Already on main | Fixed here on the owner's choice (2026-12-28): deleting a payslip reads the income rows again, also for a «Sostituisci» whose save fails, and the box waits while they are read |

Codex, review of the code of PR 2 (#412) on `29b23b7e`, 2026-12-28. Verdict: not approvable. The three blocking findings confirmed on the code and fixed, each with a test that fails without the fix:

| Finding | Class | Disposition |
| --- | --- | --- |
| T1 The snapshot alone starts the count of the tries again, and a fourth publication replaces another writer's figures | Blocking | One count per photo (`saveAlone` goes on from the attempt it is given) |
| T2 `Timestamp.toDate()` rounds: the last instant of 31 March is read as 1 April, for the day and for the month of a contribution | Blocking | `calendarDate` cuts to the millisecond; the stored and compared time stays whole |
| T3 `--prova` cleans up while the snapshot can still write | Blocking | `waitForAll`: the clean-up waits for both operations. The trial of 2026-12-28 ran before this and ended with no error, so the case did not occur |
| T4 The log says «copied» also when the copy was not published | Not blocking | Two messages |

Codex, review of the code of PR 3 (#421) on `d9982b5c`, 2026-12-29. Verdict: not approvable. All findings confirmed on the code and fixed, each blocking one with a test that fails without the fix:

| Finding | Disposition |
| --- | --- |
| D1 Snapshot of another owner or month | § 4.1: both documents are checked, and the month of `capturedAt` |
| D2 Copied row dated in another month, or without `priceEur` | `unreadable`. A contribution is checked on the month it moved the fund |
| D3 Page open across midnight, March closed on the old value | § 4.2 rule 7: +50%, never +1%. Same rule for the PDF |
| B1 Dividend moved and recaptured by another session, counted twice | § 4.2 rule 7: 50, never 100; the opposite move is not lost |
| D4 A second AI report without a click | The click is taken once; a dialog mounted again asks for nothing |
| B2 Metrics of March with the yields of February | A view holds its own yields, and goes when the route stops answering |
| D5 The day of the end missing in the PDF | Printed always, in «Durata del periodo» |
| N1, N2 Tests narrower than their case | B11 reads the daily cells; C7, A15 and C12 test the whole case |

**Check of the corrections**: Codex, on `b85eddb1`, 2026-12-29. Verdict: not approvable. D1, D2, D4, D5, B2, N1 and N2 closed; D3 and B1 open for a request already out. Fixed, each with a test:

| Finding | Disposition |
| --- | --- |
| R1 A list asked before the change and answered after it counts as new | The instant of the request decides, § 4.2 rule 7 |
| R2 The clock set back: aligned lists that never look aligned, an endless wait | A completed alignment is enough, and the order of requests only goes forward |
| AI click lost when the dialog is closed and reopened during a slow sign-in | Older than this PR, not blocking: left out |

**Check of R1 and R2**: Codex, on `44526765`, 2026-12-29, a third round chosen by Giorgio (exception to D-WF-27). R1 and R2 closed. One blocking finding left, fixed with its tests:

| Finding | Disposition |
| --- | --- |
| R3 Yesterday's reading, answered after today's, vouches for lists of another running month: 100 instead of 50 | Readings are ordered by when they were asked (`asked`), kept apart from `since`, § 4.2 rule 7 |

**Check of R3**: Codex, on `da166b3c`, 2026-12-29, a fourth round chosen by Giorgio. R3 closed in its own sequence, two variants left, both blocking. Patching one path at a time was not enough: the answers that name the running month now go through one place (`lib/query/readingOrder.ts`).

| Finding | Disposition |
| --- | --- |
| R3a The app reopened with the clock set back: a restored reading looks later than the new one | The page's clock starts after everything restored |
| R3b The custom range sees the change, but is not looked for among the questions still out | Metrics and custom range are asked and settled in the same log as the day's reading |

**Last check**: Codex, on `08970305`, 2026-12-29. Verdict: approvable. R3a and R3b closed. Giorgio's rule for this round: only an error of normal use blocks, a rare case becomes its own task. One left, R3c (§ 8).
