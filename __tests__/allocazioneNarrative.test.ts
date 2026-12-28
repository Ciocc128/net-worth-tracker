/**
 * Tests for lib/utils/allocazioneNarrative.ts — the words of Allocazione: the verdict that
 * answers «sono allineato al piano, e cosa faccio con i prossimi soldi?» and the reading line
 * of every tile.
 *
 * Same mocking as the other `*Narrative.test.ts`: chartService's it-IT percentage formatter
 * drags the Firebase chain in, which is mocked away. Every phrasing is pinned here, and a
 * missing input drops its clause instead of printing a placeholder (The Narrative Honesty Rule).
 */

import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/config', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn(),
  getDoc: vi.fn(),
  setDoc: vi.fn(),
  deleteField: vi.fn(),
}));

import {
  buildAllocazioneVerdict,
  describeAllocazioneClosedAnswers,
  describeAllocazioneHeader,
  describeBalance,
  describeBalanceFooter,
  describeBand,
  describeClasses,
  describeExcluded,
  describeExposure,
  describeExposureCoverage,
  describeExposureEmpty,
  describeExposureFooter,
  describePacOverlap,
  describeFrozen,
  describeNegativeClassNote,
  describePension,
  describePensionAside,
  describePlan,
  rebalanceFundedByUntargeted,
  describePlanFooter,
  formatLeverage,
  type AllocazioneVerdictInput,
  ALLOCAZIONE_CLOSED_ASIDES,
} from '@/lib/utils/allocazioneNarrative';
import { ALLOCAZIONE_SECTION_IDS, buildClassBandRows, type ClassGap, type HoldingsGroup, type PlanView } from '@/lib/utils/allocazioneSummary';
import type { RebalanceBand, RebalanceMove, RebalanceRule } from '@/lib/utils/allocationUtils';
import { narrativeToText, splitVerdict, type Narrative } from '@/lib/utils/narrative';

/** The screen prints a no-break space before €; the tests read it as a normal one. */
const flat = (text: string | undefined) => text?.replace(/[  ]/g, ' ');
const plain = (narrative: Narrative | null) => (narrative ? narrativeToText(narrative).replace(/[  ]/g, ' ') : null);

function gap(overrides: Partial<ClassGap> = {}): ClassGap {
  return {
    assetClass: 'equity',
    label: 'Azioni',
    currentPercentage: 58.3,
    targetPercentage: 55,
    differencePp: 3.3,
    differenceValue: 8085,
    currentValue: 142835,
    action: 'VENDI',
    dormant: false,
    ...overrides,
  };
}

const EQUITY_OVER = gap();
const BONDS_UNDER = gap({ assetClass: 'bonds', label: 'Obbligazioni', currentPercentage: 21.7, targetPercentage: 25, differencePp: -3.3, differenceValue: -8085, currentValue: 53165, action: 'COMPRA' });
const CASH_OK = gap({ assetClass: 'cash', label: 'Liquidità', currentPercentage: 9.8, targetPercentage: 10, differencePp: -0.2, differenceValue: -490, currentValue: 24010, action: 'OK' });
const COMMODITY_OK = gap({ assetClass: 'commodity', label: 'Materie Prime', currentPercentage: 5.2, targetPercentage: 5, differencePp: 0.2, differenceValue: 490, currentValue: 12740, action: 'OK' });
const CRYPTO_OK = gap({ assetClass: 'crypto', label: 'Criptovalute', currentPercentage: 5, targetPercentage: 5, differencePp: 0, differenceValue: 0, currentValue: 12250, action: 'OK' });
const ALL_GAPS = [EQUITY_OVER, BONDS_UNDER, CASH_OK, COMMODITY_OK, CRYPTO_OK];

const TRADE_2: RebalanceRule = { band: { type: 'fixed', pp: 2 }, method: 'trade' };

/** The band rows of a set of gaps, on the ±2 band and «Riporta al target» unless said otherwise. */
function rowsOf(gaps: ClassGap[], rule: RebalanceRule = TRADE_2, band: RebalanceBand = rule.band, marketValue = 245000) {
  return buildClassBandRows({ gaps, band, rule, marketValue });
}

function verdictInput(overrides: Partial<AllocazioneVerdictInput> = {}): AllocazioneVerdictInput {
  return {
    hasAssets: true,
    excludedValue: 180000,
    bandRows: rowsOf(ALL_GAPS),
    rule: TRADE_2,
    leverage: null,
    nextMoney: {
      amount: 1000,
      slices: [
        { key: 'bonds', label: 'Obbligazioni', amount: 940, kind: 'class' },
        { key: 'cash', label: 'Liquidità', amount: 60, kind: 'class' },
      ],
    },
    orphans: [],
    ...overrides,
  };
}

/** The two drifts of `ALL_GAPS` under «Riporta al target» on ±2, as the verdict says them. */
const TRADE_LEAD = 'Le azioni pesano 3,3 pp più del target, oltre la banda di 2 pp: si vende fino al target.';
const TRADE_SECOND = ' Le obbligazioni pesano 3,3 pp meno del target, oltre la banda di 2 pp: si compra fino al target.';
const ALL_IN = [gap({ differencePp: 1.2, differenceValue: 2900, action: 'OK' }), CASH_OK, COMMODITY_OK, CRYPTO_OK, gap({ assetClass: 'bonds', label: 'Obbligazioni', differencePp: -1.4, differenceValue: -3400, action: 'OK' })];

const holdings = (n: number, total: number): HoldingsGroup => ({
  count: n,
  total,
  holdings: [],
  rows: [],
});

describe('formatLeverage / describeBand', () => {
  it('prints leverage the Italian way with the times sign', () => {
    expect(formatLeverage(1.3)).toBe('1,30×');
    expect(formatLeverage(1)).toBe('1,00×');
  });

  it('names the band as the pill shows it', () => {
    expect(describeBand({ type: 'fixed', pp: 2 })).toBe('±2%');
    expect(describeBand({ type: 'fixed', pp: 3.5 })).toBe('±3,5%');
    expect(describeBand({ type: 'rule525' })).toBe('5/25');
  });
});

