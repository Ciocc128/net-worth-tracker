/**
 * The ECB deposit facility rate, month by month: the hurdle Rendimenti's Sharpe and Sortino will compare the
 * portfolio with (doc/rendimenti-review/ren18.md, D-REN84–90). Pure: the download is in
 * `lib/server/ecbRatesService.ts`, the Firestore read in `lib/services/depositRateReadService.ts`.
 *
 * NOTHING ON SCREEN READS THIS YET: REN19 changes the formula of the two ratios and switches the rate on in the same
 * release (§ 6 is its contract). Rates are annual percent on input, hurdles are decimals on output, full precision.
 *
 * ONE RULE ABOVE ALL: a rate that was not observed is MISSING. It never becomes 0, the 10-year yield or the rate of
 * Allocazione (`lib/utils/riskFreeRate.ts`, a different setting for a different question).
 */
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import { hashTokens } from '@/lib/utils/hashTokens';
import { parsePerformanceRate } from '@/lib/utils/performanceRate';

/** The series: one value per calendar day, weekends included, from this day on. */
export const DEPOSIT_FIRST_DAY = '1999-01-01';
export const DEPOSIT_SERIES_KEY = 'FM.D.U2.EUR.4F.KR.DFR.LEV';
/** A value outside refuses the whole answer (the limits of the market anchors). */
export const DEPOSIT_RATE_LIMITS = { min: -2, max: 15 } as const;
/** How long the last observed rate is carried, and how old an accepted answer's last value may be (D-REN88). */
export const DEPOSIT_CARRY_DAYS = 31;
/** A return beats its hurdle only past this: the twelfth root alone must not decide a tie. */
const TIE_TOLERANCE = 1e-9;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Consecutive days with the same rate. ISO days, both included. */
export interface DepositRateSegment {
  from: string;
  to: string;
  rate: number;
}

/** `ecb-rate-cache/deposit-facility`, written by the daily cron only. */
export interface StoredDepositRates {
  schemaVersion: 1;
  /** Ascending. A day covered by no segment was not observed. */
  segments: DepositRateSegment[];
  /** The last day PRESENT in the accepted answer, even with an empty value. */
  reportedThrough: string;
  /** ISO timestamp of the last ACCEPTED answer. */
  fetchedAt: string;
}

/** `no-data` nothing to read; `hole` the ECB said it has no value; `stale` too long without one; `unread` the read failed. */
export type HurdleReason = 'no-data' | 'hole' | 'stale' | 'unread';

export interface MonthRef {
  year: number;
  /** 1–12. */
  month: number;
}

/** Where the hurdles come from: the typed rate, or the stored ECB series (absent, or not readable). */
export type HurdleSource =
  | { mode: 'fixed'; rate: number }
  | { mode: 'ecb'; document: StoredDepositRates | null; unread?: boolean };

export interface MonthlyHurdle extends MonthRef {
  /** Days measured, n: the whole month, or up to the closing valuation. */
  days: number;
  daysInMonth: number;
  /** Decimal (0.01 = 1%); null when a day of the month has no rate. */
  hurdle: number | null;
  /** Annual percent: the mean of the measured days, or the fixed rate. */
  annualRate: number | null;
  /** `carried` when at least one day repeats the last observed rate. Never stored: read it from the document. */
  origin: 'observed' | 'carried' | 'fixed' | null;
  reason?: HurdleReason;
}

export interface WindowHurdle {
  /** Cumulative over the window, decimal. Null when a month has no hurdle or the window has no interval. */
  periodRate: number | null;
  /** The same on a yearly basis. */
  annualRate: number | null;
  /** The duration m: complete months plus n/D for the running one. */
  months: number;
  /** `empty`: no interval at all. Otherwise the reason of the first month without a hurdle. */
  reason?: HurdleReason | 'empty';
  missingMonths: number;
  carriedMonths: number;
}

export type HurdleVerdict = 'above' | 'not-above' | 'not-comparable';

