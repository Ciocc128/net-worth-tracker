/**
 * CH1 of «Chiudi anno» (doc/buste-paga/README.md § 20.4 R1–R4, § 20.7 CH-K1–CH-K3): the year of a settlement, the settlement
 * withheld, the year's summary as the CU. Figures are the «anno minimo» of § 20.7 (invented and round, WORKFLOW.md rule 7);
 * the reference values are worked out by hand in the comment above each assertion.
 */
import { describe, expect, it } from 'vitest';
import {
  CLOSING_EMPLOYER,
  closingSlip,
  decemberG,
  januaryG,
  januaryToNovember,
  variantD,
  variantG,
} from './fixtures/payslips/closingYear';
import { actualSettlement, decemberComparison, proposeSettlementYear, settlementYearOf, withoutPriorSettlement } from '@/lib/payslips/tax/settlement';
import { buildCauses, buildFiscalVerdict, buildFiscalYear, describeEstimatedIncome, describeIncomeBridge, describeIncomeScarto, describeLaterPeriods, FISCAL_STRIP_SECTIONS, selectFiscalStrip, shownIncome, splitSaldo } from '@/lib/payslips/summary/fiscalYear';
import { buildYearSummary } from '@/lib/payslips/summary/yearSummary';
import { buildExplodedYear } from '@/lib/payslips/summary/exploded';
import { buildCumulative, buildNetByMonth } from '@/lib/payslips/summary/history';
import { resolveTaxYear } from '@/lib/payslips/tax/params';
import { applyReprocess, diffReprocess } from '@/lib/payslips/intake/reprocess';
import type { Payslip, PayslipData } from '@/types/payslip';

const nb = (t: string | undefined) => t?.replace(/[  ]/g, ' ');
const { params } = resolveTaxYear(2026);

describe('CH-K1 (R1): the year proposed for a row C', () => {
  it('variant G: January 2027 with C −100 and a December 2026 without C → 2026', () => {
    // 1. January of N+1 · 2. C = −100,00 · 3. there are payslips of 2026, same employer · 4. December 2026 has no row C.
    expect(proposeSettlementYear(januaryG(), [...januaryToNovember(), decemberG()])).toBe(2026);
    // February is accepted too (R1, PA13 open on the norm).
    const feb = { ...januaryG(), period: '2027-02' };
    expect(proposeSettlementYear(feb, [...januaryToNovember(), decemberG()])).toBe(2026);
  });
  it('null for March 2027, for a row C at 0, without a payslip of 2026, with a December 2026 that has its own row C', () => {
    const saved = [...januaryToNovember(), decemberG()];
    expect(proposeSettlementYear({ ...januaryG(), period: '2027-03' }, saved)).toBeNull();
    const zero = januaryG();
    expect(proposeSettlementYear({ ...zero, fiscal: { ...zero.fiscal, C: { ...zero.fiscal.C!, netTax: 0 } } }, saved)).toBeNull();
    // A row C under half a cent is 0 at the cent.
    expect(proposeSettlementYear({ ...zero, fiscal: { ...zero.fiscal, C: { ...zero.fiscal.C!, netTax: 0.004 } } }, saved)).toBeNull();
    expect(proposeSettlementYear(januaryG(), [])).toBeNull();
    // Variant D plus a January with C: December 2026 already settled the year.
    expect(proposeSettlementYear(januaryG(), variantD())).toBeNull();
  });
  it('another employer does not count, and the candidate itself is left out of the saved ones (the detail)', () => {
    const other = januaryToNovember().map((p) => ({ ...p, employerId: 'altro' }));
    expect(proposeSettlementYear(januaryG(), other)).toBeNull();
    const jan = januaryG();
    expect(proposeSettlementYear(jan, [...januaryToNovember(), decemberG(), jan])).toBe(2026);
  });
  it('settlementYear is read only as year(period) − 1', () => {
    expect(settlementYearOf(januaryG(2026))).toBe(2026);
    expect(settlementYearOf(januaryG())).toBe(2027);
    expect(settlementYearOf(januaryG(2025))).toBe(2027);
    expect(settlementYearOf({ period: '2026-12', settlementYear: 2026 })).toBe(2026);
  });
  it('«Rielabora» leaves settlementYear as it was (it is bookkeeping)', () => {
    const saved = januaryG(2026);
    const { id: _i, userId: _u, accountId: _a, employerId: _e, sequence: _s, parser: _p, fieldSources: _f, manualEdits: _m, checks: _c, createdAt: _cr, updatedAt: _up, settlementYear: _y, ...data } = saved;
    void [_i, _u, _a, _e, _s, _p, _f, _m, _c, _cr, _up, _y];
    const fresh: PayslipData = { ...(data as PayslipData), monthlySalary: 2600 };
    const diffs = diffReprocess(saved, fresh);
    expect(diffs.map((d) => d.path)).toEqual(['monthlySalary']);
    const { patch } = applyReprocess({ saved, fresh, freshSources: {}, freshParser: 'manual', diffs, accepted: { monthlySalary: true }, all: [] });
    expect(patch).not.toHaveProperty('settlementYear');
    expect(patch.monthlySalary).toBe(2600);
  });
});

