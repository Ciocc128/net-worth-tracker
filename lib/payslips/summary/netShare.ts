/**
 * «Netto su lordo dello stipendio»: ONE definition for the whole page (doc/buste-paga/README.md D-BP28, with D-BP29 and
 * D-BP35 of 09/12/2026) — of 100 € of retribuzione, how many reach the account in an ordinary month.
 *   numerator   the salary's net: what was collected (the further deduction is in it: it lowers the IRPEF) WITHOUT the
 *               settlements and the one-offs (row C, the equity plan's withheld tax — the plan pays it, not the salary —,
 *               the thirteenth and the one-off earnings): the month's own net (`buildNetByMonth`'s «ordinary»);
 *   denominator the retribuzione: the Esploso's Lordo, WITHOUT the further deduction (D-BP29: it is a deduction from the
 *               tax, not pay) and without the one-off earnings; never the employer's benefits, which pass beside the payslip.
 * The strip, «Aliquote» and «Dove va il lordo» all quote this figure.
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
  // The Sell to Cover refund (`offPayslip`) is the plan's cash, not the salary's: it comes off too.
  return e.collected - e.offPayslip + e.oneOff + toCents(p.fiscal.C?.netTax ?? 0) - oneOffEarningsCents(p);
}

export function ordinaryGrossCents(p: Payslip): number {
  const e = explodePayslip(p);
  return e.gross - oneOffEarningsCents(p);
}

export function netShareOf(list: readonly Payslip[]): NetShare {
  const net = list.reduce((s, p) => s + ordinaryNetCents(p), 0);
  const gross = list.reduce((s, p) => s + ordinaryGrossCents(p), 0);
  return { net: net / 100, gross: gross / 100, share: gross > 0 ? (net / gross) * 100 : null };
}
