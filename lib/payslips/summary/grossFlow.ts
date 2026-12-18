/**
 * «Dove va il lordo» (doc/buste-paga/README.md § 11.3, D-BP22, D-BP29, D-BP30): where every euro went, from up to FOUR
 * sources on the left, each adding up to the cent on its own (a test holds it):
 *   1. the gross (the retribuzione, the Esploso's Lordo, D-BP29) → the net on the payslip + the plan's taxes (the payslip
 *      withholds them, D-PA1) + IRPEF + surtaxes + INPS + health fund (yours) + other deductions;
 *   2. the equity plan (assigned = taxable + exempt) → the Sell to Cover cash (the refund inside the assigned value) + what
 *      stays in the plan (assigned − refund, «valore all'assegnazione»); no taxes here (D-PA1, D-PA9);
 *   3. the Sell to Cover refund as a source of its own, only when the sold shares are NOT inside the assigned value (PA10,
 *      D-BP32), or for the part of a refund that exceeds the assigned value (a typing error the dialog points out);
 *   4. what the employer put beside the payslip (§ 16.4 R4, D-BP33): pension fund, health fund, meal vouchers, the taxable
 *      policy premiums (`taxableBenefit`, figurative: 4PA0 on Intesa) and the TFR accrued in the month («stipendio
 *      differito»). The plan's net value is a benefit too, but here it is already source 2 and the salary's taxes: never counted twice.
 * Every branch of source 1 is derived from the Esploso's own columns (`explodePayslip`), and the two that cannot be read
 * directly are split out of one residual, so nothing can drift:
 *   gross = (collected − refund + plan taxes) + IRPEF + surtaxes + INPS + health fund (yours) + other deductions.
 *
 * «Con dicembre (stima)» adds December from the engine (§ 9.5): salary and the thirteenth, INPS on both, the funds of the
 * last month, the IRPEF of December with the settlement (`estimate.december`) and the surtax installments of the last payslip.
 * The employer's pension contribution and the TFR grow on the thirteenth too (R4): each is the rate observed on the last
 * payslip (`pensionFund.employer / pensionFund.taxable`, `tfr.month / tfr.taxable`) × (salary + thirteenth); a payslip
 * without the base keeps the last month's figure. Health fund and meal vouchers are the last month's; no policy premium.
 * The net of December is the RESIDUAL of those, in cents, so the sum holds; it differs from `estimate.decemberNet` by at most
 * a cent of rounding. December has no plan.
 */
import type { Payslip } from '@/types/payslip';
import { lineAmount, toCents } from '../italianNumber';
import type { SettlementEstimate } from '../tax/settlement';
import { equityPlanOf } from './equityPlan';
import { explodePayslip } from './exploded';
import { netShareOf } from './netShare';

export type FlowSourceId = 'salary' | 'plan' | 'refund' | 'benefits';

export type FlowBranchId =
  | 'salaryNet'
  | 'planTaxes'
  | 'irpef'
  | 'surtaxes'
  | 'inps'
  | 'healthYours'
  | 'otherDeductions'
  | 'planCash'
  | 'planRemaining'
  | 'refundCash'
  | 'mealVouchers'
  | 'pensionEmployer'
  | 'healthEmployer'
  | 'policyPremiums'
  | 'tfr';

export type FlowKind = 'in' | 'shares' | 'tax' | 'contribution' | 'benefit';

export interface FlowBranch {
  id: FlowBranchId;
  source: FlowSourceId;
  label: string;
  kind: FlowKind;
  /** Euros. Can be negative only when the period's collected net is (an account debited more than it earned). */
  amount: number;
  /** Share of its source in percent: the gross for the salary's branches, the assigned value for the plan's, the source's total for the rest; null on an empty source. */
  share: number | null;
  /** A short note under the label («valore all'assegnazione»), when the branch needs one (D-PA9). */
  note?: string;
}

export interface FlowSource {
  id: FlowSourceId;
  label: string;
  note: string;
  /** Euros: the sum of its branches, to the cent. */
  amount: number;
}

export interface GrossFlow {
  /** The retribuzione: the Esploso's Lordo, without the further deduction (D-BP29). */
  gross: number;
  /** «Netto dello stipendio» in euros: the net on the payslips + the plan's taxes (the page's one salary net, D-BP35, R6). */
  salaryNet: number;
  /** Everything the employer put beside the payslip. */
  benefitsTotal: number;
  /** The sources with something in them, in the order of the left column; the salary always. */
  sources: FlowSource[];
  branches: FlowBranch[];
  /** «Netto su lordo dello stipendio» of the payslips read (`netShare.ts`, D-BP28): the page's one figure; null with the estimated December in. */
  netShare: number | null;
  /** Months counted; `withDecember` says the estimated December is in. */
  months: number;
  withDecember: boolean;
}