// ─── The setting ──────────────────────────────────────────────────────────────

/** A valid typed rate wins; anything else is the ECB history. */
export function resolveHurdleSource(
  storedRate: unknown,
  read: { document: StoredDepositRates | null; unread?: boolean },
): HurdleSource {
  const rate = parsePerformanceRate(storedRate);
  if (rate !== undefined) return { mode: 'fixed', rate };
  return { mode: 'ecb', document: read.document, unread: read.unread };
}

// ─── Days ─────────────────────────────────────────────────────────────────────

/** ISO days are read as UTC midnights: day arithmetic then never meets a clock change. */
export function isoDayNumber(day: string): number {
  return Date.parse(`${day}T00:00:00Z`) / DAY_MS;
}

export function isoDayFromNumber(dayNumber: number): string {
  return new Date(dayNumber * DAY_MS).toISOString().slice(0, 10);
}

function daysInMonthOf({ year, month }: MonthRef): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function isoDayOf({ year, month }: MonthRef, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** The stored document, or null when it is not the shape this version writes. */
export function parseStoredDepositRates(data: unknown): StoredDepositRates | null {
  const stored = data as Partial<StoredDepositRates> | null | undefined;
  if (!stored || stored.schemaVersion !== 1 || !Array.isArray(stored.segments)) return null;
  if (typeof stored.reportedThrough !== 'string' || typeof stored.fetchedAt !== 'string') return null;
  return stored as StoredDepositRates;
}

export type DayRate = { rate: number; carried: boolean } | { rate: null; reason: HurdleReason };

/** The rate of one day (§ 4.2). */
export function depositRateOn(document: StoredDepositRates | null, day: string): DayRate {
  const last = document?.segments[document.segments.length - 1];
  if (!document || !last || day < DEPOSIT_FIRST_DAY) return { rate: null, reason: 'no-data' };

  const segment = document.segments.find((candidate) => candidate.from <= day && day <= candidate.to);
  if (segment) return { rate: segment.rate, carried: false };
  if (day <= document.reportedThrough) return { rate: null, reason: 'hole' };

  // After the answer's last day the ECB has not spoken yet. An empty tail is different: it said it does not know.
  if (last.to !== document.reportedThrough) return { rate: null, reason: 'hole' };
  if (isoDayNumber(day) - isoDayNumber(last.to) > DEPOSIT_CARRY_DAYS) return { rate: null, reason: 'stale' };
  return { rate: last.rate, carried: true };
}

// ─── Months ───────────────────────────────────────────────────────────────────

/** h = (1 + p/100)^(n / 12D) − 1: the effective monthly rate, proportionally shorter for the running month (D-REN87). */
function effectiveHurdle(annualPercent: number, days: number, daysInMonth: number): number {
  return Math.pow(1 + annualPercent / 100, days / (12 * daysInMonth)) - 1;
}

/**
 * The hurdle of one month, measured up to day `upToDay` (the whole month when omitted). The annual rate is the mean
 * of the daily rates of the measured days, so a decision taken mid-month counts for the days it was in force.
 */
export function monthlyHurdle(source: HurdleSource, month: MonthRef, upToDay?: number): MonthlyHurdle {
  const daysInMonth = daysInMonthOf(month);
  const days = Math.max(1, Math.min(upToDay ?? daysInMonth, daysInMonth));
  const base = { year: month.year, month: month.month, days, daysInMonth };
  const missing = (reason: HurdleReason): MonthlyHurdle => ({ ...base, hurdle: null, annualRate: null, origin: null, reason });

  if (source.mode === 'fixed') {
    return { ...base, hurdle: effectiveHurdle(source.rate, days, daysInMonth), annualRate: source.rate, origin: 'fixed' };
  }
  if (source.unread) return missing('unread');

  let sum = 0;
  let carried = false;
  for (let day = 1; day <= days; day++) {
    const read = depositRateOn(source.document, isoDayOf(month, day));
    if (read.rate === null) return missing(read.reason);
    sum += read.rate;
    carried ||= read.carried;
  }
  const annualRate = sum / days;
  return { ...base, hurdle: effectiveHurdle(annualRate, days, daysInMonth), annualRate, origin: carried ? 'carried' : 'observed' };
}

/**
 * How many days of `month` a valuation taken at `valuationAt` has measured, by the Italian calendar: its day inside
 * the month, the whole month when it was taken later. 0 when it was taken before: that month is not part of the
 * window, and the caller leaves it out (`monthlyHurdle` would read 0 as one day).
 */
export function measuredDays(month: MonthRef, valuationAt: Date): number {
  const day = getItalyDateIso(valuationAt);
  const monthKey = isoDayOf(month, 1).slice(0, 7);
  if (day.slice(0, 7) === monthKey) return Number(day.slice(8));
  return day.slice(0, 7) > monthKey ? daysInMonthOf(month) : 0;
}

/**
 * The monthly series of a window: every calendar month AFTER the opening valuation's (its own stays out), up to the
 * closing one, which ends on the day of its valuation (D-REN8). Months without a snapshot are part of it.
 */
export function buildHurdleSeries(source: HurdleSource, opening: MonthRef, closing: MonthRef, closingDay: number): MonthlyHurdle[] {
  const series: MonthlyHurdle[] = [];
  const last = closing.year * 12 + closing.month - 1;
  for (let index = opening.year * 12 + opening.month; index <= last; index++) {
    const month = { year: Math.floor(index / 12), month: (index % 12) + 1 };
    series.push(monthlyHurdle(source, month, index === last ? closingDay : undefined));
  }
  return series;
}

// ─── Windows ──────────────────────────────────────────────────────────────────

/**
 * The rate of a window (D-REN90): the product of its months. One month without a hurdle leaves it without a figure;
 * the others are never averaged in its place. A summary for reading: it never enters Sharpe or Sortino.
 */
export function windowHurdle(series: MonthlyHurdle[]): WindowHurdle {
  const months = series.reduce((total, entry) => total + entry.days / entry.daysInMonth, 0);
  const missing = series.filter((entry) => entry.hurdle === null);
  const counts = { months, missingMonths: missing.length, carriedMonths: series.filter((entry) => entry.origin === 'carried').length };
  if (series.length === 0) return { ...counts, periodRate: null, annualRate: null, reason: 'empty' };
  if (missing.length > 0) return { ...counts, periodRate: null, annualRate: null, reason: missing[0].reason };

  const growth = series.reduce((product, entry) => product * (1 + (entry.hurdle as number)), 1);
  return { ...counts, periodRate: growth - 1, annualRate: Math.pow(growth, 12 / months) - 1 };
}

/**
 * «Does the return beat the risk-free rate?», answered on the two CUMULATIVE figures between the same two
 * valuations, so that annualizing can never reverse it. Both arguments are decimals. A tie is not a win.
 */
export function compareWithHurdle(periodReturn: number | null, periodHurdle: number | null): HurdleVerdict {
  if (periodReturn === null || periodHurdle === null) return 'not-comparable';
  return periodReturn - periodHurdle > TIE_TOLERANCE ? 'above' : 'not-above';
}

/**
 * The cache token (§ 4.5): the mode and the values USED, never the date of the download. REN19 puts it in
 * `buildCacheKey` in place of the single rate.
 */
export function hurdleToken(mode: HurdleSource['mode'], series: MonthlyHurdle[]): string {
  return hashTokens([
    mode,
    ...series.map((entry) => {
      const value = entry.hurdle === null ? entry.reason : String(entry.hurdle);
      const running = entry.days < entry.daysInMonth ? `:${entry.days}/${entry.daysInMonth}` : '';
      return `|${entry.year}-${entry.month}:${value}${running}`;
    }),
  ]);
}

// ─── Accepting an answer of the ECB ───────────────────────────────────────────

export interface DepositRow {
  /** `TIME_PERIOD`. */
  period: string;
  /** `OBS_VALUE` as written; empty = the ECB has no value for that day. */
  value: string;
}

export interface AcceptedDepositAnswer {
  document: StoredDepositRates;
  /** Days that had a value and now have another one, or none. */
  changedDays: number;
  withdrawnDays: number;
  lastObservedDay: string;
}

const NUMBER_PATTERN = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;

function isRealDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const dayNumber = isoDayNumber(day);
  return Number.isFinite(dayNumber) && isoDayFromNumber(dayNumber) === day;
}

