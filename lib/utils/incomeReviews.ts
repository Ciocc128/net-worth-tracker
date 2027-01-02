/**
 * Which open questions touch the figures of a period — doc/rendimenti-review/ren1.md § 3.3 «Before confirmation».
 *
 * `findIncomeReviewCases` decides what is a question; here the rows are those the figures were measured on, the running
 * month's from its copy. A linked income that was deleted is not asked here: these rows are a window, and only the
 * Dividendi tab reads the live documents that can tell.
 */
import type { Expense } from '@/types/expenses';
import type { IncomeReviews } from '@/types/performance';
import { monthKeyOf } from '@/lib/utils/cashFlowMap';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import { findIncomeReviewCases, type IncomeReviewCase, type MatchableReceipt } from '@/lib/utils/incomeMatching';
import { payerInsideBase, uniqueReceipts, type ReturnFlowContext } from '@/lib/utils/returnFlows';

/**
 * @returns The questions of a window of months (`YYYY-MM`, both included), or undefined when there is nothing to say
 */
export function resolveIncomeReviews(expenses: Expense[], context: ReturnFlowContext, dividendCategoryId: string | undefined): (first: string, last: string) => IncomeReviews | undefined {
  const isStored = (receipt: { id?: string }): receipt is MatchableReceipt => !!receipt.id;
  const counted = uniqueReceipts(context.dividends).filter(isStored);
  const waiting = (context.waitingDividends ?? []).filter(isStored);
  const waitingIds = new Set(waiting.map((receipt) => receipt.id));
  const all = [...counted.filter((receipt) => !waitingIds.has(receipt.id)), ...waiting];
  // Answered already: the copy does not know it yet, and asking again would be noise.
  const incomesAnswered = (receipt: MatchableReceipt) => [receipt.savedMatchId, receipt.releasedMatchId].filter((id) => id !== undefined);
  const answered = all.filter((receipt) => incomesAnswered(receipt).length > 0);
  const answeredIncomes = new Set(answered.flatMap(incomesAnswered));
  // A payment moved to an income of a closed month: that link is read live, and can stop matching like any other.
  const isReadLive = (receipt: MatchableReceipt) => !!receipt.matchedExpenseId && receipt.matchedExpenseId !== receipt.releasedMatchId;
  const cases = findIncomeReviewCases({
    receipts: all.filter((receipt) => incomesAnswered(receipt).length === 0 || isReadLive(receipt)),
    incomes: expenses.filter((row) => !answeredIncomes.has(row.id)),
    dividendCategoryId,
  });
  const isInside = (row: Expense) => !(row.linkedCashAssetId && context.excludedAssetIds.includes(row.linkedCashAssetId));
  const incomeMonths = new Map(expenses.filter((row) => answeredIncomes.has(row.id)).map((row) => [row.id, monthKeyOf(row.date)]));

  return (first, last) => {
    const inWindow = (month: string | undefined) => month !== undefined && first <= month && month <= last;
    // A payment on a closed month counts right whatever the answer: what may be wrong is the income beside it. One that
    // waits is missing from its own month, and a link that no longer adds up is in doubt on both sides.
    const touches = (item: IncomeReviewCase<MatchableReceipt, Expense>) =>
      (item.income !== null && inWindow(monthKeyOf(item.income.date)) && (isInside(item.income) || item.kind === 'changed')) ||
      item.receipts.some((receipt) => (item.kind === 'changed' || waitingIds.has(receipt.id)) && inWindow(monthKeyOf(receipt.paymentDate)) && payerInsideBase(context, receipt));
    const open = cases.filter(touches);
    // The payment's own month changes too when the payment is of the copy: it may start, or stop, to count.
    const isCopied = (receipt: MatchableReceipt) => waitingIds.has(receipt.id) || (!!receipt.matchedExpenseId && receipt.matchedExpenseId === receipt.releasedMatchId);
    const isAwaitingSnapshot = answered.some((receipt) => incomesAnswered(receipt).some((id) => inWindow(incomeMonths.get(id))) || (isCopied(receipt) && inWindow(monthKeyOf(receipt.paymentDate))));
    if (open.length === 0 && !isAwaitingSnapshot) return undefined;

    const payment = open[0]?.receipts[0];
    return {
      incomeIds: open.map((item) => item.incomeId),
      ...(payment ? { first: { kind: open[0].kind, day: getItalyDateIso(payment.paymentDate), ...(payment.assetName ? { name: payment.assetName } : {}), ...(payment.dividendType ? { dividendType: payment.dividendType } : {}) } } : {}),
      ...(isAwaitingSnapshot ? { isAwaitingSnapshot } : {}),
    };
  };
}
