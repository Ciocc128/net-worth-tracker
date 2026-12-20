/**
 * RC2 — the cadence in the saved rule (D-RC14, doc/ribilanciamento-2027/revisione-trimestrale.md § 5.9).
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_REBALANCE_RULE,
  normalizeRebalanceRule,
  parseRebalanceRule,
  rebalanceRuleForMergeWrite,
  rebalanceRulesEqual,
  resolveReviewEvery,
  type RebalanceRule,
} from '@/lib/utils/allocationUtils';
import { composeTargetsWrite, isTargetsDirty, sliceTargets } from '@/lib/utils/targetsDraft';
import type { AssetAllocationTarget } from '@/types/assets';

const EXCESS: RebalanceRule = { band: { type: 'rule525' }, method: 'excessOnly', sellTo: 'halfBand', minSaleEur: 1000 };

describe('reviewEvery in the rule', () => {
  it('is the quarter when absent or invalid, and the saved one otherwise', () => {
    expect(resolveReviewEvery(DEFAULT_REBALANCE_RULE)).toBe('quarter');
    expect(resolveReviewEvery({ reviewEvery: 'weekly' as never })).toBe('quarter');
    expect(resolveReviewEvery({ reviewEvery: 'year' })).toBe('year');
  });

  it('parse keeps a valid non-default cadence with every method, and drops the default or an invalid one', () => {
    expect(parseRebalanceRule({ band: { type: 'rule525' }, method: 'trade', reviewEvery: 'month' })).toEqual({ band: { type: 'rule525' }, method: 'trade', reviewEvery: 'month' });
    expect(parseRebalanceRule({ ...EXCESS, reviewEvery: 'semester' })).toEqual({ ...EXCESS, reviewEvery: 'semester' });
    expect(parseRebalanceRule({ ...EXCESS, reviewEvery: 'quarter' })).toEqual(EXCESS);
    expect(parseRebalanceRule({ ...EXCESS, reviewEvery: 'daily' })).toEqual(EXCESS);
  });

  it('normalize keeps the cadence across a method change, and writes no default', () => {
    expect(normalizeRebalanceRule({ ...EXCESS, method: 'contributionsOnly', reviewEvery: 'year' })).toEqual({ band: { type: 'rule525' }, method: 'contributionsOnly', reviewEvery: 'year' });
    expect(normalizeRebalanceRule({ ...EXCESS, reviewEvery: 'quarter' })).toEqual(EXCESS);
  });

  it('two rules that differ only in cadence are different; absent equals the quarter', () => {
    expect(rebalanceRulesEqual(EXCESS, { ...EXCESS, reviewEvery: 'month' })).toBe(false);
    expect(rebalanceRulesEqual(EXCESS, { ...EXCESS, reviewEvery: 'quarter' })).toBe(true);
  });

  it('a merge write deletes a stored cadence when the rule goes back to the quarter', () => {
    const DELETE = Symbol('deleteField');
    expect(rebalanceRuleForMergeWrite(EXCESS, DELETE)).toEqual({ ...EXCESS, reviewEvery: DELETE });
    expect(rebalanceRuleForMergeWrite({ ...EXCESS, reviewEvery: 'month' }, DELETE)).toEqual({ ...EXCESS, reviewEvery: 'month' });
  });

  it('rides the targets draft: the dot lights and «Salva i target» writes it', () => {
    const targets: AssetAllocationTarget = { equity: { targetPercentage: 60 }, bonds: { targetPercentage: 40 } };
    const saved = sliceTargets({ targets, rebalanceRule: EXCESS }, {});
    const edited = { ...saved, rebalanceRule: { ...saved.rebalanceRule, reviewEvery: 'year' as const } };
    expect(isTargetsDirty(edited, saved)).toBe(true);
    const result = composeTargetsWrite(edited, saved);
    expect(result.ok && result.write.rebalanceRule).toEqual({ ...EXCESS, reviewEvery: 'year' });
  });
});
