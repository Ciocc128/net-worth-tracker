/**
 * The live calendar (doc/accumulo-semplice/README.md § 5.7): the reference cases, by their number there.
 *
 * Base: A at 250 €, B at 30 €, weights 60/40, cash 1.200 €, no reserve, no inflow, 4 months. At activation
 * T = 720 (A) and 480 (B); calendar B4 · A1+B4 · A1+B4 · B4; carries of A 0, 180, 110, 40; residual 220 €.
 * Every expected figure is worked out by hand in the dossier.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase/config', () => ({ db: {}, auth: {} }));
import type { Asset, AssetAllocationTarget } from '@/types/assets';
import type { AssetTransaction } from '@/types/assetTransactions';
import type { AccumulationPlan, Installment, InstallmentLine, PlanDisposal } from '@/types/accumulationPlan';
import {
  computeAvailability,
  consecutiveSlots,
  projectPlanOutcome,
  resolvePositionStates,
  projectClassTrajectory,
  scheduleInstallments,
  selectRewritableInstallments,
  type AllocationCompare,
  type PlanDeps,
} from '@/lib/utils/accumulationPlanUtils';
import { buildCurrentPreview, buildRevisedPlan, buildRevisionPreview, moveCarries, resolveLivePlan, type LivePlanInput } from '@/lib/utils/accumulationLivePlan';
import { compareAllocations } from '@/lib/services/assetAllocationService';
import { disposalLineKey } from '@/lib/utils/accumulationPlanMatching';
import { summarizeInstallment } from '@/lib/utils/accumuloSummary';
import { captureLineWrite } from '@/lib/utils/accumulationPlanWrites';
import { planLineActionSchema, planLinkSchema } from '@/lib/server/validation';

const deps: PlanDeps = { valueOf: (a) => a.quantity * a.currentPrice, priceOf: (a) => a.currentPrice };

function asset(id: string, quantity: number, currentPrice: number, assetClass: Asset['assetClass'] = 'equity'): Asset {
  return {
    id, userId: 'u1', ticker: id, name: id, type: assetClass === 'cash' ? 'cash' : 'etf', assetClass, currency: 'EUR',
    quantity, currentPrice, lastPriceUpdate: new Date('2026-11-15'), createdAt: new Date('2026-01-01'), updatedAt: new Date('2026-01-01'),
  } as Asset;
}
const cash = (value: number) => asset('conto', value, 1, 'cash');
const byId = (...assets: Asset[]) => new Map(assets.map((a) => [a.id, a]));

const PRICE: Record<string, number> = { A: 250, B: 30 };
const line = (id: string, plannedQuantity: number, extra: Partial<InstallmentLine> = {}): InstallmentLine => ({
  positionId: `p${id}`, assetId: id, plannedQuantity, priceEurAtPlan: PRICE[id] ?? 100, plannedAmountEur: plannedQuantity * (PRICE[id] ?? 100), status: 'planned', ...extra,
});
const executedX = (quantity: number) => line('X', quantity, { status: 'executed', executedQuantity: quantity, executedAmountEur: quantity * 100 });
const executed = (id: string, quantity: number): InstallmentLine =>
  line(id, quantity, { status: 'executed', executedQuantity: quantity, executedAmountEur: quantity * (PRICE[id] ?? 100) });

/** The base plan as saved at activation, October 2026; installment 1 executed unless `first` says otherwise. */
function basePlan(overrides: Partial<AccumulationPlan> = {}, first: InstallmentLine[] = [executed('B', 4)]): AccumulationPlan {
  const months = ['2026-10', '2026-11', '2026-12', '2027-01'];
  const lines = [first, [line('A', 1), line('B', 4)], [line('A', 1), line('B', 4)], [line('B', 4)]];
  const carryOfA = [0, 180, 110, 40];
  return {
    id: 'plan', userId: 'u1', name: 'Piano', status: 'active', startMonth: '2026-10', months: 4,
    liquidity: { sourceCashAssetIds: ['conto'], reserveEur: 0, monthlyInflowEur: 0 },
    positions: [
      { id: 'pA', label: 'A', targetPercentage: 60, memberAssetIds: ['A'], buyAssetId: 'A' },
      { id: 'pB', label: 'B', targetPercentage: 40, memberAssetIds: ['B'], buyAssetId: 'B' },
    ],
    disposals: [],
    installments: months.map((month, i): Installment => ({ index: i + 1, month, lines: lines[i], carryInEur: { pA: carryOfA[i], pB: 0 } })),
    residualEur: 220,
    createdAt: new Date('2026-10-01'), updatedAt: new Date('2026-10-01'), activatedAt: new Date('2026-10-01'),
    ...overrides,
  };
}

/** One position at 100 €, all the weight, with an empty calendar of `months` from November 2026. */
function onePosition(months: number, liquidity: { reserveEur?: number; monthlyInflowEur?: number } = {}, disposals: PlanDisposal[] = []): AccumulationPlan {
  return basePlan({
    startMonth: '2026-11', months, disposals, residualEur: 0,
    liquidity: { sourceCashAssetIds: ['conto'], reserveEur: 0, monthlyInflowEur: 0, ...liquidity },
    positions: [{ id: 'pX', label: 'X', targetPercentage: 100, memberAssetIds: ['X'], buyAssetId: 'X' }],
    installments: consecutiveSlots('2026-11', months).map((slot) => ({ ...slot, lines: [], carryInEur: {} })),
  });
}

function buy(id: string, assetId: string, quantity: number, priceEur: number, extra: Partial<AssetTransaction> = {}): AssetTransaction {
  const date = new Date('2026-11-10T12:00:00Z');
  return { id, userId: 'u1', assetId, type: 'buy', date, quantity, pricePerUnit: priceEur, priceEur, linkedCashAssetId: 'conto', createdAt: date, updatedAt: date, ...extra };
}

