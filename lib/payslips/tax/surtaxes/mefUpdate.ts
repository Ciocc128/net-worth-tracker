/**
 * Proposes the update of the municipal rows of a surtax file from the MEF's two lists (D-BP39 K1, doc/buste-paga/README.md
 * § 19). Pure: `scripts/surtaxes/updateFromMef.mts` reads the lists and writes the file. It only ever touches the
 * municipalities already in the file (V1: the five cities), never the regions, and keeps what a person wrote (name, sources,
 * note); a row whose rates, threshold, year and status do not change is left alone, byte for byte.
 *
 * For the year Y of a file: a row with rates in the list of Y is `verified`, `dataYear` Y; a row at `0*` in Y takes the rates
 * of Y−1 when that list has them, `presumed`, `dataYear` Y−1 (what the MEF does itself after 20 December); with neither, the
 * row is kept and a warning says so.
 */
import type { TaxBracket } from '@/types/payslip';
import type { MunicipalitySurtaxEntry } from './dataset';
import { mefRatesOf, MefFormatError, type MefRates, type MefRow } from './mefCsv';

export interface MunicipalityChange {
  code: string;
  name: string;
  before: MunicipalitySurtaxEntry;
  after: MunicipalitySurtaxEntry;
  /** What moved, in words for the pull request. */
  what: string[];
}

export interface UpdatePlan {
  changes: MunicipalityChange[];
  warnings: string[];
  /** Said in the report, nothing to do. */
  notes: string[];
}

const sameBrackets = (a?: TaxBracket[], b?: TaxBracket[]) =>
  (a === undefined && b === undefined) ||
  (!!a && !!b && a.length === b.length && a.every((x, i) => x.upTo === b[i].upTo && Math.abs(x.rate - b[i].rate) < 1e-9));

const describeRates = (e: { rate?: number; brackets?: TaxBracket[]; exemptionThreshold?: number }) => {
  const rates = e.brackets ? e.brackets.map((b) => `${b.rate}% ${b.upTo === null ? 'oltre' : `fino a ${b.upTo}`}`).join(', ') : `${e.rate}% unica`;
  return e.exemptionThreshold !== undefined ? `${rates}, esenzione fino a ${e.exemptionThreshold}` : rates;
};

const act = (row: MefRow) => {
  const base = row.actNumber ? `Delibera n. ${row.actNumber.replace(/\*$/, '')}${row.actDate ? ` del ${row.actDate}` : ''}` : 'Delibera';
  return /conferma/i.test(row.note) ? `${base}, confermata` : base;
};

/** `dd/mm/yyyy` → 'yyyy-mm-dd' (for the file's `collectedOn`), '' when the date is not that. */
export const isoOfItalian = (s: string) => {
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
};

