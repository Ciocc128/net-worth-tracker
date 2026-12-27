/**
 * Which spending a JUDGEMENT reads (doc/impegni-da-pagare/README.md § 9.1). Every row has two readings:
 * the money (what moved, by `date`: totals, savings, bars, accounts) and the judgement (what a month is
 * compared on: the ceiling, the budgets, «Andamento del mese», the change in spending). This module is the
 * one place that says which month the judgement reads a row in.
 *
 *   - «Fuori dal budget» belongs to no month (D-IM25): every comparison takes it out of BOTH sides.
 *   - A row SET ASIDE (`spendingMonth`, § 9.4) belongs to the month it was decided in, not to the one it is paid in.
 *   - Every other row belongs to the Italian month of its date.
 *
 * Income and transfers never pass through here. The judgement is always an explicit choice of the caller: the
 * readers shared with Panoramica, Centri di costo and the periodic emails stay on the money.
 */

import type { Expense } from '@/types/expenses';
import { canLackDay, monthKeyOf, monthNameOf } from '@/lib/utils/expectedPeriod';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import { getExpenseDate } from '@/lib/utils/expenseHelpers';
import { periodToRange, type Period } from '@/lib/utils/period';
import { isSeriesRow } from '@/lib/utils/recurringReminders';

/** True when the row is money spent that no comparison reads. */
export function isLeftOutOfJudgement(row: Pick<Expense, 'type' | 'excludeFromBudget'>): boolean {
  return row.type !== 'income' && row.type !== 'transfer' && row.excludeFromBudget === true;
}

const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The fields that decide whether a row is set aside. */
export type SetAsideRow = Pick<
  Expense,
  'type' | 'date' | 'excludeFromBudget' | 'spendingMonth' | 'isRecurring' | 'recurringParentId' | 'isInstallment' | 'installmentParentId'
>;

const dateMonthOf = (row: Pick<Expense, 'date'>): string => monthKeyOf(getItalyDateIso(getExpenseDate(row.date)));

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

/** The month «YYYY-MM» a spending row is judged in; null for a «Fuori dal budget» row, which has none. */
export function judgedMonthOf(row: SetAsideRow): string | null {
  if (isLeftOutOfJudgement(row)) return null;
  return isSetAside(row) ? (row.spendingMonth as string) : dateMonthOf(row);
}

export const toMonthKey = (year: number, month: number): string => `${year}-${String(month).padStart(2, '0')}`;

// ─── The sets of a month (§ 9.1) ──────────────────────────────────────────────

/** The spending of a month, in sets that never overlap (§ 9.1). */
export interface MonthSpendingSets {
  /** X: «Fuori dal budget», paid this month. */
  excluded: Expense[];
  /** P: set aside in this month, paid or not. */
  setAside: Expense[];
  /** A: paid this month, set aside in an earlier one. */
  elsewhere: Expense[];
  /** S: every other row up to today. */
  spent: Expense[];
  /** C: every other row after today. */
  scheduled: Expense[];
}

/**
 * The debits of `rows` split for the month `monthKey`. `rows` are the month's own plus those set aside in it
 * (`withSetAsideOf`). The verdict, the estimate, the crossing day, the mosaic and the weekly email all read THIS
 * split, so they cannot disagree on what is left.
 */
export function splitMonthSpending(rows: readonly Expense[], monthKey: string, now: Date): MonthSpendingSets {
  const todayIso = getItalyDateIso(now);
  const sets: MonthSpendingSets = { excluded: [], setAside: [], elsewhere: [], spent: [], scheduled: [] };
  for (const row of rows) {
    if (row.type === 'income' || row.type === 'transfer' || row.amount >= 0) continue;
    if (isLeftOutOfJudgement(row)) sets.excluded.push(row);
    else if (isSetAside(row)) (row.spendingMonth === monthKey ? sets.setAside : sets.elsewhere).push(row);
    else if (getItalyDateIso(getExpenseDate(row.date)) > todayIso) sets.scheduled.push(row);
    else sets.spent.push(row);
  }
  return sets;
}

export const sumAmounts = (rows: readonly Expense[]): number => rows.reduce((sum, row) => sum + Math.abs(row.amount), 0);

/** Two reads of the same collection as one list, each row once. */
export function mergeRowsById(rows: readonly Expense[], extra: readonly Expense[]): Expense[] {
  const known = new Set(rows.map((row) => row.id));
  return [...rows, ...extra.filter((row) => !known.has(row.id))];
}

/** A month's own rows plus the ones set aside in it, which are always dated after it. */
export function withSetAsideOf(monthRows: readonly Expense[], judgedRows: readonly Expense[], monthKey: string): Expense[] {
  return mergeRowsById(monthRows, judgedRows.filter((row) => row.spendingMonth === monthKey && isSetAside(row)));
}

/** The spending judged in a year: what an annual budget has been used for. */
export function rowsJudgedInYear(rows: readonly Expense[], year: number): Expense[] {
  return rows.filter((row) => row.type !== 'income' && row.type !== 'transfer' && judgedMonthOf(row)?.startsWith(`${year}-`));
}

