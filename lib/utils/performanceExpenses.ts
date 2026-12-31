/**
 * The answer of `POST /api/performance/expenses`, as it travels (doc/rendimenti-review/ren12a.md § 2).
 */

import type { Expense } from '@/types/expenses';
import type { RunningMonthCapture } from '@/lib/utils/runningMonth';

/**
 * The fields of a row the readers of Rendimenti and of the PDF use. A list and not the whole
 * document: notes, links and the settlement's bookkeeping stay on the server, and a nested
 * Timestamp could not be told from an object at the other end.
 */
export const PERFORMANCE_EXPENSE_FIELDS = [
  'id',
  'userId',
  'type',
  'categoryId',
  'categoryName',
  'subCategoryId',
  'subCategoryName',
  'amount',
  'currency',
  'linkedCashAssetId',
  'transferCashAssetId',
  // A pending row has moved no account yet: without the flag its legs would look applied (ren15a.md § 3).
  'balancePending', 'expectedFrom', 'settlementSkipped', 'transferFeeExpenseId', 'feeOfTransferId', 'debtAssetId',
  'feeOfTradeId',
  'aggregateCount',
] as const satisfies readonly (keyof Expense)[];

const DATE_FIELDS = ['date', 'createdAt', 'updatedAt'] as const;

/** A row on the wire: the fields above, the dates as ISO strings. */
export type PerformanceExpenseWire = Pick<Expense, (typeof PERFORMANCE_EXPENSE_FIELDS)[number]> & Record<(typeof DATE_FIELDS)[number], string>;

export const PERFORMANCE_WIRE_VERSION = 2;

export interface PerformanceExpensesAnswer {
  version?: number;
  fingerprint: string | null;
  /** The running month's snapshot and movements, at the instant of the rest (ren15b.md § 4.2). In both modes. */
  capture: RunningMonthCapture;
  /** Only in mode `flows`. */
  rows?: PerformanceExpenseWire[];
  transfers?: PerformanceExpenseWire[];
}

export function toPerformanceExpenseWire(row: Expense): PerformanceExpenseWire {
  const wire: Record<string, unknown> = {};
  for (const field of PERFORMANCE_EXPENSE_FIELDS) if (row[field] !== undefined) wire[field] = row[field];
  for (const field of DATE_FIELDS) wire[field] = row[field].toISOString();
  return wire as unknown as PerformanceExpenseWire;
}

export function fromPerformanceExpenseWire(wire: PerformanceExpenseWire): Expense {
  return { ...wire, date: new Date(wire.date), createdAt: new Date(wire.createdAt), updatedAt: new Date(wire.updatedAt) };
}
