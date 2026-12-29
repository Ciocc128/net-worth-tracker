/**
 * What the plan does not buy must not move what it buys (doc/accumulo-semplice/README.md § 5.8, D-SP29–32). The case
 * numbers are that section's. Unless a case says otherwise: A 60 % and B 40 %, every price 10 €, A and B worth 1.000 €
 * each, one installment, Z held at weight 0.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import type { Asset, AssetAllocationTarget } from '@/types/assets';
import type { AssetTransaction } from '@/types/assetTransactions';
import type { AccumulationPlan, InstallmentLine, PlanDisposal, PlanPosition } from '@/types/accumulationPlan';
import { describeAccumulationOutcomeFooter } from '@/lib/utils/accumulationNarrative';
import { openPlanEdit } from '@/lib/utils/accumulationPlanEdit';
import { narrativeToText } from '@/lib/utils/narrative';
import { computeAvailability, consecutiveSlots, portfolioPositions, projectPlanOutcome, projectPortfolioWeights, resolvePositionStates, scheduleInstallments, type AllocationCompare, type PlanDeps } from '@/lib/utils/accumulationPlanUtils';
import { buildRevisionPreview, resolveLivePlan } from '@/lib/utils/accumulationLivePlan';

const deps: PlanDeps = { valueOf: (a) => a.quantity * a.currentPrice, priceOf: (a) => a.currentPrice };
const asset = (id: string, valueEur: number, currentPrice = 10, extra: Partial<Asset> = {}) =>
  ({ id, userId: 'u1', ticker: id, name: id, type: 'etf', assetClass: 'equity', currency: 'EUR', quantity: currentPrice > 0 ? valueEur / currentPrice : 5, currentPrice, ...extra }) as Asset;
const cash = (value: number) => asset('conto', value, 1, { type: 'cash', assetClass: 'cash' });
const position = (id: string, targetPercentage: number, memberAssetIds = [id]): PlanPosition => ({ id: `p${id}`, label: id, targetPercentage, memberAssetIds, buyAssetId: id });
const line = (id: string, plannedQuantity: number, price = 10, extra: Partial<InstallmentLine> = {}): InstallmentLine =>
  ({ positionId: `p${id}`, assetId: id, plannedQuantity, priceEurAtPlan: price, plannedAmountEur: plannedQuantity * price, status: 'planned', ...extra });

const AB = [position('A', 60), position('B', 40)];
const ABZ = [...AB, position('Z', 0)];

function plan(positions: PlanPosition[], months = 1, extra: Partial<AccumulationPlan> = {}): AccumulationPlan {
  return {
    id: 'plan', userId: 'u1', name: 'Piano', status: 'active', startMonth: '2026-11', months,
    liquidity: { sourceCashAssetIds: ['conto'], reserveEur: 0, monthlyInflowEur: 0 },
    positions, disposals: [], residualEur: 0,
    installments: consecutiveSlots('2026-11', months).map((slot) => ({ ...slot, lines: [], carryInEur: {} })),
    createdAt: new Date('2026-11-01'), updatedAt: new Date('2026-11-01'), activatedAt: new Date('2026-11-01'), ...extra,
  };
}
const trade = (assetId: string, quantity: number, priceEur: number, extra: Partial<AssetTransaction> = {}): AssetTransaction => {
  const date = new Date('2026-11-10T12:00:00Z');
  return { id: `t${assetId}`, userId: 'u1', assetId, type: 'buy', date, quantity, pricePerUnit: priceEur, priceEur, linkedCashAssetId: 'conto', createdAt: date, updatedAt: date, ...extra };
};
const sell = (assetId: string, quantity: number, estimatedProceedsEur: number): PlanDisposal => ({ assetId, quantity, monthIndex: 1, estimatedProceedsEur, status: 'planned' });
const byId = (assets: Asset[]) => new Map(assets.map((a) => [a.id, a]));

function live(p: AccumulationPlan, assets: Asset[], transactions: AssetTransaction[] = [], today = '2026-11-15') {
  return resolveLivePlan({ plan: p, transactions, assetsById: byId(assets), deps, today: new Date(`${today}T12:00:00Z`), ready: true });
}
/** «A80 B20» per installment. */
const bought = (p: AccumulationPlan) => p.installments.map((i) => i.lines.map((l) => `${l.assetId}${l.plannedQuantity}`).sort().join(' '));
function outcomeOf(p: AccumulationPlan, assets: Asset[], transactions: AssetTransaction[] = []) {
  const { settled } = live(p, assets, transactions);
  const states = resolvePositionStates(settled.positions, byId(assets), deps, settled.disposals);
  return projectPlanOutcome(states, settled.installments, settled.residualEur ?? 0, byId(assets), settled.positions, settled.disposals, deps);
}

