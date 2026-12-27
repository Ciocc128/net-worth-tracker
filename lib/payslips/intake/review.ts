/**
 * What the review window works on (doc/buste-paga/README.md § 11.2, D-BP20): the editable fields of a payslip, the
 * correction of one of them (`manualEdits`, RF-03) and the choices that precede the save. Pure: no React, no Firebase.
 */
import type { CheckResult, Payslip, PayslipCategoryId, PayslipData, PayslipSettings } from '@/types/payslip';
import { resolveCategory } from '../categories';
import type { NumberRule, TypedFigure } from '@/lib/utils/numberInput';
import { runChecks } from '../checks';

export type FieldKind = 'amount' | 'integer' | 'period';

export interface ReviewField {
  path: string;
  label: string;
  section: string;
  kind: FieldKind;
}

/** The fields the window shows, by section, in the order of the printed sheet. A field absent from the data stays hidden. */
export const REVIEW_SECTIONS = [
  { id: 'testata', label: 'Testata' },
  { id: 'inps', label: 'INPS, riga M' },
  { id: 'fiscale', label: 'Fiscale, riga M (come stampata)' },
  { id: 'detrazioni', label: 'Detrazioni, riga M' },
  { id: 'addizionali', label: 'Addizionali, riga M' },
  { id: 'inpsC', label: 'INPS, riga C' },
  { id: 'fiscaleC', label: 'Fiscale, riga C' },
  { id: 'detrazioniC', label: 'Detrazioni, riga C' },
  { id: 'totali', label: 'Totali' },
] as const;

export const REVIEW_FIELDS: readonly ReviewField[] = [
  { path: 'period', label: 'Periodo', section: 'testata', kind: 'period' },
  { path: 'monthlySalary', label: 'Retribuzione mensile', section: 'testata', kind: 'amount' },
  { path: 'inps.M.taxable', label: 'Imponibile INPS', section: 'inps', kind: 'amount' },
  { path: 'inps.M.contributions', label: 'Contributi INPS', section: 'inps', kind: 'amount' },
  { path: 'fiscal.M.taxable', label: 'Imponibile IRPEF', section: 'fiscale', kind: 'amount' },
  { path: 'fiscal.M.grossTax', label: 'IRPEF lorda', section: 'fiscale', kind: 'amount' },
  { path: 'fiscal.M.totalDeductions', label: 'Detrazioni', section: 'fiscale', kind: 'amount' },
  { path: 'fiscal.M.netTax', label: 'IRPEF netta', section: 'fiscale', kind: 'amount' },
  { path: 'deductions.M.days', label: 'Giorni di detrazione', section: 'detrazioni', kind: 'integer' },
  { path: 'deductions.M.employment', label: 'Lavoro dipendente', section: 'detrazioni', kind: 'amount' },
  { path: 'surtaxes.M.regionalPrev', label: 'Regionale, anno prec.', section: 'addizionali', kind: 'amount' },
  { path: 'surtaxes.M.regionalCurr', label: 'Regionale, anno corr.', section: 'addizionali', kind: 'amount' },
  { path: 'surtaxes.M.municipalPrev', label: 'Comunale, anno prec.', section: 'addizionali', kind: 'amount' },
  { path: 'surtaxes.M.municipalCurr', label: 'Comunale, anno corr.', section: 'addizionali', kind: 'amount' },
  { path: 'surtaxes.M.municipalAdvance', label: 'Comunale, acconto', section: 'addizionali', kind: 'amount' },
  // The conguaglio rows C (§ 21.5 R2): shown only when the payslip prints them; the final yearly value is A + C
  { path: 'inps.C.ivs1pct', label: 'IVS 1% restituito', section: 'inpsC', kind: 'amount' },
  { path: 'fiscal.C.taxable', label: 'Imponibile IRPEF', section: 'fiscaleC', kind: 'amount' },
  { path: 'fiscal.C.grossTax', label: 'IRPEF lorda', section: 'fiscaleC', kind: 'amount' },
  { path: 'fiscal.C.totalDeductions', label: 'Detrazioni', section: 'fiscaleC', kind: 'amount' },
  { path: 'fiscal.C.netTax', label: 'IRPEF netta', section: 'fiscaleC', kind: 'amount' },
  { path: 'deductions.C.employment', label: 'Lavoro dipendente', section: 'detrazioniC', kind: 'amount' },
  { path: 'totals.earnings', label: 'Totale competenze', section: 'totali', kind: 'amount' },
  { path: 'totals.deductions', label: 'Totale trattenute', section: 'totali', kind: 'amount' },
  { path: 'totals.socialSecurity', label: 'Trattenute previdenziali', section: 'totali', kind: 'amount' },
  { path: 'totals.fundsAndHealth', label: 'Fondi e cassa sanitaria', section: 'totali', kind: 'amount' },
  { path: 'totals.fiscal', label: 'Trattenute fiscali', section: 'totali', kind: 'amount' },
  { path: 'totals.netPay', label: 'Netto a pagare', section: 'totali', kind: 'amount' },
  { path: 'totals.netIncapacity', label: 'Incapienza', section: 'totali', kind: 'amount' },
];

