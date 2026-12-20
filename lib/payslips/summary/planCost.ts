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
import { lineAmount, toCents } from '../italianNumber';
import { netTaxDue } from '../tax/formulas';
import { surtaxTotalRaw } from '../tax/surtaxes';
import { buildFiscalYear, type FiscalYearModel } from './fiscalYear';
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
  /** § 21.5 R12: with December in hand, the plan as printed; the block shows it in place of the estimate. */
  actual?: PlanActual;
}

/**
 * § 21.5 R12 (D-BP68): the plan once December is in, from the printed year (R = row A + row C). Every figure but the last is
 * printed or follows from printed figures by the law's formulas; `charge` alone is an estimate (the surtaxes are paid the next year).
 *   - `refundGross` the Sell to Cover refunds typed on the year's payslips;
 *   - `recalc`      December's recalculation (`equityPlanRecalc`, 9R62), withheld like a deduction;
 *   - `refundNet`   refundGross − recalc;
 *   - `irpefMore`   grossTax(R) − grossTax(R₀), R₀ = R − T + recalc (the income without the plan: its taxable net of what December
 *                   took back);
 *   - `lostDeductions` the deductions at R₀ − those at R (art. 13 with the +65 € whole, R6, and the further deduction, on the days
 *                   of row A);
 *   - `saldo`       refundNet − irpefMore − lostDeductions: what the plan left in cash after its tax;
 *   - `surtaxes`    the regional and municipal surtax at R minus at R₀, no advance; null without a residence;
 *   - `charge`      saldo − surtaxes; null without a residence.
 */
export interface PlanActual {
  refundGross: number;
  recalc: number;
  refundNet: number;
  irpefMore: number;
  lostDeductions: number;
  saldo: number;
  surtaxes: number | null;
  charge: number | null;
}

export function buildPlanActual(model: FiscalYearModel, payslips: readonly Payslip[], year: number): PlanActual | null {
  if (model.status !== 'ok' || !model.actual) return null;
  const inYear = payslips.filter((p) => p.period.startsWith(`${year}-`));
  const plan = sumEquityPlans(inYear);
  if (plan.taxable === 0) return null;
  const recalcC = inYear.reduce((s, p) => s + p.lines.filter((l) => l.category === 'equityPlanRecalc' && l.amount !== undefined).reduce((t, l) => t + toCents(lineAmount(l)), 0), 0);
  const { R, days } = model.actual;
  const R0 = R - plan.taxable / 100 + recalcC / 100;
  const at = netTaxDue(R, days, model.params);
  const at0 = netTaxDue(R0, days, model.params);
  const irpefMore = toCents(at.grossTax) - toCents(at0.grossTax);
  const lost = toCents(at0.employment + at0.further) - toCents(at.employment + at.further);
  const refundNet = plan.refund - recalcC;
  const saldo = refundNet - irpefMore - lost;
  const due = at.net > 0;
  const surtaxes = model.residence ? toCents(surtaxTotalRaw(R, due, model.residence) - surtaxTotalRaw(R0, due, model.residence)) : null;
  return {
    refundGross: plan.refund / 100,
    recalc: recalcC / 100,
    refundNet: refundNet / 100,
    irpefMore: irpefMore / 100,
    lostDeductions: lost / 100,
    saldo: saldo / 100,
    surtaxes: surtaxes === null ? null : surtaxes / 100,
    charge: surtaxes === null ? null : (saldo - surtaxes) / 100,
  };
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
  const actual = buildPlanActual(model, payslips, year);
  return {
    ...(actual ? { actual } : {}),
    cost: cost / 100,
    bracketTax: bracket / 100,
    lostDeductions: (cost - bracket) / 100,
    withheld: b.planTax,
    returnedInDecember: (toCents(b.planTax) - bracket) / 100,
    surtaxes,
  };
}
