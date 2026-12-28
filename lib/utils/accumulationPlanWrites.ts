/**
 * accumulationPlanWrites — the rules of every write on a line of an active plan (doc/accumulo-semplice/README.md
 * § 5.4, D-SP14), shared by the client service and the server use cases so the two cannot diverge.
 *
 * Pure: takes the plan as the transaction has just re-read it and returns the plan to store, or throws a
 * `PlanWriteRefusal` whose message is for the reader. Nothing is ever half applied.
 */
import type { Asset } from '@/types/assets';
import type { AccumulationPlan, Installment, InstallmentLine, PlanDisposal } from '@/types/accumulationPlan';
import type { AssetTransaction, PlanLineTarget, PlanTradeRef } from '@/types/assetTransactions';
import type { LivePlan } from './accumulationLivePlan';
import { monthIndexOf, selectRewritableInstallments, sumSourceCash, toMonthKey, unitPriceEur, type PlanDeps } from './accumulationPlanUtils';

export const PLAN_CHANGED_MESSAGE = 'Il piano è cambiato, ricarica la pagina.';
export const MODEL_CHANGED_MESSAGE = 'Il portafoglio modello è cambiato, ricarica la pagina.';
export const TRADE_CHANGED_MESSAGE = 'L’operazione è cambiata, ricarica la pagina.';
export const CASH_DROPPED_MESSAGE = 'Nei conti del piano ci sono meno soldi di prima: ricarica la pagina per ricalcolare la rata.';

/** A write the plan refuses; `message` is the reader's sentence. */
export class PlanWriteRefusal extends Error {
  constructor(message: string = PLAN_CHANGED_MESSAGE) {
    super(message);
    this.name = 'PlanWriteRefusal';
  }
}

/** The installments the live calendar had computed when the window opened, saved with the first line closed. */
export interface PlanCalendar {
  installments: Pick<Installment, 'index' | 'lines' | 'carryInEur'>[];
  residualEur: number;
  /** Balance of the source accounts the figures stood on. */
  sourceCashEur: number;
}

/** What a write names: the line, the plan's version it was decided on, the calendar when it is not saved yet. */
export interface PlanLineWrite {
  target: PlanLineTarget;
  expectedRevision: number;
  calendar?: PlanCalendar;
}

export type PlanLinePatch =
  | { status: 'executed'; transactionIds?: string[]; executedQuantity?: number; executedAmountEur: number }
  | { status: 'skipped' }
  | { status: 'planned' };

/** Money under this does not count as a drop of the balance. */
const CASH_TOLERANCE_EUR = 0.01;

const CASH_DEPS: PlanDeps = { valueOf: (asset) => asset.quantity * unitPriceEur(asset), priceOf: unitPriceEur };

/** Balance of the plan's source accounts from the documents a transaction has re-read. */
export function readSourceCash(plan: AccumulationPlan, accounts: Asset[]): number {
  const own = accounts.filter((account) => account.userId === plan.userId);
  return sumSourceCash(plan.liquidity, new Map(own.map((account) => [account.id, account])), CASH_DEPS);
}

export function assertRevision(stored: { revision?: number }, expected: number): void {
  if ((stored.revision ?? 0) !== expected) throw new PlanWriteRefusal();
}

/** The model's version: `null` when there is none, so that one created meanwhile counts as a change. */
export function modelRevision(model: { revision?: number } | null | undefined): number | null {
  return model ? (model.revision ?? 0) : null;
}

export function assertModelRevision(stored: { revision?: number } | null, expected: number | null): void {
  if (modelRevision(stored) !== expected) throw new PlanWriteRefusal(MODEL_CHANGED_MESSAGE);
}

export function assertCashCovers(sourceCashEur: number, usedEur: number): void {
  // Negated, so that a balance that cannot be read (NaN) refuses too.
  if (!(sourceCashEur >= usedEur - CASH_TOLERANCE_EUR)) throw new PlanWriteRefusal(CASH_DROPPED_MESSAGE);
}

