/**
 * DB2 (doc/buste-paga/README.md § 21, R6–R13, criteria DB-K5–DB-K10): the engine on December and the consuntivo, on the nine
 * synthetic months plus the synthetic December (`buildAllScenarios`). Every figure is invented and round (WORKFLOW.md rule 7);
 * the hand-worked reference sits in each test's comment.
 */
import { describe, expect, it } from 'vitest';
import { employmentDeductionRaw, furtherDeductionRaw } from '@/lib/payslips/tax/formulas';
import { TAX_YEAR_2026 } from '@/lib/payslips/tax/years/2026';
import { thirteenthBaseOf } from '@/lib/payslips/tax/projection';
import { buildFiscalYear, describeActualYear, describeSettlementAccount, selectFiscalStrip } from '@/lib/payslips/summary/fiscalYear';
import { buildPlanActual } from '@/lib/payslips/summary/planCost';
import { describeDecemberSettlement } from '@/lib/payslips/summary/decemberRow';
import { explodePayslip } from '@/lib/payslips/summary/exploded';
import { describeExpectedAmount, expectedAmounts, parseExpectedInput } from '@/lib/payslips/expectedLines';
import { toCents } from '@/lib/payslips/italianNumber';
import type { ExpectedLine, Payslip, PayslipSettings } from '@/types/payslip';
import { EMPTY_DRAFT, EURO, typeDraft } from '@/lib/utils/numberInput';
import { buildAllScenarios, buildScenarios } from './fixtures/payslips/scenarios';

const fig = (text: string) => typeDraft(EMPTY_DRAFT, text, EURO);

const asPayslip = (s: { expected: Omit<Payslip, 'id' | 'userId' | 'accountId' | 'employerId' | 'sequence' | 'parser' | 'fieldSources' | 'manualEdits' | 'checks' | 'createdAt' | 'updatedAt'> }, i: number): Payslip =>
  ({ ...s.expected, id: `p${i}`, userId: 'u', accountId: 'u', employerId: 'e', sequence: 1, parser: 'intesa-sanpaolo@2', fieldSources: {}, manualEdits: {}, checks: [], createdAt: new Date(), updatedAt: new Date() }) as Payslip;
const year = (): Payslip[] => buildAllScenarios().map(asPayslip);
const nine = (): Payslip[] => buildScenarios().map(asPayslip);
const settings = (expected: ExpectedLine[] = []): PayslipSettings => ({
  userId: 'u',
  employers: [{ id: 'e', name: 'Datore di prova' }],
  codeMappings: {},
  residenceByYear: {},
  ...(expected.length > 0 ? { expectedLines: { e: expected } } : {}),
});
const ok = (m: ReturnType<typeof buildFiscalYear>) => {
  if (m.status !== 'ok') throw new Error(`model ${m.status}`);
  return m;
};
/** The health fund printed as 1,10% of the pay (the synthetic months print a fixed 25,00 € without a percent). */
const withHealthPercent = (list: Payslip[]) => list.map((p) => ({ ...p, healthFund: { ...(p.healthFund ?? {}), percent: 1.1 } }));

describe('DB-K5: the +65 € of art. 13 stays whole (R6)', () => {
  it('R = 30.000, 305 days', () => {
    // coefficient (50.000 − 30.000) / 22.000 = 0,90909… → 0,9090; 1.910 × 0,9090 = 1.736,19; × 305/365 = 1.450,79; + 65 = 1.515,79
    // (before DB2 the engine gave 1.505,10: the 65 € prorated too).
    expect(employmentDeductionRaw(30000, 305, TAX_YEAR_2026)).toBeCloseTo(1515.79, 2);
    // further deduction, R = 36.000: 1.000 × (40.000 − 36.000) / 8.000 = 500,00 × 305/365 = 417,81
    expect(furtherDeductionRaw(36000, 305, TAX_YEAR_2026)).toBeCloseTo(417.81, 2);
  });

  it('no +65 € with no day worked, and none below 25.000', () => {
    expect(employmentDeductionRaw(30000, 0, TAX_YEAR_2026)).toBe(0);
    // R = 24.000, 365 days: 1.910 + 1.190 × 4.000/13.000 (0,3076) = 1.910 + 366,04 = 2.276,04, no bonus
    expect(employmentDeductionRaw(24000, 365, TAX_YEAR_2026)).toBeCloseTo(2276.04, 2);
  });
});