export function planMunicipalityUpdates(
  year: number,
  municipalities: Record<string, MunicipalitySurtaxEntry>,
  list: Map<string, MefRow> | undefined,
  previousList: Map<string, MefRow> | undefined,
  today: string,
): UpdatePlan {
  const plan: UpdatePlan = { changes: [], warnings: [], notes: [] };
  for (const existing of Object.values(municipalities)) {
    const code = existing.code;
    let candidate: { rates: MefRates; row: MefRow; dataYear: number; status: 'verified' | 'presumed' } | undefined;
    try {
      const row = list?.get(code);
      const rates = row && mefRatesOf(row);
      const prevRow = previousList?.get(code);
      const prevRates = prevRow && mefRatesOf(prevRow);
      if (row && rates) candidate = { rates, row, dataYear: year, status: 'verified' };
      else if (prevRow && prevRates) candidate = { rates: prevRates, row: prevRow, dataYear: year - 1, status: 'presumed' };
      else plan.warnings.push(`${existing.name} (${code}): nessuna aliquota né nel ${year} né nel ${year - 1}, riga lasciata com'è`);
      if (row?.specialCase || (candidate && candidate.row.specialCase)) {
        plan.notes.push(`${existing.name} (${code}): il MEF la segna come caso specifico (FLAG_NUOVA = 0): se cambia, rileggi le fasce sulla fonte`);
      }
    } catch (e) {
      if (!(e instanceof MefFormatError)) throw e;
      plan.warnings.push(`${existing.name} (${code}): ${e.message}, riga lasciata com'è`);
      continue;
    }
    if (!candidate) continue;

    const same =
      existing.dataYear === candidate.dataYear &&
      existing.status === candidate.status &&
      (existing.rate ?? undefined) === (candidate.rates.rate ?? undefined) &&
      sameBrackets(existing.brackets, candidate.rates.brackets) &&
      (existing.exemptionThreshold ?? undefined) === (candidate.rates.exemptionThreshold ?? undefined);
    if (same) continue;

    const after: MunicipalitySurtaxEntry = {
      code,
      name: existing.name,
      province: existing.province,
      regionId: existing.regionId,
      dataYear: candidate.dataYear,
      ...(candidate.rates.brackets ? { brackets: candidate.rates.brackets } : { rate: candidate.rates.rate ?? 0 }),
      ...(candidate.rates.exemptionThreshold !== undefined ? { exemptionThreshold: candidate.rates.exemptionThreshold } : {}),
      act: act(candidate.row),
      sources: existing.sources,
      collectedOn: today,
      status: candidate.status,
      ...(existing.note ? { note: existing.note } : {}),
    };
    const what: string[] = [];
    if (existing.dataYear !== after.dataYear) what.push(`anno dell'atto ${existing.dataYear} → ${after.dataYear}`);
    if (existing.status !== after.status) what.push(`stato ${existing.status} → ${after.status}`);
    if (describeRates(existing) !== describeRates(after)) what.push(`aliquote: ${describeRates(existing)} → ${describeRates(after)}`);
    plan.changes.push({ code, name: existing.name, before: existing, after, what });
  }
  return plan;
}

const q = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const MEF_SOURCE = /^https:\/\/www1\.finanze\.gov\.it\/finanze2\/.*[?&]pr=([A-Z]{2})&cc=([A-Z]\d{3})&/;

/** The entry as the file writes it (same layout as `surtaxes/2026.ts`, four-space indent inside `municipalities`). */
export function renderMunicipalityBlock(e: MunicipalitySurtaxEntry): string {
  const lines = [`    ${e.code}: {`, `      code: ${q(e.code)},`, `      name: ${q(e.name)},`, `      province: ${q(e.province)},`, `      regionId: ${q(e.regionId)},`, `      dataYear: ${e.dataYear},`];
  if (e.brackets) {
    lines.push('      brackets: [');
    for (const b of e.brackets) lines.push(`        { upTo: ${b.upTo === null ? 'null' : b.upTo}, rate: ${b.rate} },`);
    lines.push('      ],');
  } else {
    lines.push(`      rate: ${e.rate ?? 0},`);
  }
  if (e.exemptionThreshold !== undefined) lines.push(`      exemptionThreshold: ${e.exemptionThreshold},`);
  lines.push(`      act: ${q(e.act)},`);
  const sources = e.sources.map((u) => {
    const m = u.match(MEF_SOURCE);
    return m ? `MEF(${q(m[1])}, ${q(m[2])})` : q(u);
  });
  lines.push(`      sources: [${sources.join(', ')}],`);
  lines.push(`      collectedOn: ${q(e.collectedOn)},`, `      status: ${q(e.status)},`);
  if (e.note) lines.push(`      note: ${q(e.note)},`);
  lines.push('    },');
  return lines.join('\n') + '\n';
}

/** Replaces each changed municipality's block and the dataset's `updatedOn`; throws when a block is not found exactly once. */
export function applyChangesToSource(source: string, changes: MunicipalityChange[], today: string): string {
  let out = source;
  for (const c of changes) {
    const re = new RegExp(`^    ${c.code}: \\{\\n[\\s\\S]*?\\n    \\},\\n`, 'm');
    const hits = out.match(new RegExp(re.source, 'gm'));
    if (!hits || hits.length !== 1) throw new Error(`the block of ${c.code} is not in the file exactly once`);
    out = out.replace(re, () => renderMunicipalityBlock(c.after));
  }
  if (changes.length) {
    if (!/^  updatedOn: '\d{4}-\d{2}-\d{2}',$/m.test(out)) throw new Error('updatedOn not found in the file');
    out = out.replace(/^  updatedOn: '\d{4}-\d{2}-\d{2}',$/m, `  updatedOn: '${today}',`);
  }
  return out;
}
