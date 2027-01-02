import 'server-only';

import { adminDb } from '@/lib/firebase/admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { Dividend, DividendFormData } from '@/types/dividend';
import { convertMultipleToEur, getExchangeRateToEur } from './currencyConversionService';
import { removeUndefinedDeep as removeUndefinedFields } from '@/lib/utils/firestoreData';
import { toDate } from '@/lib/utils/dateHelpers';
import { rebuildExpenseTotalsForDates } from '@/lib/server/expenseTotals';

const DIVIDENDS_COLLECTION = 'dividends';

/**
 * Get all dividends for a specific user
 * Sorted by payment date (most recent first)
 */
export async function getAllDividends(userId: string): Promise<Dividend[]> {
  try {
    console.log('[dividendService] getAllDividends called for userId:', userId);
    const querySnapshot = await adminDb
      .collection(DIVIDENDS_COLLECTION)
      .where('userId', '==', userId)
      .orderBy('paymentDate', 'desc')
      .get();

    console.log('[dividendService] Query successful, docs count:', querySnapshot.size);

    const dividends = querySnapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
      exDate: doc.data().exDate?.toDate() || new Date(),
      paymentDate: doc.data().paymentDate?.toDate() || new Date(),
      createdAt: doc.data().createdAt?.toDate() || new Date(),
      updatedAt: doc.data().updatedAt?.toDate() || new Date(),
    })) as Dividend[];

    console.log('[dividendService] Returning', dividends.length, 'dividends');
    return dividends;
  } catch (error) {
    console.error('[dividendService] Error getting dividends:', error);
    console.error('[dividendService] Error details:', {
      name: (error as Error).name,
      message: (error as Error).message,
      stack: (error as Error).stack,
    });
    throw error;
  }
}

/**
 * Get dividends for a specific asset
 * Sorted by payment date (most recent first)
 */
export async function getDividendsByAsset(
  userId: string,
  assetId: string
): Promise<Dividend[]> {
  try {
    const querySnapshot = await adminDb
      .collection(DIVIDENDS_COLLECTION)
      .where('userId', '==', userId)
      .where('assetId', '==', assetId)
      .orderBy('paymentDate', 'desc')
      .get();

    const dividends = querySnapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
      exDate: doc.data().exDate?.toDate() || new Date(),
      paymentDate: doc.data().paymentDate?.toDate() || new Date(),
      createdAt: doc.data().createdAt?.toDate() || new Date(),
      updatedAt: doc.data().updatedAt?.toDate() || new Date(),
    })) as Dividend[];

    return dividends;
  } catch (error) {
    console.error('Error getting dividends by asset:', error);
    throw new Error('Failed to fetch dividends by asset');
  }
}

/**
 * Get dividends in a date range
 * Sorted by payment date (most recent first)
 */
export async function getDividendsByDateRange(
  userId: string,
  startDate: Date,
  endDate: Date
): Promise<Dividend[]> {
  try {
    const querySnapshot = await adminDb
      .collection(DIVIDENDS_COLLECTION)
      .where('userId', '==', userId)
      .where('paymentDate', '>=', Timestamp.fromDate(startDate))
      .where('paymentDate', '<=', Timestamp.fromDate(endDate))
      .orderBy('paymentDate', 'desc')
      .get();

    const dividends = querySnapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
      exDate: doc.data().exDate?.toDate() || new Date(),
      paymentDate: doc.data().paymentDate?.toDate() || new Date(),
      createdAt: doc.data().createdAt?.toDate() || new Date(),
      updatedAt: doc.data().updatedAt?.toDate() || new Date(),
    })) as Dividend[];

    return dividends;
  } catch (error) {
    console.error('Error getting dividends by date range:', error);
    throw new Error('Failed to fetch dividends by date range');
  }
}

/**
 * Get a single dividend by ID
 */
export async function getDividendById(dividendId: string): Promise<Dividend | null> {
  try {
    const dividendDoc = await adminDb
      .collection(DIVIDENDS_COLLECTION)
      .doc(dividendId)
      .get();

    if (!dividendDoc.exists) {
      return null;
    }

    return {
      id: dividendDoc.id,
      ...dividendDoc.data(),
      exDate: dividendDoc.data()?.exDate?.toDate() || new Date(),
      paymentDate: dividendDoc.data()?.paymentDate?.toDate() || new Date(),
      createdAt: dividendDoc.data()?.createdAt?.toDate() || new Date(),
      updatedAt: dividendDoc.data()?.updatedAt?.toDate() || new Date(),
    } as Dividend;
  } catch (error) {
    console.error('Error getting dividend:', error);
    throw new Error('Failed to fetch dividend');
  }
}

