/**
 * accumulationPlanMatching — proposes ledger matches for a plan's installment lines and disposals,
 * and derives the confirmation state the tile renders (doc/pac-ate.md §9, D10).
 *
 * Pure: no Firebase import, `today` arrives as a parameter (mirrors `accumulationPlanUtils.ts`'s
 * discipline). A candidate is a trade the ledger already carries; confirming a match writes its
 * `transactionIds` onto the plan's own line/disposal (`accumulationPlanService.ts`), which is what
 * excludes it from future matching (rule 3) — this module never persists anything itself.
 *
 * `planRef` (doc/accumulo-semplice/README.md § 5.2) beats the month: a trade that names a line is a
 * candidate of that line alone, whatever its date.
 */
import type { AccumulationPlan } from '@/types/accumulationPlan';
import type { AssetTransaction, PlanLineTarget } from '@/types/assetTransactions';
import { monthIndexOf, toMonthKey } from './accumulationPlanUtils';
import { getItalyDateIso } from './dateHelpers';

export type MatchConfidence = 'high' | 'medium';

export interface LineMatch {
  kind: 'installment' | 'disposal';
  index?: number; // installment index
  positionId?: string;
  assetId: string;
  transactionIds: string[];
  /** The proposed trades themselves: what the confirmation shows and sends back to be re-checked. */
  transactions: AssetTransaction[];
  quantity: number; // Σ quantity
  amountEur: number; // Σ quantity × priceEur
  confidence: MatchConfidence;
}

export type LineUiState = 'todo' | 'toConfirm' | 'executed' | 'late' | 'skipped' | 'lostLink';

/** `${index}:${positionId}` for an installment line, `disposal:${assetId}` for a disposal. */
export function installmentLineKey(index: number, positionId: string): string {
  return `${index}:${positionId}`;
}

export function disposalLineKey(assetId: string): string {
  return `disposal:${assetId}`;
}

/** Ids already recorded on ANY line or disposal of the plan — no longer a candidate (rule 3). */
export function collectLinkedIds(plan: AccumulationPlan): Set<string> {
  const linked = new Set<string>();
  for (const installment of plan.installments) {
    for (const line of installment.lines) {
      for (const id of line.transactionIds ?? []) linked.add(id);
    }
  }
  for (const disposal of plan.disposals) {
    for (const id of disposal.transactionIds ?? []) linked.add(id);
  }
  return linked;
}

/** What `planRef` says about a trade and a line: this one, another one, or nothing. */
function refersTo(t: AssetTransaction, planId: string, target: PlanLineTarget): 'this' | 'other' | 'none' {
  const ref = t.planRef;
  if (!ref) return 'none';
  if (ref.planId !== planId || ref.kind !== target.kind) return 'other';
  if (ref.kind === 'installment' && target.kind === 'installment') {
    return ref.index === target.index && ref.positionId === target.positionId ? 'this' : 'other';
  }
  return ref.kind === 'disposal' && target.kind === 'disposal' && ref.assetId === target.assetId ? 'this' : 'other';
}

/** Rule 1: the unlinked buys of `assetId` that name this line, or that fall in its month without naming any. */
export function installmentCandidates(
  plan: AccumulationPlan,
  transactions: AssetTransaction[],
  line: { index: number; month: string; positionId: string; assetId: string },
  linkedIds: Set<string>
): AssetTransaction[] {
  const target: PlanLineTarget = { kind: 'installment', index: line.index, positionId: line.positionId };
  return transactions.filter((t) => {
    if (t.type !== 'buy' || t.isBaseline || t.assetId !== line.assetId || linkedIds.has(t.id)) return false;
    const reference = refersTo(t, plan.id, target);
    if (reference !== 'none') return reference === 'this';
    if (toMonthKey(t.date) !== line.month) return false;
    return !t.linkedCashAssetId || plan.liquidity.sourceCashAssetIds.includes(t.linkedCashAssetId);
  });
}

/**
 * A sale made after the plan started. Movimenti dates a trade at the START of its day, so on the day of the
 * activation the order is told by when the trade was recorded: a sale recorded before it is already in the plan's
 * starting figures.
 */
function isAfterActivation(t: AssetTransaction, activatedAt: Date): boolean {
  if (t.date.getTime() >= activatedAt.getTime()) return true;
  return getItalyDateIso(t.date) === getItalyDateIso(activatedAt) && t.createdAt.getTime() >= activatedAt.getTime();
}

const QUANTITY_TOLERANCE = 1e-6;
const AMOUNT_TOLERANCE_EUR = 0.005;
/** Links older than `planRef` saved the price ESTIMATED by the form, a hair off the ledger's in a foreign currency. */
const OLD_LINK_TOLERANCE = 0.02;

/** Do the linked trades still exist and still say what the line was closed with? A changed one is a lost link. */
function linkHolds(
  closed: { transactionIds?: string[]; executedQuantity?: number; executedAmountEur?: number },
  side: 'buy' | 'sell',
  assetId: string,
  tradesById: Map<string, AssetTransaction>
): boolean {
  const ids = closed.transactionIds ?? [];
  if (ids.length === 0) return true;
  const trades = ids.map((id) => tradesById.get(id)).filter((t): t is AssetTransaction => !!t && t.type === side && t.assetId === assetId);
  if (trades.length < ids.length) return false;
  const quantity = trades.reduce((sum, t) => sum + t.quantity, 0);
  const amountEur = trades.reduce((sum, t) => sum + t.quantity * t.priceEur, 0);
  const savedEur = closed.executedAmountEur ?? amountEur;
  const tolerance = trades.every((t) => t.planRef) ? AMOUNT_TOLERANCE_EUR : Math.max(AMOUNT_TOLERANCE_EUR, savedEur * OLD_LINK_TOLERANCE);
  return (
    Math.abs((closed.executedQuantity ?? quantity) - quantity) <= QUANTITY_TOLERANCE &&
    Math.abs(savedEur - amountEur) <= tolerance
  );
}

