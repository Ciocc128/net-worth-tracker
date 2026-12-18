/**
 * The Intesa Sanpaolo template on the nine synthetic payslips (doc/buste-paga/README.md § 13 BP2):
 * the extraction equals the expected JSON field by field, the fingerprint tells it from another employer's page,
 * a misplaced amount goes to review, the IBAN is cut to four characters.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { extractPdfText, type PdfPage } from '@/lib/payslips/pdfText';
import { intesaSanpaolo } from '@/lib/payslips/templates/intesaSanpaolo';
import { DETECT_THRESHOLD, PAYSLIP_TEMPLATES, parserTag, pickTemplate } from '@/lib/payslips/templates';
import type { PayslipTemplate } from '@/lib/payslips/templates/types';
import { SCENARIO_MONTHS, SYNTHETIC_HEADER } from './fixtures/payslips/scenarios';
import layout from './fixtures/payslips/intesa-layout.json';
import { INTESA_FIELDS } from '@/lib/payslips/templates/intesaSanpaoloLayout';

const DIR = path.resolve(__dirname, 'fixtures/payslips/generated');
const name = (m: number) => `cedolino_2026-${String(m).padStart(2, '0')}`;
const pdf = (m: number) => new Uint8Array(readFileSync(path.join(DIR, `${name(m)}.pdf`)));
const expected = (m: number) => JSON.parse(readFileSync(path.join(DIR, `${name(m)}.json`), 'utf8'));

describe('layout table in lib equals the skeleton of the fixtures', () => {
  it('has the same 79 fields, edges and baselines', () => {
    expect(INTESA_FIELDS).toEqual(layout.fields);
  });
});

describe.each([...SCENARIO_MONTHS, 12])('synthetic payslip %i', (m) => {
  it('parses to the expected data, deep equal, with no issue', async () => {
    const pages = await extractPdfText(pdf(m));
    const { data, issues } = intesaSanpaolo.parse(pages);
    expect(data).toEqual(expected(m));
    expect(issues).toEqual([]);
  });

  it('is recognised (score ≥ 0,8)', async () => {
    const pages = await extractPdfText(pdf(m));
    expect(intesaSanpaolo.detect(pages)).toBeGreaterThanOrEqual(DETECT_THRESHOLD);
    const picked = pickTemplate(pages);
    expect(picked.template?.id).toBe('intesa-sanpaolo');
  });
});

describe('registry', () => {
  it('lists the Intesa template and tags a parser with its version', () => {
    expect(PAYSLIP_TEMPLATES.map((t) => t.id)).toEqual(['intesa-sanpaolo']);
    expect(parserTag(intesaSanpaolo)).toBe('intesa-sanpaolo@2');
  });

  it('scores below 0,3 on the page of another employer', () => {
    const other: PdfPage = {
      number: 1,
      width: 595,
      height: 842,
      items: [
        { str: 'ALTRA AZIENDA SRL', x: 14, y: 812, width: 80, height: 8, right: 94 },
        { str: 'CEDOLINO', x: 14, y: 800, width: 40, height: 8, right: 54 },
        { str: 'Totale', x: 14, y: 700, width: 30, height: 8, right: 44 },
        { str: '1.000,00', x: 100, y: 700, width: 38, height: 8, right: 138 },
      ],
    };
    expect(intesaSanpaolo.detect([other])).toBeLessThan(0.3);
    expect(pickTemplate([other])).toEqual({ template: null, reason: 'none' });
  });

  it('says tie for two templates with the same top score, no-text for a scan', async () => {
    const pages = await extractPdfText(pdf(3));
    const fake = (id: string, score: number): PayslipTemplate => ({ id, version: 1, label: id, detect: () => score, parse: () => { throw new Error('unused'); } });
    expect(pickTemplate(pages, [fake('a', 0.9), fake('b', 0.9)])).toEqual({ template: null, reason: 'tie' });
    expect(pickTemplate(pages, [fake('a', 0.9), fake('b', 0.85)]).template?.id).toBe('a');
    expect(pickTemplate([{ number: 1, width: 595, height: 842, items: [] }])).toEqual({ template: null, reason: 'no-text' });
  });
});

describe('details of the extraction', () => {
  it('leaves fund and health fund undefined in the first month and raises no issue', async () => {
    const { data, issues } = intesaSanpaolo.parse(await extractPdfText(pdf(3)));
    expect(data.pensionFund).toBeUndefined();
    expect(data.healthFund).toBeUndefined();
    expect(issues).toEqual([]);
  });

  it('keeps only the last four characters of the IBAN, and the whole string nowhere in the output', async () => {
    const result = intesaSanpaolo.parse(await extractPdfText(pdf(5)));
    expect(result.data.ibanLast4).toBe(SYNTHETIC_HEADER.ibanLast4);
    expect(JSON.stringify(result)).not.toContain(SYNTHETIC_HEADER.iban);
  });

  it('reads flags, reference months, quantity-only lines and the incapacity of July', async () => {
    const { data } = intesaSanpaolo.parse(await extractPdfText(pdf(7)));
    expect(data.lines[0]).toMatchObject({ code: '0RLM', flags: ['P', 'F'], quantity: 30, unitAmount: 83.3333, amount: 2500, column: 'earning' });
    const ticket = data.lines.find((l) => l.code === '2500')!;
    expect(ticket).toMatchObject({ referenceMonth: '06/26', quantity: 15, unitAmount: 8, category: 'mealVouchers' });
    expect(ticket.amount).toBeUndefined();
    expect(data.totals.netPay).toBe(0);
    expect(data.totals.netIncapacity).toBeGreaterThan(0);
  });

  it('records where each amount was read (RF-03)', async () => {
    const { sources } = intesaSanpaolo.parse(await extractPdfText(pdf(5)));
    const f = layout.fields['fiscal.M.grossTax'];
    expect(sources['fiscal.M.grossTax']).toMatchObject({ page: 1, section: 'fiscale', row: 'M', column: 'grossTax' });
    expect(Math.abs(sources['fiscal.M.grossTax'].x - f.right)).toBeLessThanOrEqual(0.5);
    expect(sources['lines.0.amount']).toMatchObject({ section: 'voci', row: '0RLM', column: 'earning' });
  });

  it('puts an amount moved 30 pt out of its column into review', async () => {
    const pages = await extractPdfText(pdf(5));
    const f = layout.fields['fiscal.M.grossTax'];
    const shifted: PdfPage[] = pages.map((p) => ({
      ...p,
      items: p.items.map((i) =>
        Math.abs(i.right - f.right) <= 0.6 && Math.abs(i.y - f.y) <= 0.6 ? { ...i, x: i.x + 30, right: i.right + 30 } : i,
      ),
    }));
    const { issues, data } = intesaSanpaolo.parse(shifted);
    expect(issues.some((i) => i.severity === 'warning' && /fuori colonna/.test(i.message))).toBe(true);
    expect(data.fiscal.M).toBeUndefined();
    expect(issues.some((i) => i.severity === 'error' && i.field === 'fiscal.M.grossTax')).toBe(true);
  });

  it('puts a voci amount moved 30 pt out of its column into review', async () => {
    const pages = await extractPdfText(pdf(5));
    const shifted: PdfPage[] = pages.map((p) => ({
      ...p,
      items: p.items.map((i) => (i.str === '40,00' ? { ...i, x: i.x - 30, right: i.right - 30 } : i)),
    }));
    const { issues, data } = intesaSanpaolo.parse(shifted);
    expect(issues.some((i) => /fuori colonna/.test(i.message))).toBe(true);
    expect(data.lines.find((l) => l.code === '/4W7')!.amount).toBeUndefined();
  });

  it('flags a code it does not know as unclassified', async () => {
    const pages = await extractPdfText(pdf(5));
    const shifted: PdfPage[] = pages.map((p) => ({ ...p, items: p.items.map((i) => (i.str === '/4W7' ? { ...i, str: 'ZZZZ' } : i)) }));
    const { data, issues } = intesaSanpaolo.parse(shifted);
    expect(data.lines.find((l) => l.code === 'ZZZZ')!.category).toBe('unclassified');
    expect(issues.some((i) => /ZZZZ/.test(i.message))).toBe(true);
  });
});
