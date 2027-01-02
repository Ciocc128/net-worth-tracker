/**
 * PDF Data Service
 *
 * Aggregates and transforms portfolio data for PDF report generation.
 *
 * Features:
 * - Modular data fetching: Only fetch data for selected PDF sections
 * - One read of the expenses per export, shared by cashflow, FIRE, performance and summary (REN12a)
 * - Time filtering: Support for YTD, 1Y, 3Y, 5Y, All time views
 * - Section types: Portfolio, allocation, rebalancing, history, cashflow, FIRE metrics
 *
 * Architecture:
 * - Main orchestrator: fetchPDFData() routes to section-specific functions
 * - Each section function returns typed data matching PDF templates
 * - Nothing is kept between two exports: a row edited in between is in the next one
 *
 * Used by: PDF export feature (/api/pdf/generate)
 */

import type {
  PDFDataContext,
  PDFSectionData,
  SectionSelection,
  PortfolioData,
  AssetRow,
  AllocationData,
  AssetClassAllocation,
  RebalancingAction,
  HistoryData,
  NetWorthDataPoint,
  YoYDataPoint,
  CashflowData,
  CategoryBreakdown,
  FireData,
  SummaryData,
  PerformanceData,
  TimeFilter,
} from '@/types/pdf';
import { getItalyYear } from '@/lib/utils/dateHelpers';
import type { TimePeriod } from '@/types/performance';
import type { Asset, AssetAllocationTarget, MonthlySnapshot } from '@/types/assets';
import type { Expense } from '@/types/expenses';
import {
  calculateAssetValue,
  calculateTotalValue,
  calculateLiquidNetWorth,
  calculateIlliquidNetWorth,
  calculatePortfolioWeightedTER,
  calculateAnnualPortfolioCost,
  calculateFIRENetWorth,
} from './assetService';
import { getAssetDisplayTicker } from '@/lib/utils/assetDisplay';
import { computeUnrealizedGain } from '@/lib/utils/patrimonioSummary';
import { applyRebalanceBand, ASSET_CLASS_SEQUENCE, resolveRebalanceRule, type RebalanceBand } from '@/lib/utils/allocationUtils';
import { describeBand } from '@/lib/utils/allocazioneNarrative';
import { getCategoryKey, getCategoryName, resolveDisplayLabels } from '@/lib/utils/expenseGrouping';
import { EXPENSE_TYPE_LABELS, type ExpenseType } from '@/types/expenses';
import {
  compareAllocations,
  getSettings,
} from './assetAllocationService';
import { calculateTotalIncome } from './expenseService';
import { readPerformanceFlows, type PerformanceFlows } from './performanceReadingClient';
import { measuredCaptureDay, measuredExpenses, measuredInputs } from '@/lib/utils/runningMonth';
import { getPensionContributions } from './pensionContributionService';
import { getAssetTransactions } from './assetTransactionService';
import { resolvePerformanceBase } from '@/lib/utils/performanceBase';
import { describeMeasurementBase } from '@/lib/utils/performanceNarrative';
import { calculateFIREMetrics, computeLastYearExpenses, selectExpensesBetween } from './fireService';
import { italyMonthEnd, italyMonthLabel, italyMonthOf, rowCountOf } from '@/lib/utils/expenseTotals';
import { filterExpensesByTime, DEFAULT_CASHFLOW_HISTORY_START_YEAR } from '@/lib/utils/pdfTimeFilters';
import { calculatePerformanceForPeriod, selectSnapshotsForMetrics } from './performanceService';
import { resolveDrawdownStory, summarizeCapitalEntered } from '@/lib/utils/performanceSummary';
import { sumDistributions, type ReturnFlowContext } from '@/lib/utils/returnFlows';
import { getDividendReceipts } from './dividendReceiptsService';
import { getUserSnapshots } from './snapshotService';
import { readMarketAnchors } from './marketAnchorsReadService';
import { resolveRiskFreeRate } from '@/lib/utils/riskFreeRate';
import { fetchPerformanceYields } from './performanceYieldsService';

