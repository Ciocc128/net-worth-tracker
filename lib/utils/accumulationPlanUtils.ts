/**
 * accumulationPlanUtils — the pure engine of the PAC (Accumulo) tile (doc/pac-ate.md §5).
 *
 * Zero Firebase/service imports on purpose, so the unit suite never mocks `@/lib/firebase/config`:
 * every dependency on live data (an asset's EUR value, its unit price, `compareAllocations`) is
 * injected (`PlanDeps`, `AllocationCompare`) rather than imported. No `Date.now()` inside any
 * function — "today" always arrives as a parameter.
 */
import type { Asset, AssetAllocationTarget, AssetClass, AllocationResult } from '@/types/assets';
import type {
  AccumulationPlan,
  AccumulationPlanDraft,
  ClassMeasurement,
  Installment,
  InstallmentLine,
  MonthKey,
  PlanDisposal,
  PlanLiquidity,
  PlanPosition,
} from '@/types/accumulationPlan';
import type { ModelPortfolio } from '@/types/modelPortfolio';
import { modelGroups } from '@/lib/utils/modelPortfolio';
import { splitTowardTarget, bandForTarget, classBandState, isWithinBand, resolveAllocationRole, type ClassBandState, type RebalanceBand } from './allocationUtils';
import { unitPriceEur } from './costBasisEur';
import { exposurePerEuro } from './exposurePerEuro';
import { getItalyMonthYear } from './dateHelpers';
import { describeZeroQuantityChip, NEVER_BOUGHT_CHIP } from './zeroQuantityChip';

// ---------------------------------------------------------------------------
// 5.1 Month helpers
// ---------------------------------------------------------------------------

/** 'YYYY-MM' in Italy time. */
export function toMonthKey(date: Date): MonthKey {
  const { year, month } = getItalyMonthYear(date);
  return `${year}-${String(month).padStart(2, '0')}`;
}

/** Add `n` months to a MonthKey (n may be negative or zero); handles year rollover. */
export function addMonths(month: MonthKey, n: number): MonthKey {
  const [yearStr, monthStr] = month.split('-');
  const zeroBased = Number(monthStr) - 1 + n;
  const year = Number(yearStr) + Math.floor(zeroBased / 12);
  const newMonth = ((zeroBased % 12) + 12) % 12 + 1;
  return `${year}-${String(newMonth).padStart(2, '0')}`;
}

/** 1..N inside the plan, 0 before startMonth, N+1 after the last month. */
export function monthIndexOf(
  plan: Pick<AccumulationPlan, 'startMonth' | 'months'>,
  month: MonthKey
): number {
  const toOrdinal = (key: MonthKey): number => {
    const [y, m] = key.split('-').map(Number);
    return y * 12 + (m - 1);
  };
  const diff = toOrdinal(month) - toOrdinal(plan.startMonth);
  const index = diff + 1;
  if (index < 1) return 0;
  if (index > plan.months) return plan.months + 1;
  return index;
}

// ---------------------------------------------------------------------------
// 5.2 Exposure per euro (no service import — mirrors expandAssetExposure's rule)
// ---------------------------------------------------------------------------

/** Notional € per €1 of market value, per asset class — its own module since RB2 (the model reads it too). */
export { exposurePerEuro };

// ---------------------------------------------------------------------------
// 5.3 resolvePositionStates
// ---------------------------------------------------------------------------

export interface PlanDeps {
  valueOf: (asset: Asset) => number;    // calculateAssetValue
  priceOf: (asset: Asset) => number;    // unitPriceEur
}

export interface PositionState {
  positionId: string;
  label: string;
  targetPercentage: number;
  currentValueEur: number;   // Σ valueOf(member) over memberAssetIds
  buyAssetId: string;
  buyPriceEur: number;       // priceOf(buy asset)
  unpriced: boolean;         // buyPriceEur <= 0 or buy asset missing
}

/**
 * RP2: what a disposal brings in at `asset`'s current price — `quantity × price` for a partial sale
 * (never more than the shares held), the whole position's value when `quantity` is absent.
 */
export function proceedsOfDisposal(disposal: PlanDisposal, asset: Asset | undefined, deps: PlanDeps): number {
  if (!asset) return disposal.estimatedProceedsEur;
  if (disposal.quantity === undefined) return deps.valueOf(asset);
  return Math.min(disposal.quantity, asset.quantity) * deps.priceOf(asset);
}

/**
 * D-A9: the figure a sale shows in the tile — the registered amount once executed, the saved estimate
 * when skipped or when the shares already left the ledger unlinked (the plan counts 0 then, the row keeps
 * a figure to confirm), today's proceeds while it is still to do.
 */
export function displayedProceedsOfDisposal(disposal: PlanDisposal, asset: Asset | undefined, deps: PlanDeps): number {
  if (disposal.status === 'executed') return disposal.executedAmountEur ?? disposal.estimatedProceedsEur;
  if (disposal.status === 'skipped' || !asset || asset.quantity <= 0) return disposal.estimatedProceedsEur;
  return proceedsOfDisposal(disposal, asset, deps);
}

/** assetId → the shares a partial sale still has to take away: an executed one already left the ledger, a skipped one never will. */
function sharesToSell(disposals: PlanDisposal[]): Map<string, number> {
  const pending = new Map<string, number>();
  for (const { assetId, quantity, status } of disposals) {
    if (quantity !== undefined && status === 'planned') pending.set(assetId, (pending.get(assetId) ?? 0) + quantity);
  }
  return pending;
}

/** What a member is worth once the plan's sales are done. */
function valueAfterSales(member: Asset, pendingSale: Map<string, number>, deps: PlanDeps): number {
  return deps.valueOf(member) - Math.min(pendingSale.get(member.id) ?? 0, member.quantity) * deps.priceOf(member);
}

/**
 * The position a line belongs to: its own while that still holds the instrument, else the one that holds it now (a
 * revision replaced the position, or a group kept its id without the instrument).
 */
export function positionOfLine(positions: PlanPosition[], line: InstallmentLine): PlanPosition | undefined {
  const own = positions.find((p) => p.id === line.positionId);
  if (own?.memberAssetIds.includes(line.assetId)) return own;
  return positions.find((p) => p.memberAssetIds.includes(line.assetId)) ?? own;
}

export function resolvePositionStates(
  positions: PlanPosition[],
  assetsById: Map<string, Asset>,
  deps: PlanDeps,
  disposals: PlanDisposal[] = []
): PositionState[] {
  // RP2: the shares still to be sold leave the position's value.
  const pendingSale = sharesToSell(disposals);
  return positions.map((position) => {
    let currentValueEur = 0;
    for (const memberId of position.memberAssetIds) {
      const member = assetsById.get(memberId);
      if (member) currentValueEur += valueAfterSales(member, pendingSale, deps);
    }
    const buyAsset = assetsById.get(position.buyAssetId);
    const buyPriceEur = buyAsset ? deps.priceOf(buyAsset) : 0;
    return {
      positionId: position.id,
      label: position.label,
      targetPercentage: position.targetPercentage,
      currentValueEur,
      buyAssetId: position.buyAssetId,
      buyPriceEur,
      unpriced: !buyAsset || buyPriceEur <= 0,
    };
  });
}

// ---------------------------------------------------------------------------
// 5.4 computeUsableLiquidity
// ---------------------------------------------------------------------------

export interface UsableLiquidity {
  sourceCashEur: number;        // Σ valueOf(source cash assets)
  availableNowEur: number;      // max(0, sourceCashEur − reserveEur)
  disposalProceedsEur: number;  // Σ proceedsOfDisposal (today's price) of disposals not yet executed/skipped (D-A9)
  inflowTotalEur: number;       // monthlyInflowEur × `inflowMonths`
  inflowMonths: number;         // the months AFTER the current one (D-SP16)
  committedEur: number;         // lines still to do that the calculation does not rewrite; 0 for a draft
  installments: number;         // how many installments L is spread on
  L: number;                    // max(0, source − reserve + proceeds + inflow − committed)
  belowReserve: boolean;        // sourceCashEur < reserveEur
  reserveGapEur: number;        // max(0, reserve − source): rebuilt before anything is invested
}

