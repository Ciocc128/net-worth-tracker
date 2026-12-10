/**
 * The words of the Cedolini tab (doc/buste-paga/README.md § 11.3, D-BP21): the verdict, the three cells under it and the
 * notices (RF-27). Pure: amounts come in EUROS from `buildExplodedYear`, never recomputed here.
 */
import type { NarrativeSegment, PageVerdictModel } from '@/lib/utils/narrative';
import type { StripFigure } from '@/lib/utils/verdictStrip';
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

/** What the verdict and the strip quote besides the Esploso: the salary's net and its share of the gross (U1, D-BU4). */
export interface SalaryFigures {
  /** «Netto dello stipendio»: the `salaryNet` branch of «Dove va il lordo» (collected in the payslip + the plan's taxes, D-BP30). */
  net: number;
  /** «Netto su lordo dello stipendio» in percent (`netShare.ts`, D-BP28); null without a gross. */
  share: number | null;
  /** The Benefit tile's total; null without the tile. */
  benefits: number | null;
}

/**
 * U1 (D-BU4): three figures, three names, never one without its own. «A novembre ti sono arrivati X.» stays the title; the
 * sentence says what arrived since the first month (`incassato`, the Esploso's last column), what the salary yielded
 * (`netto dello stipendio`) over the Lordo column's total, and the share. Without a plan the two nets are the same figure and
 * the sentence says it once.
 */
export function buildCedoliniVerdict(rows: readonly ExplodedRow[], totals: ExplodedTotals, salary: SalaryFigures): PageVerdictModel {
  if (rows.length === 0) return EMPTY_VERDICT;
  const last = rows[rows.length - 1];
  const first = rows[0];
  const since = rows.length === 1 ? 'Nel mese' : `Da ${monthName(first.period)}`;
  const sameNet = Math.round(salary.net * 100) === Math.round(totals.collected * 100);
  const share: NarrativeSegment[] = salary.share === null ? [] : [{ text: ', il ' }, { text: pct1(salary.share), mono: true }];
  return {
    headline: `A ${monthName(last.period)} ti sono arrivati ${eur(last.collected)}.`,
    tone: 'neutral',
    sentence: sameNet
      ? [
          { text: `${since} hai incassato ` },
          { text: eur(totals.collected), mono: true },
          { text: ' netti su ' },
          { text: eur(totals.gross), mono: true },
          { text: ' lordi' },
          ...share,
          { text: '.', binding: true },
        ]
      : [
          { text: `${since} hai incassato ` },
          { text: eur(totals.collected), mono: true },
          { text: '; lo stipendio ha reso ' },
          { text: eur(salary.net), mono: true },
          { text: ' netti su ' },
          { text: eur(totals.gross), mono: true },
          { text: ' lordi' },
          ...share,
          { text: '.', binding: true },
        ],
  };
}

export const CEDOLINI_STRIP_SECTIONS = {
  collected: 'bustepaga-esploso',
  salary: 'bustepaga-lordo',
  share: 'bustepaga-aliquote',
  benefits: 'bustepaga-benefit',
} as const;

/** U2 (D-BU5): the four cells, read from the tiles' figures. Each opens the row that explains it; the first is THE tile. */
export function selectCedoliniStrip(rows: readonly ExplodedRow[], totals: ExplodedTotals, salary: SalaryFigures): StripFigure[] {
  if (rows.length === 0) return [];
  const cells: StripFigure[] = [
    { label: `Incassato da ${monthName(rows[0].period)}`, value: totals.collected, format: 'currency', decimals: 2, opens: CEDOLINI_STRIP_SECTIONS.collected },
    { label: 'Netto dello stipendio', value: salary.net, format: 'currency', decimals: 2, opens: CEDOLINI_STRIP_SECTIONS.salary },
    { label: 'Netto su lordo', value: salary.share, format: 'percent', decimals: 1, opens: CEDOLINI_STRIP_SECTIONS.share, reason: 'serve il lordo' },
  ];
  if (salary.benefits !== null) cells.push({ label: 'Benefit', value: salary.benefits, format: 'currency', decimals: 2, opens: CEDOLINI_STRIP_SECTIONS.benefits });
  return cells;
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
