/**
 * accumulationPlanEdit — where the plan's weights come from while its window is open
 * (doc/accumulo-semplice/README.md § 5.5, D-SP2, D-SP12, D-SP13).
 *
 * The window has no weight field: the weights are the model portfolio's or the plan's own, and the reader only
 * replaces, merges, splits or sells instruments. `composition` holds EVERY instrument the window knows, the sold
 * ones included, so that «Tieni» gives an instrument back with its weight; `positionsOf` is what the plan saves.
 *
 * With the model as source, a change of instrument is made on the model's rows too: both are saved together.
 */
import type { Asset } from '@/types/assets';
import type { ModelPortfolio, ModelPortfolioWeight } from '@/types/modelPortfolio';
import type { AccumulationPlan, AccumulationPlanDraft, PlanDisposal, PlanPosition } from '@/types/accumulationPlan';
import { groupMembers } from './modelPortfolio';
import {
  applyModelToPositions,
  applyWeightsToPositions,
  diffRevisionDisposals,
  heldTradables,
  isOpenSavedDisposal,
  marketWeights,
  modelWeightMap,
  orderGroupMembers,
  replaceBuyAsset,
  selectRewritableInstallments,
  separatePosition,
  withHeld,
  type PlanDeps,
  type PlanRevisionInput,
} from './accumulationPlanUtils';

/** «Dal portafoglio modello», or the weights the window opened with. */
export type WeightSource = 'model' | 'own';
/** What the window's own weights are: the plan's, a calculation's («Crea un PAC») or today's market weights. */
export type OwnWeights = 'plan' | 'seed' | 'today';

export interface PlanEdit {
  source: WeightSource;
  own: OwnWeights;
  composition: PlanPosition[];
  /** The model's rows with the reader's changes; null without a model. */
  model: ModelPortfolioWeight[] | null;
  /** The model's rows are no longer the saved ones: saving the plan writes them. */
  modelChanged: boolean;
  /** The sales still to do, the saved ones included. */
  disposals: PlanDisposal[];
  /** The sales as the window opened on them: one taken back and made again keeps its month. */
  openedDisposals: PlanDisposal[];
}

export interface PlanEditContext {
  /** The open plan, or null for a new one. */
  plan: Pick<AccumulationPlan, 'positions' | 'disposals'> | null;
  seed?: { positions: PlanPosition[]; disposals?: PlanDisposal[] };
  model: ModelPortfolio | null;
  allAssets: Asset[];
  deps: PlanDeps;
  newId?: () => string;
}

const uuid = () => crypto.randomUUID();
const centsDown = (value: number) => Math.floor(value * 100 + 1e-6) / 100;
const nameOf = (allAssets: Asset[]) => (id: string) => allAssets.find((asset) => asset.id === id)?.name ?? id;

const hasWeights = (model: ModelPortfolio | null): model is ModelPortfolio => !!model && Object.keys(modelWeightMap(model)).length > 0;

/** Which own weights the window has; null when there is only the model, or nothing at all. */
function ownWeightsOf({ plan, seed, model, allAssets, deps }: PlanEditContext): OwnWeights | null {
  // A plan saved with every instrument sold has no weight to keep: «Tieni» would give them all back at 0.
  if (plan?.positions.some((position) => position.targetPercentage > 0)) return 'plan';
  if (seed) return 'seed';
  return !hasWeights(model) && heldTradables(allAssets, deps).length > 0 ? 'today' : null;
}

/** The sources the reader can choose between. Two only on a saved plan with a model; none = the model comes first (D-SP13). */
export function availableSources(context: PlanEditContext): WeightSource[] {
  const own = ownWeightsOf(context);
  return [...(hasWeights(context.model) && own !== 'seed' ? (['model'] as const) : []), ...(own ? (['own'] as const) : [])];
}

/**
 * The plan's positions laid out as the model is, ready for its weights. A group of the plan the model does not hold
 * whole is opened: over a model with B alone, a plan that buys A for A+B would spend B's weight on A. A model group
 * nobody holds yet gets its position, or its buyer would enter the plan without the other members.
 */
