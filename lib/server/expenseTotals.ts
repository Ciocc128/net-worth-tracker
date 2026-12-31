/**
 * Who WRITES the monthly totals (doc/totali-mensili/README.md § 5): the server alone, rebuilding a
 * month from its rows (D-TM5). Three entries:
 *
 *   - `rebuildExpenseTotals(userId, months)` after a write on a month that is not the running one
 *     (the rebuild route, the server writers, § 5.2);
 *   - `verifyExpenseTotals(userId)`, the nightly check in the cron (§ 5.3): the running month, the
 *     rows changed since the last run, the month that has just closed, a `count` + `sum` per year,
 *     the years with no document;
 *   - `rebuildAllExpenseTotals(userId)`, the whole history from one read of every row (§ 5.4): the
 *     migration script, a new `schemaVersion`, «Aggiorna i record» of the Hall of Fame.
 *
 * Every rebuild of a closed month also writes its cells by day and account, in the same batch
 * (doc/rendimenti-review/ren15a.md, `expenseYearWrite.ts`).
 *
 * A failure here never undoes the write that asked for it: the nightly check repairs (CU5).
 * `expenseFlowSourceAdmin` is the Admin twin of the client reader, for the Hall of Fame in the cron.
 */

import { AggregateField, Timestamp, type Transaction } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import type { Expense } from '@/types/expenses';
import {
  EXPENSE_DAYS_COLLECTION,
  EXPENSE_TOTALS_COLLECTION,
  EXPENSE_TOTALS_META_COLLECTION,
  EXPENSE_TOTALS_SCHEMA_VERSION,
  expenseTotalsDocId,
  type ExpenseDaysYear,
  type ExpenseTotalsYear,
  type ItalyMonth,
} from '@/types/expenseTotals';
import {
  italyMonthEnd,
  italyMonthLabel,
  italyMonthOf,
  italyMonthStart,
  monthFromIndex,
  monthIndex,
  monthKeyOf,
  monthsToRebuild,
  totalsDiffer,
  yearTotalsSummary,
  expenseTotalsYearFromData,
  type ExpenseFlowSource,
} from '@/lib/utils/expenseTotals';
import { builtBeforeItsEnd, datedMonthRows } from '@/lib/utils/expenseDays';
import { changedSince } from '@/lib/utils/expenseFingerprint';
import { toDate } from '@/lib/utils/dateHelpers';
import { rebuildAllExpenseTotalsIn, type RebuildAllResult } from '@/lib/server/expenseTotalsRebuildAll';
import {
  againOnConflict,
  buildExpenseYearWrite,
  commitExpenseYear,
  expenseFromDoc,
  hasUsableTotals,
  missingExpenseYear,
  readExpenseYear,
  readExpenseYears,
  type ExpenseYearState,
} from '@/lib/server/expenseYearWrite';

const EXPENSES = 'expenses';

// ─── Reading ────────────────────────────────────────────────────────────────

export { expenseFromDoc };

/** A transfer outside the list identifies the source of a fund credit. Never add it to the window's cash movements. */
export async function readNamedTransfers(ownerId: string, ids: string[], rows: Expense[], now: Date, tx?: Transaction): Promise<Expense[]> {
  const present = new Set(rows.map(row => row.id));
  const missing = [...new Set(ids)].filter(id => id && !id.includes('/') && !present.has(id));
  const docs = await Promise.all(missing.map(id => {
    const ref = adminDb.collection(EXPENSES).doc(id);
    return tx ? tx.get(ref) : ref.get();
  }));
  return docs.flatMap(doc => {
    const data = doc.data();
    return data?.userId === ownerId && data.type === 'transfer' && data.date &&
      monthIndex(italyMonthOf(toDate(data.date))) < monthIndex(italyMonthOf(now))
      ? [expenseFromDoc(doc.id, data)] : [];
  });
}

/** A stored year document as the pure layer reads it: the shared parser, re-exported for the tests. */
export { expenseTotalsYearFromData };

