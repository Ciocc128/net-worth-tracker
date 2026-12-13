/**
 * The CU's figures typed by hand, against the payslips and the plan of the instalments (doc/buste-paga/README.md § 20.4 R9,
 * D-BP50, D-BP57–D-BP61). Pure.
 *
 * ONE table of the CU's points (D-BP61): the numbers and the names are those of the Certificazione Unica 2026 (redditi 2025,
 * provvedimento 15/01/2026), as the SINTETICA the employee receives prints them. Read them again on the CU 2027 as soon as it is
 * approved: change `CU_MODEL_YEAR` and the rows that moved. Research: Library buste-paga/ricerca-pa12-pa13-cu-conguaglio.md.
 *
 * What is NOT here (D-BP57): «trattenuta nei mesi» and «conguaglio» have no point; the surtaxes of N−1 withheld in N (points 23
 * and 25) are only on the ORDINARIA, which the employee does not receive.
 */
import type { ClosedTaxYear } from '@/types/payslip';
import { parseItalianAmount, toCents } from '../italianNumber';
import { eur } from '../payslipNarrative';
import type { SurtaxResult } from '../tax/surtaxes';

/** The CU model the points below were read on (D-BP61). */
export const CU_MODEL_YEAR = 2026;

export type CuField =
  | 'taxable'
  | 'grossTax'
  | 'deductions'
  | 'netTax'
  | 'municipalAdvance'
  | 'regionalDue'
  | 'municipalBalanceDue'
  | 'nextAdvanceDue';

export type CuFigures = Partial<Record<CuField, number>>;

export interface CuFieldSpec {
  field: CuField;
  /** «punti 1 e 2», «punto 361». */
  points: string;
  /** The name printed on the CU's box, for the field of year `year`. */
  label: (year: number) => string;
  /** The row the verdict names, «sull’acconto comunale 2026». */
  on: (year: number) => string;
  /** `summary`: compared with the Riepilogo (read from the payslips); `rates`: with the plan of the instalments of N+1 (D-BP59). */
  group: 'summary' | 'rates';
}

export const CU_FIELDS: readonly CuFieldSpec[] = [
  { field: 'taxable', points: 'punti 1 e 2', label: () => 'Redditi di lavoro dipendente e assimilati', on: () => 'sul reddito', group: 'summary' },
  { field: 'grossTax', points: 'punto 361', label: () => 'Imposta lorda', on: () => 'sull’IRPEF lorda', group: 'summary' },
  { field: 'deductions', points: 'punto 374', label: () => 'Totale detrazioni', on: () => 'sulle detrazioni', group: 'summary' },
  // D-BP58: point 21 (what was withheld, the settlement included), not 375 (it differs only by the foreign tax credit).
  { field: 'netTax', points: 'punto 21', label: () => 'Ritenute Irpef', on: () => 'sull’IRPEF netta', group: 'summary' },
  { field: 'municipalAdvance', points: 'punto 26', label: (y) => `Addizionale comunale all’Irpef · acconto ${y}`, on: (y) => `sull’acconto comunale ${y}`, group: 'summary' },
  { field: 'regionalDue', points: 'punto 22', label: () => 'Addizionale regionale all’Irpef', on: (y) => `sull’addizionale regionale ${y}`, group: 'rates' },
  { field: 'municipalBalanceDue', points: 'punto 27', label: (y) => `Addizionale comunale all’Irpef · saldo ${y}`, on: (y) => `sul saldo comunale ${y}`, group: 'rates' },
  { field: 'nextAdvanceDue', points: 'punto 29', label: (y) => `Addizionale comunale all’Irpef · acconto ${y + 1}`, on: (y) => `sull’acconto comunale ${y + 1}`, group: 'rates' },
];

export const cuSpecOf = (field: CuField): CuFieldSpec => CU_FIELDS.find((s) => s.field === field)!;

/**
 * The app's figure for each CU field: the Riepilogo's rows (from the payslips) and the snapshot's plan of the surtaxes (the
 * figures the instalments of N+1 are made of). Null when the app has none (no residence at closing time).
 */
