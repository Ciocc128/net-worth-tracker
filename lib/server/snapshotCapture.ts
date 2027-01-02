/**
 * Reading the running month at ONE instant, and publishing its snapshot with the copy of its movements —
 * doc/rendimenti-review/ren15b.md § 3.2 (D-REN77). The order of the steps, and what happens when one fails, is
 * `createPortfolioSnapshot`'s (lib/server/portfolioSnapshot.ts).
 *
 * The reading is a read-only transaction fixed at a time Firestore gave: it takes no locks, so no write of the user
 * waits for it, and a movement is either in both the value and the copy or in neither. The publication is a second,
 * short transaction, which writes only if nobody else wrote in between.
 */
import { Timestamp, type DocumentReference, type DocumentSnapshot, type Query, type QueryDocumentSnapshot, type QuerySnapshot } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import type { Asset } from '@/types/assets';
import type { PensionContribution } from '@/types/pension';
import { ASSET_TRANSACTIONS_COLLECTION } from '@/types/assetTransactions';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import type { ItalyMonth } from '@/types/expenseTotals';
import { italyMonthEnd, italyMonthOf, italyMonthStart } from '@/lib/utils/expenseTotals';
import { valueEffectMonth } from '@/lib/utils/pensionReturn';
import { SNAPSHOT_CAPTURES_COLLECTION, type CaptureSources, type CapturedSource, type SnapshotCapture } from '@/lib/utils/runningMonthCapture';

export const SNAPSHOTS_COLLECTION = 'monthly-snapshots';

type StoredData = Record<string, unknown>;

/** The account at one instant. `existing` is the snapshot the publication must find unchanged. */
export interface AccountReading {
  readAt: Timestamp;
  /** Italian day of `readAt`, YYYY-MM-DD: every other date of the photo derives from it. */
  day: string;
  month: ItalyMonth;
  snapshotRef: DocumentReference;
  existing: StoredData | undefined;
  assets: Asset[];
}

export interface MonthReading extends AccountReading {
  /** The month's movements, or why they could not be read: the snapshot does not need them. */
  sources: CaptureSources | { error: unknown };
}

const snapshotRefOf = (userId: string, { year, month }: ItalyMonth) => adminDb.collection(SNAPSHOTS_COLLECTION).doc(`${userId}-${year}-${month}`);
const assetsOf = (userId: string) => adminDb.collection('assets').where('userId', '==', userId);
const assetsFrom = (snapshot: QuerySnapshot) => snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })) as Asset[];
const copied = (doc: QueryDocumentSnapshot): CapturedSource => ({ id: doc.id, createTime: doc.createTime, data: doc.data() });

/** Firestore stores and accepts a time to the microsecond: what is written must equal what was read. */
const toMicros = (instant: Timestamp) => new Timestamp(instant.seconds, Math.floor(instant.nanoseconds / 1000) * 1000);

/** For the calendar only. `Timestamp.toDate()` ROUNDS to the millisecond: the last instant of March would be of April. */
export const calendarDate = (instant: Timestamp) => new Date(instant.toMillis());

function timeOf(readTime: Timestamp) {
  const readAt = toMicros(readTime);
  const date = calendarDate(readAt);
  return { readAt, day: getItalyDateIso(date), month: italyMonthOf(date) };
}

function effectMonthOf(data: StoredData): string {
  const date = (value: unknown) => (value instanceof Timestamp ? calendarDate(value) : value);
  return valueEffectMonth({ ...data, createdAt: date(data.createdAt), date: date(data.date) } as PensionContribution);
}

/** The most values Firestore takes in one `in`. */
const IN_LIMIT = 30;
const chunksOf = <T,>(items: T[], size: number): T[][] => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

async function readSources(get: (query: Query) => Promise<QuerySnapshot>, userId: string, month: ItalyMonth): Promise<CaptureSources> {
  const start = italyMonthStart(month);
  const end = italyMonthEnd(month);
  const ofMonth = (collection: string, field: string) =>
    get(adminDb.collection(collection).where('userId', '==', userId).where(field, '>=', start).where(field, '<=', end));
  const [expenses, trades, dividends, contributions] = await Promise.all([
    ofMonth('expenses', 'date'),
    ofMonth(ASSET_TRANSACTIONS_COLLECTION, 'date'),
    ofMonth('dividends', 'paymentDate'),
    // Few per account, and their month is the one the fund's value moved in, which no query knows.
    get(adminDb.collection('pensionContributions').where('userId', '==', userId)),
  ]);
  const monthKey = `${month.year}-${String(month.month).padStart(2, '0')}`;
  const ofThisMonth = new Set(dividends.docs.map((doc) => doc.id));
  const incomeIds = expenses.docs.filter((doc) => doc.data().type === 'income').map((doc) => doc.id);
  // At the same instant as the rows: a March coupon linked to an April income is in neither list above.
  const linked = await Promise.all(
    chunksOf(incomeIds, IN_LIMIT).map((ids) => get(adminDb.collection('dividends').where('userId', '==', userId).where('matchedExpenseId', 'in', ids))),
  );
  return {
    incomeLinks: linked
      .flatMap((found) => found.docs)
      .filter((doc) => !ofThisMonth.has(doc.id))
      .map((doc) => ({ dividendId: doc.id, incomeId: doc.data().matchedExpenseId as string })),
    expenses: expenses.docs.map(copied),
    trades: trades.docs.map(copied),
    dividends: dividends.docs.map(copied),
    contributions: contributions.docs.filter((doc) => effectMonthOf(doc.data()) === monthKey).map(copied),
  };
}

