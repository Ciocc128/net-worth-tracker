# REN15a — Closed-month totals by day and account

```
Categoria: Critico e diffuso (D-REN65)
Motivo: writes a new derived collection for every account and changes the shared rebuild and nightly check
        (`rebuildExpenseTotals`, `verifyExpenseTotals`, `rebuildAllExpenseTotalsIn`). REN1 and REN16 will compute returns from it.
Specifica: Claude | Critica: Codex | Codice: Claude | Review: Codex
Verifica: the cases of § 5 by hand, Vitest in Europe/Rome and UTC, emulator suite, size and read counts.
```

2026-12-25, revised 2026-12-26 after Codex's critique and its check of the corrections (§ 8) · [Phase 1](tasks.md#ren15a--closed-month-daily-totals-by-account) · After REN11 (#364) and REN12a (#382), both merged.
[D-REN25](README.md#31-follow-up-decisions-after-independent-review) applies. [D-REN65–72](README.md#36-ren15a-decisions) are
taken: Giorgio approved them and the cases on 2026-12-26. The code starts on his go.

## 1. Outcome and scope (AFU)

The new returns engine needs to know on which day money moved and through which account. Today a closed month is stored as
sums by category, so both are lost. After REN15a the server also keeps, for every closed month, the sums by Italian
day and account, without rereading the whole history at each visit.

**No figure changes on any page.** The new data is written and checked, and its reader is tested. The first production
reader arrives with the new core (REN15b, then REN1 and REN16, one release, D-REN27).

Included: the new collection, its writer, reader and nightly repair, the size limit, the migration, the two gaps of § 4. Excluded: every return formula, the matching of trades, dividends and transfers (REN1), same-day evidence of
the current snapshot (REN15b), cost categories (REN20), currency conversion, any screen.

### Use cases

| # | Event | Result |
| --- | --- | --- |
| U1 | Two 100 € deposits on different days and accounts in one closed month | Two cells, 200 € and 2 rows in total |
| U2 | A row of a closed month changes account or day, same amount | The monthly totals stay equal, the daily ones follow |
| U3 | First nights after the release | The cron builds the missing years, newest first. Until then they are read from the rows |
| U4 | The app is rolled back and later released again | Old pages work as before. Stale daily data is recognized, ignored and then repaired |
| U5 | A year too large, a foreign currency or a payment that has not moved its account yet | Monthly totals as before. Those months are read from the rows |

## 2. Where the data lives (ATE)

A second collection, `expense-days/{userId}_{YYYY}`, beside `expense-totals`. The monthly documents keep their
`schemaVersion` and gain one optional field per month, `rebuildId`, which existing readers ignore (D-REN66).

```ts
interface ExpenseDaysYear {
  userId: string;
  year: number;
  schemaVersion: 1;
  oversize: boolean;              // true: `months` is empty, read the rows
  months: Partial<Record<MonthKey, ExpenseDaysMonth>>;   // CLOSED months only
}
interface ExpenseDaysMonth {
  rebuildId: string;              // the SAME as the month in expense-totals
  rowsOnly: 'currency' | 'pending' | null;   // not null: `cells` is empty, read the rows
  cells: ExpenseDaysCell[];
}
interface ExpenseDaysCell {
  cell: number;                   // index in expense-totals months.{MM}.cells
  day: number;                    // Italian calendar
  account: string;                // linkedCashAssetId, '' = not linked to any account
  destination: string;            // transferCashAssetId, '' = none
  sum: number;                    // signed, in euro, as the rows
  count: number;
}
```

`cell` points to the monthly cell, which already holds type, category, subcategory, trade-fee flag, sign and names. Every
existing dimension is kept without repeating it.

- **Rebuild identifier.** Each write generates one random identifier and puts it in both documents, in one batch. The previous version
  of the app replaces the whole month without it, so a rollback is recognized even if the two times coincide. It proves
  that the two documents come from the same rebuild. Whether that rebuild is fresh stays with REN12a and the nightly check.
- **Closed months only.** The running month is read from its rows. Future months stay monthly, as today: the returns do not use
  them, and their rows still wait for their date. «Collega la serie» selects only future rows, so the end of a month passing in between needs
  no rebuild. If its write arrives after the month has closed, the row counts as recently changed (§ 4.2) and the night rebuilds it.
- **Day**: `getItalyDateIso(row.date)`. A row saved at midnight in Rome belongs to that day in every runtime.
- **Account**: the stored id, unchanged, even if that account no longer exists. Never folded into «not linked».
- **Order**: by `cell`, `day`, `account`, `destination`.

**Months left on their rows** (`rowsOnly`, D-REN68). The information would be lost in a cell, so the month has none:

- `currency`: a row has a `currency` other than EUR, which the CSV import accepts. A missing currency means EUR, as today.
  The monthly totals keep adding such amounts as euros. That existing behaviour is not corrected here.
- `pending`: a row is still `balancePending` after its month closed, so its account has not moved. When it settles, `updatedAt`
  changes: REN12a reads that year from the rows and the nightly check rebuilds the month, now with cells.

### Why not inside `expense-totals`

Measured on invented years: six accounts, 20 categories with five subcategories, 28 days, 3% transfers, ids of 20 characters,
counting 32 bytes more for each map.

| Rows a year | Monthly document today | Day and account added to each cell | New separate document |
| ---: | ---: | ---: | ---: |
| 960 | 144 KiB | 256 KiB | 119 KiB |
| 3,600 | 266 KiB | **952 KiB** | 440 KiB |
| 7,200 | 299 KiB | 1,888 KiB, not storable | 872 KiB |
| 12,000 | 322 KiB | 3,109 KiB, not storable | 1,435 KiB, falls back to rows |

The limit is 1,024 KiB. Codex recomputed the cell by hand: 105 bytes without accounts, 125 with one, 145 with two. So 7,200 rows are
**not always** safe: with two accounts on every row they reach 1,020 KiB and fall back. Only the bytes of the actual document decide.

Storico, FIRE, Analisi and the budget plan download the monthly documents to the browser and need neither day nor account.
The cost of the second document is one more read per year at night and, once the core uses it, on a Rendimenti cache miss.
D-TM2 estimated 50–100 KB a year. These random categories make more monthly cells than a normal account: the real documents
have not been measured.

### Access and indexes

Only the server reads and writes it. `firestore.rules` already denies every collection it does not name: no rules to publish.
No query filters inside `months`, so `firestore.indexes.json` exempts `expense-days.months` from automatic indexing.
**Giorgio publishes it by hand before the merge.** If it is forgotten nothing breaks, writes only cost more.

## 3. Writing and reading

### Writing

`buildMonthDays(rows, monthTotals)` is pure, in a new `lib/utils/expenseDays.ts` that no page imports.

1. **`rebuildExpenseTotals`** writes the pair of each closed month from **one** read of its rows. A missing daily document is created
   with those months alone. The rest of the year is left to the repair phase, so no save waits for a whole year.
2. **`rebuildAllExpenseTotalsIn`** writes one batch per year with both documents, no longer up to 450 documents in one batch.
   It deletes both documents of a year left without rows.
3. **`verifyExpenseTotals`** also reads the daily documents (one per year) and rebuilds the months of § 4. Its count and
   sum test stays on the monthly document. A month found by several steps is rebuilt once.

**Concurrent rebuilds** (D-REN68). Each year reads the documents first, then the rows, and commits only if the monthly document has not
changed since (`lastUpdateTime`, or `create` when it is missing). On a conflict it starts again, up to three times, then fails as
today and the night repairs. So two rebuilds cannot both approve the size of the same year, and an older reading cannot
overwrite a newer one. This holds because **every** write of a daily document, repair and deletion included, also writes its monthly one.

It does not bind the previous version, which writes without conditions. If it commits last, the monthly document can go back to an
older reading, as it can today, until the night. The missing `rebuildId` sends `dated` to the rows at once (T14f).

**Size limit.** A pure function computes the encoded size of the resulting daily document. Above **900 KiB** (921,600 bytes) the
monthly document is written normally and the daily one becomes `{ oversize: true, months: {} }`. Later monthly rebuilds leave that
marker. Only a full rebuild (`expense-totals:build`, «Aggiorna i record») removes it, when the year fits again.

### Reading

`loadExpenseFlows` gets `dated?: true`, available only with the Admin source. A closed month arrives as daily cells
when **all** of these hold, otherwise its rows are read (D-REN68):

- the monthly total is already usable: § 4.3 of the monthly totals and the `verify` of REN12a;
- the daily document has the current version, is not `oversize`, and the month is not `rowsOnly`;
- both months have a `rebuildId` and it is the same;
- every `cell` index exists, every `day` exists in that month, sums are finite and counts are positive integers;
- for every monthly cell, the daily counts add up to its `count` and the daily sums to its `sum`, within 0.005 €.

A month with no rows needs no daily data. Each month comes from one source only, and the rows of a missing year are read **once**.
Both documents are read in the transaction of REN12a, so they belong to the same instant. Without `dated` the function returns
exactly what it returns now.

A daily cell becomes a row with `id = 'agg:{YYYY-MM-DD}:{index}'`, noon Italian time on its day, `linkedCashAssetId`,
`transferCashAssetId`, `feeOfTradeId: 'agg'` when flagged and `aggregateCount`. The dividend category stays on real rows, as today.
The answer of `/api/performance/expenses` also carries `balancePending` on real rows, which it drops today.

**In this task no route passes `dated`** (D-REN67). `readPerformanceExpenses` accepts it for the tests. REN1 turns it on
in the integration branch.

### Contract for REN1 and REN16

- **Precision.** A daily cell is precise to the day. The 15th of a monthly row is a placeholder, never an economic date.
- **Balances.** Legs come from `appliedBalanceEffectsOf`, never `balanceEffectsOf`: a pending row has moved nothing.
- **Order.** On real rows, first settle what belongs to the single row: applied effects, currency, identity and duplicates. Only then
  group and round the resulting legs. Grouping −100 applied with −50 pending first would leave a −150 that has no single state.
- **Destination.** It is an asset id to classify by scope, not always a cash account. A voluntary pension contribution has the fund
  there. Resolve its link to the contribution before adding the legs, or 400 € paid into the fund count twice.
- **Trade fees.** The row is informative and moves no account: the trade already debits it.
- **Cents** (D-REN71). The key is day, account, destination and the dimensions of the monthly cell. Group by that key, for real
  rows too, then apply `roundToCents` once to each group. Two amounts on different days are never rounded together.
- **Currency.** A real row in another currency needs a reliable rate or stays out with a reason. It is never read as euro.
- **Identity.** A cell never identifies an operation. The ledger says which trade a fee belongs to, the real rows which dividend, transfer fee or
  debt instalment. In an older series linked only on its first row, later payments stay «not linked» and end in the residual.

## 4. Two gaps in the current code

### 4.1 Closed months never move to the totals

A month is trusted only if rebuilt after it ended. The nightly check rebuilds
the running month and the months with changed rows, so nobody rebuilds a month that simply closed. I reproduced it with
one income in March, totals built on 31 March at 19:00: on 20 May the nightly check has run and March and April are still read
from their rows. Figures are right, but the reads grow with each quiet month and the daily cells would never be used.
Usually a row saved in the last hours of the month hides it.
Fix (D-REN70): the nightly check also rebuilds the **previous month** when its `builtAt` precedes its end. One month's rows, once.
Older months in that state are backlog and belong to the repair phase of § 6, inside its budget.

### 4.2 A write made offline arrives with an old time

The app keeps a persistent Firestore cache, so a change made offline is sent when the device reconnects, even days later. `updatedAt` is
stamped by the device when the change is made. If it reaches the server more than a day after that, it is older than the window of REN12a and
of the nightly check, and the request to rebuild may never leave. A change of amount is still found by count and sum. A change of account, day
or `balancePending` is not: the old cell would be used until something else touches the row. Today categories have the same gap.

Fix (D-REN72): every browser write of an expense that now stamps `updatedAt` uses `serverTimestamp()`, which takes the time of arrival. The
places are in `expenseService.ts`, `expenseImportService.ts` and `debtRepaymentService.ts`. `costCenterService.ts` already does it on the same rows. Server
writers keep their own clock. No data to migrate and no figure changes. Until the server confirms, the local copy has no value for the
field and the existing readers already fall back to the current time.

## 5. Acceptance cases

Invented figures. «Today» is 20 May 2025 unless stated. A, B and C are accounts. Times are Italian. Each case starts from the March below.
Unless stated, no row counts as recently changed, or REN12a would read the rows anyway: tests also assert **which source** was used.

| Row | Data |
| --- | --- |
| d1 | Salary +100, 1 March 00:00 (28 February 23:00 UTC), A |
| d2 | Salary +100, 29 March, B |
| d3, d4 | Groceries −40 at 09:00 and −60 at 18:00, 10 March, A |
| d5 | Groceries refund +20, 10 March, A |
| d6 | Groceries −30, 10 March, no account |
| d7 | Transfer 300, 20 March, from A to B |
| d8 | Trade fee −5, 12 March, no account |

### Building

| Case | Event | Expected |
| --- | --- | --- |
| T1 build | March as above | Monthly: 8 rows, 200 − 100 + 20 − 30 + 300 − 5 = **385**, five cells (salary 200, groceries −130 and +20, transfer 300, fee −5) with counts 2, 3, 1, 1, 1. Daily: **seven** cells, d3 and d4 together at −100 with count 2 |
| T2 accounts | Legs of T1 | A: 100 − 100 + 20 − 300 = **−280**. B: 100 + 300 = **+400**. Not linked: −30 − 5 = **−35**. Sum 85 = 385 − 300 |
| T3 upgrade | Only the old document, one cell of 200 for d1 and d2. Repair phase | Two cells: day 1, A, 100 and day 29, B, 100. Total 200, count 2, original rows identical |
| T4 repeat | Rebuild twice, second time with the rows in another order | Same dimensions, order, sums and counts. `builtAt`, `rebuildId` and the names of rows with identical dates may differ |
| T9 day | d2 moves from 29 to 5 March | Monthly cells identical, daily cell on day 5 |
| T9b destination | d7 goes from A to C | A −280, B +100, C +300, not linked −35. Sum 85, monthly 385 |
| T9c year | d1 moves to 31 December 2024 at 23:30 | March 285 with 7 rows, A −380. December 2024 gains +100 with 1 row. Both years rebuilt |
| T10 series | June instalment −50, linked to A on 20 May | No daily June. It settles on 5 June. After the check of 1 July: day 5, A, −50 |
| T10b pending | Account observed at −100. April: −100 applied and −50 still pending, same day, category and account | Monthly −150 with 2 rows. Daily `pending`, no cells, the two real rows are returned with their state. After settlement and rebuild the document has one cell of −150, count 2. The reader still returns the two rows while the settlement is recent |
| T10c offline link | 28 March: an offline device links the instalment of −50 of 31 March, until then without account, to A. The check of 1 April builds March. The write arrives on 4 April after the check | Before: day 31, not linked, −50. After: the row is recently changed, so the real row, linked to A and pending, nothing applied. After the check of 5 April: settled, then one cell on day 31, A, −50 |
| T11 deleted account | A is deleted, rows keep its id | The id stays. «Not linked» is still −35 |
| T12 clocks | Rows on 30 March at 00:30 and 23:30, 31 March at 00:30 | Days 30, 30 and 31, also in UTC |
| T12b | «Today» is 20 November 2025. +50 at each of the two 02:30 of 26 October 2025. A row on 29 February 2024 | Day 26, +100, count 2. Day 29 valid in 2024, rejected in February 2025 |
| T16b currency | March holds only +100 EUR and +100 USD | Daily `currency`, no cells. The two real rows with their currencies, never one of 200 EUR |

### Choosing the source

| Case | Event | Expected |
| --- | --- | --- |
| T5 no daily data | T1 before the migration | `dated` returns the eight real rows, each once. Without `dated`, the five monthly rows of today |
| T6 account | d1 moves from A to B, both documents rebuilt | Monthly cells identical. A −380, B +500, from the cells |
| T7 failed rebuild | T6 with the rebuild returning 500, d1 recently changed | The year is read from the rows (REN12a): A −380, B +500 |
| T8 rollback | The previous version rebuilds only the monthly document after d4 becomes −80 | Rows. Groceries on day 10, A = **−120**. March 365, A −300, B 400, not linked −35 |
| T8b same time | T8 with the same `builtAt` in both documents | Identifier missing: same result as T8 |
| T8c invisible account | T6 rebuilt only by the previous version, same time, same sums and counts | Identifier missing: rows, A −380, B +500 |
| T8d damage | The daily sum of d1 changed from 100 to 150, same identifier and count | Rejected: March 385, never 435 |
| T8e repair | T8c, then the cron without other writes | A valid pair of seven cells, A −380, B +500. The next night rebuilds nothing |
| T14 size | Limit lowered in the test below T1, then d4 becomes −80 | Monthly 385 then 365, 8 rows. Daily `oversize`, rows returned, no error |
| T14b threshold | Daily document of 921,600 and 921,601 bytes | Normal, then `oversize` with no months |
| T14c return | An `oversize` year shrinks. Monthly rebuild, then full rebuild | Marker kept, then a valid daily document |
| T14d race | 890 KiB. Two rebuilds each add 8 KiB in different months | Candidate of 906 KiB: both monthly updates kept, the saved daily document is the small `oversize` marker |
| T14e older reading | Rebuild X reads the rows, d4 becomes −80, rebuild Y commits, then X commits | Both are the new version: X conflicts and reads again, 365, never 385 |
| T14f previous version last | T14e, but X is the previous version and commits last | Monthly 385 without `rebuildId`. `dated` reads the rows at once: 365, A −300. The next check restores 365 and the pair |

### Readers, night and access

| Case | Event | Expected |
| --- | --- | --- |
| T13 month end | Totals built 31 March 19:00, a groceries row of −10 saved at 21:00. Check of 1 April | March **375**, 9 rows, one full read of the month although two steps find it. On 20 May it comes from the totals |
| T13b quiet month | T13 without that row, last change 10 March | March **385**, 8 rows, also from the totals on 20 May. Today it stays on the rows. The check of 2 April does not rebuild it |
| T15 cents | −0.10 and −0.20 in one cell. +0.004 twice in one cell | −30 cents and +1 cent, from cells and from real rows |
| T15b | +1.005 and −1.005 in separate cells. +0.004 on day 1 and on day 29 | +101 and −101, net 0. Then 0 and 0 |
| T16 import (REN15.3) | On 20 May at 10:00 import three deposits of 100 for January, February and March. Whole portfolio, savings branch, unchanged prices. Values 1000, 1100, 1200, 1300 | 100 − 100 = 0 each month: **0%**, with and without `dated`. From the rows until the check of 21 May (20:00), then from the cells |
| T17 every reader | The five-year fixture of D-TM1, in both timezones | Hall of Fame, Storico, FIRE, Analisi, budget plan and Rendimenti within 0.005 €, same counts |
| T18 core reader | The same fixture with invented accounts, origins, destinations and accounts removed | For each daily key: same count, same sum within 0.005 €, same cents. Rendimenti unchanged |
| T18b dividend | T1 plus a real dividend of +50 on 10 March, category configured | Eight objects: seven daily cells and one real row with its id. Total 435, 9 rows, the dividend once |
| T19 ordinary night | The existing case with 113 documents and 6 aggregations, daily data present | 113 + 6 = **119** documents and 6 aggregations: 125, under 160 |
| T19b closing night | T19 plus a month of 80 rows that has just closed | 125 + 80 = **205**. The next night 125 |
| T19c migration | 36,000 old rows, 300 a month, monthly totals already usable, no conflicts, enough time, budget of 10,000 a night | 33 whole months are 9,900 rows. Three nights of 9,900 and one of 6,300: **four** nights. Newest first, nothing built twice, interrupted nights resume |
| T19d partial import | 401 rows of +100. The first batch of 400 succeeds, the second fails, no rebuild is requested | 400 rows, 40,000. The next check rebuilds only the months of those rows |
| T19e backlog | Two accounts, 20 older months each never rebuilt after closing, 300 rows a month | 12,000 rows in one budget: 33 months the first night, 7 the second. Not 12,000 plus 10,000 |
| T19f deadline | The clock reaches 260 seconds while a year is being read. Then a month of 12,000 rows | The phase ends without writing that year and the report is saved. The large month is done alone, first of its night |
| T20 access | Owner, delegate and stranger get, list, create, update and delete on `expense-days` | All denied. Owner and delegate still read `expense-totals`. The server reads and writes both |

T3, T5–T8e, T9b–T10c, T13, T14c–T14f, T16 and T18b also run on the emulator.

The Dietz and pension cases proposed by Codex belong to the engine: they are now additional cases of REN16 and REN1 in [tasks](tasks.md).

## 6. Migration and gates

**Migration and repair** (D-REN69). Nothing to run by hand except the index exemption. A new **last** phase of the evening cron, after every
ordinary phase, looks for closed months with rows whose pair is missing or does not match, skipping `oversize` years.

- It also takes the older months of § 4.1, so all historical work shares **one** budget. The ordinary check keeps priority: running month, previous
  month, recent changes and count corrections. Whole years of monthly totals that are missing are still built there, as today, and their
  rows are subtracted from the budget.
- Newest year first, whole months, at most **10,000 rows a night for all accounts**. `rowCount` gives the cost before reading, and the rows
  actually read are what is counted. Rows planned and read go in the report. A single month larger than the budget is done alone, first of its night.
- One attempt per year here: a conflict means someone else just wrote it, and the next night looks again.
- No new year after **180 seconds** from the start of the cron, out of 300. At **260 seconds** the phase ends even if a read is running, checked
  also before the commit, so the report is always saved. A commit already sent is atomic and does no harm. A failure stops nothing else.
- What remains is read from the rows, as today, and continues the next night. There is no progress marker to keep: the documents say it.

A free project allows 50,000 reads a day. Building ten years of 3,600 rows for two accounts at once would need 72,000.

`npm run expense-totals:build -- --all --dry-run` (or `--email`, `--uid`) shows for each year size, daily cells and months left on
their rows, and writes nothing. Originals and monthly figures do not change, and deleting `expense-days` is a safe undo. During
development everything runs on emulators.

Add the collection to the backup registry as rebuildable, to the mirror's removal list and to the seeds (through the
shared rebuild). Update `doc/totali-mensili/README.md` §§ 4–5, the Cashflow and Rendimenti guides, `doc/cronologia.md`.