/** A query on its own, or — with a transaction — at that transaction's instant. */
const getQuery = (query: FirebaseFirestore.Query, tx?: Transaction) => (tx ? tx.get(query) : query.get());

const rowsBetween = (userId: string, from: Date, to: Date) =>
  adminDb
    .collection(EXPENSES)
    .where('userId', '==', userId)
    .where('date', '>=', Timestamp.fromDate(from))
    .where('date', '<=', Timestamp.fromDate(to));

async function readRows(userId: string, from: Date, to: Date, tx?: Transaction): Promise<Expense[]> {
  const snap = await getQuery(rowsBetween(userId, from, to), tx);
  return snap.docs.map((doc) => expenseFromDoc(doc.id, doc.data()));
}

async function readBounds(userId: string, tx?: Transaction): Promise<{ oldest: Date; newest: Date } | null> {
  const edge = (direction: 'asc' | 'desc') =>
    getQuery(adminDb.collection(EXPENSES).where('userId', '==', userId).orderBy('date', direction).limit(1), tx);
  const [oldest, newest] = await Promise.all([edge('asc'), edge('desc')]);
  const first = oldest.docs[0]?.data().date;
  const last = newest.docs[0]?.data().date;
  if (!first || !last) return null;
  return { oldest: toDate(first), newest: toDate(last) };
}

/**
 * The Admin reader of `loadExpenseFlows` (lib/utils/expenseTotals.ts).
 *
 * @param tx - Every read inside this transaction, so all of them see one instant (Rendimenti)
 */
export function expenseFlowSourceAdmin(userId: string, tx?: Transaction): ExpenseFlowSource {
  return {
    readBounds: () => readBounds(userId, tx),
    readYears: async (years) => {
      if (years.length === 0) return [];
      const refs = years.map((year) => adminDb.collection(EXPENSE_TOTALS_COLLECTION).doc(expenseTotalsDocId(userId, year)));
      const snaps = await (tx ? tx.getAll(...refs) : adminDb.getAll(...refs));
      return snaps.filter((snap) => snap.exists).map((snap) => expenseTotalsYearFromData(snap.data()!));
    },
    readRows: (from, to) => readRows(userId, from, to, tx),
    readCategoryRows: async (categoryId) => {
      const snap = await getQuery(adminDb.collection(EXPENSES).where('userId', '==', userId).where('categoryId', '==', categoryId), tx);
      return snap.docs.map((doc) => expenseFromDoc(doc.id, doc.data()));
    },
    countRows: async (from, to) => {
      const count = rowsBetween(userId, from, to).count();
      return (await (tx ? tx.get(count) : count.get())).data().count;
    },
    readDatedRows: async (years, months, excludeCategoryId) => {
      const wanted = [...new Set(months.map((m) => m.year))];
      const refs = wanted.map((year) => adminDb.collection(EXPENSE_DAYS_COLLECTION).doc(expenseTotalsDocId(userId, year)));
      const snaps = await (tx ? tx.getAll(...refs) : adminDb.getAll(...refs));
      const days = snaps.filter((snap) => snap.exists).map((snap) => snap.data() as ExpenseDaysYear);
      return datedMonthRows(userId, years, days, months, excludeCategoryId);
    },
  };
}

// ─── Rebuilding ─────────────────────────────────────────────────────────────

/** Contiguous runs of month indexes: one query each. */
function runsOf(indexes: number[]): Array<[number, number]> {
  const sorted = [...new Set(indexes)].sort((a, b) => a - b);
  const runs: Array<[number, number]> = [];
  for (const index of sorted) {
    const last = runs[runs.length - 1];
    if (last && last[1] === index - 1) last[1] = index;
    else runs.push([index, index]);
  }
  return runs;
}

export interface RebuildResult {
  /** `YYYY-MM` of every month written. */
  months: string[];
  /** Years written whole (no document, or an old `schemaVersion`). */
  wholeYears: number[];
}

/**
 * The years a caller already holds: the nightly check reads them once and lets every rebuild skip its
 * own read and leave the result here, so the Hall of Fame after it reads none (CA8).
 */
