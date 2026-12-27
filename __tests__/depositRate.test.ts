/**
 * The ECB deposit rate, month by month (doc/rendimenti-review/ren18.md). The names of the cases (REN18.x, H, W, S,
 * C, F) are § 5's. Rates are invented; «last observed» is the end of the last segment.
 */
import { describe, it, expect } from 'vitest';
import {
  DEPOSIT_SERIES_KEY,
  acceptDepositAnswer,
  buildHurdleSeries,
  compareWithHurdle,
  depositRateOn,
  hurdleToken,
  isoDayFromNumber,
  isoDayNumber,
  measuredDays,
  monthlyHurdle,
  resolveHurdleSource,
  windowHurdle,
  type DepositRateSegment,
  type HurdleSource,
  type StoredDepositRates,
} from '@/lib/utils/depositRate';
import { parsePerformanceRate } from '@/lib/utils/performanceRate';
import { parseDepositCsv } from '@/lib/utils/ecbCsv';

const FETCHED_AT = '2026-01-01T00:00:00.000Z';

function doc(segments: [string, string, number][], reportedThrough?: string): StoredDepositRates {
  const list: DepositRateSegment[] = segments.map(([from, to, rate]) => ({ from, to, rate }));
  return { schemaVersion: 1, segments: list, reportedThrough: reportedThrough ?? list[list.length - 1].to, fetchedAt: FETCHED_AT };
}

const ecb = (document: StoredDepositRates | null): HurdleSource => ({ mode: 'ecb', document });
const fixed = (rate: number): HurdleSource => ({ mode: 'fixed', rate });
/** The annual rate whose monthly equivalent is exactly 1%. */
const ONE_PERCENT_A_MONTH = (Math.pow(1.01, 12) - 1) * 100;
const TWO_PERCENT = ecb(doc([['2020-01-01', '2028-12-31', 2]]));
const hurdle = (source: HurdleSource, year: number, month: number, upToDay?: number) =>
  monthlyHurdle(source, { year, month }, upToDay).hurdle as number;

