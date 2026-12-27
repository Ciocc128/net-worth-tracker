import { describe, it, expect, vi } from 'vitest';

// `chartService` top-level-imports the Firebase client for its other exports; the formatter
// under test is pure, so the chain is mocked away (the rule every `*Narrative.test.ts` follows).
vi.mock('@/lib/firebase/config', () => ({ db: {}, auth: {} }));

import {
  ANNO_FISCALE_FOOTER,
  buildFondoOggiChips,
  buildPensionVerdict,
  describeAnnoFiscale,
  describeAnnoFiscaleAside,
  describeFondoOggi,
  describeFondoOggiAside,
  describeFondoOggiFooter,
  describePensionClosedAnswers,
  describeRendimento,
  describeRendimentoAside,
  describeVersamenti,
  describeVersamentiAside,
  describeVersamentiNote,
  describeFondoOggiNoChart,
  describeLedgerMonth,
  describeShowAllMonths,
  describeNatureShare,
  formatMonthKey,
  PENSION_CLOSED_ASIDES,
} from '@/lib/utils/pensionNarrative';
import { PENSION_SECTION_IDS } from '@/lib/utils/pensionSummary';
import { narrativeToText, type Narrative } from '@/lib/utils/narrative';
import type {
  FundTodaySummary,
  LedgerRow,
  LedgerSummary,
  PensionMemberBlock,
  PensionMemberTax,
  VersatoSummary,
} from '@/lib/utils/pensionSummary';
import type { PensionReturnResult } from '@/lib/utils/pensionReturn';

/** Flattens the no-break space `Intl` puts before € so expectations read like the screen. */
const plain = (narrative: Narrative | string) =>
  (typeof narrative === 'string' ? narrative : narrativeToText(narrative)).replace(/ /g, ' ');

const RETURN: PensionReturnResult = {
  windowStart: '2025-11',
  windowEnd: '2026-08',
  monthsCovered: 9,
  startValue: 27_900,
  endValue: 31_450,
  valueGrowth: 3_550,
  contributions: { tfr: 534.88, voluntary: 652.02, employer: 134.11, total: 1_321.01 },
  marketGain: 2_228.99,
  twr: 7.96,
  annualizedTwr: 10.75,
  personalReturn: 8.12,
  isCoverageSuspicious: false,
  isCoverageContradictory: false,
  hasNoMovement: false,
};

const TAX: PensionMemberTax = {
  taxYear: 2026,
  ral: 38_000,
  voluntary: 652.02,
  employer: 134.11,
  tfr: 534.88,
  deductible: 786.13,
  deducted: 786.13,
  ordinaryCeiling: 5_300,
  extraAvailable: 2_650,
  effectiveCeiling: 7_950,
  remaining: 7_163.87,
  taxSaving: 275.15,
  employerInYear: 134.11,
  showPlafond: true,
  plafondCreatedThisYear: 0,
  plafondResidual: 25_822.85,
  isAccrualYear: false,
  isUsageYear: true,
};

const MARIO: PensionMemberBlock = {
  key: 'm1',
  kind: 'member',
  name: 'Mario',
  fundIds: ['fund-1'],
  fundNames: ['Fondo Cometa'],
  value: 31_450,
  return: RETURN,
  returnState: 'measured',
  windowStart: '2025-11',
  hasConfiguredStart: false,
  tax: TAX,
  registered: { voluntary: 652.02, employer: 134.11, tfr: 534.88 },
};

const TODAY: FundTodaySummary = {
  value: 31_450,
  fundCount: 1,
  fundNames: ['Fondo Cometa'],
  contributionsAllTime: 2_321.01,
  firstContributionMonth: '2025-11',
  monthEffect: 300,
  monthEffectPct: 0.9788,
  monthPaidIn: 500,
  series: [
    { year: 2025, month: 11, value: 27_900 },
    { year: 2026, month: 8, value: 31_450 },
  ],
  lastUpdated: new Date(2026, 7, 12),
  valueIsStale: false,
};

describe('formatMonthKey', () => {
  it('spells a month key in Italian, long and short', () => {
    expect(formatMonthKey('2025-11')).toBe('novembre 2025');
    expect(formatMonthKey('2026-08', 'short')).toBe('ago 2026');
  });
});

