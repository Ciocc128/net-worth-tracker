import 'server-only';

/**
 * The running month's snapshot with the copy of its movements, read for Rendimenti — doc/rendimenti-review/ren15b.md § 4.
 *
 * Runs inside the read-only transaction that reads the expenses (`lib/server/performanceExpenses.ts`): the pair, what
 * changed since and the live rows are all of ONE instant. It writes nothing. Whatever cannot be verified leaves the month
 * out (`withheld`): a period that ends at the last closed month is right, a running month read halfway is not.
 */
import { createHash } from 'node:crypto';
import { Timestamp, type DocumentReference, type Query, type QueryDocumentSnapshot, type Transaction } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { calendarDate, SNAPSHOTS_COLLECTION } from '@/lib/server/snapshotCapture';
import { ASSET_TRANSACTIONS_COLLECTION } from '@/types/assetTransactions';
import type { ItalyMonth } from '@/types/expenseTotals';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import { EXPENSE_CHANGE_MARGIN_MS } from '@/lib/utils/expenseFingerprint';
import { italyMonthEnd, italyMonthLabel, italyMonthOf, italyMonthStart, monthIndex } from '@/lib/utils/expenseTotals';
import { copiedIncomeId, countMovements, expenseWaits, hasFutureTrade, readCopiedLinks, readCopiedRows, resolveMoves, type PresentDocument } from '@/lib/utils/captureResolution';
import type { CapturedRow, CapturedRows, RunningMonthCapture, WithheldReason } from '@/lib/utils/runningMonth';
import { CAPTURE_SCHEMA_VERSION, jsonValue, preciseIso, SNAPSHOT_CAPTURES_COLLECTION } from '@/lib/utils/runningMonthCapture';
import { snapshotHasFigures } from '@/lib/utils/snapshotDocument';

type StoredData = Record<string, unknown>;

/** The expense documents already read for the fingerprint: every one updated after `since`. */
export interface ChangedExpenses {
  since: Date;
  docs: QueryDocumentSnapshot[];
}

const CHANGED_PAGE = 500;

const keyOf = (parts: unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 20);

/** The fields of a snapshot no figure of Rendimenti reads. */
const UNREAD_SNAPSHOT_FIELDS = new Set(['note', 'previous', 'prices']);
const snapshotOnTheWire = (data: StoredData) =>
  jsonValue(Object.fromEntries(Object.entries(data).filter(([field]) => !UNREAD_SNAPSHOT_FIELDS.has(field)))) as StoredData;

function present(doc: { id: string; createTime?: Timestamp; data(): StoredData | undefined }, field: string): PresentDocument[] {
  const date = doc.data()?.[field];
  return doc.createTime && date instanceof Timestamp ? [{ id: doc.id, createTime: preciseIso(doc.createTime), date: calendarDate(date) }] : [];
}

/** Every expense changed since the copy, a day's margin included. What the fingerprint read is enough only if it is whole and reaches that far. */
async function changedExpenses(tx: Transaction, ownerId: string, capturedAt: Timestamp, known: ChangedExpenses | null): Promise<QueryDocumentSnapshot[]> {
  const since = new Date(capturedAt.toMillis() - EXPENSE_CHANGE_MARGIN_MS);
  if (known && known.since <= since) return known.docs;
  const pages = adminDb.collection('expenses').where('userId', '==', ownerId).where('updatedAt', '>', since).orderBy('updatedAt').select('date', 'updatedAt').limit(CHANGED_PAGE);
  // `updatedAt` is selected too: `startAfter` reads the field it orders by from the last document.
  const docs: QueryDocumentSnapshot[] = [];
  let page: Query = pages;
  for (;;) {
    const found = await tx.get(page);
    docs.push(...found.docs);
    if (found.size < CHANGED_PAGE) return docs;
    page = pages.startAfter(found.docs[found.docs.length - 1]);
  }
}

/** The documents of the month now, plus the copied ones that are no longer in it. */
async function presentOf(tx: Transaction, ownerId: string, collection: string, field: string, month: ItalyMonth, copied: CapturedRow[]): Promise<PresentDocument[]> {
  const ofMonth = await tx.get(
    adminDb.collection(collection).where('userId', '==', ownerId).where(field, '>=', italyMonthStart(month)).where(field, '<=', italyMonthEnd(month)),
  );
  const found = new Set(ofMonth.docs.map((doc) => doc.id));
  const elsewhere = await readAll(tx, copied.filter((row) => !found.has(row.id)).map((row) => adminDb.collection(collection).doc(row.id)));
  return [...ofMonth.docs, ...elsewhere].flatMap((doc) => present(doc, field));
}

const readAll = async (tx: Transaction, refs: DocumentReference[]) => (refs.length > 0 ? tx.getAll(...refs) : []);

/**
 * Of the expenses the copied dividends name and the copy does not hold, those dated in a closed month that moved their
 * account: a pending or skipped credit is no proof of a payment there either (D-REN76).
 */
