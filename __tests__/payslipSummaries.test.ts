/**
 * The summaries behind the tiles of Cedolini and Anno fiscale (doc/buste-paga/README.md § 11.3–11.4, D-BP19…D-BP27).
 * Figures are invented and round (WORKFLOW.md rule 7); the reference values are worked out by hand from the nine
 * synthetic scenarios (March–November 2026, `__tests__/fixtures/payslips/scenarios.ts`), in the comment above each assertion.
 *
 * The facts of the scenarios, from their own lines:
 *   - every month: earnings 2.540,00 (retribuzione 2.500,00 + ulteriore detrazione 40,00), INPS 229,75, addizionali 55,00;
 *   - IRPEF netta by month: 418,83 · 408,36 · 413,08 · 416,41 · 413,08 · 413,08 · 416,41 · 413,08 · 416,41 (Σ 3.728,74 =
 *     the A row of November, 6.228,74, minus the plan's tax 2.500,00 withheld in July);
 *   - «cassa e altre»: 60,00 in April (health 50 + pension fund 10), 25,00 (health) in each of the other six months from May,
 *     none in March: Σ 235,00, of which health 50 + 7 × 25 = 225,00 and other 10,00;
 *   - the employer put beside the payslips: pension fund 8 × 125 = 1.000,00, health fund 150 + 7 × 75 = 675,00, meal
 *     vouchers 9 × (15 × 8 + 5 × 5) = 9 × 145 = 1.305,00.
 */
import { describe, expect, it } from 'vitest';
import { buildFiscalStrip, buildFiscalVerdict, buildFiscalYear, describeIncomeGap, formatFavour, mainCause } from '@/lib/payslips/summary/fiscalYear';
import { benefitBranches, buildGrossFlow, payslipBranches, type December } from '@/lib/payslips/summary/grossFlow';
import {
  buildBenefits,
  buildCascade,
  buildCumulative,
  buildNetByMonth,
  buildOvertime,
  buildRalByYear,
  buildRates,
} from '@/lib/payslips/summary/history';
import { toCents } from '@/lib/payslips/italianNumber';
import { buildScenarios } from './fixtures/payslips/scenarios';
import type { Payslip, PayslipSettings } from '@/types/payslip';

function slips(year = 2026, salaryDelta = 0): Payslip[] {
  return buildScenarios().map((s, i) => ({
    ...s.expected,
    period: `${year}-${s.expected.period.slice(5)}`,
    monthlySalary: (s.expected.monthlySalary ?? 0) + salaryDelta,
    id: `p${year}-${i}`,
    userId: 'u',
    accountId: 'u',
    employerId: 'e',
    sequence: 1,
    parser: 'intesa-sanpaolo@1',
    fieldSources: {},
    manualEdits: {},
    checks: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  }));
}

// E7 of the dossier: a region with a single 1,50% rate, a municipality at 0,80% above 10.000 €.
const RESIDENCE = {
  region: 'Regione X',
  municipality: 'Comune Y',
  regionalBrackets: [{ upTo: null, rate: 1.5 }],
  municipalRate: 0.8,
  municipalExemptionThreshold: 10000,
};
const settings = (withResidence: boolean): PayslipSettings => ({
  userId: 'u',
  employers: [{ id: 'e', name: 'Datore di prova' }],
  codeMappings: {},
  residenceByYear: withResidence ? { '2026': RESIDENCE } : {},
});