describe('buildPensionVerdict', () => {
  it('answers «il fondo sta lavorando?» with the three causes as three numbers', () => {
    const verdict = buildPensionVerdict({ blocks: [MARIO], taxYear: 2026, currentYear: 2026 });

    expect(verdict.headline).toBe('Il fondo sta lavorando.');
    expect(verdict.tone).toBe('positive');
    expect(plain(verdict.sentence)).toBe(
      'Il fondo di Mario vale 31.450 €: da novembre 2025 il mercato ha reso +7,96% (TWR), nel 2026 il datore ha aggiunto 134 € e il fisco restituisce circa 275 €.'
    );
    // The TWR is the only signed figure; the euro figures carry no sign colour.
    const twr = verdict.sentence.find((s) => s.text === '+7,96%');
    expect(twr?.sign).toBe('positive');
    expect(verdict.sentence.filter((s) => s.sign).length).toBe(1);
  });

  it('says a past year in the past tense', () => {
    const verdict = buildPensionVerdict({ blocks: [{ ...MARIO, tax: { ...TAX, taxYear: 2025, employerInYear: 0, taxSaving: 230 } }], taxYear: 2025, currentYear: 2026 });
    expect(plain(verdict.sentence)).toBe(
      'Il fondo di Mario vale 31.450 €: da novembre 2025 il mercato ha reso +7,96% (TWR) e nel 2025 il fisco ha restituito circa 230 €.'
    );
  });

  it('drops the employer clause when nothing was paid by the employer, and the tax clause without a RAL', () => {
    const verdict = buildPensionVerdict({
      blocks: [{ ...MARIO, tax: { ...TAX, employerInYear: 0, ral: null, taxSaving: null } }],
      taxYear: 2026,
      currentYear: 2026,
    });
    expect(plain(verdict.sentence)).toBe('Il fondo di Mario vale 31.450 €: da novembre 2025 il mercato ha reso +7,96% (TWR).');
  });

  it('blames the market when the return is negative', () => {
    const verdict = buildPensionVerdict({
      blocks: [{ ...MARIO, return: { ...RETURN, twr: -2.4, marketGain: -700 } }],
      taxYear: 2026,
      currentYear: 2026,
    });
    expect(verdict.headline).toBe('Il fondo ha perso terreno.');
    expect(verdict.tone).toBe('negative');
    expect(plain(verdict.sentence)).toContain('il mercato ha reso −2,40% (TWR)');
    expect(verdict.sentence.find((s) => s.text === '−2,40%')?.sign).toBe('negative');
  });

  it('says the return is not measurable instead of a number, per state', () => {
    const suspicious = buildPensionVerdict({
      blocks: [{ ...MARIO, returnState: 'suspicious', return: { ...RETURN, isCoverageSuspicious: true, annualizedTwr: 60 } }],
      taxYear: 2026,
      currentYear: 2026,
    });
    expect(suspicious.headline).toBe('Il rendimento del fondo non è misurabile.');
    expect(suspicious.tone).toBe('neutral');
    expect(plain(suspicious.sentence)).toBe(
      'Il fondo di Mario vale 31.450 €: il rendimento non è misurabile perché mancano versamenti registrati, nel 2026 il datore ha aggiunto 134 € e il fisco restituisce circa 275 €.'
    );

    const contradictory = buildPensionVerdict({
      blocks: [{ ...MARIO, returnState: 'contradictory', return: { ...RETURN, isCoverageContradictory: true, twr: -97.33 } }],
      taxYear: 2026,
      currentYear: 2026,
    });
    expect(contradictory.headline).toBe('Il rendimento del fondo non è misurabile.');
    expect(contradictory.tone).toBe('neutral');
    expect(plain(contradictory.sentence)).toContain('il rendimento non è misurabile perché risultano più versamenti della crescita');
    expect(plain(contradictory.sentence)).not.toContain('−97');

    const idle = buildPensionVerdict({ blocks: [{ ...MARIO, returnState: 'idle', return: { ...RETURN, hasNoMovement: true, twr: 0 } }], taxYear: 2026, currentYear: 2026 });
    expect(plain(idle.sentence)).toContain('da novembre 2025 il valore non si è ancora mosso');

    const fresh = buildPensionVerdict({ blocks: [{ ...MARIO, returnState: 'no-contributions', return: null, windowStart: null }], taxYear: 2026, currentYear: 2026 });
    expect(plain(fresh.sentence)).toContain('il rendimento non è ancora misurabile: registra il primo versamento');

    const onePoint = buildPensionVerdict({ blocks: [{ ...MARIO, returnState: 'one-point', return: null, windowStart: '2026-08' }], taxYear: 2026, currentYear: 2026 });
    expect(plain(onePoint.sentence)).toContain('il rendimento non è ancora misurabile: serve un secondo mese di valori dopo agosto 2026');
  });

  it('gives every member a sentence and judges across them', () => {
    const anna: PensionMemberBlock = {
      ...MARIO,
      key: 'm2',
      name: 'Anna',
      fundIds: ['fund-2', 'fund-3'],
      fundNames: ['PIP Vita', 'Fondo Espero'],
      value: 12_000,
      return: { ...RETURN, twr: -1.2, marketGain: -150 },
      tax: { ...TAX, employerInYear: 0, taxSaving: 120 },
    };
    const verdict = buildPensionVerdict({ blocks: [MARIO, anna], taxYear: 2026, currentYear: 2026 });

    expect(verdict.headline).toBe('Un fondo su due ha perso terreno.');
    expect(verdict.tone).toBe('warning');
    expect(plain(verdict.sentence)).toBe(
      'Il fondo di Mario vale 31.450 €: da novembre 2025 il mercato ha reso +7,96% (TWR), nel 2026 il datore ha aggiunto 134 € e il fisco restituisce circa 275 €. ' +
        'I fondi di Anna valgono 12.000 €: da novembre 2025 il mercato ha reso −1,20% (TWR) e nel 2026 il fisco restituisce circa 120 €.'
    );

    const bothDown = buildPensionVerdict({ blocks: [{ ...MARIO, return: { ...RETURN, twr: -0.5 } }, anna], taxYear: 2026, currentYear: 2026 });
    expect(bothDown.headline).toBe('I fondi hanno perso terreno.');
    const bothUp = buildPensionVerdict({ blocks: [MARIO, { ...anna, return: RETURN }], taxYear: 2026, currentYear: 2026 });
    expect(bothUp.headline).toBe('I fondi stanno lavorando.');
  });

  it('names an unassigned fund by its own name and gives it no tax clause', () => {
    const orphan: PensionMemberBlock = { ...MARIO, key: 'unassigned:fund-2', kind: 'unassigned', name: null, fundIds: ['fund-2'], fundNames: ['PIP Vita'], value: 5_000, tax: null };
    const verdict = buildPensionVerdict({ blocks: [orphan], taxYear: 2026, currentYear: 2026 });
    expect(plain(verdict.sentence)).toBe('Il fondo PIP Vita vale 5.000 €: da novembre 2025 il mercato ha reso +7,96% (TWR).');
  });

  it('has an empty state', () => {
    const verdict = buildPensionVerdict({ blocks: [], taxYear: 2026, currentYear: 2026 });
    expect(verdict.headline).toBe('Nessun fondo pensione ancora tracciato.');
    expect(verdict.tone).toBe('neutral');
    expect(plain(verdict.sentence)).toContain('Crea un asset di tipo «Fondo Pensione» da Patrimonio');
  });
});

