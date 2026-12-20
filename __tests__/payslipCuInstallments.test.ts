/**
 * CH3 of «Chiudi anno» (doc/buste-paga/README.md § 20.4 R8, R9; § 20.7 CH-K8, CH-K9; D-BP57–D-BP61): the surtax instalments of
 * the year after, planned against withheld, and the CU's figures typed by hand. Invented, round figures (WORKFLOW.md rule 7):
 * the nine synthetic scenarios with E7's residence, two synthetic payslips of 2027, and the «anno minimo» variant D.
 */
import { describe, expect, it } from 'vitest';
import { buildScenarios } from './fixtures/payslips/scenarios';
import { closingSlip, variantD } from './fixtures/payslips/closingYear';
import { buildFiscalYear } from '@/lib/payslips/summary/fiscalYear';
import { buildClosedVerdict, buildClosedYear, type OkFiscalYear } from '@/lib/payslips/summary/closedYear';
import {
  answerInstallments,
  compareSurtaxInstallments,
  describeInstallments,
  hasNextYearPayslip,
} from '@/lib/payslips/summary/surtaxInstallments';
import {
  appCuFigures,
  compareCu,
  CU_FIELDS,
  CU_MODEL_YEAR,
  cuDraftOf,
  cuFiguresOf,
  describeCuMatch,
  parseCuAmount,
} from '@/lib/payslips/summary/cuFigures';
import type { ClosedTaxYear, Payslip, PayslipSettings } from '@/types/payslip';

const nb = (t: string | null | undefined) => t?.replace(/[  ]/g, ' ');

// E7 of the dossier: a region with a single 1,50% rate, a municipality at 0,80% above 10.000 €.
const RESIDENCE = { region: 'Regione X', municipality: 'Comune Y', regionalBrackets: [{ upTo: null, rate: 1.5 }], municipalRate: 0.8, municipalExemptionThreshold: 10000 };
const settings = (withResidence = true): PayslipSettings => ({
  userId: 'u',
  employers: [{ id: 'e', name: 'Datore di prova' }],
  codeMappings: {},
  residenceByYear: withResidence ? { '2026': RESIDENCE } : {},
});

function scenarios(): Payslip[] {
  return buildScenarios().map((s, i) => ({
    ...s.expected,
    id: `p-${i}`,
    userId: 'u',
    accountId: 'u',
    employerId: 'e',
    sequence: 1,
    parser: 'intesa-sanpaolo@1',
    fieldSources: {},
    manualEdits: {},
    checks: [],
    createdAt: new Date('2026-12-01T12:00:00Z'),
    updatedAt: new Date('2026-12-01T12:00:00Z'),
  }));
}

/** A synthetic payslip of 2027 with the surtaxes printed in row M. */
const slip2027 = (period: string, regionalPrev: number, municipalPrev: number, municipalAdvance = 0, sequence = 1): Payslip => {
  const p = closingSlip({ period, employerId: 'e', sequence, id: `x-${period}-${sequence}` });
  return { ...p, surtaxes: { M: { regionalPrev, municipalPrev, ...(municipalAdvance ? { municipalAdvance } : {}) } } };
};

const okModel = (slips: Payslip[], s = settings()) => {
  const m = buildFiscalYear(slips, 2026, s);
  if (m.status !== 'ok') throw new Error('expected ok');
  return m;
};

