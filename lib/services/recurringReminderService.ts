/**
 * Recurring-expense reminders — the writes (doc/promemoria-ricorrenze/README.md § 5.4, § 5.7).
 *
 * Every function here but the removal, the undo, the renewal and the postponement (at the end, which
 * write rows or move balances) writes ANSWER fields only (`debitCheck`, `debitCheckOn`, `debitCheckOff`,
 * `seriesEndConfirmedOn`): none changes an amount, a date, a type or an account, so none of them
 * touches the monthly totals (`markExpenseMonthsChanged`) or the Panoramica's summary. The page
 * rereads the expenses through `queryKeys.expenses.all`, which the caller invalidates.
 */

import {
  deleteField,
  doc,
  runTransaction,
  serverTimestamp,
  Timestamp,
  writeBatch,
  type DocumentReference,
  type Transaction,
} from 'firebase/firestore';
import { feeFollowsItsRow } from '@/lib/utils/ceilingChoice';
import { db } from '@/lib/firebase/config';
import {
  expenseFromSnapshot,
  forgetPayslipLinks,
  getSeriesOf,
  prepareExpenseFee,
  renewRecurringSeries,
  restoreExpenseRows,
  StaleExpenseError,
} from '@/lib/services/expenseService';
import { applyBalanceEffects } from '@/lib/services/cashBalanceReconciliation';
import { applyDebtRepayments } from '@/lib/services/debtRepaymentService';
import { invalidateDashboardOverviewSummary } from '@/lib/services/dashboardOverviewInvalidation';
import { markExpenseMonthsChanged } from '@/lib/services/expenseTotalsClient';
import {
  appliedBalanceEffectsOf,
  editedRowSettlement,
  netBalanceEffects,
  reverseBalanceEffects,
  sameQuestion,
  settlesLater,
  type BalanceEffect,
} from '@/lib/utils/cashSettlement';
import { debtBalanceField, debtGivenBackBy, loanDebtOf, type DebtAssetFields } from '@/lib/utils/mortgageRepayment';
import { roundToCents } from '@/lib/utils/cents';
import { lastDayOfMonth } from '@/lib/utils/expectedPeriod';
import { isSetAside } from '@/lib/utils/judgedMonth';
import { planExpenseFee, rowsDeletedWith } from '@/lib/utils/expenseFee';
import type { Expense } from '@/types/expenses';

const EXPENSES_COLLECTION = 'expenses';
const ASSETS_COLLECTION = 'assets';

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

// Every write below that moves money is ONE transaction on the row AS STORED at that moment, not on the copy the
// page holds: the server settles a due row on its own, and another tab may have moved it (review of IM4, R1–R3).

/** The row as stored, or `StaleExpenseError` when it is gone or no longer the one the tile showed. */
async function readShownRow(tx: Transaction, shown: Expense): Promise<Expense> {
  const snapshot = await tx.get(doc(db, EXPENSES_COLLECTION, shown.id)).catch((error: unknown) => {
    // The rules refuse the read of a document that is gone: for a row the page was showing, that is what it means.
    if ((error as { code?: unknown } | null)?.code === 'permission-denied') throw new StaleExpenseError();
    throw error;
  });
  if (!snapshot.exists()) throw new StaleExpenseError();
  const stored = expenseFromSnapshot(snapshot);
  if (!sameQuestion(shown, stored)) throw new StaleExpenseError();
  return stored;
}

/** The stored fee row, or null when the row has none or it was deleted by hand. */
async function readFee(tx: Transaction, row: Expense): Promise<Expense | null> {
  if (!row.transferFeeExpenseId) return null;
  const snapshot = await tx.get(doc(db, EXPENSES_COLLECTION, row.transferFeeExpenseId));
  return snapshot.exists() ? expenseFromSnapshot(snapshot) : null;
}

/**
 * The accounts and loans an effect touches, read now and returned as the writes to make: a transaction reads
 * everything before it writes anything. A missing asset is skipped, as `updateCashAssetBalancesAtomic` does.
 */