const NOVEMBER = new Date('2026-11-15T12:00:00Z');
const live = (plan: AccumulationPlan, assets: Asset[], extra: Partial<LivePlanInput> = {}) =>
  resolveLivePlan({ plan, transactions: [], assetsById: byId(...assets), deps, today: NOVEMBER, ready: true, ...extra });
/** «A1 B4» for one installment. */
const bought = (plan: AccumulationPlan, index: number) =>
  plan.installments.find((i) => i.index === index)!.lines.map((l) => `${l.assetId}${l.plannedQuantity}`).sort().join(' ');
const shares = (plan: AccumulationPlan) => plan.installments.map((i) => i.lines.reduce((sum, l) => sum + l.plannedQuantity, 0));

describe('activation: the reference calendar', () => {
  it('B4 · A1+B4 · A1+B4 · B4, carries of A 0, 180, 110, 40, residual 220', () => {
    const plan = basePlan();
    const assetsById = byId(asset('A', 0, 250), asset('B', 0, 30), cash(1200));
    const schedule = scheduleInstallments({
      states: resolvePositionStates(plan.positions, assetsById, deps),
      slots: consecutiveSlots('2026-10', 4),
      availability: computeAvailability({ sourceCashEur: 1200, liquidity: plan.liquidity, disposals: [], committed: [], assetsById, deps, currentIndex: 1, lastIndex: 4 }),
    });
    const built = { ...plan, installments: schedule.installments };
    expect([1, 2, 3, 4].map((i) => bought(built, i))).toEqual(['B4', 'A1 B4', 'A1 B4', 'B4']);
    schedule.installments.forEach((i, n) => expect(i.carryInEur.pA).toBeCloseTo([0, 180, 110, 40][n], 9));
    expect(schedule.residualEur).toBeCloseTo(220, 9);
    expect(schedule.totals.pA).toBeCloseTo(720, 9);
  });
});

describe('the open installment keeps the money left over by the earlier ones', () => {
  it('case 1: nothing changed → the installment is the saved one, 370 €', () => {
    const plan = basePlan();
    const result = live(plan, [asset('A', 0, 250), asset('B', 4, 30), cash(1080)]);
    expect([2, 3, 4].map((i) => bought(result.plan, i))).toEqual(['A1 B4', 'A1 B4', 'B4']);
    expect(result.plan.residualEur).toBeCloseTo(220, 9);
    expect(result.rewritableIndexes).toEqual([2, 3, 4]);
    expect(result.plan.installments[0]).toBe(plan.installments[0]);
  });

  it('case 2: A falls to 200 € → A1 + B4 = 320 €, and 160 € carried for A', () => {
    const { plan } = live(basePlan(), [asset('A', 0, 200), asset('B', 4, 30), cash(1080)]);
    expect(bought(plan, 2)).toBe('A1 B4');
    expect(plan.installments[1].lines.reduce((sum, l) => sum + l.plannedAmountEur, 0)).toBeCloseTo(320, 9);
    expect(plan.installments[2].carryInEur.pA).toBeCloseTo(160, 9);
  });

  it('case 3: installment 1 never done → November unchanged, October late and intact', () => {
    const result = live(basePlan({}, [line('B', 4)]), [asset('A', 0, 250), asset('B', 0, 30), cash(1200)]);
    expect(bought(result.plan, 2)).toBe('A1 B4');
    expect(bought(result.plan, 1)).toBe('B4');
    expect(result.lineStates['1:pB']).toBe('late');
    expect(result.shortfallEur).toBe(0);
  });

  it('case 4: A bought and to confirm → same installment, A «da confermare»', () => {
    const result = live(basePlan(), [asset('A', 1, 250), asset('B', 4, 30), cash(830)], { transactions: [buy('t1', 'A', 1, 250)] });
    expect(bought(result.plan, 2)).toBe('A1 B4');
    expect(result.lineStates).toMatchObject({ '2:pA': 'toConfirm', '2:pB': 'todo' });
    expect([3, 4].map((i) => bought(result.plan, i))).toEqual(['A1 B4', 'B4']);
    // What projections read counts the purchase once: only B is still to do.
    expect(result.settled.installments[1].lines.map((l) => [l.assetId, l.status])).toEqual([['A', 'executed'], ['B', 'planned']]);
  });

  it('case 4 with a commission debited to the source account: the installment does not move', () => {
    const result = live(basePlan(), [asset('A', 1, 250), asset('B', 4, 30), cash(820)], { transactions: [buy('t1', 'A', 1, 250, { fees: 10 })] });
    expect(bought(result.plan, 2)).toBe('A1 B4');
  });

  it('a proposal the reader ignored is an ordinary purchase, not the line’s', () => {
    const result = live(basePlan(), [asset('A', 1, 250), asset('B', 4, 30), cash(830)], { transactions: [buy('t1', 'A', 1, 250)], ignored: new Set(['2:pA']) });
    expect(result.matches).toEqual([]);
    // d(A) = 720 − 250 = 470, carry 180, (830 − 180) split 290 : 360, a third a month: 180 + 96,67 = 276,67 → A1.
    expect(result.lineStates['2:pA']).toBe('todo');
  });

  it('a purchase of something the month does not buy stays in the portfolio', () => {
    // January buys B alone; A bought in January belongs to no line.
    const january = new Date('2027-01-15T12:00:00Z');
    const plan = basePlan();
    plan.installments[1].lines = [executed('A', 1), executed('B', 4)];
    plan.installments[2].lines = [executed('A', 1), executed('B', 4)];
    const trade = buy('t1', 'A', 1, 100, { date: january });
    const result = resolveLivePlan({ plan, transactions: [trade], assetsById: byId(asset('A', 3, 250), asset('B', 12, 30), cash(90)), deps, today: january, ready: true });
    expect(result.matches).toEqual([]);
    expect(bought(result.plan, 4)).toBe('B3');
  });

  it('case 5: A of installment 2 skipped → its money comes back, the skipped line leaves the outcome', () => {
    const plan = basePlan();
    plan.installments[1].lines = [line('A', 1, { status: 'skipped' }), executed('B', 4)];
    const assets = [asset('A', 0, 250), asset('B', 8, 30), cash(960)];
    const result = live(plan, assets);
    expect(result.rewritableIndexes).toEqual([3, 4]);
    expect([3, 4].map((i) => bought(result.plan, i))).toEqual(['A1 B4', 'A1 B4']);
    expect(result.plan.residualEur).toBeCloseTo(220, 9);
    const states = resolvePositionStates(plan.positions, byId(...assets), deps);
    const outcome = projectPlanOutcome(states, result.settled.installments, 220, byId(...assets), plan.positions, plan.disposals, deps);
    // Only installments 3 and 4 add shares: A 2 × 250, B 8 × 30 + 8 × 30.
    expect(outcome.positions.map((p) => p.finalValueEur)).toEqual([500, 480]);
  });

  it('case 8: a position above its weight does not move the calendar', () => {
    const position = (id: string, targetPercentage: number) => ({ id: `p${id}`, label: id, targetPercentage, memberAssetIds: [id], buyAssetId: id });
    const plan = basePlan({
      startMonth: '2026-10', months: 2,
      positions: [position('U', 60), position('V', 20), position('W', 20)],
      installments: [
        { index: 1, month: '2026-10', lines: [{ ...executed('W', 10), executedAmountEur: 50 }], carryInEur: {} },
        { index: 2, month: '2026-11', lines: [line('V', 1), line('W', 10)], carryInEur: { pU: 0, pV: 50, pW: 0 } },
      ],
    });
    const { plan: result } = live(plan, [asset('U', 8, 100), asset('V', 0, 100), asset('W', 10, 5), cash(150)]);
    expect(bought(result, 2)).toBe('V1 W10');
    expect(result.residualEur).toBeCloseTo(0, 9);
  });
});