export type KnownYears = Map<number, ExpenseYearState>;

export interface RebuildYearOptions {
  known?: KnownYears;
  /** Starts again this many times when someone else wrote the year meanwhile. */
  retries?: number;
  /** Told the rows of every attempt, also of one that fails, and whether they were the whole year's. */
  onRowsRead?: (rows: number, whole: boolean) => void;
  /** Runs right before the commit: a throw leaves the year as it was. */
  beforeCommit?: () => void;
}

/**
 * Rebuilds months of ONE year (1–12, or 'all') from one read of their rows and writes both documents. A year with no
 * document, or one with an old `schemaVersion`, is built WHOLE, so a document always holds its twelve months.
 *
 * @throws ExpenseYearConflict when every attempt found the year changed by someone else
 */
export async function rebuildExpenseYear(
  userId: string,
  year: number,
  months: number[] | 'all',
  now: Date,
  { known, retries, onRowsRead, beforeCommit }: RebuildYearOptions = {},
): Promise<{ months: number[]; whole: boolean }> {
  return againOnConflict(async (attempt) => {
    // The documents before the rows: a write in between is then a conflict, never an older reading that wins.
    let state = attempt === 0 ? known?.get(year) : undefined;
    if (!state) {
      state = await readExpenseYear(adminDb, userId, year);
      known?.set(year, state);
    }
    const whole = months === 'all' || !hasUsableTotals(state);
    const rebuilt = whole ? Array.from({ length: 12 }, (_, i) => i + 1) : [...new Set(months)].sort((a, b) => a - b);
    const rows: Expense[] = [];
    for (const [first, last] of runsOf(rebuilt.map((month) => monthIndex({ year, month })))) {
      rows.push(...(await readRows(userId, italyMonthStart(monthFromIndex(first)), italyMonthEnd(monthFromIndex(last)))));
    }
    onRowsRead?.(rows.length, whole);
    const write = buildExpenseYearWrite(userId, state, whole ? 'all' : rebuilt, rows, now);
    beforeCommit?.();
    // On its own line: `known?.set(…)` would skip the commit too when there is no `known`.
    const written = await commitExpenseYear(adminDb, userId, state, write);
    known?.set(year, written);
    return { months: rebuilt, whole };
  }, retries);
}

/**
 * Rebuilds `months` from their rows (§ 5.1), one write per year. Em reads per month (the year's rows for a
 * whole year), plus the two documents of each year the caller does not hold.
 */
export async function rebuildExpenseTotals(
  userId: string,
  months: ItalyMonth[],
  now: Date = new Date(),
  known?: KnownYears,
  onRowsRead?: RebuildYearOptions['onRowsRead'],
): Promise<RebuildResult> {
  const result: RebuildResult = { months: [], wholeYears: [] };
  const byYear = new Map<number, number[]>();
  for (const m of months) byYear.set(m.year, [...(byYear.get(m.year) ?? []), m.month]);
  for (const [year, ofYear] of [...byYear.entries()].sort(([a], [b]) => a - b)) {
    const written = await rebuildExpenseYear(userId, year, ofYear, now, { known, onRowsRead });
    if (written.whole) result.wholeYears.push(year);
    result.months.push(...written.months.map((month) => italyMonthLabel({ year, month })));
  }
  return result;
}

/** Rebuilds the months of `dates` that are not the running one: the server writers' call (§ 5.2). Never throws. */
export async function rebuildExpenseTotalsForDates(
  userId: string,
  dates: Array<Date | null | undefined>,
  reason: string,
  now: Date = new Date(),
): Promise<void> {
  const months = monthsToRebuild(dates, now);
  if (months.length === 0) return;
  try {
    await rebuildExpenseTotals(userId, months, now);
  } catch (error) {
    // Not critical: the write stands, the nightly check repairs (CU5).
    console.error('[expense-totals] rebuild failed', { userId, reason, months: months.map(italyMonthLabel), error });
  }
}

export type { RebuildAllResult } from '@/lib/server/expenseTotalsRebuildAll';