function alignToModel(positions: PlanPosition[], model: ModelPortfolio, { allAssets, newId = uuid }: PlanEditContext): PlanPosition[] {
  const rows = model.weights.map(groupMembers);
  const foreign = ({ memberAssetIds }: PlanPosition) =>
    memberAssetIds.length > 1 &&
    rows.some((members) => members.some((id) => memberAssetIds.includes(id))) &&
    !rows.some((members) => memberAssetIds.every((id) => members.includes(id)));
  const opened = positions.filter(foreign).reduce((current, group) => separatePosition(current, group.id, () => 0, nameOf(allAssets), newId), positions);
  const placed = new Set(opened.flatMap((position) => position.memberAssetIds));
  const unheld = model.weights.filter((row) => row.targetPercentage > 0 && groupMembers(row).length > 1 && !groupMembers(row).some((id) => placed.has(id)));
  return [
    ...opened,
    ...unheld.map((row) => ({ id: newId(), label: nameOf(allAssets)(row.assetId), targetPercentage: 0, memberAssetIds: [row.assetId], buyAssetId: row.assetId })),
  ];
}

/** The composition a source starts from, before any change of the reader's. */
function compositionFrom(source: WeightSource, context: PlanEditContext): PlanPosition[] {
  const { plan, seed, model, allAssets, deps, newId = uuid } = context;
  const base = withHeld(plan?.positions ?? seed?.positions ?? [], allAssets, deps, newId);
  if (source === 'model' && model) return applyModelToPositions(alignToModel(base, model, context), model, new Set(), nameOf(allAssets), newId);
  if (ownWeightsOf(context) === 'today') return applyWeightsToPositions(base, marketWeights(heldTradables(allAssets, deps), deps), new Set(), nameOf(allAssets), newId);
  return base;
}

const soldWhole = (disposals: PlanDisposal[]) => new Set(disposals.filter((disposal) => disposal.quantity === undefined).map((disposal) => disposal.assetId));

/**
 * The positions the plan saves: the composition without the instruments sold whole, their weight shared among
 * the others in proportion. A group whose buyer is sold keeps the other members at 0: it buys nothing.
 */
export function positionsOf(edit: Pick<PlanEdit, 'composition' | 'disposals'>): PlanPosition[] {
  const sold = soldWhole(edit.disposals);
  if (!edit.composition.some((position) => position.memberAssetIds.some((id) => sold.has(id)))) return edit.composition;
  const kept = edit.composition.flatMap((position): PlanPosition[] => {
    const memberAssetIds = position.memberAssetIds.filter((id) => !sold.has(id));
    if (memberAssetIds.length === 0) return [];
    if (sold.has(position.buyAssetId)) return [{ ...position, memberAssetIds, buyAssetId: memberAssetIds[0], targetPercentage: 0 }];
    return [memberAssetIds.length === position.memberAssetIds.length ? position : { ...position, memberAssetIds }];
  });
  const total = kept.reduce((sum, position) => sum + position.targetPercentage, 0);
  if (total <= 0) return kept;
  return kept.map((position) => ({ ...position, targetPercentage: (position.targetPercentage / total) * 100 }));
}

/** Under any share: only what the arithmetic of a sale shared among the others leaves on a weight. */
const SAME_WEIGHT = 1e-6;

/** Nothing left to buy: every instrument with a weight is sold whole. */
export const hasNothingToBuy = (positions: Pick<PlanPosition, 'targetPercentage'>[]): boolean => positions.every((position) => position.targetPercentage <= 0);

/** The two sets of positions buy the same instruments, in the same groups, at the same weights. */
function buysTheSame(a: PlanPosition[], b: PlanPosition[]): boolean {
  const read = (positions: PlanPosition[]) =>
    new Map(positions.filter((p) => p.targetPercentage > SAME_WEIGHT).map((p) => [`${p.buyAssetId}|${[...p.memberAssetIds].sort().join(',')}`, p.targetPercentage]));
  const left = read(a);
  const right = read(b);
  return left.size === right.size && [...left].every(([key, weight]) => Math.abs((right.get(key) ?? -1) - weight) <= SAME_WEIGHT);
}

