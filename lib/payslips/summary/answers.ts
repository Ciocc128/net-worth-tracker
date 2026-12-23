/**
 * What a closed row says on a phone (doc/buste-paga/README.md § 17.5 U6, R7, AF6): the ANSWER of the tile, not its label.
 * Pure: every figure arrives already computed by the tile's own builder. Whole euros, the Italian grouping (D-BU13), the
 * typographic minus (The Comma Rule).
 */
import { toCents } from '../italianNumber';
import { MONTH_NAMES, wholeEuro } from '../payslipNarrative';
import type { SurtaxResult } from '../tax/surtaxes';
import type { CascadeStep, NetMonth } from './history';

const MINUS = '−';
const pct1 = (n: number) => `${n.toFixed(1).replace('.', ',')}%`;
const euros = (n: number) => wholeEuro(n).replace('-', MINUS);
/** A number in whole euros without the sign: «2.500». */
const plainWhole = (n: number) => wholeEuro(n).replace(/ €$/, '').replace('-', MINUS);
const monthOf = (period: string) => MONTH_NAMES[Number(period.slice(5, 7)) - 1] ?? period;

/** Dove va il lordo: «il 72,6% ti arriva» (netto su lordo dello stipendio), or the old gross line when there is no share. */
export function answerGrossFlow(netShare: number | null, gross: number): string {
  return netShare === null ? `${euros(gross)} in busta` : `il ${pct1(netShare)} ti arriva`;
}

/** Cascata del mese: «1.814 € su 2.500 a novembre» (what arrived, and the month's gross). */
export function answerCascade(steps: readonly CascadeStep[], period: string): string | undefined {
  const gross = steps.find((s) => s.id === 'gross');
  const net = steps.find((s) => s.id === 'net');
  if (!gross || !net) return undefined;
  return `${euros(net.amount)} su ${plainWhole(gross.amount)} a ${monthOf(period)}`;
}

/** Cumulati: «13.834 € incassati». */
export const answerCumulative = (collected: number) => `${euros(collected)} incassati`;

/** The median of a list, in cents: the middle value, or the mean of the two middle ones. */
function median(values: readonly number[]): number {
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 === 1 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

/**
 * Netto mese per mese, on the Incassato view. A month is «different» when it is more than 20% away from the median; the
 * typical figure is the mean of the others, in whole euros (K5: July −683 against eight months of 1.786,89…1.836,42, whose mean
 * is 1.814,54 → «~1.815 €», while their median is 1.814). One month away: «luglio −683 €, gli altri ~1.815 €»; several:
 * «~1.815 € al mese, 2 mesi diversi»; none: «~1.815 € al mese».
 */
export function answerNetByMonth(months: readonly NetMonth[]): string | undefined {
  if (months.length === 0) return undefined;
  const mid = median(months.map((m) => toCents(m.collected))) / 100;
  const away = months.filter((m) => Math.abs(m.collected - mid) > Math.abs(mid) * 0.2);
  const rest = months.filter((m) => !away.includes(m));
  const typical = `~${euros(rest.reduce((s, m) => s + m.collected, 0) / (rest.length || 1))}`;
  if (away.length === 0) return `${typical} al mese`;
  if (away.length === 1) return `${monthOf(away[0].period)} ${euros(away[0].collected)}, gli altri ${typical}`;
  return `${typical} al mese, ${away.length} mesi diversi`;
}

const round100 = (n: number) => Math.round(n / 100) * 100;

/** Reddito: what the payroll system sees, else the projection. */
export function answerIncome(impliedNow: number | null, income: number, real = false): string {
  if (real) return `reale ${euros(income)}`;
  return impliedNow !== null ? `il sistema paghe ti vede a ${euros(round100(impliedNow))}` : `proiettato ${euros(income)}`;
}

/** Marginale: «49,29 € su 100». */
export const answerMarginal = (kept: number) => `${new Intl.NumberFormat('it-IT', { useGrouping: 'always', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(kept)} € su 100`;

/** What the instalments of the year after add up to (balance and advance), in euros. */
export function surtaxesNextYearTotal(s: SurtaxResult): number | null {
  if (s.status !== 'ok') return null;
  return [...s.balanceInstallments, ...s.advanceInstallments].reduce((sum, r) => sum + toCents(r.amount), 0) / 100;
}

/** Addizionali: «824,58 € nel 2027» (with cents: it is a sum of instalments), or «serve la residenza». */
export function answerSurtaxes(s: SurtaxResult, year: number): string {
  const total = surtaxesNextYearTotal(s);
  if (total === null) return 'serve la residenza';
  return `${new Intl.NumberFormat('it-IT', { useGrouping: 'always', style: 'currency', currency: 'EUR' }).format(total)} nel ${year + 1}`;
}
