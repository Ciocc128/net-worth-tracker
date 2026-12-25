import { NextRequest, NextResponse } from 'next/server';
import YahooFinance from 'yahoo-finance2';
import { getApiAuthErrorResponse, requireFirebaseAuth } from '@/lib/server/apiAuth';
import { adminDb } from '@/lib/firebase/admin';
import { Timestamp } from 'firebase-admin/firestore';
import { BENCHMARK_MAP } from '@/lib/constants/benchmarks';
import { BenchmarkDefinition, BenchmarkMonthlyReturn, BenchmarkReturnsResponse } from '@/types/benchmarks';
import {
  BENCHMARK_MATH_VERSION,
  buildBenchmarkSeries,
  isBenchmarkCopyFresh,
  readComponentPrices,
  usableMonthsOfExpiredCopy,
} from '@/lib/utils/benchmarkSeries';

const BENCHMARK_CACHE_COLLECTION = 'benchmark-cache';

/** A copy written by the current calculation; anything else in the collection is a miss. */
interface CachedSeries {
  cachedAt: Date;
  monthlyReturns: BenchmarkMonthlyReturn[];
}

/**
 * GET /api/benchmarks/returns?benchmarkId=60-40
 *
 * Returns the monthly returns of a model portfolio rebalanced at the end of each December
 * (`lib/utils/benchmarkSeries.ts` holds the calculation).
 *
 * Data is computed server-side from Yahoo Finance ETF proxies and cached in
 * Firestore `benchmark-cache/{benchmarkId}` (shared across all users, Admin SDK write only).
 * A model is complete or absent (D-REN49): when Yahoo gives no complete series, the last complete
 * copy is served with its own date, and without one the answer is 503.
 *
 * The full historical series is returned; clients filter to the selected period.
 *
 * Auth: any authenticated user (benchmark data is global, not per-user).
 */
export async function GET(request: NextRequest) {
  try {
    await requireFirebaseAuth(request);

    const benchmarkId = request.nextUrl.searchParams.get('benchmarkId');
    if (!benchmarkId) {
      return NextResponse.json({ error: 'benchmarkId is required' }, { status: 400 });
    }

    const benchmark = BENCHMARK_MAP[benchmarkId];
    if (!benchmark) {
      return NextResponse.json({ error: `Unknown benchmarkId: ${benchmarkId}` }, { status: 404 });
    }

    const respond = (monthlyReturns: BenchmarkMonthlyReturn[], cachedAt: Date) => {
      const response: BenchmarkReturnsResponse = {
        benchmarkId,
        name: benchmark.name,
        monthlyReturns,
        cachedAt: cachedAt.toISOString(),
      };
      return NextResponse.json(response);
    };

    // Taken before Yahoo is asked: a request that straddles the month's end dates its copy to the old month.
    const now = new Date();
    const cacheRef = adminDb.collection(BENCHMARK_CACHE_COLLECTION).doc(benchmarkId);
    const cached = readCachedSeries((await cacheRef.get()).data());
    if (cached && isBenchmarkCopyFresh(cached.cachedAt, now)) return respond(cached.monthlyReturns, cached.cachedAt);

    const computed = await computeBenchmarkReturns(benchmark, now);

    if (!computed) {
      const usable = cached ? usableMonthsOfExpiredCopy(cached.monthlyReturns, cached.cachedAt, now) : [];
      if (cached && usable.length > 0) return respond(usable, cached.cachedAt);
      return NextResponse.json({ error: `Benchmark ${benchmarkId} is not available` }, { status: 503 });
    }

    // Doc shape (benchmark-cache/{benchmarkId}): { benchmarkId: string, mathVersion: number,
    // cachedAt: Timestamp, monthlyReturns: BenchmarkMonthlyReturn[] } — full history from the first
    // month common to all components. Fire-and-forget: a cache failure must never break the response.
    // Prices of different days are served but not kept, so the next request asks again.
    if (computed.aligned) {
      cacheRef.set({
        benchmarkId,
        mathVersion: BENCHMARK_MATH_VERSION,
        cachedAt: Timestamp.fromDate(now),
        monthlyReturns: computed.monthlyReturns,
      }).catch((err: unknown) => {
        console.error(`[benchmarks] Failed to write cache for ${benchmarkId}:`, err);
      });
    }

    return respond(computed.monthlyReturns, now);

  } catch (error) {
    const authError = getApiAuthErrorResponse(error);
    if (authError) return authError;

    console.error('[benchmarks] Unexpected error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

function readCachedSeries(data: FirebaseFirestore.DocumentData | undefined): CachedSeries | null {
  if (!data || data.mathVersion !== BENCHMARK_MATH_VERSION) return null;
  return {
    cachedAt: (data.cachedAt as Timestamp).toDate(),
    monthlyReturns: data.monthlyReturns as BenchmarkMonthlyReturn[],
  };
}

/** The model's series from the current Yahoo prices, or null when any component is missing or has a gap. */
async function computeBenchmarkReturns(
  benchmark: BenchmarkDefinition,
  now: Date
): Promise<{ monthlyReturns: BenchmarkMonthlyReturn[]; aligned: boolean } | null> {
  const yahooFinance = new YahooFinance();

  try {
    // We request from 2000-01-01 so the ETF's own inception date acts as the natural floor.
    const components = await Promise.all(
      benchmark.components.map(async ({ ticker, weight }) => {
        const { meta, quotes } = await yahooFinance.chart(ticker, { period1: '2000-01-01', interval: '1mo' });
        return readComponentPrices(
          weight,
          { quotes, quotedAt: meta.regularMarketTime, timeZone: meta.exchangeTimezoneName },
          now
        );
      })
    );

    const series = buildBenchmarkSeries(components);
    if (series.ok) return series;
    console.error(`[benchmarks/${benchmark.id}] No complete series: ${series.reason}`);
  } catch (error) {
    console.error(`[benchmarks/${benchmark.id}] Failed to fetch ETF data:`, error);
  }
  return null;
}
