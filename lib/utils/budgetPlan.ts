/**
 * The yearly budget plan (doc/pianificazione-budget/README.md § 5): the saved plan, the year and
 * months it is computed on, each voice's average and forecast, the proposed period and amount,
 * the proposed income, the account of the plan and «Adatta le variabili».
 *
 * Pure and SDK-free: the rows, the clock and the categories go in. «Rows» are always REAL rows
 * (the window `planWindow`, lib/utils/expenseWindows.ts), never the monthly totals, which know
 * neither `excludeFromBudget` nor the series (D-PB14). Euro amounts, rounded only where the
 * dossier says so. A voice is measured with the same gate as every other budget figure
 * (`expenseMatchesItem`: absolute value, `countsTowardBudget`) and in the month it is JUDGED in: a row set aside
 * belongs to the month it was decided in (doc/impegni-da-pagare/README.md § 9.4). The income and `F` stay on dates.
 */

import type { BudgetItem, BudgetPeriod, BudgetYearPlan } from '@/types/budget';
import type { Expense, ExpenseCategory } from '@/types/expenses';
import type { ExpenseTotalsYear } from '@/types/expenseTotals';
import { countsTowardBudget, expenseMatchesItem } from '@/lib/utils/budgetUtils';
import { isSeriesRow } from '@/lib/utils/recurringReminders';
import { PLAN_HISTORY_MONTHS, planYear } from '@/lib/utils/expenseWindows';
import { resolveRecurrenceFrequency } from '@/lib/utils/recurrenceDates';
import { getItalyDateIso, getItalyMonthYear, toDate } from '@/lib/utils/dateHelpers';
import { isSetAside } from '@/lib/utils/judgedMonth';

// The year and the history's length live with the window that reads them (`planWindow`), so the
// pages that import the windows do not pull this module in.
export { PLAN_HISTORY_MONTHS, planYear };

/** Float noise below this is not money. */
const EPSILON = 0.005;

// ─── The year and its months (§ 5.2) ──────────────────────────────────────────

/** A month as a single increasing number, so that windows are plain ranges. */
const monthIndex = (year: number, month: number) => year * 12 + month - 1;

function monthIndexOf(date: Expense['date']): number {
  const { year, month } = getItalyMonthYear(toDate(date));
  return monthIndex(year, month);
}

/** The month a spending row is judged in, as an index. */
function judgedIndexOf(row: Expense): number {
  if (!isSetAside(row)) return monthIndexOf(row.date);
  const [year, month] = (row.spendingMonth as string).split('-').map(Number);
  return monthIndex(year, month);
}

/** `r`: the months of the planned year still to live, today's counted whole (D-PB18). */
export function remainingMonths(now: Date): number {
  const { month } = getItalyMonthYear(now);
  return month === 12 ? 12 : 13 - month;
}

interface PlanMonths {
  year: number;
  remaining: number;
  /** The 12 closed months before today's. */
  historyFrom: number;
  historyTo: number;
  /** January of the planned year, and its first month still to live. */
  yearFrom: number;
  remainingFrom: number;
  yearTo: number;
  current: number;
}

function planMonths(now: Date): PlanMonths {
  const current = monthIndexOf(now);
  const year = planYear(now);
  const remaining = remainingMonths(now);
  return {
    year,
    remaining,
    historyFrom: current - PLAN_HISTORY_MONTHS,
    historyTo: current - 1,
    yearFrom: monthIndex(year, 1),
    remainingFrom: monthIndex(year, 13 - remaining),
    yearTo: monthIndex(year, 12),
    current,
  };
}

/**
 * `n`: the history months from the account's first row on, at most 12; 0 = no history. `oldest`
 * is the day of the account's first row when the caller knows it (`bounds`): the rows alone
 * start at the window, and a quiet first month of the window would otherwise read as a young
 * account. `indexOf` is the month a row counts from: its date's, or for the spending voices the judged one, so that
 * an account whose only row was set aside in December has December behind it.
 */
export function coveredMonths(
  rows: readonly Expense[],
  now: Date,
  oldest: Date | null = null,
  indexOf: (row: Expense) => number = (row) => monthIndexOf(row.date),
): number {
  const { historyFrom, historyTo } = planMonths(now);
  let first = oldest ? monthIndexOf(oldest) : Number.POSITIVE_INFINITY;
  for (const row of rows) first = Math.min(first, indexOf(row));
  if (!Number.isFinite(first)) return 0;
  return Math.max(0, historyTo - Math.max(first, historyFrom) + 1);
}

// ─── Series and their calendar (§ 5.3) ────────────────────────────────────────

/** Compared in whole cents: 80 against 100 is exactly 20%, whatever the floats say. */
const cents = (value: number) => Math.round(value * 100);
/**
 * A sum of amounts without its float residue (419.99999999999994 is 420), to the millionth of a euro: the residue depends
 * on the order of the rows, and on half a step of «Usa» it is worth 10 €. Far finer than a cent, so that a share such as
 * 500 / 12 keeps its value.
 */
