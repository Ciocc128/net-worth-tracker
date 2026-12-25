# REN12a — Returns follow every expense change

```
Categoria: Critico e diffuso (D-REN43)
Motivo: buildCacheKey is evaluated before the expenses are read and does not contain them.
        The same stale input reaches Firestore, React Query, IndexedDB, the custom range and the PDF.
Specifica: Claude | Critica: Codex | Codice: Claude | Review: Codex
Verifica: REN12.1–2 and the variants below by hand, Vitest, emulator suite, one Playwright pass.
```

2026-12-24 · Base `2e2338d` · [Phase 0](tasks.md#ren12a--cache-dependency-on-expenses) · After REN11 (merged, #364).
[D-REN8](README.md) and [D-REN43–47](README.md#34-ren12a-ren9-and-ren3a-decisions) apply.
Codex's critique of 2026-12-25 is integrated (§ 7). Codex then confirmed R2 as solved and R1 as
still open. The single snapshot of § 2 answers it. Giorgio approved the specification and all cases on 2026-12-25:
Codex checks R1 in the code review. Code authorized and written on 2026-12-25; its review and the Mac round are due.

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

`readExpenseFingerprint(ownerId)` runs on the server before the cache decision and reads, in one snapshot:

1. **V** = `expense-totals-meta/{uid}.lastVerifiedAt`, the start of the last nightly check;
2. **C** = the rows with `updatedAt > V − 24 h`, on the existing index `expenses(userId, updatedAt ASC)`;
3. **N** = `count()` of the owner's rows.

A pure function (`lib/utils/expenseFingerprint.ts`) returns `V | N | hash(C)`. The hash covers, for each
row sorted by id: id, `updatedAt`, date, type, category, amount in cents and every field the return
readers use (`linkedCashAssetId`, `feeOfTradeId`, transfer and debt links). `resolvePerformanceSetup`
receives the result and `buildCacheKey` includes it. The 24-hour margin catches an edit stamped by a
device whose clock is slow: without it, an edit made just after the nightly check could fall before V.

**Why equal fingerprints mean equal rows.** With the same V, a created or edited row enters C with its
content. A deletion lowers N, and compensating it needs a creation, which enters C. When V moves, the key
changes and the figures are computed again once. C holds one or two days of edits, so the cost is
one document, one count and a few rows, against the hundreds of rows of a full read.

- **C above 200 rows** (a large import) or **V missing**, unreadable or in the future: the fingerprint is
  `unverified`. Compute from rows, show the result, do not read or write `performance-cache`.
- **Fingerprint read failed**: same treatment. Offline, the persisted payload stays visible with its age, as today.
- The 6-hour limit stays as a safety net.

### One snapshot for key and data

Reading the key, then the rows, then checking again always leaves a gap: writes that compensate each other inside it
go unseen (critique R1, both rounds). So the fingerprint and the rows come from **the same instant**.

A route `POST /api/performance/expenses` runs one Firestore **read-only transaction** with the Admin SDK. Every query
and count in it sees the database at a single time. The body is `{ ownerId, mode, from?, dividendCategoryId? }`:

| Mode | Reads in the transaction | Returns |
| --- | --- | --- |
| `fingerprint` | V, C, N | fingerprint |
| `flows` | V, C, N, year totals, their counts, live rows, dividend category rows | fingerprint **and** rows |

1. The page asks for the fingerprint and compares the cache key.
2. On a miss it asks for `flows` and calculates on those rows.
3. It stores the result under the key built from the fingerprint **returned with the rows**, never the one of step 1.

If the data changed between 1 and 2, the new key names the new rows. The page moves to that key. A temporary row
either is in both the fingerprint and the rows, or in neither. No second reading or final count is needed.

- `transaction.get()` accepts queries and aggregate queries in the installed `@google-cloud/firestore` 9.3.1.
- The transaction never retries and takes no locks. No write is allowed in it.
- Authorization as in the other owner routes: `requireFirebaseAuth`, then `assertCanAccessAccount`. Body validated by schema.
- The custom range and the PDF use `flows` too. The recap email reads its own rows and has no cache.
- If the route fails, the page reads all rows through the client, shows the result and stores nothing.

The fingerprint is a React Query entry under `queryKeys.expenses.all(ownerId)`, with `staleTime: 0`. Every
expense writer already invalidates that prefix, so a mounted page updates too, and each page opening
reads it again. While it is being read, keep the current placeholder and `isRecomputing` behaviour.

## 3. Totals that cannot be trusted

In `flows`, an Admin source bound to the transaction passes `verify: { C }` to `loadExpenseFlows`. A year is read
**whole from its rows** when either condition holds:

- C contains a row dated in one of that year's months other than the running one;
- for the months the plan takes from the totals, `count()` of the rows differs from Σ `rowCount`
  (the running month is always read from its rows and stays out of both sides).

Totals, counts and C belong to the same snapshot, so a row created or deleted meanwhile cannot make them agree by chance.

The first test finds creations, edits and the destination of a move. The second finds deletions and the month a
row left. The whole year is read because a moved row does not say where it came from.

**No clock comparison.** `updatedAt` comes from the device and `builtAt` from the server, so their order proves
nothing (critique R2). A recently changed closed month is therefore read from its rows even when its rebuild
succeeded. The cost is that year's rows, once per change, until the change leaves C. The result is then cached.
This also covers a slow rebuild that overwrites a newer one. If verification fails, read all rows.

**Nightly check.** `verifyExpenseTotals` advances `lastVerifiedAt` even when its step «righe modificate»
failed. C would then lose exactly the rows whose months were never rebuilt. Advance V only when that step
completed, and give its query the same 24-hour margin (D-REN46). A failure in the later steps does not hold V back: the count test covers it.

Storico and FIRE do not pass `verify` and keep reading the totals as today. That is a declared limit.

## 4. Remaining readers and old payloads

- **Custom range**: keep the chosen months, not the computed metrics, as state. Recompute when the
  fingerprint or the setup key changes, with `isRecomputing` while it runs. A late answer for a previous key is discarded.
- **PDF**: drop the module-level reuse across exports. One export reads the expenses once and passes them to its sections.
- **Old payloads (REN12.2)**: `CACHE_MATH_VERSION` → `v12-fork`, `PERSIST_CACHE_VERSION` → `3`. The complete
  payload is rejected before the first render. No single field is migrated.
- «Aggiorna» also refetches the fingerprint and still bypasses the cache.
- A delegate on a shared account always passes `ownerId`, and the route checks the access.

Files: `app/api/performance/expenses/route.ts` (new), `server/validation.ts`, `performanceService.ts`, `expenseTotals.ts`, `expenseTotalsClient.ts`, `server/expenseTotals.ts`,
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
| A4 race | REN12.1b lands between the fingerprint and the rows | Stored under the new fingerprint: **0%**, never 9.09% under either key |
| A4b transient row | 1000 → 1300, no income. A 300 row exists only while `flows` runs | Its 0% is stored under a key that contains the row. After the deletion the key differs: **30%** |
| A4c transient, totals | A4b in a closed month whose totals were rebuilt with the row | Same, and a failed rebuild after the deletion is caught by the count: **30%** |
| A4d compensation (Codex) | 1000 → 1300, two rows netting to zero. Create A 300 with its rebuild, read, delete A, create B 100, delete B | The key without A and B always gives **30%**, never 0% |
| A5 nightly failure | «righe modificate» fails after A2 | V unchanged, next read still 0% |
| A6 custom range | Same edit with a custom range open | The range moves from 9.09% to 0% |
| A7 slow clock | V 00:00, totals rebuilt at 12:00 with 200. At 13:00 correct to 300, stamped 11:00, rebuild fails | C holds the row, year read from rows: **0%**, not 9.09% |
| A7b slow clock near V | V 19:10, edit to 300 at 20:00 stamped 18:00, rebuild fails | Inside the margin: **0%** |
| A7c compensation | Dec 1000, Jan 1100, Feb 1200. Delete a 100 income in Jan, create one in Feb stamped two hours early, both rebuilds fail | Count and sum of the year agree, C holds the new row: **10%**, not 9.09% |
| A8 unchanged | Open twice with no edit | Second opening reads no expense history |

Run A1–A4d and A7–A7c against the emulator, in Europe/Rome and UTC. The emulator does not enforce indexes:
confirm the `updatedAt` index is published in production before release.

## 6. Declared limits

- A device whose clock is more than 24 hours slow can stamp an edit that C cannot see. The change then appears
  within 6 hours if the rebuild succeeded, otherwise when the nightly sum finds the difference.
- An edit made on another device appears at the next page opening, not live on a page already open.
- A manual Admin edit that does not touch `updatedAt` has the same limit.

## 7. Critique and disposition

Codex, round 1 on `b7077b2`, 2026-12-25. Verdict: approvable with corrections.

| Finding | Class | Disposition |
| --- | --- | --- |
| R1 A transient row can be stored under a valid key | Blocking | Accepted. Single snapshot (§ 2), A4b–A4d |
| R2 A slow clock defeats the comparison with `builtAt` | Blocking | Accepted. Comparison removed, 24-hour margin (§§ 2–3), A7 corrected, A7b added |
| R3 Two failed rebuilds can compensate | Realistic corner case | Accepted. Solved by the same rule, A7c |

Codex checked the first correction on `04129a6`: R2 solved, expected values correct, R1 **not** solved. Two
fingerprints and a final count could still be deceived by a compensating creation (A4d). The single snapshot is
one of the two remedies Codex proposed and replaces that validation. Codex has not reviewed this text: it does so with the diff.

A revision counter and server timestamps were the other alternatives. Both need every expense writer to change
and a missed one fails silently, so the check stays on the reading side.
Codex found no ordinary writer that changes a field read by the returns without setting `updatedAt`. The reminder
answers, the payslip unlink and the removal of a debt split stamp skip it, but touch no such field.

## 8. Gates

Failing regressions first, with the arithmetic in comments. Then `tsc`, ESLint, Vitest in both timezones, the emulator
suite, `performance.degraded.spec.ts`, `perf:build` and `perf:budget`. Codex reviews the diff. On the Mac: edit a
closed-month expense, reopen Rendimenti, restore it.
REN12a merges before REN3a, because both change `pdfDataService.ts`.
