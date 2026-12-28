/**
 * The figures of Tracciamento's budget verdict (doc/cashflow-revisione/README.md § 5.4, CF4): «how much
 * can I still spend this month?» on the monthly ceiling, in one place so the verdict, the strip and the
 * tests read the same numbers.
 *
 * Pure and SDK-free. The words live in `lib/utils/cashflowNarrative.ts`, the estimate is the app's ONE
 * (`projectMonthEnd`, § 5.1: fixed rows once, variable rows at their pace, the calendar as it is).
 *
 * The ceiling is NOT the sum of the category budgets (D-CF3): `remaining` counts every spending row the month is
 * judged on, whatever its category: S and C, plus P, the rows set aside in it and paid later
 * (doc/impegni-da-pagare/README.md §§ 9.1, 9.4, `splitMonthSpending`).
 */

import type { Expense } from '@/types/expenses';
import type { Period } from '@/lib/utils/period';
import {
  collectMonthSpending,
  findCrossingDay,
  projectCrossingDay,
  resolveBudgetCalendar,
  type DatedAmount,
} from '@/lib/utils/budgetUtils';
import type { StripFigure } from '@/lib/utils/verdictStrip';
import { VERDICT_REST_SECTION } from '@/lib/utils/mobileSections';
import { TRACKING_SECTION_IDS } from '@/lib/utils/tracciamentoSummary';
import { FIXED_EXPENSE_TYPES, projectMonthEnd } from '@/lib/utils/spendingProjection';
import { getItalyDate, getItalyDateIso, getItalyMonthYear, toDate } from '@/lib/utils/dateHelpers';
import { splitMonthSpending, sumAmounts, toMonthKey } from '@/lib/utils/judgedMonth';

/** What the budget verdict says: below the ceiling today, or only the calendar says anything yet. */
export type TrackingBudgetMode = 'running' | 'future';

/** A month's income rows: what already arrived, what is dated ahead (the savings line reads both). */
export interface TrackingIncome {
  received: number;
  scheduled: number;
  /** The rows dated after today. */
  scheduledRows: { day: number; label: string }[];
}

export interface TrackingBudgetReading {
  mode: TrackingBudgetMode;
  /** The month read, «YYYY-MM». */
  monthKey: string;
  /** The monthly ceiling, in euro. */
  ceiling: number;
  /** F: booked up to today, fixed and debt types, counted by the budget. */
  fixedToDate: number;
  /** V: booked up to today, every other type, counted by the budget. */
  variableToDate: number;
  /** S = F + V. */
  spentToDate: number;
  /** C: dated after today, counted by the budget. */
  scheduled: number;
  /** X: «Fuori dal budget» spending, booked or dated ahead. */
  excluded: number;
  /** P: set aside in this month and paid later. On the ceiling, not in the month's money. */
  setAside: number;
  /** A: paid this month and set aside in an earlier one. In the month's money, not on the ceiling. */
  elsewhere: number;
  /** The months A was set aside in, ascending. */
  elsewhereMonths: string[];
  /** R = ceiling − S − C − P (negative when what is committed already carries past the ceiling). */
  remaining: number;
  dayOfMonth: number;
  daysInMonth: number;
  /** Days left after today, `n − d`. */
  daysLeft: number;
  /** R / g, null without days left or without money left. */
  perDay: number | null;
  /** V / d, the pace of the variable rows; null before the estimate exists. */
  pace: number | null;
  /** On the ceiling: E + P, with E = F + V / d × n + C; null before the 4th day and in a future month. */
  estimate: number | null;
  /** The month's money, for the savings line: E + X + A. P is not in it, nothing left the account. Null when `estimate` is. */
  estimateAll: number | null;
  /** The day the pace takes the month over the ceiling; null when it holds. */
  crossingDay: number | null;
  /**
   * With R ≤ 0, the day the calendar's rows carry the month over the ceiling less P, which has no day of its own.
   * Null at R = 0 exactly, and when what was spent up to today is past it already.
   */
  calendarCrossingDay: number | null;
  income: TrackingIncome;
}

/** Why the verdict is not on the budget (the generic verdict stays, with this as its closing sentence). */
export type TrackingCeilingState =
  | { kind: 'budget'; reading: TrackingBudgetReading }
  /** The running month's ceiling is already exceeded by what happened: the day and by how much. */
  | { kind: 'exceeded'; ceiling: number; day: number | null; excess: number }
  /** A running month with no ceiling set. */
  | { kind: 'no-ceiling' }
  /** Closed months, years, ranges, a future month without calendar or ceiling: nothing to say. */
  | { kind: 'none' };