/**
 * Compute a deterministic Firestore document ID for auto-generated dividends.
 * Format: {assetId}_{YYYY-MM-DD}_{dividendType}
 *
 * Using a deterministic ID makes concurrent writes idempotent: if the cron job
 * fires twice simultaneously, both writes target the same document ID and
 * last-write-wins produces exactly one document instead of two duplicates.
 *
 * Only used for isAutoGenerated=true dividends. Manual dividends use .add() (random ID).
 */
function buildDeterministicDividendId(assetId: string, exDate: Date, dividendType: string): string {
  const dateStr = exDate.toISOString().slice(0, 10); // "YYYY-MM-DD"
  return `${assetId}_${dateStr}_${dividendType}`;
}

/**
 * Create a new dividend
 *
 * Features:
 * - Automatically calculates netAmount if not provided (user convenience, avoids manual calculation errors)
 * - Converts amounts to EUR if currency is different (enables multi-currency portfolio analysis in EUR base)
 * - Continues without conversion on error (graceful degradation - better to save dividend without EUR data than fail completely)
 * - Auto-generated dividends use deterministic document IDs to prevent duplicates from concurrent cron runs
 *
 * @param userId - User ID
 * @param dividendData - Dividend form data
 * @param assetTicker - Asset ticker symbol
 * @param assetName - Asset display name
 * @param assetIsin - Optional ISIN code
 * @param isAutoGenerated - Whether dividend was auto-generated (e.g., from scraping)
 * @returns Created dividend ID
 */
export async function createDividend(
  userId: string,
  dividendData: DividendFormData,
  assetTicker: string,
  assetName: string,
  assetIsin?: string,
  isAutoGenerated: boolean = false
): Promise<string> {
  try {
    const now = new Date();

    // Auto-calculate netAmount if not already set
    // User convenience: avoid manual calculation errors (gross - tax = net)
    const netAmount = dividendData.netAmount || (dividendData.grossAmount - dividendData.taxAmount);

    // Convert dates to Date objects if they're strings
    const exDate = dividendData.exDate instanceof Date
      ? dividendData.exDate
      : new Date(dividendData.exDate);
    const paymentDate = dividendData.paymentDate instanceof Date
      ? dividendData.paymentDate
      : new Date(dividendData.paymentDate);

    // Currency conversion to EUR
    // Convert foreign currency dividends to EUR to enable unified multi-currency analysis
    // All stats, charts, and reports use EUR as the base currency
    let grossAmountEur: number | undefined;
    let taxAmountEur: number | undefined;
    let netAmountEur: number | undefined;
    let exchangeRate: number | undefined;

    if (dividendData.currency.toUpperCase() !== 'EUR') {
      try {
        // Get exchange rate
        exchangeRate = await getExchangeRateToEur(dividendData.currency);

        // Convert all amounts at once for efficiency
        const [convertedGross, convertedTax, convertedNet] = await convertMultipleToEur(
          [dividendData.grossAmount, dividendData.taxAmount, netAmount],
          dividendData.currency
        );

        grossAmountEur = convertedGross;
        taxAmountEur = convertedTax;
        netAmountEur = convertedNet;

        console.log(`[dividendService] Converted dividend from ${dividendData.currency} to EUR using rate ${exchangeRate}`);
      } catch (conversionError) {
        console.error('[dividendService] Currency conversion failed:', conversionError);
        // Graceful degradation: Continue without conversion - EUR fields remain undefined
        // Better to save dividend without EUR data than fail the entire operation
      }
    }

    const cleanedData = removeUndefinedFields({
      userId,
      assetId: dividendData.assetId,
      assetTicker,
      assetName,
      assetIsin,
      exDate: Timestamp.fromDate(exDate),
      paymentDate: Timestamp.fromDate(paymentDate),
      dividendPerShare: dividendData.dividendPerShare,
      quantity: dividendData.quantity,
      grossAmount: dividendData.grossAmount,
      taxAmount: dividendData.taxAmount,
      netAmount,
      currency: dividendData.currency,
      dividendType: dividendData.dividendType,
      notes: dividendData.notes,
      isAutoGenerated,
      // Provisional flag for inflation-linked coupons still awaiting their announced FOI rate.
      // Stripped by removeUndefinedFields for manual/equity dividends (always undefined there).
      isProvisional: dividendData.isProvisional,
      // Historical cost basis snapshot: asset.averageCost at time of dividend creation.
      // Undefined for dividends created before this field was introduced.
      costPerShare: dividendData.costPerShare,
      // Currency conversion fields (only if currency !== EUR)
      grossAmountEur,
      taxAmountEur,
      netAmountEur,
      exchangeRate,
      createdAt: now,
      updatedAt: now,
    });

    let docId: string;
    if (isAutoGenerated) {
      // Deterministic ID makes concurrent writes idempotent.
      // .set() on an existing doc is last-write-wins — safe since
      // concurrent writes produce identical data.
      docId = buildDeterministicDividendId(
        dividendData.assetId,
        exDate,
        dividendData.dividendType
      );
      const ref = adminDb.collection(DIVIDENDS_COLLECTION).doc(docId);
      await adminDb.runTransaction(async (tx) => {
        // A payment the owner linked to an income is kept whole: without its link the cron would credit it again.
        if ((await tx.get(ref)).data()?.matchedExpenseId) return;
        tx.set(ref, cleanedData);
      });
    } else {
      // Manual dividends: preserve random ID behaviour
      const docRef = await adminDb.collection(DIVIDENDS_COLLECTION).add(cleanedData);
      docId = docRef.id;
    }

    return docId;
  } catch (error) {
    console.error('Error creating dividend:', error);
    throw new Error('Failed to create dividend');
  }
}

