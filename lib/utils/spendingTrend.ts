/**
 * The figures of «Andamento del mese» (Cashflow › Tracciamento, doc/andamento-spese/README.md): the
 * spending of ONE month accumulated day by day, against ONE comparison — the mean of the closed
 * months, last month, or the same month a year ago.
 *
 * Pure and read-free (D-AM10): it works on the rows `trackingWindow(period)` already holds (the
 * period and the twelve months before it). Day and month of a row are read in Italian time, like the
 * monthly buckets of the tab, and «spesa» is exactly what the trio's «Spese» counts
 * (`isSpendingRow`: every type but income and transfer, a magnitude), so the two identities of
 * § 5.1 hold by construction: the value at today is `settleTotals(totals, scheduled).expenses`, the
 * value at the last day is `totals.expenses`.
 *
 * The words live in `cashflowNarrative.ts` (`describeSpendingTrend`); this file prints nothing.
 */

import type { Expense } from '@/types/expenses';
import type { Period } from '@/lib/utils/period';
import { getExpenseDate } from '@/lib/utils/expenseHelpers';
import { getItalyDate, getItalyDateIso, getItalyMonthYear } from '@/lib/utils/dateHelpers';
import { MONTH_NAMES } from '@/lib/constants/months';
import { isSpendingRow } from '@/lib/utils/tracciamentoSummary';

export type TrendComparisonId = 'media' | 'precedente' | 'annoPrima';

/** The pill's order. */
export const TREND_COMPARISON_IDS: readonly TrendComparisonId[] = ['media', 'precedente', 'annoPrima'];

/** The mean reaches back at most this many closed months. */
export const TREND_MAX_AVERAGE_MONTHS = 12;
/** A mean of one month is not a mean. */
export const TREND_MIN_AVERAGE_MONTHS = 2;
/** Below this many closed months no month is judged out of scale (D-CF6). */
export const TREND_MIN_MONTHS_FOR_OUTLIERS = 6;
/** The MAD never falls below this share of the median: near-identical months stay in (D-CF6). */
export const TREND_MAD_FLOOR_SHARE = 0.05;
/** Iglewicz–Hoaglin modified z-score threshold (NIST/SEMATECH e-Handbook § 1.3.5.17). */
export const TREND_OUTLIER_Z = 3.5;

/** Where the comparison is remembered on the device (`'media' | 'precedente' | 'annoPrima'`). */
export const TREND_STORAGE_KEY = 'cashflow.andamento.confronto';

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
  /** The comparison's whole month (for a mean, the mean of the totals); null when off. */
  total: number | null;
  phrases: TrendComparisonPhrases;
}

/** A closed month with its whole spending (the unit of the normal-months mean). */
export interface TrendMonthTotal {
  year: number;
  month: number;
  total: number;
}

/** One end of the scissors on one day: the month that had spent the least (or the most) by then, and how much. */
export interface TrendEnvelopePoint {
  year: number;
  month: number;
  value: number;
}

/**
 * «La forbice di oggi» (D-CF36, § 5.2 point 5): for each day `d` of the axis the lowest and the highest cumulative
 * spending, among the months behind the mean, read at `d` (`readAt`), each with its month. Not the curves of the two
 * months with the smallest and the largest total: a light month can be the heaviest on the 10th.
 */
export interface TrendEnvelope {
  /** `daysInMonth` values: `low[d - 1]` is `basso(d)`. */
  low: TrendEnvelopePoint[];
  /** `daysInMonth` values: `high[d - 1]` is `alto(d)`. */
  high: TrendEnvelopePoint[];
}