/** Σ value of the plan's source accounts. */
export function sumSourceCash(liquidity: Pick<PlanLiquidity, 'sourceCashAssetIds'>, assetsById: Map<string, Asset>, deps: PlanDeps): number {
  return liquidity.sourceCashAssetIds.reduce((sum, id) => {
    const asset = assetsById.get(id);
    return asset ? sum + deps.valueOf(asset) : sum;
  }, 0);
}

export function computeUsableLiquidity(
  liquidity: PlanLiquidity,
  assetsById: Map<string, Asset>,
  disposals: PlanDisposal[],
  monthsRemaining: number,
  deps: PlanDeps
): UsableLiquidity {
  const sourceCashEur = sumSourceCash(liquidity, assetsById, deps);
  const availableNowEur = Math.max(0, sourceCashEur - liquidity.reserveEur);
  // D-A9: a sale still to do is worth what it would bring in TODAY, like the buys at today's price —
  // never the figure frozen at activation. Shares already sold off the ledger without a link leave the
  // asset, so they are not counted twice (their cash is already in the source accounts).
  const disposalProceedsEur = disposals
    .filter((d) => d.status !== 'executed' && d.status !== 'skipped')
    .reduce((sum, d) => sum + proceedsOfDisposal(d, assetsById.get(d.assetId), deps), 0);
  // D-SP16: this month's inflow is never counted — if it has arrived it is already in the balance.
  const inflowMonths = Math.max(0, monthsRemaining - 1);
  const inflowTotalEur = liquidity.monthlyInflowEur * inflowMonths;
  return {
    sourceCashEur,
    availableNowEur,
    disposalProceedsEur,
    inflowTotalEur,
    inflowMonths,
    committedEur: 0,
    installments: monthsRemaining,
    // Zero is applied at the END: under the reserve, inflows and sales rebuild it first (§ 5.3, case 21).
    L: Math.max(0, sourceCashEur - liquidity.reserveEur + disposalProceedsEur + inflowTotalEur),
    belowReserve: sourceCashEur < liquidity.reserveEur,
    reserveGapEur: Math.max(0, liquidity.reserveEur - sourceCashEur),
  };
}

/** Money the plan already owes in a month the calculation does not rewrite. */
export interface CommittedSpend {
  index: number;
  amountEur: number;
}

export interface AvailabilityInput {
  sourceCashEur: number;
  liquidity: PlanLiquidity;
  disposals: PlanDisposal[];
  committed: CommittedSpend[];
  assetsById: Map<string, Asset>;
  deps: PlanDeps;
  currentIndex: number;
  lastIndex: number;
}

/** What S(m) of § 5.3 is made of, by the end of month `m`; the sum may be negative (the reserve to rebuild). */
function readMonth(input: AvailabilityInput, m: number) {
  const { sourceCashEur, liquidity, disposals, committed, assetsById, deps, currentIndex } = input;
  // A late sale counts for the current month, which every m below includes.
  const sales = disposals
    .filter((d) => d.status === 'planned')
    .map((d) => ({ index: d.monthIndex ?? 1, amountEur: proceedsOfDisposal(d, assetsById.get(d.assetId), deps) }));
  const upTo = (entries: CommittedSpend[]) => entries.reduce((sum, e) => (e.index <= m ? sum + e.amountEur : sum), 0);
  const inflowMonths = Math.max(0, m - currentIndex);
  const parts = { salesEur: upTo(sales), inflowMonths, inflowEur: liquidity.monthlyInflowEur * inflowMonths, committedEur: upTo(committed) };
  return { ...parts, sumEur: sourceCashEur - liquidity.reserveEur + parts.salesEur + parts.inflowEur - parts.committedEur };
}

/**
 * D(m) of § 5.3 (doc/accumulo-semplice): what the plan may have spent, cumulatively, by the end of each
 * month from `currentIndex` to `lastIndex`. The minimum over the later months protects what a future month
 * already owes; zero is applied last, so that the reserve is rebuilt before anything is invested.
 */
export function computeAvailability(input: AvailabilityInput): Record<number, number> {
  const availability: Record<number, number> = {};
  let lowest = Infinity;
  for (let m = input.lastIndex; m >= input.currentIndex; m--) {
    lowest = Math.min(lowest, readMonth(input, m).sumEur);
    availability[m] = Math.max(0, lowest);
  }
  return availability;
}

/**
 * D(`upToIndex`) with what it is made of, for a plan already running: the same figure the calendar is computed
 * with. The parts are those of the month that sets the minimum, so that they add up to `L`.
 */
export function summarizeAvailability(input: AvailabilityInput, upToIndex: number, installments: number): UsableLiquidity {
  let month = readMonth(input, upToIndex);
  for (let m = upToIndex + 1; m <= input.lastIndex; m++) {
    const later = readMonth(input, m);
    if (later.sumEur < month.sumEur) month = later;
  }
  const { sourceCashEur, liquidity } = input;
  return {
    sourceCashEur,
    availableNowEur: Math.max(0, sourceCashEur - liquidity.reserveEur),
    disposalProceedsEur: month.salesEur,
    inflowTotalEur: month.inflowEur,
    inflowMonths: month.inflowMonths,
    committedEur: month.committedEur,
    installments,
    L: Math.max(0, month.sumEur),
    belowReserve: sourceCashEur < liquidity.reserveEur,
    reserveGapEur: Math.max(0, liquidity.reserveEur - sourceCashEur),
  };
}

/**
 * The reserve reading of the tile and the draft box (B2, B5): only the plan's SOURCE accounts count,
 * never every cash-class asset. `availableNowEur` is what the draft can spend today.
 */
export function summarizeReserve(
  liquidity: PlanLiquidity,
  assetsById: Map<string, Asset>,
  deps: PlanDeps
): { sourceCashEur: number; availableNowEur: number; belowReserve: boolean } {
  const usable = computeUsableLiquidity(liquidity, assetsById, [], 0, deps);
  return {
    sourceCashEur: usable.sourceCashEur,
    availableNowEur: usable.availableNowEur,
    belowReserve: liquidity.reserveEur > 0 && usable.sourceCashEur < liquidity.reserveEur,
  };
}

// ---------------------------------------------------------------------------
// 5.5–5.6 scheduleInstallments: the ONE engine of activation, live calendar, preview and revision
// (doc/accumulo-semplice/README.md § 5.3, D-SP11)
// ---------------------------------------------------------------------------

export interface ScheduleSlot {
  index: number;
  month: MonthKey;
}

export interface ScheduleInput {
  states: PositionState[];
  /** The installments to write, in order; not necessarily consecutive. */
  slots: ScheduleSlot[];
  /** `computeAvailability`: installment index → the most that may be spent by the end of that month. */
  availability: Record<number, number>;
  /** positionId → money left over by the installments before the first slot; absent = 0. */
  carryInEur?: Record<string, number>;
}

export interface ScheduleResult {
  installments: Installment[];
  residualEur: number;
  /** positionId → what the slots mean to spend on it, carry included. */
  totals: Record<string, number>;
}

/** `n` consecutive slots from `startMonth`. */
export function consecutiveSlots(startMonth: MonthKey, months: number, firstIndex = 1): ScheduleSlot[] {
  return Array.from({ length: Math.max(0, months) }, (_, i) => ({ index: firstIndex + i, month: addMonths(startMonth, i) }));
}

/** The plan buys it: a position at 0 is only kept (D-SP29). */
export const isBought = (position: { targetPercentage: number }): boolean => position.targetPercentage > 0;

/**
 * B of § 5.3: the total the weights are measured on. Only what the plan buys counts (D-SP29): the value of an
 * instrument at weight 0 must not move the installments of the others. L comes last: added first, it moves the last
 * bits, and a tie between two shares is then broken the other way.
 */
export function planBaseEur(states: PositionState[], L: number): number {
  return states.filter(isBought).reduce((sum, s) => sum + s.currentValueEur, 0) + L;
}

/**
 * The carry each position enters with and its monthly share of the rest. The carry is set aside BEFORE the
 * rest is split: that is what keeps the calendar still when a position sits above its weight.
 */