describe('DB-K6: the thirteenth on the header without the tram (R3, R7)', () => {
  it('base 2.490,00, gross 2.075,00, health fund 22,83', () => {
    const dec = year()[9];
    // STIPENDIO 2.440 + AD PERS. ASSORBIBILE 50 = 2.490,00; CONCORSO SPESE TRAM 10 out.
    expect(thirteenthBaseOf(dec)).toBe(2490);
    expect(thirteenthBaseOf({ monthlySalary: 2500 })).toBe(2500);
    const est = ok(buildFiscalYear(withHealthPercent(year()), 2026, settings())).estimate!;
    // hired 01/03: 10 months → 2.490 × 10/12 = 2.075,00
    expect(est.thirteenthGross).toBe(2075);
    // 2.075,00 × 1,10% = 22,825 → 22,83 (the payslip rounds half up)
    expect(est.decemberParts.thirteenthHealth).toBe(2283);
    // funds = the last month's 25,00 + 22,83
    expect(est.decemberParts.funds).toBe(4783);
  });

  it('without a printed percent the thirteenth pays no health fund', () => {
    const est = ok(buildFiscalYear(year(), 2026, settings())).estimate!;
    expect(est.decemberParts.thirteenthHealth).toBe(0);
    expect(est.decemberParts.funds).toBe(2500);
  });
});

describe('DB-K7: an expected line with an amount (R8)', () => {
  const prosolidar: ExpectedLine = { code: '1137', months: [12], amount: 10, column: 'deduction' };

  it('the input reads amount and column, and wants months with an amount', () => {
    expect(parseExpectedInput('1137', '', '12', fig('10,00'), 'deduction')).toEqual({ value: prosolidar });
    expect(parseExpectedInput('1137', '', '', fig('10,00')).error).toMatch(/mesi/);
    expect(describeExpectedAmount(prosolidar)).toBe('10,00\u00a0€ in trattenuta');
  });

  it('December’s estimated net drops by 10,00; the income does not move (1137 does not reduce the taxable)', () => {
    expect(expectedAmounts(settings([prosolidar]), 'e')).toEqual([{ month: 12, net: -10, taxable: 0, code: '1137', label: expect.any(String) }]);
    const without = ok(buildFiscalYear(nine(), 2026, settings())).estimate!;
    const withLine = ok(buildFiscalYear(nine(), 2026, settings([prosolidar]))).estimate!;
    expect(toCents(without.decemberNet) - toCents(withLine.decemberNet)).toBe(1000);
    expect(withLine.decemberParts.expected).toBe(-1000);
    expect(withLine.due).toEqual(without.due);
  });
});

describe('DB-K8: the plan’s recalculation is «non stimato» (R9)', () => {
  it('with a plan in the year', () => {
    const m = ok(buildFiscalYear(nine(), 2026, settings()));
    expect(m.estimate!.planRecalc).toBe('notEstimated');
    // the net does not contain it: 5.473,35 = (2.500 + 2.075) − 420,44 INPS − 25,00 − (−1.398,79) − 55,00
    expect(m.estimate!.decemberNet).toBe(5473.35);
    expect(describeSettlementAccount(m)!.december).toMatch(/ricalcolo del piano non è stimato/);
  });

  it('without a plan the row is absent', () => {
    const noPlan = nine().map((p) => ({ ...p, lines: p.lines.filter((l) => l.category !== 'equityPlanTaxable' && l.category !== 'equityPlanTax' && l.category !== 'equityPlanExempt') }));
    const m = ok(buildFiscalYear(noPlan, 2026, settings()));
    expect(m.estimate!.planRecalc).toBeNull();
    expect(describeSettlementAccount(m)!.december).not.toMatch(/ricalcolo/);
  });
});

