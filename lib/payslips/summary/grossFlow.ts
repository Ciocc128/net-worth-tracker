/**
 * «Dove va il lordo» (doc/buste-paga/README.md § 11.3, D-BP22, D-BP29): where every euro of the gross went, and,
 * as a separate source, what the employer put beside the payslip (pension fund, health fund, meal vouchers).
 *
 * The gross is the retribuzione alone and the IRPEF the effective one (net tax − further deduction, D-BP29), the same
 * columns as the Esploso. The branches on the right add up to the gross TO THE CENT (a test holds it): every branch is
 * derived from the Esploso's own columns (`explodePayslip`), and the two that cannot be read directly are split out of one
 * residual, so nothing can drift:
 *   gross = collected + IRPEF + plan taxes + surtaxes + INPS + health fund (yours) + other deductions.
 * The employer's benefits are NOT part of that sum: they never pass through the payslip.
 *
 * «Con dicembre (stima)» adds December from the engine (§ 9.5): salary and the thirteenth, INPS on both, the funds of the
 * last month, the IRPEF of December with the settlement (`estimate.december`) and the surtax installments of the last payslip.
 * The net of December is the RESIDUAL of those, in cents, so the sum holds; it differs from `estimate.decemberNet` by at most
 * a cent of rounding.
 */
import type { Payslip } from '@/types/payslip';
import { toCents } from '../italianNumber';
import type { SettlementEstimate } from '../tax/settlement';
import { explodePayslip } from './exploded';
import { netShareOf } from './netShare';

export type FlowBranchId =
  | 'collected'
  | 'irpef'
  | 'planTaxes'
  | 'surtaxes'
  | 'inps'
  | 'healthYours'
  | 'otherDeductions'
  | 'mealVouchers'
  | 'pensionEmployer'
  | 'healthEmployer';

export type FlowKind = 'in' | 'tax' | 'contribution' | 'benefit';

export interface FlowBranch {
  id: FlowBranchId;
  label: string;
  kind: FlowKind;
  /** Euros. Can be negative only when the period's collected net is (an account debited more than it earned). */
  amount: number;
  /** Share of the gross, in percent; null for a benefit (it is not part of it). */
  share: number | null;
}

export interface GrossFlow {
  /** The retribuzione: the Esploso's Lordo, without the further deduction (D-BP29). */
  gross: number;
  /** Everything the employer put beside the payslip. */
  benefitsTotal: number;
  branches: FlowBranch[];
  /** «Netto su lordo dello stipendio» of the payslips read (`netShare.ts`, D-BP28): the page's one figure; null with the estimated December in. */
  netShare: number | null;
  /** Months counted; `withDecember` says the estimated December is in. */
  months: number;
  withDecember: boolean;
}

const LABELS: Record<FlowBranchId, { label: string; kind: FlowKind }> = {
  collected: { label: 'Netto incassato', kind: 'in' },
  irpef: { label: 'IRPEF', kind: 'tax' },
  planTaxes: { label: 'Imposte del piano azionario', kind: 'tax' },
  surtaxes: { label: 'Addizionali', kind: 'tax' },
  inps: { label: 'Contributi INPS', kind: 'contribution' },
  healthYours: { label: 'Cassa sanitaria (tua quota)', kind: 'contribution' },
  otherDeductions: { label: 'Altre trattenute', kind: 'contribution' },
  mealVouchers: { label: 'Buoni pasto', kind: 'benefit' },
  pensionEmployer: { label: 'Fondo pensione (azienda)', kind: 'benefit' },
  healthEmployer: { label: 'Cassa sanitaria (azienda)', kind: 'benefit' },
};

/** Meal vouchers of a payslip: quantity × unit amount of the `mealVouchers` lines (they carry no amount). */
export function mealVouchersCents(p: Payslip): number {
  return p.lines
    .filter((l) => l.category === 'mealVouchers' && l.quantity !== undefined && l.unitAmount !== undefined)
    .reduce((s, l) => s + Math.round((l.quantity ?? 0) * (l.unitAmount ?? 0) * 100), 0);
}

const employerFundCents = (p: Payslip) => toCents(p.pensionFund?.employer ?? 0);
const employerHealthCents = (p: Payslip) => toCents(p.healthFund?.employer ?? 0);

