/**
 * «Rielabora» (doc/buste-paga/README.md § 13 BP8, CU4/CU6): a payslip saved by an older parser is read again from its PDF
 * and the new reading is laid against the saved one, field by field. Pure: no React, no Firebase, no pdfjs (the read is
 * `reread.ts`).
 *
 * The rules: a field the person corrected (`manualEdits`) is NOT overwritten unless confirmed one by one; every other
 * difference is proposed (accepted by default, each can be switched off); `manualEdits` survives with the new reading as
 * its «letto X» (a mark whose value the reader now agrees with is dropped, as `applyFieldEdit` does).
 */
import type { CheckResult, FieldSource, Payslip, PayslipData, PayslipLine } from '@/types/payslip';
import { PAYSLIP_TEMPLATES, parserTag } from '../templates';
import { REVIEW_FIELDS, findPrevious, recomputeChecks } from './review';

const fieldLabel = (path: string) => REVIEW_FIELDS.find((f) => f.path === path)?.label ?? path;

type Scalar = number | string | boolean;
type Edits = Payslip['manualEdits'];

export interface ScalarDiff {
  kind: 'field';
  path: string;
  label: string;
  /** What the payslip shows now (a hand correction included). */
  saved: Scalar | undefined;
  /** What the new parser reads. */
  fresh: Scalar | undefined;
  /** The person corrected it: it is kept unless confirmed. */
  manual: boolean;
}

export interface LineDiff {
  kind: 'line';
  /** `lines.<code>#<n>`: the n-th line with that code. */
  path: string;
  label: string;
  change: 'changed' | 'added' | 'removed';
  saved: PayslipLine | undefined;
  fresh: PayslipLine | undefined;
  manual: false;
}

export type ReprocessDiff = ScalarDiff | LineDiff;

const cents = (n: number) => Math.round(n * 100);
const same = (a: Scalar | undefined, b: Scalar | undefined) =>
  typeof a === 'number' && typeof b === 'number' ? cents(a) === cents(b) : a === b;

/** The parser tag the saved payslip WOULD have today, or `null` for a manual entry or a template no longer in the registry. */
export function currentParserTag(parser: string): string | null {
  if (parser === 'manual') return null;
  const id = parser.split('@')[0];
  const template = PAYSLIP_TEMPLATES.find((t) => t.id === id);
  return template ? parserTag(template) : null;
}

/** «Rielabora» is offered only when the saved parser is not the one of today (and the PDF is there to read). */
export function needsReprocess(p: Pick<Payslip, 'parser' | 'fileId'>): boolean {
  const tag = currentParserTag(p.parser);
  return tag !== null && tag !== p.parser && Boolean(p.fileId);
}

/**
 * The dotted paths of every scalar leaf, `lines` left out (they are diffed as a whole, per line). Arrays are not leaves:
 * `salaryComponents` (DB1) is read by the new parser and simply arrives with the new reading, with no difference to decide.
 */
function leaves(obj: unknown, prefix = '', out: Map<string, Scalar> = new Map()): Map<string, Scalar> {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) return out;
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (!prefix && k === 'lines') continue;
    const path = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') out.set(path, v);
    else leaves(v, path, out);
  }
  return out;
}

const SKIPPED_FIELDS = new Set(['period']);

const BOOKKEEPING = ['id', 'userId', 'accountId', 'employerId', 'sequence', 'fileId', 'fileHash', 'createdAt', 'updatedAt', 'parser', 'fieldSources', 'manualEdits', 'checks', 'familyMemberId', 'offPayslip', 'settlementYear'] as const;

/** The payslip's data without what the app keeps about it. */
function dataOf(p: Payslip): PayslipData {
  const copy: Record<string, unknown> = { ...p };
  for (const k of BOOKKEEPING) delete copy[k];
  return copy as unknown as PayslipData;
}

function lineKeys(lines: readonly PayslipLine[]): Map<string, PayslipLine> {
  const seen = new Map<string, number>();
  const out = new Map<string, PayslipLine>();
  for (const l of lines) {
    const n = (seen.get(l.code) ?? 0) + 1;
    seen.set(l.code, n);
    out.set(`lines.${l.code}#${n}`, l);
  }
  return out;
}

function sameLine(a: PayslipLine, b: PayslipLine): boolean {
  return (
    a.description === b.description &&
    a.column === b.column &&
    a.category === b.category &&
    Boolean(a.invertSign) === Boolean(b.invertSign) &&
    a.quantity === b.quantity &&
    a.unitAmount === b.unitAmount &&
    a.referenceMonth === b.referenceMonth &&
    ((a.amount === undefined && b.amount === undefined) || (a.amount !== undefined && b.amount !== undefined && cents(a.amount) === cents(b.amount)))
  );
}

