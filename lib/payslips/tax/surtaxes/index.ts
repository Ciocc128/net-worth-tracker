/**
 * Next year's regional and municipal surtaxes and their installments (RF-17; doc/buste-paga/README.md § 9.7, § 16.4 R7).
 * The rates come from the residence at 1 January of the year (D-BP36: a dataset municipality or rates typed by hand,
 * `resolveResidence`); without it there is no estimate.
 *
 * Rules (D.Lgs. 360/1998 art. 1 c. 4, read on Normattiva on 09/12/2026, and the dataset's typed rules):
 *   - the surtaxes of year N are due on the income of N, only if net IRPEF is due for N, to the region and municipality of
 *     the domicile at 1 January N; withheld in N+1 (balance in up to 11 installments from January);
 *   - regional: progressive brackets, unless a special rule says otherwise (Lazio: `flatBelow`, `deduction`);
 *   - municipal: a single rate or progressive brackets; the exemption threshold is a THRESHOLD, not an allowance (D.L.
 *     138/2011 art. 1 c. 11): above it the surtax is due on the whole income;
 *   - the municipal ADVANCE of N+1 is 30% of the municipal surtax computed on the income of N «con l'aliquota e la soglia
 *     vigenti nell'anno precedente», i.e. of N: for the municipality of the domicile at 1 January N+1 when that residence is
 *     known (its dataset row of year N), else the one of N (PA8 closed this way).
 */
import type { SurtaxRates, TaxYearParams } from '@/types/payslip';
import { toCents } from '../../italianNumber';
import { progressiveTax, round2 } from '../formulas';
import type { ResolvedResidence } from './dataset';

export {
  resolveResidence,
  surtaxDatasetFor,
  surtaxPresets,
  manualRatesOf,
  presetCodeOf,
  type ResolvedResidence,
  type ResolvedPreset,
  type RegionSurtaxEntry,
  type MunicipalitySurtaxEntry,
} from './dataset';

export interface Installment {
  /** 'YYYY-MM' of next year. */
  period: string;
  amount: number;
}

/**
 * `total` in `n` installments to the cent: each is `total / n` rounded, the last takes the rest
 * (criterion E7: 690,00 in 11 → 10 × 62,73 + 62,70).
 */
export function splitInstallments(total: number, n: number): number[] {
  if (n <= 0) return [];
  const cents = toCents(total);
  const each = Math.round(cents / n);
  const out = Array.from({ length: n - 1 }, () => each / 100);
  out.push((cents - each * (n - 1)) / 100);
  return out;
}

/** Regional surtax on `R`, unrounded: the brackets, or a special rule's flat rate, minus a special rule's deduction. */
export function regionalSurtaxRaw(R: number, rates: SurtaxRates): number {
  const income = Math.max(0, R);
  const flat = rates.regionalRules?.find((r) => r.kind === 'flatBelow' && income <= r.upTo);
  let tax = flat && flat.kind === 'flatBelow' ? (income * flat.rate) / 100 : progressiveTax(income, rates.regionalBrackets);
  for (const r of rates.regionalRules ?? []) {
    if (r.kind === 'deduction' && income > r.from && income <= r.to) tax -= r.amount;
  }
  return Math.max(0, tax);
}

/** Municipal surtax on `R`, unrounded: nothing at or below the threshold, above it on the whole income. */
export function municipalSurtaxRaw(R: number, rates: SurtaxRates): number {
  const income = Math.max(0, R);
  if (income <= (rates.municipalExemptionThreshold ?? 0)) return 0;
  return rates.municipalBrackets ? progressiveTax(income, rates.municipalBrackets) : (income * (rates.municipalRate ?? 0)) / 100;
}

/** Whether the municipality levies a surtax at all (a rate or brackets above 0). */
export const hasMunicipalSurtax = (rates: SurtaxRates) =>
  (rates.municipalRate ?? 0) > 0 || (rates.municipalBrackets ?? []).some((b) => b.rate > 0);

/** Regional + municipal surtax on `R` when net IRPEF is due; unrounded. 0 without a residence. */
export function surtaxTotalRaw(R: number, netTaxIsDue: boolean, res: ResolvedResidence | undefined): number {
  if (!res || !netTaxIsDue) return 0;
  return regionalSurtaxRaw(R, res.rates) + municipalSurtaxRaw(R, res.rates);
}

export type SurtaxResult =
  | { status: 'noResidence' }
  | {
      status: 'ok';
      regional: number;
      municipal: number;
      municipalAdvancePaid: number;
      municipalBalance: number;
      nextAdvance: number;
      /** The residence says it is the first year of work (D-BP37): nothing was withheld in the year, and the text says so. */
      firstYear: boolean;
      /** The municipality the advance of next year goes to, when it differs from this year's. */
      advanceMunicipality?: string;
      balanceInstallments: Installment[];
      advanceInstallments: Installment[];
    };

const months = (year: number, from: number, n: number, amounts: number[]): Installment[] =>
  amounts.map((amount, i) => ({ period: `${year}-${String(from + i).padStart(2, '0')}`, amount })).slice(0, n);

/**
 * @param R projected income of `params.year`
 * @param netTaxDue the net IRPEF due on it (§ 9.5): no IRPEF due, no surtax
 * @param residence the residence at 1 January of `params.year`, resolved
 * @param municipalAdvancePaid Σ `surtaxes.M.municipalAdvance` of the year's payslips
 * @param advanceResidence the residence at 1 January of the next year, resolved on the dataset of `params.year`; absent =
 *   the same municipality
 */
export function estimateSurtaxes(
  R: number,
  netTaxDue: number,
  residence: ResolvedResidence | undefined,
  municipalAdvancePaid: number,
  params: TaxYearParams,
  advanceResidence?: ResolvedResidence,
): SurtaxResult {
  if (!residence) return { status: 'noResidence' };
  const isDue = netTaxDue > 0;
  const regional = isDue ? round2(regionalSurtaxRaw(R, residence.rates)) : 0;
  const municipal = isDue ? round2(municipalSurtaxRaw(R, residence.rates)) : 0;
  const municipalBalance = round2(municipal - municipalAdvancePaid);
  const forAdvance = advanceResidence ?? residence;
  const advanceBase = isDue ? round2(municipalSurtaxRaw(R, forAdvance.rates)) : 0;
  const nextAdvance = round2(advanceBase * params.municipalAdvanceRate);
  const next = params.year + 1;
  const { balanceMax, advanceMax, advanceFromMonth } = params.installments;
  const balanceTotal = round2(regional + Math.max(0, municipalBalance));
  const advanceCount = Math.min(advanceMax, 12 - advanceFromMonth);
  return {
    status: 'ok',
    regional,
    municipal,
    municipalAdvancePaid: round2(municipalAdvancePaid),
    municipalBalance,
    nextAdvance,
    firstYear: residence.firstYearOfWork,
    ...(advanceResidence && advanceResidence.municipality !== residence.municipality ? { advanceMunicipality: advanceResidence.municipality } : {}),
    balanceInstallments: balanceTotal > 0 ? months(next, 1, balanceMax, splitInstallments(balanceTotal, balanceMax)) : [],
    advanceInstallments:
      nextAdvance > 0 ? months(next, advanceFromMonth, advanceCount, splitInstallments(nextAdvance, advanceCount)) : [],
  };
}