describe('monthly hurdle', () => {
  it('REN18.1: the effective conversion of 1.01^12 is 1% a month', () => {
    expect(hurdle(ecb(doc([['2025-01-01', '2025-12-31', ONE_PERCENT_A_MONTH]])), 2025, 1)).toBeCloseTo(0.01, 12);
  });

  it('H1: a change inside the month is weighted by the days it was in force', () => {
    const month = monthlyHurdle(ecb(doc([['2025-04-01', '2025-04-10', 1], ['2025-04-11', '2025-04-30', 4]])), { year: 2025, month: 4 });
    expect(month.annualRate).toBeCloseTo(3, 12);
    expect(month.hurdle as number).toBeCloseTo(0.00246627, 8);
  });

  it('H2, H3: a negative rate and a real zero are ordinary values', () => {
    expect(hurdle(ecb(doc([['2025-01-01', '2025-01-31', -0.5]])), 2025, 1)).toBeCloseTo(-0.00041762, 8);
    const zero = monthlyHurdle(ecb(doc([['2025-01-01', '2025-01-31', 0]])), { year: 2025, month: 1 });
    expect(zero).toMatchObject({ hurdle: 0, origin: 'observed' });
  });

  it('REN18.2: an unobserved stretch leaves its month without a hurdle, never at zero', () => {
    const source = ecb(doc([['2025-01-01', '2025-03-09', 2], ['2025-03-13', '2025-12-31', 2]]));
    const series = buildHurdleSeries(source, { year: 2024, month: 12 }, { year: 2025, month: 12 }, 31);
    expect(series).toHaveLength(12);
    expect(series[2]).toMatchObject({ month: 3, hurdle: null, annualRate: null, reason: 'hole' });
    for (const month of series.filter((entry) => entry.month !== 3)) expect(month.hurdle as number).toBeCloseTo(0.00165158, 8);
    // W3: the window has neither figure.
    expect(windowHurdle(series)).toMatchObject({ periodRate: null, annualRate: null, reason: 'hole', missingMonths: 1 });
  });

  it('H4: no document, a day before 1999, a failed read', () => {
    expect(monthlyHurdle(ecb(null), { year: 2025, month: 1 }).reason).toBe('no-data');
    expect(monthlyHurdle(TWO_PERCENT, { year: 1998, month: 12 }).reason).toBe('no-data');
    expect(monthlyHurdle({ mode: 'ecb', document: null, unread: true }, { year: 2025, month: 1 }).reason).toBe('unread');
  });

  it('H5, H6: the last rate is carried for 31 days and no more', () => {
    const source = ecb(doc([['2025-01-01', '2025-03-20', 2]]));
    expect(monthlyHurdle(source, { year: 2025, month: 3 }).origin).toBe('carried');
    expect(monthlyHurdle(source, { year: 2025, month: 4 }, 20).origin).toBe('carried');
    expect(monthlyHurdle(source, { year: 2025, month: 4 }, 21)).toMatchObject({ hurdle: null, reason: 'stale' });
  });

  it('H7, H11: the running month counts its elapsed days only', () => {
    expect(hurdle(TWO_PERCENT, 2025, 4, 10)).toBeCloseTo(0.00055022, 8);
    const changes = ecb(doc([['2025-04-01', '2025-04-10', 1], ['2025-04-11', '2025-04-30', 4]]));
    expect(hurdle(changes, 2025, 4, 10)).toBeCloseTo(0.00027644, 8);
  });

  it('H8: every closed month weighs the same, 29 or 31 days long', () => {
    expect(hurdle(TWO_PERCENT, 2024, 2)).toBeCloseTo(hurdle(TWO_PERCENT, 2024, 3), 15);
    expect(hurdle(TWO_PERCENT, 2024, 2)).toBeCloseTo(0.00165158, 8);
  });

  it('H9: a fixed rate needs no ECB data, zero included', () => {
    expect(hurdle(fixed(0), 2025, 1)).toBe(0);
    expect(hurdle(fixed(3), 2025, 1)).toBeCloseTo(0.00246627, 8);
  });

  it('H10: the valuation day is the Italian one', () => {
    // 1 April 00:30 in Rome, still 31 March in UTC.
    const valuation = new Date('2025-03-31T22:30:00Z');
    expect(measuredDays({ year: 2025, month: 4 }, valuation)).toBe(1);
    expect(hurdle(TWO_PERCENT, 2025, 4, measuredDays({ year: 2025, month: 4 }, valuation))).toBeCloseTo(0.00005501, 8);
    expect(measuredDays({ year: 2025, month: 3 }, valuation)).toBe(31);
    expect(measuredDays({ year: 2025, month: 5 }, valuation)).toBe(0);
  });

  it('H12: 31 days across a leap February', () => {
    const document = doc([['2024-01-01', '2024-01-31', 2]]);
    expect(depositRateOn(document, '2024-02-29')).toEqual({ rate: 2, carried: true });
    expect(depositRateOn(document, '2024-03-02')).toEqual({ rate: 2, carried: true });
    expect(depositRateOn(document, '2024-03-03')).toEqual({ rate: null, reason: 'stale' });
  });

  it('H13: an empty tail stops the carry', () => {
    const source = ecb(doc([['2025-01-01', '2025-03-20', 2]], '2025-03-21'));
    expect(monthlyHurdle(source, { year: 2025, month: 3 }, 21).reason).toBe('hole');
    expect(monthlyHurdle(source, { year: 2025, month: 3 }, 22).reason).toBe('hole');
  });
});

