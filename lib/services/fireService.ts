import {
  CoastFirePensionInput,
  CoastFireTaxBracket,
  MonthlySnapshot,
  FIREProjectionScenarios,
  FIREScenarioParams,
  FIREProjectionYearData,
  FIREProjectionResult,
} from '@/types/assets';
import { Expense } from '@/types/expenses';
import { MONTH_NAMES } from '@/lib/constants/months';
import { getItalyMonth, getItalyMonthYear, getItalyYear, toDate } from '@/lib/utils/dateHelpers';
import { resolveTaxYear, TAX_YEARS } from '@/lib/payslips/tax/params';
import { realReturn } from '@/lib/utils/realReturn';
import { resolveGainShare, resolveTaxMultiplier } from '@/lib/utils/withdrawalTax';
import { buildFlowSchedule, flowsRequirementAdjustment, type DatedFlowsInput, type FlowSchedule } from '@/lib/utils/datedFlows';
import { quotaAtTarget } from '@/lib/utils/fireDepletion';
import { FIRE_HISTORY_LOOKBACK_MONTHS } from '@/lib/utils/expenseWindows';
import { calculateTotalExpenses, calculateTotalIncome, getExpensesByDateRange } from './expenseService';

export interface FIREMetrics {
  // Input values
  currentNetWorth: number;
  annualExpenses: number;
  withdrawalRate: number;

  // Calculated values
  fireNumber: number;
  progressToFI: number; // Percentage
  annualAllowance: number; // Annual withdrawal allowance based on safe withdrawal rate
  monthlyAllowance: number; // Monthly withdrawal allowance (annualAllowance / 12)
  dailyAllowance: number; // Daily withdrawal allowance (annualAllowance / 365)
  currentWR: number; // Current withdrawal rate
  yearsOfExpenses: number; // Years of expenses covered by current net worth

  // Liquid/illiquid breakdown (0 when not provided)
  liquidNetWorth: number;
  illiquidNetWorth: number;
  liquidAnnualAllowance: number;
  illiquidAnnualAllowance: number;
  liquidYearsOfExpenses: number; // Years covered by liquid assets only (most actionable — no asset sales needed)
  illiquidYearsOfExpenses: number; // Years covered by illiquid assets only
}

export interface PlannedFIREMetrics {
  // Input values
  plannedAnnualExpenses: number;
  withdrawalRate: number;

  // Calculated values
  plannedFireNumber: number;
  plannedProgressToFI: number; // Percentage
}

export interface MonthlyFIREData {
  year: number;
  month: number;
  monthLabel: string;
  income: number;
  expenses: number;
  monthlyAllowance: number;
  netWorth: number;
}

export interface HistoricalFIRERunwayPoint {
  year: number;
  month: number;
  monthLabel: string;
  trailing12mExpenses: number;
  fireNetWorthUsed: number;
  liquidNetWorth: number;
  yearsOfExpenses: number | null;
  liquidYearsOfExpenses: number | null;
  fireProgressToFI: number | null;
  targetYearsOfExpenses: number | null;
}

export interface HistoricalFIRERunwaySummary {
  currentMonthLabel: string | null;
  currentYearsOfExpenses: number | null;
  currentLiquidYearsOfExpenses: number | null;
  totalDeltaVs12Months: number | null;
  liquidDeltaVs12Months: number | null;
  currentProgressToFI: number | null;
  targetYearsOfExpenses: number | null;
}

export interface FIRESensitivityCell {
  annualExpenses: number;
  annualSavings: number;
  yearsToFIRE: number | null;
  isBaseline: boolean;
  relationToBaseline: 'baseline' | 'better' | 'worse' | 'neutral';
  /** § 21 RE7: the share of the FIRE number at the target age (ratio); present only when the matrix was asked for `targetYears`. */
  quotaAtTarget?: number | null;
  /** The cell reaches the FIRE within the target age («100%+»). */
  quotaReached?: boolean;
}

interface FIRESensitivityColumn {
  annualSavings: number;
  label: string;
  isBaseline: boolean;
}

interface FIRESensitivityRow {
  annualExpenses: number;
  multiplier: number;
  label: string;
  cells: FIRESensitivityCell[];
}

export interface FIRESensitivityMatrix {
  columns: FIRESensitivityColumn[];
  rows: FIRESensitivityRow[];
  baselineAnnualExpenses: number;
  baselineAnnualSavings: number;
  baselineYearsToFIRE: number | null;
  /** § 21 RE6–RE7: the cells read as a share of the FIRE number at `targetYears` (the plan's own cell never reaches it). */
  byQuota?: boolean;
  targetYears?: number;
}

export interface CoastFIREMetrics {
  yearsToRetirement: number;
  fireNumberAtRetirement: number; // Legacy alias kept aligned with retirementCapitalRequired
  coastFireNumberToday: number;
  progressToCoastFI: number;
  gapToCoastFI: number;
  futureValueAtRetirementWithoutNewContributions: number;
  retirementCapitalRequired: number;
  steadyStatePortfolioNeed: number;
  totalNetAnnualPensionAtRetirement: number;
  totalNetAnnualPensionAtSteadyState: number;
  annualPortfolioNeedAtRetirement: number;
  annualPortfolioNeedAtSteadyState: number;
  latestPensionStartAge: number;
  latestPensionStartDate: string | null;
  isCoastReached: boolean;
  // §17 RCO2: the capital the Base series of the chart holds at the target age (the lumps included): `R_T + M·(1+r)^T`,
  // `M` = free capital − the Coast number. One margin, three dates: see RCO3.
  capitalAtRetirementOnCourse: number;
  // §17 RCO3: the third stage, at the end of the bridge `H` years after the target (0 = no pension and no unlock after it).
  regimeYears: number;
  regimeCapitalRequired: number;
  capitalAtRegimeOnCourse: number;
}

export interface CoastFIREPensionBreakdown {
  id: string;
  label: string;
  startDate: string | null;
  startAge: number;
  yearsUntilStart: number;
  /** RN7: the gross a year, at today's prices (monthly × months, as the INPS simulator gives it). */
  grossAnnualRealAtStart: number;
  netAnnualRealAtStart: number;
  isActiveAtRetirement: boolean;
}

interface CoastFIREScenarioMetrics extends CoastFIREMetrics {
  scenarioKey: 'bear' | 'base' | 'bull';
  label: string;
  realReturnRate: number;
  pensionBreakdown: CoastFIREPensionBreakdown[];
}

export interface CoastFIREProjectionPoint {
  yearOffset: number;
  calendarYear: number;
  age: number;
  bearPortfolioValue: number;
  basePortfolioValue: number;
  bullPortfolioValue: number;
  fireNumberTarget: number;
}

export interface CoastFIREProjectionResult {
  currentAge: number;
  retirementAge: number;
  annualExpenses: number;
  withdrawalRate: number;
  currentNetWorth: number;
  scenarios: {
    bear: CoastFIREScenarioMetrics;
    base: CoastFIREScenarioMetrics;
    bull: CoastFIREScenarioMetrics;
  };
  projectionData: CoastFIREProjectionPoint[];
}

interface MonthlyExpenseAggregate {
  income: number;
  expenses: number;
}

const EXPENSE_MULTIPLIERS = [0.8, 0.9, 1.0, 1.1, 1.2] as const;
const SAVINGS_MULTIPLIERS = [0.75, 1.0, 1.25, 1.5] as const;
const SAVINGS_FALLBACK_VALUES = [0, 5000, 10000, 20000] as const;
// R3 (doc/buste-paga/README.md § 17, D-BU3): the default brackets ARE the law's file of the tax year
// (`lib/payslips/tax/years/`, the one place a bracket is written with its source), never a second copy. RN8
// (doc/fire-ipotesi/README.md § 23.6): from 2026 they are 23% up to 28.000 €, 33% up to 50.000 €, 43% above.
const lawBracketsOf = (params: { irpefBrackets: ReadonlyArray<{ upTo: number | null; rate: number }> }): CoastFireTaxBracket[] =>
  params.irpefBrackets.map((bracket) => ({ id: `irpef-${bracket.rate}`, upTo: bracket.upTo, rate: bracket.rate }));
// The defaults before RN8 (the 2022 brackets). A saved list equal to them, once normalised, was never
// touched by the user: it reads as the current defaults (D-FC7), and Firestore follows at the next save.
const LEGACY_DEFAULT_COAST_FIRE_TAX_BRACKETS: ReadonlyArray<Pick<CoastFireTaxBracket, 'upTo' | 'rate'>> = [
  { upTo: 15000, rate: 23 },
  { upTo: 28000, rate: 25 },
  { upTo: 50000, rate: 35 },
  { upTo: null, rate: 43 },
];

interface CoastFIRERetirementNeeds {
  retirementCapitalRequired: number;
  steadyStatePortfolioNeed: number;
  totalNetAnnualPensionAtRetirement: number;
  totalNetAnnualPensionAtSteadyState: number;
  annualPortfolioNeedAtRetirement: number;
  annualPortfolioNeedAtSteadyState: number;
  latestPensionStartAge: number;
  latestPensionStartDate: string | null;
  pensionBreakdown: CoastFIREPensionBreakdown[];
  // §17 RCO3: the walk's horizon `H` and the fund inflow that lands on it (read-only extras, no calculation changes).
  walkYears: number;
  inflowAtHorizon: number;
}

/**
 * A one-off capital arrival inside the backward retirement walk (a pension fund
 * unlocking). `amount` is already expressed in value AT the inflow year — growing it there is
 * the caller's model decision.
 */
export interface CapitalInflow {
  yearsFromRetirement: number; // 0 = at retirement; whole years (rounded)
  amount: number;
}

/**
 * A pension-fund inflow at TODAY's value, as produced by `resolvePensionLockState` — the Coast
 * functions grow it to the inflow year with each scenario's own real return.
 */
export interface PensionCapitalInflowToday {
  yearsFromNow: number;
  amountToday: number;
}

/**
 * Convert today-valued pension inflows into walk inflows for one scenario.
 *
 * The fund compounds at the scenario real return from today until it merges. When it unlocks
 * BEFORE the retirement age the merged capital keeps compounding at the same rate, so growing
 * straight to retirement (yearsFromRetirement 0) is exact, not an approximation — hence
 * growthYears = max(yearsFromNow, yearsToRetirement).
 */
function toRetirementWalkInflows(
  inflowsToday: PensionCapitalInflowToday[] | undefined,
  yearsToRetirement: number,
  realReturnRate: number
): CapitalInflow[] {
  return (inflowsToday ?? [])
    .filter((inflow) => Number.isFinite(inflow.amountToday) && inflow.amountToday > 0)
    .map((inflow) => ({
      yearsFromRetirement: Math.max(0, inflow.yearsFromNow - yearsToRetirement),
      amount:
        inflow.amountToday *
        Math.pow(1 + realReturnRate / 100, Math.max(inflow.yearsFromNow, yearsToRetirement)),
    }));
}

function getYearMonthKey(year: number, month: number): string {
  return `${year}-${month}`;
}

function formatSnapshotMonthLabel(year: number, month: number): string {
  return `${month.toString().padStart(2, '0')}/${year}`;
}

function formatMonthMultiplier(multiplier: number): string {
  const percentage = Math.round((multiplier - 1) * 100);
  if (percentage === 0) return 'Base';
  return percentage > 0 ? `+${percentage}%` : `${percentage}%`;
}

function formatSavingsColumnLabel(amount: number): string {
  if (amount === 0) return '€0';
  if (amount % 1000 === 0) return `€${amount / 1000}k`;
  return `€${Math.round(amount)}`;
}

/** The law's brackets of `year` (default: today's Italian tax year; the latest file stands in when the year has none). */
export function getDefaultCoastFireTaxBrackets(year: number = getItalyYear()): CoastFireTaxBracket[] {
  return lawBracketsOf(resolveTaxYear(year).params);
}

const sameBrackets = (
  left: ReadonlyArray<{ upTo: number | null; rate: number }>,
  right: ReadonlyArray<{ upTo: number | null; rate: number }>
): boolean =>
  left.length === right.length && left.every((bracket, index) => bracket.upTo === right[index].upTo && bracket.rate === right[index].rate);

