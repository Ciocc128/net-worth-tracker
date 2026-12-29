/**
 * The browser's half of the monthly totals (doc/totali-mensili/README.md § 5.2, § 6).
 *
 * READING: `readExpenseFlows` is `loadExpenseFlows` on the client SDK — the year documents of the
 * owner (one query, Y reads), the bounds (two one-document reads), the rows of the months § 4.3
 * reads live. Storico and FIRE read through it (`useExpenseFlows`), so their closed months cost one
 * document a year, not their rows.
 *
 * Rendimenti and the PDF read through `readPerformanceFlows` instead: the server returns the same list,
 * its totals checked against the rows, with the fingerprint of the same instant
 * (doc/rendimenti-review/ren12a.md § 2).
 *
 * WRITING:
 *
 * Only the server writes `expense-totals` (D-TM5): a client writer that touched rows of a month
 * that is NOT the running one asks for that month's rebuild here, after its commit, beside the
 * Panoramica's invalidation. The running month asks nothing (it is read from its rows, and the cron
 * rebuilds it every evening — D-TM4). Awaited by the writer, so the mutation's `onSuccess`
 * invalidation of `expenses.all` (the totals key sits under it) reads the rebuilt document.
 *
 * Never throws: a failure is logged and the write stands; the nightly check repairs it (CU5).
 */

import { collection, getDocs, getDocsFromServer, orderBy, query, Timestamp, where, type DocumentData } from 'firebase/firestore';
import { db } from '@/lib/firebase/config';
import { getExpenseDateBounds, getExpensesByDateRange } from '@/lib/services/expenseService';
import { authenticatedFetch } from '@/lib/utils/authFetch';
import {
  expenseTotalsYearFromData,
  italyMonthLabel,
  loadExpenseFlows,
  monthsToRebuild,
  type ExpenseFlowSource,
} from '@/lib/utils/expenseTotals';
import { EXPENSE_TOTALS_COLLECTION, type ExpenseTotalsYear } from '@/types/expenseTotals';
import { unreachableCapture, type RunningMonthCapture } from '@/lib/utils/runningMonth';
import { fromPerformanceExpenseWire, type PerformanceExpensesAnswer } from '@/lib/utils/performanceExpenses';
import type { Expense } from '@/types/expenses';

function expenseFromData(id: string, data: DocumentData): Expense {
  return {
    id,
    ...data,
    date: data.date?.toDate() || new Date(),
    createdAt: data.createdAt?.toDate() || new Date(),
    updatedAt: data.updatedAt?.toDate() || new Date(),
  } as Expense;
}

/** `loadExpenseFlows`' reads on the client SDK, for one owner. */
export function expenseFlowSourceClient(ownerId: string): ExpenseFlowSource {
  return {
    readBounds: () => getExpenseDateBounds(ownerId),
    readYears: async (years) => {
      if (years.length === 0) return [];
      // One query for the owner's documents (the rules need the `userId` filter on a list): Y reads,
      // and a year with no document is simply absent — § 4.3 reads it from its rows.
      const snap = await getDocs(query(collection(db, EXPENSE_TOTALS_COLLECTION), where('userId', '==', ownerId)));
      const wanted = new Set(years);
      return snap.docs.map((doc) => expenseTotalsYearFromData(doc.data())).filter((doc) => wanted.has(doc.year));
    },
    readRows: (from, to) => getExpensesByDateRange(ownerId, from, to),
    readCategoryRows: async (categoryId) => {
      const snap = await getDocs(
        query(collection(db, 'expenses'), where('userId', '==', ownerId), where('categoryId', '==', categoryId)),
      );
      return snap.docs.map((doc) => expenseFromData(doc.id, doc.data()));
    },
  };
}

/**
 * Every movement of the owner as the readers of Fase A take it: aggregated rows for the months with
 * a trusted total, real rows for the others (§ 4.3), newest first.
 *
 * @param from - The reader's first instant (FIRE: the first snapshot), or null for all
 * @param realRowsCategoryId - A category read from its real rows in every month (§ 6.4)
 */
export async function readExpenseFlows(
  ownerId: string,
  options: { from?: Date | null; realRowsCategoryId?: string; now?: Date } = {},
): Promise<Expense[]> {
  return loadExpenseFlows(ownerId, expenseFlowSourceClient(ownerId), {
    now: options.now ?? new Date(),
    from: options.from ?? null,
    realRowsCategoryId: options.realRowsCategoryId,
  });
}

