import 'server-only';

import { FieldValue, Timestamp, type DocumentSnapshot } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { rebuildExpenseTotalsForDates } from '@/lib/server/expenseTotals';
import { invalidateDashboardOverviewSummaryServer } from '@/lib/services/dashboardOverviewInvalidation.server';
import { roundToCents } from '@/lib/utils/cents';
import { getItalyYear } from '@/lib/utils/dateHelpers';
import { removeUndefinedDeep } from '@/lib/utils/firestoreData';
import type { Asset } from '@/types/assets';
import { isDeductibleSource, type PensionContribution, type PensionContributionInput } from '@/types/pension';

/**
 * Recording and deleting a pension contribution, each in ONE transaction (REN15b, D-REN83): the fund, the account and
 * the transfer row of a voluntary payment, the contribution. A snapshot taken meanwhile finds both the money and its
 * record, or neither; with several writes it could find a fund already raised and read a false gain.
 *
 * VALUE EFFECT. Every contribution raises the fund's value at once: the euro value lives in `quantity` at price 1, like
 * a cash balance. TFR, employer and a voluntary payment withheld from payroll only credit the fund. A voluntary payment
 * from an account of the user is also a `transfer` in the cashflow, net zero for spending and savings.
 *
 * `createdAt` is Firestore's own time, never the device's: it decides the month the value moved in (`valueEffectMonth`).
 *
 * Why the server also for the delete: the fund, the account or the transfer row may be gone, and the rules refuse a
 * browser the read of a document that does not exist, which would fail the whole transaction.
 */

const ASSETS_COLLECTION = 'assets';
const EXPENSES_COLLECTION = 'expenses';
const CATEGORIES_COLLECTION = 'expenseCategories';
const PENSION_CONTRIBUTIONS_COLLECTION = 'pensionContributions';

const DEFAULT_TRANSFER_CATEGORY_NAME = 'Trasferimenti';
const DEFAULT_VOLUNTARY_TRANSFER_NOTE = 'Versamento volontario al fondo pensione';

/** A refusal with its HTTP status and an Italian sentence for the reader, which the route forwards. */
export class PensionContributionError extends Error {
  constructor(
    readonly status: number,
    readonly userMessage: string
  ) {
    super(userMessage);
    this.name = 'PensionContributionError';
  }
}

/** The document's data when it exists and belongs to `ownerId`. */
function ownedData<T>(snap: DocumentSnapshot | undefined, ownerId: string): T | undefined {
  const data = snap?.exists ? snap.data() : undefined;
  return data?.userId === ownerId ? (data as T) : undefined;
}

/**
 * The fund must be a `pensionFund` priced at 1: a contribution is added to `quantity`, which is the fund's value only at
 * that price. On a fund priced 29.800 with quantity 1, a payment of 200 would show almost 6 million. A type change in
 * the asset form can leave one in that shape.
 */
function assertFundValueLivesInQuantity(fund: Asset | undefined): asserts fund is Asset {
  if (!fund) throw new PensionContributionError(404, 'Il fondo pensione non è stato trovato.');
  if (fund.type !== 'pensionFund') {
    throw new PensionContributionError(422, 'Un versamento può essere registrato solo su un asset di tipo «Fondo Pensione».');
  }
  if (fund.currentPrice !== 1) {
    throw new PensionContributionError(
      422,
      `Il fondo «${fund.name}» ha un prezzo unitario di ${fund.currentPrice} invece di 1, quindi il suo valore non è ` +
        'tutto nel campo «Valore attuale». Registrare un versamento ne moltiplicherebbe il valore: correggi il fondo in ' +
        'Patrimonio prima di continuare.'
    );
  }
}

/** Debiting anything but a cash account would subtract euros from a share count. */
function assertCashAccount(account: Asset | undefined): asserts account is Asset {
  if (!account) throw new PensionContributionError(404, 'Il conto di origine non è stato trovato.');
  if (account.assetClass !== 'cash' || account.type !== 'cash') {
    throw new PensionContributionError(422, 'Un versamento volontario può partire solo da un conto.');
  }
}

/**
 * Deduction follows the day the money is paid, so the tax year is that day's. Only a payroll payment across the year
 * end can differ, by one.
 */
function resolveTaxYear(input: PensionContributionInput): number {
  const year = getItalyYear(input.date);
  if (input.taxYear === undefined) return year;
  if (Math.abs(input.taxYear - year) > 1) {
    throw new PensionContributionError(422, `L’anno fiscale ${input.taxYear} non è compatibile con un versamento del ${year}.`);
  }
  return input.taxYear;
}

