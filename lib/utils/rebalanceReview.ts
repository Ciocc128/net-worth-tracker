/**
 * The rebalance review (RC2; doc/ribilanciamento-2027/revisione-trimestrale.md § 5.5–5.7, D-RC6–D-RC12).
 *
 * With the money to invest, the date and the SAVED rule, the review answers «what do I sell and buy today,
 * in what order, and how much tax do I pay?»:
 *
 *   1. Sales (§ 5.5): only the classes ABOVE their band, down to where the method says — half the band for
 *      «Taglia il sovrappeso», the target for «Riporta al target», nothing for «Solo versamenti» or a class the
 *      active PAC brings back (D-RB8). The excess is EXPOSURE on a constant base (D-RB9); it becomes capital
 *      through the instrument's `exposurePerEuro` (area D). The instrument comes from `rankSaleCandidates`:
 *      outside the model first (D-RB10), then a loss, then a gain the carry-forward covers, then the least tax
 *      per euro of exposure removed, then the most above its model weight; at most 2 instruments per class,
 *      whole shares rounded DOWN, an order under the minimum is not given (D-RC8, on the order's capital).
 *   2. Fiscal order (§ 5.7, D-RC9): losses, then gains of ETC/shares/bonds (they use the carry-forward), then
 *      fund gains, then the buys; the tax of each sale is estimated in that sequence with the carry-forward of
 *      the sequence (`estimateSaleTaxWithLosses`, `applySaleToLosses`).
 *   3. Buys (§ 5.6, D-RC10): the cash of the review `K` = money in + proceeds − estimated tax goes to the (at
 *      most) 2 model rows furthest BELOW their weight on the base after the sales, whole shares rounded down,
 *      orders under the minimum skipped; what is left stays on the account. No model → no buys; an active PAC →
 *      no buys (D-RC12): its installment buys.
 *
 * Pure and SDK-free: the allocation is the page's own `compareAllocations` result (passed in, never rebuilt),
 * values and prices come through `PlanDeps` as in the PAC. No `Date.now()`: the date is an input.
 */

import type { AllocationData, Asset, AssetClass, TaxLossRow, TaxTreatment } from '@/types/assets';
import { isLoanAsset } from '@/types/assets';
import type { MonthKey } from '@/types/accumulationPlan';
import type { ModelPortfolio } from '@/types/modelPortfolio';
import {
  assetClassSequenceIndex,
  bandForTarget,
  classBandState,
  resolveAllocationRoleWithin,
  resolveMinSaleEur,
  type RebalanceRule,
} from '@/lib/utils/allocationUtils';
import { exposurePerEuro } from '@/lib/utils/exposurePerEuro';
import { costBasisPerUnitEur } from '@/lib/utils/costBasisEur';
import { applySaleToLosses, estimateSaleTaxWithLosses, type SaleTaxWithLossesResult } from '@/lib/utils/saleTax';
import { resolveTaxTreatment } from '@/lib/utils/taxTreatment';
import { expiringThisYear, isTaxLossExpired } from '@/lib/utils/taxLosses';
import { assessModelCoherence, groupMembers, modelClassMix, modelRole } from '@/lib/utils/modelPortfolio';
import { roundToCents } from '@/lib/utils/cents';
import type { PlanDeps } from '@/lib/utils/accumulationPlanUtils';

// ─── Types ─────────────────────────────────────────────────────────────────────────────────────

/** The cost per unit a sale's gain is measured on (§ 5.4). `null` = unknown: the tax is «stima non disponibile». */
export interface SaleCost {
  /** PMC without purchase fees, EUR: the base of a `fund` gain. */
  avgCostEurNoFees: number;
  /** Cost with purchase fees, EUR: the base of an `other`/`govBond` gain. */
  costBasisPerUnitEur: number;
}

export interface ReviewDeps extends PlanDeps {
  /** The cost of a position; absent = `defaultSaleCost` (the asset's EUR PMC for both bases). */
  costOf?: (asset: Asset) => SaleCost | null;
}

