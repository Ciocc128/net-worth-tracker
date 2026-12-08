/**
 * The causes of the settlement (RF-15; doc/buste-paga/README.md § 9.6). Each item is its CONTRIBUTION to
 * `pureSettlement` (positive = more withheld in December, negative = refunded), so the four add up to it to the cent:
 *
 * 1. One-off taxes: the marginal cost of the equity plan's taxable amount minus the tax withheld on it. Negative when
 *    the employer withheld more than the real marginal cost (criterion E6: 660 − 1.000 = −340, refunded).
 * 2. Deductions: the deductions received, projected to December, minus the deductions due. Positive = the payroll
 *    gave too much (income underestimated).
 * 3. Partial year and brackets: gross tax on R without the one-off taxable minus the gross tax withheld so far without
 *    the one-off taxes and the remaining months at the last ordinary month's gross tax.
 * 4. Residual = pureSettlement − (1 + 2 + 3): «Arrotondamenti e altro»; over 50 € the page says the estimate does
 *    not explain it.
 */
import type { TaxYearParams } from '@/types/payslip';
import { toCents } from '../italianNumber';
import { grossTax } from './formulas';
import { sumCategory, type IncomeProjection, type TaxPayslip } from './projection';
import { lastOrdinaryPayslip, ordinaryDeductionsPerDay, projectionPayslips, type SettlementEstimate } from './settlement';

export const UNEXPLAINED_THRESHOLD = 50; // €

export interface SettlementBreakdown {
  oneOffTaxes: number;
  deductions: number;
  partialYear: number;
  residual: number;
  /** |residual| > 50 €. */
  unexplained: boolean;
}

export function breakdownSettlement(
  payslips: readonly TaxPayslip[],
  projection: IncomeProjection,
  estimate: SettlementEstimate,
  params: TaxYearParams,
): SettlementBreakdown {
  const slips = projectionPayslips(payslips, projection);
  const last = slips[slips.length - 1];
  const ordinarySlip = lastOrdinaryPayslip(slips, projection);
  const R = projection.R;
  const equityTaxable = sumCategory(slips, 'equityPlanTaxable');
  const equityTax = sumCategory(slips, 'equityPlanTax');

  // 1.
  const oneOff = grossTax(R, params) - grossTax(R - equityTaxable, params) - equityTax;

  // 2.
  const furtherPaid = sumCategory(slips, 'furtherDeduction');
  const perDay = ordinaryDeductionsPerDay(ordinarySlip, projection);
  const received = (last.deductions.A?.employment ?? 0) + furtherPaid + perDay * projection.remainingDays;
  const deductions = received - (estimate.due.employment + estimate.due.further);

  // 3.
  const grossSoFar = (last.fiscal.A?.grossTax ?? 0) - equityTax;
  const partialYear =
    grossTax(R - equityTaxable, params) - (grossSoFar + (ordinarySlip.fiscal.M?.grossTax ?? 0) * projection.remaining);

  // 4. in whole cents, so that the four add up exactly
  const c1 = toCents(oneOff);
  const c2 = toCents(deductions);
  const c3 = toCents(partialYear);
  const residual = toCents(estimate.pureSettlement) - c1 - c2 - c3;
  return {
    oneOffTaxes: c1 / 100,
    deductions: c2 / 100,
    partialYear: c3 / 100,
    residual: residual / 100,
    unexplained: Math.abs(residual) > UNEXPLAINED_THRESHOLD * 100,
  };
}
