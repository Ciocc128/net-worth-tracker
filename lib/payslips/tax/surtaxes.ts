/**
 * Next year's regional and municipal surtaxes and their installments (RF-17; doc/buste-paga/README.md § 9.7).
 * The rates are the user's (D-BP16): without the residence at 1 January there is no estimate.
 */
import type { ResidenceYear, TaxYearParams } from '@/types/payslip';
import { toCents } from '../italianNumber';
import { progressiveTax, round2 } from './formulas';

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

/** Regional + municipal surtax on `R` when net IRPEF is due; unrounded. 0 without a residence. */
export function surtaxTotalRaw(R: number, netTaxIsDue: boolean, res: ResidenceYear | undefined): number {
  if (!res || !netTaxIsDue) return 0;
  const regional = progressiveTax(Math.max(0, R), res.regionalBrackets);
  const municipal = R > (res.municipalExemptionThreshold ?? 0) ? (R * res.municipalRate) / 100 : 0;
  return regional + municipal;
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
      /** No municipal advance withheld in the year: the first year of work (the text says so). */
      firstYear: boolean;
      balanceInstallments: Installment[];
      advanceInstallments: Installment[];
    };

const months = (year: number, from: number, n: number, amounts: number[]): Installment[] =>
  amounts.map((amount, i) => ({ period: `${year}-${String(from + i).padStart(2, '0')}`, amount })).slice(0, n);

/**
 * @param R projected income of `params.year`
 * @param netTaxDue the net IRPEF due on it (§ 9.5): no IRPEF due, no surtax
 * @param municipalAdvancePaid Σ `surtaxes.M.municipalAdvance` of the year's payslips
 */
export function estimateSurtaxes(
  R: number,
  netTaxDue: number,
  residence: ResidenceYear | undefined,
  municipalAdvancePaid: number,
  params: TaxYearParams,
): SurtaxResult {
  if (!residence) return { status: 'noResidence' };
  const isDue = netTaxDue > 0;
  const regional = isDue ? round2(progressiveTax(Math.max(0, R), residence.regionalBrackets)) : 0;
  const municipal =
    isDue && R > (residence.municipalExemptionThreshold ?? 0) ? round2((R * residence.municipalRate) / 100) : 0;
  const municipalBalance = round2(municipal - municipalAdvancePaid);
  const nextAdvance = round2(municipal * params.municipalAdvanceRate);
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
    firstYear: municipalAdvancePaid === 0,
    balanceInstallments: balanceTotal > 0 ? months(next, 1, balanceMax, splitInstallments(balanceTotal, balanceMax)) : [],
    advanceInstallments:
      nextAdvance > 0 ? months(next, advanceFromMonth, advanceCount, splitInstallments(nextAdvance, advanceCount)) : [],
  };
}
