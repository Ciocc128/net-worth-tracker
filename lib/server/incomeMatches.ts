import 'server-only';

/**
 * The owner's answer on a payment and an income typed by hand — doc/rendimenti-review/ren1.md § 3.3 (D-REN54).
 *
 * «The same money» writes `matchedExpenseId` on every chosen payment, «two payments» writes the pair and the versions
 * looked at in `distinctIncomeReviews`. Only the dividends are written: the income, its account and every balance stay as
 * they are, whatever the answer.
 *
 * Everything the answer depends on is read in the transaction that writes it, the claims of other payments on the same
 * income included. Firestore transactions are serializable over queries too, so of two answers about one income the
 * second finds the first (proved in `__tests__/ren1Emulator.test.ts`), and so does the payment that
 * `payDividend` is writing.
 */
import { FieldPath, FieldValue, Timestamp, type DocumentReference, type DocumentSnapshot, type Transaction } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import type { IncomeMatchRequest } from '@/lib/server/validation';
import type { Expense } from '@/types/expenses';
import { getItalyDateIso, toDate } from '@/lib/utils/dateHelpers';
import { dividendReceiptsFromDocs } from '@/lib/utils/dividendReceipt';
import { incomeVersion, isOpenIncome, matchDifferenceCents, monthsApart, receiptVersion, type DistinctIncomeReview, type MatchableReceipt } from '@/lib/utils/incomeMatching';

/** The answer cannot be saved as given. `userMessage` is Italian, for the reader: the route forwards it. */
export class IncomeMatchError extends Error {
  constructor(readonly userMessage: string, readonly status: 400 | 409 = 409) {
    super(userMessage);
    this.name = 'IncomeMatchError';
  }
}

const CHANGED = 'I dati sono cambiati nel frattempo: riapri la verifica e controlla di nuovo.';

type Answer = Extract<IncomeMatchRequest, { action: 'confirm' | 'distinct' }>;
type Unlink = Extract<IncomeMatchRequest, { action: 'unlink' }>;
type Reopen = Extract<IncomeMatchRequest, { action: 'reopen' }>;
type Seen = Answer['linked'];

const dividends = () => adminDb.collection('dividends');
const sameIds = (a: readonly string[], b: readonly string[]) => a.length === b.length && new Set([...a, ...b]).size === new Set(a).size;

/** The payments linked by hand to `incomeId`. Single equalities: no composite index. */
async function linkedTo(tx: Transaction, userId: string, incomeId: string) {
  return (await tx.get(dividends().where('userId', '==', userId).where('matchedExpenseId', '==', incomeId))).docs;
}

function ownReceipts(snaps: DocumentSnapshot[], userId: string): MatchableReceipt[] {
  if (snaps.some((snap) => snap.data()?.userId !== userId)) throw new IncomeMatchError(CHANGED);
  const receipts = dividendReceiptsFromDocs(snaps);
  if (receipts.length !== snaps.length) throw new IncomeMatchError(CHANGED);
  return receipts;
}

/**
 * The payments linked now are the ones on screen, as they were on screen. Releasing one makes it payable again, so it is
 * checked like one being linked: a request repeated by a page left open must not free a group nobody looked at.
 */
function requireSeen(linked: DocumentSnapshot[], seen: Seen, userId: string): void {
  const versions = new Map(seen.map(({ id, version }) => [id, version]));
  if (!sameIds(linked.map((doc) => doc.id), [...versions.keys()])) throw new IncomeMatchError(CHANGED);
  if (ownReceipts(linked, userId).some((receipt) => receiptVersion(receipt) !== versions.get(receipt.id))) throw new IncomeMatchError(CHANGED);
}

