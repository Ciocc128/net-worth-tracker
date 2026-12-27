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
import { toDate } from '@/lib/utils/dateHelpers';
import { buildExpenseFingerprint, changedSince, isUsableVerification, MAX_CHANGED_EXPENSE_ROWS } from '@/lib/utils/expenseFingerprint';
import { loadExpenseFlows } from '@/lib/utils/expenseTotals';
import { EXPENSE_TOTALS_META_COLLECTION } from '@/types/expenseTotals';
import type { Expense } from '@/types/expenses';

interface ExpenseReading {
  /** Null: the rows cannot be vouched for («unverified»), nothing computed from them may be cached. */
  fingerprint: string | null;
  /** The rows changed since the last nightly check; null when they are too many or the check is unknown. */
  changedRows: Expense[] | null;
}

async function readFingerprintIn(tx: Transaction, ownerId: string, now: Date): Promise<ExpenseReading> {
  const unverified: ExpenseReading = { fingerprint: null, changedRows: null };
  const meta = await tx.get(adminDb.collection(EXPENSE_TOTALS_META_COLLECTION).doc(ownerId));
  const stored = meta.exists ? meta.data()?.lastVerifiedAt : null;
  const lastVerifiedAt = stored ? toDate(stored) : null;
  if (!isUsableVerification(lastVerifiedAt, now)) return unverified;

  const rows = adminDb.collection('expenses').where('userId', '==', ownerId);
  const [changed, count] = await Promise.all([
    // One past the limit is enough to know there are too many.
    tx.get(rows.where('updatedAt', '>', Timestamp.fromDate(changedSince(lastVerifiedAt))).limit(MAX_CHANGED_EXPENSE_ROWS + 1)),
    tx.get(rows.count()),
  ]);
  if (changed.size > MAX_CHANGED_EXPENSE_ROWS) return unverified;
  const changedRows = changed.docs.map((doc) => expenseFromDoc(doc.id, doc.data()));
  return { fingerprint: buildExpenseFingerprint({ lastVerifiedAt, rowCount: count.data().count, changedRows, now }), changedRows };
}

/** The fingerprint alone: one document, one count and the rows of the last day or two. */
export async function readExpenseFingerprint(ownerId: string, now: Date = new Date()): Promise<string | null> {
  return adminDb.runTransaction(async (tx) => (await readFingerprintIn(tx, ownerId, now)).fingerprint, { readOnly: true });
}

export interface PerformanceExpenses {
  fingerprint: string | null;
  rows: Expense[];
}

/**
 * The movements from `from` on, as Rendimenti takes them — aggregated rows for the closed months whose
 * totals agree with the rows, real rows for the others and for the dividend category — with the
 * fingerprint of the same instant.
 *
 * `dated` gives the closed months by day and account (doc/rendimenti-review/ren15a.md § 3). No route
 * passes it yet (D-REN67): the engine that needs it is REN1.
 */
export async function readPerformanceExpenses(
  ownerId: string,
  options: { from?: Date | null; dividendCategoryId?: string; now?: Date; dated?: true } = {},
): Promise<PerformanceExpenses> {
  const now = options.now ?? new Date();
  return adminDb.runTransaction(
    async (tx) => {
      const { fingerprint, changedRows } = await readFingerprintIn(tx, ownerId, now);
      const rows = await loadExpenseFlows(ownerId, expenseFlowSourceAdmin(ownerId, tx), {
        now,
        from: options.from ?? null,
        realRowsCategoryId: options.dividendCategoryId,
        verify: { changedRows },
        dated: options.dated,
      });
      return { fingerprint, rows };
    },
    { readOnly: true },
  );
}