async function closedRowsNamed(tx: Transaction, ownerId: string, rows: CapturedRows, month: ItalyMonth): Promise<string[]> {
  const copied = new Set(rows.expenses.map((row) => row.id));
  const named = new Set(rows.dividends.map(copiedIncomeId).filter((id): id is string => id !== undefined && !copied.has(id)));
  const docs = await readAll(tx, [...named].map((id) => adminDb.collection('expenses').doc(id)));
  return docs
    .filter((doc) => doc.data()?.userId === ownerId && expenseWaits({ ...doc.data(), id: doc.id }) === null)
    .flatMap((doc) => present(doc, 'date'))
    .filter((doc) => monthIndex(italyMonthOf(doc.date)) < monthIndex(month))
    .map((doc) => doc.id);
}

/** What is wrong with the pair before its rows are looked at, or null. */
function pairProblem(ownerId: string, month: ItalyMonth, snapshot: StoredData, copy: StoredData | undefined): WithheldReason | null {
  if (typeof snapshot.captureId !== 'string') return 'no-copy';
  if (!copy) return 'mismatch';
  if (copy.schemaVersion !== CAPTURE_SCHEMA_VERSION) return 'unreadable';
  const { capturedAt } = copy;
  const isOfMonth = (data: StoredData) => data.userId === ownerId && data.year === month.year && data.month === month.month;
  const isSamePair =
    isOfMonth(snapshot) &&
    isOfMonth(copy) &&
    copy.captureId === snapshot.captureId &&
    capturedAt instanceof Timestamp &&
    snapshot.updatedAt instanceof Timestamp &&
    snapshot.updatedAt.isEqual(capturedAt) &&
    copy.captureDay === getItalyDateIso(calendarDate(capturedAt)) &&
    monthIndex(italyMonthOf(calendarDate(capturedAt))) === monthIndex(month);
  if (!isSamePair) return 'mismatch';
  return copy.oversize === true ? 'oversize' : null;
}

/**
 * The running month for `ownerId` at the transaction's instant.
 *
 * @param known - What the fingerprint already read of the changed expenses; null when it could not read them all
 */
export async function readRunningMonthIn(tx: Transaction, ownerId: string, now: Date, known: ChangedExpenses | null): Promise<RunningMonthCapture> {
  const month = italyMonthOf(now);
  const label = italyMonthLabel(month);
  const [storedSnapshot, storedCopy] = await Promise.all([
    tx.get(adminDb.collection(SNAPSHOTS_COLLECTION).doc(`${ownerId}-${month.year}-${month.month}`)),
    tx.get(adminDb.collection(SNAPSHOT_CAPTURES_COLLECTION).doc(ownerId)),
  ]);
  const snapshot = storedSnapshot.data();
  if (!snapshot || !snapshotHasFigures(snapshot)) return { ...month, state: 'none', captureKey: keyOf([ownerId, label, 'none']) };

  const withheld = (reason: WithheldReason): RunningMonthCapture => ({
    ...month,
    state: 'withheld',
    reason,
    captureKey: keyOf([ownerId, label, 'withheld', reason, snapshot.captureId ?? null]),
  });
  const copy = storedCopy.data();
  const problem = pairProblem(ownerId, month, snapshot, copy);
  if (problem || !copy) return withheld(problem ?? 'mismatch');

  const capturedAt = copy.capturedAt as Timestamp;
  const captureDay = copy.captureDay as string;
  const rows = typeof copy.rows === 'string' ? readCopiedRows(copy.rows, month) : null;
  const incomeLinks = rows ? readCopiedLinks(copy.rows as string) : null;
  if (!rows || incomeLinks === null) return withheld('unreadable');
  if (hasFutureTrade(rows, captureDay)) return withheld('future-trade');

  const [expenses, trades, dividends] = await Promise.all([
    changedExpenses(tx, ownerId, capturedAt, known).then((docs) => docs.flatMap((doc) => present(doc, 'date'))),
    presentOf(tx, ownerId, ASSET_TRANSACTIONS_COLLECTION, 'date', month, rows.trades),
    presentOf(tx, ownerId, 'dividends', 'paymentDate', month, rows.dividends),
  ]);
  const moves = resolveMoves(rows, { expenses, trades, dividends }, month, preciseIso(capturedAt));
  if (moves.moved) return withheld('moved');

  const { removed } = moves;
  const left: CapturedRows = {
    expenses: rows.expenses.filter((row) => !removed.expenses.has(row.id)),
    trades: rows.trades.filter((row) => !removed.trades.has(row.id)),
    dividends: rows.dividends.filter((row) => !removed.dividends.has(row.id)),
    contributions: rows.contributions,
  };
  const closedRowIds = new Set(await closedRowsNamed(tx, ownerId, left, month));
  const { sources, waiting } = countMovements(left, captureDay, closedRowIds);
  // What waits is in the key too: a dividend can start to count because its row moved, with no copied id removed.
  const outOfTheCopy = [removed.expenses, removed.trades, removed.dividends].map((ids) => [...ids].sort());
  const captureKey = keyOf([ownerId, label, 'ready', null, copy.captureId, outOfTheCopy, waiting.map(({ source, row }) => `${source}:${row.id}`).sort()]);
  return { ...month, state: 'ready', captureKey, captureDay, snapshot: snapshotOnTheWire(snapshot), sources, waiting, ...(incomeLinks ? { incomeLinks } : {}) };
}
