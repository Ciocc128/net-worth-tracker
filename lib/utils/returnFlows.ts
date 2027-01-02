/**
 * returnFlows — what a month's flow must add or remove so the return is ONE definition in both
 * flow branches (doc/rendimenti-misura/README.md § 5.1–5.4, F08 step 1: B1, B3, B2).
 *
 * THE DEFINITION (D-RM1)
 * The return is GROSS of tax and NET of trading fees, whichever branch measured the month:
 *   - a withheld tax (on a sale, on a dividend or coupon) is a WITHDRAWAL: it leaves the base as a
 *     flow and does not lower the gain;
 *   - a trading fee is a COST: it is not a flow and lowers the gain;
 *   - a distribution (dividend, coupon, final premium, interest) paid by an instrument INSIDE the
 *     base is RETURN, never capital entering (B1).
 *
 * THE TWO BRANCHES AND THEIR CORRECTION (§ 5.2)
 *   measured month   F = portfolioFlow − D_gross                              + pensionFlow
 *   cashflow month   F = netCashFlow + C_rows − T_sales − T_distributions      + pensionFlow
 * `externalFlowOf` (lib/utils/cashFlowMap.ts) picks the correction of the branch the month is in;
 * the two travel on their own fields of `CashFlowData` (`measuredAdjustment`,
 * `cashflowAdjustment`), so `netCashFlow` keeps its meaning (the Contributi tile's savings).
 *
 *   - C_rows: the fee rows of a trade (`Expense.feeOfTradeId`, since 2026-10-21) are spending in
 *     `netCashFlow`, i.e. a withdrawal the formula would neutralise; adding them back leaves the
 *     account's drop in the gain. A trade with no fee row has nothing to undo: it already weighs.
 *   - T_sales: `AssetTransaction.withheldTaxEur` lowers the account with no cashflow row, so it
 *     would weigh on the gain; counted as a withdrawal.
 *   - T_distributions: the tax withheld on the registry's distributions of the month, likewise —
 *     only when a dividend income category is set (without it the net amount is ordinary income
 *     in `netCashFlow`, i.e. a contribution, and the gross never reaches the gain).
 *   - D_gross: in a measured month an account inside the base that receives a distribution reads
 *     its rise as a deposit; removing the gross leaves only `−tax` as a withdrawal. With the account
 *     outside the base (or no account) nothing was measured, and `−D_gross` counts the distribution
 *     as return that left the base.
 *
 * WHO PAID (§ 5.3, D-RM3)
 * A distribution of the month is a registry record (`paymentDate` in the window, gross and tax from
 * the record) or an income row in the dividend category that no record names (`linkedIncomeId`: the row the
 * app wrote for it, or the one the owner linked by hand, which several records can share):
 * the interest of an account, a row typed by hand; gross = the row, tax = 0. The payer is inside the
 * base when the record's `assetId` is not excluded, when the row's account (`linkedCashAssetId`) is
 * not excluded, or — a row with no account — always. A payer OUTSIDE the base is not return: if it
 * lands on an account inside the base it is outside money, and the balance already counts it.
 *
 * THE RUNNING MONTH (doc/rendimenti-review/ren15b.md § 2)
 * Its rows never reach this module live: the caller hands the movements of the copy saved with the
 * snapshot (`measuredInputs`, `measuredExpenses` in lib/utils/runningMonth.ts), already chosen by day
 * and by what moved the money. Every window here is whole months, and nothing is capped.
 */

import type { PensionContribution } from '@/types/pension';
import type { ContributionContext } from './performanceBase';
import type { BoundaryPlan } from './portfolioFlows';
import { roundToCents } from './cents';
import { getItalyDateIso } from './dateHelpers';
import { appliedBalanceEffectsOf } from './cashSettlement';
import type { AssetTransaction } from '@/types/assetTransactions';
import type { CashFlowData } from '@/types/performance';
import type { Expense } from '@/types/expenses';
import type { DividendReceipt } from '@/lib/utils/performanceAttribution';
import { italyMonthStart } from '@/lib/utils/expenseTotals';
import { monthKeyOf } from '@/lib/utils/cashFlowMap';
import { groupByIncome, linkedIncomeId, measuredIncomeIds } from '@/lib/utils/incomeMatching';

/** What the corrections read besides the expenses: the dividend registry, the trade ledger, the base's exclusions. */
export interface ReturnFlowContext {
  boundary?: BoundaryPlan;
  contributions?: PensionContribution[];
  transfers?: Expense[];
  contributionContext?: ContributionContext;
  dividends: DividendReceipt[];
  /** Payments of the running month with no credit yet: they count in no figure, only in the question to the owner (ren1.md § 3.3). */
  waitingDividends?: DividendReceipt[];
  trades: AssetTransaction[];
  /** The `assetId`s outside the base (`PerformanceBaseResolution.excludedAssetIds`). */
  excludedAssetIds: string[];
}