/**
 * The whole history from one read of every row (§ 5.4), on the app's Admin SDK. The body lives in
 * `expenseTotalsRebuildAll.ts`, which takes the Firestore it writes to, so the seeds and the
 * migration script run the same code on their own instance.
 */
export async function rebuildAllExpenseTotals(userId: string, now: Date = new Date()): Promise<RebuildAllResult> {
  return rebuildAllExpenseTotalsIn(adminDb, userId, now);
}

// ─── The nightly check ──────────────────────────────────────────────────────

/** `count()` + `sum('amount')` of the rows in `[from, to]`: 1 read per 1.000 index entries. */
export async function aggregateRows(userId: string, from: Date, to: Date): Promise<{ rowCount: number; amountSum: number }> {
  const snap = await rowsBetween(userId, from, to)
    .aggregate({ rows: AggregateField.count(), amount: AggregateField.sum('amount') })
    .get();
  const data = snap.data();
  return { rowCount: Number(data.rows ?? 0), amountSum: Number(data.amount ?? 0) };
}

export interface VerifyReport {
  /** The months rebuilt, `YYYY-MM`, by the step that found them. */
  current: string[];
  changed: string[];
  closed: string[];
  mismatched: string[];
  missingYears: number[];
}

export interface VerifyResult {
  report: VerifyReport;
  /** The year documents as the check left them, and the rows' bounds: the Hall of Fame reads these, not Firestore. */
  years: ExpenseTotalsYear[];
  bounds: { oldest: Date; newest: Date } | null;
  /** The same years with their daily cells, for the repair that closes the cron (`expenseDaysRepair.ts`). */
  known: KnownYears;
  /** The rows read to build whole years: historical work, taken from the repair's nightly budget. */
  historicalRows: number;
  /** The check's clock: the Hall of Fame reads with it, so «the running month» is the one just rebuilt. */
  now: Date;
}

/**
 * The nightly check (§ 5.3), for one account, AFTER the snapshot and BEFORE the Hall of Fame:
 *
 *   0. the year documents (2Y, monthly and daily) and the rows' bounds (2), read once;
 *   1. the running month, rebuilt from its rows (Em);
 *   2. the rows changed since the last run (`updatedAt >`, with the fingerprint's margin for a slow
 *      device): their months, rebuilt — a row edited in the running month costs nothing more, one
 *      in a closed month costs that month's rows;
 *      then the month that has just closed, once, when nothing rebuilt it after its end (D-REN70):
 *      otherwise it would be read from its rows forever;
 *   3. per year document, `count` + `sum` over the year against Σ of its months; a year that
 *      differs is measured month by month (12 aggregations) and the months that differ are rebuilt
 *      — it finds the rows added or deleted by a writer that did not ask (CU5);
 *   4. the years with rows and no document (or an old `schemaVersion`), built whole (§ 7.1);
 *   5. `lastVerifiedAt` = the start of the run, ONLY when step 2 completed (D-REN46): Rendimenti
 *      looks for changed rows after that instant, so moving it past rows whose months were never
 *      rebuilt would lose them. Steps 3 and 4 do not hold it back: the count test of the reader
 *      covers what they would have found.
 *
 * Each step's failure is logged and the next still runs; the cron goes on to the Hall of Fame,
 * which reads every month it cannot trust from its rows.
 */
