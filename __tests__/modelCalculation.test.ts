/**
 * «Calcola il modello dai criteri» as it is read (doc/accumulo-semplice § 6, D-SP6). Figures invented and round; every expected
 * value is worked out by hand in the comment above it.
 */
import { describe, expect, it } from 'vitest';
import type { Asset, IdealAllocationSettings } from '@/types/assets';
import type { ObjectiveReport } from '@/lib/utils/weightOptimizer';
import { buildStandaloneCandidates, runOptimizer } from '@/lib/utils/weightOptimizer';
import { allocableBaseEur, buildCalculationResult, buildCalculationRows, formatCalculationDiff, trimPct } from '@/lib/utils/modelCalculation';

const plain = (text: string) => text.replace(/[\u00A0\u202F]/g, ' ');
const asset = (overrides: Partial<Asset>): Asset =>
  ({ id: 'a', userId: 'u', ticker: 'X', name: 'X', type: 'etf', assetClass: 'equity', currency: 'EUR', quantity: 1, currentPrice: 100, ...overrides }) as Asset;
const valueOf = (a: Asset) => a.quantity * a.currentPrice;
const objective = (overrides: Partial<ObjectiveReport>): ObjectiveReport => {
  const base = { id: 'class:equity', kind: 'class', label: 'Classe Azioni', priority: 'low', targetValue: 50, achievedValue: 50, ...overrides } as ObjectiveReport;
  const gapPp = base.kind === 'leverage' ? (base.achievedValue - base.targetValue) * 100 : base.achievedValue - base.targetValue;
  return { ...base, gapPp: overrides.gapPp ?? gapPp };
};
const BAND = { type: 'rule525' } as const;
const valuesOf = (objectives: ObjectiveReport[], reference: string | null = 'Indice') =>
  buildCalculationResult(objectives, BAND, reference).map((row) => [row.label, plain(row.value), row.missed]);

describe('allocableBaseEur', () => {
  it('sums tradable and frozen instruments, never an excluded one or a debt', () => {
    // 1.000 + 500 (frozen); the excluded 2.000 and the −300 loan stay out.
    const assets = [
      asset({ id: 'etf', quantity: 10 }),
      asset({ id: 'frozen', quantity: 5, allocationRole: 'frozen' }),
      asset({ id: 'out', quantity: 20, allocationRole: 'excluded' }),
      asset({ id: 'debt', quantity: -3 }),
    ];
    expect(allocableBaseEur(assets, valueOf)).toBe(1500);
  });
});

describe('buildCalculationResult', () => {
  it('counts the classes against the whole band, edge included, and skips a class without a target', () => {
    // 5/25: 50 → ±5, 20 → ±5, 10 → ±2,5. 55 is on the edge (in), 26 is out by 1, 12,4 is in; gold has no target.
    const rows = valuesOf([
      objective({ achievedValue: 55 }),
      objective({ id: 'class:bonds', targetValue: 20, achievedValue: 26 }),
      objective({ id: 'class:commodity', targetValue: 10, achievedValue: 12.4 }),
      objective({ id: 'class:crypto', targetValue: 0, achievedValue: 3 }),
    ]);
    expect(rows).toEqual([['Classi in banda', '2 su 3', true]]);
  });

  it('reads the leverage as the target only when the two print the same', () => {
    expect(valuesOf([objective({ id: 'leverage', kind: 'leverage', targetValue: 1.3, achievedValue: 1.297 })])).toEqual([['Leva', '1,30×, come il target', false]]);
    expect(valuesOf([objective({ id: 'leverage', kind: 'leverage', targetValue: 1.3, achievedValue: 1.21 })])).toEqual([['Leva', '1,21× (target 1,30×)', false]]);
  });

  it('reads the geography as the index within a point, else by its largest gap', () => {
    const geo = (us: number) => [
      objective({ id: 'geo:us', kind: 'geo', targetValue: 60, achievedValue: us }),
      objective({ id: 'geo:emerging', kind: 'geo', targetValue: 10, achievedValue: 10.5 }),
    ];
    expect(valuesOf(geo(61))).toEqual([['Geografia', 'come Indice', false]]);
    // 60 − 55,5 = 4,5: a gap below the target counts as much as one above.
    expect(valuesOf(geo(55.5))).toEqual([['Geografia', 'scarto max 4,5 pp da Indice', false]]);
  });

  it('gives the sub-categories a row per class', () => {
    const rows = valuesOf([
      objective({ id: 'factor:equity:Value: small', kind: 'factor', targetValue: 30, achievedValue: 27 }),
      objective({ id: 'factor:equity:Momentum', kind: 'factor', targetValue: 20, achievedValue: 21 }),
      objective({ id: 'factor:bonds:Lunga', kind: 'factor', targetValue: 40, achievedValue: 40 }),
    ]);
    expect(rows).toEqual([
      ['Sottocategorie di Azioni', 'scarto max 3,0 pp', false],
      ['Sottocategorie di Obbligazioni', 'come i target', false],
    ]);
  });

  it('reads a cap as reached, with room, or exceeded', () => {
    const cap = (achievedValue: number) => objective({ id: 'group:g', kind: 'group', label: 'Gruppo Strumenti a leva', targetValue: 40, achievedValue });
    expect(valuesOf([cap(40)])).toEqual([['Strumenti a leva', '40%, come il tetto', false]]);
    expect(valuesOf([cap(29.2)])).toEqual([['Strumenti a leva', '29,2% (tetto 40%)', false]]);
    expect(valuesOf([cap(42)])).toEqual([['Strumenti a leva', '42%, oltre il tetto di 40%', true]]);
  });

  it('says nothing about a criterion that is off', () => {
    expect(valuesOf([])).toEqual([]);
  });
});

