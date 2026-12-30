/**
 * What an active plan does to the classes out of band (doc/accumulo-semplice/README.md § 5.6–5.7, D-SP15, D-SP17):
 * cases 6, 7, 18, 19 and 20, target 70 and band 65–75 unless said; and case 14, the estimate at the end of a month
 * with one purchase still to confirm.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));
import type { Asset, AssetAllocationTarget } from '@/types/assets';
import type { AccumulationPlan } from '@/types/accumulationPlan';
import type { AssetTransaction } from '@/types/assetTransactions';
import { describeBandReentry } from '@/lib/utils/accumulationNarrative';
import { compareAllocations } from '@/lib/services/assetAllocationService';
import { findBandReentries, findClassesEndingBelow, resolvePlanEffects } from '@/lib/utils/allocazioneSummary';
import { resolveLivePlan } from '@/lib/utils/accumulationLivePlan';
import { classesWithTarget, countInBand, projectClassTrajectory, type AllocationCompare, type ClassTrajectoryPoint } from '@/lib/utils/accumulationPlanUtils';

const MONTHS = ['2027-01', '2027-02', '2027-03', '2027-04', '2027-05'] as const;
const entry = (pct: number, band = 5) => ({ currentPct: pct, targetPct: 70, driftPp: pct - 70, outOfBand: Math.abs(pct - 70) > band });
/** Azioni at today's share, then at the end of each month; January is the current one. */
function azioni(today: number, months: number[], band = 5) {
  const at = (index: number, month: ClassTrajectoryPoint['month'], pct: number): ClassTrajectoryPoint => ({ index, month, source: 'projected', byClass: { equity: entry(pct, band) } });
  const trajectory = [at(0, 'baseline', today), ...months.map((pct, i) => at(i + 1, MONTHS[i], pct))];
  return {
    trajectory,
    reentries: findBandReentries({ trajectory, currentIndex: 1, outOfBand: entry(today, band).outOfBand ? ['equity'] : [] }),
    text: describeBandReentry(trajectory, 1, { equity: entry(today, band) }),
  };
}

describe('the plan’s effect on a class out of band', () => {
  it('case 6: 72 · 74 · 78,7 → inside today, «Azioni finisce sopra la banda»', () => {
    expect(azioni(72, [74, 78.7]).text).toBe('Azioni finisce sopra la banda.');
  });

  it('case 7: 64 · 66 · 64,5 → only passes through the band: no month of reentry', () => {
    const { reentries, text } = azioni(64, [66, 64.5]);
    expect(reentries).toEqual({});
    expect(text).not.toContain('Nella banda');
  });

  it('case 18: 76 → 73, saved band ±2 and trial ±5: only the trial brings it back, so the review looks at the sale', () => {
    expect(azioni(76, [73], 5).reentries).toEqual({ equity: '2027-01' });
    const saved = azioni(76, [73], 2);
    expect(saved.reentries).toEqual({});
    expect(findClassesEndingBelow(saved.trajectory, ['equity'])).toEqual([]);
  });

  /** Azioni 7.600 €, Obbligazioni 2.400 €; the second month's inflow of 400 € buys bonds: 76% → 7.600 / 10.400 = 73,1%. */
  const effectsAt = (currentIndex: number) => {
    const holding = (id: string, quantity: number, assetClass: Asset['assetClass']) =>
      ({ id, userId: 'u1', ticker: id, name: id, type: assetClass === 'cash' ? 'cash' : 'etf', assetClass, currency: 'EUR', quantity, currentPrice: assetClass === 'cash' ? 1 : 100 }) as Asset;
    const allAssets = [holding('E', 76, 'equity'), holding('O', 24, 'bonds'), holding('conto', 0, 'cash')];
    const targets = { equity: { targetPercentage: 70 }, bonds: { targetPercentage: 30 }, cash: { targetPercentage: 0 } } as unknown as AssetAllocationTarget;
    const plan: AccumulationPlan = {
      id: 'plan', userId: 'u1', name: 'Piano', status: 'active', startMonth: '2027-01', months: 2,
      liquidity: { sourceCashAssetIds: ['conto'], reserveEur: 0, monthlyInflowEur: 400 },
      positions: [{ id: 'pO', label: 'O', targetPercentage: 100, memberAssetIds: ['O'], buyAssetId: 'O' }], disposals: [],
      installments: [
        { index: 1, month: '2027-01', lines: [], carryInEur: {} },
        { index: 2, month: '2027-02', lines: [{ positionId: 'pO', assetId: 'O', plannedQuantity: 4, priceEurAtPlan: 100, plannedAmountEur: 400, status: 'planned' }], carryInEur: {} },
      ],
      residualEur: 0, createdAt: new Date('2027-01-01'), updatedAt: new Date('2027-01-01'),
    };
    const { byAssetClass } = compareAllocations(allAssets, targets);
    return resolvePlanEffects({
      plan, currentIndex, allAssets, targets, compare: compareAllocations,
      trial: { band: { type: 'fixed', pp: 5 }, byAssetClass }, saved: { band: { type: 'fixed', pp: 2 }, byAssetClass },
    });
  };

  it('case 18 as the page chooses it: the trial band is the page’s, the saved one the review’s', () => {
    const { page, review } = effectsAt(1);
    expect(page?.reentries.equity).toBe('2027-02');
    expect(review?.reentries.equity).toBeUndefined();
    expect(review?.endsBelow).toEqual([]);
    // One projection, read on two bands: 7.600 / 10.400 = 73,08% at the end on both, in band only within ±5.
    expect(page?.end.month).toBe('2027-02');
    expect(page?.end.byClass.equity?.currentPct).toBeCloseTo(73.0769, 3);
    expect(review?.end.byClass.equity?.currentPct).toBe(page?.end.byClass.equity?.currentPct);
    expect([page!, review!].map(({ end }) => countInBand(end, classesWithTarget(end.byClass)))).toEqual([{ inBand: 2, total: 2 }, { inBand: 0, total: 2 }]);
  });

  it('review D8: once the months are over, no month gone by is a reentry', () => {
    // October not measured, November measured at 70, today 80: nothing is ahead.
    const { trajectory } = azioni(80, [76, 70]);
    expect(findBandReentries({ trajectory, currentIndex: 3, outOfBand: ['equity'] })).toEqual({});
    expect(describeBandReentry(trajectory, 3, { equity: entry(80) })).toBe('');
    expect(effectsAt(3)).toEqual({});
  });

  it('case 19: 78 · 74 · 76 · 73 · 72 → back from the third month', () => {
    const { reentries, text } = azioni(78, [74, 76, 73, 72]);
    expect(reentries).toEqual({ equity: '2027-03' });
    expect(text).toContain('Azioni da marzo');
  });

  it('case 20: 78 · 74 · 64 → the plan takes it under the band', () => {
    const { trajectory, reentries, text } = azioni(78, [74, 64]);
    expect(reentries).toEqual({});
    expect(findClassesEndingBelow(trajectory, ['equity'])).toEqual(['equity']);
    expect(text).toBe('Azioni finisce sotto la banda.');
  });
});

