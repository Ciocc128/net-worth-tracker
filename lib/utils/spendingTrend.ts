/**
 * The figures of «Andamento del mese» (Cashflow › Tracciamento, doc/andamento-spese/README.md): the
 * spending of ONE month accumulated day by day, against ONE comparison — the mean of the closed
 * months, last month, or the same month a year ago; and the same month beside each closed one, all
 * read at the same day («Mesi a confronto», doc/cashflow-revisione/README.md § 5.2.1).
 *
 * Pure and read-free (D-AM10): it works on the rows `trackingWindow(period)` already holds (the
 * period and the twelve months before it). Day and month of a row are read in Italian time, like the
 * monthly buckets of the tab, and «spesa» is exactly what the trio's «Spese» counts
 * (`isSpendingRow`: every type but income and transfer, a magnitude), so the two identities of
 * § 5.1 hold by construction: the value at today is `settleTotals(totals, scheduled).expenses`, the
 * value at the last day is `totals.expenses`. Since IM5 (doc/impegni-da-pagare § 9.3) every curve, month and
 * comparison is the JUDGED spending — «Fuori dal budget» rows left out of every month alike (`judgedMonth.ts`);
 * `leftOut` and `actualCurve` keep what was taken out, so those two identities hold with it added back.
 *
 * What is SET ASIDE in a month and paid later (§ 9.4, D-IM31) has no day of its own: it sits on the last day of the
 * axis, whatever the month's length. It enters a comparison only when the month on screen is closed; while that
 * month runs, its last day included, both sides are read without it.
 *
 * The words live in `cashflowNarrative.ts` (`describeSpendingTrend`); this file prints nothing.
 */

import { NO_TREND_CHOICE, TREND_MIN_AVERAGE_MONTHS, resolveTrendMonths, type TrendMonthChoice } from '@/lib/utils/trendMonths';
import type { SpendingTrendMonths } from '@/types/assets';
import type { Expense } from '@/types/expenses';
import type { Period } from '@/lib/utils/period';
import { getExpenseDate } from '@/lib/utils/expenseHelpers';
import { getItalyDate, getItalyDateIso, getItalyMonthYear } from '@/lib/utils/dateHelpers';
import { MONTH_NAMES } from '@/lib/constants/months';
import { isSpendingRow } from '@/lib/utils/tracciamentoSummary';
import { NO_LEFT_OUT_REASON, isLeftOutOfJudgement, isSetAside, mergeReasons, type LeftOutReason } from '@/lib/utils/judgedMonth';

export type TrendComparisonId = 'media' | 'precedente' | 'annoPrima';

/** The pill's order. */
export const TREND_COMPARISON_IDS: readonly TrendComparisonId[] = ['media', 'precedente', 'annoPrima'];

/** The mean reaches back at most this many closed months. */
export const TREND_MAX_AVERAGE_MONTHS = 12;
/** Below this many closed months no month is judged out of scale (D-CF6). */
export const TREND_MIN_MONTHS_FOR_OUTLIERS = 6;
/** The MAD never falls below this share of the median: near-identical months stay in (D-CF6). */
export const TREND_MAD_FLOOR_SHARE = 0.05;
/** Iglewicz–Hoaglin modified z-score threshold (NIST/SEMATECH e-Handbook § 1.3.5.17). */
export const TREND_OUTLIER_Z = 3.5;

/** Where the comparison is remembered on the device (`'media' | 'precedente' | 'annoPrima'`). */
export const TREND_STORAGE_KEY = 'cashflow.andamento.confronto';

/** Why every comparison is off while the rows set aside are not read. */
export const TREND_INCOMPLETE_REASON = 'Le spese accantonate non si sono ancora caricate';

export type TrendMonthPeriod = Extract<Period, { kind: 'month' }>;