/**
 * The window as it opens. A new plan takes the model, or today's weights without one. A saved plan or draft opens on
 * the model only when it already has the model's weights: weights of its own stay until the reader chooses (§ 5.5).
 */
export function openPlanEdit(context: PlanEditContext, fromModel = false): PlanEdit {
  const { plan, seed, model } = context;
  const disposals = plan ? plan.disposals.filter((disposal) => disposal.status === 'planned') : (seed?.disposals ?? []);
  const sources = availableSources(context);
  const edit = (source: WeightSource): PlanEdit => ({
    source,
    own: ownWeightsOf(context) ?? 'today',
    composition: compositionFrom(source, context),
    model: model?.weights ?? null,
    modelChanged: false,
    disposals,
    openedDisposals: disposals,
  });
  if (!sources.includes('model')) return edit('own');
  const asModel = edit('model');
  if (!plan || fromModel || !sources.includes('own')) return asModel;
  return buysTheSame(positionsOf(asModel), plan.positions) ? asModel : edit('own');
}

/** Another source: its weights and groups as saved. The sales stay, the changes of instrument go with the old source. */
export function changeSource(edit: PlanEdit, source: WeightSource, context: PlanEditContext): PlanEdit {
  return { ...edit, source, composition: compositionFrom(source, context), model: context.model?.weights ?? null, modelChanged: false };
}

// ─── The reader's changes ────────────────────────────────────────────────────

/** A row for `position`: an instrument nobody holds yet is «to evaluate» (RM3). */
function modelRowOf(position: PlanPosition, targetPercentage: number, assetsById: ReadonlyMap<string, Asset>): ModelPortfolioWeight {
  const held = position.memberAssetIds.some((id) => (assetsById.get(id)?.quantity ?? 0) > 0);
  return {
    assetId: position.buyAssetId,
    targetPercentage,
    ...(position.memberAssetIds.length > 1 ? { memberAssetIds: position.memberAssetIds } : {}),
    ...(held ? {} : { candidate: true }),
  };
}

const touches = (row: ModelPortfolioWeight, position: PlanPosition) => groupMembers(row).some((id) => position.memberAssetIds.includes(id));

/**
 * The same change on the model: the rows that hold these instruments become the rows of `positions`, in their
 * place. The other rows, the candidates included, stay as they are. Without such a row the model does not change.
 */
function changeModelRows(edit: PlanEdit, before: PlanPosition[], after: PlanPosition[], rows: ModelPortfolioWeight[]): Pick<PlanEdit, 'model' | 'modelChanged'> {
  const model = edit.model;
  if (edit.source !== 'model' || !model) return { model, modelChanged: edit.modelChanged };
  const first = model.findIndex((row) => before.some((position) => touches(row, position)));
  if (first === -1) return { model, modelChanged: edit.modelChanged };
  // The new instrument may already be in the model at 0, «to evaluate», alone or in a group: one row per instrument.
  const taken = new Set(after.flatMap((position) => position.memberAssetIds));
  return {
    model: model.flatMap((row, index) => {
      if (index === first) return rows;
      if (before.some((position) => touches(row, position))) return [];
      const members = groupMembers(row);
      const left = members.filter((id) => !taken.has(id));
      if (left.length === members.length) return [row];
      if (left.length === 0) return [];
      const { memberAssetIds: _members, ...rest } = row;
      void _members;
      return [{ ...rest, assetId: left.includes(row.assetId) ? row.assetId : left[0], ...(left.length > 1 ? { memberAssetIds: left } : {}) }];
    }),
    modelChanged: true,
  };
}

/** What a position weighs in the model today: the sum of the rows it holds. */
const modelWeightOf = (edit: PlanEdit, positions: PlanPosition[]) =>
  (edit.model ?? []).filter((row) => positions.some((position) => touches(row, position))).reduce((sum, row) => sum + row.targetPercentage, 0);

