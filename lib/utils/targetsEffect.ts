/**
 * «Effetto dei target» (AR6, doc/allocazione-revisione/README.md § 5.5, D-RA5, D-AR7): what Bilanciamento
 * WOULD do with the targets the reader is typing in Strategia, before «Salva i target» writes them.
 *
 * A read, not an engine: the class-level comparison, the band and the rebalance plan are the ones
 * Bilanciamento uses (`compareAllocations` — injected, so this module loads no SDK — then
 * `applyRebalanceBand` and `buildRebalancePlan`), run on the DRAFT's targets and the DRAFT's band.
 * Nothing is read or written anywhere.
 */

import type { Asset, AllocationResult, AssetAllocationTarget, AssetClass } from '@/types/assets';
import type { ModelPortfolio } from '@/types/modelPortfolio';
import {
  applyRebalanceBand,
  ASSET_CLASS_LABELS,
  buildRebalancePlan,
  type AllocatableHolding,
  type AllocationAction,
  type RebalanceBand,
  type RebalanceMethod,
} from '@/lib/utils/allocationUtils';
import type { TargetProblem } from '@/lib/utils/allocationTargetValidation';
import { summarizeUntargeted, type UntargetedWealth } from '@/lib/utils/allocazioneSummary';

/**
 * The targets Bilanciamento would read: a class at 0% (and not a fixed-euro cash reserve) is a class the
 * targets do not NAME, so it is left out of the comparison — its wealth is «senza target» (AR5), neither
 * sold nor bought. `composeTargets` writes all the classes, 0% ones included, hence the draft is read here.
 */
export function omitUntargetedClasses(targets: AssetAllocationTarget): AssetAllocationTarget {
  const named: AssetAllocationTarget = {};
  for (const [assetClass, target] of Object.entries(targets)) {
    const keepsReserve = assetClass === 'cash' && target.useFixedAmount && (target.fixedAmount ?? 0) > 0;
    if ((target.targetPercentage ?? 0) > 0 || keepsReserve) named[assetClass as AssetClass] = target;
  }
  return named;
}

/** A model class this many points (or more) away from the draft's target is a gap worth a line. */
export const MODEL_GAP_PP = 1;

export interface TargetsEffectRow {
  assetClass: string;
  label: string;
  currentPct: number;
  targetPct: number;
  action: AllocationAction;
  /** Euro Bilanciamento would move (a sale capped at what is tradable); 0 for OK. */
  amount: number;
}

export interface TargetsEffectModelGap {
  assetClass: string;
  label: string;
  modelPct: number;
  targetPct: number;
}

export interface TargetsEffect {
  rows: TargetsEffectRow[];
  /** Σ of the COMPRA amounts. */
  bought: number;
  /** Σ of the VENDI amounts. */
  sold: number;
  modelGaps: TargetsEffectModelGap[];
  /** The saved rule's method: with `contributionsOnly` nothing is sold (`sold` is 0) and `bought` is what the new money would buy. */
  method: RebalanceMethod;
  /** Wealth in classes the draft gives no target to (AR5's reading, as Bilanciamento says it); `null` under 0,5% or with leverage. */
  untargeted: UntargetedWealth | null;
}

export type TargetsEffectResult = TargetsEffect | { problem: TargetProblem };

export interface BuildTargetsEffectInput {
  /** The tradable + frozen assets the page measures (`partitionByAllocationRole`). */
  inAllocation: Asset[];
  /** The draft's targets: `composeTargets(slice)`, or the goals' when that is the source. */
  draftTargets: AssetAllocationTarget;
  /** The draft's band. */
  band: RebalanceBand;
  /** The saved model portfolio, `null` without one. */
  model: Pick<ModelPortfolio, 'weights'> | null;
  /** `compareAllocations`, injected. */
  compare: (assets: Asset[], targets: AssetAllocationTarget) => AllocationResult;
  /** What can actually be sold per class (`sumTradableByClass`); absent = everything. */
  tradableByClass?: Record<string, number> | null;
  /** The draft's rule method; absent = `trade`. */
  method?: RebalanceMethod;
  /** The in-allocation positions (`buildHoldings`), for the «senza target» figure; absent = no figure. */
  holdings?: AllocatableHolding[];
  /** The draft's problem (`findSliceTargetProblem`): the effect is computed only on a valid draft. */
  problem?: TargetProblem | null;
}

/** The model's weight per class: Σ of the weights of the instruments of that class (as `comparePlanToModel` aggregates). */
export function modelWeightByClass(model: Pick<ModelPortfolio, 'weights'>, assets: Pick<Asset, 'id' | 'assetClass'>[]): Record<string, number> {
  const classOf = new Map(assets.map((asset) => [asset.id, asset.assetClass as string]));
  const byClass: Record<string, number> = {};
  for (const weight of model.weights) {
    const assetClass = classOf.get(weight.assetId);
    if (!assetClass) continue;
    byClass[assetClass] = (byClass[assetClass] ?? 0) + weight.targetPercentage;
  }
  return byClass;
}

export function buildTargetsEffect(input: BuildTargetsEffectInput): TargetsEffectResult {
  if (input.problem) return { problem: input.problem };

  const method = input.method ?? 'trade';
  const banded = applyRebalanceBand(input.compare(input.inAllocation, omitUntargetedClasses(input.draftTargets)), input.band);
  const moves = buildRebalancePlan(banded.byAssetClass, input.tradableByClass ?? null);
  const moveOf = new Map(moves.map((move) => [move.assetClass, move]));

  // «Solo nuovi versamenti»: nothing is sold, so a class over target reads OK and only the purchases remain.
  const rows: TargetsEffectRow[] = Object.entries(banded.byAssetClass)
    .filter(([, data]) => data.currentPercentage > 0 || data.targetPercentage > 0)
    .map(([assetClass, data]) => {
      const noSale = method === 'contributionsOnly' && data.action === 'VENDI';
      return {
        assetClass,
        label: ASSET_CLASS_LABELS[assetClass] ?? assetClass,
        currentPct: data.currentPercentage,
        targetPct: data.targetPercentage,
        action: noSale ? ('OK' as const) : data.action,
        amount: noSale ? 0 : (moveOf.get(assetClass)?.amount ?? 0),
      };
    })
    .sort((a, b) => b.amount - a.amount || b.targetPct - a.targetPct);

  const bought = rows.filter((row) => row.action === 'COMPRA').reduce((sum, row) => sum + row.amount, 0);
  const sold = rows.filter((row) => row.action === 'VENDI').reduce((sum, row) => sum + row.amount, 0);

  const modelGaps: TargetsEffectModelGap[] = [];
  if (input.model) {
    const byClass = modelWeightByClass(input.model, input.inAllocation);
    for (const [assetClass, modelPct] of Object.entries(byClass)) {
      const targetPct = input.draftTargets[assetClass as AssetClass]?.targetPercentage ?? 0;
      if (Math.abs(modelPct - targetPct) > MODEL_GAP_PP) {
        modelGaps.push({ assetClass, label: ASSET_CLASS_LABELS[assetClass] ?? assetClass, modelPct, targetPct });
      }
    }
    modelGaps.sort((a, b) => Math.abs(b.modelPct - b.targetPct) - Math.abs(a.modelPct - a.targetPct));
  }

  const untargeted = input.holdings
    ? summarizeUntargeted(input.holdings, banded.byAssetClass, banded.marketValue, { leverageInPlay: banded.hasLeveragedExposure })
    : null;

  return { rows, bought, sold, modelGaps, method, untargeted };
}
