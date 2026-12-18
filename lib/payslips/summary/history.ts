/**
 * The history tiles of the Cedolini tab (doc/buste-paga/README.md § 11.3, D-BP22…D-BP26): cascade of a month, cumulative
 * figures («Quest'anno» and «Da sempre»), the rates, the net of each month («Incassato» and «Ordinario»), the benefits, the
 * overtime and the RAL over the years. Pure, in euros, summed in cents; every figure is derived from the saved payslips
 * (D-BP9) and from the Esploso's columns, never stored.
 */
import type { Payslip, PayslipSettings } from '@/types/payslip';
import { toCents } from '../italianNumber';
import { MONTH_NAMES } from '../payslipNarrative';
import { netShareOf } from './netShare';
import { explodePayslip } from './exploded';
import { buildGrossFlow, type December, type FlowBranchId, type GrossFlow } from './grossFlow';
import type { FiscalYearModel } from './fiscalYear';

const eurosOf = (cents: number) => cents / 100;
const inYear = (payslips: readonly Payslip[], year: number) => payslips.filter((p) => p.period.startsWith(`${year}-`));
const sumCents = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

// ───────────────────────────── Cascata (RF-21) ─────────────────────────────

export interface CascadeStep {
  id: 'gross' | 'inps' | 'funds' | 'irpef' | 'surtaxes' | 'oneOff' | 'offPayslip' | 'net';
  label: string;
  /** Euros; the deductions are negative. */
  amount: number;
  total: boolean;
}

/** The month's payslips summed (a supplementary one counts in its month): gross → INPS → … → net collected. */
export function buildCascade(payslips: readonly Payslip[], period: string): CascadeStep[] {
  const list = payslips.filter((p) => p.period === period);
  if (list.length === 0) return [];
  const sum = (pick: (e: ReturnType<typeof explodePayslip>) => number) => sumCents(list.map((p) => pick(explodePayslip(p))));
  const steps: CascadeStep[] = [
    { id: 'gross', label: 'Lordo', amount: eurosOf(sum((e) => e.gross)), total: true },
    { id: 'inps', label: 'INPS', amount: -eurosOf(sum((e) => e.inps)), total: false },
    { id: 'funds', label: 'Cassa e altre', amount: -eurosOf(sum((e) => e.fundsAndOther)), total: false },
    { id: 'irpef', label: 'IRPEF', amount: -eurosOf(sum((e) => e.netTax)), total: false },
    { id: 'surtaxes', label: 'Addizionali', amount: -eurosOf(sum((e) => e.surtaxes)), total: false },
    { id: 'oneOff', label: 'Piano azionario', amount: -eurosOf(sum((e) => e.oneOff)), total: false },
    // D-BP30: the Sell to Cover refund reaches the account beside the payslip; it is part of the month's collected.
    { id: 'offPayslip', label: 'Fuori busta', amount: eurosOf(sum((e) => e.offPayslip)), total: false },
    { id: 'net', label: 'Incassato', amount: eurosOf(sum((e) => e.collected)), total: true },
  ];
  return steps.filter((s) => s.total || toCents(s.amount) !== 0);
}

// ───────────────────────────── Cumulati (RF-22, D-BP23) ─────────────────────────────

export interface Cumulative {
  months: number;
  /** INPS paid by the worker. */
  inps: number;
  /** The effective IRPEF (net tax − further deduction, D-BP29) + the plan's withheld tax + the settlements of row C. */
  irpef: number;
  surtaxes: number;
  collected: number;
  overtimePaid: number;
  overtimeBankHours: number;
  /** D-BP23, «Da sempre»: the TFR as printed, without revaluation. */
  tfr: { accrued: number; toFund: number; toTreasury: number };
}

const IRPEF_C = (p: Payslip) => toCents(p.fiscal.C?.netTax ?? 0);

