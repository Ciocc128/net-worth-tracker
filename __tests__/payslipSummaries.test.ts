/**
 * The summaries behind the tiles of Cedolini and Anno fiscale (doc/buste-paga/README.md § 11.3–11.4, D-BP19…D-BP27).
 * Figures are invented and round (WORKFLOW.md rule 7); the reference values are worked out by hand from the nine
 * synthetic scenarios (March–November 2026, `__tests__/fixtures/payslips/scenarios.ts`), in the comment above each assertion.
 *
 * The facts of the scenarios, from their own lines:
 *   - every month: earnings 2.540,00 (retribuzione 2.500,00 + ulteriore detrazione 40,00), INPS 229,75, addizionali 55,00;
 *   - IRPEF netta by month: 418,83 · 408,36 · 413,08 · 416,41 · 413,08 · 413,08 · 416,41 · 413,08 · 416,41 (Σ 3.728,74 =
 *     the A row of November, 6.228,74, minus the plan's tax 2.500,00 withheld in July);
 *   - ONE gross and ONE IRPEF (D-BP29): the page's Lordo is the retribuzione, 9 × 2.500,00 = 22.500,00, and its IRPEF is
 *     the netta minus the ulteriore, 3.728,74 − 9 × 40,00 = 3.368,74;
 *   - the plan (July): taxable 5.000,00 (923D), tax withheld 2.500,00 (9260);
 *   - «cassa e altre»: 60,00 in April (health 50 + pension fund 10), 25,00 (health) in each of the other six months from May,
 *     none in March: Σ 235,00, of which health 50 + 7 × 25 = 225,00 and other 10,00;
 *   - the employer put beside the payslips: pension fund 8 × 125 = 1.000,00, health fund 150 + 7 × 75 = 675,00, meal
 *     vouchers 9 × (15 × 8 + 5 × 5) = 9 × 145 = 1.305,00.
 */