describe('what the plan may spend, month by month', () => {
  const X = asset('X', 0, 100);

  it('case 9: the reserve caps this month → 0 then 2 shares, 50 € left', () => {
    const { plan } = live(onePosition(2, { reserveEur: 300, monthlyInflowEur: 200 }), [X, cash(350)]);
    expect(shares(plan)).toEqual([0, 2]);
    expect(plan.residualEur).toBeCloseTo(50, 9);
  });

  it('case 11: the last month does not count its own inflow', () => {
    const { plan } = live(onePosition(1, { reserveEur: 100, monthlyInflowEur: 100 }), [X, cash(150)]);
    expect(shares(plan)).toEqual([0]);
    expect(plan.residualEur).toBeCloseTo(50, 9);
  });

  it('case 12: a sale planned for the third month pays for the third month', () => {
    const sale: PlanDisposal = { assetId: 'S', monthIndex: 3, estimatedProceedsEur: 600, status: 'planned' };
    const { plan } = live(onePosition(3, {}, [sale]), [X, asset('S', 6, 100), cash(0)]);
    expect(shares(plan)).toEqual([0, 0, 6]);
  });

  it('case 13: a sale in the ledger, still to confirm, is counted once', () => {
    const sale: PlanDisposal = { assetId: 'X', quantity: 3, estimatedProceedsEur: 300, status: 'planned' };
    const trade = buy('t1', 'X', 3, 100, { type: 'sell' });
    const result = live(onePosition(1, {}, [sale]), [asset('X', 7, 100), cash(300)], { transactions: [trade] });
    expect(result.lineStates['disposal:X']).toBe('toConfirm');
    // 300 € available (not 600), position 7 shares (not 4): three shares.
    expect(shares(result.plan)).toEqual([3]);
    expect(result.settled.disposals[0].status).toBe('executed');
    const [state] = resolvePositionStates(result.settled.positions, byId(asset('X', 7, 100), cash(300)), deps, result.settled.disposals);
    expect(state.currentValueEur).toBe(700);
  });

  it('review D1: a sale dated the activation day finances the plan once, by when it was recorded', () => {
    // Movimenti dates a trade at the start of its day; the plan starts at 13:00. 8 shares left, 2 × 100 € on the account.
    const saleOf = (createdAt: string) => buy('t1', 'X', 2, 100, { type: 'sell', date: new Date('2026-11-15T00:00:00Z'), createdAt: new Date(createdAt) });
    const plan = { ...onePosition(1, {}, [{ assetId: 'X', quantity: 2, estimatedProceedsEur: 200, status: 'planned' }]), activatedAt: new Date('2026-11-15T13:00:00Z') };
    const read = (createdAt: string) => live(plan, [asset('X', 8, 100), cash(200)], { transactions: [saleOf(createdAt)], today: new Date('2026-11-15T16:00:00Z') });
    const after = read('2026-11-15T14:00:00Z');
    expect(after.lineStates['disposal:X']).toBe('toConfirm');
    expect(shares(after.plan)).toEqual([2]);
    // Recorded before the activation it is another sale: the plan's own is still to do, 200 + 200 €.
    const before = read('2026-11-15T10:00:00Z');
    expect(before.lineStates['disposal:X']).toBe('todo');
    expect(shares(before.plan)).toEqual([4]);
  });

  it('review D2: a late share saved at 100 € and worth 200 € costs 200 € everywhere', () => {
    const plan = onePosition(2);
    plan.startMonth = '2026-10';
    plan.installments = [{ index: 1, month: '2026-10', lines: [line('X', 1)], carryInEur: {} }, { index: 2, month: '2026-11', lines: [], carryInEur: {} }];
    const assets = [asset('X', 0, 200), cash(400)];
    const { plan: read, settled } = live(plan, assets);
    // 400 − 200 owed = 200 → one more share: 2 shares, 400 €, nothing left.
    expect(shares(read)).toEqual([1, 1]);
    expect(read.installments[0].lines[0].plannedAmountEur).toBe(200);
    const outcome = projectPlanOutcome(resolvePositionStates(plan.positions, byId(...assets), deps), settled.installments, settled.residualEur!, byId(...assets), plan.positions, plan.disposals, deps);
    expect(outcome.positions[0].finalValueEur).toBe(400);
    // The same on the stored plan, whose late line still says 100 €.
    expect(projectPlanOutcome(resolvePositionStates(plan.positions, byId(...assets), deps), plan.installments, 0, byId(...assets), plan.positions, plan.disposals, deps).positions[0].finalValueEur).toBe(200);
    const seen: Record<string, number>[] = [];
    const compare = ((list: Asset[]) => {
      seen.push(Object.fromEntries(list.map((a) => [a.id, deps.valueOf(a)])));
      return { byAssetClass: {} };
    }) as unknown as AllocationCompare;
    for (const installments of [settled.installments, [plan.installments[0], settled.installments[1]]]) {
      seen.length = 0;
      projectClassTrajectory({ plan: { ...settled, installments }, allAssets: assets, installments, targets: {} as AssetAllocationTarget, band: { type: 'fixed', pp: 5 }, compare, currentIndex: 2 });
      expect(seen[seen.length - 1]).toEqual({ X: 400, conto: 0 });
    }
  });

  it('review D3: an unpriced purchase already in the ledger does not commit its money again', () => {
    const position = (id: string) => ({ id: `p${id}`, label: id, targetPercentage: 50, memberAssetIds: [id], buyAssetId: id });
    const plan = basePlan({
      startMonth: '2026-11', months: 2, positions: [position('X'), position('Y')],
      installments: [
        { index: 1, month: '2026-11', lines: [line('X', 1)], carryInEur: {} },
        { index: 2, month: '2026-12', lines: [], carryInEur: {} },
      ],
    });
    const result = live(plan, [asset('X', 1, 0), asset('Y', 0, 100), cash(100)], { transactions: [buy('t1', 'X', 1, 100)] });
    expect(result.lineStates['1:pX']).toBe('toConfirm');
    const ofY = result.plan.installments.flatMap((i) => i.lines).filter((l) => l.assetId === 'Y').reduce((sum, l) => sum + l.plannedQuantity, 0);
    expect(ofY).toBe(1);
  });

  it('review D5: the last installment bought in part leaves the real money, to confirm or confirmed', () => {
    const plan = onePosition(1);
    plan.installments[0].lines = [line('X', 3)];
    const toConfirm = live(plan, [asset('X', 1, 100), cash(200)], { transactions: [buy('t1', 'X', 1, 100)] });
    expect(toConfirm.lineStates['1:pX']).toBe('toConfirm');
    expect(toConfirm.settled.residualEur).toBe(200);
    plan.installments[0].lines = [line('X', 3, { status: 'executed', executedQuantity: 1, executedAmountEur: 100, transactionIds: ['t1'] })];
    plan.residualEur = 0;
    const confirmed = live(plan, [asset('X', 1, 100), cash(200)], { transactions: [buy('t1', 'X', 1, 100)] });
    expect(confirmed.rewritableIndexes).toEqual([]);
    expect(confirmed.settled.residualEur).toBe(200);
  });

  it('review B1: a price in cents leaves a carry of nothing, and the calendar passes the server’s schemas', () => {
    // 600,06 € over two months at 100,01 €: 3 shares and 300,03 € each, to the cent.
    const plan = onePosition(2);
    const result = live(plan, [asset('X', 0, 100.01), cash(600.06)]);
    expect(shares(result.plan)).toEqual([3, 3]);
    for (const installment of result.plan.installments) expect(installment.carryInEur.pX).toBeGreaterThanOrEqual(0);
    const write = JSON.parse(JSON.stringify(captureLineWrite(result, { kind: 'installment', index: 1, positionId: 'pX' })));
    expect(planLinkSchema.safeParse({ planId: 'plan', ...write }).success).toBe(true);
    const trade = { id: 't1', assetId: 'X', type: 'buy', date: '2026-11-10T00:00:00.000Z', quantity: 3, priceEur: 100.01 };
    expect(planLineActionSchema.safeParse({ action: 'confirm', ...write, trades: [trade] }).success).toBe(true);
  });

  it('case 21: under the reserve the inflow rebuilds it first', () => {
    expect(shares(live(onePosition(2, { reserveEur: 300, monthlyInflowEur: 200 }), [X, cash(200)]).plan)).toEqual([0, 1]);
  });

  it('case 22: a later sale rebuilds the reserve first', () => {
    const sale: PlanDisposal = { assetId: 'S', monthIndex: 2, estimatedProceedsEur: 200, status: 'planned' };
    expect(shares(live(onePosition(2, { reserveEur: 300 }, [sale]), [X, asset('S', 2, 100), cash(200)]).plan)).toEqual([0, 1]);
  });

  it('case 23: money owed by a later, already worked month is not spent today', () => {
    const plan = onePosition(2);
    plan.installments[1].lines = [{ ...line('X', 2) }, { ...line('X', 1), positionId: 'gone', status: 'skipped' }];
    const result = live(plan, [X, cash(300)]);
    expect(result.rewritableIndexes).toEqual([1]);
    expect(shares(result.plan)[0]).toBe(1);
  });

  it('late lines the cash cannot pay for: nothing is bought and the gap is said', () => {
    const result = live(basePlan({}, [line('B', 4)]), [asset('A', 0, 250), asset('B', 0, 30), cash(100)]);
    expect([2, 3, 4].map((i) => bought(result.plan, i))).toEqual(['', '', '']);
    expect(result.shortfallEur).toBeCloseTo(20, 9);
  });
});