export interface ReviewInput {
  /** The review's date, ISO, Italian day. Its year is the year of the sales (carry-forward rows, expiry). */
  date: string;
  /** Money to invest (D-RC11): typed or proposed by the page, never read by the engine on its own. */
  cashInEur: number;
  /** The SAVED rule (never Bilanciamento's session trial): band, method, minimum. */
  rule: RebalanceRule;
  /**
   * The page's allocation (`compareAllocations` of tradable + frozen): per class the current and target
   * percentage of the market base and the drift; `marketValue` is `M`, the constant base of § 5.4.
   */
  allocation: { byAssetClass: Record<string, Pick<AllocationData, 'currentPercentage' | 'targetPercentage' | 'difference'>>; marketValue: number };
  /** The page's asset list; the engine keeps the tradable ones (`resolveAllocationRoleWithin`). */
  assets: Asset[];
  model: Pick<ModelPortfolio, 'weights' | 'optimizerSnapshot'> | null;
  /** The carry-forward rows (expired ones are dropped on `date`). */
  losses: TaxLossRow[];
  /**
   * The active PAC on the SAVED band: the classes its trajectory brings back inside to the end (D-SP15) and those it
   * takes under the band (D-SP17). `null` = no active plan.
   */
  activePlan: { reentries: Partial<Record<string, MonthKey>>; endsBelow: string[] } | null;
  deps: ReviewDeps;
}

export type ReviewReasonKind = 'sellToHalfBand' | 'sellToTarget' | 'cascade';

export interface ReviewOrderTax {
  /** To the cent; `null` = no estimate (`unsupported`, unknown cost or rate). */
  taxEur: number | null;
  gainEur: number;
  lossesUsedEur: number;
  newLossEur: number;
}

export interface ReviewOrder {
  /** 1-based, the order of execution (§ 5.7). */
  seq: number;
  side: 'sell' | 'buy';
  assetId: string;
  quantity: number;
  priceEur: number;
  /** quantity × price, to the cent. */
  amountEur: number;
  treatment?: TaxTreatment;
  treatmentConfirmed?: boolean;
  tax?: ReviewOrderTax;
  reason: {
    kind: ReviewReasonKind;
    /** The class sold (a sale only). */
    assetClass?: AssetClass;
    /**
     * A sale: the class's exposure on `M` before and after the review's sales up to this one (points).
     * A buy: the row's market weight today (on today's tradable base) and after the review (on the base
     * after the sales plus the review's cash).
     */
    fromPct: number;
    toPct: number;
    /** A buy: the model weight of its row. */
    modelPct?: number;
  };
}

export type ReviewSkipReason = 'belowMinimum' | 'reenter' | 'planEndsBelow' | 'contributionsOnly' | 'noCandidate' | 'coveredByOtherSale';

export type ReviewWarning = 'unconfirmedTreatment' | 'unknownTax' | 'modelStage' | 'modelIncoherent' | 'noModel' | 'expiringLosses';

export interface ReviewResult {
  /** In the order of execution: losses, ETC/shares/bonds gains, fund gains, buys. */
  orders: ReviewOrder[];
  /** The classes above the band that get no sale, and why. */
  skipped: Array<{ assetClass: AssetClass; why: ReviewSkipReason }>;
  /** Why no buys at all: no model, or an active PAC (its installment buys). `null` = the cascade ran. */
  noBuys: 'noModel' | 'activePlan' | null;
  cashInEur: number;
  /** Σ proceeds of the sales. */
  proceedsEur: number;
  /** Σ estimated tax (the unknown ones count 0 and raise `unknownTax`). */
  taxEur: number;
  /** K = money in + proceeds − tax: what the cascade had. */
  cashAvailableEur: number;
  /** Σ buys. */
  buysEur: number;
  /** What stays on the account: K − buys. */
  cashLeftEur: number;
  /** The carry-forward of the sequence after every sale (what the broker should show after the review). */
  lossesAfter: TaxLossRow[];
  /** Σ carry-forward the sales use. */
  lossesUsedEur: number;
  warnings: ReviewWarning[];
}

// ─── Helpers ───────────────────────────────────────────────────────────────────────────────────

const EPS = 1e-9;
/** Tolerance on a share count: a capital of 3.999,9999 € at 100 € is 40 shares, not 39. */
const SHARE_EPS = 1e-6;

/** Whole shares down, robust to float noise (2100 / 50 = 41,999…). */
function floorShares(value: number): number {
  return Math.floor(value + SHARE_EPS);
}

