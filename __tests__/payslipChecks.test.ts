/**
 * Q1–Q9 on the nine synthetic payslips and, for each check, a red case made by moving one figure
 * (doc/buste-paga/README.md § 7, § 12, § 13 BP2). Figures are invented and round (WORKFLOW.md rule 7).
 */
import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { runChecks } from '@/lib/payslips/checks';
import { buildManualPayslip, validateManualForm } from '@/lib/payslips/manualEntry';
import { PAYSLIP_CATEGORIES, resolveCategory } from '@/lib/payslips/categories';
import { INTESA_CODES } from '@/lib/payslips/templates/intesaSanpaoloCodes';
import type { CheckId, PayslipData } from '@/types/payslip';

const DIR = path.resolve(__dirname, 'fixtures/payslips/generated');
const load = (m: number): PayslipData =>
  JSON.parse(readFileSync(path.join(DIR, `cedolino_2026-${String(m).padStart(2, '0')}.json`), 'utf8'));
const clone = (d: PayslipData): PayslipData => JSON.parse(JSON.stringify(d));
const byId = (rs: ReturnType<typeof runChecks>, id: CheckId) => rs.find((r) => r.id === id)!;

describe('the ten scenarios (March–December) pass every check', () => {
  it.each([3, 4, 5, 6, 7, 8, 9, 10, 11, 12])('month %i', (m) => {
    const rs = runChecks(load(m), m === 3 ? undefined : load(m - 1));
    expect(rs.map((r) => r.id)).toEqual(['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8', 'Q9', 'Q10', 'Q11']);
    expect(rs.filter((r) => !r.ok)).toEqual([]);
  });

  it('Q9 leaves the equity plan\'s taxable (923D) out: July is green', () => {
    // July: 2.500,00 salary + 40,00 further deduction (not taxable) − INPS 229,75 − health fund 25,00 = 2.245,25,
    // the printed month taxable. The 5.000,00 of 923D sits in the year-to-date row only; counting it would give 7.245,25.
    const july = load(7);
    expect(july.fiscal.M!.taxable).toBe(2245.25);
    const q9 = byId(runChecks(july, load(6)), 'Q9');
    expect(q9.ok).toBe(true);
    expect(q9.actual).toBe(2245.25);
  });

  it('Q6 adds the equity plan\'s tax and taxable to the year-to-date row in July', () => {
    // gross: A(June) + M(July) + 2.500,00 of 9260; taxable: A(June) + M(July) + 5.000,00 of 923D
    const june = load(6);
    const july = load(7);
    const gross = june.fiscal.A!.grossTax + july.fiscal.M!.grossTax + 2500;
    expect(july.fiscal.A!.grossTax).toBeCloseTo(gross, 2);
    expect(byId(runChecks(july, june), 'Q6').ok).toBe(true);
  });

  it('March has no previous payslip: Q6 reads A = M and Q8 says there is nothing to compare', () => {
    const rs = runChecks(load(3));
    expect(byId(rs, 'Q6').ok).toBe(true);
    expect(byId(rs, 'Q8').message).toMatch(/Primo cedolino/);
  });
});

describe('a red case for every check', () => {
  // March: earnings 2.540,00 = 2.500,00 + 40,00; deductions = INPS 229,75 + fiscal (418,83 + 55,00 = 473,83) = 703,58;
  // net 2.540,00 − 703,58 = 1.836,42.
  const march = () => clone(load(3));

  it('Q1: a line 1,00 € higher than the total → error', () => {
    const d = march();
    d.lines[0].amount = 2501;
    const r = byId(runChecks(d), 'Q1');
    expect(r).toMatchObject({ ok: false, severity: 'error', expected: 2540, actual: 2541 });
  });

  it('Q2: total deductions 1,00 € higher → error', () => {
    const d = march();
    d.totals.deductions += 1;
    expect(byId(runChecks(d), 'Q2')).toMatchObject({ ok: false, severity: 'error' });
  });

  it('Q3: net pay 1,00 € higher → error', () => {
    const d = march();
    d.totals.netPay += 1;
    const r = byId(runChecks(d), 'Q3');
    expect(r).toMatchObject({ ok: false, severity: 'error', expected: d.totals.netPay, actual: d.totals.netPay - 1 });
  });

  it('Q4: net tax 1,00 € higher than gross − deductions (522,16 − 103,33 = 418,83) → error', () => {
    const d = march();
    d.fiscal.M!.netTax = 419.83;
    expect(byId(runChecks(d), 'Q4')).toMatchObject({ ok: false, severity: 'error', actual: 418.83 });
  });

  it('Q5: the listed employment deduction 1,00 € off the printed total (103,33) → error', () => {
    const d = march();
    d.deductions.M!.employment = 104.33;
    expect(byId(runChecks(d), 'Q5')).toMatchObject({ ok: false, severity: 'error', expected: 103.33, actual: 104.33 });
  });

  it('Q6: April\'s year-to-date gross tax 1,00 € above March + April → warning naming the figure', () => {
    const d = clone(load(4));
    d.fiscal.A!.grossTax += 1;
    const r = byId(runChecks(d, load(3)), 'Q6');
    expect(r).toMatchObject({ ok: false, severity: 'warning' });
    expect(r.message).toMatch(/IRPEF lorda/);
  });

  it('Q7: contributions of 259,75 on 2.500,00 = 10,39% → warning', () => {
    const d = march();
    d.inps.M!.contributions = 259.75;
    const r = byId(runChecks(d), 'Q7');
    expect(r).toMatchObject({ ok: false, severity: 'warning' });
    expect(r.message).toMatch(/10,39%/);
  });

  it('Q8: March then May → April is missing', () => {
    const r = byId(runChecks(load(5), load(3)), 'Q8');
    expect(r).toMatchObject({ ok: false, severity: 'warning' });
    expect(r.message).toBe('Mancano i cedolini di aprile 2026.');
  });

  it('Q8 lists every missing month; December to January is consecutive', () => {
    const d = load(9);
    const may = load(5);
    expect(byId(runChecks(d, may), 'Q8').message).toBe('Mancano i cedolini di giugno 2026, luglio 2026, agosto 2026.');
    const dec = { ...load(5), period: '2025-12' };
    const jan = { ...load(5), period: '2026-01' };
    expect(byId(runChecks(jan, dec), 'Q8').ok).toBe(true);
  });

  it('Q9: month taxable 2,00 € above the lines\' (2.270,25), beyond ±1 € → warning; 1,00 € is tolerated', () => {
    const d = march();
    d.fiscal.M!.taxable = 2272.25;
    expect(byId(runChecks(d), 'Q9')).toMatchObject({ ok: false, severity: 'warning', actual: 2270.25 });
    d.fiscal.M!.taxable = 2271.25;
    expect(byId(runChecks(d), 'Q9').ok).toBe(true);
  });

  it('the tolerance of Q1–Q5 is two cents', () => {
    const d = march();
    d.totals.deductions += 0.02;
    expect(byId(runChecks(d), 'Q2').ok).toBe(true);
    d.totals.deductions += 0.01;
    expect(byId(runChecks(d), 'Q2').ok).toBe(false);
  });
});