describe('the installment', () => {
  const base = [asset('A', 1000), asset('B', 1000)];

  it('case 27: B = 1.000 + 1.000 + 1.000; 800 and 200 are missing, with 2.000 € of Z in the plan, out of it, or none', () => {
    expect(bought(live(plan(AB), [...base, cash(1000)]).plan)).toEqual(['A80 B20']);
    expect(bought(live(plan(AB), [...base, asset('Z', 2000), cash(1000)]).plan)).toEqual(['A80 B20']);
    expect(bought(live(plan(ABZ), [...base, asset('Z', 2000), cash(1000)]).plan)).toEqual(['A80 B20']);
  });

  it('case 28: two installments; Z rises to 3.000 € after the first and the second stays A 40 + B 10', () => {
    const first = live(plan(ABZ, 2), [...base, asset('Z', 2000), cash(1000)]).plan;
    expect(bought(first)).toEqual(['A40 B10', 'A40 B10']);
    const done = { ...first, installments: first.installments.map((i) => (i.index === 1 ? { ...i, lines: i.lines.map((l) => ({ ...l, status: 'executed' as const })) } : i)) };
    const second = live(done, [asset('A', 1400), asset('B', 1100), asset('Z', 3000), cash(500)], [], '2026-12-15').plan;
    expect(bought(second)[1]).toBe('A40 B10');
  });

  it('case 29: 500 € of Z sold bring 500 € and nothing else: L 1.500, B 3.500, 1.100 and 400 missing', () => {
    expect(bought(live(plan(ABZ, 1, { disposals: [sell('Z', 50, 500)] }), [...base, asset('Z', 2000), cash(1000)]).plan)).toEqual(['A110 B40']);
  });

  it('case 30: Z paid 500 € from the source account leaves 500 €: B 2.500, 500 and 0 missing', () => {
    const assets = [...base, asset('Z', 500), cash(500)];
    for (const positions of [AB, ABZ]) expect(bought(live(plan(positions), assets, [trade('Z', 50, 10)]).plan)).toEqual(['A50']);
  });

  it('case 32: Y brought to 0 with a late share: its 100 € are committed, 1.000 are left', () => {
    const late = plan([...AB, position('Y', 0)], 2, { startMonth: '2026-10' });
    late.installments = [{ index: 1, month: '2026-10', carryInEur: {}, lines: [line('Y', 1, 100)] }, { index: 2, month: '2026-11', carryInEur: {}, lines: [] }];
    expect(bought(live(late, [...base, asset('Y', 0, 100), cash(1100)]).plan)).toEqual(['Y1', 'A80 B20']);
  });

  it('case 33: case 8, U above its weight, stays W 10 then V 1 + W 10 with 1.000 € of Z', () => {
    // B = 800 + 200: V and W miss 200 each, 50 a month. V needs 100 for a share, so its 50 are carried to the second.
    const positions = [position('U', 60), position('V', 20), position('W', 20)];
    const assets = [asset('U', 800, 100), asset('V', 0, 100), asset('W', 0, 5), cash(200)];
    for (const [weights, held] of [[positions, assets], [[...positions, position('Z', 0)], [...assets, asset('Z', 1000)]]] as const) {
      const result = live(plan([...weights], 2), [...held]).plan;
      expect(bought(result)).toEqual(['W10', 'V1 W10']);
      expect(result.residualEur).toBeCloseTo(0, 9);
    }
  });

  it('case 34: A 3.000 € is above its weight of 4.500: only B, 100 shares', () => {
    expect(bought(live(plan(ABZ), [asset('A', 3000), asset('B', 500), asset('Z', 2000), cash(1000)]).plan)).toEqual(['B100']);
  });

  it('case 35: a group counts whole, the member it no longer buys included', () => {
    const grouped = plan([{ id: 'pG', label: 'G', targetPercentage: 60, memberAssetIds: ['old', 'new'], buyAssetId: 'new' }, position('B', 40), position('Z', 0)]);
    const assets = [asset('old', 600), asset('new', 400), asset('B', 1000), asset('Z', 2000), cash(1000)];
    expect(bought(live(grouped, assets).plan)).toEqual(['B20 new80']);
    expect(outcomeOf(grouped, assets).positions.map((p) => p.finalWeightPct)).toEqual([60, 40, null]);
  });

  it('case 36: 100 € this month above the reserve, 400 carried, 900 next month', () => {
    const liquidity = { sourceCashAssetIds: ['conto'], reserveEur: 200, monthlyInflowEur: 900 };
    const result = live(plan(ABZ, 2, { liquidity }), [asset('A', 3000), asset('B', 500), asset('Z', 2000), cash(300)]).plan;
    expect(bought(result)).toEqual(['B10', 'B90']);
    expect(result.residualEur).toBeCloseTo(0, 9);
    // 500 a month, 100 spent: 400 are carried. Once the 10 shares are bought and the 900 are in, still 90.
    expect(result.installments[1].carryInEur.pB).toBeCloseTo(400, 9);
    const done = { ...result, installments: result.installments.map((i) => (i.index === 1 ? { ...i, lines: i.lines.map((l) => ({ ...l, status: 'executed' as const })) } : i)) };
    const second = live(done, [asset('A', 3000), asset('B', 600), asset('Z', 2000), cash(1100)], [], '2026-12-15').plan;
    expect(bought(second)[1]).toBe('B90');
    expect(second.installments[1].carryInEur.pB).toBeCloseTo(400, 9);
  });

  it('case 37: a saved carry above the new deficit is cut to it: A keeps 100 and gets the other 400', () => {
    const saved = plan(ABZ);
    saved.installments[0].carryInEur = { pA: 100, pB: 150, pZ: 50 };
    const result = live(saved, [...base, asset('Z', 500), cash(500)]).plan;
    expect(bought(result)).toEqual(['A50']);
    expect(result.residualEur).toBeCloseTo(0, 9);
    expect(['pA', 'pB', 'pZ'].map((id) => result.installments[0].carryInEur[id] ?? 0)).toEqual([100, 0, 0]);
  });

  it('case 38: Z entering the plan does not lose the purchase of C, still to confirm', () => {
    // C goes back for the calculation, Z does not: L = 450 + 100 = 550; budgets 225, 315, 10; the common rest buys B 3 + C 1.
    const weights = [position('A', 50), position('B', 30), position('C', 20)];
    const assets = [asset('A', 300, 300), asset('B', 0, 150), asset('C', 300, 100), asset('Z', 50, 50), cash(450)];
    const trades = [trade('C', 1, 100), trade('Z', 1, 50)];
    for (const positions of [weights, [...weights, position('Z', 0)]]) {
      const result = live(plan(positions), assets, trades);
      expect(bought(result.plan)).toEqual(['B3 C1']);
      expect(result.matches.map((m) => m.assetId)).toEqual(['C']);
    }
  });

  it('case 41: 300 € of Z sold instead of 500: L 1.300, B 3.300, A 98 + B 32 before and after confirming', () => {
    const assets = [...base, asset('Z', 1700), cash(1300)];
    const sold = trade('Z', 30, 10, { type: 'sell' });
    expect(bought(live(plan(ABZ, 1, { disposals: [sell('Z', 50, 500)] }), assets, [sold]).plan)).toEqual(['A98 B32']);
    const confirmed: PlanDisposal = { ...sell('Z', 50, 500), status: 'executed', executedQuantity: 30, executedAmountEur: 300 } as PlanDisposal;
    expect(bought(live(plan(ABZ, 1, { disposals: [confirmed] }), assets, [sold]).plan)).toEqual(['A98 B32']);
    // At the end Z is the 1.700 € left, of 1.980 + 1.320 + 1.700, before and after.
    for (const disposal of [sell('Z', 50, 500), confirmed]) {
      const saved = plan(ABZ, 1, { disposals: [disposal] });
      expect(outcomeOf(saved, assets, [sold]).positions.map((p) => p.finalValueEur)).toEqual([1980, 1320, 1700]);
      expect(projectPortfolioWeights(live(saved, assets, [sold]).settled, assets, deps).weightsPctByKey.pZ).toBeCloseTo(34, 9);
    }
  });

  it('case 43: brought to 0 without a price: the late share stays, the future one and the carry go', () => {
    const stored = plan([...AB, position('Y', 0)], 3, { startMonth: '2026-10' });
    stored.installments = [1, 2, 3].map((index) => ({ index, month: ['2026-10', '2026-11', '2026-12'][index - 1], carryInEur: { pY: 50 }, lines: [line('Y', 1, 100)] }));
    const result = live(stored, [...base, asset('Y', 0, 0), cash(1100)]).plan;
    expect(bought(result)).toEqual(['Y1', 'A40 B10', 'A40 B10']);
    for (const installment of result.installments.slice(1)) expect(installment.carryInEur.pY ?? 0).toBe(0);
  });

  it('review D1: without anything at 0 the tie of the last share is broken as before SP7, by id', () => {
    // 10,10 + 30,30 + 292,90 = 333,30: budgets 156,55 and 136,35, both 5,05 € short of one more share at 10,10 €.
    // Adding 292,90 first instead of last leaves B 3e-14 € ahead, and the share goes to B: 15 and 14.
    const positions = [position('A', 50), position('B', 50)];
    const assetsById = byId([asset('A', 10.1, 10.1), { ...asset('B', 0, 10.1), quantity: 3 }, cash(292.9)]);
    const { liquidity } = plan(positions);
    const { installments } = scheduleInstallments({
      states: resolvePositionStates(positions, assetsById, deps), slots: consecutiveSlots('2026-11', 1),
      availability: computeAvailability({ sourceCashEur: 292.9, liquidity, disposals: [], committed: [], assetsById, deps, currentIndex: 1, lastIndex: 1 }),
    });
    expect(installments[0].lines.map((l) => [l.assetId, l.plannedQuantity])).toEqual([['A', 16], ['B', 13]]);
  });

  it('200 random plans: Z, whatever it is worth and even bought this month, moves no share, carry or residual', () => {
    let seed = 29;
    const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647; // Park–Miller: the same plans on every run
    const between = (a: number, b: number) => a + next() * (b - a);
    let proposed = 0;
    for (let trial = 0; trial < 200; trial++) {
      const count = 2 + Math.floor(between(0, 3));
      const months = 1 + Math.floor(between(0, 4));
      const raw = Array.from({ length: count }, () => between(1, 10));
      const total = raw.reduce((a, b) => a + b, 0);
      const positions = raw.map((w, i) => position(`i${i}`, (w / total) * 100));
      const assets = raw.map((_, i) => { const price = Math.round(between(10, 300)); return asset(`i${i}`, price * Math.floor(between(1, 20)), price); });
      const zPrice = Math.round(between(10, 300));
      const z = asset('Z', zPrice * Math.floor(between(1, 200)), zPrice);
      const trades = [trade('Z', 1, zPrice), ...assets.filter(() => next() < 0.4).map((a) => trade(a.id, 1, a.currentPrice))];
      const liquidity = { sourceCashAssetIds: ['conto'], reserveEur: Math.round(between(0, 500)), monthlyInflowEur: Math.round(between(0, 500)) };
      const money = cash(Math.round(between(500, 8000)));
      const without = live(plan(positions, months, { liquidity }), [...assets, money], trades);
      const withZ = live(plan([...positions, position('Z', 0)], months, { liquidity }), [...assets, z, money], trades);
      proposed += withZ.matches.length;
      expect(bought(withZ.plan), `trial ${trial}`).toEqual(bought(without.plan));
      expect(withZ.matches, `trial ${trial}`).toEqual(without.matches);
      expect(withZ.plan.residualEur, `trial ${trial}`).toBeCloseTo(without.plan.residualEur!, 6);
      withZ.plan.installments.forEach((installment, n) => {
        for (const p of positions) expect(installment.carryInEur[p.id] ?? 0, `trial ${trial}`).toBeCloseTo(without.plan.installments[n].carryInEur[p.id] ?? 0, 6);
      });
    }
    expect(proposed).toBeGreaterThan(50);
  });
});