function cumulate(list: readonly Payslip[]): Cumulative {
  let inps = 0;
  let irpef = 0;
  let surtaxes = 0;
  let collected = 0;
  let overtimePaid = 0;
  let bankHours = 0;
  let tfrMonth = 0;
  let tfrFund = 0;
  let tfrTreasury = 0;
  for (const p of list) {
    const e = explodePayslip(p);
    inps += e.inps;
    irpef += e.netTax + e.oneOff; // the row C is inside `netTax` (§ 21.5 R13)
    surtaxes += e.surtaxes;
    collected += e.collected;
    for (const l of p.lines) {
      if (l.category === 'overtimePaid' && l.amount !== undefined) overtimePaid += toCents(l.amount);
      if (l.category === 'overtimeBank') bankHours += l.quantity ?? 0;
    }
    tfrMonth += toCents(p.tfr?.month ?? 0);
    tfrFund += toCents(p.tfr?.monthToFund ?? 0);
    tfrTreasury += toCents(p.tfr?.monthToTreasury ?? 0);
  }
  return {
    months: new Set(list.map((p) => p.period)).size,
    inps: eurosOf(inps),
    irpef: eurosOf(irpef),
    surtaxes: eurosOf(surtaxes),
    collected: eurosOf(collected),
    overtimePaid: eurosOf(overtimePaid),
    overtimeBankHours: bankHours,
    tfr: { accrued: eurosOf(tfrMonth), toFund: eurosOf(tfrFund), toTreasury: eurosOf(tfrTreasury) },
  };
}

export interface CumulativeView {
  scope: 'year' | 'always';
  current: Cumulative;
  /** «Quest'anno» only: the previous year up to the same month (RF-22), when there is one. */
  previous: Cumulative | null;
  /** First and last period counted. */
  from: string;
  to: string;
}

export function buildCumulative(payslips: readonly Payslip[], year: number, scope: 'year' | 'always'): CumulativeView | null {
  if (payslips.length === 0) return null;
  if (scope === 'always') {
    const periods = payslips.map((p) => p.period).sort();
    return { scope, current: cumulate(payslips), previous: null, from: periods[0], to: periods[periods.length - 1] };
  }
  const list = inYear(payslips, year);
  if (list.length === 0) return null;
  const periods = list.map((p) => p.period).sort();
  const lastMonth = periods[periods.length - 1].slice(5, 7);
  const prev = inYear(payslips, year - 1).filter((p) => p.period.slice(5, 7) <= lastMonth);
  return { scope, current: cumulate(list), previous: prev.length > 0 ? cumulate(prev) : null, from: periods[0], to: periods[periods.length - 1] };
}

// ───────────────────────────── Aliquote (RF-23, D-BP25) ─────────────────────────────

export interface Rates {
  /** (INPS + IRPEF due + surtaxes of the year) / (gross of the year + the equity plan's taxable), in percent (D-BP35). */
  average: number;
  /** 100 − what is kept of 100 € more, in percent. */
  marginal: number;
  /** What is kept of 100 € more, in euros (D-BU11: the figure the page says, in both tabs). */
  kept: number;
  /** «Netto su lordo dello stipendio», from the start of the year (`netShare.ts`, D-BP28 with D-BP29). */
  netOverGross: number | null;
  /** The denominator of `average`: the retribuzione of the year (with the estimated December) plus the plan's taxable. */
  grossYear: number;
  /** The equity plan's taxable inside `grossYear` (0 without a plan). */
  planTaxable: number;
}

/**
 * D-BP25 with D-BP35 (§ 16.4 R6). The gross of the year is the Esploso's Lordo (the retribuzione, without the further
 * deduction: D-BP29) plus the estimated December (salary + thirteenth) plus the equity plan's taxable amount: the IRPEF due
 * on the projected income already taxes the plan, so the plan sits on both sides. The plan's exempt share stays out (it is
 * not taxable income). INPS is what the payslips withheld plus December at the observed rate; IRPEF the net tax due of the
 * projection (after both deductions); surtaxes the estimated ones (with the residence) or else what the payslips paid.
 */
