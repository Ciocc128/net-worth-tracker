/**
 * BU1 of the Buste paga review (doc/buste-paga/README.md § 17, K1, K2, K5, K6, K10): the defects and the words of the closed
 * rows. Figures are invented and round (WORKFLOW.md rule 7); the reference values come from the nine synthetic scenarios
 * (March–November 2026), worked out by hand in the comment above each assertion.
 */
import { describe, expect, it } from 'vitest';
import { buildScenarios } from './fixtures/payslips/scenarios';
import { wholeEuro } from '@/lib/payslips/payslipNarrative';
import { answerCascade, answerCumulative, answerGrossFlow, answerIncome, answerMarginal, answerNetByMonth, answerSurtaxes, surtaxesNextYearTotal } from '@/lib/payslips/summary/answers';
import { buildFiscalYear } from '@/lib/payslips/summary/fiscalYear';
import { describeDecemberIrpef } from '@/lib/payslips/summary/decemberRow';
import { buildCascade, buildCumulative, buildNetByMonth, type NetMonth } from '@/lib/payslips/summary/history';
import { linkableSources } from '@/lib/payslips/tax/sourceLinks';
import { resolveTaxYear } from '@/lib/payslips/tax/params';
import type { Payslip, PayslipSettings } from '@/types/payslip';

const nb = (t: string | undefined) => t?.replace(/ /g, ' ');