describe('buildAllocazioneVerdict', () => {
  it('is born from the states, never from a score: the acting class, its cure and where the next money goes (D-RB6)', () => {
    const verdict = buildAllocazioneVerdict(verdictInput());
    // ±2 band: Azioni +3,3 > 2 (above), Obbligazioni −3,3 < −2 (below); both 1,3 pp beyond the edge,
    // so the app-wide class order breaks the tie and Azioni leads.
    expect(verdict.headline).toBe('Azioni sopra la banda: vendi fino al target.');
    expect(verdict.headline).not.toContain('Allineato');
    expect(verdict.tone).toBe('warning');
    expect(plain(verdict.sentence)).toBe(
      `${TRADE_LEAD}${TRADE_SECOND} Con 1.000 € in più compreresti 940 € di obbligazioni e 60 € di liquidità.`,
    );
  });

  it('names the PAC installment in place of Versa when a plan is active (PT2)', () => {
    const verdict = buildAllocazioneVerdict(
      verdictInput({ pac: { monthTotalEur: 3134, instrumentCount: 4, monthLabel: 'ottobre', allClosed: false } }),
    );
    expect(plain(verdict.sentence)).toBe(`${TRADE_LEAD}${TRADE_SECOND} Il piano di accumulo compra questo mese 3.134 € in 4 strumenti.`);
  });

  it('says the installment is closed when every line is (PT3)', () => {
    const verdict = buildAllocazioneVerdict(
      verdictInput({ pac: { monthTotalEur: 3134, instrumentCount: 4, monthLabel: 'ottobre', allClosed: true } }),
    );
    expect(plain(verdict.sentence)).toBe(`${TRADE_LEAD}${TRADE_SECOND} La rata di ottobre del piano di accumulo è chiusa.`);
  });

  it('is positive when every class is within the band, and names the farthest inside it', () => {
    const verdict = buildAllocazioneVerdict(verdictInput({ bandRows: rowsOf(ALL_IN) }));
    expect(verdict.headline).toBe('Tutte le classi sono in banda.');
    expect(verdict.tone).toBe('positive');
    expect(plain(verdict.sentence)).toBe(
      'La più lontana dal target è Obbligazioni, 1,4 pp sotto, dentro la sua banda di 2 pp. Con 1.000 € in più compreresti 940 € di obbligazioni e 60 € di liquidità.',
    );
  });

  it('says the target is met when no class moved at all', () => {
    const verdict = buildAllocazioneVerdict(verdictInput({ bandRows: rowsOf([CRYPTO_OK]), nextMoney: null }));
    expect(plain(verdict.sentence)).toBe('Ogni classe è sul suo target.');
  });

  it('lists three drifts, one sentence each, the farthest beyond its edge first', () => {
    const verdict = buildAllocazioneVerdict(
      verdictInput({
        bandRows: rowsOf([
          gap({ differencePp: 12.4 }),
          gap({ assetClass: 'bonds', label: 'Obbligazioni', differencePp: -9.1, action: 'COMPRA' }),
          gap({ assetClass: 'cash', label: 'Liquidità', differencePp: -3.3, action: 'COMPRA' }),
        ]),
        nextMoney: null,
      }),
    );
    expect(verdict.tone).toBe('warning');
    expect(verdict.headline).toBe('Azioni sopra la banda: vendi fino al target.');
    expect(plain(verdict.sentence)).toBe(
      'Le azioni pesano 12,4 pp più del target, oltre la banda di 2 pp: si vende fino al target. Le obbligazioni pesano 9,1 pp meno del target, oltre la banda di 2 pp: si compra fino al target. La liquidità pesa 3,3 pp meno del target, oltre la banda di 2 pp: si compra fino al target.',
    );
  });

  it('drops the next-money clause when nothing would be bought', () => {
    const verdict = buildAllocazioneVerdict(verdictInput({ nextMoney: { amount: 1000, slices: [] } }));
    expect(plain(verdict.sentence)).toBe(`${TRADE_LEAD}${TRADE_SECOND}`);
  });

  it('names instruments, not classes, when the next money is planned per instrument', () => {
    const verdict = buildAllocazioneVerdict(
      verdictInput({
        nextMoney: {
          amount: 1000,
          slices: [
            { key: 'a1', label: '3USL', amount: 640, kind: 'instrument' },
            { key: 'a2', label: 'IWDA', amount: 360, kind: 'instrument' },
          ],
        },
      }),
    );
    expect(plain(verdict.sentence)).toContain('compreresti 640 € di 3USL e 360 € di IWDA.');
  });

  it('states the leverage against its target, or in line with it', () => {
    const off = buildAllocazioneVerdict(verdictInput({ leverage: { current: 1.3, target: 1.5 }, nextMoney: null }));
    expect(plain(off.sentence)).toBe(`${TRADE_LEAD}${TRADE_SECOND} La leva è 1,30× contro un target di 1,50×.`);
    const inLine = buildAllocazioneVerdict(verdictInput({ leverage: { current: 1.5, target: 1.5 }, nextMoney: null }));
    expect(plain(inLine.sentence)).toContain('. La leva è 1,50×, in linea col target.');
  });

  it('declares an orphaned target in a sentence of its own', () => {
    const one = buildAllocazioneVerdict(
      verdictInput({
        nextMoney: null,
        orphans: [{ assetClass: 'realestate', subCategory: 'Prima casa', label: 'Immobili → Prima casa', targetPercentage: 70, excludedValue: 180000 }],
      }),
    );
    expect(plain(one.sentence)).toBe(
      `${TRADE_LEAD}${TRADE_SECOND} Il target Immobili → Prima casa (70%) non è raggiungibile: il suo valore è tutto in asset esclusi.`,
    );
    const two = buildAllocazioneVerdict(
      verdictInput({
        nextMoney: null,
        orphans: [
          { assetClass: 'realestate', label: 'Immobili', targetPercentage: 30, excludedValue: 180000 },
          { assetClass: 'realestate', subCategory: 'Prima casa', label: 'Immobili → Prima casa', targetPercentage: 70, excludedValue: 180000 },
        ],
      }),
    );
    expect(plain(two.sentence)).toContain(
      'I target Immobili (30%) e Immobili → Prima casa (70%) non sono raggiungibili: il loro valore è tutto in asset esclusi.',
    );
  });

  it('has a neutral empty state, and a different one when everything is excluded', () => {
    const empty = buildAllocazioneVerdict(verdictInput({ hasAssets: false, excludedValue: 0 }));
    expect(empty.headline).toBe('Nessun asset da allocare.');
    expect(empty.tone).toBe('neutral');
    expect(plain(empty.sentence)).toBe('Aggiungi un asset in Patrimonio per confrontare la tua allocazione con i target.');

    const excluded = buildAllocazioneVerdict(verdictInput({ hasAssets: false, excludedValue: 180000 }));
    expect(excluded.headline).toBe("Tutto il patrimonio è escluso dall'allocazione.");
    expect(plain(excluded.sentence)).toBe(
      'I 180.000 € che possiedi sono in asset esclusi dal ribilanciamento: cambia il ruolo di un asset in Patrimonio per vederlo qui.',
    );
  });
});

describe('describeAllocazioneHeader (RU8, D-ST7)', () => {
  it('says the portfolio against the net worth and names what stays out', () => {
    // Criterion 6: 16.000 € allocated; net worth 16.000 + 250.000 + 34.000 = 300.000 €.
    expect(flat(describeAllocazioneHeader({ portfolioValue: 16000, netWorth: 300000, outside: ['Casa', 'Fondo pensione'] }))).toBe(
      'Portafoglio 16.000 € su 300.000 € di patrimonio · fuori: Casa, Fondo pensione',
    );
  });

  it('names the first two and counts the others', () => {
    const four = ['Casa', 'Fondo pensione', 'Auto', 'Box'];
    expect(flat(describeAllocazioneHeader({ portfolioValue: 16000, netWorth: 300000, outside: four }))).toBe(
      'Portafoglio 16.000 € su 300.000 € di patrimonio · fuori: Casa, Fondo pensione e altri 2',
    );
    expect(flat(describeAllocazioneHeader({ portfolioValue: 16000, netWorth: 300000, outside: four.slice(0, 3) }))).toBe(
      'Portafoglio 16.000 € su 300.000 € di patrimonio · fuori: Casa, Fondo pensione e un altro',
    );
  });

  it('drops the «fuori» clause when nothing is left out, and is absent without wealth', () => {
    expect(flat(describeAllocazioneHeader({ portfolioValue: 50000, netWorth: 50000, outside: [] }))).toBe('Portafoglio 50.000 € su 50.000 € di patrimonio');
    expect(describeAllocazioneHeader({ portfolioValue: 0, netWorth: 0, outside: [] })).toBeUndefined();
  });
});

