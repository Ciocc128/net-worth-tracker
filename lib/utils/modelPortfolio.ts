/**
 * doc/pac-ottimizzatore/README.md § RM2 — what a set of proposed weights can keep when it becomes a PAC
 * (today) or a model portfolio (A2): only tradable instruments, never a `frozen` or `excluded` asset and
 * never a liquidity account. The kept weights are rescaled to Σ = 100 at a 0,01 step.
 */
import { isWholeSum } from '@/lib/utils/numberInput';
import type { Asset, AssetAllocationTarget } from '@/types/assets';
import type { ModelPortfolio, ModelPortfolioWeight } from '@/types/modelPortfolio';
import { bandForTarget, resolveAllocationRole, type RebalanceBand } from '@/lib/utils/allocationUtils';
import { exposurePerEuro } from '@/lib/utils/exposurePerEuro';

export type ModelExclusionReason = 'frozen' | 'cashAccount' | 'excluded';

export interface ModelWeight {
  /** The instrument that buys; for a group (AL16), the buyer. */
  assetId: string;
  pct: number;
  /** AL16 — the group's members, the buyer included; absent = the instrument alone. */
  memberAssetIds?: string[];
}

export interface ModelExclusion {
  assetId: string;
  reason: ModelExclusionReason;
}

export interface ModelWeightsResult {
  weights: ModelWeight[];
  excluded: ModelExclusion[];
}

function exclusionReason(asset: Asset): ModelExclusionReason | null {
  // A cash ACCOUNT is out whatever its role; a money-market fund (`assetClass === 'cash'`, other type) stays.
  if (asset.type === 'cash') return 'cashAccount';
  const role = resolveAllocationRole(asset);
  if (role === 'frozen') return 'frozen';
  if (role === 'excluded') return 'excluded';
  return null;
}

export function toModelWeights(proposed: ModelWeight[], assetsById: Map<string, Asset>): ModelWeightsResult {
  const kept: ModelWeight[] = [];
  const excluded: ModelExclusion[] = [];
  for (const entry of proposed) {
    const asset = assetsById.get(entry.assetId);
    const reason = asset ? exclusionReason(asset) : null;
    if (reason) {
      excluded.push({ assetId: entry.assetId, reason });
      continue;
    }
    // AL16: a member that cannot be in the model leaves the group; one member left = the instrument alone.
    const members = (entry.memberAssetIds ?? []).filter((id) => {
      if (id === entry.assetId) return true;
      const member = assetsById.get(id);
      const memberReason = member ? exclusionReason(member) : null;
      if (memberReason) excluded.push({ assetId: id, reason: memberReason });
      return !memberReason;
    });
    kept.push(members.length > 1 ? { ...entry, memberAssetIds: members } : { assetId: entry.assetId, pct: entry.pct });
  }

  const total = kept.reduce((sum, entry) => sum + entry.pct, 0);
  if (total <= 0) return { weights: [], excluded };

  // Work in hundredths of a point so the remainder is an exact integer.
  const cents = kept.map((entry) => Math.round((entry.pct / total) * 10000));
  const remainder = 10000 - cents.reduce((sum, c) => sum + c, 0);
  if (remainder !== 0) {
    let largest = 0;
    for (let i = 1; i < cents.length; i++) if (cents[i] > cents[largest]) largest = i;
    cents[largest] += remainder;
  }

  return {
    weights: kept.map((entry, i) => ({
      assetId: entry.assetId,
      pct: cents[i] / 100,
      ...(entry.memberAssetIds ? { memberAssetIds: entry.memberAssetIds } : {}),
    })),
    excluded,
  };
}

const EXCLUSION_TEXT: Record<ModelExclusionReason, string> = {
  frozen: 'bloccato in Impostazioni',
  cashAccount: 'è un conto di liquidità',
  excluded: 'escluso dall’allocazione',
};

/** «FONDO resta fuori: bloccato in Impostazioni. CONTO resta fuori: è un conto di liquidità.» */
export function describeModelExclusions(excluded: ModelExclusion[], labelOf: (assetId: string) => string): string {
  return excluded.map((e) => `${labelOf(e.assetId)} resta fuori: ${EXCLUSION_TEXT[e.reason]}.`).join(' ');
}