function relation(period: Extract<Period, { kind: 'month' }>, now: Date): 'past' | 'current' | 'future' {
  const today = getItalyMonthYear(now);
  if (period.year === today.year && period.month === today.month) return 'current';
  return period.year > today.year || (period.year === today.year && period.month > today.month) ? 'future' : 'past';
}

/**
 * The ceiling's reading of a month. `rows` are the period's rows (the month whole, calendar included) plus the ones
 * set aside in it (`withSetAsideOf`);
 * `ceiling` is `overallMonthlyAmount` (null/0 = none), `configKnown` says the budget document has been
 * read — until then the verdict stays the generic one, never a false «Imposta un tetto».
 */
export function resolveTrackingBudget(input: {
  period: Period;
  rows: Expense[];
  now: Date;
  ceiling: number | null | undefined;
  configKnown: boolean;
}): TrackingCeilingState {
  const { period, rows, now, configKnown } = input;
  if (period.kind !== 'month' || !configKnown) return { kind: 'none' };
  const when = relation(period, now);
  if (when === 'past') return { kind: 'none' };
  const ceiling = input.ceiling && input.ceiling > 0 ? input.ceiling : 0;

  const { year, month } = period;
  const monthKey = toMonthKey(year, month);
  const sets = splitMonthSpending(rows, monthKey, now);
  const fixedToDate = sumAmounts(sets.spent.filter((row) => FIXED_EXPENSE_TYPES.has(row.type)));
  const variableToDate = sumAmounts(sets.spent.filter((row) => !FIXED_EXPENSE_TYPES.has(row.type)));
  const scheduled = sumAmounts(sets.scheduled);
  const excluded = sumAmounts(sets.excluded);
  const setAside = sumAmounts(sets.setAside);
  const elsewhere = sumAmounts(sets.elsewhere);
  const elsewhereMonths = [...new Set(sets.elsewhere.map((row) => row.spendingMonth as string))].sort();
  // The rows with a day on the ceiling: what the crossing day is searched in.
  const onCeiling = [...sets.spent, ...sets.scheduled];
  // P is taken from the start of the month: it is committed whatever the day.
  const dayLimit = ceiling - setAside;

  let received = 0;
  let scheduledIncome = 0;
  const scheduledRows: { day: number; label: string }[] = [];
  const todayIso = getItalyDateIso(now);

  for (const row of rows) {
    if (row.type !== 'income' || row.amount <= 0) continue;
    const date = toDate(row.date);
    if (getItalyDateIso(date) > todayIso) {
      scheduledIncome += row.amount;
      scheduledRows.push({ day: getItalyDate(date).getDate(), label: `${row.categoryName} ${row.notes ?? ''}` });
    } else received += row.amount;
  }

  const spentToDate = fixedToDate + variableToDate;
  const income: TrackingIncome = { received, scheduled: scheduledIncome, scheduledRows };

  if (ceiling === 0) return when === 'current' ? { kind: 'no-ceiling' } : { kind: 'none' };

  if (when === 'current' && spentToDate > ceiling) {
    const lived: DatedAmount[] = collectMonthSpending(onCeiling, year, month).filter((entry) => entry.day <= getItalyDate(now).getDate());
    return { kind: 'exceeded', ceiling, day: findCrossingDay(lived, ceiling), excess: spentToDate - ceiling };
  }

  const calendar = resolveBudgetCalendar(now);
  const monthDays = new Date(year, month, 0).getDate();
  const remaining = ceiling - spentToDate - scheduled - setAside;
  const calendarCrossingDay =
    remaining <= 0 && spentToDate <= dayLimit ? findCrossingDay(collectMonthSpending(onCeiling, year, month), dayLimit) : null;

  if (when === 'future') {
    if (scheduled <= 0) return { kind: 'none' };
    return {
      kind: 'budget',
      reading: {
        mode: 'future', monthKey, ceiling, fixedToDate, variableToDate, spentToDate, scheduled, excluded, setAside, elsewhere, elsewhereMonths, remaining,
        dayOfMonth: 0, daysInMonth: monthDays, daysLeft: monthDays,
        perDay: null, pace: null, estimate: null, estimateAll: null, crossingDay: null, calendarCrossingDay, income,
      },
    };
  }

  const { dayOfMonth, daysInMonth, daysLeft, canForecast } = calendar;
  // E: S at its pace and C as it is. None of P, X and A follows the pace of the days (§ 9.4).
  const ownEstimate = canForecast ? projectMonthEnd({ fixedToDate, spentToDate, scheduled }, dayOfMonth, daysInMonth) : null;
  const estimate = ownEstimate !== null ? ownEstimate + setAside : null;
  const scheduledEntries: DatedAmount[] = collectMonthSpending(onCeiling, year, month).filter((entry) => entry.day > dayOfMonth);
  const crossingDay =
    estimate !== null && estimate > ceiling ? (projectCrossingDay(spentToDate, scheduledEntries, dayLimit, calendar, fixedToDate) ?? daysInMonth) : null;

  return {
    kind: 'budget',
    reading: {
      mode: 'running', monthKey, ceiling, fixedToDate, variableToDate, spentToDate, scheduled, excluded, setAside, elsewhere, elsewhereMonths, remaining,
      dayOfMonth, daysInMonth, daysLeft,
      perDay: remaining > 0 && daysLeft > 0 ? remaining / daysLeft : null,
      pace: estimate !== null ? variableToDate / dayOfMonth : null,
      estimate,
      estimateAll: ownEstimate !== null ? ownEstimate + excluded + elsewhere : null,
      crossingDay, calendarCrossingDay, income,
    },
  };
}

