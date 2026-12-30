/**
 * `M` of § 5.6 (doc/accumulo-semplice/README.md): the plan's end with the model's weights. Azioni E and Obbligazioni O at
 * 100 €, targets 50/50, band ±5; 4.000 € of shares in E, 4.000 € on the account, two installments left to rewrite.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));
import type { Asset, AssetAllocationTarget } from '@/types/assets';
import type { AccumulationPlan } from '@/types/accumulationPlan';
import type { ModelPortfolio } from '@/types/modelPortfolio';
import { compareAllocations } from '@/lib/services/assetAllocationService';
import { countInBand } from '@/lib/utils/accumulationPlanUtils';
import { buildCurrentPreview } from '@/lib/utils/accumulationLivePlan';
import { projectModelEnd } from '@/lib/utils/planModelOutcome';

const asset = (id: string, quantity: number, assetClass: Asset['assetClass']) =>
  ({ id, userId: 'u1', ticker: id, name: id, type: assetClass === 'cash' ? 'cash' : 'etf', assetClass, currency: 'EUR', quantity, currentPrice: assetClass === 'cash' ? 1 : 100 }) as Asset;
const allAssets = [asset('E', 40, 'equity'), asset('O', 0, 'bonds'), asset('conto', 4000, 'cash')];
const position = (id: string, targetPercentage: number) => ({ id: `p${id}`, label: id, targetPercentage, memberAssetIds: [id], buyAssetId: id });
const plan: AccumulationPlan = {
  id: 'plan', userId: 'u1', name: 'Piano', status: 'active', startMonth: '2027-01', months: 2,
  liquidity: { sourceCashAssetIds: ['conto'], reserveEur: 0, monthlyInflowEur: 0 },
  positions: [position('E', 100), position('O', 0)], disposals: [],
  installments: [{ index: 1, month: '2027-01', lines: [], carryInEur: {} }, { index: 2, month: '2027-02', lines: [], carryInEur: {} }],
  residualEur: 0, createdAt: new Date('2027-01-01'), updatedAt: new Date('2027-01-01'),
};
const model = (e: number, o: number) => ({ userId: 'u1', origin: 'manual', updatedAt: new Date(0), weights: [{ assetId: 'E', targetPercentage: e }, { assetId: 'O', targetPercentage: o }] }) as ModelPortfolio;
const context = {
  allAssets, assetsById: new Map(allAssets.map((a) => [a.id, a])),
  targets: { equity: { targetPercentage: 50 }, bonds: { targetPercentage: 50 }, cash: { targetPercentage: 0 } } as unknown as AssetAllocationTarget,
  band: { type: 'fixed' as const, pp: 5 }, compare: compareAllocations,
  deps: { valueOf: (a: Asset) => a.quantity * a.currentPrice, priceOf: (a: Asset) => a.currentPrice }, today: new Date('2027-01-15T12:00:00Z'), transactions: [],
};

describe('projectModelEnd', () => {
  it('the plan ends all in Azioni, the model’s 50/50 brings both classes in band', () => {
    const now = buildCurrentPreview(plan, context)!.trajectory;
    expect(now[now.length - 1].byClass.equity?.currentPct).toBeCloseTo(100, 6);
    expect(countInBand(now[now.length - 1], ['equity', 'bonds'])).toEqual({ inBand: 0, total: 2 });
    // 4.000 € held + 4.000 € to spend: 50% each = 4.000 € of O.
    const end = projectModelEnd(plan, model(50, 50), context)!;
    expect(end.byClass.equity?.currentPct).toBeCloseTo(50, 6);
    expect(end.byClass.bonds?.currentPct).toBeCloseTo(50, 6);
    expect(countInBand(end, ['equity', 'bonds'])).toEqual({ inBand: 2, total: 2 });
  });

  it('says nothing when the model has the plan’s weights', () => {
    expect(projectModelEnd(plan, model(100, 0), context)).toBeNull();
  });

  it('says nothing when the window could not save it: the model’s only instrument is sold whole', () => {
    // The plan buys O and sells the 40 shares of E in February; the model is all in E: no weight is left to save.
    const selling: AccumulationPlan = {
      ...plan, positions: [position('E', 0), position('O', 100)],
      disposals: [{ assetId: 'E', estimatedProceedsEur: 4000, monthIndex: 2, status: 'planned' }],
    };
    expect(projectModelEnd(selling, model(100, 0), context)).toBeNull();
    // The same plan with a model that still buys something is projected.
    expect(projectModelEnd(selling, model(50, 50), context)).not.toBeNull();
  });

  it('says nothing when no installment can be rewritten', () => {
    expect(projectModelEnd(plan, model(50, 50), { ...context, today: new Date('2027-06-15T12:00:00Z') })).toBeNull();
  });
});