export const MODEL_NO_TRADABLE_INSTRUMENTS = 'Nessuno strumento acquistabile fra i pesi proposti.';

// ─── RM1 / RM3 / RM4: the saved model ────────────────────────────────────────

export const MODEL_ERROR_EMPTY = 'Il portafoglio modello non ha strumenti.';
export const MODEL_ERROR_SUM = 'I pesi del portafoglio modello devono sommare 100%.';
export const MODEL_ERROR_UNKNOWN_ASSET = 'Uno strumento del portafoglio modello non esiste più.';
export const MODEL_ERROR_GROUP = 'Uno strumento non può stare in due righe del portafoglio modello.';
export const MODEL_ERROR_NOT_ALLOWED = 'Un conto di liquidità o uno strumento bloccato non può stare nel portafoglio modello.';

/** AL16 — the instruments one row stands for: the group's members, else the instrument alone. */
export function groupMembers(weight: Pick<ModelPortfolioWeight, 'assetId' | 'memberAssetIds'>): string[] {
  return weight.memberAssetIds && weight.memberAssetIds.length > 1 ? weight.memberAssetIds : [weight.assetId];
}

/** The buyer first, then the other members, in their saved order. */
function orderMembers(weight: Pick<ModelPortfolioWeight, 'assetId' | 'memberAssetIds'>): string[] {
  const members = groupMembers(weight);
  return [weight.assetId, ...members.filter((id) => id !== weight.assetId)];
}

/** AL16 — the rows that are a group of equivalent instruments, in the shape the candidates take. */
export function modelGroups(weights: ModelPortfolioWeight[]): Array<{ buyAssetId: string; memberAssetIds: string[] }> {
  return weights
    .filter((weight) => groupMembers(weight).length > 1)
    .map((weight) => ({ buyAssetId: weight.assetId, memberAssetIds: groupMembers(weight) }));
}

/**
 * The reason a set of weights cannot be saved as the model, or null when it can: not empty, Σ = 100
 * (±0,01), every instrument still in the portfolio and none a frozen/excluded asset or a liquidity
 * account (RM2) — the service refuses with this sentence (PZ3).
 */
export function validateModelWeights(weights: ModelPortfolioWeight[], assetsById: Map<string, Asset>): string | null {
  if (weights.length === 0) return MODEL_ERROR_EMPTY;
  const seen = new Set<string>();
  for (const weight of weights) {
    // AL16: the members of a group are checked like the buyer, and an instrument sits in ONE row.
    const members = groupMembers(weight);
    if (!members.includes(weight.assetId)) return MODEL_ERROR_GROUP;
    for (const id of members) {
      const asset = assetsById.get(id);
      if (!asset) return MODEL_ERROR_UNKNOWN_ASSET;
      if (exclusionReason(asset)) return MODEL_ERROR_NOT_ALLOWED;
      if (seen.has(id)) return MODEL_ERROR_GROUP;
      seen.add(id);
    }
  }
  const total = weights.reduce((sum, weight) => sum + weight.targetPercentage, 0);
  if (!isWholeSum(total)) return MODEL_ERROR_SUM;
  return null;
}

/**
 * A calculation's proposed weights as the model's rows (RM2 on the way in). `candidateIds` are the
 * instruments evaluated at 0 shares: they keep the flag only while they still hold nothing (RM3).
 */
export function proposalToModelWeights(
  proposed: ModelWeight[],
  assetsById: Map<string, Asset>,
  quantityOf: (asset: Asset) => number,
): ModelWeightsResult & { portfolioWeights: ModelPortfolioWeight[] } {
  const fit = toModelWeights(proposed, assetsById);
  const portfolioWeights = fit.weights.map((weight): ModelPortfolioWeight => {
    const held = groupMembers({ assetId: weight.assetId, memberAssetIds: weight.memberAssetIds }).reduce((sum, id) => {
      const member = assetsById.get(id);
      return member ? sum + quantityOf(member) : sum;
    }, 0);
    const candidate = !!assetsById.get(weight.assetId) && held <= 0;
    return {
      assetId: weight.assetId,
      targetPercentage: weight.pct,
      ...(weight.memberAssetIds ? { memberAssetIds: weight.memberAssetIds } : {}),
      ...(candidate ? { candidate: true } : {}),
    };
  });
  return { ...fit, portfolioWeights };
}

