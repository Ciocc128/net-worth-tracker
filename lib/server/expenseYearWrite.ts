/**
 * One year of the expense totals and of its daily cells, read and written as a PAIR
 * (doc/rendimenti-review/ren15a.md § 3, D-REN66, D-REN68).
 *
 * Every write of `expense-days`, deletion included, also writes `expense-totals` in the same batch and holds only
 * if the monthly document has not changed since it was read. So two rebuilds of a year cannot both approve its
 * size, and an older reading of the rows cannot overwrite a newer one. Read the documents FIRST, then the rows.
 *
 * It takes the Firestore it works on, as `expenseTotalsRebuildAll.ts` does: scripts and seeds never import the app's Admin.
 */

import { randomUUID } from 'node:crypto';
import { Timestamp, type DocumentSnapshot, type Firestore } from 'firebase-admin/firestore';
import type { Expense } from '@/types/expenses';
import {
  EXPENSE_DAYS_COLLECTION,
  EXPENSE_DAYS_SCHEMA_VERSION,
  EXPENSE_TOTALS_COLLECTION,
  EXPENSE_TOTALS_SCHEMA_VERSION,
  expenseTotalsDocId,
  type ExpenseDaysYear,
  type ExpenseTotalsMonth,
  type ExpenseTotalsYear,
} from '@/types/expenseTotals';
import { buildMonthTotals, buildYearTotals, expenseTotalsYearFromData, italyMonthEnd, italyMonthOf, italyMonthStart, monthIndex, monthKeyOf, rowsByMonth } from '@/lib/utils/expenseTotals';
import { EXPENSE_DAYS_MAX_BYTES, buildMonthDays, emptyExpenseDaysYear, firestoreDocumentBytes } from '@/lib/utils/expenseDays';
import { toDate } from '@/lib/utils/dateHelpers';

/** How many times a rebuild starts again after someone else wrote the same year. */
export const EXPENSE_YEAR_RETRIES = 3;

export function expenseFromDoc(id: string, data: FirebaseFirestore.DocumentData): Expense {
  return {
    id,
    ...data,
    date: toDate(data.date),
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  } as Expense;
}

// ─── Reading ────────────────────────────────────────────────────────────────

/** The two documents of a year as they were read, and what the next write must still find there. */
export interface ExpenseYearState {
  year: number;
  /** Null: no document. */
  totals: ExpenseTotalsYear | null;
  /** The monthly document's `updateTime`: the condition of the write. Null: it must still be missing. */
  updateTime: Timestamp | null;
  days: ExpenseDaysYear | null;
}

export const missingExpenseYear = (year: number): ExpenseYearState => ({ year, totals: null, updateTime: null, days: null });

export function expenseYearState(year: number, totals?: DocumentSnapshot, days?: DocumentSnapshot): ExpenseYearState {
  return {
    year,
    totals: totals?.exists ? expenseTotalsYearFromData(totals.data()!) : null,
    updateTime: totals?.exists ? (totals.updateTime ?? null) : null,
    days: days?.exists ? (days.data() as ExpenseDaysYear) : null,
  };
}

const refsOf = (db: Firestore, userId: string, year: number) => {
  const id = expenseTotalsDocId(userId, year);
  return { totals: db.collection(EXPENSE_TOTALS_COLLECTION).doc(id), days: db.collection(EXPENSE_DAYS_COLLECTION).doc(id) };
};

export async function readExpenseYear(db: Firestore, userId: string, year: number): Promise<ExpenseYearState> {
  const refs = refsOf(db, userId, year);
  const [totals, days] = await db.getAll(refs.totals, refs.days);
  return expenseYearState(year, totals, days);
}

/** Every year of an account with either document, by year. */
export async function readExpenseYears(db: Firestore, userId: string): Promise<Map<number, ExpenseYearState>> {
  const ofUser = (name: string) => db.collection(name).where('userId', '==', userId).get();
  // One after the other, never together: two queries do not share an instant. A rebuild that commits in between leaves
  // the OLD monthly document here, so the next write is a conflict; the other way round old daily cells would pass.
  const totals = await ofUser(EXPENSE_TOTALS_COLLECTION);
  const days = await ofUser(EXPENSE_DAYS_COLLECTION);
  const byYear = (snap: typeof totals) => new Map(snap.docs.map((doc) => [Number(doc.data().year), doc]));
  const [totalsOf, daysOf] = [byYear(totals), byYear(days)];
  return new Map([...new Set([...totalsOf.keys(), ...daysOf.keys()])].map((year) => [year, expenseYearState(year, totalsOf.get(year), daysOf.get(year))]));
}

export async function readExpenseYearRows(db: Firestore, userId: string, year: number): Promise<Expense[]> {
  const snap = await db
    .collection('expenses')
    .where('userId', '==', userId)
    .where('date', '>=', Timestamp.fromDate(italyMonthStart({ year, month: 1 })))
    .where('date', '<=', Timestamp.fromDate(italyMonthEnd({ year, month: 12 })))
    .get();
  return snap.docs.map((doc) => expenseFromDoc(doc.id, doc.data()));
}

/** Whether a year's monthly document can be patched month by month; otherwise it is built whole. */
export const hasUsableTotals = (state: ExpenseYearState): boolean => state.totals?.schemaVersion === EXPENSE_TOTALS_SCHEMA_VERSION;

// ─── Building ───────────────────────────────────────────────────────────────

export interface ExpenseYearWrite {
  /** The monthly document after the write. */
  totals: ExpenseTotalsYear;
  /** The months this write replaces, or the whole document. */
  months: number[] | 'all';
  /** The daily document after the write; null: it stays as it is. */
  days: ExpenseDaysYear | null;
  /** The size of the daily document before the limit decided, 0 when there is none to write. */
  daysBytes: number;
}

