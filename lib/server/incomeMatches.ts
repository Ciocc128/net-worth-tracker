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
import { incomeVersion, isOpenIncome, matchDifferenceCents, monthsApart, receiptVersion, type MatchableReceipt } from '@/lib/utils/incomeMatching';

/** The answer cannot be saved as given. `userMessage` is Italian, for the reader: the route forwards it. */
export class IncomeMatchError extends Error {
  constructor(readonly userMessage: string, readonly status: 400 | 409 = 409) {
    super(userMessage);
    this.name = 'IncomeMatchError';
  }
}

const CHANGED = 'I dati sono cambiati nel frattempo: riapri la verifica e controlla di nuovo.';

type Answer = Extract<IncomeMatchRequest, { action: 'confirm' | 'distinct' }>;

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

async function answer(tx: Transaction, request: Answer, now: Date): Promise<void> {
  const { userId, incomeId, linkedIds } = request;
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
  if (!isRepeated && !sameIds(currentIds, linkedIds)) throw new IncomeMatchError(CHANGED);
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

/**
 * Save an answer, or take one back. The caller has checked that `request.userId` is the account of who asks.
 *
 * - `confirm` / `distinct`: on the versions that were on screen; anything that changed since is refused;
 * - `unlink`: every payment of the income together (they become payable again), also when the income is gone;
 * - `reopen`: forget «two payments» for these payments, so the question comes back.
 *
 * @throws {IncomeMatchError} when the stored documents no longer allow it
 */
export async function saveIncomeMatch(request: IncomeMatchRequest, now: Date = new Date()): Promise<void> {
  await adminDb.runTransaction(async (tx) => {
    const updatedAt = Timestamp.fromDate(now);
    if (request.action === 'unlink') {
      for (const doc of await linkedTo(tx, request.userId, request.incomeId)) tx.update(doc.ref, { matchedExpenseId: FieldValue.delete(), updatedAt });
      return;
    }
    if (request.action === 'reopen') {
      const snaps = await Promise.all(request.receiptIds.map((id) => tx.get(dividends().doc(id))));
      if (snaps.some((snap) => snap.data()?.userId !== request.userId)) throw new IncomeMatchError(CHANGED);
      for (const snap of snaps) tx.update(snap.ref, new FieldPath('distinctIncomeReviews', request.incomeId), FieldValue.delete(), 'updatedAt', updatedAt);
      return;
    }
    await answer(tx, request, now);
  });
}