describe('describeBalance', () => {
  const base = { marketValue: 245000, misallocationPct: 3.5, leverageGapPp: 0, above: ['Azioni'], below: ['Obbligazioni'], band: { type: 'fixed', pp: 2 } as const };

  it('reads the misallocation on the allocated total and the states under the band (D-RB6)', () => {
    expect(plain(describeBalance(base))).toBe(
      'Su 245.000 € allocati il 3,5% è fuori posizione; entro la soglia del ±2% Azioni è sopra la banda e Obbligazioni sotto.',
    );
  });

  it('says when every class is in band, and when nothing is out of position', () => {
    expect(plain(describeBalance({ ...base, above: [], below: [] }))).toBe(
      'Su 245.000 € allocati il 3,5% è fuori posizione; entro la soglia del ±2% tutte le classi sono in banda.',
    );
    expect(plain(describeBalance({ ...base, misallocationPct: 0.02, above: [], below: [] }))).toBe(
      'Su 245.000 € allocati nulla è fuori posizione: ogni classe è sul suo target.',
    );
    expect(plain(describeBalance({ ...base, above: [] }))).toContain('Obbligazioni è sotto la banda.');
    expect(plain(describeBalance({ ...base, above: ['Azioni', 'Carry'], below: [] }))).toContain('Azioni e Carry sono sopra la banda.');
  });

  it('names wealth in classes without a target instead of calling it a leverage gap', () => {
    expect(plain(describeBalance({ ...base, misallocationPct: 0.02, untargeted: { pct: 78, labels: ['Immobili', 'Liquidità'] } }))).toBe(
      "Su 245.000 € allocati lo 0,0% è fuori posizione e il 78% è in classi senza target (Immobili, Liquidità); entro la soglia del ±2% Azioni è sopra la banda e Obbligazioni sotto.",
    );
    expect(plain(describeBalance({ ...base, untargeted: { pct: 0.2, labels: ['Immobili'] } }))).not.toContain('senza target');
  });

  it('keeps a leverage gap apart from the misallocation', () => {
    expect(plain(describeBalance({ ...base, leverageGapPp: -20 }))).toBe(
      "Su 245.000 € allocati il 3,5% è fuori posizione e l'esposizione è 20 pp sotto il target di leva; entro la soglia del ±2% Azioni è sopra la banda e Obbligazioni sotto.",
    );
    expect(plain(describeBalance({ ...base, leverageGapPp: 4.4, band: { type: 'rule525' } }))).toBe(
      "Su 245.000 € allocati il 3,5% è fuori posizione e l'esposizione è 4 pp sopra il target di leva; con la regola 5/25 Azioni è sopra la banda e Obbligazioni sotto.",
    );
  });
});

describe('describeBalanceFooter', () => {
  it('names what is inside the total but untouchable, and what is outside it', () => {
    expect(plain(describeBalanceFooter({ frozen: holdings(1, 42000), excluded: holdings(1, 180000), netWorth: 425000 }))).toBe(
      'Nel totale 42.000 € non negoziabili (1 asset: contano nelle percentuali, nessun piano li muove). Fuori dal totale 180.000 € esclusi (1 asset): il patrimonio è 425.000 €.',
    );
  });

  it('drops the empty half and is null with neither', () => {
    expect(plain(describeBalanceFooter({ frozen: holdings(0, 0), excluded: holdings(2, 200000), netWorth: 445000 }))).toBe(
      'Fuori dal totale 200.000 € esclusi (2 asset): il patrimonio è 445.000 €.',
    );
    expect(describeBalanceFooter({ frozen: holdings(0, 0), excluded: holdings(0, 0), netWorth: 245000 })).toBeNull();
  });
});