describe('case 14: the estimate at the end of the month', () => {
  it('counts the purchase to confirm once: A 1, B 8, cash 710 €', () => {
    const asset = (id: string, quantity: number, currentPrice: number, assetClass: Asset['assetClass'] = 'equity') =>
      ({ id, userId: 'u1', ticker: id, name: id, type: assetClass === 'cash' ? 'cash' : 'etf', assetClass, currency: 'EUR', quantity, currentPrice }) as Asset;
    const line = (id: string, plannedQuantity: number, price: number, status: 'planned' | 'executed' = 'planned') => ({
      positionId: `p${id}`, assetId: id, plannedQuantity, priceEurAtPlan: price, plannedAmountEur: plannedQuantity * price, status,
      ...(status === 'executed' ? { executedQuantity: plannedQuantity, executedAmountEur: plannedQuantity * price } : {}),
    });
    const position = (id: string, targetPercentage: number) => ({ id: `p${id}`, label: id, targetPercentage, memberAssetIds: [id], buyAssetId: id });
    // Case 4: B4 bought in October; A bought in November and not confirmed yet, B4 still to buy.
    const plan: AccumulationPlan = {
      id: 'plan', userId: 'u1', name: 'Piano', status: 'active', startMonth: '2026-10', months: 4,
      liquidity: { sourceCashAssetIds: ['conto'], reserveEur: 0, monthlyInflowEur: 0 },
      positions: [position('A', 60), position('B', 40)], disposals: [],
      installments: [
        { index: 1, month: '2026-10', lines: [line('B', 4, 30, 'executed')], carryInEur: { pA: 0, pB: 0 } },
        { index: 2, month: '2026-11', lines: [line('A', 1, 250), line('B', 4, 30)], carryInEur: { pA: 180, pB: 0 } },
        { index: 3, month: '2026-12', lines: [line('A', 1, 250), line('B', 4, 30)], carryInEur: { pA: 110, pB: 0 } },
        { index: 4, month: '2027-01', lines: [line('B', 4, 30)], carryInEur: { pA: 40, pB: 0 } },
      ],
      residualEur: 220, createdAt: new Date('2026-10-01'), updatedAt: new Date('2026-10-01'),
    };
    const allAssets = [asset('A', 1, 250), asset('B', 4, 30), asset('conto', 830, 1, 'cash')];
    const date = new Date('2026-11-10T12:00:00Z');
    const trade: AssetTransaction = { id: 't1', userId: 'u1', assetId: 'A', type: 'buy', date, quantity: 1, pricePerUnit: 250, priceEur: 250, linkedCashAssetId: 'conto', createdAt: date, updatedAt: date };
    const { settled, currentIndex } = resolveLivePlan({
      plan, transactions: [trade], assetsById: new Map(allAssets.map((a) => [a.id, a])),
      deps: { valueOf: (a) => a.quantity * a.currentPrice, priceOf: (a) => a.currentPrice }, today: new Date('2026-11-15T12:00:00Z'), ready: true,
    });

    // The portfolio handed to the allocation at each point of the trajectory, the current month's one second.
    const seen: Record<string, number>[] = [];
    const compare = ((assets: Asset[]) => {
      seen.push(Object.fromEntries(assets.map((a) => [a.id, a.quantity * (a.assetClass === 'cash' ? a.currentPrice : 1)])));
      return { byAssetClass: {} };
    }) as unknown as AllocationCompare;
    projectClassTrajectory({ plan: settled, allAssets, installments: settled.installments, targets: {} as AssetAllocationTarget, band: { type: 'fixed', pp: 5 }, compare, currentIndex });
    expect(seen[currentIndex]).toEqual({ A: 1, B: 8, conto: 710 });
  });
});