const withoutResidue = (value: number) => Math.round(value * 1e6) / 1e6;
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The rows of every recurring series, oldest first; on the same day by id, so that the order they were read in has no say. */
function recurringSeries(rows: readonly Expense[]): Expense[][] {
  const series = new Map<string, Array<{ row: Expense; day: string }>>();
  for (const row of rows) {
    if (!row.isRecurring || !row.recurringParentId) continue;
    const entry = { row, day: getItalyDateIso(toDate(row.date)) };
    const list = series.get(row.recurringParentId);
    if (list) list.push(entry);
    else series.set(row.recurringParentId, [entry]);
  }
  return Array.from(series.values(), (list) =>
    list.sort((a, b) => byText(a.day, b.day) || byText(a.row.id, b.row.id)).map(({ row }) => row),
  );
}

const isMonthly = (row: Expense) => resolveRecurrenceFrequency(row.recurringFrequency) === 'monthly';

/** Open: no «Lascia finire» on the last row, and not older than last month (monthly) or 12 months (yearly). */
const isOpenSeries = (last: Expense, current: number) =>
  !last.seriesEndConfirmedOn && monthIndexOf(last.date) >= current - (isMonthly(last) ? 1 : 12);

/**
 * What the series put in the months of the planned year still to live: their rows already in the
 * calendar, plus — for a recurring series that is still OPEN and stops before December — the
 * same amount at the same cadence. Open: the last row has no «Lascia finire» and is not older
 * than last month (monthly) or 12 months (yearly), so whoever renews in January does not see the
 * rent disappear. Instalments never continue; a finished series counts nothing.
 */
function seriesCalendar(rows: readonly Expense[], now: Date): { expected: Expense[]; openMonthly: Expense[] } {
  const months = planMonths(now);
  const expected: Expense[] = [];

  for (const row of rows) {
    if (!isSeriesRow(row)) continue;
    const index = monthIndexOf(row.date);
    if (index >= months.remainingFrom && index <= months.yearTo) expected.push(row);
  }

  const openMonthly: Expense[] = [];
  for (const list of recurringSeries(rows)) {
    const last = list[list.length - 1];
    if (!isOpenSeries(last, months.current)) continue;
    const monthly = isMonthly(last);
    const lastIndex = monthIndexOf(last.date);
    if (monthly) openMonthly.push(last);
    const step = monthly ? 1 : 12;
    for (let index = lastIndex + step; index <= months.yearTo; index += step) {
      if (index < months.remainingFrom) continue;
      // Mid-month noon: the same calendar month in every timezone.
      expected.push({ ...last, date: new Date(Math.floor(index / 12), index % 12, 15, 12) });
    }
  }
  return { expected, openMonthly };
}

// ─── The rows a series took the place of (§ 11.2) ─────────────────────────────

/** A row and the month it weighs on, as an index (`year × 12 + month − 1`). */
export interface RowInMonth {
  row: Expense;
  month: number;
}

export interface SeriesReplacement {
  /** The series' first row in the window: it decides the amount, the category and the budget gate. */
  first: Expense;
  monthly: boolean;
  /** The month of `first`. */
  start: number;
  /** The rows written by hand that the series replaced, oldest first; never empty. */
  rows: RowInMonth[];
}

/**
 * The history's rows written by hand that a recurring series now stands for (D-PB25, D-PB26, D-PB31, D-PB32): left in
 * the ordinary spending they would be counted twice, 500 € a month by hand and then in a series as 10.500 € a year.
 *
 * Similar: a single debit, not a fee, of the same category and subcategory, within 20% of the series' amount or 1 €.
 * All the series are read in ONE order, from the latest start back, and a row goes to one of them at most. A monthly
 * series takes one row a month, going back from its start, only where there are more than the `kept` a month that go on
 * being written by hand beside it; a yearly one takes a single row, 11 to 13 months before. Instalments replace nothing:
 * they are usually a new purchase.
 */
