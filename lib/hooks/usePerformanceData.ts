'use client';

/**
 * Everything Rendimenti reads, each collection ONCE (2026-10-04).
 *
 * Depth two: the fingerprint of the expenses (REN12a: one call to `POST /api/performance/expenses`, again at
 * every opening and after every expense write) and the six collections (the dividend registry among
 * the metrics' inputs since F08) through the app's shared hooks (one round trip, cached across
 * pages, restored from the persisted cache on a reload), then — together, as soon as the inputs
 * are in — the pre-computed metrics (`getAllPerformanceData` on those same inputs: one `getDoc` of
 * `performance-cache/{uid}`, the expenses only on a miss, from the same route) and the dividend
 * yields of the five periods (one call to `POST /api/performance/yields`). The page used to read five of the
 * collections twice and call two yield routes per period AFTER the metrics.
 *
 * The metrics are named by the service's own cache key, so they are read again exactly when an
 * input that decides them changes; the yields stay in React Query for the global `staleTime` and
 * never enter `performance-cache`, whose key covers neither the dividends nor today's prices.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { snapshotsQueryOptions, useSnapshots } from '@/lib/hooks/useSnapshots';
import { assetsQueryOptions, useAssets } from '@/lib/hooks/useAssets';
import { settingsQueryOptions, useSettings } from '@/lib/hooks/useSettings';
import { pensionContributionsQueryOptions, usePensionContributions } from '@/lib/hooks/usePensionContributions';
import { assetTransactionsQueryOptions, useAssetTransactions } from '@/lib/hooks/useAssetTransactions';
// The Admin-SDK dividendService is server-only: a client page reads the registry through this hook's reader.
import { dividendReceiptsQueryOptions, useDividendReceipts } from '@/lib/hooks/useDividendReceipts';
import { useMarketAnchorsState } from '@/lib/hooks/useMarketAnchors';
import { resolvePerformanceSetup, resolveYieldPeriods, type PerformanceInputs } from '@/lib/services/performanceService';
import {
  buildPerformanceQueries,
  expenseFingerprintQueryOptions,
  ExpensesMovedError,
  mergePerformanceYields,
  performanceDataQueryOptions,
  performanceRangeQueryOptions,
  performanceYieldsQueryOptions,
  resolveExpenseReading,
  type ExpenseReading,
  type PerformanceRange,
} from '@/lib/query/performanceQueries';
import { queryKeys } from '@/lib/query/queryKeys';
import { getItalyDayBoundsUtc, getItalyDateIso } from '@/lib/utils/dateHelpers';
import { composeReadState } from '@/lib/utils/readState';
import type { PerformanceYieldPeriod } from '@/lib/utils/dividendYield';

const NO_PERIODS: PerformanceYieldPeriod[] = [];

// Module-level so `refresh`'s try block holds no conditional: keeps the hook compilable by the React Compiler.
function refetchYields(queryClient: QueryClient, ownerId: string, periods: PerformanceYieldPeriod[], now: Date): Promise<unknown> | undefined {
  return periods.length > 0
    ? queryClient.fetchQuery({ ...performanceYieldsQueryOptions(ownerId, periods, now), staleTime: 0 }).catch((error) => {
        console.warn('Dividend yields not refreshed:', error);
      })
    : undefined;
}

/** A payload that went under another key is not a failure: the page is already reading it from there. */
async function settleMoved(read: Promise<unknown>): Promise<void> {
  try {
    await read;
  } catch (error) {
    if (!(error instanceof ExpensesMovedError)) throw error;
  }
}

/** The fingerprint read anew, whatever its age; a failure is a reading too («unverified»). */
async function rereadExpenses(queryClient: QueryClient, ownerId: string): Promise<ExpenseReading> {
  const options = expenseFingerprintQueryOptions(ownerId);
  await queryClient.fetchQuery(options).catch((error) => console.warn('Expenses not verified:', error));
  return resolveExpenseReading(queryClient.getQueryState(options.queryKey)) ?? { fingerprint: null, readAt: Date.now() };
}

/** The read flags of a query, a move to another key not counted as a failure. */
function flagsOf(query: { isLoading: boolean; isError: boolean; error: Error | null }) {
  return { isLoading: query.isLoading, isError: query.isError && !(query.error instanceof ExpensesMovedError) };
}

