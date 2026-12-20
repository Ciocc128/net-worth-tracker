/**
 * RB2 — the model portfolio as the final weights (doc/ribilanciamento-2027/README.md § 5.7, R6, criteria
 * 14–17): the look-through mix, the coherence with the class targets, the model's role. Invented figures.
 */
import { describe, it, expect, vi } from 'vitest';

// `targetsEffect` reaches the allocation summary, which loads the client SDK.
vi.mock('@/lib/firebase/config', () => ({ db: {}, auth: {} }));
import type { Asset, AssetClass } from '@/types/assets';
import type { ModelPortfolioWeight } from '@/types/modelPortfolio';
import {
  assessModelCoherence,
  assetsOutsideModel,
  classTargetPercentages,
  modelClassMix,
  modelRole,
} from '@/lib/utils/modelPortfolio';
import { modelWeightByClass } from '@/lib/utils/targetsEffect';

function asset(id: string, assetClass: AssetClass, extra: Partial<Asset> = {}): Asset {
  return {
    id,
    userId: 'u1',
    ticker: id.toUpperCase(),
    name: id,
    type: 'etf',
    assetClass,
    currency: 'EUR',
    quantity: 10,
    currentPrice: 100,
    lastPriceUpdate: new Date(0),
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...extra,
  };
}

const COMPOSITO = asset('composito', 'equity', {
  leverageRatio: 1.5,
  composition: [
    { assetClass: 'equity', percentage: 60 },
    { assetClass: 'bonds', percentage: 40 },
  ],
});
const TREND = asset('trend', 'trendFollowing');
const AZIONI = asset('azioni', 'equity');
const AZIONI_2X = asset('azioni2x', 'equity', { leverageRatio: 2 });
const ORO = asset('oro', 'commodity', { type: 'commodity' });
const CARRY = asset('carry', 'carry');
const ALL = [COMPOSITO, TREND, AZIONI, AZIONI_2X, ORO, CARRY];
const BY_ID = new Map(ALL.map((a) => [a.id, a]));

function weights(entries: Array<[string, number]>): ModelPortfolioWeight[] {
  return entries.map(([assetId, targetPercentage]) => ({ assetId, targetPercentage }));
}

const MODEL_A = weights([['composito', 40], ['trend', 18], ['azioni', 20], ['azioni2x', 6], ['oro', 8], ['carry', 8]]);
const MODEL_B = weights([['composito', 33.33], ['trend', 20], ['azioni', 13.33], ['azioni2x', 13.33], ['oro', 10], ['carry', 10]]);
const TARGETS_PCT = { equity: 70, bonds: 20, trendFollowing: 20, commodity: 10, carry: 10 };

describe('modelClassMix (look-through)', () => {
  it('R6 model A: the composite splits 0,9 / 0,6 per point, the 2× counts twice', () => {
    // 1,5× of 60/40 = 0,9 Azioni + 0,6 Obbligazioni per euro. Azioni 0,9·40 + 20 + 2·6 = 36 + 20 + 12 = 68;
    // Obbligazioni 0,6·40 = 24; Trend 18; Materie prime 8; Carry 8.
    const mix = modelClassMix(MODEL_A, BY_ID);
    expect(mix.equity).toBeCloseTo(68, 9);
    expect(mix.bonds).toBeCloseTo(24, 9);
    expect(mix.trendFollowing).toBeCloseTo(18, 9);
    expect(mix.commodity).toBeCloseTo(8, 9);
    expect(mix.carry).toBeCloseTo(8, 9);
  });

  it('criterion 15: Effetto dei target reads the look-through (68 / 24, not 66 / 0)', () => {
    // Before RB2: Azioni 40 + 20 + 6 = 66 (each weight once, by `assetClass`), Obbligazioni 0.
    const byClass = modelWeightByClass({ weights: MODEL_A }, ALL);
    expect(byClass.equity).toBeCloseTo(68, 9);
    expect(byClass.bonds).toBeCloseTo(24, 9);
  });

  it('a group reads its buyer; a row whose buyer is gone counts nowhere', () => {
    const mix = modelClassMix([{ assetId: 'azioni2x', targetPercentage: 50, memberAssetIds: ['azioni2x', 'azioni'] }, { assetId: 'gone', targetPercentage: 50 }], BY_ID);
    expect(mix).toEqual({ equity: 100 });
  });
});