/** A payment moved to a currency with no rate to convert it: it cannot be saved with the old euros beside it. */
export class ExchangeRateUnavailableError extends Error {
  /** Italian, for the reader: the route forwards it. */
  readonly userMessage = 'Cambio non disponibile: il pagamento non è stato modificato. Riprova più tardi.';

  constructor() {
    super('No exchange rate for the new currency');
    this.name = 'ExchangeRateUnavailableError';
  }
}

/** The four fields that say a foreign payment in euro. They change together or not at all. */
const euroFieldsAt = (amounts: { grossAmount?: number; taxAmount?: number; netAmount?: number }, rate: number) => ({
  grossAmountEur: amounts.grossAmount === undefined ? undefined : amounts.grossAmount * rate,
  taxAmountEur: amounts.taxAmount === undefined ? undefined : amounts.taxAmount * rate,
  netAmountEur: amounts.netAmount === undefined ? undefined : amounts.netAmount * rate,
  exchangeRate: rate,
});

/** Admin delete sentinels: `undefined` would be dropped by the clean and leave the old euros in place. */
const deletedEuroFields = () => ({
  grossAmountEur: FieldValue.delete(),
  taxAmountEur: FieldValue.delete(),
  netAmountEur: FieldValue.delete(),
  exchangeRate: FieldValue.delete(),
});

type Money = Partial<Pick<Dividend, 'currency' | 'grossAmount' | 'taxAmount' | 'netAmount'>>;

/** The amounts moved under a request that changes only some of them: the two halves would not describe one payment. */
export class DividendConflictError extends Error {
  /** Italian, for the reader: the route forwards it. */
  readonly userMessage = 'Il pagamento è stato modificato nel frattempo: riaprilo e ripeti la correzione.';

  constructor() {
    super('The dividend amounts changed under a partial update');
    this.name = 'DividendConflictError';
  }
}

/** A payment already credited in one currency cannot become another one: the account would add up two currencies. */
export class DividendCurrencyError extends Error {
  /** Italian, for the reader: the route forwards it. */
  readonly userMessage: string;

  constructor(credited: string) {
    super('The credited currency cannot follow the correction');
    this.name = 'DividendCurrencyError';
    this.userMessage = `Il pagamento è già stato accreditato in ${credited}: per cambiare valuta eliminalo e registralo di nuovo.`;
  }
}

/** Thrown inside `runWithRates` to leave the transaction and fetch a rate. Never seen outside it. */
class RateNeeded extends Error {
  constructor(readonly currency: string) {
    super(`Rate needed for ${currency}`);
  }
}

