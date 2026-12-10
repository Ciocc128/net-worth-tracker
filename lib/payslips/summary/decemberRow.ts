/**
 * The Esploso's «Dicembre (stima)» row and «Totale anno» (doc/buste-paga/README.md § 11.3 RF-20, D-BP38): December as the
 * engine sees it (`estimatedDecemberFlow`, the same figures as «Con dicembre (stima)» of Dove va il lordo), laid out in the
 * Esploso's columns, and the year's total with it. The row adds up like the others (Lordo − INPS − Cassa e altre − IRPEF −
 * Addizionali = Incassato); the net is the residual of the flow, so it can differ from `estimate.decemberNet` by a cent.
 * The IRPEF lorda and the deductions of December are not estimated separately: they stay out (`null`) and the totals of
 * those two columns with December are not given either, rather than a sum with a hole in it.
 */
import { toCents } from '../italianNumber';
import { estimatedDecemberFlow, type December } from './grossFlow';
import type { ExplodedTotals } from './exploded';

/** `null` = not estimated (shown as «—»). */
export type DecemberTotals = { [K in keyof ExplodedTotals]: ExplodedTotals[K] | null };

export interface DecemberView {
  /** The estimated December, in euros. */
  row: DecemberTotals;
  /** The year: the payslips read plus the estimated December. */
  yearTotals: DecemberTotals;
}

export function buildDecemberView(totals: ExplodedTotals, december: December): DecemberView {
  const f = estimatedDecemberFlow(december.last, december.estimate, december.inpsRate, december.monthlySalary);
  const euros = (c: number) => c / 100;
  const row: DecemberTotals = {
    gross: euros(f.gross),
    further: null,
    inps: euros(f.inps),
    fundsAndOther: euros(f.healthYours + f.otherDeductions),
    grossTax: null,
    deductions: null,
    netTax: euros(f.irpef),
    surtaxes: euros(f.surtaxes),
    oneOff: 0,
    net: euros(f.salaryNet),
    offPayslip: 0,
    collected: euros(f.salaryNet),
  };
  const sum = (k: keyof ExplodedTotals) => (row[k] === null ? null : (toCents(totals[k]) + toCents(row[k] as number)) / 100);
  const yearTotals = Object.fromEntries((Object.keys(totals) as (keyof ExplodedTotals)[]).map((k) => [k, sum(k)])) as DecemberTotals;
  return { row, yearTotals };
}

/**
 * U7 (R8): the IRPEF cell of the estimated December. The engine says «+ = withheld» and December's figure is the ordinary
 * IRPEF PLUS the settlement; the page says it from the person's side (D-BP21 a): a refund is «+1.385,32 · conguaglio a tuo
 * favore» (positive green), what is owed «−X · conguaglio da pagare» (the ink). A zero says nothing.
 */
export function describeDecemberIrpef(netTax: number | null): { text: string; favour: boolean } | null {
  if (netTax === null || toCents(netTax) === 0) return null;
  const cents = Math.abs(toCents(netTax));
  const amount = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' }).format(cents / 100);
  return netTax < 0 ? { text: `+${amount} · conguaglio a tuo favore`, favour: true } : { text: `−${amount} · conguaglio da pagare`, favour: false };
}