export const EMPTY_RETURN_FLOW_CONTEXT: ReturnFlowContext = { dividends: [], trades: [], excludedAssetIds: [] };

/** The two corrections of one month, one per branch (§ 5.2). */
export interface MonthlyReturnAdjustment {
  /** `C_rows − T_sales − T_distributions`: added to `netCashFlow` in a cashflow month. */
  cashflowAdjustment: number;
  /** `−D_gross`: added to `portfolioFlow` in a measured month. */
  measuredAdjustment: number;
}

/** The gross of a registry record in euro (a EUR record has no `*Eur` field). */
export function distributionGrossEur(dividend: DividendReceipt): number {
  return dividend.grossAmountEur ?? dividend.grossAmount ?? dividend.netAmountEur ?? dividend.netAmount;
}

/** The tax withheld on a registry record, in euro. */
export function distributionTaxEur(dividend: DividendReceipt): number {
  if (dividend.taxAmountEur != null) return dividend.taxAmountEur;
  if (!dividend.currency || dividend.currency === 'EUR') return dividend.taxAmount ?? 0;
  // A foreign withholding is not an amount in euros. Missing gross or net blocks the dependent interval.
  if (dividend.grossAmountEur == null || dividend.netAmountEur == null) return 0;
  return roundToCents(dividend.grossAmountEur - dividend.netAmountEur);
}

/** One distribution of a window: a registry record, or an income row no record names. */
interface WindowDistribution {
  date: Date;
  gross: number;
  net: number;
  tax: number;
  /** Paid by an instrument or an account of the base (§ 5.3). */
  insideBase: boolean;
}

/**
 * Every distribution of a window, with who paid it: the ONE scope the return corrections and the
 * printed totals share, so a figure of dividends can never disagree with the return it is part of.
 */
export function payerInsideBase(context: ReturnFlowContext, receipt: DividendReceipt): boolean {
  const { assetId, paymentDate } = receipt;
  if (context.excludedAssetIds.includes(assetId)) return false;
  const month = monthKeyOf(paymentDate);
  const pair = context.boundary?.intervals.find(p => p.opening < month && month <= p.closing);
  if (!pair?.openingDetail) return true;
  const observed = context.boundary?.firstObserved.get(assetId);
  const purchase = pair.purchases.get(assetId);
  return !!((observed && observed <= pair.opening) || (purchase && purchase < getItalyDateIso(paymentDate)));
}

/** Anonymous legacy receipts stay distinct. Equal amounts and dates prove no identity. */
export function uniqueReceipts(receipts: DividendReceipt[]): DividendReceipt[] {
  const seen = new Set<string>();
  return receipts.filter(receipt => {
    if (!receipt.id) return true;
    if (seen.has(receipt.id)) return false;
    seen.add(receipt.id);
    return true;
  });
}

function resolveDistributions(
  expenses: Expense[],
  context: ReturnFlowContext,
  dividendCategoryId: string | undefined,
  startDate: Date,
  endDate: Date
): WindowDistribution[] {
  const excluded = new Set(context.excludedAssetIds);
  const inWindow = (date: Date) => date >= startDate && date <= endDate;
  const out: WindowDistribution[] = [];

  // A record names its row whatever the window: the two can fall in different months.
  const namedRows = new Set<string>();
  for (const dividend of uniqueReceipts(context.dividends)) {
    for (const id of measuredIncomeIds(dividend)) namedRows.add(id);
    if (!inWindow(dividend.paymentDate)) continue;
    out.push({
      date: dividend.paymentDate,
      gross: distributionGrossEur(dividend),
      // Read, never gross − tax: a record without a gross has its net in both, and the tax would leave twice.
      net: dividend.netAmountEur ?? dividend.netAmount,
      tax: distributionTaxEur(dividend),
      insideBase: payerInsideBase(context, dividend),
    });
  }

  // Income rows in the dividend category that no record names: the interest of their account.
  if (dividendCategoryId) {
    for (const expense of expenses) {
      if (expense.type !== 'income' || expense.categoryId !== dividendCategoryId || !inWindow(expense.date)) continue;
      if (namedRows.has(expense.id)) continue;
      const insideBase = !(expense.linkedCashAssetId && excluded.has(expense.linkedCashAssetId));
      out.push({ date: expense.date, gross: expense.amount, net: expense.amount, tax: 0, insideBase });
    }
  }

  return out;
}