export async function verifyExpenseTotals(userId: string, now: Date = new Date()): Promise<VerifyResult> {
  const report: VerifyReport = { current: [], changed: [], closed: [], mismatched: [], missingYears: [] };
  /** Whether the step completed. */
  const step = async (name: string, body: () => Promise<void>): Promise<boolean> => {
    try {
      await body();
      return true;
    } catch (error) {
      console.error(`[expense-totals] nightly check, step «${name}» failed`, { userId, error });
      return false;
    }
  };
  const currentMonth = italyMonthOf(now);
  const known: KnownYears = new Map();
  let historicalRows = 0;
  /** Any step may find a year without a usable document and build it whole, the running year included. */
  const countWholeYears = (rows: number, whole: boolean) => {
    if (whole) historicalRows += rows;
  };
  /** A year the reading did not find has no document: its rebuild does not look for one. */
  const expectYear = (year: number) => {
    if (!known.has(year)) known.set(year, missingExpenseYear(year));
  };
  let bounds: { oldest: Date; newest: Date } | null = null;

  await step('lettura', async () => {
    const [states, edges] = await Promise.all([readExpenseYears(adminDb, userId), readBounds(userId)]);
    for (const [year, state] of states) known.set(year, state);
    bounds = edges;
  });

  await step('mese in corso', async () => {
    expectYear(currentMonth.year);
    report.current = (await rebuildExpenseTotals(userId, [currentMonth], now, known, countWholeYears)).months;
  });

  const metaRef = adminDb.collection(EXPENSE_TOTALS_META_COLLECTION).doc(userId);
  const changedRebuilt = await step('righe modificate', async () => {
    const meta = await metaRef.get();
    const lastVerifiedAt = meta.exists ? meta.data()?.lastVerifiedAt : null;
    if (!lastVerifiedAt) return;
    const changed = await adminDb
      .collection(EXPENSES)
      .where('userId', '==', userId)
      .where('updatedAt', '>', Timestamp.fromDate(changedSince(toDate(lastVerifiedAt))))
      .get();
    const months = monthsToRebuild(changed.docs.map((doc) => toDate(doc.data().date)), now);
    for (const m of months) expectYear(m.year);
    if (months.length > 0) report.changed = (await rebuildExpenseTotals(userId, months, now, known, countWholeYears)).months;
  });

  await step('mese appena chiuso', async () => {
    const m = monthFromIndex(monthIndex(currentMonth) - 1);
    const state = known.get(m.year);
    const entry = state && hasUsableTotals(state) ? state.totals!.months[monthKeyOf(m.month)] : undefined;
    // Rebuilt a moment ago by the step above, or missing with its year: step 4.
    if (!entry || !builtBeforeItsEnd(m, entry)) return;
    report.closed = (await rebuildExpenseTotals(userId, [m], now, known)).months;
  });

  await step('conteggio e somma', async () => {
    const toRebuild: ItalyMonth[] = [];
    for (const { totals: doc } of [...known.values()]) {
      if (!doc || doc.schemaVersion !== EXPENSE_TOTALS_SCHEMA_VERSION) continue; // step 4
      const year = await aggregateRows(userId, italyMonthStart({ year: doc.year, month: 1 }), italyMonthEnd({ year: doc.year, month: 12 }));
      if (!totalsDiffer(year, yearTotalsSummary(doc))) continue;
      for (let month = 1; month <= 12; month++) {
        const m = { year: doc.year, month };
        const entry = doc.months[monthKeyOf(month)];
        const measured = await aggregateRows(userId, italyMonthStart(m), italyMonthEnd(m));
        if (!entry || totalsDiffer(measured, entry)) toRebuild.push(m);
      }
    }
    if (toRebuild.length > 0) report.mismatched = (await rebuildExpenseTotals(userId, toRebuild, now, known)).months;
  });

  await step('anni mancanti', async () => {
    const edges = bounds as { oldest: Date; newest: Date } | null;
    if (!edges) return;
    const last = Math.max(italyMonthOf(edges.newest).year, currentMonth.year);
    for (let year = italyMonthOf(edges.oldest).year; year <= last; year++) {
      expectYear(year);
      if (hasUsableTotals(known.get(year)!)) continue;
      await rebuildExpenseYear(userId, year, 'all', now, { known, onRowsRead: countWholeYears });
      report.missingYears.push(year);
    }
  });

  if (changedRebuilt) {
    await step('ultima verifica', async () => {
      await metaRef.set({ userId, lastVerifiedAt: now });
    });
  }

  const years = [...known.values()].map((state) => state.totals).filter((doc): doc is ExpenseTotalsYear => doc !== null);
  return { report, years, bounds, known, historicalRows, now };
}