describe('Il fondo oggi', () => {
  it('reads what has been paid in, never the value the hero prints (D-PD3)', () => {
    expect(plain(describeFondoOggi(TODAY))).toBe('Da novembre 2025 sono entrati 2.321 € di versamenti.');
    expect(describeFondoOggiAside(TODAY)).toBe('Fondo Cometa · oggi');
    expect(plain(describeFondoOggiFooter(TODAY))).toBe('1 fondo · valore aggiornato a mano dall’estratto conto · ultimo aggiornamento 12 ago 2026');
  });

  it('judges a value left in a closed month instead of printing its date as a fact', () => {
    expect(plain(describeFondoOggiFooter({ ...TODAY, valueIsStale: true }))).toBe('1 fondo · valore aggiornato a mano dall’estratto conto · valore fermo dal 12 ago 2026');
    expect(plain(describeFondoOggiFooter({ ...TODAY, lastUpdated: null, valueIsStale: false }))).toBe('1 fondo · valore aggiornato a mano dall’estratto conto');
  });

  it('says there is nothing paid in, and what stands where the curve would be', () => {
    expect(plain(describeFondoOggi({ ...TODAY, contributionsAllTime: 0, firstContributionMonth: null }))).toBe('Nessun versamento registrato.');
    expect(describeFondoOggiNoChart(false)).toBe('Il grafico parte dal secondo mese: a fine mese l’app salva il valore del fondo.');
    expect(describeFondoOggiNoChart(true)).toBe('Lo storico mensile non si è caricato: il grafico torna quando ricarichi la pagina.');
  });

  it('agrees in number with two funds', () => {
    const two = { ...TODAY, fundCount: 2, fundNames: ['Fondo Cometa', 'PIP Vita'] };
    expect(describeFondoOggiAside(two)).toBe('2 fondi · oggi');
    expect(plain(describeFondoOggiFooter(two))).toMatch(/^2 fondi · /);
  });

  it('keeps one chip, the month effect (signed, with its share): what was paid in is the reading’s', () => {
    const chips = buildFondoOggiChips(TODAY);
    expect(chips).toHaveLength(1);
    expect(plain(chips[0].value)).toBe('+300 € (+0,98%)');
    expect(chips[0].sign).toBe('positive');
    expect(chips[0].caption).toBe('questo mese, effetto mercato');
    expect(buildFondoOggiChips({ ...TODAY, monthEffect: null, monthEffectPct: null })).toHaveLength(0);
  });

  it('signs the month effect on the printed euro: «0 €» wears no sign and no colour', () => {
    const [flat] = buildFondoOggiChips({ ...TODAY, monthEffect: 0, monthEffectPct: 0 });
    expect(plain(flat.value)).toBe('0 € (0,00%)');
    expect(flat.sign).toBeUndefined();
    const [cents] = buildFondoOggiChips({ ...TODAY, monthEffect: -0.3, monthEffectPct: -0.01 });
    expect(plain(cents.value)).toBe('0 € (−0,01%)');
    expect(cents.sign).toBeUndefined();
    expect(buildFondoOggiChips({ ...TODAY, monthEffect: -40, monthEffectPct: -0.1 })[0].sign).toBe('negative');
  });
});

