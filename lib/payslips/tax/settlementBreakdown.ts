/**
 * The causes of December's saldo (RF-15; doc/buste-paga/README.md § 9.6 as rewritten by § 16.4 R3, D-BP31). Each item is
 * its CONTRIBUTION to `estimate.december` (positive = more withheld in December, negative = refunded), so the four add up
 * to it to the cent:
 *
 * 1. Equity plan (D-PA4): the tax withheld on the plan against the extra IRPEF by brackets it causes,
 *    `grossTax(R) − grossTax(R − T)`; negative when the employer withheld more than that (refunded). The deductions the plan
 *    takes away are LOST, not recovered: no row of the settlement gives them back (the page's plan block says them, with
 *    `planCost`, the full cost `netTaxDue(R) − netTaxDue(R − T)`).
 * 2. Deductions recovered: the deductions received, projected to December, minus the deductions due on the income WITH the
 *    plan (`estimate.due`). Positive = the payroll gave too much.
 * 3. December and the thirteenth: gross tax on R without the plan minus the gross tax withheld so far (without the plan's
 *    tax) and the remaining months at the last ordinary month's gross tax, PLUS December's ordinary IRPEF. One row: it
 *    mixes the incomplete year (in your favour) and the thirteenth's brackets (against), which apart told a false story.
 * 4. Residual = december − (1 + 2 + 3): «Arrotondamenti e altro»; over 50 € the page says the estimate does not explain it.
 *
 * Why 1 + 2 + 3 is the saldo (up to rounding): with N = net tax due, D = the deductions due, G = gross tax, T = plan taxable,
 * N(R) = G(R) − D(R); rows 1 + 2 = G(R) − G(R−T) − withheld + received − D(R), and the old split (cost − withheld + received −
 * D(R−T)) is the same sum because cost = (G(R) − G(R−T)) − (D(R) − D(R−T)). Only the split changed, not the total (§ 9.5).
 */
import type { TaxYearParams } from '@/types/payslip';
import { toCents } from '../italianNumber';
import { grossTax, netTaxDue, type DeductionOptions } from './formulas';
import { sumCategory, type IncomeProjection, type TaxPayslip } from './projection';
import { lastOrdinaryPayslip, ordinaryDeductionsPerDay, projectionPayslips, type SettlementEstimate } from './settlement';

export const UNEXPLAINED_THRESHOLD = 50; // €

export interface SettlementBreakdown {
  /** 1. The plan's cost minus its withheld tax. */
  equityPlan: number;
  /** 2. Deductions received (projected) minus those due on the income without the plan. */
  deductions: number;
  /** 3. The incomplete year, the thirteenth's brackets and December's ordinary IRPEF. */
  decemberAndThirteenth: number;
  /** D-BP82: the part of row 3 that is December's own IRPEF; the rest of it belongs to the conguaglio. Absent in an older snapshot. */
  decemberTax?: number;
  /** 4. Rounding and what the estimate does not explain. */
  residual: number;
  /** |residual| > 50 €. */
  unexplained: boolean;
  /** The plan's cost with the lost deductions (the block's «costo fiscale reale»); 0 without a plan. */
  planCost: number;
  /** The extra IRPEF by brackets the plan causes: `grossTax(R) − grossTax(R − T)` (D-PA4). */
  planBracketTax: number;
  /** The tax withheld on the plan. */
  planTax: number;
}

export function breakdownSettlement(
  payslips: readonly TaxPayslip[],
  projection: IncomeProjection,
  estimate: SettlementEstimate,
  params: TaxYearParams,
  opts: DeductionOptions = {},
): SettlementBreakdown {
  const slips = projectionPayslips(payslips, projection);
  const last = slips[slips.length - 1];
  const ordinarySlip = lastOrdinaryPayslip(slips, projection);
  const R = projection.R;
  const equityTaxable = sumCategory(slips, 'equityPlanTaxable');
  const equityTax = sumCategory(slips, 'equityPlanTax');
  const withoutPlan = netTaxDue(R - equityTaxable, projection.daysWorked, params, opts);

  // 1. (estimate.due is netTaxDue(R) with the same days and options)
  const planCost = estimate.due.net - withoutPlan.net;
  // D-PA4: only the extra IRPEF by brackets against what was withheld; the deductions the plan takes away are lost, not recovered.
  const planBracketTax = grossTax(R, params) - grossTax(R - equityTaxable, params);
  const equityPlan = planBracketTax - equityTax;

  // 2.
  const furtherPaid = sumCategory(slips, 'furtherDeduction');
  const perDay = ordinaryDeductionsPerDay(ordinarySlip, projection);
  const received = (last.deductions.A?.employment ?? 0) + furtherPaid + perDay * projection.remainingDays;
  // D-PA4: against the deductions due on the income WITH the plan.
  const deductions = received - (estimate.due.employment + estimate.due.further);

  // 3.
  const grossSoFar = (last.fiscal.A?.grossTax ?? 0) - equityTax;
  const partialYear =
    grossTax(R - equityTaxable, params) - (grossSoFar + (ordinarySlip.fiscal.M?.grossTax ?? 0) * projection.remaining);
  const decemberAndThirteenth = partialYear + estimate.ordinaryMonthTax;

  // 4. in whole cents, so that the four add up exactly
  const c1 = toCents(equityPlan);
  const c2 = toCents(deductions);
  const c3 = toCents(decemberAndThirteenth);
  const residual = toCents(estimate.december) - c1 - c2 - c3;
  return {
    equityPlan: c1 / 100,
    deductions: c2 / 100,
    decemberAndThirteenth: c3 / 100,
    decemberTax: estimate.decemberTax,
    residual: residual / 100,
    unexplained: Math.abs(residual) > UNEXPLAINED_THRESHOLD * 100,
    planCost: toCents(planCost) / 100,
    planBracketTax: toCents(planBracketTax) / 100,
    planTax: toCents(equityTax) / 100,
  };
}