/**
 * PO1 — a model written by hand from nothing starts from what is held: the tradable instruments with
 * value, at today's market weights (Σ = 100, 0,01 step). Empty when nothing tradable is held.
 */
export function seedModelFromToday(allAssets: Asset[], valueOf: (asset: Asset) => number): ModelPortfolioWeight[] {
  const held = allAssets
    .map((asset) => ({ assetId: asset.id, pct: Math.max(0, valueOf(asset)) }))
    .filter((entry, i) => entry.pct > 0 && exclusionReason(allAssets[i]) === null);
  return toModelWeights(held, new Map(allAssets.map((asset) => [asset.id, asset]))).weights.map((weight) => ({
    assetId: weight.assetId,
    targetPercentage: weight.pct,
  }));
}

/** Adds an instrument to evaluate (RM3): weight 0, `candidate`; a no-op when it is already there. */
export function addModelCandidate(weights: ModelPortfolioWeight[], assetId: string): ModelPortfolioWeight[] {
  if (weights.some((weight) => groupMembers(weight).includes(assetId))) return weights;
  return [...weights, { assetId, targetPercentage: 0, candidate: true }];
}

/** Drops the `candidate` flag from every instrument that now holds shares (RM3, at the next save). */
export function clearHeldCandidates(
  weights: ModelPortfolioWeight[],
  assetsById: Map<string, Asset>,
  quantityOf: (asset: Asset) => number,
): ModelPortfolioWeight[] {
  return weights.map((weight) => {
    if (!weight.candidate) return weight;
    const held = groupMembers(weight).some((id) => {
      const member = assetsById.get(id);
      return !!member && quantityOf(member) > 0;
    });
    if (!held) return weight;
    const { candidate: _candidate, ...rest } = weight;
    void _candidate;
    return rest;
  });
}

export interface ModelVsTodayRow {
  assetId: string;
  /** AL16 — the instruments the row stands for (the buyer first); one entry for an instrument alone. */
  memberAssetIds: string[];
  modelPct: number;
  todayPct: number;
  /** (modello% − oggi%)/100 · M — positive = to buy. */
  diffEur: number;
  candidate: boolean;
}

export interface ModelVsToday {
  /** M = Σ value of the model's instruments. */
  baseEur: number;
  rows: ModelVsTodayRow[];
  /** Tradable instruments held but not in the model (not part of M). */
  outside: { assetIds: string[]; valueEur: number };
}

/**
 * RM4 — «oggi contro modello». Base `M` = Σ value of the model's instruments; per row `oggi% =
 * value / M · 100` and `differenza € = (modello% − oggi%)/100 · M`. Rows by model weight, the
 * candidates last; a tradable instrument held outside the model is summed apart.
 */
export function describeModelVsToday(
  weights: ModelPortfolioWeight[],
  allAssets: Asset[],
  valueOf: (asset: Asset) => number,
): ModelVsToday {
  const assetsById = new Map(allAssets.map((asset) => [asset.id, asset]));
  // A group's value today is the sum of its members' (AL16).
  const valueById = new Map(
    weights.map((weight) => [
      weight.assetId,
      groupMembers(weight).reduce((sum, id) => {
        const member = assetsById.get(id);
        return member ? sum + Math.max(0, valueOf(member)) : sum;
      }, 0),
    ]),
  );
  const baseEur = [...valueById.values()].reduce((sum, value) => sum + value, 0);

  const rows = weights
    .map((weight, index): ModelVsTodayRow & { index: number } => {
      const value = valueById.get(weight.assetId) ?? 0;
      const todayPct = baseEur > 0 ? (value / baseEur) * 100 : 0;
      return {
        index,
        assetId: weight.assetId,
        memberAssetIds: orderMembers(weight),
        modelPct: weight.targetPercentage,
        todayPct,
        diffEur: ((weight.targetPercentage - todayPct) / 100) * baseEur,
        candidate: !!weight.candidate,
      };
    })
    .sort((a, b) => Number(a.candidate) - Number(b.candidate) || b.modelPct - a.modelPct || a.index - b.index)
    .map(({ index: _index, ...row }) => {
      void _index;
      return row;
    });

  const outsideAssets = assetsOutsideModel(weights, allAssets, valueOf);
  return {
    baseEur,
    rows,
    outside: { assetIds: outsideAssets.map((asset) => asset.id), valueEur: outsideAssets.reduce((sum, asset) => sum + valueOf(asset), 0) },
  };
}