function computeBudgets(states: PositionState[], L: number, carryInEur: Record<string, number>, months: number) {
  const priced = states.filter((s) => !s.unpriced);
  const base = planBaseEur(states, L);
  const carry: Record<string, number> = {};
  for (const s of states) {
    const deficit = Math.max(0, (s.targetPercentage / 100) * base - s.currentValueEur);
    carry[s.positionId] = s.unpriced ? 0 : Math.min(Math.max(0, carryInEur[s.positionId] ?? 0), deficit);
  }
  const carried = Object.values(carry).reduce((sum, c) => sum + c, 0);
  if (carried > L) for (const id of Object.keys(carry)) carry[id] *= L / carried;

  const rest = L - Object.values(carry).reduce((sum, c) => sum + c, 0);
  const split = splitTowardTarget(
    priced.map((s) => ({ key: s.positionId, currentValue: s.currentValueEur + carry[s.positionId], targetPercentage: s.targetPercentage })),
    rest,
    base
  );
  const monthly: Record<string, number> = {};
  const totals: Record<string, number> = {};
  for (const s of states) {
    monthly[s.positionId] = (split[s.positionId] ?? 0) / months;
    totals[s.positionId] = carry[s.positionId] + (split[s.positionId] ?? 0);
  }
  return { carry, monthly, totals };
}

/** What each position would receive over the whole plan with `L` euro and nothing carried over. */
export function computeTotalPurchases(states: PositionState[], L: number): Record<string, number> {
  return computeBudgets(states, L, {}, 1).totals;
}

export function scheduleInstallments({ states, slots, availability, carryInEur = {} }: ScheduleInput): ScheduleResult {
  const months = slots.length;
  if (months === 0) return { installments: [], residualEur: 0, totals: {} };

  const priced = states.filter((s) => !s.unpriced);
  const L = availability[slots[months - 1].index] ?? 0;
  const { carry, monthly, totals } = computeBudgets(states, L, carryInEur, months);
  const remaining: Record<string, number> = { ...totals };
  const installments: Installment[] = [];
  let spentEur = 0;

  slots.forEach((slot, position) => {
    const enteringCarry = { ...carry };
    const budgets: Record<string, number> = {};
    for (const s of priced) budgets[s.positionId] = carry[s.positionId] + monthly[s.positionId];
    const budgetEur = priced.reduce((sum, s) => sum + budgets[s.positionId], 0);
    const quantitiesAt = (scale: number): Record<string, number> =>
      Object.fromEntries(priced.map((s) => [s.positionId, Math.floor((budgets[s.positionId] * scale) / s.buyPriceEur + 1e-9)]));
    const costOf = (quantities: Record<string, number>) => priced.reduce((sum, s) => sum + quantities[s.positionId] * s.buyPriceEur, 0);

    // The cash ceiling: what the month cannot pay for goes into the carry, not away.
    const roomEur = (availability[slot.index] ?? 0) - spentEur;
    let quantities = quantitiesAt(1);
    if (costOf(quantities) > roomEur + 1e-9) quantities = quantitiesAt(Math.max(0, roomEur) / budgetEur);
    let costEur = costOf(quantities);

    if (position === months - 1) {
      // The last installment pools what is left of every budget and buys one share at a time where the gap is widest.
      let pool = Math.min(budgetEur, roomEur) - costEur;
      const gap: Record<string, number> = {};
      for (const s of priced) gap[s.positionId] = remaining[s.positionId] - quantities[s.positionId] * s.buyPriceEur;
      for (;;) {
        const [picked] = priced
          .filter((s) => gap[s.positionId] > 1e-9 && s.buyPriceEur <= pool + 1e-9)
          .sort(
            (a, b) =>
              gap[b.positionId] - gap[a.positionId] || a.buyPriceEur - b.buyPriceEur || a.positionId.localeCompare(b.positionId)
          );
        if (!picked) break;
        quantities[picked.positionId] += 1;
        gap[picked.positionId] -= picked.buyPriceEur;
        pool -= picked.buyPriceEur;
        costEur += picked.buyPriceEur;
      }
    }

    const lines: InstallmentLine[] = [];
    for (const s of priced) {
      const plannedQuantity = quantities[s.positionId];
      const plannedAmountEur = plannedQuantity * s.buyPriceEur;
      // The floor's tolerance may round a share up by a hair: what is left is then nothing, never less.
      carry[s.positionId] = Math.max(0, budgets[s.positionId] - plannedAmountEur);
      remaining[s.positionId] -= plannedAmountEur;
      if (plannedQuantity > 0) {
        lines.push({ positionId: s.positionId, assetId: s.buyAssetId, plannedQuantity, priceEurAtPlan: s.buyPriceEur, plannedAmountEur, status: 'planned' });
      }
    }
    spentEur += costEur;
    installments.push({ index: slot.index, month: slot.month, lines, carryInEur: enteringCarry });
  });

  return { installments, residualEur: Math.max(0, L - spentEur), totals };
}

// ---------------------------------------------------------------------------
// RP4 the inputs of a revision («Rivedi il piano», D-A3; `buildRevisedPlan` is in accumulationLivePlan.ts)
// ---------------------------------------------------------------------------

export interface PlanRevisionInput {
  monthlyInflowEur: number;
  reserveEur: number;
  remainingMonths: number;
  positions: PlanPosition[];
  /** The NEW disposals only (they fall in the first revised month); the plan's existing ones stay. */
  disposals: PlanDisposal[];
  /** AL11: the source accounts, editable in a revision; absent = the plan's own. */
  sourceCashAssetIds?: string[];
  /** AL11: saved sales not yet executed that the revision takes off (by instrument). */
  removedDisposalAssetIds?: string[];
  /** AL11: saved sales not yet executed moved to another installment (≥ the first revised one), by instrument. */
  movedDisposalMonthIndexes?: Record<string, number>;
}

/** A saved sale a revision can still change: not executed, not skipped, not linked to a ledger sale. */
export function isOpenSavedDisposal(disposal: PlanDisposal): boolean {
  return disposal.status === 'planned' && (disposal.transactionIds?.length ?? 0) === 0;
}

/**
 * AL11: what a revision's sales list says about the plan's saved sales. `draftDisposals` is the list the
 * editor holds (the saved open sales it started from, with the reader's changes, and the new ones).
 * A saved open sale missing from it is removed; one whose shares changed is removed and re-entered as
 * a new sale; one that stays may carry another `monthIndex` (moved). Executed or linked sales never move.
 */
export function diffRevisionDisposals(
  plan: Pick<AccumulationPlan, 'disposals'>,
  draftDisposals: PlanDisposal[]
): { newDisposals: PlanDisposal[]; removedDisposalAssetIds: string[]; movedDisposalMonthIndexes: Record<string, number> } {
  const open = new Map(plan.disposals.filter(isOpenSavedDisposal).map((disposal) => [disposal.assetId, disposal]));
  const closedIds = new Set(plan.disposals.filter((disposal) => !isOpenSavedDisposal(disposal)).map((disposal) => disposal.assetId));
  const newDisposals: PlanDisposal[] = [];
  const removed: string[] = [];
  const moved: Record<string, number> = {};
  for (const disposal of draftDisposals) {
    if (closedIds.has(disposal.assetId)) continue;
    const saved = open.get(disposal.assetId);
    if (!saved) {
      newDisposals.push(disposal);
    } else if (saved.quantity !== disposal.quantity) {
      removed.push(saved.assetId);
      newDisposals.push(disposal);
    } else if ((disposal.monthIndex ?? 1) !== (saved.monthIndex ?? 1)) {
      moved[saved.assetId] = disposal.monthIndex ?? 1;
    }
  }
  for (const saved of open.values()) {
    if (!draftDisposals.some((disposal) => disposal.assetId === saved.assetId)) removed.push(saved.assetId);
  }
  return { newDisposals, removedDisposalAssetIds: removed, movedDisposalMonthIndexes: moved };
}

/** No line executed, skipped or linked: the calculation may still rewrite it (§ 5.1). */
export function isIntactInstallment(installment: Installment): boolean {
  return !installment.lines.some((line) => line.status !== 'planned' || (line.transactionIds?.length ?? 0) > 0);
}

/**
 * D-SP19: the installments that follow today's prices — intact AND not before the current month, consecutive
 * or not. Past ones are late as they were saved, worked ones are history. None once the plan's last month
 * is over. `currentIndex` is `monthIndexOf(plan, today)`; before the start it counts as the first month.
 */
export function selectRewritableInstallments(plan: Pick<AccumulationPlan, 'installments' | 'months'>, currentIndex: number): Installment[] {
  if (currentIndex > plan.months) return [];
  return plan.installments.filter((installment) => installment.index >= Math.max(1, currentIndex) && isIntactInstallment(installment));
}

