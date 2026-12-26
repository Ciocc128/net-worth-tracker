/**
 * The monthly return series of a model portfolio, rebalanced once a year (REN9, D-REN2, D-REN48–50).
 *
 * The weights drift during the year and return to target after the December close: the figures do
 * what the page says. The series is always computed from the first month every component has a price
 * and only then filtered by the page's window, so a window never restarts the weights.
 *
 * Pure: the route (`app/api/benchmarks/returns`) owns Yahoo and the Firestore cache.
 */

import type { BenchmarkMonthlyReturn } from '@/types/benchmarks';
import { monthFromIndex, monthIndex } from '@/lib/utils/expenseTotals';

/**
 * Names the calculation stored in `benchmark-cache`. Raise it whenever the same prices give another
 * series: a document with another value, or with none, is never read.
 */
export const BENCHMARK_MATH_VERSION = 1;

/** Every component of the model portfolios is listed in New York: its calendar closes the month. */
export const BENCHMARK_TIMEZONE = 'America/New_York';

const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const WEIGHT_TOLERANCE = 1e-9;
const DECEMBER = 12;

// ─── Prices ─────────────────────────────────────────────────────────────────

export interface MonthlyQuote {
  date: Date;
  close: number | null;
  adjclose?: number | null;
}

/** One ETF as Yahoo answers it: its monthly bars plus, last, the live quote of the running month. */
export interface ComponentQuotes {
  quotes: MonthlyQuote[];
  /** When the latest price was made (`regularMarketTime`). */
  quotedAt: Date;
  /** The exchange's own zone (`exchangeTimezoneName`). */
  timeZone: string;
}

export interface BenchmarkComponentPrices {
  weight: number;
  /** Adjusted closes by `monthIndex`. */
  closes: ReadonlyMap<number, number>;
  /** The exchange day of the latest price, `YYYY-MM-DD`. */
  lastQuoteDay: string;
}

/**
 * `YYYY-MM-DD` on the exchange's clock (`en-CA` writes it so). `Intl` and not date-fns-tz's
 * `formatInTimeZone`: nothing else uses that one, and it would weigh on every page's shared bundle.
 */
function exchangeDay(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

function monthIndexOfDay(day: string): number {
  return monthIndex({ year: Number(day.slice(0, 4)), month: Number(day.slice(5, 7)) });
}

const isPrice = (value: number | null | undefined): value is number =>
  value != null && Number.isFinite(value) && value > 0;

/**
 * One adjusted close per month, on the exchange's calendar; the latest quote of a month wins.
 *
 * A raw close stands in only for the live quote of the running month, where nothing has been
 * distributed since and the two coincide. Anywhere else it would sit beside adjusted prices and
 * print the dividends as a return, so that quote is missing.
 */
export function readComponentPrices(weight: number, source: ComponentQuotes, now: Date): BenchmarkComponentPrices {
  const runningMonth = monthIndexOfDay(exchangeDay(now, source.timeZone));
  const latest = new Map<number, { at: number; price: number }>();

  for (const quote of source.quotes) {
    const month = monthIndexOfDay(exchangeDay(quote.date, source.timeZone));
    const at = quote.date.getTime();
    const isLive = at === source.quotedAt.getTime() && month === runningMonth;
    const price = quote.adjclose ?? (isLive ? quote.close : null);
    if (!isPrice(price)) continue;
    const held = latest.get(month);
    if (!held || at >= held.at) latest.set(month, { at, price });
  }

  return {
    weight,
    closes: new Map([...latest].map(([month, { price }]) => [month, price])),
    lastQuoteDay: exchangeDay(source.quotedAt, source.timeZone),
  };
}

// ─── The series ─────────────────────────────────────────────────────────────

/** Why a model has no series. It never has a partial one (D-REN49). */
export type BenchmarkSeriesFailure =
  | 'invalidWeights'
  /** No month in which every component has a price, or only the first one. */
  | 'tooShort'
  /** After the first common month, a component has a month without a price. */
  | 'gap';

export type BenchmarkSeriesResult =
  | {
      ok: true;
      monthlyReturns: BenchmarkMonthlyReturn[];
      /** False when the latest prices are of different days: the series stops earlier and is not cached. */
      aligned: boolean;
    }
  | { ok: false; reason: BenchmarkSeriesFailure };

/**
 * V(t) / V(t − 1) − 1, where V is the sum of the components, each one holding since the last reset
 * the quantity its target weight bought. After the December return every component returns to
 * target × V(December), so January is the first month on the new weights.
 */
export function buildBenchmarkSeries(components: BenchmarkComponentPrices[]): BenchmarkSeriesResult {
  const totalWeight = components.reduce((sum, c) => sum + c.weight, 0);
  if (components.some((c) => !(c.weight > 0)) || Math.abs(totalWeight - 1) > WEIGHT_TOLERANCE) {
    return { ok: false, reason: 'invalidWeights' };
  }

  const days = components.map((c) => c.lastQuoteDay).sort();
  const aligned = days[0] === days[days.length - 1];
  // A model must not mix one price of the 20th with one of the 10th: with different days the series
  // ends with the last month closed before the earliest of them.
  const end = monthIndexOfDay(days[0]) - (aligned ? 0 : 1);

  const anchor = [...components[0].closes.keys()]
    .sort((a, b) => a - b)
    .find((month) => components.every((c) => c.closes.has(month)));
  if (anchor === undefined || anchor >= end) return { ok: false, reason: 'tooShort' };

  const holdingsFor = (value: number, month: number) =>
    components.map((c) => (c.weight * value) / (c.closes.get(month) as number));

  let holdings = holdingsFor(1, anchor);
  let previousValue = 1;
  const monthlyReturns: BenchmarkMonthlyReturn[] = [];

  for (let index = anchor + 1; index <= end; index++) {
    let value = 0;
    for (const [i, component] of components.entries()) {
      const price = component.closes.get(index);
      if (price === undefined) return { ok: false, reason: 'gap' };
      value += holdings[i] * price;
    }
    const month = monthFromIndex(index);
    monthlyReturns.push({ ...month, return: value / previousValue - 1 });
    previousValue = value;
    if (month.month === DECEMBER) holdings = holdingsFor(value, index);
  }

  return { ok: true, monthlyReturns, aligned };
}

// ─── The cached copy ────────────────────────────────────────────────────────

/** The month running on the exchange, `YYYY-MM`: it names the client's entry and bounds the cached one. */
export function benchmarkMonthKey(now: Date): string {
  return exchangeDay(now, BENCHMARK_TIMEZONE).slice(0, 7);
}

/**
 * Seven days within the month, and never past its end: a copy of 28 December holds a partial
 * December, which in January would be read as the closed year.
 */
export function isBenchmarkCopyFresh(cachedAt: Date, now: Date): boolean {
  return now.getTime() - cachedAt.getTime() < CACHE_TTL_MS && benchmarkMonthKey(cachedAt) === benchmarkMonthKey(now);
}

/**
 * What an expired copy may still say when Yahoo does not answer: everything while its month is
 * still running, otherwise only the months already closed when it was made.
 */
export function usableMonthsOfExpiredCopy(
  monthlyReturns: BenchmarkMonthlyReturn[],
  cachedAt: Date,
  now: Date
): BenchmarkMonthlyReturn[] {
  const copyMonth = benchmarkMonthKey(cachedAt);
  if (copyMonth === benchmarkMonthKey(now)) return monthlyReturns;
  const firstOpenMonth = monthIndexOfDay(copyMonth);
  return monthlyReturns.filter((r) => monthIndex(r) < firstOpenMonth);
}
