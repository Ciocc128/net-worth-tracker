'use client';

/**
 * ClassiDelPianoTile — «dove porta le classi il piano, mese per mese?» (doc/pac-ottimizzatore § RV5,
 * PO15). The right half of Allocazione's Accumulo tab with an active plan: the class trajectory in
 * view (`ClassDriftChart` with its cursor on the month), the sentence that says when each class is
 * back in band (said once, in the page verdict, not repeated here), and under it the strip that stood alone in the old `AccumuloTile` — one row per
 * class the plan touches (D11): today's share and the target on one line, the track under it
 * (fill = today, hairline = target, ring = end of the plan), the drift in pp as the muted second
 * figure. Amber marks only a class OUT of band now, on its drift line and its re-entry month, never
 * the whole row (owner's call, 2026-09-25). Prices are today's: the chart says so in its legend.
 *
 * At `desktop:` the tile ends on Questo mese's line (TB2, doc/tile-senza-buchi/README.md § 5): the chart takes the room,
 * up to `CHART_MAX_HEIGHT`, then the class rows breathe. What it cannot take is told to the tab (`onUnfilled`), which
 * moves Piani conclusi under it when there is one; in both arrangements the coming installments (`upcoming`) take the
 * room the chart at its ceiling leaves.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import type { AccumulationPlan } from '@/types/accumulationPlan';
import type { RebalanceBand } from '@/lib/utils/allocationUtils';
import { ASSET_CLASS_LABELS } from '@/lib/utils/allocationUtils';
import { selectClassStripRows, type ClassTrajectoryPoint } from '@/lib/utils/accumulationPlanUtils';
import { getAssetClassCssVar } from '@/lib/constants/colors';
import { useMediaQuery } from '@/lib/hooks/useMediaQuery';
import { DESKTOP_QUERY } from '@/lib/hooks/useCompactLayout';
import { useElementWidth } from '@/lib/hooks/useElementWidth';
import { useFillRows } from '@/lib/hooks/useFillRows';
import { GROW_STEP, growSteps, rowsBesideChart } from '@/lib/utils/tileFill';
import { cn } from '@/lib/utils';
import type { UpcomingInstallment } from '@/lib/utils/accumuloSummary';
import { UpcomingInstallments, upcomingRowHeights } from '@/components/allocation/tiles/UpcomingInstallments';
import { Tile, TILE_FILL_LIST_CLASS, TILE_SUB_EYEBROW_CLASS, type TileCollapse } from '@/components/ui/tile';
import { ClassDriftChart } from '@/components/allocation/ClassDriftChart';
import { TargetTick } from '@/components/allocation/TargetTick';
import {
  ACCUMULO_CLASSES_TILE_ASIDE,
  ACCUMULO_CLASSES_TILE_EYEBROW,
  ACCUMULO_CLASS_STRIP_LEGEND,
  describeClassStripItem,
  monthLabelLong,
} from '@/lib/utils/accumulationNarrative';

/** The chart's height in its own units, the plot plus 30 of labels on a 600 wide drawing. */
const CHART_HEIGHT = 180;
const CHART_RATIO = (CHART_HEIGHT + 30) / 600;
/** At `desktop:` px the chart is never taller than on its own, and with all the room it is given (Andamento's ceiling). */
const CHART_OWN_HEIGHT = 200;
const CHART_MAX_HEIGHT = 520;

interface ClassiDelPianoTileProps {
  plan: AccumulationPlan;
  trajectory: ClassTrajectoryPoint[];
  /** `monthIndexOf(plan, today)`; the chart's cursor starts on the open month. */
  currentIndex: number;
  band: RebalanceBand;
  /** The row of the phone composition (The Closed-Row Rule); absent at 1440. */
  collapse?: TileCollapse;
  asideWhenClosed?: string;
  /** At `desktop:`, the px of the room the chart cannot take at its ceiling, once this layout is measured and at every change. */
  onUnfilled?: (left: number) => void;
  /** «Le prossime rate», for the room the chart cannot take. */
  upcoming?: readonly UpcomingInstallment[];
}

const NO_UPCOMING: readonly UpcomingInstallment[] = [];

