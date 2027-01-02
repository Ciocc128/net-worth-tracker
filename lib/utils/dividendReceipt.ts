/**
 * A stored dividend as a `DividendReceipt`: one mapping for the client reader, the email and the server action that links
 * a payment to an income. SDK-free: a Timestamp of either SDK is read by its shape.
 */
import type { MatchableReceipt } from '@/lib/utils/incomeMatching';
import type { DividendReceipt } from '@/lib/utils/performanceAttribution';

/** The documents of a dividends query as receipts (also `instrumentFiguresService`, one instrument from the server). */
export function dividendReceiptsFromDocs(docs: readonly { id: string; data(): Record<string, unknown> | undefined }[]): MatchableReceipt[] {
  const receipts: MatchableReceipt[] = [];
  for (const doc of docs) {
    const data = doc.data() ?? {};
    const paymentDate = (data.paymentDate as { toDate?: () => unknown } | undefined)?.toDate?.();
    if (!(paymentDate instanceof Date)) continue;
    receipts.push({ ...toDividendReceipt(data, paymentDate), id: doc.id });
  }
  return receipts;
}

const optionalNumber = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);

/**
 * A dividend document's fields as a receipt. (The server's `Dividend` from the Admin reader is
 * already a `DividendReceipt` by shape: the periodic email passes it as is.)
 *
 * @param data - The document's fields (client or Admin SDK)
 * @param paymentDate - Its payment date, already converted
 */
function toDividendReceipt(data: Record<string, unknown>, paymentDate: Date): DividendReceipt {
  return {
    assetId: data.assetId as string,
    paymentDate,
    netAmount: Number(data.netAmount ?? 0),
    netAmountEur: optionalNumber(data.netAmountEur),
    grossAmount: optionalNumber(data.grossAmount),
    grossAmountEur: optionalNumber(data.grossAmountEur),
    taxAmount: optionalNumber(data.taxAmount),
    taxAmountEur: optionalNumber(data.taxAmountEur),
    expenseId: typeof data.expenseId === 'string' && data.expenseId !== '' ? data.expenseId : undefined,
    matchedExpenseId: typeof data.matchedExpenseId === 'string' && data.matchedExpenseId !== '' ? data.matchedExpenseId : undefined,
    distinctIncomeReviews: data.distinctIncomeReviews && typeof data.distinctIncomeReviews === 'object' ? (data.distinctIncomeReviews as DividendReceipt['distinctIncomeReviews']) : undefined,
    assetName: typeof data.assetName === 'string' ? data.assetName : undefined,
    dividendType: data.dividendType as DividendReceipt['dividendType'],
    currency: typeof data.currency === 'string' && data.currency !== '' ? data.currency : undefined,
    exchangeRate: optionalNumber(data.exchangeRate),
  };
}
