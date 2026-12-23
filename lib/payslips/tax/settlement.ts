/**
 * December's settlement (RF-14, RF-16; doc/buste-paga/README.md § 9.5): the tax due on the projected income minus the
 * tax borne so far. The further deduction is paid as an EARNING (Intesa `/4W7`), so the tax actually borne is the
 * year-to-date net tax minus the further deduction paid; for the same reason the ordinary tax of a month is the net tax
 * of row M minus that month's further deduction.
 *
 * The remaining months are withheld as the last ordinary month: its gross tax M each month, and its deductions (art. 13
 * + further) per day worked, times the calendar days left — the same projection the breakdown of § 9.6 uses for the
 * deductions received, so that the breakdown's residual is only rounding. `pureSettlement` is what the yearly
 * recalculation adds on top of that; `december` adds December's own ordinary tax back (what December's payslip
 * withholds). With `k` = November and a 30-day November, `december = due − borne` (criterion E5).
 */
import type { TaxYearParams } from '@/types/payslip';
import { grossTax, netTaxDue, round2, type DeductionOptions, type NetTaxDue } from './formulas';
import { linesOf, projectAnnualIncome, sortPayslips, sumCategory, type ExpectedAmount, type IncomeProjection, type TaxPayslip } from './projection';

export interface SettlementEstimate {
  due: NetTaxDue;
  /** Year-to-date net tax minus the further deduction paid in the year. */
  borne: number;
  /** December's ordinary tax: gross tax M of the last ordinary payslip minus its deductions per day × 31. */
  ordinaryMonthTax: number;
  /** Positive = withheld in December, negative = refunded. */
  december: number;
  /**
   * D-BP82: the IRPEF of December as row M will print it (salary and thirteenth at the monthly brackets, less December's
   * deductions), and the conguaglio, what is left of `december`. Optional: an older closed year's snapshot has neither.
   */
  decemberTax?: number;
  conguaglio?: number;
  pureSettlement: number;
  thirteenthGross: number;
  /** Estimated net pay of December: `decemberParts` added up, to the cent. */
  decemberNet: number;
  /** December's net in its parts, in CENTS (the Esploso's row and Dove va il lordo read them: one figure, never two). */
  decemberParts: DecemberParts;
  /**
   * § 21.5 R9 (D-BP66): with an equity plan in the year, December recalculates the Sell to Cover (9R62). Its formula waits for
   * PA14, so the estimate names it «non stimato» and leaves it out of `decemberNet`. Null without a plan. Optional: a closed
   * year's snapshot written before DB2 does not carry it.
   */
  planRecalc?: 'notEstimated' | null;
}

/** December's estimated net, piece by piece, in cents: net = gross − inps − funds − irpef − surtaxes + expected. */
export interface DecemberParts {
  /** Salary + thirteenth. */
  gross: number;
  inps: number;
  /** The last month's funds and health fund, plus the health fund on the thirteenth (§ 21.5 R7). */
  funds: number;
  /** Of `funds`, the health fund on the thirteenth. */
  thirteenthHealth: number;
  /** = `december`: IRPEF of the month plus the settlement. */
  irpef: number;
  surtaxes: number;
  /** § 21.5 R8: December's expected lines (+ earnings, − deductions). */
  expected: number;
  /** The same, line by line, in cents. */
  expectedLines: { code?: string; label: string; net: number }[];
}

const DECEMBER_DAYS = 31;

const sumLines = (p: TaxPayslip, category: Parameters<typeof linesOf>[1]) =>
  linesOf(p, category).reduce((s, l) => s + (l.amount ?? 0), 0);

/** Art. 13 + further deduction of the last ordinary month, per day worked in it. */
export function ordinaryDeductionsPerDay(ordinarySlip: TaxPayslip, projection: IncomeProjection): number {
  if (projection.lastMonthDays <= 0) return 0;
  return ((ordinarySlip.deductions.M?.employment ?? 0) + sumLines(ordinarySlip, 'furtherDeduction')) / projection.lastMonthDays;
}

/** The payslips of `projection`'s year and employer up to its last period, in order. */
export function projectionPayslips(payslips: readonly TaxPayslip[], projection: IncomeProjection): TaxPayslip[] {
  return sortPayslips(
    payslips.filter(
      (p) => p.period.startsWith(`${projection.year}-`) && p.period <= projection.lastPeriod && p.employerId === projection.employerId,
    ),
  );
}

/** The main payslip of the last period of the window: the «last ordinary month». */
export function lastOrdinaryPayslip(slips: TaxPayslip[], projection: IncomeProjection): TaxPayslip {
  const period = projection.window[projection.window.length - 1];
  return slips.find((p) => p.period === period) ?? slips[slips.length - 1];
}

