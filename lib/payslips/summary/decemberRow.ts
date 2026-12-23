/**
 * The Esploso's «Dicembre (stima)» row and «Totale anno» (doc/buste-paga/README.md § 11.3 RF-20, D-BP38): December as the
 * engine sees it (`estimatedDecemberFlow`, the same figures as «Con dicembre (stima)» of Dove va il lordo), laid out in the
 * Esploso's columns, and the year's total with it. The row adds up like the others (Lordo − INPS − Cassa e altre − IRPEF −
 * Addizionali = Incassato); the net is `estimate.decemberNet` to the cent.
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
  /** D-BP82: the conguaglio inside the row's IRPEF (engine sign). */
  conguaglio?: number;
  /** The year: the payslips read plus the estimated December. */
  yearTotals: DecemberTotals;
}

export function buildDecemberView(totals: ExplodedTotals, december: December): DecemberView {
  const f = estimatedDecemberFlow(december.last, december.estimate);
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
  return { row, yearTotals, conguaglio: december.estimate.conguaglio };
}

/**
 * U7 (R8): the IRPEF cell of the estimated December, said from the person's side (D-BP21 a; the engine says «+ = withheld»).
 * The cell is December's whole IRPEF. With the estimate's conguaglio apart (D-BP82) it is named inside it: «−1.200,00 · di cui
 * conguaglio −800,00»; a cell that is zero because the conguaglio offsets the month still says so. A conguaglio of zero is not
 * named: the plain figure is all IRPEF of the month. Without `conguaglio` (an older estimate) the whole cell is the settlement.
 */
export function describeDecemberIrpef(netTax: number | null, conguaglio?: number): { text: string; favour: boolean } | null {
  if (netTax === null) return null;
  const amount = (n: number) => new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' }).format(Math.abs(toCents(n)) / 100);
  const signed = (n: number) => (toCents(n) === 0 ? amount(0) : `${n > 0 ? '−' : '+'}${amount(n)}`);
  if (conguaglio !== undefined) {
    if (toCents(conguaglio) === 0) return null;
    return { text: `${signed(netTax)} · di cui conguaglio ${signed(conguaglio)}`, favour: conguaglio < 0 };
  }
  if (toCents(netTax) === 0) return null;
  return netTax < 0 ? { text: `+${amount(netTax)} · conguaglio a tuo favore`, favour: true } : { text: `−${amount(netTax)} · conguaglio da pagare`, favour: false };
}

/**
 * § 21.5 R13: the thin row under the real December of the Esploso: the conguaglio alone (row C, plus the further deduction's own
 * conguaglio when there is one) and the November estimate of the same figure (D-BP82), both from the person's side (D-BP21 a):
 * «di cui conguaglio +430,00 € a tuo favore (riga C del cedolino) · conguaglio stimato a novembre +800,00 € a tuo favore».
 * A December that printed no conguaglio has no such row.
 */
export function describeDecemberSettlement(
  actual: { settlement: number; furtherSettlement: number; hasConguaglio: boolean },
  estimatedDecember: number | null,
  estimatedConguaglio?: number,
): { text: string; favour: boolean } | null {
  if (!actual.hasConguaglio) return null;
  const fmt = (n: number) => new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' }).format(n);
  const side = (favour: number) => {
    const c = toCents(favour);
    if (c === 0) return `${fmt(0)}\u00a0€`;
    return `${c > 0 ? '+' : '−'}${fmt(Math.abs(c) / 100)}\u00a0€ ${c > 0 ? 'a tuo favore' : 'da pagare'}`;
  };
  const favour = -actual.settlement;
  const where = toCents(actual.furtherSettlement) !== 0 ? 'riga C e conguaglio dell’ulteriore detrazione' : 'riga C del cedolino';
  const estimate =
    estimatedConguaglio !== undefined
      ? ` · conguaglio stimato a novembre ${side(-estimatedConguaglio)}`
      : estimatedDecember === null
        ? ''
        : ` · IRPEF di dicembre stimata a novembre ${side(-estimatedDecember)}`;
  return { text: `di cui conguaglio ${side(favour)} (${where})${estimate}`, favour: toCents(favour) > 0 };
}
