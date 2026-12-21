/**
 * The window of expenses each page reads — the ONE source (2026-09-30).
 *
 * Until then Tracciamento, Divisione, Budget and FIRE read the account's whole `expenses`
 * collection to show a month and its surroundings, and the cost was the client SDK deserialising
 * every document on the main thread — a cost that grew with every year recorded. Each of them now
 * reads the rows between two bounds (`useExpensesInRange`, lib/hooks/useExpenses.ts) and keeps
 * deriving its figures in memory with the same pure functions: the functions did not change, what
 * they receive did.
 *
 * WHO HAS NO WINDOW, by declared need: Centri di Costo (a centre is lifetime) and Analisi's
 * «Storico» mode stay on `useExpenses`; Storico, FIRE, Rendimenti and the Hall of Fame read the
 * monthly totals (doc/totali-mensili/README.md, Fase A), and Analisi's modes on a year read their
 * year's rows (`analisiYearWindow`) laid over the totals (Fase B, lib/utils/analisiExpenses.ts).
 *
 * A window is the UNION of what its page reads, the readers outside the period included (the
 * savings history behind a month, a chart that draws a range's last month whole, a budget's
 * trailing months).
 * A row a reader asks for and the window leaves out is a figure that changes without an error, so
 * `__tests__/expenseWindows.test.ts` runs every reader on the window's rows and on the whole list
 * and compares the two.
 *
 * THE BOUNDS ARE CALENDAR DAYS, NEVER UTC. The form saves a row at LOCAL midnight
 * (`new Date('2026-09-01T00:00:00')`, no `Z`), the period slice compares in the browser's calendar
 * (`periodToRange`) and every month bucket reads the ITALIAN one (`getItalyMonth`). So a window
 * opens at the EARLIER of the two midnights of its first day and closes at the LATER of the two
 * ends of its last: in Italy the two calendars are the same instants, anywhere else the window is
 * a few hours wider and never narrower. A bound at `Date.UTC(y, m, 1)` would drop every row of
 * the 1st (22:00Z of the day before, in an Italian summer).
 */

import { fromZonedTime } from 'date-fns-tz';
import { ITALY_TIMEZONE, getItalyMonthYear } from '@/lib/utils/dateHelpers';
import { type Period, periodToRange } from '@/lib/utils/period';
import { DEBIT_CHECK_FROM, REMINDER_LOOKAHEAD_MONTHS, REMINDER_LOOKBACK_MONTHS } from '@/lib/constants/recurringReminders';

/** Both ends included, like the Firestore query that reads it (`>= from`, `<= to`). */
export interface ExpenseWindow {
  from: Date;
  to: Date;
}

/**
 * Months Tracciamento reads behind the start of its period: the previous period of the delta (a
 * month, or a whole year), the six months of the flow chart and the twelve of the savings history.
 */
const TRACKING_LOOKBACK_MONTHS = 12;

/**
 * Months the FIRE history reads behind the first snapshot: its first point is a trailing
 * twelve-month spending figure (`buildFIREData`, lib/services/fireService.ts, reads this constant).
 */
export const FIRE_HISTORY_LOOKBACK_MONTHS = 11;

