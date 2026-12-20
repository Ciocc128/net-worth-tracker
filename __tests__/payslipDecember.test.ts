/**
 * DB1 (doc/buste-paga/README.md § 21, R1–R5, criteria DB-K1–DB-K4): the December payslip on the synthetic scenario.
 * Every figure is invented and round (WORKFLOW.md rule 7); the hand-worked reference is in the comment of `buildDecember`
 * (`__tests__/fixtures/payslips/scenarios.ts`).
 */
import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { runChecks } from '@/lib/payslips/checks';
import { lineAmount, parseItalianAmount } from '@/lib/payslips/italianNumber';
import { PAYSLIP_CATEGORIES, resolveCategory } from '@/lib/payslips/categories';
import { extractPdfText } from '@/lib/payslips/pdfText';
import { intesaSanpaolo } from '@/lib/payslips/templates/intesaSanpaolo';
import { INTESA_CODES } from '@/lib/payslips/templates/intesaSanpaoloCodes';
import { visibleFields } from '@/lib/payslips/intake/review';
import { buildBenefits } from '@/lib/payslips/summary/history';
import { applyReprocess, defaultAccepted, diffReprocess, needsReprocess } from '@/lib/payslips/intake/reprocess';
import type { CheckId, Payslip, PayslipData } from '@/types/payslip';
import { buildDecemberScenario, buildScenarios } from './fixtures/payslips/scenarios';

const DIR = path.resolve(__dirname, 'fixtures/payslips/generated');
const december = buildDecemberScenario().expected;
const november = buildScenarios()[8].expected;
const clone = (d: PayslipData): PayslipData => JSON.parse(JSON.stringify(d));
const byId = (rs: ReturnType<typeof runChecks>, id: CheckId) => rs.find((r) => r.id === id)!;
const decemberPdf = () => new Uint8Array(readFileSync(path.join(DIR, 'cedolino_2026-12.pdf')));

describe('DB-K1: the minus in tail (R1)', () => {
  it('reads a minus at either end, never both', () => {
    expect(parseItalianAmount('1.000,00-')).toBe(-1000);
    expect(parseItalianAmount('-1.000,00')).toBe(-1000);
    expect(parseItalianAmount('-1.000,00-')).toBeNull();
    expect(parseItalianAmount('12,5-')).toBe(-12.5);
    expect(parseItalianAmount('-')).toBeNull();
    expect(parseItalianAmount('12,50')).toBe(12.5);
  });
});

describe('DB-K2: the template on the December payslip (R2, R3)', () => {
  it('returns the C rows with their empty cells as zero, the header components, and no issue', async () => {
    const { data, issues } = intesaSanpaolo.parse(await extractPdfText(decemberPdf()));
    expect(issues).toEqual([]);
    expect(data.fiscal.C).toEqual({ taxable: 0, grossTax: -200, totalDeductions: 30, netTax: -230 });
    expect(data.deductions.C).toEqual({ days: 0, employment: 30 });
    expect(data.inps.C).toEqual({ taxable: 0, contributions: 0, ivs1pct: -25 });
    expect(data.salaryComponents).toEqual([
      { label: 'STIPENDIO', amount: 2440 },
      { label: 'AD PERS. ASSORBIBILE', amount: 50 },
      { label: 'CONCORSO SPESE TRAM', amount: 10 },
    ]);
    expect(data).toEqual(december);
  });

  it('a payslip without a C row returns none', async () => {
    const pdf = new Uint8Array(readFileSync(path.join(DIR, 'cedolino_2026-11.pdf')));
    const { data } = intesaSanpaolo.parse(await extractPdfText(pdf));
    expect(data.fiscal.C).toBeUndefined();
    expect(data.deductions.C).toBeUndefined();
    expect(data.inps.C).toBeUndefined();
    expect(data).toEqual(november);
  });
});

describe('DB-K3: Q1–Q11 on the December payslip (R4, R5)', () => {
  it('all pass', () => {
    const rs = runChecks(december, november);
    expect(rs.filter((r) => !r.ok)).toEqual([]);
    expect(byId(rs, 'Q10').ok).toBe(true);
    expect(byId(rs, 'Q11').ok).toBe(true);
  });

  it('Q9 fails when 9R62 is mapped on otherDeduction: the recalculation reduces the taxable', () => {
    // taxable by the lines: 2.500,00 + 2.075,00 − INPS 420,44 − health 47,83 − 100,00 (9R62) = 4.006,73;
    // without the 100,00 the lines give 4.106,73, 100,00 above the printed month (the tolerance of Q9 is ±1,00).
    const wrong = clone(december);
    for (const l of wrong.lines) if (l.code === '9R62') l.category = 'otherDeduction';
    const q9 = byId(runChecks(wrong, november), 'Q9');
    expect(q9.ok).toBe(false);
    expect(q9.actual).toBe(4106.73);
    expect(q9.expected).toBe(4006.73);
    expect(PAYSLIP_CATEGORIES.equityPlanRecalc.reducesTaxable).toBe(true);
  });

  it('Q10 fails by 0,10 when the fiscal total is moved by 0,10', () => {
    // 818,22 (net tax of M) − 230,00 (row C) + 55,00 (surtaxes) = 643,22
    const moved = clone(december);
    moved.totals.fiscal = 643.32;
    const q10 = byId(runChecks(moved, november), 'Q10');
    expect(q10.ok).toBe(false);
    expect(q10.severity).toBe('error');
    expect(q10.actual).toBe(643.22);
    expect(q10.expected).toBe(643.32);
  });

  it('Q10 on a month with no row C is the old identity: net tax + surtaxes = fiscal total', () => {
    expect(byId(runChecks(november, buildScenarios()[7].expected), 'Q10').ok).toBe(true);
  });

  it('Q11 warns when the header rows do not add up, and is unverifiable without them', () => {
    const off = clone(december);
    off.salaryComponents![0].amount = 2430;
    const q11 = byId(runChecks(off, november), 'Q11');
    expect(q11.ok).toBe(false);
    expect(q11.severity).toBe('warning');
    const none = clone(december);
    delete none.salaryComponents;
    expect(byId(runChecks(none, november), 'Q11').ok).toBe(true);
  });

  it('a failed check prints euros, not cents: Q1 on 2.286,11 € says «2.286,11 €» (was «228.611,00 €»)', () => {
    const bad = clone(december);
    bad.totals.earnings = 2286.11;
    const q1 = byId(runChecks(bad, november), 'Q1');
    expect(q1.ok).toBe(false);
    expect(q1.message.replace(/\u00a0/g, ' ')).toContain('2.286,11 €');
    expect(q1.message).not.toContain('228.611');
  });
});

