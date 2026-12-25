/**
 * GET /api/benchmarks/returns — what is cached, what is refused and what is served when Yahoo fails
 * (doc/rendimenti-review/ren9.md § 2 «Missing data», «Precision and cache»; cases B4–B6, B10, B10b, B11).
 *
 * The real route and the real calculation, over an in-memory `benchmark-cache` and invented prices.
 * The model is the 60/40: ACWI moves, AGG is flat.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { Timestamp } from 'firebase-admin/firestore';
import { BENCHMARK_MATH_VERSION } from '@/lib/utils/benchmarkSeries';

const { chartMock, cache } = vi.hoisted(() => ({ chartMock: vi.fn(), cache: new Map<string, Record<string, unknown>>() }));

vi.mock('@/lib/server/apiAuth', () => ({
  requireFirebaseAuth: vi.fn(async () => ({ uid: 'user-1' })),
  getApiAuthErrorResponse: () => null,
}));
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: {
    collection: () => ({
      doc: (id: string) => ({
        get: async () => ({ exists: cache.has(id), data: () => cache.get(id) }),
        set: async (data: Record<string, unknown>) => void cache.set(id, data),
      }),
    }),
  },
}));
vi.mock('yahoo-finance2', () => ({
  default: class {
    chart = chartMock;
  },
}));

import { GET } from '@/app/api/benchmarks/returns/route';

const MODEL = '60-40';

/** Monthly bars opened on the first of each month in New York, plus the live quote that closes them. */
function yahoo(prices: Array<[month: string, price: number]>, quotedAt: string) {
  const quotes = prices.map(([month, price]) => ({ date: new Date(`${month}-01T05:00:00Z`), close: price, adjclose: price }));
  const live = { ...quotes[quotes.length - 1], date: new Date(quotedAt) };
  return { meta: { regularMarketTime: new Date(quotedAt), exchangeTimezoneName: 'America/New_York' }, quotes: [...quotes, live] };
}

function answer(byTicker: Record<string, ReturnType<typeof yahoo> | Error>) {
  chartMock.mockImplementation(async (ticker: string) => {
    const value = byTicker[ticker];
    if (value instanceof Error) throw value;
    return value;
  });
}

async function read() {
  const response = await GET(new NextRequest(`http://localhost/api/benchmarks/returns?benchmarkId=${MODEL}`));
  return { status: response.status, body: await response.json() };
}

const monthsOf = (body: { monthlyReturns: Array<{ year: number; month: number }> }) => body.monthlyReturns.map((r) => `${r.year}-${r.month}`);
const at = (iso: string) => vi.setSystemTime(new Date(iso));

/** A copy of 28 December: November closed at 0%, December open at +20% on ACWI, so +12% on the model. */
const decemberCopy = {
  benchmarkId: MODEL,
  mathVersion: BENCHMARK_MATH_VERSION,
  cachedAt: Timestamp.fromDate(new Date('2025-12-28T15:00:00Z')),
  monthlyReturns: [{ year: 2025, month: 11, return: 0 }, { year: 2025, month: 12, return: 0.12 }],
};

const closedYear = {
  ACWI: yahoo([['2025-10', 100], ['2025-11', 100], ['2025-12', 100]], '2025-12-31T21:00:00Z'),
  AGG: yahoo([['2025-10', 100], ['2025-11', 100], ['2025-12', 100]], '2025-12-31T21:00:00Z'),
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  cache.clear();
  chartMock.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('GET /api/benchmarks/returns', () => {
  it('serves a fresh copy without asking Yahoo', async () => {
    cache.set(MODEL, decemberCopy);
    at('2025-12-29T15:00:00Z');
    const { status, body } = await read();
    expect(status).toBe(200);
    expect(monthsOf(body)).toEqual(['2025-11', '2025-12']);
    expect(chartMock).not.toHaveBeenCalled();
  });

  it('B10 refuses in January a copy made in December, and stores the closed year', async () => {
    cache.set(MODEL, decemberCopy);
    answer(closedYear);
    at('2026-01-02T10:00:00Z');
    const { body } = await read();
    // ACWI closed December where it closed November: 0%, not the +12% of the 28th.
    expect(body.monthlyReturns[1]).toEqual({ year: 2025, month: 12, return: 0 });
    expect(cache.get(MODEL)).toMatchObject({ mathVersion: BENCHMARK_MATH_VERSION, monthlyReturns: body.monthlyReturns });
    expect((cache.get(MODEL)!.cachedAt as Timestamp).toDate().toISOString()).toBe('2026-01-02T10:00:00.000Z');
  });

  it('B10b serves the December copy up to November when Yahoo does not answer in January', async () => {
    cache.set(MODEL, decemberCopy);
    answer({ ACWI: new Error('down'), AGG: new Error('down') });
    at('2026-01-02T10:00:00Z');
    const { status, body } = await read();
    expect(status).toBe(200);
    expect(monthsOf(body)).toEqual(['2025-11']);
    expect(body.cachedAt).toBe('2025-12-28T15:00:00.000Z');
    expect(cache.get(MODEL)).toBe(decemberCopy);
  });

  it('B5 serves the whole expired copy with its date when one component fails in the same month', async () => {
    const copy = { ...decemberCopy, cachedAt: Timestamp.fromDate(new Date('2025-12-10T15:00:00Z')) };
    cache.set(MODEL, copy);
    answer({ ...closedYear, AGG: new Error('down') });
    at('2025-12-28T15:00:00Z');
    const { status, body } = await read();
    expect(status).toBe(200);
    expect(monthsOf(body)).toEqual(['2025-11', '2025-12']);
    expect(body.cachedAt).toBe('2025-12-10T15:00:00.000Z');
    expect(cache.get(MODEL)).toBe(copy);
  });

  it('B5 answers 503 when one component fails and there is no copy', async () => {
    answer({ ...closedYear, AGG: new Error('down') });
    at('2026-01-02T10:00:00Z');
    expect((await read()).status).toBe(503);
    expect(cache.size).toBe(0);
  });

  it('B4 answers 503 on a gap and stores nothing', async () => {
    answer({ ...closedYear, AGG: yahoo([['2025-10', 100], ['2025-12', 100]], '2025-12-31T21:00:00Z') });
    at('2026-01-02T10:00:00Z');
    expect((await read()).status).toBe(503);
    expect(cache.size).toBe(0);
  });

  it('B6 recomputes an unversioned copy one hour old, and never falls back on it', async () => {
    const old = {
      benchmarkId: MODEL,
      cachedAt: Timestamp.fromDate(new Date('2026-01-02T09:00:00Z')),
      monthlyReturns: decemberCopy.monthlyReturns,
    };
    at('2026-01-02T10:00:00Z');

    cache.set(MODEL, old);
    answer(closedYear);
    expect((await read()).body.monthlyReturns[1].return).toBe(0);

    cache.set(MODEL, old);
    answer({ ACWI: new Error('down'), AGG: new Error('down') });
    expect((await read()).status).toBe(503);
  });

  it('B11 serves prices of different days up to the last closed month, and stores nothing', async () => {
    answer({ ...closedYear, AGG: yahoo([['2025-10', 100], ['2025-11', 100], ['2025-12', 100]], '2025-12-10T21:00:00Z') });
    at('2025-12-31T22:00:00Z');
    const { status, body } = await read();
    expect(status).toBe(200);
    expect(monthsOf(body)).toEqual(['2025-11']);
    expect(cache.size).toBe(0);
  });
});