export function buildRates(payslips: readonly Payslip[], year: number, fiscal: FiscalYearModel): Rates | null {
  if (fiscal.status !== 'ok') return null;
  const list = inYear(payslips, year);
  const { projection, kept, surtaxes } = fiscal;
  // § 21.5 R10: with December in hand the year is printed: no estimated December, the IRPEF is the year's as printed.
  const estimate = fiscal.actual ? null : fiscal.estimate;
  const exploded = list.map(explodePayslip);
  const decemberGross = estimate ? toCents(projection.monthlySalary + estimate.thirteenthGross) : 0;
  const planTaxable = sumCents(
    list.flatMap((p) => p.lines.filter((l) => l.category === 'equityPlanTaxable' && l.amount !== undefined).map((l) => toCents(l.amount ?? 0))),
  );
  const grossCents = sumCents(exploded.map((e) => e.gross)) + decemberGross + planTaxable;
  if (grossCents <= 0) return null;
  const inpsCents = sumCents(exploded.map((e) => e.inps)) + Math.round(decemberGross * projection.inpsRate);
  // Without an estimate (never with December in hand: the estimate is the one up to November) the IRPEF the payslips bore.
  const irpefCents = fiscal.actual
    ? toCents(fiscal.actual.due.net)
    : estimate
    ? toCents(estimate.due.net)
    : sumCents(exploded.map((e) => e.netTax + e.oneOff));
  const paidSurtaxes = sumCents(exploded.map((e) => e.surtaxes));
  const surtaxCents = surtaxes.status === 'ok' ? toCents(surtaxes.regional + surtaxes.municipal) : paidSurtaxes;
  const average = ((inpsCents + irpefCents + surtaxCents) / grossCents) * 100;
  const netShare = netShareOf(list).share;
  return {
    average,
    marginal: 100 - kept.kept,
    kept: kept.kept,
    netOverGross: netShare,
    grossYear: grossCents / 100,
    planTaxable: planTaxable / 100,
  };
}

// ───────────────────────────── Netto mese per mese (RF-26, D-BP25) ─────────────────────────────

export interface NetMonth {
  period: string;
  collected: number;
  /** The net the month would have had: without the thirteenth, the one-offs, the plan's taxes and the settlements. */
  ordinary: number;
}

export function buildNetByMonth(payslips: readonly Payslip[], year: number): NetMonth[] {
  const byPeriod = new Map<string, Payslip[]>();
  for (const p of inYear(payslips, year)) (byPeriod.get(p.period) ?? byPeriod.set(p.period, []).get(p.period)!).push(p);
  return [...byPeriod.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([period, list]) => {
      let collected = 0;
      let ordinary = 0;
      for (const p of list) {
        const e = explodePayslip(p);
        const oneOffEarnings = sumCents(
          p.lines
            .filter((l) => l.column === 'earning' && l.amount !== undefined && (l.oneOff || l.category === 'thirteenth'))
            .map((l) => toCents(l.amount ?? 0)),
        );
        collected += e.collected;
        // Row C is a settlement withheld (+) or refunded (−): taking it back gives the month's own net.
        ordinary += e.collected - e.offPayslip + e.oneOff + IRPEF_C(p) - oneOffEarnings;
      }
      return { period, collected: eurosOf(collected), ordinary: eurosOf(ordinary) };
    });
}

// ───────────────────────────── Benefit (RF-24, § 16.4 R4, D-BP33) ─────────────────────────────

export interface BenefitsFigures {
  pensionEmployer: number;
  healthEmployer: number;
  mealVouchers: number;
  /** Taxable policy premiums (`taxableBenefit`, figurative: 4PA0 on Intesa). */
  policyPremiums: number;
  /** The TFR accrued (Σ `tfr.month`), «stipendio differito». */
  tfr: number;
  /** The equity plan's net value: assigned − its taxes (shares kept + the Sell to Cover cash). */
  planNet: number;
  total: number;
  /** The salary's net: collected on the payslip + the plan's taxes (§ 16.4 R2), the Sankey's «Netto dello stipendio». */
  salaryNet: number;
  /** «Retribuzione totale» = the salary's net + the benefits. */
  totalCompensation: number;
}

export interface Benefits extends BenefitsFigures {
  /** «180 × 8,00 + 45 × 5,00». */
  mealDetail: string;
  /** Periods whose payslip carries the employer's health fund share, with the amount: «da quale cedolino viene». */
  healthEmployerFrom: { period: string; amount: number }[];
  /** The worker's share of the health fund as a percent of the pay, from the last payslip that prints it. */
  healthEmployeePercent: number | null;
  /** The same figures with the estimated December in (the thirteenth included), when the engine has an estimate. */
  withDecember: BenefitsFigures | null;
}

