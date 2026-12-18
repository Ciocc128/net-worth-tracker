/**
 * The yearly taxable income projected from the payslips so far (RF-10, D-BP4; doc/buste-paga/README.md § 9.4):
 * R = year-to-date taxable + remaining months × ordinary month + net thirteenth (+ the expected lines' taxable, § 21.5 R8).
 * D-BP12: one employer only — with two, the answer is `multipleEmployers`. D-BP13: under 20.000 € the answer carries
 * `lowIncome` (the estimate leaves out the integrative treatment and the exempt sum).
 */
import type { PayslipData, PayslipLine } from '@/types/payslip';
import { isTaxableCategory } from '../categories';
import { INTESA_NOT_IN_THIRTEENTH } from '../templates/intesaSanpaoloCodes';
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

/**
 * The worker's share of the health fund as a fraction of the pay (§ 16.4 R5), from the last payslip that prints it as a percent
 * (`healthFund.percent`, «1,10» → 0.011). 0 when no payslip prints it: a fixed share is not a marginal cost.
 */
export function healthRateOf(slips: readonly Pick<PayslipData, 'period' | 'healthFund'>[]): number {
  const withPercent = [...slips].filter((p) => typeof p.healthFund?.percent === 'number' && (p.healthFund.percent ?? 0) > 0);
  if (withPercent.length === 0) return 0;
  withPercent.sort((a, b) => a.period.localeCompare(b.period));
  return (withPercent[withPercent.length - 1].healthFund?.percent ?? 0) / 100;
}

/**
 * § 21.5 R3: the thirteenth's monthly base. The header's components without the ones that are not pay (the tram expenses,
 * `INTESA_NOT_IN_THIRTEENTH`); without components (a payslip saved before DB1, a manual one) the monthly salary, as before.
 */
export function thirteenthBaseOf(p: Pick<PayslipData, 'salaryComponents' | 'monthlySalary'>): number | undefined {
  const comps = p.salaryComponents;
  if (!comps || comps.length === 0) return p.monthlySalary;
  const out = (label: string) => INTESA_NOT_IN_THIRTEENTH.some((prefix) => label.trim().toUpperCase().startsWith(prefix));
  return Math.round(comps.filter((c) => !out(c.label)).reduce((s, c) => s + Math.round(c.amount * 100), 0)) / 100;
}

/**
 * § 21.5 R8: an expected line with an amount (Impostazioni delle buste paga › Voci attese), in a month of the year. `net` is
 * its effect on that month's net (+ an earning, − a deduction); `taxable` its effect on the taxable income (+ a taxable earning,
 * − a deduction that reduces the taxable, 0 otherwise).
 */
export interface ExpectedAmount {
  month: number;
  net: number;
  taxable: number;
  /** The code typed, when there is one: December's comparison matches it to the printed line. */
  code?: string;
  /** How the line is named in words. */
  label: string;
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
  /** § 16.4 R5: the worker's health fund share as a fraction of the pay (0 when no payslip prints a percent). */
  healthRate: number;
  monthlySalary: number;
  /** § 21.5 R3: the thirteenth's monthly base (the header's components without the refunds, or the monthly salary). */
  thirteenthBase: number;
  /** § 21.5 R7: base × months worked / 12, rounded to the cent; 0 when the thirteenth is already paid. */
  thirteenthGross: number;
  /** The thirteenth's taxable: gross × (1 − INPS − health fund). */
  thirteenthNet: number;
  /** § 21.5 R8: the taxable of the expected lines of the remaining months, inside `R`. */
  expectedTaxable: number;
  /** § 21.5 R8: the expected lines of December, their effect on its net (+ earnings, − deductions). */
  expectedDecemberNet: number;
  /** The same, line by line. */
  expectedDecember: { code?: string; label: string; net: number }[];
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
  /** § 21.5 R8: the expected lines with an amount, by month. */
  expected?: readonly ExpectedAmount[];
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
  const healthRate = healthRateOf(inYear);
  const monthlySalary = windowGroups[windowGroups.length - 1].monthlySalary ?? 0;
  const thirteenthBase = thirteenthBaseOf({ ...windowLast, monthlySalary }) ?? monthlySalary;
  const thirteenthPaid = inYear.some((p) => linesOf(p, 'thirteenth').length > 0);
  // § 21.5 R7: the thirteenth pays INPS and the health fund, not the refunds of the header.
  const thirteenthGross = thirteenthPaid ? 0 : Math.round(((thirteenthBase * monthsWorked) / 12) * 100) / 100;
  const thirteenthNet = thirteenthGross * (1 - inpsRate - healthRate);

  // § 21.5 R8: the expected lines of the months still to come.
  const later = (options.expected ?? []).filter((e) => e.month > lastMonth);
  const expectedTaxable = sum(later.map((e) => e.taxable));
  const expectedDecember = later.filter((e) => e.month === 12).map(({ code, label, net }) => ({ ...(code ? { code } : {}), label, net }));
  const expectedDecemberNet = sum(expectedDecember.map((e) => e.net));

  // 8.
  const R = progressive + remaining * ordinary + thirteenthNet + expectedTaxable;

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
    healthRate,
    monthlySalary,
    thirteenthBase,
    thirteenthGross,
    thirteenthNet,
    expectedTaxable,
    expectedDecemberNet,
    expectedDecember,
    daysWorked,
    lastMonthDays: windowLast.deductions.M?.days ?? 0,
    remainingDays,
    lowIncome: R < LOW_INCOME_THRESHOLD,
  };
}
