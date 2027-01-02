/**
 * Which income row typed by hand is the credit of which dividend or coupon — doc/rendimenti-review/ren1.md § 3.3
 * (D-REN54, D-REN96).
 *
 * A payment of the registry and the income somebody typed for it in the Cashflow are the same money, and nothing stored
 * says so. Here a pair is only PROPOSED, by category and month: amount and date never decide. The owner's answer is
 * stored on the dividend, either `matchedExpenseId` (the same money) or `distinctIncomeReviews` (two payments).
 *
 * One rule for every reader: the Dividendi tab and the confirmation dialog on the live documents, Rendimenti, the PDF
 * and the email on the rows they measure, the server on what its transaction reads. Pure and SDK-free.
 */

import type { DividendReceipt } from '@/lib/utils/performanceAttribution';
import type { Expense } from '@/types/expenses';
import { toCents } from '@/lib/utils/cents';
import { getItalyDateIso, toDate } from '@/lib/utils/dateHelpers';
import { hasNoDay } from '@/lib/utils/expectedPeriod';
import { italyMonthOf, monthIndex } from '@/lib/utils/expenseTotals';

/** The versions the owner looked at when answering «two payments». Another version is another question. */
export interface DistinctIncomeReview {
  receiptVersion: string;
  incomeVersion: string;
}

/** A registry payment with its stored document's id: an anonymous one can be linked to nothing. */
export type MatchableReceipt = DividendReceipt & { id: string };
export type MatchableIncome = Pick<Expense, 'id' | 'type' | 'categoryId' | 'amount' | 'currency' | 'date' | 'linkedCashAssetId' | 'balancePending' | 'expectedFrom' | 'aggregateCount'>;

const currencyOf = (row: { currency?: string }) => (row.currency || 'EUR').toUpperCase();
const figure = (value: number | null | undefined) => value ?? null;
const monthOf = (date: Date) => monthIndex(italyMonthOf(toDate(date)));

/** What makes a payment the one that was looked at. Its links and its reviews are not part of it. */
export function receiptVersion(receipt: DividendReceipt): string {
  return JSON.stringify([
    receipt.assetId, getItalyDateIso(toDate(receipt.paymentDate)), currencyOf(receipt),
    figure(receipt.grossAmount), figure(receipt.taxAmount), figure(receipt.netAmount),
    figure(receipt.grossAmountEur), figure(receipt.taxAmountEur), figure(receipt.netAmountEur),
  ]);
}

export function incomeVersion(row: MatchableIncome): string {
  return JSON.stringify([row.type, row.categoryId ?? null, getItalyDateIso(toDate(row.date)), currencyOf(row), row.amount, row.linkedCashAssetId || null]);
}

/** A payment as the server compares it with the stored one: an answer carries what was on screen. */
export const seenReceipt = (receipt: MatchableReceipt) => ({ id: receipt.id, version: receiptVersion(receipt) });

/** The income row a payment names: the one the app wrote, else the one the owner linked. */
export const linkedIncomeId = (receipt: Pick<DividendReceipt, 'expenseId' | 'matchedExpenseId'>): string | undefined =>
  receipt.expenseId || receipt.matchedExpenseId || undefined;

type NamingReceipt = Pick<DividendReceipt, 'expenseId' | 'matchedExpenseId' | 'releasedMatchId'>;

/**
 * The income rows a payment takes out of the interest when the figures are MEASURED: the one it names, and the one the
 * running month's copy still has it linked to. Two only after a link was moved and before the next copy.
 */
export const measuredIncomeIds = (receipt: NamingReceipt): string[] =>
  [...new Set([linkedIncomeId(receipt), receipt.releasedMatchId])].filter((id) => id !== undefined);

function groupBy<T>(receipts: T[], idsOf: (receipt: T) => string[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const receipt of receipts) for (const id of idsOf(receipt)) groups.set(id, [...(groups.get(id) ?? []), receipt]);
  return groups;
}

/** The payments of every income row the figures leave out of the interest. Several can share one the owner linked. */
export const groupByIncome = <T extends NamingReceipt>(receipts: T[]): Map<string, T[]> => groupBy(receipts, measuredIncomeIds);

/** The net of a payment in `currency`, or null when the record does not say it. */
export function receiptNetIn(receipt: DividendReceipt, currency: string): number | null {
  const wanted = currency.toUpperCase();
  const own = currencyOf(receipt);
  const net = wanted === own ? (own === 'EUR' ? (receipt.netAmountEur ?? receipt.netAmount) : receipt.netAmount) : wanted === 'EUR' ? receipt.netAmountEur : undefined;
  return net !== undefined && net !== null && Number.isFinite(net) ? net : null;
}

/** The nets in cents of `currency`, each rounded as an account would receive it; null when one is unknown. */
export function netCentsIn(receipts: DividendReceipt[], currency: string): number | null {
  let total = 0;
  for (const receipt of receipts) {
    const net = receiptNetIn(receipt, currency);
    if (net === null) return null;
    total += toCents(net);
  }
  return total;
}

/** Selected minus credited, in cents: 0 is the only difference that can be confirmed. Null = not comparable. */
export function matchDifferenceCents(receipts: DividendReceipt[], income: { amount: number; currency?: string }): number | null {
  const net = netCentsIn(receipts, currencyOf(income));
  return net === null || !Number.isFinite(income.amount) ? null : net - toCents(income.amount);
}

/** The row can be the credit of a distribution: a real income row of the dividend category. */
export const isDividendIncome = (row: MatchableIncome, categoryId: string | undefined): boolean =>
  !!categoryId && row.type === 'income' && row.categoryId === categoryId && !row.aggregateCount;