function benefitsFigures(flow: GrossFlow): BenefitsFigures {
  const cents = (id: FlowBranchId) => toCents(flow.branches.find((b) => b.id === id)?.amount ?? 0);
  // The plan's net value stays assigned − taxes (R4, D-BP33): the taxes now sit in the salary's branches.
  const planNet = cents('planCash') + cents('planRemaining') + cents('refundCash') - cents('planTaxes');
  const pensionEmployer = cents('pensionEmployer');
  const healthEmployer = cents('healthEmployer');
  const mealVouchers = cents('mealVouchers');
  const policyPremiums = cents('policyPremiums');
  const tfr = cents('tfr');
  const total = pensionEmployer + healthEmployer + mealVouchers + policyPremiums + tfr + planNet;
  const salaryNet = cents('salaryNet') + cents('planTaxes');
  return {
    pensionEmployer: eurosOf(pensionEmployer),
    healthEmployer: eurosOf(healthEmployer),
    mealVouchers: eurosOf(mealVouchers),
    policyPremiums: eurosOf(policyPremiums),
    tfr: eurosOf(tfr),
    planNet: eurosOf(planNet),
    total: eurosOf(total),
    salaryNet: eurosOf(salaryNet),
    totalCompensation: eurosOf(salaryNet + total),
  };
}

/**
 * The benefits of the year (§ 16.4 R4): the employer's pension contribution, the health fund's employer share, the meal
 * vouchers, the taxable policy premiums, the TFR accrued and the plan's net value. Every figure is a branch of «Dove va il
 * lordo» (`buildGrossFlow`), so the tile and the Sankey cannot disagree; `4CLT` stays out (PA9: it is a `healthFund` line,
 * never read here). With `december`, the same figures with the estimated December (the thirteenth's fund and TFR in).
 */
export function buildBenefits(payslips: readonly Payslip[], year: number, december?: December): Benefits | null {
  const list = inYear(payslips, year);
  if (list.length === 0) return null;
  const byUnit = new Map<number, number>();
  for (const p of list) {
    for (const l of p.lines) {
      if (l.category === 'mealVouchers' && l.quantity !== undefined && l.unitAmount !== undefined) {
        byUnit.set(l.unitAmount, (byUnit.get(l.unitAmount) ?? 0) + l.quantity);
      }
    }
  }
  const fmt = (n: number) => n.toFixed(2).replace('.', ',');
  const mealDetail = [...byUnit.entries()].sort((a, b) => b[0] - a[0]).map(([u, q]) => `${q} × ${fmt(u)}`).join(' + ');
  const sorted = [...list].sort((a, b) => a.period.localeCompare(b.period) || a.sequence - b.sequence);
  const healthEmployerFrom = sorted
    .filter((p) => toCents(p.healthFund?.employer ?? 0) !== 0)
    .map((p) => ({ period: p.period, amount: p.healthFund?.employer ?? 0 }));
  const withPercent = sorted.filter((p) => p.healthFund?.percent !== undefined);
  return {
    ...benefitsFigures(buildGrossFlow(list, year)),
    mealDetail,
    healthEmployerFrom,
    healthEmployeePercent: withPercent.length ? (withPercent[withPercent.length - 1].healthFund?.percent ?? null) : null,
    withDecember: december ? benefitsFigures(buildGrossFlow(list, year, december)) : null,
  };
}