/** The words each comparison needs in a sentence, so the narrative holds no grammar of its own. */
export interface TrendComparisonPhrases {
  /** «della media degli ultimi 2 mesi», «di settembre», «di ottobre 2025». */
  than: string;
  /** «la media degli ultimi 2 mesi», «settembre», «ottobre 2025» — after «come». */
  like: string;
  /** «la media», «settembre», «ottobre 2025» — the tablet index's short reference. */
  short: string;
  /** «La media chiude il mese a», «Settembre ha chiuso a». */
  closes: string;
}

export interface TrendComparison {
  id: TrendComparisonId;
  /** The pill's text: «Media 12 mesi», «Settembre», «Ottobre 2025». */
  label: string;
  available: boolean;
  /** Why it is off — the pill's accessible name and title; null when available. */
  reason: string | null;
  /** Months behind a mean (0 for the other two and when off). */
  months: number;
  /** Cumulative spending over the period's axis (`daysInMonth` values); null when off. */
  series: number[] | null;
  /** The comparison's whole month (for a mean, the mean of the totals), what was set aside in it included; null when off. */
  total: number | null;
  /** What it had spent by today's day, never with what was set aside; null when off and when the month is not running. */
  atToday: number | null;
  phrases: TrendComparisonPhrases;
}

/** A closed month with its whole spending (the unit of the normal-months mean). */
export interface TrendMonthTotal {
  year: number;
  month: number;
  total: number;
}

/** One closed month of «Mesi a confronto»: what it had spent by the reading's day (D-CF42). */
export interface TrendMonthPoint extends TrendMonthTotal {
  /** Cumulative spending at the reading's day; the whole month when the period is a closed one. */
  value: number;
  /** Behind the mean, the lowest and the highest; false = out of scale or taken out by the reader, drawn apart (D-CF46). */
  kept: boolean;
}

/**
 * «Mesi a confronto» (doc/cashflow-revisione/README.md § 5.2.1): the period's month beside each closed month of the
 * mean, all read at the same day. The mean, the lowest and the highest come from the kept months alone, and the
 * period's month is never one of them.
 */
export interface MonthsComparison {
  /** Today's day in the running month; null in a closed one, which is judged whole. */
  day: number | null;
  /** The closed months (at most twelve), in calendar order, the out-of-scale ones included. */
  months: TrendMonthPoint[];
  /** `value` holds `setAside`, which is there only in a closed month. */
  current: { year: number; month: number; value: number; leftOut: number; setAside: number; reason: LeftOutReason };
  average: number;
  low: TrendMonthPoint;
  high: TrendMonthPoint;
}

export interface SpendingTrend {
  year: number;
  month: number;
  daysInMonth: number;
  relation: 'past' | 'current' | 'future';
  /** Today's day of the month in the current month, else null. */
  today: number | null;
  /** Cumulative spending already spent, day 1 … (`today` or `daysInMonth`; empty in a future month). A closed month ends with `setAside`. */
  spent: number[];
  /** Cumulative spending with the calendar (every row of the month), `daysInMonth` values. */
  withCalendar: number[];
  /** The month's judged spending dated after today, and what is set aside while the month is open. */
  scheduledTotal: number;
  /** Set aside in this month and paid later. */
  setAside: number;
  /**
   * The month's euros judged in no month or in an earlier one, taken out of `spent`, `withCalendar` and `scheduledTotal`: up to the
   * reading's day (the whole month when it is closed, nothing in a future one) and dated after today.
   */
  leftOut: { spent: number; scheduled: number };
  /** Why, for `leftOut.spent` alone. */
  leftOutSpentReason: LeftOutReason;
  /** Why, over the whole month: the dotted line's name. */
  leftOutReason: LeftOutReason;
  /** False while the rows set aside are not read: the real spending, nothing left out and no comparison. */
  complete: boolean;
  /** Cumulative REAL spending with the calendar, so without `setAside`: the dotted line. Null when nothing was left out. */
  actualCurve: number[] | null;
  /** The three comparisons, in the pill's order. */
  comparisons: TrendComparison[];
  /** The period's month beside each closed one (D-CF42); null while the mean is off and in a month ahead of today. */
  monthsComparison: MonthsComparison | null;
  /** The closed months the mean can stand on, in calendar order, each kept or not (D-CF44); empty while the mean is off. */
  months: TrendMonthChoice[];
  /** The reader's choice would leave fewer than two months in THIS period: the app's proposal holds here. */
  choiceIgnored: boolean;
}