// ─── AL14 / AL15: the plan and the model (D-AL3) ─────────────────────────────

/** The part of a plan position the model needs (structural: no import cycle with the plan types). */
export interface PlanPositionLike {
  buyAssetId: string;
  memberAssetIds: string[];
  targetPercentage: number;
}

/**
 * AL14 — the plan's weights as the model's rows: each position is one row (the buyer carries the weight,
 * a group keeps its members), rescaled to Σ = 100 with the model's own RM2 rule. A position at 0 is left out.
 */
export function planPositionsToModelWeights(
  positions: PlanPositionLike[],
  assetsById: Map<string, Asset>,
  quantityOf: (asset: Asset) => number,
): ReturnType<typeof proposalToModelWeights> {
  return proposalToModelWeights(
    positions
      .filter((position) => position.targetPercentage > 0)
      .map((position) => ({
        assetId: position.buyAssetId,
        pct: position.targetPercentage,
        ...(position.memberAssetIds.length > 1 ? { memberAssetIds: position.memberAssetIds } : {}),
      })),
    assetsById,
    quantityOf,
  );
}

/** A weight gap above this many points is a difference between the plan and the model (AL15). */
export const PLAN_MODEL_WEIGHT_GAP = 0.5;

export interface PlanModelDifference {
  /** Same instruments in both, a weight apart by more than `PLAN_MODEL_WEIGHT_GAP`. */
  weightAssetIds: string[];
  /** The plan buys it (a weight above 0) and the model does not hold it. */
  onlyInPlanAssetIds: string[];
  /** The model holds it (a weight above 0) and the plan does not. */
  onlyInModelAssetIds: string[];
  /** Both hold it, but as a different group or with another buyer. */
  groupAssetIds: string[];
  /** Some weight differs, an instrument in only one of the two included; false = only groups or buyers do. */
  weightsDiffer: boolean;
  /** Instruments (rows) that differ in any of the four ways. */
  count: number;
}

/**
 * AL15 — does the plan still say what the model says? Rows are compared by instrument: a gap above 0,5
 * points, an instrument in only one of the two (at a weight above 0), a different group or buyer.
 * A model candidate at 0 and a plan position at 0 are not differences.
 */
export function comparePlanToModel(positions: PlanPositionLike[], model: Pick<{ weights: ModelPortfolioWeight[] }, 'weights'>): PlanModelDifference {
  const planRows = positions.filter((position) => position.targetPercentage > 0);
  const modelRows = model.weights.filter((weight) => weight.targetPercentage > 0);
  const planRowOf = (assetId: string) => planRows.find((position) => position.memberAssetIds.includes(assetId) || position.buyAssetId === assetId);
  const modelRowOf = (assetId: string) => modelRows.find((weight) => groupMembers(weight).includes(assetId));

  const weightIds: string[] = [];
  const onlyPlan: string[] = [];
  const onlyModel: string[] = [];
  const groupIds: string[] = [];
  const counted = new Set<string>();
  let groupWeightsDiffer = false;

  for (const position of planRows) {
    const modelRow = modelRowOf(position.buyAssetId) ?? position.memberAssetIds.map(modelRowOf).find((row) => !!row);
    if (!modelRow) {
      onlyPlan.push(position.buyAssetId);
      counted.add(position.buyAssetId);
      continue;
    }
    const planMembers = new Set(position.memberAssetIds.length > 1 ? position.memberAssetIds : [position.buyAssetId]);
    const modelMembers = new Set(groupMembers(modelRow));
    const sameGroup =
      modelRow.assetId === position.buyAssetId && planMembers.size === modelMembers.size && [...planMembers].every((id) => modelMembers.has(id));
    const sameWeight = Math.abs(position.targetPercentage - modelRow.targetPercentage) <= PLAN_MODEL_WEIGHT_GAP;
    if (!sameGroup) {
      if (!sameWeight) groupWeightsDiffer = true;
      groupIds.push(position.buyAssetId);
      counted.add(position.buyAssetId);
    } else if (!sameWeight) {
      weightIds.push(position.buyAssetId);
      counted.add(position.buyAssetId);
    }
  }
  for (const weight of modelRows) {
    if (groupMembers(weight).some((id) => planRowOf(id))) continue;
    onlyModel.push(weight.assetId);
    counted.add(weight.assetId);
  }

  return { weightAssetIds: weightIds, onlyInPlanAssetIds: onlyPlan, onlyInModelAssetIds: onlyModel, groupAssetIds: groupIds, weightsDiffer: groupWeightsDiffer || weightIds.length + onlyPlan.length + onlyModel.length > 0, count: counted.size };
}