describe('CH-K2 (R3): the settlement withheld', () => {
  it('variant D: 450,00 + (−100,00) = 350,00 (+ = withheld)', () => {
    // December: net tax M 450,00 + net tax C −100,00 − further 0 = 350,00.
    expect(actualSettlement(variantD(), 2026)).toBe(350);
  });
  it('variant G with settlementYear 2026: December 450,00 + January C −100,00 = 350,00', () => {
    expect(actualSettlement(variantG(2026), 2026)).toBe(350);
  });
  it('variant G without the field: 450,00 only, and the row C stays in January 2027 as today', () => {
    expect(actualSettlement(variantG(), 2026)).toBe(450);
    // The Anno fiscale of 2027 reads January with its row C (nothing confirmed).
    expect(withoutPriorSettlement(januaryG()).fiscal.C?.netTax).toBe(-100);
    // Confirmed: 2027 reads January without it (R2).
    expect(withoutPriorSettlement(januaryG(2026)).fiscal.C).toBeUndefined();
  });
  it('decemberComparison carries the later row C and names its month', () => {
    const c = decemberComparison(variantG(2026), 2026, params)!;
    expect(c.actual).toBe(350);
    expect(c.laterPeriods).toEqual(['2027-01']);
    expect(c.difference).toBe(Math.round((350 - c.estimate) * 100) / 100);
    expect(decemberComparison(variantD(), 2026, params)!.laterPeriods).toEqual([]);
  });
  it('buildFiscalYear of 2026 compares with the later row C; the estimate is the November one either way', () => {
    const g = buildFiscalYear(variantG(2026), 2026);
    const plain = buildFiscalYear(variantG(), 2026);
    if (g.status !== 'ok' || plain.status !== 'ok') throw new Error('status');
    expect(g.comparison!.actual).toBe(350);
    expect(plain.comparison!.actual).toBe(450);
    // R2: the row C does not enter the projection, the estimate and its causes.
    expect(g.estimate).toEqual(plain.estimate);
    expect(g.causes).toEqual(plain.causes);
    expect(g.projection).toEqual(plain.projection);
  });
  it('buildFiscalYear of 2027 reads January without the confirmed row C', () => {
    const confirmed = buildFiscalYear(variantG(2026), 2027);
    const plain = buildFiscalYear(variantG(), 2027);
    if (confirmed.status !== 'ok' || plain.status !== 'ok') throw new Error('status');
    // With one payslip the projection and the estimate do not read row C: they agree (PA11: row A read as printed).
    expect(confirmed.estimate).toEqual(plain.estimate);
  });
});

