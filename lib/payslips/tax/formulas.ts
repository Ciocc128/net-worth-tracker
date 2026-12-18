/**
 * The formulas of `formulaSet: 'tuir-2025'` (doc/buste-paga/README.md § 9.2): IRPEF by brackets, the employment
 * deduction of TUIR art. 13, the further deduction of L. 207/2024 art. 1 c. 6. Pure; the numbers come from the year's
 * params. A new law is a new formula set, never an edit of this one.
 *
 * Rounding: the `…Raw` functions never round (the marginal curve of § 9.8 reads them); `netTaxDue` rounds each shown
 * quantity (gross tax, each prorated deduction) to the cent and subtracts the rounded figures, as a payslip does
 * (criterion E1: 7.100,00 − 1.510,04 − 838,36 = 4.751,60).
 */
import type { TaxBracket, TaxYearParams } from '@/types/payslip';
import { daysInYear } from './params';

/** Half away from zero, with a nudge so that 1.891,875 (stored as …74999) still rounds up. */
export const round2 = (n: number) => (Math.sign(n) * Math.round(Math.abs(n) * 100 + 1e-6)) / 100;

/** TUIR art. 13 c. 6: the ratios «si assumono nelle prime quattro cifre decimali» — truncated, not rounded. */
export const trunc4 = (x: number) => Math.trunc(x * 10000 + 1e-7) / 10000;

function assertFormulaSet(p: TaxYearParams) {
  if (p.formulaSet !== 'tuir-2025') throw new Error(`Unknown tax formula set: ${p.formulaSet}`);
}

/** Tax on `R` by progressive brackets (rates in percent). Also used for the regional surtax (§ 9.7). */
export function progressiveTax(R: number, brackets: TaxBracket[]): number {
  let tax = 0;
  let floor = 0;
  for (const b of brackets) {
    if (R <= floor) break;
    const top = b.upTo ?? Infinity;
    tax += (Math.min(R, top) - floor) * (b.rate / 100);
    floor = top;
  }
  return tax;
}

export function grossTaxRaw(R: number, p: TaxYearParams): number {
  assertFormulaSet(p);
  return progressiveTax(Math.max(0, R), p.irpefBrackets);
}

/** Art. 13 c. 1 alone, for a whole year, before the floor of the first band: the part prorated to the days worked. */
export function employmentDeductionBaseRaw(R: number, p: TaxYearParams): number {
  assertFormulaSet(p);
  const e = p.employment;
  if (R <= 15000) return e.base15k;
  if (R <= e.mid.top) return e.mid.base + e.mid.extra * trunc4((e.mid.top - R) / e.mid.span);
  if (R <= e.high.top) return e.high.base * trunc4((e.high.top - R) / e.high.span);
  return 0;
}

/** The +65 € of art. 13 c. 1.1 (between 25.000 and 35.000 €): WHOLE, never prorated (§ 21.5 R6, the December payslip). */
export function employmentBonus(R: number, p: TaxYearParams): number {
  const e = p.employment;
  return R > e.bonus.from && R <= e.bonus.to ? e.bonus.amount : 0;
}

/** Art. 13 c. 1 and the +65 € of c. 1.1, for a whole year, before the floor of the first band. */
export function employmentDeductionAnnualRaw(R: number, p: TaxYearParams): number {
  return employmentDeductionBaseRaw(R, p) + employmentBonus(R, p);
}

/** L. 207/2024 art. 1 c. 6, for a whole year. The ratio is NOT truncated (art. 13 c. 6 is about that article). */
export function furtherDeductionAnnualRaw(R: number, p: TaxYearParams): number {
  assertFormulaSet(p);
  const f = p.further;
  if (R <= f.from) return 0;
  if (R <= f.fullUpTo) return f.full;
  if (R < f.zeroAt) return (f.full * (f.zeroAt - R)) / (f.zeroAt - f.fullUpTo);
  return 0;
}

export function prorate(x: number, days: number, yearDays: number): number {
  return (x * Math.min(Math.max(days, 0), yearDays)) / yearDays;
}

export interface DeductionOptions {
  /** Fixed-term contract: the floor of the first band is 1.380 € instead of 690 €. */
  fixedTerm?: boolean;
}

/**
 * Art. 13 c. 1 prorated to the days worked, then the +65 € of c. 1.1 whole (§ 21.5 R6, D-BP65: the December payslip does not
 * prorate it); the floor applies only in the band up to 15.000 €, where the +65 € never is. Unrounded.
 */
export function employmentDeductionRaw(R: number, days: number, p: TaxYearParams, opts: DeductionOptions = {}): number {
  const yd = daysInYear(p.year);
  const d = prorate(employmentDeductionBaseRaw(R, p), days, yd);
  if (R <= 15000 && days > 0) return Math.max(d, opts.fixedTerm ? p.employment.floorFixedTerm : p.employment.floor);
  return d + (days > 0 ? employmentBonus(R, p) : 0);
}

/** The further deduction, prorated to the days worked when the year says so (D-BP5). Unrounded. */
export function furtherDeductionRaw(R: number, days: number, p: TaxYearParams): number {
  const annual = furtherDeductionAnnualRaw(R, p);
  return p.further.prorated ? prorate(annual, days, daysInYear(p.year)) : annual;
}

export interface NetTaxDue {
  grossTax: number;
  employment: number;
  further: number;
  net: number;
}

/** Net IRPEF due on `R` for `days` worked, each quantity rounded to the cent. */
export function netTaxDue(R: number, days: number, p: TaxYearParams, opts: DeductionOptions = {}): NetTaxDue {
  const grossTax = round2(grossTaxRaw(R, p));
  const employment = round2(employmentDeductionRaw(R, days, p, opts));
  const further = round2(furtherDeductionRaw(R, days, p));
  return { grossTax, employment, further, net: Math.max(0, round2(grossTax - employment - further)) };
}

/** The same, unrounded: for differences (§ 9.8). */
export function netTaxDueRaw(R: number, days: number, p: TaxYearParams, opts: DeductionOptions = {}): number {
  return Math.max(0, grossTaxRaw(R, p) - employmentDeductionRaw(R, days, p, opts) - furtherDeductionRaw(R, days, p));
}

/** Rounded gross IRPEF, the figure a payslip shows. */
export function grossTax(R: number, p: TaxYearParams): number {
  return round2(grossTaxRaw(R, p));
}