/**
 * Main orchestrator: fetch and prepare data for selected PDF sections
 */
export async function fetchPDFData(
  userId: string,
  context: PDFDataContext,
  sections: SectionSelection,
  timeFilter?: TimeFilter,
  selectedYear?: number,
  selectedMonth?: number
): Promise<PDFSectionData> {
  const data: PDFSectionData = {};

  try {
    // The expenses, once per export and through the reader of Rendimenti: the closed months as
    // verified totals, the running one as rows (REN12a, D-REN44). A monthly report has no performance.
    const readsExpenses = sections.cashflow || sections.fire || (sections.performance && timeFilter !== 'monthly');
    // The rows are live, and the sections of movements print them; the performance takes the running month of the same
    // reading from its copy (doc/rendimenti-review/ren15b.md § 5).
    const contributions = sections.performance && timeFilter !== 'monthly'
      ? await getPensionContributions(userId).catch(() => null) : [];
    const transferIds = (contributions ?? []).flatMap(c => c.linkedExpenseId ? [c.linkedExpenseId] : []);
    const flows = readsExpenses ? await readPerformanceFlows(userId, { ...(transferIds.length ? { transferIds } : {}), dividendCategoryId: (await getSettings(userId))?.dividendIncomeCategoryId }) : null;
    const expenses = flows?.rows ?? [];

    // Portfolio: uses existing assets from context
    if (sections.portfolio) {
      data.portfolio = preparePortfolioData(context.assets);
    }

    // Allocation: uses existing assets + targets
    if (sections.allocation) {
      // The account's rebalance rule decides what is «da ribilanciare» here too (AR4, D-AR2).
      const { band } = resolveRebalanceRule(await getSettings(userId));
      data.allocation = prepareAllocationData(context.assets, context.allocationTargets, band);
    }

    // History: uses existing snapshots
    if (sections.history) {
      data.history = prepareHistoryData(context.snapshots);
    }

    if (sections.cashflow) {
      // Filter expenses for cashflow section based on timeFilter and user-selected period.
      // "Totale" has no period selection of its own to bound it, so it also applies the
      // same cashflow-history floor the live Cashflow/Storico pages use to exclude
      // bulk-imported older data (yearly/monthly exports are already bounded by the period).
      const settings = await getSettings(userId);
      const filteredExpenses = filterExpensesByTime(
        expenses,
        timeFilter,
        selectedYear,
        selectedMonth,
        settings?.cashflowHistoryStartYear
      );
      // Only a Totale export carries a floor; a picked year or month is bounded by itself.
      data.cashflow = prepareCashflowData(
        filteredExpenses,
        timeFilter === 'total'
          ? (settings?.cashflowHistoryStartYear ?? DEFAULT_CASHFLOW_HISTORY_START_YEAR)
          : null,
      );
    }

    // FIRE: uses all expenses (not filtered) - FIRE needs complete annual data
    if (sections.fire) {
      // Get user settings to determine if primary residence should be included
      const settings = await getSettings(userId);
      const includePrimaryResidence = settings?.includePrimaryResidenceInFIRE ?? false;
      const fireNetWorth = calculateFIRENetWorth(context.assets, includePrimaryResidence);
      data.fire = await prepareFireData(userId, expenses, fireNetWorth);
    }

    // Performance: calculate metrics for selected time period (current year = YTD, past year = CUSTOM January to December, total = ALL)
    if (sections.performance && flows && contributions) {
      data.performance = await preparePerformanceData(
        userId,
        context.assets,
        timeFilter,
        flows,
        contributions,
        selectedYear
      ) ?? undefined;
    }

    // Summary: aggregates all available data
    if (sections.summary) {
      data.summary = prepareSummaryData(data, context, sections, expenses);
    }

  } catch (error) {
    console.error('Error fetching PDF data:', error);
    throw new Error('Impossibile recuperare i dati per il PDF');
  }

  return data;
}