// ---------------------------------------------------------------------------
// 5.8 projectPlanOutcome
// ---------------------------------------------------------------------------

export interface PositionOutcome {
  positionId: string;
  label: string;
  targetPercentage: number;
  finalValueEur: number;
  finalWeightPct: number | null; // share of what the plan buys (D-SP30); null at weight 0
  driftPp: number | null;        // finalWeightPct − targetPercentage
}

export interface PlanOutcome {
  positions: PositionOutcome[];
  /** The position furthest from its weight, with the sign of its own drift; null when none is off. */
  maxDrift: { label: string; driftPp: number } | null;
  meanAbsDriftPp: number;
  residualEur: number;
  implicitClassPct: Partial<Record<AssetClass, number>>; // notional / final market total × 100, weight-0 positions included
  leverageRatio: number;                                  // Σ notional / Σ market
}

/**
 * What a line still to do costs: its shares at TODAY's price, the saved amount only without a price. The one
 * reading of the calendar, the outcome and the trajectory (doc/accumulo-semplice § 5.2).
 */
export function amountToday(line: InstallmentLine, asset: Asset | undefined, priceOf: PlanDeps['priceOf']): number {
  const price = asset ? priceOf(asset) : 0;
  return price > 0 ? line.plannedQuantity * price : line.plannedAmountEur;
}

/**
 * Where the plan leaves the positions: `states` hold what is owned today less the sales still to do (`disposals`, the
 * list they were resolved with), so only the lines still to do are added.
 *
 * Two totals (D-SP30): an instrument's weight is a share of what the plan BUYS, the classes and the leverage are the
 * whole portfolio's (`portfolioPositions`), which is why `assetsById` must hold every asset.
 */
export function projectPlanOutcome(
  states: PositionState[],
  installments: Installment[],
  residualEur: number,
  assetsById: Map<string, Asset>,
  positions: PlanPosition[],
  disposals: PlanDisposal[],
  deps: PlanDeps
): PlanOutcome {
  const purchasedByPosition: Record<string, number> = {};
  const purchasedByAsset: Record<string, number> = {};
  for (const line of installments.flatMap((installment) => installment.lines)) {
    if (line.status !== 'planned') continue;
    const amountEur = amountToday(line, assetsById.get(line.assetId), deps.priceOf);
    const owner = positionOfLine(positions, line);
    if (owner) purchasedByPosition[owner.id] = (purchasedByPosition[owner.id] ?? 0) + amountEur;
    purchasedByAsset[line.assetId] = (purchasedByAsset[line.assetId] ?? 0) + amountEur;
  }

  const finalValueOf = (s: PositionState) => s.currentValueEur + (purchasedByPosition[s.positionId] ?? 0);
  const boughtTotalEur = states.reduce((sum, s) => (isBought(s) ? sum + finalValueOf(s) : sum), 0);
  const outcomePositions = states.map((s): PositionOutcome => {
    const finalValueEur = finalValueOf(s);
    const finalWeightPct = !isBought(s) ? null : boughtTotalEur > 0 ? (finalValueEur / boughtTotalEur) * 100 : 0;
    return {
      positionId: s.positionId,
      label: s.label,
      targetPercentage: s.targetPercentage,
      finalValueEur,
      finalWeightPct,
      driftPp: finalWeightPct === null ? null : finalWeightPct - s.targetPercentage,
    };
  });

  const drifts = outcomePositions.flatMap(({ label, driftPp }) => (driftPp === null ? [] : [{ label, driftPp }]));
  let maxDrift: PlanOutcome['maxDrift'] = null;
  for (const drift of drifts) if (Math.abs(drift.driftPp) > Math.abs(maxDrift?.driftPp ?? 0)) maxDrift = drift;

  const implicitNotionalByClass: Partial<Record<AssetClass, number>> = {};
  const pendingSale = sharesToSell(disposals);
  let totalNotional = 0;
  let totalMarket = 0;
  for (const memberId of portfolioPositions({ positions, disposals }, [...assetsById.values()], deps).flatMap((position) => position.memberAssetIds)) {
    const member = assetsById.get(memberId);
    if (!member) continue;
    const marketEur = valueAfterSales(member, pendingSale, deps) + (purchasedByAsset[memberId] ?? 0);
    totalMarket += marketEur;
    for (const [assetClass, perEuro] of Object.entries(exposurePerEuro(member)) as Array<[AssetClass, number]>) {
      implicitNotionalByClass[assetClass] = (implicitNotionalByClass[assetClass] ?? 0) + marketEur * perEuro;
      totalNotional += marketEur * perEuro;
    }
  }

  const implicitClassPct: Partial<Record<AssetClass, number>> = {};
  for (const [assetClass, notional] of Object.entries(implicitNotionalByClass) as Array<[AssetClass, number]>) {
    implicitClassPct[assetClass] = totalMarket > 0 ? (notional / totalMarket) * 100 : 0;
  }

  return {
    positions: outcomePositions,
    maxDrift,
    meanAbsDriftPp: drifts.length > 0 ? drifts.reduce((sum, { driftPp }) => sum + Math.abs(driftPp), 0) / drifts.length : 0,
    residualEur,
    implicitClassPct,
    leverageRatio: totalMarket > 0 ? totalNotional / totalMarket : 1,
  };
}

/** The instruments a plan must account for: tradable, not a cash account, with a value today. */
export function heldTradables(allAssets: Asset[], deps: PlanDeps): Asset[] {
  return allAssets.filter((asset) => asset.assetClass !== 'cash' && resolveAllocationRole(asset) === 'tradable' && deps.valueOf(asset) > 0);
}

/** Every held instrument has a place: one nobody weighed stays at 0, which neither buys nor sells it (§ 5.5). */
export function withHeld(positions: PlanPosition[], allAssets: Asset[], deps: PlanDeps, newId: (asset: Asset) => string): PlanPosition[] {
  const covered = new Set(positions.flatMap((position) => position.memberAssetIds));
  const missing = heldTradables(allAssets, deps).filter((asset) => !covered.has(asset.id));
  return [
    ...positions,
    ...missing.map((asset) => ({ id: newId(asset), label: asset.name, targetPercentage: 0, memberAssetIds: [asset.id], buyAssetId: asset.id })),
  ];
}

/**
 * The portfolio at the plan's end: its positions and the held instruments it does not know, less those it sells whole.
 * The role is today's, not the one an instrument had when it entered the plan: an excluded one is out, and one the
 * plan does not buy counts only while tradable, the rule `withHeld` adds it by.
 */
export function portfolioPositions(plan: Pick<AccumulationPlan, 'positions' | 'disposals'>, allAssets: Asset[], deps: PlanDeps): PlanPosition[] {
  const soldWhole = new Set(plan.disposals.filter((d) => d.status === 'planned' && d.quantity === undefined).map((d) => d.assetId));
  const roleOf = new Map(allAssets.map((asset) => [asset.id, resolveAllocationRole(asset)]));
  const inside = plan.positions.flatMap((position): PlanPosition[] => {
    const memberAssetIds = position.memberAssetIds.filter((id) => {
      const role = roleOf.get(id);
      return role !== 'excluded' && (role !== 'frozen' || isBought(position));
    });
    if (memberAssetIds.length === 0) return [];
    if (memberAssetIds.length === position.memberAssetIds.length) return [position];
    return [{ ...position, memberAssetIds, buyAssetId: memberAssetIds.includes(position.buyAssetId) ? position.buyAssetId : memberAssetIds[0] }];
  });
  return withHeld(inside, allAssets.filter((asset) => !soldWhole.has(asset.id)), deps, (asset) => asset.id);
}

/**
 * What each instrument weighs in the WHOLE portfolio at the end of the plan (D-SP30): the objectives' reading, which
 * must not change when a held instrument enters the plan at weight 0.
 */