export function replacedBySeries(rows: readonly Expense[], now: Date): SeriesReplacement[] {
  const { current, historyFrom } = planMonths(now);
  const sizeOf = (row: Expense) => cents(Math.abs(row.amount));
  const series = recurringSeries(rows)
    .filter(([first]) => countsTowardBudget(first))
    .map((list) => ({
      first: list[0],
      last: list[list.length - 1],
      monthly: isMonthly(list[0]),
      start: monthIndexOf(list[0].date),
    }))
    .sort(
      (a, b) =>
        b.start - a.start ||
        Number(a.monthly) - Number(b.monthly) ||
        sizeOf(b.first) - sizeOf(a.first) ||
        byText(a.first.recurringParentId!, b.first.recurringParentId!),
    );
  if (series.length === 0) return [];

  const placeOf = (row: Expense) => `${row.categoryId}|${row.subCategoryId || ''}`;
  const byHand = new Map<string, Array<RowInMonth & { day: string }>>(series.map(({ first }) => [placeOf(first), []]));
  for (const row of rows) {
    if (isSeriesRow(row) || !(row.amount < 0) || row.feeOfTransferId || row.feeOfTradeId || !countsTowardBudget(row)) continue;
    byHand.get(placeOf(row))?.push({ row, month: judgedIndexOf(row), day: getItalyDateIso(toDate(row.date)) });
  }

  const taken = new Set<Expense>();
  const replacements: SeriesReplacement[] = [];
  for (const { first, last, monthly, start } of series) {
    const size = sizeOf(first);
    const gapOf = (row: Expense) => Math.abs(sizeOf(row) - size);
    // Closest amount, then closest to a year before (the same for all within a month), then the latest day, then the id.
    const similar = byHand
      .get(placeOf(first))!
      .filter(({ row }) => !taken.has(row) && (gapOf(row) * 5 <= size || gapOf(row) <= 100))
      .sort(
        (a, b) =>
          gapOf(a.row) - gapOf(b.row) ||
          Math.abs(start - a.month - 12) - Math.abs(start - b.month - 12) ||
          byText(b.day, a.day) ||
          byText(a.row.id, b.row.id),
      );
    const inMonth = (month: number) => similar.filter((candidate) => candidate.month === month);

    const replaced: RowInMonth[] = [];
    if (!monthly) {
      const before = similar.find(
        ({ month }) => month >= historyFrom && month < current && start - month >= 11 && start - month <= 13,
      );
      if (before) replaced.push(before);
    } else {
      const end = monthIndexOf(last.date);
      // A finished series after which the expense went back to being written by hand stands for nothing.
      if (!isOpenSeries(last, current) && end < current && similar.some(({ month }) => month > end)) continue;

      // How many a month are still written by hand beside the series: the closed months after its start say it, or, until
      // there is one, the month of the start itself (D-PB31).
      let kept = start <= current ? inMonth(start).length : 0;
      if (start + 1 < current) {
        kept = Number.POSITIVE_INFINITY;
        for (let month = start + 1; month < current; month++) kept = Math.min(kept, inMonth(month).length);
      }

      let skipped = 0;
      for (let month = Math.min(start, current) - 1; month >= historyFrom && skipped < 2; month--) {
        const candidates = inMonth(month);
        if (candidates.length > kept) {
          replaced.unshift(candidates[0]);
          skipped = 0;
        } else skipped++;
      }
    }

    if (replaced.length === 0) continue;
    for (const { row } of replaced) taken.add(row);
    replacements.push({ first, monthly, start, rows: replaced.map(({ row, month }) => ({ row, month })) });
  }
  return replacements;
}

// ─── Average and forecast per voice (§ 5.3) ───────────────────────────────────

/** What a budget points at: a type, a category or a subcategory. */
export type BudgetVoice = Pick<BudgetItem, 'kind' | 'scope' | 'expenseType' | 'categoryId' | 'subCategoryId'>;

export interface PlanContext {
  rows: readonly Expense[];
  now: Date;
  /** The day of the account's first row, when known. */
  oldest?: Date | null;
}

/** What a series took out of ONE voice's ordinary spending: the note under its name (§ 11.4). */
export interface VoiceReplacement {
  /** The series' first row: its name. */
  first: Expense;
  /** Oldest first; never empty. */
  rows: RowInMonth[];
  /** The last month these rows still count in the forecast, when their monthly series starts later on; else null. */
  countedUntil: number | null;
  /** The series puts something in the months left. */
  ahead: boolean;
}

export interface VoiceForecast {
  /** `n`, the months the average is on. */
  months: number;
  /** The history months' total, and the month's average (`total / n`). */
  total: number;
  monthly: number;
  monthsWithSpending: number;
  /** The highest month of the history; 0 with no spending. Kept as an amount: a ratio cannot be compared to the cent. */
  peak: number;
  /** `R`: spent in the CLOSED months of the planned year (0 in December). */
  spentInClosedMonths: number;
  /** Spent in the planned year up to today, or set aside in it: what an annual budget has already used. */
  spentToDate: number;
  /** The part of `spentInClosedMonths` set aside and not paid yet: «Già spesi o accantonati». */
  setAsideInClosedMonths: number;
  /** `O`: the history without the series rows and the ones a series replaced, per month. Forecasts read `ordinaryAhead`. */
  ordinaryMonthly: number;
  /**
   * `OA = O × r + B`: the ordinary spending of the months left. `B` is the share of the replaced rows for the months
   * BEFORE a monthly series that starts later on (a rent by hand until its series begins in March).
   */
  ordinaryAhead: number;
  /** The rows out of `O` because a series now stands for them; they stay in `total` and in the average. */
  replaced: VoiceReplacement[];
  /** `Σ C(m)`: what the series put in the months still to live. */
  seriesAhead: number;
  /** `I`: single rows dated in the months still to live, paid or not — today's month whole (D-IM16). */
  singlesAhead: number;
  /** `G`: the part of `I` dated after today, «già promessi». */
  promised: number;
  /** `R + Σ C(m) + max(OA, I)`: a commitment is one of the year's usual expenses until it exceeds them (D-IM13). */
  forecast: number;
  /** A monthly series of this voice is still open: it is proposed «al mese». */
  hasOpenMonthlySeries: boolean;
}

/** The window's rows, prepared once and read by every voice. */
export interface PlanReader {
  months: number;
  remaining: number;
  year: number;
  forecast: (voice: BudgetVoice) => VoiceForecast;
}

