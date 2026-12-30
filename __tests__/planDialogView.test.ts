/**
 * What the plan's window prints (doc/accumulo-semplice/README.md § 6). The figures are the engine's: one case runs the
 * real calendar, on numbers worked out by hand.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
import { countInBand } from '@/lib/utils/accumulationPlanUtils';
import type { Asset, AssetAllocationTarget } from '@/types/assets';
import type { AccumulationPlanDraft } from '@/types/accumulationPlan';
import { buildDraftPreview, type AllocationCompare, type ClassTrajectoryPoint, type DraftPreview, type PlanDeps, type UsableLiquidity } from '@/lib/utils/accumulationPlanUtils';
import {
  describeAccountsChosen,
  describeFinalLeverage,
  describeMoneyToInvest,
  describeNewPlan,
  describePurchaseNote,
  describeRewrite,
  describeSale,
  describeStillRows,
  planCoveragePct,
  selectInstrumentRows,
  selectMonthRows,
  summarizePlanChange,
} from '@/lib/utils/planDialogView';

/** Intl puts a narrow space before «€». */
const flat = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');
const deps: PlanDeps = { valueOf: (a) => a.quantity * a.currentPrice, priceOf: (a) => a.currentPrice };
const asset = (id: string, quantity: number, currentPrice: number, assetClass: Asset['assetClass'] = 'equity') =>
  ({ id, ticker: id, name: `Nome ${id}`, type: assetClass === 'cash' ? 'cash' : 'etf', assetClass, currency: 'EUR', quantity, currentPrice }) as Asset;

describe('the reading', () => {
  it('names the months it rewrites and the ones it leaves', () => {
    expect(describeRewrite(['2026-12', '2027-01', '2027-02'], ['2026-10', '2026-11'])).toBe('Riscrive le rate da dicembre 2026 a febbraio 2027. Ottobre e novembre restano come sono.');
    expect(describeRewrite(['2026-12'], ['2026-11'])).toBe('Riscrive la rata di dicembre 2026. Novembre resta com’è.');
    expect(describeRewrite(['2027-02', '2027-03'], ['2026-10', '2026-11', '2026-12', '2027-01'])).toBe('Riscrive le rate da febbraio 2027 a marzo 2027. Le altre 4 restano come sono.');
    expect(describeRewrite(['2026-12', '2027-01'], [])).toBe('Riscrive le rate da dicembre 2026 a gennaio 2027.');
  });

  it('a new plan: how many installments and when', () => {
    expect(describeNewPlan(['2027-01', '2027-02'])).toBe('2 rate, da gennaio 2027 a febbraio 2027.');
    expect(describeNewPlan(['2027-01'])).toBe('Una rata, a gennaio 2027.');
  });

  it('the accounts', () => {
    expect([describeAccountsChosen(1, 2), describeAccountsChosen(0, 0)]).toEqual(['1 su 2', 'Nessuno']);
  });
});