/** The rate to EUR of a currency, null when the provider has none. */
export type RateOf = (currency: string) => number | null;

/**
 * A transaction that may need an exchange rate. The provider is asked BETWEEN two runs, never inside one: a slow answer
 * must neither hold the documents locked nor let a conversion be written on amounts read before it (REN5 review, B4).
 *
 * @param body - Runs again from its first read whenever a rate it asked for has arrived
 */
export async function runWithRates<T>(body: (tx: FirebaseFirestore.Transaction, rateOf: RateOf) => Promise<T>): Promise<T> {
  const rates = new Map<string, number | null>();
  const rateOf: RateOf = (currency) => {
    const rate = rates.get(currency);
    if (rate === undefined) throw new RateNeeded(currency);
    return rate;
  };
  // Each extra run follows a new currency: more than two means someone keeps changing it.
  for (let run = 0; run < 3; run++) {
    try {
      return await adminDb.runTransaction((tx) => body(tx, rateOf));
    } catch (error) {
      if (!(error instanceof RateNeeded)) throw error;
      rates.set(
        error.currency,
        await getExchangeRateToEur(error.currency).catch((conversionError) => {
          console.error('[dividendService] Currency conversion failed during update:', conversionError);
          return null;
        }),
      );
    }
  }
  throw new Error('The currency of the dividend kept changing');
}

/**
 * The money fields an update must write (REN5, doc/rendimenti-review/ren5.md § 2.5): the net follows a gross or a tax
 * changed without it, and no save leaves the euros of an older amount or currency beside the new one. Without a
 * rate the stored one serves, because the cron and the update after a trade come through here too and must not stop;
 * only a change of currency has none to use.
 *
 * @throws {ExchangeRateUnavailableError} when the currency changes and there is no rate for the new one
 */
export function resolveMoneyFields(stored: Partial<Dividend>, updates: Money, rateOf: RateOf) {
  const grossAmount = updates.grossAmount ?? stored.grossAmount;
  const taxAmount = updates.taxAmount ?? stored.taxAmount;
  const movesNet = (updates.grossAmount !== undefined || updates.taxAmount !== undefined) && !updates.netAmount;
  const netAmount =
    movesNet && grossAmount !== undefined && taxAmount !== undefined ? grossAmount - taxAmount : (updates.netAmount ?? stored.netAmount);

  const currency = (updates.currency ?? stored.currency)?.toUpperCase();
  if (!currency) return { netAmount };
  if (currency === 'EUR') return { netAmount, ...deletedEuroFields() };

  const rate = rateOf(currency);
  if (rate === null && stored.currency?.toUpperCase() !== currency) throw new ExchangeRateUnavailableError();
  const usable = rate ?? stored.exchangeRate;
  return { netAmount, ...(usable ? euroFieldsAt({ grossAmount, taxAmount, netAmount }, usable) : deletedEuroFields()) };
}

const MONEY_FIELDS = ['currency', 'grossAmount', 'taxAmount', 'netAmount'] as const;

/**
 * What must change together with a dividend, in its own transaction. It receives the dividend as it will be once
 * saved, does its reads, and returns its writes: Firestore wants every read before the first write.
 */
export type DividendCompanion = (tx: FirebaseFirestore.Transaction, saved: Dividend) => Promise<() => void>;

/** The document after `patch`, where the Admin delete sentinel removes the field. */
function patched(stored: Partial<Dividend>, patch: Record<string, unknown>): Record<string, unknown> {
  const isDeleted = (value: unknown) => value instanceof FieldValue && value.isEqual(FieldValue.delete());
  return Object.fromEntries(Object.entries({ ...stored, ...patch }).filter(([, value]) => !isDeleted(value)));
}

/**
 * Update an existing dividend. Its net and its euro amounts follow the amounts and the currency
 * (`resolveMoneyFields`), on the document as it stands when the update is written.
 *
 * @param basedOn - The payment as the caller read it, when it decided on it: a partial change of the amounts is refused
 *   if they have moved since THAT read, not only since the one made here
 * @param companion - What is written in the same transaction, on the dividend as saved
 * @throws {ExchangeRateUnavailableError} when the currency changes and there is no rate for the new one
 * @throws {DividendConflictError} when a partial change of the amounts meets another one
 */
