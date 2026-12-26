import { NextRequest, NextResponse } from 'next/server';
import { Timestamp } from 'firebase-admin/firestore';
import { getAllDividends } from '@/lib/services/dividendService';
import { adminDb } from '@/lib/firebase/admin';
import { startTiming } from '@/lib/server/serverTiming';
import {
  endOfServerDay,
  selectUpcomingDividends,
  summarizeDividendStats,
} from '@/lib/utils/dividendAnalytics';
import { AssetDividendGrowth, Dividend, DividendGrowthData, YieldOnCostAsset } from '@/types/dividend';
import { computeDividendYieldMetrics } from '@/lib/utils/yieldOnCost';
import { getAssetDisplayTicker } from '@/lib/utils/assetDisplay';
import { getUserSnapshotsAdmin } from '@/lib/server/assetAdminRepository';
import { deriveHoldingStartDates } from '@/lib/utils/snapshotAssetBreakdown';
import {
  assertCanAccessAccount,
  getApiAuthErrorResponse,
  requireFirebaseAuth,
} from '@/lib/server/apiAuth';

/**
 * GET /api/dividends/stats
 * Query params: userId (required), startDate (optional), endDate (optional), assetId (optional)
 * Returns `stats`, the dividend statistics of a user (the period's, optionally narrowed by a date
 * range), and `dividends`, the owner's whole registry whatever the bounds.
 *
 * Reads every collection once, in one parallel round (it was seven serial reads with the dividends
 * read four times, until 2026-10-05), and hands the registry out in the same answer: it is the
 * ONE request the Dividendi tab makes to open, where the list used to be a second request and a
 * second read of the collection (`GET /api/dividends`). Answers with `Server-Timing: auth, db,
 * compute, total` (doc/guide/cashflow-dividendi.md).
 */
