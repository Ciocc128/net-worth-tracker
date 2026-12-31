/**
 * How the browser reads the movements of Rendimenti and of its PDF: from the server, the closed months' totals checked
 * against the rows, with the fingerprint and the running month of the same instant (doc/rendimenti-review/ren12a.md § 2,
 * ren15b.md § 4.2).
 *
 * Apart from `expenseTotalsClient.ts`, which the shell and most pages load: what only Rendimenti needs stays out of theirs.
 */

import { collection, getDocsFromServer, orderBy, query, Timestamp, where } from 'firebase/firestore';
import { db } from '@/lib/firebase/config';
import { expenseFromData } from '@/lib/services/expenseTotalsClient';
import { authenticatedFetch } from '@/lib/utils/authFetch';
import { PERFORMANCE_WIRE_VERSION, fromPerformanceExpenseWire, type PerformanceExpensesAnswer } from '@/lib/utils/performanceExpenses';
import { unreachableCapture, type RunningMonthCapture } from '@/lib/utils/runningMonth';
import type { Expense } from '@/types/expenses';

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
  transfers?: Expense[];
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
  options: { from?: Date | null; dividendCategoryId?: string; transferIds?: string[] } = {},
): Promise<PerformanceFlows> {
  const from = options.from ?? undefined;
  try {
    const answer = await askPerformanceExpenses({ ownerId, mode: 'flows', from, transferIds: options.transferIds, dividendCategoryId: options.dividendCategoryId || undefined });
    if (answer.version !== PERFORMANCE_WIRE_VERSION || !answer.rows) throw new Error('Performance expenses not read: no rows in the answer');
    return { fingerprint: answer.fingerprint, capture: answer.capture, rows: answer.rows.map(fromPerformanceExpenseWire), transfers: answer.transfers?.map(fromPerformanceExpenseWire) };
  } catch (error) {
    console.warn('[expenseTotals] performance expenses read from the rows', error);
    const mine = where('userId', '==', ownerId);
    const newestFirst = orderBy('date', 'desc');
    const rows = collection(db, 'expenses');
    const snap = await getDocsFromServer(
      from ? query(rows, mine, where('date', '>=', Timestamp.fromDate(from)), newestFirst) : query(rows, mine, newestFirst),
    );
    return { fingerprint: null, capture: unreachableCapture(new Date()), rows: snap.docs.map((doc) => {
      const data = doc.data();
      if (!data.date?.toDate?.()) throw new Error('Missing expense date');
      return expenseFromData(doc.id, data);
    }) };
  }
}
