/**
 * CH2 of «Chiudi anno» (doc/buste-paga/README.md § 20.4 R5–R7, R10; § 20.7 CH-K4–CH-K7): the snapshot of a closed year, its
 * reading, what changed after it, the proposal. Figures are the «anno minimo» of § 20.7 and the nine synthetic scenarios with a
 * synthetic December (invented and round, WORKFLOW.md rule 7); the reference values are worked out by hand above each assertion.
 */
import { describe, expect, it } from 'vitest';
import { closingSlip, januaryG, januaryToNovember, decemberG, variantD, variantG } from './fixtures/payslips/closingYear';
import { buildScenarios } from './fixtures/payslips/scenarios';
import {
  buildClosedVerdict,
  buildClosedYear,
  changedSinceClosing,
  closeProposal,
  closingPayslips,
  describeChangedSinceClosing,
  describeCloseProposal,
  describeEstimateGap,
  describeWhatIsFixed,
  formatClosedDate,
  readClosedModel,
  resolveFiscalYearView,
  selectClosedStrip,
  unreadableNotice,
  type OkFiscalYear,
} from '@/lib/payslips/summary/closedYear';
import { buildFiscalYear } from '@/lib/payslips/summary/fiscalYear';
import { draftOf, settingsPatch } from '@/lib/payslips/settingsDraft';
import { resolveTaxYear } from '@/lib/payslips/tax/params';
import { PAYSLIP_ENGINE_VERSION } from '@/lib/payslips/tax/version';
import type { ClosedTaxYear, Payslip, PayslipSettings } from '@/types/payslip';

const nb = (t: string | null | undefined) => t?.replace(/[  ]/g, ' ');
const CLOSED_AT = new Date('2027-01-18T10:00:00Z');

