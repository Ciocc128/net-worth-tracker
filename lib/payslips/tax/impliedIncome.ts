/**
 * The yearly income the payroll system is using for the deductions (RF-12), found by inverting the formulas
 * (doc/buste-paga/README.md § 9.3). The truncation of art. 13 c. 6 is ignored (error ≤ 2,20 €).
 */
import type { PayslipData, TaxYearParams } from '@/types/payslip';
import { daysInYear } from './params';

const FURTHER_FULL_TOLERANCE = 0.5; // €: an annualised further deduction this close to the full amount is «full»
const CONSISTENCY_TOLERANCE = 50; // €

/**
 * Every `R` whose art. 13 deduction is `annual`: the two sloped bands, each with and without the +65 €, keeping only the
 * solutions that fall inside their band (and inside the +65 € range when they use it). The flat band up to 15.000 €
 * cannot be inverted (any income gives the same figure).
 */
export function invertEmployment(annual: number, p: TaxYearParams): number[] {
  const e = p.employment;
  const out: number[] = [];
  for (const b of [0, e.bonus.amount]) {
    const inBonus = (R: number) => (b === 0 ? !(R > e.bonus.from && R <= e.bonus.to) : R > e.bonus.from && R <= e.bonus.to);
    const high = e.high.top - (e.high.span * (annual - b)) / e.high.base;
    if (high > e.mid.top && high <= e.high.top && inBonus(high)) out.push(high);
    const mid = e.mid.top - (e.mid.span * (annual - b - e.mid.base)) / e.mid.extra;
    if (mid > 15000 && mid <= e.mid.top && inBonus(mid)) out.push(mid);
  }
  return out.sort((a, b) => a - b);
}

/** `R` from the annualised further deduction: a range when it is full, a point on the slope, null when it is zero. */
export function invertFurther(annual: number, p: TaxYearParams): number | [number, number] | null {
  const f = p.further;
  if (annual >= f.full - FURTHER_FULL_TOLERANCE) return [f.from, f.fullUpTo];
  if (annual > 0) return f.zeroAt - ((f.zeroAt - f.fullUpTo) * annual) / f.full;
  return null; // ≥ zeroAt or ≤ from: nothing to say
}

export interface ImpliedIncome {
  annualEmployment: number;
  annualFurther: number;
  fromEmployment: number[];
  fromFurther: number | [number, number] | null;
  /** The art. 13 solution compatible with the further deduction; null when there is none or no days. */
  value: number | null;
  consistent: boolean;
}

function compatible(R: number, further: number | [number, number] | null, p: TaxYearParams): number | null {
  if (further === null) return R <= p.further.from || R >= p.further.zeroAt ? 0 : null;
  if (Array.isArray(further)) return R > further[0] - CONSISTENCY_TOLERANCE && R <= further[1] + CONSISTENCY_TOLERANCE ? 0 : null;
  const gap = Math.abs(R - further);
  return gap <= CONSISTENCY_TOLERANCE ? gap : null;
}

export function impliedIncome(payslip: PayslipData, p: TaxYearParams): ImpliedIncome | null {
  const dm = payslip.deductions.M;
  if (!dm || dm.days <= 0) return null;
  const yd = daysInYear(Number(payslip.period.slice(0, 4)));
  const furtherPaid = payslip.lines
    .filter((l) => l.category === 'furtherDeduction' && l.amount !== undefined)
    .reduce((s, l) => s + (l.amount ?? 0), 0);
  const annualEmployment = (dm.employment * yd) / dm.days;
  const annualFurther = (furtherPaid * yd) / dm.days;
  const fromEmployment = invertEmployment(annualEmployment, p);
  const fromFurther = invertFurther(annualFurther, p);
  let value: number | null = null;
  let best = Infinity;
  for (const R of fromEmployment) {
    const gap = compatible(R, fromFurther, p);
    if (gap !== null && gap < best) {
      best = gap;
      value = R;
    }
  }
  return { annualEmployment, annualFurther, fromEmployment, fromFurther, value, consistent: value !== null };
}
