import 'server-only';

import { Timestamp, type DocumentReference, type Transaction } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { Dividend } from '@/types/dividend';
import { DividendCurrencyError, getAllDividends, updateDividend } from '@/lib/services/dividendService';
import type { ExpenseCategory } from '@/types/expenses';
import { invalidateDashboardOverviewSummaryServer } from '@/lib/services/dashboardOverviewInvalidation.server';
import { rebuildExpenseTotalsForDates } from '@/lib/server/expenseTotals';
import { toDate } from '@/lib/utils/dateHelpers';
import { appliedBalanceEffectsOf, type SettlementRow } from '@/lib/utils/cashSettlement';
import { roundToCents } from '@/lib/utils/cents';
import { dividendIncomeAmount, type DividendIncomeAmount, isPaymentDueOrAhead, resolveDividendAccount } from '@/lib/utils/dividendAccount';

/**
 * The income row of a dividend, and the cash account it credits.
 *
 * A dividend or coupon paid today (or a row created ahead of its payment) credits the account of
 * its instrument, or the default one from the settings — `lib/utils/dividendAccount.ts` is the
 * rule. The row is then an ordinary LINKED income row of the cashflow (`linkedCashAssetId`, no
 * `balancePending`: applied), so an edit or a delete made from Tracciamento gives the account back
 * through the same settlement rule as any other row (lib/utils/cashSettlement.ts), and the two
 * functions below do the same when the DIVIDEND is edited or deleted.
 *
 * The row, the account's balance and the dividend's `expenseId` are written in ONE transaction:
 * the cron is idempotent on `expenseId`, and a row written without its link would be credited
 * again at the next run.
 */

const EXPENSES_COLLECTION = 'expenses';
const ASSETS_COLLECTION = 'assets';
const DIVIDENDS_COLLECTION = 'dividends';
const SETTINGS_COLLECTION = 'assetAllocationTargets';
const CATEGORIES_COLLECTION = 'expenseCategories';

function buildDividendNotes(dividend: Dividend, isConvertedToEur: boolean): string {
  const converted = isConvertedToEur ? ` (${dividend.netAmount.toFixed(2)} ${dividend.currency} convertiti)` : '';
  return `Dividendo ${dividend.assetTicker} - ${dividend.assetName}${converted}${dividend.notes ? ` | ${dividend.notes}` : ''}`;
}

/**
 * The account this dividend credits, or `undefined`. An arrear costs no read: the date is checked
 * before the instrument and the settings are fetched.
 */
async function findAccountToCredit(tx: Transaction, dividend: Dividend, paymentDate: Date, now: Date): Promise<string | undefined> {
  if (!isPaymentDueOrAhead(paymentDate, now)) return undefined;
  const [assetSnap, settingsSnap] = await Promise.all([
    tx.get(adminDb.collection(ASSETS_COLLECTION).doc(dividend.assetId)),
    tx.get(adminDb.collection(SETTINGS_COLLECTION).doc(dividend.userId)),
  ]);
  const asset = assetSnap.exists ? assetSnap.data() : undefined;
  return resolveDividendAccount({
    assetAccountId: asset?.userId === dividend.userId ? asset.dividendCashAssetId : undefined,
    defaultAccountId: settingsSnap.exists ? settingsSnap.data()?.dividendCashAssetId : undefined,
    paymentDate,
    now,
  });
}

/**
 * Read an account inside a transaction and say whether `currency` money can be credited to it:
 * the user's own cash account, in the same currency as the row. Anything else — a deleted
 * account, someone else's, a USD row on a EUR account — moves nothing, and the row is written
 * without a link rather than with one that lies.
 */