/**
 * Prepare portfolio data with asset details and totals
 */
function preparePortfolioData(assets: Asset[]): PortfolioData {
  if (assets.length === 0) {
    return {
      assets: [],
      totalValue: 0,
      liquidValue: 0,
      illiquidValue: 0,
      weightedTER: 0,
      totalUnrealizedGains: 0,
      totalUnrealizedGainsPercent: 0,
      annualCost: 0,
    };
  }

  const totalValue = calculateTotalValue(assets);
  const liquidValue = calculateLiquidNetWorth(assets);
  const illiquidValue = calculateIlliquidNetWorth(assets);
  const weightedTER = calculatePortfolioWeightedTER(assets);
  const annualCost = calculateAnnualPortfolioCost(assets);

  let totalUnrealizedGains = 0;
  const assetRows: AssetRow[] = assets.map(asset => {
    const value = calculateAssetValue(asset);
    // The same G/P as the Strumenti table: EUR value against the EUR PMC, fees included
    // (costBasisEur.ts); a foreign asset without a EUR PMC prints no G/P rather than a wrong one.
    const gain = computeUnrealizedGain(asset);
    totalUnrealizedGains += gain?.gainLoss ?? 0;

    return {
      ticker: getAssetDisplayTicker(asset),
      name: asset.name,
      assetClass: asset.assetClass,
      assetType: asset.type,
      quantity: asset.quantity,
      currentPrice: asset.currentPrice,
      totalValue: value,
      weight: totalValue > 0 ? (value / totalValue) * 100 : 0,
      unrealizedGain: gain?.gainLoss,
      unrealizedGainPercent: gain?.gainPercent,
      ter: asset.totalExpenseRatio,
      isLiquid: asset.isLiquid !== false,
    };
  });

  // Sort by value descending
  assetRows.sort((a, b) => b.totalValue - a.totalValue);

  return {
    assets: assetRows,
    totalValue,
    liquidValue,
    illiquidValue,
    weightedTER,
    totalUnrealizedGains,
    totalUnrealizedGainsPercent: totalValue > 0 ? (totalUnrealizedGains / totalValue) * 100 : 0,
    annualCost,
  };
}

/**
 * Prepare allocation data comparing current vs target
 * Uses compareAllocations() to ensure consistency with allocation page
 */
export function prepareAllocationData(
  assets: Asset[],
  targets: AssetAllocationTarget,
  band: RebalanceBand
): AllocationData {
  // compareAllocations() handles all the complex logic including fixed cash; the band is the account's
  // rebalance rule (AR4), not the ±2 baked into the comparison.
  const comparisonResult = applyRebalanceBand(compareAllocations(assets, targets), band);
  const totalValue = comparisonResult.totalValue;

  if (totalValue === 0) {
    return {
      byAssetClass: [],
      rebalancingNeeded: false,
      rebalancingActions: [],
      hasTargets: false,
    };
  }

  const hasTargets = targets && Object.keys(targets).length > 0;

  // Transform compareAllocations output to PDF format
  const assetClassData: AssetClassAllocation[] = [];
  // The app-wide enumeration, never a literal: a hand-written list silently drops whatever the
  // AssetClass union gained since it was written — which is how trendFollowing and carry
  // disappeared from the PDF's allocation table and its rebalancing list, euros included.
  const assetClasses = ASSET_CLASS_SEQUENCE;

  assetClasses.forEach(assetClass => {
    const comparisonData = comparisonResult.byAssetClass[assetClass];

    // Skip if not in comparison result (means no current value and no target)
    if (!comparisonData) return;

    const allocationItem: AssetClassAllocation = {
      assetClass,
      displayName: getAssetClassName(assetClass),
      currentValue: comparisonData.currentValue,
      currentPercent: comparisonData.currentPercentage,
      targetPercent: comparisonData.targetPercentage,
      difference: comparisonData.differenceValue,
      differencePercent: comparisonData.difference,
    };

    // Only include asset classes with non-zero current value or target
    if (comparisonData.currentValue > 0 || comparisonData.targetPercentage > 0) {
      assetClassData.push(allocationItem);
    }
  });

  // Extract rebalancing actions from compareAllocations (uses threshold logic from service)
  // Iterate directly on comparisonResult to ensure all asset classes with action !== 'OK' appear
  const rebalancingActions: RebalancingAction[] = [];
  assetClasses.forEach(assetClass => {
    const comparisonData = comparisonResult.byAssetClass[assetClass];
    if (comparisonData && comparisonData.action !== 'OK') {
      rebalancingActions.push({
        assetClass: getAssetClassName(assetClass),
        action: comparisonData.action === 'COMPRA' ? 'buy' : 'sell',
        amount: Math.abs(comparisonData.differenceValue),
      });
    }
  });

  // D-RB6: the classes of the table inside their band, the count the page's ring prints.
  const classesInBand = assetClassData.filter((item) => comparisonResult.byAssetClass[item.assetClass]?.action === 'OK').length;

  return {
    byAssetClass: assetClassData,
    rebalancingNeeded: rebalancingActions.length > 0,
    rebalancingActions,
    hasTargets,
    classesInBand,
    classCount: assetClassData.length,
    bandLabel: describeBand(band),
  };
}