const BRANCHES: Record<FlowBranchId, { label: string; kind: FlowKind; source: FlowSourceId }> = {
  salaryNet: { label: 'Netto in busta', kind: 'in', source: 'salary' },
  planTaxes: { label: 'Imposte del piano', kind: 'tax', source: 'salary' },
  irpef: { label: 'IRPEF', kind: 'tax', source: 'salary' },
  surtaxes: { label: 'Addizionali', kind: 'tax', source: 'salary' },
  inps: { label: 'Contributi INPS', kind: 'contribution', source: 'salary' },
  healthYours: { label: 'Fondo sanitario integrativo – tua quota', kind: 'contribution', source: 'salary' },
  otherDeductions: { label: 'Altre trattenute', kind: 'contribution', source: 'salary' },
  planCash: { label: 'Contanti dal Sell to Cover', kind: 'in', source: 'plan' },
  planRemaining: { label: 'Resta nel piano', kind: 'shares', source: 'plan' },
  refundCash: { label: 'Rimborso Sell to Cover', kind: 'in', source: 'refund' },
  mealVouchers: { label: 'Buoni pasto', kind: 'benefit', source: 'benefits' },
  pensionEmployer: { label: 'Fondo pensione (azienda)', kind: 'benefit', source: 'benefits' },
  healthEmployer: { label: 'Fondo sanitario integrativo – quota azienda', kind: 'benefit', source: 'benefits' },
  policyPremiums: { label: 'Premi polizza', kind: 'benefit', source: 'benefits' },
  tfr: { label: 'TFR maturato', kind: 'benefit', source: 'benefits' },
};

const SOURCES: Record<FlowSourceId, { label: string; note: string }> = {
  salary: { label: 'Lordo', note: 'la retribuzione' },
  plan: { label: 'Piano azionario', note: 'il valore assegnato' },
  refund: { label: 'Rimborso', note: 'fuori dal valore assegnato' },
  benefits: { label: 'Benefit dell’azienda', note: 'fuori dalla busta' },
};

/** Meal vouchers of a payslip: quantity × unit amount of the `mealVouchers` lines (they carry no amount). */
export function mealVouchersCents(p: Payslip): number {
  return p.lines
    .filter((l) => l.category === 'mealVouchers' && l.quantity !== undefined && l.unitAmount !== undefined)
    .reduce((s, l) => s + Math.round((l.quantity ?? 0) * (l.unitAmount ?? 0) * 100), 0);
}

const employerFundCents = (p: Payslip) => toCents(p.pensionFund?.employer ?? 0);
/** The fund's employer share, plus the December integration (6CA6, printed negative: `lineAmount` turns it into a benefit). */
const employerHealthCents = (p: Payslip) =>
  toCents(p.healthFund?.employer ?? 0) +
  p.lines.filter((l) => l.category === 'healthFundEmployer').reduce((s, l) => s + toCents(lineAmount(l)), 0);
const tfrCents = (p: Payslip) => toCents(p.tfr?.month ?? 0);

/** Taxable policy premiums paid by the employer (`taxableBenefit`, figurative column: never inside the gross). */
export function policyPremiumsCents(p: Payslip): number {
  return p.lines
    .filter((l) => l.category === 'taxableBenefit' && l.column === 'figurative' && l.amount !== undefined)
    .reduce((s, l) => s + toCents(l.amount ?? 0), 0);
}

/**
 * A figure of the last payslip carried onto December's base (salary + thirteenth) at the rate observed on that payslip:
 * `amount / base × decemberBase`. Without a base to observe the rate on, the last month's amount as it is.
 */
function onDecemberBase(amount: number | undefined, base: number | undefined, decemberBaseCents: number): number {
  const a = toCents(amount ?? 0);
  const b = toCents(base ?? 0);
  if (a === 0) return 0;
  if (b <= 0) return a;
  return Math.round((a * decemberBaseCents) / b);
}

/** One payslip's branches in cents. The residual of the funds is split without ever going below zero. */
function flowOfPayslip(p: Payslip) {
  const e = explodePayslip(p);
  const plan = equityPlanOf(p);
  const fundsAndOther = Math.max(0, e.fundsAndOther);
  const healthYours = Math.min(fundsAndOther, Math.max(0, toCents(p.healthFund?.employee ?? 0)));
  // A negative residual (never seen) is kept in «altre trattenute» so that the sum still holds.
  const other = e.fundsAndOther - healthYours;
  // A refund larger than the assigned value cannot come out of the plan: the excess is shown as a source of its own.
  const insideRefund = plan.refund - plan.separateRefund - plan.overRefund;
  return {
    gross: e.gross,
    // What the payslip paid, without the refund (D-PA1): the plan's taxes are their own branch beside it.
    salaryNet: e.collected - e.offPayslip,
    irpef: e.netTax,
    surtaxes: e.surtaxes,
    inps: e.inps,
    healthYours,
    otherDeductions: other,
    // The plan's taxes as the Esploso withholds them (`oneOff` = the `equityPlanTax` deduction lines): the payslip's.
    planTaxes: e.oneOff,
    planCash: insideRefund,
    planRemaining: plan.remaining,
    refundCash: plan.separateRefund + plan.overRefund,
    mealVouchers: mealVouchersCents(p),
    pensionEmployer: employerFundCents(p),
    healthEmployer: employerHealthCents(p),
    policyPremiums: policyPremiumsCents(p),
    tfr: tfrCents(p),
  };
}