const daysBytesOf = (days: ExpenseDaysYear) => firestoreDocumentBytes(EXPENSE_DAYS_COLLECTION, expenseTotalsDocId(days.userId, days.year), days);

/**
 * What a rebuild writes, from rows read AFTER `state`. Only months closed at `now` get daily cells and the
 * identifier that ties the two documents together: the running month is read from its rows, and the rows of a
 * future one still wait for their date.
 *
 * @param months - The months rebuilt (1–12), or 'all'. An `oversize` marker outlives a rebuild of single months:
 *   only the whole year says whether it fits again.
 * @param rows - Every row of those months (rows of other months are ignored)
 */
export function buildExpenseYearWrite(userId: string, state: ExpenseYearState, months: number[] | 'all', rows: Expense[], now: Date): ExpenseYearWrite {
  const { year } = state;
  const byMonth = rowsByMonth(year, rows);
  const totals: ExpenseTotalsYear = months === 'all' ? buildYearTotals(userId, year, rows, now) : { ...state.totals!, months: { ...state.totals!.months } };
  const rebuilt = months === 'all' ? Array.from({ length: 12 }, (_, i) => i + 1) : months;
  const kept = months !== 'all' && state.days?.schemaVersion === EXPENSE_DAYS_SCHEMA_VERSION ? state.days : null;
  const days = kept ? { ...kept, months: { ...kept.months } } : emptyExpenseDaysYear(userId, year);
  const rebuildId = randomUUID();
  const running = monthIndex(italyMonthOf(now));
  let closed = 0;
  for (const month of rebuilt) {
    const key = monthKeyOf(month);
    const ofMonth = byMonth.get(month) ?? [];
    const entry: ExpenseTotalsMonth = months === 'all' ? totals.months[key]! : { builtAt: now, ...buildMonthTotals(ofMonth) };
    if (monthIndex({ year, month }) < running) {
      closed += 1;
      entry.rebuildId = rebuildId;
      if (!days.oversize) days.months[key] = { rebuildId, ...buildMonthDays(ofMonth, entry) };
    }
    totals.months[key] = entry;
  }
  // Nothing closed was rebuilt, or the year is already known not to fit.
  if (days.oversize || (closed === 0 && months !== 'all')) return { totals, months, days: null, daysBytes: 0 };
  const daysBytes = daysBytesOf(days);
  return { totals, months, days: daysBytes > EXPENSE_DAYS_MAX_BYTES ? emptyExpenseDaysYear(userId, year, true) : days, daysBytes };
}

// ─── Writing ────────────────────────────────────────────────────────────────

/** NOT_FOUND, ALREADY_EXISTS, FAILED_PRECONDITION, ABORTED: someone else wrote the year since it was read. */
const CONFLICT_CODES = new Set([5, 6, 9, 10]);

/** The year changed after it was read: nothing was written. Read it again and start over. */
export class ExpenseYearConflict extends Error {}

/** The longest pause before the first new attempt; the next ones are four times as long (at most 5.25 seconds in all). */
const RETRY_PAUSE_MS = 250;

/**
 * Runs `body` again while it finds the year changed by someone else. The pause is random because rebuilds of one year
 * that start together would otherwise collide again at every attempt. It makes giving up rare, not impossible: six at once
 * on the emulator still lost 4 rebuilds of 360, and the nightly check repairs those.
 */
export async function againOnConflict<T>(body: (attempt: number) => Promise<T>, retries = EXPENSE_YEAR_RETRIES): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await body(attempt);
    } catch (error) {
      if (!(error instanceof ExpenseYearConflict) || attempt >= retries) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, Math.random() * RETRY_PAUSE_MS * 4 ** attempt));
  }
}

async function commitPair(batch: FirebaseFirestore.WriteBatch): Promise<Timestamp> {
  try {
    const [monthly] = await batch.commit();
    return monthly.writeTime;
  } catch (error) {
    if (CONFLICT_CODES.has((error as { code?: number }).code ?? -1)) throw new ExpenseYearConflict('The year was written by someone else', { cause: error });
    throw error;
  }
}

/** Writes both documents at once, only if the monthly one is still `state`'s. Returns the state it leaves. */
export async function commitExpenseYear(db: Firestore, userId: string, state: ExpenseYearState, write: ExpenseYearWrite): Promise<ExpenseYearState> {
  const refs = refsOf(db, userId, state.year);
  const batch = db.batch();
  if (!state.updateTime) batch.create(refs.totals, write.totals);
  else {
    // `update` takes the condition and `set` does not: naming every top-level field replaces the document.
    const patch = write.months === 'all' ? { ...write.totals } : Object.fromEntries(write.months.map((month) => [`months.${monthKeyOf(month)}`, write.totals.months[monthKeyOf(month)]]));
    batch.update(refs.totals, patch, { lastUpdateTime: state.updateTime });
  }
  if (write.days) batch.set(refs.days, write.days);
  const updateTime = await commitPair(batch);
  return { year: state.year, totals: write.totals, updateTime, days: write.days ?? state.days };
}

/** Deletes both documents of a year left without rows, under the same condition. */
export async function deleteExpenseYear(db: Firestore, userId: string, state: ExpenseYearState): Promise<void> {
  const refs = refsOf(db, userId, state.year);
  const batch = db.batch();
  batch.delete(refs.totals, state.updateTime ? { lastUpdateTime: state.updateTime } : { exists: false });
  batch.delete(refs.days);
  await commitPair(batch);
}