/** …and it has moved its account by `until`: a pending row, or one with no day yet, is no credit. */
export const isOpenIncome = (row: MatchableIncome, categoryId: string | undefined, until: string | undefined): boolean =>
  isDividendIncome(row, categoryId) && !row.balancePending && !hasNoDay(row) && (until === undefined || getItalyDateIso(toDate(row.date)) <= until);

/** Italian months between a payment and an income: the rule looks no further than one. */
export const monthsApart = (receipt: Pick<DividendReceipt, 'paymentDate'>, income: Pick<MatchableIncome, 'date'>): number =>
  Math.abs(monthOf(receipt.paymentDate) - monthOf(income.date));

export function isReviewedDistinct(receipt: DividendReceipt, income: MatchableIncome): boolean {
  const review = receipt.distinctIncomeReviews?.[income.id];
  return !!review && review.receiptVersion === receiptVersion(receipt) && review.incomeVersion === incomeVersion(income);
}

/**
 * One question for the owner, always about ONE income row.
 * - `candidate`: the row and these unlinked payments may be the same money;
 * - `changed`: the owner linked them, and since then one side changed or went away. The link still holds.
 */
export interface IncomeReviewCase<R extends MatchableReceipt = MatchableReceipt, I extends MatchableIncome = MatchableIncome> {
  kind: 'candidate' | 'changed';
  incomeId: string;
  /** Null only in a `changed` case: the row no longer exists. */
  income: I | null;
  receipts: R[];
}

export interface FindCasesInput<R, I> {
  receipts: R[];
  incomes: I[];
  dividendCategoryId: string | undefined;
  /** Last Italian day (YYYY-MM-DD) a payment or an income counts as happened. Absent = every row given has. */
  until?: string;
  /** `incomes` holds every linked row that exists, so a missing one was deleted. A window of rows cannot tell. */
  incomesAreComplete?: boolean;
}

/** Every open question, the newest income first. */
export function findIncomeReviewCases<R extends MatchableReceipt, I extends MatchableIncome>({
  receipts, incomes, dividendCategoryId, until, incomesAreComplete = false,
}: FindCasesInput<R, I>): IncomeReviewCase<R, I>[] {
  const happened = (date: Date) => until === undefined || getItalyDateIso(toDate(date)) <= until;
  const incomeById = new Map(incomes.map((row) => [row.id, row]));
  const byPayment = (a: R, b: R) => toDate(a.paymentDate).getTime() - toDate(b.paymentDate).getTime() || a.id.localeCompare(b.id);
  const cases: IncomeReviewCase<R, I>[] = [];

  const groups = groupBy(receipts, (receipt) => [linkedIncomeId(receipt)].filter((id) => id !== undefined));
  for (const [incomeId, group] of groups) {
    // A row the app wrote follows its dividend: only a link made by hand can stop matching.
    const linked = group.filter((receipt) => !receipt.expenseId);
    if (linked.length === 0) continue;
    const income = incomeById.get(incomeId) ?? null;
    if (!income && !incomesAreComplete) continue;
    // With no dividend category in the settings nothing says the row left it: only its amount can have changed.
    const isInCategory = income !== null && isDividendIncome(income, dividendCategoryId ?? income.categoryId);
    const isIntact = income !== null && isInCategory && linked.length === group.length && matchDifferenceCents(linked, income) === 0;
    if (!isIntact) cases.push({ kind: 'changed', incomeId, income, receipts: linked.sort(byPayment) });
  }

  const open = new Map<number, R[]>();
  for (const receipt of receipts) {
    if (linkedIncomeId(receipt) || !happened(receipt.paymentDate)) continue;
    const month = monthOf(receipt.paymentDate);
    open.set(month, [...(open.get(month) ?? []), receipt]);
  }
  for (const income of incomes) {
    if (!isOpenIncome(income, dividendCategoryId, until) || groups.has(income.id)) continue;
    const month = monthOf(income.date);
    const candidates = [month - 1, month, month + 1].flatMap((m) => open.get(m) ?? []).filter((receipt) => !isReviewedDistinct(receipt, income));
    if (candidates.length > 0) cases.push({ kind: 'candidate', incomeId: income.id, income, receipts: candidates.sort(byPayment) });
  }

  const dayOf = (c: IncomeReviewCase<R, I>) => toDate(c.income?.date ?? c.receipts[0].paymentDate).getTime();
  return cases.sort((a, b) => dayOf(b) - dayOf(a) || a.incomeId.localeCompare(b.incomeId));
}

/**
 * The payments a question is asked about, and whether «the same» and «two payments» can be answered at all. A changed
 * link offers the open payments of its months too: the corrected income may cover another one. An income that is gone,
 * left the category or was written by the app for a payment can only be released (the server refuses anything else).
 */
export function offeredReceipts<R extends MatchableReceipt>(
  question: IncomeReviewCase<R, MatchableIncome>, registry: R[], dividendCategoryId: string | undefined, until: string,
): { receipts: R[]; canMatch: boolean } {
  const { income, receipts: linked } = question;
  if (question.kind === 'candidate') return { receipts: linked, canMatch: true };
  const canMatch = income !== null && isOpenIncome(income, dividendCategoryId, until) && !registry.some((receipt) => receipt.expenseId === question.incomeId);
  if (!canMatch) return { receipts: linked, canMatch };
  const open = registry.filter((receipt) =>
    !linkedIncomeId(receipt) && getItalyDateIso(toDate(receipt.paymentDate)) <= until && monthsApart(receipt, income) <= 1 && !isReviewedDistinct(receipt, income));
  return { receipts: [...linked, ...open], canMatch };
}