**Size gate before merge.** The generator of § 2, with its seed, becomes a test on 960, 3,600, 7,200 and 12,000 rows, also with two accounts on
every row. Largest storable year written for real on the emulator. Time of the **whole** cron with a 10,000-row migration, a conflict and an
interruption. The 180 and 260 seconds are a starting point that this measure confirms or changes.

Then failing tests first, `tsc`, ESLint, Vitest in both timezones, `test:rules`, the emulator suite, `perf:build` and `perf:budget`.
No page should grow. Codex reviews the diff. On the Mac: the dry run on production data, with Giorgio's explicit OK.

Files: `types/expenseTotals.ts`, `lib/utils/expenseDays.ts` (new), `lib/utils/expenseTotals.ts`, `lib/utils/performanceExpenses.ts`,
`lib/server/expenseTotals.ts`, `lib/server/expenseTotalsRebuildAll.ts`, `lib/server/performanceExpenses.ts`,
`app/api/cron/monthly-snapshot/route.ts`, `firestore.indexes.json`, `scripts/buildExpenseTotals.mts`, `scripts/mirrorProdAccount.mts`,
`scripts/lib/backup/registry.ts`, `lib/services/expenseService.ts`, `lib/services/expenseImportService.ts`, `lib/services/debtRepaymentService.ts` and the tests.