/**
 * An answer is accepted whole or refused whole (D-REN86): it throws with the reason, and the caller keeps the stored
 * copy. A row that is ABSENT (a part is missing, refused) and a row PRESENT without a value (the ECB withdrew it, a
 * hole) are never confused.
 *
 * @param rows - Every row of the body, in any order (the strict parser is `parseDepositCsv`).
 * @param previous - The stored document, null on the first download.
 * @param today - Today in Italy: a later row is ignored before any other check.
 */
export function acceptDepositAnswer(
  rows: DepositRow[],
  previous: StoredDepositRates | null,
  today: string,
  fetchedAt: string,
): AcceptedDepositAnswer {
  const days = new Map<string, number | null>();
  for (const { period, value } of rows) {
    if (!isRealDay(period)) throw new Error(`ECB deposit rate: «${period}» is not a date`);
    if (period > today) continue;
    if (days.has(period)) throw new Error(`ECB deposit rate: ${period} comes twice`);
    if (value === '') {
      days.set(period, null);
      continue;
    }
    const rate = NUMBER_PATTERN.test(value) ? Number(value) : NaN;
    if (!(rate >= DEPOSIT_RATE_LIMITS.min && rate <= DEPOSIT_RATE_LIMITS.max)) {
      throw new Error(`ECB deposit rate: value «${value}» on ${period} is not acceptable`);
    }
    days.set(period, rate);
  }

  const ordered = [...days.keys()].sort();
  const segments: DepositRateSegment[] = [];
  let expected = isoDayNumber(DEPOSIT_FIRST_DAY);
  for (const day of ordered) {
    if (day !== isoDayFromNumber(expected)) {
      throw new Error(`ECB deposit rate: ${isoDayFromNumber(expected)} is missing, or the series starts before ${DEPOSIT_FIRST_DAY}`);
    }
    expected++;
    const rate = days.get(day) as number | null;
    if (rate === null) continue;
    const open = segments[segments.length - 1];
    if (open && open.rate === rate && isoDayNumber(day) - isoDayNumber(open.to) === 1) open.to = day;
    else segments.push({ from: day, to: day, rate });
  }

  const reportedThrough = ordered[ordered.length - 1];
  const lastObservedDay = segments[segments.length - 1]?.to;
  if (!reportedThrough || !lastObservedDay) throw new Error('ECB deposit rate: the answer holds no value');
  if (previous && reportedThrough < previous.reportedThrough) {
    throw new Error(`ECB deposit rate: the answer stops at ${reportedThrough}, before the stored ${previous.reportedThrough}`);
  }
  if (isoDayNumber(today) - isoDayNumber(lastObservedDay) > DEPOSIT_CARRY_DAYS) {
    throw new Error(`ECB deposit rate: the last value is of ${lastObservedDay}, more than ${DEPOSIT_CARRY_DAYS} days old`);
  }

  let changedDays = 0;
  let withdrawnDays = 0;
  for (const segment of previous?.segments ?? []) {
    for (let day = isoDayNumber(segment.from); day <= isoDayNumber(segment.to); day++) {
      const rate = days.get(isoDayFromNumber(day));
      if (rate === null) withdrawnDays++;
      else if (rate !== segment.rate) changedDays++;
    }
  }

  return {
    document: { schemaVersion: 1, segments, reportedThrough, fetchedAt },
    changedDays,
    withdrawnDays,
    lastObservedDay,
  };
}