/**
 * Whether a normalised list is the law's own — of ANY tax year with a file, or the pre-RN8 defaults — and so no
 * correction at all (R3, D-BU3). A copy of last year's law saved by an old «Salva» must not freeze the FIRE on it
 * when the new year's file arrives: only a list that differs from every law is a simulated reform.
 */
export function isLawCoastFireTaxBrackets(brackets: ReadonlyArray<{ upTo: number | null; rate: number }>): boolean {
  return sameBrackets(brackets, LEGACY_DEFAULT_COAST_FIRE_TAX_BRACKETS) || TAX_YEARS.some((params) => sameBrackets(brackets, params.irpefBrackets));
}

/** Whether a SAVED list is a correction (a reform the reader simulates) and not the law as written. */
export function isCoastFireTaxBracketsOverride(brackets?: CoastFireTaxBracket[]): boolean {
  return Array.isArray(brackets) && brackets.length > 0 && !isLawCoastFireTaxBrackets(normalizeCoastFireTaxBrackets(brackets));
}

export function normalizeCoastFireTaxBrackets(
  brackets?: CoastFireTaxBracket[]
): CoastFireTaxBracket[] {
  if (!Array.isArray(brackets) || brackets.length === 0) {
    return getDefaultCoastFireTaxBrackets();
  }

  const cleaned = brackets
    .map((bracket, index) => {
      const hasFiniteUpperBound =
        bracket.upTo !== null && bracket.upTo !== undefined && Number.isFinite(bracket.upTo);
      const upTo = hasFiniteUpperBound ? Math.max(Number(bracket.upTo), 0) : null;
      const rate = Number.isFinite(bracket.rate) ? Math.min(Math.max(Number(bracket.rate), 0), 100) : NaN;

      if (!Number.isFinite(rate)) return null;
      if (upTo !== null && upTo <= 0) return null;

      return {
        id: bracket.id || `coast-fire-tax-${index + 1}`,
        upTo,
        rate,
      };
    })
    .filter((bracket): bracket is CoastFireTaxBracket => bracket !== null);

  if (cleaned.length === 0) {
    return getDefaultCoastFireTaxBrackets();
  }

  const bounded = cleaned
    .filter((bracket) => bracket.upTo !== null)
    .sort((left, right) => (left.upTo ?? 0) - (right.upTo ?? 0));
  const openEnded = cleaned.filter((bracket) => bracket.upTo === null);
  const normalized: CoastFireTaxBracket[] = [];
  let previousUpperBound = 0;

  bounded.forEach((bracket, index) => {
    if ((bracket.upTo ?? 0) <= previousUpperBound) return;
    normalized.push({
      id: bracket.id || `coast-fire-tax-bounded-${index + 1}`,
      upTo: bracket.upTo,
      rate: bracket.rate,
    });
    previousUpperBound = bracket.upTo ?? previousUpperBound;
  });

  const topRate =
    openEnded[openEnded.length - 1]?.rate ??
    normalized[normalized.length - 1]?.rate ??
    getDefaultCoastFireTaxBrackets().at(-1)!.rate;

  normalized.push({
    id: openEnded[openEnded.length - 1]?.id || 'coast-fire-tax-top',
    upTo: null,
    rate: topRate,
  });

  if (isLawCoastFireTaxBrackets(normalized)) return getDefaultCoastFireTaxBrackets();

  return normalized;
}

export function normalizeCoastFirePensions(
  pensions?: CoastFirePensionInput[]
): CoastFirePensionInput[] {
  if (!Array.isArray(pensions) || pensions.length === 0) {
    return [];
  }

  const validIsoDatePattern = /^\d{4}-\d{2}-\d{2}$/;

  return pensions
    .map((pension, index) => ({
      id: pension.id || `coast-fire-pension-${index + 1}`,
      label: pension.label?.trim() || `Pensione ${index + 1}`,
      grossMonthlyAmount: Number.isFinite(pension.grossMonthlyAmount)
        ? Math.max(Number(pension.grossMonthlyAmount), 0)
        : 0,
      monthsPerYear: Number.isFinite(pension.monthsPerYear)
        ? Math.max(Math.round(Number(pension.monthsPerYear)), 0)
        : 0,
      startDate:
        typeof pension.startDate === 'string' && validIsoDatePattern.test(pension.startDate.trim())
          ? pension.startDate.trim()
          : undefined,
      startAge: Number.isFinite(pension.startAge) ? Math.round(Number(pension.startAge)) : undefined,
    }))
    .filter(
      (pension) =>
        pension.grossMonthlyAmount > 0 &&
        pension.monthsPerYear > 0 &&
        (
          pension.startDate !== undefined ||
          (pension.startAge !== undefined && pension.startAge >= 18 && pension.startAge <= 100)
        )
    );
}

function addYearsToDate(date: Date, years: number): Date {
  const nextDate = new Date(date);
  nextDate.setFullYear(nextDate.getFullYear() + years);
  return nextDate;
}