describe('DB-K9: the consuntivo adds up (R10, R11)', () => {
  const m = ok(buildFiscalYear(year(), 2026, settings()));
  const actual = m.actual!;

  it('the causes add up to the real saldo', () => {
    // Real saldo (engine sign, + = withheld): December's net tax M 818,22 + row C −230,00 − the further deduction paid in December
    // (40,00 of the month + 200,00 of its conguaglio, /4Y8) = +348,22. Causes on printed figures: plan −1.252,61 · deductions −(row C 30,00 + further 200,00) = −230,00 · the rest
    // +1.830,83; −1.252,61 − 230,00 + 1.830,83 = 348,22.
    expect(actual.december).toBe(348.22);
    expect(actual.breakdown.equityPlan).toBe(-1252.61);
    expect(actual.breakdown.deductions).toBe(-230);
    expect(actual.breakdown.decemberAndThirteenth).toBe(1830.83);
    const sum = actual.causes.reduce((s, c) => s + toCents(c.engine), 0);
    // D-BP82: the rows are the conguaglio (−430,00); December's IRPEF, 818,22 − 40,00 = 778,22, is apart and makes the saldo.
    expect(actual.breakdown.decemberTax).toBe(778.22);
    expect(sum).toBe(-43000);
    expect(sum + toCents(actual.breakdown.decemberTax!)).toBe(34822);
    // D-BP80: the headline is the conguaglio alone; the saldo, 348,22 withheld, is in the sentence.
    const verdict = describeActualYear(actual, m.comparison, 2026);
    expect(verdict.headline).toBe('A dicembre il conguaglio ti ha rimborsato 430,00\u00a0€.');
    expect(verdict.sentence[0].text).toContain('Saldo di dicembre: 348,22\u00a0€ trattenuti, cioè');
    expect(verdict.sentence[0].text).toContain('di IRPEF del mese meno i 430,00\u00a0€ di conguaglio.');
  });

  it('the net’s items add up to the gap to the cent, 9R62 and 1137 by name', () => {
    // estimated 5.473,35, real 3.593,51 → gap −1.879,84 = cassa −22,83 (the thirteenth's share, no percent printed in November)
    // − IRPEF 1.747,01 − 1137 10,00 − 9R62 100,00
    expect(actual.net!.estimated).toBe(5473.35);
    expect(actual.net!.real).toBe(3593.51);
    expect(actual.net!.gap).toBe(-1879.84);
    expect(actual.net!.items.reduce((s, i) => s + toCents(i.gap), 0)).toBe(toCents(actual.net!.gap));
    expect(actual.net!.items.map((i) => i.id)).toEqual(['funds', 'irpef', 'line:1137', 'line:9R62']);
  });

  it('the strip reads the printed income', () => {
    const income = selectFiscalStrip(m).find((c) => c.label === 'Reddito dell’anno · reale');
    expect(income?.value).toBe(29203.98);
  });

  it('with the expected 1137 and the health percent, those two gaps close', () => {
    const m2 = ok(buildFiscalYear(withHealthPercent(year()), 2026, settings([{ code: '1137', months: [12], amount: 10, column: 'deduction' }])));
    const items = m2.actual!.net!.items;
    expect(items.find((i) => i.id === 'funds')).toBeUndefined();
    expect(items.find((i) => i.id === 'line:1137')).toBeUndefined();
    expect(items.reduce((s, i) => s + toCents(i.gap), 0)).toBe(toCents(m2.actual!.net!.gap));
  });
});

describe('DB-K10: the plan as printed (R12)', () => {
  it('refund, recalculation, IRPEF and deductions', () => {
    // R = 29.203,98 (row A + row C), 306 days; T = 5.000,00, recalc 9R62 100,00 → R₀ = 29.203,98 − 5.000 + 100 = 24.303,98.
    // IRPEF: 28.000 × 23% + 1.203,98 × 33% = 6.837,31; R₀ × 23% = 5.589,92 → 1.247,39 more.
    // Art. 13 at R₀: 1.910 + 1.190 × 0,2843 = 2.248,32 × 306/365 = 1.884,89, no +65 (R₀ < 25.000);
    //         at R:  1.910 × 0,9452 = 1.805,33 × 306/365 = 1.513,51 + 65 = 1.578,51 → 306,38 lost (the further deduction is 1.000 ×
    //         306/365 = 838,36 at both). Refund 1.000,00 typed in July: net 900,00; saldo 900,00 − 1.247,39 − 306,38 = −653,77.
    const list = year().map((p) => (p.period === '2026-07' ? { ...p, offPayslip: [{ kind: 'sellToCoverRefund' as const, amount: 1000 }] } : p));
    const m = ok(buildFiscalYear(list, 2026, settings()));
    expect(m.actual!.R).toBe(29203.98);
    expect(buildPlanActual(m, list, 2026)).toEqual({
      refundGross: 1000,
      recalc: 100,
      refundNet: 900,
      irpefMore: 1247.39,
      lostDeductions: 306.38,
      saldo: -653.77,
      surtaxes: null,
      charge: null,
    });
  });
});

describe('R13: the conguaglio in the Esploso', () => {
  it('row C goes to the IRPEF columns, never to the surtaxes', () => {
    const dec = year()[9];
    const e = explodePayslip(dec);
    // net tax M 818,22 + row C −230,00 − the further deduction in the earnings (40,00 of the month + 200,00 of its conguaglio)
    expect(e.further).toBe(24000);
    expect(e.netTax).toBe(toCents(dec.fiscal.M!.netTax) - 23000 - 24000);
    expect(e.netTax).toBe(34822);
    expect(e.surtaxes).toBe(5500);
  });

  it('the thin row under December', () => {
    const m = ok(buildFiscalYear(year(), 2026, settings()));
    expect(describeDecemberSettlement(m.actual!, m.estimate!.december, m.estimate!.conguaglio)).toEqual({
      text: 'di cui conguaglio +430,00\u00a0€ a tuo favore (riga C e conguaglio dell’ulteriore detrazione) · conguaglio stimato a novembre +2.383,54\u00a0€ a tuo favore',
      favour: true,
    });
  });
});