export function getPath(obj: unknown, path: string): number | string | undefined {
  let cur: unknown = obj;
  for (const part of path.split('.')) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return typeof cur === 'number' || typeof cur === 'string' ? cur : undefined;
}

/** A copy of `obj` with the value at `path` replaced (intermediate objects are copied, never mutated). */
export function setPath<T>(obj: T, path: string, value: number | string): T {
  const [head, ...rest] = path.split('.');
  const source = obj as unknown as Record<string, unknown>;
  const next = rest.length === 0 ? value : setPath((source[head] ?? {}) as Record<string, unknown>, rest.join('.'), value);
  return { ...source, [head]: next } as unknown as T;
}

/** The fields to show: those the data carries, plus the ones every payslip needs even when the reader left them blank. */
export function visibleFields(data: PayslipData): ReviewField[] {
  const required = new Set(['period', 'inps.M.contributions', 'fiscal.M.taxable', 'fiscal.M.grossTax', 'fiscal.M.netTax', 'totals.earnings', 'totals.deductions', 'totals.netPay']);
  return REVIEW_FIELDS.filter((f) => required.has(f.path) || getPath(data, f.path) !== undefined);
}

/** The rule of a field of the window (doc/specs/virgola-importi.md § 4.7): a payslip prints signed amounts. */
export const PAYSLIP_AMOUNT: NumberRule = { kind: 'euro', signed: true };
export const fieldRule = (kind: FieldKind): NumberRule => (kind === 'integer' ? { kind: 'integer' } : PAYSLIP_AMOUNT);

/**
 * The fields holding a text that cannot be saved: unreadable, or emptied. Only a text written over the figure still in
 * force counts (a reread replaces the figure, and with it the text).
 */
export function unreadableFields(data: PayslipData, typed: Record<string, TypedFigure | undefined>): string[] {
  return Object.entries(typed)
    .filter(([path, entry]) => entry && Object.is(entry.applied, getPath(data, path)) && entry.draft.reading.status !== 'value')
    .map(([path]) => path);
}

/** How a list of lines and of rereading differences prints an amount. */
export const formatAmountInput = (n: number) => n.toFixed(2).replace('.', ',');

type Edits = Payslip['manualEdits'];

/**
 * Corrects one field: the value changes, `manualEdits` keeps what the reader found (`extracted`, the FIRST one, so a second
 * correction still says «letto X») and a value brought back to the extracted one removes the mark.
 */
export function applyFieldEdit<T extends PayslipData & { manualEdits?: Edits }>(
  draft: T,
  path: string,
  value: number | string,
  now: Date = new Date(),
): T {
  const edits: Edits = { ...(draft.manualEdits ?? {}) };
  const previous = edits[path];
  const extracted = previous ? previous.extracted : (getPath(draft, path) ?? null);
  if (extracted === value) delete edits[path];
  else edits[path] = { extracted, value, at: now };
  return { ...setPath(draft, path, value), manualEdits: edits };
}

