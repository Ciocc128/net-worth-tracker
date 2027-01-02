import type { CashFlowData, PensionBoundaryFlow, PortfolioBoundaryFlow } from '@/types/performance';
import { mergePensionFlows, mergePortfolioFlows, monthKeyOf, externalFlowOf } from './cashFlowMap';
import { buildReturnFlowAdjustments, distributionNetEur, mergeReturnAdjustments, payerInsideBase, uniqueReceipts, type ReturnFlowContext } from './returnFlows';
import { groupByIncome } from './incomeMatching';
import { resolveIncomeReviews } from './incomeReviews';
import { cellKeyOf, italyMonthStart, parseItalyMonthLabel } from './expenseTotals';
import { classifyContribution } from './performanceBase';
import { valueEffectMonth } from './pensionReturn';
import type { Expense } from '@/types/expenses';
import type { AssetTransaction } from '@/types/assetTransactions';
import { appliedBalanceEffectsOf } from './cashSettlement';
import { computeCashDelta } from './assetTransactionUtils';
import { getItalyDateIso } from './dateHelpers';
import { hasNoDay } from './expectedPeriod';
import { roundToCents, toCents } from './cents';

interface CashLeg {
  account: string;
  time: string;
  cents: number;
  ids: string[];
  source: 'row' | 'cell' | 'trade';
}

/** Keep original rows separate until settlement eligibility has been checked on both sides. */
export function resolveRowLegs(rows: Expense[], trades: AssetTransaction[], accounts: Set<string>): CashLeg[] {
  const groups = new Map<string, Omit<CashLeg, 'cents'> & { amount: number }>();
  const seen = new Set<string>();
  for (const row of rows) {
    const identity = JSON.stringify([row.userId, row.id]);
    if (seen.has(identity) || row.feeOfTradeId || (row.currency && row.currency !== 'EUR')) continue;
    seen.add(identity);
    const day = getItalyDateIso(row.date);
    const time = hasNoDay(row) ? day.slice(0, 7) : day;
    const source = row.aggregateCount ? 'cell' : 'row';
    for (const { assetId: account, delta } of appliedBalanceEffectsOf(row)) {
      if (!accounts.has(account)) continue;
      const key = JSON.stringify([row.userId, source, time, account, row.linkedCashAssetId, row.transferCashAssetId,
        row.type, row.categoryId, row.subCategoryId, Math.sign(delta)]);
      const group = groups.get(key) ?? { account, time, amount: 0, ids: [], source };
      group.amount += delta;
      group.ids.push(row.id);
      groups.set(key, group);
    }
  }
  const legs: CashLeg[] = Array.from(groups.values(), ({ amount, ...leg }) => ({ ...leg, cents: toCents(amount) }));
  seen.clear();
  for (const trade of trades) {
    const account = trade.linkedCashAssetId;
    const key = JSON.stringify([trade.userId, trade.id]);
    if (!account || !accounts.has(account) || trade.isBaseline || trade.type === 'adjustment' ||
        trade.settlementSkipped?.includes(account) || seen.has(key)) continue;
    seen.add(key);
    legs.push({ account, time: getItalyDateIso(trade.date), cents: toCents(computeCashDelta(trade)), ids: [trade.id], source: 'trade' });
  }
  return legs.sort((a, b) => a.time.localeCompare(b.time) || a.ids[0].localeCompare(b.ids[0]) || a.account.localeCompare(b.account));
}

/** A transfer can disappear in the portfolio sum, never in the residual of either account. */
export function reconcileInterval(changes: Map<string, number>, legs: CashLeg[]) {
  const appliedByAccount = new Map<string, number>();
  for (const leg of legs) {
    // Older daily cells cannot prove that a settlement side wasn't skipped.
    if (leg.source === 'cell' || !Number.isSafeInteger(leg.cents)) continue;
    appliedByAccount.set(leg.account, (appliedByAccount.get(leg.account) ?? 0) + leg.cents);
  }
  return Array.from(new Set([...changes.keys(), ...appliedByAccount.keys()]), account => {
    const applied = appliedByAccount.get(account) ?? 0;
    return { account, applied, residual: (changes.get(account) ?? 0) - applied };
  });
}