async function readCreditableAccount(
  tx: Transaction,
  accountId: string,
  userId: string,
  currency: string
): Promise<{ ref: DocumentReference; quantity: number } | undefined> {
  const ref = adminDb.collection(ASSETS_COLLECTION).doc(accountId);
  const snap = await tx.get(ref);
  const data = snap.exists ? snap.data() : undefined;
  const isOwnCashAccount = !!data && data.userId === userId && data.type === 'cash' && data.assetClass === 'cash';
  const accountCurrency = String(data?.currency ?? 'EUR').toUpperCase();
  if (!data || !isOwnCashAccount || accountCurrency !== currency.toUpperCase()) {
    console.warn('[dividendIncomeService] Account not creditable, row written without it', { accountId, userId, currency });
    return undefined;
  }
  return { ref, quantity: (data.quantity as number) ?? 0 };
}

/** What `payDividend` did: the row it wrote, with its amount, or why it wrote none. */
export type DividendPayment =
  | { kind: 'written'; expenseId: string; amount: number }
  | { kind: 'alreadyPaid'; expenseId: string }
  /** The owner said an income typed by hand is this payment: crediting it would count it twice (D-REN54). */
  | { kind: 'manuallyLinked'; expenseId: string }
  | { kind: 'notPayable' };

/**
 * Write the income row of a dividend. Uses the EUR-converted net when the
 * dividend is foreign and has one, the native net otherwise — to the cent. Credits the account
 * the rule resolves, atomically with the row. Amount, date and account come from the dividend as the transaction
 * reads it, never from the caller's copy: it may have been corrected since. Idempotent: a dividend that already has its row
 * keeps it and moves nothing.
 *
 * @param isPayable - Asked of the dividend as the transaction reads it: false writes nothing. For the cron, whose
 *   payment may have been moved to another day since it was listed. Without it a row can be written ahead of the payment.
 */
export async function payDividend(
  dividend: Pick<Dividend, 'id' | 'userId'>,
  category: DividendSyncCategory,
  { now = new Date(), isPayable }: { now?: Date; isPayable?: (stored: Dividend) => boolean } = {}
): Promise<DividendPayment> {
  const { categoryId, categoryName, subCategoryId, subCategoryName } = category;
  try {
    const expenseRef = adminDb.collection(EXPENSES_COLLECTION).doc();
    const dividendRef = adminDb.collection(DIVIDENDS_COLLECTION).doc(dividend.id);

    const result = await adminDb.runTransaction(async (tx) => {
      // ALL reads before ANY write: the dividend (owner, idempotency), then the account.
      const dividendSnap = await tx.get(dividendRef);
      if (!dividendSnap.exists && isPayable) return { payment: { kind: 'notPayable' } as const }; // removed since it was listed
      // The second defence of A1 (doc/sicurezza/README.md RS4): the object a caller passes must
      // declare the stored dividend's account — otherwise a forged `userId` would write a row and move a balance in someone else's account.
      const storedOwnerId = dividendSnap.exists ? (dividendSnap.data()?.userId as string | undefined) : undefined;
      if (!storedOwnerId || storedOwnerId !== dividend.userId) {
        throw new Error(`Dividend ${dividend.id} is not stored for the account it declares`);
      }
      const existingExpenseId = dividendSnap.data()?.expenseId as string | undefined;
      if (existingExpenseId) return { payment: { kind: 'alreadyPaid', expenseId: existingExpenseId } as const };
      // Read here, in the transaction that would credit: a link confirmed a moment ago is found, and one confirmed
      // a moment later finds the payment (lib/server/incomeMatches.ts).
      const matchedExpenseId = dividendSnap.data()?.matchedExpenseId as string | undefined;
      if (matchedExpenseId) return { payment: { kind: 'manuallyLinked', expenseId: matchedExpenseId } as const };
      const current = { ...(dividendSnap.data() as Dividend), id: dividend.id };
      if (isPayable && !isPayable(current)) return { payment: { kind: 'notPayable' } as const };
      const paymentDate = toDate(current.paymentDate);
      const { amount, currency, isConvertedToEur } = dividendIncomeAmount(current);
      const accountId = await findAccountToCredit(tx, current, paymentDate, now);
      const account = accountId ? await readCreditableAccount(tx, accountId, storedOwnerId, currency) : undefined;

      tx.set(expenseRef, {
        userId: storedOwnerId,
        type: 'income',
        categoryId,
        categoryName,
        subCategoryId: subCategoryId || null,
        subCategoryName: subCategoryName || null,
        amount,
        currency,
        date: Timestamp.fromDate(paymentDate),
        notes: buildDividendNotes(current, isConvertedToEur),
        ...(account ? { linkedCashAssetId: account.ref.id } : {}),
        createdAt: now,
        updatedAt: now,
      });
      if (account) tx.update(account.ref, { quantity: roundToCents(account.quantity + amount), updatedAt: now });
      tx.update(dividendRef, { expenseId: expenseRef.id, updatedAt: Timestamp.fromDate(now) });
      return {
        payment: { kind: 'written', expenseId: expenseRef.id, amount } as const,
        row: { paymentDate, currency, credited: !!account },
      };
    });

    // The ROW is an input of the Panoramica (the month's income) whether or not an account was
    // credited: invalidating only on a credit left an uncredited payment out of it for hours.
    if (result.row) {
      const { paymentDate, currency, credited } = result.row;
      await invalidateDashboardOverviewSummaryServer(dividend.userId, 'dividend_income_created');
      // A payment in a month that is not the running one: its monthly totals (doc/totali-mensili § 5.2).
      await rebuildExpenseTotalsForDates(dividend.userId, [paymentDate], 'dividend_income_created', now);
      console.log(`[dividendIncomeService] Income row in ${currency} (amount: ${result.payment.amount.toFixed(2)}, credited: ${credited})`);
    }
    return result.payment;
  } catch (error) {
    console.error('Error creating expense from dividend:', error);
    throw new Error('Failed to create expense from dividend');
  }
}

