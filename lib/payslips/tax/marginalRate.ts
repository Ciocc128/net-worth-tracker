/**
 * The effective marginal rate (RF-18, RF-19; doc/buste-paga/README.md § 9.8 and § 16.4 R5, D-BP34): of 100 € gross more,
 * how many are kept.
 *
 * SLOPE AND JUMPS. The tax on the income is a slope with a few known JUMPS: the further deduction entering above
 * 20.000 € (+1.000 €), the +65 € of art. 13 c. 1.1 above 25.000 € and its loss above 35.000 €, the municipal exemption
 * threshold. A fixed Δ that crosses one of them turns a jump into a false peak 1.000 € wide (the «picco a 20.000» of the
 * BP7 chart). So the marginal is measured on Δ = 1.000 € gross (divided by 10: 100 € feel the four-decimal truncation of
 * art. 13 too much), and the jumps whose threshold falls inside the window are taken out of the difference: what is left is
 * the slope, as if the window had not crossed any threshold. The jumps are listed apart, with their amount in euros.
 *
 * CONTRIBUTIONS. INPS and, when the payslip prints it as a percent of the pay (`healthFund.percent`), the worker's share
 * of the health fund: both are deductible, so ΔR = Δ × (1 − inps − health).
 *
 * SURTAXES. Only with the residence: without it they are `null` («non calcolate»), never 0.
 */
import type { TaxYearParams } from '@/types/payslip';
import {
  employmentDeductionRaw,
  furtherDeductionRaw,
  grossTaxRaw,
  netTaxDueRaw,
  round2,
  type DeductionOptions,
} from './formulas';
import { daysInYear } from './params';
import { hasMunicipalSurtax, surtaxTotalRaw, type ResolvedResidence } from './surtaxes';

const DELTA = 1000;
/** How far past a threshold the right-hand value is read (the jumps happen at «reddito oltre»). */
const EPSILON = 0.01;

export interface MarginalContext {
  inpsRate: number;
  /** The worker's share of the health fund as a fraction of the pay (1,10% → 0.011); 0 or absent when not a percent. */
  healthRate?: number;
  residence?: ResolvedResidence;
  deduction?: DeductionOptions;
}

/** Per 100 € gross more. */
export interface KeptPer100 {
  R: number;
  /** INPS + the worker's health-fund share. */
  contributions: number;
  inps: number;
  health: number;
  irpefGross: number;
  employmentLost: number;
  furtherLost: number;
  /** Null without a residence: «non calcolate». */
  surtaxes: number | null;
  kept: number;
}

export type JumpCause =
  | 'furtherIn'
  | 'bonusIn'
  | 'bonusOut'
  | 'municipalThreshold'
  /** A regional `flatBelow` rule ends (Lazio at 28.000 €: the brackets apply to the whole income). */
  | 'regionalFlatEnd'
  /** A regional `deduction` starts or ends (Lazio: 60 € between 28.001 and 30.000 €). */
  | 'regionalDeductionIn'
  | 'regionalDeductionOut';

/** A jump of the curve: crossing `R`, what is kept changes by `kept` euros once (+ = more in the pocket). */
export interface MarginalJump {
  R: number;
  cause: JumpCause;
  kept: number;
}

interface Parts {
  employment: number;
  further: number;
  surtax: number;
  netTax: number;
}

function partsAt(R: number, params: TaxYearParams, ctx: MarginalContext): Parts {
  const d = daysInYear(params.year);
  const netTax = netTaxDueRaw(R, d, params, ctx.deduction);
  return {
    employment: employmentDeductionRaw(R, d, params, ctx.deduction),
    further: furtherDeductionRaw(R, d, params),
    surtax: surtaxTotalRaw(R, netTax > 0, ctx.residence),
    netTax,
  };
}

const minus = (a: Parts, b: Parts): Parts => ({
  employment: a.employment - b.employment,
  further: a.further - b.further,
  surtax: a.surtax - b.surtax,
  netTax: a.netTax - b.netTax,
});

/**
 * The known thresholds of the year and the residence, each with its cause. One per income: two causes at the same income
 * (Lazio: the flat rate ends where the deduction starts) are ONE jump, named after the first.
 */
function thresholdsOf(params: TaxYearParams, ctx: MarginalContext): { R: number; cause: JumpCause }[] {
  const out: { R: number; cause: JumpCause }[] = [
    { R: params.further.from, cause: 'furtherIn' },
    { R: params.employment.bonus.from, cause: 'bonusIn' },
    { R: params.employment.bonus.to, cause: 'bonusOut' },
  ];
  const rates = ctx.residence?.rates;
  if (rates) {
    const t = rates.municipalExemptionThreshold;
    if (t !== undefined && t > 0 && hasMunicipalSurtax(rates)) out.push({ R: t, cause: 'municipalThreshold' });
    for (const r of rates.regionalRules ?? []) {
      if (r.kind === 'flatBelow') out.push({ R: r.upTo, cause: 'regionalFlatEnd' });
      else {
        out.push({ R: r.from, cause: 'regionalDeductionIn' });
        out.push({ R: r.to, cause: 'regionalDeductionOut' });
      }
    }
  }
  const seen = new Set<number>();
  return out
    .filter((th) => (seen.has(th.R) ? false : (seen.add(th.R), true)))
    .sort((a, b) => a.R - b.R);
}

/** The jump of each component at `t`: right-hand value (just past `t`) minus the value at `t`. */
function jumpParts(t: number, params: TaxYearParams, ctx: MarginalContext): Parts {
  return minus(partsAt(t + EPSILON, params, ctx), partsAt(t, params, ctx));
}

export function keptPer100(R: number, params: TaxYearParams, ctx: MarginalContext): KeptPer100 {
  const health = ctx.healthRate ?? 0;
  const dInps = DELTA * ctx.inpsRate;
  const dHealth = DELTA * health;
  const dR = DELTA - dInps - dHealth;
  const R1 = R + dR;
  let diff = minus(partsAt(R1, params, ctx), partsAt(R, params, ctx));
  // A jump happens just past its threshold: it is inside the window when R ≤ t < R1.
  for (const th of thresholdsOf(params, ctx)) {
    if (th.R >= R && th.R < R1) diff = minus(diff, jumpParts(th.R, params, ctx));
  }
  const scale = DELTA / 100;
  const surtaxes = ctx.residence ? diff.surtax / scale : null;
  return {
    R,
    contributions: (dInps + dHealth) / scale,
    inps: dInps / scale,
    health: dHealth / scale,
    irpefGross: (grossTaxRaw(R1, params) - grossTaxRaw(R, params)) / scale,
    employmentLost: -diff.employment / scale,
    furtherLost: -diff.further / scale,
    surtaxes,
    kept: (DELTA - dInps - dHealth - diff.netTax - diff.surtax) / scale,
  };
}

/** The jumps between `from` and `to` (both included), in euros kept, rounded to the cent; zero jumps are left out. */
export function marginalJumps(params: TaxYearParams, ctx: MarginalContext, from = 20000, to = 50000): MarginalJump[] {
  return thresholdsOf(params, ctx)
    .filter((th) => th.R >= from && th.R <= to)
    .map((th) => {
      const j = jumpParts(th.R, params, ctx);
      return { R: th.R, cause: th.cause, kept: round2(-(j.netTax + j.surtax)) };
    })
    .filter((j) => Math.abs(j.kept) >= 0.01);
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
