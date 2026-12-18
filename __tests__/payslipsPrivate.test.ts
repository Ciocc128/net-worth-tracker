/**
 * Real, anonymised Intesa payslips (D-BP0): read only when `.private/fixture_buste_paga/` exists (the owner's Mac).
 * BP1 checks the layout skeleton against them: every amount outside the voci table sits on a field of the skeleton and
 * every voci amount on one of its column anchors. The field-by-field comparison with `expected/*.json` is BP2's.
 */
import { existsSync, readdirSync, readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import layout from './fixtures/payslips/intesa-layout.json';
import { extractPdfText } from '@/lib/payslips/pdfText';
import { parseItalianAmount } from '@/lib/payslips/italianNumber';
import { resolveTaxYear } from '@/lib/payslips/tax/params';
import { estimateSurtaxes, resolveResidence } from '@/lib/payslips/tax/surtaxes';
import type { ResidenceYear } from '@/types/payslip';

const DIR = path.resolve(__dirname, '../.private/fixture_buste_paga/pdf');

describe.skipIf(!existsSync(DIR))('real payslips match the layout skeleton', () => {
  const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith('.pdf')).sort() : [];
  it.each(files)('%s', async (file) => {
    const [page] = await extractPdfText(new Uint8Array(readFileSync(path.join(DIR, file))));
    const amounts = page.items.filter((i) => parseItalianAmount(i.str) !== null);
    expect(amounts.length).toBeGreaterThan(20);
    const fields = Object.values(layout.fields) as { right: number; y: number }[];
    const cols = Object.values(layout.voci.columns);
    for (const a of amounts) {
      const inVoci = a.y < layout.voci.headerY && a.y > layout.voci.totalsY + 1;
      // a minus in tail (the conguaglio rows C of December) pushes the right edge out by one glyph and a half
      const slack = a.str.trim().endsWith('-') ? 10 : 0.6;
      const onField = fields.some((f) => Math.abs(f.right - a.right) <= slack && Math.abs(f.y - a.y) <= 0.6);
      const onColumn = cols.some((r) => Math.abs(r - a.right) <= 6);
      // The header block holds amounts too (monthly salary, INAIL base); they are outside the skeleton's fields.
      const inHeader = a.y > layout.voci.headerY;
      expect(inHeader || (inVoci ? onColumn : onField), `amount at right ${a.right}, y ${a.y}`).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// BP2: the template against the real payslips, field by field with `expected/*.json` of the Library, and every check.
// The expected files use the prototype's Italian keys; nothing from them is copied into the repository.
// ---------------------------------------------------------------------------------------------------------------
import { intesaSanpaolo } from '@/lib/payslips/templates/intesaSanpaolo';
import { pickTemplate } from '@/lib/payslips/templates';
import { runChecks } from '@/lib/payslips/checks';
import type { PayslipData } from '@/types/payslip';

const EXPECTED_DIR = path.resolve(__dirname, '../.private/fixture_buste_paga/expected');
const COLUMN: Record<string, string> = { competenza: 'earning', trattenuta: 'deduction', figurativo: 'figurative' };
const iso = (s: string) => s.split('.').reverse().join('-');

describe.skipIf(!existsSync(DIR) || !existsSync(EXPECTED_DIR))('the Intesa template on the real payslips', () => {
  const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith('.pdf')).sort() : [];
  const parsed: PayslipData[] = [];

  it.each(files)('%s equals expected/*.json', async (file) => {
    const pages = await extractPdfText(new Uint8Array(readFileSync(path.join(DIR, file))));
    expect(pickTemplate(pages).template?.id).toBe('intesa-sanpaolo');
    const { data, issues } = intesaSanpaolo.parse(pages);
    expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
    const exp = JSON.parse(readFileSync(path.join(EXPECTED_DIR, file.replace('.pdf', '.json')), 'utf8'));
    parsed.push(data);

    expect(data.period).toBe(exp.periodo.split('/').reverse().join('-'));
    expect(data.valueDate).toBe(iso(exp.data_valuta));
    expect(data.lines.map((l) => l.code)).toEqual(exp.voci.map((v: { codice: string }) => v.codice));
    exp.voci.forEach((v: Record<string, unknown>, i: number) => {
      const l = data.lines[i];
      expect(l.description, `${v.codice} description`).toBe(v.descrizione);
      expect(l.referenceMonth, `${v.codice} month`).toBe(v.mese_rif);
      expect(l.quantity, `${v.codice} quantity`).toBe(v.quantita);
      expect(l.unitAmount, `${v.codice} unit`).toBe(v.importo_unitario);
      expect(l.amount, `${v.codice} amount`).toBe(v.importo);
      expect(l.column, `${v.codice} column`).toBe(v.colonna ? COLUMN[v.colonna as string] : undefined);
    });
    expect(data.linesTotals).toEqual({ deductions: exp.totale_voci.trattenute, earnings: exp.totale_voci.competenze });
    for (const r of ['M', 'A'] as const) {
      expect(data.inps[r]).toMatchObject({ taxable: exp.inps[r].imponibile, contributions: exp.inps[r].contributi });
      expect(data.fiscal[r]).toEqual({
        taxable: exp.fiscale[r].imponibile,
        grossTax: exp.fiscale[r].irpef_lorda,
        totalDeductions: exp.fiscale[r].detrazioni,
        netTax: exp.fiscale[r].irpef_netta,
      });
      expect(data.deductions[r]).toMatchObject({ days: exp.detrazioni[r].giorni, employment: exp.detrazioni[r].lavoro_dipendente });
    }
    // DB1: the conguaglio rows C (December), when the expected file has them; a month without them has none
    expect(data.fiscal.C !== undefined).toBe(Boolean(exp.fiscale?.C));
    if (exp.fiscale?.C) {
      expect(data.fiscal.C).toEqual({
        taxable: exp.fiscale.C.imponibile,
        grossTax: exp.fiscale.C.irpef_lorda,
        totalDeductions: exp.fiscale.C.detrazioni,
        netTax: exp.fiscale.C.irpef_netta,
      });
      expect(data.deductions.C?.employment).toBe(exp.detrazioni.C.lavoro_dipendente);
      expect(data.totals.fiscal).toBe(exp.tot_tratt_fiscali);
    }
    expect(data.salaryComponents?.length ?? 0).toBeGreaterThan(0);
    expect(data.pensionFund?.taxable).toBe(exp.fondo_pensione?.imponibile);
    expect(data.pensionFund?.employer).toBe(exp.fondo_pensione?.contributo_azienda);
    expect(data.healthFund?.taxable).toBe(exp.cassa_sanitaria?.imponibile);
    expect(data.healthFund?.employee).toBe(exp.cassa_sanitaria?.contributo_dipendente);
    expect(data.totals.socialSecurity).toBe(exp.tot_tratt_previdenziali);
    expect(data.totals.fundsAndHealth).toBe(exp.tot_tratt_fpc_ass_san);
    expect(data.totals.deductions).toBe(exp.totale_trattenute);
    expect(data.totals.earnings).toBe(exp.totale_competenze);
    expect(data.totals.netPay).toBe(exp.netto_a_pagare);
    expect(data.totals.netIncapacity).toBe(exp.netto_incapienza_mc);
    if (data.ibanLast4 !== undefined) expect(data.ibanLast4).toMatch(/^[A-Z0-9]{4}$/); // none when nothing is paid out
  });

  it('every check passes on every month, chained', () => {
    const sorted = [...parsed].sort((a, b) => a.period.localeCompare(b.period));
    expect(sorted.length).toBe(files.length);
    sorted.forEach((d, i) => {
      const failed = runChecks(d, sorted[i - 1]).filter((r) => !r.ok);
      expect(failed, `${d.period}: ${failed.map((f) => f.id + ' ' + f.message).join(' | ')}`).toEqual([]);
    });
  });
});

// ── BP14: the surtaxes with the owner's residence (D-BP0: the city and the income stay in `.private/`) ─────────────────
//
// `.private/fixture_buste_paga/review-2026-12.json` may carry a `surtaxes` block, filled by hand on the Mac from the CU of
// the year and the payslips of the next one:
//   { "year": 2026, "residence": { "preset": "<cadastral code>" } | { "manual": {...} }, "R": <income>, "netTaxDue": <IRPEF>,
//     "advancePaid": <Σ municipal advance withheld>, "expected": { "regional": …, "municipal": …, "nextAdvance": … } }
const REVIEW = path.resolve(__dirname, '../.private/fixture_buste_paga/review-2026-12.json');
const surtaxCase = existsSync(REVIEW)
  ? (JSON.parse(readFileSync(REVIEW, 'utf8')) as {
      surtaxes?: {
        year: number;
        residence: ResidenceYear;
        R: number;
        netTaxDue: number;
        advancePaid?: number;
        expected: { regional: number; municipal: number; nextAdvance: number };
      };
    }).surtaxes
  : undefined;

describe.skipIf(!surtaxCase)('BP14 — the surtaxes with the real residence', () => {
  it('regional, municipal and the advance match the expected figures to the cent', () => {
    const c = surtaxCase!;
    const res = resolveResidence(c.residence, c.year);
    expect(res, 'the residence resolves (a known preset code or manual rates)').toBeDefined();
    const r = estimateSurtaxes(c.R, c.netTaxDue, res, c.advancePaid ?? 0, resolveTaxYear(c.year).params);
    if (r.status !== 'ok') throw new Error(r.status);
    expect(r.regional).toBe(c.expected.regional);
    expect(r.municipal).toBe(c.expected.municipal);
    expect(r.nextAdvance).toBe(c.expected.nextAdvance);
  });
});