/** The asset's EUR PMC for both bases: since 2026-10-21 `averageCostEur` excludes fees (`costBasisEur.ts`). */
export function defaultSaleCost(asset: Asset): SaleCost | null {
  const cost = costBasisPerUnitEur(asset);
  return cost === undefined ? null : { avgCostEurNoFees: cost, costBasisPerUnitEur: cost };
}

/** The instruments a review can trade: tradable by role, not a cash account, not a loan. */
function isReviewTradable(asset: Asset, all: readonly Asset[]): boolean {
  return asset.type !== 'cash' && !isLoanAsset(asset) && resolveAllocationRoleWithin(asset, all) === 'tradable';
}

// ─── Sale candidates (§ 5.5, D-RC7) ────────────────────────────────────────────────────────────

export interface SaleCandidate {
  asset: Asset;
  /** Euro of exposure to the class per euro of value. */
  exposure: number;
  priceEur: number;
  /** Shares still held (after the review's earlier sales). */
  heldQuantity: number;
  outsideModel: boolean;
  /** Market weight today − model weight, points (0 outside the model): the tie-break. */
  overModelPp: number;
  treatment: TaxTreatment;
  treatmentConfirmed: boolean;
  cost: SaleCost | null;
  taxRate: number | undefined;
}

/** The shares that remove `exposureEur` of a class: down, capped at the shares held (all of them when the capital exceeds the position). */
export function sharesForExposure(candidate: Pick<SaleCandidate, 'exposure' | 'priceEur' | 'heldQuantity'>, exposureEur: number): number {
  if (candidate.exposure <= 0 || candidate.priceEur <= 0 || exposureEur <= 0) return 0;
  const capital = exposureEur / candidate.exposure;
  if (capital >= candidate.heldQuantity * candidate.priceEur - EPS) return candidate.heldQuantity;
  return floorShares(capital / candidate.priceEur);
}

function estimateFor(candidate: SaleCandidate, quantity: number, losses: TaxLossRow[], saleYear: number): SaleTaxWithLossesResult | null {
  if (!candidate.cost) return null;
  return estimateSaleTaxWithLosses({
    treatment: candidate.treatment,
    quantity,
    priceEur: candidate.priceEur,
    avgCostEurNoFees: candidate.cost.avgCostEurNoFees,
    costBasisPerUnitEur: candidate.cost.costBasisPerUnitEur,
    taxRate: candidate.taxRate,
    losses,
    saleYear,
  });
}

/**
 * The candidates in the order the review sells them (D-RC7): outside the model first, then inside each group
 * (0) a loss, (1) an ETC/share/bond gain the carry-forward covers whole, (2) the least tax per euro of exposure
 * removed (an unknown tax last); ties by the most above its model weight, then by id (the input order never
 * matters). Each candidate is weighed on the sale that would cover `exposureEur` alone, with `losses` as they
 * stand at that point of the review.
 */
export function rankSaleCandidates(candidates: SaleCandidate[], exposureEur: number, losses: TaxLossRow[], saleYear: number): SaleCandidate[] {
  const scored = candidates.map((candidate) => {
    const quantity = Math.max(sharesForExposure(candidate, exposureEur), Math.min(1, candidate.heldQuantity));
    const estimate = estimateFor(candidate, quantity, losses, saleYear);
    const removed = quantity * candidate.priceEur * candidate.exposure;
    let tier: number;
    let taxPerExposure: number;
    if (!estimate || estimate.taxEur === null) {
      tier = 2;
      taxPerExposure = Number.POSITIVE_INFINITY;
    } else if (estimate.gainEur <= 0) {
      tier = 0;
      taxPerExposure = 0;
    } else {
      tier = candidate.treatment !== 'fund' && estimate.taxEur === 0 ? 1 : 2;
      taxPerExposure = removed > 0 ? estimate.taxEur / removed : Number.POSITIVE_INFINITY;
    }
    return { candidate, tier, taxPerExposure };
  });
  return scored
    .sort(
      (a, b) =>
        Number(b.candidate.outsideModel) - Number(a.candidate.outsideModel) ||
        a.tier - b.tier ||
        (a.taxPerExposure === b.taxPerExposure ? 0 : a.taxPerExposure < b.taxPerExposure ? -1 : 1) ||
        b.candidate.overModelPp - a.candidate.overModelPp ||
        a.candidate.asset.id.localeCompare(b.candidate.asset.id),
    )
    .map((entry) => entry.candidate);
}

