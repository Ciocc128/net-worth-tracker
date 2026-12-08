/**
 * December's settlement (RF-14, RF-16; doc/buste-paga/README.md § 9.5): the tax due on the projected income minus the
 * tax borne so far. The further deduction is paid as an EARNING (Intesa `/4W7`), so the tax actually borne is the
 * year-to-date net tax minus the further deduction paid; for the same reason the ordinary tax of a month is the net tax
 * of row M minus that month's further deduction.
 *
 * The remaining months are withheld as the last ordinary month: its gross tax M each month, and its deductions (art. 13
 * + further) per day worked, times the calendar days left — the same projection the breakdown of § 9.6 uses for the
 * deductions received, so that the breakdown's residual is only rounding. `pureSettlement` is what the yearly
 * recalculation adds on top of that; `december` adds December's own ordinary tax back (what December's payslip
 * withholds). With `k` = November and a 30-day November, `december = due − borne` (criterion E5).
 */
import type { TaxYearParams } from '@/types/payslip';
import { netTaxDue, round2, type DeductionOptions, type NetTaxDue } from './formulas';
import { linesOf, projectAnnualIncome, sortPayslips, sumCategory, type IncomeProjection, type TaxPayslip } from './projection';

export interface SettlementEstimate {
  due: NetTaxDue;
  /** Year-to-date net tax minus the further deduction paid in the year. */
  borne: number;
  /** December's ordinary tax: gross tax M of the last ordinary payslip minus its deductions per day × 31. */
  ordinaryMonthTax: number;
  /** Positive = withheld in December, negative = refunded. */
  december: number;
  pureSettlement: number;
  thirteenthGross: number;
  /** Estimated net pay of December. */
  decemberNet: number;
}

const DECEMBER_DAYS = 31;

const sumLines = (p: TaxPayslip, category: Parameters<typeof linesOf>[1]) =>
  linesOf(p, category).reduce((s, l) => s + (l.amount ?? 0), 0);

/** Art. 13 + further deduction of the last ordinary month, per day worked in it. */
export function ordinaryDeductionsPerDay(ordinarySlip: TaxPayslip, projection: IncomeProjection): number {
  if (projection.lastMonthDays <= 0) return 0;
  return ((ordinarySlip.deductions.M?.employment ?? 0) + sumLines(ordinarySlip, 'furtherDeduction')) / projection.lastMonthDays;
}

/** The payslips of `projection`'s year and employer up to its last period, in order. */
export function projectionPayslips(payslips: readonly TaxPayslip[], projection: IncomeProjection): TaxPayslip[] {
  return sortPayslips(
    payslips.filter(
      (p) => p.period.startsWith(`${projection.year}-`) && p.period <= projection.lastPeriod && p.employerId === projection.employerId,
    ),
  );
}

/** The main payslip of the last period of the window: the «last ordinary month». */
export function lastOrdinaryPayslip(slips: TaxPayslip[], projection: IncomeProjection): TaxPayslip {
  const period = projection.window[projection.window.length - 1];
  return slips.find((p) => p.period === period) ?? slips[slips.length - 1];
}

/**
 * Null when the last payslip is December's (nothing left to estimate: see `decemberComparison`).
 */
export function estimateSettlement(
  payslips: readonly TaxPayslip[],
  projection: IncomeProjection,
  params: TaxYearParams,
  opts: DeductionOptions = {},
): SettlementEstimate | null {
  if (projection.remaining <= 0) return null;
  const slips = projectionPayslips(payslips, projection);
  const last = slips[slips.length - 1];
  const ordinarySlip = lastOrdinaryPayslip(slips, projection);

  const due = netTaxDue(projection.R, projection.daysWorked, params, opts);
  const borne = round2((last.fiscal.A?.netTax ?? 0) - sumCategory(slips, 'furtherDeduction'));
  const grossM = ordinarySlip.fiscal.M?.grossTax ?? 0;
  const perDay = ordinaryDeductionsPerDay(ordinarySlip, projection);
  const remainingWithholding = grossM * projection.remaining - perDay * projection.remainingDays;
  const pureSettlement = round2(due.net - borne - remainingWithholding);
  const ordinaryMonthTax = round2(grossM - perDay * DECEMBER_DAYS);
  const december = round2(pureSettlement + ordinaryMonthTax);

  const thirteenthGross = projection.thirteenthNet > 0 ? (projection.monthlySalary * projection.monthsWorked) / 12 : 0;
  const inps = (projection.monthlySalary + thirteenthGross) * projection.inpsRate;
  const funds = last.totals.fundsAndHealth ?? 0;
  const s = last.surtaxes.M;
  const surtaxInstallments = s
    ? (s.regionalPrev ?? 0) + (s.regionalCurr ?? 0) + (s.municipalPrev ?? 0) + (s.municipalCurr ?? 0) + (s.municipalAdvance ?? 0)
    : 0;
  const decemberNet = round2(projection.monthlySalary + thirteenthGross - inps - funds - december - surtaxInstallments);

  return { due, borne, ordinaryMonthTax, december, pureSettlement, thirteenthGross: round2(thirteenthGross), decemberNet };
}

/** What December's payslip actually withheld: net tax M + net tax C − the further deduction paid in December. */
export function actualDecemberSettlement(december: TaxPayslip): number {
  return round2((december.fiscal.M?.netTax ?? 0) + (december.fiscal.C?.netTax ?? 0) - sumLines(december, 'furtherDeduction'));
}

export interface DecemberComparison {
  estimate: number;
  actual: number;
  /** actual − estimate */
  difference: number;
}

/**
 * RF-16: once December's payslip exists, the estimate shown is the one made with the payslips up to November (D-BP9)
 * and the actual is read from December. Null without a December payslip or without an estimate.
 */
export function decemberComparison(
  payslips: readonly TaxPayslip[],
  year: number,
  params: TaxYearParams,
  opts: DeductionOptions = {},
): DecemberComparison | null {
  const dec = sortPayslips(payslips.filter((p) => p.period === `${year}-12`));
  if (dec.length === 0) return null;
  const projection = projectAnnualIncome(payslips, year, { upTo: `${year}-11` });
  if (projection.status !== 'ok') return null;
  const estimate = estimateSettlement(payslips, projection, params, opts);
  if (!estimate) return null;
  const actual = round2(dec.reduce((s, p) => s + actualDecemberSettlement(p), 0));
  return { estimate: estimate.december, actual, difference: round2(actual - estimate.december) };
}