describe('manual entry (D5)', () => {
  // earnings 2.500,00; INPS 9,19% = 229,75; taxable 2.270,25; gross 23% = 522,16; employment 103,33; net tax 418,83;
  // surtaxes 55,00 → fiscal total 473,83; net pay 2.500,00 − (229,75 + 473,83) = 1.796,42.
  const form = {
    period: '2026-03',
    earnings: 2500,
    inpsContributions: 229.75,
    irpefTaxable: 2270.25,
    grossTax: 522.16,
    employmentDeduction: 103.33,
    netTax: 418.83,
    surtaxesWithheld: 55,
    netPay: 1796.42,
  };

  it('builds a payslip with no lines whose month figures are the typed ones', () => {
    const d = buildManualPayslip(form);
    expect(d.lines).toEqual([]);
    expect(d.totals).toMatchObject({ socialSecurity: 229.75, fiscal: 473.83, deductions: 703.58, earnings: 2500, netPay: 1796.42, netIncapacity: 0 });
    expect(d.deductions.M).toEqual({ days: 31, employment: 103.33 });
    expect(d.inps.M).toEqual({ taxable: 2500, contributions: 229.75 });
  });

  it('turns the further deduction into an earnings line', () => {
    const d = buildManualPayslip({ ...form, furtherDeduction: 40 });
    expect(d.lines).toHaveLength(1);
    expect(d.lines[0]).toMatchObject({ category: 'furtherDeduction', column: 'earning', amount: 40 });
  });

  it('says «non verificabile» (never red) for what needs lines, and verifies the rest', () => {
    const rs = runChecks(buildManualPayslip(form), undefined, { manual: true });
    for (const id of ['Q1', 'Q2', 'Q3', 'Q9'] as CheckId[]) {
      expect(byId(rs, id).ok).toBe(true);
      expect(byId(rs, id).message).toMatch(/non verificabile/);
    }
    expect(rs.filter((r) => !r.ok)).toEqual([]);
    const wrong = buildManualPayslip({ ...form, netTax: 419.83 });
    expect(byId(runChecks(wrong, undefined, { manual: true }), 'Q4').ok).toBe(false);
  });

  it('refuses a form with a missing period or figure, in Italian', () => {
    expect(validateManualForm({ ...form, period: '2026-13' })).toEqual(['Indica il periodo (anno e mese).']);
    expect(validateManualForm({ ...form, netPay: undefined })).toEqual(['Indica il netto.']);
    expect(validateManualForm({ ...form, grossTax: -1 })).toEqual(["L'IRPEF lorda non può essere negativo."]);
    expect(() => buildManualPayslip({ ...form, period: '' })).toThrow();
  });
});

describe('categories', () => {
  it('the user\'s mapping wins over the template\'s, the template\'s over «Da classificare»', () => {
    const settings = { codeMappings: { e1: { '0RLM': { category: 'bonus' as const } } } };
    expect(resolveCategory('e1', '0RLM', settings, INTESA_CODES)).toEqual({ category: 'bonus', oneOff: true, source: 'settings' });
    expect(resolveCategory('e2', '0RLM', settings, INTESA_CODES)).toEqual({ category: 'baseSalary', oneOff: false, source: 'template' });
    expect(resolveCategory('e1', 'XXXX', settings, INTESA_CODES)).toEqual({ category: 'unclassified', oneOff: false, source: 'none' });
  });

  it('oneOff is the mapping\'s when written, else the category\'s default', () => {
    const settings = { codeMappings: { e1: { A: { category: 'bonus' as const, oneOff: false } } } };
    expect(resolveCategory('e1', 'A', settings, {}).oneOff).toBe(false);
    expect(resolveCategory('e1', '923D', undefined, INTESA_CODES).oneOff).toBe(true);
  });

  it('every mapped code uses a known category, and the equity plan\'s taxable is a taxable one', () => {
    for (const m of Object.values(INTESA_CODES)) expect(PAYSLIP_CATEGORIES[m.category]).toBeDefined();
    expect(PAYSLIP_CATEGORIES.equityPlanTaxable.taxable).toBe(true);
  });
});