/** `payDividend` for a caller that wants a row whatever the date: returns its id, also when it was already there or is the one the owner linked. */
export async function createExpenseFromDividend(
  dividend: Dividend,
  categoryId: string,
  categoryName: string,
  subCategoryId?: string,
  subCategoryName?: string,
  now?: Date
): Promise<string> {
  const payment = await payDividend(dividend, { categoryId, categoryName, subCategoryId, subCategoryName }, { now });
  if (payment.kind === 'notPayable') throw new Error('Failed to create expense from dividend');
  return payment.expenseId;
}

/** What a stored income row has ALREADY moved on its account; `undefined` when none, or pending. */
function appliedCreditOf(row: SettlementRow): { accountId: string; amount: number } | undefined {
  const [effect] = appliedBalanceEffectsOf(row);
  return effect ? { accountId: effect.assetId, amount: effect.delta } : undefined;
}

/**
 * What the row of a payment ALREADY credited becomes: in the currency the account received, even when a rate that was
 * missing then would now convert it. A correction that leaves no net in that currency is refused.
 */
function amountInCreditedCurrency(saved: Dividend, credited: string): DividendIncomeAmount {
  const income = dividendIncomeAmount(saved);
  if (income.currency.toUpperCase() === credited.toUpperCase()) return income;
  if (saved.currency.toUpperCase() !== credited.toUpperCase()) throw new DividendCurrencyError(credited);
  return { amount: roundToCents(saved.netAmount), currency: saved.currency, isConvertedToEur: false };
}

/**
 * Save the correction of a dividend and bring its income row in step, in ONE transaction (REN15b, D-REN83): the record,
 * the row, and the DIFFERENCE on the account the row had credited. A snapshot taken meanwhile finds all three as they
 * were or as they are. The link itself never changes here: re-pointing a payment already credited is an edit of the
 * row, in Tracciamento.
 *
 * The link is the one the transaction reads: the evening cron may have written the row since the caller read the
 * dividend. A row that is gone, or of another account (A4, doc/sicurezza/README.md RS5), is left alone and the
 * dividend is saved all the same.
 *
 * @param names - The landing category's names from the settings; without it the row keeps the ones it has
 */
