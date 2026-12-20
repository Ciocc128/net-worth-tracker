/**
 * D-RB13 — in Ideale and «Con vendite mirate» the classes are a CONSTRAINT within half the saved band,
 * not a criterion (doc/ribilanciamento-2027/README.md § 5.7, criterion 17b). Invented, round figures.
 */
import { describe, it, expect } from 'vitest';
import type { AssetAllocationTarget, AssetClass, IdealAllocationSettings } from '@/types/assets';
import {
  optimizeWeights,
  DEFAULT_IDEAL_ALLOCATION,
  CLASS_CONSTRAINT_TOLERANCE_PP,
  type OptimizerCandidate,
  type OptimizerInput,
  type OptimizerResult,
} from '@/lib/utils/weightOptimizer';
import type { RebalanceBand } from '@/lib/utils/allocationUtils';

function candidate(key: string, exposurePerEuro: Partial<Record<AssetClass, number>>, currentValueEur = 10_000): OptimizerCandidate {
  return {
    key,
    assetIds: [key],
    buyAssetId: key,
    label: key,
    currentValueEur,
    exposurePerEuro,
    factorPerEuro: {},
    areaPerEuro: null,
    areaEstimatedPerEuro: 0,
    fixedValueEur: 0,
    lowerPct: 0,
    upperPct: 100,
    taxPerEuroSold: 0,
  };
}

/** The candidates of model A (§ 8): a 90/60 composite, Trend, Azioni, Azioni 2×, Oro ETC, Carry. */
const MODEL_A_CANDIDATES: OptimizerCandidate[] = [
  candidate('composito', { equity: 0.9, bonds: 0.6 }),
  candidate('trend', { trendFollowing: 1 }),
  candidate('azioni', { equity: 1 }),
  candidate('azioni2x', { equity: 2 }),
  candidate('oro', { commodity: 1 }),
  candidate('carry', { carry: 1 }),
];

function target(pct: number): AssetAllocationTarget[string] {
  return { targetPercentage: pct };
}

/** 70 · 20 · 20 · 10 · 10, Σ 130. */
const TARGETS: AssetAllocationTarget = {
  equity: target(70),
  bonds: target(20),
  trendFollowing: target(20),
  commodity: target(10),
  carry: target(10),
};

const RULE_525: RebalanceBand = { type: 'rule525' };
const HALF_BAND: Record<string, number> = { equity: 2.5, bonds: 2.5, trendFollowing: 2.5, commodity: 1.25, carry: 1.25 };

function settings(overrides: Partial<IdealAllocationSettings> = {}): IdealAllocationSettings {
  return { ...DEFAULT_IDEAL_ALLOCATION, enabled: true, ...overrides };
}

function input(overrides: Partial<OptimizerInput> = {}): OptimizerInput {
  return {
    candidates: MODEL_A_CANDIDATES,
    baseEur: 60_000,
    targets: TARGETS,
    settings: settings({ classPriority: 'essential', leveragePriority: 'high' }),
    referenceAreas: null,
    referenceEstimatedShare: 0,
    mode: 'ideal',
    targetLeverageRatio: 1.45,
    ...overrides,
  };
}

function classMix(result: OptimizerResult, candidates: OptimizerCandidate[]): Record<string, number> {
  const mix: Record<string, number> = {};
  for (const weight of result.weights) {
    const c = candidates.find((cand) => cand.key === weight.key)!;
    for (const [cls, perEuro] of Object.entries(c.exposurePerEuro)) mix[cls] = (mix[cls] ?? 0) + weight.proposedPct * (perEuro ?? 0);
  }
  return mix;
}

function leverageOf(mix: Record<string, number>): number {
  return Object.values(mix).reduce((sum, v) => sum + v, 0) / 100;
}