/**
 * Prepare historical data from snapshots
 */
function prepareHistoryData(snapshots: MonthlySnapshot[]): HistoryData {
  if (snapshots.length === 0) {
    return {
      netWorthEvolution: [],
      assetClassEvolution: [],
      yoyComparison: [],
    };
  }

  // Sort snapshots by date
  const sorted = [...snapshots].sort((a, b) => {
    if (a.year !== b.year) return a.year - b.year;
    return a.month - b.month;
  });

  const latestSnapshot = sorted[sorted.length - 1];
  const oldestSnapshot = sorted[0];

  // Net worth evolution
  const netWorthEvolution: NetWorthDataPoint[] = sorted.map(s => ({
    date: `${s.year}-${String(s.month).padStart(2, '0')}`,
    totalNetWorth: s.totalNetWorth,
    liquidNetWorth: s.liquidNetWorth,
    illiquidNetWorth: s.illiquidNetWorth || 0,
    note: s.note,
  }));

  // Asset class evolution
  const assetClassEvolution = sorted.map(s => ({
    date: `${s.year}-${String(s.month).padStart(2, '0')}`,
    equity: s.byAssetClass?.equity || 0,
    bonds: s.byAssetClass?.bonds || 0,
    crypto: s.byAssetClass?.crypto || 0,
    realestate: s.byAssetClass?.realestate || 0,
    commodity: s.byAssetClass?.commodity || 0,
    cash: s.byAssetClass?.cash || 0,
  }));

  // YoY comparison
  const yoyComparison = calculateYoYComparison(sorted);

  // Total growth calculation
  const totalGrowthAbsolute = latestSnapshot.totalNetWorth - oldestSnapshot.totalNetWorth;
  const totalGrowth = oldestSnapshot.totalNetWorth > 0
    ? (totalGrowthAbsolute / oldestSnapshot.totalNetWorth) * 100
    : 0;

  return {
    netWorthEvolution,
    assetClassEvolution,
    yoyComparison,
    latestSnapshot,
    oldestSnapshot,
    totalGrowth,
    totalGrowthAbsolute,
  };
}

/**
 * Calculate year-over-year comparison from snapshots.
 *
 * Uses December of the previous year as the starting baseline for each year
 * so that January's performance is included in the annual delta (contiguous
 * periods, no month lost). Falls back to first snapshot of the year itself
 * when no prior December exists.
 */