describe('which installments follow today’s prices', () => {
  it('none after the last month: the saved shares stand, read at today’s price', () => {
    const plan = basePlan();
    const result = resolveLivePlan({ plan, transactions: [], assetsById: byId(asset('A', 0, 500), asset('B', 4, 30), cash(1080)), deps, today: new Date('2027-03-10T12:00:00Z'), ready: true });
    expect(result.rewritableIndexes).toEqual([]);
    expect([2, 3, 4].map((i) => bought(result.plan, i))).toEqual(['A1 B4', 'A1 B4', 'B4']);
    // A went from 250 to 500 €: 500 + 4 × 30.
    expect(result.plan.installments[1].lines.map((l) => l.plannedAmountEur)).toEqual([500, 120]);
  });

  it('before the start the first installment is already live, and no inflow has arrived for it', () => {
    const plan = basePlan({}, [line('B', 4)]);
    expect(selectRewritableInstallments(plan, 0).map((i) => i.index)).toEqual([1, 2, 3, 4]);
    // One share affordable today, 100 € more only for the second month.
    const early = live(onePosition(2, { monthlyInflowEur: 100 }), [asset('X', 0, 100), cash(100)], { today: new Date('2026-10-15T12:00:00Z') });
    expect(shares(early.plan)).toEqual([1, 1]);
  });

  it('while the ledger loads: the saved figures, not live', () => {
    const plan = basePlan();
    const result = live(plan, [asset('A', 0, 500), asset('B', 4, 30), cash(1080)], { ready: false });
    expect(result.live).toBe(false);
    expect(result.plan).toBe(plan);
  });

  it('without its price A keeps its saved lines, their money set aside once', () => {
    const { plan } = live(basePlan(), [asset('A', 0, 0), asset('B', 4, 30), cash(1080)]);
    // 1080 − 500 for A = 580 for B, of 1080 + 120 = 1200: 580 / 3 = 193,33 → B6, carry 13,33.
    expect(bought(plan, 2)).toBe('A1 B6');
    expect(bought(plan, 3)).toBe('A1 B6');
    expect(plan.installments[2].carryInEur.pA).toBe(110);
  });

  it('a plan saved before this change (no carry, a dismissed proposal, no revision) opens as it is', () => {
    const plan = basePlan();
    plan.installments = plan.installments.map((i) => ({ ...i, carryInEur: undefined as never, recalibrationDismissed: { quantities: { pA: 0 } } }));
    // No carry: d(A) = 720, 720 / 3 = 240 → no share this month, B4.
    expect(bought(live(plan, [asset('A', 0, 250), asset('B', 4, 30), cash(1080)]).plan, 2)).toBe('B4');
  });
});