/** One year's totals document, or null when the cron has not built it (Y reads: the owner's documents are one query). */
export async function readExpenseTotalsYear(ownerId: string, year: number): Promise<ExpenseTotalsYear | null> {
  const [doc] = await expenseFlowSourceClient(ownerId).readYears([year]);
  return doc ?? null;
}

// ─── Rendimenti ─────────────────────────────────────────────────────────────

async function askPerformanceExpenses(body: Record<string, unknown>): Promise<PerformanceExpensesAnswer> {
  const response = await authenticatedFetch('/api/performance/expenses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Performance expenses not read: ${response.status}`);
  return response.json();
}

/** What names the figures of Rendimenti besides the inputs the page reads itself, all of one instant. */
export interface PerformanceReading {
  /** The expenses; null = the server cannot vouch for the rows («unverified»), nothing computed from them may be cached. */
  fingerprint: string | null;
  /** The running month as it can be measured (doc/rendimenti-review/ren15b.md § 4.2). */
  capture: RunningMonthCapture;
}

/** The fingerprint of the owner's expenses and the running month. Rejects when the route does not answer. */
export async function fetchPerformanceReading(ownerId: string): Promise<PerformanceReading> {
  const { fingerprint, capture } = await askPerformanceExpenses({ ownerId, mode: 'fingerprint' });
  return { fingerprint, capture };
}

export interface PerformanceFlows extends PerformanceReading {
  /** The live rows: `measuredExpenses` takes the running month out and puts the copy's in. */
  rows: Expense[];
}

/**
 * The movements from `from` on as Rendimenti and the PDF read them, with their fingerprint. When the route fails,
 * every row through the client SDK, no fingerprint and no running month: right figures that nobody may store.
 *
 * `getDocsFromServer`, not `getDocs`: offline the second answers from an empty local cache, and no
 * rows would read as «no contributions», a wrong return instead of a failed read.
 *
 * @param dividendCategoryId - Its rows arrive real in every month (doc/totali-mensili/README.md § 6.4)
 */
export async function readPerformanceFlows(
  ownerId: string,
  options: { from?: Date | null; dividendCategoryId?: string } = {},
): Promise<PerformanceFlows> {
  const from = options.from ?? undefined;
  try {
    const answer = await askPerformanceExpenses({ ownerId, mode: 'flows', from, dividendCategoryId: options.dividendCategoryId || undefined });
    if (!answer.rows) throw new Error('Performance expenses not read: no rows in the answer');
    return { fingerprint: answer.fingerprint, capture: answer.capture, rows: answer.rows.map(fromPerformanceExpenseWire) };
  } catch (error) {
    console.warn('[expenseTotals] performance expenses read from the rows', error);
    const mine = where('userId', '==', ownerId);
    const newestFirst = orderBy('date', 'desc');
    const rows = collection(db, 'expenses');
    const snap = await getDocsFromServer(
      from ? query(rows, mine, where('date', '>=', Timestamp.fromDate(from)), newestFirst) : query(rows, mine, newestFirst),
    );
    return { fingerprint: null, capture: unreachableCapture(new Date()), rows: snap.docs.map((doc) => expenseFromData(doc.id, doc.data())) };
  }
}

type DateLike = Date | { toDate(): Date } | null | undefined;

const asDate = (value: DateLike): Date | null => {
  if (!value) return null;
  if (value instanceof Date) return value;
  return typeof value.toDate === 'function' ? value.toDate() : null;
};

/**
 * @param ownerId - The account whose rows changed (the OWNER, also for a shared-account delegate)
 * @param dates - Every date a written row had BEFORE and AFTER the write, or `'all'` for a mass rewrite
 * @param reason - A short label for the server's log
 */
export async function markExpenseMonthsChanged(ownerId: string, dates: DateLike[] | 'all', reason: string): Promise<void> {
  try {
    let months: string[] | 'all';
    if (dates === 'all') months = 'all';
    else {
      months = monthsToRebuild(dates.map(asDate), new Date()).map(italyMonthLabel);
      if (months.length === 0) return;
      // The route takes at most 120 months: past that, one read of every row costs less anyway.
      if (months.length > 120) months = 'all';
    }
    const response = await authenticatedFetch('/api/expense-totals/rebuild', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ownerId, months, reason }),
    });
    if (!response.ok) console.warn('[expenseTotals] rebuild refused', { status: response.status, reason });
  } catch (error) {
    console.warn('[expenseTotals] rebuild request failed', { reason, error });
  }
}