describe('CH-K8 (R8, D-BP49): the instalments of 2027, planned against withheld', () => {
  const model = okModel(scenarios());

  it('the plan: balance 674,51 in 11 (61,32 × 10, then 61,31), advance 70,38 in 9 from March (7,82 × 9)', () => {
    const c = compareSurtaxInstallments(model.surtaxes, scenarios(), 2026);
    // R = 29.326,8075 since DB2 (§ 21.5 R3, R6, R7): 439,90 + 234,61 = 674,51 → 67451 / 11 = 6131,9 → 61,32 × 10 and
    // 674,51 − 613,20 = 61,31. 70,38 → 7038 / 9 = 782 → 7,82 × 8 and 70,38 − 62,56 = 7,82.
    expect(c.cells.map((x) => x.period)).toEqual(Array.from({ length: 11 }, (_, i) => `2027-${String(i + 1).padStart(2, '0')}`));
    expect(c.cells.map((x) => x.planned)).toEqual([61.32, 61.32, 69.14, 69.14, 69.14, 69.14, 69.14, 69.14, 69.14, 69.14, 69.13]);
    expect(c.totalPlanned).toBe(744.89);
    expect(c.cells.every((x) => x.withheld === null)).toBe(true);
    expect(c.monthsRead).toBe(0);
    expect(hasNextYearPayslip(scenarios(), 2026)).toBe(false);
  });

  it('two payslips of 2027, 61,32 and 61,34: «Finora trattenuti 122,66 € in 2 mesi su 122,64 € previsti: in linea»', () => {
    const slips = [...scenarios(), slip2027('2027-01', 40, 21.32), slip2027('2027-02', 40, 21.34)];
    expect(hasNextYearPayslip(slips, 2026)).toBe(true);
    const c = compareSurtaxInstallments(model.surtaxes, slips, 2026);
    expect(c.cells[0].withheld).toBe(61.32);
    expect(c.cells[1].withheld).toBe(61.34);
    expect(c.cells[2].withheld).toBeNull();
    expect(c.withheldSoFar).toBe(122.66);
    expect(c.plannedSoFar).toBe(122.64);
    expect(c.difference).toBe(0.02);
    expect(nb(describeInstallments(c))).toBe('Previste 744,89 € nel 2027. Finora trattenuti 122,66 € in 2 mesi su 122,64 € previsti: in linea.');
    expect(answerInstallments(c)).toBe('2 di 11 · in linea');
  });

  it('February at 41,36 + 21,36: «… 124,06 € in 2 mesi, 1,42 € più del previsto» (124,06 − 122,64)', () => {
    const slips = [...scenarios(), slip2027('2027-01', 40, 21.34), slip2027('2027-02', 41.36, 21.36)];
    const c = compareSurtaxInstallments(model.surtaxes, slips, 2026);
    expect(nb(describeInstallments(c))).toBe('Previste 744,89 € nel 2027. Finora trattenuti 124,06 € in 2 mesi, 1,42 € più del previsto.');
    expect(nb(answerInstallments(c))).toBe('2 di 11 · 1,42 € più');
  });

  it('a month with two payslips (main and extra) sums them; the advance withheld counts', () => {
    const slips = [...scenarios(), slip2027('2027-03', 40, 21.32, 4), slip2027('2027-03', 0, 0, 3.82, 2)];
    const c = compareSurtaxInstallments(model.surtaxes, slips, 2026);
    // 40 + 21,32 + 4 + 3,82 = 69,14, the plan of March.
    expect(c.cells[2].withheld).toBe(69.14);
    expect(c.difference).toBe(0);
  });

  it('without a residence there is no plan: only the cells withheld, and the sentence asks for the residence', () => {
    const none = okModel(scenarios(), settings(false));
    const slips = [...scenarios(), slip2027('2027-01', 40, 21.34)];
    const c = compareSurtaxInstallments(none.surtaxes, slips, 2026);
    expect(c.hasPlan).toBe(false);
    expect(c.cells.every((x) => x.planned === null)).toBe(true);
    expect(c.totalPlanned).toBeNull();
    expect(nb(describeInstallments(c))).toBe('Finora trattenuti 61,34 € in 1 mese. Indica la residenza al 1° gennaio 2026 per la previsione.');
    expect(nb(describeInstallments(c, true))).toBe('Finora trattenuti 61,34 € in 1 mese. Alla chiusura la residenza al 1° gennaio 2026 non era indicata: non c’è una previsione.');
  });
});