describe('rate of a window', () => {
  const series = (source: HurdleSource, opening: [number, number], closing: [number, number], day: number) =>
    buildHurdleSeries(source, { year: opening[0], month: opening[1] }, { year: closing[0], month: closing[1] }, day);

  it('W1: 24 months at 1% a month', () => {
    const window = windowHurdle(series(fixed(ONE_PERCENT_A_MONTH), [2023, 12], [2025, 12], 31));
    expect(window.periodRate as number).toBeCloseTo(0.269735, 6);
    expect(window.annualRate as number).toBeCloseTo(0.126825, 6);
  });

  it('W2: half a year at 1% and half at 3%', () => {
    const source = ecb(doc([['2025-01-01', '2025-06-30', 1], ['2025-07-01', '2025-12-31', 3]]));
    const window = windowHurdle(series(source, [2024, 12], [2025, 12], 31));
    expect(window.periodRate as number).toBeCloseTo(0.019951, 6);
    expect(window.annualRate as number).toBeCloseTo(0.019951, 6);
  });

  it('W4: the calendar months count, snapshots or not', () => {
    const window = windowHurdle(series(TWO_PERCENT, [2024, 12], [2025, 12], 31));
    expect(window.months).toBe(12);
    expect(window.periodRate as number).toBeCloseTo(0.02, 12);
    expect(window.annualRate as number).toBeCloseTo(0.02, 12);
  });

  it('W5: the comparison uses the cumulative figures and one duration', () => {
    const window = windowHurdle(series(TWO_PERCENT, [2025, 4], [2026, 4], 10));
    expect(window.months).toBeCloseTo(11 + 10 / 30, 12);
    expect(window.periodRate as number).toBeCloseTo(0.01887847, 8);
    expect(window.annualRate as number).toBeCloseTo(0.02, 12);
    expect(compareWithHurdle(0.0195, window.periodRate)).toBe('above');
    expect(Math.pow(1.0195, 12 / window.months) - 1).toBeCloseTo(0.020659, 6);
  });

  it('W6: half a year', () => {
    const window = windowHurdle(series(TWO_PERCENT, [2024, 12], [2025, 6], 30));
    expect(window.periodRate as number).toBeCloseTo(0.00995049, 8);
    expect(compareWithHurdle(0.012, window.periodRate)).toBe('above');
  });

  it('W7: the opening valuation’s month stays out', () => {
    const source = ecb(doc([['2024-12-01', '2024-12-31', 9], ['2025-01-01', '2025-01-31', 2], ['2025-02-01', '2025-02-28', 3], ['2025-03-01', '2025-03-31', 4]]));
    expect(windowHurdle(series(source, [2024, 12], [2025, 3], 31)).periodRate as number).toBeCloseTo(0.00740916, 8);
  });

  it('W8: the opening valuation alone gives no figure, not 0%', () => {
    expect(windowHurdle(series(TWO_PERCENT, [2025, 3], [2025, 3], 31))).toMatchObject({ periodRate: null, annualRate: null, reason: 'empty' });
  });

  it('W9: a tie is not a win, and without a hurdle nothing is compared', () => {
    const window = windowHurdle(series(fixed(1), [2024, 12], [2025, 12], 31));
    expect(compareWithHurdle(0.01, window.periodRate)).toBe('not-above');
    expect(compareWithHurdle(0.01, null)).toBe('not-comparable');
    expect(compareWithHurdle(null, window.periodRate)).toBe('not-comparable');
  });

  it('W11: the running month alone', () => {
    const window = windowHurdle(series(fixed(2), [2025, 3], [2025, 4], 10));
    expect(window.periodRate as number).toBeCloseTo(0.00055022, 8);
    expect(window.annualRate as number).toBeCloseTo(0.02, 12);
  });

  it('W12: a carried month counts, and says so', () => {
    const window = windowHurdle(series(ecb(doc([['2025-01-01', '2025-03-20', 2]])), [2025, 2], [2025, 4], 20));
    expect(window.periodRate as number).toBeCloseTo(0.00275415, 8);
    expect(window.annualRate as number).toBeCloseTo(0.02, 12);
    expect(window.carriedMonths).toBe(2);
  });
});

describe('the setting', () => {
  it('S3: only a number from 0 to 100 is a fixed rate', () => {
    for (const stored of ['abc', '0', null, undefined, NaN, Infinity, -1, 101]) expect(parsePerformanceRate(stored)).toBeUndefined();
    expect(parsePerformanceRate(0)).toBe(0);
    expect(parsePerformanceRate(100)).toBe(100);
    expect(resolveHurdleSource('abc', { document: null })).toMatchObject({ mode: 'ecb' });
    expect(resolveHurdleSource(0, { document: null })).toEqual({ mode: 'fixed', rate: 0 });
  });
});