describe('Rendimento', () => {
  it('answers in words which side the market is on, without the tile’s figures', () => {
    expect(plain(describeRendimento([MARIO]))).toBe('Mercato in guadagno da novembre 2025.');
    expect(plain(describeRendimento([{ ...MARIO, return: { ...RETURN, twr: -2.4 } }]))).toBe('Mercato in perdita da novembre 2025.');
    // Decided on the printed figure, as the colour of the TWR is.
    expect(plain(describeRendimento([{ ...MARIO, return: { ...RETURN, twr: -0.004 } }]))).toBe('Mercato fermo da novembre 2025.');
    expect(describeRendimentoAside([MARIO])).toBe('nov 2025 → ago 2026');
  });

  it('explains instead of printing a number in the degraded states', () => {
    const suspicious = { ...MARIO, returnState: 'suspicious' as const, return: { ...RETURN, isCoverageSuspicious: true, valueGrowth: 3_000, contributions: { ...RETURN.contributions, total: 100 } } };
    expect(plain(describeRendimento([suspicious]))).toBe(
      'Il fondo è cresciuto di 3.000 € ma risultano registrati solo 100 € di versamenti: la differenza verrebbe letta come rendimento di mercato, e non lo è. Registra i versamenti mancanti, oppure indica da quale mese il calcolo è affidabile nelle Impostazioni.'
    );
    expect(plain(describeRendimento([{ ...suspicious, hasConfiguredStart: true }]))).toMatch(/Registra i versamenti mancanti\.$/);

    // The mirror image: the advice is NOT «registra i versamenti mancanti».
    const contradictory = { ...MARIO, returnState: 'contradictory' as const, return: { ...RETURN, isCoverageContradictory: true, valueGrowth: 1_520, contributions: { ...RETURN.contributions, total: 2_250 } } };
    expect(plain(describeRendimento([contradictory]))).toBe(
      'Il fondo è cresciuto di 1.520 € ma risultano registrati 2.250 € di versamenti, più della crescita stessa: o alcuni erano già inclusi nel valore che hai inserito a mano, o sono stati contati due volte. Non è un rendimento negativo, è un dato da sistemare: indica da quale mese il calcolo è affidabile nelle Impostazioni.'
    );
    expect(plain(describeRendimento([{ ...contradictory, hasConfiguredStart: true }]))).toMatch(/è un dato da sistemare\.$/);
    expect(plain(describeRendimento([contradictory]))).not.toContain('Registra i versamenti mancanti');

    const idle = { ...MARIO, returnState: 'idle' as const, return: { ...RETURN, hasNoMovement: true } };
    expect(plain(describeRendimento([idle]))).toBe(
      'Da novembre 2025 il valore del fondo non si è ancora mosso e non risultano versamenti registrati dopo quel mese: non c’è ancora niente da misurare. La prima misura arriva quando aggiorni il valore col prossimo estratto conto («Aggiorna valore», in alto).'
    );

    const fresh = { ...MARIO, returnState: 'no-contributions' as const, return: null, windowStart: null };
    expect(plain(describeRendimento([fresh]))).toBe(
      'Registra il primo versamento per iniziare a misurare il rendimento: prima di quello la crescita del fondo e i versamenti sono indistinguibili.'
    );
    expect(describeRendimentoAside([fresh])).toBe('non ancora misurabile');

    const onePoint = { ...MARIO, returnState: 'one-point' as const, return: null, windowStart: '2026-08' };
    expect(plain(describeRendimento([onePoint]))).toBe(
      'Serve un secondo mese dopo agosto 2026 per calcolare un rendimento: con un solo valore non c’è nulla da confrontare.'
    );
  });

  it('answers once for two measured contributors, and names them when they differ', () => {
    const anna = { ...MARIO, key: 'm2', name: 'Anna', return: { ...RETURN, twr: -1.2 } };
    expect(plain(describeRendimento([MARIO, { ...anna, return: RETURN }]))).toBe('Mercato in guadagno per entrambi.');
    expect(plain(describeRendimento([anna, { ...MARIO, return: { ...RETURN, twr: -3 } }]))).toBe('Mercato in perdita per entrambi.');
    expect(plain(describeRendimento([MARIO, anna]))).toBe('Mario in guadagno, Anna in perdita.');
    expect(describeRendimentoAside([MARIO, anna])).toBe('una finestra per contribuente');
  });

  it('keeps the whole explanation, behind the name, when one of two is not measured', () => {
    const anna = { ...MARIO, key: 'm2', name: 'Anna', returnState: 'no-contributions' as const, return: null, windowStart: null };
    expect(plain(describeRendimento([MARIO, anna]))).toBe(
      'Mario: mercato in guadagno da novembre 2025. Anna: registra il primo versamento per iniziare a misurare il rendimento: prima di quello la crescita del fondo e i versamenti sono indistinguibili.'
    );
  });
});