/**
 * Null when the last payslip is December's (nothing left to estimate: see `decemberComparison`).
 */
export function estimateSettlement(
  payslips: readonly TaxPayslip[],
  projection: IncomeProjection,
  params: TaxYearParams,
  opts: DeductionOptions = {},
): SettlementEstimate | null {
  if (projection.remaining <= 0) return null;
  const slips = projectionPayslips(payslips, projection);
  const last = slips[slips.length - 1];
  const ordinarySlip = lastOrdinaryPayslip(slips, projection);

  const due = netTaxDue(projection.R, projection.daysWorked, params, opts);
  const borne = round2((last.fiscal.A?.netTax ?? 0) - sumCategory(slips, 'furtherDeduction'));
  const grossM = ordinarySlip.fiscal.M?.grossTax ?? 0;
  const perDay = ordinaryDeductionsPerDay(ordinarySlip, projection);
  const remainingWithholding = grossM * projection.remaining - perDay * projection.remainingDays;
  const pureSettlement = round2(due.net - borne - remainingWithholding);
  const ordinaryMonthTax = round2(grossM - perDay * DECEMBER_DAYS);
  const december = round2(pureSettlement + ordinaryMonthTax);

  // December's net, in cents (§ 21.5 R7): salary and thirteenth, INPS on both, the last month's funds plus the health fund on
  // the thirteenth, the IRPEF with the settlement, the surtax installments of the last payslip, the expected lines (R8).
  const cents = (n: number) => Math.round(n * 100);
  const thirteenthGross = projection.thirteenthGross;
  const gross = cents(projection.monthlySalary + thirteenthGross);
  const inps = Math.round(gross * projection.inpsRate);
  const thirteenthHealth = cents(round2(thirteenthGross * projection.healthRate));
  const funds = cents(last.totals.fundsAndHealth ?? 0) + thirteenthHealth;
  const s = last.surtaxes.M;
  const surtaxes = cents(
    s ? (s.regionalPrev ?? 0) + (s.regionalCurr ?? 0) + (s.municipalPrev ?? 0) + (s.municipalCurr ?? 0) + (s.municipalAdvance ?? 0) : 0,
  );
  const irpef = cents(december);
  const expected = cents(projection.expectedDecemberNet);
  const expectedLines = projection.expectedDecember.map((e) => ({ ...e, net: cents(e.net) }));
  const decemberParts: DecemberParts = { gross, inps, funds, thirteenthHealth, irpef, surtaxes, expected, expectedLines };
  const decemberNet = (gross - inps - funds - irpef - surtaxes + expected) / 100;
  const hasPlan = slips.some((p) => linesOf(p, 'equityPlanTaxable').length > 0);

  // D-BP82: the payroll taxes December's salary and thirteenth together, at the monthly brackets (a twelfth of the year's).
  // The thirteenth raises the ordinary month's tax by the difference of the two; without it this is `ordinaryMonthTax`.
  const monthlyTax = (taxable: number) => grossTax(taxable * 12, params) / 12;
  const monthTaxable = ordinarySlip.fiscal.M?.taxable;
  const thirteenthTaxable = thirteenthGross - (thirteenthGross * projection.inpsRate) - thirteenthHealth / 100;
  const thirteenthTax = monthTaxable === undefined ? 0 : monthlyTax(monthTaxable + thirteenthTaxable) - monthlyTax(monthTaxable);
  const decemberTax = round2(ordinaryMonthTax + thirteenthTax);
  const conguaglio = round2(december - decemberTax);

  return {
    due,
    borne,
    ordinaryMonthTax,
    december,
    decemberTax,
    conguaglio,
    pureSettlement,
    thirteenthGross: round2(thirteenthGross),
    decemberNet,
    decemberParts,
    planRecalc: hasPlan ? 'notEstimated' : null,
  };
}

/** What December's payslip actually withheld: net tax M + net tax C − the further deduction paid in December. */
export function actualDecemberSettlement(december: TaxPayslip): number {
  return round2((december.fiscal.M?.netTax ?? 0) + (december.fiscal.C?.netTax ?? 0) - sumLines(december, 'furtherDeduction'));
}

// ─────────────────────────── The year of a settlement (§ 20.4 R1–R3, D-BP48) ───────────────────────────

/** A payslip as the settlement's year reads it: the engine's payslip plus the confirmed `settlementYear`. */
export type SettledPayslip = TaxPayslip & { settlementYear?: number };

const periodYear = (period: string) => Number(period.slice(0, 4));
const periodMonth = (period: string) => Number(period.slice(5, 7));
const hasSettlement = (p: Pick<TaxPayslip, 'fiscal'>) => Math.round((p.fiscal.C?.netTax ?? 0) * 100) !== 0;