describe('describePlan', () => {
  const band = { type: 'fixed', pp: 2 } as const;
  const move = (overrides: Partial<RebalanceMove> = {}): RebalanceMove => ({
    assetClass: 'equity',
    label: 'Azioni',
    action: 'VENDI' as const,
    amount: 8085,
    requestedAmount: 8085,
    limitedByFrozen: false,
    differencePp: 3.3,
    currentPercentage: 58.3,
    targetPercentage: 55,
    children: [],
    ...overrides,
  });

  // N8 (UM5a). Worked by hand: sells 3000 + 2000 = 5000, buys 2500 + 2500 = 5000, four operations,
  // the largest is the 3000 sale of equity. 4 → «quattro», totals named; 10 → «10», count and largest only.
  it('past three operations says the totals and the largest order, not the list', () => {
    const view: PlanView = {
      mode: 'rebalance',
      moves: [
        move({ amount: 3000, requestedAmount: 3000 }),
        move({ assetClass: 'bonds', label: 'Obbligazioni', amount: 2000, requestedAmount: 2000 }),
        move({ assetClass: 'cash', label: 'Liquidità', action: 'COMPRA', amount: 2500, requestedAmount: 2500 }),
        move({ assetClass: 'commodity', label: 'Materie Prime', action: 'COMPRA', amount: 2500, requestedAmount: 2500 }),
      ],
      trades: null,
      resultingLeverageRatio: null,
    };
    expect(plain(describePlan(view, band))).toBe(
      'Per rientrare nella soglia: quattro operazioni, vendi 5.000 € e compra 5.000 € in totale; la maggiore: vendi 3.000 € di azioni.',
    );
  });

  // AR5 (D-RA6). Worked by hand on the dossier's fixture: buys 100000 (equity) + 70000 (bonds) = 170000, no sale →
  // «servono 170000 €»; with a 20000 sale the sales cover 20000 and the other 170000 − 20000 = 150000 come from the classes left out.
  describe('AR5: where a rebalance finds its money when classes have no target', () => {
    const untargeted = { value: 170000, pct: 85, labels: ['Immobili', 'Liquidità'] };
    const buys = [
      move({ action: 'COMPRA', amount: 100000, requestedAmount: 100000 }),
      move({ assetClass: 'bonds', label: 'Obbligazioni', action: 'COMPRA', amount: 70000, requestedAmount: 70000 }),
    ];
    const viewOf = (moves: RebalanceMove[]): PlanView => ({ mode: 'rebalance', moves, trades: null, resultingLeverageRatio: null });

    it('names the source of the purchases when nothing is sold', () => {
      expect(plain(describePlan(viewOf(buys), band, null, undefined, untargeted))).toBe(
        'Per rientrare nella soglia: compra 100.000 € di azioni e 70.000 € di obbligazioni, due operazioni, senza vendere nulla: servono 170.000 € che oggi stanno in classi senza target (Immobili, Liquidità).',
      );
      expect(rebalanceFundedByUntargeted(viewOf(buys), untargeted)).toBe(true);
    });

    it('says what the sales cover and where the rest sits', () => {
      const moves = [move({ assetClass: 'crypto', label: 'Crypto', amount: 20000, requestedAmount: 20000 }), ...buys];
      expect(plain(describePlan(viewOf(moves), band, null, undefined, untargeted))).toBe(
        'Per rientrare nella soglia: vendi 20.000 € di criptovalute e compra 100.000 € di azioni e 70.000 € di obbligazioni, tre operazioni; le vendite ne coprono 20.000 €, gli altri 150.000 € oggi stanno in classi senza target (Immobili, Liquidità).',
      );
    });

    it('with more than three operations adds the sentence after the largest order', () => {
      const moves = [...buys, move({ assetClass: 'cash', label: 'Liquidità', action: 'COMPRA', amount: 1000, requestedAmount: 1000 }), move({ assetClass: 'commodity', label: 'Materie Prime', action: 'COMPRA', amount: 1000, requestedAmount: 1000 })];
      expect(plain(describePlan(viewOf(moves), band, null, undefined, untargeted))).toMatch(/la maggiore: compra 100.000 € di azioni\. Servono 172.000 € che oggi stanno in classi senza target \(Immobili, Liquidità\)\.$/);
    });

    it('is invariant without untargeted wealth, when purchases do not exceed sales, or when the plan has no moves', () => {
      expect(plain(describePlan(viewOf(buys), band))).toBe('Per rientrare nella soglia: compra 100.000 € di azioni e 70.000 € di obbligazioni, due operazioni.');
      expect(plain(describePlan(viewOf(buys), band, null, undefined, null))).toBe(plain(describePlan(viewOf(buys), band)));
      const balanced = [move({ amount: 5000, requestedAmount: 5000 }), move({ assetClass: 'bonds', label: 'Obbligazioni', action: 'COMPRA', amount: 5000, requestedAmount: 5000 })];
      expect(plain(describePlan(viewOf(balanced), band, null, undefined, untargeted))).toBe(plain(describePlan(viewOf(balanced), band)));
      expect(rebalanceFundedByUntargeted(viewOf(balanced), untargeted)).toBe(false);
      expect(rebalanceFundedByUntargeted(viewOf(buys), null)).toBe(false);
    });
  });

  it('from ten operations keeps only the count and the largest order', () => {
    const trades = Array.from({ length: 10 }, (_, i) => ({
      assetId: `a${i}`,
      ticker: `T${i}`,
      name: `Fondo ${i}`,
      amount: i === 0 ? -1000 : i % 2 === 0 ? -100 : 100,
    }));
    expect(plain(describePlan({ mode: 'rebalance', moves: [], trades, resultingLeverageRatio: null }, band))).toBe(
      'Per rientrare nella soglia: 10 operazioni; la maggiore: vendi 1.000 € di T0.',
    );
  });

  it('reads a rebalance as sells then buys, counting the operations', () => {
    const view: PlanView = {
      mode: 'rebalance',
      moves: [move(), move({ assetClass: 'bonds', label: 'Obbligazioni', action: 'COMPRA', amount: 8085, requestedAmount: 8085, differencePp: -3.3, currentPercentage: 21.7, targetPercentage: 25 })],
      trades: null,
      resultingLeverageRatio: null,
    };
    expect(plain(describePlan(view, band))).toBe(
      'Per rientrare nella soglia: vendi 8.085 € di azioni e compra 8.085 € di obbligazioni, due operazioni a saldo zero.',
    );
  });

  it('says what you CAN sell when frozen wealth caps a sell', () => {
    const view: PlanView = {
      mode: 'rebalance',
      moves: [
        move({ assetClass: 'bonds', label: 'Obbligazioni', amount: 2000, requestedAmount: 8000, limitedByFrozen: true }),
        move({ assetClass: 'crypto', label: 'Criptovalute', amount: 0, requestedAmount: 3000, limitedByFrozen: true }),
        move({ assetClass: 'equity', label: 'Azioni', action: 'COMPRA', amount: 11000, requestedAmount: 11000 }),
      ],
      trades: null,
      resultingLeverageRatio: null,
    };
    expect(plain(describePlan(view, band))).toBe(
      'Per rientrare nella soglia: vendi i 2.000 € negoziabili di obbligazioni (il gap è 8.000 €), le criptovalute sono sopra target ma tutte non negoziabili, e compra 11.000 € di azioni, due operazioni.',
    );
  });

  it('is calm when nothing moves', () => {
    expect(plain(describePlan({ mode: 'rebalance', moves: [], trades: null, resultingLeverageRatio: null }, band))).toBe(
      'Tutto in linea: nessuna operazione necessaria entro la soglia del ±2%.',
    );
    expect(plain(describePlan({ mode: 'rebalance', moves: [], trades: [], resultingLeverageRatio: 1.5 }, band))).toBe(
      'Tutto in linea: nessuna operazione riporta esposizione e leva più vicine al target.',
    );
  });

  it('reads instrument trades under leverage with the resulting leverage', () => {
    const view: PlanView = {
      mode: 'rebalance',
      moves: [],
      trades: [
        { assetId: 'a', ticker: '3USL', displayTicker: '3USL', name: 'WisdomTree S&P 500 3x', amount: -3000 },
        { assetId: 'b', ticker: 'IWDA', displayTicker: 'IWDA', name: 'iShares Core MSCI World', amount: 3000 },
      ],
      resultingLeverageRatio: 1.45,
    };
    expect(plain(describePlan(view, band))).toBe(
      'Per rientrare nella soglia: vendi 3.000 € di 3USL e compra 3.000 € di IWDA; la leva risultante è 1,45×.',
    );
  });

  it('reads a contribution, naming who gets nothing because it is over target', () => {
    const view: PlanView = {
      mode: 'contribute',
      amount: 1000,
      nodes: [
        { key: 'bonds', label: 'Obbligazioni', amount: 940, currentValue: 53165, newValue: 54105, newPercentage: 22, targetPercentage: 25, children: [] },
        { key: 'cash', label: 'Liquidità', amount: 60, currentValue: 24010, newValue: 24070, newPercentage: 9.8, targetPercentage: 10, children: [] },
      ],
      trades: null,
      overTarget: ['Azioni'],
    };
    expect(plain(describePlan(view, band))).toBe(
      'Con 1.000 € in più: 940 € in obbligazioni e 60 € in liquidità, senza vendere nulla; le azioni non ne prendono.',
    );
  });

  it('asks for an amount, and says when no purchase helps', () => {
    expect(plain(describePlan({ mode: 'contribute', amount: 0, nodes: [], trades: null, overTarget: [] }, band))).toBe('Inserisci un importo per vedere dove andrebbe.');
    expect(plain(describePlan({ mode: 'contribute', amount: 500, nodes: [], trades: null, overTarget: [] }, band))).toBe(
      'Con 500 € in più nessun acquisto avvicina il portafoglio al target.',
    );
  });

  it('reads a withdrawal from what is over target', () => {
    const single: PlanView = {
      mode: 'withdraw',
      amount: 1000,
      grossAmount: 1000,
      grossedUp: false,
      nodes: [{ key: 'equity', label: 'Azioni', amount: 1000, currentValue: 142835, newValue: 141835, newPercentage: 58.1, targetPercentage: 55, children: [] }],
      trades: null,
      tradableTotal: 203000,
      exceedsPortfolio: false,
      overTarget: ['Azioni'],
    };
    expect(plain(describePlan(single, band))).toBe('Per prelevare 1.000 €: tutto dalle azioni, che sono sopra target.');

    const split: PlanView = {
      ...single,
      amount: 5000,
      nodes: [
        { key: 'equity', label: 'Azioni', amount: 4200, currentValue: 142835, newValue: 138635, newPercentage: 57.8, targetPercentage: 55, children: [] },
        { key: 'commodity', label: 'Materie Prime', amount: 800, currentValue: 12740, newValue: 11940, newPercentage: 5, targetPercentage: 5, children: [] },
      ],
    };
    expect(plain(describePlan(split, band))).toBe(
      'Per prelevare 5.000 €: 4.200 € dalle azioni e 800 € dalle materie prime, partendo da ciò che è sopra target.',
    );
  });

  it('names the GROSS it sells when the request is a net — «prelevare 1.000 €» means 1000 in hand', () => {
    const view: PlanView = {
      mode: 'withdraw',
      amount: 1000,
      grossAmount: 1087,
      grossedUp: true,
      nodes: [
        { key: 'equity', label: 'Azioni', amount: 837, currentValue: 142835, newValue: 141998, newPercentage: 58.1, targetPercentage: 55, children: [] },
        { key: 'commodity', label: 'Materie Prime', amount: 250, currentValue: 12740, newValue: 12490, newPercentage: 5, targetPercentage: 5, children: [] },
      ],
      trades: null,
      tradableTotal: 203000,
      exceedsPortfolio: false,
      overTarget: ['Azioni'],
    };
    // The rows below add up to the GROSS, so the sentence has to name it: a reader who checks them
    // must find the figure printed. And the net is already its subject, so the tax clause says only
    // what the broker keeps — never the net twice in one sentence.
    expect(plain(describePlan(view, band, { gross: 1087, tax: 87, net: 1000, unknownReason: null }))).toBe(
      'Per prelevare 1.000 € netti vendi 1.087 €: 837 € dalle azioni e 250 € dalle materie prime, partendo da ciò che è sopra target; la ritenuta stimata è 87 €.',
    );
  });

  it('names the orders of a leveraged withdrawal under the same net-then-gross head', () => {
    const trades = [
      { assetId: 'cl2', ticker: 'CL2', displayTicker: 'CL2', name: 'Amundi MSCI USA 2x', amount: -760 },
      { assetId: 'ntsg', ticker: 'NTSG', displayTicker: 'NTSG', name: 'WisdomTree Efficient Core', amount: -327 },
    ];
    const view: PlanView = {
      mode: 'withdraw', amount: 1000, grossAmount: 1087, grossedUp: true, nodes: [], trades,
      tradableTotal: 100000, exceedsPortfolio: false, overTarget: [],
    };
    // The grossed head already carries the verb: «netti vendi 1.087 €: vendi 760 €…» would say it twice.
    expect(plain(describePlan(view, band, { gross: 1087, tax: 87, net: 1000, unknownReason: null }))).toBe(
      'Per prelevare 1.000 € netti vendi 1.087 €: 760 € di CL2 e 327 € di NTSG; la ritenuta stimata è 87 €.',
    );
    // Not estimable: no net is promised, the verb comes back and no tax clause is printed.
    expect(plain(describePlan({ ...view, grossAmount: 1000, grossedUp: false }, band, { gross: 1000, tax: null, net: null, unknownReason: 'cost-basis' }))).toBe(
      'Per prelevare 1.000 €: vendi 760 € di CL2 e 327 € di NTSG.',
    );
  });

  it('says the net will fall short when even the gross does not fit', () => {
    const view: PlanView = {
      mode: 'withdraw',
      amount: 1000,
      grossAmount: 1050,
      grossedUp: true,
      nodes: [{ key: 'equity', label: 'Azioni', amount: 1050, currentValue: 1050, newValue: 0, newPercentage: 0, targetPercentage: 55, children: [] }],
      trades: null,
      tradableTotal: 1050,
      exceedsPortfolio: true,
      overTarget: [],
    };
    expect(plain(describePlan(view, band, { gross: 1050, tax: 84, net: 966, unknownReason: null }))).toBe(
      'Per prelevare 1.000 € netti servirebbe vendere più dei 1.050 € negoziabili: il piano liquida tutto; incassi 966 € netti, dopo circa 84 € di ritenuta.',
    );
  });

  it('warns when the withdrawal exceeds what can be sold', () => {
    const view: PlanView = { mode: 'withdraw', amount: 300000, grossAmount: 203000, grossedUp: false, nodes: [], trades: null, tradableTotal: 203000, exceedsPortfolio: true, overTarget: [] };
    expect(plain(describePlan(view, band))).toBe('300.000 € superano i 203.000 € negoziabili: il piano liquida tutto.');
    expect(plain(describePlan({ ...view, amount: 0, exceedsPortfolio: false }, band))).toBe('Inserisci un importo per vedere da dove conviene prelevare.');
  });

  it('keeps the disclaimers as the tile footer, per mode and per engine', () => {
    expect(describePlanFooter('rebalance', false)).toContain('Stima indicativa, non un consiglio finanziario.');
    expect(describePlanFooter('withdraw', false)).toContain('Le tasse sulla plusvalenza non sono considerate.');
    expect(describePlanFooter('contribute', true)).toContain('strumenti reali');
  });

  it('swaps the tax disclaimer for the method once the figure is printed', () => {
    // The two must never coexist: a footer disclaiming a tax the reading just quoted contradicts
    // its own tile.
    const withEstimate = describePlanFooter('rebalance', false, true);
    expect(withEstimate).not.toContain('Le tasse sulla plusvalenza non sono considerate.');
    expect(withEstimate).toContain('La ritenuta è stimata sulla plusvalenza della quota venduta');
    expect(describePlanFooter('withdraw', false, true)).toContain('minusvalenze pregresse');
  });

  it('follows the same tax rule under leverage, whose sells are now priced too', () => {
    for (const mode of ['rebalance', 'withdraw'] as const) {
      expect(describePlanFooter(mode, true, true)).toContain('La ritenuta è stimata sulla plusvalenza della quota venduta');
      expect(describePlanFooter(mode, true, true)).not.toContain('Le tasse sulla plusvalenza non sono considerate.');
      expect(describePlanFooter(mode, true, false)).toContain('Le tasse sulla plusvalenza non sono considerate.');
    }
  });

  describe('the sale tax clause', () => {
    const sells: PlanView = {
      mode: 'rebalance',
      moves: [move()],
      trades: null,
      resultingLeverageRatio: null,
    };

    it('names the net and the withholding after the plan, inside the full stop', () => {
      expect(plain(describePlan(sells, band, { gross: 8085, tax: 997, net: 7088, unknownReason: null }))).toBe(
        'Per rientrare nella soglia: vendi 8.085 € di azioni, una sola operazione; incassi 7.088 € netti, dopo circa 997 € di ritenuta.',
      );
    });

    it('says there is no withholding rather than printing a zero', () => {
      expect(plain(describePlan(sells, band, { gross: 8085, tax: 0, net: 8085, unknownReason: null }))).toContain(
        '; nessuna ritenuta, le posizioni da vendere non sono in guadagno.',
      );
    });

    it('drops the clause when the tax cannot be estimated, and never softens it', () => {
      const unknown = plain(describePlan(sells, band, { gross: 8085, tax: null, net: null, unknownReason: 'rate' }));
      expect(unknown).toBe('Per rientrare nella soglia: vendi 8.085 € di azioni, una sola operazione.');
      expect(unknown).not.toContain('ritenuta');
    });

    it('never carries the clause on a contribution — a contribution sells nothing', () => {
      const contribute: PlanView = {
        mode: 'contribute',
        amount: 1000,
        nodes: [{ key: 'bonds', label: 'Obbligazioni', amount: 1000, currentValue: 53165, newValue: 54165, newPercentage: 24.2, targetPercentage: 25, children: [] }],
        trades: null,
        overTarget: [],
      };
      expect(plain(describePlan(contribute, band, { gross: 8085, tax: 997, net: 7088, unknownReason: null }))).not.toContain('ritenuta');
    });
  });
});