describe('DB-K4: the new codes and the inverted sign (R4)', () => {
  it('maps the five new codes', () => {
    const cat = (code: string) => resolveCategory(undefined, code, undefined, INTESA_CODES);
    expect(cat('5WTD').category).toBe('thirteenth');
    expect(cat('/4Y8').category).toBe('furtherDeduction');
    expect(cat('1137').category).toBe('otherDeduction');
    expect(cat('9R62').category).toBe('equityPlanRecalc');
    expect(cat('6CA6')).toMatchObject({ category: 'healthFundEmployer', invertSign: true });
    expect(cat('0RLM').invertSign).toBeUndefined();
  });

  it('lineAmount of 6CA6 printed −50,00 is +50,00; every other line counts as printed', () => {
    const l = december.lines.find((x) => x.code === '6CA6')!;
    expect(l.amount).toBe(-50);
    expect(l.invertSign).toBe(true);
    expect(lineAmount(l)).toBe(50);
    expect(lineAmount(december.lines.find((x) => x.code === '9R62')!)).toBe(100);
  });

  it('the benefits of the year grow by 50,00 with the December payslip', () => {
    const slip = (d: PayslipData, i: number): Payslip =>
      ({ ...d, id: `p${i}`, userId: 'u', accountId: 'u', employerId: 'e', sequence: 1, parser: 'intesa-sanpaolo@2', manualEdits: {}, checks: [], fieldSources: {}, createdAt: 0, updatedAt: 0 }) as unknown as Payslip;
    const nine = buildScenarios().map((s, i) => slip(s.expected, i));
    const withDec = [...nine, slip(december, 99)];
    const before = buildBenefits(nine, 2026)!;
    const after = buildBenefits(withDec, 2026)!;
    // December's fund 249,50 and the health fund 75,00 + 50,00 (6CA6) enter too: isolate the 6CA6 by the health share.
    expect(after.healthEmployer - before.healthEmployer).toBe(75 + 50);
  });
});

describe('«Rielabora» on a payslip saved before DB1', () => {
  const old = (): Payslip => {
    const saved = clone(november);
    delete saved.salaryComponents;
    return { ...saved, id: 'p', userId: 'u', accountId: 'u', employerId: 'e', sequence: 1, parser: 'intesa-sanpaolo@1', manualEdits: {}, checks: [], fieldSources: {}, createdAt: 0, updatedAt: 0 } as unknown as Payslip;
  };

  it('the template is newer than the saved tag, so the payslip is offered for it', () => {
    expect(needsReprocess({ parser: 'intesa-sanpaolo@1', fileId: 'f' })).toBe(true);
  });

  it('the header components arrive with the new reading, and the unchanged figures raise no difference', () => {
    const diffs = diffReprocess(old(), november);
    expect(diffs).toEqual([]);
    const { patch } = applyReprocess({ saved: old(), fresh: november, freshSources: {}, freshParser: 'intesa-sanpaolo@2', diffs, accepted: defaultAccepted(diffs), all: [] });
    expect(patch.salaryComponents).toEqual(november.salaryComponents);
    expect(patch.parser).toBe('intesa-sanpaolo@2');
  });

  it('a line that only differs by its inverted sign is a difference', () => {
    const saved = { ...old(), lines: december.lines.map((l) => (l.code === '6CA6' ? { ...l, invertSign: undefined } : l)) } as Payslip;
    const diffs = diffReprocess(saved, december);
    expect(diffs.filter((d) => d.kind === 'line').map((d) => d.path)).toContain('lines.6CA6#1');
  });
});

describe('the review window and the detail show the C rows when the payslip has them (R2)', () => {
  it('lists the three C sections for December and none for November', () => {
    const sectionsOf = (d: PayslipData) => [...new Set(visibleFields(d).map((f) => f.section))];
    expect(sectionsOf(december)).toEqual(expect.arrayContaining(['inpsC', 'fiscaleC', 'detrazioniC']));
    expect(sectionsOf(november).filter((s) => s.endsWith('C'))).toEqual([]);
    expect(visibleFields(december).find((f) => f.path === 'fiscal.C.netTax')).toBeDefined();
  });
});
