/**
 * REBALANCE REVIEW SERVICE (client SDK) — the saved reviews of Allocazione › Ordini › Revisione (RC3;
 * doc/ribilanciamento-2027/revisione-trimestrale.md § 5.8, D-RC13).
 *
 * One document per review in `rebalanceReviews`, on the `accumulationPlanService.ts` model: reads filtered by
 * `userId` equality only (no `orderBy`, no composite index; sorted in memory), «at most one open review» enforced
 * by a best-effort pre-read in `confirmReview` (a client transaction cannot run a query), each row's change inside a
 * `runTransaction` on the review's own document so two «Registra» never overwrite each other. The Firestore rule is
 * published BY HAND (doc/guide/allocazione.md § RC3).
 *
 * Errors meant for the user are thrown with `userFacingError`, so `describeWriteError` shows them verbatim.
 */
import { addDoc, collection, doc, getDocs, query, runTransaction, where } from 'firebase/firestore';
import { db } from '@/lib/firebase/config';
import { toDate } from '@/lib/utils/dateHelpers';
import { removeUndefinedDeep } from '@/lib/utils/firestoreData';
import { userFacingError } from '@/lib/utils/dialogNarrative';
import { canDeleteReview, patchReviewOrder, skipRemainingOrders } from '@/lib/utils/savedReview';
import type { SavedReview, SavedReviewInput, SavedReviewOrder, SavedReviewOrderPatch } from '@/types/rebalanceReview';
import type { RebalanceRule } from '@/lib/utils/allocationUtils';
import type { TaxLossRow } from '@/types/assets';

export const REBALANCE_REVIEWS_COLLECTION = 'rebalanceReviews';

export function docToSavedReview(id: string, data: Record<string, unknown>): SavedReview {
  return {
    id,
    userId: data.userId as string,
    date: data.date as string,
    createdAt: toDate(data.createdAt as never),
    rule: data.rule as RebalanceRule,
    cashInEur: Number(data.cashInEur ?? 0),
    ...(typeof data.cashAssetId === 'string' ? { cashAssetId: data.cashAssetId } : {}),
    losses: (data.losses ?? []) as TaxLossRow[],
    lossesAfter: (data.lossesAfter ?? []) as TaxLossRow[],
    proceedsEur: Number(data.proceedsEur ?? 0),
    taxEur: Number(data.taxEur ?? 0),
    lossesUsedEur: Number(data.lossesUsedEur ?? 0),
    cashAvailableEur: Number(data.cashAvailableEur ?? 0),
    cashLeftEur: Number(data.cashLeftEur ?? 0),
    noBuys: (data.noBuys ?? null) as SavedReview['noBuys'],
    orders: (data.orders ?? []) as SavedReviewOrder[],
    status: data.status === 'closed' ? 'closed' : 'open',
    ...(data.closedAt ? { closedAt: toDate(data.closedAt as never) } : {}),
  };
}

/** Every review of the account, newest first. */
export async function getRebalanceReviews(ownerId: string): Promise<SavedReview[]> {
  const snapshot = await getDocs(query(collection(db, REBALANCE_REVIEWS_COLLECTION), where('userId', '==', ownerId)));
  return snapshot.docs
    .map((entry) => docToSavedReview(entry.id, entry.data() as Record<string, unknown>))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.getTime() - a.createdAt.getTime());
}

/** «Conferma la revisione»: writes the frozen orders. Refuses while another review is open. */
export async function confirmReview(input: SavedReviewInput): Promise<string> {
  const existing = await getRebalanceReviews(input.userId);
  if (existing.some((review) => review.status === 'open')) {
    throw userFacingError('Una revisione è già aperta: registra o salta i suoi ordini prima di confermarne un\'altra.');
  }
  const now = new Date();
  const empty = input.orders.length === 0;
  const ref = await addDoc(
    collection(db, REBALANCE_REVIEWS_COLLECTION),
    removeUndefinedDeep({ ...input, createdAt: now, status: empty ? 'closed' : 'open', ...(empty ? { closedAt: now } : {}) }),
  );
  return ref.id;
}

/** One row registered, skipped or reopened; the review closes when no row is `todo`. */
export async function setReviewOrder(reviewId: string, seq: number, patch: SavedReviewOrderPatch): Promise<void> {
  const ref = doc(db, REBALANCE_REVIEWS_COLLECTION, reviewId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw userFacingError('La revisione non esiste più.');
    const review = docToSavedReview(snap.id, snap.data() as Record<string, unknown>);
    const { orders, status } = patchReviewOrder(review.orders, seq, patch);
    tx.update(ref, removeUndefinedDeep({ orders, status, ...(status === 'closed' ? { closedAt: new Date() } : {}) }));
  });
}

/** «Salta gli ordini rimasti»: closes the review. */
export async function skipRemainingReviewOrders(reviewId: string, todayIso: string): Promise<void> {
  const ref = doc(db, REBALANCE_REVIEWS_COLLECTION, reviewId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw userFacingError('La revisione non esiste più.');
    const review = docToSavedReview(snap.id, snap.data() as Record<string, unknown>);
    const { orders, status } = skipRemainingOrders(review.orders, todayIso);
    tx.update(ref, removeUndefinedDeep({ orders, status, ...(status === 'closed' ? { closedAt: new Date() } : {}) }));
  });
}

/** «Annulla la revisione»: only while no row reached the ledger. */
export async function deleteReview(reviewId: string): Promise<void> {
  const ref = doc(db, REBALANCE_REVIEWS_COLLECTION, reviewId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const review = docToSavedReview(snap.id, snap.data() as Record<string, unknown>);
    if (!canDeleteReview(review)) throw userFacingError('Un ordine della revisione è già registrato: salta gli altri invece di annullarla.');
    tx.delete(ref);
  });
}