describe('cache token', () => {
  const march = { year: 2025, month: 3 };
  const window = (source: HurdleSource, day = 10) => buildHurdleSeries(source, march, { year: 2026, month: 4 }, day);
  const token = (source: HurdleSource, day = 10) => hurdleToken(source.mode, window(source, day));
  const observed = (to: string, rate = 2) => ecb(doc([['2025-01-01', to, rate]]));

  it('C1, C4: a new day at the same rate changes nothing, another rate does', () => {
    expect(token(observed('2026-04-10'))).toBe(token(observed('2026-04-11')));
    // Carried, then observed at the same rate.
    expect(token(observed('2026-04-01'))).toBe(token(observed('2026-04-10')));
    expect(token(ecb(doc([['2025-01-01', '2026-04-05', 2], ['2026-04-06', '2026-04-10', 3]])))).not.toBe(token(observed('2026-04-01')));
  });

  it('C2: a revision inside the window counts, one before it with no effect does not', () => {
    const revised = (day: string) => {
      const before = isoDayFromNumber(isoDayNumber(day) - 1);
      const after = isoDayFromNumber(isoDayNumber(day) + 1);
      return ecb(doc([['2025-01-01', before, 2], [day, day, 2.5], [after, '2026-04-10', 2]]));
    };
    expect(token(revised('2025-05-15'))).not.toBe(token(observed('2026-04-10')));
    expect(token(revised('2025-02-10'))).toBe(token(observed('2026-04-10')));
  });

  it('C2b: a revision of the rate carried into the window counts', () => {
    const april = (rate: number) => {
      const source = ecb(doc([['2025-01-01', '2025-03-31', rate]]));
      return hurdleToken('ecb', buildHurdleSeries(source, march, { year: 2025, month: 4 }, 10));
    };
    expect(april(2)).not.toBe(april(3));
  });

  it('C3, C6: the mode and a missing month are part of what the page says', () => {
    const zero = observed('2026-04-10', 0);
    expect(token(fixed(0))).not.toBe(token(zero));
    const holed = ecb(doc([['2025-01-01', '2025-05-31', 2], ['2025-07-01', '2026-04-10', 2]]));
    expect(windowHurdle(window(holed)).periodRate).toBeNull();
    expect(windowHurdle(window(fixed(0))).periodRate).toBe(0);
    expect(token(fixed(0))).not.toBe(token(holed));
    // C5: the hole filled is a new token.
    expect(token(observed('2026-04-10'))).not.toBe(token(holed));
  });

  it('C7: the duration of the running month changes the annual figure and the token', () => {
    const source = ecb(doc([['2025-01-01', '2026-03-31', 2], ['2026-04-01', '2026-04-30', 0]]));
    const series = (day: number) => buildHurdleSeries(source, { year: 2025, month: 4 }, { year: 2026, month: 4 }, day);
    expect(windowHurdle(series(10)).annualRate as number).toBeCloseTo(0.01940609, 8);
    expect(windowHurdle(series(20)).annualRate as number).toBeCloseTo(0.01884644, 8);
    expect(hurdleToken('ecb', series(10))).not.toBe(hurdleToken('ecb', series(20)));
  });
});

// ─── The source ───────────────────────────────────────────────────────────────

const HEADER = 'KEY,FREQ,TIME_PERIOD,OBS_VALUE';
const TODAY = '2026-04-26';

/** One row per day from 1999-01-01 to `last`, at 2 unless `override` says otherwise (`null` omits the row). */
function body(last = TODAY, override: (day: string) => string | null | undefined = () => undefined): string {
  const lines = [HEADER];
  for (let day = isoDayNumber('1999-01-01'); day <= isoDayNumber(last); day++) {
    const iso = isoDayFromNumber(day);
    const value = override(iso);
    if (value === null) continue;
    lines.push(`${DEPOSIT_SERIES_KEY},D,${iso},${value ?? '2'}`);
  }
  return lines.join('\n') + '\n';
}

const accept = (csv: string, previous: StoredDepositRates | null = null) =>
  acceptDepositAnswer(parseDepositCsv(csv, DEPOSIT_SERIES_KEY), previous, TODAY, FETCHED_AT);
const at = (day: string, value: string | null) => (candidate: string) => (candidate === day ? value : undefined);
const STORED = () => accept(body()).document;

