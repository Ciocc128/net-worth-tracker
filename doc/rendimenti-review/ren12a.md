# REN12a — Returns follow every expense change

```
Categoria: Critico e diffuso (proposed, D-REN43)
Motivo: buildCacheKey is evaluated before the expenses are read and does not contain them.
        The same stale input reaches Firestore, React Query, IndexedDB, the custom range and the PDF.
Specifica: Claude | Critica: Codex | Codice: Claude | Review: Codex
Verifica: REN12.1–2 and the variants below by hand, Vitest, emulator suite, one Playwright pass.
```

2026-12-24 · Base `2e2338d` · [Phase 0](tasks.md#ren12a--cache-dependency-on-expenses) · After REN11 (merged, #364).
[D-REN8](README.md) and the proposed [D-REN43–47](README.md#34-ren12a-ren9-and-ren3a-proposals) apply.
Awaiting Codex's critique and Giorgio's approval. Implementation needs separate authorization.

## 1. Outcome and scope (AFU)

After an expense is added, corrected, moved to another month or deleted, the next normal
opening of Rendimenti shows figures computed from the new rows. «Aggiorna» is no longer needed.

Included: the five periods, rolling windows, the page's custom range and the expenses the PDF reads.
Excluded: cents and day precision of the other key parts (REN16), the cross-surface matrix (REN12b),
Storico and FIRE as readers of the monthly totals, and any formula. No new wording or control.

### What happens today

| Layer | Why it stays stale |
| --- | --- |
| `performance-cache/{uid}` | `getAllPerformanceData` compares a key without expenses, then trusts it for 6 hours |
| React Query, `['performance','data',uid,cacheKey]` | Same key, so no expense write reaches it |
| IndexedDB | The same entry is restored on reload |
| Custom range | `customMetrics` is page state, computed once |
| PDF | `cachedExpenses` in `pdfDataService.ts` is module state, cleared only when the user changes |
| `expense-totals` | `markExpenseMonthsChanged` never throws: after a failed rebuild a closed month keeps the old sum until the nightly check, so even a cache miss can compute the old figure |

The last row matters most: a correct key alone would recompute the wrong number and store it as fresh.

## 2. Expense fingerprint (ATE)

`readExpenseFingerprint(ownerId)` runs before the cache decision and reads:

1. **V** = `expense-totals-meta/{uid}.lastVerifiedAt`, the start of the last nightly check;
2. **C** = the rows with `updatedAt > V`, on the existing index `expenses(userId, updatedAt ASC)`;
3. **N** = `count()` of the owner's rows.

A pure function (`lib/utils/expenseFingerprint.ts`) returns `V | N | hash(C)`. The hash covers, for each
row sorted by id: id, `updatedAt`, date, type, category, amount in cents and every field the return
readers use (`linkedCashAssetId`, `feeOfTradeId`, transfer and debt links). `resolvePerformanceSetup`
receives the result and `buildCacheKey` includes it.

**Why equal fingerprints mean equal rows.** With the same V, a created or edited row enters C with its
content. A deletion lowers N, and compensating it needs a creation, which enters C. When V moves, the key
changes and the figures are computed again once. C holds one day of edits, so the cost is
one document, one count and a few rows, against the hundreds of rows of a full read.

- **C above 200 rows** (a large import) or **V missing**, unreadable or in the future: the fingerprint is
  `unverified`. Compute from rows, show the result, do not read or write `performance-cache`.
- **Fingerprint read failed**: same treatment. Offline, the persisted payload stays visible with its age, as today.
- **Race**: read the fingerprint again after the expenses. Write `performance-cache` only if both are equal.
  Otherwise figures of the old rows could be stored under the key of the new ones, or the reverse.
- The 6-hour limit stays as a safety net.

The fingerprint is a React Query entry under `queryKeys.expenses.all(ownerId)`, with `staleTime: 0`. Every
expense writer already invalidates that prefix, so a mounted page updates too, and each page opening
reads it again. While it is being read, keep the current placeholder and `isRecomputing` behaviour.

## 3. Totals that cannot be trusted

On a cache miss `readPerformanceExpenses` passes `verify: { V, C }` to `loadExpenseFlows`. A year is read
**whole from its rows** when either condition holds:

- for the months the plan takes from the totals, `count()` of the rows differs from Σ `rowCount`
  (the running month is always read from its rows and stays out of both sides);
- a row of C dated in a month other than the running one has `updatedAt` later than that month's `builtAt`.

The whole year, not the single month: a row moved inside the year does not say which month it left.
The first test finds deletions and moves, the second finds edits and creations. `builtAt` is captured
before the rebuild reads the rows, so a later write is never hidden. If verification fails, read all rows.

**Nightly check.** `verifyExpenseTotals` advances `lastVerifiedAt` even when its step «righe modificate»
failed. C would then lose exactly the rows whose months were never rebuilt. Advance V only when that step
completed (D-REN46). A failure in the later steps does not hold V back: the count test covers it.

Storico and FIRE do not pass `verify` and keep reading the totals as today. That is a declared limit.

## 4. Remaining readers and old payloads

- **Custom range**: keep the chosen months, not the computed metrics, as state. Recompute when the
  fingerprint or the setup key changes, with `isRecomputing` while it runs. A late answer for a previous key is discarded.
- **PDF**: drop the module-level reuse across exports. One export reads the expenses once and passes them to its sections.
- **Old payloads (REN12.2)**: `CACHE_MATH_VERSION` → `v12-fork`, `PERSIST_CACHE_VERSION` → `3`. The complete
  payload is rejected before the first render. No single field is migrated.
- «Aggiorna» also refetches the fingerprint and still bypasses the cache.
- A delegate on a shared account always uses `ownerId`. Rules already allow both reads.

Files: `performanceService.ts`, `expenseTotals.ts`, `expenseTotalsClient.ts`, `server/expenseTotals.ts`,
`usePerformanceData.ts`, `performanceQueries.ts`, `queryKeys.ts`, `persistCache.ts`, the Rendimenti page,
`pdfDataService.ts`. No rules change and no new Firestore index.

## 5. Acceptance cases

All rows are in closed months, prices are unchanged, midpoint weighting applies. «Next read» means without «Aggiorna».

| Case | Data | Expected |
| --- | --- | --- |
| REN12.1 | 1000 → 1300, income 200 | (1300 − 1000 − 200) / (1000 + 100) = **9.09%** |
| REN12.1b | Correct the row to 300 | 0 / 1150 = **0%** at the next read |
| Additional | Delete the 300 row | 300 / 1000 = **30%** |
| REN12.2 | Restore a v11 payload | Never displayed, not even for one frame |
| A1 move | Dec 1000, Jan 1100, Feb 1200, income 100 in Jan | Jan 0 / 1050 = 0%, Feb 100 / 1100 = 9.09%, **TWR 9.09%** |
| A1b | Move it to Feb | Jan 100 / 1000 = 10%, Feb 0 / 1150 = 0%, **TWR 10%** |
| A2 failed rebuild | REN12.1b with the rebuild returning 500 | Totals still say 200. Expected **0%**, not 9.09% |
| A3 failed rebuild, move | A1b with the rebuild returning 500 | **10%**, whole year read from rows |
| A4 race | The edit lands between the two fingerprint reads | Nothing written to the cache, next read 0% |
| A5 nightly failure | «righe modificate» fails after A2 | V unchanged, next read still 0% |
| A6 custom range | Same edit with a custom range open | The range moves from 9.09% to 0% |
| A7 slow clock | Edit stamped two hours early, still after V | Key changes, 0% |
| A8 unchanged | Open twice with no edit | Second opening reads no expense history |

Run A1–A4 against the emulator, in Europe/Rome and UTC. The emulator does not enforce indexes:
confirm the `updatedAt` index is published in production before release.

## 6. Declared limits

- A device whose clock is behind V stamps an edit that C cannot see. The change appears after at most
  6 hours. If the rebuild also failed and the amount alone changed, the nightly check's sum finds it.
- An edit made on another device appears at the next page opening, not live on a page already open.
- A manual Admin edit that does not touch `updatedAt` has the same limit as the slow clock.

## 7. Questions for the critique

1. Some writers skip `updatedAt`: the reminder answers and series switch (`recurringReminderService.ts`), the unlink of a
   payslip (`payslipService.ts`, `payslipIncome.ts`) and the removal of a debt split stamp (`debtRepaymentService.ts`).
   None changes type, amount, date, category or a field the return formulas read. Is there one that does?
2. Can two failed rebuilds compensate so that both tests of § 3 pass with a wrong month?
3. Does the hash of C omit a field that a return reader uses?

## 8. Gates

Failing regressions first, with the arithmetic in comments. Then `tsc`, ESLint, Vitest in both timezones, the emulator
suite, `performance.degraded.spec.ts`, `perf:build` and `perf:budget`. Codex reviews the diff. On the Mac: edit a
closed-month expense, reopen Rendimenti, restore it.
REN12a merges before REN3a, because both change `pdfDataService.ts`.
