import 'server-only';

import { adminDb } from '@/lib/firebase/admin';
import {
  createDividend,
  getDividendsByAsset,
  resolveMoneyFields,
  runWithRates,
} from '@/lib/services/dividendService';
import { getAssetTransactionsForAssetAdmin } from '@/lib/server/assetAdminRepository';
import { buildCouponDividendData, buildFinalPremiumDividendData } from '@/lib/utils/couponRecord';
import { getNextCouponDate, hasCouponPayments } from '@/lib/utils/couponUtils';
import { getItalyDateIso, toDate } from '@/lib/utils/dateHelpers';
import { removeUndefinedDeep } from '@/lib/utils/firestoreData';
import {
  isOpenPayment,
  planPaymentRecalculation,
  type PaymentRecalculation,
} from '@/lib/utils/dividendEntitlement';
import type { Asset } from '@/types/assets';
import type { Dividend } from '@/types/dividend';

/**
 * Bring one app-generated payment to the quantity the ledger entitles it to, and say what was done. Dates, per-share
 * amount and notes do not change (doc/dividendi-quantita RQ7.3).
 *
 * Payment, instrument and ledger are read in the transaction that writes: with a plan made beforehand, of two trades
 * saved together the slower one put back the payment of the ledger before the other (REN5 review, B5). A payment paid
 * or corrected by hand meanwhile is left alone.
 */
export async function recalculateOpenPayment(input: {
  ownerId: string;
  assetId: string;
  dividendId: string;
  now: Date;
}): Promise<PaymentRecalculation['kind']> {
  const { ownerId, assetId, dividendId, now } = input;
  const paymentRef = adminDb.collection('dividends').doc(dividendId);
  const assetRef = adminDb.collection('assets').doc(assetId);

  return runWithRates(async (tx, rateOf) => {
    const [paymentDoc, assetDoc, transactions] = await Promise.all([
      tx.get(paymentRef),
      tx.get(assetRef),
      getAssetTransactionsForAssetAdmin(ownerId, assetId, tx),
    ]);
    const payment = paymentDoc.data() as Dividend | undefined;
    const asset = assetDoc.data() as Asset | undefined;
    if (!payment || !asset || payment.expenseId || payment.matchedExpenseId || payment.manuallyEdited === true) return 'unchanged';

    const dividend = { ...payment, exDate: toDate(payment.exDate), paymentDate: toDate(payment.paymentDate) };
    const plan = planPaymentRecalculation({ dividend, asset, transactions, now });
    if (plan.kind === 'delete') tx.delete(paymentRef);
    if (plan.kind === 'update') {
      const { quantity, grossAmount, taxAmount, netAmount } = plan;
      const amounts = { grossAmount, taxAmount, netAmount };
      const money = removeUndefinedDeep(resolveMoneyFields(payment, amounts, rateOf));
      tx.update(paymentRef, { quantity, ...amounts, ...money, updatedAt: new Date() });
    }
    return plan.kind;
  });
}

/**
 * RQ7: after a ledger operation, every OPEN payment of the instrument follows the ledger again,
 * and a bond that has none gets its next coupon and final premium (the «sell everything, buy
 * again» case). Called after the trade's transaction committed; the caller treats a failure as
 * non-critical (RQ8) — the cron re-checks on the payment day (RQ9).
 */
export async function syncOpenPaymentsForAsset(
  ownerId: string,
  assetId: string,
  now: Date = new Date()
): Promise<{ updated: number; deleted: number; created: number }> {
  const result = { updated: 0, deleted: 0, created: 0 };

  const assetDoc = await adminDb.collection('assets').doc(assetId).get();
  if (!assetDoc.exists) return result;
  const asset = { ...(assetDoc.data() as Asset), id: assetDoc.id };
  if (asset.userId !== ownerId) return result;

  const follow = async (dividend: Dividend) =>
    isOpenPayment(dividend, now) ? recalculateOpenPayment({ ownerId, assetId, dividendId: dividend.id, now }) : 'unchanged';

  const remaining: Dividend[] = [];
  for (const dividend of await getDividendsByAsset(ownerId, assetId)) {
    const kind = await follow(dividend);
    if (kind === 'delete') result.deleted++;
    else remaining.push(dividend);
    if (kind === 'update') result.updated++;
  }

  result.created += await ensureBondPayments(ownerId, asset, remaining, now);
  // A new payment is written from the instrument as read above: another trade may have moved it since.
  if (result.created > 0) for (const dividend of await getDividendsByAsset(ownerId, assetId)) await follow(dividend);
  return result;
}

/**
 * A bond with units in hand keeps one open coupon and its final premium. Never overwrites: an id
 * that exists (paid, corrected by hand) is left alone.
 */
async function ensureBondPayments(
  ownerId: string,
  asset: Asset & { id: string },
  existing: Dividend[],
  now: Date
): Promise<number> {
  const bondDetails = asset.bondDetails;
  if (!bondDetails || asset.quantity <= 0) return 0;
  let created = 0;

  if (hasCouponPayments(bondDetails)) {
    const maturityDate = toDate(bondDetails.maturityDate);
    const nextDate = getNextCouponDate(toDate(bondDetails.issueDate), bondDetails.couponFrequency, maturityDate);
    const nextDay = nextDate ? getItalyDateIso(nextDate) : undefined;
    const alreadyThere = existing.some(
      (d) => d.dividendType === 'coupon' && getItalyDateIso(d.exDate) === nextDay
    );
    if (nextDate && !alreadyThere) {
      const data = buildCouponDividendData({
        assetId: asset.id,
        asset,
        bondDetails,
        paymentDate: nextDate,
        quantity: asset.quantity,
      });
      await createDividend(ownerId, data, asset.ticker, asset.name, asset.isin, true);
      created++;
    }
  }

  if (bondDetails.finalPremiumRate) {
    const maturityDate = toDate(bondDetails.maturityDate);
    const hasPremium = existing.some((d) => d.dividendType === 'finalPremium');
    if (maturityDate > now && !hasPremium) {
      const data = buildFinalPremiumDividendData({
        assetId: asset.id,
        asset,
        bondDetails,
        maturityDate,
        quantity: asset.quantity,
      });
      if (data) {
        await createDividend(ownerId, data, asset.ticker, asset.name, asset.isin, true);
        created++;
      }
    }
  }
  return created;
}
