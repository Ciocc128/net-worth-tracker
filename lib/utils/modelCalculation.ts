/**
 * «Calcola il modello dai criteri» as it is READ (doc/accumulo-semplice/README.md § 6, D-SP6): the base of the
 * calculation, the result in one row per criterion and the rows of the weights table. Pure: the solver is
 * `weightOptimizer.ts`, the words of its conflicts and warnings are `weightOptimizerNarrative.ts`.
 */
import type { Asset } from '@/types/assets';
import type { ObjectiveReport, OptimizerResult } from './weightOptimizer';
import { ASSET_CLASS_LABELS, bandForTarget, isWithinBand, resolveAllocationRole, type RebalanceBand } from './allocationUtils';
import { cachedFormatCurrencyEUR, formatNumberIt, formatPercentageIt } from './formatters';
import { formatObjectiveAchieved, formatObjectiveTarget } from './weightOptimizerNarrative';

/** What the weights are a share of: the tradable and frozen instruments worth something. Nothing is added to it (D-SP6). */
export function allocableBaseEur(assets: readonly Asset[], valueOf: (asset: Asset) => number): number {
  return assets.reduce((sum, asset) => {
    const role = resolveAllocationRole(asset);
    if (role !== 'tradable' && role !== 'frozen') return sum;
    return sum + Math.max(0, valueOf(asset));
  }, 0);
}

export interface CalculationResultRow {
  id: string;
  label: string;
  value: string;
  /** The criterion is missed in a way the owner decides on: a class out of its band, a cap exceeded. */
  missed: boolean;
}

/** A sub-category or an area this close to its target, in points, is where the criterion wants it: weights move by half a point. */
const NEAR_TARGET_PP = 1;

function maxGapPp(objectives: ObjectiveReport[]): number {
  return Math.max(...objectives.map((objective) => Math.abs(objective.gapPp)));
}

/**
 * One row per criterion that is on: classes in band, leverage, second level (a row per class), geography, group caps. The classes are
 * counted against the WHOLE band, as every other «N su M»; the solver's half band is said apart, only when it is not met.
 */
export function buildCalculationResult(objectives: ObjectiveReport[], band: RebalanceBand, referenceIndexLabel: string | null): CalculationResultRow[] {
  const rows: CalculationResultRow[] = [];

  const classes = objectives.filter((objective) => objective.kind === 'class' && objective.targetValue > 0);
  if (classes.length > 0) {
    const inBand = classes.filter((objective) => isWithinBand(objective.gapPp, bandForTarget(band, objective.targetValue))).length;
    rows.push({ id: 'classes', label: 'Classi in banda', value: `${inBand} su ${classes.length}`, missed: inBand < classes.length });
  }

  for (const objective of objectives.filter((entry) => entry.kind === 'leverage')) {
    const achieved = formatObjectiveAchieved(objective);
    const target = formatObjectiveTarget(objective);
    rows.push({ id: objective.id, label: 'Leva', value: achieved === target ? `${achieved}, come il target` : `${achieved} (target ${target})`, missed: false });
  }

  // `factor:<class>:<sub-category>`: the sub-category is the owner's text, the class is not.
  const factorsByClass = new Map<string, ObjectiveReport[]>();
  for (const objective of objectives.filter((entry) => entry.kind === 'factor')) {
    const assetClass = objective.id.split(':')[1];
    factorsByClass.set(assetClass, [...(factorsByClass.get(assetClass) ?? []), objective]);
  }
  for (const [assetClass, factors] of factorsByClass) {
    const gap = maxGapPp(factors);
    rows.push({
      id: `factor:${assetClass}`,
      label: `Sottocategorie di ${ASSET_CLASS_LABELS[assetClass] ?? assetClass}`,
      value: gap <= NEAR_TARGET_PP ? 'come i target' : `scarto max ${formatNumberIt(gap, 1)} pp`,
      missed: false,
    });
  }

  const areas = objectives.filter((objective) => objective.kind === 'geo');
  if (areas.length > 0) {
    const reference = referenceIndexLabel ?? "l'indice scelto";
    const gap = maxGapPp(areas);
    rows.push({ id: 'geo', label: 'Geografia', value: gap <= NEAR_TARGET_PP ? `come ${reference}` : `scarto max ${formatNumberIt(gap, 1)} pp da ${reference}`, missed: false });
  }

  for (const objective of objectives.filter((entry) => entry.kind === 'group')) {
    const achieved = trimPct(objective.achievedValue);
    const cap = trimPct(objective.targetValue);
    const over = achieved !== cap && objective.achievedValue > objective.targetValue;
    rows.push({
      id: objective.id,
      label: objective.label.replace(/^Gruppo /, ''),
      value: achieved === cap ? `${achieved}, come il tetto` : over ? `${achieved}, oltre il tetto di ${cap}` : `${achieved} (tetto ${cap})`,
      missed: over,
    });
  }
  return rows;
}

/** «20%», «39,1%»: a decimal only when there is one. */
export function trimPct(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return formatPercentageIt(rounded, Number.isInteger(rounded) ? 0 : 1);
}

export interface CalculationWeightRow {
  key: string;
  label: string;
  todayPct: number;
  /** `null` until the calculation has an answer. */
  modelPct: number | null;
  diffEur: number | null;
}

/**
 * The weights table. From scratch it reads top down as the change: what stays in the model first, the largest purchase on top.
 * Selling little it keeps the order of today's weights, because its rows carry a box and must not move when it is ticked.
 */
export function buildCalculationRows(
  candidates: ReadonlyArray<{ key: string; label: string; heldEur: number }>,
  weights: OptimizerResult['weights'] | null,
  baseEur: number,
  order: 'change' | 'today',
): CalculationWeightRow[] {
  const byKey = new Map((weights ?? []).map((weight) => [weight.key, weight.proposedPct]));
  const rows = candidates.map((candidate): CalculationWeightRow => {
    const todayPct = baseEur > 0 ? (candidate.heldEur / baseEur) * 100 : 0;
    const modelPct = byKey.get(candidate.key) ?? null;
    return { key: candidate.key, label: candidate.label, todayPct, modelPct, diffEur: modelPct === null ? null : ((modelPct - todayPct) / 100) * baseEur };
  });
  const out = (row: CalculationWeightRow) => (row.modelPct === 0 ? 1 : 0);
  return rows.sort((a, b) =>
    order === 'today' ? b.todayPct - a.todayPct : out(a) - out(b) || (b.diffEur ?? 0) - (a.diffEur ?? 0) || b.todayPct - a.todayPct,
  );
}

/** «+8.092 €» / «−4.043 €»: whole euros, with the typographic minus. */
export function formatCalculationDiff(diffEur: number): string {
  const rounded = Math.round(diffEur);
  const amount = cachedFormatCurrencyEUR(Math.abs(rounded), true);
  return rounded === 0 ? amount : `${rounded > 0 ? '+' : '−'}${amount}`;
}