export function projectPortfolioWeights(
  plan: Pick<AccumulationPlan, 'positions' | 'disposals' | 'installments'>,
  allAssets: Asset[],
  deps: PlanDeps
): { positions: PlanPosition[]; weightsPctByKey: Record<string, number>; baseEur: number } {
  const assetsById = new Map(allAssets.map((asset) => [asset.id, asset]));
  const positions = portfolioPositions(plan, allAssets, deps);
  const states = resolvePositionStates(positions, assetsById, deps, plan.disposals);
  // The purchases of an instrument that is out leave with it: a group that stays keeps its id, and would take them.
  const inside = new Set(positions.flatMap((position) => position.memberAssetIds));
  const installments = plan.installments.map((i) => ({ ...i, lines: i.lines.filter((line) => inside.has(line.assetId)) }));
  const outcome = projectPlanOutcome(states, installments, 0, assetsById, positions, plan.disposals, deps);
  const baseEur = outcome.positions.reduce((sum, position) => sum + position.finalValueEur, 0);
  return {
    positions,
    baseEur,
    weightsPctByKey: Object.fromEntries(outcome.positions.map((p) => [p.positionId, baseEur > 0 ? (p.finalValueEur / baseEur) * 100 : 0])),
  };
}

// ---------------------------------------------------------------------------
// 5.9 projectClassTrajectory (D11)
// ---------------------------------------------------------------------------

export type AllocationCompare = (assets: Asset[], targets: AssetAllocationTarget | null) => AllocationResult;

export interface ClassTrajectoryPoint {
  index: number;                 // 0..N
  month: MonthKey | 'baseline';
  source: 'measured' | 'projected';
  measuredAt?: Date;
  byClass: Partial<Record<AssetClass, {
    currentPct: number;          // notional % on the market base, as Allocazione shows it
    targetPct: number;           // EFFECTIVE target % (from AllocationResult.byAssetClass)
    driftPp: number;             // currentPct − targetPct
    outOfBand: boolean;          // !isWithinBand(driftPp, bandForTarget(band, targetPct))
  }>>;
}

/**
 * Effective target % for a MEASURED point (no live `compare()` call to read it from — see
 * `classPointFromEntries` below for the projected branch, which reads the target straight off its
 * own `compare()` result instead). Mirrors `compareAllocations`' own fixed-cash-amount scaling
 * (`assetAllocationService.ts` `toLegacyAllocationResult`, lines ~838-864): with a fixed-amount
 * cash target, the reserved € is carved out of the market base BEFORE every other class's target
 * applies, so a non-cash class's effective target is its raw config % scaled by
 * `(marketBaseEur − fixedAmount) / marketBaseEur` — not just cash. Every percentage here is scaled
 * to THIS point's own `marketBaseEur`, never the baseline's (PR #4 review, rilievo 1): the raw
 * config in `targets` never changes point to point, but the scaling factor does whenever the
 * market base does.
 */
export function resolveTargetPct(
  assetClass: AssetClass,
  targets: AssetAllocationTarget,
  marketBaseEur: number
): number {
  if (marketBaseEur <= 0) return 0;
  const rawTargetPercentage = targets[assetClass]?.targetPercentage ?? 0;
  const useCashFixedAmount = targets.cash?.useFixedAmount ?? false;
  if (assetClass === 'cash' && useCashFixedAmount) {
    return ((targets.cash?.fixedAmount ?? 0) / marketBaseEur) * 100;
  }
  if (!useCashFixedAmount) return rawTargetPercentage;
  const fixedAmount = targets.cash?.fixedAmount ?? 0;
  const targetBase = Math.max(0, marketBaseEur - fixedAmount);
  return rawTargetPercentage * (targetBase / marketBaseEur);
}

function classPointFromEntries(
  index: number,
  month: MonthKey | 'baseline',
  source: 'measured' | 'projected',
  measuredAt: Date | undefined,
  entries: Array<[string, number]>,
  currentPctOf: (notionalOrValue: number) => number,
  targetPctOf: (assetClass: AssetClass) => number,
  band: RebalanceBand
): ClassTrajectoryPoint {
  const byClass: ClassTrajectoryPoint['byClass'] = {};
  for (const [key, value] of entries) {
    const assetClass = key as AssetClass;
    const currentPct = currentPctOf(value);
    const targetPct = targetPctOf(assetClass);
    const driftPp = currentPct - targetPct;
    byClass[assetClass] = {
      currentPct,
      targetPct,
      driftPp,
      outOfBand: !isWithinBand(driftPp, bandForTarget(band, targetPct)),
    };
  }
  return { index, month, source, measuredAt, byClass };
}

/**
 * Clone `allAssets`, projecting the effect of the plan through calendar month `index`: not-yet-
 * executed buys/disposals move quantities as before, and — since PR #4's review, rilievo 2 — the
 * plan's own cash moves too, instead of sitting untouched while the buy side grows the market base
 * out of nowhere. `cassa(m) = cassa di oggi − Σ acquisti da fare fino a m + E × mesi dopo quello corrente
 * + Σ ricavi delle vendite da fare fino a m` (doc/accumulo-semplice/README.md § 5.2–5.3), split pro-rata over the LIVE balances of
 * `liquidity.sourceCashAssetIds` — never over the user's `allocationRole`: an `excluded` source
 * account is dropped by `compare()`'s market base regardless of its projected balance, so moving it
 * here changes nothing about the trajectory (verified). An `executed` line/disposal is left out on
 * both the quantity and the cash side, same as before: its real ledger trade already moved both the
 * position and the cash account it settled from.
 */
const PROJECTION_DEPS: PlanDeps = {
  valueOf: (asset) => asset.quantity * unitPriceEur(asset),
  priceOf: (asset) => unitPriceEur(asset),
};

function buildProjectedAssets(
  allAssets: Asset[],
  installments: Installment[],
  disposals: PlanDisposal[],
  liquidity: PlanLiquidity,
  index: number,
  currentIndex: number
): Asset[] {
  const clonesById = new Map<string, Asset>();
  for (const asset of allAssets) clonesById.set(asset.id, { ...asset });

  let spentEur = 0;
  for (const installment of installments) {
    if (installment.index > index) continue;
    for (const line of installment.lines) {
      if (line.status !== 'planned') continue;
      const clone = clonesById.get(line.assetId);
      // The price is the clone's own, the one its shares are valued at: nothing is created by buying.
      spentEur += amountToday(line, clone, PROJECTION_DEPS.priceOf);
      if (clone) clone.quantity = clone.quantity + line.plannedQuantity;
    }
  }

  let proceedsEur = 0;
  for (const disposal of disposals) {
    if (disposal.status !== 'planned') continue;
    if (index < (disposal.monthIndex ?? 1)) continue;
    const clone = clonesById.get(disposal.assetId);
    // D-A9: today's proceeds, read before the sale takes the shares off the clone.
    proceedsEur += clone ? proceedsOfDisposal(disposal, clone, PROJECTION_DEPS) : disposal.estimatedProceedsEur;
    // RP2: a partial sale takes `quantity` shares away, a total one zeroes the position.
    if (clone) clone.quantity = disposal.quantity === undefined ? 0 : Math.max(0, clone.quantity - disposal.quantity);
  }

  // D-SP16: the current month's inflow is already in the balance, or it has not arrived.
  const inflowEur = liquidity.monthlyInflowEur * Math.max(0, index - Math.max(1, currentIndex));
  const cashDeltaEur = inflowEur + proceedsEur - spentEur;

  if (cashDeltaEur !== 0) {
    const sourceCashClones = liquidity.sourceCashAssetIds
      .map((id) => clonesById.get(id))
      .filter((asset): asset is Asset => !!asset);
    const totalSourceCashEur = sourceCashClones.reduce(
      (sum, asset) => sum + asset.quantity * unitPriceEur(asset),
      0
    );
    for (const clone of sourceCashClones) {
      const currentValueEur = clone.quantity * unitPriceEur(clone);
      // Weight by the live balance when there is one to weight by; an even split only when every
      // source account happens to be at zero (never silently dropping the delta).
      const share = totalSourceCashEur > 0 ? currentValueEur / totalSourceCashEur : 1 / sourceCashClones.length;
      const price = unitPriceEur(clone);
      if (price > 0) clone.quantity = clone.quantity + (cashDeltaEur * share) / price;
    }
  }

  return Array.from(clonesById.values());
}

