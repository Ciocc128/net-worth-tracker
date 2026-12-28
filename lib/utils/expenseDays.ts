/**
 * The closed months of the expenses by Italian day and account (doc/rendimenti-review/ren15a.md, D-REN66–71).
 *
 * Pure: no SDK. A second document per year, `expense-days`, beside the monthly totals and written in the same
 * batch. A daily cell points to its monthly cell and adds only day, account and destination. Whatever a cell
 * could not say (another currency, a payment that has not moved its account yet) keeps the month on its rows.
 *
 * SERVER ONLY by use: no page reads the collection, so no page should import this file.
 */

import { fromZonedTime } from 'date-fns-tz';
import type { Expense } from '@/types/expenses';
import {
  EXPENSE_DAYS_SCHEMA_VERSION,
  EXPENSE_TOTALS_SCHEMA_VERSION,
  type ExpenseDaysCell,
  type ExpenseDaysMonth,
  type ExpenseDaysYear,
  type ExpenseTotalsMonth,
  type ExpenseTotalsYear,
  type ItalyMonth,
} from '@/types/expenseTotals';
import { ITALY_TIMEZONE, getItalyDateIso } from '@/lib/utils/dateHelpers';
import {
  AGGREGATED_ROW_PREFIX,
  EXPENSE_TOTALS_SUM_TOLERANCE,
  cellKeyOf,
  italyMonthEnd,
  italyMonthLabel,
  italyMonthOf,
  monthIndex,
  monthKeyOf,
  monthlyCellKey,
  rowFieldsOfCell,
  type DatedMonthRows,
} from '@/lib/utils/expenseTotals';

/** Above this many bytes the year keeps only its `oversize` marker. Firestore refuses a document past 1,048,576. */
export const EXPENSE_DAYS_MAX_BYTES = 921_600;

// ─── Building ───────────────────────────────────────────────────────────────

function rowsOnlyReason(rows: Expense[]): ExpenseDaysMonth['rowsOnly'] {
  // A missing currency means EUR, as everywhere else.
  if (rows.some((row) => (row.currency || 'EUR') !== 'EUR')) return 'currency';
  if (rows.some((row) => row.balancePending === true)) return 'pending';
  return null;
}

const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The daily cells of ONE closed month.
 *
 * @param rows - The month's rows, the same `monthTotals` was built from
 * @param monthTotals - The month as `buildMonthTotals` gave it: a daily cell names its cell by index
 */
export function buildMonthDays(rows: Expense[], monthTotals: Pick<ExpenseTotalsMonth, 'cells'>): Omit<ExpenseDaysMonth, 'rebuildId'> {
  const rowsOnly = rowsOnlyReason(rows);
  if (rowsOnly) return { rowsOnly, cells: [] };
  const indexOf = new Map(monthTotals.cells.map((cell, index) => [monthlyCellKey(cell), index]));
  const cells = new Map<string, ExpenseDaysCell>();
  for (const row of rows) {
    const cell = indexOf.get(cellKeyOf(row));
    if (cell === undefined) throw new Error('The monthly cells were built from other rows');
    const day = Number(getItalyDateIso(row.date).slice(8, 10));
    const account = row.linkedCashAssetId ?? '';
    const destination = row.transferCashAssetId ?? '';
    const amount = Number(row.amount) || 0;
    const key = JSON.stringify([cell, day, account, destination]);
    const current = cells.get(key);
    if (current) {
      current.sum += amount;
      current.count += 1;
    } else cells.set(key, { cell, day, account, destination, sum: amount, count: 1 });
  }
  return {
    rowsOnly: null,
    cells: [...cells.values()].sort(
      (a, b) => a.cell - b.cell || a.day - b.day || byCodeUnit(a.account, b.account) || byCodeUnit(a.destination, b.destination),
    ),
  };
}

export function emptyExpenseDaysYear(userId: string, year: number, oversize = false): ExpenseDaysYear {
  return { userId, year, schemaVersion: EXPENSE_DAYS_SCHEMA_VERSION, oversize, months: {} };
}

// ─── Size ───────────────────────────────────────────────────────────────────

const stringBytes = (value: string) => Buffer.byteLength(value, 'utf8') + 1;

function valueBytes(value: unknown): number {
  if (value === null || typeof value === 'boolean') return 1;
  if (typeof value === 'number') return 8;
  if (typeof value === 'string') return stringBytes(value);
  if (Array.isArray(value)) return value.reduce((sum: number, inner) => sum + valueBytes(inner), 0);
  if (value instanceof Date || (typeof value === 'object' && typeof (value as { toDate?: unknown }).toDate === 'function')) return 8;
  if (typeof value === 'object') return mapBytes(value as Record<string, unknown>);
  throw new Error(`No Firestore size for a ${typeof value}`);
}

/** A map counts as a document does: its names, its values and 32 bytes. */
const mapBytes = (map: Record<string, unknown>): number =>
  Object.entries(map).reduce((sum, [name, value]) => sum + stringBytes(name) + valueBytes(value), 32);

/**
 * The size Firestore gives a document of a root collection
 * (https://firebase.google.com/docs/firestore/storage-size, read on 2026-12-26). For the values `expense-days`
 * and `snapshot-captures` hold: strings, numbers, booleans, null, timestamps, arrays and maps.
 */
export function firestoreDocumentBytes(collection: string, docId: string, data: object): number {
  return stringBytes(collection) + stringBytes(docId) + 16 + mapBytes(data as Record<string, unknown>);
}

// ─── Reading ────────────────────────────────────────────────────────────────

