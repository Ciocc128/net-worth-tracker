/**
 * What the copy of the running month says, decided without Firestore — doc/rendimenti-review/ren15b.md §§ 2.1, 4.1, 4.3
 * (D-REN76, D-REN78). Used on the server only: `lib/server/runningMonthReader.ts` reads the documents and asks here.
 *
 * Three questions, in this order: can the copied rows be trusted as they are, did a movement change month since, and
 * which of those left moved the money by the capture day.
 */
import type { Expense } from '@/types/expenses';
import type { ItalyMonth } from '@/types/expenseTotals';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import { hasNoDay } from '@/lib/utils/expectedPeriod';
import { italyMonthOf, monthIndex } from '@/lib/utils/expenseTotals';
import type { CapturedRow, CapturedRows, CaptureSourceName, WaitingRow } from '@/lib/utils/runningMonth';

export const CAPTURE_SOURCES: readonly CaptureSourceName[] = ['expenses', 'trades', 'dividends', 'contributions'];

interface SourceRules {
  /** The date that says the movement's month. */
  date: string;
  /** Dates a reader revives, beside the first; may be absent. */
  otherDates: string[];
  /** The instant that puts the row in the month of the copy, as the writer chose it. */
  monthDate: (row: Record<string, unknown>) => unknown;
  /** Texts without which the row belongs to nothing, or nobody can say which way it counts. */
  names: string[];
  /** Figures without which the row means nothing, and those that may be absent. */
  figures: string[];
  otherFigures: string[];
  /** What travels besides the dates and the figures. Free text and bookkeeping stay on the server. */
  fields: string[];
}

const RULES: Record<CaptureSourceName, SourceRules> = {
  expenses: {
    date: 'date',
    otherDates: ['createdAt', 'updatedAt'],
    monthDate: (row) => row.date,
    names: ['type'],
    figures: ['amount'],
    otherFigures: [],
    fields: [
      'id', 'userId', 'type', 'categoryId', 'categoryName', 'subCategoryId', 'subCategoryName', 'currency',
      'linkedCashAssetId', 'transferCashAssetId', 'balancePending', 'settlementSkipped', 'feeOfTradeId',
    ],
  },
  trades: {
    date: 'date',
    otherDates: ['createdAt', 'updatedAt'],
    monthDate: (row) => row.date,
    names: ['assetId', 'type'],
    // Without `priceEur` the flow of the purchase is not a number: every trade is written with it.
    figures: ['quantity', 'pricePerUnit', 'priceEur'],
    otherFigures: ['fees', 'withheldTaxEur', 'indexationCoefficient'],
    fields: ['id', 'userId', 'assetId', 'type', 'linkedCashAssetId', 'settlementSkipped', 'feeExpenseId', 'isBaseline'],
  },
  dividends: {
    date: 'paymentDate',
    otherDates: [],
    monthDate: (row) => row.paymentDate,
    names: ['assetId'],
    figures: ['netAmount'],
    otherFigures: ['netAmountEur', 'grossAmount', 'grossAmountEur', 'taxAmount', 'taxAmountEur', 'exchangeRate'],
    fields: ['id', 'assetId', 'expenseId', 'currency'],
  },
  contributions: {
    date: 'date',
    otherDates: ['createdAt'],
    // The month the fund's value moved in (`valueEffectMonth`), not the accounting one.
    monthDate: (row) => row.createdAt ?? row.date,
    names: ['assetId', 'source'],
    figures: ['amount'],
    otherFigures: ['taxYear'],
    fields: ['id', 'userId', 'assetId', 'source', 'deductible', 'linkedExpenseId', 'sourceCashAssetId'],
  },
};

const isAbsent = (value: unknown) => value === undefined || value === null;

/**
 * An ISO instant cut to the millisecond, or null. The copy keeps nine decimals where the stored instant had them.
 * Read back and compared: `Date.parse` takes 30 February for 2 March.
 */
function isoDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cut = value.replace(/(\.\d{3})\d+Z$/, '$1Z').replace(/(:\d{2})Z$/, '$1.000Z');
  const instant = Date.parse(cut);
  return !Number.isNaN(instant) && new Date(instant).toISOString() === cut ? cut : null;
}

/**
 * A copied row checked and reduced to what a reader uses, or null when a date, a name or a figure is not one, or the
 * row is not of the month copied.
 */
function readRow(row: unknown, rules: SourceRules, month: ItalyMonth): CapturedRow | null {
  if (!row || typeof row !== 'object') return null;
  const source = row as Record<string, unknown>;
  if (typeof source.id !== 'string' || source.id === '' || isoDate(source.createTime) === null) return null;
  const out: Record<string, unknown> = {};
  for (const field of rules.fields) if (!isAbsent(source[field])) out[field] = source[field];
  for (const field of [rules.date, ...rules.otherDates]) {
    if (isAbsent(source[field]) && field !== rules.date) continue;
    const date = isoDate(source[field]);
    if (date === null) return null;
    out[field] = date;
  }
  const monthDate = isoDate(rules.monthDate(source));
  if (monthDate === null || monthIndex(italyMonthOf(new Date(monthDate))) !== monthIndex(month)) return null;
  if (rules.names.some((field) => typeof source[field] !== 'string' || source[field] === '')) return null;
  for (const field of [...rules.figures, ...rules.otherFigures]) {
    if (isAbsent(source[field]) && !rules.figures.includes(field)) continue;
    if (typeof source[field] !== 'number' || !Number.isFinite(source[field])) return null;
    out[field] = source[field];
  }
  // The expected period decides whether the row counts (`hasNoDay`), and no reader needs it afterwards.
  if (!isAbsent(source.expectedFrom)) out.expectedFrom = source.expectedFrom;
  return out as CapturedRow;
}