function parseIsoDate(dateString: string | undefined): Date | null {
  if (!dateString) return null;
  const parsed = new Date(`${dateString}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function calculateYearsDifference(date: Date, referenceDate: Date): number {
  const millisecondsPerYear = 1000 * 60 * 60 * 24 * 365.2425;
  return (date.getTime() - referenceDate.getTime()) / millisecondsPerYear;
}

function resolveCoastFirePensionStart(
  pension: CoastFirePensionInput,
  currentAge: number,
  currentDate: Date
): { startDate: Date | null; startDateIso: string | null; startAge: number } {
  const explicitStartDate = parseIsoDate(pension.startDate);

  if (explicitStartDate) {
    return {
      startDate: explicitStartDate,
      startDateIso: pension.startDate ?? null,
      startAge: currentAge + Math.max(calculateYearsDifference(explicitStartDate, currentDate), 0),
    };
  }

  const legacyStartAge = Number.isFinite(pension.startAge) ? Number(pension.startAge) : currentAge;
  const derivedStartDate = addYearsToDate(currentDate, Math.max(legacyStartAge - currentAge, 0));

  return {
    startDate: derivedStartDate,
    startDateIso: derivedStartDate.toISOString().slice(0, 10),
    startAge: legacyStartAge,
  };
}

export function calculateProgressiveTax(
  annualGrossIncome: number,
  taxBrackets: CoastFireTaxBracket[]
): number {
  if (!Number.isFinite(annualGrossIncome) || annualGrossIncome <= 0) {
    return 0;
  }

  const normalizedBrackets = normalizeCoastFireTaxBrackets(taxBrackets);
  let tax = 0;
  let previousUpperBound = 0;

  for (const bracket of normalizedBrackets) {
    const currentUpperBound = bracket.upTo ?? annualGrossIncome;
    const taxableAmount = Math.max(Math.min(annualGrossIncome, currentUpperBound) - previousUpperBound, 0);

    if (taxableAmount > 0) {
      tax += taxableAmount * (bracket.rate / 100);
    }

    if (bracket.upTo === null || annualGrossIncome <= currentUpperBound) {
      break;
    }

    previousUpperBound = currentUpperBound;
  }

  return tax;
}

export function calculateCoastFireNetRealAnnualPension(
  pension: CoastFirePensionInput,
  currentAge: number,
  // RN7 (doc/fire-ipotesi/README.md § 23.6, D-FC4/D-FC5): the gross is already at today's prices, as the INPS
  // simulator «La mia pensione futura» gives it, so no inflation divides it. Kept for the callers' signature.
  _inflationRate: number,
  taxBrackets: CoastFireTaxBracket[],
  currentDate: Date = new Date()
): CoastFIREPensionBreakdown {
  const normalizedPension = normalizeCoastFirePensions([pension])[0];

  if (!normalizedPension) {
    return {
      id: pension.id,
      label: pension.label || 'Pensione',
      startDate: pension.startDate ?? null,
      startAge: pension.startAge ?? currentAge,
      yearsUntilStart: 0,
      grossAnnualRealAtStart: 0,
      netAnnualRealAtStart: 0,
      isActiveAtRetirement: false,
    };
  }

  const resolvedStart = resolveCoastFirePensionStart(normalizedPension, currentAge, currentDate);
  const yearsUntilStart =
    resolvedStart.startDate !== null
      ? Math.max(calculateYearsDifference(resolvedStart.startDate, currentDate), 0)
      : Math.max(resolvedStart.startAge - currentAge, 0);
  // The brackets apply at constant prices too, on the same gross (as before, on the deflated one).
  const grossAnnualRealAtStart = normalizedPension.grossMonthlyAmount * normalizedPension.monthsPerYear;
  const annualTax = calculateProgressiveTax(grossAnnualRealAtStart, taxBrackets);

  return {
    id: normalizedPension.id,
    label: normalizedPension.label,
    startDate: resolvedStart.startDateIso,
    startAge: resolvedStart.startAge,
    yearsUntilStart,
    grossAnnualRealAtStart,
    netAnnualRealAtStart: Math.max(grossAnnualRealAtStart - annualTax, 0),
    isActiveAtRetirement: false,
  };
}

function growValueByRealReturn(value: number, realReturnRate: number, years: number): number {
  if (years <= 0) return value;
  return value * Math.pow(1 + (realReturnRate / 100), years);
}

function roundRunwayYears(value: number): number {
  return Math.round(value * 10) / 10;
}

function calculateRunwayDelta(
  latestValue: number | null | undefined,
  comparisonValue: number | null | undefined
): number | null {
  if (
    latestValue === null ||
    latestValue === undefined ||
    comparisonValue === null ||
    comparisonValue === undefined
  ) {
    return null;
  }

  // Keep the summary delta consistent with the one-decimal values shown in the cards/chart tooltips.
  return roundRunwayYears(roundRunwayYears(latestValue) - roundRunwayYears(comparisonValue));
}

function getMonthStartDate(year: number, month: number): Date {
  return new Date(year, month - 1, 1);
}

function getMonthEndDate(year: number, month: number): Date {
  return new Date(year, month, 0, 23, 59, 59, 999);
}

function shiftMonth(year: number, month: number, deltaMonths: number): { year: number; month: number } {
  const shifted = new Date(year, month - 1 + deltaMonths, 1);
  return {
    year: shifted.getFullYear(),
    month: shifted.getMonth() + 1,
  };
}

function getFireNetWorthForSnapshot(snapshot: MonthlySnapshot, includePrimaryResidence: boolean): number {
  return includePrimaryResidence
    ? snapshot.totalNetWorth
    : (snapshot.fireNetWorth ?? snapshot.totalNetWorth);
}

function buildMonthlyExpenseBuckets(expenses: Expense[]): Map<string, MonthlyExpenseAggregate> {
  const buckets = new Map<string, MonthlyExpenseAggregate>();

  expenses.forEach((expense) => {
    const year = getItalyYear(expense.date);
    const month = getItalyMonth(expense.date);
    const key = getYearMonthKey(year, month);
    const current = buckets.get(key) ?? { income: 0, expenses: 0 };

    if (expense.type === 'transfer') return;
    if (expense.type === 'income') {
      current.income += expense.amount;
    } else {
      current.expenses += expense.amount;
    }

    buckets.set(key, current);
  });

  return buckets;
}

function prepareFIREChartData(
  snapshots: MonthlySnapshot[],
  monthlyExpenseBuckets: Map<string, MonthlyExpenseAggregate>,
  withdrawalRate: number,
  includePrimaryResidence: boolean = false
): MonthlyFIREData[] {
  const wrDecimal = withdrawalRate / 100;
  const sortedSnapshots = [...snapshots].sort((a, b) => {
    if (a.year !== b.year) return a.year - b.year;
    return a.month - b.month;
  });

  return sortedSnapshots.map((snapshot) => {
    const bucket = monthlyExpenseBuckets.get(getYearMonthKey(snapshot.year, snapshot.month));
    const netWorthForAllowance = getFireNetWorthForSnapshot(snapshot, includePrimaryResidence);

    return {
      year: snapshot.year,
      month: snapshot.month,
      monthLabel: formatSnapshotMonthLabel(snapshot.year, snapshot.month),
      income: bucket?.income ?? 0,
      expenses: Math.abs(bucket?.expenses ?? 0),
      monthlyAllowance: (netWorthForAllowance * wrDecimal) / 12,
      netWorth: netWorthForAllowance,
    };
  });
}

/**
 * The monthly passive income of the Dettaglio's chart at another SWR (FEAT FIRE 2026-10-05): the series is
 * `netWorth × SWR ÷ 12` per month, so the plan's UNSAVED SWR is previewed without refetching the history
 * (its query is keyed on the saved rate). Same formula as `prepareFIREChartData`; income, expenses and net
 * worth never depend on the rate and come back untouched.
 */
export function rescaleMonthlyAllowance(chartData: MonthlyFIREData[], withdrawalRate: number): MonthlyFIREData[] {
  const wrDecimal = withdrawalRate / 100;
  return chartData.map((point) => ({ ...point, monthlyAllowance: (point.netWorth * wrDecimal) / 12 }));
}

export function calculateHistoricalFIRERunway(
  snapshots: MonthlySnapshot[],
  monthlyExpenseBuckets: Map<string, MonthlyExpenseAggregate>,
  withdrawalRate: number,
  includePrimaryResidence: boolean = false
): {
  runwayData: HistoricalFIRERunwayPoint[];
  runwaySummary: HistoricalFIRERunwaySummary;
} {
  const sortedSnapshots = [...snapshots].sort((a, b) => {
    if (a.year !== b.year) return a.year - b.year;
    return a.month - b.month;
  });

  const targetYearsOfExpenses = withdrawalRate > 0 ? 100 / withdrawalRate : null;
  const runwayData: HistoricalFIRERunwayPoint[] = [];

  for (const [index, snapshot] of sortedSnapshots.entries()) {
    if (index < 11) {
      continue;
    }

    const trailingMonths: number[] = [];

    for (let offset = 0; offset < 12; offset++) {
      const targetMonth = shiftMonth(snapshot.year, snapshot.month, -offset);
      const bucket = monthlyExpenseBuckets.get(getYearMonthKey(targetMonth.year, targetMonth.month));
      trailingMonths.push(Math.abs(bucket?.expenses ?? 0));
    }

    if (trailingMonths.length !== 12) {
      continue;
    }

    const trailing12mExpenses = trailingMonths.reduce((sum, value) => sum + value, 0);
    const fireNetWorthUsed = getFireNetWorthForSnapshot(snapshot, includePrimaryResidence);
    const yearsOfExpenses = trailing12mExpenses > 0 ? fireNetWorthUsed / trailing12mExpenses : null;
    const liquidYearsOfExpenses = trailing12mExpenses > 0 ? snapshot.liquidNetWorth / trailing12mExpenses : null;
    const fireProgressToFI =
      trailing12mExpenses > 0 && withdrawalRate > 0
        ? (fireNetWorthUsed / (trailing12mExpenses / (withdrawalRate / 100))) * 100
        : null;

    runwayData.push({
      year: snapshot.year,
      month: snapshot.month,
      monthLabel: formatSnapshotMonthLabel(snapshot.year, snapshot.month),
      trailing12mExpenses,
      fireNetWorthUsed,
      liquidNetWorth: snapshot.liquidNetWorth,
      yearsOfExpenses,
      liquidYearsOfExpenses,
      fireProgressToFI,
      targetYearsOfExpenses,
    });
  }

  const latestPoint = runwayData[runwayData.length - 1] ?? null;
  const comparisonPoint = latestPoint
    ? runwayData.find((point) => point.year === latestPoint.year - 1 && point.month === latestPoint.month) ?? null
    : null;

  return {
    runwayData,
    runwaySummary: {
      currentMonthLabel: latestPoint?.monthLabel ?? null,
      currentYearsOfExpenses: latestPoint?.yearsOfExpenses ?? null,
      currentLiquidYearsOfExpenses: latestPoint?.liquidYearsOfExpenses ?? null,
      totalDeltaVs12Months: calculateRunwayDelta(
        latestPoint?.yearsOfExpenses,
        comparisonPoint?.yearsOfExpenses
      ),
      liquidDeltaVs12Months: calculateRunwayDelta(
        latestPoint?.liquidYearsOfExpenses,
        comparisonPoint?.liquidYearsOfExpenses
      ),
      currentProgressToFI: latestPoint?.fireProgressToFI ?? null,
      targetYearsOfExpenses: latestPoint?.targetYearsOfExpenses ?? targetYearsOfExpenses,
    },
  };
}

/**
 * The rows dated within `[start, end]`, both ends included: the in-memory twin of
 * `getExpensesByDateRange` (the same comparison on the same instants). Every figure below takes
 * its own slice of the list it is handed with this — so the list may be wider than the slice (the
 * FIRE page hands the rows of `fireWindows`, lib/utils/expenseWindows.ts), never narrower.
 */
export function selectExpensesBetween(expenses: Expense[], start: Date, end: Date): Expense[] {
  return expenses.filter((expense) => {
    const date = toDate(expense.date);
    return date >= start && date <= end;
  });
}

/** The calendar bounds of the last full year before `now` (Italian calendar). */
function lastFullYearBounds(now: Date): { lastYear: number; start: Date; end: Date } {
  const { year: currentYear } = getItalyMonthYear(now);
  const lastYear = currentYear - 1;
  return { lastYear, start: new Date(lastYear, 0, 1), end: new Date(lastYear, 11, 31, 23, 59, 59, 999) };
}

/**
 * The expenses of the last fully completed year, from a list that holds that year whole.
 *
 * Why last year instead of current year? Using the current year mid-period (e.g., March)
 * gives only 3 months of data, which dramatically understates annual spending and makes
 * FIRE metrics like "years of expenses" misleading. The last full year is the most
 * representative baseline for planning purposes. Coast FIRE computes it on the rows of the FIRE
 * page's recent window (`fireWindows`); `getAnnualExpenses` below is the same figure read by
 * range, for the PDF.
 *
 * @param expenses - Any list that holds the whole of last year
 */
export function computeLastYearExpenses(expenses: Expense[], now: Date): number {
  const { start, end } = lastFullYearBounds(now);
  return calculateTotalExpenses(selectExpensesBetween(expenses, start, end));
}

/**
 * Calculate annual expenses for the last fully completed year (the PDF's reader; the pages
 * compute the same figure in memory with `computeLastYearExpenses`).
 */
export async function getAnnualExpenses(userId: string): Promise<number> {
  try {
    const now = new Date();
    const { start, end } = lastFullYearBounds(now);
    const expenses = await getExpensesByDateRange(userId, start, end);
    return computeLastYearExpenses(expenses, now);
  } catch (error) {
    console.error('Error calculating annual expenses:', error);
    throw new Error('Failed to calculate annual expenses');
  }
}

/**
 * Calculate annual income for current year (January 1st to today)
 */
export async function getAnnualIncome(userId: string): Promise<number> {
  try {
    const now = new Date();
    const { year: currentYear } = getItalyMonthYear(now);
    const startDate = new Date(currentYear, 0, 1);

    const expenses = await getExpensesByDateRange(userId, startDate, now);
    return calculateTotalIncome(expenses);
  } catch (error) {
    console.error('Error calculating annual income:', error);
    throw new Error('Failed to calculate annual income');
  }
}

/**
 * Calculate FIRE metrics based on current data
 */
export function calculateFIREMetrics(
  currentNetWorth: number,
  annualExpenses: number,
  withdrawalRate: number,
  liquidNetWorth: number = 0,
  illiquidNetWorth: number = 0
): FIREMetrics {
  const wrDecimal = withdrawalRate / 100;
  const fireNumber = wrDecimal > 0 ? annualExpenses / wrDecimal : 0;
  const progressToFI = fireNumber > 0 ? (currentNetWorth / fireNumber) * 100 : 0;
  const annualAllowance = currentNetWorth * wrDecimal;
  const monthlyAllowance = annualAllowance / 12;
  const dailyAllowance = annualAllowance / 365;
  const currentWR = currentNetWorth > 0 ? (annualExpenses / currentNetWorth) * 100 : 0;
  const currentWRDecimal = currentWR / 100;
  const yearsOfExpenses = currentWRDecimal > 0 ? 1 / currentWRDecimal : 0;
  const liquidAnnualAllowance = liquidNetWorth * wrDecimal;
  const illiquidAnnualAllowance = illiquidNetWorth * wrDecimal;
  const liquidYearsOfExpenses = liquidNetWorth > 0 && annualExpenses > 0 ? liquidNetWorth / annualExpenses : 0;
  const illiquidYearsOfExpenses = illiquidNetWorth > 0 && annualExpenses > 0 ? illiquidNetWorth / annualExpenses : 0;

  return {
    currentNetWorth,
    annualExpenses,
    withdrawalRate,
    fireNumber,
    progressToFI,
    annualAllowance,
    monthlyAllowance,
    dailyAllowance,
    currentWR,
    yearsOfExpenses,
    liquidNetWorth,
    illiquidNetWorth,
    liquidAnnualAllowance,
    illiquidAnnualAllowance,
    liquidYearsOfExpenses,
    illiquidYearsOfExpenses,
  };
}

/**
 * Calculate planned FIRE metrics based on user-provided planned annual expenses
 */
export function calculatePlannedFIREMetrics(
  currentNetWorth: number,
  plannedAnnualExpenses: number,
  withdrawalRate: number
): PlannedFIREMetrics {
  const wrDecimal = withdrawalRate / 100;
  const plannedFireNumber = wrDecimal > 0 ? plannedAnnualExpenses / wrDecimal : 0;
  const plannedProgressToFI = plannedFireNumber > 0 ? (currentNetWorth / plannedFireNumber) * 100 : 0;

  return {
    plannedAnnualExpenses,
    withdrawalRate,
    plannedFireNumber,
    plannedProgressToFI,
  };
}

export interface FIREHistoryData {
  metrics: FIREMetrics;
  chartData: MonthlyFIREData[];
  runwayData: HistoricalFIRERunwayPoint[];
  runwaySummary: HistoricalFIRERunwaySummary;
}

/**
 * The FIRE history (metrics + chart data + runway data) from the snapshots and the expenses, in
 * memory (2026-09-29; until then `getFIREData(userId, …)` chained three round trips).
 * `snapshots` are `getUserSnapshots`' order (oldest first): the history reads the expenses from
 * eleven months before the first snapshot to the end of the last, so `expenses` must hold that
 * span — the Calcolatore hands the two lists of `fireWindows` joined (lib/utils/expenseWindows.ts,
 * which starts its older window from the same `FIRE_HISTORY_LOOKBACK_MONTHS`).
 */
export function buildFIREData(
  snapshots: MonthlySnapshot[],
  expenses: Expense[],
  currentNetWorth: number,
  withdrawalRate: number,
  includePrimaryResidence: boolean,
  now: Date
): FIREHistoryData {
  const metrics = calculateFIREMetrics(currentNetWorth, computeLastYearExpenses(expenses, now), withdrawalRate);

  if (snapshots.length === 0) {
    return {
      metrics,
      chartData: [],
      runwayData: [],
      runwaySummary: {
        currentMonthLabel: null,
        currentYearsOfExpenses: null,
        currentLiquidYearsOfExpenses: null,
        totalDeltaVs12Months: null,
        liquidDeltaVs12Months: null,
        currentProgressToFI: null,
        targetYearsOfExpenses: withdrawalRate > 0 ? 100 / withdrawalRate : null,
      },
    };
  }

  const firstSnapshot = snapshots[0];
  const lastSnapshot = snapshots[snapshots.length - 1];
  const expenseWindowStart = shiftMonth(firstSnapshot.year, firstSnapshot.month, -FIRE_HISTORY_LOOKBACK_MONTHS);
  const expenseRangeStart = getMonthStartDate(expenseWindowStart.year, expenseWindowStart.month);
  const expenseRangeEnd = getMonthEndDate(lastSnapshot.year, lastSnapshot.month);
  const monthlyExpenseBuckets = buildMonthlyExpenseBuckets(selectExpensesBetween(expenses, expenseRangeStart, expenseRangeEnd));

  const chartData = prepareFIREChartData(snapshots, monthlyExpenseBuckets, withdrawalRate, includePrimaryResidence);
  const { runwayData, runwaySummary } = calculateHistoricalFIRERunway(
    snapshots,
    monthlyExpenseBuckets,
    withdrawalRate,
    includePrimaryResidence
  );

  return {
    metrics,
    chartData,
    runwayData,
    runwaySummary,
  };
}

/**
 * Calculate annual cashflow data for FIRE projections.
 *
 * Returns both annual savings and annual expenses from the same data source
 * for consistency. Uses the most recent complete calendar year (e.g., 2025
 * if current year is 2026). Falls back to current year annualized if no
 * prior year data exists.
 *
 * Why both from the same source: savings and expenses must come from the same
 * period to avoid inconsistencies (e.g., current year expenses with last year savings).
 */
/** A single income subcategory within a category, with its annualised amount for the period. */
interface IncomeSourceSubCategory {
  subCategoryId: string; // '__none__' for income recorded without a subcategory
  subCategoryName: string;
  annualAmount: number;
}

/** An income category and its subcategory breakdown for the reference year. */
export interface IncomeSourceCategory {
  categoryId: string;
  categoryName: string;
  annualAmount: number; // Sum of its subcategories
  subCategories: IncomeSourceSubCategory[];
}

export interface AnnualCashflowData {
  annualSavings: number; // Net savings (income - expenses), clamped to 0 minimum
  annualExpensesFromCashflow: number; // Total expenses from the reference year
  referenceYear: number; // Which year the data comes from
  isAnnualized: boolean; // True if current year data was scaled to full year
  // Per-source income breakdown for the same reference period. Lets the What If "job loss"
  // scenario attribute the hit to specific income lines (e.g. one partner's salary) instead
  // of assuming the whole household income stops. Empty when there is no categorised income.
  incomeSources: IncomeSourceCategory[];
}

/** Sentinel subcategory id for income recorded without a subcategory. */
const NO_SUBCATEGORY_ID = '__none__';
const NO_SUBCATEGORY_NAME = 'Generale';

/**
 * Group income expenses into a category → subcategory tree with annualised amounts.
 *
 * Pure: takes the already-fetched expenses so it shares the period and the single Firestore
 * read with getAnnualCashflowData. `annualizationFactor` scales each amount the same way the
 * totals are scaled (1 for a full calendar year, 12/monthsElapsed for an annualised partial
 * year) so the breakdown sums back to the period's total income.
 *
 * Only `type === 'income'` entries are considered; income amounts are positive by convention.
 */
export function buildIncomeSourceBreakdown(
  expenses: Expense[],
  annualizationFactor: number
): IncomeSourceCategory[] {
  const categories = new Map<string, IncomeSourceCategory>();

  for (const expense of expenses) {
    if (expense.type !== 'income') continue;

    let category = categories.get(expense.categoryId);
    if (!category) {
      category = {
        categoryId: expense.categoryId,
        categoryName: expense.categoryName || 'Entrate',
        annualAmount: 0,
        subCategories: [],
      };
      categories.set(expense.categoryId, category);
    }

    const subCategoryId = expense.subCategoryId ?? NO_SUBCATEGORY_ID;
    const subCategoryName = expense.subCategoryName ?? NO_SUBCATEGORY_NAME;
    let subCategory = category.subCategories.find((sub) => sub.subCategoryId === subCategoryId);
    if (!subCategory) {
      subCategory = { subCategoryId, subCategoryName, annualAmount: 0 };
      category.subCategories.push(subCategory);
    }

    const annualized = expense.amount * annualizationFactor;
    subCategory.annualAmount += annualized;
    category.annualAmount += annualized;
  }

  return Array.from(categories.values());
}

/**
 * ONE expense figure for the FIRE number, the verdict and the chart: the last full year, else
 * the running year annualised (`isAnnualized` says which; doc/guide/fire.md). Computed in memory
 * (2026-09-29) on a list that holds last year and this one up to `now` — the FIRE page's
 * recent window (`fireWindows`). A failed read is that key's `isError`, never a zeroed payload
 * (the 2026-09-01 rule): FIRE › Calcolatore and What If both hold an ErrorNotice branch on it.
 */
export function computeAnnualCashflowData(allExpenses: Expense[], now: Date): AnnualCashflowData {
  const { year: currentYear } = getItalyMonthYear(now);
  const { lastYear, start: lastYearStart, end: lastYearEnd } = lastFullYearBounds(now);
  const lastYearExpenses = selectExpensesBetween(allExpenses, lastYearStart, lastYearEnd);

  if (lastYearExpenses.length > 0) {
    const income = calculateTotalIncome(lastYearExpenses);
    const expenses = calculateTotalExpenses(lastYearExpenses);
    return {
      annualSavings: Math.max(income - expenses, 0),
      annualExpensesFromCashflow: expenses,
      referenceYear: lastYear,
      isAnnualized: false,
      incomeSources: buildIncomeSourceBreakdown(lastYearExpenses, 1),
    };
  }

  const currentYearStart = new Date(currentYear, 0, 1);
  const currentYearExpenses = selectExpensesBetween(allExpenses, currentYearStart, now);

  if (currentYearExpenses.length === 0) {
    return {
      annualSavings: 0,
      annualExpensesFromCashflow: 0,
      referenceYear: currentYear,
      isAnnualized: true,
      incomeSources: [],
    };
  }

  const income = calculateTotalIncome(currentYearExpenses);
  const expenses = calculateTotalExpenses(currentYearExpenses);
  const savings = income - expenses;
  const monthsElapsed = Math.max(getItalyMonth(now), 1);
  const annualizationFactor = 12 / monthsElapsed;

  return {
    annualSavings: Math.max((savings / monthsElapsed) * 12, 0),
    annualExpensesFromCashflow: (expenses / monthsElapsed) * 12,
    referenceYear: currentYear,
    isAnnualized: true,
    incomeSources: buildIncomeSourceBreakdown(currentYearExpenses, annualizationFactor),
  };
}

/**
 * Default scenario parameters for FIRE projections.
 * Bear: conservative growth with higher inflation (stagflation-like).
 * Base: historical average returns with moderate inflation.
 * Bull: strong growth with low inflation (Goldilocks economy).
 */
export function getDefaultScenarios(): FIREProjectionScenarios {
  return {
    bear: { growthRate: 4.0, inflationRate: 3.5 },
    base: { growthRate: 7.0, inflationRate: 2.5 },
    bull: { growthRate: 10.0, inflationRate: 1.5 },
  };
}

/**
 * Calculates the Coast FIRE threshold for one scenario using real returns.
 *
 * Coast FIRE answers a specific question: if the user stopped making new
 * retirement contributions today, would the current FIRE-eligible patrimonio
 * still compound enough to reach the full retirement FIRE number by the target
 * retirement age?
 *
 * The requirement at retirement is RN2–RN3 (doc/fire-ipotesi/README.md § 23.6): the full need ÷ SWR, minus
 * what each later pension frees (its capital ÷ SWR discounted at `realReturnRate`, the `ρ` of RN4) and minus
 * each capital that ARRIVES (`capitalInflows`, a pension fund unlocking: `A / (1 + ρ)^y`), floored by the
 * waiting years' cost up to the last arrival (never above the number with nothing arriving).
 * Exported for the bridge-model invariant tests; absent/empty inflows and no pensions give expenses ÷ SWR.
 */
export function buildCoastFIRERetirementNeeds(
  annualExpenses: number,
  withdrawalRate: number,
  currentAge: number,
  retirementAge: number,
  realReturnRate: number,
  inflationRate: number,
  pensions: CoastFirePensionInput[],
  taxBrackets: CoastFireTaxBracket[],
  currentDate: Date,
  capitalInflows?: CapitalInflow[],
  // The gross-up every euro the PORTFOLIO funds carries (tax on withdrawals,
  // `lib/utils/withdrawalTax.ts`): applied to expenses − pensions, never to the pensions
  // themselves, which arrive net. 1 leaves the walk byte-identical.
  portfolioNeedMultiplier = 1
): CoastFIRERetirementNeeds {
  const normalizedPensions = normalizeCoastFirePensions(pensions);
  const normalizedTaxBrackets = normalizeCoastFireTaxBrackets(taxBrackets);
  const pensionBreakdown = normalizedPensions.map((pension) =>
    calculateCoastFireNetRealAnnualPension(
      pension,
      currentAge,
      inflationRate,
      normalizedTaxBrackets,
      currentDate
    )
  );
  const latestPensionStartAge =
    pensionBreakdown.length > 0
      ? Math.max(...pensionBreakdown.map((pension) => pension.startAge))
      : retirementAge;
  const retirementDate = addYearsToDate(currentDate, Math.max(retirementAge - currentAge, 0));
  const latestPensionStartDate =
    pensionBreakdown.length > 0
      ? pensionBreakdown
          .map((pension) => pension.startDate)
          .filter((date): date is string => typeof date === 'string')
          .sort()
          .at(-1) ?? null
      : null;
  const totalNetAnnualPensionAtRetirement = pensionBreakdown
    .filter((pension) => {
      const pensionStartDate = parseIsoDate(pension.startDate ?? undefined);
      return pensionStartDate ? pensionStartDate <= retirementDate : pension.startAge <= retirementAge;
    })
    .reduce((sum, pension) => sum + pension.netAnnualRealAtStart, 0);
  const totalNetAnnualPensionAtSteadyState = pensionBreakdown.reduce(
    (sum, pension) => sum + pension.netAnnualRealAtStart,
    0
  );
  const multiplier = Number.isFinite(portfolioNeedMultiplier) && portfolioNeedMultiplier > 0 ? portfolioNeedMultiplier : 1;
  const annualPortfolioNeedAtRetirement = Math.max(annualExpenses - totalNetAnnualPensionAtRetirement, 0) * multiplier;
  const annualPortfolioNeedAtSteadyState = Math.max(annualExpenses - totalNetAnnualPensionAtSteadyState, 0) * multiplier;
  const withdrawalRateDecimal = withdrawalRate / 100;
  const steadyStatePortfolioNeed =
    withdrawalRateDecimal > 0 ? annualPortfolioNeedAtSteadyState / withdrawalRateDecimal : 0;

  let retirementCapitalRequired = steadyStatePortfolioNeed;
  const yearlyGrowthFactor = 1 + (realReturnRate / 100);
  const bridgeYears = latestPensionStartDate
    ? Math.max(
        Math.ceil(calculateYearsDifference(parseIsoDate(latestPensionStartDate) ?? retirementDate, retirementDate)),
        0
      )
    : Math.max(Math.ceil(latestPensionStartAge - retirementAge), 0);

  // Aggregate the inflows by (rounded, non-negative) year so each walk year is touched once.
  const inflowsByYear = new Map<number, number>();
  for (const inflow of capitalInflows ?? []) {
    if (!Number.isFinite(inflow.amount) || inflow.amount <= 0) continue;
    const year = Math.max(0, Math.round(inflow.yearsFromRetirement));
    inflowsByYear.set(year, (inflowsByYear.get(year) ?? 0) + inflow.amount);
  }
  // An inflow can land BEYOND the pension bridge (the FIRE-tab case has no state pensions at
  // all, so bridgeYears is 0): extend the walk to reach it, funding the steady-state need in
  // the extra years. With no inflows the horizon stays bridgeYears and the walk is unchanged.
  const maxInflowYear = inflowsByYear.size > 0 ? Math.max(...inflowsByYear.keys()) : 0;
  const walkYears = Math.max(bridgeYears, maxInflowYear);

  // RN1–RN3 (doc/fire-ipotesi/README.md § 23.6, D-FC2/D-FC3): ONE formula, the rule of RF5. The full need
  // `n_0 / s` holds today's spending forever, as with no pension; a pension starting `t` years after
  // retirement frees `(n_{t−1} − n_t) / s` from then on, worth today that capital discounted at `ρ`; a capital
  // arriving at year `y` is worth `I_y / (1 + ρ)^y`. The waiting years are never financed at `ρ` instead of the
  // SWR (audit H1: the old backward walk moved the number by 12–16% as soon as 1 € of fund appeared).
  const activePensionsAt = (step: number): number => {
    const age = retirementAge + step;
    const bridgeDate = addYearsToDate(retirementDate, step);
    return pensionBreakdown
      .filter((pension) => {
        const pensionStartDate = parseIsoDate(pension.startDate ?? undefined);
        return pensionStartDate ? pensionStartDate <= bridgeDate : pension.startAge <= age;
      })
      .reduce((sum, pension) => sum + pension.netAnnualRealAtStart, 0);
  };
  const needAt = (step: number): number => Math.max(annualExpenses - activePensionsAt(step), 0) * multiplier;
  const discount = (years: number): number => (yearlyGrowthFactor > 0 ? Math.pow(yearlyGrowthFactor, years) : 1);
  const perpetual = (annual: number): number => (withdrawalRateDecimal > 0 ? annual / withdrawalRateDecimal : 0);

  const needs = Array.from({ length: walkYears + 1 }, (_, step) => needAt(step));
  const fullRequirement = perpetual(needs[0]);
  let requirement = fullRequirement;
  for (let step = 1; step <= walkYears; step += 1) {
    requirement -= perpetual(needs[step - 1] - needs[step]) / discount(step);
  }
  for (const [year, amount] of inflowsByYear) requirement -= amount / discount(year);

  // RN3: with a capital still to arrive, the free capital must at least pay the waiting years — never above the
  // number with no fund, so the floor cannot reopen the jump of audit H1.
  let bridgeFloor = 0;
  for (let step = 0; step < maxInflowYear; step += 1) bridgeFloor += needs[step] / discount(step + 1);
  retirementCapitalRequired = Math.max(requirement, Math.min(bridgeFloor, fullRequirement), 0);

  return {
    walkYears,
    inflowAtHorizon: inflowsByYear.get(walkYears) ?? 0,
    retirementCapitalRequired,
    steadyStatePortfolioNeed,
    totalNetAnnualPensionAtRetirement,
    totalNetAnnualPensionAtSteadyState,
    annualPortfolioNeedAtRetirement,
    annualPortfolioNeedAtSteadyState,
    latestPensionStartAge,
    latestPensionStartDate,
    pensionBreakdown: pensionBreakdown.map((pension) => ({
      ...pension,
      isActiveAtRetirement: (() => {
        const pensionStartDate = parseIsoDate(pension.startDate ?? undefined);
        return pensionStartDate ? pensionStartDate <= retirementDate : pension.startAge <= retirementAge;
      })(),
    })),
  };
}

export function calculateCoastFIREMetrics(
  currentNetWorth: number,
  annualExpenses: number,
  withdrawalRate: number,
  currentAge: number,
  retirementAge: number,
  realReturnRate: number,
  inflationRate: number,
  pensions: CoastFirePensionInput[] = [],
  taxBrackets: CoastFireTaxBracket[] = getDefaultCoastFireTaxBrackets(),
  currentDate: Date = new Date(),
  // Bridge model: locked pension funds re-entering the walk at their unlock year. When used,
  // `currentNetWorth` must be the FREE capital (fund already subtracted by the caller).
  capitalInflowsToday?: PensionCapitalInflowToday[],
  // The tax on withdrawals (2026-09-24): the gross-up of the portfolio-funded need at the target
  // age, read on the capital grown there with no new contributions (a coaster adds no basis).
  withdrawalTax?: { basisToday: number; rate: number },
  // RF9 (§ 12): the dated flows. The requirement at the target age is RF5 with `T` = the target (FIRE-anchored flows
  // start there); BEFORE the target only the lumps count (D-F11), discounted to today. Absent → identical.
  flows?: FireFlowsInput,
  // RF5's discount rate for the flows at the target age, real %; absent = `realReturnRate`. The three scenarios pass the
  // Base's (owner, 2026-10-05): the flows are valued at ONE rate, like the spending at the SWR (see `flowsRealReturnRate`).
  flowsRealReturnRate?: number
): CoastFIREMetrics {
  const yearsToRetirement = Math.max(retirementAge - currentAge, 0);
  const capitalAtRetirement = growValueByRealReturn(currentNetWorth, realReturnRate, yearsToRetirement);
  // RN9 (doc/fire-ipotesi/README.md § 23.6, audit H3): the gain share compares the capital and today's NOMINAL basis
  // in one unit — the capital grown at the real return is brought back to nominal euro of the target year.
  const nominalCapitalAtRetirement = capitalAtRetirement * Math.pow(1 + inflationRate / 100, yearsToRetirement);
  const portfolioNeedMultiplier = withdrawalTax ? resolveTaxMultiplier(resolveGainShare(nominalCapitalAtRetirement, withdrawalTax.basisToday), withdrawalTax.rate) : 1;
  const retirementNeeds = buildCoastFIRERetirementNeeds(
    annualExpenses,
    withdrawalRate,
    currentAge,
    retirementAge,
    realReturnRate,
    inflationRate,
    pensions,
    taxBrackets,
    currentDate,
    toRetirementWalkInflows(capitalInflowsToday, yearsToRetirement, realReturnRate),
    portfolioNeedMultiplier
  );
  const schedule = scheduleFor(flows, inflationRate);
  let flowsAdjustment = 0;
  let lumpsBeforeTarget = 0;
  if (schedule) {
    const target = Math.round(yearsToRetirement);
    const retirementDate = addYearsToDate(currentDate, target);
    const pensions = pensionNetSchedule(retirementNeeds.pensionBreakdown, retirementAge, retirementDate);
    flowsAdjustment = flowsRequirementAdjustment({
      schedule,
      retirementYear: target,
      expensesAtRetirement: annualExpenses,
      realReturnRate: flowsRealReturnRate ?? realReturnRate,
      withdrawalRate,
      taxMultiplier: portfolioNeedMultiplier,
      pensionNetAt: pensions.netAt,
      pensionHorizon: pensions.horizon,
      scale: Math.pow(1 + inflationRate / 100, -target),
    });
    for (let year = 1; year <= target; year++) {
      lumpsBeforeTarget += schedule.lump(year) / Math.pow(1 + inflationRate / 100, year) / Math.pow(1 + realReturnRate / 100, year);
    }
  }
  const fireNumberAtRetirement = schedule ? Math.max(0, retirementNeeds.retirementCapitalRequired + flowsAdjustment) : retirementNeeds.retirementCapitalRequired;
  const coastFireNumberToday = schedule
    ? Math.max(0, fireNumberAtRetirement / Math.pow(1 + realReturnRate / 100, yearsToRetirement) - lumpsBeforeTarget)
    : yearsToRetirement === 0
      ? fireNumberAtRetirement
      : fireNumberAtRetirement / Math.pow(1 + (realReturnRate / 100), yearsToRetirement);
  const futureValueAtRetirementWithoutNewContributions = growValueByRealReturn(
    currentNetWorth,
    realReturnRate,
    yearsToRetirement
  );
  const progressToCoastFI =
    coastFireNumberToday > 0 ? (currentNetWorth / coastFireNumberToday) * 100 : 0;
  const gapToCoastFI = Math.max(coastFireNumberToday - currentNetWorth, 0);

  // §17 RCO2–RCO3: one margin M = X − C grows at the real return, so each stage's «ne avrai» is «servono + M·(1+r)^t».
  const growth = 1 + realReturnRate / 100;
  const margin = currentNetWorth - coastFireNumberToday;
  const capitalAtRetirementOnCourse = fireNumberAtRetirement + margin * Math.pow(growth, yearsToRetirement);
  const regimeYears = retirementNeeds.walkYears;
  let regimeCapitalRequired = 0;
  let capitalAtRegimeOnCourse = 0;
  if (regimeYears > 0) {
    let regimeAdjustment = 0;
    if (schedule) {
      const target = Math.round(yearsToRetirement);
      const horizonYear = target + regimeYears;
      const allPensions = retirementNeeds.pensionBreakdown.reduce((sum, pension) => sum + pension.netAnnualRealAtStart, 0);
      regimeAdjustment = flowsRequirementAdjustment({
        schedule,
        retirementYear: horizonYear,
        expensesAtRetirement: annualExpenses,
        realReturnRate: flowsRealReturnRate ?? realReturnRate,
        withdrawalRate,
        taxMultiplier: portfolioNeedMultiplier,
        pensionNetAt: () => allPensions,
        pensionHorizon: 0,
        scale: Math.pow(1 + inflationRate / 100, -horizonYear),
      });
    }
    regimeCapitalRequired = Math.max(retirementNeeds.steadyStatePortfolioNeed - retirementNeeds.inflowAtHorizon, 0) + regimeAdjustment;
    capitalAtRegimeOnCourse = regimeCapitalRequired + margin * Math.pow(growth, yearsToRetirement + regimeYears);
  }

  return {
    capitalAtRetirementOnCourse,
    regimeYears,
    regimeCapitalRequired,
    capitalAtRegimeOnCourse,
    yearsToRetirement,
    fireNumberAtRetirement,
    coastFireNumberToday,
    progressToCoastFI,
    gapToCoastFI,
    futureValueAtRetirementWithoutNewContributions,
    retirementCapitalRequired: fireNumberAtRetirement,
    steadyStatePortfolioNeed: retirementNeeds.steadyStatePortfolioNeed,
    totalNetAnnualPensionAtRetirement: retirementNeeds.totalNetAnnualPensionAtRetirement,
    totalNetAnnualPensionAtSteadyState: retirementNeeds.totalNetAnnualPensionAtSteadyState,
    annualPortfolioNeedAtRetirement: retirementNeeds.annualPortfolioNeedAtRetirement,
    annualPortfolioNeedAtSteadyState: retirementNeeds.annualPortfolioNeedAtSteadyState,
    latestPensionStartAge: retirementNeeds.latestPensionStartAge,
    latestPensionStartDate: retirementNeeds.latestPensionStartDate,
    isCoastReached: currentNetWorth >= coastFireNumberToday,
  };
}

export interface FireBridgeInputs {
  annualExpenses: number;
  withdrawalRate: number;
  realReturn: number; // % — the scenario's Fisher real return (`realReturn(growthRate, inflationRate)`)
  yearsToUnlock: number;
  pensionValueToday: number;
  // % — the bridge applies the scenario REAL return to the pension compartment too, a documented
  // v1 approximation (future TFR/employer/voluntary contributions are out of scope).
  pensionGrowthRate: number;
}

export interface FireBridgeResult {
  bridgeFireNumber: number;
  standardFireNumber: number;
  pensionValueAtUnlock: number;
}

// With no pensions the retirement walk never reads the reference date, so a fixed deterministic
// date keeps calculateFireBridgeNumber pure without threading a `now` it would ignore.
const FIRE_BRIDGE_REFERENCE_DATE = new Date(2000, 0, 1);

/**
 * FIRE number under the bridge model: the capital required TODAY in free assets to
 * cover expenses until the pension fund unlocks and arrive at the unlock year with
 * max(0, standardFireNumber − pensionValueAtUnlock). Reuses the generalized Coast walk with a
 * single capital inflow at the unlock year — never a second formula.
 */
export function calculateFireBridgeNumber(inputs: FireBridgeInputs): FireBridgeResult {
  const wrDecimal = inputs.withdrawalRate / 100;
  const standardFireNumber = wrDecimal > 0 ? inputs.annualExpenses / wrDecimal : 0;
  const yearsToUnlock = Math.round(inputs.yearsToUnlock);

  if (yearsToUnlock <= 0) {
    return {
      bridgeFireNumber: standardFireNumber,
      standardFireNumber,
      pensionValueAtUnlock: inputs.pensionValueToday,
    };
  }

  const pensionValueAtUnlock =
    inputs.pensionValueToday * Math.pow(1 + inputs.pensionGrowthRate / 100, yearsToUnlock);
  const { retirementCapitalRequired } = buildCoastFIRERetirementNeeds(
    inputs.annualExpenses,
    inputs.withdrawalRate,
    0,
    0,
    inputs.realReturn,
    0,
    [],
    getDefaultCoastFireTaxBrackets(),
    FIRE_BRIDGE_REFERENCE_DATE,
    [{ yearsFromRetirement: yearsToUnlock, amount: pensionValueAtUnlock }]
  );

  return {
    bridgeFireNumber: retirementCapitalRequired,
    standardFireNumber,
    pensionValueAtUnlock,
  };
}

/**
 * Builds the 3-scenario Coast FIRE summary from the existing FIRE scenario settings.
 *
 * Reusing Bear/Base/Bull keeps Coast FIRE aligned with the deterministic
 * projection model the user already configures elsewhere in the FIRE area.
 * Each scenario converts nominal growth and inflation into a single real-return
 * assumption because the Coast FIRE math is expressed in today's money.
 */
export function calculateCoastFIREProjection(
  currentNetWorth: number,
  annualExpenses: number,
  withdrawalRate: number,
  currentAge: number,
  retirementAge: number,
  scenarios: FIREProjectionScenarios,
  pensions: CoastFirePensionInput[] = [],
  taxBrackets: CoastFireTaxBracket[] = getDefaultCoastFireTaxBrackets(),
  currentDate: Date = new Date(),
  // Bridge model: locked pension funds (today's value). Each scenario grows them with its own real
  // return; `currentNetWorth` must then be the FREE capital, fund already subtracted.
  capitalInflowsToday?: PensionCapitalInflowToday[],
  // The tax on withdrawals (2026-09-24), the Calcolatore's: each scenario reads the gain share
  // on the capital grown to the target at its own real return (a coaster adds no basis).
  withdrawalTax?: { basisToday: number; rate: number },
  // RF9 (§ 12): the dated flows; absent → identical.
  flows?: FireFlowsInput
): CoastFIREProjectionResult {
  const currentYear = getItalyYear();
  const bearRealReturn = realReturn(scenarios.bear.growthRate, scenarios.bear.inflationRate);
  const baseRealReturn = realReturn(scenarios.base.growthRate, scenarios.base.inflationRate);
  const bullRealReturn = realReturn(scenarios.bull.growthRate, scenarios.bull.inflationRate);
  const normalizedPensions = normalizeCoastFirePensions(pensions);
  const normalizedTaxBrackets = normalizeCoastFireTaxBrackets(taxBrackets);
  const yearsToRetirement = Math.max(retirementAge - currentAge, 0);
  // RN9: the gain share on the capital in nominal euro of the target year, as today's basis is nominal.
  const multiplierFor = (realReturnRate: number, inflationRate: number): number =>
    withdrawalTax
      ? resolveTaxMultiplier(
          resolveGainShare(growValueByRealReturn(currentNetWorth, realReturnRate, yearsToRetirement) * Math.pow(1 + inflationRate / 100, yearsToRetirement), withdrawalTax.basisToday),
          withdrawalTax.rate
        )
      : 1;

  const bearNeeds = buildCoastFIRERetirementNeeds(
    annualExpenses,
    withdrawalRate,
    currentAge,
    retirementAge,
    bearRealReturn,
    scenarios.bear.inflationRate,
    normalizedPensions,
    normalizedTaxBrackets,
    currentDate,
    toRetirementWalkInflows(capitalInflowsToday, yearsToRetirement, bearRealReturn),
    multiplierFor(bearRealReturn, scenarios.bear.inflationRate)
  );
  const baseNeeds = buildCoastFIRERetirementNeeds(
    annualExpenses,
    withdrawalRate,
    currentAge,
    retirementAge,
    baseRealReturn,
    scenarios.base.inflationRate,
    normalizedPensions,
    normalizedTaxBrackets,
    currentDate,
    toRetirementWalkInflows(capitalInflowsToday, yearsToRetirement, baseRealReturn),
    multiplierFor(baseRealReturn, scenarios.base.inflationRate)
  );
  const bullNeeds = buildCoastFIRERetirementNeeds(
    annualExpenses,
    withdrawalRate,
    currentAge,
    retirementAge,
    bullRealReturn,
    scenarios.bull.inflationRate,
    normalizedPensions,
    normalizedTaxBrackets,
    currentDate,
    toRetirementWalkInflows(capitalInflowsToday, yearsToRetirement, bullRealReturn),
    multiplierFor(bullRealReturn, scenarios.bull.inflationRate)
  );

  const result = {
    bear: {
      scenarioKey: 'bear' as const,
      label: 'Scenario Bear',
      realReturnRate: bearRealReturn,
      ...calculateCoastFIREMetrics(
        currentNetWorth,
        annualExpenses,
        withdrawalRate,
        currentAge,
        retirementAge,
        bearRealReturn,
        scenarios.bear.inflationRate,
        normalizedPensions,
        normalizedTaxBrackets,
        currentDate,
        capitalInflowsToday,
        withdrawalTax,
        flows,
        baseRealReturn
      ),
      pensionBreakdown: bearNeeds.pensionBreakdown,
    },
    base: {
      scenarioKey: 'base' as const,
      label: 'Scenario Base',
      realReturnRate: baseRealReturn,
      ...calculateCoastFIREMetrics(
        currentNetWorth,
        annualExpenses,
        withdrawalRate,
        currentAge,
        retirementAge,
        baseRealReturn,
        scenarios.base.inflationRate,
        normalizedPensions,
        normalizedTaxBrackets,
        currentDate,
        capitalInflowsToday,
        withdrawalTax,
        flows,
        baseRealReturn
      ),
      pensionBreakdown: baseNeeds.pensionBreakdown,
    },
    bull: {
      scenarioKey: 'bull' as const,
      label: 'Scenario Bull',
      realReturnRate: bullRealReturn,
      ...calculateCoastFIREMetrics(
        currentNetWorth,
        annualExpenses,
        withdrawalRate,
        currentAge,
        retirementAge,
        bullRealReturn,
        scenarios.bull.inflationRate,
        normalizedPensions,
        normalizedTaxBrackets,
        currentDate,
        capitalInflowsToday,
        withdrawalTax,
        flows,
        baseRealReturn
      ),
      pensionBreakdown: bullNeeds.pensionBreakdown,
    },
  };

  const maxYears = Math.max(retirementAge - currentAge, 0);
  // The fund compounds from today inside its wrapper, so once unlocked its contribution at
  // year `index` is amountToday grown over the SAME index — the series shows a step at the
  // unlock year and the merged capital compounds together afterwards.
  const unlockedInflowsAtYear = (index: number): PensionCapitalInflowToday[] =>
    (capitalInflowsToday ?? []).filter((inflow) => Math.max(0, Math.round(inflow.yearsFromNow)) <= index);
  const unlockedCapitalAtYear = (index: number): number =>
    unlockedInflowsAtYear(index).reduce((sum, inflow) => sum + inflow.amountToday, 0);
  // The target line must step WITH the series. `retirementCapitalRequired` is already net of
  // the fund (the walk subtracts it, valued at retirement: amountToday × (1+r)^yearsToRetirement
  // whether it unlocks before or after the target age — see toRetirementWalkInflows), so before
  // the unlock the line is what the FREE capital must reach, and from the unlock on — when the
  // series includes the fund — it is the gross requirement. A flat net line beside a stepped
  // series showed the portfolio crossing the target while the Coast number was not reached
  // (caught while preparing the 2026-08-25 canvas). A fund unlocking after the target age is
  // never on the plot and never added.
  const baseRequirement = result.base.fireNumberAtRetirement;
  const fundValueAtRetirement = (index: number): number =>
    unlockedInflowsAtYear(index).reduce(
      (sum, inflow) => sum + inflow.amountToday * Math.pow(1 + baseRealReturn / 100, maxYears),
      0
    );
  // RF9: a lump before the target lands in the portfolio of its year, in today's euro, and grows with the real return.
  const lumpsGrownTo = (scenario: FIREScenarioParams, realReturnRate: number, index: number): number => {
    const schedule = scheduleFor(flows, scenario.inflationRate);
    if (!schedule) return 0;
    let total = 0;
    for (let year = 1; year <= index; year++) {
      total += (schedule.lump(year) / Math.pow(1 + scenario.inflationRate / 100, year)) * Math.pow(1 + realReturnRate / 100, index - year);
    }
    return total;
  };
  const projectionData: CoastFIREProjectionPoint[] = Array.from(
    { length: maxYears + 1 },
    (_, index) => ({
      yearOffset: index,
      calendarYear: currentYear + index,
      age: currentAge + index,
      bearPortfolioValue: growValueByRealReturn(currentNetWorth + unlockedCapitalAtYear(index), bearRealReturn, index) + lumpsGrownTo(scenarios.bear, bearRealReturn, index),
      basePortfolioValue: growValueByRealReturn(currentNetWorth + unlockedCapitalAtYear(index), baseRealReturn, index) + lumpsGrownTo(scenarios.base, baseRealReturn, index),
      bullPortfolioValue: growValueByRealReturn(currentNetWorth + unlockedCapitalAtYear(index), bullRealReturn, index) + lumpsGrownTo(scenarios.bull, bullRealReturn, index),
      fireNumberTarget: baseRequirement + fundValueAtRetirement(index),
    })
  );

  return {
    currentAge,
    retirementAge,
    annualExpenses,
    withdrawalRate,
    currentNetWorth,
    scenarios: result,
    projectionData,
  };
}

/**
 * Project portfolio growth under three market scenarios (Bear/Base/Bull).
 *
 * Each scenario applies its own growth rate and inflation rate yearly.
 * Expenses grow with each scenario's inflation, making the FIRE Number
 * a moving target. Annual savings are added at a fixed nominal amount by default
 * (`indexSavings = false`, the conservative reading); with `indexSavings = true` the saving
 * of year t grows with the scenario's inflation (RP7) — what the FIRE page passes.
 *
 * Algorithm per year per scenario:
 *   1. Apply growth:    portfolio *= (1 + growthRate)
 *   2. Add savings:     portfolio += annualSavings
 *   3. Inflate expenses: expenses *= (1 + inflationRate)
 *   4. FIRE Number:     expenses / (withdrawalRate / 100)
 *   5. Check:           portfolio >= FIRE Number → FIRE reached
 *
 * All 3 scenarios' FIRE Numbers are tracked and displayed in chart/table.
 * Savings stop for a scenario once it reaches FIRE (retirement = no more income).
 * `*YearsToFIRE` is 0 when the starting portfolio already clears the target: the walk tests
 * year 0 before stepping, so «reached today» never reads as «in one year».
 *
 * `pensionBridge`: the locked pension fund is a SEPARATE compartment that compounds at
 * each scenario's growth rate and merges into the portfolio at the unlock year (a visible step
 * in the series). Before the unlock, the FIRE-reached check uses the bridge requirement
 * (calculateFireBridgeNumber on that year's inflated expenses and compartment value); from the
 * unlock year on, the standard check on the merged portfolio. `initialNetWorth` must then be
 * the FREE capital, fund already subtracted. Absent → behaviour identical to before.
 */
export interface FireProjectionPensionBridge {
  valueToday: number;
  yearsToUnlock: number;
}

/**
 * What makes a FIRE number honest (2026-09-24): the state pensions the Coast tab already saves,
 * placed by the user's age, and the tax the withdrawals will pay. Both are optional and both are
 * DECLARED when absent — no age places no pension, no cost basis estimates no tax — never
 * silently assumed (The Narrative Honesty Rule).
 */
export interface FireHonestInputs {
  /** The user's age today; without it the pensions cannot be dated and are left out, said so. */
  userAge?: number;
  /** As saved in Il mio piano (gross monthly, months per year, start date or age). */
  pensions: CoastFirePensionInput[];
  taxBrackets: CoastFireTaxBracket[];
  /** Today's basis and rate of the portfolio the plan withdraws from; absent = tax not modelled. */
  withdrawalTax?: { basisToday: number; rate: number };
  /** The reference date the pensions are placed from. */
  now: Date;
}

/**
 * The dated flows an engine reads (doc/fire-ipotesi/README.md § 12): the resolved list and where the plan's
 * expenses come from (D-F6). The per-scenario schedule is built inside, from each scenario's own inflation.
 */
export type FireFlowsInput = DatedFlowsInput;

function scheduleFor(flows: FireFlowsInput | undefined, inflationRate: number): FlowSchedule | undefined {
  return flows && flows.resolved.length > 0 ? buildFlowSchedule(flows.resolved, { inflationRate, planExpensesFromCashflow: flows.planExpensesFromCashflow }) : undefined;
}

/** A euro entering (+) or leaving (−) the portfolio: an inflow is basis, an outflow sells at the portfolio's gain share. */
function applyCashMove(netWorth: number, basis: number, amount: number): { netWorth: number; basis: number } {
  if (amount >= 0) return { netWorth: netWorth + amount, basis: basis + amount };
  const out = -amount;
  return { netWorth: netWorth - out, basis: netWorth > 0 ? basis * Math.max(0, 1 - out / netWorth) : basis };
}

/** The net state pension active `yearsAfter` years after the retirement day, by the SAME rule the Coast walk uses per step. */
function pensionNetSchedule(
  breakdown: readonly CoastFIREPensionBreakdown[],
  age: number,
  retirementDate: Date
): { netAt: (yearsAfter: number) => number; horizon: number } {
  const activeAt = (pension: CoastFIREPensionBreakdown, step: number): boolean => {
    const start = parseIsoDate(pension.startDate ?? undefined);
    return start ? start <= addYearsToDate(retirementDate, step) : pension.startAge <= age + step;
  };
  const netAt = (yearsAfter: number): number =>
    breakdown.filter((pension) => activeAt(pension, yearsAfter)).reduce((sum, pension) => sum + pension.netAnnualRealAtStart, 0);
  let horizon = 0;
  while (horizon < 120 && breakdown.some((pension) => !activeAt(pension, horizon))) horizon += 1;
  return { netAt, horizon };
}

export interface FireRequirementInput {
  /** The expenses of the year the requirement is read at, in that year's euro. */
  annualExpenses: number;
  withdrawalRate: number;
  scenario: FIREScenarioParams;
  /** Years from today the requirement is read at (0 = today). */
  yearsElapsed: number;
  honest?: FireHonestInputs;
  /** The locked fund at that year: its value and the years still to its unlock (≤ 0 = merged). */
  bridge?: { compartmentValue: number; yearsToUnlock: number };
  /** The share of the portfolio that is unrealised gain at that year (0..1); read only with `honest.withdrawalTax`. */
  gainShare?: number;
  /** RF5: the dated flows of THIS scenario; absent = the requirement of before, identical. */
  flows?: FlowSchedule;
  /**
   * RF5's discount rate for the flows, real %. Absent = the scenario's own real return. The walk passes the Base's to
   * all three scenarios (owner, 2026-10-05): at a scenario's own rate a bear valued a future inheritance or rent MORE
   * than the base and could reach FIRE first — the spending is valued at the SWR, the same in every scenario, so the
   * flows are too, at one rate. The scenarios then differ in the capital's growth only.
   */
  flowsRealReturnRate?: number;
}

export interface FireRequirement {
  /** The capital the portfolio must hold at that year. */
  requirement: number;
  /** Expenses ÷ SWR, with nothing else in: the figure the caption compares against. */
  standardRequirement: number;
  /** The net state pension at steady state, in that year's euro (0 when none is considered). */
  pensionNetAnnual: number;
  /** The gross-up the portfolio-funded need carries (1 without tax). */
  taxMultiplier: number;
  pensionsConsidered: boolean;
  /** The age the LATEST considered pension starts at; null when none is considered. */
  pensionLatestStartAge: number | null;
  pensionCount: number;
  /** RF5: what the dated flows added to (or took off) the requirement; present only when flows were given. */
  flowsAdjustment?: number;
}

/**
 * THE ONE RULE of the FIRE requirement: what the free capital must hold at a given year so
 * that, retiring then, the expenses are covered — the pensions taken off from their start, the
 * tax on withdrawals added on what the portfolio funds, the locked fund arriving at its unlock.
 * It is `buildCoastFIRERetirementNeeds` (RN2–RN3, doc/fire-ipotesi/README.md § 23.6) read from that year
 * as the retirement day: with no pension considered and no fund it is expenses × gross-up ÷ SWR, and a
 * pension or a fund only takes off what they free, discounted at `ρ` (RN4) — one formula, never a second one.
 */
export function resolveFireRequirement(input: FireRequirementInput): FireRequirement {
  const wrDecimal = input.withdrawalRate / 100;
  const standardRequirement = wrDecimal > 0 ? input.annualExpenses / wrDecimal : 0;
  const realReturnRate = realReturn(input.scenario.growthRate, input.scenario.inflationRate);
  const tax = input.honest?.withdrawalTax;
  const taxMultiplier = tax ? resolveTaxMultiplier(input.gainShare ?? 0, tax.rate) : 1;
  const pensions = input.honest ? normalizeCoastFirePensions(input.honest.pensions) : [];
  const age = input.honest?.userAge;
  const pensionsConsidered = pensions.length > 0 && age !== undefined && Number.isFinite(age);

  // RN4: ONE discount rate `ρ` for what the pensions and the fund free — the Base's real return when the walk
  // passes it (as for the flows, RF5), else the scenario's. The fund grows to its unlock and is discounted at the
  // same `ρ`, so it enters at its value of the year read, whatever the scenario.
  const discountRate = input.flowsRealReturnRate ?? realReturnRate;
  const inflows: CapitalInflow[] = [];
  if (input.bridge && input.bridge.compartmentValue > 0 && input.bridge.yearsToUnlock > 0) {
    const yearsToUnlock = Math.round(input.bridge.yearsToUnlock);
    if (yearsToUnlock > 0) {
      inflows.push({ yearsFromRetirement: yearsToUnlock, amount: input.bridge.compartmentValue * Math.pow(1 + discountRate / 100, yearsToUnlock) });
    }
  }

  const bare = { standardRequirement, pensionNetAnnual: 0, taxMultiplier, pensionsConsidered, pensionLatestStartAge: null, pensionCount: 0 };
  if (wrDecimal <= 0) return { requirement: 0, ...bare };
  // RF5: the flows are SUMMED to the base rule's requirement, floored at 0; no flows = the base, untouched.
  const withFlows = (requirement: number, pensions: { netAt: (yearsAfter: number) => number; horizon: number }): { requirement: number; flowsAdjustment?: number } => {
    if (!input.flows || input.flows.flows.length === 0) return { requirement };
    const flowsAdjustment = flowsRequirementAdjustment({
      schedule: input.flows,
      retirementYear: input.yearsElapsed,
      expensesAtRetirement: input.annualExpenses,
      realReturnRate: input.flowsRealReturnRate ?? realReturnRate,
      withdrawalRate: input.withdrawalRate,
      taxMultiplier,
      pensionNetAt: pensions.netAt,
      pensionHorizon: pensions.horizon,
    });
    return { requirement: Math.max(0, requirement + flowsAdjustment), flowsAdjustment };
  };
  if (!pensionsConsidered && inflows.length === 0) return { ...withFlows(standardRequirement * taxMultiplier, { netAt: () => 0, horizon: 0 }), ...bare };

  const ageAtYear = pensionsConsidered ? (age as number) + input.yearsElapsed : 0;
  const dateAtYear = input.honest ? addYearsToDate(input.honest.now, input.yearsElapsed) : FIRE_BRIDGE_REFERENCE_DATE;
  const needs = buildCoastFIRERetirementNeeds(
    input.annualExpenses,
    input.withdrawalRate,
    ageAtYear,
    ageAtYear,
    discountRate,
    input.scenario.inflationRate,
    pensionsConsidered ? pensions : [],
    input.honest ? normalizeCoastFireTaxBrackets(input.honest.taxBrackets) : getDefaultCoastFireTaxBrackets(),
    dateAtYear,
    inflows,
    taxMultiplier
  );
  return {
    ...withFlows(needs.retirementCapitalRequired, pensionNetSchedule(needs.pensionBreakdown, ageAtYear, dateAtYear)),
    standardRequirement,
    pensionNetAnnual: pensionsConsidered ? needs.totalNetAnnualPensionAtSteadyState : 0,
    taxMultiplier,
    pensionsConsidered,
    // The walk reports the start as an age at the year read; back to today's age scale.
    pensionLatestStartAge: pensionsConsidered ? needs.latestPensionStartAge - input.yearsElapsed : null,
    pensionCount: pensionsConsidered ? pensions.length : 0,
  };
}

export function calculateFIREProjection(
  initialNetWorth: number,
  annualExpenses: number,
  annualSavings: number,
  withdrawalRate: number,
  scenarios: FIREProjectionScenarios,
  maxYears: number = 50,
  pensionBridge?: FireProjectionPensionBridge,
  // The pensions and the withdrawal tax (2026-09-24): absent → the walk of before, byte-identical.
  honest?: FireHonestInputs,
  // RP7 (doc/fire-ipotesi/README.md): the saving of year t is `annualSavings · (1 + π)^(t−1)`, π the
  // scenario's own inflation, so the first year stays `annualSavings`. Default false = a constant
  // nominal saving, the walk of before (upstream and the existing tests).
  indexSavings: boolean = false,
  // § 12 (F1): the dated flows. Absent (or an empty list) → the walk of before, byte-identical.
  flows?: FireFlowsInput,
  // E1 (RS8): walk at least this many years even when the three FIRE years are long past, so the Ventaglio's
  // requirement reaches a target age set after them. Absent → the walk stops 5 years after the last FIRE, as before.
  minYears?: number
): FIREProjectionResult {
  const wrDecimal = withdrawalRate / 100;
  const currentYear = getItalyYear();

  const yearlyData: FIREProjectionYearData[] = [];
  let bearYearsToFIRE: number | null = null;
  let baseYearsToFIRE: number | null = null;
  let bullYearsToFIRE: number | null = null;

  // RF6: one schedule per scenario (its own π); the lumps of the running year are part of the starting capital.
  const bearFlows = scheduleFor(flows, scenarios.bear.inflationRate);
  const baseFlows = scheduleFor(flows, scenarios.base.inflationRate);
  const bullFlows = scheduleFor(flows, scenarios.bull.inflationRate);
  // RF5 at ONE rate: the Base's real return values the flows in all three scenarios (see `flowsRealReturnRate`).
  const flowsDiscountRate = realReturn(scenarios.base.growthRate, scenarios.base.inflationRate);
  const startNetWorth = (schedule: FlowSchedule | undefined): number => initialNetWorth + (schedule?.lump(0) ?? 0);
  let bearNW = startNetWorth(bearFlows);
  let baseNW = startNetWorth(baseFlows);
  let bullNW = startNetWorth(bullFlows);
  let bearExpenses = annualExpenses;
  let baseExpenses = annualExpenses;
  let bullExpenses = annualExpenses;

  const bridgeActive =
    pensionBridge !== undefined && pensionBridge.valueToday > 0 && pensionBridge.yearsToUnlock > 0;
  const unlockYear = bridgeActive ? Math.max(1, Math.round(pensionBridge.yearsToUnlock)) : 0;
  let bearPension = bridgeActive ? pensionBridge.valueToday : 0;
  let basePension = bridgeActive ? pensionBridge.valueToday : 0;
  let bullPension = bridgeActive ? pensionBridge.valueToday : 0;

  // The cost basis behind each scenario's portfolio, for the tax on withdrawals: today's basis,
  // plus every euro saved (a contribution is basis) and the fund when it merges. The value moves
  // with the market, the basis does not — that is the gain share the gross-up reads.
  const taxModelled = honest?.withdrawalTax !== undefined;
  const basisToday = honest?.withdrawalTax?.basisToday ?? 0;
  const startBasis = (schedule: FlowSchedule | undefined): number => basisToday + Math.max(0, schedule?.lump(0) ?? 0);
  let bearBasis = startBasis(bearFlows);
  let baseBasis = startBasis(baseFlows);
  let bullBasis = startBasis(bullFlows);

  // ONE requirement per scenario per year (`resolveFireRequirement`): the bridge while the
  // unlock is ahead, the pensions from their start, the tax on what the portfolio funds.
  const requirementOf = (
    scenario: FIREScenarioParams,
    inflatedExpenses: number,
    compartmentValue: number,
    year: number,
    netWorth: number,
    basis: number,
    schedule?: FlowSchedule
  ): number =>
    resolveFireRequirement({
      annualExpenses: inflatedExpenses,
      withdrawalRate,
      scenario,
      yearsElapsed: year,
      honest,
      bridge: bridgeActive && year < unlockYear ? { compartmentValue, yearsToUnlock: unlockYear - year } : undefined,
      gainShare: taxModelled ? resolveGainShare(netWorth, basis) : 0,
      flows: schedule,
      flowsRealReturnRate: schedule ? flowsDiscountRate : undefined,
    }).requirement;

  // Year 0 is a year too: a portfolio already past its target today is FIRE NOW, not «in one
  // year». Until 2026-09-22 the walk tested the condition only from year 1, so the Scenari tile
  // printed «tra 1 anno» three times under a verdict that said «Sei già FIRE.». The test is the
  // same one the loop runs, on the starting values; a scenario reached here receives no savings
  // from year 1 on, like any other reached scenario.
  if (wrDecimal > 0) {
    if (bearNW >= requirementOf(scenarios.bear, annualExpenses, bearPension, 0, bearNW, bearBasis, bearFlows)) bearYearsToFIRE = 0;
    if (baseNW >= requirementOf(scenarios.base, annualExpenses, basePension, 0, baseNW, baseBasis, baseFlows)) baseYearsToFIRE = 0;
    if (bullNW >= requirementOf(scenarios.bull, annualExpenses, bullPension, 0, bullNW, bullBasis, bullFlows)) bullYearsToFIRE = 0;
  }

  for (let year = 1; year <= maxYears; year++) {
    bearNW *= (1 + scenarios.bear.growthRate / 100);
    baseNW *= (1 + scenarios.base.growthRate / 100);
    bullNW *= (1 + scenarios.bull.growthRate / 100);

    if (bridgeActive) {
      bearPension *= (1 + scenarios.bear.growthRate / 100);
      basePension *= (1 + scenarios.base.growthRate / 100);
      bullPension *= (1 + scenarios.bull.growthRate / 100);
      // The step: at the unlock year the compartment merges into the portfolio — as basis too.
      if (year === unlockYear) {
        bearNW += bearPension;
        baseNW += basePension;
        bullNW += bullPension;
        bearBasis += bearPension;
        baseBasis += basePension;
        bullBasis += bullPension;
      }
    }

    const savingsOf = (scenario: FIREScenarioParams): number =>
      indexSavings ? annualSavings * Math.pow(1 + scenario.inflationRate / 100, year - 1) : annualSavings;
    // The money that enters the portfolio this year: the saving (until FIRE) with RF3's change, and the lumps (always).
    // Without flows this is the saving alone, added as basis exactly as before.
    const addCash = (netWorth: number, basis: number, reached: boolean, scenario: FIREScenarioParams, schedule: FlowSchedule | undefined) => {
      if (!schedule) {
        if (reached) return { netWorth, basis };
        const savings = savingsOf(scenario);
        return { netWorth: netWorth + savings, basis: basis + savings };
      }
      const move = (reached ? 0 : savingsOf(scenario) + schedule.savingsDelta(year)) + schedule.lump(year);
      return applyCashMove(netWorth, basis, move);
    };
    ({ netWorth: bearNW, basis: bearBasis } = addCash(bearNW, bearBasis, bearYearsToFIRE !== null, scenarios.bear, bearFlows));
    ({ netWorth: baseNW, basis: baseBasis } = addCash(baseNW, baseBasis, baseYearsToFIRE !== null, scenarios.base, baseFlows));
    ({ netWorth: bullNW, basis: bullBasis } = addCash(bullNW, bullBasis, bullYearsToFIRE !== null, scenarios.bull, bullFlows));

    bearExpenses *= (1 + scenarios.bear.inflationRate / 100);
    baseExpenses *= (1 + scenarios.base.inflationRate / 100);
    bullExpenses *= (1 + scenarios.bull.inflationRate / 100);

    // The requirement of the year IS the FIRE number the row carries (the chart's dashed line):
    // until 2026-09-24 the row printed expenses ÷ SWR while the test ran on the bridge figure.
    const bearFireNumber = wrDecimal > 0 ? requirementOf(scenarios.bear, bearExpenses, bearPension, year, bearNW, bearBasis, bearFlows) : 0;
    const baseFireNumber = wrDecimal > 0 ? requirementOf(scenarios.base, baseExpenses, basePension, year, baseNW, baseBasis, baseFlows) : 0;
    const bullFireNumber = wrDecimal > 0 ? requirementOf(scenarios.bull, bullExpenses, bullPension, year, bullNW, bullBasis, bullFlows) : 0;

    const bearReached = wrDecimal > 0 && bearNW >= bearFireNumber;
    const baseReached = wrDecimal > 0 && baseNW >= baseFireNumber;
    const bullReached = wrDecimal > 0 && bullNW >= bullFireNumber;

    if (bearReached && bearYearsToFIRE === null) bearYearsToFIRE = year;
    if (baseReached && baseYearsToFIRE === null) baseYearsToFIRE = year;
    if (bullReached && bullYearsToFIRE === null) bullYearsToFIRE = year;

    yearlyData.push({
      year,
      calendarYear: currentYear + year,
      bearNetWorth: Math.round(bearNW),
      baseNetWorth: Math.round(baseNW),
      bullNetWorth: Math.round(bullNW),
      // T5 (RD3): the Base's cost basis, present only when the walk models the withdrawal tax.
      ...(taxModelled ? { baseCostBasis: Math.round(baseBasis) } : {}),
      bearExpenses: Math.round(bearExpenses),
      baseExpenses: Math.round(baseExpenses),
      bullExpenses: Math.round(bullExpenses),
      bearFireNumber: Math.round(bearFireNumber),
      baseFireNumber: Math.round(baseFireNumber),
      bullFireNumber: Math.round(bullFireNumber),
      bearFireReached: bearReached,
      baseFireReached: baseReached,
      bullFireReached: bullReached,
    });

    if (bearYearsToFIRE !== null && baseYearsToFIRE !== null && bullYearsToFIRE !== null) {
      if (year >= Math.max(bearYearsToFIRE, baseYearsToFIRE, bullYearsToFIRE) + 5 && year >= (minYears ?? 0)) break;
    }
  }

  return {
    yearlyData,
    bearYearsToFIRE,
    baseYearsToFIRE,
    bullYearsToFIRE,
    annualSavings,
    initialNetWorth,
    initialExpenses: annualExpenses,
    scenarios,
  };
}

/**
 * The FIRE targets the Ventaglio aims its paths at, year by year: today's requirement, then
 * the base scenario's requirement of every projected year — the SAME figures the walk tested
 * (`baseFireNumber` is the honest requirement since 2026-09-24: bridge, pensions and tax in).
 * Until then the fan aimed at expenses ÷ SWR while the verdict named the bridge number, and on
 * the owner's mirror that read «meno di metà dei percorsi entro il 2066» under «FIRE nel 2049».
 */
export function resolveFanFireTargets(todayRequirement: number, projection: FIREProjectionResult): number[] {
  return [todayRequirement, ...projection.yearlyData.map((row) => row.baseFireNumber)];
}

/**
 * What If › Sensibilità: the years to FIRE of the base scenario over a grid of expenses × savings.
 * Every cell is `calculateFIREProjection` with the page's OWN tail — horizon, locked fund, the
 * pensions and the tax on withdrawals — so the base cell is the verdict's figure. Until
 * 2026-10-16 the matrix took none of them and walked the plain model: on the census fixture its
 * base cell said «28 anni» under a verdict saying «FIRE nel 2059» (~33 years). The trailing
 * arguments mirror `calculateFIREProjection`'s; absent, the matrix of before, byte-identical.
 */
export function calculateFIRESensitivityMatrix(
  initialNetWorth: number,
  baselineAnnualExpenses: number,
  baselineAnnualSavings: number,
  withdrawalRate: number,
  scenarios: FIREProjectionScenarios,
  // RP7: the same indexed saving the Calcolatore walks (default false = constant nominal, as before).
  indexSavings: boolean = false,
  // § 12: the dated flows, the same list the Calcolatore walks (the matrix varies the expenses and the saving, not the flows).
  flows?: FireFlowsInput,
  // The page's own walk (the Calcolatore's and the What If's): the pension bridge and the honest inputs, so the
  // baseline cell is the year the verdict names. Absent → the matrix of before, byte-identical.
  pensionBridge?: FireProjectionPensionBridge,
  honest?: FireHonestInputs,
  // § 21 RE7: the years to the target age. Given, every cell also carries its share of the FIRE number at that age; absent →
  // the matrix of before, byte-identical.
  targetYears?: number,
  // The walk's horizon (the What If's own, 2026-10-16); absent → `calculateFIREProjection`'s default.
  maxYears?: number
): FIRESensitivityMatrix {
  // ONE walk per cell, the same call the What If and the Calcolatore make (never a parallel formula).
  const projectionFor = (annualExpenses: number, annualSavings: number): FIREProjectionResult | null =>
    initialNetWorth > 0 && annualExpenses > 0 && withdrawalRate > 0
      ? calculateFIREProjection(
          initialNetWorth,
          annualExpenses,
          annualSavings,
          withdrawalRate,
          scenarios,
          maxYears,
          pensionBridge,
          honest,
          indexSavings,
          flows
        )
      : null;
  const baselineProjection = projectionFor(baselineAnnualExpenses, baselineAnnualSavings);
  const baselineYearsToFIRE = baselineProjection?.baseYearsToFIRE ?? null;
  const baselineQuota = targetYears === undefined ? null : quotaAtTarget(baselineProjection, targetYears);
  // RE6: the quota replaces the years only when the plan's own cell never reaches the FIRE and the target age is on the walk.
  const byQuota = targetYears !== undefined && baselineYearsToFIRE === null && baselineQuota !== null;

  const columns = baselineAnnualSavings > 0
    ? SAVINGS_MULTIPLIERS.map((multiplier) => {
        const annualSavings = baselineAnnualSavings * multiplier;
        return {
          annualSavings,
          label: formatMonthMultiplier(multiplier),
          isBaseline: multiplier === 1,
        };
      })
    : SAVINGS_FALLBACK_VALUES.map((amount) => ({
        annualSavings: amount,
        label: formatSavingsColumnLabel(amount),
        isBaseline: amount === 0,
      }));

  const rows = EXPENSE_MULTIPLIERS.map((multiplier) => {
    const annualExpenses = baselineAnnualExpenses * multiplier;

    const cells = columns.map((column) => {
      const projection = projectionFor(annualExpenses, column.annualSavings);
      const yearsToFIRE = projection?.baseYearsToFIRE ?? null;
      let relationToBaseline: FIRESensitivityCell['relationToBaseline'] = 'neutral';
      const isBaseline = multiplier === 1 && column.isBaseline;

      const quota = targetYears === undefined ? null : quotaAtTarget(projection, targetYears);
      if (isBaseline) {
        relationToBaseline = 'baseline';
      } else if (byQuota && quota !== null && baselineQuota !== null) {
        const cellPercent = Math.floor(quota * 100 + 1e-9);
        const basePercent = Math.floor(baselineQuota * 100 + 1e-9);
        if (cellPercent > basePercent) relationToBaseline = 'better';
        else if (cellPercent < basePercent) relationToBaseline = 'worse';
      } else if (baselineYearsToFIRE !== null && yearsToFIRE !== null) {
        if (yearsToFIRE < baselineYearsToFIRE) {
          relationToBaseline = 'better';
        } else if (yearsToFIRE > baselineYearsToFIRE) {
          relationToBaseline = 'worse';
        }
      }

      return {
        annualExpenses,
        annualSavings: column.annualSavings,
        yearsToFIRE,
        isBaseline,
        relationToBaseline,
        ...(targetYears !== undefined
          ? { quotaAtTarget: quota, quotaReached: yearsToFIRE !== null && yearsToFIRE <= targetYears }
          : {}),
      };
    });

    return {
      annualExpenses,
      multiplier,
      label: formatMonthMultiplier(multiplier),
      cells,
    };
  });

  return {
    columns,
    rows,
    baselineAnnualExpenses,
    baselineAnnualSavings,
    baselineYearsToFIRE,
    ...(byQuota ? { byQuota: true, targetYears } : {}),
  };
}

export function prepareRunwaySummaryLabel(monthLabel: string | null): string {
  if (!monthLabel) return 'Nessun dato storico';

  const [monthText, yearText] = monthLabel.split('/');
  const monthIndex = Number.parseInt(monthText, 10) - 1;
  const year = Number.parseInt(yearText, 10);

  if (!Number.isFinite(monthIndex) || monthIndex < 0 || monthIndex >= MONTH_NAMES.length || !Number.isFinite(year)) {
    return monthLabel;
  }

  return `${MONTH_NAMES[monthIndex]} ${year}`;
}