describe('where the plan arrives', () => {
  const held = [asset('A', 1000), asset('B', 1000), asset('Z', 2000)];

  it('case 31: A 1.800 and B 1.200 out of 3.000 are at 60 and 40; Z has no weight, but is 40 % of the classes', () => {
    const outcome = outcomeOf(plan(ABZ), [held[0], held[1], asset('Z', 2000, 10, { assetClass: 'commodity' }), cash(1000)]);
    expect(outcome.positions.map((p) => [p.finalWeightPct, p.driftPp])).toEqual([[60, 0], [40, 0], [null, null]]);
    expect(outcome.maxDrift).toBeNull();
    expect(outcome.meanAbsDriftPp).toBe(0);
    expect(outcome.implicitClassPct.commodity).toBeCloseTo(40, 9);
  });

  it('case 39: the leverage is of the shares that stay: (3.500 + 2 × 1.500) / 5.000 = 1,30', () => {
    const levered = asset('Z', 2000, 10, { leverageRatio: 2 } as Partial<Asset>);
    const selling = plan(ABZ, 1, { disposals: [sell('Z', 50, 500)] });
    expect(outcomeOf(selling, [held[0], held[1], levered, cash(1000)]).leverageRatio).toBeCloseTo(1.3, 9);
    // The same once the sale is in the ledger: 150 shares left and the money in the account.
    const after = [held[0], held[1], { ...levered, quantity: 150 }, cash(1500)];
    expect(outcomeOf(selling, after, [trade('Z', 50, 10, { type: 'sell' })]).leverageRatio).toBeCloseTo(1.3, 9);
  });

  it('case 40: the largest drift keeps its sign: A ends at 100 / 1.100 = 9,1 % against 50', () => {
    const outcome = outcomeOf(plan([position('A', 50), position('B', 30), position('C', 20), position('Z', 0)]), [asset('A', 0), asset('B', 500), asset('C', 500), held[2], cash(100)]);
    expect(outcome.maxDrift!.label).toBe('A');
    expect(outcome.maxDrift!.driftPp).toBeCloseTo(100 / 11 - 50, 9);
    const { label, driftPp } = outcome.maxDrift!;
    expect(narrativeToText(describeAccumulationOutcomeFooter({ maxDrift: { label, deltaPp: driftPp }, residualEur: 0 }))).toMatch(/[−-]40,9 pp su A/);
    // (40,91 + 15,45 + 25,45) / 3: Z is not in the mean.
    expect(outcome.meanAbsDriftPp).toBeCloseTo((50 - 100 / 11 + (500 / 11 - 30) + (500 / 11 - 20)) / 3, 9);
  });

  it('review D2: Z to be sold whole, 500 € of it sold: the 1.500 € left count in the window, confirmed or not', () => {
    // (3.500 + 2 × 1.500) / 5.000 = 1,30, and Z is 30 % of the objectives.
    const levered = asset('Z', 1500, 10, { leverageRatio: 2 } as Partial<Asset>);
    const assets = [held[0], held[1], levered, cash(1500)];
    const ledger = [trade('Z', 50, 10, { type: 'sell' })];
    const whole: PlanDisposal = { assetId: 'Z', monthIndex: 1, estimatedProceedsEur: 2000, status: 'planned' };
    const compare = (() => ({ byAssetClass: {} })) as unknown as AllocationCompare;
    for (const disposal of [whole, { ...whole, status: 'executed' as const, executedAmountEur: 500, transactionIds: ['tZ'] }]) {
      const saved = plan(AB, 1, { disposals: [disposal] });
      const { composition } = openPlanEdit({ plan: saved, model: null, allAssets: assets, deps });
      const sold = disposal.status === 'planned';
      const result = buildRevisionPreview(
        saved,
        { monthlyInflowEur: 0, reserveEur: 0, remainingMonths: 1, positions: sold ? composition.filter((p) => p.buyAssetId !== 'Z') : composition, disposals: [] },
        { assetsById: byId(assets), allAssets: assets, deps, today: new Date('2026-11-15T12:00:00Z'), transactions: ledger, targets: {} as AssetAllocationTarget, band: { type: 'fixed', pp: 5 }, compare },
      );
      if (!result.ok) throw new Error(result.issue);
      expect(result.preview.outcome.leverageRatio, disposal.status).toBeCloseTo(1.3, 9);
      const objectives = projectPortfolioWeights(live(saved, assets, ledger).settled, assets, deps);
      expect(objectives.weightsPctByKey.Z, disposal.status).toBeCloseTo(30, 9);
    }
  });

  it('a whole sale still to do leaves nothing of Z in the leverage', () => {
    const levered = asset('Z', 2000, 10, { leverageRatio: 2 } as Partial<Asset>);
    const whole: PlanDisposal = { assetId: 'Z', monthIndex: 1, estimatedProceedsEur: 2000, status: 'planned' };
    expect(outcomeOf(plan(AB, 1, { disposals: [whole] }), [held[0], held[1], levered, cash(1000)]).leverageRatio).toBeCloseTo(1, 9);
  });

  it('case 42: a late share of X, replaced by W, is in the value of the position that holds both', () => {
    const replaced = plan([{ id: 'pW', label: 'W', targetPercentage: 100, memberAssetIds: ['X', 'W'], buyAssetId: 'W' }], 2, { startMonth: '2026-10' });
    replaced.installments = [{ index: 1, month: '2026-10', carryInEur: {}, lines: [line('X', 1, 100)] }, { index: 2, month: '2026-11', carryInEur: {}, lines: [] }];
    const assets = [asset('X', 200, 100), asset('W', 0), cash(300)];
    // 300 − 100 owed = 200 → W 20; at the end 200 + 100 + 200.
    expect(bought(live(replaced, assets).plan)).toEqual(['X1', 'W20']);
    expect(outcomeOf(replaced, assets).positions[0].finalValueEur).toBe(500);
  });
});

