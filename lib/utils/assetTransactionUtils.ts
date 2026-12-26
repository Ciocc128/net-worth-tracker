/**
 * Derivation engine for the asset trade ledger (pure, tested).
 *
 * This module is the mathematical core of the "Registro operazioni asset" feature: it folds an
 * asset's BUY/SELL/ADJUSTMENT transactions into a position state (quantity, PMC, cost basis,
 * realized P&L, holding start) and derives the per-asset total return and the invested capital on
 * top of that state. What an instrument earned over its whole history, XIRR included, is
 * `instrumentReturn.ts`.
 *
 * Design constraints (repo conventions — do not break):
 *   - ZERO Firebase imports. Types only, plus getItalyYear from dateHelpers (itself pure). The
 *     tests import this module without mocking @/lib/firebase/config — same posture as
 *     allocationUtils.ts. Keeping the money math here (not in the service layer) is a system
 *     invariant of the ledger design.
 *   - TIME IS INJECTED. Any function needing "now" takes it as an explicit Date parameter.
 *
 * Two invariants govern the PMC math and MUST be preserved:
 *   #2 The native PMC (`averageCost`) is the weighted average of native trade prices with fees
 *      EXCLUDED — exactly today's Asset.averageCost semantics. Fees and FX live only in the
 *      EUR-side fields (costBasisEur / investedEur / realized P&L).
 *   #4 The migration baseline NEVER produces a holdingStartDate (see §holdingStartDate below).
 */

import type { AssetTransaction } from '@/types/assetTransactions';
import { getItalyDateIso, getItalyYear } from '@/lib/utils/dateHelpers';
import { roundToCents } from '@/lib/utils/cents';

/** Float-dust tolerance: quantities within this of a boundary are treated as the boundary. */
export const EPSILON = 1e-9;

/**
 * `DD/MM/YYYY` of the Italian calendar day, for a user-facing message. A baseline is dated to
 * start-of-day Italy, which is the previous evening in UTC: formatting it in the server's zone
 * would name the wrong day on Vercel.
 */