async function answer(tx: Transaction, request: Answer, now: Date): Promise<void> {
  const { userId, incomeId } = request;
  const chosenIds = request.receipts.map(({ id }) => id);
  if (new Set(chosenIds).size !== chosenIds.length) throw new IncomeMatchError(CHANGED, 400);
  const refs = chosenIds.map((id) => dividends().doc(id));

  const [incomeSnap, settingsSnap, linked, generated, ...snaps] = await Promise.all([
    tx.get(adminDb.collection('expenses').doc(incomeId)),
    tx.get(adminDb.collection('assetAllocationTargets').doc(userId)),
    linkedTo(tx, userId, incomeId),
    tx.get(dividends().where('userId', '==', userId).where('expenseId', '==', incomeId).limit(1)),
    ...refs.map((ref) => tx.get(ref)),
  ]);
  const data = incomeSnap.data();
  if (!data || data.userId !== userId) throw new IncomeMatchError(CHANGED);
  const income = { ...data, id: incomeId, date: toDate(data.date) } as Expense;
  const receipts = ownReceipts(snaps, userId);

  const today = getItalyDateIso(now);
  const isStale =
    incomeVersion(income) !== request.incomeVersion ||
    receipts.some((receipt, i) => receiptVersion(receipt) !== request.receipts[i].version) ||
    !isOpenIncome(income, settingsSnap.data()?.dividendIncomeCategoryId as string | undefined, today) ||
    receipts.some((receipt) => getItalyDateIso(receipt.paymentDate) > today);
  if (isStale) throw new IncomeMatchError(CHANGED);
  // The app wrote one of the two for the other, or the payment is already another income.
  if (!generated.empty || receipts.some((receipt) => receipt.expenseId || (receipt.matchedExpenseId && receipt.matchedExpenseId !== incomeId))) throw new IncomeMatchError(CHANGED);

  const currentIds = linked.map((doc) => doc.id);
  const isConfirm = request.action === 'confirm';
  // The same answer sent twice finds its own links. Any other group is somebody else's answer.
  const isRepeated = isConfirm ? sameIds(currentIds, chosenIds) : currentIds.length === 0;
  if (!isRepeated) requireSeen(linked, request.linked, userId);
  // A date corrected after the link can be further away than the rule looks: what is already linked stays choosable.
  if (receipts.some((receipt) => !currentIds.includes(receipt.id) && monthsApart(receipt, income) > 1)) throw new IncomeMatchError(CHANGED);
  if (isConfirm && matchDifferenceCents(receipts, income) !== 0) throw new IncomeMatchError("Il totale delle cedole scelte non coincide con l'entrata.");

  const updatedAt = Timestamp.fromDate(now);
  const release = (ref: DocumentReference) => tx.update(ref, { matchedExpenseId: FieldValue.delete(), updatedAt });
  const review = new FieldPath('distinctIncomeReviews', incomeId);
  for (const doc of linked) if (!isConfirm || !chosenIds.includes(doc.id)) release(doc.ref);
  refs.forEach((ref, i) => {
    if (isConfirm) tx.update(ref, 'matchedExpenseId', incomeId, review, FieldValue.delete(), 'updatedAt', updatedAt);
    else tx.update(ref, review, { receiptVersion: request.receipts[i].version, incomeVersion: request.incomeVersion, reviewedAt: updatedAt }, 'updatedAt', updatedAt);
  });
}

async function unlink(tx: Transaction, { userId, incomeId, incomeVersion: seenVersion, linked: seen }: Unlink, now: Date): Promise<void> {
  const [snap, linked] = await Promise.all([tx.get(adminDb.collection('expenses').doc(incomeId)), linkedTo(tx, userId, incomeId)]);
  if (linked.length === 0) return;
  const data = snap.data();
  const current = data && data.userId === userId ? incomeVersion({ ...data, id: incomeId, date: toDate(data.date) } as Expense) : null;
  if (current !== seenVersion) throw new IncomeMatchError(CHANGED);
  requireSeen(linked, seen, userId);
  for (const doc of linked) tx.update(doc.ref, { matchedExpenseId: FieldValue.delete(), updatedAt: Timestamp.fromDate(now) });
}

async function reopen(tx: Transaction, { userId, incomeId, incomeVersion: seenVersion, receipts }: Reopen, now: Date): Promise<void> {
  const snaps = await Promise.all(receipts.map(({ id }) => tx.get(dividends().doc(id))));
  if (snaps.some((snap) => snap.data()?.userId !== userId)) throw new IncomeMatchError(CHANGED);
  const reviews = snaps.map((snap) => snap.data()?.distinctIncomeReviews?.[incomeId] as DistinctIncomeReview | undefined);
  if (reviews.some((review, i) => review && (review.receiptVersion !== receipts[i].version || review.incomeVersion !== seenVersion))) throw new IncomeMatchError(CHANGED);
  snaps.forEach((snap, i) => {
    if (reviews[i]) tx.update(snap.ref, new FieldPath('distinctIncomeReviews', incomeId), FieldValue.delete(), 'updatedAt', Timestamp.fromDate(now));
  });
}

/**
 * Save an answer, or take one back. The caller has checked that `request.userId` is the account of who asks.
 *
 * - `confirm` / `distinct`: on the versions that were on screen; anything that changed since is refused;
 * - `unlink`: every payment of the income together (they become payable again), also when the income is gone. The group and
 *   the income must be those on screen; nothing linked = the same request again;
 * - `reopen`: forget «two payments», so the question comes back. Only the answer given on these versions: a later one stays.
 *
 * @throws {IncomeMatchError} when the stored documents no longer allow it
 */
export async function saveIncomeMatch(request: IncomeMatchRequest, now: Date = new Date()): Promise<void> {
  await adminDb.runTransaction((tx) => {
    if (request.action === 'unlink') return unlink(tx, request, now);
    if (request.action === 'reopen') return reopen(tx, request, now);
    return answer(tx, request, now);
  });
}