/**
 * «Sostituisci»: from now on the position buys `newAssetId`; what is held stays. When the new instrument already
 * has a position of its own the two become one, their weights added, under the id of the instrument that buys.
 * Unchanged when the instrument sits in a group of others.
 */
export function replaceInstrument(edit: PlanEdit, positionId: string, newAssetId: string, allAssets: Asset[], newId: () => string = uuid): PlanEdit {
  const position = edit.composition.find((candidate) => candidate.id === positionId);
  if (!position || position.buyAssetId === newAssetId) return edit;
  const labelOf = nameOf(allAssets);
  const other = edit.composition.find((candidate) => candidate.id !== positionId && candidate.memberAssetIds.includes(newAssetId));
  if (other && other.memberAssetIds.length > 1) return edit;

  let composition: PlanPosition[];
  if (other) {
    const merged: PlanPosition = {
      id: other.id,
      label: labelOf(newAssetId),
      targetPercentage: position.targetPercentage + other.targetPercentage,
      memberAssetIds: orderGroupMembers({ memberAssetIds: [...position.memberAssetIds, newAssetId], buyAssetId: newAssetId }),
      buyAssetId: newAssetId,
    };
    composition = edit.composition.flatMap((candidate) => (candidate === position ? [merged] : candidate === other ? [] : [candidate]));
  } else {
    composition = replaceBuyAsset(edit.composition, positionId, newAssetId, labelOf, newId) ?? edit.composition;
  }
  const after = composition.find((candidate) => candidate.buyAssetId === newAssetId)!;
  const before = other ? [position, other] : [position];
  const row = modelRowOf(after, modelWeightOf(edit, before), new Map(allAssets.map((asset) => [asset.id, asset])));
  return { ...edit, composition, ...changeModelRows(edit, before, [after], [row]) };
}

/**
 * «Separa»: one position per instrument, the weight split by today's value to the cent.
 */
export function separateInstruments(edit: PlanEdit, positionId: string, allAssets: Asset[], deps: PlanDeps, newId: () => string = uuid): PlanEdit {
  const group = edit.composition.find((candidate) => candidate.id === positionId);
  if (!group || group.memberAssetIds.length < 2) return edit;
  const assetsById = new Map(allAssets.map((asset) => [asset.id, asset]));
  const valueOf = (id: string) => (assetsById.has(id) ? deps.valueOf(assetsById.get(id)!) : 0);
  const others = edit.composition.filter((candidate) => candidate !== group);
  const split = separatePosition(edit.composition, positionId, valueOf, nameOf(allAssets), newId).filter((candidate) => !others.includes(candidate));
  const place = (parts: PlanPosition[]) => edit.composition.flatMap((candidate) => (candidate === group ? parts : [candidate]));

  // To the cent and always down, the buyer taking what is left: the model stores two decimals, and a buyer worth
  // nothing has nothing to give back for four members rounded up.
  const buyer = split.find((part) => part.buyAssetId === group.buyAssetId)!;
  const rest = split.filter((part) => part !== buyer).map((part) => ({ ...part, targetPercentage: centsDown(part.targetPercentage) }));
  const restSum = rest.reduce((sum, part) => sum + part.targetPercentage, 0);
  const parts = [{ ...buyer, targetPercentage: Math.max(0, Math.round((group.targetPercentage - restSum) * 1e6) / 1e6) }, ...rest];
  return { ...edit, composition: place(parts), ...changeModelRows(edit, [group], parts, parts.map((part) => modelRowOf(part, part.targetPercentage, assetsById))) };
}

