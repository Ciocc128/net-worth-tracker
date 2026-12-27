/**
 * BU2 of the Buste paga review (doc/buste-paga/README.md § 17, K11–K15): the sources told on the tile that uses them, the
 * residence and the settings as drafts, the merged Reddito tile's words and the Addizionali sentence. Figures are invented and
 * round (WORKFLOW.md rule 7); every reference is worked out by hand in the comment above the assertion.
 */
import { describe, expect, it } from 'vitest';
import { buildScenarios } from './fixtures/payslips/scenarios';
import { residenceFromDraft, settingsPatch } from '@/lib/payslips/settingsDraft';
import { EMPTY_DRAFT, PRECISE, typeDraft } from '@/lib/utils/numberInput';

const fig = (text: string) => typeDraft(EMPTY_DRAFT, text, PRECISE);
import { describeTileSources, type SourceTile } from '@/lib/payslips/summary/fiscalSources';
import { buildFiscalYear, describeIncomeBridge, describeIncomeScarto, describeSurtaxPlan } from '@/lib/payslips/summary/fiscalYear';
import { resolveTaxYear } from '@/lib/payslips/tax/params';
import { resolveResidence } from '@/lib/payslips/tax/surtaxes';
import type { Payslip, PayslipSettings } from '@/types/payslip';

const nb = (t: string | null | undefined) => t?.replace(/ /g, ' ');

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
  codeMappings: { e: { '0A1B': { category: 'unclassified' } } },
  residenceByYear: { '2026': { region: 'Regione X', municipality: 'Comune Y', regionalBrackets: [{ upTo: null, rate: 1.5 }], municipalRate: 0.8, municipalExemptionThreshold: 10000 } },
  expectedLines: { e: [{ code: '0RLM' }] },
};
const model = buildFiscalYear(payslips, 2026, settings);
if (model.status !== 'ok') throw new Error('expected ok');
const { params } = resolveTaxYear(2026);
const ctx = { params, year: 2026, residence: model.residence };

describe('K13 (U3, D-BU15): «Fonti e calcolo» says the rules in words and every key it cites exists', () => {
  const tiles: SourceTile[] = ['settlement', 'income', 'marginal', 'surtaxes'];
  it.each(tiles)('%s: each cited key is a source of the year, and no code identifier reaches the text', (tile) => {
    const { rules, summary } = describeTileSources(tile, ctx);
    expect(rules.length).toBeGreaterThan(0);
    const identifiers = Object.keys(params.sources);
    for (const r of rules) {
      for (const key of r.keys) expect(params.sources[key], `${tile} cites ${key}`).toBeDefined();
      // a link only exists for a key with an address, and it is named by the norm
      for (const l of r.links) expect(l.url.startsWith('https://')).toBe(true);
      for (const id of identifiers) expect(r.text).not.toContain(id);
      expect(r.text).not.toMatch(/\b[a-z]+\.[a-z]+[A-Za-z.]*\b/); // employment.mid.extra & co.
    }
    expect(summary).not.toMatch(/employment|further/);
  });

  it('settlement: the line of the parameters and the brackets in words (23% to 28.000, 33% to 50.000, 43% above)', () => {
    const s = describeTileSources('settlement', ctx);
    expect(s.summary).toBe('Stima con i parametri IRPEF 2026, verificati il 08/12/2026.');
    expect(nb(s.rules[0].text)).toBe('Scaglioni IRPEF: 23% fino a 28.000 €, 33% fino a 50.000 €, 43% oltre 50.000 €.');
    // the link carries the clause of the article, not a code
    expect(s.rules[0].links.map((l) => l.label)).toEqual(['TUIR art. 11, c. 1']);
    expect(s.rules.map((r) => r.links.map((l) => l.label)[0])).toEqual(['TUIR art. 11, c. 1', 'TUIR art. 13, c. 1 lett. a)', 'L. 207/2024, art. 1, c. 6']);
  });

  it('surtaxes: instalments in words from the parameters (11 and 9, from March, 30%)', () => {
    const s = describeTileSources('surtaxes', ctx);
    expect(s.summary).toBe('Aliquote scritte da te.'); // the residence of the test is typed by hand
    expect(s.rules[s.rules.length - 1].text).toBe(
      'Il saldo delle addizionali dell’anno si trattiene in al massimo 11 rate da gennaio; l’acconto comunale è il 30% dell’addizionale comunale, in al massimo 9 rate da marzo.',
    );
  });

  it('surtaxes with a dataset municipality: the date of the rows and the presumption, with the links of the act', () => {
    const residence = resolveResidence({ preset: 'L219' }, 2026);
    expect(residence?.preset).toBeDefined();
    const s = describeTileSources('surtaxes', { ...ctx, residence });
    expect(s.summary).toMatch(/^Aliquote aggiornate al \d{2}\/\d{2}\/2026\.$/);
    expect(s.rules.some((r) => r.links.some((l) => l.url.startsWith('https://')))).toBe(true);
    expect(s.rules.some((r) => r.text.startsWith('Presunto:'))).toBe(residence!.preset!.presumed);
  });
});