/** The euro net of a record; undefined for a foreign one never converted. */
export const distributionNetEur = (receipt: DividendReceipt): number | undefined =>
  receipt.netAmountEur ?? (receipt.currency && receipt.currency !== 'EUR' ? undefined : receipt.netAmount);

/**
 * How much of one credit, 0 to 1, was paid by instruments outside the base. Several payments can share a credit, and
 * the account received it once: it is split by their nets.
 */
function outsideShare(group: DividendReceipt[], context: ReturnFlowContext): number {
  const outside = group.filter((receipt) => !payerInsideBase(context, receipt));
  if (outside.length === 0 || outside.length === group.length) return outside.length === 0 ? 0 : 1;
  const netOf = (receipts: DividendReceipt[]) => receipts.reduce((sum, receipt) => sum + (distributionNetEur(receipt) ?? 0), 0);
  const total = netOf(group);
  return total > 0 ? netOf(outside) / total : 0;
}

/** What the base distributed in a window, in euro. */
export interface DistributionTotals {
  gross: number;
  net: number;
}

/**
 * The dividends, coupons and interest the base paid in a window (D-REN53): `gross` is
 * −Σ `measuredAdjustment` of `buildReturnFlowAdjustments` on the same arguments.
 *
 * @param endDate - Last instant of the window, the end of its last month
 */
export function sumDistributions(
  expenses: Expense[],
  context: ReturnFlowContext,
  dividendCategoryId: string | undefined,
  startDate: Date,
  endDate: Date
): DistributionTotals {
  const totals: DistributionTotals = { gross: 0, net: 0 };
  for (const distribution of resolveDistributions(expenses, context, dividendCategoryId, startDate, endDate)) {
    if (!distribution.insideBase) continue;
    totals.gross += distribution.gross;
    totals.net += distribution.net;
  }
  return totals;
}

/**
 * The corrections of every month of a window that has any (§ 5.2–5.3).
 *
 * @param expenses - The expenses, any period (filtered here)
 * @param context - Registry, ledger, exclusions
 * @param dividendCategoryId - The dividend income category (`dividendIncomeCategoryId`)
 * @param startDate - First instant of the window
 * @param endDate - Last instant of the window, the end of its last month
 * @returns `YYYY-MM` → the month's two corrections
 */
export function buildReturnFlowAdjustments(
  expenses: Expense[],
  context: ReturnFlowContext,
  dividendCategoryId: string | undefined,
  startDate: Date,
  endDate: Date,
  feeRows: Expense[] = expenses
): Map<string, MonthlyReturnAdjustment> {
  const inWindow = (date: Date) => date >= startDate && date <= endDate;
  const out = new Map<string, MonthlyReturnAdjustment>();
  const add = (date: Date, cashflow: number, measured: number) => {
    if (cashflow === 0 && measured === 0) return;
    // The ITALIAN month of the row (D-TM6, doc/totali-mensili § 6.4), as `getCashFlowsFromExpenses`
    // buckets it: the series' own dates are built from that month, so `mergeReturnAdjustments` meets it.
    const key = monthKeyOf(date);
    const current = out.get(key) ?? { cashflowAdjustment: 0, measuredAdjustment: 0 };
    current.cashflowAdjustment += cashflow;
    current.measuredAdjustment += measured;
    out.set(key, current);
  };

  // C_rows: a trade's fee row is a cost, not a withdrawal.
  for (const expense of feeRows) {
    if (!expense.feeOfTradeId || expense.type === 'income' || expense.type === 'transfer' || !inWindow(expense.date)) continue;
    add(expense.date, Math.abs(expense.amount), 0);
  }

  // T_sales: the tax withheld at a sale is a withdrawal.
  for (const trade of context.trades) {
    if (trade.type !== 'sell' || !(trade.withheldTaxEur && trade.withheldTaxEur > 0) || !inWindow(trade.date)) continue;
    add(trade.date, -trade.withheldTaxEur, 0);
  }

  // Only an applied, named credit omitted from savings crosses from an outside payer.
  const excluded = new Set(context.excludedAssetIds);
  const credits = groupByIncome(uniqueReceipts(context.dividends));
  for (const row of expenses) {
    if (!dividendCategoryId || row.categoryId !== dividendCategoryId || row.type !== 'income' || !inWindow(row.date)) continue;
    const share = outsideShare(credits.get(row.id) ?? [], context);
    if (share === 0) continue;
    for (const leg of appliedBalanceEffectsOf(row)) {
      if (!excluded.has(leg.assetId)) add(row.date, share === 1 ? leg.delta : roundToCents(leg.delta * share), 0);
    }
  }
  for (const distribution of resolveDistributions(expenses, context, dividendCategoryId, startDate, endDate)) {
    if (!distribution.insideBase) continue;
    const tax = dividendCategoryId ? distribution.tax : 0;
    add(distribution.date, -tax, -distribution.gross);
  }

  return out;
}

