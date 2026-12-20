/**
 * The saved rebalance review, pure side (RC3; doc/ribilanciamento-2027/revisione-trimestrale.md § 5.8, D-RC11,
 * D-RC13). What «Conferma» freezes, how one row changes («Registra», «Salta»), when the review closes, and the two
 * readings the page needs from the list of reviews: the open one and the date of the last confirmed one (the
 * cadence's `reviewStatus` reads it). SDK-free: the service (`rebalanceReviewService.ts`) wraps these in a
 * transaction, the tests run them as they are.
 */
import type { Asset, TaxLossRow } from '@/types/assets';
import type { ModelPortfolio } from '@/types/modelPortfolio';
import type { SavedReview, SavedReviewInput, SavedReviewOrder, SavedReviewOrderPatch, SavedReviewStatus } from '@/types/rebalanceReview';
import type { RebalanceRule } from '@/lib/utils/allocationUtils';
import type { ReviewResult } from '@/lib/utils/rebalanceReview';
import { groupMembers } from '@/lib/utils/modelPortfolio';

/** The document «Conferma la revisione» writes: the proposal's orders, every one `todo`. */
export function toSavedReviewInput(input: {
  ownerId: string;
  date: string;
  rule: RebalanceRule;
  cashInEur: number;
  cashAssetId?: string | null;
  losses: TaxLossRow[];
  result: ReviewResult;
}): SavedReviewInput {
  const { result } = input;
  return {
    userId: input.ownerId,
    date: input.date,
    rule: input.rule,
    cashInEur: input.cashInEur,
    ...(input.cashAssetId ? { cashAssetId: input.cashAssetId } : {}),
    losses: input.losses.map((row) => ({ ...row })),
    lossesAfter: result.lossesAfter.map((row) => ({ ...row })),
    proceedsEur: result.proceedsEur,
    taxEur: result.taxEur,
    lossesUsedEur: result.lossesUsedEur,
    cashAvailableEur: result.cashAvailableEur,
    cashLeftEur: result.cashLeftEur,
    noBuys: result.noBuys,
    orders: result.orders.map((order) => ({ ...order, status: 'todo' as const })),
  };
}

/** A review is closed when no row is still to do (an empty review closes at once). */
export function statusOfOrders(orders: ReadonlyArray<Pick<SavedReviewOrder, 'status'>>): SavedReviewStatus {
  return orders.some((order) => order.status === 'todo') ? 'open' : 'closed';
}

/**
 * One row changed («Registra» → `executed` with its trade, «Salta» → `skipped`, «Annulla» → `todo`): the new rows and
 * the review's status. The other rows are untouched, so the orders are never recomputed (criterion 10). An unknown
 * `seq` changes nothing.
 */
export function patchReviewOrder(orders: ReadonlyArray<SavedReviewOrder>, seq: number, patch: SavedReviewOrderPatch): { orders: SavedReviewOrder[]; status: SavedReviewStatus } {
  const next = orders.map((order) => {
    if (order.seq !== seq) return order;
    // A row back to `todo` drops the trace of what was done.
    const rest: SavedReviewOrder = { ...order };
    delete rest.transactionId;
    delete rest.executedAt;
    delete rest.executedQuantity;
    delete rest.executedAmountEur;
    return patch.status === 'todo' ? { ...rest, status: 'todo' as const } : { ...rest, ...patch };
  });
  return { orders: next, status: statusOfOrders(next) };
}

/** «Salta gli ordini rimasti»: every `todo` row becomes `skipped`; the review closes. */
export function skipRemainingOrders(orders: ReadonlyArray<SavedReviewOrder>, todayIso: string): { orders: SavedReviewOrder[]; status: SavedReviewStatus } {
  const next = orders.map((order) => (order.status === 'todo' ? { ...order, status: 'skipped' as const, executedAt: todayIso } : order));
  return { orders: next, status: statusOfOrders(next) };
}

/** «Annulla la revisione» only while nothing of it reached the ledger (§ 5.8). */
export function canDeleteReview(review: Pick<SavedReview, 'orders'>): boolean {
  return review.orders.every((order) => order.status !== 'executed');
}

export interface ReviewProgress {
  total: number;
  executed: number;
  skipped: number;
  todo: number;
}

export function reviewProgress(review: Pick<SavedReview, 'orders'>): ReviewProgress {
  const count = (status: SavedReviewOrder['status']) => review.orders.filter((order) => order.status === status).length;
  return { total: review.orders.length, executed: count('executed'), skipped: count('skipped'), todo: count('todo') };
}

/** The open review of the account (at most one; the newest if a race left two). */
export function findOpenReview<T extends Pick<SavedReview, 'status' | 'date' | 'createdAt'>>(reviews: ReadonlyArray<T>): T | null {
  const open = reviews.filter((review) => review.status === 'open');
  if (open.length === 0) return null;
  return [...open].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.getTime() - a.createdAt.getTime())[0];
}

/** The date of the latest CONFIRMED review (open or closed: confirming is what covers a period), `null` = none ever. */
export function lastConfirmedReviewDate(reviews: ReadonlyArray<Pick<SavedReview, 'date'>>): string | null {
  return reviews.reduce<string | null>((latest, review) => (latest === null || review.date > latest ? review.date : latest), null);
}

/** Every sale of the review is registered or skipped, and at least one was registered: the carry-forward can be updated. */
export function salesSettled(review: Pick<SavedReview, 'orders'>): boolean {
  const sales = review.orders.filter((order) => order.side === 'sell');
  return sales.length > 0 && sales.every((order) => order.status !== 'todo') && sales.some((order) => order.status === 'executed');
}

/**
 * The cash account the review proposes (D-RC11, § 9.3 `pickDefaultCashAccount`): the account most of the model's
 * instruments credit (`Asset.dividendCashAssetId`, the only settlement pointer an instrument carries), else the
 * account's default (`settings.dividendCashAssetId`), else the cash account holding the most. `null` = no cash account.
 */
export function pickDefaultCashAccount(input: {
  cashAccounts: ReadonlyArray<Asset>;
  assets: ReadonlyArray<Asset>;
  model: Pick<ModelPortfolio, 'weights'> | null;
  defaultCashAssetId?: string;
  valueOf: (asset: Asset) => number;
}): Asset | null {
  const { cashAccounts } = input;
  if (cashAccounts.length === 0) return null;
  const byId = new Map(cashAccounts.map((account) => [account.id, account]));
  if (input.model) {
    const counts = new Map<string, number>();
    const assetsById = new Map(input.assets.map((asset) => [asset.id, asset]));
    for (const weight of input.model.weights) {
      for (const member of groupMembers(weight)) {
        const pointer = assetsById.get(member)?.dividendCashAssetId;
        if (pointer && byId.has(pointer)) counts.set(pointer, (counts.get(pointer) ?? 0) + 1);
      }
    }
    const best = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    if (best) return byId.get(best[0]) ?? null;
  }
  if (input.defaultCashAssetId && byId.has(input.defaultCashAssetId)) return byId.get(input.defaultCashAssetId) ?? null;
  return [...cashAccounts].sort((a, b) => input.valueOf(b) - input.valueOf(a) || a.id.localeCompare(b.id))[0];
}

/** The note a «Registra» trade carries: «Revisione del 31/03/2027, 2 di 3». */
export function describeReviewRegisterNote(dateIso: string, seq: number, total: number): string {
  const [y, m, d] = dateIso.split('-');
  return `Revisione del ${d}/${m}/${y}, ${seq} di ${total}`;
}