function isoDay(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * The first instant of a calendar day, in whichever of the two calendars reaches it first.
 * `month` is 1-based and may overflow (0, −3, 14): the local Date normalises it, and the Italian
 * midnight is built from the normalised day.
 */
function startOfCalendarDay(year: number, month: number, day: number): Date {
  const local = new Date(year, month - 1, day);
  const italian = fromZonedTime(`${isoDay(local)}T00:00:00.000`, ITALY_TIMEZONE);
  return local < italian ? local : italian;
}

/** The last instant of a calendar day, in whichever of the two calendars leaves it last. */
function endOfCalendarDay(year: number, month: number, day: number): Date {
  const local = new Date(year, month - 1, day, 23, 59, 59, 999);
  const italian = fromZonedTime(`${isoDay(local)}T23:59:59.999`, ITALY_TIMEZONE);
  return local > italian ? local : italian;
}

/** The last instant of a month: day 0 of the next one (`endOfMonthBound`, in both calendars). */
function endOfCalendarMonth(year: number, month: number): Date {
  return endOfCalendarDay(year, month + 1, 0);
}

/**
 * Cashflow › Tracciamento (and Divisione, which sits on the same axis): from the first day of the
 * month twelve months before the period starts to the end of the MONTH the period ends in.
 *
 * The period's own rows are all in it, the ones dated after today included — a recurring series is
 * real future-dated rows, and the «in calendario» readings count them. Behind the period the tab
 * reads its predecessor (`previousPeriod`: the previous month, or the previous year whole), the
 * same days of the previous month, the trailing six months of the flow chart and the trailing
 * twelve of the savings history — every one of them inside the twelve months. A month of the running year
 * (or a later one) reads on to 31 December (§ 5.11 of doc/cashflow-revisione). Both charts draw
 * the period's last month WHOLE (`resolveAnchorMonth`), so a custom range that stops on the 20th
 * still reads its month to the end: the window closes on the month, not on the range's last day.
 */
export function trackingWindow(period: Period, now: Date = new Date()): ExpenseWindow {
  const range = periodToRange(period);
  // A month of the running year or a later one reads on to 31 December (CF4, D-CF3, § 5.11): the budgets
  // of the year count the rows already in the calendar for the months after it. Costs only those rows. «Da inizio
  // anno» of the running year too: its «Budget dell'anno» block sums the whole year (D-CF40).
  const reachesDecember =
    (period.kind === 'month' && period.year >= getItalyMonthYear(now).year) ||
    (period.kind === 'ytd' && period.year === getItalyMonthYear(now).year);
  // A month among the last twelve draws «Entrate, spese e risparmio» up to TODAY's month (D-CF38): read on to it.
  const today = getItalyMonthYear(now);
  const reachesToday =
    period.kind === 'month' &&
    period.year * 12 + period.month <= today.year * 12 + today.month &&
    period.year * 12 + period.month > today.year * 12 + today.month - TRACKING_LOOKBACK_MONTHS;
  const end = reachesDecember
    ? { year: period.year, month: 12 }
    : reachesToday
      ? today
      : { year: range.to.getFullYear(), month: range.to.getMonth() + 1 };
  return {
    from: startOfCalendarDay(range.from.getFullYear(), range.from.getMonth() + 1 - TRACKING_LOOKBACK_MONTHS, 1),
    to: endOfCalendarMonth(end.year, end.month),
  };
}

/** The months of history behind every average of the yearly budget plan (D-PB4). */
export const PLAN_HISTORY_MONTHS = 12;

/** The year being planned: this one, or the next from December on (D-PB10). */
export function planYear(now: Date): number {
  const { year, month } = getItalyMonthYear(now);
  return month === 12 ? year + 1 : year;
}

/**
 * The yearly budget plan (doc/pianificazione-budget/README.md § 5.2): from the first of the 12
 * closed months before today's to 31 December of the planned year — the averages behind, the
 * series already in the calendar ahead. Read by the budget window alone, when it opens.
 */
export function planWindow(now: Date): ExpenseWindow {
  const { year, month } = getItalyMonthYear(now);
  return {
    from: startOfCalendarDay(year, month - PLAN_HISTORY_MONTHS, 1),
    to: endOfCalendarMonth(planYear(now), 12),
  };
}

export interface FireWindows {
  /**
   * January of last year → the end of this year: what the FIRE number, the verdict and the
   * projection read (`computeAnnualCashflowData`, `computeLastYearExpenses`) on all three tabs,
   * and the recent end of the Calcolatore's history.
   */
  recent: ExpenseWindow;
  /**
   * What the Calcolatore's history reads BEFORE `recent` — from eleven months before the first
   * snapshot — or null when the history does not reach that far back (or there is no snapshot).
   * It ends one millisecond before `recent` starts, so the two lists concatenate with no row
   * twice and none missing.
   */
  older: ExpenseWindow | null;
}

/**
 * FIRE e Simulazioni: two windows, because the page has two depths. Every tab needs last year and
 * this one for the expenses the number stands on; only the Calcolatore's «Dettaglio» needs the
 * spending behind every snapshot, and it can wait for the snapshots to say how far back that is.
 *
 * The recent window closes on December and not on today's month, though the number reads up to
 * today: the history reads up to the month of the LAST snapshot, which the server stamps — on a
 * device whose clock is behind, that month is ahead of «this month», and the year's end keeps it
 * inside at the price of the few rows already in the calendar.
 *
 * @param now - The tab's clock
 * @param firstSnapshot - The oldest snapshot's month (1-12), or null before the snapshots are read
 */
export function fireWindows(now: Date, firstSnapshot: { year: number; month: number } | null): FireWindows {
  const today = getItalyMonthYear(now);
  const recent: ExpenseWindow = {
    from: startOfCalendarDay(today.year - 1, 1, 1),
    to: endOfCalendarMonth(today.year, 12),
  };
  if (!firstSnapshot) return { recent, older: null };

  const historyStart = startOfCalendarDay(firstSnapshot.year, firstSnapshot.month - FIRE_HISTORY_LOOKBACK_MONTHS, 1);
  if (historyStart >= recent.from) return { recent, older: null };
  return { recent, older: { from: historyStart, to: new Date(recent.from.getTime() - 1) } };
}

/**
 * The years a period picker offers, newest first: every year from the oldest row's to the
 * newest's, in the browser's calendar (the one the period slice compares in).
 *
 * A page that reads a window cannot list the years its rows fall in — the rows outside the
 * window are not there — so the list comes from the two ends of the collection
 * (`useExpenseBounds`). It is CONTIGUOUS: a year between the two with no row at all is offered
 * too, and opens on an empty period like an empty month does.
 */
export function listExpenseYears(bounds: { oldest: Date; newest: Date } | null | undefined): number[] {
  if (!bounds) return [];
  const years: number[] = [];
  for (let year = bounds.newest.getFullYear(); year >= bounds.oldest.getFullYear(); year--) years.push(year);
  return years;
}

/**
 * Analisi (2026-11-23, totali mensili Fase B — doc/totali-mensili/README.md § 6.5): the REAL rows of
 * one year, January → December. Every other month reaches the page from the monthly totals
 * (`useExpenseFlows`); the year the period is about is read from its rows, because its tiles look at
 * a row's day (the calendar, «in calendario»), its text (Spese maggiori, the Scheda's movements) and
 * count rows («N spese», the transfers of the verdict).
 */
export function analisiYearWindow(year: number): ExpenseWindow {
  return { from: startOfCalendarDay(year, 1, 1), to: endOfCalendarMonth(year, 12) };
}

/**
 * Analisi: the real rows of ONE month — the comparison month when the running month is compared
 * «agli stessi giorni» (`scope.throughDay`), which cuts both sides at today's day.
 */
export function analisiMonthWindow(year: number, month: number): ExpenseWindow {
  return { from: startOfCalendarDay(year, month, 1), to: endOfCalendarMonth(year, month) };
}

/**
 * The recurring-expense reminders (doc/promemoria-ricorrenze § 5.6, D-PR15): from the later of the
 * release day (`DEBIT_CHECK_FROM`) and the first day of the month twelve months back, to the end
 * of the month thirteen months ahead.
 *
 * Behind: the rows still waiting for «è arrivato?». Ahead: a monthly series' last row (a month
 * away) and, for a yearly one, the row after its last — so that «no row after L in the window»
 * proves L is the last. `fromDay` is a parameter only so the tests need not know the real constant.
 */
export function reminderWindow(now: Date, fromDay: string = DEBIT_CHECK_FROM): ExpenseWindow {
  const today = getItalyMonthYear(now);
  const releaseDay = fromDay.split('-').map(Number);
  const behind = startOfCalendarDay(today.year, today.month - REMINDER_LOOKBACK_MONTHS, 1);
  const release = startOfCalendarDay(releaseDay[0], releaseDay[1], releaseDay[2]);
  return {
    from: release > behind ? release : behind,
    to: endOfCalendarMonth(today.year, today.month + REMINDER_LOOKAHEAD_MONTHS),
  };
}