export function projectClassTrajectory(input: {
  plan: AccumulationPlan;                       // active or draft preview
  allAssets: Asset[];                           // the page's full asset list
  installments: Installment[];                  // plan.installments, or the draft preview schedule
  targets: AssetAllocationTarget;               // the page's EFFECTIVE targets
  band: RebalanceBand;                          // the page's current band
  compare: AllocationCompare;                   // compareAllocations, injected
  currentIndex: number;                         // 0 for a draft; the open installment for active
}): ClassTrajectoryPoint[] {
  const { plan, allAssets, installments, targets, band, compare, currentIndex } = input;

  const points: ClassTrajectoryPoint[] = [];

  for (let index = 0; index <= plan.months; index++) {
    const month: MonthKey | 'baseline' = index === 0 ? 'baseline' : addMonths(plan.startMonth, index - 1);

    if (index < currentIndex) {
      const measurement: ClassMeasurement | undefined =
        index === 0 ? plan.baseline?.measurement : installments.find((i) => i.index === index)?.measurement;
      if (measurement) {
        points.push(
          classPointFromEntries(
            index,
            month,
            'measured',
            measurement.measuredAt,
            Object.entries(measurement.classNotionalEur) as Array<[string, number]>,
            (notional) => (measurement.marketBaseEur > 0 ? (notional / measurement.marketBaseEur) * 100 : 0),
            (assetClass) => resolveTargetPct(assetClass, targets, measurement.marketBaseEur),
            band
          )
        );
        continue;
      }
    }

    const projectedAssets = buildProjectedAssets(allAssets, installments, plan.disposals, plan.liquidity, index, currentIndex);
    const allocation = compare(projectedAssets, targets);
    points.push(
      classPointFromEntries(
        index,
        month,
        'projected',
        undefined,
        Object.entries(allocation.byAssetClass).map(([k, d]) => [k, d.currentPercentage]),
        (pct) => pct,
        (assetClass) => allocation.byAssetClass[assetClass]?.targetPercentage ?? 0,
        band
      )
    );
  }

  return points;
}

/** «Oggi» (§ 5.6): the classes on today's portfolio, never the estimate at the end of the current month. */
export function readTodayClasses(
  allAssets: Asset[], targets: AssetAllocationTarget, band: RebalanceBand, compare: AllocationCompare
): ClassTrajectoryPoint['byClass'] {
  const { byAssetClass } = compare(allAssets, targets);
  return classPointFromEntries(
    0, 'baseline', 'projected', undefined,
    Object.entries(byAssetClass).map(([k, d]) => [k, d.currentPercentage]),
    (pct) => pct,
    (assetClass) => byAssetClass[assetClass]?.targetPercentage ?? 0,
    band
  ).byClass;
}

/** Below this share (pp) a class counts as empty on the strip — rounding noise, never a position. */
const DORMANT_CLASS_EPSILON_PP = 0.05;

/** One class of «Dove porta il piano»: today's portfolio, the end of the plan, and the band it is judged on there. */
export interface ClassStripRow {
  assetClass: AssetClass;
  /** On today's portfolio (`readTodayClasses`), never the estimate at the end of the current month (§ 5.6). */
  currentPct: number;
  /** The class's share at the plan's last point (the end of the plan). */
  finalPct: number;
  /** The effective target and band at the end of the plan: what `endState` is read against. */
  targetPct: number;
  /** It is in the count (`classesWithTarget`); else it is only named. */
  counted: boolean;
  bandPp: number;
  endState: ClassBandState;
  currentDriftPp: number;
  outOfBandNow: boolean;
  /** First month, the current one included, from which the class stays in band to the end (D-SP15); only when it is out of it now. */
  reentryMonth?: MonthKey | 'baseline';
}

/**
 * The point before the month we are in: what `findLastingReentry` starts after. Once the plan's months are over it
 * is the last one, so that nothing is ahead: a month gone by is no reentry to wait for.
 */
export function lastIndexBeforeNow(trajectory: ClassTrajectoryPoint[], currentIndex: number): number {
  const lastIndex = trajectory[trajectory.length - 1]?.index ?? 0;
  return currentIndex > lastIndex ? lastIndex : Math.max(currentIndex, 1) - 1;
}

/** D-SP15: the first point after `afterIndex` from which the class stays in band to the end of the plan. */
export function findLastingReentry(trajectory: ClassTrajectoryPoint[], assetClass: AssetClass, afterIndex: number): ClassTrajectoryPoint | undefined {
  let reentry: ClassTrajectoryPoint | undefined;
  for (let i = trajectory.length - 1; i >= 0 && trajectory[i].index > afterIndex; i--) {
    const data = trajectory[i].byClass[assetClass];
    if (!data || data.outOfBand) break;
    reentry = trajectory[i];
  }
  return reentry;
}

/**
 * The same trajectory read on another band: the projection depends on prices and purchases only, so a trial band
 * never projects it twice.
 */
export function rebandPoint(point: ClassTrajectoryPoint, band: RebalanceBand): ClassTrajectoryPoint {
  const byClass: ClassTrajectoryPoint['byClass'] = {};
  for (const [key, entry] of Object.entries(point.byClass)) {
    if (entry) byClass[key as AssetClass] = { ...entry, outOfBand: !isWithinBand(entry.driftPp, bandForTarget(band, entry.targetPct)) };
  }
  return { ...point, byClass };
}

/**
 * `N` of § 5.6: the classes with a target in ANY of the points a page compares (today, the plan's end, the model's end).
 * Built once per comparison: under a fixed cash target a class can gain or lose its own between two of them (D-SP37).
 */
export function classesWithTarget(...points: (ClassTrajectoryPoint['byClass'] | undefined)[]): string[] {
  const withTarget = points.flatMap((byClass) => Object.keys(byClass ?? {}).filter((key) => (byClass![key as AssetClass]?.targetPct ?? 0) > 0));
  return [...new Set(withTarget)];
}

/** `P` of § 5.6: how many of the `counted` classes (`classesWithTarget`) are in band at `point`. One with nothing there is. */
export function countInBand(point: Pick<ClassTrajectoryPoint, 'byClass'>, counted: readonly string[]): { inBand: number; total: number } {
  return { inBand: counted.filter((key) => !point.byClass[key as AssetClass]?.outOfBand).length, total: counted.length };
}

const EMPTY_CLASS = { currentPct: 0, targetPct: 0, driftPp: 0, outOfBand: false };

/**
 * One row per class: `today` (`readTodayClasses`) against the trajectory's last point. A DORMANT class — no share
 * today, no target and none at the end of the plan — is dropped: it exists only because the target document carries
 * a 0% entry, and «Immobili 0,0% · target 0,0%» is a verdict on a void (the same rule as Per classe's
 * `isDormantClass`, doc/guide/allocazione.md). Rows keep the trajectory's class order.
 */
export function selectClassStripRows(
  trajectory: ClassTrajectoryPoint[], today: ClassTrajectoryPoint['byClass'], currentIndex: number, band: RebalanceBand, countedClasses: readonly string[]
): ClassStripRow[] {
  const end = trajectory[trajectory.length - 1];
  if (!end) return [];
  const classes = new Set([...Object.keys(end.byClass), ...Object.keys(today)] as AssetClass[]);

  const rows: ClassStripRow[] = [];
  for (const assetClass of classes) {
    const now = today[assetClass] ?? EMPTY_CLASS;
    const final = end.byClass[assetClass] ?? EMPTY_CLASS;
    const isDormant = [now.currentPct, now.targetPct, final.currentPct, final.targetPct].every((pct) => Math.abs(pct) < DORMANT_CLASS_EPSILON_PP);
    const counted = countedClasses.includes(assetClass);
    if (isDormant && !counted) continue;

    rows.push({
      assetClass,
      currentPct: now.currentPct,
      finalPct: final.currentPct,
      targetPct: final.targetPct,
      counted,
      bandPp: bandForTarget(band, final.targetPct),
      endState: classBandState({ difference: final.driftPp, targetPercentage: final.targetPct }, band),
      currentDriftPp: now.driftPp,
      outOfBandNow: now.outOfBand,
      reentryMonth: now.outOfBand ? findLastingReentry(trajectory, assetClass, lastIndexBeforeNow(trajectory, currentIndex))?.month : undefined,
    });
  }
  return rows;
}

// ---------------------------------------------------------------------------
// 5.10 buildClassMeasurement
// ---------------------------------------------------------------------------

export function buildClassMeasurement(result: AllocationResult, measuredAt: Date): ClassMeasurement {
  const classNotionalEur: Partial<Record<AssetClass, number>> = {};
  for (const [assetClass, data] of Object.entries(result.byAssetClass)) {
    classNotionalEur[assetClass as AssetClass] = data.currentValue;
  }
  return { measuredAt, classNotionalEur, marketBaseEur: result.marketValue };
}