describe('CH-K3 (R4): the summary as the CU', () => {
  it('variant D', () => {
    const s = buildYearSummary(variantD(), 2026)!;
    // Row A of December: 30.000,00 · 7.200,00 · 1.900,00 (+ further 0). Withheld: 12 × (450,00 − 0) = 5.400,00.
    // Settlement: C of December −100,00. Net tax: 5.400,00 − 100,00 = 5.300,00 (= row A's 5.300,00).
    // Regional: 12 × 30,00 = 360,00 · municipal: 12 × 10,00 = 120,00 · advance: 9 × 5,00 (March–November) = 45,00.
    expect(s.rows).toEqual({
      taxable: 30000,
      grossTax: 7200,
      deductions: 1900,
      withheld: 5400,
      settlement: -100,
      netTax: 5300,
      regionalWithheld: 360,
      municipalWithheld: 120,
      municipalAdvance: 45,
    });
    expect(s.settlementMonth).toBe('nel cedolino di dicembre');
    expect(s.settlementPeriods).toEqual(['2026-12']);
  });
  it('variant G with the field: same settlement «nel cedolino di gennaio 2027», net tax 5.300,00', () => {
    const s = buildYearSummary(variantG(2026), 2026)!;
    // Deductions come from December's row A of variant G: 1.800,00. Withheld 5.400,00, settlement −100,00 → 5.300,00.
    expect(s.rows.deductions).toBe(1800);
    expect(s.rows.withheld).toBe(5400);
    expect(s.rows.settlement).toBe(-100);
    expect(s.rows.netTax).toBe(5300);
    expect(s.settlementMonth).toBe('nel cedolino di gennaio 2027');
    // Without the field there is no settlement for 2026.
    const plain = buildYearSummary(variantG(), 2026)!;
    expect(plain.rows.settlement).toBe(0);
    expect(plain.rows.netTax).toBe(5400);
    expect(plain.settlementMonth).toBeNull();
  });
  it('the further deduction joins the deductions, and leaves the Esploso\'s IRPEF', () => {
    const slips = variantD().map((p) =>
      p.period === '2026-06' ? { ...p, lines: [{ code: '/4W7', description: 'Ulteriore detrazione', amount: 20, column: 'earning' as const, category: 'furtherDeduction' as const, oneOff: false }] } : p,
    );
    const s = buildYearSummary(slips, 2026)!;
    // 1.900,00 + 20,00 = 1.920,00; withheld 5.400,00 − 20,00 = 5.380,00; net tax 5.380,00 − 100,00 = 5.280,00.
    expect(s.rows.deductions).toBe(1920);
    expect(s.rows.withheld).toBe(5380);
    expect(s.rows.netTax).toBe(5280);
  });
  it('null without December, or with two employers', () => {
    expect(buildYearSummary(januaryToNovember(), 2026)).toBeNull();
    expect(buildYearSummary([...variantD(), closingSlip({ period: '2026-05', employerId: 'altro', sequence: 2 })], 2026)).toBeNull();
  });
  it('the row C of January does not change the Netto mese per mese, the Esploso or the Cumulati of 2027', () => {
    const before = variantG();
    const after = variantG(2026);
    expect(buildNetByMonth(after, 2027)).toEqual(buildNetByMonth(before, 2027));
    expect(buildExplodedYear(after, 2027)).toEqual(buildExplodedYear(before, 2027));
    expect(buildCumulative(after, 2027, 'year')).toEqual(buildCumulative(before, 2027, 'year'));
  });
});

describe('D-BP81: the Reddito tile once December is in', () => {
  it('shows the real income, keeps the November estimate beside it and measures the gap on the real one', () => {
    const model = buildFiscalYear(variantD(), 2026);
    if (model.status !== 'ok') throw new Error(model.status);
    const shown = shownIncome(model);
    expect(shown.real).toBe(true);
    // Row A of December: 30.000,00. The estimate on January–November was higher.
    expect(shown.value).toBe(30000);
    expect(shown.gap).toBeCloseTo(30000 - model.impliedNow!, 2);
    expect(nb(describeEstimatedIncome(model)!)).toBe('A novembre ne stimavamo 32.270 €.');
    expect(nb(describeIncomeScarto(model)!)).toBe('−300 € di meno');
  });
  it('before December it is the projection, with no estimate line', () => {
    const model = buildFiscalYear(januaryToNovember(), 2026);
    if (model.status !== 'ok') throw new Error(model.status);
    expect(shownIncome(model)).toMatchObject({ real: false, value: model.projection.R });
    expect(describeEstimatedIncome(model)).toBeNull();
  });
});

