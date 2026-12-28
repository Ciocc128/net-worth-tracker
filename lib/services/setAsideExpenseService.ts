/**
 * The Firestore reads only a set-aside expense needs (doc/impegni-da-pagare/README.md § 9.4). Apart from
 * `expenseService.ts`, which is in the first load of almost every page (doc/guide/velocita.md).
 */

import { collection, doc, getDocFromServer, getDocs, query, where } from 'firebase/firestore';
import { db } from '@/lib/firebase/config';
import { chunkForInQuery, expenseFromSnapshot, EXPENSES_COLLECTION } from '@/lib/services/expenseService';
import type { Expense, ExpenseType } from '@/types/expenses';

/** The type of the row a fee was charged for; null when that row is gone. */
export async function getFeeParentType(fee: Expense): Promise<ExpenseType | null> {
  if (!fee.feeOfTransferId) return null;
  try {
    // From the server: offline the device's copy may still be the type the row had before.
    const parent = await getDocFromServer(doc(db, EXPENSES_COLLECTION, fee.feeOfTransferId));
    return parent.exists() ? (parent.data().type as ExpenseType) : null;
  } catch (error) {
    // The rules refuse the read of a document that is gone; any other failure says nothing about the row.
    if ((error as { code?: unknown } | null)?.code === 'permission-denied') return null;
    throw error;
  }
}

/**
 * The rows set aside in `monthKeys` («YYYY-MM»), whatever day they are paid (doc/impegni-da-pagare § 9.4). Two `.where()`
 * calls like `getMortgageInstalments`: no composite index, months in chunks of 30.
 */
export async function getExpensesBySpendingMonth(userId: string, monthKeys: string[]): Promise<Expense[]> {
  const perChunk = await Promise.all(
    chunkForInQuery(monthKeys).map(async (months) => {
      const snapshot = await getDocs(query(collection(db, EXPENSES_COLLECTION), where('userId', '==', userId), where('spendingMonth', 'in', months)));
      return snapshot.docs.map((docSnapshot) => expenseFromSnapshot(docSnapshot));
    })
  );
  return perChunk.flat();
}