/** Match the daily cell dimensions. Settlement checks still use the originals. */
function savingsRows(rows: Expense[]) {
  const groups = new Map<string, Expense>();
  for (const row of rows) {
    if (row.type === 'transfer') continue;
    const date = getItalyDateIso(row.date);
    const key = JSON.stringify([row.userId, hasNoDay(row) ? date.slice(0, 7) : date,
      row.linkedCashAssetId, row.transferCashAssetId, cellKeyOf(row)]);
    const existing = groups.get(key);
    if (existing) existing.amount += row.amount;
    else groups.set(key, { ...row });
  }
  return Array.from(groups.values(), row => ({ ...row, amount: roundToCents(row.amount) }));
}

/**
 * Build cash flows from a pre-fetched expense array (in-memory filtering)
 * This eliminates N Firestore queries in rolling period calculations
 * Separates dividend income from other income for accurate performance calculations
 *
 * @param expenses - Pre-fetched expense array
 * @param startDate - Start date for filtering
 * @param endDate - End date for filtering
 * @param dividendCategoryId - Category ID for dividend income (from user settings)
 * @returns Array of monthly cash flow data
 */
export function getCashFlowsFromExpenses(
  expenses: Expense[],
  startDate: Date,
  endDate: Date,
  dividendCategoryId?: string
): CashFlowData[] {
  // Filter expenses by date range in-memory
  const filtered = expenses.filter(expense => {
    const date = expense.date;
    return date >= startDate && date <= endDate;
  });

  // Group expenses by month
  const monthlyMap = new Map<string, { income: number; expenses: number; dividendIncome: number }>();

  filtered.forEach(expense => {
    // Transfers are net-zero for portfolio metrics — skip before touching the map
    // so a transfer-only month never creates a spurious empty cashflow entry.
    if (expense.type === 'transfer') return;

    // The ITALIAN month (D-TM6, doc/totali-mensili § 6.4): the month every other page buckets by,
    // and the one an aggregated row of the monthly totals stands in. On a server in UTC the local
    // month put a row saved at Italian midnight on the 1st into the month before.
    const key = monthKeyOf(expense.date);

    if (!monthlyMap.has(key)) {
      monthlyMap.set(key, { income: 0, expenses: 0, dividendIncome: 0 });
    }

    const entry = monthlyMap.get(key)!;

    // Separate dividend income from other income
    if (expense.type === 'income') {
      if (dividendCategoryId && expense.categoryId === dividendCategoryId) {
        // Dividend income (portfolio return)
        entry.dividendIncome += expense.amount;
      } else {
        // External income (salary, bonus, gifts)
        entry.income += expense.amount;
      }
    } else {
      entry.expenses += Math.abs(expense.amount);
    }
  });

  // Convert to CashFlowData array
  const cashFlows: CashFlowData[] = [];
  monthlyMap.forEach((value, key) => {
    const [year, month] = key.split('-').map(Number);
    cashFlows.push({
      month: key,
      date: italyMonthStart({ year, month }),
      income: value.income,
      expenses: value.expenses,
      dividendIncome: value.dividendIncome,
      netCashFlow: value.income - value.expenses, // Excludes dividends (they are portfolio returns, not contributions)
    });
  });

  return cashFlows.sort((a, b) => a.month.localeCompare(b.month));
}