/** Sell `quantity` shares, or all of them without a quantity; null takes the sale back («Tieni»). */
export function setSale(edit: PlanEdit, asset: Asset, sale: { quantity?: number } | null, deps: PlanDeps): PlanEdit {
  const rest = edit.disposals.filter((disposal) => disposal.assetId !== asset.id);
  if (!sale || (sale.quantity !== undefined && !(sale.quantity >= 1))) return { ...edit, disposals: rest };
  const saved = edit.openedDisposals.find((disposal) => disposal.assetId === asset.id);
  const quantity = sale.quantity === undefined ? undefined : Math.floor(sale.quantity);
  const disposal: PlanDisposal = {
    assetId: asset.id,
    ...(quantity === undefined ? {} : { quantity }),
    // AL11: with other shares it is a new sale, made in the first month.
    ...(saved?.monthIndex === undefined || saved.quantity !== quantity ? {} : { monthIndex: saved.monthIndex }),
    estimatedProceedsEur: quantity === undefined ? deps.valueOf(asset) : Math.min(quantity, asset.quantity) * deps.priceOf(asset),
    status: 'planned',
  };
  return { ...edit, disposals: [...rest, disposal] };
}

/** AL11: a saved sale still to do moves to another installment. */
export const moveSale = (edit: PlanEdit, assetId: string, monthIndex: number): PlanEdit => ({
  ...edit,
  disposals: edit.disposals.map((disposal) => (disposal.assetId === assetId ? { ...disposal, monthIndex } : disposal)),
});

/** A saved sale the reader left as it was: the only kind whose month can change (a new one is sold in the first month). */
export const isUnchangedSale = (edit: PlanEdit, disposal: PlanDisposal): boolean =>
  edit.openedDisposals.some((saved) => saved.assetId === disposal.assetId && saved.quantity === disposal.quantity);

/**
 * Instruments whose sale is settled: executed, skipped, linked, or found in Movimenti and still to confirm
 * (`salesToConfirm`). The window neither changes that sale nor offers another: a plan has one per instrument.
 */
export const lockedSales = (plan: Pick<AccumulationPlan, 'disposals'>, toConfirm: ReadonlyMap<string, unknown>): Set<string> =>
  new Set([
    ...plan.disposals.filter((disposal) => !isOpenSavedDisposal(disposal)).map((disposal) => disposal.assetId),
    ...toConfirm.keys(),
  ]);

/**
 * The draft with the edit's positions and sales in it. An instrument created from the window is labelled by its id
 * until the portfolio is read again: its name replaces it here.
 */
export function applyEdit(draft: AccumulationPlanDraft, edit: PlanEdit, assetsById: ReadonlyMap<string, Pick<Asset, 'name'>>): AccumulationPlanDraft {
  const positions = positionsOf(edit).map((position) =>
    position.label === position.buyAssetId ? { ...position, label: assetsById.get(position.buyAssetId)?.name ?? position.label } : position
  );
  return { ...draft, positions, disposals: edit.disposals };
}

/** The money and months «Cambia il piano» opens on: a revision starts at the first installment it can rewrite (D-SP19). */
export function openRevisionDraft(plan: AccumulationPlan, currentIndex: number): AccumulationPlanDraft {
  const first = selectRewritableInstallments(plan, currentIndex)[0];
  return {
    name: plan.name,
    startMonth: first?.month ?? plan.startMonth,
    months: first ? plan.months - (first.index - 1) : plan.months,
    liquidity: plan.liquidity,
    positions: plan.positions,
    disposals: plan.disposals,
  };
}

/** RP4/AL11: the revision writes the new sales and the changes to the saved ones; executed sales stay as they are. */
export function revisionOf(plan: AccumulationPlan, from: AccumulationPlanDraft): PlanRevisionInput {
  const changes = diffRevisionDisposals(plan, from.disposals);
  return {
    monthlyInflowEur: from.liquidity.monthlyInflowEur,
    reserveEur: from.liquidity.reserveEur,
    remainingMonths: from.months,
    positions: from.positions,
    disposals: changes.newDisposals,
    sourceCashAssetIds: from.liquidity.sourceCashAssetIds,
    removedDisposalAssetIds: changes.removedDisposalAssetIds,
    movedDisposalMonthIndexes: changes.movedDisposalMonthIndexes,
  };
}