describe('«Rivedi il piano» on the same calculation', () => {
  const assets = [asset('A', 0, 250), asset('B', 4, 30), cash(1080)];
  const context = { assetsById: byId(...assets), deps, today: NOVEMBER, transactions: [] };
  const same = (plan: AccumulationPlan, remainingMonths: number) => ({ monthlyInflowEur: 0, reserveEur: 0, remainingMonths, positions: plan.positions, disposals: [] });

  it('nothing changed: the revision is the live calendar', () => {
    const plan = basePlan();
    const result = buildRevisedPlan(plan, same(plan, 3), context);
    expect(result.ok && result.plan.installments).toEqual(live(plan, assets).plan.installments);
  });

  it('case 10: two months left instead of three → A1 + B6 twice, residual 220', () => {
    const plan = basePlan();
    const result = buildRevisedPlan(plan, same(plan, 2), context);
    if (!result.ok) throw new Error(result.issue);
    expect([2, 3].map((i) => bought(result.plan, i))).toEqual(['A1 B6', 'A1 B6']);
    expect(result.plan.residualEur).toBeCloseTo(220, 9);
    expect(result.plan.months).toBe(3);
  });

  it('case 15: an intact past month and a worked current one stay; the rewrite starts after them', () => {
    const plan = basePlan();
    plan.installments[2].lines = [executed('A', 1), line('B', 4)];
    const december = new Date('2026-12-15T12:00:00Z');
    const result = buildRevisedPlan(plan, same(plan, 1), { ...context, today: december });
    if (!result.ok) throw new Error(result.issue);
    expect(result.firstIndex).toBe(4);
    expect(result.plan.installments.slice(0, 3)).toEqual(plan.installments.slice(0, 3));
  });

  it('a revision writes the late lines as they were saved, not at today’s price', () => {
    const plan = basePlan();
    const december = new Date('2026-12-15T12:00:00Z');
    const result = buildRevisedPlan(plan, same(plan, 2), { ...context, assetsById: byId(asset('A', 0, 500), asset('B', 4, 30), cash(1080)), today: december });
    if (!result.ok) throw new Error(result.issue);
    expect(result.plan.installments.slice(0, 2)).toEqual(plan.installments.slice(0, 2));
  });

  describe('review D4: what the dialog prints is what the calendar spends', () => {
    const revise = (plan: AccumulationPlan, list: Asset[], remainingMonths: number, today = NOVEMBER) => {
      const { monthlyInflowEur, reserveEur } = plan.liquidity;
      const result = buildRevisedPlan(plan, { monthlyInflowEur, reserveEur, remainingMonths, positions: plan.positions, disposals: [] }, { assetsById: byId(...list), deps, today, transactions: [] });
      if (!result.ok) throw new Error(result.issue);
      return result;
    };

    it('the current month is worked, no cash, one installment left, inflow 200 € → 200 €, two shares', () => {
      const plan = onePosition(2, { monthlyInflowEur: 200 });
      plan.installments[0].lines = [executedX(1)];
      const { liquidity, purchases } = revise(plan, [asset('X', 1, 100), cash(0)], 1);
      expect(liquidity).toMatchObject({ L: 200, inflowMonths: 1, inflowTotalEur: 200, committedEur: 0, installments: 1 });
      expect(purchases).toEqual({ pX: { amountEur: 200, quantity: 2 } });
    });

    it('case 23: 300 € less 200 € owed by a later month → 100 €, one share', () => {
      const plan = onePosition(2);
      plan.installments[1].lines = [line('X', 2), { ...line('X', 1), positionId: 'gone', status: 'skipped' }];
      const { liquidity, purchases } = revise(plan, [asset('X', 0, 100), cash(300)], 2);
      expect(liquidity).toMatchObject({ L: 100, committedEur: 200, installments: 1 });
      expect(purchases).toEqual({ pX: { amountEur: 100, quantity: 1 } });
    });

    const previewOf = (plan: AccumulationPlan, list: Asset[], transactions: AssetTransaction[] = []) => {
      const { monthlyInflowEur, reserveEur } = plan.liquidity;
      const compare = (() => ({ byAssetClass: {} })) as unknown as AllocationCompare;
      const result = buildRevisionPreview(
        plan,
        { monthlyInflowEur, reserveEur, remainingMonths: 2, positions: plan.positions, disposals: [] },
        { assetsById: byId(...list), allAssets: list, deps, today: NOVEMBER, transactions, targets: {} as AssetAllocationTarget, band: { type: 'fixed', pp: 5 }, compare }
      );
      if (!result.ok) throw new Error(result.issue);
      return result.preview;
    };
    const position = (id: string, targetPercentage: number) => ({ id: `p${id}`, label: id, targetPercentage, memberAssetIds: [id], buyAssetId: id });

    it('re-check: a later worked month is previewed at today’s price, without its skipped line', () => {
      // X 100 € today; month 2 owes two shares saved at 50 € and skipped Y for 50 €. 300 − 200 = 100 € this month.
      const plan = basePlan({
        startMonth: '2026-11', months: 2, positions: [position('X', 90), position('Y', 10)],
        installments: [
          { index: 1, month: '2026-11', lines: [], carryInEur: {} },
          { index: 2, month: '2026-12', lines: [{ ...line('X', 2), priceEurAtPlan: 50, plannedAmountEur: 100 }, line('Y', 1, { status: 'skipped', plannedAmountEur: 50 })], carryInEur: {} },
        ],
      });
      const list = [asset('X', 0, 100), asset('Y', 0, 50), cash(300)];
      const amounts = (installments: Installment[]) => installments.map((i) => i.lines.reduce((sum, l) => sum + l.plannedAmountEur, 0));
      const preview = previewOf(plan, list);
      expect(amounts(preview.schedule.installments)).toEqual([100, 200]);
      expect(live(plan, list).plan.installments.map((i) => summarizeInstallment(i).totalEur)).toEqual([100, 200]);
      // An executed line counts what it cost, not what was planned.
      plan.installments[1].lines[1] = line('Y', 1, { status: 'executed', plannedAmountEur: 50, executedQuantity: 1, executedAmountEur: 60 });
      expect(amounts(previewOf(plan, list).schedule.installments)[1]).toBe(260);
    });

    it('re-check: a sale already in Movimenti is not taken off «Oggi» again', () => {
      // X and Y at 800 € after two shares of X were sold for 200 €, still to confirm: 50% and 50%, not 600/800.
      const plan = basePlan({
        startMonth: '2026-11', months: 2, positions: [position('X', 50), position('Y', 50)],
        disposals: [{ assetId: 'X', quantity: 2, estimatedProceedsEur: 200, status: 'planned' }],
        installments: consecutiveSlots('2026-11', 2).map((slot) => ({ ...slot, lines: [], carryInEur: {} })),
      });
      const { todayStates } = previewOf(plan, [asset('X', 8, 100), asset('Y', 8, 100), cash(200)], [buy('t1', 'X', 2, 100, { type: 'sell' })]);
      expect(todayStates.map((s) => s.currentValueEur)).toEqual([800, 800]);
    });

    it('«Adesso» is the live calendar, and equals «Dopo» when nothing is changed', () => {
      const plan = onePosition(2, { reserveEur: 300, monthlyInflowEur: 200 });
      const list = [asset('X', 0, 100), cash(200)];
      const compare = (() => ({ byAssetClass: {} })) as unknown as AllocationCompare;
      const now = buildCurrentPreview(plan, {
        assetsById: byId(...list), allAssets: list, deps, today: NOVEMBER, transactions: [], targets: {} as AssetAllocationTarget, band: { type: 'fixed', pp: 5 }, compare,
      });
      // Case 21: no share this month, one in the next.
      expect(now?.schedule.installments.map((i) => i.lines.reduce((sum, l) => sum + l.plannedQuantity, 0))).toEqual([0, 1]);
      expect(now).toEqual(previewOf(plan, list));
    });

    it('«Adesso» equals «Dopo» also with a sale and a purchase still to confirm, and with real classes', () => {
      const plan = basePlan({
        startMonth: '2026-11', months: 2, positions: [position('X', 50), position('Y', 50)],
        disposals: [{ assetId: 'X', quantity: 2, estimatedProceedsEur: 200, status: 'planned' }],
        installments: consecutiveSlots('2026-11', 2).map((slot) => ({ ...slot, lines: [line('Y', 1)], carryInEur: {} })),
      });
      const list = [asset('X', 8, 100), asset('Y', 7, 100, 'bonds'), cash(600)];
      const ledger = [buy('t1', 'X', 2, 100, { type: 'sell' }), buy('t2', 'Y', 1, 100)];
      const targets = { equity: { targetPercentage: 50 }, bonds: { targetPercentage: 50 } } as unknown as AssetAllocationTarget;
      const shared = { assetsById: byId(...list), allAssets: list, deps, today: NOVEMBER, transactions: ledger, targets, band: { type: 'fixed', pp: 5 } as const, compare: compareAllocations };
      const now = buildCurrentPreview(plan, shared)!;
      const after = buildRevisionPreview(plan, same(plan, 2), shared);
      if (!after.ok) throw new Error(after.issue);
      expect(now).toEqual(after.preview);
      // The ledger and the classes are read, not skipped: the same plan without the two trades prints other figures.
      expect(Object.keys(now.trajectory[0].byClass)).toEqual(expect.arrayContaining(['equity', 'bonds']));
      expect(buildCurrentPreview(plan, { ...shared, transactions: [] })).not.toEqual(now);
    });

    it('cases 21 and 22: under the reserve, 100 € and not the whole inflow or sale', () => {
      expect(revise(onePosition(2, { reserveEur: 300, monthlyInflowEur: 200 }), [asset('X', 0, 100), cash(200)], 2).liquidity).toMatchObject({ L: 100, availableNowEur: 0, inflowTotalEur: 200, reserveGapEur: 100 });
      const sale: PlanDisposal = { assetId: 'S', monthIndex: 2, estimatedProceedsEur: 200, status: 'planned' };
      expect(revise(onePosition(2, { reserveEur: 300 }, [sale]), [asset('X', 0, 100), asset('S', 2, 100), cash(200)], 2).liquidity.L).toBe(100);
    });
  });

  describe('review of SP3: the saved sales', () => {
    const position = (id: string, targetPercentage: number) => ({ id: `p${id}`, label: id, targetPercentage, memberAssetIds: [id], buyAssetId: id });
    /** X and Y, half each, three months from November; 5 shares of X to sell in month 3. */
    const selling = (disposal: Partial<PlanDisposal> = {}) =>
      basePlan({
        startMonth: '2026-11', months: 3, positions: [position('X', 50), position('Y', 50)],
        disposals: [{ assetId: 'X', quantity: 5, monthIndex: 3, estimatedProceedsEur: 500, status: 'planned', ...disposal }],
        installments: consecutiveSlots('2026-11', 3).map((slot) => ({ ...slot, lines: [], carryInEur: {} })),
      });
    const assetsById = byId(asset('X', 10, 100), asset('Y', 10, 100), cash(0));

    it('B4: a shorter plan refuses a sale left past its end, and takes it once it is moved', () => {
      const plan = selling();
      const shorter = { ...same(plan, 2) };
      expect(buildRevisedPlan(plan, shorter, { ...context, assetsById })).toEqual({ ok: false, issue: 'sale_after_end', assetId: 'X' });
      expect(buildRevisedPlan(plan, { ...shorter, movedDisposalMonthIndexes: { X: 2 } }, { ...context, assetsById }).ok).toBe(true);
      expect(buildRevisedPlan(plan, same(plan, 3), { ...context, assetsById }).ok).toBe(true);
    });

    it('D4: a sale already in Movimenti is neither taken off nor moved; turned down, it can be', () => {
      const plan = selling({ quantity: 3, monthIndex: 2, estimatedProceedsEur: 300 });
      const known = { ...context, assetsById, transactions: [buy('t1', 'X', 3, 100, { type: 'sell' })] };
      const refused = { ok: false, issue: 'sale_in_ledger', assetId: 'X' };
      const off = { ...same(plan, 3), removedDisposalAssetIds: ['X'] };
      expect(buildRevisedPlan(plan, off, known)).toEqual(refused);
      expect(buildRevisedPlan(plan, { ...same(plan, 3), movedDisposalMonthIndexes: { X: 3 } }, known)).toEqual(refused);
      expect(buildRevisedPlan(plan, same(plan, 3), known).ok).toBe(true);
      expect(buildRevisedPlan(plan, off, { ...known, ignored: new Set([disposalLineKey('X')]) }).ok).toBe(true);
    });
  });

  it('ending the plan before a worked installment is refused', () => {
    const plan = basePlan();
    plan.installments[3].lines = [executed('B', 4)];
    expect(buildRevisedPlan(plan, same(plan, 2), context)).toEqual({ ok: false, issue: 'worked_installment' });
  });

  it('carries follow the instrument that buys: replaced, merged, split', () => {
    const at = (id: string, memberAssetIds: string[], buyAssetId = memberAssetIds[0]) => ({ id, label: id, targetPercentage: 50, memberAssetIds, buyAssetId });
    const pair = [at('a', ['A']), at('b', ['B'])];
    expect(moveCarries({ a: 180, b: 20 }, pair, [at('new', ['N', 'A']), at('b', ['B'])])).toEqual({ new: 180, b: 20 });
    expect(moveCarries({ a: 180, b: 20 }, pair, [at('a', ['A', 'B'])])).toEqual({ a: 200 });
    expect(moveCarries({ g: 200 }, [at('g', ['A', 'B'])], pair)).toEqual({ a: 200 });
  });
});