export interface SpendingTrend {
  year: number;
  month: number;
  daysInMonth: number;
  relation: 'past' | 'current' | 'future';
  /** Today's day of the month in the current month, else null. */
  today: number | null;
  /** Cumulative spending already spent, day 1 … (`today` or `daysInMonth`; empty in a future month). */
  spent: number[];
  /** Cumulative spending with the calendar (every row of the month), `daysInMonth` values. */
  withCalendar: number[];
  /** The month's spending dated after today. */
  scheduledTotal: number;
  /** The three comparisons, in the pill's order. */
  comparisons: TrendComparison[];
  /** The scissors of the months behind the mean, day by day; null while the mean is off. */
  envelope: TrendEnvelope | null;
  /** The closed months left out of the mean as out of scale, in calendar order (empty: none). */
  excluded: TrendMonthTotal[];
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

/**
 * The month's cumulative spending by day: `c[d - 1]` is the sum of the rows dated on or before day
 * `d`. Length `daysInMonth`.
 */
export function cumulativeByDay(rows: readonly Expense[], year: number, month: number): number[] {
  const daily = new Array<number>(daysIn(year, month)).fill(0);
  for (const row of rows) {
    if (!isSpendingRow(row)) continue;
    const date = getItalyDate(getExpenseDate(row.date));
    if (date.getFullYear() !== year || date.getMonth() + 1 !== month) continue;
    daily[date.getDate() - 1] += Math.abs(row.amount);
  }
  return accumulate(daily);
}

interface Buckets {
  /** Daily spending per month index, summed in ONE pass over the window. */
  daily: Map<number, number[]>;
  /** The month of the first row of ANY type, null for no rows at all. */
  firstMonth: number | null;
}

function bucketRows(rows: readonly Expense[]): Buckets {
  const daily = new Map<number, number[]>();
  let firstMonth: number | null = null;
  for (const row of rows) {
    const date = getItalyDate(getExpenseDate(row.date));
    const year = date.getFullYear();
    const month = date.getMonth() + 1;
    const index = monthIndex(year, month);
    if (firstMonth === null || index < firstMonth) firstMonth = index;
    if (!isSpendingRow(row)) continue;
    let days = daily.get(index);
    if (!days) {
      days = new Array<number>(daysIn(year, month)).fill(0);
      daily.set(index, days);
    }
    days[date.getDate() - 1] += Math.abs(row.amount);
  }
  return { daily, firstMonth };
}

const cumulativeOf = (buckets: Buckets, year: number, month: number): number[] =>
  accumulate(buckets.daily.get(monthIndex(year, month)) ?? new Array<number>(daysIn(year, month)).fill(0));

const monthLower = (month: number) => MONTH_NAMES[month - 1].toLowerCase();
const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

// ─── The trend ────────────────────────────────────────────────────────────────

/** Builds every figure of the tile for `period` (a month) from the rows of the tab's window. */
export function buildSpendingTrend(rows: readonly Expense[], period: TrendMonthPeriod, now: Date): SpendingTrend {
  const { year, month } = period;
  const daysInMonth = daysIn(year, month);
  const buckets = bucketRows(rows);
  const todayMonth = getItalyMonthYear(now);
  const todayIndex = monthIndex(todayMonth.year, todayMonth.month);
  const periodIndex = monthIndex(year, month);
  const relation = periodIndex > todayIndex ? 'future' : periodIndex === todayIndex ? 'current' : 'past';
  const today = relation === 'current' ? getItalyDate(now).getDate() : null;

  // The month's own days: every spending row, and the part already spent (on or before today).
  const withCalendar = cumulativeOf(buckets, year, month);
  const lastSpentDay = relation === 'past' ? daysInMonth : relation === 'current' ? (today ?? 0) : 0;
  const spent = relation === 'current' ? spentThroughToday(rows, year, month, daysInMonth, now).slice(0, lastSpentDay) : relation === 'past' ? withCalendar : [];
  const scheduledTotal = (withCalendar[daysInMonth - 1] ?? 0) - (spent[spent.length - 1] ?? 0);

  const first = buckets.firstMonth;
  const exists = (index: number) => first !== null && index >= first;

  // The mean: the closed months from the first month on, at most twelve, none after today's month.
  const lastClosed = Math.min(periodIndex, todayIndex) - 1;
  const averageStart = Math.max(first ?? Number.POSITIVE_INFINITY, lastClosed - TREND_MAX_AVERAGE_MONTHS + 1);
  const averageIndexes: number[] = [];
  for (let index = averageStart; index <= lastClosed; index++) averageIndexes.push(index);

  // The closed months, whole: the out-of-scale ones are left out of the mean (D-CF6), kept for the sentence.
  const closedMonths = averageIndexes.map((index) => {
    const monthly = cumulativeOf(buckets, Math.floor(index / 12), (index % 12) + 1);
    return { year: Math.floor(index / 12), month: (index % 12) + 1, total: monthly[monthly.length - 1] ?? 0, monthly };
  });
  const enough = closedMonths.length >= TREND_MIN_AVERAGE_MONTHS;
  const split = splitNormalMonths(closedMonths.map((m) => m.total));
  const keptMonths = enough ? split.kept.map((i) => closedMonths[i]) : [];
  const excluded: TrendMonthTotal[] = enough ? split.excluded.map((i) => ({ year: closedMonths[i].year, month: closedMonths[i].month, total: closedMonths[i].total })) : [];
  const meanSeries = new Array<number>(daysInMonth).fill(0);
  let meanTotal = 0;
  for (const kept of keptMonths) {
    for (let d = 1; d <= daysInMonth; d++) meanSeries[d - 1] += readAt(kept.monthly, d) / keptMonths.length;
    meanTotal += kept.total / keptMonths.length;
  }
  const envelope: TrendEnvelope | null = (() => {
    if (keptMonths.length === 0) return null;
    const low: TrendEnvelopePoint[] = [];
    const high: TrendEnvelopePoint[] = [];
    for (let d = 1; d <= daysInMonth; d++) {
      // Ties go to the earlier month for both ends: any pick is as good, and the same input always names the same month.
      let lo: TrendEnvelopePoint | null = null;
      let hi: TrendEnvelopePoint | null = null;
      for (const kept of keptMonths) {
        const value = readAt(kept.monthly, d);
        if (lo === null || value < lo.value) lo = { year: kept.year, month: kept.month, value };
        if (hi === null || value > hi.value) hi = { year: kept.year, month: kept.month, value };
      }
      low.push(lo as TrendEnvelopePoint);
      high.push(hi as TrendEnvelopePoint);
    }
    return { low, high };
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
      return { id: 'media', label: 'Media', available: false, reason: 'Servono almeno 2 mesi chiusi', months: 0, series: null, total: null, phrases };
    }
    return { id: 'media', label: `Media ${months} mesi`, available: true, reason: null, months, series: meanSeries, total: meanTotal, phrases };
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
    if (!exists(index) || index >= todayIndex) {
      return { id, label, available: false, reason: `Nessun movimento a ${lower}`, months: 0, series: null, total: null, phrases };
    }
    const series = cumulativeOf(buckets, target.year, target.month);
    // Read through the period's axis: a shorter month stays flat on its total, a longer one is cut.
    const onAxis = Array.from({ length: daysInMonth }, (_, d) => readAt(series, d + 1));
    return { id, label, available: true, reason: null, months: 0, series: onAxis, total: series[series.length - 1] ?? 0, phrases };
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
    comparisons: [average, single('precedente', previous), single('annoPrima', yearAgo)],
    envelope,
    excluded,
  };
}

/** Cumulative spending of the rows dated on or before today's Italian day, the later ones left out. */
function spentThroughToday(rows: readonly Expense[], year: number, month: number, daysInMonth: number, now: Date): number[] {
  const todayIso = getItalyDateIso(now);
  const daily = new Array<number>(daysInMonth).fill(0);
  for (const row of rows) {
    if (!isSpendingRow(row)) continue;
    const date = getExpenseDate(row.date);
    if (getItalyDateIso(date) > todayIso) continue;
    const zoned = getItalyDate(date);
    if (zoned.getFullYear() !== year || zoned.getMonth() + 1 !== month) continue;
    daily[zoned.getDate() - 1] += Math.abs(row.amount);
  }
  return accumulate(daily);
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

/** The scissors on one day, both ends with their month. */
export interface TrendScissors {
  day: number;
  low: TrendEnvelopePoint;
  high: TrendEnvelopePoint;
}

/**
 * The scissors on `day` (1 … `daysInMonth`); null without an envelope or a day. Where the capsule stands at rest
 * (`scissorsRestDay`) and what the reading says both come from here.
 */
export function scissorsAt(trend: SpendingTrend, day: number | null): TrendScissors | null {
  if (!trend.envelope || day === null || day < 1 || day > trend.daysInMonth) return null;
  return { day, low: trend.envelope.low[day - 1], high: trend.envelope.high[day - 1] };
}

/** Where the capsule rests (D-CF36): today in the running month, the last day in a closed one, nowhere ahead of today. */
export function scissorsRestDay(trend: SpendingTrend): number | null {
  if (trend.relation === 'current') return trend.today;
  return trend.relation === 'past' ? trend.daysInMonth : null;
}

/** What the tile reads: the figures behind the sentence, unrounded. */
export interface TrendReading {
  relation: SpendingTrend['relation'];
  month: number;
  /** Today's day (current month only). */
  day: number | null;
  /** Spent at today, or over the whole month for a past one; 0 for a future month. */
  spent: number;
  /** The month's spending dated after today (a future month: everything). */
  scheduled: number;
  /**
   * The scissors at the reading's day (today, or the last day of a closed month) — only while the mean is the
   * comparison drawn and the month is not ahead of today (D-CF36).
   */
  scissors: TrendScissors | null;
  /** The monthly ceiling, only for a running or a future month (D-CF8); null otherwise. */
  cap: number | null;
  comparison: {
    comparison: TrendComparison;
    /** The comparison at the same day (current) or over the whole month (past); null for a future month. */
    reference: number | null;
    /** `spent − reference`; null for a future month. */
    delta: number | null;
    /** The comparison's whole month. */
    total: number;
  } | null;
}

export function readSpendingTrend(trend: SpendingTrend, chosen: TrendComparison | null, cap: number | null = null): TrendReading {
  const spent = trend.spent[trend.spent.length - 1] ?? 0;
  const scissors = chosen?.id === 'media' ? scissorsAt(trend, scissorsRestDay(trend)) : null;
  const base = {
    relation: trend.relation,
    month: trend.month,
    day: trend.today,
    spent,
    scheduled: trend.scheduledTotal,
    scissors,
    cap: trend.relation === 'past' || !cap || cap <= 0 ? null : cap,
  };
  if (!chosen || !chosen.series || chosen.total === null) return { ...base, comparison: null };
  if (trend.relation === 'future') return { ...base, comparison: { comparison: chosen, reference: null, delta: null, total: chosen.total } };
  // A past month is judged whole, a month in progress at the same day: the 31st against a 30-day month reads flat.
  const reference = trend.relation === 'past' ? chosen.total : readAt(chosen.series, trend.today ?? trend.daysInMonth);
  return { ...base, comparison: { comparison: chosen, reference, delta: spent - reference, total: chosen.total } };
}
