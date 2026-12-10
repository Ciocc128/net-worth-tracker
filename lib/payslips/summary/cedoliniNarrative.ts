/**
 * The words of the Cedolini tab (doc/buste-paga/README.md § 11.3, D-BP21): the verdict, the three cells under it and the
 * notices (RF-27). Pure: amounts come in EUROS from `buildExplodedYear`, never recomputed here.
 */
import type { NetShare } from './netShare';
import type { PageVerdictModel } from '@/lib/utils/narrative';
import type { Payslip, PayslipSettings } from '@/types/payslip';
import { findMissingExpected } from '../expectedLines';
import { PAYSLIP_CATEGORIES } from '../categories';
import { eur, MONTH_NAMES, periodLabel } from '../payslipNarrative';
import type { ExplodedRow, ExplodedTotals } from './exploded';

const monthName = (period: string) => MONTH_NAMES[Number(period.slice(5, 7)) - 1] ?? period;
const pct1 = (n: number) => `${n.toFixed(1).replace('.', ',')}%`;

export const EMPTY_VERDICT: PageVerdictModel = {
  headline: 'Nessun cedolino caricato.',
  tone: 'neutral',
  sentence: [
    {
      text: 'Carica un PDF: lo leggo sul tuo dispositivo, ti mostro che cosa è stato trattenuto mese per mese e controllo che i conti tornino.',
    },
  ],
};

/**
 * «A novembre ti sono arrivati X; da marzo Y netti su Z lordi.» The gross is the Lordo column (the retribuzione,
 * without the further deduction): the same figure the table's total shows. The share of net over gross is NOT in the
 * sentence (its base differs from these two totals): it is the strip's and «Aliquote»'s, one definition (`netShare.ts`, «netto su lordo dello stipendio»).
 */
export function buildCedoliniVerdict(rows: readonly ExplodedRow[], totals: ExplodedTotals): PageVerdictModel {
  if (rows.length === 0) return EMPTY_VERDICT;
  const last = rows[rows.length - 1];
  const first = rows[0];
  const since = rows.length === 1 ? `Nel mese` : `Da ${monthName(first.period)}`;
  return {
    headline: `A ${monthName(last.period)} ti sono arrivati ${eur(last.collected)}.`,
    tone: 'neutral',
    sentence: [
      { text: `${since} ` },
      { text: eur(totals.collected), mono: true },
      { text: ' netti su ' },
      { text: eur(totals.gross), mono: true },
      { text: ' lordi.', binding: true },
    ],
  };
}

export interface CedoliniStripCell {
  label: string;
  value: string;
}

export function buildCedoliniStrip(rows: readonly ExplodedRow[], totals: ExplodedTotals, netShare: NetShare): CedoliniStripCell[] {
  if (rows.length === 0) return [];
  const last = rows[rows.length - 1];
  return [
    { label: `Netto di ${monthName(last.period)}`, value: eur(last.collected) },
    { label: `Netto da ${monthName(rows[0].period)}`, value: eur(totals.collected) },
    { label: 'Netto su lordo dello stipendio', value: netShare.share === null ? '—' : pct1(netShare.share) },
  ];
}

export interface PayslipNotice {
  id: string;
  text: string;
}

const listIt = (items: string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`);

/** The notices of RF-27: a missing month, an incapacity, a failed check, a line without a category, an expected line that is absent. */
export function buildPayslipNotices(payslips: readonly Payslip[], expectedLines?: PayslipSettings['expectedLines']): PayslipNotice[] {
  const notices: PayslipNotice[] = [];

  const byEmployerYear = new Map<string, Payslip[]>();
  for (const p of payslips) {
    const key = `${p.employerId}|${p.period.slice(0, 4)}`;
    (byEmployerYear.get(key) ?? byEmployerYear.set(key, []).get(key)!).push(p);
  }
  for (const [key, list] of byEmployerYear) {
    const months = new Set(list.map((p) => Number(p.period.slice(5, 7))));
    const lo = Math.min(...months);
    const hi = Math.max(...months);
    const missing: string[] = [];
    for (let m = lo; m <= hi; m++) if (!months.has(m)) missing.push(MONTH_NAMES[m - 1]);
    if (missing.length > 0) notices.push({ id: `missing:${key}`, text: `Mancano i cedolini di ${listIt(missing)}.` });
  }

  for (const p of payslips) {
    const label = MONTH_NAMES[Number(p.period.slice(5, 7)) - 1];
    const cap = label.charAt(0).toUpperCase() + label.slice(1);
    if (p.totals.netIncapacity > 0) {
      notices.push({
        id: `incapacity:${p.id}`,
        text: `${cap}: le trattenute hanno superato le competenze; il netto è ${eur(p.totals.netPay)} e ${eur(p.totals.netIncapacity)} sono stati addebitati sul conto.`,
      });
    }
    const failed = p.checks.filter((c) => !c.ok);
    if (failed.length > 0) {
      notices.push({
        id: `checks:${p.id}`,
        text: `${cap}: ${failed.length === 1 ? 'una quadratura non torna' : `${failed.length} quadrature non tornano`} (${failed.map((c) => c.id).join(', ')}). Apri il cedolino per vedere quali.`,
      });
    }
    const unclassified = p.lines.filter((l) => l.category === 'unclassified').map((l) => l.code);
    if (unclassified.length > 0) {
      notices.push({
        id: `unclassified:${p.id}`,
        text: `${cap}: ${unclassified.length === 1 ? 'la voce' : 'le voci'} ${listIt([...new Set(unclassified)])} ${unclassified.length === 1 ? 'non è classificata' : 'non sono classificate'}. Apri il cedolino per scegliere ${unclassified.length === 1 ? 'la categoria' : 'le categorie'}.`,
      });
    }
  }
  // D-BP38: a line the user expects and the payslip lacks (only the years shown: the caller passes those payslips).
  const years = new Set(payslips.map((p) => Number(p.period.slice(0, 4))));
  for (const m of findMissingExpected(payslips, expectedLines)) {
    if (!years.has(m.year)) continue;
    const names = m.months.map((n) => MONTH_NAMES[n - 1]);
    notices.push({ id: `expected:${m.id}`, text: `Voce attesa assente: «${m.label}» manca ${names.length === 1 ? 'nel cedolino di' : 'nei cedolini di'} ${listIt(names)}.` });
  }
  return notices;
}

export { periodLabel, PAYSLIP_CATEGORIES };
