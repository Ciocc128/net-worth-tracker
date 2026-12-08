/**
 * The effective marginal rate (RF-18, RF-19; doc/buste-paga/README.md § 9.8): of 100 € gross more, how many are kept.
 * Measured on Δ = 1.000 € and divided by 10 (100 € feel the four-decimal truncation too much), on the full-year curve,
 * with the unrounded formulas.
 */
import type { ResidenceYear, TaxYearParams } from '@/types/payslip';
import {
  employmentDeductionAnnualRaw,
  furtherDeductionAnnualRaw,
  grossTaxRaw,
  netTaxDueRaw,
  type DeductionOptions,
} from './formulas';
import { daysInYear } from './params';
import { surtaxTotalRaw } from './surtaxes';

const DELTA = 1000;

export interface MarginalContext {
  inpsRate: number;
  residence?: ResidenceYear;
  deduction?: DeductionOptions;
}

/** Per 100 € gross more. */
export interface KeptPer100 {
  R: number;
  contributions: number;
  irpefGross: number;
  employmentLost: number;
  furtherLost: number;
  surtaxes: number;
  kept: number;
}

export function keptPer100(R: number, params: TaxYearParams, ctx: MarginalContext): KeptPer100 {
  const d = daysInYear(params.year);
  const dInps = DELTA * ctx.inpsRate;
  const dR = DELTA - dInps;
  const R1 = R + dR;
  const dIrpef = netTaxDueRaw(R1, d, params, ctx.deduction) - netTaxDueRaw(R, d, params, ctx.deduction);
  const add = (x: number) => surtaxTotalRaw(x, netTaxDueRaw(x, d, params, ctx.deduction) > 0, ctx.residence);
  const dAdd = add(R1) - add(R);
  const scale = DELTA / 100;
  return {
    R,
    contributions: dInps / scale,
    irpefGross: (grossTaxRaw(R1, params) - grossTaxRaw(R, params)) / scale,
    employmentLost: (employmentDeductionAnnualRaw(R, params) - employmentDeductionAnnualRaw(R1, params)) / scale,
    furtherLost: (furtherDeductionAnnualRaw(R, params) - furtherDeductionAnnualRaw(R1, params)) / scale,
    surtaxes: dAdd / scale,
    kept: (DELTA - dInps - dIrpef - dAdd) / scale,
  };
}

export function marginalCurve(
  params: TaxYearParams,
  ctx: MarginalContext,
  from = 20000,
  to = 50000,
  step = 250,
): KeptPer100[] {
  const out: KeptPer100[] = [];
  for (let R = from; R <= to + 1e-9; R += step) out.push(keptPer100(R, params, ctx));
  return out;
}