/** The nine scenarios (March–November 2026), plus a synthetic December: row A = November's A + November's M, row C −500,00. */
function scenariosWithDecember(): Payslip[] {
  const slips: Payslip[] = buildScenarios().map((s, i) => ({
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
  const nov = slips[slips.length - 1];
  const A = nov.fiscal.A!;
  const M = nov.fiscal.M!;
  const dec: Payslip = {
    ...nov,
    id: 'p-dec',
    period: '2026-12',
    fiscal: {
      M: { ...M },
      A: { taxable: A.taxable + M.taxable, grossTax: A.grossTax + M.grossTax, totalDeductions: A.totalDeductions + M.totalDeductions, netTax: A.netTax + M.netTax },
      C: { taxable: 0, grossTax: 0, totalDeductions: 0, netTax: -500 },
    },
  };
  return [...slips, dec];
}

const RESIDENCE = { region: 'Regione X', municipality: 'Comune Y', regionalBrackets: [{ upTo: null, rate: 1.5 }], municipalRate: 0.8, municipalExemptionThreshold: 10000 };
const baseSettings = (extra: Partial<PayslipSettings> = {}): PayslipSettings => ({
  userId: 'u',
  employers: [{ id: 'e', name: 'Datore di prova' }],
  codeMappings: {},
  residenceByYear: { '2026': RESIDENCE },
  ...extra,
});

function close(payslips: Payslip[], settings: PayslipSettings, year = 2026): ClosedTaxYear {
  const model = buildFiscalYear(payslips, year, settings);
  const snap = buildClosedYear(model, payslips, year, CLOSED_AT);
  if (!snap) throw new Error('not closable');
  return snap;
}

describe('CH-K4 (R5, D-BP44): the snapshot fixes the year', () => {
  it('a correction of the brackets after the closing does not move the closed year; «Riapri» recalculates with it', () => {
    const slips = scenariosWithDecember();
    const settings = baseSettings();
    const closed = close(slips, settings);
    const before = buildFiscalYear(slips, 2026, settings) as OkFiscalYear;

    // The correction: the first bracket at 25% instead of 23% (an invented override).
    const { params } = resolveTaxYear(2026);
    const corrected = baseSettings({
      taxOverrides: { '2026': { irpefBrackets: params.irpefBrackets.map((b, i) => (i === 0 ? { ...b, rate: 25 } : b)) } },
      closedYears: { '2026': closed },
    });
    const view = resolveFiscalYearView(slips, 2026, corrected);
    expect(view.closed).toBe(closed);
    const fixed = view.model as OkFiscalYear;
    // Same saldo and same causes as before the correction, to the cent.
    expect(fixed.estimate!.december).toBe(before.estimate!.december);
    expect(fixed.causes).toEqual(before.causes);
    expect(fixed.params.irpefBrackets[0].rate).toBe(23);

    // «Riapri» = no snapshot: the live model reads the 25%, and the estimate moves.
    const reopened = resolveFiscalYearView(slips, 2026, { ...corrected, closedYears: {} });
    expect(reopened.closed).toBeNull();
    const live = reopened.model as OkFiscalYear;
    expect(live.params.irpefBrackets[0].rate).toBe(25);
    expect(live.estimate!.december).not.toBe(before.estimate!.december);
  });

  it('JSON.parse(model) draws the same model as the live one at closing time, and the snapshot weighs less than 60 KB', () => {
    const slips = scenariosWithDecember();
    const settings = baseSettings();
    const closed = close(slips, settings);
    const live = buildFiscalYear(slips, 2026, settings);
    // Round trip on the whole model: every field the tab reads comes back as it was.
    expect(readClosedModel(closed)).toEqual(JSON.parse(JSON.stringify(live)));
    // The string is the same, so the tab draws the same figures (only −0 and undefined keys are lost, as JSON does).
    expect(JSON.stringify(readClosedModel(closed))).toBe(JSON.stringify(live));
    expect(new TextEncoder().encode(JSON.stringify(closed)).length).toBeLessThan(60_000);
  });

  it('the snapshot carries the inputs: engine version, formulas, parameters, residence, payslips', () => {
    const slips = variantD();
    const closed = close(slips, baseSettings());
    expect(closed.schemaVersion).toBe(1);
    expect(closed.closedAt).toBe('2027-01-18T10:00:00.000Z');
    expect(closed.engineVersion).toBe(PAYSLIP_ENGINE_VERSION);
    expect(closed.formulaSet).toBe('tuir-2025');
    expect(closed.paramsVerifiedOn).toBe(resolveTaxYear(2026).params.verifiedOn);
    expect(closed.userCorrected).toBe(false);
    expect(closed.residenceLabel).toBe('Comune Y · Regione X (scritto a mano)');
    expect(closed.surtaxDataUpdatedOn).toBeUndefined();
    expect(closed.payslips).toHaveLength(12);
    expect(closed.payslips[0]).toEqual({ id: 'slip-2026-01-1', period: '2026-01', updatedAt: new Date('2026-01-01T12:00:00Z').getTime() });
    // R4 on variant D: the settlement −100,00 and the net IRPEF 5.300,00 (12 × 450,00 − 100,00).
    expect(closed.summary.rows.settlement).toBe(-100);
    expect(closed.summary.rows.netTax).toBe(5300);
  });

  it('no snapshot without December, or with two employers', () => {
    const noDec = januaryToNovember();
    expect(buildClosedYear(buildFiscalYear(noDec, 2026), noDec, 2026)).toBeNull();
    const two = [...variantD(), closingSlip({ period: '2026-05', employerId: 'altro', sequence: 2 })];
    expect(buildClosedYear(buildFiscalYear(two, 2026), two, 2026)).toBeNull();
  });

  it('a snapshot that does not read draws the live model with the notice', () => {
    const slips = variantD();
    const broken = { ...close(slips, baseSettings()), model: '{not json' };
    const view = resolveFiscalYearView(slips, 2026, baseSettings({ closedYears: { '2026': broken } }));
    expect(view.closed).toBeNull();
    expect(view.unreadable).toBe(true);
    expect(view.model.status).toBe('ok');
    expect(unreadableNotice(2026)).toBe('La chiusura del 2026 non si legge: riaprila per ricalcolare.');
    expect(readClosedModel({ ...broken, model: JSON.stringify({ status: 'empty' }) })).toBeNull();
    expect(readClosedModel({ ...broken, schemaVersion: 2 as unknown as 1 })).toBeNull();
  });
});

describe('CH-K5 (R5): only closedYears is touched, and the settings «Salva» never writes it', () => {
  it('settingsPatch carries no closedYears, whatever the saved document holds', () => {
    const saved = baseSettings({ closedYears: { '2025': close(variantD(), baseSettings()) } });
    const draft = draftOf(saved);
    draft.employers[0].monthlyPayments = 14;
    const patch = settingsPatch(saved, draft);
    expect(Object.keys(patch)).not.toContain('closedYears');
    expect(patch.employers?.[0].monthlyPayments).toBe(14);
  });
});

describe('CH-K6 (R6): a payslip changed, added or removed after the closing', () => {
  const closed = close(variantD(), baseSettings());
  it('nothing moved: three empty lists, no notice', () => {
    const c = changedSinceClosing(closed, variantD(), 2026);
    expect(c).toEqual({ changed: [], added: [], removed: [] });
    expect(describeChangedSinceClosing(c, closed.closedAt, 2026)).toBeNull();
  });
  it('July saved again → changed [2026-07] and the notice names «luglio»', () => {
    const slips = variantD().map((p) => (p.period === '2026-07' ? { ...p, updatedAt: new Date('2027-03-03T09:00:00Z') } : p));
    const c = changedSinceClosing(closed, slips, 2026);
    expect(c.changed).toEqual(['2026-07']);
    expect(nb(describeChangedSinceClosing(c, closed.closedAt, 2026))).toBe(
      'Il cedolino di luglio è cambiato dopo la chiusura. Le cifre qui sotto sono quelle del 18/01/2027: riapri l’anno per rileggerle.',
    );
  });
  it('several months are named, separated by commas', () => {
    const later = new Date('2027-03-03T09:00:00Z');
    const slips = variantD().map((p) => (['2026-03', '2026-07', '2026-09'].includes(p.period) ? { ...p, updatedAt: later } : p));
    expect(nb(describeChangedSinceClosing(changedSinceClosing(closed, slips, 2026), closed.closedAt, 2026))).toBe(
      'I cedolini di marzo, luglio e settembre sono cambiati dopo la chiusura. Le cifre qui sotto sono quelle del 18/01/2027: riapri l’anno per rileggerle.',
    );
  });
  it('June deleted → removed; a January 2027 confirmed as 2026 added later → added; a January 2027 of its own year → nothing', () => {
    const withoutJune = variantD().filter((p) => p.period !== '2026-06');
    expect(changedSinceClosing(closed, withoutJune, 2026).removed).toEqual(['2026-06']);
    const g = close(variantG(), baseSettings());
    const confirmed = [...januaryToNovember(), decemberG(), januaryG(2026)];
    const c = changedSinceClosing(g, confirmed, 2026);
    // variantG() without the field: the January was the 2027's at the closing, so the confirmed one is new to 2026.
    expect(c.added).toEqual(['2027-01']);
    expect(nb(describeChangedSinceClosing(c, g.closedAt, 2026))).toContain('Il cedolino di gennaio 2027 è stato aggiunto dopo la chiusura.');
    expect(changedSinceClosing(g, variantG(), 2026)).toEqual({ changed: [], added: [], removed: [] });
  });
  it('closingPayslips takes the year and a later payslip whose row C is this year’s', () => {
    expect(closingPayslips(variantG(2026), 2026).map((p) => p.period)).toEqual([...Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`), '2027-01']);
    expect(closingPayslips(variantG(), 2026)).toHaveLength(12);
  });
});

describe('CH-K7 (R7): the proposal to close', () => {
  const proposalOf = (slips: Payslip[], settings: PayslipSettings = baseSettings()) => closeProposal(slips, 2026, settings, buildFiscalYear(slips, 2026, settings));
  it('variant D: ready; variant G without January: waitingSettlement; with the January confirmed: ready', () => {
    expect(proposalOf(variantD())).toBe('ready');
    expect(proposalOf([...januaryToNovember(), decemberG()])).toBe('waitingSettlement');
    // A January 2027 NOT confirmed is the 2027's: 2026 still waits for its settlement.
    expect(proposalOf(variantG())).toBe('waitingSettlement');
    expect(proposalOf(variantG(2026))).toBe('ready');
  });
  it('none: a closed year, a year without December, a year with two employers', () => {
    expect(proposalOf(variantD(), baseSettings({ closedYears: { '2026': close(variantD(), baseSettings()) } }))).toBe('none');
    expect(proposalOf(januaryToNovember())).toBe('none');
    expect(proposalOf([...variantD(), closingSlip({ period: '2026-05', employerId: 'altro', sequence: 2 })])).toBe('none');
  });
  it('the words of the two proposals', () => {
    expect(describeCloseProposal('ready', 2026)).toBe(
      'Il 2026 ha tutti i cedolini. Chiudilo per fissare queste cifre: non cambieranno più se cambiano i parametri, le aliquote del comune o i calcoli dell’app.',
    );
    expect(describeCloseProposal('waitingSettlement', 2026)).toBe(
      'Il cedolino di dicembre non ha il conguaglio: se arriva a gennaio o febbraio, chiudi il 2026 dopo averlo caricato.',
    );
  });
  it('an open year shows the proposal in its view', () => {
    expect(resolveFiscalYearView(variantD(), 2026, baseSettings()).proposal).toBe('ready');
  });
});

describe('R10: the verdict and the strip of a closed year', () => {
  it('variant D: «Il 2026 è chiuso: il conguaglio ti ha rimborsato 100,00 €.» with the day and the municipality', () => {
    const closed = close(variantD(), baseSettings());
    const model = readClosedModel(closed)!;
    const v = buildClosedVerdict(closed, model);
    expect(nb(v.headline)).toBe('Il 2026 è chiuso: il conguaglio ti ha rimborsato 100,00 €.');
    expect(nb(v.sentence[0].text)).toBe('Cifre fissate il 18/01/2027 con i parametri IRPEF 2026 e le aliquote di Comune Y.');
  });
  it('a settlement withheld says «trattenuto»; without a residence the sentence names only the parameters', () => {
    const dec = closingSlip({ period: '2026-12', A: { taxable: 30000, grossTax: 7200, totalDeductions: 1700, netTax: 5500 }, C: { netTax: 100 } });
    const slips = [...januaryToNovember(), dec];
    const closed = close(slips, baseSettings({ residenceByYear: {} }));
    const v = buildClosedVerdict(closed, readClosedModel(closed)!);
    expect(nb(v.headline)).toBe('Il 2026 è chiuso: il conguaglio ti ha trattenuto 100,00 €.');
    expect(nb(v.sentence[0].text)).toBe('Cifre fissate il 18/01/2027 con i parametri IRPEF 2026.');
  });
  it('D-BP80: the conguaglio is the consuntivo’s (row C less the further deduction’s), and the row C without one', () => {
    const closed = close(variantD(), baseSettings());
    const model = readClosedModel(closed)!;
    // A further deduction settled for 20,00 in December: the conguaglio is −100,00 − 20,00 = −120,00.
    const settled = { ...model, actual: { ...model.actual!, settlement: -120 } };
    expect(nb(buildClosedVerdict(closed, settled).headline)).toBe('Il 2026 è chiuso: il conguaglio ti ha rimborsato 120,00 €.');
    expect(selectClosedStrip(closed, settled)[0].value).toBe(120);
    expect(selectClosedStrip(closed, { ...model, actual: null })[0].value).toBe(100);
  });
  it('the strip: Conguaglio from the person’s side · IRPEF netta · Reddito · Rate 2027', () => {
    const closed = close(variantD(), baseSettings());
    const strip = selectClosedStrip(closed, readClosedModel(closed)!);
    expect(strip.map((c) => c.label)).toEqual(['Conguaglio', 'IRPEF netta', 'Reddito', 'Rate 2027']);
    // −100,00 withheld by the engine = +100,00 a tuo favore; net IRPEF 5.300,00; income 30.000,00 (row A of December).
    expect(strip.map((c) => c.value).slice(0, 3)).toEqual([100, 5300, 30000]);
    expect(strip[3].value).not.toBeNull();
  });
  it('the estimate’s gap in words, from the person’s side', () => {
    // +16,78 a tuo favore: the real refund was larger, so the estimate was lower than the truth.
    expect(nb(describeEstimateGap(16.78))).toBe('La stima era 16,78 € più bassa del vero.');
    expect(nb(describeEstimateGap(-5))).toBe('La stima era 5,00 € più alta del vero.');
    expect(describeEstimateGap(0)).toBe('La stima era giusta al centesimo.');
  });
  it('the dialog names what is fixed, the rules last', () => {
    const slips = variantD();
    const model = buildFiscalYear(slips, 2026, baseSettings()) as OkFiscalYear;
    const closed = close(slips, baseSettings());
    const lines = describeWhatIsFixed(model, closed.summary).map((l) => nb(l));
    expect(lines[0]).toBe('Il riepilogo dell’anno, letto dai cedolini (righe A e C di dicembre)');
    expect(lines).toContain('Le rate delle addizionali previste per il 2027');
    expect(lines[lines.length - 1]).toContain(`versione dei calcoli ${PAYSLIP_ENGINE_VERSION}`);
    expect(lines[lines.length - 1]).toContain('Comune Y · Regione X (aliquote scritte da te)');
  });
  it('the closing day in Italy, two digits', () => {
    expect(formatClosedDate('2027-01-18T10:00:00.000Z')).toBe('18/01/2027');
    // 23:30 UTC on 31 December is already 1 January in Italy.
    expect(formatClosedDate('2026-12-31T23:30:00.000Z')).toBe('01/01/2027');
  });
});