export interface NormalMonthsSplit {
  kept: number[];
  excluded: number[];
}

/**
 * Which of the closed months' totals are «normal» (D-CF6, doc/cashflow-revisione/README.md § 5.2): with at
 * least 6 months, the modified z-score of Iglewicz and Hoaglin on the median and the MAD (the MAD floored at 5% of
 * the median); a month with |z| > 3.5 — in either direction — is left out WHOLE. Under 6 months nothing is
 * excluded. Returns indexes into `totals`.
 */
export function splitNormalMonths(totals: readonly number[]): NormalMonthsSplit {
  const all = totals.map((_, i) => i);
  if (totals.length < TREND_MIN_MONTHS_FOR_OUTLIERS) return { kept: all, excluded: [] };
  const median = (values: number[]): number => {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  };
  const m = median([...totals]);
  const mad = median(totals.map((t) => Math.abs(t - m)));
  const madStar = Math.max(mad, TREND_MAD_FLOOR_SHARE * m);
  if (madStar <= 0) return { kept: all, excluded: [] };
  const kept: number[] = [];
  const excluded: number[] = [];
  totals.forEach((total, i) => {
    const z = (0.6745 * (total - m)) / madStar;
    (Math.abs(z) > TREND_OUTLIER_Z ? excluded : kept).push(i);
  });
  return { kept, excluded };
}

// ─── Calendar helpers ─────────────────────────────────────────────────────────

const monthIndex = (year: number, month: number): number => year * 12 + (month - 1);
const daysIn = (year: number, month: number): number => new Date(year, month, 0).getDate();