// ─── RB2: the model as the final weights (doc/ribilanciamento-2027/README.md § 5.7, D-RB2–D-RB4) ─────

/**
 * The model's mix per class WITH look-through: Σ over the rows of `weight × exposurePerEuro(buyer)` —
 * a 90/60 composite counts 0,9 in Azioni and 0,6 in Obbligazioni per point of weight, a 2× ETF twice.
 * Notional points on the model's market weights (Σ weights = 100), the page's own measure. A group
 * reads its buyer's exposure (its members are equivalent instruments); a row whose buyer no longer
 * exists counts nowhere.
 */
export function modelClassMix(
  weights: ModelPortfolioWeight[],
  assetsById: Map<string, Pick<Asset, 'assetClass' | 'composition' | 'leverageRatio'>>,
): Record<string, number> {
  const mix: Record<string, number> = {};
  for (const weight of weights) {
    const buyer = assetsById.get(weight.assetId);
    if (!buyer || weight.targetPercentage === 0) continue;
    for (const [assetClass, perEuro] of Object.entries(exposurePerEuro(buyer))) {
      mix[assetClass] = (mix[assetClass] ?? 0) + weight.targetPercentage * (perEuro ?? 0);
    }
  }
  return mix;
}

/**
 * The class targets as percentages of the market base: `targetPercentage`, or a fixed amount over
 * `baseEur` (the optimizer's `classTargetFraction`). Classes at 0 are left out.
 */
export function classTargetPercentages(targets: AssetAllocationTarget, baseEur: number): Record<string, number> {
  const result: Record<string, number> = {};
  for (const [assetClass, data] of Object.entries(targets)) {
    const pct = data.useFixedAmount ? (baseEur > 0 ? ((data.fixedAmount ?? 0) / baseEur) * 100 : 0) : data.targetPercentage || 0;
    if (pct > 0) result[assetClass] = pct;
  }
  return result;
}

export type ModelCoherenceState = 'coherent' | 'warning' | 'problem';

export interface ModelCoherenceRow {
  assetClass: string;
  targetPct: number;
  modelPct: number;
  /** modelPct − targetPct, in points. */
  gapPp: number;
  /** The saved band for this class (`bandForTarget`). */
  bandPp: number;
  state: ModelCoherenceState;
}

export interface ModelCoherence {
  /** One row per class with a target, by target (largest first). */
  rows: ModelCoherenceRow[];
  /** The worst state among the rows; `coherent` with no row. */
  state: ModelCoherenceState;
}

const COHERENCE_RANK: Record<ModelCoherenceState, number> = { coherent: 0, warning: 1, problem: 2 };
/** Float noise on a boundary (R6's model B lands 0,01 off on rounded weights, well inside). */
const COHERENCE_EPSILON = 1e-9;

/**
 * D-RB4 — is the model a translation of the class targets? Per class with a target, `d = mix − T`:
 * `|d| ≤ b/2` coherent, `b/2 < |d| ≤ b` warning (the rule would sell what the contributions buy),
 * `|d| > b` problem (the contributions would keep the class out of the band). The band is the saved one.
 */