describe('invariant: at still prices the live calendar is the saved one', () => {
  /** mulberry32: the same plans on every run. */
  function random(seed: number) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  it('400 random plans: positions above weight, inflows, reserves, money never overspent', () => {
    const next = random(20261228);
    const between = (a: number, b: number) => a + next() * (b - a);
    for (let trial = 0; trial < 400; trial++) {
      const count = 2 + Math.floor(between(0, 4));
      const months = 2 + Math.floor(between(0, 8));
      const raw = Array.from({ length: count }, () => between(1, 10));
      const total = raw.reduce((a, b) => a + b, 0);
      let assets = raw.map((_, i) => asset(`i${i}`, Math.floor(next() < 0.4 ? between(0, 90) : between(0, 9)), Math.round(between(5, 400) * 100) / 100));
      let money = between(500, 20000);
      const reserveEur = next() < 0.4 ? 0 : between(0, 1.5) * money;
      const monthlyInflowEur = next() < 0.5 ? 0 : between(0, 1500);
      let plan = basePlan({
        startMonth: '2026-01', months,
        liquidity: { sourceCashAssetIds: ['conto'], reserveEur, monthlyInflowEur },
        positions: raw.map((w, i) => ({ id: `p${i}`, label: `${i}`, targetPercentage: (w / total) * 100, memberAssetIds: [`i${i}`], buyAssetId: `i${i}` })),
        installments: consecutiveSlots('2026-01', months).map((slot) => ({ ...slot, lines: [], carryInEur: {} })),
      });
      const at = (month: number) =>
        resolveLivePlan({ plan, transactions: [], assetsById: byId(...assets, cash(money)), deps, today: new Date(Date.UTC(2026, month, 15, 12)), ready: true }).plan;
      const saved = at(0);
      plan = saved;
      for (let month = 0; month < months; month++) {
        const now = at(month);
        const quantities = (p: AccumulationPlan) => p.installments.slice(month).map((i) => i.lines.map((l) => [l.assetId, l.plannedQuantity]));
        expect(quantities(now), `trial ${trial}, month ${month}`).toEqual(quantities(saved));
        const spent = now.installments[month].lines.reduce((sum, l) => sum + l.plannedAmountEur, 0);
        expect(spent).toBeLessThanOrEqual(Math.max(0, money - reserveEur) + 1e-6);
        // The month goes as planned: saved, bought, and the inflow arrives.
        plan = { ...now, installments: now.installments.map((i, n) => (n === month ? { ...i, lines: i.lines.map((l) => ({ ...l, status: 'executed' as const })) } : i)) };
        assets = assets.map((a) => ({ ...a, quantity: a.quantity + (now.installments[month].lines.find((l) => l.assetId === a.id)?.plannedQuantity ?? 0) }));
        money += monthlyInflowEur - spent;
      }
    }
  });

  it('200 random plans with sales, late, worked and unpriced lines: the money adds up, counted here on its own', () => {
    const next = random(418);
    const between = (a: number, b: number) => a + next() * (b - a);
    let checked = 0;
    for (let trial = 0; trial < 200; trial++) {
      const count = 2 + Math.floor(between(0, 3));
      const months = 3 + Math.floor(between(0, 5));
      const current = 2;
      const reserveEur = Math.round(between(0, 800));
      const inflow = Math.round(between(0, 500));
      const money = Math.round(between(200, 6000));
      const saleMonth = current + Math.floor(between(0, months - current + 1));
      const unpricedId = next() < 0.3 ? 'i0' : null;
      const assets = Array.from({ length: count }, (_, i) => asset(`i${i}`, Math.floor(between(0, 6)), `i${i}` === unpricedId ? 0 : Math.round(between(10, 300))));
      const lineOf = (i: number, status: InstallmentLine['status']) => ({ ...line(`i${i}`, 1), status });
      const worked = months > 3 && next() < 0.5 ? months - 1 : null;
      const plan = basePlan({
        startMonth: '2026-10', months, disposals: [{ assetId: 'S', monthIndex: saleMonth, estimatedProceedsEur: 500, status: 'planned' }],
        liquidity: { sourceCashAssetIds: ['conto'], reserveEur, monthlyInflowEur: inflow },
        positions: assets.map((a) => ({ id: `p${a.id}`, label: a.id, targetPercentage: 100 / count, memberAssetIds: [a.id], buyAssetId: a.id })),
        installments: consecutiveSlots('2026-10', months).map((slot) => ({
          ...slot, carryInEur: {},
          lines: slot.index === 1 ? [lineOf(1, 'planned')] : slot.index === worked ? [lineOf(0, 'skipped'), lineOf(1, 'planned')] : unpricedId ? [lineOf(0, 'planned')] : [],
        })),
      });
      const all = [...assets, asset('S', 5, 100), cash(money)];
      const { plan: read } = live(plan, all);
      const priceOf = (l: InstallmentLine) => all.find((a) => a.id === l.assetId)!.currentPrice || 100;
      const due = (upTo: number) => read.installments.filter((i) => i.index <= upTo).flatMap((i) => i.lines).filter((l) => l.status === 'planned').reduce((sum, l) => sum + l.plannedQuantity * priceOf(l), 0);
      const moneyAt = (m: number) => money - reserveEur + (saleMonth <= m ? 500 : 0) + inflow * (m - current) - due(m);
      const fixed = read.installments.flatMap((i) => i.lines.filter((l) => l.status === 'planned' && (i.index === 1 || i.index === worked || l.assetId === unpricedId)));
      const calculated = read.installments.flatMap((i) => i.lines).filter((l) => l.status === 'planned').length > fixed.length;
      if (calculated) {
        checked++;
        // As soon as the calculation buys something, no month ends under the reserve from there on.
        const from = read.installments.find((i) => i.index >= current && i.index !== worked && i.lines.some((l) => l.assetId !== unpricedId))!.index;
        for (let m = from; m <= months; m++) expect(moneyAt(m), `trial ${trial}, month ${m}`).toBeGreaterThanOrEqual(-1e-6);
      }
      expect(read.residualEur, `trial ${trial}`).toBeCloseTo(Math.max(0, moneyAt(months)), 6);
    }
    expect(checked).toBeGreaterThan(100);
  });
});