function calculateYoYComparison(snapshots: MonthlySnapshot[]): YoYDataPoint[] {
  const yearlyData: Record<number, MonthlySnapshot[]> = {};

  snapshots.forEach(snapshot => {
    if (!yearlyData[snapshot.year]) {
      yearlyData[snapshot.year] = [];
    }
    yearlyData[snapshot.year].push(snapshot);
  });

  const years = Object.keys(yearlyData).map(Number).sort();
  const yoyData: YoYDataPoint[] = [];

  years.forEach(year => {
    const yearSnapshots = yearlyData[year].sort((a, b) => a.month - b.month);
    const endValue = yearSnapshots[yearSnapshots.length - 1].totalNetWorth;

    // Use December of previous year as baseline so January is included in the delta.
    // Falls back to first snapshot of this year when prior December doesn't exist.
    const prevYearSnapshots = yearlyData[year - 1];
    const decPrevYear = prevYearSnapshots
      ? [...prevYearSnapshots].sort((a, b) => a.month - b.month).at(-1)
      : undefined;
    const startValue = decPrevYear
      ? decPrevYear.totalNetWorth
      : yearSnapshots[0].totalNetWorth;

    const growth = endValue - startValue;
    const growthPercent = startValue > 0 ? (growth / startValue) * 100 : 0;

    yoyData.push({
      year,
      startValue,
      endValue,
      growth,
      growthPercent,
    });
  });

  return yoyData;
}

/**
 * Prepare cashflow data from expenses
 */
function prepareCashflowData(expenses: Expense[], historyFloorYear: number | null): CashflowData {
  if (expenses.length === 0) {
    return {
      totalIncome: 0,
      totalExpenses: 0,
      netCashflow: 0,
      incomeToExpenseRatio: 0,
      byCategory: [],
      monthlyTrend: [],
      numberOfMonthsTracked: 0,
      averageMonthlySavings: 0,
      windowMonths: [],
      historyFloorYear,
    };
  }

  let totalIncome = 0;
  let totalExpenses = 0;

  // Keyed by category id (name-fallback for legacy rows): two same-named categories
  // are two distinct documents and must stay two rows — see lib/utils/expenseGrouping.ts.
  // The qualifier is transient: it feeds label disambiguation and never reaches the PDF type.
  const categoryMap: Record<string, CategoryBreakdown & { qualifier: string }> = {};
  const monthsSet = new Set<string>();

  expenses.forEach(expense => {
    const amount = Math.abs(expense.amount);

    // Track unique months
    const date = expense.date;
    const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    monthsSet.add(monthKey);

    if (expense.type === 'transfer') return;
    if (expense.type === 'income') {
      totalIncome += amount;
    } else {
      totalExpenses += amount;

      // Aggregate by category
      const key = getCategoryKey(expense);
      if (!categoryMap[key]) {
        categoryMap[key] = {
          categoryName: getCategoryName(expense),
          qualifier: EXPENSE_TYPE_LABELS[expense.type as ExpenseType] ?? '',
          amount: 0,
          percent: 0,
          transactionCount: 0,
        };
      }
      categoryMap[key].amount += amount;
      categoryMap[key].transactionCount += rowCountOf(expense);
    }
  });

  // Calculate percentages and sort by amount
  const byCategory = Object.entries(categoryMap).map(([key, cat]) => ({ key, ...cat }));
  byCategory.forEach(cat => {
    cat.percent = totalExpenses > 0 ? (cat.amount / totalExpenses) * 100 : 0;
  });
  byCategory.sort((a, b) => b.amount - a.amount);

  // Take top 5 categories; a name shared by two keys in the rendered slice gets its
  // type qualifier appended ("Casa (Spese Fisse)").
  const topSlice = byCategory.slice(0, 5);
  const labels = resolveDisplayLabels(
    topSlice.map(({ key, categoryName, qualifier }) => ({ key, name: categoryName, qualifier }))
  );
  // Built field by field: the qualifier has done its job inside the label and must not
  // reach the PDF as a column of its own.
  const topCategories: CategoryBreakdown[] = topSlice.map(
    ({ key, categoryName, amount, percent, transactionCount }) => ({
      categoryName: labels.get(key) ?? categoryName,
      amount,
      percent,
      transactionCount,
    })
  );

  const netCashflow = totalIncome - totalExpenses;
  const incomeToExpenseRatio = totalExpenses > 0 ? totalIncome / totalExpenses : 0;

  // Calculate number of months tracked and average monthly savings
  const numberOfMonthsTracked = monthsSet.size;
  const averageMonthlySavings = numberOfMonthsTracked > 0 ? netCashflow / numberOfMonthsTracked : 0;

  return {
    totalIncome,
    totalExpenses,
    netCashflow,
    incomeToExpenseRatio,
    byCategory: topCategories,
    monthlyTrend: [],
    numberOfMonthsTracked,
    averageMonthlySavings,
    // Zero-padded and sorted, so 'YYYY-MM' sorts chronologically as a string.
    windowMonths: Array.from(monthsSet).sort(),
    historyFloorYear,
  };
}