describe('Anno fiscale', () => {
  const read = (blocks: PensionMemberBlock[], year = 2026) => plain(describeAnnoFiscale(blocks, year, 2026));
  const withTax = (over: Partial<PensionMemberTax>, name = 'Mario'): PensionMemberBlock => ({ ...MARIO, key: name, name, tax: { ...TAX, ...over } });
  // 7950 − 786.13 = 7163.87 left; a ceiling of 5300 with 6500 deductible is 1200 over.
  const OVER = { deductible: 6_500, deducted: 5_300, effectiveCeiling: 5_300, remaining: 0 };
  const FULL = { deductible: 5_300, deducted: 5_300, effectiveCeiling: 5_300, remaining: 0 };
  const NOTHING = { deductible: 0, deducted: 0, effectiveCeiling: 5_300, remaining: 5_300, taxSaving: 0 };

  it('answers one taxpayer without the figures of the tile', () => {
    expect(read([MARIO])).toBe('Puoi ancora dedurre 7.164 €; il TFR non conta.');
    expect(read([withTax({ tfr: 0 })])).toBe('Puoi ancora dedurre 7.164 €.');
    expect(read([withTax(FULL)])).toBe('Hai raggiunto il tetto deducibile.');
    expect(read([withTax(OVER)])).toBe('1.200 € oltre il tetto non si deducono.');
    expect(read([withTax(NOTHING)])).toBe('Il tetto di 5.300 € è tutto disponibile.');
    expect(plain(describeAnnoFiscaleAside([MARIO]))).toBe('Mario · RAL 38.000 €');
    expect(plain(ANNO_FISCALE_FOOTER)).toMatch(/^Stima informativa, non consulenza fiscale/);
  });

  it('says a closed year in the past', () => {
    expect(read([MARIO], 2025)).toBe('Nel 2025 restavano 7.164 € deducibili.');
    expect(read([withTax(FULL)], 2025)).toBe('Nel 2025 hai raggiunto il tetto deducibile.');
  });

  it('never sums the headroom of two taxpayers', () => {
    const anna = withTax({}, 'Anna');
    expect(read([MARIO, anna])).toBe('Potete ancora dedurre entrambi.');
    expect(read([MARIO, withTax(FULL, 'Anna')])).toBe('Mario può ancora dedurre, Anna ha raggiunto il tetto.');
    expect(read([withTax(FULL), withTax(OVER, 'Anna')])).toBe('Avete raggiunto entrambi il tetto.');
    expect(read([MARIO, anna], 2025)).toBe('Nel 2025 restavano deducibili per entrambi.');
  });

  it('keeps the sentence of before for a taxpayer without a RAL', () => {
    const noRal = withTax({ ral: null, taxSaving: null, tfr: 0 });
    expect(read([noRal])).toBe('Nel 2026 Mario ha dedotto 786 € su un tetto di 7.950 €; senza la RAL il risparmio IRPEF non si stima. Restano 7.164 € deducibili.');
    expect(describeAnnoFiscaleAside([noRal])).toBe('Mario · senza RAL');
  });

  it('prompts to link an unassigned fund instead of computing on someone else’s RAL', () => {
    const orphan: PensionMemberBlock = { ...MARIO, key: 'u', kind: 'unassigned', name: null, fundNames: ['PIP Vita'], tax: null };
    expect(read([orphan])).toBe('PIP Vita non è collegato a nessun contribuente: collega il fondo a un membro della famiglia dalla sua scheda in Patrimonio per stimare il beneficio fiscale.');
    expect(describeAnnoFiscaleAside([orphan])).toBe('fondo non assegnato');
    expect(read([MARIO, orphan])).toMatch(/^Mario può ancora dedurre\. PIP Vita non è collegato/);
  });
});