export function createPlanReader({ rows, now, oldest = null }: PlanContext): PlanReader {
  const months = planMonths(now);
  const n = coveredMonths(rows, now, oldest, judgedIndexOf);
  const todayIso = getItalyDateIso(now);
  const { expected, openMonthly } = seriesCalendar(rows, now);
  const replacements = replacedBySeries(rows, now);
  const replacedRows = new Set(replacements.flatMap((replacement) => replacement.rows.map(({ row }) => row)));
  const seriesWithRowsAhead = new Set(expected.map((row) => row.recurringParentId));
  /** The months left before a series that starts later on; a yearly one has none to fill. */
  const monthsBefore = ({ monthly, start }: SeriesReplacement) =>
    monthly ? Math.min(months.remaining, Math.max(0, start - months.remainingFrom)) : 0;

  const forecast = (voice: BudgetVoice): VoiceForecast => {
    const item = { ...voice, id: '', amount: 0, order: 0, period: 'monthly' } as BudgetItem;
    const byMonth = new Map<number, number>();
    let total = 0;
    // Summed on its own, not by difference: a voice all in series leaves exactly zero.
    let ordinaryHistory = 0;
    let spentInClosedMonths = 0;
    let spentToDate = 0;
    let setAsideInClosedMonths = 0;
    let singlesAhead = 0;
    let promised = 0;

    for (const row of rows) {
      if (!expenseMatchesItem(row, item)) continue;
      const index = judgedIndexOf(row);
      const amount = Math.abs(row.amount);
      if (index >= months.historyFrom && index <= months.historyTo) {
        total += amount;
        byMonth.set(index, (byMonth.get(index) ?? 0) + amount);
        if (!isSeriesRow(row) && !replacedRows.has(row)) ordinaryHistory += amount;
      }
      if (index >= months.yearFrom && index <= months.yearTo) {
        const past = getItalyDateIso(toDate(row.date)) <= todayIso;
        if (index < months.remainingFrom) {
          spentInClosedMonths += amount;
          if (!past) setAsideInClosedMonths += amount;
        } else if (!isSeriesRow(row)) {
          singlesAhead += amount;
          if (!past) promised += amount;
        }
        // Set aside counts from the month it was decided in: that money can no longer be cut (§ 9.4).
        if (past || isSetAside(row)) spentToDate += amount;
      }
    }

    let seriesAhead = 0;
    for (const row of expected) {
      if (expenseMatchesItem(row, item)) seriesAhead += Math.abs(row.amount);
    }

    // Every figure below comes from these sums: from here on the order the rows were read in has no say.
    total = withoutResidue(total);
    ordinaryHistory = withoutResidue(ordinaryHistory);
    spentInClosedMonths = withoutResidue(spentInClosedMonths);
    spentToDate = withoutResidue(spentToDate);
    setAsideInClosedMonths = withoutResidue(setAsideInClosedMonths);
    singlesAhead = withoutResidue(singlesAhead);
    promised = withoutResidue(promised);
    seriesAhead = withoutResidue(seriesAhead);
    const monthTotals = Array.from(byMonth.values(), withoutResidue);

    const ordinaryMonthly = n > 0 ? ordinaryHistory / n : 0;
    let ordinaryAhead = ordinaryMonthly * months.remaining;
    const replaced: VoiceReplacement[] = [];
    for (const replacement of replacements) {
      const own = replacement.rows.filter(({ row }) => expenseMatchesItem(row, item));
      if (own.length === 0) continue;
      const before = monthsBefore(replacement);
      if (n > 0) ordinaryAhead += (own.reduce((sum, { row }) => sum + Math.abs(row.amount), 0) / n) * before;
      replaced.push({
        first: replacement.first,
        rows: own,
        countedUntil: before > 0 ? replacement.start - 1 : null,
        ahead: seriesWithRowsAhead.has(replacement.first.recurringParentId),
      });
    }

    return {
      months: n,
      total,
      monthly: n > 0 ? total / n : 0,
      monthsWithSpending: monthTotals.filter((value) => value > 0).length,
      peak: Math.max(0, ...monthTotals),
      spentInClosedMonths,
      spentToDate,
      setAsideInClosedMonths,
      ordinaryMonthly,
      ordinaryAhead,
      replaced,
      seriesAhead,
      singlesAhead,
      promised,
      forecast: spentInClosedMonths + Math.max(ordinaryAhead, singlesAhead) + seriesAhead,
      hasOpenMonthlySeries: openMonthly.some((row) => expenseMatchesItem(row, item)),
    };
  };

  return { months: n, remaining: months.remaining, year: months.year, forecast };
}

export function buildVoiceForecast(voice: BudgetVoice, context: PlanContext): VoiceForecast {
  return createPlanReader(context).forecast(voice);
}

// ─── Month or year, «Usa», and the period switch (§ 5.4) ──────────────────────

// Without the residue of the divisions, or half a step could fall on the wrong side.
const roundTo = (value: number, step: number) => Math.round(withoutResidue(value / step)) * step;
const MIN_BUDGET = 10;

/**
 * What is already spent or in the calendar in the period of a budget, on the WHOLE period: `M` for an
 * annual one, `M × r` for a monthly one (impegni-da-pagare § 5.6). The series are in it as the forecast
 * counts them, an open one until December: a rent is as committed as a booked trip (D-IM18).
 */
export function committedTotal(voice: VoiceForecast, period: BudgetPeriod): number {
  const ahead = voice.singlesAhead + voice.seriesAhead;
  return period === 'annual' ? voice.spentInClosedMonths + ahead : ahead;
}

// Compared in cents and before dividing by the months: a tolerance on the monthly share would be
// worth `r` times as much on the year (960,04 € over 12 months is not covered by 80 € a month).
const occurrences = (period: BudgetPeriod, remaining: number) => (period === 'annual' ? 1 : remaining);