export function appCuFigures(closed: Pick<ClosedTaxYear, 'summary'>, surtaxes: SurtaxResult): Record<CuField, number | null> {
  const r = closed.summary.rows;
  const ok = surtaxes.status === 'ok' ? surtaxes : null;
  return {
    taxable: r.taxable,
    grossTax: r.grossTax,
    deductions: r.deductions,
    netTax: r.netTax,
    municipalAdvance: r.municipalAdvance,
    regionalDue: ok ? ok.regional : null,
    // A negative balance is a credit, not an instalment: the plan withholds nothing (`estimateSurtaxes`), and the CU's 27 is 0.
    municipalBalanceDue: ok ? Math.max(0, ok.municipalBalance) : null,
    nextAdvanceDue: ok ? ok.nextAdvance : null,
  };
}

export interface CuComparisonRow {
  field: CuField;
  cu: number;
  app: number | null;
  /** cu − app, in euros; null when the app has no figure. */
  gap: number | null;
}

/** R9: one row per typed field, in the table's order; the gap is computed in cents. */
export function compareCu(cu: CuFigures | undefined, app: Record<CuField, number | null>): CuComparisonRow[] {
  if (!cu) return [];
  return CU_FIELDS.filter((s) => typeof cu[s.field] === 'number').map((s) => {
    const value = cu[s.field] as number;
    const mine = app[s.field];
    return { field: s.field, cu: value, app: mine, gap: mine === null ? null : (toCents(value) - toCents(mine)) / 100 };
  });
}

/**
 * R9: the verdict's sentence. «La CU combacia con i cedolini.» when every typed row has no gap; otherwise the biggest gap:
 * «La CU combacia, salvo 0,02 € sull’acconto comunale 2026.» (+ «e su altre N righe» when more rows differ). Null when nothing
 * was typed. A typed row of the instalments with no gap says «… con i cedolini e con le rate previste».
 */
export function describeCuMatch(rows: readonly CuComparisonRow[], year: number): string | null {
  const compared = rows.filter((r) => r.gap !== null);
  if (compared.length === 0) return null;
  const off = compared.filter((r) => toCents(r.gap!) !== 0).sort((a, b) => Math.abs(toCents(b.gap!)) - Math.abs(toCents(a.gap!)));
  if (off.length === 0) {
    const withRates = compared.some((r) => cuSpecOf(r.field).group === 'rates');
    const withSummary = compared.some((r) => cuSpecOf(r.field).group === 'summary');
    if (withRates && withSummary) return 'La CU combacia con i cedolini e con le rate previste.';
    return withRates ? 'La CU combacia con le rate previste.' : 'La CU combacia con i cedolini.';
  }
  const top = off[0];
  const others = off.length - 1;
  const tail = others === 0 ? '' : ` e su ${others === 1 ? 'un’altra riga' : `altre ${others} righe`}`;
  return `La CU combacia, salvo ${eur(Math.abs(top.gap!))} ${cuSpecOf(top.field).on(year)}${tail}.`;
}

/** The dialog's draft: the text of each field as typed. */
export type CuDraft = Record<CuField, string>;

const INTEGER = /^\d{1,3}(\.\d{3})*$|^\d+$/;

/** «29.402,16», «45», «1.000» (a dot groups thousands, as on the CU) → euros; null for anything else. */
export function parseCuAmount(text: string): number | null {
  const s = text.trim();
  if (INTEGER.test(s)) return Number(s.replace(/\./g, ''));
  const n = parseItalianAmount(s);
  return n === null || n < 0 ? null : n;
}

const fmt = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' });

/** The draft of saved figures: «29.402,16», empty for a field not typed. */
export function cuDraftOf(cu: CuFigures | undefined): CuDraft {
  return Object.fromEntries(CU_FIELDS.map((s) => [s.field, typeof cu?.[s.field] === 'number' ? fmt.format(cu[s.field] as number) : ''])) as CuDraft;
}

/** R9: an empty field removes the figure. `errors` names the fields whose text is not an amount. */
export function cuFiguresOf(draft: CuDraft): { figures: CuFigures; errors: CuField[] } {
  const figures: CuFigures = {};
  const errors: CuField[] = [];
  for (const s of CU_FIELDS) {
    const text = draft[s.field]?.trim() ?? '';
    if (text === '') continue;
    const n = parseCuAmount(text);
    if (n === null) errors.push(s.field);
    else figures[s.field] = toCents(n) / 100;
  }
  return { figures, errors };
}