/**
 * @param ownerId - Whose portfolio (`useActiveAccount().ownerId`, never the viewer's uid)
 * @param range - The custom range chosen on the page, or null: its metrics follow every input, like the periods'
 */
export function usePerformanceData(ownerId: string | undefined, range: PerformanceRange | null = null) {
  const queryClient = useQueryClient();
  const snapshotsQuery = useSnapshots(ownerId);
  const assetsQuery = useAssets(ownerId);
  const settingsQuery = useSettings(ownerId);
  const contributionsQuery = usePensionContributions(ownerId);
  const dividendsQuery = useDividendReceipts(ownerId);
  // Not gated on the ledger's migration: the base resolution reads the ledger whatever its state.
  const tradesQuery = useAssetTransactions(ownerId);
  const fingerprintQuery = useQuery({ ...expenseFingerprintQueryOptions(ownerId ?? ''), enabled: !!ownerId });

  // One clock names both reads. It changes at Italian midnight, on return to a suspended tab,
  // and on an explicit refresh.
  const [clock, setClock] = useState(() => new Date());
  const [isRefreshing, setIsRefreshing] = useState(false);
  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setClock(previous => getItalyDateIso(previous) === getItalyDateIso(now) ? previous : now);
    };
    const nextDay = getItalyDayBoundsUtc(clock).end.getTime() + 1;
    const timer = window.setTimeout(updateClock, Math.max(0, nextDay - Date.now()));
    window.addEventListener('focus', updateClock);
    document.addEventListener('visibilitychange', updateClock);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', updateClock);
      document.removeEventListener('visibilitychange', updateClock);
    };
  }, [clock]);

  const snapshots = snapshotsQuery.data;
  const assets = assetsQuery.data;
  const settings = settingsQuery.data;
  const contributions = contributionsQuery.data;
  const trades = tradesQuery.data;
  const dividends = dividendsQuery.data;

  // The settings document may not exist (`null`): only `undefined` means «not read yet».
  // The risk-free rate is the ECB estimate unless one is typed: the metrics wait for the anchors' read, or the first
  // payload would be computed on the frozen yield and replaced a moment later (a typed rate needs no wait).
  const { anchors, ready: anchorsReady } = useMarketAnchorsState();
  const inputs = useMemo<PerformanceInputs | null>(
    () =>
      snapshots && assets && settings !== undefined && contributions && trades && dividends && (anchorsReady || settings?.riskFreeRate !== undefined)
        ? { snapshots, assets, settings, contributions, trades, dividends, anchors }
        : null,
    [snapshots, assets, settings, contributions, trades, dividends, anchors, anchorsReady],
  );
  // The SAME resolution the service runs: the base the page's charts read and the key its payload is named by.
  const setup = useMemo(() => (inputs ? resolvePerformanceSetup(inputs, clock) : null), [inputs, clock]);
  const periods = useMemo(() => (setup ? resolveYieldPeriods(setup.base.snapshots, clock) : NO_PERIODS), [setup, clock]);

  const reading = resolveExpenseReading(fingerprintQuery);
  const queries = buildPerformanceQueries({
    ownerId, inputs, setup, periods, reading, readingExpenses: fingerprintQuery.isFetching, range, paused: isRefreshing,
  });
  const dataQuery = useQuery(queries.data);
  const customQuery = useQuery(queries.custom);
  const yieldsQuery = useQuery(queries.yields);

  const customMetrics = range ? (customQuery.data ?? null) : null;
  const performanceData = useMemo(
    () => (dataQuery.data ? { ...mergePerformanceYields(dataQuery.data, yieldsQuery.data), custom: customMetrics } : null),
    [dataQuery.data, yieldsQuery.data, customMetrics],
  );

  // Every query the figures depend on gates the page (doc/guide/stati.md). The yields gate the
  // wait but not the failure: without them the page shows its metrics, as it always did.
  const inputQueries = [snapshotsQuery, assetsQuery, settingsQuery, contributionsQuery, dividendsQuery, tradesQuery] as const;
  // The fingerprint gates neither: without it the metrics are computed from the rows.
  const readState = composeReadState([...inputQueries, flagsOf(dataQuery)]);
  const loadFailed = readState.loadFailed;
  const loading = readState.loading || yieldsQuery.isLoading || (!loadFailed && !performanceData);

  /**
   * «Aggiorna»: read the six collections and the fingerprint of the expenses anew, recompute the
   * metrics past the Firestore cache (and rewrite it) and ask the yields again — the two together, as on a first load.
   *
   * @returns false when a read failed (the caller says so; the queries hold the failure)
   */
  const refresh = useCallback(async (): Promise<boolean> => {
    if (!ownerId) return false;
    setIsRefreshing(true);
    try {
      const now = new Date();
      // A metrics read still in flight would be handed back by `fetchQuery` in place of the forced one.
      await queryClient.cancelQueries({ queryKey: queryKeys.performance.data(ownerId, '').slice(0, 3) });
      const stageOne = [
        snapshotsQueryOptions(ownerId),
        assetsQueryOptions(ownerId),
        settingsQueryOptions(ownerId),
        pensionContributionsQueryOptions(ownerId),
        assetTransactionsQueryOptions(ownerId),
        dividendReceiptsQueryOptions(ownerId),
      ] as const;
      // Invalidated FIRST, so `fetchQuery` reads anew instead of answering from the cache; the
      // hooks above are the same entries and receive the same fresh lists.
      await Promise.all(stageOne.map((options) => queryClient.invalidateQueries({ queryKey: options.queryKey })));
      const [freshReading, freshSnapshots, freshAssets, freshSettings, freshContributions, freshTrades, freshDividends] = await Promise.all([
        rereadExpenses(queryClient, ownerId),
        queryClient.fetchQuery(stageOne[0]),
        queryClient.fetchQuery(stageOne[1]),
        queryClient.fetchQuery(stageOne[2]),
        queryClient.fetchQuery(stageOne[3]),
        queryClient.fetchQuery(stageOne[4]),
        queryClient.fetchQuery(stageOne[5]),
      ]);
      const freshInputs: PerformanceInputs = {
        snapshots: freshSnapshots,
        assets: freshAssets,
        settings: freshSettings,
        contributions: freshContributions,
        trades: freshTrades,
        dividends: freshDividends,
        anchors,
      };
      const freshSetup = resolvePerformanceSetup(freshInputs, now);
      const freshPeriods = resolveYieldPeriods(freshSetup.base.snapshots, now);
      await Promise.all([
        settleMoved(queryClient.fetchQuery({ ...performanceDataQueryOptions(ownerId, freshInputs, freshSetup, freshReading, true), staleTime: 0 })),
        refetchYields(queryClient, ownerId, freshPeriods, now),
      ]);
      // The windows just asked become the page's: its queries find both answers under their keys.
      setClock(now);
      // On both paths rather than in a `finally`: keeps the hook compilable by the React Compiler.
      setIsRefreshing(false);
      return true;
    } catch (error) {
      console.error('Error refreshing performance data:', error);
      setIsRefreshing(false);
      return false;
    }
  }, [ownerId, queryClient, anchors]);

  /**
   * Measure a custom range before the page shows it: the answer waits under the key its query will ask.
   * Rejects when it could not be measured.
   */
  const measureRange = async (chosen: PerformanceRange): Promise<void> => {
    if (!ownerId || !setup || !reading) throw new Error('The inputs of a custom range are not read yet');
    await settleMoved(queryClient.fetchQuery(performanceRangeQueryOptions(ownerId, setup, reading, chosen)));
  };
  const customFlags = flagsOf(customQuery);

  return {
    /** The pre-computed metrics with the yields merged in; `null` until both are read. */
    performanceData,
    /** The resolved base (projected snapshots, exclusions, pension entry, both flow channels). */
    base: setup?.base ?? null,
    assets,
    contributions,
    dividends: dividendsQuery.data,
    trades,
    loading,
    loadFailed,
    isRefreshing,
    /** A new set of inputs is being measured: the figures on screen are the previous set's. */
    isRecomputing: dataQuery.isPlaceholderData || customQuery.isPlaceholderData,
    measureRange,
    /** The chosen range could not be measured: an alert, never a verdict about a missing measure. */
    customFailed: range !== null && customFlags.isError,
    /** The chosen range has no figures yet, not even its previous ones. */
    customLoading: range !== null && !customFlags.isError && !customMetrics,
    refresh,
    /** For `useFreshness`: every query whose figure is on the page. */
    freshnessQueries: [...inputQueries, fingerprintQuery, dataQuery, yieldsQuery] as const,
  };
}