type Cents = ReturnType<typeof flowOfPayslip>;

const ZERO: Cents = {
  gross: 0,
  salaryNet: 0,
  irpef: 0,
  surtaxes: 0,
  inps: 0,
  healthYours: 0,
  otherDeductions: 0,
  planTaxes: 0,
  planCash: 0,
  planRemaining: 0,
  refundCash: 0,
  mealVouchers: 0,
  pensionEmployer: 0,
  healthEmployer: 0,
  policyPremiums: 0,
  tfr: 0,
};

const add = (a: Cents, b: Cents): Cents => Object.fromEntries((Object.keys(a) as (keyof Cents)[]).map((k) => [k, a[k] + b[k]])) as Cents;

/** December as the engine sees it, in cents. */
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
  const salaryNet = gross - inps - funds - irpef - surtaxes;
  return {
    ...ZERO,
    gross,
    salaryNet,
    irpef,
    surtaxes,
    inps,
    healthYours,
    otherDeductions: funds - healthYours,
    mealVouchers: mealVouchersCents(last),
    pensionEmployer: onDecemberBase(last.pensionFund?.employer, last.pensionFund?.taxable, gross),
    healthEmployer: employerHealthCents(last),
    tfr: onDecemberBase(last.tfr?.month, last.tfr?.taxable, gross),
  };
}

export interface December {
  last: Payslip;
  estimate: SettlementEstimate;
  inpsRate: number;
  monthlySalary: number;
}

const ORDER: FlowBranchId[] = [
  'salaryNet',
  'planTaxes',
  'irpef',
  'surtaxes',
  'inps',
  'healthYours',
  'otherDeductions',
  'planCash',
  'planRemaining',
  'refundCash',
  'mealVouchers',
  'pensionEmployer',
  'healthEmployer',
  'policyPremiums',
  'tfr',
];

export function buildGrossFlow(payslips: readonly Payslip[], year: number, december?: December): GrossFlow {
  const inYear = payslips.filter((p) => p.period.startsWith(`${year}-`));
  let total = inYear.reduce((acc, p) => add(acc, flowOfPayslip(p)), ZERO);
  const months = new Set(inYear.map((p) => p.period)).size;
  if (december) {
    total = add(total, estimatedDecemberFlow(december.last, december.estimate, december.inpsRate, december.monthlySalary));
  }
  const sourceCents: Record<FlowSourceId, number> = { salary: 0, plan: 0, refund: 0, benefits: 0 };
  for (const id of ORDER) sourceCents[BRANCHES[id].source] += total[id];
  const hasPlan = total.planTaxes !== 0 || total.planCash !== 0 || total.planRemaining !== 0;
  // The share of a branch is on its source: the gross for the salary, the assigned value for the plan, the source's total for the others (D-PA5).
  const shareBase = (source: FlowSourceId) => (source === 'salary' ? total.gross : sourceCents[source]);
  const branches: FlowBranch[] = ORDER.map((id) => {
    const meta = BRANCHES[id];
    const cents = total[id];
    const base = shareBase(meta.source);
    return {
      id,
      ...meta,
      // Without a plan the salary's net is simply what arrived: the label says so.
      label: id === 'salaryNet' && !hasPlan ? 'Netto incassato' : meta.label,
      ...(id === 'planRemaining' ? { note: 'valore all’assegnazione' } : {}),
      amount: cents / 100,
      share: base > 0 ? (cents / base) * 100 : null,
    };
  }).filter((b) => {
    // The three benefits of D-BP22 always show; the policy premiums and the TFR only when there are any.
    if (b.source === 'benefits') return b.id === 'policyPremiums' || b.id === 'tfr' ? toCents(b.amount) !== 0 : true;
    if (b.id === 'salaryNet') return true;
    if (b.source === 'plan') return hasPlan && (b.id !== 'planCash' || toCents(b.amount) !== 0);
    if (b.id === 'planTaxes') return toCents(b.amount) !== 0;
    return toCents(b.amount) !== 0;
  });
  const sources: FlowSource[] = (['salary', 'plan', 'refund', 'benefits'] as const)
    .filter((id) => id === 'salary' || (id === 'plan' ? hasPlan : sourceCents[id] !== 0))
    .map((id) => ({ id, ...SOURCES[id], amount: sourceCents[id] / 100 }));
  return {
    gross: total.gross / 100,
    salaryNet: (total.salaryNet + total.planTaxes) / 100,
    benefitsTotal: sourceCents.benefits / 100,
    sources,
    branches,
    netShare: december ? null : netShareOf(inYear).share,
    months,
    withDecember: !!december,
  };
}

/** The branches of one source (the salary's add up to the gross). */
export const sourceBranches = (flow: GrossFlow, source: FlowSourceId) => flow.branches.filter((b) => b.source === source);
/** The branches that must add up to the gross (the salary's). */
export const payslipBranches = (flow: GrossFlow) => sourceBranches(flow, 'salary');
export const benefitBranches = (flow: GrossFlow) => sourceBranches(flow, 'benefits');
