import { describe, expect, it } from 'vitest';
import { buildScenarios } from './fixtures/payslips/scenarios';
import { toCents } from '@/lib/payslips/italianNumber';

const scenarios = buildScenarios();
const by = (period: string) => scenarios.find((s) => s.period === period)!.expected;
const sumLines = (d: ReturnType<typeof by>, col: string) =>
  d.lines.filter((l) => l.column === col && l.amount !== undefined).reduce((s, l) => s + toCents(l.amount!), 0);

describe('synthetic scenarios: reference figures worked by hand', () => {
  it('March (first month): INPS, taxable, gross, employment deduction, net tax', () => {
    const m = by('2026-03');
    // INPS 9,19% of 2.500,00 = 229,75.
    expect(m.inps.M!.contributions).toBe(229.75);
    // Taxable = 2.500,00 − 229,75 = 2.270,25 (no health fund in the first month).
    expect(m.fiscal.M!.taxable).toBe(2270.25);
    // Gross 23% = 2.270,25 × 0,23 = 522,1575 → 522,16.
    expect(m.fiscal.M!.grossTax).toBe(522.16);
    // Employment deduction for 31 days = 100,00 × 31/30 = 103,3333 → 103,33.
    expect(m.fiscal.M!.totalDeductions).toBe(103.33);
    // Net tax = 522,16 − 103,33 = 418,83.
    expect(m.fiscal.M!.netTax).toBe(418.83);
    // Fiscal total = 418,83 + surtaxes 40,00 + 15,00 = 473,83.
    expect(m.totals.fiscal).toBe(473.83);
    // Earnings 2.500,00 + 40,00 = 2.540,00; deductions 229,75 + 0 + 473,83 = 703,58; net 1.836,42.
    expect(m.totals.earnings).toBe(2540);
    expect(m.totals.deductions).toBe(703.58);
    expect(m.totals.netPay).toBe(1836.42);
    // First month: the year-to-date row equals the month row.
    expect(m.fiscal.A).toEqual(m.fiscal.M);
    expect(m.inps.A!.contributions).toBe(m.inps.M!.contributions);
    // No pension fund and no health fund yet.
    expect(m.pensionFund).toBeUndefined();
    expect(m.healthFund).toBeUndefined();
  });

  it('July (incapienza): plan tax 2.500,00 exceeds what is left, net is 0 and the shortfall is carried', () => {
    const j = by('2026-07');
    // Earnings 2.540,00. Deductions: line 9260 2.500,00 + INPS 229,75 + health 25,00 + fiscal.
    // Fiscal: taxable 2.245,25 → gross 516,4075 → 516,41; employment 103,33 (31 days); net tax 413,08; + 55,00 = 468,08.
    expect(j.totals.fiscal).toBe(468.08);
    // 2.500,00 + 229,75 + 25,00 + 468,08 = 3.222,83.
    expect(j.totals.deductions).toBe(3222.83);
    // 2.540,00 − 3.222,83 = −682,83: net to pay 0, shortfall 682,83.
    expect(j.totals.netPay).toBe(0);
    expect(j.totals.netIncapacity).toBe(682.83);
    // August carries the shortfall as the figurative line 9564.
    expect(by('2026-08').lines.find((l) => l.code === '9564')!.amount).toBe(682.83);
  });

  it('July year-to-date: the plan raises gross tax by 2.500,00 and taxable by 5.000,00, the month row does not', () => {
    const j = by('2026-07');
    const jun = by('2026-06');
    expect(toCents(j.fiscal.A!.grossTax)).toBe(toCents(jun.fiscal.A!.grossTax) + toCents(j.fiscal.M!.grossTax) + 250000);
    expect(toCents(j.fiscal.A!.taxable)).toBe(toCents(jun.fiscal.A!.taxable) + toCents(j.fiscal.M!.taxable) + 500000);
  });

  it('October: overtime in the time bank is quantity × unit, figurative: 2 × 17,143 = 34,286 → 34,29', () => {
    const l = by('2026-10').lines.find((x) => x.code === '4110')!;
    expect([l.quantity, l.unitAmount, l.amount, l.column]).toEqual([2, 17.143, 34.29, 'figurative']);
  });

  it('April: health fund counted twice, 4CD6 in deductions, tickets referring to two months back', () => {
    const a = by('2026-04');
    expect(a.healthFund!.employee).toBe(50);
    expect(a.lines.find((l) => l.code === '4CD6')).toMatchObject({ amount: 10, column: 'deduction' });
    expect(a.lines.find((l) => l.code === '2500')!.referenceMonth).toBe('03/26');
  });

  it('every month: tickets have no amount, 9PA2 only a unit amount, 91D4/91D6 are progressive', () => {
    for (const s of scenarios) {
      const t = s.expected.lines.find((l) => l.code === '2500')!;
      expect(t.amount).toBeUndefined();
      expect(t.quantity).toBeGreaterThan(0);
      const p = s.expected.lines.find((l) => l.code === '9PA2')!;
      expect([p.amount, p.quantity, p.unitAmount]).toEqual([undefined, undefined, 6]);
    }
    // Fund employer 125,00 a month from April: 125 × (m − 3).
    expect(by('2026-04').lines.find((l) => l.code === '91D4')!.amount).toBe(125);
    expect(by('2026-11').lines.find((l) => l.code === '91D4')!.amount).toBe(1000);
  });
});

