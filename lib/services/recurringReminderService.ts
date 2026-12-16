/**
 * Recurring-expense reminders — the writes (doc/promemoria-ricorrenze/README.md § 5.4, § 5.7).
 *
 * Every function here but the removal, the undo and the renewal (the last three at the end, which
 * write rows through `expenseService`) writes ANSWER fields only (`debitCheck`, `debitCheckOn`, `debitCheckOff`,
 * `seriesEndConfirmedOn`): none changes an amount, a date, a type or an account, so none of them
 * touches the monthly totals (`markExpenseMonthsChanged`) or the Panoramica's summary. The page
 * rereads the expenses through `queryKeys.expenses.all`, which the caller invalidates.
 */

import { deleteField, doc, writeBatch, type DocumentReference } from 'firebase/firestore';
import { db } from '@/lib/firebase/config';
import { deleteExpenseRows, getFeeOf, getSeriesOf, renewRecurringSeries, restoreExpenseRows } from '@/lib/services/expenseService';
import { applyBalanceEffects, reverseAppliedBalances } from '@/lib/services/cashBalanceReconciliation';
import { applyDebtRepayments } from '@/lib/services/debtRepaymentService';
import { rowsDeletedWith } from '@/lib/utils/expenseFee';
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

// ─── «Non è arrivato», its «Annulla» and «Rinnova» (§ 5.4, § 5.5) ──────────────

/**
 * «Non è arrivato»: the row and its fee are deleted, what they applied to the accounts (and the loan's
 * debt) given back first — a row still `balancePending` gives back nothing. The series goes on, and
 * `SeriesDeleteDialog` is not asked. Returns the rows AS THEY WERE READ, for `undoDebitRemoval`.
 * `accountsMoved` tells the caller to invalidate the assets.
 */
export async function removeMissingDebit(expense: Expense): Promise<{ rows: Expense[]; accountsMoved: boolean }> {
  const rows = rowsDeletedWith(expense, await getFeeOf(expense));
  const accountsMoved = await reverseAppliedBalances(rows);
  await deleteExpenseRows(expense.userId, rows);
  return { rows, accountsMoved };
}

/** «Annulla»: the same documents back (D-PR16), their effects applied as the dialog applies a new row's. */
export async function undoDebitRemoval(userId: string, rows: Expense[], now: Date): Promise<{ accountsMoved: boolean }> {
  const { appliedEffects, appliedDebtRows } = await restoreExpenseRows(userId, rows, now);
  const debtMoved = await applyDebtRepayments(appliedDebtRows);
  const balancesMoved = await applyBalanceEffects(appliedEffects);
  return { accountsMoved: debtMoved || balancesMoved };
}

/** «Rinnova per N mesi/anni»: `term` more rows in the same series. */
export async function renewSeries(userId: string, last: Expense, term: number, now: Date) {
  return renewRecurringSeries(userId, last, term, now);
}