describe('buildGrossFlow — «Dove va il lordo» (D-BP22)', () => {
  const flow = buildGrossFlow(slips(), 2026);
  const by = (id: string) => flow.branches.find((b) => b.id === id)?.amount;

  it('the branches on the right add up to the gross in the payslip to the cent', () => {
    // Gross in the payslip: 9 × 2.540,00 = 22.860,00.
    expect(flow.gross).toBe(22860);
    const sum = payslipBranches(flow).reduce((s, b) => s + toCents(b.amount), 0);
    expect(sum).toBe(2286000);
  });

  it('every branch is the hand-worked figure', () => {
    // Collected: 1.836,42 + 1.786,89 + 1.817,17 + 1.813,84 + (−682,83 in July) + 1.817,17 + 1.813,84 + 1.817,17 + 1.813,84.
    expect(by('collected')).toBe(13833.51);
    expect(by('irpef')).toBe(3728.74); // the nine netta, see the header
    expect(by('planTaxes')).toBe(2500);
    expect(by('surtaxes')).toBe(495); // 9 × (40 + 15)
    expect(by('inps')).toBe(2067.75); // 9 × 229,75
    expect(by('healthYours')).toBe(225); // 50 + 7 × 25
    expect(by('otherDeductions')).toBe(10); // the pension fund's 4CD6 of April
  });

  it('the employer’s benefits are a separate source and not part of the sum', () => {
    const benefits = benefitBranches(flow);
    expect(benefits.map((b) => [b.id, b.amount])).toEqual([
      ['mealVouchers', 1305],
      ['pensionEmployer', 1000],
      ['healthEmployer', 675],
    ]);
    expect(flow.benefitsTotal).toBe(2980);
    expect(benefits.every((b) => b.share === null)).toBe(true);
  });

  it('the share is on the gross in the payslip: the net is 13.833,51 / 22.860,00 = 60,51%', () => {
    expect(flow.branches.find((b) => b.id === 'collected')!.share).toBeCloseTo(60.514, 3);
  });

  it('with the estimated December the branches still add up to the cent, and the net matches the engine within a cent', () => {
    const all = slips();
    const model = buildFiscalYear(all, 2026, settings(true));
    if (model.status !== 'ok' || !model.estimate) throw new Error('expected an estimate');
    const last = all[all.length - 1];
    const december: December = { last, estimate: model.estimate, inpsRate: model.projection.inpsRate, monthlySalary: model.projection.monthlySalary };
    const withDec = buildGrossFlow(all, 2026, december);
    expect(withDec.withDecember).toBe(true);
    // The sum identity does not depend on the engine: net is the residual of the other branches.
    const sum = payslipBranches(withDec).reduce((s, b) => s + toCents(b.amount), 0);
    expect(sum).toBe(toCents(withDec.gross));
    // December adds salary 2.500,00 + the thirteenth 2.500,00 × 10/12 = 2.083,33 to the gross.
    expect(withDec.gross).toBeCloseTo(22860 + 2500 + 2083.33, 2);
    // Net of December from the branches = the whole-year net minus the nine months' = engine's decemberNet.
    const decemberNet = withDec.branches.find((b) => b.id === 'collected')!.amount - 13833.51;
    expect(decemberNet).toBeCloseTo(model.estimate.decemberNet, 1);
  });
});

describe('buildFiscalYear — Anno fiscale (D-BP19, D-BP21)', () => {
  const all = slips();
  const model = buildFiscalYear(all, 2026, settings(true));
  if (model.status !== 'ok') throw new Error('expected ok');

  it('projects the income and the December settlement of the engine on the same data', () => {
    // R = progressive 25.197,25 + 1 remaining month × ordinary 2.245,25 + net thirteenth 1.891,88 (E4's way) = 29.334,38.
    expect(model.projection.R).toBeCloseTo(29334.375, 2);
    // A refund of 1.385,32 (BP4's result on these scenarios).
    expect(model.estimate!.december).toBeCloseTo(-1385.32, 2);
  });

  it('the causes of the table add up to the saldo of December to the cent', () => {
    // −1.216,57 (plan taxes) − 975,60 (deductions) + 435,11 (incomplete year) + 0,00 (residual) + 371,74 (ordinary December)
    // = −1.385,32.
    const byId = Object.fromEntries(model.causes.map((c) => [c.id, c.engine]));
    expect(byId.oneOffTaxes).toBe(-1216.57);
    expect(byId.deductions).toBe(-975.6);
    expect(byId.partialYear).toBe(435.11);
    const sum = model.causes.reduce((s, c) => s + toCents(c.engine), 0);
    expect(sum).toBe(toCents(model.estimate!.december));
  });

  it('the signs read from the person’s side: a refund and what lowers the tax are «a tuo favore»', () => {
    const plan = model.causes.find((c) => c.id === 'oneOffTaxes')!;
    expect(plan.favour).toBe(1216.57);
    expect(formatFavour(plan.favour)).toBe('+1216,57 €');
    expect(formatFavour(-911.6)).toBe('−911,60 €');
    const incomplete = model.causes.find((c) => c.id === 'partialYear')!;
    expect(incomplete.favour).toBe(-435.11); // to pay: negative, never red
  });

  it('the verdict says refund or withholding and names the heaviest cause that goes the same way', () => {
    expect(mainCause(model.causes)?.id).toBe('oneOffTaxes');
    const v = buildFiscalVerdict(model);
    expect(v.headline).toBe('A dicembre il conguaglio ti rimborserà circa 1385 €.');
    const text = v.sentence.map((s) => s.text).join('');
    expect(text).toContain('Soprattutto per le imposte del piano azionario');
    expect(text).toContain('Stima sui cedolini fino a novembre 2026');
  });

  it('the payroll system overestimates the income: implied ≈ 36.100 (November: the further deduction reads 36.106,67) against 29.334 projected', () => {
    expect(model.impliedNow).toBeGreaterThan(36000);
    expect(model.impliedNow).toBeLessThan(36400);
    expect(model.incomeGap!).toBeLessThan(-6000);
    // 36.106,67 − 29.334,38 = 6.772,29 → «circa 6800» (rounded to the hundred).
    expect(describeIncomeGap(model)).toMatch(/sovrastimando il tuo reddito di circa 6800/);
    // one point per payslip, the projection of each month alongside
    expect(model.implied).toHaveLength(9);
    expect(model.implied.every((p) => p.projected !== null)).toBe(true);
  });

  it('the surtaxes use the residence: 1,50% and 0,80% of 29.334,38 (E7’s way)', () => {
    if (model.surtaxes.status !== 'ok') throw new Error('expected surtaxes');
    // regional 29.334,375 × 1,5% = 440,02; municipal × 0,8% = 234,68; the advance of the year after 234,68 × 30% = 70,40.
    expect(model.surtaxes.regional).toBe(440.02);
    expect(model.surtaxes.municipal).toBe(234.68);
    expect(model.surtaxes.nextAdvance).toBe(70.4);
  });

  it('without a residence there is no estimate of the surtaxes', () => {
    const none = buildFiscalYear(all, 2026, settings(false));
    if (none.status !== 'ok') throw new Error('expected ok');
    expect(none.surtaxes.status).toBe('noResidence');
  });

  it('the strip carries the four cells, the first three marked as estimates', () => {
    const strip = buildFiscalStrip(model);
    expect(strip.map((c) => c.label)).toEqual(['Saldo di dicembre', 'Netto di dicembre', 'Reddito proiettato', 'Su 100 € lordi in più']);
    expect(strip.map((c) => c.estimated)).toEqual([true, true, true, false]);
    expect(strip[0].value).toBe('+1385,32 €');
    expect(strip[0].favour).toBe(true);
  });

  it('a year with no payslip is empty, and the parameters fall back with a warning for a year without a file', () => {
    expect(buildFiscalYear(all, 2024).status).toBe('empty');
    const later = buildFiscalYear(slips(2027), 2027, settings(false));
    if (later.status !== 'ok') throw new Error('expected ok');
    expect(later.fallbackFrom).toBe(2026);
  });
});