describe('Versamenti', () => {
  const row = (month: number, over: Partial<LedgerRow> = {}): LedgerRow => ({
    id: `c${month}-${over.nature ?? 'voluntary'}-${over.date?.getFullYear() ?? 2026}`,
    date: new Date(2026, month - 1, 10, 12),
    taxYear: 2026,
    nature: 'voluntary',
    amount: 500,
    fundId: 'fund-1',
    fundName: 'Fondo Cometa',
    sourceAccountName: null,
    recordedOn: new Date(2026, month - 1, 10, 12),
    recordedInLaterMonth: false,
    isStraddling: false,
    notes: undefined,
    ...over,
  });
  const ledger = (rows: LedgerRow[]): LedgerSummary => ({ year: 2026, count: rows.length, rows, latest: rows[0] ?? null });
  const months = (n: number) => ledger(Array.from({ length: n }, (_, i) => row(n - i)));

  it('counts the months, in words below ten, and names the latest', () => {
    expect(plain(describeVersamenti(months(7)))).toBe('Sette mesi versati, l’ultimo a luglio.');
    expect(plain(describeVersamenti(months(11)))).toBe('11 mesi versati, l’ultimo a novembre.');
    expect(plain(describeVersamenti(months(8)))).toBe('Otto mesi versati, l’ultimo ad agosto.');
    expect(plain(describeVersamenti(months(1)))).toBe('Un mese versato: gennaio.');
    expect(plain(describeVersamenti({ year: 2024, count: 0, rows: [], latest: null }))).toBe('Nessun versamento registrato con competenza 2024.');
  });

  it('puts the months and the contributions beside the eyebrow', () => {
    expect(describeVersamentiAside(ledger([row(7), row(7, { nature: 'tfr' }), row(6)]))).toBe('2 mesi · 3 versamenti');
    expect(describeVersamentiAside(ledger([row(7)]))).toBe('1 mese · 1 versamento');
  });

  it('adds the year to a month outside the tax year', () => {
    expect(describeLedgerMonth('2026-11', 2026)).toBe('novembre');
    expect(describeLedgerMonth('2027-01', 2026)).toBe('gennaio 2027');
  });

  it('says «gli» before eight and eleven', () => {
    expect(describeShowAllMonths(11)).toBe('Mostra tutti gli 11 mesi');
    expect(describeShowAllMonths(8)).toBe('Mostra tutti gli 8 mesi');
    expect(describeShowAllMonths(9)).toBe('Mostra tutti i 9 mesi');
  });

  it('keeps the previous year and the competence rule on the footer’s one line', () => {
    const versato: VersatoSummary = { year: 2026, total: 0, rows: [], previousYear: 2025, previousYearTotal: 1_000, previousYearSingleNature: 'voluntary' };
    expect(plain(describeVersamentiNote(versato))).toBe('Nel 2025: 1.000 €. Per anno d’imposta, non per data.');
    expect(plain(describeVersamentiNote({ ...versato, previousYear: null, previousYearTotal: null }))).toBe('Per anno d’imposta, non per data.');
    expect(describeNatureShare({ nature: 'tfr', label: 'TFR', amount: 1, percentage: 50.6, deductible: false })).toBe('51% · non deducibile');
  });
});