describe('assessModelCoherence (D-RB4)', () => {
  it('criterion 14: model A is «da rivedere» on Obbligazioni, Materie prime and Carry', () => {
    // 5/25 bands 5 · 5 · 5 · 2,5 · 2,5, half 2,5 · 2,5 · 2,5 · 1,25 · 1,25.
    // Obbligazioni +4: 2,5 < 4 ≤ 5 → warning. Materie prime −2, Carry −2: 1,25 < 2 ≤ 2,5 → warning.
    // Azioni −2, Trend −2: ≤ 2,5 → coherent.
    const result = assessModelCoherence(modelClassMix(MODEL_A, BY_ID), TARGETS_PCT, { type: 'rule525' });
    const stateOf = Object.fromEntries(result.rows.map((row) => [row.assetClass, row.state]));
    expect(stateOf).toEqual({ equity: 'coherent', bonds: 'warning', trendFollowing: 'coherent', commodity: 'warning', carry: 'warning' });
    expect(result.state).toBe('warning');
    expect(result.rows.map((row) => row.assetClass)).toEqual(['equity', 'bonds', 'trendFollowing', 'carry', 'commodity']);
  });

  it('criterion 16: model B (rounded weights, Σ 99,99) is coherent', () => {
    // Azioni 0,9·33,33 + 13,33 + 2·13,33 = 29,997 + 13,33 + 26,66 = 69,987 (−0,013); Obbligazioni 0,6·33,33 = 19,998.
    const result = assessModelCoherence(modelClassMix(MODEL_B, BY_ID), TARGETS_PCT, { type: 'rule525' });
    expect(result.state).toBe('coherent');
  });

  it('beyond the whole band is a problem: a class the model does not hold', () => {
    const noCarry = weights([['composito', 40], ['trend', 20], ['azioni', 20], ['azioni2x', 10], ['oro', 10]]);
    const result = assessModelCoherence(modelClassMix(noCarry, BY_ID), TARGETS_PCT, { type: 'rule525' });
    // Carry 0 against 10: |−10| > 2,5 → problem.
    expect(result.rows.find((row) => row.assetClass === 'carry')).toMatchObject({ modelPct: 0, gapPp: -10, state: 'problem' });
    expect(result.state).toBe('problem');
  });

  it('the boundary is inclusive and a fixed band reads the same way', () => {
    // ±2: half band 1. Obbligazioni at 21 (+1) coherent, at 22 (+2) warning, at 22,5 problem.
    const band = { type: 'fixed' as const, pp: 2 };
    expect(assessModelCoherence({ bonds: 21 }, { bonds: 20 }, band).state).toBe('coherent');
    expect(assessModelCoherence({ bonds: 22 }, { bonds: 20 }, band).state).toBe('warning');
    expect(assessModelCoherence({ bonds: 22.5 }, { bonds: 20 }, band).state).toBe('problem');
  });
});

describe('classTargetPercentages', () => {
  it('a fixed amount is read over the base; classes at 0 stay out', () => {
    expect(
      classTargetPercentages(
        { equity: { targetPercentage: 80 }, cash: { targetPercentage: 0, useFixedAmount: true, fixedAmount: 5_000 }, crypto: { targetPercentage: 0 } },
        50_000,
      ),
    ).toEqual({ equity: 80, cash: 10 });
  });
});

describe('modelRole (D-RB3, criterion 17)', () => {
  const snapshot = (mode: 'reachable' | 'ideal' | 'targeted') => ({
    computedAt: new Date(0),
    mode,
    settingsUsed: {} as never,
    weights: [],
    objectives: [],
  });
  it('«Raggiungibile» is a stage; by hand, Ideale and «Con vendite mirate» are the final weights', () => {
    expect(modelRole({ optimizerSnapshot: snapshot('reachable') })).toBe('stage');
    expect(modelRole({ optimizerSnapshot: snapshot('ideal') })).toBe('final');
    expect(modelRole({ optimizerSnapshot: snapshot('targeted') })).toBe('final');
    expect(modelRole({})).toBe('final');
  });
});

describe('assetsOutsideModel (D-RB10)', () => {
  it('a tradable instrument with value the model does not name, never a cash account or a group member', () => {
    const extra = asset('extra', 'equity');
    const conto = asset('conto', 'cash', { type: 'cash' });
    const model: ModelPortfolioWeight[] = [{ assetId: 'azioni', targetPercentage: 100, memberAssetIds: ['azioni', 'azioni2x'] }];
    const outside = assetsOutsideModel(model, [AZIONI, AZIONI_2X, extra, conto], (a) => a.quantity * a.currentPrice);
    expect(outside.map((a) => a.id)).toEqual(['extra']);
  });
});