describe('synthetic scenarios: consistent with Q1–Q9 by construction (checked independently of the builder)', () => {
  it.each(scenarios.map((s) => [s.period, s.expected] as const))('%s', (_p, d) => {
    // Q1: earnings lines = linesTotals.earnings = totals.earnings.
    expect(sumLines(d, 'earning')).toBe(toCents(d.linesTotals.earnings));
    expect(toCents(d.linesTotals.earnings)).toBe(toCents(d.totals.earnings));
    // Q2: deduction lines + INPS + funds + fiscal = deductions.
    expect(sumLines(d, 'deduction') + toCents(d.totals.socialSecurity) + toCents(d.totals.fundsAndHealth) + toCents(d.totals.fiscal)).toBe(toCents(d.totals.deductions));
    // totals.fiscal = net tax M + surtaxes M.
    const sur = Object.values(d.surtaxes.M ?? {}).reduce((s, v) => s + toCents(v ?? 0), 0);
    expect(toCents(d.fiscal.M!.netTax) + sur).toBe(toCents(d.totals.fiscal));
    // Q3: earnings − deductions = net − incapacity.
    expect(toCents(d.totals.earnings) - toCents(d.totals.deductions)).toBe(toCents(d.totals.netPay) - toCents(d.totals.netIncapacity));
    // Q4: gross − deductions = net, month and year to date.
    for (const r of ['M', 'A'] as const) expect(toCents(d.fiscal[r]!.grossTax) - toCents(d.fiscal[r]!.totalDeductions)).toBe(toCents(d.fiscal[r]!.netTax));
    // Q9: month taxable = salary − INPS − the employee's health fund − a fund contribution withheld on a line (April:
    // 2.500,00 − 229,75 − 50,00 − 10,00 = 2.210,25, as the real April payslip does with 4CD6).
    const fundLine = d.lines.filter((l) => l.column === 'deduction' && l.category === 'pensionFund').reduce((n, l) => n + toCents(l.amount ?? 0), 0);
    expect(toCents(d.fiscal.M!.taxable)).toBe(toCents(2500) - toCents(d.inps.M!.contributions) - toCents(d.healthFund?.employee ?? 0) - fundLine);
    // INPS rate inside 9,0–9,5% (Q7).
    const rate = d.inps.M!.contributions / d.inps.M!.taxable;
    expect(rate).toBeGreaterThan(0.09);
    expect(rate).toBeLessThan(0.095);
    // The header never carries the whole IBAN.
    expect(d.ibanLast4).toHaveLength(4);
  });

  it('Q6: year to date = previous + month (+ the plan on gross and taxable), month after month', () => {
    for (let i = 1; i < scenarios.length; i++) {
      const prev = scenarios[i - 1].expected;
      const cur = scenarios[i].expected;
      const plan = cur.lines.filter((l) => l.category === 'equityPlanTax').reduce((s, l) => s + toCents(l.amount!), 0);
      const planTaxable = cur.lines.filter((l) => l.category === 'equityPlanTaxable').reduce((s, l) => s + toCents(l.amount!), 0);
      expect(toCents(cur.fiscal.A!.grossTax)).toBe(toCents(prev.fiscal.A!.grossTax) + toCents(cur.fiscal.M!.grossTax) + plan);
      expect(toCents(cur.fiscal.A!.taxable)).toBe(toCents(prev.fiscal.A!.taxable) + toCents(cur.fiscal.M!.taxable) + planTaxable);
      expect(toCents(cur.inps.A!.contributions)).toBe(toCents(prev.inps.A!.contributions) + toCents(cur.inps.M!.contributions));
      expect(cur.deductions.A!.days).toBe(prev.deductions.A!.days + cur.deductions.M!.days);
    }
  });
});