/** Resolve amounts once for the full reading. Each caller then takes whole observed pairs. */
export function prepareProjection(expenses: Expense[], context: ReturnFlowContext, category: string | undefined,
  pension: PensionBoundaryFlow[], portfolio: PortfolioBoundaryFlow[], start: Date, end: Date) {
  const landsInside = (row: Expense) => appliedBalanceEffectsOf(row).some(leg => !context.excludedAssetIds.includes(leg.assetId));
  const invalidSavings = new Set<string>();
  const invalidAmounts = new Set<string>();
  const unique = new Map<string, Expense>();
  const named = groupByIncome(uniqueReceipts(context.dividends));
  for (const original of expenses) {
    // The registry supplies the euro net for a named credit. The native amount never enters savings.
    // Several payments can share one credit: the net is that of them all.
    const group = category && original.type === 'income' && original.categoryId === category ? named.get(original.id) : undefined;
    const net = group?.reduce<number>((sum, receipt) => sum + (distributionNetEur(receipt) ?? NaN), 0);
    const row = group && original.currency && original.currency !== 'EUR' && net != null && Number.isFinite(net)
      ? { ...original, currency: 'EUR' as const, amount: net } : original;
    const key = JSON.stringify([row.userId, row.id]);
    const month = monthKeyOf(row.date);
    if (row.type !== 'transfer' && ((row.currency && row.currency !== 'EUR') || !Number.isFinite(row.amount))) {
      if (group) {
        // An outside credit needs a net only for an applied deposit inside a Cashflow interval.
        if (group.some(receipt => !payerInsideBase(context, receipt)) && landsInside(row)) invalidSavings.add(month);
      } else if (category && row.type === 'income' && row.categoryId === category) invalidAmounts.add(month);
      else invalidSavings.add(month);
      continue;
    }
    // Payers on both sides of the boundary: without every net nobody can say which part came from outside.
    if (group && !Number.isFinite(net) && landsInside(row) && new Set(group.map(receipt => payerInsideBase(context, receipt))).size > 1) invalidSavings.add(month);
    const previous = unique.get(key);
    if (previous && JSON.stringify(previous) !== JSON.stringify(row)) {
      invalidAmounts.add(month);
      invalidAmounts.add(monthKeyOf(previous.date));
    }
    unique.set(key, row);
  }
  const originals = [...unique.values()];
  const payments = new Map<string, Set<string>>();
  const receipts = new Map<string, (typeof context.dividends)[number]>();
  for (const receipt of context.dividends) {
    if (!context.excludedAssetIds.includes(receipt.assetId)) {
      if (!payments.has(receipt.assetId)) payments.set(receipt.assetId, new Set());
      payments.get(receipt.assetId)!.add(getItalyDateIso(receipt.paymentDate));
    }
    if (receipt.id) {
      const previous = receipts.get(receipt.id);
      if (previous && JSON.stringify(previous) !== JSON.stringify(receipt)) {
        invalidAmounts.add(monthKeyOf(previous.paymentDate));
        invalidAmounts.add(monthKeyOf(receipt.paymentDate));
      }
      receipts.set(receipt.id, receipt);
    }
    if (receipt.currency && receipt.currency !== 'EUR' && payerInsideBase(context, receipt) &&
        (!Number.isFinite(receipt.grossAmountEur) || !Number.isFinite(receipt.netAmountEur))) {
      invalidAmounts.add(monthKeyOf(receipt.paymentDate));
    }
  }
  // The fund is a destination once. Use a named transfer only to classify its source.
  const sourceRows = new Map([...(context.transfers ?? []), ...originals].map(row => [row.id, row]));
  const pensionRows = pension.filter(flow => flow.kind === 'entry');
  const claimed = new Set<string>();
  const rules = context.contributionContext;
  if (rules && context.contributions) {
    for (const contribution of context.contributions) {
      const id = contribution.source === 'voluntary' && contribution.linkedExpenseId;
      const row = id ? sourceRows.get(id) : undefined;
      if (id && (claimed.has(id) || (row && (row.type !== 'transfer' || row.userId !== contribution.userId ||
          row.transferCashAssetId !== contribution.assetId || (contribution.sourceCashAssetId &&
          contribution.sourceCashAssetId !== row.linkedCashAssetId))))) {
        invalidAmounts.add(valueEffectMonth(contribution));
        continue;
      }
      if (id) claimed.add(id);
      const sourceCashAssetId = contribution.sourceCashAssetId ?? row?.linkedCashAssetId;
      const applied = !row || !sourceCashAssetId || appliedBalanceEffectsOf(row).some(leg => leg.assetId === sourceCashAssetId && leg.delta < 0);
      const flow = classifyContribution({ ...contribution, sourceCashAssetId }, rules, applied);
      if (flow) pensionRows.push(flow);
    }
  }
  const grouped = savingsRows(originals);
  const savings = getCashFlowsFromExpenses(grouped, start, end, category);
  // Named receipts need the original income IDs. Only the fee add-back uses grouped rows.
  const corrections = buildReturnFlowAdjustments(originals, context, category, start, end, grouped);
  const reviewsIn = resolveIncomeReviews(originals, context, category);
  const boundary = context.boundary;
  const legs = resolveRowLegs(originals, context.trades, boundary?.accounts ?? new Set());
  const byMonth = new Map<string, typeof legs>();
  for (const leg of legs) {
    const key = leg.time.slice(0, 7);
    if (!byMonth.has(key)) byMonth.set(key, []);
    byMonth.get(key)!.push(leg);
  }
  const measured = new Map(portfolio.map(flow => [flow.month, { ...flow }]));
  const intervals = (boundary?.intervals ?? []).map(pair => {
    const changes = new Map<string, number>();
    if (pair.measured) {
      for (const leg of pair.legs) {
        if (boundary?.accounts.has(leg.assetId)) changes.set(leg.assetId, leg.cents);
      }
    }
    const cash = pair.months.flatMap(month => byMonth.get(month) ?? []);
    const trace = reconcileInterval(changes, cash);
    if (pair.measured) {
      // Assign the proven components to their own month. Only the residual stays at the close.
      const close = measured.get(pair.closing)!;
      for (const leg of cash) {
        if (leg.source === 'cell' || !Number.isSafeInteger(leg.cents) || leg.time.startsWith(pair.closing)) continue;
        const row = measured.get(leg.time.slice(0, 7))!;
        row.amount = (toCents(row.amount) + leg.cents) / 100;
        close.amount = (toCents(close.amount) - leg.cents) / 100;
      }
    }
    const missingMoney = pair.missingMoney || pair.months.some(month => invalidAmounts.has(month) ||
      (!pair.measured && invalidSavings.has(month)));
    const uncertainTiming = pair.openingDetail && [...pair.purchases].some(([id, day]) =>
      payments.get(id)?.has(day) && (boundary?.firstObserved.get(id) ?? '~') > pair.opening);
    return { pair, trace, cash, missingMoney, uncertainTiming };
  });
  const effectivePension = rules && context.contributions ? pensionRows : pension;
  const monthly = mergePensionFlows(mergeReturnAdjustments(
    mergePortfolioFlows(savings, [...measured.values()], start, end), corrections), effectivePension, start, end);
  const buckets = new Map(monthly.map(row => [row.month, row]));
  const results = intervals.map(interval => {
    const { pair, missingMoney } = interval;
    const rows = pair.months.map(month => buckets.get(month) ?? {
      month, date: italyMonthStart(parseItalyMonthLabel(month)!), income: 0, expenses: 0, dividendIncome: 0, netCashFlow: 0,
    });
    const capital = missingMoney ? null : rows.reduce((sum, row) => sum + toCents(externalFlowOf(row)), 0);
    return { ...interval, rows, capital };
  });
  return (from: Date, to: Date) => {
    const first = monthKeyOf(from);
    const last = monthKeyOf(to);
    const selected = results.filter(({ pair }) => pair.months[0] >= first && pair.closing <= last);
    const cashFlows = boundary ? selected.flatMap(result => result.rows) : monthly.filter(row => row.month >= first && row.month <= last);
    const incompletePayerHistory = selected.some(({ pair }) => !pair.openingDetail &&
      context.dividends.some(d => pair.months.includes(monthKeyOf(d.paymentDate)) && !context.excludedAssetIds.includes(d.assetId)));
    return {
      cashFlows, incompletePayerHistory,
      incomeReviews: reviewsIn(first, last),
      pensionInternalFlow: effectivePension.reduce((sum, flow) =>
        flow.kind === 'transfer' && flow.month >= first && flow.month <= last ? sum + flow.amount : sum, 0),
      uncertainTiming: selected.some(interval => interval.uncertainTiming),
      unknownCurrency: selected.some(({ pair }) => pair.unknownCurrency),
      unlinkedTrade: selected.some(({ pair }) => pair.unlinkedTrade),
      unknownAsset: selected.some(({ pair }) => pair.unknownAssets.length > 0),
      missingMoney: selected.some(result => result.missingMoney),
      estimatedMonths: selected.reduce((sum, { pair }) => sum + (pair.estimated ? pair.months.length : 0), 0),
      unverifiedFx: selected.flatMap(({ pair }) => pair.fx),
      intervals: selected,
    };
  };
}