/** `⌈M⌉`: the lowest budget, to the 10 €, that covers what is committed to the cent. */
export function committedFloor(voice: VoiceForecast, period: BudgetPeriod, remaining: number): number {
  return Math.ceil(cents(committedTotal(voice, period)) / (occurrences(period, remaining) * 1000)) * 10;
}

/** Whether a budget is below `M`, to the cent. */
export function isBelowCommitted(amount: number, voice: VoiceForecast, period: BudgetPeriod, remaining: number): boolean {
  return cents(amount * occurrences(period, remaining)) < cents(committedTotal(voice, period));
}

/** The period proposed to a voice WITHOUT a budget (D-PB6). «Above 40%» in whole cents: 40.84 of 102.10 is not. */
export function proposePeriod(voice: VoiceForecast): BudgetPeriod {
  if (voice.months < 6 || voice.hasOpenMonthlySeries) return 'monthly';
  return voice.monthsWithSpending <= 6 || cents(voice.peak) * 5 > cents(voice.total) * 2 ? 'annual' : 'monthly';
}

/**
 * The single expenses of the months left (`ordinary`, on the whole of them), plus the closed months and the
 * series, to the 50 € a year or the 10 € a month. Never below what is committed: 1.000 € promised over 12 months would
 * round to 80 a month, 960.
 */
function roundedBudget(
  voice: VoiceForecast,
  ordinary: number,
  period: BudgetPeriod,
  remaining: number,
): number {
  const value =
    period === 'annual'
      ? roundTo(voice.spentInClosedMonths + ordinary + voice.seriesAhead, 50)
      : roundTo((ordinary + voice.seriesAhead) / remaining, 10);
  return Math.max(MIN_BUDGET, value, committedFloor(voice, period, remaining));
}

/** What «Usa» writes; null when there is nothing to expect. */
export function forecastAmount(voice: VoiceForecast, period: BudgetPeriod, remaining: number): number | null {
  if (voice.forecast <= 0) return null;
  return roundedBudget(voice, Math.max(voice.ordinaryAhead, voice.singlesAhead), period, remaining);
}

/**
 * What «Aggiungili» writes: the promised expenses ON TOP of the usual ones instead of inside them.
 * Null when that is no more than «Usa» proposes or than the budget already written.
 */
export function addPromisedAmount(
  voice: VoiceForecast,
  period: BudgetPeriod,
  remaining: number,
  budget: number | null,
): number | null {
  if (voice.promised <= 0) return null;
  const ordinary = Math.max(voice.ordinaryAhead, voice.singlesAhead - voice.promised) + voice.promised;
  const added = roundedBudget(voice, ordinary, period, remaining);
  return added > Math.max(forecastAmount(voice, period, remaining) ?? 0, budget ?? 0) ? added : null;
}

/**
 * The amount pre-filled in a new budget row, for any voice: «Usa» on its forecast, 0 when there
 * is nothing to expect (the field stays empty).
 */
export function suggestBudgetAmount(voice: BudgetVoice, period: BudgetPeriod, context: PlanContext): number {
  const reader = createPlanReader(context);
  return forecastAmount(reader.forecast(voice), period, reader.remaining) ?? 0;
}

/** A figure carried to the other period (D-PB22). */
export function convertAmount(amount: number, from: BudgetPeriod, to: BudgetPeriod): number {
  if (from === to) return amount;
  return to === 'annual' ? amount * 12 : Math.max(MIN_BUDGET, roundTo(amount / 12, 10));
}

export interface PeriodDraft {
  period: BudgetPeriod;
  amount: number;
  /** What the row held before the last switch, and what the switch wrote. */
  origin?: { period: BudgetPeriod; amount: number; converted: number };
}

/** The pill of a row with a figure: converts it, and going back untouched restores it. */
export function switchPeriod(draft: PeriodDraft, period: BudgetPeriod): PeriodDraft {
  if (period === draft.period) return draft;
  const { origin } = draft;
  if (origin && origin.period === period && origin.converted === draft.amount) {
    return { period, amount: origin.amount };
  }
  const converted = convertAmount(draft.amount, draft.period, period);
  return { period, amount: converted, origin: { period: draft.period, amount: draft.amount, converted } };
}

/** The item moved to `period`: it goes to the end of its new section. */
export function changeItemPeriod(
  item: BudgetItem,
  period: BudgetPeriod,
  amount: number,
  items: readonly BudgetItem[],
): BudgetItem {
  if (period === item.period) return { ...item, amount };
  const last = items
    .filter((i) => i.id !== item.id && i.kind === item.kind && i.period === period)
    .reduce((max, i) => Math.max(max, i.order), -1);
  return { ...item, period, amount, order: last + 1 };
}

// ─── Proposed income (§ 5.5) ──────────────────────────────────────────────────

export interface IncomeProposal {
  /** `Σ income of the history ÷ n × 12`. */
  income: number;
  monthly: number;
  /** Income − spending over the history months, as Tracciamento counts them. */
  savings: number;
  savingsPercent: number | null;
  months: number;
  /** No December among the `n` months: a thirteenth month's pay is not in the figure (D-PB29). */
  missingDecember: boolean;
}