/**
 * Prepare FIRE data with metrics
 */
async function prepareFireData(
  userId: string,
  expenses: Expense[],
  currentNetWorth: number
): Promise<FireData> {
  const now = new Date();
  const annualExpenses = computeLastYearExpenses(expenses, now);
  const annualIncome = calculateTotalIncome(selectExpensesBetween(expenses, new Date(getItalyYear(now), 0, 1), now));

  // Get user settings for safe withdrawal rate
  const settings = await getSettings(userId);
  const safeWithdrawalRate = settings?.withdrawalRate ?? 4.0; // Default 4% if not set
  const fireMetrics = calculateFIREMetrics(currentNetWorth, annualExpenses, safeWithdrawalRate);

  return {
    fireNumber: fireMetrics.fireNumber,
    currentNetWorth,
    progressToFI: fireMetrics.progressToFI,
    annualExpenses,
    annualIncome,
    monthlyAllowance: fireMetrics.monthlyAllowance,
    dailyAllowance: fireMetrics.dailyAllowance,
    safeWithdrawalRate,
    yearsOfExpensesCovered: fireMetrics.yearsOfExpenses,
    currentWithdrawalRate: fireMetrics.currentWR,
  };
}

/**
 * Prepare performance data with all metrics for the selected time period.
 *
 * Fetches performance metrics (ROI, CAGR, TWR, IRR, Sharpe, Drawdown, YOC, Current Yield)
 * for the specified time filter: the current year is the page's YTD, a past year its January to
 * December custom range, the total its ALL.
 *
 * Monthly exports are not supported as performance metrics require multiple time periods.
 *
 * The report measures the SAME base as the Rendimenti page: the snapshots are projected through
 * `resolvePerformanceBase` (the one resolution, doc/guide/rendimenti.md) and the pension boundary
 * flows ride along. Until 2026-09-07 this was a third call site on the RAW snapshots — the whole
 * net worth, house included, with no pension flow — so the PDF printed a different TWR and ROI
 * from the page under the same title, and told no one which perimeter it meant.
 *
 * @param userId - User ID for fetching settings and dividends
 * It reads the COMPLETE series of snapshots itself, never the exported year's slice: the year is opened by
 * the December before it, and the base (the pension entry month, the measured flows) is resolved
 * on the whole history as the page does (doc/rendimenti-review/ren3a.md § 2). Never the list of the page that opened
 * the dialog either: it can hold a value of before for a month closed meanwhile (ren15b.md § 4.2 rule 6).
 *
 * @param assets - Every asset of the account, to resolve the base
 * @param timeFilter - Time filter ('yearly' or 'total', monthly returns null)
 * @param flows - The export's one read of the expenses, closed months as totals, with the copy of the running month
 * @param selectedYear - User-selected year for yearly exports (affects period label)
 * @returns PerformanceData with metrics, period label and base label, or null if insufficient data
 */
