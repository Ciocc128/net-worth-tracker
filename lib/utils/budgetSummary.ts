/**
 * Every number Cashflow › Budget prints, born here and nowhere else: the ceiling's standing
 * against the calendar, the income targets beside it, the annual budgets on their own axis
 * (year-to-date — a different horizon, named as such), the per-category rows, the trailing
 * months of total spending and the split of the alerts between «soglie superate» and
 * «sforamenti previsti». Pure and SDK-free; the projection rule is budgetUtils' (which is
 * the app's, spendingProjection.ts), so this module never extrapolates on its own.
 */

import type { Expense } from '@/types/expenses';

import {
  buildSpendingForecast,
  collectMonthSpending,
  findCrossingDay,
  projectCrossingDay,
  resolveBudgetCalendar,
  splitMonthlyTotalExpenses,
  type BudgetCalendar,
} from '@/lib/utils/budgetUtils';
import { getItalyMonth, getItalyYear } from '@/lib/utils/dateHelpers';

// ─── The phone composition: the ids and the strip (since 2026-10-12) ──────────

// ─── The ceiling ──────────────────────────────────────────────────────────────

export interface CeilingSummary {
  ceiling: number;
  /**
   * Everything booked in the month, scheduled rows included — what the ratios (`usedPct`,
   * `remaining`, `exceeded`) read. Never printed as «speso»: the words and the hero say
   * `spentToDate`, and name `scheduled` as its own clause (The Scheduled-Is-Not-Spent Rule).
   */
  spent: number;
  /** Booked up to today — the only figure «hai speso» may stand for. */
  spentToDate: number;
  /** Dated after today, inside the month: an instalment, a recurring charge — declared, not spent. */
  scheduled: number;
  /** spent / ceiling, 0-100 (can exceed 100). */
  usedPct: number;
  /** spentToDate / ceiling, 0-100 — the share the reading compares with the calendar. */
  spentToDatePct: number;
  /** dayOfMonth / daysInMonth, 0-100 — where the calendar stands today. */
  calendarPct: number;
  calendar: BudgetCalendar;
  /** Month-end total at the current pace; null in the first days of the month. */
  projection: number | null;
  /** max(0, ceiling − spent). */
  remaining: number;
  /** The remaining spread over the days left; null once the month has no day left. */
  dailyAllowance: number | null;
  exceeded: boolean;
  /** max(0, spent − ceiling). */
  overBy: number;
  /** Day of the month the running total went past the ceiling (scheduled rows included — a day after today reads «supererai»); null while under. */
  crossedOn: number | null;
  /** Day the pace crosses a ceiling still holding, before the month ends; null when it holds, is already over, or there is no pace yet. */
  projectedCrossingDay: number | null;
  /** What is actually spent per day so far (spentToDate / dayOfMonth). */
  dailyPace: number;
  /** What the ceiling allows per day over the whole month (ceiling / daysInMonth). */
  sustainablePace: number;
}

/**
 * The overall ceiling against ALL of the month's spending (never only the budgeted
 * categories), read against the calendar. Null without a ceiling: the tile has nothing to
 * measure against, and a tile with nothing to say is not rendered.
 */
export function summarizeCeiling(ceiling: number | undefined, expenses: Expense[], now: Date): CeilingSummary | null {
  if (!ceiling || ceiling <= 0) return null;
  const calendar = resolveBudgetCalendar(now);
  const split = splitMonthlyTotalExpenses(expenses, getItalyYear(now), getItalyMonth(now), now);
  const forecast = buildSpendingForecast(split, ceiling, now);
  const remaining = Math.max(0, ceiling - forecast.spentSoFar);
  const year = getItalyYear(now);
  const month = getItalyMonth(now);
  const rows = collectMonthSpending(expenses, year, month);
  const exceeded = forecast.spentSoFar > ceiling;
  const scheduledRows = rows.filter((row) => row.day > calendar.dayOfMonth);
  return {
    ceiling,
    spent: forecast.spentSoFar,
    spentToDate: split.spentToDate,
    scheduled: split.scheduled,
    usedPct: (forecast.spentSoFar / ceiling) * 100,
    spentToDatePct: (split.spentToDate / ceiling) * 100,
    calendarPct: (calendar.dayOfMonth / calendar.daysInMonth) * 100,
    calendar,
    projection: calendar.canForecast ? forecast.projectedTotal : null,
    remaining,
    dailyAllowance: calendar.daysLeft > 0 ? forecast.dailyAllowance : null,
    exceeded,
    overBy: Math.max(0, forecast.spentSoFar - ceiling),
    crossedOn: exceeded ? findCrossingDay(rows, ceiling) : null,
    projectedCrossingDay: exceeded ? null : projectCrossingDay(split.spentToDate, scheduledRows, ceiling, calendar, split.fixedToDate),
    dailyPace: calendar.dayOfMonth > 0 ? (split.spentToDate - (split.fixedToDate ?? 0)) / calendar.dayOfMonth : 0,
    sustainablePace: ceiling / calendar.daysInMonth,
  };
}

// ─── Income targets ───────────────────────────────────────────────────────────

// ─── Annual budgets ───────────────────────────────────────────────────────────

// ─── Per-category rows ────────────────────────────────────────────────────────

// ─── Trailing months ──────────────────────────────────────────────────────────

// ─── Alerts ───────────────────────────────────────────────────────────────────