async function prepareAssetWrites(
  tx: Transaction,
  effects: BalanceEffect[],
  debtsGivenBack: Map<string, number>,
): Promise<() => void> {
  const writes: { ref: DocumentReference; data: Record<string, unknown> }[] = [];
  for (const { assetId, delta } of effects) {
    const ref = doc(db, ASSETS_COLLECTION, assetId);
    const snapshot = await tx.get(ref);
    if (!snapshot.exists()) continue;
    writes.push({ ref, data: { quantity: roundToCents((snapshot.data().quantity as number) + delta), updatedAt: new Date() } });
  }
  for (const [assetId, principal] of debtsGivenBack) {
    const ref = doc(db, ASSETS_COLLECTION, assetId);
    const snapshot = await tx.get(ref);
    if (!snapshot.exists()) continue;
    const asset = snapshot.data() as DebtAssetFields;
    writes.push({ ref, data: { [debtBalanceField(asset)]: roundToCents(loanDebtOf(asset).debt + principal), updatedAt: new Date() } });
  }
  return () => writes.forEach(({ ref, data }) => tx.update(ref, data));
}

/** «Sì, pagato»: the answer, only on the row the question was about — a moved row will ask on its new day. */
export async function markPaymentPaid(shown: Expense, todayIso: string): Promise<void> {
  await runTransaction(db, async (tx) => {
    await readShownRow(tx, shown);
    tx.update(doc(db, EXPENSES_COLLECTION, shown.id), { debitCheck: 'arrived', debitCheckOn: todayIso });
  });
}

/**
 * Every delete of ONE row, from the lists and from «Non è arrivato» / «Non la pago più»: the row and its fee are deleted and what they applied to the accounts
 * (and the loan's debt) is given back, all in one write — a row still `balancePending` gives back nothing. The
 * series goes on. Refused (`StaleExpenseError`) when the row was moved or removed meanwhile; settled meanwhile, it
 * gives back what it applied. A fee deleted on its own unlinks itself from its parent. Returns the rows AS STORED,
 * for `undoDebitRemoval`.
 * `accountsMoved` tells the caller to invalidate the assets.
 */