export function proposeIncome({ rows, now, oldest = null }: PlanContext): IncomeProposal | null {
  const n = coveredMonths(rows, now, oldest);
  if (n === 0) return null;
  const { historyFrom, historyTo } = planMonths(now);
  let income = 0;
  let spending = 0;
  for (const row of rows) {
    const index = monthIndexOf(row.date);
    if (index < historyFrom || index > historyTo || row.type === 'transfer') continue;
    // Income keeps its stored sign (`calculateTotalIncome`); «Fuori dal budget» rows count here.
    if (row.type === 'income') income += row.amount;
    else spending += Math.abs(row.amount);
  }
  const savings = income - spending;
  return {
    income: (income / n) * 12,
    monthly: income / n,
    savings,
    savingsPercent: income > 0 ? (savings / income) * 100 : null,
    months: n,
    missingDecember: !Array.from({ length: n }, (_, back) => (historyTo - back) % 12).includes(11),
  };
}

/** A closed calendar year's income from the monthly totals; null when the year has none. */
export function incomeOfYear(totals: ExpenseTotalsYear | null | undefined): number | null {
  if (!totals) return null;
  let income = 0;
  let found = false;
  for (const month of Object.values(totals.months)) {
    for (const cell of month?.cells ?? []) {
      if (cell.type !== 'income') continue;
      found = true;
      income += cell.sum;
    }
  }
  return found ? income : null;
}

// ─── The saved plan (§ 5.1) ───────────────────────────────────────────────────

export function savingsInEuro(income: number, mode: BudgetYearPlan['savingsMode'], value: number): number {
  return mode === 'percent' ? (income * value) / 100 : value;
}

/** Zero is an answer; negative is not, and a percentage stops at 100 with one decimal. */
export function isValidSavings(mode: BudgetYearPlan['savingsMode'], value: number): boolean {
  if (!Number.isFinite(value) || value < 0) return false;
  return mode === 'amount' || (value <= 100 && Math.abs(value * 10 - Math.round(value * 10)) < 1e-9);
}

export interface YearPlanDraft {
  /** null = the field is empty. */
  income: number | null;
  incomeSource: BudgetYearPlan['incomeSource'];
  savingsMode: BudgetYearPlan['savingsMode'];
  savingsValue: number | null;
  /** Set when the history's proposal was taken (first save, «Ricalcola»). */
  incomeProposedAt?: Date;
}

/**
 * The `yearPlans` to write on «Salva»: every other year as it was, and `year` replaced — or
 * dropped when the savings or the income is empty (no savings, no plan: D-PB20).
 */
export function upsertYearPlan(
  existing: Record<string, BudgetYearPlan> | undefined,
  year: number,
  draft: YearPlanDraft,
  now: Date,
): Record<string, BudgetYearPlan> {
  const key = String(year);
  const plans = { ...(existing ?? {}) };
  if (draft.income === null || draft.savingsValue === null) {
    delete plans[key];
    return plans;
  }
  const plan: BudgetYearPlan = {
    income: draft.income,
    incomeSource: draft.incomeSource,
    savingsMode: draft.savingsMode,
    savingsValue: draft.savingsValue,
    savedAt: now,
  };
  if (draft.incomeSource === 'history') {
    // Saving a budget change does not re-date the proposal.
    plan.incomeProposedAt = draft.incomeProposedAt ?? existing?.[key]?.incomeProposedAt ?? now;
  }
  plans[key] = plan;
  return plans;
}

// ─── The account of the plan (§ 5.6) ──────────────────────────────────────────

/** Rows of spending that belong to no expense category (cleared or deleted). */
export const UNCATEGORIZED_ID = 'uncategorized';

export interface PlanCategory {
  categoryId: string;
  name: string;
  type: ExpenseCategory['type'] | null;
  forecast: VoiceForecast;
  /** The category's own budget; type and subcategory budgets are limits inside it (D-PB15). */
  budget: BudgetItem | null;
}

/**
 * The categories the window lists (D-PB5): every spending category that spent in the history or
 * is expected to, plus every one with a budget; by the history's total, then by name. «Senza
 * categoria» closes the list when something is expected in it.
 */
export function buildPlanCategories(
  categories: readonly ExpenseCategory[],
  items: readonly BudgetItem[],
  context: PlanContext,
): PlanCategory[] {
  const spendingCategories = categories.filter((c) => c.type === 'fixed' || c.type === 'variable' || c.type === 'debt');
  const known = new Set(spendingCategories.map((c) => c.id));
  const loose = context.rows
    .filter((row) => row.type !== 'income' && row.type !== 'transfer' && !known.has(row.categoryId))
    .map((row) => ({ ...row, categoryId: UNCATEGORIZED_ID }));
  // Rows keep their own id in every known category, so one reader serves both.
  const rows = [...context.rows.filter((row) => row.type === 'income' || known.has(row.categoryId)), ...loose];
  const reader = createPlanReader({ ...context, rows });

  const voiceOf = (categoryId: string): BudgetVoice => ({ kind: 'expense', scope: 'category', categoryId });
  const list: PlanCategory[] = spendingCategories
    .map((category) => ({
      categoryId: category.id,
      name: category.name,
      type: category.type,
      forecast: reader.forecast(voiceOf(category.id)),
      budget:
        items.find((i) => i.kind === 'expense' && i.scope === 'category' && i.categoryId === category.id) ?? null,
    }))
    .filter((line) => line.budget !== null || line.forecast.total > 0 || line.forecast.forecast > 0)
    .sort((a, b) => b.forecast.total - a.forecast.total || a.name.localeCompare(b.name, 'it'));

  const uncategorized = reader.forecast(voiceOf(UNCATEGORIZED_ID));
  if (uncategorized.forecast > 0) {
    list.push({ categoryId: UNCATEGORIZED_ID, name: 'Senza categoria', type: null, forecast: uncategorized, budget: null });
  }
  return list;
}

