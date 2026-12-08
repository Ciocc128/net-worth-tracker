/**
 * «Netto su lordo»: ONE definition for the whole page (doc/buste-paga/README.md D-BP28, decided by Giorgio on 08/12/2026) —
 * of 100 € of gross, how many reach the account in an ordinary month.
 *   numerator   the net collected WITH the further deduction (it is money received) and WITHOUT the settlements and the
 *               one-offs (row C, the equity plan's withheld tax, the thirteenth and the one-off earnings): the month's own net
 *               (`buildNetByMonth`'s «ordinary»);
 *   denominator the gross of the payslip WITH the further deduction (the same money) and WITHOUT the one-off earnings; never
 *               the employer's benefits, which pass beside the payslip.
 * The verdict, the strip, «Aliquote» and «Dove va il lordo» all quote this figure.
 */
import type { Payslip } from '@/types/payslip';
import { toCents } from '../italianNumber';
import { explodePayslip } from './exploded';

export interface NetShare {
  /** Euros. */
  net: number;
  gross: number;
  /** Percent; null with no gross. */
  share: number | null;
}

export function oneOffEarningsCents(p: Payslip): number {
  return p.lines
    .filter((l) => l.column === 'earning' && l.amount !== undefined && (l.oneOff || l.category === 'thirteenth'))
    .reduce((s, l) => s + toCents(l.amount ?? 0), 0);
}

/** The ordinary net of one payslip in cents: what it collected, taking back the settlement and the plan's tax, less the one-off earnings. */
export function ordinaryNetCents(p: Payslip): number {
  const e = explodePayslip(p);
  return e.collected + e.oneOff + toCents(p.fiscal.C?.netTax ?? 0) - oneOffEarningsCents(p);
}

export function ordinaryGrossCents(p: Payslip): number {
  const e = explodePayslip(p);
  return e.gross + e.further - oneOffEarningsCents(p);
}

export function netShareOf(list: readonly Payslip[]): NetShare {
  const net = list.reduce((s, p) => s + ordinaryNetCents(p), 0);
  const gross = list.reduce((s, p) => s + ordinaryGrossCents(p), 0);
  return { net: net / 100, gross: gross / 100, share: gross > 0 ? (net / gross) * 100 : null };
}
