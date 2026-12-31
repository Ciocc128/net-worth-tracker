/**
 * «Calcola il modello dai criteri» as it is READ (doc/accumulo-semplice/README.md § 6, D-SP6): the base of the
 * calculation, the result in one row per criterion and the rows of the weights table. Pure: the solver is
 * `weightOptimizer.ts`, the words of its conflicts and warnings are `weightOptimizerNarrative.ts`.
 */
import type { Asset, AssetAllocationTarget, AssetClass } from '@/types/assets';
import type { ObjectiveReport, OptimizerResult } from './weightOptimizer';
import { ASSET_CLASS_LABELS, bandForTarget, isWithinBand, resolveAllocationRole, type RebalanceBand } from './allocationUtils';
import { resolveTargetPct } from './accumulationPlanUtils';
import { cachedFormatCurrencyEUR, formatNumberIt, formatPercentageIt } from './formatters';
import { formatObjectiveAchieved, formatObjectiveTarget } from './weightOptimizerNarrative';

/** One read of the calculation, as React Query tells it. */
export interface CalculationRead {
  isSuccess: boolean;
  isError: boolean;
  fetchStatus: 'fetching' | 'paused' | 'idle';
}

/**
 * Whether a read can be calculated on. Data still being re-read, or left over from a read that then failed, are not
 * enough: a plan or a profile that changes under the window would change the weights with nobody touching a field.
 * `offline`: React Query holds the read until the connection is back, which can take as long as it likes.
 */
export function calculationReadState(read: CalculationRead): 'ready' | 'reading' | 'offline' | 'failed' {
  if (read.fetchStatus === 'paused') return 'offline';
  if (read.fetchStatus !== 'idle') return 'reading';
  if (read.isError) return 'failed';
  return read.isSuccess ? 'ready' : 'reading';
}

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
/** Float noise: a gap of one point computed as 1,0000000000000009, an exposure of 1e-15. */
const NOISE = 1e-6;

/**
 * The largest gap of a second-level criterion, in points OF THE CLASS as proposed. The solver's `gapPp` is measured on the
 * class TARGET (`100·(f − r·e)/T`), which is not a composition when the class misses it: scaled by T/E it is. For the
 * geography E is only the part with data. `null` = nothing to compare: the class is not held, or no data covers it.
 */
function maxGapInClassPp(gaps: ObjectiveReport[], classObjective: ObjectiveReport | undefined, coveredShare = 1): number | null {
  const coveredPct = (classObjective?.achievedValue ?? 0) * coveredShare;
  if (!classObjective || coveredPct <= NOISE) return null;
  return Math.max(...gaps.map((objective) => Math.abs(objective.gapPp))) * (classObjective.targetValue / coveredPct);
}

const NO_EXPOSURE = 'nessuna esposizione';
const isNear = (gapPp: number) => gapPp <= NEAR_TARGET_PP + NOISE;

/**
 * One row per criterion that is on: classes in band, leverage, second level (a row per class), geography, group caps. The classes are
 * counted against the WHOLE band and the EFFECTIVE target (a fixed cash amount set aside first), as every other «N su M»; the
 * solver's half band is said apart, only when it is not met.
 */