/** One payslip's branches in cents. The residual of the funds is split without ever going below zero. */
function flowOfPayslip(p: Payslip) {
  const e = explodePayslip(p);
  const fundsAndOther = Math.max(0, e.fundsAndOther);
  const healthYours = Math.min(fundsAndOther, Math.max(0, toCents(p.healthFund?.employee ?? 0)));
  // A negative residual (never seen) is kept in «altre trattenute» so that the sum still holds.
  const other = e.fundsAndOther - healthYours;
  return {
    gross: e.gross,
    collected: e.collected,
    irpef: e.netTax,
    planTaxes: e.oneOff,
    surtaxes: e.surtaxes,
    inps: e.inps,
    healthYours,
    otherDeductions: other,
    mealVouchers: mealVouchersCents(p),
    pensionEmployer: employerFundCents(p),
    healthEmployer: employerHealthCents(p),
  };
}

type Cents = ReturnType<typeof flowOfPayslip>;

const ZERO: Cents = {
  gross: 0,
  collected: 0,
  irpef: 0,
  planTaxes: 0,
  surtaxes: 0,
  inps: 0,
  healthYours: 0,
  otherDeductions: 0,
  mealVouchers: 0,
  pensionEmployer: 0,
  healthEmployer: 0,
};

const add = (a: Cents, b: Cents): Cents => Object.fromEntries((Object.keys(a) as (keyof Cents)[]).map((k) => [k, a[k] + b[k]])) as Cents;

/** December as the engine sees it, in cents; null when there is nothing left to estimate. */
export function estimatedDecemberFlow(last: Payslip, estimate: SettlementEstimate, inpsRate: number, monthlySalary: number): Cents {
  const gross = toCents(monthlySalary + estimate.thirteenthGross);
  const inps = Math.round(gross * inpsRate);
  const funds = toCents(last.totals.fundsAndHealth ?? 0);
  const healthYours = Math.min(Math.max(0, funds), Math.max(0, toCents(last.healthFund?.employee ?? 0)));
  const s = last.surtaxes.M;
  const surtaxes = toCents(
    s ? (s.regionalPrev ?? 0) + (s.regionalCurr ?? 0) + (s.municipalPrev ?? 0) + (s.municipalCurr ?? 0) + (s.municipalAdvance ?? 0) : 0,
  );
  const irpef = toCents(estimate.december);
  const collected = gross - inps - funds - irpef - surtaxes;
  return {
    gross,
    collected,
    irpef,
    planTaxes: 0,
    surtaxes,
    inps,
    healthYours,
    otherDeductions: funds - healthYours,
    mealVouchers: mealVouchersCents(last),
    pensionEmployer: employerFundCents(last),
    healthEmployer: employerHealthCents(last),
  };
}

export interface December {
  last: Payslip;
  estimate: SettlementEstimate;
  inpsRate: number;
  monthlySalary: number;
}

export function buildGrossFlow(payslips: readonly Payslip[], year: number, december?: December): GrossFlow {
  const inYear = payslips.filter((p) => p.period.startsWith(`${year}-`));
  let total = inYear.reduce((acc, p) => add(acc, flowOfPayslip(p)), ZERO);
  const months = new Set(inYear.map((p) => p.period)).size;
  if (december) {
    total = add(total, estimatedDecemberFlow(december.last, december.estimate, december.inpsRate, december.monthlySalary));
  }
  const gross = total.gross;
  const make = (id: FlowBranchId, cents: number): FlowBranch => ({
    id,
    ...LABELS[id],
    amount: cents / 100,
    share: LABELS[id].kind === 'benefit' ? null : gross > 0 ? (cents / gross) * 100 : null,
  });
  const branches: FlowBranch[] = [
    make('collected', total.collected),
    make('irpef', total.irpef),
    make('planTaxes', total.planTaxes),
    make('surtaxes', total.surtaxes),
    make('inps', total.inps),
    make('healthYours', total.healthYours),
    make('otherDeductions', total.otherDeductions),
    make('mealVouchers', total.mealVouchers),
    make('pensionEmployer', total.pensionEmployer),
    make('healthEmployer', total.healthEmployer),
  ];
  return {
    gross: gross / 100,
    benefitsTotal: (total.mealVouchers + total.pensionEmployer + total.healthEmployer) / 100,
    branches: branches.filter((b) => b.kind === 'benefit' || toCents(b.amount) !== 0 || b.id === 'collected'),
    netShare: december ? null : netShareOf(inYear).share,
    months,
    withDecember: !!december,
  };
}

/** The branches that must add up to the gross (everything but the benefits). */
export const payslipBranches = (flow: GrossFlow) => flow.branches.filter((b) => b.kind !== 'benefit');
export const benefitBranches = (flow: GrossFlow) => flow.branches.filter((b) => b.kind === 'benefit');