/**
 * Put the corrections on the monthly series, inside a window. A month the series does not know
 * yet (a dividend in a month with no other movement) is born as a zero row, so the map sees it.
 * Same shape as `mergePortfolioFlows`; call it AFTER that one, so a measured month already exists.
 *
 * @param cashFlows - The series (never mutated)
 * @param adjustments - From `buildReturnFlowAdjustments`
 */
export function mergeReturnAdjustments(cashFlows: CashFlowData[], adjustments: Map<string, MonthlyReturnAdjustment>): CashFlowData[] {
  if (adjustments.size === 0) return cashFlows;
  const byMonth = new Map<string, CashFlowData>(cashFlows.map((cashFlow) => [cashFlow.month, { ...cashFlow }]));
  for (const [month, adjustment] of adjustments) {
    const existing = byMonth.get(month);
    if (existing) {
      existing.cashflowAdjustment = (existing.cashflowAdjustment ?? 0) + adjustment.cashflowAdjustment;
      existing.measuredAdjustment = (existing.measuredAdjustment ?? 0) + adjustment.measuredAdjustment;
      continue;
    }
    const [year, monthNumber] = month.split('-').map(Number);
    byMonth.set(month, {
      month,
      date: italyMonthStart({ year, month: monthNumber }),
      income: 0,
      expenses: 0,
      dividendIncome: 0,
      netCashFlow: 0,
      cashflowAdjustment: adjustment.cashflowAdjustment,
      measuredAdjustment: adjustment.measuredAdjustment,
    });
  }
  return [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
}

/**
 * The fingerprint of what the corrections read beyond the snapshots and the expenses, for the
 * performance cache key: the registry by month (payer, gross, tax, named row) and the sale taxes.
 */
export function returnFlowTokens(context: ReturnFlowContext): string[] {
  const receiptToken = (d: DividendReceipt) =>
    `${monthKeyOf(d.paymentDate)}:${JSON.stringify([d.id, getItalyDateIso(d.paymentDate), d.assetId, d.currency,
      d.netAmount, d.netAmountEur, d.grossAmount, d.grossAmountEur, d.taxAmount, d.taxAmountEur, d.expenseId, d.matchedExpenseId, d.savedMatchId, d.releasedMatchId,
      // The cached payload carries the warning too: an answer that moves no figure still changes it, and so does the name it prints.
      Object.entries(d.distinctIncomeReviews ?? {}).map(([id, review]) => [id, review.receiptVersion, review.incomeVersion]).sort((a, b) => a[0].localeCompare(b[0])),
      linkedIncomeId(d) ? null : [d.assetName, d.dividendType]])}`;
  const tokens = context.dividends.map(d => `d${receiptToken(d)}`);
  for (const waiting of context.waitingDividends ?? []) tokens.push(`w${receiptToken(waiting)}`);
  for (const trade of context.trades) {
    tokens.push(JSON.stringify([trade.id, trade.assetId, trade.type, trade.date, trade.createdAt, trade.isBaseline,
      trade.quantity, trade.priceEur, trade.fees, trade.withheldTaxEur, trade.linkedCashAssetId, trade.settlementSkipped]));
    if (trade.type === 'sell' && trade.withheldTaxEur) tokens.push(`t${monthKeyOf(trade.date)}:${Math.round(trade.withheldTaxEur * 100)}`);
  }
  for (const contribution of context.contributions ?? []) {
    tokens.push(JSON.stringify([contribution.id, contribution.assetId, contribution.linkedExpenseId,
      contribution.sourceCashAssetId, contribution.amount, contribution.source, contribution.createdAt ?? contribution.date]));
  }
  if (context.boundary) {
    for (const pair of context.boundary.intervals) {
      tokens.push(JSON.stringify([pair.opening, pair.closing, pair.openingDetail, pair.estimated,
        pair.missingMoney, pair.fx, pair.unknownAssets, pair.unknownCurrency, pair.unlinkedTrade, [...pair.purchases], pair.legs]));
    }
    tokens.push(JSON.stringify([...context.boundary.firstObserved]));
  }
  tokens.sort();
  tokens.push(`x${[...context.excludedAssetIds].sort().join(',')}`);
  return tokens;
}