/** «dal cedolino di aprile», «dai cedolini di aprile e maggio», «da 8 cedolini, da aprile a novembre». */
export function describeHealthEmployerFrom(from: readonly { period: string }[]): string | null {
  if (from.length === 0) return null;
  const names = from.map((f) => monthName(f.period));
  if (from.length === 1) return `dal cedolino di ${names[0]}`;
  if (from.length <= 3) return `dai cedolini di ${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;
  return `da ${from.length} cedolini, da ${names[0]} a ${names[names.length - 1]}`;
}

// ───────────────────────────── Straordinari (RF-25) ─────────────────────────────

export interface OvertimeMonth {
  period: string;
  paidHours: number;
  paidAmount: number;
  bankHours: number;
  bankAmount: number;
}

export function buildOvertime(payslips: readonly Payslip[], year: number): OvertimeMonth[] {
  const out = new Map<string, OvertimeMonth>();
  for (const p of inYear(payslips, year)) {
    const row = out.get(p.period) ?? { period: p.period, paidHours: 0, paidAmount: 0, bankHours: 0, bankAmount: 0 };
    for (const l of p.lines) {
      if (l.category === 'overtimePaid') {
        row.paidHours += l.quantity ?? 0;
        row.paidAmount += l.amount ?? 0;
      } else if (l.category === 'overtimeBank') {
        row.bankHours += l.quantity ?? 0;
        row.bankAmount += l.amount ?? 0;
      }
    }
    out.set(p.period, row);
  }
  return [...out.values()]
    .filter((r) => r.paidHours || r.paidAmount || r.bankHours || r.bankAmount)
    .map((r) => ({ ...r, paidAmount: Math.round(r.paidAmount * 100) / 100, bankAmount: Math.round(r.bankAmount * 100) / 100 }))
    .sort((a, b) => a.period.localeCompare(b.period));
}

// ───────────────────────────── La RAL negli anni (D-BP26, D-BP27) ─────────────────────────────

/** `ecb-rate-cache/hicp-italy` as the evening cron writes it (D-BP27): year → annual average inflation in percent. */
export interface HicpItaly {
  years: Record<string, number>;
  fetchedAt?: string;
}

export interface RalYear {
  year: number;
  /** `monthlySalary` of the year's last payslip × the contract's monthly payments. */
  ral: number;
  monthlySalary: number;
  payments: number;
  /** Year on year, in percent; null for the first year. */
  nominalGrowth: number | null;
  /** (1 + nominal) / (1 + inflation of that year) − 1; null without the inflation figure. */
  realGrowth: number | null;
  /** The year whose inflation is missing, for «inflazione {anno} non ancora pubblicata». */
  missingInflation: number | null;
  inflation: number | null;
}

export const DEFAULT_MONTHLY_PAYMENTS = 13;

/** Null with fewer than two years (D-BP26: the tile does not appear). */
export function buildRalByYear(
  payslips: readonly Payslip[],
  settings: Pick<PayslipSettings, 'employers'> | undefined,
  hicp: HicpItaly | null | undefined,
): RalYear[] | null {
  const years = [...new Set(payslips.map((p) => Number(p.period.slice(0, 4))))].sort((a, b) => a - b);
  if (years.length < 2) return null;
  const out: RalYear[] = [];
  for (const year of years) {
    const list = inYear(payslips, year).filter((p) => p.monthlySalary !== undefined);
    if (list.length === 0) continue;
    const last = [...list].sort((a, b) => a.period.localeCompare(b.period) || a.sequence - b.sequence).pop()!;
    const payments = settings?.employers?.find((e) => e.id === last.employerId)?.monthlyPayments ?? DEFAULT_MONTHLY_PAYMENTS;
    const monthlySalary = last.monthlySalary ?? 0;
    const ral = Math.round(monthlySalary * payments * 100) / 100;
    const prev = out[out.length - 1];
    const nominalGrowth = prev && prev.ral > 0 ? (ral / prev.ral - 1) * 100 : null;
    // The step into `year` is read against the inflation of `year` (the average over the year, published after it ends).
    const inflation = prev ? hicp?.years?.[String(year)] ?? null : null;
    out.push({
      year,
      ral,
      monthlySalary,
      payments,
      nominalGrowth,
      realGrowth: nominalGrowth !== null && inflation !== null ? ((1 + nominalGrowth / 100) / (1 + inflation / 100) - 1) * 100 : null,
      missingInflation: nominalGrowth !== null && inflation === null ? year : null,
      inflation,
    });
  }
  return out.length >= 2 ? out : null;
}

export const monthName = (period: string) => MONTH_NAMES[Number(period.slice(5, 7)) - 1] ?? period;

const whole = new Intl.NumberFormat('it-IT', { useGrouping: 'always', maximumFractionDigits: 0 });
/** The label on a bar: whole euros, a deduction with its minus and an addition with a plus. */
export const barValue = (amount: number, total: boolean) => (total ? whole.format(amount) : amount > 0 ? `+${whole.format(amount)}` : whole.format(amount));
