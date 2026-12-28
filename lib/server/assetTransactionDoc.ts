import 'server-only';
import type { DocumentData } from 'firebase-admin/firestore';
import { toDate } from '@/lib/utils/dateHelpers';
import type { AssetTransaction } from '@/types/assetTransactions';

/** Read a stored trade doc into the domain shape, normalizing Timestamp → Date at the boundary. */
export function docToAssetTransaction(id: string, data: DocumentData): AssetTransaction {
  return {
    id,
    userId: data.userId,
    assetId: data.assetId,
    type: data.type,
    date: toDate(data.date),
    quantity: data.quantity,
    pricePerUnit: data.pricePerUnit,
    priceEur: data.priceEur,
    fees: data.fees,
    linkedCashAssetId: data.linkedCashAssetId,
    settlementSkipped: data.settlementSkipped,
    feeExpenseId: data.feeExpenseId,
    withheldTaxEur: data.withheldTaxEur,
    isBaseline: data.isBaseline,
    indexationCoefficient: data.indexationCoefficient,
    note: data.note,
    planRef: data.planRef,
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };
}