async function preparePerformanceData(
  userId: string,
  assets: Asset[],
  timeFilter: TimeFilter = 'total',
  { rows, capture, transfers }: PerformanceFlows,
  liveContributions: Awaited<ReturnType<typeof getPensionContributions>>,
  selectedYear?: number
): Promise<PerformanceData | null> {
  // Early exit for monthly exports (performance metrics not meaningful for single month)
  if (timeFilter === 'monthly') {
    return null;
  }

  const now = new Date();
  const currentYear = getItalyYear(now);
  const isPastYear = selectedYear != null && selectedYear < currentYear;
  const timePeriod: TimePeriod = timeFilter !== 'yearly' ? 'ALL' : isPastYear ? 'CUSTOM' : 'YTD';
  const customStart = timePeriod === 'CUSTOM' ? { year: selectedYear!, month: 1 } : undefined;
  const customEnd = timePeriod === 'CUSTOM' ? { year: selectedYear!, month: 12 } : undefined;

  try {
    // Settings (risk-free rate, dividend category, the three base toggles), the pension
    // contributions the base needs to place the funds' entry and their flows, and the trade ledger
    // the measured boundary flows prefer — the SAME inputs the page and the service give the base,
    // or the report prints a different TWR under the same title (the owner's own export showed
    // 26,05% against the page's 27,08% while the ledger was left out, 2026-09-07).
    const [allSnapshots, settings, liveTrades, liveDividends, anchors] = await Promise.all([
      getUserSnapshots(userId),
      getSettings(userId),
      getAssetTransactions(userId),
      getDividendReceipts(userId),
      readMarketAnchors(),
    ]);
    // Typed rate, else the ECB estimate: the SAME resolution the page runs (`resolvePerformanceSetup`).
    const riskFreeRate = resolveRiskFreeRate(settings?.riskFreeRate, anchors).value;
    const dividendCategoryId = settings?.dividendIncomeCategoryId;
    // Closed months live, the running month from the copy of its snapshot: the page's own resolution (D-REN82).
    const captureDay = measuredCaptureDay(capture, now);
    const expenses = measuredExpenses(rows, capture, now);
    const { snapshots, contributions, trades, dividends, waitingDividends } = measuredInputs(
      { snapshots: [...allSnapshots].sort((a, b) => a.year - b.year || a.month - b.month), contributions: liveContributions, trades: liveTrades, dividends: liveDividends },
      capture,
      now
    );
    const base = resolvePerformanceBase({ snapshots, assets, contributions, settings, trades });
    // The page's branch corrections (doc/rendimenti-misura § 5.2): registry, ledger, exclusions.
    const returnFlows: ReturnFlowContext = { dividends, waitingDividends, trades, transfers, contributions, contributionContext: base.contributionContext, boundary: base.boundary, excludedAssetIds: base.excludedAssetIds };

    // Calculate base performance metrics on the projected snapshots, both flow channels merged in
    const metrics = await calculatePerformanceForPeriod(
      userId,
      base.snapshots,
      timePeriod,
      riskFreeRate,
      customStart,
      customEnd,
      expenses,
      dividendCategoryId,
      base.pensionFlows,
      base.portfolioFlows,
      returnFlows,
      now,
      captureDay
    );

    // Early exit if insufficient data (< 2 snapshots)
    if (metrics.hasInsufficientData) {
      return null;
    }

    // YOC and current yield need the Admin SDK: the same route Rendimenti asks, with the report's
    // one window. A yield that cannot be read leaves the report without it (the metrics above
    // stand), as the page does.
    const REPORT_YIELD_KEY = 'report';
    try {
      const yieldsByKey = await fetchPerformanceYields(userId, [
        { key: REPORT_YIELD_KEY, startDate: metrics.startDate, dividendEndDate: metrics.dividendEndDate, numberOfMonths: metrics.numberOfMonths },
      ]);
      Object.assign(metrics, yieldsByKey[REPORT_YIELD_KEY]);
    } catch (error) {
      console.warn('Dividend yields not read for the PDF:', error);
    }

    // Generate period label for display
    const displayYear = selectedYear ?? getItalyYear(now);
    const periodLabel = timeFilter === 'yearly'
      ? (isPastYear ? `Anno ${displayYear}` : `YTD ${displayYear}`)
      : 'Storico Totale';

    const endMonth = metrics.endMonth ?? italyMonthOf(metrics.endDate);
    const closesInRunningMonth = captureDay !== null && captureDay.slice(0, 7) === italyMonthLabel(endMonth);

    return {
      metrics,
      periodLabel,
      baseLabel: describeMeasurementBase(base),
      drawdown: resolveDrawdownStory(selectSnapshotsForMetrics(base.snapshots, metrics), metrics.cashFlows),
      endDay: closesInRunningMonth ? captureDay : null,
      capitalEntered: summarizeCapitalEntered(metrics.cashFlows, metrics.numberOfMonths),
      distributions: sumDistributions(expenses, returnFlows, dividendCategoryId, metrics.startDate, italyMonthEnd(endMonth)),
    };

  } catch (error) {
    console.error('Error preparing performance data for PDF:', error);
    return null;
  }
}