describe('optimizeWeights — classes within half the band (D-RB13, criterion 17b)', () => {
  it('17b: with a 1,45× leverage criterion the classes stay within half the band and the leverage stops at 1,38×', () => {
    const result = optimizeWeights(input({ classBand: RULE_525 }));
    const mix = classMix(result, MODEL_A_CANDIDATES);
    // Hand LP (dossier § 8, 17b): weights w sum to 100; leverage = Σ exposure = 100 + 0,5·composito + azioni2x.
    // Azioni ≤ 72,5 and the weights' sum give azioni2x = trend + oro + carry + 0,1·composito − 27,5 (with
    // Azioni at 72,5) and azioni = 127,5 − 1,1·composito − 2·(trend + oro + carry) ≥ 0, so leverage ≤
    // 136,25 + 0,05·composito, largest at composito 37,5 (Obbligazioni 0,6 × 37,5 = 22,5, its edge):
    // 136,25 + 1,875 = 138,125 → 1,38125×.
    expect(leverageOf(mix)).toBeCloseTo(1.38125, 2);
    expect(Math.abs(leverageOf(mix) - 1.38125)).toBeLessThanOrEqual(0.005);
    for (const [cls, t] of Object.entries(TARGETS)) {
      expect(Math.abs((mix[cls] ?? 0) - t.targetPercentage)).toBeLessThanOrEqual(HALF_BAND[cls] + CLASS_CONSTRAINT_TOLERANCE_PP);
    }
    expect(result.classConstraint).toMatchObject({ satisfied: true, binding: true, missingClasses: [] });
    const leverage = result.objectives.find((o) => o.id === 'leverage')!;
    expect(leverage.targetValue).toBe(1.45);
    // The class rows are reported as constraints, with their half band.
    expect(result.objectives.find((o) => o.id === 'class:commodity')?.halfBandPp).toBe(1.25);
    // The band edges are internal: never reported, never a conflict.
    expect(result.objectives.some((o) => o.id.startsWith('band:'))).toBe(false);
    expect(result.conflicts.every((c) => !c.removedObjectiveId.startsWith('class:') && !c.removedObjectiveId.startsWith('band:'))).toBe(true);
  });

  it('today (classes a criterion at 1000) the same input stops lower: the value the ATE asked to measure', () => {
    const result = optimizeWeights(input());
    const mix = classMix(result, MODEL_A_CANDIDATES);
    expect(result.classConstraint).toBeUndefined();
    // Measured before the change (ATE § 9.2 asked for it), not hand-derived: classes at 1000 against leverage
    // at 100 pull each class towards its target and leave the leverage at 1,35×.
    expect(leverageOf(mix)).toBeCloseTo(1.35, 2);
  });

  it('without a band the result is the one of before RB2, bit for bit', () => {
    const before = optimizeWeights(input());
    const reachable = optimizeWeights(input({ mode: 'reachable', classBand: RULE_525 }));
    const reachablePlain = optimizeWeights(input({ mode: 'reachable' }));
    expect(reachable).toEqual(reachablePlain);
    expect(before.objectives.every((o) => o.halfBandPp === undefined)).toBe(true);
  });

  it('with no other criterion each class lands on its target (the soft pull inside the half band)', () => {
    const result = optimizeWeights(input({ classBand: RULE_525, settings: settings({ leveragePriority: 'off' }), targetLeverageRatio: 1.3 }));
    const mix = classMix(result, MODEL_A_CANDIDATES);
    // Hand: composito 33,33 · trend 20 · azioni 13,33 · azioni2x 13,33 · oro 10 · carry 10 (model B) hits every
    // target exactly; on half points each class lands within 0,5 points of it.
    for (const [cls, t] of Object.entries(TARGETS)) expect(Math.abs((mix[cls] ?? 0) - t.targetPercentage)).toBeLessThanOrEqual(0.5);
    expect(result.classConstraint?.satisfied).toBe(true);
  });

  it('a class with no candidate: «nessuno strumento candidato», the constraint is not met', () => {
    const withoutCarry = MODEL_A_CANDIDATES.filter((c) => c.key !== 'carry');
    const result = optimizeWeights(input({ candidates: withoutCarry, classBand: RULE_525 }));
    expect(result.classConstraint).toMatchObject({ satisfied: false, cause: 'noCandidate', missingClasses: ['carry'] });
  });

  it('the per-instrument limits can make the space empty: cause «limits», never a widened constraint', () => {
    // Trend capped at 10%: Trend can reach only 10 against 17,5 (20 − 2,5).
    const capped = MODEL_A_CANDIDATES.map((c) => (c.key === 'trend' ? { ...c, upperPct: 10 } : c));
    const result = optimizeWeights(input({ candidates: capped, classBand: RULE_525 }));
    expect(result.classConstraint).toMatchObject({ satisfied: false, cause: 'limits' });
    expect(result.classConstraint!.maxGapPp).toBeCloseTo(10, 1);
  });

  it('«Con vendite mirate» with a cap that does not bind holds the same constraint', () => {
    const ideal = optimizeWeights(input({ classBand: RULE_525 }));
    const targeted = optimizeWeights(input({ mode: 'targeted', classBand: RULE_525, sale: { taxCapEur: 1_000_000, lockedKeys: [] } }));
    expect(targeted.weights.map((w) => w.proposedPct)).toEqual(ideal.weights.map((w) => w.proposedPct));
    expect(targeted.classConstraint?.satisfied).toBe(true);
  });
});
