'use client';

/**
 * ClassiDelPianoTile — «Dove porta il piano» (doc/accumulo-semplice/README.md § 6, D-SP4): the right half of
 * Allocazione's Accumulo tab with an active plan. One row per class: today, the end of the plan, the target, and
 * whether the class ENDS in band, which is the only thing amber marks here. The bar is today, the grey strip the band
 * at the end, the ring where the plan leaves the class. Then, when the model portfolio has other weights, what they
 * would do to the same classes; then the trajectory month by month (`ClassDriftChart`), at today's prices.
 *
 * At `desktop:` the tile ends on Questo mese's line (TB2, doc/tile-senza-buchi/README.md § 5): the chart takes the room,
 * up to `CHART_MAX_HEIGHT`, then the class rows breathe. What it cannot take is told to the tab (`onUnfilled`), which
 * moves Piani conclusi under it when there is one; in both arrangements the coming installments (`upcoming`) take the
 * room the chart at its ceiling leaves.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import type { AccumulationPlan } from '@/types/accumulationPlan';
import type { RebalanceBand } from '@/lib/utils/allocationUtils';
import { addMonths, type ClassStripRow, type ClassTrajectoryPoint } from '@/lib/utils/accumulationPlanUtils';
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
import { Button } from '@/components/ui/button';
import { TILE_ACTION_CLASS } from '@/components/allocation/tiles/accumuloShared';
import {
  ACCUMULO_ACTION_REVISE,
  ACCUMULO_CLASSES_TILE_EYEBROW,
  ACCUMULO_DRIFT_TITLE,
  PLAN_CHANGE_TO_MODEL_LABEL,
  describeClassStripItem,
  describeClassStripLegend,
  describeClassesTileAside,
  describeModelOutcome,
  describePlanModelDifference,
  describePlanDestination,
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
  /** `selectClassStripRows(...)` on today's classes. */
  rows: ClassStripRow[];
  /** `P` and `N` of § 5.6: `countInBand` at the end of the plan. */
  endInBand: { inBand: number; total: number };
  /** The model portfolio says something else than the plan: in what (`weightsDiffer`), `M` with it (null when the plan could not take it) and the way to it. */
  model: { weightsDiffer: boolean; inBand: { inBand: number; total: number } | null; onRevise: (() => void) | null; canRevise: boolean } | null;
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

export function ClassiDelPianoTile({ plan, trajectory, rows, endInBand, model, currentIndex, band, collapse, asideWhenClosed, onUnfilled, upcoming = NO_UPCOMING }: ClassiDelPianoTileProps) {
  const clampedIndex = Math.min(Math.max(currentIndex, 0), plan.months);
  // `null` = the cursor has not been moved: it follows the open month, so a month that turns while
  // the page is open moves it too.
  const [picked, setPicked] = useState<number | null>(null);
  const selectedIndex = picked ?? clampedIndex;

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
    <Tile
      eyebrow={ACCUMULO_CLASSES_TILE_EYEBROW}
      aside={describeClassesTileAside(addMonths(plan.startMonth, plan.months - 1), !!collapse)}
      asideWhenClosed={asideWhenClosed}
      collapse={collapse}
      reading={describePlanDestination(rows, endInBand)}
    >
      <div ref={fillBoxRef} className="@container flex flex-1 flex-col">
      <div ref={contentRef} style={fill.contentStyle} className="flex flex-col">
      <ul aria-label={ACCUMULO_CLASSES_TILE_EYEBROW} className={cn(TILE_FILL_LIST_CLASS, 'mt-2 flex-auto divide-y divide-border')}>
        {rows.map((row) => {
          const item = describeClassStripItem(row);
          return (
            <li key={row.assetClass} data-class-row={row.assetClass} className="py-2.5">
              <span className="sr-only">{item.spoken}</span>
              <div aria-hidden="true" className="flex items-center gap-2.5">
                <span className="min-w-0 flex-1 text-[13px] text-foreground">
                  {item.label}
                  <span className="block whitespace-nowrap font-mono text-[11px] tabular-nums text-muted-foreground @[440px]:hidden">{item.target}</span>
                </span>
                <span className="shrink-0 whitespace-nowrap font-mono text-[12px] tabular-nums text-muted-foreground">
                  {item.today} → <span className="text-[13px] font-semibold text-foreground">{item.final}</span>
                </span>
                <span className="hidden w-[72px] shrink-0 whitespace-nowrap font-mono text-[11px] tabular-nums text-muted-foreground @[440px]:inline">{item.target}</span>
                <span className="flex w-[84px] shrink-0 justify-end">
                  <span
                    className={cn(
                      'inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium',
                      item.endsOut ? 'border-warning-border bg-warning text-warning-foreground' : 'border-border text-muted-foreground',
                    )}
                  >
                    {item.endWord}
                  </span>
                </span>
              </div>
              <div aria-hidden="true">
                <TargetTick
                  className="mt-1"
                  color={`var(--allocation-row-bar, var(${getAssetClassCssVar(row.assetClass)}))`}
                  currentPercentage={row.currentPct}
                  targetPercentage={row.targetPct}
                  projectedPercentage={row.finalPct}
                  bandPp={row.bandPp}
                  hideTarget
                />
              </div>
            </li>
          );
        })}
      </ul>
      <p className="border-t border-border pt-2 text-[11px] text-muted-foreground">{describeClassStripLegend(band)}</p>

      {model && (
        <div data-testid="plan-model-box" className="mt-3 rounded-[14px] bg-muted px-4 py-3 text-[13px] leading-[1.5] text-foreground">
          <p className="font-medium">{describePlanModelDifference(model.weightsDiffer)}</p>
          {model.inBand && <p className="text-muted-foreground">{describeModelOutcome(endInBand, model.inBand, model.weightsDiffer ? undefined : 'Con il portafoglio modello')}</p>}
          {model.onRevise && (
            <Button variant="outline" className={cn(TILE_ACTION_CLASS, 'mt-2.5')} disabled={!model.canRevise} aria-label={PLAN_CHANGE_TO_MODEL_LABEL} onClick={model.onRevise}>
              {ACCUMULO_ACTION_REVISE}
            </Button>
          )}
        </div>
      )}

      {hasChart && (
        <div className="mt-4">
          <p className={TILE_SUB_EYEBROW_CLASS}>{ACCUMULO_DRIFT_TITLE}</p>
          <div ref={chartRef} data-fill-grow={chartGrow} className="mt-2">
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
        </div>
      )}
      <UpcomingInstallments upcoming={upcoming} shown={fill.counts[0]} />
      </div>
      <div style={fill.creditStyle} data-fill-credit="" aria-hidden="true" />
      </div>
    </Tile>
  );
}
