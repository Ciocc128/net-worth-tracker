/**
 * The MEF's daily list of the municipal IRPEF surtax (doc/buste-paga/README.md § 16.7, D-BP39 K1, § 19): one CSV per year with
 * every municipality, `download/download.php?anno=N` on www1.finanze.gov.it, Windows-1252, `;` separated, decimal comma
 * (",8" = 0,8). Pure parsing, no network: `scripts/surtaxes/updateFromMef.mts` fetches.
 *
 * A row says `0*` while the municipality has no act for the year (after 20 December the MEF fills in the previous year's
 * rates for those that had the surtax). The brackets are free text («Applicabile a scaglione di reddito da euro 15.000,01
 * fino a euro 28.000,00»): a phrase this file does not know throws `MefFormatError` instead of guessing.
 */
import type { TaxBracket } from '@/types/payslip';

export class MefFormatError extends Error {}

export const MEF_CSV_COLUMNS = ['CODICE_CATASTALE', 'COMUNE', 'PR', 'NUMERO_DELIBERA', 'DATA_DELIBERA', 'DATA_PUBBLICAZIONE', 'NOTE', 'MULTIALIQ', 'ALIQUOTA', 'FASCIA'] as const;
const MAX_PAIRS = 12;

export interface MefRow {
  code: string;
  name: string;
  province: string;
  actNumber: string;
  /** 'gg/mm/aaaa' as the MEF prints it, or ''. */
  actDate: string;
  publishedOn: string;
  note: string;
  /** The raw (aliquota, fascia) pairs, in the file's order, empty ones dropped. */
  pairs: { rate: string; band: string }[];
  /** FLAG_NUOVA = 0: the MEF marks the municipality as a special case (rates in free text, read by hand). */
  specialCase: boolean;
}

export interface MefRates {
  rate?: number;
  brackets?: TaxBracket[];
  exemptionThreshold?: number;
}

export function parseMefCsv(text: string, minRows = 5000): Map<string, MefRow> {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length < minRows) throw new MefFormatError(`the list has ${lines.length} rows: expected about 7.900`);
  const header = lines[0].replace(/^﻿/, '').split(';');
  MEF_CSV_COLUMNS.forEach((name, i) => {
    if (header[i] !== name) throw new MefFormatError(`column ${i + 1} is «${header[i]}», expected «${name}»`);
  });
  const index = (name: string) => header.indexOf(name);
  const pairIndexes: [number, number][] = [];
  for (let k = 1; k <= MAX_PAIRS; k++) {
    const a = index(k === 1 ? 'ALIQUOTA' : `ALIQUOTA_${k}`);
    const f = index(k === 1 ? 'FASCIA' : `FASCIA_${k}`);
    if (a === -1 || f === -1) throw new MefFormatError(`the columns of the pair ${k} are missing`);
    pairIndexes.push([a, f]);
  }
  const flag = index('FLAG_NUOVA');
  if (flag === -1) throw new MefFormatError('FLAG_NUOVA is missing');
  const rows = new Map<string, MefRow>();
  for (const line of lines.slice(1)) {
    const c = line.split(';');
    const code = (c[0] ?? '').trim();
    if (!/^[A-Z]\d{3}$/.test(code)) continue;
    rows.set(code, {
      code,
      name: (c[1] ?? '').trim(),
      province: (c[2] ?? '').trim(),
      actNumber: (c[3] ?? '').trim(),
      actDate: (c[4] ?? '').trim(),
      publishedOn: (c[5] ?? '').trim(),
      note: (c[6] ?? '').trim(),
      pairs: pairIndexes.map(([a, f]) => ({ rate: (c[a] ?? '').trim(), band: (c[f] ?? '').trim() })).filter((p) => p.rate !== ''),
      specialCase: (c[flag] ?? '').trim() === '0',
    });
  }
  return rows;
}

/** «15.000,01» → 15000.01; «,8» → 0.8; «1,1» → 1.1. */
export function parseItalianNumber(raw: string): number {
  const s = raw.trim();
  if (!/^[\d.]*,?\d*$/.test(s) || s === '' || s === ',') throw new MefFormatError(`not a number: «${raw}»`);
  const n = Number(s.replace(/\./g, '').replace(',', '.'));
  if (!Number.isFinite(n)) throw new MefFormatError(`not a number: «${raw}»`);
  return n;
}

const money = (s: string) => parseItalianNumber(s);

type Band = { kind: 'flat' } | { kind: 'exemption'; upTo: number } | { kind: 'upTo'; upTo: number | null };

function parseBand(raw: string): Band {
  const t = raw.replace(/\s+/g, ' ').trim().toLowerCase();
  if (t === 'aliquota unica') return { kind: 'flat' };
  let m = t.match(/^esenzione per redditi imponibili fino a euro ([\d.,]+)$/);
  if (m) return { kind: 'exemption', upTo: money(m[1]) };
  m = t.match(/^applicabile a scaglione di reddito oltre euro ([\d.,]+)$/);
  if (m) return { kind: 'upTo', upTo: null };
  m = t.match(/^applicabile a scaglione di reddito (?:da euro [\d.,]+ )?fino a euro ([\d.,]+)$/);
  if (m) return { kind: 'upTo', upTo: money(m[1]) };
  throw new MefFormatError(`unknown band text: «${raw}»`);
}

/**
 * The rates a row says, or undefined when it has none (`0*`: no act for the year). A row that says `0` with a flat
 * band (the municipality does not apply the surtax) is a rate of 0.
 */
export function mefRatesOf(row: MefRow): MefRates | undefined {
  if (row.pairs.length === 0 || row.pairs.some((p) => p.rate.includes('*'))) return undefined;
  let exemptionThreshold: number | undefined;
  const bands: { upTo: number | null; rate: number }[] = [];
  let flat: number | undefined;
  for (const p of row.pairs) {
    const rate = parseItalianNumber(p.rate);
    const band = p.band === '' && row.pairs.length === 1 ? ({ kind: 'flat' } as Band) : parseBand(p.band);
    if (band.kind === 'exemption') {
      if (rate !== 0) throw new MefFormatError(`an exemption band with rate ${rate}`);
      exemptionThreshold = band.upTo;
    } else if (band.kind === 'flat') {
      flat = rate;
    } else {
      bands.push({ upTo: band.upTo, rate });
    }
  }
  const threshold = exemptionThreshold !== undefined ? { exemptionThreshold } : {};
  if (flat !== undefined) {
    if (bands.length) throw new MefFormatError('a flat band beside brackets');
    return { rate: flat, ...threshold };
  }
  if (!bands.length) throw new MefFormatError('no rate band');
  bands.sort((a, b) => (a.upTo ?? Infinity) - (b.upTo ?? Infinity));
  if (bands[bands.length - 1].upTo !== null) throw new MefFormatError('the brackets have no open last band');
  // Adjacent bands at the same rate are one band (the dataset states a bracket once).
  const merged: { upTo: number | null; rate: number }[] = [];
  for (const b of bands) {
    if (merged.length && merged[merged.length - 1].rate === b.rate) merged[merged.length - 1].upTo = b.upTo;
    else merged.push({ ...b });
  }
  if (merged.length === 1) return { rate: merged[0].rate, ...threshold };
  return { brackets: merged, ...threshold };
}