/** The four lists of the copy of `month`, or null when one of them cannot be trusted (`unreadable`). */
export function readCopiedRows(json: string, month: ItalyMonth): CapturedRows | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const out = {} as CapturedRows;
  for (const name of CAPTURE_SOURCES) {
    const list = (parsed as Record<string, unknown>)[name];
    if (!Array.isArray(list)) return null;
    const rows = list.map((row) => readRow(row, RULES[name], month));
    if (rows.some((row) => row === null)) return null;
    out[name] = rows as CapturedRow[];
    if (new Set(out[name].map((row) => row.id)).size !== list.length) return null;
  }
  return out;
}

const dayOf = (row: CapturedRow, field: string) => getItalyDateIso(new Date(row[field] as string));

/** A trade dated after the capture day cannot be entered today: found, the month is withheld. */
export const hasFutureTrade = (rows: CapturedRows, captureDay: string) => rows.trades.some((row) => dayOf(row, RULES.trades.date) > captureDay);

/** A document as it stands now. `createTime` is Firestore's own, with nine decimals: two of them sort as strings. */
export interface PresentDocument {
  id: string;
  createTime: string;
  date: Date;
}
export type PresentDocuments = Record<'expenses' | 'trades' | 'dividends', PresentDocument[]>;

/**
 * What changed month since the copy (§ 4.3), by original id.
 *
 * @param present - For each source, at least every document changed since the copy, or now dated in the month
 * @returns `moved` when a row came INTO the month from another one: it was already there, elsewhere, when the copy was
 *   taken, so the copy and the closed months would both be without it. Else the copied ids now dated in a closed month
 */
export function resolveMoves(rows: CapturedRows, present: PresentDocuments, month: ItalyMonth, capturedAt: string): { moved: true } | { moved: false; removed: Record<keyof PresentDocuments, Set<string>> } {
  const removed = { expenses: new Set<string>(), trades: new Set<string>(), dividends: new Set<string>() };
  for (const name of ['expenses', 'trades', 'dividends'] as const) {
    const copied = new Set(rows[name].map((row) => row.id));
    for (const document of present[name]) {
      const distance = monthIndex(italyMonthOf(document.date)) - monthIndex(month);
      if (distance === 0 && !copied.has(document.id) && document.createTime <= capturedAt) return { moved: true };
      if (distance < 0 && copied.has(document.id)) removed[name].add(document.id);
    }
  }
  return { moved: false, removed };
}

/** Why a copied expense does not count yet, or null when it does. */
function expenseWaits(row: CapturedRow, captureDay: string): WaitingRow['reason'] | null {
  if (row.balancePending === true) return 'balance-pending';
  if (hasNoDay(row as unknown as Pick<Expense, 'expectedFrom' | 'type'>)) return 'no-day';
  if (dayOf(row, RULES.expenses.date) > captureDay) return 'after-capture-day';
  // A transfer still counts for the leg that moved: REN1 reads which one was skipped.
  const skipped = row.settlementSkipped;
  if (row.type !== 'transfer' && Array.isArray(skipped) && skipped.includes(row.linkedCashAssetId)) return 'settlement-skipped';
  return null;
}

/**
 * The one rule of § 2.1: which copied movements count in the running month, and which wait.
 *
 * @param rows - The copy, already without what moved to a closed month
 * @param closedRowIds - The expenses named by a copied dividend that are dated in a closed month today
 */
export function countMovements(rows: CapturedRows, captureDay: string, closedRowIds: ReadonlySet<string>): { sources: CapturedRows; waiting: WaitingRow[] } {
  const waiting: WaitingRow[] = [];
  const keep = (source: CaptureSourceName, reasonOf: (row: CapturedRow) => WaitingRow['reason'] | null) =>
    rows[source].filter((row) => {
      const reason = reasonOf(row);
      if (reason) waiting.push({ source, reason, row });
      return reason === null;
    });
  const expenses = keep('expenses', (row) => expenseWaits(row, captureDay));
  const counted = new Set(expenses.map((row) => row.id));
  // The row of a dividend is born with its payment: without one nothing was paid, whatever the date says.
  const dividends = keep('dividends', ({ expenseId }) => {
    if (typeof expenseId !== 'string' || expenseId === '') return 'not-paid';
    return counted.has(expenseId) || closedRowIds.has(expenseId) ? null : 'row-not-counted';
  });
  return { sources: { expenses, trades: rows.trades, dividends, contributions: rows.contributions }, waiting };
}