describe('K14 (U5 AF3, D-BU8): the Reddito tile says the gap and ties it to the settlement', () => {
  it('«+6.800 € di troppo» (36.106,67 − 29.326,81 = 6.779,86, to the hundred) and the figure of the row Detrazioni recuperate', () => {
    expect(nb(describeIncomeScarto(model))).toBe('+6.800 € di troppo');
    // the deductions row of the Conguaglio is +986,58 in the person's favour (DB2: 1.421,32 received against 2.407,90 due, the
    // +65 € whole, § 21.5 R6; before DB2 +975,60) (no thousands separator under test: 986,58)
    expect(nb(describeIncomeBridge(model))).toBe('Per questo ricevi meno detrazioni: le recuperi a dicembre, +986,58 € nella riga Detrazioni recuperate.');
  });
});

describe('K15 (U5 AF5): the Addizionali sentence', () => {
  it('«Nel 2027 ti tratterranno 744,89 €» = 439,90 + 234,61 + 70,38, in 11 and 9 instalments', () => {
    if (model.surtaxes.status !== 'ok') throw new Error('expected surtaxes');
    expect(nb(describeSurtaxPlan(model.surtaxes, 2026))).toBe('Nel 2027 ti tratterranno 744,89 €: le addizionali del 2026 in 11 rate da gennaio e l’acconto comunale in 9 rate da marzo.');
  });
  it('without a residence there is no sentence', () => {
    const none = buildFiscalYear(payslips, 2026, { ...settings, residenceByYear: {} });
    if (none.status !== 'ok') throw new Error('expected ok');
    expect(describeSurtaxPlan(none.surtaxes, 2026)).toBeNull();
  });
});

describe('K12 (U4): the settings are ONE draft and ONE update with the fields that changed', () => {
  const draft = () => ({ employers: settings.employers.map((e) => ({ ...e })), codeMappings: JSON.parse(JSON.stringify(settings.codeMappings)), expectedLines: JSON.parse(JSON.stringify(settings.expectedLines)) });
  it('an untouched draft writes nothing; the default of 13 payments is not a change', () => {
    expect(settingsPatch(settings, draft())).toEqual({});
    const d = draft();
    d.employers[0].monthlyPayments = 13;
    expect(settingsPatch(settings, d)).toEqual({});
  });
  it('14 payments change only the employers', () => {
    const d = draft();
    d.employers[0].monthlyPayments = 14;
    expect(Object.keys(settingsPatch(settings, d))).toEqual(['employers']);
  });
  it('payments, a category and an expected line together are three fields in one patch', () => {
    const d = draft();
    d.employers[0].monthlyPayments = 14;
    d.codeMappings.e['0A1B'] = { category: 'fringeBenefit' as never };
    d.expectedLines.e.push({ description: 'festività' });
    expect(Object.keys(settingsPatch(settings, d)).sort()).toEqual(['codeMappings', 'employers', 'expectedLines']);
  });
});

describe('K11 (U4): the residence form keeps its rules', () => {
  it('Regione X 1,5% on everything, municipal 0,8% with an exemption threshold of 10.000 → what the engine reads', () => {
    const { value } = residenceFromDraft({ region: 'Regione X', municipality: 'Comune Y', regionalBrackets: [{ upTo: fig(''), rate: fig('1,5') }], municipalRate: fig('0,8'), threshold: fig('10000') });
    expect(value).toEqual({ region: 'Regione X', municipality: 'Comune Y', regionalBrackets: [{ upTo: null, rate: 1.5 }], municipalRate: 0.8, municipalExemptionThreshold: 10000 });
  });
  it('without a region the form refuses, in words', () => {
    expect(residenceFromDraft({ region: '', municipality: 'Comune Y', regionalBrackets: [{ upTo: fig(''), rate: fig('1,5') }], municipalRate: fig('0,8'), threshold: fig('') }).error).toMatch(/regione e il comune/);
  });
});