describe('a plan of two months', () => {
  // A 100 € and B 300 €; 4 shares of A (400 €) and 2 of B (600 €) held; C 5 shares at 20 €, kept; D sold whole, 200 €.
  // Cash 800 €, plus D: L = 1.000 €. Base 400 + 600 + 1.000 = 2.000 €, C is not bought and not in it (D-SP29).
  // Weights A 70, B 30: targets 1.400 and 600, so A misses the whole 1.000 € and B nothing.
  const assets = [asset('A', 4, 100), asset('B', 2, 300, 'bonds'), asset('C', 5, 20), asset('D', 10, 20), asset('conto', 800, 1, 'cash')];
  const assetsById = new Map(assets.map((a) => [a.id, a]));
  const position = (id: string, targetPercentage: number) => ({ id: `p${id}`, label: `Nome ${id}`, targetPercentage, memberAssetIds: [id], buyAssetId: id });
  const draft: AccumulationPlanDraft = {
    name: 'P', startMonth: '2026-12', months: 2,
    liquidity: { sourceCashAssetIds: ['conto'], reserveEur: 0, monthlyInflowEur: 0 },
    positions: [position('B', 30), position('A', 70), position('C', 0)],
    disposals: [{ assetId: 'D', estimatedProceedsEur: 0, status: 'planned' }],
  };
  const compare: AllocationCompare = () => ({ byAssetClass: {}, marketValue: 0 }) as unknown as ReturnType<AllocationCompare>;
  const preview = buildDraftPreview({ draft, allAssets: assets, targets: {} as AssetAllocationTarget, band: { type: 'fixed', pp: 5 }, compare, deps });
  const rows = selectInstrumentRows({ positions: draft.positions, disposals: draft.disposals, preview, assetsById, lockedSaleIds: new Set(), deps });

  it('bought by weight, then what it only keeps and what is sold whole', () => {
    expect(rows.bought.map((row) => row.assetId)).toEqual(['A', 'B']);
    expect(rows.still.map((row) => [row.assetId, row.positionId])).toEqual([['C', 'pC'], ['D', null]]);
  });

  it('this month’s shares, and the weights among what the plan buys (D-SP30)', () => {
    // 500 € a month: 5 shares now and 5 in January. At the end A is worth 400 + 1.000 = 1.400 € out of 1.400 + 600.
    expect(rows.bought[0].purchase).toEqual({ kind: 'now', quantity: 5, amountEur: 500 });
    expect(rows.bought[0].todayPct).toBeCloseTo((400 / 1000) * 100, 9);
    expect(rows.bought[0].finalPct).toBeCloseTo((1400 / 2000) * 100, 9);
    expect(rows.bought[1].purchase).toEqual({ kind: 'none' });
    expect([rows.still[0].todayPct, rows.still[0].finalPct]).toEqual([null, null]);
  });

  it('the others in one sentence', () => {
    expect(flat(describeStillRows(rows.still))).toBe('C: tieni quello che hai, il piano non ne compra. D: vendi tutto, 200 €. I pesi riguardano solo gli strumenti che il piano compra; gli altri contano nelle classi.');
    // Sold whole, nothing stays outside the weights: no sentence (D-SP33).
    expect(flat(describeStillRows(rows.still.slice(1)))).toBe('D: vendi tutto, 200 €.');
  });

  it('month by month', () => {
    expect(selectMonthRows(preview, assetsById)).toEqual([
      { month: '2026-12', purchases: '5 A', totalEur: 500 },
      { month: '2027-01', purchases: '5 A', totalEur: 500 },
    ]);
  });

  it('the money covers what the weights ask for: nothing to say; with one above its weight, half', () => {
    expect(planCoveragePct(preview)).toBeNull();
    // A 50 % worth nothing, B 50 % worth 3.000, L 1.000: base 4.000, A misses 2.000. C, 2.000 € at 0, is not in it.
    const state = (id: string, targetPercentage: number, currentValueEur: number) => ({ ...preview.states[0], positionId: id, targetPercentage, currentValueEur, unpriced: false });
    expect(planCoveragePct({ states: [state('A', 50, 0), state('B', 50, 3000), state('C', 0, 2000)], liquidity: { ...preview.liquidity, L: 1000 } })).toBeCloseTo(50, 9);
  });

  it('a group says who it stands for, and shows its member’s sale', () => {
    const grouped = selectInstrumentRows({
      positions: [{ ...position('A', 100), memberAssetIds: ['C', 'A'] }], disposals: [{ assetId: 'C', quantity: 2, estimatedProceedsEur: 0, status: 'planned' }],
      preview: null, assetsById, lockedSaleIds: new Set(['C']), deps,
    }).bought[0];
    expect(grouped.groupTickers).toEqual(['C']);
    expect(grouped.sale).toEqual({ assetId: 'C', ticker: 'C', quantity: 2, amountEur: 40, locked: true });
    expect(flat(describeSale(grouped.sale!))).toBe('vendi 2 quote, 40 €, già in Movimenti');
  });

  it('re-check R1: a sale already in Movimenti reads as it was made, not on the shares that are left', () => {
    // A: 6 shares sold at 100 € = 600 €; 4 are left, and 4 × 100 would say 400 €. D: all 10 sold at 20 €, none left.
    const none = new Map([...assetsById, ['D', { ...assetsById.get('D')!, quantity: 0 }]]);
    const { bought, still } = selectInstrumentRows({
      positions: draft.positions, preview: null, assetsById: none, lockedSaleIds: new Set(['A', 'D']), deps,
      disposals: [{ assetId: 'A', quantity: 6, estimatedProceedsEur: 600, status: 'planned' }, { assetId: 'D', estimatedProceedsEur: 200, status: 'planned' }],
      toConfirm: new Map([['A', { quantity: 6, amountEur: 600 }], ['D', { quantity: 10, amountEur: 200 }]]),
    });
    expect([bought[0], still.at(-1)!].map((row) => flat(describeSale(row.sale!)))).toEqual(['vendi 6 quote, 600 €, già in Movimenti', 'vendi 10 quote, 200 €, già in Movimenti']);
  });

  it('R1: 6 shares planned and 4 sold at 110 €: the window says what was sold', () => {
    const { bought } = selectInstrumentRows({
      positions: draft.positions, preview: null, assetsById, lockedSaleIds: new Set(['A']), deps,
      disposals: [{ assetId: 'A', quantity: 6, estimatedProceedsEur: 600, status: 'planned' }], toConfirm: new Map([['A', { quantity: 4, amountEur: 440 }]]),
    });
    expect(flat(describeSale(bought[0].sale!))).toBe('vendi 4 quote, 440 €, già in Movimenti');
  });

  it('review B5: one sale per instrument: an executed one, no longer listed, still closes the offer', () => {
    const settled = selectInstrumentRows({ positions: draft.positions, disposals: [], preview: null, assetsById, lockedSaleIds: new Set(['A']), deps });
    expect(settled.bought.map((row) => [row.assetId, row.sale, row.saleSettled])).toEqual([['A', null, true], ['B', null, false]]);
  });

  it('an instrument just created and one deleted have a name anyway', () => {
    const named = selectInstrumentRows({
      positions: [{ ...position('x1', 60), label: 'x1' }, { ...position('x2', 40), label: 'Vecchio fondo' }], disposals: [], preview: null, assetsById, lockedSaleIds: new Set(), deps,
    });
    expect(named.bought.map((row) => row.name)).toEqual(['Nuovo strumento', 'Vecchio fondo']);
  });
});