/** Record a contribution and move its money. Returns the new contribution's id. */
export async function recordPensionContribution(ownerId: string, input: PensionContributionInput): Promise<string> {
  const taxYear = resolveTaxYear(input);
  // To the cent once, before any document takes it: rounded one by one, fund and account would drift apart by a cent.
  const amount = roundToCents(input.amount);
  if (amount <= 0) throw new PensionContributionError(422, 'L’importo del versamento deve essere di almeno un centesimo.');
  const accountId = input.source === 'voluntary' ? input.sourceCashAssetId : undefined;

  const assets = adminDb.collection(ASSETS_COLLECTION);
  const categories = adminDb.collection(CATEGORIES_COLLECTION);
  const contributionRef = adminDb.collection(PENSION_CONTRIBUTIONS_COLLECTION).doc();
  const transferRef = accountId ? adminDb.collection(EXPENSES_COLLECTION).doc() : undefined;
  const newCategoryRef = categories.doc();

  await adminDb.runTransaction(async (tx) => {
    // ALL reads before ANY write.
    const fundRef = assets.doc(input.assetId);
    const accountRef = accountId ? assets.doc(accountId) : undefined;
    const [fundSnap, accountSnap, transferCategories] = await Promise.all([
      tx.get(fundRef),
      accountRef ? tx.get(accountRef) : undefined,
      accountRef ? tx.get(categories.where('userId', '==', ownerId).where('type', '==', 'transfer')) : undefined,
    ]);
    const fund = ownedData<Asset>(fundSnap, ownerId);
    assertFundValueLivesInQuantity(fund);

    const now = FieldValue.serverTimestamp();
    if (accountRef && transferRef) {
      const account = ownedData<Asset>(accountSnap, ownerId);
      assertCashAccount(account);

      // The first by name, as the expense form picks it. Its current name: the owner may have renamed it.
      const [category] = (transferCategories?.docs ?? [])
        .map((snap) => ({ id: snap.id, name: snap.data().name as string }))
        .sort((a, b) => a.name.localeCompare(b.name, 'it'));
      if (!category) {
        tx.set(newCategoryRef, {
          userId: ownerId,
          name: DEFAULT_TRANSFER_CATEGORY_NAME,
          type: 'transfer',
          icon: 'ArrowLeftRight',
          subCategories: [],
          createdAt: now,
          updatedAt: now,
        });
      }
      // Its shape is `buildSingleExpenseDoc`'s (lib/services/expenseService.ts), with no `balancePending`: applied.
      tx.set(transferRef, {
        userId: ownerId,
        type: 'transfer',
        categoryId: category?.id ?? newCategoryRef.id,
        categoryName: category?.name ?? DEFAULT_TRANSFER_CATEGORY_NAME,
        amount,
        currency: 'EUR',
        date: Timestamp.fromDate(input.date),
        notes: input.notes ?? DEFAULT_VOLUNTARY_TRANSFER_NOTE,
        isRecurring: false,
        linkedCashAssetId: accountRef.id,
        transferCashAssetId: fundRef.id,
        createdAt: now,
        updatedAt: now,
      });
      tx.update(accountRef, { quantity: roundToCents(account.quantity - amount), updatedAt: now });
    }

    tx.update(fundRef, { quantity: roundToCents(fund.quantity + amount), updatedAt: now });
    tx.set(
      contributionRef,
      removeUndefinedDeep({
        userId: ownerId,
        assetId: input.assetId,
        source: input.source,
        amount,
        date: Timestamp.fromDate(input.date),
        taxYear,
        deductible: isDeductibleSource(input.source),
        notes: input.notes,
        linkedExpenseId: transferRef?.id,
        sourceCashAssetId: accountId,
        createdAt: now,
      })
    );
  });

  await invalidateDashboardOverviewSummaryServer(ownerId, 'pension_contribution_recorded');
  if (transferRef) await rebuildExpenseTotalsForDates(ownerId, [input.date], 'pension_contribution_recorded');
  return contributionRef.id;
}

/** The account a stored contribution belongs to, or `undefined` when it does not exist. */
export async function getPensionContributionOwner(contributionId: string): Promise<string | undefined> {
  const snap = await adminDb.collection(PENSION_CONTRIBUTIONS_COLLECTION).doc(contributionId).get();
  return snap.exists ? (snap.data()?.userId as string | undefined) : undefined;
}

/**
 * Delete a contribution and give back what it moved: the exact mirror of the record. A fund, an account or a transfer
 * row that is gone, or belongs to another account, is skipped, and the others are reversed: the contribution must
 * always be removable. For the same reason there is no check on the fund's price, so the owner can undo out of a fund
 * in the wrong shape.
 */
export async function deletePensionContribution(ownerId: string, contributionId: string): Promise<void> {
  const assets = adminDb.collection(ASSETS_COLLECTION);
  const contributionRef = adminDb.collection(PENSION_CONTRIBUTIONS_COLLECTION).doc(contributionId);

  const transferDate = await adminDb.runTransaction(async (tx) => {
    const contribution = ownedData<PensionContribution>(await tx.get(contributionRef), ownerId);
    // Another tab got there first: giving the money back again would move it twice.
    if (!contribution) throw new PensionContributionError(404, 'Il versamento è già stato eliminato.');

    const amount = Math.abs(contribution.amount);
    const isVoluntary = contribution.source === 'voluntary';
    const legs = [
      { id: contribution.assetId, delta: -amount },
      ...(isVoluntary && contribution.sourceCashAssetId ? [{ id: contribution.sourceCashAssetId, delta: amount }] : []),
    ];
    const transferId = isVoluntary ? contribution.linkedExpenseId : undefined;
    const [transferSnap, ...assetSnaps] = await Promise.all([
      transferId ? tx.get(adminDb.collection(EXPENSES_COLLECTION).doc(transferId)) : undefined,
      ...legs.map(({ id }) => tx.get(assets.doc(id))),
    ]);

    legs.forEach(({ id, delta }, index) => {
      const asset = ownedData<Asset>(assetSnaps[index], ownerId);
      if (!asset) {
        console.warn('[pensionContributionUseCase] Nothing to give back to a missing asset', { contributionId, assetId: id });
        return;
      }
      tx.update(assets.doc(id), { quantity: roundToCents(asset.quantity + delta), updatedAt: FieldValue.serverTimestamp() });
    });
    const transfer = ownedData<{ date: Timestamp }>(transferSnap, ownerId);
    if (transfer && transferSnap) tx.delete(transferSnap.ref);
    tx.delete(contributionRef);
    return transfer ? transfer.date.toDate() : undefined;
  });

  await invalidateDashboardOverviewSummaryServer(ownerId, 'pension_contribution_deleted');
  if (transferDate) await rebuildExpenseTotalsForDates(ownerId, [transferDate], 'pension_contribution_deleted');
}