/** What the new reading changes. A hand-corrected field shows up only when the reader now reads it differently from before. */
export function diffReprocess(saved: Payslip, fresh: PayslipData): ReprocessDiff[] {
  const diffs: ReprocessDiff[] = [];
  const a = leaves(dataOf(saved));
  const b = leaves(fresh);
  for (const path of new Set([...a.keys(), ...b.keys()])) {
    if (SKIPPED_FIELDS.has(path)) continue;
    const edit = saved.manualEdits[path];
    if (edit) {
      const before = (edit.extracted ?? undefined) as Scalar | undefined;
      if (same(before, b.get(path))) continue;
      diffs.push({ kind: 'field', path, label: fieldLabel(path), saved: a.get(path), fresh: b.get(path), manual: true });
      continue;
    }
    if (!same(a.get(path), b.get(path))) diffs.push({ kind: 'field', path, label: fieldLabel(path), saved: a.get(path), fresh: b.get(path), manual: false });
  }
  const sa = lineKeys(saved.lines);
  const sb = lineKeys(fresh.lines);
  for (const key of new Set([...sa.keys(), ...sb.keys()])) {
    const x = sa.get(key);
    const y = sb.get(key);
    const base = { kind: 'line' as const, path: key, manual: false as const, saved: x, fresh: y };
    const label = `${(x ?? y)!.code} · ${(x ?? y)!.description}`;
    if (x && y) {
      if (!sameLine(x, y)) diffs.push({ ...base, label, change: 'changed' });
    } else diffs.push({ ...base, label, change: x ? 'removed' : 'added' });
  }
  return diffs;
}

/** Default choice of each difference: accepted, but a hand correction stays as it is. */
export function defaultAccepted(diffs: readonly ReprocessDiff[]): Record<string, boolean> {
  return Object.fromEntries(diffs.map((d) => [d.path, !d.manual]));
}

function setLeaf(obj: Record<string, unknown>, path: string, value: Scalar | undefined): Record<string, unknown> {
  const [head, ...rest] = path.split('.');
  if (rest.length === 0) {
    const { [head]: _gone, ...others } = obj;
    void _gone;
    return value === undefined ? others : { ...others, [head]: value };
  }
  const child = setLeaf((obj[head] ?? {}) as Record<string, unknown>, rest.join('.'), value);
  return { ...obj, [head]: child };
}

export interface ReprocessInput {
  saved: Payslip;
  fresh: PayslipData;
  freshSources: Record<string, FieldSource>;
  freshParser: string;
  diffs: readonly ReprocessDiff[];
  accepted: Record<string, boolean>;
  /** The other payslips (for the `previous` of the quadrature). */
  all: readonly Payslip[];
  now?: Date;
}

export interface ReprocessPatch {
  /** The whole data and bookkeeping of the payslip after the reprocess (what `updatePayslip` is given). */
  patch: PayslipData & { parser: string; fieldSources: Record<string, FieldSource>; manualEdits: Edits; checks: CheckResult[] };
}

/** The payslip after the person's choices: accepted differences take the new reading, the others keep the saved value. */
export function applyReprocess(i: ReprocessInput): ReprocessPatch {
  const { saved, fresh, diffs, accepted } = i;
  const savedData = dataOf(saved);

  // Start from the NEW reading for what no difference is about, from the saved values for what was refused.
  let data = { ...(fresh as unknown as Record<string, unknown>) };
  const edits: Edits = { ...saved.manualEdits };
  const sources = { ...i.freshSources };
  // A corrected field the reader reads as before has no difference to decide on: the correction simply stays.
  const decided = new Set(diffs.map((d) => d.path));
  for (const [path, edit] of Object.entries(saved.manualEdits)) {
    if (decided.has(path)) continue;
    data = setLeaf(data, path, edit.value as Scalar | undefined);
    if (saved.fieldSources[path]) sources[path] = saved.fieldSources[path];
  }
  for (const d of diffs) {
    if (d.kind !== 'field') continue;
    const take = accepted[d.path] === true;
    if (!take) {
      data = setLeaf(data, d.path, d.saved);
      const keep = saved.manualEdits[d.path];
      if (d.manual && keep) {
        // The value stays, the mark now says what the reader reads TODAY; if it agrees with the value the mark goes.
        if (same(d.fresh, d.saved)) delete edits[d.path];
        else edits[d.path] = { ...keep, extracted: (d.fresh ?? null) as number | string | null };
      }
      if (saved.fieldSources[d.path]) sources[d.path] = saved.fieldSources[d.path];
    } else if (d.manual) delete edits[d.path];
  }
  // Period is never reprocessed: the payslip stays in its month.
  data = { ...data, period: saved.period };

  const freshLines = lineKeys(fresh.lines);
  const savedLines = lineKeys(saved.lines);
  const lineDiff = new Map(diffs.filter((d): d is LineDiff => d.kind === 'line').map((d) => [d.path, d]));
  const lines: PayslipLine[] = [];
  for (const [key, line] of freshLines) {
    const d = lineDiff.get(key);
    if (!d || accepted[key] === true) lines.push(line);
    else if (d.saved) lines.push(d.saved);
  }
  for (const [key, line] of savedLines) if (!freshLines.has(key) && accepted[key] !== true) lines.push(line);
  data = { ...data, lines };

  const next = { ...(savedData as unknown as PayslipData), ...(data as unknown as PayslipData) } as PayslipData;
  const previous = findPrevious(i.all.filter((p) => p.id !== saved.id), saved.employerId, saved.period);
  return {
    patch: { ...next, parser: i.freshParser, fieldSources: sources, manualEdits: edits, checks: recomputeChecks(next, previous, false) },
  };
}