function formatItalyDay(date: Date): string {
  const [year, month, day] = getItalyDateIso(date).split('-');
  return `${day}/${month}/${year}`;
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/**
 * A transaction sequence that cannot represent a valid position history.
 * `userMessage` is Italian and user-displayable — the Admin API route forwards it verbatim in the
 * 422 body, so it must never contain internal detail.
 */
export class LedgerValidationError extends Error {
  code: 'SELL_EXCEEDS_HOLDING' | 'NEGATIVE_INPUT' | 'BASELINE_NOT_FIRST';
  userMessage: string;
  transactionId?: string;

  constructor(
    code: 'SELL_EXCEEDS_HOLDING' | 'NEGATIVE_INPUT' | 'BASELINE_NOT_FIRST',
    userMessage: string,
    transactionId?: string,
  ) {
    super(userMessage);
    this.name = 'LedgerValidationError';
    this.code = code;
    this.userMessage = userMessage;
    this.transactionId = transactionId;
    // Restore the prototype chain so `instanceof LedgerValidationError` holds after transpilation
    // to older targets (well-known TS gotcha when extending built-in Error).
    Object.setPrototypeOf(this, LedgerValidationError.prototype);
  }
}

// ---------------------------------------------------------------------------
// Ordering
// ---------------------------------------------------------------------------

/**
 * Rank of a transaction WITHIN a single date. Baseline first (it is the opening position), then
 * buy → sell → adjustment. The buy-before-sell rule matters: a same-day buy+sell of a brand-new
 * asset is only valid if the buy is applied first, otherwise the sell would over-sell an empty
 * position and the whole sequence would be wrongly rejected.
 */
function sameDateRank(t: AssetTransaction): number {
  if (t.isBaseline === true) return -1;
  switch (t.type) {
    case 'buy':
      return 0;
    case 'sell':
      return 1;
    case 'adjustment':
      return 2;
  }
}

/**
 * Sort transactions into deterministic replay order: date, then same-date type rank, then
 * createdAt, then id as a final total-order tie-break. Returns a new array; the input is not
 * mutated. Every other function in this module sorts internally via this helper — callers may
 * pass transactions in any order.
 */
export function sortTransactionsForReplay(transactions: AssetTransaction[]): AssetTransaction[] {
  return [...transactions].sort((a, b) => {
    const dateDiff = a.date.getTime() - b.date.getTime();
    if (dateDiff !== 0) return dateDiff;

    const rankDiff = sameDateRank(a) - sameDateRank(b);
    if (rankDiff !== 0) return rankDiff;

    const createdDiff = a.createdAt.getTime() - b.createdAt.getTime();
    if (createdDiff !== 0) return createdDiff;

    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

// ---------------------------------------------------------------------------
// Position replay
// ---------------------------------------------------------------------------

export interface LedgerPositionState {
  quantity: number;
  averageCost: number | undefined;      // native PMC; undefined only before any transaction
  costBasisEur: number;                 // EUR cost of the OPEN position, buy fees EXCLUDED
  averageCostEur: number | undefined;   // costBasisEur / quantity; undefined when quantity === 0
  realizedPnlEur: number;               // cumulative since baseline
  realizedByYear: Record<number, number>; // fiscal year (getItalyYear of sell date) → EUR
  investedEur: number;                  // Σ buy (quantity·priceEur + fees), baseline included
  divestedEur: number;                  // Σ sell (quantity·priceEur − fees)
  holdingStartDate: Date | undefined;   // see §holdingStartDate — undefined means "do not overwrite"
}

/** Reject negative primitive inputs early (defense in depth; zod also guards the write path). */
function assertNonNegative(t: AssetTransaction): void {
  if (t.quantity < 0 || t.pricePerUnit < 0 || t.priceEur < 0 || (t.fees ?? 0) < 0) {
    throw new LedgerValidationError(
      'NEGATIVE_INPUT',
      'Quantità, prezzo e commissioni non possono essere negativi.',
      t.id,
    );
  }
}

/**
 * Per-transaction side effect of a replay. Emitted for EVERY transaction (baseline, buy, sell,
 * adjustment) so a caller can index by id with no holes; the optional fields are populated ONLY
 * for a `sell`.
 */
export interface LedgerTransactionEffect {
  transactionId: string;
  /** Solo sell, netto commissioni. */
  realizedPnlEur?: number;
  /** Solo sell: quantity × averageCostEur all'istante della vendita. Denominatore della %. */
  soldCostBasisEur?: number;
  /** Solo sell: PMC EUR all'istante della vendita (costBasisEur / quantity pre-vendita). */
  averageCostEurAtTrade?: number;
  /**
   * Sell only: the gain the BROKER taxes — quantity × (sale price − the EUR average price paid),
   * with NO commission on either side. The realized P&L above is net of the sale's fees and
   * stands on a cost basis that includes the purchase fees; the owner's Directa statements
   * (2026-09-20) show the fiscal side ignores both: a purchase of 48 units at 123,48 € with 5 € of
   * fees is carried at 123,48 €, not 123,58 €, and four sells with 14 € of fees were taxed on
   * their gain plus those 14 €. It feeds the tax ESTIMATE only (lib/utils/saleTax.ts).
   */
  taxableGainEur?: number;
}

/**
 * Replay an asset's full transaction list into its current position state, alongside the
 * per-transaction effects (realized P&L, sold cost basis, PMC-at-trade — sell only).
 *
 * Deterministic fold over the sorted sequence. Throws LedgerValidationError on any invalid history
 * (over-sell, negative input, a transaction dated before the baseline) — this is also the route's
 * pre-write validation: editing or deleting a mid-history trade re-runs the whole replay, so a
 * later over-sell is caught even though the edited trade itself looks fine.
 *
 * §holdingStartDate — set to the transaction date whenever quantity moves from <= 0 to > 0 AND the
 * transaction is NOT the baseline. Rationale (invariant #4, do not "simplify" away): the baseline
 * freezes a position whose real holding began long before migration day. computeDividendYieldMetrics
 * (lib/utils/yieldOnCost.ts) and the total-return calc in app/api/dividends/stats/route.ts drop
 * every dividend paid before Asset.holdingStartDate; stamping the migration date here would silently
 * zero out YOC for the whole existing portfolio. `holdingStartDate: undefined` in the result means
 * "leave the asset doc's existing value untouched" — the write path must never deleteField() it.
 */
export function replayTransactionsWithEffects(
  transactions: AssetTransaction[],
): { state: LedgerPositionState; effects: LedgerTransactionEffect[] } {
  const sorted = sortTransactionsForReplay(transactions);

  // A baseline is the opening position: nothing may precede it. After sorting it can only be at
  // index 0 (the baseline outranks same-day trades); anywhere else means an earlier-dated trade
  // slipped in. Since 2026-09-13 this is the ONLY floor a trade date has — an asset without a
  // baseline accepts any past date — so the message names the day the user has to respect.
  const baselineIndex = sorted.findIndex((t) => t.isBaseline === true);
  if (baselineIndex > 0) {
    throw new LedgerValidationError(
      'BASELINE_NOT_FIRST',
      `Su questo asset le operazioni partono dalla posizione iniziale del ${formatItalyDay(sorted[baselineIndex].date)}: una data precedente non è registrabile.`,
      sorted[baselineIndex].id,
    );
  }

  const state: LedgerPositionState = {
    quantity: 0,
    averageCost: undefined,
    costBasisEur: 0,
    averageCostEur: undefined,
    realizedPnlEur: 0,
    realizedByYear: {},
    investedEur: 0,
    divestedEur: 0,
    holdingStartDate: undefined,
  };
  const effects: LedgerTransactionEffect[] = [];
  // The open position's EUR cost with NO purchase fees in it: the broker's fiscal carrying value,
  // kept beside `costBasisEur` only to price `taxableGainEur`. Not part of the public state.
  let feeFreeCostBasisEur = 0;

  for (const t of sorted) {
    assertNonNegative(t);
    const prevQuantity = state.quantity;
    const effect: LedgerTransactionEffect = { transactionId: t.id };

    switch (t.type) {
      case 'buy': {
        // Native PMC is a weighted average of native prices, fees EXCLUDED (invariant #2).
        // (prevAverageCost is treated as 0 when the previous quantity was 0.)
        const prevAverageCost = state.averageCost ?? 0;
        const newQuantity = prevQuantity + t.quantity;
        state.averageCost =
          newQuantity > 0
            ? (prevQuantity * prevAverageCost + t.quantity * t.pricePerUnit) / newQuantity
            : prevAverageCost;
        state.quantity = newQuantity;

        // The EUR PMC stands on price × quantity alone (owner, 2026-10-21): a purchase fee is a
        // cost of its own, written to the cashflow as a row (lib/utils/tradeFeeExpense.ts), so it
        // no longer rides on the cost basis. Invested capital still counts it: the cash left.
        const addedCostEur = t.quantity * t.priceEur;
        state.costBasisEur += addedCostEur;
        state.investedEur += addedCostEur + (t.fees ?? 0);
        feeFreeCostBasisEur += addedCostEur;
        break;
      }

      case 'sell': {
        if (t.quantity > state.quantity + EPSILON) {
          throw new LedgerValidationError(
            'SELL_EXCEEDS_HOLDING',
            'La vendita supera la quantità posseduta a quella data.',
            t.id,
          );
        }
        // EUR average cost as of this instant (before reducing the position).
        const averageCostEur = state.quantity > 0 ? state.costBasisEur / state.quantity : 0;
        const proceeds = t.quantity * t.priceEur - (t.fees ?? 0);
        const soldCostBasis = t.quantity * averageCostEur;
        const realized = proceeds - soldCostBasis;
        const soldFeeFreeCost = state.quantity > 0 ? (t.quantity * feeFreeCostBasisEur) / state.quantity : 0;

        state.realizedPnlEur += realized;
        const year = getItalyYear(t.date);
        state.realizedByYear[year] = (state.realizedByYear[year] ?? 0) + realized;
        state.costBasisEur -= soldCostBasis;
        state.divestedEur += proceeds;
        state.quantity -= t.quantity;
        // Native averageCost is UNCHANGED — selling never moves the PMC (regime amministrato).

        effect.realizedPnlEur = realized;
        effect.soldCostBasisEur = soldCostBasis;
        effect.averageCostEurAtTrade = averageCostEur;
        effect.taxableGainEur = t.quantity * t.priceEur - soldFeeFreeCost;
        feeFreeCostBasisEur -= soldFeeFreeCost;

        // Clamp float dust when the position closes; keep the last native PMC (harmless at qty 0,
        // and every consumer filters on quantity > 0).
        if (state.quantity <= EPSILON) {
          state.quantity = 0;
          state.costBasisEur = 0;
          feeFreeCostBasisEur = 0;
        }
        break;
      }

      case 'adjustment': {
        // Absolute reset: new quantity + new PMC from this date onward. Splits and corrections.
        // No realized P&L, no cash movement, no fees.
        state.quantity = t.quantity;
        state.averageCost = t.pricePerUnit;
        state.costBasisEur = t.quantity * t.priceEur;
        feeFreeCostBasisEur = t.quantity * t.priceEur;
        break;
      }
    }

    // Shared holding-start rule (applies to buy and adjustment alike; never to the baseline).
    if (prevQuantity <= 0 && state.quantity > 0 && t.isBaseline !== true) {
      state.holdingStartDate = t.date;
    }

    effects.push(effect);
  }

  state.averageCostEur = state.quantity > 0 ? state.costBasisEur / state.quantity : undefined;
  return { state, effects };
}

/** Wrapper kept for the many callers that only need the final position state. */
export function replayTransactions(transactions: AssetTransaction[]): LedgerPositionState {
  return replayTransactionsWithEffects(transactions).state;
}

// ---------------------------------------------------------------------------
// Asset-doc projection
// ---------------------------------------------------------------------------

/**
 * Project the replay result into the exact fields written back to assets/{assetId}. Single tested
 * source of truth for the write path. `averageCost`/`averageCostEur: undefined` can only occur for
 * an empty sequence (the route never writes in that case) or, for `averageCostEur` alone, when the
 * position just closed (quantity 0 — see the clamp in replayTransactionsWithEffects, harmless since
 * every G/P consumer filters on quantity > 0 first); `holdingStartDate: undefined` means "do not
 * write" (see §holdingStartDate).
 */
export function buildDerivedAssetFields(state: LedgerPositionState): {
  quantity: number;
  averageCost: number | undefined;
  averageCostEur: number | undefined;
  holdingStartDate: Date | undefined;
} {
  return {
    quantity: state.quantity,
    averageCost: state.averageCost,
    averageCostEur: state.averageCostEur,
    holdingStartDate: state.holdingStartDate,
  };
}

// ---------------------------------------------------------------------------
// Cash settlement
// ---------------------------------------------------------------------------

/**
 * Signed EUR delta to apply to the linked cash asset's balance for ONE transaction.
 *   buy  → −(quantity·priceEur + fees)                    (cash debited)
 *   sell → +(quantity·priceEur − fees − withheldTaxEur)   (cash credited)
 *   adjustment, or no linkedCashAssetId → 0
 *
 * A sell credits what the broker actually paid out: in regime amministrato the capital-gains tax
 * leaves the proceeds the day of the sale, and crediting the gross left the owner to lower the
 * account by hand — a movement every verdict then read as «altre variazioni» (2026-09-20).
 * Rounded to the cent, because that is what reaches a bank account (lib/utils/cents.ts); the
 * rounding is sign-symmetric, so a reversal cancels its application exactly.
 *
 * Pure so edit/delete flows can net reversal = −computeCashDelta(old) with
 * application = computeCashDelta(new) into a single per-cash-asset delta.
 */
export function computeCashDelta(t: AssetTransaction): number {
  if (!t.linkedCashAssetId || t.type === 'adjustment') return 0;
  const fees = t.fees ?? 0;
  if (t.type === 'buy') return roundToCents(-(t.quantity * t.priceEur + fees));
  return roundToCents(t.quantity * t.priceEur - fees - (t.withheldTaxEur ?? 0)); // sell
}

// ---------------------------------------------------------------------------
// Per-asset total return
// ---------------------------------------------------------------------------

export interface AssetTotalReturn {
  investedEur: number;          // state.investedEur (denominator)
  realizedPnlEur: number;
  unrealizedPnlEur: number;     // currentValueEur − state.costBasisEur (0 when closed)
  dividendsNetEur: number;
  totalReturnEur: number;       // realized + unrealized + dividends
  totalReturnPct: number | null; // totalReturnEur / investedEur; null when investedEur === 0
  isClosed: boolean;            // quantity === 0 with a non-empty ledger
}

/**
 * Ledger-based total return for one asset, including closed positions and partial sells, with BOTH
 * sides of the ratio in EUR. Replaces the static price-vs-PMC `totalReturnAssets` figure (which
 * excludes sold positions and mixes native price with EUR dividends).
 *
 * Its one caller is the Dividendi stats route, until REN6 moves it to `computeInstrumentReturn`
 * (gross receipts, purchase fees counted): until then the two can print different totals.
 */
export function computeAssetTotalReturn(
  state: LedgerPositionState,
  currentValueEur: number,
  dividendsNetEur: number,
): AssetTotalReturn {
  const unrealizedPnlEur = state.quantity > 0 ? currentValueEur - state.costBasisEur : 0;
  const totalReturnEur = state.realizedPnlEur + unrealizedPnlEur + dividendsNetEur;
  const totalReturnPct = state.investedEur === 0 ? null : totalReturnEur / state.investedEur;
  const isClosed = state.quantity === 0 && (state.investedEur > 0 || state.divestedEur > 0);

  return {
    investedEur: state.investedEur,
    realizedPnlEur: state.realizedPnlEur,
    unrealizedPnlEur,
    dividendsNetEur,
    totalReturnEur,
    totalReturnPct,
    isClosed,
  };
}

// ---------------------------------------------------------------------------
// Invested capital (Rendimenti)
// ---------------------------------------------------------------------------

/**
 * Net capital invested through the ledger within [start, end] (INCLUSIVE), across all assets.
 *
 *   investedEur = Σ buy  (quantity·priceEur + fees)   with start <= date <= end
 *   divestedEur = Σ sell (quantity·priceEur − fees)
 *   netInvestedEur = investedEur − divestedEur
 *
 * Baselines and adjustments move no money and are ignored. Until 2026-09-20 a baseline counted
 * as a buy («capital in play»), and the one surface that reads this function printed it as money
 * spent: a migration run in July put 174.106 € of opening positions inside a year-to-date window
 * and Rendimenti said «Hai investito 134.988 € dal registro» on an account that had bought
 * 49.089 € and sold 53.436 €. The boundary flows (lib/utils/portfolioFlows.ts) never counted it.
 */
export function computeInvestedCapital(
  transactions: AssetTransaction[],
  start: Date,
  end: Date,
): { investedEur: number; divestedEur: number; netInvestedEur: number } {
  const startMs = start.getTime();
  const endMs = end.getTime();
  let investedEur = 0;
  let divestedEur = 0;

  for (const t of transactions) {
    const ms = t.date.getTime();
    if (ms < startMs || ms > endMs) continue;
    if (t.type === 'buy') {
      // A migration baseline is an opening position, not a purchase.
      if (t.isBaseline) continue;
      investedEur += t.quantity * t.priceEur + (t.fees ?? 0);
    } else if (t.type === 'sell') {
      divestedEur += t.quantity * t.priceEur - (t.fees ?? 0);
    }
    // adjustment → ignored (no money movement)
  }

  return { investedEur, divestedEur, netInvestedEur: investedEur - divestedEur };
}

// ---------------------------------------------------------------------------
// Realized P&L by fiscal year, across assets (Rendimenti)
// ---------------------------------------------------------------------------

/** Realized P&L per fiscal year, plus how many assets could not be replayed. */
export interface RealizedGainsAggregate {
  byYear: Record<number, number>;
  /**
   * Assets whose replay threw and were left out of the totals. This is a TAX figure: a total that
   * is quietly short by one position is worse than no total, so the count reaches the UI instead of
   * dying in a silent catch.
   */
  skippedAssets: number;
}

/**
 * Sum of realized P&L (EUR) per fiscal year, across every asset's own replay.
 *
 * `replayTransactions` replays ONE asset's position, so the input must be grouped by `assetId`
 * BEFORE folding — realized P&L is PMC-dependent per position, and folding transactions from
 * different assets together would silently cross-contaminate their cost bases.
 */
export function aggregateRealizedByYear(transactions: AssetTransaction[]): RealizedGainsAggregate {
  const byAsset = new Map<string, AssetTransaction[]>();
  transactions.forEach((t) => {
    const arr = byAsset.get(t.assetId) ?? [];
    arr.push(t);
    byAsset.set(t.assetId, arr);
  });

  const byYear: Record<number, number> = {};
  let skippedAssets = 0;

  byAsset.forEach((assetTransactions, assetId) => {
    try {
      const { realizedByYear } = replayTransactions(assetTransactions);
      Object.entries(realizedByYear).forEach(([year, amount]) => {
        byYear[Number(year)] = (byYear[Number(year)] ?? 0) + amount;
      });
    } catch (error) {
      // A per-asset sequence is server-validated at write time, so this should not happen; when it
      // does, one asset must not take down the whole card — but the total is now incomplete and
      // both the console and the card have to say so.
      skippedAssets += 1;
      console.warn('Realized gains: skipping an asset whose ledger replay failed', {
        assetId,
        transactionCount: assetTransactions.length,
        operation: 'aggregateRealizedByYear',
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });

  return { byYear, skippedAssets };
}