export function assessModelCoherence(
  mix: Record<string, number>,
  targetPctByClass: Record<string, number>,
  band: RebalanceBand,
): ModelCoherence {
  const rows = Object.entries(targetPctByClass)
    .filter(([, targetPct]) => targetPct > 0)
    .map(([assetClass, targetPct]): ModelCoherenceRow => {
      const modelPct = mix[assetClass] ?? 0;
      const gapPp = modelPct - targetPct;
      const bandPp = bandForTarget(band, targetPct);
      const size = Math.abs(gapPp);
      const state: ModelCoherenceState =
        size <= bandPp / 2 + COHERENCE_EPSILON ? 'coherent' : size <= bandPp + COHERENCE_EPSILON ? 'warning' : 'problem';
      return { assetClass, targetPct, modelPct, gapPp, bandPp, state };
    })
    .sort((a, b) => b.targetPct - a.targetPct || a.assetClass.localeCompare(b.assetClass));
  const state = rows.reduce<ModelCoherenceState>((worst, row) => (COHERENCE_RANK[row.state] > COHERENCE_RANK[worst] ? row.state : worst), 'coherent');
  return { rows, state };
}

/**
 * The SAVED model against the SAVED targets and band (D-RB4): the base of a fixed-euro target is what
 * the allocation holds (tradable and frozen). `null` without a model or without targets.
 */
export function assessSavedModelCoherence(
  model: { weights: ModelPortfolioWeight[] } | null,
  allAssets: Asset[],
  targets: AssetAllocationTarget | null,
  band: RebalanceBand,
  valueOf: (asset: Asset) => number,
): ModelCoherence | null {
  if (!model || !targets) return null;
  const assetsById = new Map(allAssets.map((asset) => [asset.id, asset]));
  const marketBase = allAssets.reduce((sum, asset) => {
    const role = resolveAllocationRole(asset);
    if (role !== 'tradable' && role !== 'frozen') return sum;
    return sum + Math.max(0, valueOf(asset));
  }, 0);
  return assessModelCoherence(modelClassMix(model.weights, assetsById), classTargetPercentages(targets, marketBase), band);
}

/**
 * D-RB3 — the model's role: computed «Raggiungibile» (without selling) it is a STAGE and does not
 * translate the target; by hand, «Ideale» or «Con vendite mirate» it is the FINAL weights. No new field:
 * read from the snapshot the weights started from.
 */
export function modelRole(model: Pick<ModelPortfolio, 'optimizerSnapshot'>): 'final' | 'stage' {
  return model.optimizerSnapshot?.mode === 'reachable' ? 'stage' : 'final';
}

/**
 * D-RB10 — the tradable instruments with value the model names neither as buyer nor as member
 * (`describeModelVsToday.outside`'s rule): they stay in the base and in their class, read «fuori dal modello».
 */
export function assetsOutsideModel(weights: ModelPortfolioWeight[], allAssets: Asset[], valueOf: (asset: Asset) => number): Asset[] {
  const inModel = new Set(weights.flatMap((weight) => groupMembers(weight)));
  return allAssets.filter(
    (asset) => !inModel.has(asset.id) && asset.type !== 'cash' && resolveAllocationRole(asset) === 'tradable' && valueOf(asset) > 0,
  );
}

/**
 * D-RB10 — the instruments outside the model, per class they expose (look-through: a composite reads
 * under each of its classes), for Per classe's line under the class. The value is the whole instrument's.
 */
export function outsideModelByClass(
  weights: ModelPortfolioWeight[],
  allAssets: Asset[],
  valueOf: (asset: Asset) => number,
): Record<string, { assetIds: string[]; valueEur: number }> {
  const byClass: Record<string, { assetIds: string[]; valueEur: number }> = {};
  for (const asset of assetsOutsideModel(weights, allAssets, valueOf)) {
    for (const [assetClass, perEuro] of Object.entries(exposurePerEuro(asset))) {
      if (!perEuro) continue;
      const entry = (byClass[assetClass] ??= { assetIds: [], valueEur: 0 });
      entry.assetIds.push(asset.id);
      entry.valueEur += valueOf(asset);
    }
  }
  return byClass;
}