/**
 * The sales found in Movimenti and still to confirm, by instrument. Their shares have left the portfolio already, so
 * what they brought in is the trade's: today's shares × price would count only what is left.
 */
export const salesToConfirm = (matches: readonly LineMatch[]): ReadonlyMap<string, LineMatch> =>
  new Map(matches.filter((match) => match.kind === 'disposal').map((match) => [match.assetId, match]));

function sumMatch(
  kind: LineMatch['kind'],
  assetId: string,
  candidates: AssetTransaction[],
  confidence: MatchConfidence,
  index?: number,
  positionId?: string
): LineMatch {
  return {
    kind,
    index,
    positionId,
    assetId,
    transactionIds: candidates.map((t) => t.id),
    transactions: candidates,
    quantity: candidates.reduce((sum, t) => sum + t.quantity, 0),
    amountEur: candidates.reduce((sum, t) => sum + t.quantity * t.priceEur, 0),
    confidence,
  };
}

export function matchPlanExecutions(
  plan: AccumulationPlan,
  transactions: AssetTransaction[],
  today: Date,
  // While the ledger query is still in flight, `transactions` reads as `[]` like "genuinely no
  // trades" — without this flag every already-`executed` line/disposal misreads as `lostLink` for
  // one frame (PR #4 review, rilievo 5). Defaults to false: every existing caller (the tests, and
  // a caller that already has its data) is unaffected.
  transactionsLoading = false,
  /** Line keys whose proposal the reader turned down: the trade is then an ordinary purchase. */
  ignored: ReadonlySet<string> = new Set()
): { matches: LineMatch[]; lineStates: Record<string, LineUiState> } {
  const tradesById = new Map(transactions.map((t) => [t.id, t]));
  const sourceCashIds = new Set(plan.liquidity.sourceCashAssetIds);
  const linkedElsewhere = collectLinkedIds(plan);
  const currentIndex = monthIndexOf(plan, toMonthKey(today));

  const matches: LineMatch[] = [];
  const lineStates: Record<string, LineUiState> = {};

  for (const installment of plan.installments) {
    for (const line of installment.lines) {
      const key = installmentLineKey(installment.index, line.positionId);

      if (line.status === 'skipped') {
        lineStates[key] = 'skipped';
        continue;
      }
      if (line.status === 'executed') {
        lineStates[key] = transactionsLoading || linkHolds(line, 'buy', line.assetId, tradesById) ? 'executed' : 'lostLink';
        continue;
      }

      const candidates = ignored.has(key)
        ? []
        : installmentCandidates(plan, transactions, { ...line, index: installment.index, month: installment.month }, linkedElsewhere);

      if (candidates.length > 0) {
        const allHighConfidence = candidates.every(
          (t) => !!t.linkedCashAssetId && sourceCashIds.has(t.linkedCashAssetId)
        );
        const match = sumMatch(
          'installment',
          line.assetId,
          candidates,
          allHighConfidence ? 'high' : 'medium',
          installment.index,
          line.positionId
        );
        matches.push(match);
        lineStates[key] = 'toConfirm';
      } else {
        lineStates[key] = installment.index < currentIndex ? 'late' : 'todo';
      }
    }
  }

  for (const disposal of plan.disposals) {
    const key = disposalLineKey(disposal.assetId);

    if (disposal.status === 'skipped') {
      lineStates[key] = 'skipped';
      continue;
    }
    if (disposal.status === 'executed') {
      lineStates[key] = transactionsLoading || linkHolds(disposal, 'sell', disposal.assetId, tradesById) ? 'executed' : 'lostLink';
      continue;
    }

    // planned — rule 2: same asset, a real sell dated on/after activation, not already linked elsewhere.
    const activatedAt = plan.activatedAt;
    const target: PlanLineTarget = { kind: 'disposal', assetId: disposal.assetId };
    const candidates = activatedAt && !ignored.has(key)
      ? transactions.filter((t) => {
          if (t.type !== 'sell') return false;
          if (t.assetId !== disposal.assetId) return false;
          if (linkedElsewhere.has(t.id)) return false;
          const reference = refersTo(t, plan.id, target);
          if (reference !== 'none') return reference === 'this';
          return isAfterActivation(t, activatedAt);
        })
      : [];

    if (candidates.length > 0) {
      matches.push(sumMatch('disposal', disposal.assetId, candidates, 'high'));
      lineStates[key] = 'toConfirm';
    } else {
      lineStates[key] = currentIndex > (disposal.monthIndex ?? 1) ? 'late' : 'todo';
    }
  }

  return { matches, lineStates };
}

/**
 * Where a row of the installment stands: a trade found in Movimenti only waits for a yes, however late its month is, so
 * it is never under a title that says to sell or to buy.
 */
export function sectionOfLine(state: LineUiState | undefined, late: boolean): 'confirm' | 'late' | 'due' {
  if (state === 'toConfirm') return 'confirm';
  return late ? 'late' : 'due';
}