/**
 * R1: the tax year the payslip's row C belongs to. `settlementYear` is read only when it is `year(period) − 1` (a later
 * payslip carrying the settlement of the year before); anything else, or nothing, is the year of `period`.
 */
export function settlementYearOf(p: Pick<SettledPayslip, 'period' | 'settlementYear'>): number {
  const own = periodYear(p.period);
  return p.settlementYear === own - 1 ? own - 1 : own;
}

/** True when the payslip's row C was confirmed as the settlement of the year before its period. */
export const carriesPriorSettlement = (p: Pick<SettledPayslip, 'period' | 'settlementYear'>) => settlementYearOf(p) !== periodYear(p.period);

/** The payslips of N+1 whose row C is the settlement of `year` (R2), in order. */
export function laterSettlements<T extends SettledPayslip>(payslips: readonly T[], year: number): T[] {
  return sortPayslips(payslips.filter((p) => periodYear(p.period) === year + 1 && settlementYearOf(p) === year));
}

/**
 * R2: the payslip as the Anno fiscale of ITS period reads it. A row C confirmed as the year before's is not this year's: it
 * comes off (PA11, open: whether January's year-to-date row A already holds it is checked on the first real January with a
 * settlement; until then row A is read as printed).
 */
export function withoutPriorSettlement<T extends SettledPayslip>(p: T): T {
  if (!carriesPriorSettlement(p) || !p.fiscal.C) return p;
  const { C: _gone, ...rest } = p.fiscal;
  void _gone;
  return { ...p, fiscal: rest };
}

/**
 * R1: the year to PROPOSE for the row C of `candidate` (the review and the detail), or null when nothing is to propose. All four
 * must hold: January or February of N+1; a row C of at least a cent; a saved payslip of N of the same employer; no December of
 * N of the same employer with a row C. `saved` may hold the candidate itself (the detail): it is left out.
 */
export function proposeSettlementYear(
  candidate: Pick<TaxPayslip, 'period' | 'employerId' | 'fiscal'> & { id?: string },
  saved: readonly (Pick<TaxPayslip, 'period' | 'employerId' | 'fiscal'> & { id?: string })[],
): number | null {
  const month = periodMonth(candidate.period);
  if (month !== 1 && month !== 2) return null;
  if (!hasSettlement(candidate)) return null;
  const year = periodYear(candidate.period) - 1;
  const others = saved.filter((p) => p.employerId === candidate.employerId && (candidate.id === undefined || p.id !== candidate.id));
  if (!others.some((p) => periodYear(p.period) === year)) return null;
  if (others.some((p) => p.period === `${year}-12` && hasSettlement(p))) return null;
  return year;
}

/**
 * R3: the settlement of `year` as withheld, to the cent: December's (net tax M + C − the further deduction paid in December)
 * plus the row C of every later payslip confirmed as this year's. + = withheld (the engine's sign).
 */
export function actualSettlement(payslips: readonly SettledPayslip[], year: number): number {
  const december = payslips.filter((p) => p.period === `${year}-12`).reduce((s, p) => s + Math.round(actualDecemberSettlement(p) * 100), 0);
  const later = laterSettlements(payslips, year).reduce((s, p) => s + Math.round((p.fiscal.C?.netTax ?? 0) * 100), 0);
  return (december + later) / 100;
}

export interface DecemberComparison {
  estimate: number;
  /** R3: December plus the later row C confirmed as this year's. */
  actual: number;
  /** actual − estimate */
  difference: number;
  /** The periods of the later payslips whose row C is inside `actual` (R1), e.g. ['2027-01']. */
  laterPeriods: string[];
}

/**
 * RF-16: once December's payslip exists, the estimate shown is the one made with the payslips up to November (D-BP9)
 * and the actual is R3's (December plus a later row C confirmed as this year's: `payslips` may hold the payslips of N+1).
 * Null without a December payslip or without an estimate.
 */
export function decemberComparison(
  payslips: readonly SettledPayslip[],
  year: number,
  params: TaxYearParams,
  opts: DeductionOptions = {},
  expected?: readonly ExpectedAmount[],
): DecemberComparison | null {
  const dec = sortPayslips(payslips.filter((p) => p.period === `${year}-12`));
  if (dec.length === 0) return null;
  const projection = projectAnnualIncome(payslips, year, { upTo: `${year}-11`, expected });
  if (projection.status !== 'ok') return null;
  const estimate = estimateSettlement(payslips, projection, params, opts);
  if (!estimate) return null;
  const actual = actualSettlement(payslips, year);
  const laterPeriods = laterSettlements(payslips, year).map((p) => p.period);
  return { estimate: estimate.december, actual, difference: round2(actual - estimate.december), laterPeriods };
}
