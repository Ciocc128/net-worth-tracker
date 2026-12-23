/**
 * The year's summary «as the CU» (doc/buste-paga/README.md § 20.4 R4, D-BP45): once December's payslip exists the year's figures
 * are PRINTED, so they are read from the payslips, never estimated by the engine. Pure, in cents under the hood.
 *
 * Sources: the year-to-date row A of December's main payslip (PA3, open: if the real December prints the recalculated values in
 * row C, the source becomes C), the Esploso's IRPEF of every payslip of the year, the row C of December and of a later payslip
 * confirmed as this year's (R1), the surtaxes printed in row M. Signs are the engine's: + = withheld, so a settlement in the
 * person's favour is negative (the screen turns it, D-BP21 a).
 */
import type { Payslip } from '@/types/payslip';
import { toCents } from '../italianNumber';
import { laterSettlements } from '../tax/settlement';
import { sortPayslips } from '../tax/projection';
import { explodePayslip } from './exploded';
import { describeLaterPeriods } from './fiscalYear';

export type YearSummaryField =
  | 'taxable'
  | 'grossTax'
  | 'deductions'
  | 'withheld'
  | 'settlement'
  | 'netTax'
  | 'regionalWithheld'
  | 'municipalWithheld'
  | 'municipalAdvance';

/** The rows in the order of the tile. The names are the app's own until PA12 gives them the CU's points (before CH3). */
export const YEAR_SUMMARY_ROWS: readonly { field: YearSummaryField; label: (year: number) => string }[] = [
  { field: 'taxable', label: () => 'Reddito di lavoro dipendente' },
  { field: 'grossTax', label: () => 'IRPEF lorda' },
  { field: 'deductions', label: () => 'Detrazioni' },
  { field: 'withheld', label: () => 'Trattenuta nei mesi' },
  { field: 'settlement', label: () => 'Conguaglio (riga C)' },
  { field: 'netTax', label: () => 'IRPEF netta' },
  { field: 'regionalWithheld', label: () => 'Addizionale regionale trattenuta' },
  { field: 'municipalWithheld', label: () => 'Addizionale comunale trattenuta' },
  { field: 'municipalAdvance', label: (year) => `Acconto comunale ${year}` },
];

export interface YearSummary {
  year: number;
  /** Euros, two decimals. */
  rows: Record<YearSummaryField, number>;
  /** The payslips whose row C makes the settlement, oldest first (December, or a later one confirmed as this year's). */
  settlementPeriods: string[];
  /** «nel cedolino di dicembre», «nel cedolino di gennaio 2027»; null when no row C moved anything. */
  settlementMonth: string | null;
}

const C = (p: Payslip) => toCents(p.fiscal.C?.netTax ?? 0);
const furtherCents = (p: Payslip) =>
  p.lines.filter((l) => l.category === 'furtherDeduction' && l.amount !== undefined).reduce((s, l) => s + toCents(l.amount ?? 0), 0);

/**
 * Null without a December payslip of `year`, or with two employers in the year (D-BP12: the summary of one employer's CU).
 * `payslips` may hold every saved payslip: the later row C confirmed as this year's is read from them.
 */
export function buildYearSummary(payslips: readonly Payslip[], year: number): YearSummary | null {
  // The payslips of the year as their year reads them: a row C confirmed as the year before's is not this year's (R2).
  const inYear = sortPayslips(payslips.filter((p) => p.period.startsWith(`${year}-`)));
  const decembers = inYear.filter((p) => p.period === `${year}-12`);
  if (decembers.length === 0) return null;
  if (new Set(inYear.map((p) => p.employerId)).size > 1) return null;
  const main = decembers.find((p) => (p.sequence ?? 1) === 1) ?? decembers[0];
  const later = laterSettlements(payslips, year);

  const settlementSlips = [...decembers, ...later].filter((p) => C(p) !== 0);
  const settlement = settlementSlips.reduce((s, p) => s + C(p), 0);
  // The Esploso's IRPEF holds the row C (§ 21.5 R13): here the year's ordinary withholding is without it (the settlement is apart).
  const withheld = inYear.reduce((s, p) => s + explodePayslip(p).netTax - C(p), 0);
  const further = inYear.reduce((s, p) => s + furtherCents(p), 0);
  const sumM = (key: 'regionalPrev' | 'municipalPrev' | 'municipalAdvance') => inYear.reduce((s, p) => s + toCents(p.surtaxes.M?.[key] ?? 0), 0);

  const cents: Record<YearSummaryField, number> = {
    taxable: toCents(main.fiscal.A?.taxable ?? 0),
    grossTax: toCents(main.fiscal.A?.grossTax ?? 0),
    // D-BP29: the further deduction is a deduction, paid as an earning: it joins art. 13's in the year's total.
    deductions: toCents(main.fiscal.A?.totalDeductions ?? 0) + further,
    withheld,
    settlement,
    // Always derived: it holds whatever the month of the settlement.
    netTax: withheld + settlement,
    regionalWithheld: sumM('regionalPrev'),
    municipalWithheld: sumM('municipalPrev'),
    municipalAdvance: sumM('municipalAdvance'),
  };
  const rows = Object.fromEntries(Object.entries(cents).map(([k, v]) => [k, v / 100])) as Record<YearSummaryField, number>;
  const settlementPeriods = settlementSlips.map((p) => p.period);
  const laterPeriods = settlementPeriods.filter((p) => !p.startsWith(`${year}-`));
  const inDecember = settlementPeriods.length > laterPeriods.length;
  const settlementMonth =
    settlementPeriods.length === 0
      ? null
      : laterPeriods.length === 0
        ? 'nel cedolino di dicembre'
        : inDecember
          ? `nel cedolino di dicembre e ${describeLaterPeriods(laterPeriods, 'in')}`
          : describeLaterPeriods(laterPeriods, 'in');
  return { year, rows, settlementPeriods, settlementMonth };
}