export async function updateDividend(
  dividendId: string,
  // expenseId is not a form field: only the income sync writes it, to link (or unlink)
  // the expense row it created for this dividend. Passing the key with `undefined` is
  // the unlink — see the delete sentinel below; omitting the key leaves the link alone.
  updates: Partial<DividendFormData> & Pick<Dividend, 'expenseId' | 'manuallyEdited'>,
  basedOn?: Money,
  companion?: DividendCompanion
): Promise<void> {
  try {
    // Convert dates to Date objects if they're strings, then to Timestamps
    const exDate = updates.exDate
      ? (updates.exDate instanceof Date ? updates.exDate : new Date(updates.exDate))
      : undefined;
    const paymentDate = updates.paymentDate
      ? (updates.paymentDate instanceof Date ? updates.paymentDate : new Date(updates.paymentDate))
      : undefined;

    // A present-but-undefined `expenseId` is the unlink request. `removeUndefinedFields` would
    // drop the key and the stale link would survive the write, so it becomes the Admin delete
    // sentinel — a class instance the deep clean keeps. The `in` guard is what keeps a partial
    // caller (the PATCH route, a price refresh) that simply omits the field from wiping it.
    const expenseIdUpdate =
      'expenseId' in updates && updates.expenseId === undefined ? { expenseId: FieldValue.delete() } : {};

    const cleanedUpdates = removeUndefinedFields({
      ...updates,
      ...expenseIdUpdate,
      exDate: exDate ? Timestamp.fromDate(exDate) : undefined,
      paymentDate: paymentDate ? Timestamp.fromDate(paymentDate) : undefined,
      updatedAt: new Date(),
    });

    const ref = adminDb.collection(DIVIDENDS_COLLECTION).doc(dividendId);
    const movesMoney = MONEY_FIELDS.some((field) => updates[field] !== undefined);
    if (!movesMoney && !companion) {
      await ref.update(cleanedUpdates);
      return;
    }

    // Gross, tax and currency together say the whole payment; anything less leans on what was stored.
    const isPartial = movesMoney && [updates.currency, updates.grossAmount, updates.taxAmount].some((value) => value === undefined);
    const moneyOf = (payment: Money) => JSON.stringify(MONEY_FIELDS.map((field) => payment[field] ?? null));
    let firstRead = basedOn && moneyOf(basedOn);
    await runWithRates(async (tx, rateOf) => {
      const stored = (await tx.get(ref)).data() as Partial<Dividend> | undefined;
      if (!stored) throw new Error('Dividend not found');
      const money = moneyOf(stored);
      firstRead ??= money;
      if (isPartial && money !== firstRead) throw new DividendConflictError();
      const patch = {
        ...cleanedUpdates,
        ...(movesMoney ? removeUndefinedFields(resolveMoneyFields(stored, updates, rateOf)) : {}),
      };
      const writeCompanion = await companion?.(tx, { ...patched(stored, patch), id: dividendId } as Dividend);
      tx.update(ref, patch);
      writeCompanion?.();
    });
  } catch (error) {
    if (error instanceof ExchangeRateUnavailableError || error instanceof DividendConflictError || error instanceof DividendCurrencyError) throw error;
    console.error('Error updating dividend:', error);
    throw new Error('Failed to update dividend');
  }
}

/**
 * Delete a dividend
 */
export async function deleteDividend(dividendId: string): Promise<void> {
  try {
    await adminDb
      .collection(DIVIDENDS_COLLECTION)
      .doc(dividendId)
      .delete();
  } catch (error) {
    console.error('Error deleting dividend:', error);
    throw new Error('Failed to delete dividend');
  }
}

/**
 * Check if a dividend already exists for an asset on a specific ex-date
 *
 * Uses same-day range logic (00:00:00 to 23:59:59) to match dividends with the same ex-date,
 * even if the exact timestamp differs slightly. This prevents duplicate imports from scraping.
 *
 * @param userId - User ID
 * @param assetId - Asset ID
 * @param exDate - Ex-dividend date to check
 * @returns True if duplicate exists, false otherwise
 */