/** The write for a line as `live` shows it now: captured when a window opens, sent when it is saved. */
export function captureLineWrite(live: LivePlan, target: PlanLineTarget): PlanLineWrite {
  const write: PlanLineWrite = { target, expectedRevision: live.plan.revision ?? 0 };
  if (target.kind === 'disposal' || !live.rewritableIndexes.includes(target.index)) return write;
  return {
    ...write,
    calendar: {
      installments: live.plan.installments
        .filter((i) => live.rewritableIndexes.includes(i.index))
        .map(({ index, lines, carryInEur }) => ({ index, lines, carryInEur })),
      residualEur: live.plan.residualEur ?? 0,
      sourceCashEur: live.sourceCashEur,
    },
  };
}

/** Saves the live installments over the intact ones; refuses a calendar that does not fit the plan as stored. */
function saveCalendar(plan: AccumulationPlan, calendar: PlanCalendar, today: Date): AccumulationPlan {
  const rewritable = selectRewritableInstallments(plan, monthIndexOf(plan, toMonthKey(today))).map((i) => i.index);
  const incoming = new Map(calendar.installments.map((i) => [i.index, i]));
  const buyerOf = new Map(plan.positions.map((p) => [p.id, p.buyAssetId]));
  // One line per position: every reader and every write names a line by its month and its position.
  const oneLineEach = (lines: InstallmentLine[]) => new Set(lines.map((line) => line.positionId)).size === lines.length;
  const fits =
    calendar.installments.length === rewritable.length &&
    rewritable.every((index) => incoming.has(index)) &&
    calendar.installments.every((i) => oneLineEach(i.lines) && i.lines.every((line) => line.status === 'planned' && buyerOf.get(line.positionId) === line.assetId));
  if (!fits) throw new PlanWriteRefusal();
  return {
    ...plan,
    installments: plan.installments.map((saved) => {
      const live = incoming.get(saved.index);
      return live ? { index: saved.index, month: saved.month, lines: live.lines, carryInEur: live.carryInEur } : saved;
    }),
    residualEur: calendar.residualEur,
  };
}

const isClosed = (line: { status: string }) => line.status !== 'planned';

/** One line or sale after `patch`: closing needs it still to do, reopening needs it closed. */
function patchLine<T extends InstallmentLine | PlanDisposal>(line: T, patch: PlanLinePatch): T {
  if (isClosed(line) === (patch.status !== 'planned')) throw new PlanWriteRefusal();
  const open: T = { ...line, status: 'planned', transactionIds: undefined, executedAmountEur: undefined };
  if ('executedQuantity' in open) open.executedQuantity = undefined;
  return patch.status === 'planned' ? open : { ...open, ...patch };
}

/**
 * The plan after one line or sale is closed (registered, confirmed, by hand, skipped) or reopened.
 * `sourceCashEur` is the balance re-read in the same transaction: needed when the write saves the calendar.
 */
export function applyLineWrite(
  stored: AccumulationPlan,
  write: PlanLineWrite,
  patch: PlanLinePatch,
  context: { sourceCashEur: number; now: Date }
): AccumulationPlan {
  const { target, calendar } = write;
  if (stored.status !== 'active') throw new PlanWriteRefusal();
  assertRevision(stored, write.expectedRevision);

  let plan = stored;
  if (target.kind === 'disposal') {
    const disposal = plan.disposals.find((d) => d.assetId === target.assetId);
    if (!disposal) throw new PlanWriteRefusal();
    plan = { ...plan, disposals: plan.disposals.map((d) => (d === disposal ? patchLine(d, patch) : d)) };
  } else {
    const isLive = selectRewritableInstallments(plan, monthIndexOf(plan, toMonthKey(context.now))).some((i) => i.index === target.index);
    // The line may exist only in the live calendar, or be saved with another quantity: never close it blind.
    if (isLive !== !!calendar) throw new PlanWriteRefusal();
    if (calendar) {
      assertCashCovers(context.sourceCashEur, calendar.sourceCashEur);
      plan = saveCalendar(plan, calendar, context.now);
    }
    const installment = plan.installments.find((i) => i.index === target.index);
    const line = installment?.lines.find((l) => l.positionId === target.positionId);
    if (!installment || !line) throw new PlanWriteRefusal();
    const lines = installment.lines.map((l) => (l === line ? patchLine(l, patch) : l));
    // Closed: the measurement is written afterwards, on the updated portfolio. Reopened: both go.
    const updated: Installment = { ...installment, lines, confirmedAt: lines.every(isClosed) ? context.now : undefined, measurement: undefined };
    plan = { ...plan, installments: plan.installments.map((i) => (i === installment ? updated : i)) };
  }
  return { ...plan, revision: (stored.revision ?? 0) + 1, updatedAt: context.now };
}

