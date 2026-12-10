/**
 * What the equity plan really costs in tax (doc/buste-paga/README.md § 18 P1, D-PA2, D-PA4, D-PA10), for the plan's block
 * in the payslip's detail. All of it comes from the year's tax model, so it is an ESTIMATE that moves with the payslips
 * loaded after:
 *   - `cost`            = netTaxDue(R) − netTaxDue(R − T), the extra net IRPEF the plan causes (D-BP31);
 *   - `bracketTax`      = grossTax(R) − grossTax(R − T), the part by brackets (A);
 *   - `lostDeductions`  = cost − bracketTax (B): deductions the plan takes away, lost for good;
 *   - `returnedInDecember` = taxes withheld on the plan − `bracketTax`, the first row of the settlement (D-PA4);
 *   - `surtaxes`        = the regional + municipal surtax at R minus at R − T, no advance (D-PA10); null without a residence.
 * `R` is the projected income of the year, `T` the plan's taxable value of the year. Pure; never stored.
 */
import type { Payslip, PayslipSettings } from '@/types/payslip';
import { toCents } from '../italianNumber';
import { surtaxTotalRaw } from '../tax/surtaxes';
import { buildFiscalYear } from './fiscalYear';
import { sumEquityPlans } from './equityPlan';

export interface PlanCostEstimate {
  cost: number;
  bracketTax: number;
  lostDeductions: number;
  /** Taxes withheld on the plan in the year (all payslips). */
  withheld: number;
  returnedInDecember: number;
  /** Euros of regional + municipal surtax the plan adds (paid the next year), or null without a residence. */
  surtaxes: number | null;
}

export function buildPlanCost(payslips: readonly Payslip[], year: number, settings?: PayslipSettings): PlanCostEstimate | null {
  const model = buildFiscalYear(payslips, year, settings);
  if (model.status !== 'ok' || !model.breakdown || !model.estimate) return null;
  const b = model.breakdown;
  const plan = sumEquityPlans(payslips.filter((p) => p.period.startsWith(`${year}-`)));
  const T = plan.taxable / 100;
  const R = model.projection.R;
  const due = model.estimate.due.net > 0;
  const surtaxes = model.residence
    ? Math.round((surtaxTotalRaw(R, due, model.residence) - surtaxTotalRaw(R - T, due, model.residence)) * 100) / 100
    : null;
  const cost = toCents(b.planCost);
  const bracket = toCents(b.planBracketTax);
  return {
    cost: cost / 100,
    bracketTax: bracket / 100,
    lostDeductions: (cost - bracket) / 100,
    withheld: b.planTax,
    returnedInDecember: (toCents(b.planTax) - bracket) / 100,
    surtaxes,
  };
}