// ─── The review ────────────────────────────────────────────────────────────────────────────────

interface PickedSale {
  candidate: SaleCandidate;
  quantity: number;
  amountEur: number;
  kind: ReviewReasonKind;
  assetClass: AssetClass;
  fromPct: number;
  toPct: number;
  /** Order of picking, for a stable fiscal order. */
  pick: number;
}

/** The fiscal group of a sale (§ 5.7): 0 loss, 1 ETC/share/bond gain, 2 fund gain, 3 no estimate. */
function fiscalGroup(sale: PickedSale, saleYear: number): number {
  const estimate = estimateFor(sale.candidate, sale.quantity, [], saleYear);
  if (!estimate || estimate.taxEur === null) return 3;
  if (estimate.gainEur <= 0) return 0;
  return sale.candidate.treatment === 'fund' ? 2 : 1;
}

export function buildRebalanceReview(input: ReviewInput): ReviewResult {
  const { rule, allocation, deps, date } = input;
  const saleYear = Number(date.slice(0, 4));
  const minOrder = resolveMinSaleEur(rule);
  const costOf = deps.costOf ?? defaultSaleCost;
  const M = allocation.marketValue;

  const tradable = input.assets.filter((asset) => isReviewTradable(asset, input.assets));
  const assetsById = new Map(input.assets.map((asset) => [asset.id, asset]));
  const liveLosses = input.losses.filter((row) => !isTaxLossExpired(row, date)).sort((a, b) => a.year - b.year);

  // Model weights per instrument (a group's weight counts for all its members, in the tie-break and in-model test).
  const model = input.model && input.model.weights.length > 0 ? input.model : null;
  const modelWeightOf = new Map<string, number>();
  const inModel = new Set<string>();
  if (model) {
    for (const weight of model.weights) {
      for (const member of groupMembers(weight)) {
        inModel.add(member);
        modelWeightOf.set(member, weight.targetPercentage);
      }
    }
  }
  const tradableBaseToday = tradable.reduce((sum, asset) => sum + deps.valueOf(asset), 0);

  // ── 1. Sales, class by class, farthest beyond its edge first ──
  const heldQuantity = new Map(tradable.map((asset) => [asset.id, asset.quantity]));
  const removedExposure: Record<string, number> = {};
  const skipped: ReviewResult['skipped'] = [];
  const picked: PickedSale[] = [];
  let planningLosses = liveLosses; // the carry-forward as the earlier picks would leave it, to rank the next class

  const aboveClasses = Object.entries(allocation.byAssetClass)
    .filter(([, data]) => data.targetPercentage > 0 && classBandState(data, rule.band) === 'above')
    .map(([assetClass, data]) => ({ assetClass: assetClass as AssetClass, data, beyond: data.difference - bandForTarget(rule.band, data.targetPercentage) }))
    .sort((a, b) => b.beyond - a.beyond || assetClassSequenceIndex(a.assetClass) - assetClassSequenceIndex(b.assetClass));

  for (const { assetClass, data } of aboveClasses) {
    if (rule.method === 'contributionsOnly') {
      skipped.push({ assetClass, why: 'contributionsOnly' });
      continue;
    }
    if (input.activePlan?.reentries[assetClass]) {
      skipped.push({ assetClass, why: 'reenter' });
      continue;
    }
    if (input.activePlan?.endsBelow.includes(assetClass)) {
      skipped.push({ assetClass, why: 'planEndsBelow' });
      continue;
    }
    const kind: ReviewReasonKind = rule.method === 'excessOnly' ? 'sellToHalfBand' : 'sellToTarget';
    const stopPp = kind === 'sellToHalfBand' ? bandForTarget(rule.band, data.targetPercentage) / 2 : 0;
    const excess = Math.max(0, ((data.difference - stopPp) / 100) * M);
    let remaining = excess - (removedExposure[assetClass] ?? 0);
    if (remaining <= EPS) {
      skipped.push({ assetClass, why: 'coveredByOtherSale' });
      continue;
    }

    const candidates: SaleCandidate[] = [];
    for (const asset of tradable) {
      const exposure = exposurePerEuro(asset)[assetClass] ?? 0;
      const held = heldQuantity.get(asset.id) ?? 0;
      const priceEur = deps.priceOf(asset);
      const resolved = resolveTaxTreatment(asset);
      if (exposure <= 0 || held <= 0 || priceEur <= 0 || !resolved) continue;
      const outsideModel = model !== null && !inModel.has(asset.id);
      const weightToday = tradableBaseToday > 0 ? (deps.valueOf(asset) / tradableBaseToday) * 100 : 0;
      candidates.push({
        asset,
        exposure,
        priceEur,
        heldQuantity: held,
        outsideModel,
        overModelPp: model && !outsideModel ? weightToday - (modelWeightOf.get(asset.id) ?? 0) : 0,
        treatment: resolved.treatment,
        treatmentConfirmed: resolved.confirmed,
        cost: costOf(asset),
        taxRate: asset.taxRate,
      });
    }
    if (candidates.length === 0) {
      skipped.push({ assetClass, why: 'noCandidate' });
      continue;
    }

    const ranked = rankSaleCandidates(candidates, remaining, planningLosses, saleYear);
    let sold = 0;
    for (const candidate of ranked) {
      if (sold === 2 || remaining <= EPS) break;
      const quantity = sharesForExposure(candidate, remaining);
      const amountEur = quantity * candidate.priceEur;
      if (quantity <= 0 || amountEur < minOrder - EPS) {
        // The first instrument's order under the minimum: the class reads «sotto l'ordine minimo» (D-RC8).
        if (sold === 0) skipped.push({ assetClass, why: 'belowMinimum' });
        break;
      }
      const fromPct = data.currentPercentage - ((removedExposure[assetClass] ?? 0) / M) * 100;
      for (const [cls, perEuro] of Object.entries(exposurePerEuro(candidate.asset))) {
        removedExposure[cls] = (removedExposure[cls] ?? 0) + amountEur * (perEuro ?? 0);
      }
      remaining = excess - removedExposure[assetClass];
      heldQuantity.set(candidate.asset.id, candidate.heldQuantity - quantity);
      picked.push({
        candidate,
        quantity,
        amountEur,
        kind,
        assetClass,
        fromPct,
        toPct: data.currentPercentage - (removedExposure[assetClass] / M) * 100,
        pick: picked.length,
      });
      const planned = estimateFor(candidate, quantity, planningLosses, saleYear);
      if (planned) planningLosses = applySaleToLosses(planningLosses, planned);
      sold += 1;
      // The second instrument enters only when the first did not have enough shares (§ 5.5).
      if (quantity < candidate.heldQuantity) break;
    }
  }

  // ── 2. Fiscal order and the tax of the sequence (§ 5.7) ──
  const ordered = picked
    .map((sale) => ({ sale, group: fiscalGroup(sale, saleYear) }))
    .sort((a, b) => a.group - b.group || a.sale.pick - b.sale.pick)
    .map((entry) => entry.sale);

  const orders: ReviewOrder[] = [];
  let losses = liveLosses;
  let proceedsEur = 0;
  let taxEur = 0;
  let lossesUsedEur = 0;
  let unknownTax = false;
  for (const sale of ordered) {
    const estimate = estimateFor(sale.candidate, sale.quantity, losses, saleYear);
    if (estimate) losses = applySaleToLosses(losses, estimate);
    const used = estimate ? estimate.lossesUsed.reduce((sum, entry) => sum + entry.eur, 0) : 0;
    const tax: ReviewOrderTax = {
      taxEur: estimate ? estimate.taxEur : null,
      gainEur: estimate ? estimate.gainEur : 0,
      lossesUsedEur: used,
      newLossEur: estimate?.newLoss?.amountEur ?? 0,
    };
    if (tax.taxEur === null) unknownTax = true;
    taxEur += tax.taxEur ?? 0;
    lossesUsedEur += used;
    proceedsEur += sale.amountEur;
    orders.push({
      seq: orders.length + 1,
      side: 'sell',
      assetId: sale.candidate.asset.id,
      quantity: sale.quantity,
      priceEur: sale.candidate.priceEur,
      amountEur: roundToCents(sale.amountEur),
      treatment: sale.candidate.treatment,
      treatmentConfirmed: sale.candidate.treatmentConfirmed,
      tax,
      reason: { kind: sale.kind, assetClass: sale.assetClass, fromPct: sale.fromPct, toPct: sale.toPct },
    });
  }

  // ── 3. Buys: the cascade on the model's weights (§ 5.6, D-RC10, D-RC12) ──
  const cashAvailableEur = roundToCents(input.cashInEur + proceedsEur - taxEur);
  const noBuys: ReviewResult['noBuys'] = input.activePlan ? 'activePlan' : !model ? 'noModel' : null;
  let cashLeft = cashAvailableEur;
  let buysEur = 0;
  if (!noBuys && model) {
    const soldQuantity = new Map<string, number>();
    for (const sale of picked) soldQuantity.set(sale.candidate.asset.id, (soldQuantity.get(sale.candidate.asset.id) ?? 0) + sale.quantity);
    const valueAfter = (asset: Asset) => deps.valueOf(asset) - (soldQuantity.get(asset.id) ?? 0) * deps.priceOf(asset);
    const baseAfter = tradable.reduce((sum, asset) => sum + valueAfter(asset), 0) + cashAvailableEur;

    const rows = model.weights
      .filter((weight) => weight.targetPercentage > 0)
      .map((weight) => {
        const members = groupMembers(weight).map((id) => assetsById.get(id)).filter((asset): asset is Asset => !!asset);
        const today = members.reduce((sum, asset) => sum + deps.valueOf(asset), 0);
        const after = members.reduce((sum, asset) => sum + valueAfter(asset), 0);
        const buyer = assetsById.get(weight.assetId);
        const priceEur = buyer ? deps.priceOf(buyer) : 0;
        return { weight, buyer, priceEur, today, after, gapEur: (weight.targetPercentage / 100) * baseAfter - after };
      })
      .filter((row) => row.buyer && row.priceEur > 0 && row.gapEur > EPS)
      .sort((a, b) => b.gapEur - a.gapEur || a.weight.assetId.localeCompare(b.weight.assetId))
      .slice(0, 2);

    for (const row of rows) {
      const budget = Math.min(row.gapEur, cashLeft);
      const quantity = floorShares(budget / row.priceEur);
      const amountEur = roundToCents(quantity * row.priceEur);
      if (quantity <= 0 || amountEur < minOrder - EPS) continue;
      cashLeft = roundToCents(cashLeft - amountEur);
      buysEur += amountEur;
      orders.push({
        seq: orders.length + 1,
        side: 'buy',
        assetId: row.weight.assetId,
        quantity,
        priceEur: row.priceEur,
        amountEur,
        reason: {
          kind: 'cascade',
          fromPct: tradableBaseToday > 0 ? (row.today / tradableBaseToday) * 100 : 0,
          toPct: baseAfter > 0 ? ((row.after + amountEur) / baseAfter) * 100 : 0,
          modelPct: row.weight.targetPercentage,
        },
      });
    }
  }

  // ── Warnings ──
  const warnings: ReviewWarning[] = [];
  if (orders.some((order) => order.side === 'sell' && order.treatmentConfirmed === false)) warnings.push('unconfirmedTreatment');
  if (unknownTax) warnings.push('unknownTax');
  if (!model) warnings.push('noModel');
  else {
    if (modelRole(model) === 'stage') warnings.push('modelStage');
    const targetPct: Record<string, number> = {};
    for (const [cls, data] of Object.entries(allocation.byAssetClass)) if (data.targetPercentage > 0) targetPct[cls] = data.targetPercentage;
    if (assessModelCoherence(modelClassMix(model.weights, assetsById), targetPct, rule.band).state !== 'coherent') warnings.push('modelIncoherent');
  }
  if (expiringThisYear(liveLosses, date).length > 0) warnings.push('expiringLosses');

  return {
    orders,
    skipped,
    noBuys,
    cashInEur: input.cashInEur,
    proceedsEur: roundToCents(proceedsEur),
    taxEur: roundToCents(taxEur),
    cashAvailableEur,
    buysEur: roundToCents(buysEur),
    cashLeftEur: roundToCents(cashLeft),
    lossesAfter: losses,
    lossesUsedEur: roundToCents(lossesUsedEur),
    warnings,
  };
}