describe('buildCascade, buildNetByMonth', () => {
  const all = slips();
  it('July: the plan’s tax takes the month under zero and the steps add up', () => {
    // 2.540,00 − 229,75 (INPS) − 25,00 (cassa) − 413,08 (IRPEF) − 55,00 (addizionali) − 2.500,00 (piano) = −682,83.
    const steps = buildCascade(all, '2026-07');
    expect(steps.map((s) => [s.id, s.amount])).toEqual([
      ['gross', 2540],
      ['inps', -229.75],
      ['funds', -25],
      ['irpef', -413.08],
      ['surtaxes', -55],
      ['oneOff', -2500],
      ['net', -682.83],
    ]);
    expect(steps.reduce((s, x) => s + (x.total && x.id === 'gross' ? toCents(x.amount) : x.total ? 0 : toCents(x.amount)), 0)).toBe(toCents(-682.83));
  });

  it('«Ordinario» gives July back the net it would have had: −682,83 + 2.500,00 = 1.817,17', () => {
    const july = buildNetByMonth(all, 2026).find((m) => m.period === '2026-07')!;
    expect(july.collected).toBe(-682.83);
    expect(july.ordinary).toBe(1817.17);
    const march = buildNetByMonth(all, 2026)[0];
    expect(march.ordinary).toBe(march.collected); // a month with nothing one-off
  });
});

describe('buildCumulative (D-BP23)', () => {
  it('«Quest’anno»: INPS 2.067,75, IRPEF 3.728,74 + the plan’s 2.500,00, addizionali 495,00, 2 hours in the bank', () => {
    const v = buildCumulative(slips(), 2026, 'year')!;
    expect(v.current.inps).toBe(2067.75);
    expect(v.current.irpef).toBe(6228.74);
    expect(v.current.surtaxes).toBe(495);
    expect(v.current.collected).toBe(13833.51);
    expect(v.current.overtimeBankHours).toBe(2);
    expect(v.previous).toBeNull();
  });

  it('with a previous year, it is read at the same date: only the months up to November', () => {
    const both = [...slips(2025), ...slips(2026)];
    const v = buildCumulative(both, 2026, 'year')!;
    expect(v.previous!.inps).toBe(2067.75);
  });

  it('«Da sempre» sums every payslip: the TFR as printed, 9 × 185,19 = 1.666,71, all to the Tesoreria', () => {
    const v = buildCumulative([...slips(2025), ...slips(2026)], 2026, 'always')!;
    expect(v.current.inps).toBe(4135.5); // 2 × 2.067,75
    expect(v.current.tfr).toEqual({ accrued: 3333.42, toFund: 0, toTreasury: 3333.42 });
    expect(v.current.irpef).toBe(12457.48); // 2 × 6.228,74
    expect(v.from).toBe('2025-03');
    expect(v.to).toBe('2026-11');
  });
});

