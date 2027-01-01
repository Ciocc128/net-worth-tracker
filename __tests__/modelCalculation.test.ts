/**
 * «Calcola il modello dai criteri» as it is read (doc/accumulo-semplice § 6, D-SP6). Figures invented and round; every expected
 * value is worked out by hand in the comment above it.
 */
import { describe, expect, it } from 'vitest';
import type { Asset, AssetAllocationTarget, IdealAllocationSettings } from '@/types/assets';
import type { ObjectiveReport, OptimizerCandidate, OptimizerSaleInput } from '@/lib/utils/weightOptimizer';
import { buildStandaloneCandidates, optimizeWeights, runOptimizer } from '@/lib/utils/weightOptimizer';
import { describeTargetedSaleTotal } from '@/lib/utils/weightOptimizerNarrative';
import { allocableBaseEur, buildCalculationResult, buildCalculationRows, calculationReadState, formatCalculationDiff, savingRescales, trimPct } from '@/lib/utils/modelCalculation';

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
/** The targets the class objectives were built on, with nothing set aside as fixed cash. */
const targetsOf = (objectives: ObjectiveReport[]) =>
  Object.fromEntries(objectives.filter((o) => o.kind === 'class').map((o) => [o.id.split(':')[1], { targetPercentage: o.targetValue }])) as AssetAllocationTarget;
const valuesOf = (objectives: ObjectiveReport[], reference: string | null = 'Indice', targets = targetsOf(objectives)) =>
  buildCalculationResult(objectives, BAND, reference, targets, 10000).map((row) => [row.label, plain(row.value), row.missed]);

const SETTINGS: IdealAllocationSettings = { enabled: true, classPriority: 'essential', leveragePriority: 'off', factorObjectives: [], geography: null, instrumentLimits: [], groupLimits: [] };
/** An instrument the solver cannot move from `pct`: its reports are then exact, on hand-worked weights. */
const held = (key: string, pct: number, exposurePerEuro: OptimizerCandidate['exposurePerEuro'], extra: Partial<OptimizerCandidate> = {}): OptimizerCandidate => ({
  key, assetIds: [key], buyAssetId: key, label: key, currentValueEur: pct * 100, exposurePerEuro, factorPerEuro: {}, areaPerEuro: null, areaEstimatedPerEuro: 0, fixedValueEur: 0, lowerPct: pct, upperPct: pct, ...extra,
});
const REFERENCE_AREAS = { us: 0.6, developedExUs: 0.3, emerging: 0.1 } as Parameters<typeof optimizeWeights>[0]['referenceAreas'];
const solve = (candidates: OptimizerCandidate[], targets: AssetAllocationTarget, settings: Partial<IdealAllocationSettings> = {}) =>
  optimizeWeights({ candidates, baseEur: 10000, targets, settings: { ...SETTINGS, ...settings }, referenceAreas: REFERENCE_AREAS, referenceEstimatedShare: 0, mode: 'ideal', targetLeverageRatio: 1, classBand: BAND });
const equityXY = (targetPercentage: number, x: number, y: number) =>
  ({ targetPercentage, subCategoryConfig: { enabled: true, categories: ['X', 'Y'] }, subTargets: { X: x, Y: y } }) as AssetAllocationTarget[string];