it('when a purchase comes later', () => {
  expect(describePurchaseNote({ kind: 'later', month: '2027-02' }, '2026-12')).toBe('da febbraio');
  expect(describePurchaseNote({ kind: 'later', month: '2027-12' }, '2026-12')).toBe('da dicembre 2027');
  expect(describePurchaseNote({ kind: 'unpriced' }, '2026-12')).toBe('senza prezzo');
  expect(describePurchaseNote({ kind: 'now', quantity: 1, amountEur: 1 }, '2026-12')).toBeNull();
});

describe('«Cosa cambia»', () => {
  type Classes = Record<string, [pct: number, target: number, out?: boolean]>;
  const point = (index: number, classes: Classes): ClassTrajectoryPoint => ({
    index, month: 'baseline', source: 'projected',
    byClass: Object.fromEntries(Object.entries(classes).map(([k, [currentPct, targetPct, out]]) => [k, { currentPct, targetPct, driftPp: currentPct - targetPct, outOfBand: !!out }])),
  });
  const previewOf = (amounts: number[], ...points: ClassTrajectoryPoint[]) =>
    ({ schedule: { installments: [{ index: 1, month: '2026-12', carryInEur: {}, lines: amounts.map((plannedAmountEur) => ({ plannedAmountEur })) }] }, trajectory: points }) as unknown as DraftPreview;
  const today = point(0, { equity: [80, 70, true], bonds: [20, 20], crypto: [0, 0] });
  const now = previewOf([300, 100], today, point(1, { equity: [78, 70, true], bonds: [18, 20], commodity: [4, 10, true] }));
  const after = previewOf([500], today, point(1, { equity: [72, 70], bonds: [19, 20], commodity: [9, 10] }));

  it('a running plan: its end now and after', () => {
    const change = summarizePlanChange(now, after);
    expect([change.installmentBeforeEur, change.installmentAfterEur]).toEqual([400, 500]);
    expect([change.inBandBefore, change.inBandAfter]).toEqual([{ inBand: 1, total: 3 }, { inBand: 3, total: 3 }]);
    expect(change.classes.map((c) => c.assetClass)).toEqual(['equity', 'bonds', 'commodity']);
    expect(change.classes[0]).toEqual({ assetClass: 'equity', targetPct: 70, before: { pct: 78, outOfBand: true }, after: { pct: 72, outOfBand: false } });
  });

  it('a new plan: today and its end', () => {
    const change = summarizePlanChange(null, after);
    expect(change.installmentBeforeEur).toBeNull();
    expect(change.classes[0].before).toEqual({ pct: 80, outOfBand: true });
    // Not held today: nothing on the left.
    expect(change.classes[2].before).toBeNull();
  });

  it('a class with no target never counts, however much it weighs', () => {
    expect(countInBand(point(0, { equity: [90, 90], crypto: [10, 0, true] }), ['equity'])).toEqual({ inBand: 1, total: 1 });
  });

  it('N2: a new plan under a fixed cash target: the two columns count the same classes', () => {
    // 9.000 € of cash under 10.000: no target for the others today. At the end 12.000 €: 83,33 · 8,33 · 8,33.
    const start = point(0, { cash: [100, 111.11, true], equity: [0, 0], bonds: [0, 0] });
    const change = summarizePlanChange(null, previewOf([2000], start, point(1, { cash: [83.33, 83.33], equity: [16.67, 8.33, true], bonds: [0, 8.33, true] })));
    expect([change.inBandBefore, change.inBandAfter]).toEqual([{ inBand: 2, total: 3 }, { inBand: 1, total: 3 }]);
  });

  it('N2: a model that buys nothing: the classes the plan of now gives a target to stay in the count', () => {
    // The plan spends 2.000 € (11.000 €: 90,91 · 4,55 · 4,55), the model cannot buy one share (9.000 € of cash alone).
    const start = point(0, { cash: [100, 111.11, true], equity: [0, 0], bonds: [0, 0] });
    const running = previewOf([2000], start, point(1, { cash: [81.82, 90.91, true], equity: [18.18, 4.55, true], bonds: [0, 4.55, true] }));
    const change = summarizePlanChange(running, previewOf([0], start, point(1, { cash: [100, 111.11, true], equity: [0, 0], bonds: [0, 0] })));
    expect([change.inBandBefore, change.inBandAfter]).toEqual([{ inBand: 0, total: 3 }, { inBand: 2, total: 3 }]);
  });

  it('the money, its parts and what is taken off first', () => {
    const money = (parts: Partial<UsableLiquidity>) =>
      flat(describeMoneyToInvest({ sourceCashEur: 0, availableNowEur: 0, disposalProceedsEur: 0, inflowTotalEur: 0, inflowMonths: 0, committedEur: 0, installments: 1, L: 0, belowReserve: false, reserveGapEur: 0, ...parts }));
    expect(money({ L: 60000, availableNowEur: 34000, disposalProceedsEur: 2000, inflowTotalEur: 24000 })).toBe('Da investire 60.000 €: 34.000 dai conti, 2.000 dalle vendite, 24.000 dalle entrate.');
    expect(money({ L: 100, inflowTotalEur: 200, reserveGapEur: 100 })).toBe('Da investire 100 €: 200 dalle entrate, meno 100 per completare la riserva.');
    expect(money({ L: 100, availableNowEur: 300, committedEur: 200 })).toBe('Da investire 100 €: 300 dai conti, meno 200 per acquisti già in sospeso.');
    expect(money({})).toBe('Da investire 0 €.');
  });

  it('the leverage, only where there is one', () => {
    expect(describeFinalLeverage(1.27, 1.3)).toBe('Leva a fine piano 1,27×, target 1,30×.');
    expect(describeFinalLeverage(1, 1)).toBe('');
  });
});