describe('CH1: the verdict, the strip and the words of an open year with December (CH-U1)', () => {
  it('variant D: what was withheld, the November estimate and the gap', () => {
    const model = buildFiscalYear(variantD(), 2026);
    if (model.status !== 'ok') throw new Error(model.status);
    const v = buildFiscalVerdict(model);
    // DB2 (§ 21.5 R13): the verdict in the past tense, on the saldo as printed.
    // D-BP80: the headline is the conguaglio alone (row C −100,00); the saldo (450,00 − 100,00) is in the sentence.
    expect(nb(v.headline)).toBe('A dicembre il conguaglio ti ha rimborsato 100,00 €.');
    expect(nb(v.sentence[0].text)).toBe(
      'Consuntivo dal cedolino di dicembre 2026. Saldo di dicembre: 350,00 € trattenuti, cioè 450,00 € di IRPEF del mese meno i 100,00 € di conguaglio. La stima di novembre diceva: conguaglio 898,20 € a tuo favore, saldo 356,34 € da pagare.',
    );
    const strip = selectFiscalStrip(model);
    expect(strip.map((c) => c.label)).toEqual(['Conguaglio · reale', 'Scarto sulla stima', 'Reddito dell’anno · reale', 'Su 100 € in più · stima']);
    // From the person's side: a conguaglio of −100,00 withheld → +100,00; the November estimate's was +898,20.
    expect(strip[0].value).toBe(100);
    expect(strip[1].value).toBeCloseTo(100 - 898.2, 2);
    expect(strip[1].opens).toBe(FISCAL_STRIP_SECTIONS.gap);
  });
  it('variant G confirmed: the headline names January', () => {
    const model = buildFiscalYear(variantG(2026), 2026);
    if (model.status !== 'ok') throw new Error(model.status);
    expect(nb(buildFiscalVerdict(model).headline)).toBe('Fra dicembre e il cedolino di gennaio 2027 il conguaglio ti ha rimborsato 100,00 €.');
  });
  it('a December without a row C does not call its IRPEF a conguaglio', () => {
    // Variant G before the January row C is confirmed: December withheld its ordinary 450,00 and settled nothing.
    const model = buildFiscalYear([...januaryToNovember(), decemberG()], 2026);
    if (model.status !== 'ok') throw new Error(model.status);
    expect(nb(buildFiscalVerdict(model).headline)).toBe('A dicembre ti hanno trattenuto 450,00 € di IRPEF, senza conguaglio.');
    // D-BP82: with nothing settled there are no causes of a conguaglio, and the strip names the saldo.
    expect(model.actual!.causes).toEqual([]);
    expect(selectFiscalStrip(model)[0].label).toBe('Saldo di dicembre · reale');
  });
  it('D-BP82: an older snapshot, without December’s IRPEF apart, keeps the old third row', () => {
    const model = buildFiscalYear(variantD(), 2026);
    if (model.status !== 'ok') throw new Error(model.status);
    const { decemberTax: _tax, ...older } = model.breakdown!;
    void _tax;
    expect(buildCauses(older).map((c) => c.id)).toContain('decemberAndThirteenth');
    expect(splitSaldo(350, undefined)).toBeNull();
    expect(splitSaldo(350, 450)).toEqual({ conguaglio: -100, decemberTax: 450 });
  });
  it('no sentence on deductions given back when the row «Detrazioni recuperate» is 0,00', () => {
    // Variant D: the income gap is above 100 € but row C moved no deduction.
    const model = buildFiscalYear(variantD(), 2026);
    if (model.status !== 'ok') throw new Error(model.status);
    expect(Math.abs(model.incomeGap ?? 0)).toBeGreaterThanOrEqual(100);
    expect(describeIncomeBridge(model)).toBeNull();
  });
  it('a year without December keeps the estimate', () => {
    const model = buildFiscalYear(januaryToNovember(), 2026);
    if (model.status !== 'ok') throw new Error(model.status);
    expect(model.comparison).toBeNull();
    expect(buildFiscalVerdict(model).headline).toMatch(/^A dicembre il conguaglio ti /);
    expect(selectFiscalStrip(model)[0].label).toBe('Conguaglio · stima');
  });
  it('describeLaterPeriods', () => {
    expect(describeLaterPeriods(['2027-01'])).toBe('il cedolino di gennaio 2027');
    expect(describeLaterPeriods(['2027-02', '2027-01'], 'in')).toBe('nei cedolini di gennaio e febbraio 2027');
  });
  it('the employer of the fixture is one', () => {
    const all: Payslip[] = variantG(2026);
    expect(new Set(all.map((p) => p.employerId))).toEqual(new Set([CLOSING_EMPLOYER]));
  });
});