/** Whether a month's two halves belong together, and what the daily one gives. */
export type ExpenseDaysPair =
  /** The daily cells stand for the rows. */
  | 'cells'
  /** The two match, and the daily one sends to the rows on purpose (`rowsOnly`, `oversize`). */
  | 'rows'
  /** Missing, from another write, or damaged: the rows are read, the nightly repair rebuilds it. */
  | 'broken';

const isWhole = (value: unknown, min: number, max: number): value is number => Number.isInteger(value) && (value as number) >= min && (value as number) <= max;

const daysInMonth = (m: ItalyMonth) => new Date(Date.UTC(m.year, m.month, 0)).getUTCDate();

/** The conditions of ren15a.md § 3: any doubt about the month means «broken». */
export function expenseDaysPairOf(m: ItalyMonth, totals: ExpenseTotalsMonth, year: ExpenseDaysYear | null | undefined): ExpenseDaysPair {
  if (!year || year.schemaVersion !== EXPENSE_DAYS_SCHEMA_VERSION) return 'broken';
  if (year.oversize) return 'rows';
  const days = year.months[monthKeyOf(m.month)];
  if (!days || !days.rebuildId || days.rebuildId !== totals.rebuildId) return 'broken';
  if (days.rowsOnly === 'currency' || days.rowsOnly === 'pending') return 'rows';
  if (days.rowsOnly !== null || !Array.isArray(days.cells)) return 'broken';
  const last = daysInMonth(m);
  const found = totals.cells.map(() => ({ sum: 0, count: 0 }));
  for (const cell of days.cells) {
    if (!cell || !isWhole(cell.cell, 0, totals.cells.length - 1) || !isWhole(cell.day, 1, last)) return 'broken';
    if (!Number.isFinite(cell.sum) || !isWhole(cell.count, 1, Number.MAX_SAFE_INTEGER)) return 'broken';
    if (typeof cell.account !== 'string' || typeof cell.destination !== 'string') return 'broken';
    found[cell.cell].sum += cell.sum;
    found[cell.cell].count += cell.count;
  }
  const agrees = totals.cells.every((cell, i) => found[i].count === cell.count && Math.abs(found[i].sum - cell.sum) <= EXPENSE_TOTALS_SUM_TOLERANCE);
  return agrees ? 'cells' : 'broken';
}

/**
 * The daily cells of one month as rows: `aggregatedRowsOf` with a real day and the accounts. Precise to
 * the day: noon Italian time is a placeholder.
 */
export function datedRowsOf(userId: string, m: ItalyMonth, totals: ExpenseTotalsMonth, days: ExpenseDaysMonth, excludeCategoryId?: string): Expense[] {
  const rows: Expense[] = [];
  days.cells.forEach((day, index) => {
    const cell = totals.cells[day.cell];
    if (excludeCategoryId && cell.categoryId === excludeCategoryId) return;
    const iso = `${italyMonthLabel(m)}-${String(day.day).padStart(2, '0')}`;
    rows.push({
      id: `${AGGREGATED_ROW_PREFIX}${iso}:${index}`,
      userId,
      ...rowFieldsOfCell(cell),
      amount: day.sum,
      currency: 'EUR',
      date: fromZonedTime(`${iso}T12:00:00.000`, ITALY_TIMEZONE),
      createdAt: totals.builtAt,
      updatedAt: totals.builtAt,
      aggregateCount: day.count,
      ...(day.account ? { linkedCashAssetId: day.account } : {}),
      ...(day.destination ? { transferCashAssetId: day.destination } : {}),
    });
  });
  return rows;
}

/** Of `months`, those whose cells stand for their rows, as rows (`ExpenseFlowSource.readDatedRows`). */
export function datedMonthRows(userId: string, years: ExpenseTotalsYear[], daysYears: ExpenseDaysYear[], months: ItalyMonth[], excludeCategoryId?: string): DatedMonthRows {
  const totalsOf = new Map(years.map((doc) => [doc.year, doc]));
  const daysOf = new Map(daysYears.map((doc) => [doc.year, doc]));
  const out: DatedMonthRows = new Map();
  for (const m of months) {
    const totals = totalsOf.get(m.year)?.months[monthKeyOf(m.month)];
    const year = daysOf.get(m.year);
    if (!totals || expenseDaysPairOf(m, totals, year) !== 'cells') continue;
    out.set(monthIndex(m), datedRowsOf(userId, m, totals, year!.months[monthKeyOf(m.month)]!, excludeCategoryId));
  }
  return out;
}

// ─── Repairing ──────────────────────────────────────────────────────────────

/** Whether a closed month was last rebuilt before it ended: its last hours may be missing (D-REN70). */
export function builtBeforeItsEnd(m: ItalyMonth, totals: ExpenseTotalsMonth): boolean {
  return totals.builtAt.getTime() < italyMonthEnd(m).getTime();
}

/**
 * The closed months of one year the nightly repair rebuilds, newest first (D-REN69): the pair does not match, or
 * the month was never rebuilt after it ended. An `oversize` year has no pair to repair. A year without usable
 * monthly totals is the nightly check's.
 */
export function monthsToRepair(totals: ExpenseTotalsYear | null, days: ExpenseDaysYear | null, now: Date): { month: number; rowCount: number }[] {
  if (!totals || totals.schemaVersion !== EXPENSE_TOTALS_SCHEMA_VERSION) return [];
  const running = monthIndex(italyMonthOf(now));
  const out: { month: number; rowCount: number }[] = [];
  for (let month = 12; month >= 1; month--) {
    const m = { year: totals.year, month };
    const entry = totals.months[monthKeyOf(month)];
    if (!entry || monthIndex(m) >= running) continue;
    const unpaired = entry.rowCount > 0 && expenseDaysPairOf(m, entry, days) === 'broken';
    if (unpaired || builtBeforeItsEnd(m, entry)) out.push({ month, rowCount: entry.rowCount });
  }
  return out;
}