const FACTOR = { factorObjectives: [{ assetClass: 'equity', priority: 'medium' }] } as Partial<IdealAllocationSettings>;
const GEO = { geography: { enabled: true, referenceIndexId: 'x', priority: 'medium' } } as unknown as Partial<IdealAllocationSettings>;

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
      objective({ targetValue: 100, achievedValue: 100 }),
      objective({ id: 'geo:us', kind: 'geo', targetValue: 60, achievedValue: us }),
      objective({ id: 'geo:emerging', kind: 'geo', targetValue: 10, achievedValue: 10.5 }),
    ];
    expect(valuesOf(geo(61))[1]).toEqual(['Geografia', 'come Indice', false]);
    // 60 − 55,5 = 4,5: a gap below the target counts as much as one above.
    expect(valuesOf(geo(55.5))[1]).toEqual(['Geografia', 'scarto max 4,5 pp da Indice', false]);
  });

  it('gives the sub-categories a row per class', () => {
    const rows = valuesOf([
      objective({}),
      objective({ id: 'class:bonds' }),
      objective({ id: 'factor:equity:Value: small', kind: 'factor', targetValue: 30, achievedValue: 27 }),
      objective({ id: 'factor:equity:Momentum', kind: 'factor', targetValue: 20, achievedValue: 21 }),
      objective({ id: 'factor:bonds:Lunga', kind: 'factor', targetValue: 40, achievedValue: 40 }),
    ]);
    expect(rows.slice(1)).toEqual([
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

  // Codex D2: the 1.000 € of fixed cash are set aside first, so equity aims at 90% of 10.000 €, not at its written 100%.
  it('counts the classes on the effective target when cash is a fixed amount', () => {
    const targets = { equity: { targetPercentage: 100 }, cash: { targetPercentage: 0, useFixedAmount: true, fixedAmount: 1000 } } as unknown as AssetAllocationTarget;
    // Equity 100 against 90 ± 5 is out, cash 0 against 10 ± 2,5 is out.
    expect(valuesOf(solve([held('eq', 100, { equity: 1 })], targets).objectives, null, targets)).toEqual([['Classi in banda', '0 su 2', true]]);
  });

  // Codex D3: the solver measures the gap on the class TARGET (here 100·(0,10 − 0,6·0,10)/0,5 = 8); within the class X is 100%, not 60%.
  it('reads the sub-categories on the class as proposed, not on its target', () => {
    const targets = { equity: equityXY(50, 60, 40), bonds: { targetPercentage: 50 } } as AssetAllocationTarget;
    const { objectives } = solve([held('x', 10, { equity: 1 }, { factorPerEuro: { equity: { X: 1 } } }), held('bo', 90, { bonds: 1 })], targets, FACTOR);
    expect(objectives.find((o) => o.id === 'factor:equity:X')!.gapPp).toBeCloseTo(8, 6);
    expect(valuesOf(objectives, null, targets)[1]).toEqual(['Sottocategorie di Azioni', 'scarto max 40,0 pp', false]);
  });

  it('has nothing to compare when the class is not held', () => {
    const targets = { equity: equityXY(50, 60, 40), bonds: { targetPercentage: 50 } } as AssetAllocationTarget;
    const { objectives } = solve([held('bo', 100, { bonds: 1 })], targets, { ...FACTOR, ...GEO });
    expect(valuesOf(objectives, 'Indice', targets).slice(1)).toEqual([
      ['Sottocategorie di Azioni', 'nessuna esposizione', false],
      ['Geografia', 'nessuna esposizione', false],
    ]);
  });

  it('never reads a geography without data as the index, and says how much of it has data', () => {
    const targets = { equity: { targetPercentage: 100 } } as AssetAllocationTarget;
    expect(valuesOf(solve([held('eq', 100, { equity: 1 })], targets, GEO).objectives)[1]).toEqual(['Geografia', 'dati mancanti', false]);
    // Half without data, the other half all US: 100 − 60 = 40 points on the half that can be read (the solver says 20).
    const half = solve([held('us', 50, { equity: 1 }, { areaPerEuro: { us: 1, developedExUs: 0, emerging: 0 } as OptimizerCandidate['areaPerEuro'] }), held('dark', 50, { equity: 1 })], targets, GEO);
    expect(valuesOf(half.objectives)[1]).toEqual(['Geografia', 'scarto max 40,0 pp da Indice (copertura dati 50%)', false]);
  });

  // Codex B4: A/B at 5/95 against 4/96 is one point exactly; the solver answers 1,0000000000000009.
  it('keeps the one-point edge inside, whatever the float noise', () => {
    const targets = { equity: equityXY(100, 4, 96) } as AssetAllocationTarget;
    const { objectives } = solve([held('a', 5, { equity: 1 }, { factorPerEuro: { equity: { X: 1 } } }), held('b', 95, { equity: 1 }, { factorPerEuro: { equity: { Y: 1 } } })], targets, FACTOR);
    expect(valuesOf(objectives)[1]).toEqual(['Sottocategorie di Azioni', 'come i target', false]);
  });

  // Codex B2: a cap has up to four decimals; rounding first read 40% against 39,96% as «come il tetto».
  it('compares a cap before rounding it, and prints the decimals that tell the two apart', () => {
    const targets = { equity: { targetPercentage: 40 }, bonds: { targetPercentage: 60 } } as AssetAllocationTarget;
    const capped = (maxPct: number) => {
      const groupLimits = [{ id: 'g', label: 'A', assetIds: ['a'], maxPct, priority: 'low' }] as unknown as IdealAllocationSettings['groupLimits'];
      return valuesOf(solve([held('a', 40, { equity: 1 }), held('b', 60, { bonds: 1 })], targets, { groupLimits }).objectives)[1];
    };
    expect(capped(39.96)).toEqual(['A', '40%, oltre il tetto di 39,96%', true]);
    expect(capped(40.04)).toEqual(['A', '40% (tetto 40,04%)', false]);
    expect(capped(40)).toEqual(['A', '40%, come il tetto', false]);
  });

  // Codex R1: 4.015 € of 10.000 locked under a cap of 40,15%; the solver answers 40,150000000000006, which rounds to the other side.
  it('reads a weight on its cap as on it, whatever the float noise', () => {
    const cap = (achievedValue: number, targetValue = 40.15) => valuesOf([objective({ id: 'group:g', kind: 'group', label: 'Gruppo A', targetValue, achievedValue })])[0];
    const onCap = ['A', '40,15%, come il tetto', false];
    expect(cap(40.150000000000006)).toEqual(onCap);
    expect(cap(40.15)).toEqual(onCap);
    expect(cap(40.149999999999994)).toEqual(onCap);
    // One hundredth over, or under, is still told apart.
    expect(cap(40.16)).toEqual(['A', '40,2%, oltre il tetto di 40,15%', true]);
    expect(cap(40.14)).toEqual(['A', '40,1% (tetto 40,15%)', false]);

    const locked = (key: string, pct: number, assetClass: 'equity' | 'bonds') => held(key, pct, { [assetClass]: 1 }, { taxPerEuroSold: 0.13 });
    const groupLimits = [{ id: 'g', label: 'A', assetIds: ['a'], maxPct: 40.15, priority: 'low' }] as unknown as IdealAllocationSettings['groupLimits'];
    const targets = { equity: { targetPercentage: 30 }, bonds: { targetPercentage: 70 } } as AssetAllocationTarget;
    const { objectives } = optimizeWeights({
      candidates: [locked('a', 40.15, 'equity'), locked('b', 59.85, 'bonds')], baseEur: 10000, targets, settings: { ...SETTINGS, groupLimits },
      referenceAreas: null, referenceEstimatedShare: 0, mode: 'targeted', targetLeverageRatio: 1, sale: { taxCapEur: 500, lockedKeys: ['a'] }, classBand: BAND,
    });
    expect(valuesOf(objectives, null, targets)[1]).toEqual(onCap);
  });

  // Codex R2: 50 € half in equity, all US, beside 9.950 € of equity without data: 25 / 9.975 = 0,25% is not «0%».
  it('never prints a positive coverage as zero, nor rounds it on float noise', () => {
    const targets = { equity: { targetPercentage: 100 } } as AssetAllocationTarget;
    const { objectives } = solve([held('a', 0.5, { equity: 0.5, bonds: 0.5 }, { areaPerEuro: { us: 0.5, developedExUs: 0, emerging: 0 } as OptimizerCandidate['areaPerEuro'] }), held('b', 99.5, { equity: 1 })], targets, GEO);
    expect(valuesOf(objectives, 'Indice', targets)[1]).toEqual(['Geografia', 'scarto max 40,0 pp da Indice (copertura dati 0,3%)', false]);
    const covered = (coveragePct: number) =>
      valuesOf([objective({ targetValue: 100, achievedValue: 100 }), objective({ id: 'geo:us', kind: 'geo', targetValue: 60, achievedValue: 60, coveragePct })])[1][1];
    expect(covered(37.49999999999999)).toBe('come Indice (copertura dati 37,5%)');
    expect(covered(0.02)).toBe('come Indice (copertura dati sotto 0,1%)');
    expect(covered(99.7)).toBe('come Indice (copertura dati 99,7%)');
    expect(covered(99.99999999999999)).toBe('come Indice');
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

  it('puts what leaves last even when another sale is larger', () => {
    // A 5 → 0 = −500 leaves; B 65 → 40 = −2.500 stays: by difference alone B would be last.
    const small = [{ key: 'a', label: 'A', heldEur: 500 }, { key: 'b', label: 'B', heldEur: 6500 }, { key: 'c', label: 'C', heldEur: 3000 }];
    const answer = [{ key: 'a', label: 'A', currentPct: 5, proposedPct: 0 }, { key: 'b', label: 'B', currentPct: 65, proposedPct: 40 }, { key: 'c', label: 'C', currentPct: 30, proposedPct: 60 }];
    expect(buildCalculationRows(small, answer, 10000, 'change').map((row) => row.key)).toEqual(['c', 'b', 'a']);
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

/** The window's own pipeline: base, candidates, solver. */
function calculate(assets: Asset[], targets: AssetAllocationTarget, sale?: OptimizerSaleInput) {
  const baseEur = allocableBaseEur(assets, valueOf);
  const standalone = buildStandaloneCandidates(assets, baseEur, valueOf);
  const result = runOptimizer({
    positions: standalone.positions,
    assetsById: new Map(assets.map((a) => [a.id, a])),
    profilesByTicker: new Map(),
    referenceCountries: null,
    settings: SETTINGS,
    mode: sale ? 'targeted' : 'ideal',
    baseEur,
    valueOf,
    targets,
    referenceAreas: null,
    referenceEstimatedShare: 0,
    targetLeverageRatio: 1,
    fixBounds: standalone.fixBounds,
    sale,
    classBand: BAND,
  });
  return { baseEur, result, pct: Object.fromEntries(result.weights.map((w) => [w.key, w.proposedPct])) };
}

describe('the same figures as the window with the amount left empty (D-SP6)', () => {
  // Bought at 50, worth 100: half of a sale is gain, taxed 26% = 0,13 € per € sold.
  const taxed = { averageCost: 50, taxRate: 26 };
  const assets = [
    asset({ id: 'eq', name: 'EQ', quantity: 70, ...taxed }),
    asset({ id: 'bo', name: 'BO', quantity: 30, assetClass: 'bonds', ...taxed }),
    asset({ id: 'cash', type: 'cash', assetClass: 'cash', quantity: 50, allocationRole: 'excluded' }),
  ];
  const targets = { equity: { targetPercentage: 60 }, bonds: { targetPercentage: 40 } } as AssetAllocationTarget;

  it('targets 60/40 on 7.000 + 3.000 € sell 1.000 € of equity to buy as many bonds', () => {
    // Base 10.000. One instrument per class: 60% = 6.000 (−1.000), 40% = 4.000 (+1.000). An amount in the base would move both.
    const { baseEur, result } = calculate(assets, targets);
    const rows = buildCalculationRows([{ key: 'eq', label: 'EQ', heldEur: 7000 }, { key: 'bo', label: 'BO', heldEur: 3000 }], result.weights, baseEur, 'change');
    expect(baseEur).toBe(10000);
    expect(rows.map((row) => [row.key, row.modelPct, Math.round(row.diffEur!)])).toEqual([['bo', 40, 1000], ['eq', 60, -1000]]);
    expect(valuesOf(result.objectives)).toEqual([['Classi in banda', '2 su 2', false]]);
  });

  it('selling little: nothing at cap 0, 1.000 € and 130 € of tax when the cap leaves room', () => {
    expect(calculate(assets, targets, { taxCapEur: 0, lockedKeys: [] }).pct).toEqual({ eq: 70, bo: 30 });
    const free = calculate(assets, targets, { taxCapEur: 500, lockedKeys: [] });
    expect(free.pct).toEqual({ eq: 60, bo: 40 });
    expect(Math.round(free.result.sale!.taxEur)).toBe(130);
  });

  // Codex B3: a cap that does not bind is not «Partire da zero» when a lock keeps A at 50%.
  it('does not call the weights those of «Partire da zero» when a lock keeps them apart', () => {
    const three = [
      asset({ id: 'a', quantity: 50, ...taxed }),
      asset({ id: 'b', quantity: 30, assetClass: 'bonds', ...taxed }),
      asset({ id: 'c', quantity: 20, assetClass: 'commodity', ...taxed }),
    ];
    const mix = { equity: { targetPercentage: 30 }, bonds: { targetPercentage: 20 }, commodity: { targetPercentage: 50 } } as AssetAllocationTarget;
    const locked = calculate(three, mix, { taxCapEur: 1000, lockedKeys: ['a'] });
    expect(calculate(three, mix).pct).toEqual({ a: 30, b: 20, c: 50 });
    expect(locked.pct).toEqual({ a: 50, b: 10, c: 40 });
    // B 30 → 10 = 2.000 € sold · 0,13 = 260 €.
    expect(plain(describeTargetedSaleTotal(locked.result.sale!))).toBe('Vendi 2.000 €, paghi circa 260 € di tasse: il tetto di 1.000 € non limita le vendite.');
  });
});

describe('calculationReadState (Codex D1, B1)', () => {
  it('is ready only on a read that ended well', () => {
    const read = (isSuccess: boolean, isError: boolean, fetchStatus: 'fetching' | 'paused' | 'idle') => calculationReadState({ isSuccess, isError, fetchStatus });
    expect(read(false, false, 'fetching')).toBe('reading');
    expect(read(true, false, 'idle')).toBe('ready');
    // Cached data being re-read, or waiting for the network, can still change under the window.
    expect(read(true, false, 'fetching')).toBe('reading');
    expect(read(true, false, 'paused')).toBe('offline');
    expect(read(false, false, 'paused')).toBe('offline');
    // A failed read, with or without data left over from before.
    expect(read(false, true, 'idle')).toBe('failed');
    // Not started yet.
    expect(read(false, false, 'idle')).toBe('reading');
  });
});

describe('savingRescales (Codex D4)', () => {
  it('is true only when the saved weights differ from those on screen', () => {
    // Two frozen instruments: nothing is saved. A frozen one at 0%: the others already make 100.
    expect(savingRescales([])).toBe(false);
    expect(savingRescales([60, 40])).toBe(false);
    // 20% frozen out; the solver's own 49,5 + 50, saved as 49,75 + 50,25.
    expect(savingRescales([50, 30])).toBe(true);
    expect(savingRescales([49.5, 50])).toBe(true);
  });
});