## 7. Limits

- A write outside the app that does not touch `updatedAt` can leave an old account or day in the cells when count and sum
  agree. The same limit exists today for categories.
- `expenseTotalsWriters.test.ts` lists files, not functions. Codex checked every writer of day, account and destination by hand
  and found none, other than «Collega la serie», that skips the rebuild after a successful write.
- Changes already waiting on an offline device at the release, and pages still open on the old version, keep the device's time. T10c does not cover them.
- An offline change that arrives after the server has settled the same row can mark it as waiting again. The data then
  shows what the row says. Preventing that conflict is outside this task.
- Firestore limits, read on 2026-12-26 on the official [quota](https://firebase.google.com/docs/firestore/quotas) and
  [size](https://firebase.google.com/docs/firestore/storage-size) pages: 1 MiB per document, 40,000 index entries and 8 MiB of them, 10 MiB per
  request, 50,000 free reads a day. One year per batch stays far below it.

Found on the way and **not** part of this task:

- `deleteUpcomingCouponsForAsset` rebuilds the month of the dividend, not of the deleted Cashflow row. If the row was moved to another future month,
  that month's total stays old until the next night.
- «Collega la serie» links the instalments but not their fee rows, which stay without an account. Whether that is intended is for Giorgio to say.
- An import in another currency adds the amounts as euros on every page.

## 8. Critique and disposition

Codex, round 1 on `c4b5c2d`, 2026-12-26. Verdict: approvable with corrections. All figures of T1–T20 confirmed. The code claims were checked here on the sources.

| Finding | Class | Disposition |
| --- | --- | --- |
| R1 Equal time and counts do not prove a match | Blocking | Accepted. `rebuildId`, sums and structure checked, T8b–T8e |
| R2 Original currency lost | Blocking | Accepted with the remedy Codex prefers: the month stays on its rows, T16b |
| R3 Pending rows lost, also in the answer of the route | Blocking | Accepted with another remedy: the month is marked when built, instead of a query at every read. That query would also return every future instalment. `balancePending` travels, T10b and the REN1 case |
| R4 Concurrent rebuilds and size | Realistic corner case | Accepted. Conditional commit, which also closes the older-reading race, T14d and T14e |
| R5 Repair after a rollback | Realistic corner case | Accepted. The repair phase looks for mismatched pairs, T8e |
| R6 Cost of the first night | Realistic corner case | Accepted. Budget, time margin and resumption, T19c |
| R7 Rounding key | Realistic corner case | Accepted. Full key in § 3, T15b |
| R8 Partial import | Realistic corner case | Accepted as a case, T19d. No change to the import |
| R8a, R8b Coupons and fees of a linked series | Realistic corner case | Both confirmed in the code, listed in § 7, outside this task |
| R9 Names on a tie | Unlikely corner case | T4 limited to the economic dimensions |
| R10 Dry-run command | Style | Accepted |
| Index exemption | Proposal | Accepted, published by hand |
| Cases T13b, T16, T18 | Precision | Accepted |

**Check of the corrections**: Codex, on `6c5cf82`, 2026-12-26. Verdict: approvable with corrections. R1, R2, R5 and R8–R10 closed. The restriction to closed months and
the `rowsOnly` marker, new in that revision, are confirmed. All figures of the new cases confirmed.

| Finding | Class | Disposition |
| --- | --- | --- |
| G2-1 A late write leaves the marker old | Blocking | Accepted with the first remedy offered, server time. Checked in the code: persistent cache, device time, no rebuild request. § 4.2, D-REN72, T10c |
| G2-2 The previous version can commit last | Realistic corner case | Accepted. Guarantee limited to the new version, T14f |
| G2-3 Backlog outside the budget | Realistic corner case | Accepted. One budget for all historical work, T19e |
| G2-4 No guarantee of finishing in time | Realistic corner case | Accepted. Deadline at 260 seconds, one attempt, large months alone, T19f |
| G2-5 Order of applied effects and grouping | Realistic corner case | Accepted. § 3, «Order» |
| T10b, T12b, T13, T14d, T16, T18b, T19c, T19d | Precision | Accepted |

This last text has not been reviewed again (D-WF-27): the review of the diff covers it, D-REN72 first.

## 9. Implementation (2026-12-26)

- **Files**. The pair of documents is read and written by `lib/server/expenseYearWrite.ts`, shared by the rebuild of single months and by the full one.
  The nightly phase is `lib/server/expenseDaysRepair.ts`. The reader gets the daily rows through the Admin source (`readDatedRows`), so the rules of § 3
  stay out of the pages.
- **Cases**. T3, T5–T8e, T9b–T10c, T13–T13b, T14–T14f, T16 and T18b are written once (`__tests__/helpers/ren15aCases.ts`) and run both on the fake Admin SDK
  and on the emulator. T17 is the existing invariance suites. The others are in `expenseDays`, `expenseDaysServer`, `expenseTotalsServer` and the rules suite.
- **Time**, on the emulator and without network latency: 9,900 rows repaired in 2.2 seconds, also with a conflict. 180 and 260 seconds stay as they are.
  An interruption at 260 seconds writes nothing (T19f).
- **Size**. The threshold behaves as § 2 says: 12,000 rows, or 7,200 with two accounts on every row, leave the marker. The largest year
  that fits is written for real on the emulator.
- **D-REN72** also covers `loanMigration.ts`, a browser write of expenses that § 4.2 did not list.
- A write that changes nothing keeps the document's `updateTime` in Firestore, so it is not a conflict. Every rebuild has a new `rebuildId`, so it always is.
- **Review**: on 2026-12-26 Giorgio chose a fresh Claude review for this code instead of Codex, because no page reads the daily totals yet and every total
  can be rebuilt from the expenses. Codex is proposed for REN1, which turns `dated` on.
- **After the review** (2026-12-26, four minor findings, all fixed). A new attempt after a conflict waits a random time, up to 250 ms, 1 and 4 seconds: six
  rebuilds of one year at once on the emulator lost 1 or 2 per round before and 4 of 360 after; the night repairs those. The two documents of a year are read
  one after the other, monthly first, by the nightly check and the full rebuild. The night's 10,000 rows also count the running year when the check builds it
  whole. `dummySnapshotGenerator.ts` stamps its expenses with the server's time too.
- **Rows with no certain day** (`expectedFrom`, PR #391) have a technical date, the last day of their last possible month, and no account. In a closed month
  they are in the cell of that day with no account, as in the monthly totals. The cells do not say that the day is not certain.
