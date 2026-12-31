import 'server-only';

/**
 * What Rendimenti reads of the expenses, and the fingerprint that names it
 * (doc/rendimenti-review/ren12a.md § 2–3, D-REN44, D-REN45).
 *
 * ONE SNAPSHOT. The fingerprint and the rows come from the same read-only transaction: every query
 * and count in it sees the database at one instant. Reading the key, then the rows, then checking
 * again would leave a gap that writes compensating each other cross unseen (a row created before the
 * rows are read and deleted before the check). Here a temporary row is either in both or in neither, so
 * the figures computed from `rows` can be stored under `fingerprint` and under nothing else.
 *
 * A read-only transaction takes no locks and is never retried; nothing is written in it.
 */

import { Timestamp, type Transaction } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { expenseFlowSourceAdmin, expenseFromDoc } from '@/lib/server/expenseTotals';
import { readRunningMonthIn, type ChangedExpenses } from '@/lib/server/runningMonthReader';
import { toDate } from '@/lib/utils/dateHelpers';
import { buildExpenseFingerprint, changedSince, isUsableVerification, MAX_CHANGED_EXPENSE_ROWS } from '@/lib/utils/expenseFingerprint';
import { italyMonthOf, monthIndex, loadExpenseFlows } from '@/lib/utils/expenseTotals';
import type { RunningMonthCapture } from '@/lib/utils/runningMonth';
import { EXPENSE_TOTALS_META_COLLECTION } from '@/types/expenseTotals';
import type { Expense } from '@/types/expenses';

interface ExpenseReading {
  /** Null: the rows cannot be vouched for («unverified»), nothing computed from them may be cached. */
  fingerprint: string | null;
  /** The documents changed since the last nightly check; null when they are too many or the check is unknown. */
  changed: ChangedExpenses | null;
}

async function readFingerprintIn(tx: Transaction, ownerId: string, now: Date): Promise<ExpenseReading> {
  const unverified: ExpenseReading = { fingerprint: null, changed: null };
  const meta = await tx.get(adminDb.collection(EXPENSE_TOTALS_META_COLLECTION).doc(ownerId));
  const stored = meta.exists ? meta.data()?.lastVerifiedAt : null;
  const lastVerifiedAt = stored ? toDate(stored) : null;
  if (!isUsableVerification(lastVerifiedAt, now)) return unverified;

  const rows = adminDb.collection('expenses').where('userId', '==', ownerId);
  const since = changedSince(lastVerifiedAt);
  const [changed, count] = await Promise.all([
    // One past the limit is enough to know there are too many.
    tx.get(rows.where('updatedAt', '>', Timestamp.fromDate(since)).limit(MAX_CHANGED_EXPENSE_ROWS + 1)),
    tx.get(rows.count()),
  ]);
  if (changed.size > MAX_CHANGED_EXPENSE_ROWS) return unverified;
  const changedRows = changed.docs.map((doc) => expenseFromDoc(doc.id, doc.data()));
  return {
    fingerprint: buildExpenseFingerprint({ lastVerifiedAt, rowCount: count.data().count, changedRows, now }),
    changed: { since, docs: changed.docs },
  };
}

/** What the page asks at every opening: the name of the expenses, and the running month as it can be measured. */
export interface PerformanceReading {
  fingerprint: string | null;
  capture: RunningMonthCapture;
}

/** The check, one count, the rows of the last day or two, and the running month's pair with what changed since (ren15b.md § 4). */
export async function readPerformanceReading(ownerId: string, now: Date = new Date()): Promise<PerformanceReading> {
  return adminDb.runTransaction(
    async (tx) => {
      const { fingerprint, changed } = await readFingerprintIn(tx, ownerId, now);
      return { fingerprint, capture: await readRunningMonthIn(tx, ownerId, now, changed) };
    },
    { readOnly: true },
  );
}

export interface PerformanceExpenses extends PerformanceReading {
  transfers?: Expense[];
  /** The LIVE rows, the running month's included: who measures takes that month from `capture`. */
  rows: Expense[];
}

/**
 * The movements from `from` on, as Rendimenti takes them — aggregated rows for the closed months whose
 * totals agree with the rows, real rows for the others and for the dividend category — with the
 * fingerprint and the running month of the same instant.
 *
 * `dated` gives the closed months by day and account (doc/rendimenti-review/ren15a.md § 3). REN1 requests it on flow reads.
 */
export async function readPerformanceExpenses(
  ownerId: string,
  options: { from?: Date | null; dividendCategoryId?: string; now?: Date; dated?: true; transferIds?: string[] } = {},
): Promise<PerformanceExpenses> {
  const now = options.now ?? new Date();
  return adminDb.runTransaction(
    async (tx) => {
      const { fingerprint, changed } = await readFingerprintIn(tx, ownerId, now);
      const [rows, capture] = await Promise.all([
        loadExpenseFlows(ownerId, expenseFlowSourceAdmin(ownerId, tx), {
          now,
          from: options.from ?? null,
          realRowsCategoryId: options.dividendCategoryId,
          verify: { changedRows: changed && changed.docs.map((doc) => expenseFromDoc(doc.id, doc.data())) },
          dated: options.dated,
        }),
        readRunningMonthIn(tx, ownerId, now, changed),
      ]);
      // These originals establish the source of a pension contribution only. Its debit
      // already belongs to the daily cells. Never expose a row from another account.
      const present = new Set(rows.map(row => row.id));
      const ids = [...new Set(options.transferIds)].filter(id => !present.has(id));
      if (!ids.length) return { fingerprint, capture, rows };
      const docs = await Promise.all(ids.map(id => tx.get(adminDb.collection('expenses').doc(id))));
      const transfers = docs.flatMap(doc => {
        const data = doc.data();
        return data?.userId === ownerId && data.type === 'transfer' && data.date &&
          monthIndex(italyMonthOf(toDate(data.date))) < monthIndex(italyMonthOf(now))
          ? [expenseFromDoc(doc.id, data)] : [];
      });
      return { fingerprint, capture, rows, transfers };
    },
    { readOnly: true },
  );
}