describe('CH-K9 (R9, R10, D-BP50, D-BP57–D-BP59): the CU typed by hand', () => {
  const CLOSED_AT = new Date('2027-01-18T10:00:00Z');
  const slips = variantD();
  const s = settings();
  const model = buildFiscalYear(slips, 2026, s) as OkFiscalYear;
  const closed = buildClosedYear(model, slips, 2026, CLOSED_AT)!;
  const app = appCuFigures(closed, model.surtaxes);

  it('the app’s figures: the Riepilogo for points 1+2, 361, 374, 21, 26; the snapshot’s plan for 22, 27, 29', () => {
    expect(app.taxable).toBe(30000);
    expect(app.grossTax).toBe(7200);
    expect(app.deductions).toBe(1900);
    // Point 21 = IRPEF netta = 5.400,00 withheld − 100,00 settlement (D-BP58).
    expect(app.netTax).toBe(5300);
    expect(app.municipalAdvance).toBe(45);
    if (model.surtaxes.status !== 'ok') throw new Error('expected surtaxes');
    expect(app.regionalDue).toBe(model.surtaxes.regional);
    expect(app.municipalBalanceDue).toBe(Math.max(0, model.surtaxes.municipalBalance));
    expect(app.nextAdvanceDue).toBe(model.surtaxes.nextAdvance);
  });

  it('the CU equal to the Riepilogo but the advance at 44,98: «La CU combacia, salvo 0,02 € sull’acconto comunale 2026»; the row’s gap is −0,02', () => {
    const cu = { taxable: 30000, grossTax: 7200, deductions: 1900, netTax: 5300, municipalAdvance: 44.98 };
    const rows = compareCu(cu, app);
    expect(rows.map((r) => r.field)).toEqual(['taxable', 'grossTax', 'deductions', 'netTax', 'municipalAdvance']);
    expect(rows.find((r) => r.field === 'municipalAdvance')!.gap).toBe(-0.02);
    expect(rows.filter((r) => r.field !== 'municipalAdvance').every((r) => r.gap === 0)).toBe(true);
    expect(nb(describeCuMatch(rows, 2026))).toBe('La CU combacia, salvo 0,02 € sull’acconto comunale 2026.');

    const verdict = buildClosedVerdict({ ...closed, cu }, model);
    expect(nb(verdict.sentence.map((x) => x.text).join(''))).toBe(
      'Cifre fissate il 18/01/2027 con i parametri IRPEF 2026 e le aliquote di Comune Y. La CU combacia, salvo 0,02 € sull’acconto comunale 2026.',
    );
  });

  it('an emptied field leaves the comparison; with every row equal, «La CU combacia con i cedolini»', () => {
    const rows = compareCu({ taxable: 30000, grossTax: 7200 }, app);
    expect(rows).toHaveLength(2);
    expect(describeCuMatch(rows, 2026)).toBe('La CU combacia con i cedolini.');
    expect(describeCuMatch([], 2026)).toBeNull();
    // No CU, no CU sentence in the verdict.
    expect(buildClosedVerdict(closed, model).sentence.map((x) => x.text).join('')).not.toContain('CU');
  });

  it('points 22, 27, 29 are compared with the plan of the instalments (D-BP59)', () => {
    if (model.surtaxes.status !== 'ok') throw new Error('expected surtaxes');
    const same = compareCu({ regionalDue: model.surtaxes.regional, nextAdvanceDue: model.surtaxes.nextAdvance }, app);
    expect(describeCuMatch(same, 2026)).toBe('La CU combacia con le rate previste.');
    const both = compareCu({ taxable: 30000, regionalDue: model.surtaxes.regional }, app);
    expect(describeCuMatch(both, 2026)).toBe('La CU combacia con i cedolini e con le rate previste.');
    const off = compareCu({ taxable: 30000.5, regionalDue: model.surtaxes.regional + 3 }, app);
    expect(nb(describeCuMatch(off, 2026))).toBe('La CU combacia, salvo 3,00 € sull’addizionale regionale 2026 e su un’altra riga.');
  });

  it('without a residence at closing the plan has no figure: the CU’s 22 is listed with no gap and out of the sentence', () => {
    const noRes = buildFiscalYear(slips, 2026, settings(false)) as OkFiscalYear;
    const closedNoRes = buildClosedYear(noRes, slips, 2026, CLOSED_AT)!;
    const rows = compareCu({ regionalDue: 440 }, appCuFigures(closedNoRes, noRes.surtaxes));
    expect(rows[0].gap).toBeNull();
    expect(describeCuMatch(rows, 2026)).toBeNull();
  });
});

describe('the CU’s table and the dialog’s draft (D-BP57, D-BP61)', () => {
  it('only the points of the CU sintetica, read on the CU 2026', () => {
    expect(CU_MODEL_YEAR).toBe(2026);
    expect(CU_FIELDS.map((f) => f.points)).toEqual(['punti 1 e 2', 'punto 361', 'punto 374', 'punto 21', 'punto 26', 'punto 22', 'punto 27', 'punto 29']);
    expect(CU_FIELDS.find((f) => f.field === 'netTax')!.label(2026)).toBe('Ritenute Irpef');
    expect(CU_FIELDS.find((f) => f.field === 'nextAdvanceDue')!.label(2026)).toBe('Addizionale comunale all’Irpef · acconto 2027');
  });

  it('amounts as on the CU: thousands dot, comma, whole euros; anything else is refused', () => {
    expect(parseCuAmount('29.402,16')).toBe(29402.16);
    expect(parseCuAmount('45')).toBe(45);
    expect(parseCuAmount('1.000')).toBe(1000);
    expect(parseCuAmount(' 44,98 ')).toBe(44.98);
    expect(parseCuAmount('44.98')).toBeNull();
    expect(parseCuAmount('abc')).toBeNull();
    expect(parseCuAmount('-3,00')).toBeNull();
  });

  it('the draft round-trips; an empty field drops the figure; a bad field is named', () => {
    const draft = cuDraftOf({ taxable: 29402.16, municipalAdvance: 70.38 });
    expect(nb(draft.taxable)).toBe('29.402,16');
    expect(draft.grossTax).toBe('');
    expect(cuFiguresOf(draft)).toEqual({ figures: { taxable: 29402.16, municipalAdvance: 70.38 }, errors: [] });
    expect(cuFiguresOf({ ...draft, taxable: '' }).figures).toEqual({ municipalAdvance: 70.38 });
    expect(cuFiguresOf({ ...draft, grossTax: '6.902.71' }).errors).toEqual(['grossTax']);
  });
});

// The snapshot type accepts the CU's figures by point.
const _typed: Pick<ClosedTaxYear, 'cu'> = { cu: { taxable: 1, regionalDue: 2 } };
void _typed;