export async function isDuplicateDividend(
  userId: string,
  assetId: string,
  exDate: Date
): Promise<boolean> {
  try {
    // Create date range for the same day (start of day to end of day)
    // This accounts for timezone differences and inexact timestamps from scrapers
    const startOfDay = new Date(exDate);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(exDate);
    endOfDay.setHours(23, 59, 59, 999);

    const querySnapshot = await adminDb
      .collection(DIVIDENDS_COLLECTION)
      .where('userId', '==', userId)
      .where('assetId', '==', assetId)
      .where('exDate', '>=', Timestamp.fromDate(startOfDay))
      .where('exDate', '<=', Timestamp.fromDate(endOfDay))
      .get();

    return !querySnapshot.empty;
  } catch (error) {
    console.error('Error checking duplicate dividend:', error);
    throw new Error('Failed to check duplicate dividend');
  }
}

/**
 * Delete all upcoming auto-generated coupon dividends for an asset.
 *
 * Used before generating a new next-coupon entry when bond details change
 * (e.g., rate update, quantity change, frequency change).
 *
 * Why: We store only the "next" coupon per bond. On any asset update,
 * we delete the old upcoming coupon and regenerate with new parameters.
 *
 * Side effect: any cashflow expense linked to a deleted coupon (expenseId) is
 * removed in the same batch, so re-saving a bond never leaves orphan expenses
 * behind (which would surface as duplicate "Dividendo …" entries in Cashflow).
 *
 * @param userId - User ID (security filter)
 * @param assetId - Asset ID to clean up coupons for
 */
export async function deleteUpcomingCouponsForAsset(
  userId: string,
  assetId: string
): Promise<void> {
  const now = new Date();
  now.setHours(0, 0, 0, 0);

  const querySnapshot = await adminDb
    .collection(DIVIDENDS_COLLECTION)
    .where('userId', '==', userId)
    .where('assetId', '==', assetId)
    .where('dividendType', '==', 'coupon')
    .where('isAutoGenerated', '==', true)
    .where('paymentDate', '>=', Timestamp.fromDate(now))
    .get();

  if (querySnapshot.empty) return;

  const batch = adminDb.batch();
  const removedRowDates: Date[] = [];
  querySnapshot.docs.forEach(doc => {
    // The owner linked it to an income typed by hand: it was paid, and deleting it would forget the answer.
    if (doc.data().matchedExpenseId) return;
    const expenseId = doc.data().expenseId as string | undefined;
    if (expenseId) {
      batch.delete(adminDb.collection('expenses').doc(expenseId));
      removedRowDates.push(toDate(doc.data().paymentDate));
    }
    batch.delete(doc.ref);
  });
  await batch.commit();
  // The rows were in the months ahead, which the monthly totals hold too (doc/totali-mensili § 4.2).
  await rebuildExpenseTotalsForDates(userId, removedRowDates, 'upcoming_payouts_deleted');
}

/**
 * Deletes all auto-generated finalPremium dividends for an asset.
 * Called before regenerating the final premium when bond details change.
 * No date filter: there is at most one finalPremium per asset.
 *
 * Side effect: any cashflow expense linked to a deleted premium (expenseId) is
 * removed in the same batch, mirroring deleteUpcomingCouponsForAsset.
 */
export async function deleteUpcomingFinalPremiumForAsset(
  userId: string,
  assetId: string
): Promise<void> {
  const querySnapshot = await adminDb
    .collection(DIVIDENDS_COLLECTION)
    .where('userId', '==', userId)
    .where('assetId', '==', assetId)
    .where('dividendType', '==', 'finalPremium')
    .where('isAutoGenerated', '==', true)
    .get();

  if (querySnapshot.empty) return;

  const batch = adminDb.batch();
  const removedRowDates: Date[] = [];
  querySnapshot.docs.forEach(doc => {
    // The owner linked it to an income typed by hand: it was paid, and deleting it would forget the answer.
    if (doc.data().matchedExpenseId) return;
    const expenseId = doc.data().expenseId as string | undefined;
    if (expenseId) {
      batch.delete(adminDb.collection('expenses').doc(expenseId));
      removedRowDates.push(toDate(doc.data().paymentDate));
    }
    batch.delete(doc.ref);
  });
  await batch.commit();
  // The rows were in the months ahead, which the monthly totals hold too (doc/totali-mensili § 4.2).
  await rebuildExpenseTotalsForDates(userId, removedRowDates, 'upcoming_payouts_deleted');
}