/** The ledger trades a line or sale is linked to. */
export function linkedTradeIds(plan: AccumulationPlan, target: PlanLineTarget): string[] {
  if (target.kind === 'disposal') return plan.disposals.find((d) => d.assetId === target.assetId)?.transactionIds ?? [];
  return plan.installments.find((i) => i.index === target.index)?.lines.find((l) => l.positionId === target.positionId)?.transactionIds ?? [];
}

/** What a line write stores of the plan: the same fields on both SDKs. */
export function lineWriteFields(plan: AccumulationPlan) {
  const { installments, disposals, residualEur, revision, updatedAt } = plan;
  return { installments, disposals, residualEur, revision, updatedAt };
}

// ─── Trades named by a plan ───────────────────────────────────────────────────────────────────

/** The instrument and the side a line asks for, read from the plan after its calendar is saved. */
export function assertTradeFitsLine(plan: AccumulationPlan, target: PlanLineTarget, trade: Pick<AssetTransaction, 'type' | 'assetId'>): void {
  const wanted =
    target.kind === 'disposal'
      ? { type: 'sell', assetId: target.assetId }
      : { type: 'buy', assetId: plan.installments.find((i) => i.index === target.index)?.lines.find((l) => l.positionId === target.positionId)?.assetId };
  if (trade.type !== wanted.type || trade.assetId !== wanted.assetId) throw new PlanWriteRefusal();
}

export function samePlanRef(a: PlanTradeRef | undefined, planId: string, target: PlanLineTarget): boolean {
  if (!a || a.planId !== planId) return false;
  if (a.kind === 'disposal') return target.kind === 'disposal' && a.assetId === target.assetId;
  return target.kind === 'installment' && a.index === target.index && a.positionId === target.positionId;
}

/** A trade as the confirmation showed it. */
export interface ShownTrade {
  id: string;
  assetId: string;
  type: AssetTransaction['type'];
  /** ISO instant. */
  date: string;
  quantity: number;
  priceEur: number;
  fees?: number;
  linkedCashAssetId?: string;
}

export function toShownTrade(trade: AssetTransaction): ShownTrade {
  return {
    id: trade.id,
    assetId: trade.assetId,
    type: trade.type,
    date: trade.date.toISOString(),
    quantity: trade.quantity,
    priceEur: trade.priceEur,
    ...(trade.fees !== undefined ? { fees: trade.fees } : {}),
    ...(trade.linkedCashAssetId ? { linkedCashAssetId: trade.linkedCashAssetId } : {}),
  };
}

/** The trade read now is the one the reader saw; anything else is refused whole. */
export function assertTradeAsShown(trade: AssetTransaction | undefined, shown: ShownTrade): asserts trade is AssetTransaction {
  const same =
    !!trade &&
    !trade.isBaseline &&
    trade.assetId === shown.assetId &&
    trade.type === shown.type &&
    trade.date.getTime() === new Date(shown.date).getTime() &&
    trade.quantity === shown.quantity &&
    trade.priceEur === shown.priceEur &&
    (trade.fees ?? 0) === (shown.fees ?? 0) &&
    (trade.linkedCashAssetId ?? null) === (shown.linkedCashAssetId ?? null);
  if (!same) throw new PlanWriteRefusal(TRADE_CHANGED_MESSAGE);
}

/** The line closed by `trades`, fees excluded as the matching does (D10). */
export function executedByTrades(trades: Pick<AssetTransaction, 'id' | 'quantity' | 'priceEur'>[], target: PlanLineTarget): PlanLinePatch {
  return {
    status: 'executed',
    transactionIds: trades.map((t) => t.id),
    ...(target.kind === 'installment' ? { executedQuantity: trades.reduce((sum, t) => sum + t.quantity, 0) } : {}),
    executedAmountEur: trades.reduce((sum, t) => sum + t.quantity * t.priceEur, 0),
  };
}