const payslips: Payslip[] = buildScenarios().map((s, i) => ({
  ...s.expected,
  id: `p${i}`,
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
const settings: PayslipSettings = {
  userId: 'u',
  employers: [{ id: 'e', name: 'Datore di prova' }],
  codeMappings: {},
  residenceByYear: { '2026': { region: 'Regione X', municipality: 'Comune Y', regionalBrackets: [{ upTo: null, rate: 1.5 }], municipalRate: 0.8, municipalExemptionThreshold: 10000 } },
};

describe('K1 (DF1): a source shown as a link is a link', () => {
  const { params } = resolveTaxYear(2026);
  it('every link of 2026 begins with https:// and the convention of Q7 is not among them', () => {
    const links = linkableSources(params.sources);
    expect(links.length).toBeGreaterThan(20);
    expect(links.every((l) => l.url.startsWith('https://'))).toBe(true);
    expect(links.some((l) => l.path === 'checks.inpsRateRange')).toBe(false);
    // the file still carries the convention for the tests and for the doc: only the screen leaves it out
    expect(params.sources['checks.inpsRateRange']).toEqual({ convention: expect.stringMatching(/^Convenzione dell’app/) });
  });
  it('keeps the structured sources with an https address and drops the conventions and the rest', () => {
    expect(linkableSources({ a: { law: 'Legge X, c. 1', url: 'https://x.test/a', note: 'un euro' }, b: { convention: 'una frase' }, c: { law: 'Legge Y', url: 'ftp://y.test', note: '' } })).toEqual([
      { path: 'a', law: 'Legge X, c. 1', url: 'https://x.test/a', note: 'un euro' },
    ]);
  });
});

describe('K2 (DF2, D-BU13): whole euros with their thousands dot, whatever the ICU build', () => {
  it('36100 → «36.100 €», 6766 rounded to the hundred → «6.800 €», 1385 → «1.385 €»', () => {
    expect(nb(wholeEuro(36100))).toBe('36.100 €');
    expect(nb(wholeEuro(Math.round(6766 / 100) * 100))).toBe('6.800 €');
    expect(nb(wholeEuro(1385))).toBe('1.385 €');
    expect(wholeEuro(1385)).toContain(' €');
  });
});

describe('K5 (U6, AF6): a closed row says its answer', () => {
  it('Dove va il lordo: the share; without it the old line', () => {
    // 16.333,51 / 22.500,00 = 72,59% → 72,6%
    expect(answerGrossFlow(72.59, 22500)).toBe('il 72,6% ti arriva');
    expect(nb(answerGrossFlow(null, 22500))).toBe('22.500 € in busta');
  });

  it('Cascata: November collected 1.813,84 over the gross 2.500,00', () => {
    expect(nb(answerCascade(buildCascade(payslips, '2026-11'), '2026-11'))).toBe('1.814 € su 2.500 a novembre');
    expect(answerCascade([], '2026-11')).toBeUndefined();
  });

  it('Cumulati: 13.833,51 collected since March → 13.834', () => {
    expect(nb(answerCumulative(buildCumulative(payslips, 2026, 'year')!.current.collected))).toBe('13.834 € incassati');
  });

  it('Netto mese per mese: July (−682,83) is away from the median, the other eight average 14.516,34 / 8 = 1.814,54', () => {
    expect(nb(answerNetByMonth(buildNetByMonth(payslips, 2026)))).toBe('luglio −683 €, gli altri ~1.815 €');
    const month = (period: string, collected: number): NetMonth => ({ period, collected, ordinary: collected });
    expect(nb(answerNetByMonth([month('2026-01', 1800), month('2026-02', 1810), month('2026-03', 1790)]))).toBe('~1.800 € al mese');
    // two months far from the median 1.800: 100 and 3.000
    expect(nb(answerNetByMonth([month('2026-01', 1800), month('2026-02', 100), month('2026-03', 3000), month('2026-04', 1800), month('2026-05', 1800)]))).toBe('~1.800 € al mese, 2 mesi diversi');
    expect(answerNetByMonth([])).toBeUndefined();
  });

  const model = buildFiscalYear(payslips, 2026, settings);
  if (model.status !== 'ok') throw new Error('expected ok');

  it('Reddito: what the payroll system sees (36.106,67 → 36.100), else the projection', () => {
    expect(nb(answerIncome(model.impliedNow, model.projection.R))).toBe('il sistema paghe ti vede a 36.100 €');
    expect(nb(answerIncome(null, model.projection.R))).toBe('proiettato 29.327 €'); // R = 29.326,81 since DB2 (§ 21.5 R3, R7)
  });

  it('Marginale keeps the cents and says euros', () => {
    expect(answerMarginal(49.29)).toBe('49,29 € su 100');
  });

  it('Addizionali: the instalments of the year after add up — 439,90 + 234,61 balance + 70,38 advance = 744,89', () => {
    expect(surtaxesNextYearTotal(model.surtaxes)).toBe(744.89);
    expect(nb(answerSurtaxes(model.surtaxes, 2026))).toBe('744,89 € nel 2027');
    expect(answerSurtaxes({ status: 'noResidence' }, 2026)).toBe('serve la residenza');
  });
});

describe('K6 (U7, R8): December’s IRPEF says it from the person’s side', () => {
  it('a refund is «+X · conguaglio a tuo favore», what is owed «−X · conguaglio da pagare», a zero nothing', () => {
    expect(describeDecemberIrpef(-1385.32)).toEqual({ text: '+1.385,32 · conguaglio a tuo favore', favour: true });
    expect(describeDecemberIrpef(911.6)).toEqual({ text: '−911,60 · conguaglio da pagare', favour: false });
    expect(describeDecemberIrpef(0)).toBeNull();
    expect(describeDecemberIrpef(null)).toBeNull();
    // D-BP82: with the conguaglio apart, the cell is December's whole IRPEF and the conguaglio is named inside it.
    expect(describeDecemberIrpef(800, -100)).toEqual({ text: '−800,00 · di cui conguaglio +100,00', favour: true });
  });
});

describe('D-BU18: the rounding row hides when it prints zero and stays with a part left unexplained', () => {
  it('shows no «Arrotondamenti e altro» on the nine scenarios (residual 0,00)', () => {
    const model = buildFiscalYear(payslips, 2026, settings);
    if (model.status !== 'ok') throw new Error('expected ok');
    expect(model.breakdown?.unexplained).toBe(false);
    expect(model.causes.some((c) => c.id === 'residual')).toBe(false);
  });
});