// ---------------------------------------------------------------------------
// 5.11 buildDraftPreview
// ---------------------------------------------------------------------------

export interface DraftPreview {
  liquidity: UsableLiquidity;
  totals: Record<string, number>;
  schedule: ScheduleResult;
  outcome: PlanOutcome;
  trajectory: ClassTrajectoryPoint[];
  unpricedPositionIds: string[];
  /** The positions `liquidity.L` is split on: the lines already owed count as bought. */
  states: PositionState[];
  /** The positions as they are today: what «Oggi» prints. */
  todayStates: PositionState[];
}

export function buildDraftPreview(input: {
  draft: AccumulationPlanDraft;
  allAssets: Asset[];
  targets: AssetAllocationTarget;
  band: RebalanceBand;
  compare: AllocationCompare;
  deps: PlanDeps;
}): DraftPreview {
  const { draft, allAssets, targets, band, compare, deps } = input;
  const assetsById = new Map(allAssets.map((asset) => [asset.id, asset]));

  // Live, not the draft's own stored figure — a disposal's proceeds track the CURRENT market value.
  const liveDisposals: PlanDisposal[] = draft.disposals.map((disposal) => {
    const asset = assetsById.get(disposal.assetId);
    return { ...disposal, estimatedProceedsEur: proceedsOfDisposal(disposal, asset, deps) };
  });

  const states = resolvePositionStates(draft.positions, assetsById, deps, liveDisposals);
  const liquidity = computeUsableLiquidity(draft.liquidity, assetsById, liveDisposals, draft.months, deps);
  const schedule = scheduleInstallments({
    states,
    slots: consecutiveSlots(draft.startMonth, draft.months),
    availability: computeAvailability({
      sourceCashEur: liquidity.sourceCashEur, liquidity: draft.liquidity, disposals: liveDisposals, committed: [], assetsById, deps,
      currentIndex: 1, lastIndex: draft.months,
    }),
  });
  const { totals } = schedule;
  const outcome = projectPlanOutcome(
    states,
    schedule.installments,
    schedule.residualEur,
    assetsById,
    draft.positions,
    liveDisposals,
    deps
  );

  const draftPlan: AccumulationPlan = {
    id: 'draft-preview',
    userId: '',
    name: draft.name,
    status: 'draft',
    startMonth: draft.startMonth,
    months: draft.months,
    liquidity: draft.liquidity,
    positions: draft.positions,
    disposals: liveDisposals,
    installments: schedule.installments,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  };

  const trajectory = projectClassTrajectory({
    plan: draftPlan,
    allAssets,
    installments: schedule.installments,
    targets,
    band,
    compare,
    currentIndex: 0,
  });

  return {
    liquidity,
    totals,
    schedule,
    outcome,
    trajectory,
    unpricedPositionIds: states.filter((s) => s.unpriced).map((s) => s.positionId),
    states,
    todayStates: states,
  };
}

// Re-exported so a caller of this module never needs to import unitPriceEur from costBasisEur
// separately for a `PlanDeps.priceOf` implementation.
export { unitPriceEur };

// ---------------------------------------------------------------------------
// §4.4 — the weight optimizer's standalone tool (doc/weight-optimizer-ate.md §4, Allocazione's
// `IdealCompositionDialog`): converts its proposed weights into freshly-seeded PAC positions,
// the same shape `seedPositionsFromAssets` builds in `AccumulationPlanDialog.tsx` — one position
// per single instrument, target = the proposed weight. `generateId` is injected (never
// `crypto.randomUUID()` called inline) so the conversion stays deterministic under test.
// ---------------------------------------------------------------------------

/**
 * RP2: the sales «Con vendite mirate» chose, as the PAC's disposals. A candidate brought to weight 0
 * is sold whole (outside the plan); one that stays in the plan sells `floor(€ / price)` shares, never
 * all of them (a total sale of a position is refused by the schema), and nothing when that is 0.
 */
export function seedDisposalsFromSale(
  sold: Array<{ key: string; soldEur: number }>,
  keptKeys: Set<string>,
  assetsById: Map<string, Asset>,
  deps: PlanDeps
): PlanDisposal[] {
  const disposals: PlanDisposal[] = [];
  for (const { key, soldEur } of sold) {
    const asset = assetsById.get(key);
    if (!asset || soldEur <= 0) continue;
    const price = deps.priceOf(asset);
    if (!keptKeys.has(key)) {
      disposals.push({ assetId: key, estimatedProceedsEur: deps.valueOf(asset), status: 'planned' });
      continue;
    }
    if (price <= 0) continue;
    const quantity = Math.min(Math.floor(soldEur / price + 1e-9), Math.ceil(asset.quantity) - 1);
    if (quantity <= 0) continue;
    disposals.push({ assetId: key, quantity, estimatedProceedsEur: quantity * price, status: 'planned' });
  }
  return disposals;
}

export function weightsToSeedPositions(
  weights: Array<{ key: string; label: string; proposedPct: number; /** AL16: a group's members, the buyer (`key`) included. */ memberAssetIds?: string[] }>,
  generateId: () => string = () => crypto.randomUUID()
): PlanPosition[] {
  return weights.map((w) => ({
    id: generateId(),
    label: w.label,
    targetPercentage: w.proposedPct,
    memberAssetIds: w.memberAssetIds && w.memberAssetIds.length > 1 ? orderGroupMembers({ memberAssetIds: w.memberAssetIds, buyAssetId: w.key }) : [w.key],
    buyAssetId: w.key,
  }));
}

// ---------------------------------------------------------------------------
// RP1 «Parti da» — where the Target step's weights come from
// ---------------------------------------------------------------------------

/** Today's market weights (%) among `assets`: two decimals, Σ = 100 (the rounding remainder goes to the largest). */
export function marketWeights(assets: Asset[], deps: PlanDeps): Record<string, number> {
  const values = assets.map((asset) => ({ id: asset.id, value: Math.max(0, deps.valueOf(asset)) }));
  const total = values.reduce((sum, v) => sum + v.value, 0);
  const weights: Record<string, number> = {};
  if (total <= 0) return weights;
  let largest = values[0];
  let allocated = 0;
  for (const { id, value } of values) {
    const pct = Math.round((value / total) * 10000) / 100;
    weights[id] = pct;
    allocated += pct;
    if (value > largest.value) largest = { id, value };
  }
  weights[largest.id] = Math.round((weights[largest.id] + (100 - allocated)) * 100) / 100;
  return weights;
}

/**
 * Sets the positions' target weights from a per-instrument map (the model portfolio, today's market
 * weights): a position takes the sum of its members' weights (none = 0); an instrument of the map
 * that no position holds and that is not being sold becomes a new single-instrument position.
 */
export function applyWeightsToPositions(
  positions: PlanPosition[],
  weightsByAssetId: Record<string, number>,
  soldAssetIds: Set<string>,
  labelOf: (assetId: string) => string,
  generateId: () => string = () => crypto.randomUUID()
): PlanPosition[] {
  const covered = new Set(positions.flatMap((position) => position.memberAssetIds));
  const updated = positions.map((position) => ({
    ...position,
    targetPercentage: position.memberAssetIds.reduce((sum, id) => sum + (weightsByAssetId[id] ?? 0), 0),
  }));
  const added: PlanPosition[] = Object.entries(weightsByAssetId)
    .filter(([assetId, pct]) => pct > 0 && !covered.has(assetId) && !soldAssetIds.has(assetId))
    .map(([assetId, pct]) => ({
      id: generateId(),
      label: labelOf(assetId),
      targetPercentage: pct,
      memberAssetIds: [assetId],
      buyAssetId: assetId,
    }));
  return [...updated, ...added];
}

/**
 * AL16 — the model portfolio onto the positions: its groups of equivalent instruments become ONE
 * position that buys the group's buyer (a position keeps its id when it already was that group), then
 * the weights (`applyWeightsToPositions`). A group whose members sit in a position that reaches outside
 * the group is left to the per-instrument weights: it never splits a position the user built.
 */