/**
 * Everything the photo needs, as it was at one instant (§ 3.2 step 2). When the Italian day is no longer
 * `expectedDay`, only the time comes back: the settlement ran for another day, and the caller starts again.
 */
export async function readMonthAtOneInstant(userId: string, expectedDay: string, expectedMonth: ItalyMonth): Promise<MonthReading | { dayChanged: Timestamp }> {
  const first = await snapshotRefOf(userId, expectedMonth).get();
  const { readAt, day, month } = timeOf(first.readTime);
  if (day !== expectedDay) return { dayChanged: readAt };

  const snapshotRef = snapshotRefOf(userId, month);
  return adminDb.runTransaction(
    async (tx) => {
      const [stored, assets, sources] = await Promise.all([
        tx.get(snapshotRef),
        tx.get(assetsOf(userId)),
        readSources((query) => tx.get(query), userId, month).catch((error: unknown) => ({ error })),
      ]);
      return { readAt, day, month, snapshotRef, existing: stored.data(), assets: assetsFrom(assets), sources };
    },
    { readOnly: true, readTime: readAt },
  );
}

/** The snapshot and the assets with ordinary reads: the way that is left when the one above fails. */
export async function readAccount(userId: string, expectedDay: string, expectedMonth: ItalyMonth): Promise<AccountReading | { dayChanged: Timestamp }> {
  // The snapshot first: whatever is published after this read is then found by the check of the write.
  const stored = await snapshotRefOf(userId, expectedMonth).get();
  const assets = await assetsOf(userId).get();
  const { readAt, day, month } = timeOf(assets.readTime);
  if (day !== expectedDay) return { dayChanged: readAt };
  return { readAt, day, month, snapshotRef: stored.ref, existing: stored.data(), assets: assetsFrom(assets) };
}

const sameInstant = (a: unknown, b: unknown): boolean => (a instanceof Timestamp && b instanceof Timestamp ? a.isEqual(b) : a === b);

/** Whether nobody rewrote the figures. A note edited meanwhile changes neither field, and the write keeps it. */
const isUntouched = (stored: StoredData | undefined, read: StoredData | undefined) =>
  stored?.captureId === read?.captureId && sameInstant(stored?.updatedAt, read?.updatedAt);

/** `document` builds what is written from the document as it stands inside the transaction. */
type DocumentBuilder = (existing: StoredData | undefined, captureId?: string) => StoredData;

/**
 * - `written`: the snapshot, with its copy when there is one;
 * - `without-copy`: the snapshot alone, because the stored copy belongs to a later reading (§ 3.2 step 5, C24);
 * - `moved`: somebody else wrote since the reading, and nothing was written.
 */
export type PublishOutcome = { kind: 'written' | 'without-copy' | 'moved'; existing: StoredData | undefined };

/** The snapshot and its copy, together or not at all. */
export async function publishPair(userId: string, reading: AccountReading, capture: SnapshotCapture<Timestamp>, document: DocumentBuilder): Promise<PublishOutcome> {
  const captureRef = adminDb.collection(SNAPSHOT_CAPTURES_COLLECTION).doc(userId);
  return adminDb.runTransaction(async (tx) => {
    const [storedSnapshot, storedCapture]: DocumentSnapshot[] = await Promise.all([tx.get(reading.snapshotRef), tx.get(captureRef)]);
    const existing = storedSnapshot.data();
    // The SDK runs this again when a commit's answer is lost, also when the commit had succeeded: ours is not «somebody else's».
    if (existing?.captureId === capture.captureId) return { kind: 'written', existing: reading.existing };
    if (!isUntouched(existing, reading.existing)) return { kind: 'moved', existing };

    const storedAt = storedCapture.data()?.capturedAt;
    if (storedAt instanceof Timestamp && storedAt.valueOf() > capture.capturedAt.valueOf()) {
      tx.set(reading.snapshotRef, document(existing));
      return { kind: 'without-copy', existing };
    }
    tx.set(reading.snapshotRef, document(existing, capture.captureId));
    tx.set(captureRef, { ...capture });
    return { kind: 'written', existing };
  });
}

/**
 * The snapshot alone, never touching the copy. `attemptedId` is the pair that failed: a commit whose answer was lost is
 * found here, inside the transaction, and nothing is written twice (C14).
 */
export async function publishAlone(reading: AccountReading, attemptedId: string | null, document: DocumentBuilder): Promise<PublishOutcome | { kind: 'pair-found'; existing: StoredData | undefined }> {
  return adminDb.runTransaction(async (tx) => {
    const existing = (await tx.get(reading.snapshotRef)).data();
    if (attemptedId && existing?.captureId === attemptedId) return { kind: 'pair-found', existing: reading.existing };
    // Our own write, found by a second run of this transaction.
    if (existing && existing.captureId === undefined && sameInstant(existing.updatedAt, reading.readAt)) return { kind: 'written', existing: reading.existing };
    if (!isUntouched(existing, reading.existing)) return { kind: 'moved', existing };
    tx.set(reading.snapshotRef, document(existing));
    return { kind: 'written', existing };
  });
}