/**
 * Prepare summary data aggregating key metrics
 */
function prepareSummaryData(
  data: PDFSectionData,
  context: PDFDataContext,
  sections: SectionSelection,
  expenses: Expense[]
): SummaryData {
  const portfolio = data.portfolio;
  const allocation = data.allocation;
  const fire = data.fire;
  const cashflow = data.cashflow;

  // Determine top asset class
  let topAssetClass = 'N/A';
  if (allocation && allocation.byAssetClass.length > 0) {
    const sorted = [...allocation.byAssetClass].sort((a, b) => b.currentValue - a.currentValue);
    topAssetClass = sorted[0].displayName;
  }

  // D-RB6: how many classes sit inside their band of the saved rule — the page's «N su M in banda».
  // The old score (100 − mean |drift| × 5) is gone with the page's.
  const allocationInBand =
    allocation && allocation.hasTargets && (allocation.classCount ?? 0) > 0
      ? { inBand: allocation.classesInBand ?? 0, total: allocation.classCount ?? 0, bandLabel: allocation.bandLabel ?? '5/25' }
      : null;

  // Build sections included list
  const sectionsIncluded: string[] = [];
  if (sections.portfolio) sectionsIncluded.push('Portfolio Assets');
  if (sections.allocation) sectionsIncluded.push('Asset Allocation');
  if (sections.history) sectionsIncluded.push('Storico Patrimonio');
  if (sections.cashflow) sectionsIncluded.push('Entrate e Uscite');
  if (sections.performance) sectionsIncluded.push('Performance Portafoglio');
  if (sections.fire) sectionsIncluded.push('FIRE Calculator');
  if (sections.summary) sectionsIncluded.push('Riepilogo');

  return {
    totalNetWorth: portfolio?.totalValue || 0,
    liquidNetWorth: portfolio?.liquidValue || 0,
    assetCount: portfolio?.assets.length || 0,
    topAssetClass,
    weightedTER: portfolio?.weightedTER || 0,
    unrealizedGains: portfolio?.totalUnrealizedGains || 0,
    allocationInBand,
    fireProgress: fire?.progressToFI || 0,
    incomeToExpenseRatio: cashflow?.incomeToExpenseRatio || 0,
    generatedAt: context.generatedAt,
    sectionsIncluded,
    dataCompleteness: {
      snapshotCount: context.snapshots.length,
      assetCount: context.assets.length,
      expenseCount: expenses.reduce((count, row) => count + rowCountOf(row), 0),
    },
  };
}

/**
 * Helper: Get Italian display name for asset class
 */
function getAssetClassName(assetClass: string): string {
  const names: Record<string, string> = {
    equity: 'Azionario',
    bonds: 'Obbligazionario',
    crypto: 'Criptovalute',
    realestate: 'Immobiliare',
    commodity: 'Materie Prime',
    cash: 'Liquidità',
    trendFollowing: 'Trend Following',
    carry: 'Carry',
  };
  return names[assetClass] || assetClass;
}