describe('describeClasses', () => {
  it('says each class out of its band with its cure, and the ones in band (D-RB5)', () => {
    expect(plain(describeClasses(rowsOf(ALL_GAPS)))).toBe(
      'Azioni è sopra la banda: vendi fino al target. Obbligazioni è sotto la banda: compra fino al target. Criptovalute, Liquidità e Materie Prime sono in banda.',
    );
  });

  it('reads a class under the band cured by the next money, and a single class in band', () => {
    const rule: RebalanceRule = { band: { type: 'fixed', pp: 2 }, method: 'contributionsOnly' };
    const under = [BONDS_UNDER, gap({ differencePp: 1.2, differenceValue: 2900, action: 'OK' })];
    expect(plain(describeClasses(rowsOf(under, rule)))).toBe('Obbligazioni è sotto la banda: la correggono i versamenti. Azioni è in banda.');
  });

  it('when everything is in band, counts the classes and names the farthest', () => {
    expect(plain(describeClasses(rowsOf(ALL_IN)))).toBe('Tutte e cinque le classi sono in banda; la più lontana è Obbligazioni, 1,4 pp sotto il target.');
  });

  it('is null without classes', () => {
    expect(describeClasses([])).toBeNull();
  });
});

const NO_GEO_CURRENCY_HIGHLIGHTS = { topGeography: null, topCurrency: null, currencyQuotationContrast: false } as const;