export async function GET(request: NextRequest) {
  const timing = startTiming();
  // The registry, held outside the `try` once it is read: when a LATER stage fails (the assets, the
  // snapshots, the computation) the answer still hands the list out, with `stats: null`.
  // While list and measures were two requests a failed measure never took the list with it, and
  // the tab still says «le metriche non sono state lette» under payments it can draw.
  let registry: Dividend[] | undefined;
  try {
    const decodedToken = await requireFirebaseAuth(request);
    const searchParams = request.nextUrl.searchParams;
    const userId = searchParams.get('userId');
    const startDateStr = searchParams.get('startDate');
    const endDateStr = searchParams.get('endDate');
    const assetId = searchParams.get('assetId') || undefined;

    await assertCanAccessAccount(decodedToken, userId);
    timing.mark('auth');
    const authenticatedUserId = userId as string;

    let startDate: Date | undefined;
    let endDate: Date | undefined;

    // Parse each date independently — a single bound is valid (e.g. "from 2026-01-01" with no end)
    if (startDateStr) {
      startDate = new Date(startDateStr);
      if (isNaN(startDate.getTime())) {
        return NextResponse.json({ error: 'Invalid startDate format' }, { status: 400 });
      }
    }
    if (endDateStr) {
      endDate = new Date(endDateStr);
      if (isNaN(endDate.getTime())) {
        return NextResponse.json({ error: 'Invalid endDate format' }, { status: 400 });
      }
    }

    // A single bound is valid: the missing one is filled so the response's `period` names a closed
    // range, as it always has.
    if (startDate && !endDate) endDate = new Date('9999-12-31');
    if (endDate && !startDate) startDate = new Date(0);

    // ONE round of reads, in parallel: the dividends once — the period, all-time,
    // upcoming and chart figures are all derived from that one list below — plus the assets
    // (sold ones are filtered out of upcoming and growth) and the snapshots.
    // The assets are read raw rather than through getUserAssetsAdmin: the mapping below keeps
    // `holdingStartDate` as a Timestamp to convert, and `averageCostEur` as stored.
    const dividendsRead = getAllDividends(authenticatedUserId);
    const measureInputsRead = Promise.all([
      adminDb.collection('assets').where('userId', '==', authenticatedUserId).get(),
      getUserSnapshotsAdmin(authenticatedUserId),
    ]);
    // All three are already in flight; the dividends are AWAITED first so the registry is in hand
    // if one of the others fails. The no-op handler keeps that failure from being reported as
    // unhandled while the dividends are still being read — it is thrown again by the await below.
    measureInputsRead.catch(() => undefined);
    const allDividends = await dividendsRead;
    registry = allDividends;
    const [assetsSnapshot, snapshots] = await measureInputsRead;
    timing.mark('db');

    // «Now» once, for every figure of the answer (doc/guide/convenzioni.md § Dynamic Imports: a function that
    // reads the clock itself is untestable). `today` is the end of the server's day: a payment
    // dated today is received.
    const now = new Date();
    const today = endOfServerDay(now);

    const periodStats = summarizeDividendStats(allDividends, { startDate, endDate, assetId, now });
    const allTimeStats = summarizeDividendStats(allDividends, { assetId, now });
    const upcomingDividends = selectUpcomingDividends(allDividends, now);

    // Holding-start per asset (from snapshots): lets the per-share engine ignore dividends from a
    // previous, discontinuous holding when an instrument was sold and later rebought (same id).
    const holdingStarts = deriveHoldingStartDates(snapshots);

    const userAssets = assetsSnapshot.docs.map(doc => ({
      id: doc.id,
      ticker: doc.data().ticker || '',
      displayTicker: doc.data().displayTicker as string | null | undefined,
      name: doc.data().name || '',
      quantity: doc.data().quantity || 0,
      currentPrice: doc.data().currentPrice || 0,
      currentPriceEur: doc.data().currentPriceEur as number | undefined,
      currency: doc.data().currency as string | undefined,
      averageCost: doc.data().averageCost,
      averageCostEur: doc.data().averageCostEur as number | undefined,
      // Prefer the exact start stamped at (re)purchase; fall back to the snapshot-derived value.
      holdingStartDate: doc.data().holdingStartDate?.toDate() ?? holdingStarts.get(doc.id),
    }));
    const assetsMap = new Map(userAssets.map(a => [a.id, a]));

    // Only show upcoming dividends for assets still owned
    const activeUpcomingDividends = upcomingDividends.filter(div => {
      const asset = assetsMap.get(div.assetId);
      return asset && asset.quantity > 0;
    });

    // When an asset filter is active, show only upcoming dividends for that asset
    const visibleUpcomingDividends = assetId
      ? activeUpcomingDividends.filter(d => d.assetId === assetId)
      : activeUpcomingDividends;
    const upcomingTotal = visibleUpcomingDividends.reduce((sum, div) => sum + div.netAmount, 0);

    // Convert byAsset object to array
    const byAsset = Object.values(periodStats.byAsset).map(asset => ({
      assetTicker: asset.assetTicker,
      assetName: asset.assetName,
      totalNet: asset.totalNet,
      count: asset.count,
    })).sort((a, b) => b.totalNet - a.totalNet);

    // Helper function to convert Date | Timestamp to Date
    const toDate = (date: Date | Timestamp): Date => {
      return date instanceof Date ? date : date.toDate();
    };

    // Filter out future dividends for charts (only show paid dividends)
    const paidDividends = allDividends.filter(div => {
      const paymentDate = toDate(div.paymentDate);
      return paymentDate <= today;
    });

    // Apply active filters to paid dividends for byYear/byMonth chart computation.
    // paidDividends is all-time/all-asset by design (needed for dividendGrowth,
    // which is intentionally an all-time metric). Charts must respect the same scope as cards.
    let chartDividends = paidDividends;
    if (assetId) {
      chartDividends = chartDividends.filter(d => d.assetId === assetId);
    }
    if (startDate && endDate) {
      chartDividends = chartDividends.filter(d => {
        const pd = toDate(d.paymentDate);
        return pd >= startDate! && pd <= endDate!;
      });
    }

    // Compute DPS growth for equity assets only (excludes coupons and finalPremium).
    // Bond coupons have a fixed rate by contract — they don't grow organically, so they
    // would dilute this metric without providing meaningful information on dividend growth.
    // Groups paid dividends by assetId → calendar year → sums dividendPerShare (gross).
    // Only active assets (quantity > 0) with at least 1 year of data are included.
    const equityPaidDividends = paidDividends.filter(
      div => div.dividendType !== 'coupon' && div.dividendType !== 'finalPremium'
    );

    // When assetId filter is active, scope growth data to that single asset
    const growthDividends = assetId
      ? equityPaidDividends.filter(div => div.assetId === assetId)
      : equityPaidDividends;

    // Group by assetId → year → sum DPS
    const dpsByAsset = new Map<string, Map<number, number>>();
    growthDividends.forEach(div => {
      const paymentDate = toDate(div.paymentDate);
      const year = paymentDate.getFullYear();
      if (!dpsByAsset.has(div.assetId)) dpsByAsset.set(div.assetId, new Map());
      const yearMap = dpsByAsset.get(div.assetId)!;
      yearMap.set(year, (yearMap.get(year) ?? 0) + div.dividendPerShare);
    });

    // Build per-asset growth objects — only for active assets
    const assetGrowthList: AssetDividendGrowth[] = [];
    dpsByAsset.forEach((yearMap, aid) => {
      const asset = assetsMap.get(aid);
      if (!asset || asset.quantity <= 0) return;

      const yearlyDps = Array.from(yearMap.entries())
        .map(([year, totalDps]) => ({ year, totalDps }))
        .sort((a, b) => a.year - b.year);

      // Compute YoY growth for each year that has a predecessor in the data
      const yoyGrowth: Record<number, number> = {};
      for (let i = 1; i < yearlyDps.length; i++) {
        const prev = yearlyDps[i - 1].totalDps;
        if (prev > 0) {
          yoyGrowth[yearlyDps[i].year] =
            ((yearlyDps[i].totalDps - prev) / prev) * 100;
        }
      }

      // CAGR uses calendar-year span so gaps (e.g. no dividend in 2023) are handled correctly
      const firstEntry = yearlyDps[0];
      const lastEntry = yearlyDps[yearlyDps.length - 1];
      const yearSpan = lastEntry.year - firstEntry.year;
      const cagr =
        yearSpan > 0 && firstEntry.totalDps > 0
          ? (Math.pow(lastEntry.totalDps / firstEntry.totalDps, 1 / yearSpan) - 1) * 100
          : undefined;

      // Most recent YoY growth where a prior data-year exists
      const latestYoyGrowth =
        yearlyDps.length >= 2 ? yoyGrowth[lastEntry.year] : undefined;

      // Inherit currency from a sample dividend for this asset
      const sampleDiv = growthDividends.find(d => d.assetId === aid);

      assetGrowthList.push({
        assetId: aid,
        assetTicker: getAssetDisplayTicker(asset),
        assetName: asset.name,
        currency: sampleDiv?.currency ?? 'EUR',
        yearlyDps,
        yoyGrowth,
        cagr,
        latestYoyGrowth,
      });
    });

    // Stable alphabetical order by asset name
    assetGrowthList.sort((a, b) => a.assetName.localeCompare(b.assetName));

    // Compute portfolio median of most-recent YoY growths across assets with >= 2 data years
    const validGrowths = assetGrowthList
      .map(a => a.latestYoyGrowth)
      .filter((v): v is number => v !== undefined)
      .sort((a, b) => a - b);

    let portfolioMedianGrowth: number | undefined;
    let portfolioAvgGrowth: number | undefined;
    if (validGrowths.length > 0) {
      const mid = Math.floor(validGrowths.length / 2);
      portfolioMedianGrowth =
        validGrowths.length % 2 !== 0
          ? validGrowths[mid]
          : (validGrowths[mid - 1] + validGrowths[mid]) / 2;
      portfolioAvgGrowth =
        validGrowths.reduce((s, v) => s + v, 0) / validGrowths.length;
    }

    const dividendGrowthData: DividendGrowthData | undefined =
      assetGrowthList.length > 0
        ? { byAsset: assetGrowthList, portfolioMedianGrowth, portfolioAvgGrowth }
        : undefined;

    // Group by year
    const byYearMap = new Map<number, { totalGross: number; totalTax: number; totalNet: number }>();
    chartDividends.forEach(div => {
      const paymentDate = toDate(div.paymentDate);
      const year = paymentDate.getFullYear();
      if (!byYearMap.has(year)) {
        byYearMap.set(year, { totalGross: 0, totalTax: 0, totalNet: 0 });
      }
      const yearData = byYearMap.get(year)!;
      yearData.totalGross += div.grossAmount;
      yearData.totalTax += div.taxAmount;
      yearData.totalNet += div.netAmount;
    });
    const byYear = Array.from(byYearMap.entries())
      .map(([year, data]) => ({ year, ...data }))
      .sort((a, b) => a.year - b.year);

    // Group by month (last 12 months)
    const byMonthMap = new Map<string, number>();
    chartDividends.forEach(div => {
      const paymentDate = toDate(div.paymentDate);
      const monthKey = `${paymentDate.getFullYear()}-${String(paymentDate.getMonth() + 1).padStart(2, '0')}`;
      if (!byMonthMap.has(monthKey)) {
        byMonthMap.set(monthKey, 0);
      }
      byMonthMap.set(monthKey, byMonthMap.get(monthKey)! + div.netAmount);
    });
    const byMonth = Array.from(byMonthMap.entries())
      .map(([month, totalNet]) => ({ month, totalNet }))
      .sort((a, b) => a.month.localeCompare(b.month));

    // YOC, Current Yield & average yield over the Trailing Twelve Months (TTM).
    // Uses the same per-share engine as the Performance page so both surfaces report a
    // single consistent number; dividends from fully-sold positions are excluded
    // (see lib/utils/yieldOnCost.ts).
    const twelveMonthsAgo = new Date(now);
    twelveMonthsAgo.setFullYear(twelveMonthsAgo.getFullYear() - 1);

    const ttmMetrics = computeDividendYieldMetrics(allDividends, userAssets, twelveMonthsAgo, today, 12);

    // averageYield = portfolio current yield (gross dividends on current market value).
    // DEPRECATED: superseded by the Performance page Current Yield (selected period).
    const averageYield = ttmMetrics.portfolioCurrentYieldGross ?? 0;

    let portfolioYieldOnCost: number | undefined;
    // The net counterparts come from the SAME engine call: computeDividendYieldMetrics has
    // always produced them per asset and portfolio-wide, and dropping them here forced every
    // consumer that wanted a net figure to re-derive it from an average tax rate.
    let portfolioYieldOnCostNet: number | undefined;
    let portfolioCurrentYieldNet: number | undefined;
    let totalCostBasis: number | undefined;
    let yieldOnCostAssets: YieldOnCostAsset[] | undefined;

    if (ttmMetrics.portfolioYocGross !== null) {
      yieldOnCostAssets = ttmMetrics.assets
        .map<YieldOnCostAsset>(a => ({
          assetId: a.assetId,
          // ttmMetrics.assets comes from the shared yieldOnCost.ts engine, which resolves the raw
          // ticker (also used by performanceService.ts's own YOC surfaces, out of this feature's
          // scope) — re-resolve the alias here from the live asset instead of the engine's output.
          assetTicker: assetsMap.has(a.assetId) ? getAssetDisplayTicker(assetsMap.get(a.assetId)!) : a.assetTicker,
          assetName: a.assetName,
          quantity: a.quantity,
          averageCost: a.averageCost,
          currentPrice: a.currentPrice,
          ttmGrossDividends: a.realizedGross,
          yocPercentage: a.yocGrossPct,
          currentYieldPercentage: a.currentYieldGrossPct,
          difference: a.yocGrossPct - a.currentYieldGrossPct,
        }))
        .sort((a, b) => b.yocPercentage - a.yocPercentage);
      portfolioYieldOnCost = ttmMetrics.portfolioYocGross;
      portfolioYieldOnCostNet = ttmMetrics.portfolioYocNet ?? undefined;
      portfolioCurrentYieldNet = ttmMetrics.portfolioCurrentYieldNet ?? undefined;
      totalCostBasis = ttmMetrics.totalCostBasis;
    }

    const stats = {
      period: {
        totalGross: periodStats.totalGross,
        totalTax: periodStats.totalTax,
        totalNet: periodStats.totalNet,
        count: periodStats.count,
      },
      allTime: {
        totalGross: allTimeStats.totalGross,
        totalTax: allTimeStats.totalTax,
        totalNet: allTimeStats.totalNet,
        count: allTimeStats.count,
      },
      averageYield,
      upcomingTotal,
      byAsset,
      byYear,
      byMonth,
      // Include YOC data only if available
      ...(portfolioYieldOnCost !== undefined && {
        portfolioYieldOnCost,
        portfolioYieldOnCostNet,
        // Named explicitly, unlike the deprecated `averageYield` above: the Dividendi tab reads
        // YOC against the yield on today's market value, and a field called "average" is not
        // something a reading can state the base of.
        portfolioCurrentYieldGross: ttmMetrics.portfolioCurrentYieldGross ?? undefined,
        portfolioCurrentYieldNet,
        totalCostBasis,
        yieldOnCostAssets,
      }),
      // Include DPS growth data only when equity dividends exist
      ...(dividendGrowthData && { dividendGrowthData }),
    };

    timing.mark('compute');
    return NextResponse.json(
      {
        success: true,
        stats,
        dividends: allDividends,
        period: startDate && endDate ? {
          startDate: startDate.toISOString(),
          endDate: endDate.toISOString(),
        } : 'all_time',
      },
      { headers: { 'Server-Timing': timing.toHeader() } }
    );
  } catch (error) {
    const authErrorResponse = getApiAuthErrorResponse(error);
    if (authErrorResponse) {
      return authErrorResponse;
    }

    console.error('Error calculating dividend stats:', error);
    if (registry) {
      return NextResponse.json({ success: true, stats: null, dividends: registry });
    }
    return NextResponse.json(
      { error: 'Failed to calculate dividend statistics' },
      { status: 500 }
    );
  }
}