/** The savings the month is heading for: the month's income, arrived or not, minus the estimate of every spending row. */
export function estimatedSavings(reading: TrackingBudgetReading): number | null {
  if (reading.estimateAll === null) return null;
  const income = reading.income.received + reading.income.scheduled;
  if (income <= 0) return null;
  return income - reading.estimateAll;
}

// ─── The strip ────────────────────────────────────────────────────────────────

/**
 * The strip of a budget verdict (§ 5.4): a running month reads Restano · Al giorno · Fine mese, a month
 * ahead Restano · In calendario. Whole euros (a daily share and an estimate are not cents). Restano is
 * never coloured (D-CF9, rule 8). A cell with nothing to say is left out, never a placeholder: no days
 * left, no money left, no estimate before the 4th day.
 */
export function selectTrackingBudgetStrip(reading: TrackingBudgetReading): StripFigure[] {
  const restano: StripFigure = { label: 'Restano', value: reading.remaining, format: 'currency', decimals: 0, opens: TRACKING_SECTION_IDS.spese };
  if (reading.mode === 'future') {
    return [restano, { label: 'In calendario', value: reading.scheduled, format: 'currency', decimals: 0, opens: VERDICT_REST_SECTION }];
  }
  const figures: StripFigure[] = [restano];
  if (reading.perDay !== null) figures.push({ label: 'Al giorno', value: reading.perDay, format: 'currency', decimals: 0, opens: VERDICT_REST_SECTION });
  if (reading.estimate !== null) {
    figures.push({ label: 'Fine mese', value: reading.estimate, format: 'approx-currency', decimals: 0, opens: TRACKING_SECTION_IDS.andamento });
  }
  return figures;
}

/**
 * The running month with no ceiling: Spese · Entrate · Fine mese, where «Fine mese» is the estimate of
 * ALL spending (`projectMonthEnd`'s, the «Fuori dal budget» rows and the ones set aside elsewhere counted once). Without an estimate
 * (before the 4th day) the strip is the two totals.
 */
export function selectNoCeilingStrip({ totals, projected }: { totals: { income: number; expenses: number }; projected: number | null }): StripFigure[] {
  if (totals.income <= 0 && totals.expenses <= 0) return [];
  const figures: StripFigure[] = [
    { label: 'Spese', value: totals.expenses, format: 'currency', decimals: 2, ...(totals.expenses > 0 ? { tone: 'negative' as const } : {}), opens: TRACKING_SECTION_IDS.spese },
    { label: 'Entrate', value: totals.income, format: 'currency', decimals: 2, ...(totals.income > 0 ? { tone: 'positive' as const } : {}), opens: TRACKING_SECTION_IDS.entrate },
  ];
  if (projected !== null) figures.push({ label: 'Fine mese', value: projected, format: 'approx-currency', decimals: 0, opens: TRACKING_SECTION_IDS.andamento });
  return figures;
}