describe('load errors and the series aside', () => {
  it('names what did not load instead of computing on an empty set', async () => {
    const { buildPensionLoadErrorVerdict, describeFondoOggiSeriesAside } = await import('@/lib/utils/pensionNarrative');
    expect(buildPensionLoadErrorVerdict(['contributions']).headline).toBe('I dati della Previdenza non si sono caricati.');
    expect(plain(buildPensionLoadErrorVerdict(['contributions']).sentence)).toMatch(/^Non è stato possibile caricare i versamenti: /);
    expect(plain(buildPensionLoadErrorVerdict(['snapshots']).sentence)).toMatch(/caricare lo storico mensile da cui si calcola il rendimento:/);
    expect(plain(buildPensionLoadErrorVerdict(['contributions', 'snapshots']).sentence)).toMatch(/caricare i versamenti e lo storico mensile:/);
    expect(describeFondoOggiSeriesAside(TODAY)).toBe('nov 2025 → oggi · valore vivo');
    expect(describeFondoOggiSeriesAside({ ...TODAY, series: [] })).toBe('valore vivo');
  });
});

// ─── The phone's cut (2026-10-15, the composition of the page) ────────────────
// Seen red with `leadLength` left `undefined` on one measured block (title only never happened).

describe('buildPensionVerdict — title only with one measured contributor (the headline-only cut, 2026-10-15)', () => {
  it('cuts to the title with ONE measured block: the strip says the three causes', () => {
    const verdict = buildPensionVerdict({ blocks: [MARIO], taxYear: 2026, currentYear: 2026 });
    expect(verdict.leadLength).toBe(0);
    expect(verdict.restLabel).toBe('le tre cause');
  });

  it('keeps the whole sentence with two contributors or a return that is not a measure', () => {
    const two = buildPensionVerdict({ blocks: [MARIO, { ...MARIO, key: 'm2', name: 'Anna' }], taxYear: 2026, currentYear: 2026 });
    expect(two.leadLength).toBeUndefined();
    expect(two.restLabel).toBeUndefined();
    const suspicious = buildPensionVerdict({ blocks: [{ ...MARIO, returnState: 'suspicious' }], taxYear: 2026, currentYear: 2026 });
    expect(suspicious.leadLength).toBeUndefined();
  });
});

// ─── A printed zero, and the closed rows' words (2026-10-16, in the retirement of the composition) ──
// Seen red: `signedPct` deciding the sign on the VALUE («+0,00%» green beside a strip cell that
// prints «0,00%» unsigned — the printed-zero rule of doc/guide/convenzioni.md § Layout and Color Tokens, the class
// fixed across pages on 2026-10-11, 10-12 and 10-14).

describe('buildPensionVerdict — a market return that rounds to zero', () => {
  it('prints it unsigned and uncoloured, as the strip cell does', () => {
    const verdict = buildPensionVerdict({ blocks: [{ ...MARIO, return: { ...RETURN, twr: 0.004 } }], taxYear: 2026, currentYear: 2026 });
    const text = narrativeToText(verdict.sentence).replace(/[  ]/g, ' ');
    expect(text).toContain('il mercato ha reso 0,00% (TWR)');
    expect(text).not.toContain('+0,00%');
    expect(verdict.sentence.find((segment) => segment.text.includes('0,00%'))?.sign).toBeUndefined();
    const noise = buildPensionVerdict({ blocks: [{ ...MARIO, return: { ...RETURN, twr: -0.004 } }], taxYear: 2026, currentYear: 2026 });
    expect(narrativeToText(noise.sentence)).not.toContain('−0,00%');
  });
});

describe('the closed rows\' asides — words, never a figure', () => {
  it('names Anno fiscale without a digit; Rendimento and Versamenti have their own', () => {
    expect(PENSION_CLOSED_ASIDES).toEqual({ [PENSION_SECTION_IDS.annoFiscale]: 'beneficio e plafond' });
    for (const aside of Object.values(PENSION_CLOSED_ASIDES)) expect(aside).not.toMatch(/\d/);
  });
});

// ─── The closed rows' answers in the landscape index (2026-10-16) ─────────────
// Falsified on 2026-10-16, each in its own test: «null with two contributors» went red with the
// `blocks.length !== 1` guard of Rendimento dropped (Mario's gain answered for both); «over the
// ceiling» went red with the `deductible > effectiveCeiling` branch removed («restano 0 €»); «a
// failed read» went red with the snapshots flag left out of Rendimento's guard.

