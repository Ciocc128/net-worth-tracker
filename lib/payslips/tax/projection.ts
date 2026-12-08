/**
 * The yearly taxable income projected from the payslips so far (RF-10, D-BP4; doc/buste-paga/README.md § 9.4):
 * R = year-to-date taxable + remaining months × ordinary month + net thirteenth.
 * D-BP12: one employer only — with two, the answer is `multipleEmployers`. D-BP13: under 20.000 € the answer carries
 * `lowIncome` (the estimate leaves out the integrative treatment and the exempt sum).
 */
import type { PayslipData, PayslipLine } from '@/types/payslip';
import { isTaxableCategory } from '../categories';
import { daysInYear } from './params';

/** A payslip as the engine reads it: the data plus who issued it and its place in the period (D-BP14). */
export type TaxPayslip = PayslipData & { employerId: string; sequence?: number };

/** A month counts for the thirteenth when at least this many days were worked in it (CCNL convention, PA3). */
export const THIRTEENTH_MIN_DAYS = 15;
export const LOW_INCOME_THRESHOLD = 20000;

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const monthOf = (period: string) => Number(period.slice(5, 7));
const yearOf = (period: string) => Number(period.slice(0, 4));
const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** Sort by period, then by `sequence` (a supplementary payslip after the main one). */
export function sortPayslips<T extends TaxPayslip>(payslips: readonly T[]): T[] {
  return [...payslips].sort((a, b) => a.period.localeCompare(b.period) || (a.sequence ?? 1) - (b.sequence ?? 1));
}

const lineAmount = (l: PayslipLine) => l.amount ?? 0;

/** Lines of a category with an amount. */
export function linesOf(p: PayslipData, category: PayslipLine['category']): PayslipLine[] {
  return p.lines.filter((l) => l.category === category && l.amount !== undefined);
}

export const sumCategory = (ps: readonly PayslipData[], category: PayslipLine['category']) =>
  sum(ps.flatMap((p) => linesOf(p, category).map(lineAmount)));

/**
 * The month's taxable income without its one-off taxable lines (D-BP4). `equityPlanTaxable` is not taken off: it is
 * not inside the month's row M (doc § 13 «Esito BP1»), only in the year-to-date row.
 */
export function ordinaryMonthTaxable(p: PayslipData): number {
  const oneOff = p.lines.filter(
    (l) =>
      l.oneOff &&
      l.amount !== undefined &&
      l.category !== 'equityPlanTaxable' &&
      isTaxableCategory(l.category) &&
      (l.column === 'earning' || l.column === 'figurative'),
  );
  return (p.fiscal.M?.taxable ?? 0) - sum(oneOff.map(lineAmount));
}

interface PeriodGroup {
  period: string;
  payslips: TaxPayslip[];
  ordinary: number;
  monthlySalary?: number;
}

function groupByPeriod(sorted: TaxPayslip[]): PeriodGroup[] {
  const groups: PeriodGroup[] = [];
  for (const p of sorted) {
    let g = groups[groups.length - 1];
    if (!g || g.period !== p.period) {
      g = { period: p.period, payslips: [], ordinary: 0 };
      groups.push(g);
    }
    g.payslips.push(p);
    g.ordinary += ordinaryMonthTaxable(p);
    if (g.monthlySalary === undefined && p.monthlySalary !== undefined) g.monthlySalary = p.monthlySalary;
  }
  return groups;
}

/** Months of the year from hiring (or January) to December; the hiring month counts with ≥ 15 days worked. */
export function monthsWorkedInYear(year: number, hireDate?: string, minDays = THIRTEENTH_MIN_DAYS): number {
  if (!hireDate || Number(hireDate.slice(0, 4)) < year) return 12;
  if (Number(hireDate.slice(0, 4)) > year) return 0;
  const month = Number(hireDate.slice(5, 7));
  const day = Number(hireDate.slice(8, 10));
  const worked = daysInMonth(year, month) - day + 1;
  return 12 - month + (worked >= minDays ? 1 : 0);
}

export type ProjectionResult =
  | { status: 'empty' }
  | { status: 'multipleEmployers'; employerIds: string[] }
  | ({ status: 'ok' } & IncomeProjection);