/** Where a value stands for the window: as read, or corrected by hand. */
export function fieldState(draft: { manualEdits?: Edits }, path: string): { corrected: false } | { corrected: true; extracted: number | string | null } {
  const edit = draft.manualEdits?.[path];
  return edit ? { corrected: true, extracted: edit.extracted } : { corrected: false };
}

/** The last saved payslip of the same employer BEFORE `period` (the `previous` of the checks, § 7). */
export function findPrevious(saved: readonly Payslip[], employerId: string, period: string): Payslip | undefined {
  return saved
    .filter((p) => p.employerId === employerId && p.period < period)
    .sort((a, b) => b.period.localeCompare(a.period) || b.sequence - a.sequence)[0];
}

export function recomputeChecks(data: PayslipData, previous: Payslip | undefined, manual: boolean): CheckResult[] {
  return runChecks(data, previous, { manual });
}

export interface EmployerChoice {
  id: string;
  name: string;
  taxCode?: string;
  isNew: boolean;
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** The saved employer with the same tax code (or name), else a new one keyed by its tax code or its name. */
export function resolveEmployer(found: { name: string; taxCode?: string }, settings: Pick<PayslipSettings, 'employers'> | null | undefined): EmployerChoice {
  const known = settings?.employers ?? [];
  const hit = known.find((e) => (found.taxCode && e.taxCode === found.taxCode) || e.name.trim().toLowerCase() === found.name.trim().toLowerCase());
  if (hit) return { id: hit.id, name: hit.name, taxCode: hit.taxCode, isNew: false };
  return { id: slug(found.taxCode ?? found.name) || 'datore', name: found.name, taxCode: found.taxCode, isNew: true };
}

/** The user's own mapping (`codeMappings`) applied to the lines the template left `unclassified`. */
export function applyUserMappings<T extends PayslipData>(data: T, employerId: string, settings: Pick<PayslipSettings, 'codeMappings'> | null | undefined): T {
  if (!settings) return data;
  return {
    ...data,
    lines: data.lines.map((l) => {
      if (l.category !== 'unclassified') return l;
      const r = resolveCategory(employerId, l.code, settings, {});
      return r.source === 'settings' ? { ...l, category: r.category, oneOff: r.oneOff, ...(r.invertSign ? { invertSign: true as const } : {}) } : l;
    }),
  };
}

/** The codes still to classify, once each, in the order they appear. */
export function unclassifiedCodes(data: PayslipData): { code: string; description: string }[] {
  const seen = new Map<string, string>();
  for (const l of data.lines) if (l.category === 'unclassified' && !seen.has(l.code)) seen.set(l.code, l.description);
  return [...seen.entries()].map(([code, description]) => ({ code, description }));
}

/** A code's category chosen in the window: the lines take it and `codeMappings` will carry it. */
export function classifyCode<T extends PayslipData>(data: T, code: string, category: PayslipCategoryId, oneOff: boolean): T {
  return { ...data, lines: data.lines.map((l) => (l.code === code ? { ...l, category, oneOff } : l)) };
}

export type DuplicateChoice = 'replace' | 'supplementary';

/** What saving does about a same-period payslip: nothing to decide, a choice owed, or the sequence to use. */
export function resolveDuplicate(samePeriod: readonly Payslip[], choice: DuplicateChoice | null): { needsChoice: boolean; sequence: number; replaceId?: string } {
  if (samePeriod.length === 0) return { needsChoice: false, sequence: 1 };
  if (choice === 'replace') return { needsChoice: false, sequence: samePeriod[0].sequence, replaceId: samePeriod[0].id };
  if (choice === 'supplementary') return { needsChoice: false, sequence: Math.max(...samePeriod.map((p) => p.sequence)) + 1 };
  return { needsChoice: true, sequence: 1 };
}