describe('describePensionClosedAnswers', () => {
  /** What the index shows: each segment trimmed, joined by the gap the row draws between them. */
  const visible = (answer: Narrative | null | undefined) =>
    answer ? answer.map((segment) => segment.text.trim()).join(' ').replace(/[  ]/g, ' ') : answer;

  const LEDGER_ROW: LedgerRow = {
    id: 'c1',
    date: new Date(2026, 8, 20, 12),
    taxYear: 2026,
    nature: 'voluntary',
    amount: 500,
    fundId: 'fund-1',
    fundName: 'Fondo Cometa',
    sourceAccountName: null,
    recordedOn: new Date(2026, 8, 20, 12),
    recordedInLaterMonth: false,
    isStraddling: false,
    notes: undefined,
  };
  const LEDGER: LedgerSummary = { year: 2026, count: 3, rows: [LEDGER_ROW], latest: LEDGER_ROW };
  const LOSS: PensionMemberBlock = { ...MARIO, return: { ...RETURN, marketGain: -1_500, twr: -10 } };
  const TAX_7000: PensionMemberTax = { ...TAX, deductible: 950, deducted: 950, effectiveCeiling: 7_950, remaining: 7_000 };
  const input = (over: Partial<Parameters<typeof describePensionClosedAnswers>[0]> = {}) =>
    describePensionClosedAnswers({ blocks: [{ ...LOSS, tax: TAX_7000 }], ledger: LEDGER, contributionsError: false, snapshotsError: false, ...over });

  it('answers each row with a figure the strip and THE tile do not print, in at most 22 characters', () => {
    const answers = input();
    expect(visible(answers[PENSION_SECTION_IDS.rendimento])).toBe('perdita −1.500 €');
    expect(visible(answers[PENSION_SECTION_IDS.annoFiscale])).toBe('restano 7.000 €');
    expect(visible(answers[PENSION_SECTION_IDS.versamenti])).toBe('ultimo il 20 settembre');
    for (const answer of Object.values(answers)) expect([...(visible(answer) ?? '')].length).toBeLessThanOrEqual(22);
  });

  it('signs and colours the market gain on the printed value, a zero unsigned', () => {
    const loss = input()[PENSION_SECTION_IDS.rendimento];
    expect(loss?.find((segment) => segment.mono)?.sign).toBe('negative');
    const gain = input({ blocks: [{ ...MARIO, return: { ...RETURN, marketGain: 2_000 } }] })[PENSION_SECTION_IDS.rendimento];
    expect(visible(gain)).toBe('guadagno +2.000 €');
    expect(gain?.find((segment) => segment.mono)?.sign).toBe('positive');
    const noise = input({ blocks: [{ ...MARIO, return: { ...RETURN, marketGain: -0.4 } }] })[PENSION_SECTION_IDS.rendimento];
    expect(visible(noise)).toBe('guadagno 0 €');
    expect(noise?.find((segment) => segment.mono)?.sign).toBeUndefined();
  });

  it('says the part over the ceiling instead of the headroom', () => {
    const over = input({ blocks: [{ ...MARIO, tax: { ...TAX, deductible: 9_000, deducted: 7_950, effectiveCeiling: 7_950, remaining: 0 } }] });
    expect(visible(over[PENSION_SECTION_IDS.annoFiscale])).toBe('oltre il tetto 1.050 €');
  });

  it('keeps the scope with two contributors, a return that is not a measure, an unassigned fund', () => {
    const two = input({ blocks: [MARIO, { ...MARIO, key: 'm2', name: 'Anna' }] });
    expect(two[PENSION_SECTION_IDS.rendimento]).toBeNull();
    expect(two[PENSION_SECTION_IDS.annoFiscale]).toBeNull();
    expect(input({ blocks: [{ ...MARIO, returnState: 'one-point', return: null }] })[PENSION_SECTION_IDS.rendimento]).toBeNull();
    expect(input({ blocks: [{ ...MARIO, returnState: 'suspicious' }] })[PENSION_SECTION_IDS.rendimento]).toBeNull();
    expect(input({ blocks: [{ ...MARIO, kind: 'unassigned', name: null, tax: null }] })[PENSION_SECTION_IDS.annoFiscale]).toBeNull();
  });

  it('keeps the scope on an empty year, and names the one contribution without «ultimo»', () => {
    const empty = input({ ledger: { year: 2026, count: 0, rows: [], latest: null } });
    expect(empty[PENSION_SECTION_IDS.versamenti]).toBeNull();
    expect(visible(input({ ledger: { ...LEDGER, count: 1 } })[PENSION_SECTION_IDS.versamenti])).toBe('il 20 settembre');
  });

  it('answers nothing on a failed read: Rendimento on either read, the other two on the contributions', () => {
    const snapshots = input({ snapshotsError: true });
    expect(snapshots[PENSION_SECTION_IDS.rendimento]).toBeNull();
    expect(snapshots[PENSION_SECTION_IDS.annoFiscale]).not.toBeNull();
    const contributions = input({ contributionsError: true });
    expect(Object.values(contributions).every((answer) => answer === null)).toBe(true);
  });
});
