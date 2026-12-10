/**
 * The equity plan (doc/buste-paga/README.md § 16.4 R2, § 18 P1/P4, D-BP30, D-BP32, D-PA1): the payslip of the plan's month
 * carries the assigned taxable value (`equityPlanTaxable`, 923D on Intesa), the exempt share (`equityPlanExempt`, 9252,
 * figurative) and the taxes it withheld (`equityPlanTax`, 9260); the person adds the Sell to Cover refund by hand
 * (`Payslip.offPayslip`). Then:
 *   - assigned     = taxable + exempt;
 *   - the payslip withholds the plan's taxes and the refund covers them: they count ONCE, in the net on the payslip;
 *   - cash balance = refund − taxes withheld (what the month gave in cash against what the payslip took);
 *   - remaining    = assigned − the refund inside the assigned value (the sold shares are inside it, D-BP32), never below
 *     zero; with `soldSharesOutsideAssigned` (PA10) the refund is a source of its own and remaining = assigned;
 *   - collected in the month = collected on the payslip + refund (the Esploso's «Fuori busta» column).
 * No value of shares or certificates is derived: the payslip does not carry it (D-PA2). Pure, whole cents (D-BP10); never
 * stored (D-BP9).
 */
import type { OffPayslipEntry, Payslip, PayslipCategoryId } from '@/types/payslip';
import { toCents } from '../italianNumber';

export interface EquityPlanCents {
  taxable: number;
  exempt: number;
  /** taxable + exempt. */
  assigned: number;
  taxes: number;
  /** The Sell to Cover refund typed on the payslip. */
  refund: number;
  /** PA10: the part of `refund` that is a source of its own (the sold shares were not inside the assigned value). */
  separateRefund: number;
  /** refund − taxes withheld: the month's cash against what the payslip took (negative = the payslip took more). */
  cashBalance: number;
  /** What stays in the plan at the assignment value: assigned − the refund inside it; never below zero. */
  remaining: number;
  /** Cents by which the refund exceeds the assigned value when the sold shares are inside: a typing error to point out. */
  overRefund: number;
}

const sumCategory = (p: Payslip, category: PayslipCategoryId) =>
  p.lines.filter((l) => l.category === category && l.amount !== undefined).reduce((s, l) => s + toCents(l.amount ?? 0), 0);

/** The Sell to Cover refund of a payslip, in cents. */
export function offPayslipCents(p: Pick<Payslip, 'offPayslip'>): number {
  return (p.offPayslip ?? []).reduce((s, e) => s + toCents(e.amount), 0);
}

export function sellToCoverRefund(p: Pick<Payslip, 'offPayslip'>): OffPayslipEntry | undefined {
  return (p.offPayslip ?? []).find((e) => e.kind === 'sellToCoverRefund');
}

/** True when the payslip carries an equity plan event (any of its three lines), or a refund was typed on it. */
export function hasEquityPlan(p: Payslip): boolean {
  return (
    p.lines.some((l) => l.amount !== undefined && (l.category === 'equityPlanTaxable' || l.category === 'equityPlanExempt' || l.category === 'equityPlanTax')) ||
    offPayslipCents(p) !== 0
  );
}

/** The plan event of one payslip in cents. */
export function equityPlanOf(p: Payslip): EquityPlanCents {
  const taxable = sumCategory(p, 'equityPlanTaxable');
  const exempt = sumCategory(p, 'equityPlanExempt');
  const taxes = sumCategory(p, 'equityPlanTax');
  const refund = offPayslipCents(p);
  const separateRefund = sellToCoverRefund(p)?.soldSharesOutsideAssigned === true ? refund : 0;
  const assigned = taxable + exempt;
  const rawRemaining = assigned - (refund - separateRefund);
  return {
    taxable,
    exempt,
    assigned,
    taxes,
    refund,
    separateRefund,
    cashBalance: refund - taxes,
    remaining: Math.max(0, rawRemaining),
    overRefund: Math.max(0, -rawRemaining),
  };
}

/** Several payslips' plan events summed (a year, a month with a supplementary payslip). */
export function sumEquityPlans(list: readonly Payslip[]): EquityPlanCents {
  const zero: EquityPlanCents = { taxable: 0, exempt: 0, assigned: 0, taxes: 0, refund: 0, separateRefund: 0, cashBalance: 0, remaining: 0, overRefund: 0 };
  return list.map(equityPlanOf).reduce(
    (a, b) => ({
      taxable: a.taxable + b.taxable,
      exempt: a.exempt + b.exempt,
      assigned: a.assigned + b.assigned,
      taxes: a.taxes + b.taxes,
      refund: a.refund + b.refund,
      separateRefund: a.separateRefund + b.separateRefund,
      cashBalance: a.cashBalance + b.cashBalance,
      remaining: a.remaining + b.remaining,
      overRefund: a.overRefund + b.overRefund,
    }),
    zero,
  );
}

/**
 * The payslip's `offPayslip` with the Sell to Cover refund replaced (or removed with an amount of 0 or none). Other kinds,
 * when there are any, stay as they are. Returns `[]` rather than undefined so that the write clears a removed refund.
 */
export function withSellToCoverRefund(
  current: readonly OffPayslipEntry[] | undefined,
  refund: { amount: number | null; date?: string; soldSharesOutsideAssigned?: boolean },
): OffPayslipEntry[] {
  const others = (current ?? []).filter((e) => e.kind !== 'sellToCoverRefund');
  if (refund.amount === null || toCents(refund.amount) === 0) return others;
  const entry: OffPayslipEntry = { kind: 'sellToCoverRefund', amount: toCents(refund.amount) / 100 };
  if (refund.date) entry.date = refund.date;
  if (refund.soldSharesOutsideAssigned) entry.soldSharesOutsideAssigned = true;
  return [...others, entry];
}