/**
 * `F`: «Fuori dal budget», spent in the closed months plus, for the rest, the history's average or
 * the single rows dated there when they are more. One maximum on the whole, not one per category.
 */
export function outsideBudget({ rows, now, oldest = null }: PlanContext): number {
  const months = planMonths(now);
  const n = coveredMonths(rows, now, oldest);
  let history = 0;
  let closed = 0;
  let singlesAhead = 0;
  for (const row of rows) {
    if (row.excludeFromBudget !== true || row.type === 'income' || row.type === 'transfer') continue;
    const index = monthIndexOf(row.date);
    const amount = Math.abs(row.amount);
    if (index >= months.historyFrom && index <= months.historyTo) history += amount;
    if (index >= months.yearFrom && index < months.remainingFrom) closed += amount;
    if (index >= months.remainingFrom && index <= months.yearTo && !isSeriesRow(row)) singlesAhead += amount;
  }
  return closed + Math.max(n > 0 ? (history / n) * months.remaining : 0, singlesAhead);
}

/** What the year costs if the budget as WRITTEN is spent whole: what a row is set against the forecast with (D-IM17), not `E`. */
export function writtenSpending(budget: Pick<BudgetItem, 'amount' | 'period'>, forecast: VoiceForecast, remaining: number): number {
  return budget.period === 'annual' ? budget.amount : forecast.spentInClosedMonths + budget.amount * remaining;
}

/** `E`: what the year will cost in a category, budget or not: never less than what is committed (D-IM14, D-IM18). */
export function expectedSpending(line: PlanCategory, remaining: number): number {
  const { budget, forecast } = line;
  if (!budget) return forecast.forecast;
  if (budget.period === 'annual') return Math.max(budget.amount, committedTotal(forecast, 'annual'));
  return forecast.spentInClosedMonths + Math.max(budget.amount * remaining, committedTotal(forecast, 'monthly'));
}

export type PlanStatus = 'missing-savings' | 'missing-income' | 'savings-exceed' | 'outside-exceed' | 'unread-budget' | 'ok';

export interface PlanInput {
  lines: readonly PlanCategory[];
  remaining: number;
  /** null = the field is empty. */
  income: number | null;
  /** In euro (`savingsInEuro`); null = the field is empty. */
  savings: number | null;
  /** `F` (`outsideBudget`). */
  outside: number;
  ceiling: number | undefined;
  /** A category's budget cannot be read: what is computed from the budgets is not said (D-VI, § 4.5). */
  unread?: boolean;
}

export interface BudgetPlan {
  status: PlanStatus;
  remaining: number;
  savings: number | null;
  /** `F`. */
  outside: number;
  /** `P = income − savings`. */
  spendable: number | null;
  /** `L = P − F`, «sotto il tetto». */
  limit: number | null;
  /** `Σ R`. */
  spentSoFar: number;
  /** `A = Σ E`. */
  expected: number;
  /** `A − L`, only when the plan can be computed. */
  over: number | null;
  /** `T*`. */
  proposedCeiling: number | null;
  /** The bar's parts; they add up to `expected`. */
  bar: { spent: number; monthly: number; annual: number; unbudgeted: number };
  /** How much more than the plan the written ceiling lets one spend (above 10 €). */
  ceilingExcess: number | null;
  /** The year's budgets as a monthly share of the ceiling, with the two largest by name (D-PB19). */
  annualShare: { perMonth: number; names: string[] } | null;
  /** The month's category budgets above the written ceiling (D-PB21): said, never blocking. */
  monthlyOverCeiling: { total: number; excess: number } | null;
}