export async function deleteExpenseWithFee(expense: Expense): Promise<{ rows: Expense[]; accountsMoved: boolean }> {
  const { rows, accountsMoved } = await runTransaction(db, async (tx) => {
    const stored = await readShownRow(tx, expense);
    const rows = rowsDeletedWith(stored, await readFee(tx, stored));
    const effects = netBalanceEffects(reverseBalanceEffects(rows.flatMap(appliedBalanceEffectsOf)));
    const debts = debtGivenBackBy(rows);
    const parentRef = stored.feeOfTransferId ? doc(db, EXPENSES_COLLECTION, stored.feeOfTransferId) : null;
    const hasParent = parentRef !== null && (await tx.get(parentRef)).exists();
    const writeAssets = await prepareAssetWrites(tx, effects, debts);
    writeAssets();
    if (hasParent) tx.update(parentRef, { transferFeeExpenseId: deleteField(), updatedAt: serverTimestamp() });
    for (const row of rows) tx.delete(doc(db, EXPENSES_COLLECTION, row.id));
    return { rows, accountsMoved: effects.length > 0 || debts.size > 0 };
  });
  await forgetPayslipLinks(rows.map((row) => row.linkedPayslipId));
  await invalidateDashboardOverviewSummary(expense.userId, 'expense_deleted');
  await markExpenseMonthsChanged(expense.userId, rows.map((row) => row.date), 'expense_deleted');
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

// ─── «Non ancora» → «Sposta» (doc/impegni-da-pagare § 9.2) ─────────────────────

/** Where a row that was not paid goes: a day still to come, or «Da»/«Entro» months with no day. */
export type PostponeTarget = { kind: 'day'; date: Date } | { kind: 'period'; from: string; until: string };

/**
 * «Sposta»: the row moved with the rules of every edit, in ONE write: the row, its fee row, what goes back to
 * the account and to a loan. Refused (`StaleExpenseError`) when the stored row is no longer the one the window
 * was opened on; a row the server settled meanwhile is given back from what is stored. The answer is cleared
 * so that it asks again on the new day. With no day the row loses its account (D-IM9); a row with a fee cannot
 * lose its day. `returned` is what came back to the row's account, fee included.
 */
export async function postponeExpense(
  shown: Expense,
  target: PostponeTarget,
  now: Date,
): Promise<{ accountsMoved: boolean; returned: number }> {
  const undated = target.kind === 'period';
  if (undated && shown.transferFeeExpenseId) throw new Error('A row with a fee keeps its day');
  const date = target.kind === 'day' ? target.date : lastDayOfMonth(target.until);
  // A certain day only forwards: nothing is applied here, only given back. A period's technical date may be
  // today (the month's last day, § 5.3): it names no account, so nothing is applied either.
  if (!undated && !settlesLater(date, now)) throw new Error('A row is moved to a day still to come');

  const written = await runTransaction(db, async (tx) => {
    const stored = await readShownRow(tx, shown);
    const linkedCashAssetId = undated ? undefined : stored.linkedCashAssetId;
    const settlement = editedRowSettlement(
      stored,
      { type: stored.type, amount: Math.abs(stored.amount), date, linkedCashAssetId, debtAssetId: stored.debtAssetId },
      now,
    );
    const existingFee = await readFee(tx, stored);
    const fee = prepareExpenseFee(
      stored.userId,
      { id: stored.id, date, currency: stored.currency, linkedCashAssetId, settlementSkipped: settlement.settlementSkipped, ceiling: feeFollowsItsRow(stored.type) ? { excludeFromBudget: stored.excludeFromBudget, spendingMonth: stored.spendingMonth } : undefined },
      existingFee,
      planExpenseFee(existingFee, existingFee ? Math.abs(existingFee.amount) : null),
      null,
      '',
      now,
    );
    const effects = netBalanceEffects([...settlement.effects, ...fee.effects]);
    const debts = debtGivenBackBy([stored]);
    const writeAssets = await prepareAssetWrites(tx, effects, debts);

    const updates: Record<string, unknown> = {
      date: Timestamp.fromDate(date),
      balancePending: settlement.pending,
      settlementSkipped: settlement.settlementSkipped ?? deleteField(),
      debtPrincipalRepaid: deleteField(),
      debtInterestPaid: deleteField(),
      debitCheck: deleteField(),
      debitCheckOn: deleteField(),
      updatedAt: serverTimestamp(),
    };
    if (target.kind === 'period') {
      updates.expectedFrom = target.from;
      updates.linkedCashAssetId = null;
    } else if (stored.expectedFrom) {
      updates.expectedFrom = deleteField();
    }
    // Set aside in a month the new date has not passed: it stays (§ 9.4); otherwise the field means nothing.
    if (stored.spendingMonth && !isSetAside({ ...stored, date })) updates.spendingMonth = deleteField();
    // A pointer to a fee deleted by hand meanwhile goes with the save, as in the dialog.
    if (stored.transferFeeExpenseId) updates.transferFeeExpenseId = fee.feeExpenseId ?? deleteField();

    writeAssets();
    fee.write(tx);
    tx.update(doc(db, EXPENSES_COLLECTION, stored.id), updates);

    const returned = effects.find((effect) => effect.assetId === stored.linkedCashAssetId)?.delta ?? 0;
    return {
      fee,
      from: stored.date,
      accountsMoved: effects.length > 0 || debts.size > 0,
      returned: Math.max(0, returned),
    };
  });

  await written.fee.after();
  await invalidateDashboardOverviewSummary(shown.userId, 'expense_updated');
  await markExpenseMonthsChanged(shown.userId, [written.from, date], 'expense_updated');
  return { accountsMoved: written.accountsMoved, returned: written.returned };
}