export async function updateDividendAndIncome(
  dividendId: string,
  updates: Parameters<typeof updateDividend>[1],
  basedOn: Dividend,
  names?: Pick<DividendSyncCategory, 'categoryName' | 'subCategoryName'>
): Promise<void> {
  const now = new Date();
  // Set by the run that commits: a run repeated on a conflict starts by clearing it.
  let rowDates: Date[] | undefined;

  await updateDividend(dividendId, updates, basedOn, async (tx, saved) => {
    rowDates = undefined;
    const nothing = () => {};
    if (!saved.expenseId) return nothing;
    const expenseRef = adminDb.collection(EXPENSES_COLLECTION).doc(saved.expenseId);
    const expenseSnap = await tx.get(expenseRef);
    const row = expenseSnap.exists ? expenseSnap.data() : undefined;
    if (!row || row.userId !== saved.userId) {
      console.warn('[dividendIncomeService] Linked expense missing or of another account, left untouched', { dividendId });
      return nothing;
    }

    const applied = appliedCreditOf(row as SettlementRow);
    const { amount, currency, isConvertedToEur } = applied
      ? amountInCreditedCurrency(saved, (row.currency as string | undefined) ?? 'EUR')
      : dividendIncomeAmount(saved);
    const difference = applied ? roundToCents(amount - applied.amount) : 0;
    const accountRef = applied && difference !== 0 ? adminDb.collection(ASSETS_COLLECTION).doc(applied.accountId) : undefined;
    const accountSnap = accountRef ? await tx.get(accountRef) : undefined;
    const account = accountSnap?.exists ? accountSnap.data() : undefined;

    const paymentDate = toDate(saved.paymentDate);
    rowDates = [toDate(row.date), paymentDate];
    return () => {
      tx.update(expenseRef, {
        amount,
        currency,
        date: Timestamp.fromDate(paymentDate),
        notes: buildDividendNotes(saved, isConvertedToEur),
        ...(names ? { categoryName: names.categoryName, subCategoryName: names.subCategoryName || null } : {}),
        updatedAt: now,
      });
      if (!accountRef || !account || account.userId !== saved.userId) return;
      tx.update(accountRef, { quantity: roundToCents(((account.quantity as number) ?? 0) + difference), updatedAt: now });
    };
  });

  if (!rowDates) return;
  // The row's amount and date changed even when no account moved.
  await invalidateDashboardOverviewSummaryServer(basedOn.userId, 'dividend_income_updated');
  await rebuildExpenseTotalsForDates(basedOn.userId, rowDates, 'dividend_income_updated', now);
}

/**
 * Delete the income row of a dividend, give back what it had credited to its account (same
 * transaction), and remove the row's reference from the dividend.
 *
 * `ownerId` is the dividend's account. A row of ANOTHER account (a false link: `expenseId` was
 * client-writable until 2026-11) is left as it is with its balance, and only the link is dropped
 * (doc/sicurezza/README.md RS5, D-SI4): the dividend stays deletable by its owner.
 */