function shiftMonth(year: number, month: number, by: number): { year: number; month: number } {
  const index = monthIndex(year, month) + by;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/** The comparison's value on day `day` of a month of `days` days: a shorter month stays flat on its total (D-AM7). */
function readAt(series: readonly number[], day: number): number {
  return series[Math.min(day, series.length) - 1] ?? 0;
}

function accumulate(daily: readonly number[]): number[] {
  let running = 0;
  return daily.map((value) => (running += value));
}

interface Buckets {
  /** Daily judged spending per month index, summed in ONE pass over the window. */
  daily: Map<number, number[]>;
  /** The spending of the same days judged in no month or in an earlier one, apart, and why. */
  leftOut: Map<number, number[]>;
  reasons: Map<number, LeftOutReason>;
  /** Set aside in each month, paid later. */
  setAside: Map<number, number>;
  /** The month of the first row of ANY type, or the first one set aside in; null for no rows at all. */
  firstMonth: number | null;
}

/** Why a row the judgement takes out of its month is out of it. */
const reasonOf = (row: Expense): LeftOutReason => ({
  excluded: isLeftOutOfJudgement(row),
  setAsideIn: isSetAside(row) ? [row.spendingMonth as string] : [],
});

/** `judged` false: every row by its date, as if no judgement existed. */
function bucketRows(rows: readonly Expense[], judged: boolean): Buckets {
  const daily = new Map<number, number[]>();
  const leftOut = new Map<number, number[]>();
  const reasons = new Map<number, LeftOutReason>();
  const setAside = new Map<number, number>();
  let firstMonth: number | null = null;
  for (const row of rows) {
    const date = getItalyDate(getExpenseDate(row.date));
    const year = date.getFullYear();
    const month = date.getMonth() + 1;
    const index = monthIndex(year, month);
    if (firstMonth === null || index < firstMonth) firstMonth = index;
    if (!isSpendingRow(row)) continue;
    const excluded = judged && isLeftOutOfJudgement(row);
    const aside = judged && isSetAside(row);
    if (aside) {
      const [asideYear, asideMonth] = (row.spendingMonth as string).split('-').map(Number);
      const asideIndex = monthIndex(asideYear, asideMonth);
      setAside.set(asideIndex, (setAside.get(asideIndex) ?? 0) + Math.abs(row.amount));
      // A month whose only spending was set aside in it is a month of the history too.
      if (asideIndex < firstMonth) firstMonth = asideIndex;
    }
    if (excluded || aside) {
      reasons.set(index, mergeReasons(reasons.get(index) ?? NO_LEFT_OUT_REASON, reasonOf(row)));
    }
    const into = excluded || aside ? leftOut : daily;
    let days = into.get(index);
    if (!days) {
      days = new Array<number>(daysIn(year, month)).fill(0);
      into.set(index, days);
    }
    days[date.getDate() - 1] += Math.abs(row.amount);
  }
  return { daily, leftOut, reasons, setAside, firstMonth };
}

/** The judged spending on its days, without what was set aside. */
const cumulativeOf = (buckets: Buckets, year: number, month: number): number[] =>
  accumulate(buckets.daily.get(monthIndex(year, month)) ?? new Array<number>(daysIn(year, month)).fill(0));

/** The same curve with `amount` on its last day. */
const endingWith = (series: readonly number[], amount: number): number[] =>
  series.map((value, i) => (i === series.length - 1 ? value + amount : value));

const monthLower = (month: number) => MONTH_NAMES[month - 1].toLowerCase();
const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

// ─── The trend ────────────────────────────────────────────────────────────────

/**
 * Builds every figure of the tile for `period` (a month) from the rows of the tab's window plus the ones set aside in
 * its months. `complete` false = that second read is missing: a mean of some months would be a wrong figure (§ 9.4).
 */
export function buildSpendingTrend(
  rows: readonly Expense[],
  period: TrendMonthPeriod,
  now: Date,
  choice: SpendingTrendMonths = NO_TREND_CHOICE,
  complete = true,
): SpendingTrend {
  const { year, month } = period;
  const daysInMonth = daysIn(year, month);
  const buckets = bucketRows(rows, complete);
  const setAsideIn = (index: number) => buckets.setAside.get(index) ?? 0;
  const todayMonth = getItalyMonthYear(now);
  const todayIndex = monthIndex(todayMonth.year, todayMonth.month);
  const periodIndex = monthIndex(year, month);
  const relation = periodIndex > todayIndex ? 'future' : periodIndex === todayIndex ? 'current' : 'past';
  const today = relation === 'current' ? getItalyDate(now).getDate() : null;

  // The month's own days: every spending row, and the part already spent (on or before today).
  const setAside = setAsideIn(periodIndex);
  const ownDays = cumulativeOf(buckets, year, month);
  const withCalendar = endingWith(ownDays, setAside);
  const lastSpentDay = relation === 'past' ? daysInMonth : relation === 'current' ? (today ?? 0) : 0;
  const toDate = relation === 'current' ? spentThroughToday(rows, year, month, daysInMonth, now, complete) : null;
  const spent = toDate ? toDate.judged.slice(0, lastSpentDay) : relation === 'past' ? withCalendar : [];
  const scheduledTotal = (withCalendar[daysInMonth - 1] ?? 0) - (spent[spent.length - 1] ?? 0);

  // What the judgement took out of this month, and the curve with it back in.
  const leftOutCurve = accumulate(buckets.leftOut.get(periodIndex) ?? new Array<number>(daysInMonth).fill(0));
  const leftOutWhole = leftOutCurve[daysInMonth - 1] ?? 0;
  const leftOutSpent = toDate ? (toDate.leftOut[lastSpentDay - 1] ?? 0) : relation === 'past' ? leftOutWhole : 0;
  const leftOut = { spent: leftOutSpent, scheduled: leftOutWhole - leftOutSpent };
  const leftOutReason = buckets.reasons.get(periodIndex) ?? NO_LEFT_OUT_REASON;
  const leftOutSpentReason = toDate ? toDate.reason : relation === 'past' ? leftOutReason : NO_LEFT_OUT_REASON;
  // Any amount draws the line: only naming it has a threshold. What is set aside here leaves the account in another month.
  const actualCurve = leftOutWhole > 0 ? ownDays.map((value, i) => value + leftOutCurve[i]) : null;

  const first = buckets.firstMonth;
  const exists = (index: number) => first !== null && index >= first;

  // The mean: the closed months from the first month on, at most twelve, none after today's month.
  const lastClosed = Math.min(periodIndex, todayIndex) - 1;
  // Without the rows set aside no month is comparable: there is no closed month to read.
  const averageStart = !complete ? Number.POSITIVE_INFINITY : Math.max(first ?? Number.POSITIVE_INFINITY, lastClosed - TREND_MAX_AVERAGE_MONTHS + 1);
  const averageIndexes: number[] = [];
  for (let index = averageStart; index <= lastClosed; index++) averageIndexes.push(index);

  // The closed months, whole. The app judges all of them (D-CF7), then the reader's choice wins (D-CF44).
  const closedMonths = averageIndexes.map((index) => {
    const monthly = cumulativeOf(buckets, Math.floor(index / 12), (index % 12) + 1);
    return { year: Math.floor(index / 12), month: (index % 12) + 1, total: (monthly[monthly.length - 1] ?? 0) + setAsideIn(index), monthly };
  });
  const enough = closedMonths.length >= TREND_MIN_AVERAGE_MONTHS;
  const split = splitNormalMonths(closedMonths.map((m) => m.total));
  const { months: choices, choiceIgnored } = resolveTrendMonths(
    enough ? closedMonths.map((m, i) => ({ year: m.year, month: m.month, total: m.total, outOfScale: split.excluded.includes(i) })) : [],
    choice,
  );
  const keptMonths = closedMonths.filter((_, i) => choices[i]?.kept);
  const meanSeries = new Array<number>(daysInMonth).fill(0);
  let meanTotal = 0;
  let meanAtToday = 0;
  for (const kept of keptMonths) {
    for (let d = 1; d <= daysInMonth; d++) meanSeries[d - 1] += readAt(kept.monthly, d) / keptMonths.length;
    meanSeries[daysInMonth - 1] += (kept.total - readAt(kept.monthly, kept.monthly.length)) / keptMonths.length;
    meanTotal += kept.total / keptMonths.length;
    if (today !== null) meanAtToday += readAt(kept.monthly, today) / keptMonths.length;
  }
  const monthsComparison: MonthsComparison | null = (() => {
    if (keptMonths.length === 0 || relation === 'future') return null;
    const months = closedMonths.map(({ year: y, month: m, total, monthly }, i): TrendMonthPoint => ({
      year: y,
      month: m,
      total,
      value: today === null ? total : readAt(monthly, today),
      kept: choices[i].kept,
    }));
    const kept = months.filter((m) => m.kept);
    // Ties go to the earlier month for both ends: the same input always names the same month.
    return {
      day: today,
      months,
      current: { year, month, value: spent[spent.length - 1] ?? 0, leftOut: leftOut.spent, setAside: relation === 'past' ? setAside : 0, reason: leftOutSpentReason },
      average: kept.reduce((sum, m) => sum + m.value, 0) / kept.length,
      low: kept.reduce((best, m) => (m.value < best.value ? m : best)),
      high: kept.reduce((best, m) => (m.value > best.value ? m : best)),
    };
  })();

  const average: TrendComparison = (() => {
    const months = keptMonths.length;
    const phrases: TrendComparisonPhrases = {
      than: 'di un mese normale',
      like: 'un mese normale',
      short: 'un mese normale',
      closes: 'Un mese normale chiude a',
    };
    if (!enough) {
      return { id: 'media', label: 'Media', available: false, reason: complete ? 'Servono almeno 2 mesi chiusi' : TREND_INCOMPLETE_REASON, months: 0, series: null, total: null, atToday: null, phrases };
    }
    return { id: 'media', label: `Media ${months} mesi`, available: true, reason: null, months, series: meanSeries, total: meanTotal, atToday: today !== null ? meanAtToday : null, phrases };
  })();

  const single = (id: 'precedente' | 'annoPrima', target: { year: number; month: number }): TrendComparison => {
    const index = monthIndex(target.year, target.month);
    // The month's name carries its year when it is not the period's own (and a year ago always does).
    const withYear = id === 'annoPrima' || target.year !== year;
    const lower = withYear ? `${monthLower(target.month)} ${target.year}` : monthLower(target.month);
    const phrases: TrendComparisonPhrases = {
      than: `di ${lower}`,
      like: lower,
      short: lower,
      closes: `${capitalise(lower)} ha chiuso a`,
    };
    const label = capitalise(lower);
    // Closed means before today's month: a future period never compares with a month still running.
    if (!complete || !exists(index) || index >= todayIndex) {
      return { id, label, available: false, reason: complete ? `Nessun movimento a ${lower}` : TREND_INCOMPLETE_REASON, months: 0, series: null, total: null, atToday: null, phrases };
    }
    const series = cumulativeOf(buckets, target.year, target.month);
    // Read through the period's axis: a shorter month stays flat on its total, a longer one is cut.
    const onAxis = Array.from({ length: daysInMonth }, (_, d) => readAt(series, d + 1));
    const aside = setAsideIn(index);
    return {
      id, label, available: true, reason: null, months: 0,
      series: endingWith(onAxis, aside),
      total: (series[series.length - 1] ?? 0) + aside,
      atToday: today !== null ? readAt(series, today) : null,
      phrases,
    };
  };

  const previous = shiftMonth(year, month, -1);
  const yearAgo = shiftMonth(year, month, -12);

  return {
    year,
    month,
    daysInMonth,
    relation,
    today,
    spent,
    withCalendar,
    scheduledTotal,
    setAside,
    leftOut,
    leftOutSpentReason,
    leftOutReason,
    complete,
    actualCurve,
    comparisons: [average, single('precedente', previous), single('annoPrima', yearAgo)],
    monthsComparison,
    months: choices,
    choiceIgnored,
  };
}

/** Cumulative spending of the rows dated on or before today's Italian day, judged and left out apart, and why. */
function spentThroughToday(rows: readonly Expense[], year: number, month: number, daysInMonth: number, now: Date, complete: boolean): { judged: number[]; leftOut: number[]; reason: LeftOutReason } {
  const todayIso = getItalyDateIso(now);
  const judged = new Array<number>(daysInMonth).fill(0);
  const leftOut = new Array<number>(daysInMonth).fill(0);
  let reason = NO_LEFT_OUT_REASON;
  for (const row of rows) {
    if (!isSpendingRow(row)) continue;
    const date = getExpenseDate(row.date);
    if (getItalyDateIso(date) > todayIso) continue;
    const zoned = getItalyDate(date);
    if (zoned.getFullYear() !== year || zoned.getMonth() + 1 !== month) continue;
    const isOut = complete && (isLeftOutOfJudgement(row) || isSetAside(row));
    if (isOut) reason = mergeReasons(reason, reasonOf(row));
    (isOut ? leftOut : judged)[zoned.getDate() - 1] += Math.abs(row.amount);
  }
  return { judged: accumulate(judged), leftOut: accumulate(leftOut), reason };
}

// ─── The comparison the reader sees ───────────────────────────────────────────

/** The stored value if it is one of the three, else null. */
export function parseTrendChoice(raw: string | null | undefined): TrendComparisonId | null {
  return raw === 'media' || raw === 'precedente' || raw === 'annoPrima' ? raw : null;
}

/**
 * The comparison drawn: the remembered one when it is available, else the mean, else last month,
 * else a year ago, else none (the area alone). An off comparison never erases the memory — the
 * caller keeps the stored value as it is.
 */
export function resolveTrendComparison(trend: SpendingTrend, stored: TrendComparisonId | null): TrendComparison | null {
  const available = trend.comparisons.filter((comparison) => comparison.available);
  const remembered = stored ? available.find((comparison) => comparison.id === stored) : undefined;
  return remembered ?? available[0] ?? null;
}

// ─── The view the reader sees ─────────────────────────────────────────────────

/** The two views of the tile (D-CF41, D-CF42). */
export type TrendView = 'giorno' | 'mesi';

/** Where the view is remembered on the device. */
export const TREND_VIEW_STORAGE_KEY = 'cashflow.andamento.vista';

/** The stored view if it is «Mesi a confronto», else the day by day. */
export function parseTrendView(raw: string | null | undefined): TrendView {
  return raw === 'mesi' ? 'mesi' : 'giorno';
}

/** Why «Mesi a confronto» is off (the pill's accessible name and title); null when it can be opened. */
export function monthsViewUnavailableReason(trend: SpendingTrend): string | null {
  if (trend.monthsComparison) return null;
  if (!trend.complete) return TREND_INCOMPLETE_REASON;
  return trend.relation === 'future' ? 'Il mese non è ancora iniziato' : `Servono almeno ${TREND_MIN_AVERAGE_MONTHS} mesi chiusi`;
}

/** What the tile reads: the figures behind the sentence, unrounded. */
export interface TrendReading {
  relation: SpendingTrend['relation'];
  year: number;
  month: number;
  /** Today's day (current month only). */
  day: number | null;
  /** Spent at today, or over the whole month for a past one; 0 for a future month. Everything, «Spese»'s figure. */
  spent: number;
  /** The month's spending dated after today (a future month: everything). */
  scheduled: number;
  /**
   * The part of the figure the sentence names that belongs to no month or to an earlier one: of `spent`, or of
   * `scheduled` in a future month. The comparison's `delta` is read without it.
   */
  leftOut: number;
  leftOutReason: LeftOutReason;
  /** Set aside in a CLOSED month: beside `spent`, never in it, and in the `delta`. 0 while the month is open. */
  setAside: number;
  /** False: the comparisons are off because a read is missing, not because there is no month before. */
  complete: boolean;
  /** The monthly ceiling, only for a running or a future month (D-CF8); null otherwise, and on an incomplete read. */
  cap: number | null;
  comparison: {
    comparison: TrendComparison;
    /** The comparison at the same day (current) or over the whole month (past); null for a future month. */
    reference: number | null;
    /** The judged spending (a closed month's `setAside` included) − `reference`; null for a future month. */
    delta: number | null;
    /** The comparison's whole month. */
    total: number;
  } | null;
}

export function readSpendingTrend(trend: SpendingTrend, chosen: TrendComparison | null, cap: number | null = null): TrendReading {
  const judged = trend.spent[trend.spent.length - 1] ?? 0;
  const setAside = trend.relation === 'past' ? trend.setAside : 0;
  const spent = judged - setAside + trend.leftOut.spent;
  const base = {
    relation: trend.relation,
    year: trend.year,
    month: trend.month,
    day: trend.today,
    spent,
    scheduled: trend.scheduledTotal + trend.leftOut.scheduled,
    leftOut: trend.relation === 'future' ? trend.leftOut.scheduled : trend.leftOut.spent,
    leftOutReason: trend.relation === 'future' ? trend.leftOutReason : trend.leftOutSpentReason,
    setAside,
    complete: trend.complete,
    // Without the set-aside read the curve is the real spending, which the ceiling does not judge.
    cap: !trend.complete || trend.relation === 'past' || !cap || cap <= 0 ? null : cap,
  };
  if (!chosen || !chosen.series || chosen.total === null) return { ...base, comparison: null };
  if (trend.relation === 'future') return { ...base, comparison: { comparison: chosen, reference: null, delta: null, total: chosen.total } };
  // A past month is judged whole, a month in progress at the same day: the 31st against a 30-day month reads flat.
  const reference = trend.relation === 'past' ? chosen.total : (chosen.atToday ?? 0);
  return { ...base, comparison: { comparison: chosen, reference, delta: judged - reference, total: chosen.total } };
}