export function applyModelToPositions(
  positions: PlanPosition[],
  model: ModelPortfolio,
  soldAssetIds: Set<string>,
  labelOf: (assetId: string) => string,
  generateId: () => string = () => crypto.randomUUID()
): PlanPosition[] {
  let next = positions;
  for (const group of modelGroups(model.weights)) {
    const members = new Set(group.memberAssetIds);
    const overlapping = next.filter((position) => position.memberAssetIds.some((id) => members.has(id)));
    if (overlapping.length === 0 || overlapping.some((position) => position.memberAssetIds.some((id) => !members.has(id)))) continue;
    const first = next.indexOf(overlapping[0]);
    const kept = overlapping.find((position) => position.buyAssetId === group.buyAssetId);
    const grouped: PlanPosition = {
      id: kept?.id ?? generateId(),
      label: kept?.label ?? labelOf(group.buyAssetId),
      targetPercentage: 0,
      memberAssetIds: orderGroupMembers({ memberAssetIds: group.memberAssetIds, buyAssetId: group.buyAssetId }),
      buyAssetId: group.buyAssetId,
    };
    next = next.flatMap((position, index) => (index === first ? [grouped] : overlapping.includes(position) ? [] : [position]));
  }
  return applyWeightsToPositions(next, modelWeightMap(model), soldAssetIds, labelOf, generateId);
}

/** The model portfolio as a per-instrument weight map (candidates at 0 are left out). */
export function modelWeightMap(model: ModelPortfolio): Record<string, number> {
  const map: Record<string, number> = {};
  for (const weight of model.weights) if (weight.targetPercentage > 0) map[weight.assetId] = weight.targetPercentage;
  return map;
}

/**
 * The members of a position with the one that BUYS first. A group's head is the instrument that
 * receives the purchases (`buyAssetId`), never the first of the list: the target step shows the
 * figures (today's weight, target, to buy, shares at ITS price) on the head row.
 * A `buyAssetId` that is not a member leaves the order as it was.
 */
export function orderGroupMembers(position: Pick<PlanPosition, 'memberAssetIds' | 'buyAssetId'>): string[] {
  const { memberAssetIds, buyAssetId } = position;
  if (!memberAssetIds.includes(buyAssetId)) return [...memberAssetIds];
  return [buyAssetId, ...memberAssetIds.filter((id) => id !== buyAssetId)];
}

/**
 * AL8: a group back into one position per instrument, the weight split by today's value (evenly when
 * none has value). The member that buys keeps the group's id (closed lines stay with it).
 */
export function separatePosition(
  positions: PlanPosition[],
  positionId: string,
  valueOf: (assetId: string) => number,
  labelOf: (assetId: string) => string,
  newId: () => string = () => crypto.randomUUID()
): PlanPosition[] {
  const position = positions.find((candidate) => candidate.id === positionId);
  if (!position || position.memberAssetIds.length < 2) return positions;
  const total = position.memberAssetIds.reduce((sum, id) => sum + valueOf(id), 0);
  const split: PlanPosition[] = position.memberAssetIds.map((assetId) => ({
    id: assetId === position.buyAssetId ? position.id : newId(),
    label: labelOf(assetId),
    targetPercentage: total > 0 ? (valueOf(assetId) / total) * position.targetPercentage : position.targetPercentage / position.memberAssetIds.length,
    memberAssetIds: [assetId],
    buyAssetId: assetId,
  }));
  return [...positions.filter((candidate) => candidate.id !== positionId), ...split];
}

/**
 * AL9: «Sostituisci» — `newAssetId` becomes the instrument that BUYS in `positionId`, the old buyer staying
 * in the group (nothing is sold: it keeps what it holds); the weight is the same. A singleton becomes
 * the group [new, old]; a group changes its buyer (to a member or to an instrument from outside). The position
 * takes a new id: the lines already closed under the old id name the old instrument and stay readable.
 * Null when `newAssetId` already sits in another position.
 */
export function replaceBuyAsset(
  positions: PlanPosition[],
  positionId: string,
  newAssetId: string,
  labelOf: (assetId: string) => string,
  newId: () => string = () => crypto.randomUUID()
): PlanPosition[] | null {
  const position = positions.find((candidate) => candidate.id === positionId);
  if (!position) return null;
  if (position.buyAssetId === newAssetId) return positions;
  const usedElsewhere = positions.some((candidate) => candidate.id !== positionId && candidate.memberAssetIds.includes(newAssetId));
  if (usedElsewhere) return null;
  const members = position.memberAssetIds.includes(newAssetId) ? position.memberAssetIds : [...position.memberAssetIds, newAssetId];
  const replaced: PlanPosition = {
    id: newId(),
    label: labelOf(newAssetId),
    targetPercentage: position.targetPercentage,
    memberAssetIds: orderGroupMembers({ memberAssetIds: members, buyAssetId: newAssetId }),
    buyAssetId: newAssetId,
  };
  return positions.map((candidate) => (candidate.id === positionId ? replaced : candidate));
}

/**
 * AL8/AL9: the name of an installment line. A revision can retire a position (a group formed, a buyer
 * replaced) after some of its lines were closed; those lines then name the instrument that bought, never the id.
 */
export function installmentLineLabel(
  line: Pick<InstallmentLine, 'positionId' | 'assetId'>,
  positions: PlanPosition[],
  nameOfAsset: (assetId: string) => string | undefined
): string {
  const position = positions.find((candidate) => candidate.id === line.positionId);
  if (position && position.buyAssetId === line.assetId) return position.label;
  return nameOfAsset(line.assetId) ?? position?.label ?? line.assetId;
}

/**
 * AL10: the instruments of an open plan, for the optimizers' «to evaluate» set — also those at 0 shares
 * (a plan can buy an instrument nobody holds yet), which a model portfolio may not carry.
 */
export function planMemberAssetIds(plan: Pick<AccumulationPlan, 'positions'> | null | undefined): Set<string> {
  return new Set((plan?.positions ?? []).flatMap((position) => position.memberAssetIds));
}

export interface AddableAsset {
  asset: Asset;
  /** Zero shares held: created empty, or sold out. */
  held: boolean;
  /** The Registro has no operation for it (only known when the ledger is read). */
  neverBought: boolean;
}

/**
 * AL10: the instruments the Target step can still take: tradable, not a cash account, not already in
 * the draft (a position or a sale) — also those with no shares, which the seeder never lists. In the
 * lead the never-bought ones (then the sold-out), then the ones held; by name inside each group.
 * `alsoAllow` lets a group's own members through (the «Sostituisci» of a group).
 */
export function listAddableAssets(
  allAssets: Asset[],
  draft: { positions: PlanPosition[]; disposals: PlanDisposal[] },
  tradedAssetIds: ReadonlySet<string> | null = null,
  alsoAllow: ReadonlySet<string> = new Set()
): AddableAsset[] {
  const taken = new Set<string>();
  for (const position of draft.positions) for (const id of position.memberAssetIds) taken.add(id);
  for (const disposal of draft.disposals) taken.add(disposal.assetId);
  return allAssets
    .filter((asset) => asset.assetClass !== 'cash' && asset.type !== 'cash' && resolveAllocationRole(asset) === 'tradable' && (!taken.has(asset.id) || alsoAllow.has(asset.id)))
    .map((asset) => {
      const held = asset.quantity > 0;
      return { asset, held, neverBought: describeZeroQuantityChip(asset, tradedAssetIds) === NEVER_BOUGHT_CHIP };
    })
    .sort((a, b) => rank(a) - rank(b) || a.asset.name.localeCompare(b.asset.name, 'it'));

  function rank(entry: AddableAsset): number {
    return entry.neverBought ? 0 : entry.held ? 2 : 1;
  }
}

/** Classes of a trajectory point worth showing: with a weight or a target (|x| ≥ 0,05%), as the target step's table. */
export function liveClassEntries(point: ClassTrajectoryPoint): Array<[AssetClass, NonNullable<ClassTrajectoryPoint['byClass'][AssetClass]>]> {
  const entries: Array<[AssetClass, NonNullable<ClassTrajectoryPoint['byClass'][AssetClass]>]> = [];
  for (const [assetClass, entry] of Object.entries(point.byClass) as Array<[AssetClass, ClassTrajectoryPoint['byClass'][AssetClass]]>) {
    if (entry && (Math.abs(entry.currentPct) >= 0.05 || Math.abs(entry.targetPct) >= 0.05)) entries.push([assetClass, entry]);
  }
  return entries;
}