describe('describeExposure', () => {
  it('names the heaviest holding, the first sector and the biggest issuer (share of the allocatable portfolio)', () => {
    expect(
      plain(
        describeExposure({
          topHolding: { name: 'Apple', pct: 4.1, sourceCount: 3 },
          topSector: { label: 'Tecnologia', pct: 24.3 },
          topIssuer: { family: 'iShares', pct: 61 },
          ...NO_GEO_CURRENCY_HIGHLIGHTS,
        }),
      ),
    ).toBe('Il titolo più pesante è Apple (4,1% dell\'azionario, in 3 strumenti); il primo settore è Tecnologia (24,3%) e iShares gestisce il 61% del portafoglio.');
  });

  it('appends the EUR-quotation-vs-real-exposure contrast only when it applies', () => {
    expect(
      plain(
        describeExposure({
          topHolding: null,
          topSector: null,
          topIssuer: null,
          topGeography: null,
          topCurrency: { code: 'USD', label: 'Dollaro USA', pct: 78 },
          currencyQuotationContrast: true,
        }),
      ),
    ).toBe('Gran parte del rischio valutario è in Dollaro USA (78%), anche se ogni tuo strumento quota in euro.');
  });

  it('drops what is missing and is null with nothing', () => {
    expect(
      plain(describeExposure({ topHolding: { name: 'Enel', pct: 2, sourceCount: 1 }, topSector: null, topIssuer: null, ...NO_GEO_CURRENCY_HIGHLIGHTS })),
    ).toBe('Il titolo più pesante è Enel (2,0% dell\'azionario, in 1 strumento).');
    expect(describeExposure({ topHolding: null, topSector: null, topIssuer: null, ...NO_GEO_CURRENCY_HIGHLIGHTS })).toBeNull();
  });

  it('opens on the clause of the view the reader is in, keeping the others', () => {
    const highlights = {
      topHolding: { name: 'Apple', pct: 4.1, sourceCount: 3 },
      topSector: { label: 'Tecnologia', pct: 24.3 },
      topIssuer: { family: 'iShares', pct: 61 },
      topGeography: null,
      topCurrency: { code: 'USD', label: 'Dollaro USA', pct: 78 },
      currencyQuotationContrast: true,
    };
    expect(plain(describeExposure(highlights, 'sectors'))).toBe(
      "Il primo settore è Tecnologia (24,3%); il titolo più pesante è Apple (4,1% dell'azionario, in 3 strumenti), iShares gestisce il 61% del portafoglio e gran parte del rischio valutario è in Dollaro USA (78%), anche se ogni tuo strumento quota in euro.",
    );
    // An issuer's own spelling is kept at the head of the sentence: «iShares», never «IShares».
    expect(plain(describeExposure(highlights, 'issuers'))!.startsWith('iShares gestisce il 61% del portafoglio; il titolo più pesante')).toBe(true);
    expect(plain(describeExposure(highlights, 'currency'))!.startsWith('Gran parte del rischio valutario è in Dollaro USA (78%)')).toBe(true);
    // Geografia has no clause of its own: holding first, as the default.
    expect(plain(describeExposure(highlights, 'geography'))!.startsWith('Il titolo più pesante è Apple')).toBe(true);
  });

  it('names what an empty view means, for all five views', () => {
    expect(describeExposureEmpty('holdings')).toContain('Nessun titolo riconosciuto');
    expect(describeExposureEmpty('sectors')).toBe('Nessun dato settoriale per gli strumenti in portafoglio.');
    expect(describeExposureEmpty('geography')).toBe('Nessun dato geografico per gli strumenti in portafoglio.');
    expect(describeExposureEmpty('currency')).toBe('Nessun dato valutario per gli strumenti in portafoglio.');
    expect(describeExposureEmpty('issuers')).toBe('Nessun emittente riconosciuto.');
  });

  it('describeExposureCoverage states the base, the read share, and the two declared-gap buckets in words', () => {
    expect(
      describeExposureCoverage({
        view: 'holdings',
        baseLabel: 'azionario',
        baseEur: 74400,
        readEur: 74400,
        readPct: 100,
        notApplicableEur: 0,
        notApplicableInstruments: [],
        unreadEur: 0,
        unreadInstruments: [],
      }),
    ).toBe('Dei 74.400 € di azionario ne leggo il 100%.');

    expect(
      describeExposureCoverage({
        view: 'holdings',
        baseLabel: 'azionario',
        baseEur: 106_000,
        readEur: 74400,
        readPct: 70.2,
        notApplicableEur: 31_700,
        notApplicableInstruments: ['iShares Physical Gold', 'iMGP DBi Managed Futures', 'WisdomTree Enhanced Commodity Carry'],
        unreadEur: 0,
        unreadInstruments: [],
      }),
    ).toBe(
      "Dei 106.000 € di azionario ne leggo il 70%. 31.700 € (iShares Physical Gold, iMGP DBi Managed Futures e WisdomTree Enhanced Commodity Carry) non hanno una composizione azionaria per natura."
    );

    expect(
      describeExposureCoverage({
        view: 'geography',
        baseLabel: 'azionario e obbligazionario',
        baseEur: 103_700,
        readEur: 74400,
        readPct: 71.7,
        notApplicableEur: 0,
        notApplicableInstruments: [],
        unreadEur: 29_300,
        unreadInstruments: ['WisdomTree Global Efficient Core'],
      }),
    ).toBe('Dei 103.700 € di azionario e obbligazionario ne leggo il 72%. 29.300 € (WisdomTree Global Efficient Core) non è ancora letto.');
  });

  it('has a footer with the method, the computation date, and the oldest curated fact used', () => {
    expect(describeExposureFooter('2026-08-24T06:15:00.000Z', null)).toBe(
      'Titoli e settori dalle prime ~10 posizioni per fondo (Yahoo Finance o un alias curato); geografia e valuta da una tabella curata, aggiornata periodicamente. Aggiornato il 24/08/2026.',
    );
    expect(describeExposureFooter(null, null)).toBe(
      'Titoli e settori dalle prime ~10 posizioni per fondo (Yahoo Finance o un alias curato); geografia e valuta da una tabella curata, aggiornata periodicamente.',
    );
    expect(describeExposureFooter('2026-09-01T00:00:00.000Z', '2026-05-01')).toBe(
      'Titoli e settori dalle prime ~10 posizioni per fondo (Yahoo Finance o un alias curato); geografia e valuta da una tabella curata, aggiornata periodicamente. Aggiornato il 01/09/2026. La tabella curata più vecchia usata risale al 01/05/2026.',
    );
  });
});

describe('describePension', () => {
  const base = {
    fundCount: 1,
    fundValue: 42000,
    fundSlices: [
      { assetClass: 'bonds', label: 'Obbligazioni', value: 29400, percentage: 70 },
      { assetClass: 'equity', label: 'Azioni', value: 12600, percentage: 30 },
    ],
    combinedTotal: 425000,
    combinedSlices: [
      { assetClass: 'realestate', label: 'Immobili', value: 180000, percentage: 42.4 },
      { assetClass: 'equity', label: 'Azioni', value: 142835, percentage: 33.6 },
      { assetClass: 'bonds', label: 'Obbligazioni', value: 53165, percentage: 12.5 },
    ],
    hasExcluded: true,
    allFrozen: true,
  };

  it('reads the fund mix, its role and the whole-wealth mix', () => {
    expect(plain(describePension(base))).toBe(
      'Il fondo pensione (42.000 €) è per il 70% obbligazioni e il 30% azioni ed è già dentro il totale allocato come non negoziabile; sull\'intero patrimonio (425.000 €, esclusi compresi) gli immobili pesano il 42,4% e le azioni il 33,6%.',
    );
  });

  it('handles two funds, one excluded from the allocation, and no excluded wealth', () => {
    expect(plain(describePension({ ...base, fundCount: 2, allFrozen: false, hasExcluded: false }))).toBe(
      'I 2 fondi pensione (42.000 €) sono per il 70% obbligazioni e il 30% azioni, ma non tutti dentro il totale allocato; sull\'intero patrimonio (425.000 €) gli immobili pesano il 42,4% e le azioni il 33,6%.',
    );
  });
});

describe('describePensionAside', () => {
  it('names the funds, their value and the role', () => {
    expect(flat(describePensionAside({ fundNames: ['Cometa'], fundValue: 42000, allFrozen: true }))).toBe('Cometa · 42.000 € · non negoziabile');
    expect(flat(describePensionAside({ fundNames: ['Cometa', 'Fonte'], fundValue: 60000, allFrozen: false }))).toBe('Cometa, Fonte · 60.000 €');
    expect(flat(describePensionAside({ fundNames: [], fundValue: 100, allFrozen: true }))).toBe('Fondo pensione · 100 € · non negoziabile');
  });
});

