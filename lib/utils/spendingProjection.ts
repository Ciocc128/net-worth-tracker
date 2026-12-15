/**
 * The ONE month-end spending projection of the app (Panoramica, Tracciamento, Budget and the
 * budget emails all read it): a plain linear extrapolation of what is booked up to today, plus
 * the rows already dated after today as they are. SDK-free on purpose — the server's email
 * builders import it, and the narrative modules that used to own it pull the Firebase chain.
 */

/**
 * Where the month's spending lands if the current daily pace holds — a plain linear
 * extrapolation, stated as such in the UI ("al ritmo attuale"). Income is deliberately NOT
 * projected the same way: a salary lands once, so extrapolating it would be nonsense.
 * Null before the month has started or on a malformed calendar.
 */
export function projectMonthEndSpending(
  spentSoFar: number,
  dayOfMonth: number,
  daysInMonth: number,
): number | null {
  if (dayOfMonth < 1 || daysInMonth < 1) return null;
  return (spentSoFar / dayOfMonth) * daysInMonth;
}

/** The expense types that land once in the month (rent, an instalment): never scaled by the days left. */
export const FIXED_EXPENSE_TYPES: ReadonlySet<string> = new Set(['fixed', 'debt']);

/** What is booked in the month, split at today: the figures `projectMonthEnd` reads. */
export interface MonthEndSplit {
  /** Of `spentToDate`, the rows that land once (fixed and debt types; for «all spending», also the «Fuori dal budget» rows). */
  fixedToDate?: number;
  /** Everything booked up to today (the fixed share included). */
  spentToDate: number;
  /** Rows dated after today, as they are. */
  scheduled: number;
}

/**
 * The ONE month-end estimate (Tracciamento, Budget, Panoramica, the budget emails): the fixed
 * rows already booked count once (rent does not recur every day), the rest of what is booked
 * is paced over the month, and the rows already dated after today are added as they are.
 * `E = F + (spentToDate − F) / d × n + scheduled`. Null on a calendar that has not started.
 */
export function projectMonthEnd(split: MonthEndSplit, dayOfMonth: number, daysInMonth: number): number | null {
  if (dayOfMonth < 1 || daysInMonth < 1) return null;
  const fixed = split.fixedToDate ?? 0;
  return fixed + ((split.spentToDate - fixed) / dayOfMonth) * daysInMonth + split.scheduled;
}

/**
 * The same rule on ANY calendar window — a month (`dayOfMonth` / `daysInMonth`) or a year
 * (`dayOfYear` / `daysInYear`): the pace on what is booked up to today, times the window,
 * plus the rows already dated after today as they are. It fits SMOOTH spending only: Centri
 * di Costo used it until 2026-09-18 and gave it up, because a project spends in blocks and
 * its recurring series are already in the calendar (lib/utils/costCenterSummary.ts, header).
 * Null on a window that has not started or on a malformed calendar.
 */
export function projectWindowEndWithScheduled(
  spentToDate: number,
  scheduled: number,
  elapsedDays: number,
  totalDays: number,
): number | null {
  if (elapsedDays < 1 || totalDays < 1) return null;
  return (spentToDate / elapsedDays) * totalDays + scheduled;
}
