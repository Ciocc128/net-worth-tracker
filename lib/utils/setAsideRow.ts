/**
 * The facts of ONE row set aside (doc/impegni-da-pagare/README.md § 9.4): whether it is, and what the document stores.
 *
 * Apart from `judgedMonth.ts`, which reads whole periods and writes the sentences, because `expenseService`,
 * `useExpenses` and `expenseWindows` are in the first load of almost every page: what they import, every page pays
 * for (doc/guide/velocita.md). Keep it free of wording and of period logic.
 */

import type { Expense } from '@/types/expenses';
import { canLackDay, monthKeyOf } from '@/lib/utils/expectedPeriod';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import { getExpenseDate } from '@/lib/utils/expenseHelpers';
import { isSeriesRow } from '@/lib/utils/recurringReminders';

const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The fields that decide whether a row is set aside. */
export type SetAsideRow = Pick<
  Expense,
  'type' | 'date' | 'excludeFromBudget' | 'spendingMonth' | 'isRecurring' | 'recurringParentId' | 'isInstallment' | 'installmentParentId'
>;

/** The Italian month «YYYY-MM» of the row's date. */
export const dateMonthOf = (row: Pick<Expense, 'date'>): string => monthKeyOf(getItalyDateIso(getExpenseDate(row.date)));

/**
 * The ONE test of «this row is set aside». A field left behind on a row that no longer qualifies (a category moved to
 * debt or income, a malformed value, a date brought back to the month itself) is ignored, as `hasNoDay` does.
 */
export function isSetAside(row: SetAsideRow): boolean {
  const month = row.spendingMonth;
  if (typeof month !== 'string' || !MONTH_KEY.test(month)) return false;
  if (!canLackDay(row.type) || row.excludeFromBudget === true || isSeriesRow(row)) return false;
  return month < dateMonthOf(row);
}

/** What the document stores: the month only while it means something, so a row that stops being set aside drops it. */
export function spendingMonthToStore(row: SetAsideRow): string | undefined {
  return isSetAside(row) ? row.spendingMonth : undefined;
}

export const toMonthKey = (year: number, month: number): string => `${year}-${String(month).padStart(2, '0')}`;

/** The months a period covers, both ends included. */
export interface MonthRange {
  from: string;
  to: string;
}

/** Every month of a range, for the read of the rows set aside in them. */
export function monthsOfRange({ from, to }: MonthRange): string[] {
  const months: string[] = [];
  let [year, month] = from.split('-').map(Number);
  for (let key = from; key <= to; key = toMonthKey(year, month)) {
    months.push(key);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months;
}