// A class below zero (2026-10-17): its debts outweigh its assets, and the row says so.
describe('describeNegativeClassNote', () => {
  it('names the figure and the cause by class', () => {
    // Four-digit amounts print ungrouped in it-IT (doc/guide/convenzioni.md § Italian Localization); Intl's no-break space read as a space.
    const spaced = (note: string) => note.replace(/[  ]/g, ' ');
    expect(spaced(describeNegativeClassNote('cash', -3000))).toBe('−3.000 €: i prestiti superano i conti');
    expect(spaced(describeNegativeClassNote('realestate', -12500.4))).toBe('−12.500 €: i mutui superano gli immobili');
    expect(spaced(describeNegativeClassNote('equity', -10))).toBe('−10 €: i debiti superano gli asset della classe');
  });
});

describe('describeFrozen / describeExcluded', () => {
  it('explain the two roles in the Dettaglio', () => {
    expect(plain(describeFrozen(holdings(1, 42000)))).toBe(
      '1 asset, 42.000 €: contano nel totale e nelle percentuali, ma nessun piano li muove; il ruolo si cambia in Patrimonio.',
    );
    expect(plain(describeExcluded(holdings(2, 200000)))).toBe(
      '2 asset, 200.000 €: nel patrimonio, fuori da ogni calcolo di questa pagina; per questo il totale allocato è più basso del patrimonio netto.',
    );
  });
});

// AL17 (D-AL4): the line above the Piano's moves while an accumulation plan is active.
describe('describePacOverlap', () => {
  const pac = { monthTotalEur: 4207, instrumentCount: 7, monthLabel: 'ottobre', allClosed: false };

  it('says what the plan buys this month and that this plan does not count it', () => {
    expect(plain(describePacOverlap(pac))).toBe('Il piano di accumulo compra questo mese 4.207 € in 7 strumenti; gli ordini non ne tengono conto.');
    expect(plain(describePacOverlap({ ...pac, monthTotalEur: 0, instrumentCount: 0 }))).toBe('Questo mese il piano di accumulo non compra niente.');
    expect(plain(describePacOverlap({ ...pac, instrumentCount: 1 }))).toBe('Il piano di accumulo compra questo mese 4.207 € in 1 strumento; gli ordini non ne tengono conto.');
  });

  it('names the instrument the plan buys in place of one this Piano proposes', () => {
    expect(plain(describePacOverlap(pac, [{ replaced: 'DBMFE', buying: 'MFEH' }]))).toBe(
      'Il piano di accumulo compra questo mese 4.207 € in 7 strumenti; gli ordini non ne tengono conto. Il piano di accumulo compra MFEH al posto di DBMFE.',
    );
    expect(plain(describePacOverlap(pac, [{ replaced: 'DBMFE', buying: 'MFEH' }, { replaced: 'AAA', buying: 'BBB' }]))).toContain('compra MFEH al posto di DBMFE e BBB al posto di AAA.');
  });

  it('still says it when the month\'s installment is closed', () => {
    expect(plain(describePacOverlap({ ...pac, allClosed: true }))).toBe('La rata di ottobre del piano di accumulo è chiusa, ma gli ordini non ne tengono conto.');
  });
});

// ─── The phone's cut (2026-10-15, the composition of the page) ────────────────
// Seen red one at a time: `leadLength` left `undefined` (no cut: `rest` empty with a next-money
// clause); the joiner put back to «; » (the lead no longer ends on «.»); `binding` dropped from
// the orphan sentence (the cut survived an unreachable target).

describe('buildAllocazioneVerdict — the cut (a full stop, at 1440 too)', () => {
  it('closes the first sentence on the lead class, at 1440 too, and names the rest', () => {
    const { lead, rest, restLabel } = splitVerdict(buildAllocazioneVerdict(verdictInput()));
    expect(plain(lead)).toBe(TRADE_LEAD);
    expect(plain(rest)).toBe(`${TRADE_SECOND} Con 1.000 € in più compreresti 940 € di obbligazioni e 60 € di liquidità.`);
    expect(restLabel).toBe('le obbligazioni, i prossimi soldi');
  });

  it('labels the rest by what it holds: the other classes, the leverage, the next money', () => {
    const one = verdictInput({ bandRows: rowsOf([EQUITY_OVER, CASH_OK]) });
    expect(buildAllocazioneVerdict(one).restLabel).toBe('dove vanno i prossimi soldi');
    expect(buildAllocazioneVerdict({ ...one, leverage: { current: 1.3, target: 1.5 }, nextMoney: null }).restLabel).toBe('la leva');
    expect(buildAllocazioneVerdict({ ...one, leverage: { current: 1.3, target: 1.5 } }).restLabel).toBe('la leva, i prossimi soldi');
    expect(plain(splitVerdict(buildAllocazioneVerdict({ ...one, leverage: { current: 1.3, target: 1.5 } })).rest)).toBe(
      ' La leva è 1,30× contro un target di 1,50×. Con 1.000 € in più compreresti 940 € di obbligazioni e 60 € di liquidità.',
    );
  });

  it('does not cut a verdict with nothing after the first sentence', () => {
    const verdict = buildAllocazioneVerdict(verdictInput({ bandRows: rowsOf([EQUITY_OVER, CASH_OK]), nextMoney: null }));
    expect(verdict.leadLength).toBeUndefined();
    expect(verdict.restLabel).toBeUndefined();
    expect(splitVerdict(verdict).rest).toEqual([]);
  });

  it('keeps an unreachable target on the first screen: the orphan sentence is binding and cancels the cut', () => {
    const verdict = buildAllocazioneVerdict(
      verdictInput({ orphans: [{ assetClass: 'realestate', subCategory: 'Prima casa', label: 'Immobili → Prima casa', targetPercentage: 70, excludedValue: 180000 }] }),
    );
    expect(verdict.leadLength).toBeDefined();
    expect(verdict.sentence.filter((segment) => segment.binding).map((segment) => segment.text).join('')).toContain('non è raggiungibile');
    expect(splitVerdict(verdict).rest).toEqual([]);
    expect(plain(splitVerdict(verdict).lead)).toContain('Con 1.000 € in più compreresti');
  });
});

describe('the closed rows\' asides — words, never a figure', () => {
  it('names the four rows without a digit', () => {
    expect(ALLOCAZIONE_CLOSED_ASIDES).toEqual({
      [ALLOCAZIONE_SECTION_IDS.perClasse]: 'corrente, target e gap',
      [ALLOCAZIONE_SECTION_IDS.piano]: 'Revisione, Versa o Preleva',
      [ALLOCAZIONE_SECTION_IDS.esposizione]: 'titoli, settori, emittenti',
      [ALLOCAZIONE_SECTION_IDS.previdenza]: 'il fondo nel mix',
    });
    for (const aside of Object.values(ALLOCAZIONE_CLOSED_ASIDES)) expect(aside).not.toMatch(/\d/);
  });
});

// ─── The closed rows' answers (landscape index, 2026-10-16) ──────────────────

/**
 * Each closed row's answer: one figure the strip, THE tile and the verdict's first sentence do not
 * print, or null where the row keeps its scope. Read as the index lays it out (segments trimmed,
 * one gap between them). Falsified on 2026-10-16, one at a time: the in-line null of Per classe
 * went red with the `every(OK)` branch dropped; the long-label null with the `ANSWER_MAX_CHARS`
 * guard removed; the Piano's Versa null with the `mode !== 'rebalance'` check dropped; the
 * frozen-sell count with `isPlanOperation` counting every move (the reading's «due operazioni»
 * went red with it too).
 */