describe('accepting an answer', () => {
  it('stores consecutive days at one rate as one segment, in any order of the rows', () => {
    const rows = parseDepositCsv(body(), DEPOSIT_SERIES_KEY).reverse();
    expect(acceptDepositAnswer(rows, null, TODAY, FETCHED_AT).document).toEqual(doc([['1999-01-01', TODAY, 2]]));
  });

  it('F1: an empty value inside the series is a hole on that day only', () => {
    const { document } = accept(body(TODAY, at('2025-06-10', '')));
    expect(document.segments).toEqual([
      { from: '1999-01-01', to: '2025-06-09', rate: 2 },
      { from: '2025-06-11', to: TODAY, rate: 2 },
    ]);
  });

  it('F2, F5b: zero, a negative value and the limits are observed', () => {
    for (const value of ['0', '-0.1', '-2', '15']) {
      expect(depositRateOn(accept(body(TODAY, at('2025-06-10', value))).document, '2025-06-10')).toEqual({ rate: Number(value), carried: false });
    }
  });

  it('F3: a page of HTML is refused', () => {
    expect(() => accept('<!DOCTYPE html>\n<html><body>Error</body></html>')).toThrow();
  });

  it('F4: a truncated series is refused, with and without a stored copy', () => {
    const from2019 = body(TODAY, (day) => (day < '2019-01-01' ? null : undefined));
    for (const previous of [null, STORED()]) {
      expect(() => accept(from2019, previous)).toThrow(/missing/);
      expect(() => accept(body('2019-12-31'), previous)).toThrow(/before the stored|days old/);
    }
  });

  it.each([
    ['n/a', 'n/a'],
    ['2x', '2x'],
    ['under the limit', '-2.01'],
    ['over the limit', '15.01'],
    ['a space', ' '],
    ['hexadecimal', '0x2'],
  ])('F5: refuses the value %s', (_name, value) => {
    expect(() => accept(body(TODAY, at('2025-06-10', value)))).toThrow(/not acceptable/);
  });

  it('F5: refuses a repeated day, a date that does not exist, an open quote, another series, a short row, a doubled column', () => {
    const csv = body();
    expect(() => accept(`${csv}${DEPOSIT_SERIES_KEY},D,${TODAY},2\n`)).toThrow(/twice/);
    expect(() => accept(`${csv}${DEPOSIT_SERIES_KEY},D,2023-02-29,2\n`)).toThrow(/not a date/);
    expect(() => accept(csv.replace('D,2025-06-10,2', 'D,2025-06-10,"2'))).toThrow(/left open/);
    expect(() => accept(csv.replace('.DFR.LEV,D,2025-06-10', '.MRR_FR.LEV,D,2025-06-10'))).toThrow(/another series/);
    expect(() => accept(csv.replace('D,2025-06-10,2', 'D,2025-06-10'))).toThrow(/columns/);
    expect(() => accept(csv.replace(HEADER, 'KEY,OBS_VALUE,TIME_PERIOD,OBS_VALUE'))).toThrow(/OBS_VALUE/);
  });

  it('F6: a revision of a past day is accepted and counted', () => {
    expect(accept(body(TODAY, at('2025-06-10', '2.5')), STORED()).changedDays).toBe(1);
  });

  it('F9: omitted rows are a missing part, not holes', () => {
    const edges = body(TODAY, (day) => (day !== '1999-01-01' && day < '2026-03-28' ? null : undefined));
    expect(() => accept(edges)).toThrow(/missing/);
    expect(() => accept(body(TODAY, (day) => (day >= '2005-01-01' && day <= '2010-12-31' ? null : undefined)))).toThrow(/missing/);
  });

  it('F10: a stored day that comes back empty is withdrawn', () => {
    const result = accept(body(TODAY, at('2025-06-10', '')), STORED());
    expect(result).toMatchObject({ withdrawnDays: 1, changedDays: 0 });
    expect(depositRateOn(result.document, '2025-06-10')).toEqual({ rate: null, reason: 'hole' });
  });

  it('F11: every value empty is refused', () => {
    expect(() => accept(body(TODAY, () => ''))).toThrow(/no value/);
  });

  it('F12: a row after today is ignored', () => {
    const { document, lastObservedDay } = accept(body('2026-04-27', at('2026-04-27', '9')));
    expect(document.reportedThrough).toBe(TODAY);
    expect(lastObservedDay).toBe(TODAY);
    expect(document.segments).toHaveLength(1);
  });

  it('refuses a tail of empty values older than 31 days, and accepts a shorter one', () => {
    expect(() => accept(body(TODAY, (day) => (day > '2026-03-25' ? '' : undefined)))).toThrow(/days old/);
    const { document } = accept(body(TODAY, (day) => (day > '2026-03-26' ? '' : undefined)));
    expect(document).toMatchObject({ reportedThrough: TODAY, segments: [{ to: '2026-03-26' }] });
  });
});