export function computeBudgetPlan({ lines, remaining, income, savings, outside, ceiling, unread = false }: PlanInput): BudgetPlan {
  const bar = { spent: 0, monthly: 0, annual: 0, unbudgeted: 0 };
  let expected = 0;
  let spentSoFar = 0;
  let monthlyBudgets = 0;
  for (const line of lines) {
    const value = expectedSpending(line, remaining);
    const spent = line.forecast.spentInClosedMonths;
    expected += value;
    spentSoFar += spent;
    bar.spent += spent;
    if (!line.budget) bar.unbudgeted += value - spent;
    else if (line.budget.period === 'annual') bar.annual += value - spent;
    else {
      bar.monthly += value - spent;
      monthlyBudgets += line.budget.amount;
    }
  }

  const spendable = income === null || savings === null ? null : income - savings;
  const limit = spendable === null ? null : spendable - outside;
  let status: PlanStatus = 'ok';
  if (savings === null) status = 'missing-savings';
  else if (income === null) status = 'missing-income';
  else if (spendable! <= EPSILON) status = 'savings-exceed';
  else if (limit! <= EPSILON) status = 'outside-exceed';

  const computable = status === 'ok';
  if (computable && unread) status = 'unread-budget';
  const excess = computable && ceiling !== undefined ? spentSoFar + remaining * ceiling - limit! : 0;
  const annual = lines
    .flatMap((line) => (line.budget?.period === 'annual' ? [{ name: line.name, amount: line.budget.amount }] : []))
    .sort((a, b) => b.amount - a.amount);

  return {
    status,
    remaining,
    savings,
    outside,
    spendable,
    limit,
    spentSoFar,
    expected,
    over: status === 'ok' ? expected - limit! : null,
    proposedCeiling: computable ? Math.max(0, Math.floor(withoutResidue(limit! - spentSoFar) / (remaining * 10)) * 10) : null,
    bar,
    ceilingExcess: excess > 10 ? excess : null,
    annualShare:
      annual.length > 0 && !unread
        ? {
            perMonth: annual.reduce((sum, a) => sum + a.amount, 0) / 12,
            names: annual.slice(0, 2).map((a) => a.name),
          }
        : null,
    monthlyOverCeiling:
      ceiling !== undefined && !unread && monthlyBudgets > ceiling
        ? { total: monthlyBudgets, excess: monthlyBudgets - ceiling }
        : null,
  };
}

export type PlanBarPart = 'spent' | 'monthly' | 'annual' | 'unbudgeted' | 'over';

export interface PlanBar {
  /** In drawing order; `percent` is the part's width, cut at the line of the limit. */
  parts: Array<{ id: PlanBarPart; value: number; percent: number }>;
  /** Where the line of `L` stands. */
  limitPercent: number;
}

/**
 * The bar of the plan (§ 6.1): on a scale of `max(A, L)`, the parts in order up to the line of `L`,
 * and what passes it as one part of its own. A part's `value` is always whole — the legend prints it —
 * while its width stops at the line. Null when the plan cannot be computed.
 */
export function buildPlanBar(plan: BudgetPlan): PlanBar | null {
  if (plan.over === null || plan.limit === null) return null;
  const scale = Math.max(plan.expected, plan.limit);
  let room = plan.limit;
  const parts: PlanBar['parts'] = (['spent', 'monthly', 'annual', 'unbudgeted'] as const)
    .map((id) => {
      const value = plan.bar[id];
      const drawn = Math.max(0, Math.min(value, room));
      room -= drawn;
      return { id, value, percent: (drawn / scale) * 100 };
    })
    .filter((part) => part.value > EPSILON);
  if (plan.over > EPSILON) parts.push({ id: 'over', value: plan.over, percent: (plan.over / scale) * 100 });
  return { parts, limitPercent: (plan.limit / scale) * 100 };
}

// ─── «Adatta le variabili» (§ 5.7) ────────────────────────────────────────────

export type VariableFit =
  | { status: 'fitted'; amounts: Record<string, number>; count: number }
  /** Even at the minimum the variable budgets are not enough: nothing changes. */
  | { status: 'insufficient'; missing: number };

/**
 * Cuts the variable category budgets in proportion until the plan holds (D-PB9, D-PB23): never
 * below 10 € or what is already spent or in the calendar (D-IM14, D-IM18), never above where it started. Returns the
 * new figures by item id, each in its own period; the caller writes them in the draft.
 */
export function fitVariableBudgets(lines: readonly PlanCategory[], over: number, remaining: number): VariableFit {
  const voices = lines.flatMap((line) => {
    const { budget } = line;
    if (!budget || line.type !== 'variable') return [];
    const annual = budget.period === 'annual';
    const spent = annual ? line.forecast.spentToDate : 0;
    const floor = Math.min(budget.amount, Math.max(MIN_BUDGET, committedFloor(line.forecast, budget.period, remaining)));
    /** What is left to spend under a figure `b`. */
    const weight = (b: number) => (annual ? Math.max(0, b - spent) : b * remaining);
    return [{ id: budget.id, start: budget.amount, spent, floor, weight, value: budget.amount }];
  });

  const reducible = voices.reduce((sum, v) => sum + v.weight(v.start) - v.weight(v.floor), 0);
  if (reducible < over - EPSILON) return { status: 'insufficient', missing: over - reducible };

  const totalWeight = voices.reduce((sum, v) => sum + v.weight(v.start), 0);
  const share = totalWeight > 0 ? Math.max(0, 1 - Math.max(0, over) / totalWeight) : 1;
  let left = over;
  for (const v of voices) {
    if (over <= EPSILON) break;
    const scaled = roundTo(v.spent + Math.max(0, v.start - v.spent) * share, 10);
    v.value = Math.min(v.start, Math.max(v.floor, scaled));
    left -= v.weight(v.start) - v.weight(v.value);
  }

  while (left > EPSILON) {
    const [largest] = voices.filter((v) => v.value > v.floor).sort((a, b) => b.weight(b.value) - a.weight(a.value));
    if (!largest) break;
    const next = Math.max(largest.floor, largest.value - 10);
    left -= largest.weight(largest.value) - largest.weight(next);
    largest.value = next;
  }

  const changed = voices.filter((v) => v.value !== v.start);
  return { status: 'fitted', amounts: Object.fromEntries(changed.map((v) => [v.id, v.value])), count: changed.length };
}
