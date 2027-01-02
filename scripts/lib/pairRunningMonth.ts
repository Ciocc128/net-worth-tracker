/**
 * The copy of the running month's movements beside a snapshot a seed wrote (doc/rendimenti-review/ren15b.md § 3.3): without it
 * Rendimenti leaves the month out, as it does for a snapshot typed by hand. Called last, when every movement is in.
 *
 * The app's own writer (`lib/server/snapshotCapture.ts`) reads value and movements at one instant; a seed has no
 * one else writing, so it reads them one after the other and stamps both with the same time.
 */
import { randomUUID } from 'node:crypto';
import { Timestamp, type Firestore, type QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { getItalyDateIso } from '../../lib/utils/dateHelpers';
import { italyMonthEnd, italyMonthLabel, italyMonthOf, italyMonthStart } from '../../lib/utils/expenseTotals';
import { buildSnapshotCapture, SNAPSHOT_CAPTURES_COLLECTION, type CapturedSource } from '../../lib/utils/runningMonthCapture';

/** Pair the running month of `userId`. Does nothing when the seed wrote no snapshot for it. */
export async function pairRunningMonth(db: Firestore, userId: string): Promise<void> {
  const capturedAt = Timestamp.fromMillis(Date.now());
  const month = italyMonthOf(capturedAt.toDate());
  const snapshot = db.collection('monthly-snapshots').doc(`${userId}-${month.year}-${month.month}`);
  if (!(await snapshot.get()).exists) return;

  const copied = (doc: QueryDocumentSnapshot): CapturedSource => ({ id: doc.id, createTime: doc.createTime, data: doc.data() });
  const ofMonth = async (collection: string, field: string) =>
    (await db.collection(collection).where('userId', '==', userId).where(field, '>=', italyMonthStart(month)).where(field, '<=', italyMonthEnd(month)).get()).docs.map(copied);
  const [expenses, trades, dividends, contributions] = await Promise.all([
    ofMonth('expenses', 'date'),
    ofMonth('assetTransactions', 'date'),
    ofMonth('dividends', 'paymentDate'),
    db.collection('pensionContributions').where('userId', '==', userId).get(),
  ]);
  const copiedIncomes = new Set(expenses.filter((row) => row.data.type === 'income').map((row) => row.id));
  const inMonth = new Set(dividends.map((row) => row.id));
  const all = await db.collection('dividends').where('userId', '==', userId).get();
  const { capture } = buildSnapshotCapture({
    userId,
    captureId: randomUUID(),
    ...month,
    capturedAt,
    captureDay: getItalyDateIso(capturedAt.toDate()),
    sources: {
      expenses,
      trades,
      dividends,
      contributions: contributions.docs
        .filter((doc) => {
          const effect = (doc.data().createdAt ?? doc.data().date) as Timestamp;
          return italyMonthLabel(italyMonthOf(effect.toDate())) === italyMonthLabel(month);
        })
        .map(copied),
      incomeLinks: all.docs
        .filter((doc) => !inMonth.has(doc.id) && copiedIncomes.has(doc.data().matchedExpenseId))
        .map((doc) => ({ dividendId: doc.id, incomeId: doc.data().matchedExpenseId as string })),
    },
  });
  await db.collection(SNAPSHOT_CAPTURES_COLLECTION).doc(userId).set(capture);
  await snapshot.set({ captureId: capture.captureId, updatedAt: capturedAt }, { merge: true });
}
