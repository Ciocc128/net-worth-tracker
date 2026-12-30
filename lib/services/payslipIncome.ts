/**
 * The payslip's salary in Cashflow — the writes (doc/buste-paga/README.md § 21.6 C-R5, C-R6, DB3).
 *
 * `applyPayslipToIncome` makes THE SAME change the expense dialog makes on an income row: `updateExpense` (which marks the
 * months of the totals and the Panoramica's summary) and the balance effects of the edit (`editedRowSettlement`, the function
 * the dialog uses), applied in one transaction — a row still to come waits for its day, a past one moves its account by the
 * difference. A new row goes through `createExpenseSettledOnDate`, like the dialog's create. Then the two pointers.
 *
 * The payslip is written BEFORE this (C-R4): when this fails, the payslip stays saved and the dialog says so with «Riprova».
 */
import { deleteField, doc, getDoc, updateDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase/config';
import { applyBalanceEffects } from '@/lib/services/cashBalanceReconciliation';
import { EXPENSES_COLLECTION, createExpenseSettledOnDate, expenseFromSnapshot, updateExpense } from '@/lib/services/expenseService';
import { updatePayslip } from '@/lib/services/payslipService';
import { periodLabel } from '@/lib/payslips/payslipNarrative';
import { editedRowSettlement } from '@/lib/utils/cashSettlement';
import { incomeTarget, type IncomeWrite, type PayslipIncomeSource } from '@/lib/utils/payslipIncome';
import type { Expense, ExpenseFormData } from '@/types/expenses';
import type { PayslipCashflowIncome } from '@/types/payslip';

/**
 * One row by id, or null when it is gone: the rules refuse the read of a missing document. Any other failure is thrown — read
 * as «no row», it would offer «Crea» beside a row that exists.
 */
export async function readIncomeRow(expenseId: string): Promise<Expense | null> {
  try {
    const snapshot = await getDoc(doc(db, EXPENSES_COLLECTION, expenseId));
    return snapshot.exists() ? expenseFromSnapshot(snapshot) : null;
  } catch (error) {
    if ((error as { code?: string }).code === 'permission-denied') return null;
    throw error;
  }
}

export interface ApplyPayslipIncomeInput {
  /** The account's owner: the rows' `userId` (`payslip.accountId`). */
  ownerId: string;
  /** A SAVED payslip: its id is what the row points back to. */
  payslip: PayslipIncomeSource & { id: string };
  link: PayslipCashflowIncome;
  /** The row to update, or a new one (D-BP75). */
  write: IncomeWrite;
  /** The row «Sostituisci» has just unlinked from the payslip it deleted (`deletePayslip`): `write` was read before that. */
  unlinkedExpenseId?: string;
  /** Names denormalised on a new row (the category's and the sub-category's). */
  categoryName: string;
  subCategoryName?: string;
  now?: Date;
}

/** Returns the row written and whether any account balance moved (the caller invalidates the assets then). */
export async function applyPayslipToIncome(input: ApplyPayslipIncomeInput): Promise<{ expenseId: string; balancesMoved: boolean }> {
  const { ownerId, payslip, link, write, categoryName, subCategoryName } = input;
  const row = write.kind === 'update' ? write.row : null;
  const now = input.now ?? new Date();
  const target = incomeTarget(payslip, link, row ?? undefined);
  let expenseId: string;
  let balancesMoved: boolean;

  if (row) {
    const settlement = editedRowSettlement(row, { type: 'income', amount: target.amount, date: target.date, linkedCashAssetId: row.linkedCashAssetId }, now);
    // The effects are computed from `row`: when the stored one moved since (the server settled it), nothing is written.
    const updates = {
      type: 'income',
      amount: target.amount,
      date: target.date,
      balancePending: settlement.pending,
      settlementSkipped: settlement.settlementSkipped ?? deleteField(),
      linkedPayslipId: payslip.id,
    } as Partial<ExpenseFormData>;
    await updateExpense(row.id, updates, undefined, undefined, {
      expected: input.unlinkedExpenseId === row.id ? { ...row, linkedPayslipId: undefined } : row,
    });
    balancesMoved = await applyBalanceEffects(settlement.effects);
    expenseId = row.id;
  } else {
    const created = await createExpenseSettledOnDate(
      ownerId,
      {
        type: 'income',
        categoryId: link.categoryId,
        subCategoryId: link.subCategoryId,
        amount: target.amount,
        currency: 'EUR',
        date: target.date,
        notes: `Cedolino di ${periodLabel(payslip.period)}`,
        linkedCashAssetId: target.cashAssetId,
        linkedPayslipId: payslip.id,
      },
      categoryName,
      subCategoryName,
      now,
    );
    balancesMoved = await applyBalanceEffects(created.appliedEffects);
    expenseId = created.ids[0];
  }

  if (payslip.linkedExpenseId && payslip.linkedExpenseId !== expenseId) await forgetExpenseLink(payslip.linkedExpenseId);
  if (payslip.linkedExpenseId !== expenseId) await updatePayslip(payslip.id, { linkedExpenseId: expenseId });
  return { expenseId, balancesMoved };
}

/**
 * C-R6: the row stays, its pointer to the payslip goes. Best effort: the row may be gone already, and a missing pointer on a
 * row changes no figure.
 */
export async function forgetExpenseLink(expenseId: string): Promise<void> {
  try {
    await updateDoc(doc(db, EXPENSES_COLLECTION, expenseId), { linkedPayslipId: deleteField() });
  } catch (error) {
    console.warn('Could not clear the payslip link of an expense:', error);
  }
}