describe('buildRates (D-BP25), buildBenefits, buildOvertime', () => {
  it('average rate over the year’s gross, marginal = 100 − what is kept of 100 €', () => {
    const all = slips();
    const model = buildFiscalYear(all, 2026, settings(true));
    const rates = buildRates(all, 2026, model)!;
    if (model.status !== 'ok') throw new Error('ok');
    // Gross of the year = 9 × 2.500,00 + December (2.500,00 + 2.083,33) = 27.083,33 (the sketch says so too).
    expect(rates.grossYear).toBeCloseTo(27083.33, 2);
    // INPS = 27.083,33 × 9,19% = 2.488,96; IRPEF due and the surtaxes of the engine; average = their sum over the gross.
    const inps = 27083.33 * 0.0919;
    const irpef = model.estimate!.due.net;
    const sur = model.surtaxes.status === 'ok' ? model.surtaxes.regional + model.surtaxes.municipal : 0;
    expect(rates.average).toBeCloseTo(((inps + irpef + sur) / 27083.33) * 100, 1);
    expect(rates.marginal).toBeCloseTo(100 - model.kept.kept, 6);
    // D-BP28, ordinary net over ordinary gross, from March: collected 13.833,51 + the plan's tax of July 2.500,00 taken back
    // (the July payslip collected −682,83: 1.817,17 − 2.500,00) = 16.333,51, over 9 × (2.500,00 + 40,00 further deduction)
    // = 22.860,00 → 71,450%.
    expect(rates.netOverGross).toBeCloseTo(71.45, 2);
  });

  it('benefits: 1.000,00 + 675,00 + 1.305,00 = 2.980,00; total compensation = net 13.833,51 + 2.980,00', () => {
    const b = buildBenefits(slips(), 2026)!;
    expect(b.pensionEmployer).toBe(1000);
    expect(b.healthEmployer).toBe(675);
    expect(b.mealVouchers).toBe(1305);
    expect(b.mealDetail).toBe('135 × 8,00 + 45 × 5,00'); // 9 months × 15 tickets at 8 and × 5 at 5
    expect(b.total).toBe(2980);
    expect(b.totalCompensation).toBe(16813.51);
  });

  it('overtime: only October, 2 hours in the bank worth 34,29', () => {
    expect(buildOvertime(slips(), 2026)).toEqual([
      { period: '2026-10', paidHours: 0, paidAmount: 0, bankHours: 2, bankAmount: 34.29 },
    ]);
  });
});

describe('buildRalByYear (D-BP26, D-BP27)', () => {
  const two = [...slips(2025, -100), ...slips(2026)];
  it('does not appear with one year only', () => {
    expect(buildRalByYear(slips(), settings(false), null)).toBeNull();
  });

  it('RAL = the last payslip’s salary × 13: 2.400 × 13 = 31.200, 2.500 × 13 = 32.500; nominal +4,17%', () => {
    // 32.500 / 31.200 − 1 = 0,041667.
    const ral = buildRalByYear(two, settings(false), null)!;
    expect(ral.map((r) => r.ral)).toEqual([31200, 32500]);
    expect(ral[1].nominalGrowth).toBeCloseTo(4.1667, 3);
  });

  it('real growth reads the year’s HICP: 1,0416667 / 1,015 − 1 = 2,63%', () => {
    const ral = buildRalByYear(two, settings(false), { years: { '2026': 1.5 } })!;
    expect(ral[1].realGrowth).toBeCloseTo(2.6273, 3);
    expect(ral[1].missingInflation).toBeNull();
  });

  it('without the figure it says which year is not yet published', () => {
    const ral = buildRalByYear(two, settings(false), { years: {} })!;
    expect(ral[1].realGrowth).toBeNull();
    expect(ral[1].missingInflation).toBe(2026);
  });

  it('the contract’s monthly payments are a parameter: 14 mensilità give 2.500 × 14 = 35.000', () => {
    const s14: PayslipSettings = { ...settings(false), employers: [{ id: 'e', name: 'x', monthlyPayments: 14 }] };
    expect(buildRalByYear(two, s14, null)![1].ral).toBe(35000);
  });
});