describe('the weights the objectives read: the whole portfolio', () => {
  const assets = [asset('A', 1000), asset('B', 1000), asset('Z', 2000), cash(1000)];
  const installments = live(plan(AB), assets).plan.installments;

  it('case 31: 36, 24 and 40 of 5.000 €, with Z in the plan and before it enters', () => {
    for (const [positions, z] of [[ABZ, 'pZ'], [AB, 'Z']] as const) {
      const read = projectPortfolioWeights({ positions: [...positions], disposals: [], installments }, assets, deps);
      expect(read.baseEur).toBe(5000);
      expect(read.weightsPctByKey).toEqual({ pA: 36, pB: 24, [z]: 40 });
    }
  });

  it('review B4: Z excluded or frozen after it entered the plan reads as if it had never entered: 60 and 40 of 3.000 €', () => {
    for (const allocationRole of ['excluded', 'frozen'] as const) {
      const now = assets.map((a) => (a.id === 'Z' ? { ...a, allocationRole, leverageRatio: 2 } : a)) as Asset[];
      for (const positions of [AB, ABZ]) {
        const calendar = live(plan(positions), now).plan;
        expect(bought(calendar)).toEqual(['A80 B20']);
        const read = projectPortfolioWeights(calendar, now, deps);
        expect([read.baseEur, read.weightsPctByKey], allocationRole).toEqual([3000, { pA: 60, pB: 40 }]);
        expect(outcomeOf(plan(positions), now).leverageRatio, allocationRole).toBeCloseTo(1, 9);
      }
    }
  });

  it('review B4: in a group only the excluded member leaves, with its purchases; a frozen one the plan buys stays', () => {
    const group: PlanPosition = { id: 'pG', label: 'G', targetPercentage: 60, memberAssetIds: ['old', 'new'], buyAssetId: 'new' };
    const all = (old: Partial<Asset>, bought: Partial<Asset>) => [asset('old', 600, 10, old), asset('new', 400, 10, bought), asset('B', 1000), cash(1000)];
    const read = (list: Asset[]) => projectPortfolioWeights(live(plan([group, position('B', 40)]), list).plan, list, deps);
    // G buys 80 shares of «new», B 20: 400 + 800 without «old», and 600 alone without «new».
    expect(read(all({ allocationRole: 'excluded' }, {})).baseEur).toBe(400 + 800 + 1200);
    const withoutBuyer = read(all({}, { allocationRole: 'excluded' }));
    expect(withoutBuyer.baseEur).toBe(600 + 1200);
    expect(withoutBuyer.positions[0]).toMatchObject({ memberAssetIds: ['old'], buyAssetId: 'old' });
    expect(read(all({}, { allocationRole: 'frozen' })).baseEur).toBe(3000);
  });

  it('re-check B5: the late share of a frozen member leaves with it, and is not given to the member that stays', () => {
    // A 1.000 + (600 − 100 owed) = 1.500 and X 500: 75 and 25 of 2.000 €, leverage (1.500 + 2 × 500) / 2.000 = 1,25.
    const positions: PlanPosition[] = [position('A', 100), { id: 'pG', label: 'G', targetPercentage: 0, memberAssetIds: ['X', 'Z'], buyAssetId: 'Z' }];
    const late = plan(positions, 2, { startMonth: '2026-10' });
    late.installments = [{ index: 1, month: '2026-10', carryInEur: {}, lines: [{ ...line('Z', 1, 100), positionId: 'pG' }] }, { index: 2, month: '2026-11', carryInEur: {}, lines: [] }];
    const all = [asset('A', 1000), asset('X', 500, 10, { leverageRatio: 2 } as Partial<Asset>), asset('Z', 500, 100, { allocationRole: 'frozen' }), cash(600)];
    expect(bought(live(late, all).plan)).toEqual(['Z1', 'A50']);
    const read = projectPortfolioWeights(live(late, all).settled, all, deps);
    expect([read.baseEur, read.weightsPctByKey]).toEqual([2000, { pA: 75, pG: 25 }]);
    expect(outcomeOf(late, all).leverageRatio).toBeCloseTo(1.25, 9);
  });

  it('a late share goes to the instrument it buys, not to the group that kept the id without it', () => {
    // Z left the group to be sold whole, 300 € of it sold: 200 + 100 late are Z's, the group is X alone.
    const positions: PlanPosition[] = [position('A', 100), { id: 'pG', label: 'G', targetPercentage: 0, memberAssetIds: ['X'], buyAssetId: 'X' }];
    const sold: PlanDisposal = { assetId: 'Z', monthIndex: 1, estimatedProceedsEur: 500, status: 'executed', executedAmountEur: 300 };
    const installments = [{ index: 1, month: '2026-10' as const, carryInEur: {}, lines: [{ ...line('Z', 1, 100), positionId: 'pG' }] }];
    const all = [asset('A', 1000), asset('X', 700), asset('Z', 200, 100), cash(100)];
    const read = projectPortfolioWeights({ positions, disposals: [sold], installments }, all, deps);
    expect([read.baseEur, read.weightsPctByKey]).toEqual([2000, { pA: 50, pG: 35, Z: 15 }]);
  });

  it('300 random plans with groups, roles, late shares and sales: window and objectives read the same leverage', () => {
    let seed = 33;
    const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const pick = <T,>(...options: T[]) => options[Math.floor(next() * options.length)];
    for (let trial = 0; trial < 300; trial++) {
      // Five positions of one or two instruments; the members of one share its leverage, so its weight says it all.
      const all: Asset[] = [cash(1000)];
      const lines: InstallmentLine[] = [];
      const disposals: PlanDisposal[] = [];
      const positions = Array.from({ length: 5 }, (_, n): PlanPosition => {
        const leverageRatio = pick(1, 1.5, 2);
        const ids = next() < 0.5 ? [`m${n}`] : [`m${n}`, `n${n}`];
        for (const id of ids) {
          all.push(asset(id, 100 * Math.floor(next() * 9), 100, { leverageRatio, allocationRole: pick('tradable', 'tradable', 'frozen', 'excluded') } as Partial<Asset>));
          if (next() < 0.4) lines.push({ ...line(id, 1, 100), positionId: `p${n}` });
        }
        const kept = ids.filter((id, i) => {
          if (next() >= 0.2 || (i === 0 && ids.length === 1)) return true;
          disposals.push({ assetId: id, monthIndex: 1, estimatedProceedsEur: 100, status: pick('planned', 'executed', 'skipped') });
          return false;
        });
        const members = kept.length > 0 ? kept : [ids[0]];
        return { id: `p${n}`, label: `${n}`, targetPercentage: n === 0 || next() < 0.5 ? 20 : 0, memberAssetIds: members, buyAssetId: members[members.length - 1] };
      });
      const valid = disposals.filter((d) => !positions.some((p) => p.memberAssetIds.includes(d.assetId)));
      const installments = [{ index: 1, month: '2026-10' as const, carryInEur: {}, lines }];
      const map = byId(all);
      const outcome = projectPlanOutcome(resolvePositionStates(positions, map, deps, valid), installments, 0, map, positions, valid, deps);
      const read = projectPortfolioWeights({ positions, disposals: valid, installments }, all, deps);
      if (read.baseEur === 0) continue;
      const leverage = read.positions.reduce((sum, p) => sum + (read.weightsPctByKey[p.id] / 100) * (map.get(p.buyAssetId)!.leverageRatio ?? 1), 0);
      expect(leverage, `trial ${trial}`).toBeCloseTo(outcome.leverageRatio, 9);
    }
  });

  it('one the plan is about to sell whole is not there at its end, nor is a frozen one', () => {
    const all = [...assets, asset('F', 900, 10, { allocationRole: 'frozen' })];
    const whole: PlanDisposal = { assetId: 'Z', monthIndex: 1, estimatedProceedsEur: 2000, status: 'planned' };
    expect(portfolioPositions({ positions: AB, disposals: [whole] }, all, deps).map((p) => p.id)).toEqual(['pA', 'pB']);
  });
});