export async function deleteExpenseForDividend(
  dividendId: string,
  expenseId: string,
  ownerId: string
): Promise<void> {
  try {
    const expenseRef = adminDb.collection(EXPENSES_COLLECTION).doc(expenseId);
    const now = new Date();

    // The owner of the deleted row, whose overview loses an income row whether or not it was credited.
    let deletedDate: Date | null = null;
    const rowOwnerId = await adminDb.runTransaction(async (tx) => {
      const expenseSnap = await tx.get(expenseRef);
      const row = expenseSnap.exists ? expenseSnap.data() : undefined;
      deletedDate = row?.date ? toDate(row.date) : null;
      if (row && row.userId !== ownerId) {
        console.warn('[dividendIncomeService] Linked expense of another account left untouched', { dividendId, expenseId });
        return undefined;
      }
      const applied = row ? appliedCreditOf(row as SettlementRow) : undefined;
      const accountRef = applied ? adminDb.collection(ASSETS_COLLECTION).doc(applied.accountId) : undefined;
      const accountSnap = accountRef ? await tx.get(accountRef) : undefined;

      tx.delete(expenseRef);
      const deletedRowOwnerId = row?.userId as string | undefined;
      const account = accountSnap?.exists ? accountSnap.data() : undefined;
      if (!applied || !accountRef || !account || account.userId !== deletedRowOwnerId) return deletedRowOwnerId;
      tx.update(accountRef, { quantity: roundToCents(((account.quantity as number) ?? 0) - applied.amount), updatedAt: now });
      return deletedRowOwnerId;
    });

    // Remove expense reference from dividend: the key must be PRESENT with `undefined`,
    // because `updateDividend` turns exactly that shape into the Firestore delete sentinel
    // (a plain omission would leave the stale link in place).
    await updateDividend(dividendId, {
      expenseId: undefined,
    });
    if (rowOwnerId) {
      await invalidateDashboardOverviewSummaryServer(rowOwnerId, 'dividend_income_deleted');
      await rebuildExpenseTotalsForDates(rowOwnerId, [deletedDate], 'dividend_income_deleted', now);
    }
  } catch (error) {
    console.error('Error deleting expense for dividend:', error);
    throw new Error('Failed to delete expense for dividend');
  }
}

/** The category the sync writes on its rows: read from the account's own document, never declared. */
export interface DividendSyncCategory {
  categoryId: string;
  categoryName: string;
  subCategoryId?: string;
  subCategoryName?: string;
}

/**
 * Read `categoryId` and say what the sync writes on its rows, or `undefined` when the category is
 * missing or belongs to another account (doc/sicurezza/README.md RS3). The id comes from the
 * request because the tab's category is an unsaved draft of Impostazioni; the names come from the
 * document. A sub-category the document does not list is dropped, id and name together.
 */
export async function readDividendSyncCategory(
  userId: string,
  categoryId: string,
  subCategoryId?: string
): Promise<DividendSyncCategory | undefined> {
  const snap = await adminDb.collection(CATEGORIES_COLLECTION).doc(categoryId).get();
  const category = snap.exists ? (snap.data() as ExpenseCategory | undefined) : undefined;
  if (!category || category.userId !== userId) return undefined;
  const subCategory = subCategoryId ? category.subCategories?.find((sub) => sub.id === subCategoryId) : undefined;
  return {
    categoryId,
    categoryName: category.name,
    ...(subCategory ? { subCategoryId: subCategory.id, subCategoryName: subCategory.name } : {}),
  };
}

/**
 * Write the income row of every dividend of `userId` that is already paid and has none yet.
 *
 * The dividends are READ here, by the account's `userId` (doc/sicurezza/README.md RS2): a caller
 * passes the account it was authorised for, never a list of documents — until 2026-11 the route
 * wrote rows in whatever account each object in the request declared (A1).
 */
export async function syncDividendExpenses(
  userId: string,
  category: DividendSyncCategory
): Promise<{ created: number; skipped: number; failed: number }> {
  const results = {
    created: 0,
    skipped: 0,
    failed: 0,
  };

  const dividends = await getAllDividends(userId);

  // Only create expenses for dividends already paid
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  for (const dividend of dividends) {
    try {
      // Skip if expense already exists, or the owner linked the one typed by hand
      if (dividend.expenseId || dividend.matchedExpenseId) {
        results.skipped++;
        continue;
      }

      // Skip if payment date is in the future
      const paymentDate = toDate(dividend.paymentDate);
      if (paymentDate > today) {
        results.skipped++;
        continue;
      }

      // Paid or linked since the list was read: nothing was written, and nothing is reported as created.
      const payment = await payDividend(dividend, category);
      if (payment.kind === 'written') results.created++;
      else results.skipped++;
    } catch (error) {
      console.error(`Error syncing dividend ${dividend.id}:`, error);
      results.failed++;
    }
  }

  console.log('Dividend expense sync completed:', results);
  return results;
}
