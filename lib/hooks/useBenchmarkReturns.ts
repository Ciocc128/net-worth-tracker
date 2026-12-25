'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query/queryKeys';
import { benchmarkMonthKey } from '@/lib/utils/benchmarkSeries';
import { authenticatedFetch } from '@/lib/utils/authFetch';
import { BenchmarkMonthlyReturn, BenchmarkReturnsResponse } from '@/types/benchmarks';

async function fetchBenchmarkReturns(benchmarkId: string): Promise<BenchmarkMonthlyReturn[]> {
  const response = await authenticatedFetch(
    `/api/benchmarks/returns?benchmarkId=${encodeURIComponent(benchmarkId)}`
  );

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error ?? `Impossibile caricare il benchmark ${benchmarkId}`);
  }

  const data: BenchmarkReturnsResponse = await response.json();
  return data.monthlyReturns;
}

const MONTH_CHECK_MS = 1000 * 60 * 60;

/**
 * The month running on the exchange, `YYYY-MM`, kept current while the page stays open: checked
 * every hour and when the reader comes back to the tab.
 */
export function useBenchmarkMonth(): string {
  const [month, setMonth] = useState(() => benchmarkMonthKey(new Date()));
  useEffect(() => {
    const update = () => setMonth(benchmarkMonthKey(new Date()));
    const timer = window.setInterval(update, MONTH_CHECK_MS);
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  return month;
}

/**
 * React Query hook for a single benchmark's full historical monthly return series.
 *
 * staleTime 6h: the server keeps its copy for up to seven days within the month, so there is no
 * value in asking more often than once per browser session.
 *
 * @param month - `useBenchmarkMonth()`, read once by the page: a new month is a new series
 */
export function useBenchmarkReturns(benchmarkId: string, month: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.benchmarks.returns(benchmarkId, month),
    queryFn: () => fetchBenchmarkReturns(benchmarkId),
    enabled,
    staleTime: 1000 * 60 * 60 * 6, // 6 hours
    retry: 1,
  });
}
