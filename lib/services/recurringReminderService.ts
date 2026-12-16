/**
 * Recurring-expense reminders — the writes (doc/promemoria-ricorrenze/README.md § 5.4, § 5.7).
 *
 * Every function here writes ANSWER fields only (`debitCheck`, `debitCheckOn`, `debitCheckOff`,
 * `seriesEndConfirmedOn`): none changes an amount, a date, a type or an account, so none of them
 * touches the monthly totals (`markExpenseMonthsChanged`) or the Panoramica's summary. The page
 * rereads the expenses through `queryKeys.expenses.all`, which the caller invalidates.
 */

import { deleteField, doc, writeBatch, type DocumentReference } from 'firebase/firestore';
import { db } from '@/lib/firebase/config';
import { getSeriesOf } from '@/lib/services/expenseService';
import type { Expense } from '@/types/expenses';

const EXPENSES_COLLECTION = 'expenses';

/** Firestore's ceiling on one `writeBatch` is 500; the same margin as `expenseService`. */
const OPERATIONS_PER_BATCH = 450;

async function updateInBatches(updates: { ref: DocumentReference; data: Record<string, unknown> }[]): Promise<void> {
  for (let start = 0; start < updates.length; start += OPERATIONS_PER_BATCH) {
    const batch = writeBatch(db);
    for (const { ref, data } of updates.slice(start, start + OPERATIONS_PER_BATCH)) batch.update(ref, data);
    await batch.commit();
  }
}

/** «È arrivato»: the row's debit was seen. `todayIso` is the Italian day of the answer. */
export async function markDebitChecked(expenseId: string, todayIso: string): Promise<void> {
  await updateInBatches([
    { ref: doc(db, EXPENSES_COLLECTION, expenseId), data: { debitCheck: 'arrived', debitCheckOn: todayIso } },
  ]);
}

/** «Sono tutti arrivati»: every row shown answered in one go (D-PR6). */
export async function markDebitsChecked(expenseIds: readonly string[], todayIso: string): Promise<void> {
  await updateInBatches(
    expenseIds.map((id) => ({
      ref: doc(db, EXPENSES_COLLECTION, id),
      data: { debitCheck: 'all', debitCheckOn: todayIso },
    })),
  );
}

/** «Lascia finire»: the series' last row `last` will not be asked about again (D-PR4). */
export async function confirmSeriesEnd(lastExpenseId: string, todayIso: string): Promise<void> {
  await updateInBatches([
    { ref: doc(db, EXPENSES_COLLECTION, lastExpenseId), data: { seriesEndConfirmedOn: todayIso } },
  ]);
}

/**
 * The switch «Chiedimi se è arrivato» of a series that already exists (§ 5.7): `ask: false` writes
 * `debitCheckOff: true` on EVERY row of the series, `ask: true` takes it off every row. Rows whose
 * state already matches are left alone. Returns how many rows were written.
 *
 * Switching it is not an answer: `debitCheck` is never touched here (§ 5.4).
 */
export async function setSeriesDebitCheck(userId: string, expense: Expense, ask: boolean): Promise<number> {
  const rows = await getSeriesOf(userId, expense);
  const changed = rows.filter((row) => (row.debitCheckOff === true) === ask);
  await updateInBatches(
    changed.map((row) => ({
      ref: doc(db, EXPENSES_COLLECTION, row.id),
      data: { debitCheckOff: ask ? deleteField() : true },
    })),
  );
  return changed.length;
}
