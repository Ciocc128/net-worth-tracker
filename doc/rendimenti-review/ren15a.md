# REN15a — Closed-month totals by day and account

```
Categoria: Critico e diffuso (D-REN65)
Motivo: writes a new derived collection for every account and changes the shared rebuild and nightly check
        (`rebuildExpenseTotals`, `verifyExpenseTotals`, `rebuildAllExpenseTotalsIn`). REN1 and REN16 will compute returns from it.
Specifica: Claude | Critica: Codex | Codice: Claude | Review: Codex
Verifica: the cases of § 5 by hand, Vitest in Europe/Rome and UTC, emulator suite, size and read counts.
```

2026-12-25 · Base `855d98d` · [Phase 1](tasks.md#ren15a--closed-month-daily-totals-by-account) · After REN11 (#364) and REN12a (#382), both merged.
[D-REN25](README.md#31-follow-up-decisions-after-independent-review) applies. [D-REN65–71](README.md#36-ren15a-decisions) are
**proposed**: on 2026-12-25 Giorgio chose to have Codex critique them first, then confirms them and the cases. No code before that.

## 1. Outcome and scope (AFU)

The new returns engine needs to know on which day money moved and through which account. Today a closed month is stored as
sums by category, so both are lost. After REN15a the server also keeps, for every closed month, the sums by Italian
day and account, without rereading the whole history at each visit.

**No figure changes on any page.** The new data is written and checked, and its reader is tested. The first production
reader arrives with the new core (REN15b, then REN1 and REN16, one release, D-REN27).

Included: the new collection, its writer, reader and nightly check, the size limit, the migration, two gaps found in the
code (§ 4). Excluded: every return formula, the matching of trades, dividends and transfers (REN1), same-day evidence of
the current snapshot (REN15b), cost categories (REN20), any screen.

### Use cases

| # | Event | Result |
| --- | --- | --- |
| U1 | Two 100 € deposits on different days and accounts in one closed month | Two cells, 200 € and 2 rows in total |
| U2 | An expense of a closed month changes account or day, same amount | The monthly totals stay equal, the daily ones follow |
| U3 | First night after the release | The nightly check builds the missing years. Until then those years are read from the rows |
| U4 | The app is rolled back to the previous version | Old pages work as before. After the next release stale daily data is recognized and ignored |
| U5 | A year is too large for one document | Its monthly totals work as before, its daily data is read from the rows |

## 2. Where the data lives (ATE)

A second collection, `expense-days/{userId}_{YYYY}`, beside `expense-totals`. The existing documents and their
`schemaVersion` do not change (D-REN66).

```ts
interface ExpenseDaysYear {
  userId: string;
  year: number;
  schemaVersion: 1;
  oversize: boolean;              // true: `months` is empty, read the rows
  months: Partial<Record<MonthKey, ExpenseDaysMonth>>;   // all twelve, like expense-totals
}
interface ExpenseDaysMonth {
  builtAt: Timestamp;             // the SAME instant as the month in expense-totals
  cells: ExpenseDaysCell[];
}
interface ExpenseDaysCell {
  cell: number;                   // index in expense-totals months.{MM}.cells
  day: number;                    // 1–31, Italian calendar
  account: string;                // linkedCashAssetId, '' = not linked to any account
  destination: string;            // transferCashAssetId, '' = none
  sum: number;                    // signed, in euro, as the rows
  count: number;
}
```

`cell` points to the monthly cell, which already holds type, category, subcategory, trade-fee flag, sign and names. Every
existing dimension is therefore kept without repeating it. The reference is valid only between two months with the same
`builtAt`, so **both documents are always written in one batch**.

- **Day**: `getItalyDateIso(row.date)`. A row saved at midnight in Rome belongs to that day in every runtime.
- **Account**: the stored id, unchanged, even if that account no longer exists. Never folded into «not linked».
- **Transfer**: one cell with origin and destination. Its two legs come from `balanceEffectsOf`, as for a row.
- **Order**: by `cell`, `day`, `account`, `destination`, so the same rows give the same document.
- **Euro, not cents** (D-REN71): D-TM10 stays. The consumer groups by cell first and converts to cents once afterwards, for
  real rows too. The totals path and the rows path then give the same cents.

### Why not inside `expense-totals`

Measured on invented years with six accounts, 20 categories and 100 subcategories. The sizes use Firestore's published
rules, counting 32 bytes more for each map, which is prudent. They are estimates until the gate in § 6.

| Rows a year | Monthly document today | Day and account added to each cell | New separate document |
| ---: | ---: | ---: | ---: |
| 960 | 144 KiB | 256 KiB | 119 KiB |
| 3,600 | 266 KiB | **952 KiB** | 440 KiB |
| 7,200 | 299 KiB | 1,888 KiB, not storable | 872 KiB |
| 12,000 | 322 KiB | 3,109 KiB, not storable | 1,435 KiB, falls back to rows |

The limit is 1,024 KiB. Storico, FIRE, Analisi and the budget plan download the monthly documents to the browser and need
neither day nor account. A version change inside those documents would also send every reader back to the rows until each
year is rebuilt. The separate document leaves them untouched, so D-TM1 holds by construction.
The cost is one more read per year at night and, once the core uses it, on a Rendimenti cache miss.

D-TM2 estimated 50–100 KB a year. The random invented categories above make more monthly cells than a normal account: the
size of the real documents has not been measured.

### Access

Only the server reads and writes it. `firestore.rules` already denies every collection it does not name, so there are no rules to
publish and no index to add. A rules test pins the denial for owner, delegate and stranger.

## 3. Writing and reading

### Writing

`buildMonthDays(rows, monthTotals)` is pure, in a new `lib/utils/expenseDays.ts` that no page imports. Three writers use it:

1. **`rebuildExpenseTotals`** writes both months from **one** read of the rows. If either document is missing or has an old
   version, it writes the whole year for both.
2. **`rebuildAllExpenseTotalsIn`** writes one batch per year with both documents, no longer up to 450 documents in one batch:
   several large years would exceed the request limit. It deletes both documents of a year left without rows.
3. **`verifyExpenseTotals`** reads the daily documents too (one per year). A missing or old one makes the year «missing» and
   the existing step builds it. Its count and sum test stays on the monthly document.

**Size limit** (D-REN68). A pure function computes the encoded size before the write. Above **900 KiB** the monthly document is
written normally and the daily one becomes `{ oversize: true, months: {} }`. A month rebuild in such a year updates only the monthly
document. The nightly check does not retry. Only a full rebuild (`expense-totals:build`, «Aggiorna i record») does.
A failure to compute or write the daily part must not leave a new month beside an old day: the batch fails whole, as today.

### Reading

`loadExpenseFlows` gets `dated?: true`, available only with the Admin source. A closed month arrives as daily cells
when **all** of these hold, otherwise its rows are read (D-REN68):

- the monthly total is already usable: § 4.3 of the monthly totals and the `verify` of REN12a;
- the daily document exists, has the current version and is not `oversize`;
- `builtAt` is the same in both months;
- for every monthly cell, Σ `count` of its daily cells equals its `count`, and every `cell` index exists.

The plan is decided first, then each month is read from one source only. The rows of a missing year are read **once**.
Both documents are read in the transaction of REN12a, so they belong to the same instant.

A daily cell becomes a row with `id = 'agg:{YYYY-MM-DD}:{index}'`, noon Italian time on its day, `linkedCashAssetId`,
`transferCashAssetId`, `feeOfTradeId: 'agg'` when flagged and `aggregateCount`. The running month and the dividend category stay
on real rows, as today. Without `dated` the function returns exactly what it returns now.

**In this task no route passes `dated`** (D-REN67). `readPerformanceExpenses` accepts it for the tests. REN1 turns it on
in the integration branch.

### What a cell cannot say

REN1 must read these from their sources. A cell never identifies an operation:

- which trade a fee belongs to: the ledger;
- which row a dividend created: the real dividend rows, which already arrive real;
- whether a row is still `balancePending`, so its account has not moved: a targeted query, as in `settleDueBalances`;
- the principal of a debt instalment (`debtAssetId`, `debtPrincipalRepaid`): real rows, if REN1 needs it;
- older series linked only on their first row: the later payments stay «not linked», and the difference remains a residual.

## 4. Two gaps in the current code

**Closed months never move to the totals.** A month is trusted only if rebuilt after it ended. The nightly check rebuilds
the running month and the months with changed rows, so nobody rebuilds a month that simply closed. I reproduced it with
one income in March, totals built on 31 March at 19:00: on 20 May the nightly check has run and March and April are still read
from their rows. Figures are right, but the reads grow with each quiet month and the daily cells would never be used.
Usually a row saved in the last hours of the month hides it.
Fix (D-REN70): the nightly check also rebuilds every closed month whose `builtAt` precedes its end. One month's rows, once.

**«Collega la serie» does not ask for a rebuild.** `linkSeriesToCashAccount` changes the account of future rows. Until now
the account was not in the totals. It now calls `markExpenseMonthsChanged` with the dates of the linked rows. The other
writers of account, destination and date already call it. `expenseTotalsWriters.test.ts` cannot see a missing function
inside a file that calls elsewhere: add a test on this function, and rewrite its list of cell fields.

## 5. Acceptance cases

Invented figures. «Today» is 20 May 2025 unless stated. A and B are accounts. Times are Italian.

**March 2025**

| Row | Data |
| --- | --- |
| d1 | Salary +100, 1 March 00:00 (28 February 23:00 UTC), A |
| d2 | Salary +100, 29 March, B |
| d3, d4 | Groceries −40 at 09:00 and −60 at 18:00, 10 March, A |
| d5 | Groceries refund +20, 10 March, A |
| d6 | Groceries −30, 10 March, no account |
| d7 | Transfer 300, 20 March, from A to B |
| d8 | Trade fee −5, 12 March, no account |

| Case | Event | Expected |
| --- | --- | --- |
| T1 build | March as above | Monthly: 8 rows, 200 − 100 + 20 − 30 + 300 − 5 = **385**, five cells (salary 200, groceries −130 and +20, transfer 300, fee −5). Daily: **seven** cells, d3 and d4 together at −100 with count 2 |
| T2 accounts | Legs of T1 | A: 100 − 100 + 20 − 300 = **−280**. B: 100 + 300 = **+400**. Not linked: −30 − 5 = **−35**. Sum 85 = 385 − 300 |
| T3 upgrade | Only the old document, one cell of 200 for d1 and d2. Nightly check | Two cells: day 1, A, 100 and day 29, B, 100. Total 200, count 2, original rows identical |
| T4 repeat | Rebuild twice | Same documents except `builtAt` |
| T5 no daily document | T1 before the migration | `dated` returns the eight real rows, each once. Without `dated`, the five monthly rows of today |
| T6 account only | d1 moves from A to B, same day | Monthly cells identical. Day 1 becomes B. A −380, B +500 |
| T7 failed rebuild | T6 with the rebuild returning 500 | Rendimenti sees the changed row (REN12a) and reads the year from its rows: A −380, B +500 |
| T8 rollback | The previous version rebuilds only the monthly document after d4 becomes −80 | The two `builtAt` differ, March is read from its rows: groceries on day 10, A = **−120**, never −100 |
| T9 day only | d2 moves from 29 to 5 March | Monthly cells identical, daily cell on day 5 |
| T10 series | June instalment −50, no account. «Collega la serie» to A | June cell with account A, without waiting for the night |
| T11 deleted account | A is deleted, rows keep its id | The id stays. «Not linked» is still −35 |
| T12 clock change | Rows on 30 March at 00:30 and 23:30, one on 31 March at 00:30 | Days 30, 30 and 31, also in UTC |
| T13 month end | Totals built 31 March 19:00, a −10 row saved at 21:00. Nightly check of 1 April | March rebuilt with −10. On 20 May March comes from the totals |
| T13b quiet month | T13 without the −10 row, last change 10 March | Same result. Today March stays on the rows |
| T14 size | Limit lowered in the test below the size of T1 | Monthly document written, daily `oversize`. Same rows as T5, no error. A later d4 correction updates the monthly document |
| T15 cents | Rows −0.10 and −0.20 in one cell. Rows +0.004 and +0.004 in another | −30 cents and +1 cent, from cells and from real rows |
| T16 import (REN15.3) | On 20 May import three deposits of 100 for January, February and March. Values 1000, 1100, 1200, 1300 | 100 − 100 = 0 each month: **0%**, with and without `dated`. Same result two nights later, when the rows no longer count as changed and the cells are used |
| T17 every reader | The five-year fixture of D-TM1, in both timezones | Hall of Fame, Storico, FIRE, Analisi, budget plan and Rendimenti unchanged |
| T18 core reader | Same fixture with `dated` | Same sum and count for each day, type, category, subcategory, fee, sign, account and destination as the rows. Rendimenti figures unchanged within 0.005 € |
| T19 nightly reads | The existing case with 113 documents and 6 aggregations | 113 + 6 daily documents = **119**, plus 6 aggregations: 125, under 160 |
| T20 access | Owner, delegate and stranger read and write through the client | All denied. The server succeeds |

T3, T5–T8, T10, T13 and T16 also run on the emulator.

## 6. Migration and gates

**Migration** (D-REN69). Nothing has to run by hand. The first nightly check after the merge writes the missing years, reading each
account's rows once. `npm run expense-totals:build -- --dry-run` on the Mac shows for each year the size and the number of
daily cells and writes nothing. Originals and monthly figures do not change, and deleting `expense-days` is a safe undo.
During development it runs on emulators only.

Add the collection to the backup registry as rebuildable, to the mirror's removal list and to the seeds (through the
shared rebuild). Update `doc/totali-mensili/README.md` §§ 4–5, the Cashflow and Rendimenti guides, `doc/cronologia.md`.

**Size gate before merge**, on invented years of 960, 3,600, 7,200 and 12,000 rows:

- computed size against the table in § 2, and a real write of the 7,200 case on the emulator;
- index entries under 40,000 and 8 MiB for one document, computed from the published rules. If a dense year gets close,
  exempt `months` from automatic indexing, which means publishing `firestore.indexes.json` by hand;
- time of a full rebuild of ten years at 3,600 rows, against the 300 seconds of the cron.

Then failing tests first, `tsc`, ESLint, Vitest in both timezones, `test:rules`, the emulator suite, `perf:build` and `perf:budget`.
No page should grow. Codex reviews the diff. On the Mac: the dry run on production data, with Giorgio's explicit OK.

Files: `types/expenseTotals.ts`, `lib/utils/expenseDays.ts` (new), `lib/utils/expenseTotals.ts`, `lib/server/expenseTotals.ts`,
`lib/server/expenseTotalsRebuildAll.ts`, `lib/server/performanceExpenses.ts`, `lib/services/expenseService.ts`,
`scripts/buildExpenseTotals.mts`, `scripts/mirrorProdAccount.mts`, `scripts/lib/backup/registry.ts` and the tests.

## 7. Limits and points for the critique

- A write outside the app that does not touch `updatedAt` can leave an old account or day in the cells when count and sum
  agree. The same limit exists today for categories.
- Two rebuilds of one month at the same time can leave the older one. Rendimenti is covered by REN12a, which reads recently
  changed years from the rows. The next night repairs it.
- Firestore's documentation could not be opened from this environment. The size rules, the 40,000 entries and the 8 MiB come from
  search extracts of the [storage](https://firebase.google.com/docs/firestore/storage-size) and
  [quota](https://firebase.google.com/docs/firestore/quotas) pages. Verify them, and the request limit, before code.
- For Codex: is equal `builtAt` plus the count per cell enough to prove that the two documents match (T8)? Does any writer
  of day, account or destination other than «Collega la serie» skip the rebuild? Does REN1 need a field missing here?