export function ClassiDelPianoTile({ plan, trajectory, currentIndex, band, collapse, asideWhenClosed, onUnfilled, upcoming = NO_UPCOMING }: ClassiDelPianoTileProps) {
  const clampedIndex = Math.min(Math.max(currentIndex, 0), plan.months);
  // `null` = the cursor has not been moved: it follows the open month, so a month that turns while
  // the page is open moves it too.
  const [picked, setPicked] = useState<number | null>(null);
  const selectedIndex = picked ?? clampedIndex;

  const classRows = selectClassStripRows(trajectory, clampedIndex);
  const classStrip = classRows.map((row) => ({
    row,
    item: describeClassStripItem({
      label: ASSET_CLASS_LABELS[row.assetClass] ?? row.assetClass,
      currentPct: row.currentPct,
      targetPct: row.targetPct,
      currentDriftPp: row.currentDriftPp,
      finalDriftPp: row.finalDriftPp,
      outOfBandNow: row.outOfBandNow,
      reentersAt: row.reentryMonth ? monthLabelLong(row.reentryMonth === 'baseline' ? plan.startMonth : row.reentryMonth, false) : undefined,
    }),
  }));

  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const hasChart = trajectory.length > 1;
  const [chartRef, chartWidth] = useElementWidth();
  const ownHeight = chartWidth === null ? CHART_OWN_HEIGHT : Math.min(CHART_OWN_HEIGHT, chartWidth * CHART_RATIO);
  const chartMax = hasChart ? CHART_MAX_HEIGHT - ownHeight : 0;
  const [fillBoxRef, fill] = useFillRows(
    (room) => (isDesktop ? [rowsBesideChart(room, chartMax, upcomingRowHeights(upcoming)), growSteps(chartMax)] : [[], []]),
    `${isDesktop}|${plan.id}|${chartWidth}`,
  );
  const chartGrow = fill.counts[1] * GROW_STEP;
  const { room } = fill;
  // The page chooses its arrangement once on this figure: never on the measure of a compact layout, of another plan, or
  // of a chart still drawn at the width it had before.
  const contentRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!isDesktop || room === null) return;
    if (hasChart && (chartWidth === null || Math.abs((contentRef.current?.getBoundingClientRect().width ?? 0) - chartWidth) > 1)) return;
    onUnfilled?.(Math.max(0, room - chartMax));
  }, [isDesktop, room, hasChart, chartWidth, chartMax, onUnfilled]);

  return (
    <Tile eyebrow={ACCUMULO_CLASSES_TILE_EYEBROW} aside={ACCUMULO_CLASSES_TILE_ASIDE} asideWhenClosed={asideWhenClosed} collapse={collapse}>
      <div ref={fillBoxRef} className="flex flex-1 flex-col">
      <div ref={contentRef} style={fill.contentStyle} className="flex flex-col">
      {hasChart && (
        <div ref={chartRef} data-fill-grow={chartGrow} className="mt-3">
          <ClassDriftChart
            points={trajectory}
            band={band}
            startMonth={plan.startMonth}
            height={CHART_HEIGHT}
            drawn={isDesktop && chartWidth ? { width: chartWidth, height: ownHeight + chartGrow } : undefined}
            selectedIndex={selectedIndex}
            onSelect={setPicked}
          />
        </div>
      )}

      {classStrip.length > 0 && (
        <div className="mt-4 flex min-w-0 flex-auto flex-col border-t border-border pt-3.5">
          <p className={TILE_SUB_EYEBROW_CLASS}>Oggi e a fine piano</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">{ACCUMULO_CLASS_STRIP_LEGEND}</p>
          <ul className={cn(TILE_FILL_LIST_CLASS, 'mt-2.5 gap-3')}>
            {classStrip.map(({ row, item }) => (
              <li key={row.assetClass}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 text-[13px] text-foreground">{item.label}</span>
                  <span className="shrink-0 font-mono text-[12px] tabular-nums">
                    <span className="font-semibold text-foreground">{item.current}</span>
                    <span className="ml-1.5 text-muted-foreground">{item.target}</span>
                  </span>
                </div>
                <TargetTick
                  className="mt-1"
                  color={`var(--allocation-row-bar, var(${getAssetClassCssVar(row.assetClass)}))`}
                  currentPercentage={row.currentPct}
                  targetPercentage={row.targetPct}
                  projectedPercentage={row.finalPct}
                />
                <p className={`mt-0.5 font-mono text-[11px] tabular-nums ${item.outOfBandNow ? 'text-warning-foreground' : 'text-muted-foreground'}`}>
                  {item.secondary}
                  {item.note && <span className="font-sans"> · {item.note}</span>}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
      <UpcomingInstallments upcoming={upcoming} shown={fill.counts[0]} />
      </div>
      <div style={fill.creditStyle} data-fill-credit="" aria-hidden="true" />
      </div>
    </Tile>
  );
}