import { describe, expect, it } from 'vitest';
import { buildFiscalVerdict, buildFiscalYear, describeIncomeGap, describeSettlementAccount, formatFavour, goneOfHundred, mainCause, selectFiscalStrip } from '@/lib/payslips/summary/fiscalYear';
import { buildPlanCost } from '@/lib/payslips/summary/planCost';
import { benefitBranches, buildGrossFlow, payslipBranches, sourceBranches, type December } from '@/lib/payslips/summary/grossFlow';
import {
  buildBenefits,
  describeHealthEmployerFrom,
  buildCascade,
  buildCumulative,
  buildNetByMonth,
  buildOvertime,
  buildRalByYear,
  buildRates,
} from '@/lib/payslips/summary/history';
import { toCents } from '@/lib/payslips/italianNumber';
import { formatStripFigure, validateStrip } from '@/lib/utils/verdictStrip';
import { eur } from '@/lib/payslips/payslipNarrative';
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

  it('the branches on the right add up to the gross to the cent', () => {
    // Gross: the retribuzione, 9 × 2.500,00 = 22.500,00 (the ulteriore detrazione lowers the IRPEF, D-BP29).
    expect(flow.gross).toBe(22500);
    const sum = payslipBranches(flow).reduce((s, b) => s + toCents(b.amount), 0);
    expect(sum).toBe(2250000);
  });

  it('every branch is the hand-worked figure', () => {
    // Collected: 1.836,42 + 1.786,89 + 1.817,17 + 1.813,84 + (−682,83 in July) + 1.817,17 + 1.813,84 + 1.817,17 + 1.813,84
    // = 13.833,51. The salary's net takes back the plan's taxes (the plan pays them, D-BP30): 13.833,51 + 2.500,00.
    expect(flow.salaryNet).toBe(16333.51);
    // PA1: the branches are the net on the payslips 13.833,51 and the plan's taxes 2.500,00 beside it.
    expect(by('salaryNet')).toBe(13833.51);
    expect(by('planTaxes')).toBe(2500);
    expect(by('irpef')).toBe(3368.74); // the nine netta minus the nine ulteriore: 3.728,74 − 360,00
    expect(by('surtaxes')).toBe(495); // 9 × (40 + 15)
    expect(by('inps')).toBe(2067.75); // 9 × 229,75
    expect(by('healthYours')).toBe(225); // 50 + 7 × 25
    expect(by('otherDeductions')).toBe(10); // the pension fund's 4CD6 of April
  });

  it('the employer’s benefits are a separate source and not part of the sum, the TFR among them (R4)', () => {
    const benefits = benefitBranches(flow);
    // TFR: 9 × round(2.500,00 / 13,5) = 9 × 185,19 = 1.666,71. No policy premium in the scenarios: no branch.
    expect(benefits.map((b) => [b.id, b.amount])).toEqual([
      ['mealVouchers', 1305],
      ['pensionEmployer', 1000],
      ['healthEmployer', 675],
      ['tfr', 1666.71],
    ]);
    expect(flow.benefitsTotal).toBe(4646.71);
    // PA1 (D-PA5): a benefit's share is on the benefits' total.
    expect(benefits.every((b) => b.share !== null)).toBe(true);
    expect(benefits.find((b) => b.id === 'tfr')!.share).toBeCloseTo((1666.71 / 4646.71) * 100, 6);
  });

  it('the share is on the gross: the salary’s net is 16.333,51 / 22.500,00 = 72,59%, the page’s netto su lordo', () => {
    expect(flow.salaryNet / flow.gross).toBeCloseTo(0.72593, 5);
    expect(flow.netShare).toBeCloseTo(72.593, 3);
  });

  it('the plan is a source of its own (D-BP30, D-PA1): assigned 5.500,00 stays in the plan, its taxes sit in the salary, no refund typed', () => {
    // July: 923D 5.000,00 + 9252 500,00 = 5.500,00 assigned; 9260 2.500,00 withheld; no Sell to Cover refund on the payslip.
    expect(flow.sources.map((s) => [s.id, s.amount])).toEqual([
      ['salary', 22500],
      ['plan', 5500],
      ['benefits', 4646.71],
    ]);
    // PA-K3: no refund, so everything assigned «resta nel piano» (valore all'assegnazione); the taxes are a branch of the gross.
    expect(sourceBranches(flow, 'plan').map((b) => [b.id, b.amount])).toEqual([['planRemaining', 5500]]);
    expect(sourceBranches(flow, 'salary').find((b) => b.id === 'planTaxes')?.amount).toBe(2500);
  });

  it('with the estimated December the branches still add up to the cent, and the net matches the engine within a cent', () => {
    const all = slips();
    const model = buildFiscalYear(all, 2026, settings(true));
    if (model.status !== 'ok' || !model.estimate) throw new Error('expected an estimate');
    const last = all[all.length - 1];
    const december: December = { last, estimate: model.estimate };
    const withDec = buildGrossFlow(all, 2026, december);
    expect(withDec.withDecember).toBe(true);
    // The sum identity does not depend on the engine: net is the residual of the other branches.
    const sum = payslipBranches(withDec).reduce((s, b) => s + toCents(b.amount), 0);
    expect(sum).toBe(toCents(withDec.gross));
    // December adds salary 2.500,00 + the thirteenth on the header's components without the tram (§ 21.5 R3):
    // (2.440,00 + 50,00) × 10/12 = 2.075,00.
    expect(withDec.gross).toBeCloseTo(22500 + 2500 + 2075, 2);
    // Net of December from the branches = the whole-year net minus the nine months' = engine's decemberNet, to the cent (R7).
    const decemberNet = withDec.salaryNet - 16333.51;
    expect(toCents(decemberNet)).toBe(toCents(model.estimate.decemberNet));
  });

  it('with the estimated December the fund and the TFR grow on the thirteenth at the rates of the last payslip (R4)', () => {
    const all = slips();
    const model = buildFiscalYear(all, 2026, settings(true));
    if (model.status !== 'ok' || !model.estimate) throw new Error('expected an estimate');
    const december: December = { last: all[all.length - 1], estimate: model.estimate };
    const withDec = buildGrossFlow(all, 2026, december);
    const by = (id: string) => withDec.branches.find((b) => b.id === id)!.amount;
    // December's base = 2.500,00 + 2.075,00 = 4.575,00. Fund: 125,00 / 2.500,00 = 5% → 228,75.
    expect(by('pensionEmployer')).toBeCloseTo(1000 + 228.75, 2);
    // TFR: 185,19 / 2.500,00 × 4.575,00 = 338,897… → 338,90.
    expect(by('tfr')).toBeCloseTo(1666.71 + 338.9, 2);
    // Health fund and meal vouchers: the last month's, 75,00 and 145,00.
    expect(by('healthEmployer')).toBeCloseTo(675 + 75, 2);
    expect(by('mealVouchers')).toBeCloseTo(1305 + 145, 2);
  });

  it('the policy premiums (taxableBenefit, figurative) are a benefit; 4CLT (healthFund) never is (PA9)', () => {
    const all = slips();
    const withPremium = all.map((p) =>
      p.period === '2026-05'
        ? { ...p, lines: [...p.lines, { code: '4PA0', description: 'Premio polizza', category: 'taxableBenefit' as const, oneOff: false, amount: 120, column: 'figurative' as const }] }
        : p,
    );
    const f = buildGrossFlow(withPremium, 2026);
    expect(f.branches.find((b) => b.id === 'policyPremiums')!.amount).toBe(120);
    expect(f.benefitsTotal).toBe(4766.71);
    // The salary's branches do not move: the premium is figurative, never in the gross.
    expect(f.gross).toBe(22500);
    // March carries 4CLT −100,00 as a healthFund line: the health fund's employer share stays 675,00.
    expect(f.branches.find((b) => b.id === 'healthEmployer')!.amount).toBe(675);
  });
});