export interface IncomeProjection {
  year: number;
  employerId: string;
  /** The last payslip read (`k`). */
  lastPeriod: string;
  R: number;
  progressive: number;
  ordinary: number;
  /** The periods averaged into `ordinary`. */
  window: string[];
  remaining: number;
  monthsWorked: number;
  inpsRate: number;
  monthlySalary: number;
  thirteenthNet: number;
  /** Days worked so far plus the calendar days of the remaining months. */
  daysWorked: number;
  /** Days of the last ordinary month (`deductions.M.days`), for the breakdown of § 9.6. */
  lastMonthDays: number;
  /** Calendar days of the remaining months. */
  remainingDays: number;
  /** D-BP13: under 20.000 € the estimate leaves out what the law gives to low incomes. */
  lowIncome: boolean;
}

export interface ProjectionOptions {
  /** Read only payslips up to this period included ('YYYY-MM'): the history of the projection (RF-11). */
  upTo?: string;
  thirteenthMinDays?: number;
}

/**
 * The projection of § 9.4 over the payslips of ONE year. Payslips of other years are ignored.
 * A thirteenth already paid (a `thirteenth` line in the year) is not added again: it is in the progressive.
 */
export function projectAnnualIncome(
  payslips: readonly TaxPayslip[],
  year: number,
  options: ProjectionOptions = {},
): ProjectionResult {
  const inYear = sortPayslips(
    payslips.filter((p) => yearOf(p.period) === year && (!options.upTo || p.period <= options.upTo)),
  );
  if (inYear.length === 0) return { status: 'empty' };
  const employerIds = [...new Set(inYear.map((p) => p.employerId))];
  if (employerIds.length > 1) return { status: 'multipleEmployers', employerIds };

  const last = inYear[inYear.length - 1];
  const groups = groupByPeriod(inYear);

  // 1. progressive
  const progressive =
    last.fiscal.A?.taxable ??
    sum(inYear.map((p) => p.fiscal.M?.taxable ?? 0)) + sumCategory(inYear, 'equityPlanTaxable');

  // 3. window: the last 3 periods from the last change of the monthly salary (the change month included)
  let start = 0;
  for (let i = 1; i < groups.length; i++) {
    const prev = groups[i - 1].monthlySalary;
    const cur = groups[i].monthlySalary;
    if (prev !== undefined && cur !== undefined && Math.round(prev * 100) !== Math.round(cur * 100)) start = i;
  }
  const windowGroups = groups.slice(Math.max(start, groups.length - 3));
  const ordinary = sum(windowGroups.map((g) => g.ordinary)) / windowGroups.length;

  // 4. remaining calendar months
  const lastMonth = monthOf(last.period);
  const remaining = 12 - lastMonth;

  // 5–7. thirteenth
  const hireDate = inYear.find((p) => p.hireDate)?.hireDate;
  const monthsWorked = monthsWorkedInYear(year, hireDate, options.thirteenthMinDays);
  const windowLast = windowGroups[windowGroups.length - 1].payslips[0];
  const im = windowLast.inps.M;
  const inpsRate = im && im.taxable > 0 ? im.contributions / im.taxable : 0;
  const monthlySalary = windowGroups[windowGroups.length - 1].monthlySalary ?? 0;
  const thirteenthPaid = inYear.some((p) => linesOf(p, 'thirteenth').length > 0);
  const thirteenthNet = thirteenthPaid ? 0 : ((monthlySalary * monthsWorked) / 12) * (1 - inpsRate);

  // 8.
  const R = progressive + remaining * ordinary + thirteenthNet;

  // 9. days
  const daysSoFar = last.deductions.A?.days ?? sum(inYear.map((p) => p.deductions.M?.days ?? 0));
  let remainingDays = 0;
  for (let m = lastMonth + 1; m <= 12; m++) remainingDays += daysInMonth(year, m);
  const daysWorked = Math.min(daysSoFar + remainingDays, daysInYear(year));

  return {
    status: 'ok',
    year,
    employerId: employerIds[0],
    lastPeriod: last.period,
    R,
    progressive,
    ordinary,
    window: windowGroups.map((g) => g.period),
    remaining,
    monthsWorked,
    inpsRate,
    monthlySalary,
    thirteenthNet,
    daysWorked,
    lastMonthDays: windowLast.deductions.M?.days ?? 0,
    remainingDays,
    lowIncome: R < LOW_INCOME_THRESHOLD,
  };
}