// ─── A period's comparison (§§ 9.3, 9.4) ──────────────────────────────────────

/** The months a period covers, both ends included. */
export interface MonthRange {
  from: string;
  to: string;
}

export function monthRangeOf(period: Period): MonthRange {
  const { from, to } = periodToRange(period);
  return { from: toMonthKey(from.getFullYear(), from.getMonth() + 1), to: toMonthKey(to.getFullYear(), to.getMonth() + 1) };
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

const isInRange = (month: string | null, range: MonthRange): boolean => month !== null && month >= range.from && month <= range.to;

/** Why euros inside a figure are not judged with it: the words are `leftOutPhrase`'s. */
export interface LeftOutReason {
  /** Some of them are «Fuori dal budget». */
  excluded: boolean;
  /** The months the others were set aside in, ascending. */
  setAsideIn: string[];
}

export const NO_LEFT_OUT_REASON: LeftOutReason = { excluded: false, setAsideIn: [] };

export function mergeReasons(a: LeftOutReason, b: LeftOutReason): LeftOutReason {
  return { excluded: a.excluded || b.excluded, setAsideIn: [...new Set([...a.setAsideIn, ...b.setAsideIn])].sort() };
}

/**
 * The rows a spending comparison reads, the euros it left out as a magnitude (`elsewhere`: the part set aside), and why. A row set aside is left out of
 * the period it is paid in, unless it was set aside inside the same `range` (a year that holds both months).
 */
export function splitJudgedRows(rows: readonly Expense[], range?: MonthRange): { judged: Expense[]; leftOut: number; elsewhere: number; reason: LeftOutReason } {
  const judged: Expense[] = [];
  let leftOut = 0;
  let elsewhere = 0;
  let excluded = false;
  const setAsideIn = new Set<string>();
  for (const row of rows) {
    if (isLeftOutOfJudgement(row)) excluded = true;
    else if (isSetAside(row) && !(range && isInRange(row.spendingMonth as string, range))) {
      setAsideIn.add(row.spendingMonth as string);
      elsewhere += Math.abs(row.amount);
    } else {
      judged.push(row);
      continue;
    }
    leftOut += Math.abs(row.amount);
  }
  return { judged, leftOut, elsewhere, reason: { excluded, setAsideIn: [...setAsideIn].sort() } };
}

/** The rows set aside inside `range` and paid after it: they are not in its real spending. */
export function setAsideBeyond(judgedRows: readonly Expense[], range: MonthRange): Expense[] {
  return judgedRows.filter((row) => isSetAside(row) && isInRange(row.spendingMonth as string, range) && dateMonthOf(row) > range.to);
}

/** An amount the page names beside a figure: under half a euro it would print «0 €», so it is not named. */
export function isNamedAmount(amount: number): boolean {
  return Math.round(amount) !== 0;
}

// ─── Words ────────────────────────────────────────────────────────────────────

/** «dicembre»; with its year only when it is twelve months or more from `reference`, where the name alone would mislead. */
export function monthNear(monthKey: string, reference: string): string {
  const index = (key: string) => Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7));
  return `${monthNameOf(monthKey)}${Math.abs(index(monthKey) - index(reference)) >= 12 ? ` ${monthKey.slice(0, 4)}` : ''}`;
}

/** «a dicembre», «ad aprile». */
export function inMonth(monthKey: string, reference: string): string {
  const name = monthNear(monthKey, reference);
  return `${/^[aeiou]/.test(name) ? 'ad' : 'a'} ${name}`;
}

/** «accantonati a dicembre», «accantonati in altri mesi» when they come from more than one. */
export function setAsidePhrase(setAsideIn: readonly string[], reference: string): string {
  return setAsideIn.length === 1 ? `accantonati ${inMonth(setAsideIn[0], reference)}` : 'accantonati in altri mesi';
}

/** What follows «di cui 300 €»: «fuori dal budget», «accantonati a dicembre», or both. `reference` is the month on screen. */
export function leftOutPhrase(reason: LeftOutReason, reference: string): string {
  if (reason.setAsideIn.length === 0) return 'fuori dal budget';
  return reason.excluded ? 'fuori dal budget o accantonati in altri mesi' : setAsidePhrase(reason.setAsideIn, reference);
}

/** «accantonata a dicembre» on the row itself, in Impegni, «Hai pagato?» and Movimenti; the year when it is not today's. */
export function describeSetAsideRow(row: SetAsideRow, todayIso: string): string | null {
  if (!isSetAside(row)) return null;
  const month = row.spendingMonth as string;
  const name = `${monthNameOf(month)}${month.slice(0, 4) === todayIso.slice(0, 4) ? '' : ` ${month.slice(0, 4)}`}`;
  return `accantonata ${/^[aeiou]/.test(name) ? 'ad' : 'a'} ${name}`;
}

/** The name of Andamento's dotted line, the month with everything back in: the legend and the chart both read it here. */
export function actualCurveLabel(reason: LeftOutReason): string {
  if (reason.setAsideIn.length === 0) return 'Con le spese fuori dal budget';
  return reason.excluded ? 'Con tutte le spese' : 'Con le spese già accantonate';
}