export function buildCalculationResult(
  objectives: ObjectiveReport[],
  band: RebalanceBand,
  referenceIndexLabel: string | null,
  targets: AssetAllocationTarget,
  baseEur: number,
): CalculationResultRow[] {
  const rows: CalculationResultRow[] = [];

  const classObjectives = new Map(objectives.filter((objective) => objective.kind === 'class').map((objective) => [objective.id, objective]));
  const classes = [...classObjectives.values()]
    .map((objective) => ({ achievedPct: objective.achievedValue, targetPct: resolveTargetPct(objective.id.split(':')[1] as AssetClass, targets, baseEur) }))
    .filter((entry) => entry.targetPct > 0);
  if (classes.length > 0) {
    const inBand = classes.filter((entry) => isWithinBand(entry.achievedPct - entry.targetPct, bandForTarget(band, entry.targetPct))).length;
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
    const gap = maxGapInClassPp(factors, classObjectives.get(`class:${assetClass}`));
    rows.push({
      id: `factor:${assetClass}`,
      label: `Sottocategorie di ${ASSET_CLASS_LABELS[assetClass] ?? assetClass}`,
      value: gap === null ? NO_EXPOSURE : isNear(gap) ? 'come i target' : `scarto max ${formatNumberIt(gap, 1)} pp`,
      missed: false,
    });
  }

  const areas = objectives.filter((objective) => objective.kind === 'geo');
  if (areas.length > 0) {
    const reference = referenceIndexLabel ?? "l'indice scelto";
    const equity = classObjectives.get('class:equity');
    const coveragePct = areas[0].coveragePct ?? 100;
    const gap = maxGapInClassPp(areas, equity, coveragePct / 100);
    // Part of the equity without data: the comparison is on the rest, and says so.
    const coverage = coveragePct < 0.05 ? 'sotto 0,1%' : trimPct(coveragePct);
    const scope = coverage === trimPct(100) ? '' : ` (copertura dati ${coverage})`;
    const value =
      gap === null
        ? (equity?.achievedValue ?? 0) <= NOISE ? NO_EXPOSURE : 'dati mancanti'
        : `${isNear(gap) ? `come ${reference}` : `scarto max ${formatNumberIt(gap, 1)} pp da ${reference}`}${scope}`;
    rows.push({ id: 'geo', label: 'Geografia', value, missed: false });
  }

  for (const objective of objectives.filter((entry) => entry.kind === 'group')) {
    const { achieved, cap, compared } = readCap(objective.achievedValue, objective.targetValue);
    const over = compared > 0;
    rows.push({
      id: objective.id,
      label: objective.label.replace(/^Gruppo /, ''),
      value: compared === 0 ? `${achieved}, come il tetto` : over ? `${achieved}, oltre il tetto di ${cap}` : `${achieved} (tetto ${cap})`,
      missed: over,
    });
  }
  return rows;
}

/** Half up on the figure without its float noise: 37,49999999999999 and 37,5 are one figure, and print as one. */
function roundTo(value: number, decimals: number): number {
  const scale = 10 ** decimals;
  return Math.round(Number((value * scale).toFixed(6))) / scale;
}

/** «20%», «39,1%»: only the decimals there are, up to `maxDecimals`. */
export function trimPct(value: number, maxDecimals = 1): string {
  const rounded = roundTo(value, maxDecimals);
  let decimals = 0;
  while (decimals < maxDecimals && Number(rounded.toFixed(decimals)) !== rounded) decimals += 1;
  return formatPercentageIt(rounded, decimals);
}

/** A cap is written with up to four decimals («39,96%»). */
const CAP_DECIMALS = 4;

/**
 * A weight against its cap, compared at the cap's own precision. The cap prints as it was written, the weight with the
 * fewest decimals that keep it on its side: 40% over 39,96%, never «40%» against «40%».
 */
function readCap(achievedPct: number, capPct: number): { achieved: string; cap: string; compared: number } {
  const achieved = roundTo(achievedPct, CAP_DECIMALS);
  const cap = roundTo(capPct, CAP_DECIMALS);
  const compared = Math.sign(achieved - cap);
  let decimals = 1;
  while (decimals < CAP_DECIMALS && Math.sign(roundTo(achieved, decimals) - cap) !== compared) decimals += 1;
  return { achieved: trimPct(achieved, decimals), cap: trimPct(cap, CAP_DECIMALS), compared };
}

/** Whether saving changes the weights on screen: what the model keeps is always rescaled to 100%. */
export function savingRescales(keptPct: readonly number[]): boolean {
  const total = keptPct.reduce((sum, pct) => sum + pct, 0);
  return total > 0 && Math.abs(total - 100) > 0.05;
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