describe('describeAllocazioneClosedAnswers', () => {
  const answerText = (answer: Narrative | null | undefined) => (answer ? flat(answer.map((segment) => segment.text.trim()).join(' ')) : null);
  const move = (overrides: Partial<RebalanceMove> = {}): RebalanceMove => ({
    assetClass: 'realestate',
    label: 'Immobili',
    action: 'VENDI' as const,
    amount: 20000,
    requestedAmount: 20000,
    limitedByFrozen: false,
    differencePp: 4,
    currentPercentage: 44,
    targetPercentage: 40,
    children: [],
    ...overrides,
  });
  const rebalance = (moves: RebalanceMove[]): PlanView => ({ mode: 'rebalance', moves, trades: null, resultingLeverageRatio: null });
  const pension = {
    fundCount: 1,
    fundValue: 12000,
    fundSlices: [{ assetClass: 'equity', label: 'Azioni', value: 12000, percentage: 100 }],
    combinedTotal: 312000,
    combinedSlices: [{ assetClass: 'realestate', label: 'Immobili', value: 250000, percentage: 80.1 }],
    hasExcluded: false,
    allFrozen: true,
  };
  const gaps = [
    gap({ assetClass: 'realestate', label: 'Immobili', differenceValue: 250000, action: 'VENDI' }),
    gap({ assetClass: 'equity', label: 'Azioni', differenceValue: -150000, action: 'COMPRA' }),
    gap({ assetClass: 'cash', label: 'Liquidità', differenceValue: 800, action: 'OK' }),
  ];
  const fourMoves = rebalance([
    move(),
    move({ assetClass: 'cash', label: 'Liquidità', amount: 5000, requestedAmount: 5000 }),
    move({ assetClass: 'equity', label: 'Azioni', action: 'COMPRA', amount: 15000, requestedAmount: 15000 }),
    move({ assetClass: 'bonds', label: 'Obbligazioni', action: 'COMPRA', amount: 10000, requestedAmount: 10000 }),
  ]);
  const input = { gaps, planView: fourMoves, pension };
  const answers = describeAllocazioneClosedAnswers(input);

  it('answers every row, Esposizione never', () => {
    expect(answerText(answers[ALLOCAZIONE_SECTION_IDS.perClasse])).toBe('Immobili +250.000 €');
    expect(answerText(answers[ALLOCAZIONE_SECTION_IDS.piano])).toBe('quattro operazioni');
    expect(answerText(answers[ALLOCAZIONE_SECTION_IDS.previdenza])).toBe('Azioni 100%');
    expect(answers[ALLOCAZIONE_SECTION_IDS.esposizione]).toBeNull();
  });

  it('fits in 22 characters; one uncoloured figure, none in the Piano (its count is a word)', () => {
    for (const id of [ALLOCAZIONE_SECTION_IDS.perClasse, ALLOCAZIONE_SECTION_IDS.piano, ALLOCAZIONE_SECTION_IDS.previdenza]) {
      expect(answerText(answers[id])!.length).toBeLessThanOrEqual(22);
    }
    for (const id of [ALLOCAZIONE_SECTION_IDS.perClasse, ALLOCAZIONE_SECTION_IDS.previdenza]) {
      const figures = answers[id]!.filter((segment) => segment.mono);
      expect(figures).toHaveLength(1);
      // A drift and a share are neither a gain nor a loss.
      expect(figures[0].sign).toBeUndefined();
    }
    expect(answers[ALLOCAZIONE_SECTION_IDS.piano]!.some((segment) => segment.mono)).toBe(false);
  });

  it('Per classe: a class short of its target with the minus, null when every class is in line or the label is too long', () => {
    const short = describeAllocazioneClosedAnswers({ ...input, gaps: [gap({ label: 'Azioni', differenceValue: -90000, action: 'COMPRA' })] });
    expect(answerText(short[ALLOCAZIONE_SECTION_IDS.perClasse])).toBe('Azioni −90.000 €');
    const inLine = describeAllocazioneClosedAnswers({ ...input, gaps: [gap({ differenceValue: 800, action: 'OK' }), gap({ assetClass: 'bonds', label: 'Obbligazioni', differenceValue: -800, action: 'OK' })] });
    expect(inLine[ALLOCAZIONE_SECTION_IDS.perClasse]).toBeNull();
    const long = describeAllocazioneClosedAnswers({ ...input, gaps: [gap({ assetClass: 'trendFollowing', label: 'Trend Following', differenceValue: 12000, action: 'VENDI' })] });
    expect(long[ALLOCAZIONE_SECTION_IDS.perClasse]).toBeNull();
    expect(describeAllocazioneClosedAnswers({ ...input, gaps: [] })[ALLOCAZIONE_SECTION_IDS.perClasse]).toBeNull();
  });

  it('Piano: one operation, none, a frozen sell not counted; null outside Ribilancia and on the leverage engine', () => {
    expect(answerText(describeAllocazioneClosedAnswers({ ...input, planView: rebalance([move()]) })[ALLOCAZIONE_SECTION_IDS.piano])).toBe('una sola operazione');
    expect(answerText(describeAllocazioneClosedAnswers({ ...input, planView: rebalance([]) })[ALLOCAZIONE_SECTION_IDS.piano])).toBe('nessuna operazione');
    const frozen = rebalance([
      move({ amount: 0, requestedAmount: 3000, limitedByFrozen: true }),
      move({ assetClass: 'cash', label: 'Liquidità', amount: 2000, requestedAmount: 8000, limitedByFrozen: true }),
      move({ assetClass: 'equity', label: 'Azioni', action: 'COMPRA', amount: 11000, requestedAmount: 11000 }),
    ]);
    expect(answerText(describeAllocazioneClosedAnswers({ ...input, planView: frozen })[ALLOCAZIONE_SECTION_IDS.piano])).toBe('due operazioni');
    // The reading counts the same moves.
    expect(plain(describePlan(frozen, { type: 'fixed', pp: 2 }))).toContain('due operazioni');
    const allFrozen = rebalance([move({ amount: 0, requestedAmount: 3000, limitedByFrozen: true })]);
    expect(describeAllocazioneClosedAnswers({ ...input, planView: allFrozen })[ALLOCAZIONE_SECTION_IDS.piano]).toBeNull();
    const contribute: PlanView = { mode: 'contribute', amount: 1000, nodes: [], trades: null, overTarget: [] };
    expect(describeAllocazioneClosedAnswers({ ...input, planView: contribute })[ALLOCAZIONE_SECTION_IDS.piano]).toBeNull();
    const withdraw: PlanView = { mode: 'withdraw', amount: 1000, grossAmount: 1000, grossedUp: false, nodes: [], trades: null, tradableTotal: 50000, exceedsPortfolio: false, overTarget: [] };
    expect(describeAllocazioneClosedAnswers({ ...input, planView: withdraw })[ALLOCAZIONE_SECTION_IDS.piano]).toBeNull();
    const leveraged: PlanView = { ...fourMoves, trades: [] } as PlanView;
    expect(describeAllocazioneClosedAnswers({ ...input, planView: leveraged })[ALLOCAZIONE_SECTION_IDS.piano]).toBeNull();
    expect(describeAllocazioneClosedAnswers({ ...input, planView: null })[ALLOCAZIONE_SECTION_IDS.piano]).toBeNull();
  });

  it('Previdenza: the largest slice of the funds\' mix to the unit, null without funds or a mix', () => {
    const mixed = { ...pension, fundSlices: [{ assetClass: 'bonds', label: 'Obbligazioni', value: 8400, percentage: 70.4 }, { assetClass: 'equity', label: 'Azioni', value: 3600, percentage: 29.6 }] };
    expect(answerText(describeAllocazioneClosedAnswers({ ...input, pension: mixed })[ALLOCAZIONE_SECTION_IDS.previdenza])).toBe('Obbligazioni 70%');
    expect(describeAllocazioneClosedAnswers({ ...input, pension: { ...pension, fundSlices: [] } })[ALLOCAZIONE_SECTION_IDS.previdenza]).toBeNull();
    expect(describeAllocazioneClosedAnswers({ ...input, pension: null })[ALLOCAZIONE_SECTION_IDS.previdenza]).toBeNull();
  });
});
