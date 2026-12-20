/**
 * AR4 — the rebalance rule (doc/allocazione-revisione/README.md § 5.2, D-RA3, D-RA4, D-AR8).
 * Reference values are worked out by hand in the comments, never copied from the code's output.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));
import {
  applyRebalanceBand,
  bandForTarget,
  DEFAULT_REBALANCE_RULE,
  normalizeRebalanceRule,
  parseRebalanceRule,
  rebalanceRulesEqual,
  resolveRebalanceRule,
  type RebalanceRule,
} from '@/lib/utils/allocationUtils';
import { compareAllocations } from '@/lib/utils/allocationComparison';
import { describeBandTrial, describeRebalanceMethod, describeRebalanceRule } from '@/lib/utils/allocazioneNarrative';
import { narrativeToText } from '@/lib/utils/narrative';
import {
  composeTargetsWrite,
  isTargetsDirty,
  sliceTargets,
  targetsDraftReducer,
  createTargetsDraft,
} from '@/lib/utils/targetsDraft';
import type { Asset, AssetAllocationTarget } from '@/types/assets';

const SAVED: RebalanceRule = { band: { type: 'fixed', pp: 5 }, method: 'contributionsOnly' };
const EXCESS: RebalanceRule = { band: { type: 'rule525' }, method: 'excessOnly', sellTo: 'halfBand', minSaleEur: 1500 };
const TARGETS: AssetAllocationTarget = {
  equity: { targetPercentage: 60 },
  bonds: { targetPercentage: 10 },
  cash: { targetPercentage: 30 },
};

describe('resolveRebalanceRule', () => {
  it('is 5/25 selling and buying for an account that never chose (D-RA4)', () => {
    expect(resolveRebalanceRule(null)).toBe(DEFAULT_REBALANCE_RULE);
    expect(resolveRebalanceRule({})).toBe(DEFAULT_REBALANCE_RULE);
    expect(DEFAULT_REBALANCE_RULE).toEqual({ band: { type: 'rule525' }, method: 'trade' });
  });

  it('returns the saved rule', () => {
    expect(resolveRebalanceRule({ rebalanceRule: SAVED })).toEqual(SAVED);
  });

  it.each([
    ['an unknown band type', { band: { type: 'weird' }, method: 'trade' }],
    ['a pp below 0,5', { band: { type: 'fixed', pp: 0.2 }, method: 'trade' }],
    ['a pp above 50', { band: { type: 'fixed', pp: 51 }, method: 'trade' }],
    ['a pp that is not a number', { band: { type: 'fixed', pp: '3' }, method: 'trade' }],
    ['an unknown method', { band: { type: 'rule525' }, method: 'sell' }],
    ['no band', { method: 'trade' }],
    ['a string', 'rule525'],
  ])('reads %s as the default', (_name, value) => {
    expect(resolveRebalanceRule({ rebalanceRule: value })).toBe(DEFAULT_REBALANCE_RULE);
  });

  // Criterion 18 (doc/ribilanciamento-2027/README.md § 8).
  it('reads «Taglia il sovrappeso» with its defaults: half band, 1.000 € (criterion 18)', () => {
    expect(parseRebalanceRule({ band: { type: 'rule525' }, method: 'excessOnly' })).toEqual({ band: { type: 'rule525' }, method: 'excessOnly', sellTo: 'halfBand', minSaleEur: 1000 });
    expect(parseRebalanceRule({ band: { type: 'rule525' }, method: 'excessOnly', minSaleEur: -5 })?.minSaleEur).toBe(1000);
    expect(resolveRebalanceRule({ rebalanceRule: { band: { type: 'rule525' }, method: 'boh' } })).toBe(DEFAULT_REBALANCE_RULE);
    expect(resolveRebalanceRule({ rebalanceRule: EXCESS })).toEqual(EXCESS);
  });

  it('drops the minimum order from the other two methods', () => {
    expect(parseRebalanceRule({ band: { type: 'rule525' }, method: 'trade', minSaleEur: 500 })).toEqual({ band: { type: 'rule525' }, method: 'trade' });
  });

  it('accepts the edges 0,5 and 50', () => {
    expect(resolveRebalanceRule({ rebalanceRule: { band: { type: 'fixed', pp: 0.5 }, method: 'trade' } }).band).toEqual({ type: 'fixed', pp: 0.5 });
    expect(resolveRebalanceRule({ rebalanceRule: { band: { type: 'fixed', pp: 50 }, method: 'trade' } }).band).toEqual({ type: 'fixed', pp: 50 });
  });
});

describe('the band of the rule on a class (§ 5.2 reference values)', () => {
  // 5/25: min(5; target × 0,25). Target 60 → min(5; 15) = 5; target 10 → min(5; 2,5) = 2,5; target 4 → min(5; 1) = 1.
  it.each([
    [60, 5],
    [10, 2.5],
    [4, 1],
  ])('5/25 on a %s%% target is %s points', (target, expected) => {
    expect(bandForTarget({ type: 'rule525' }, target)).toBe(expected);
  });

  const asset = (id: string, assetClass: Asset['assetClass'], value: number): Asset =>
    ({ id, userId: 'u', ticker: id, name: id, type: 'etf', assetClass, currency: 'EUR', quantity: 1, currentPrice: value, lastPriceUpdate: new Date(0), createdAt: new Date(0), updatedAt: new Date(0) }) as Asset;
  // Equity 57 000 (57%), bonds 13 000 (13%), cash 30 000 (30%) of 100 000. Bonds target 10 → drift +3 pp.
  const assets = [asset('e', 'equity', 57000), asset('b', 'bonds', 13000), asset('c', 'cash', 30000)];

  it.each([
    ['5/25 (band 2,5)', { type: 'rule525' as const }, 'VENDI'],
    ['±5', { type: 'fixed' as const, pp: 5 }, 'OK'],
    ['±2', { type: 'fixed' as const, pp: 2 }, 'VENDI'],
  ])('Obbligazioni 13%% on a 10%% target, %s', (_name, band, action) => {
    const banded = applyRebalanceBand(compareAllocations(assets, TARGETS), band);
    expect(banded.byAssetClass.bonds.action).toBe(action);
  });
});

describe('the rule in the targets draft (D-AR8)', () => {
  const doc = (rule?: RebalanceRule) => ({ targets: TARGETS, ...(rule ? { rebalanceRule: rule } : {}) });

  it('seeds the draft with the resolved rule', () => {
    expect(sliceTargets(doc(), {}).rebalanceRule).toBe(DEFAULT_REBALANCE_RULE);
    expect(sliceTargets(doc(SAVED), {}).rebalanceRule).toEqual(SAVED);
  });

  it('lights the dot when the rule changes and clears it when it comes back', () => {
    const saved = sliceTargets(doc(), {});
    const edited = { ...saved, rebalanceRule: SAVED };
    expect(isTargetsDirty(edited, saved)).toBe(true);
    expect(isTargetsDirty({ ...edited, rebalanceRule: DEFAULT_REBALANCE_RULE }, saved)).toBe(false);
  });

  it('writes the rule with the targets when it changed', () => {
    const saved = sliceTargets(doc(), {});
    const result = composeTargetsWrite({ ...saved, rebalanceRule: SAVED }, saved);
    expect(result.ok && result.write.rebalanceRule).toEqual(SAVED);
  });

  it('does not write the rule when only the targets changed: «never chose» stays unchosen', () => {
    const saved = sliceTargets(doc(), {});
    const result = composeTargetsWrite(saved, saved);
    expect(result.ok).toBe(true);
    expect(result.ok && 'rebalanceRule' in result.write).toBe(false);
  });

  it('clamps a half-typed band to 0,5–50 at the write', () => {
    expect(normalizeRebalanceRule({ band: { type: 'fixed', pp: 0 }, method: 'trade' }).band).toEqual({ type: 'fixed', pp: 0.5 });
    expect(normalizeRebalanceRule({ band: { type: 'fixed', pp: 80 }, method: 'trade' }).band).toEqual({ type: 'fixed', pp: 50 });
    expect(rebalanceRulesEqual(normalizeRebalanceRule({ band: { type: 'fixed', pp: 0 }, method: 'trade' }), { band: { type: 'fixed', pp: 0.5 }, method: 'trade' })).toBe(true);
  });

  it('writes NOTHING when the targets are invalid — the rule never saves alone', () => {
    const saved = sliceTargets(doc(), {});
    const broken = { ...saved, rebalanceRule: SAVED, classes: { ...saved.classes, equity: { ...saved.classes.equity, targetPercentage: 10 } } };
    const result = composeTargetsWrite(broken, saved);
    expect(result.ok).toBe(false);
    expect(result.ok === false && 'write' in result).toBe(false);
  });

  it('lights the dot when only the minimum order changes, and clamps it to 0–100.000 at the write', () => {
    const saved = sliceTargets(doc(EXCESS), {});
    expect(isTargetsDirty({ ...saved, rebalanceRule: { ...EXCESS, minSaleEur: 2000 } }, saved)).toBe(true);
    expect(isTargetsDirty({ ...saved, rebalanceRule: { ...EXCESS } }, saved)).toBe(false);
    expect(normalizeRebalanceRule({ ...EXCESS, minSaleEur: 250000 }).minSaleEur).toBe(100000);
    expect(normalizeRebalanceRule({ ...EXCESS, minSaleEur: Number.NaN }).minSaleEur).toBe(1000);
  });

  it('the reducer sets the rule and «Annulla» (reset) brings the saved one back', () => {
    let state = targetsDraftReducer(createTargetsDraft(), { type: 'reset', document: doc(), fallbackTargets: TARGETS });
    state = targetsDraftReducer(state, { type: 'set', patch: { rebalanceRule: SAVED } });
    expect(state.slice.rebalanceRule).toEqual(SAVED);
    state = targetsDraftReducer(state, { type: 'reset', document: doc(), fallbackTargets: TARGETS });
    expect(state.slice.rebalanceRule).toBe(DEFAULT_REBALANCE_RULE);
  });
});

describe('the words', () => {
  it('reads 5/25 as a default', () => {
    expect(narrativeToText(describeRebalanceRule(DEFAULT_REBALANCE_RULE, true))).toBe(
      '5/25 (predefinita): una classe è fuori quando si sposta di 5 punti o di un quarto del suo target, il limite più stretto. Riporti al target: compri e vendi finché la classe torna al suo target. Rivedi ogni trimestre.',
    );
  });

  it('reads a fixed band and new-money-only', () => {
    const text = narrativeToText(describeRebalanceRule(SAVED));
    expect(text).toContain('±5%: una classe è fuori quando si sposta di più di 5,0 pp, qualunque sia il suo target.');
    expect(text).toContain('Solo versamenti: non vendi mai');
  });

  it('reads «Taglia il sovrappeso» with its minimum order (D-RB7)', () => {
    const text = narrativeToText(describeRebalanceRule(EXCESS)).replace(/[\u00a0\u202f]/g, ' ');
    expect(text).toContain('Tagli il sovrappeso: vendi solo le classi sopra la banda, fino a metà banda, con ordini da almeno 1.500 €');
  });

  it('gives the method\'s sentence and an example on the largest target (D-RB7, § 5.5)', () => {
    // Azioni 70%, 5/25: band min(5; 17,5) = 5 → 65–75; half band 2,5 → «vendi fino a 72,5».
    const { example } = describeRebalanceMethod(EXCESS, { label: 'Azioni', targetPercentage: 70 });
    expect(narrativeToText(example!)).toBe('Esempio: Azioni 70%, banda 65–75. Sopra 75 vendi fino a 72,5.');
  });

  it('says whether the pill is the rule or a trial (criteria 13, 14)', () => {
    expect(describeBandTrial({ band: { type: 'rule525' }, ruleBand: { type: 'rule525' } })).toEqual({ isRule: true, text: 'La tua regola' });
    expect(describeBandTrial({ band: { type: 'fixed', pp: 2 }, ruleBand: { type: 'fixed', pp: 5 } })).toEqual({ isRule: false, text: 'Prova · la tua regola è ±5%' });
  });
});