describe('buildFiscalYear — Anno fiscale (D-BP19, D-BP21)', () => {
  const all = slips();
  const model = buildFiscalYear(all, 2026, settings(true));
  if (model.status !== 'ok') throw new Error('expected ok');

  it('projects the income and the December settlement of the engine on the same data', () => {
    // Net thirteenth (§ 21.5 R3, R7): base 2.440,00 + 50,00 (the tram's 10,00 is not pay) × 10/12 = 2.075,00; × (1 − 0,0919)
    // = 1.884,3075 (no payslip prints the health fund's percent: rate 0).
    // R = progressive 25.197,25 + 1 remaining month × ordinary 2.245,25 + 1.884,3075 = 29.326,8075 (before DB2: 29.334,375).
    expect(model.projection.R).toBeCloseTo(29326.8075, 4);
    // A refund of 1.398,79 = due 4.469,95 − borne 5.868,74 (k = November, 30 days: december = due − borne, E5).
    //   due: gross 6.440 + 1.326,8075 × 33% = 6.877,85; art. 13: trunc4(20.673,1925 / 22.000) = 0,9396 × 1.910 = 1.794,636
    //   × 306/365 = 1.504,544 + 65 whole (R6) = 1.569,54; further 838,36 → 6.877,85 − 1.569,54 − 838,36 = 4.469,95.
    expect(model.estimate!.december).toBeCloseTo(-1398.79, 2);
  });

  it('the rows add up to the conguaglio, December’s IRPEF apart, and the two make the saldo (D-BP31, D-BP82)', () => {
    // R = 29.326,8075, T = 5.000,00 (the plan), 306 days. netTaxDue(R) = 6.877,85 − 1.569,54 − 838,36 = 4.469,95;
    // netTaxDue(R − T = 24.326,8075) = 5.595,17 − 1.883,09 − 838,36 = 2.873,72
    //   (5.595,17 = 24.326,8075 × 23%; art. 13 = (1.910 + 1.190 × trunc4(3.673,1925 / 13.000 = 0,2825)) × 306/365 = 1.883,09).
    // 1. Piano azionario (D-PA4): the extra IRPEF by brackets against the tax withheld on the plan, not the full cost:
    //    6.877,85 − 5.595,17 = 1.282,68; 1.282,68 − 2.500,00 = −1.217,32.
    // 2. Detrazioni recuperate: the received ones (art. 13 so far + further paid + December's per day, 1.421,32 as before DB2)
    //    against those due on R WITH the plan, 1.569,54 + 838,36 = 2.407,90: −986,58.
    // 3. IRPEF di dicembre e tredicesima: 433,37 (5.595,17 − the gross tax so far and November's, BP4's 435,11 less the 1,74 of a
    //    lower R) + 371,74 (December's ordinary) = 805,11.
    // 4. Residual 0,00. Sum: −1.217,32 − 986,58 + 805,11 = −1.398,79 = the saldo.
    // D-BP82. December's IRPEF at the monthly brackets: November's taxable 2.245,25 + the thirteenth's 1.884,3075 = 4.129,5575 →
    //   2.333,33 × 23% + 1.796,22 × 33% = 1.129,42, that is 613,01 more than on 2.245,25 alone; 371,74 + 613,01 = 984,75.
    //   Row 3 becomes 805,11 − 984,75 = −179,64, and the rows add up to the conguaglio: −1.398,79 − 984,75 = −2.383,54.
    const byId = Object.fromEntries(model.causes.map((c) => [c.id, c.engine]));
    // D-BU18: the rounding row prints 0,00 here, so it does not show.
    expect(model.causes.map((c) => c.id)).toEqual(['equityPlan', 'deductions', 'brackets']);
    expect(byId.equityPlan).toBe(-1217.32);
    expect(byId.deductions).toBe(-986.58);
    expect(byId.brackets).toBe(-179.64);
    expect(model.estimate!.decemberTax).toBe(984.75);
    expect(model.estimate!.conguaglio).toBe(-2383.54);
    expect(byId.residual).toBeUndefined();
    const sum = model.causes.reduce((s, c) => s + toCents(c.engine), 0);
    expect(sum).toBe(toCents(model.estimate!.conguaglio!));
    expect(sum + toCents(model.estimate!.decemberTax!)).toBe(toCents(model.estimate!.december));
  });

  it('the signs read from the person’s side: a refund and what lowers the tax are «a tuo favore»', () => {
    const plan = model.causes.find((c) => c.id === 'equityPlan')!;
    expect(plan.favour).toBe(1217.32);
    expect(formatFavour(plan.favour).replace('.', '').replace(/\u00a0/g, ' ')).toBe('+1217,32 €'); // the thousands dot depends on the ICU build
    expect(plan.hint).toBe(`trattenuti ${eur(2500)} sul piano, l’IRPEF in più è ${eur(1282.68)}`);
    expect(formatFavour(-911.6)).toBe('−911,60 €');
    expect(model.causes.find((c) => c.id === 'brackets')!.favour).toBe(179.64);
  });

  it('the verdict says refund or withholding and names the heaviest cause that goes the same way', () => {
    expect(mainCause(model.causes)?.id).toBe('equityPlan'); // |−1.217,32| is the largest of the three (PA-K5; the deductions are |−986,58|)
    const v = buildFiscalVerdict(model);
    // DF2: whole euros with their thousands dot (the conguaglio 2.383,54 rounded to 5: 2.385).
    expect(v.headline.replace(/\u00a0/g, ' ')).toBe('A dicembre il conguaglio ti rimborserà circa 2.385 €.');
    // PA1 (K7): the heaviest is the plan's row (1.217,32 against the deductions' 986,58), whose sentence has no AF1 gap clause.
    expect(v.sentence.map((s) => s.text).join('').replace(/\u00a0/g, ' ')).toBe(
      'Soprattutto per il piano azionario. Con l’IRPEF del mese, circa 985 €, il saldo di dicembre è circa 1.400 € rimborsati. Stima sui cedolini fino a novembre 2026.',
    );
  });

  it('the payroll system overestimates the income: implied ≈ 36.100 (November: the further deduction reads 36.106,67) against 29.334 projected', () => {
    expect(model.impliedNow).toBeGreaterThan(36000);
    expect(model.impliedNow).toBeLessThan(36400);
    expect(model.incomeGap!).toBeLessThan(-6000);
    // 36.106,67 − 29.334,38 = 6.772,29 → «circa 6800» (rounded to the hundred).
    expect(describeIncomeGap(model)).toMatch(/sovrastimando il tuo reddito di circa 6\.800/);
    // one point per payslip, the projection of each month alongside
    expect(model.implied).toHaveLength(9);
    expect(model.implied.every((p) => p.projected !== null)).toBe(true);
  });

  it('the surtaxes use the residence: 1,50% and 0,80% of 29.326,81 (E7’s way)', () => {
    if (model.surtaxes.status !== 'ok') throw new Error('expected surtaxes');
    // regional 29.326,8075 × 1,5% = 439,902 → 439,90; municipal × 0,8% = 234,6145 → 234,61; the advance of the year after
    // 234,61 × 30% = 70,383 → 70,38.
    expect(model.surtaxes.regional).toBe(439.9);
    expect(model.surtaxes.municipal).toBe(234.61);
    expect(model.surtaxes.nextAdvance).toBe(70.38);
  });

  it('without a residence there is no estimate of the surtaxes', () => {
    const none = buildFiscalYear(all, 2026, settings(false));
    if (none.status !== 'ok') throw new Error('expected ok');
    expect(none.surtaxes.status).toBe('noResidence');
  });

  it('the strip carries the four cells, the four marked «stima», the two of December on the Conguaglio (D-BU17)', () => {
    const strip = selectFiscalStrip(model);
    expect(strip.map((c) => c.label)).toEqual(['Conguaglio · stima', 'Netto di dicembre · stima', 'Reddito proiettato · stima', 'Su 100 € in più · stima']);
    expect(strip.map((c) => c.opens)).toEqual(['bustepaga-conguaglio', 'bustepaga-conguaglio-netto', 'bustepaga-reddito', 'bustepaga-marginale']);
    expect(validateStrip(strip, ['bustepaga-conguaglio', 'bustepaga-conguaglio-netto', 'bustepaga-reddito', 'bustepaga-marginale'])).toEqual([]);
    // Conguaglio −2.383,54 withheld = +2.383,54 in the person's favour; R = 29.326,81. A cell wider than nine characters drops its
    // cents (the shared strip's rule since 2026-11-25: the tile keeps them); the dot of the thousands depends on the ICU build.
    // December's net: 4.575,00 − INPS 420,44 − funds 25,00 + 1.398,79 − surtaxes 55,00 = 5.473,35.
    const text = (c: (typeof strip)[number]) => formatStripFigure(c)!.text.replace(/\./g, '').replace(/\u00a0/g, ' ');
    expect(strip.map(text)).toEqual(['+2384 €', expect.stringMatching(/^5473(,35)? €$/), '29327 €', '50,88 €']);
    expect(strip[3].value).toBe(model.kept.kept);
  });

  it('AF2: the account is two sentences with the figures, 4.469,95 − 5.868,74 = +1.398,79 in favour', () => {
    const s = describeSettlementAccount(model)!;
    // eur() groups four digits or not depending on the ICU build, so the amounts are written through it.
    expect(s.account).toBe(`Il conto: IRPEF dovuta sull’anno ${eur(4469.95)} − già trattenuta ${eur(5868.74)} = +${eur(1398.79)} a tuo favore. Di questi, l’IRPEF del mese è −${eur(984.75)} e il conguaglio +${eur(2383.54)}.`);
    expect(s.december).toBe(`A dicembre ti arriveranno circa ${eur(5473.35)}: stipendio e tredicesima, meno le trattenute, più il saldo; il ricalcolo del piano non è stimato e può spostare la cifra.`);
  });

  it('AF4: what goes away of 100 € is the sum of the rows, and what stays is the rest', () => {
    // The residence of the test: 1,50% + 0,80% = 2,30% of what is left after INPS: 100 × (1 − 0,0919) × 2,30% = 2,09
    // (INPS 229,75 / 2.500,00 = 9,19%).
    expect(model.kept.surtaxes).toBeCloseTo(2.09, 2);
    const rows = [model.kept.contributions, model.kept.irpefGross, model.kept.employmentLost, model.kept.furtherLost, model.kept.surtaxes ?? 0];
    // each row is added as printed, to the cent: the total is within a cent per row of the exact 100 − kept
    expect(goneOfHundred(model.kept)).toBeCloseTo(rows.reduce((a, b) => a + b, 0), 1);
    expect(goneOfHundred(model.kept) + model.kept.kept).toBeCloseTo(100, 1);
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
    // 2.500,00 − 229,75 (INPS) − 25,00 (cassa) − 373,08 (IRPEF: 413,08 − 40,00) − 55,00 (addizionali) − 2.500,00 (piano)
    // = −682,83.
    const steps = buildCascade(all, '2026-07');
    expect(steps.map((s) => [s.id, s.amount])).toEqual([
      ['gross', 2500],
      ['inps', -229.75],
      ['funds', -25],
      ['irpef', -373.08],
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
  it('«Quest’anno»: INPS 2.067,75, IRPEF 3.368,74 + the plan’s 2.500,00, addizionali 495,00, 2 hours in the bank', () => {
    const v = buildCumulative(slips(), 2026, 'year')!;
    expect(v.current.inps).toBe(2067.75);
    expect(v.current.irpef).toBe(5868.74); // 3.728,74 − 360,00 of ulteriore + 2.500,00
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
    expect(v.current.irpef).toBe(11737.48); // 2 × 5.868,74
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
    // D-BP35: gross of the year = 9 × 2.500,00 + December (2.500,00 + 2.075,00) + the plan's taxable 5.000,00 = 32.075,00.
    expect(rates.grossYear).toBeCloseTo(32075, 2);
    expect(rates.planTaxable).toBe(5000);
    // INPS = 2.067,75 + 4.575,00 × 9,19% (420,44) = 2.488,19; IRPEF due on R (the plan inside), 4.469,95; surtaxes of the
    // engine 439,90 + 234,61. Average = (2.488,19 + 4.469,95 + 439,90 + 234,61) / 32.075,00 = 7.632,65 / 32.075,00 = 23,796%.
    expect(rates.average).toBeCloseTo(23.796, 2);
    expect(rates.marginal).toBeCloseTo(100 - model.kept.kept, 6);
    // «Netto su lordo dello stipendio» (D-BP28 with D-BP29): collected 13.833,51 + the plan's tax of July 2.500,00 taken
    // back = 16.333,51, over the retribuzione 9 × 2.500,00 = 22.500,00 → 72,593%.
    expect(rates.netOverGross).toBeCloseTo(72.593, 2);
  });

  it('benefits (R4): 1.000,00 + 675,00 + 1.305,00 + TFR 1.666,71 + plan 3.000,00 = 7.646,71; total = salary net 16.333,51 + 7.646,71', () => {
    const b = buildBenefits(slips(), 2026)!;
    expect(b.pensionEmployer).toBe(1000);
    expect(b.healthEmployer).toBe(675);
    expect(b.mealVouchers).toBe(1305);
    expect(b.mealDetail).toBe('135 × 8,00 + 45 × 5,00'); // 9 months × 15 tickets at 8 and × 5 at 5
    expect(b.policyPremiums).toBe(0);
    expect(b.tfr).toBe(1666.71); // 9 × 185,19
    expect(b.planNet).toBe(3000); // assigned 5.500,00 − taxes 2.500,00, no refund typed
    expect(b.total).toBe(7646.71);
    // The salary's net: collected 13.833,51 + the plan's taxes 2.500,00 (R2), never the collected alone.
    expect(b.salaryNet).toBe(16333.51);
    expect(b.totalCompensation).toBe(23980.22);
    expect(b.withDecember).toBeNull();
    // The health fund's employer share comes from April (150,00, two months) and the seven months after it.
    expect(b.healthEmployerFrom[0]).toEqual({ period: '2026-04', amount: 150 });
    expect(b.healthEmployerFrom).toHaveLength(8);
    expect(describeHealthEmployerFrom(b.healthEmployerFrom)).toBe('da 8 cedolini, da aprile a novembre');
    expect(describeHealthEmployerFrom(b.healthEmployerFrom.slice(0, 1))).toBe('dal cedolino di aprile');
    expect(describeHealthEmployerFrom(b.healthEmployerFrom.slice(0, 2))).toBe('dai cedolini di aprile e maggio');
    expect(b.healthEmployeePercent).toBeNull();
  });

  it('a refund typed on July moves from the shares to the cash: the plan\'s net value and the total do not change', () => {
    const all = slips().map((p) => (p.period === '2026-07' ? { ...p, offPayslip: [{ kind: 'sellToCoverRefund' as const, amount: 2400 }] } : p));
    const b = buildBenefits(all, 2026)!;
    expect(b.planNet).toBe(3000); // cash 2.400,00 + shares kept 600,00
    expect(b.salaryNet).toBe(16333.51); // the refund is the plan's, not the salary's
    expect(b.totalCompensation).toBe(23980.22);
  });

  it('with the estimated December: + fund 228,75 + health 75,00 + vouchers 145,00 + TFR 338,90, and December\'s net', () => {
    const all = slips();
    const model = buildFiscalYear(all, 2026, settings(true));
    if (model.status !== 'ok' || !model.estimate) throw new Error('expected an estimate');
    const december: December = { last: all[all.length - 1], estimate: model.estimate };
    const b = buildBenefits(all, 2026, december)!;
    // 7.646,71 + 228,75 + 75,00 + 145,00 + 338,90 = 8.434,36.
    expect(b.withDecember!.total).toBe(8434.36);
    // The total compensation is the Sankey's salary net with December + the benefits with December.
    const flow = buildGrossFlow(all, 2026, december);
    const salaryNet = flow.salaryNet;
    expect(b.withDecember!.totalCompensation).toBeCloseTo(salaryNet + 8434.36, 2);
    // The year-to-date figures do not move.
    expect(b.total).toBe(7646.71);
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


describe('buildPlanCost — what the plan really costs (PA1 P1, D-PA2, D-PA4, D-PA10; PA-K1, PA-K2)', () => {
  // The nine synthetic payslips, R = 29.326,81, T = 5.000,00, plan taxes withheld 2.500,00 (the engine's own figures in
  // `buildFiscalYear` above): the full cost is netTaxDue(R) − netTaxDue(R − T) = 4.469,95 − 2.873,72 = 1.596,23; the extra IRPEF by
  // brackets is 6.877,85 − 5.595,17 = 1.282,68 (not 33% of 5.000,00); the lost deductions are 1.596,23 − 1.282,68 = 313,55; the
  // plan's taxes come back for 2.500,00 − 1.282,68 = 1.217,32. Surtaxes of the test residence (1,50% regional + 0,80% municipal,
  // both above 10.000): 2,30% of 5.000,00 = 115,00.
  const cost = buildPlanCost(slips(), 2026, settings(true));

  it('the cost with its two parts and what comes back in December', () => {
    expect(cost).not.toBeNull();
    expect(cost!.cost).toBe(1596.23);
    expect(cost!.bracketTax).toBe(1282.68);
    expect(cost!.lostDeductions).toBe(313.55);
    expect(cost!.withheld).toBe(2500);
    expect(cost!.returnedInDecember).toBe(1217.32);
  });

  it('the surtaxes of the plan: circa 115,00 with the residence, none computed without it', () => {
    expect(cost!.surtaxes).toBe(115);
    expect(buildPlanCost(slips(), 2026, settings(false))!.surtaxes).toBeNull();
  });

  it('a refund of 1.500,00 leaves 96,23 at the person’s charge; one of 2.400,00 leaves 803,77 (PA-K1)', () => {
    expect(toCents(1500 - cost!.cost)).toBe(-9623);
    expect(toCents(2400 - cost!.cost)).toBe(80377);
  });

  it('the settlement’s plan row is the same figure the block says as «restituite a dicembre» (blocco e Anno fiscale d’accordo)', () => {
    const model = buildFiscalYear(slips(), 2026, settings(true));
    const row = model.status === 'ok' ? model.causes.find((c) => c.id === 'equityPlan')! : null;
    expect(row!.favour).toBe(cost!.returnedInDecember);
  });
});