describe('buildCalculationRows', () => {
  const candidates = [
    { key: 'a', label: 'A', heldEur: 2000 },
    { key: 'b', label: 'B', heldEur: 5000 },
    { key: 'c', label: 'C', heldEur: 3000 },
    { key: 'd', label: 'D', heldEur: 0 },
  ];
  const weights = [
    { key: 'a', label: 'A', currentPct: 20, proposedPct: 0 },
    { key: 'b', label: 'B', currentPct: 50, proposedPct: 40 },
    { key: 'c', label: 'C', currentPct: 30, proposedPct: 35 },
    { key: 'd', label: 'D', currentPct: 0, proposedPct: 25 },
  ];

  it('puts the largest purchase first and what leaves the model last', () => {
    // On 10.000 €: D 0 → 25 = +2.500; C 30 → 35 = +500; B 50 → 40 = −1.000; A 20 → 0 = −2.000, out.
    const rows = buildCalculationRows(candidates, weights, 10000, 'change');
    expect(rows.map((row) => [row.key, Math.round(row.diffEur!)])).toEqual([['d', 2500], ['c', 500], ['b', -1000], ['a', -2000]]);
  });

  it('selling little, the rows keep today’s order whatever the calculation answers, and stand before it', () => {
    expect(buildCalculationRows(candidates, weights, 10000, 'today').map((row) => row.key)).toEqual(['b', 'c', 'a', 'd']);
    const before = buildCalculationRows(candidates, null, 10000, 'today');
    expect(before.map((row) => [row.key, row.modelPct, row.diffEur])).toEqual([['b', null, null], ['c', null, null], ['a', null, null], ['d', null, null]]);
  });

  it('prints whole euros with the typographic minus and a decimal only when there is one', () => {
    expect(plain(formatCalculationDiff(8092.4))).toBe('+8.092 €');
    expect(plain(formatCalculationDiff(-4043.2))).toBe('−4.043 €');
    expect(plain(formatCalculationDiff(-0.3))).toBe('0 €');
    expect([trimPct(20), trimPct(39.08)]).toEqual(['20%', '39,1%']);
  });
});

describe('the same figures as the window with the amount left empty (D-SP6)', () => {
  it('targets 60/40 on 7.000 + 3.000 € sell 1.000 € of equity to buy as many bonds', () => {
    // Base 10.000. One instrument per class: 60% = 6.000 (−1.000), 40% = 4.000 (+1.000). An amount in the base would move both.
    const assets = [asset({ id: 'eq', name: 'EQ', quantity: 70 }), asset({ id: 'bo', name: 'BO', quantity: 30, assetClass: 'bonds' }), asset({ id: 'cash', type: 'cash', assetClass: 'cash', quantity: 50, allocationRole: 'excluded' })];
    const settings: IdealAllocationSettings = { enabled: true, classPriority: 'essential', leveragePriority: 'off', factorObjectives: [], geography: null, instrumentLimits: [], groupLimits: [] };
    const baseEur = allocableBaseEur(assets, valueOf);
    const standalone = buildStandaloneCandidates(assets, baseEur, valueOf);
    const result = runOptimizer({
      positions: standalone.positions,
      assetsById: new Map(assets.map((a) => [a.id, a])),
      profilesByTicker: new Map(),
      referenceCountries: null,
      settings,
      mode: 'ideal',
      baseEur,
      valueOf,
      targets: { equity: { targetPercentage: 60 }, bonds: { targetPercentage: 40 } },
      referenceAreas: null,
      referenceEstimatedShare: 0,
      targetLeverageRatio: 1,
      fixBounds: standalone.fixBounds,
      classBand: BAND,
    });
    const rows = buildCalculationRows([{ key: 'eq', label: 'EQ', heldEur: 7000 }, { key: 'bo', label: 'BO', heldEur: 3000 }], result.weights, baseEur, 'change');
    expect(baseEur).toBe(10000);
    expect(rows.map((row) => [row.key, row.modelPct, Math.round(row.diffEur!)])).toEqual([['bo', 40, 1000], ['eq', 60, -1000]]);
    expect(valuesOf(result.objectives)).toEqual([['Classi in banda', '2 su 2', false]]);
  });
});
