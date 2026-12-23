'use client';

/**
 * PRIMA E DOPO — «come cambia la traiettoria?»: the two base-scenario walks drawn over each
 * other, the plan of today as a neutral baseline and the plan after the event in the base
 * scenario's hue, with the FIRE number as a dashed line and the two FIRE years as marks.
 *
 * WHY this tile has no hero number (the canvas's proposal, chosen 2026-08-25): the year is the
 * verdict's headline and the Delta tile's first row, the capital is the Delta's second — a hero
 * here would repeat a row (The One-Tile-One-Question Rule). What only this tile has is the
 * DIVERGENCE: both capitals read at the FIRE year of today, so the reading says how the hit of
 * today compounds («i 31.800 € persi oggi sono 51.200 € di distanza allora») and the chart shows
 * it. The chart is passed in as `chart` so this tile knows nothing about Recharts.
 *
 * The legend is HTML above the plot: the chart carries `role="img"`, which hides a Recharts
 * legend from assistive technology, so the colour→name mapping lives in the `aria-label` and here.
 *
 * At `desktop:` the tile ends on the Evento's line (TB3, doc/tile-senza-buchi/README.md § 5): the chart takes the room,
 * from `CHART_OWN_HEIGHT` to `CHART_MAX_HEIGHT`. What it cannot take is told to the tab (`onUnfilled`), which moves the
 * Delta under it.
 */

import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { useMediaQuery } from '@/lib/hooks/useMediaQuery';
import { DESKTOP_QUERY } from '@/lib/hooks/useCompactLayout';
import { useFillRows } from '@/lib/hooks/useFillRows';
import { GROW_STEP, growSteps } from '@/lib/utils/tileFill';
import { cn } from '@/lib/utils';
import type { Narrative } from '@/lib/utils/narrative';
import { Tile, type TileCollapse } from '@/components/ui/tile';
import { NarrativeText } from '@/components/ui/narrative-text';

/** The chart's px at `desktop:`, on its own and with all the room it is given. */
const CHART_OWN_HEIGHT = 180;
const CHART_MAX_HEIGHT = 560;
/** What the tile spreads over its three gaps (legend, chart, footer) before the Delta climbs: 8px each (D-TL5). */
export const PRIMA_DOPO_MAX_AIR = 24;
const CHART_STEPS = growSteps(CHART_MAX_HEIGHT - CHART_OWN_HEIGHT);

interface PrimaDopoTileProps {
  /** `describeBeforeAfter(summary, divergence)`. */
  reading: Narrative;
  /** `describeBeforeAfterAside(scenarios.base)`. */
  aside: string;
  /** The overlaid projection, or the message that replaces it. */
  chart: ReactNode;
  /** True when both targets are drawn (a cashflow change moves the FIRE number). */
  targetsDiffer: boolean;
  /** `describeBeforeAfterFooter(...)` — the chart's legend in words, and the step when drawn. */
  footer: Narrative;
  /** The row of the phone composition (The Closed-Row Rule); absent at 1440. */
  collapse?: TileCollapse;
  asideWhenClosed?: string;
  className?: string;
  /** Names what the page is laid out for: a new key measures the room again. */
  layoutKey: string;
  /** At `desktop:`, the px of the room the chart cannot take at its ceiling, on the first measure of a `layoutKey` and at every change. */
  onUnfilled: (left: number) => void;
}

export function PrimaDopoTile({ reading, aside, chart, targetsDiffer, footer, collapse, asideWhenClosed, className, layoutKey, onUnfilled }: PrimaDopoTileProps) {
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const [fillBoxRef, fill] = useFillRows(isDesktop ? [CHART_STEPS] : [[]], `${isDesktop}|${layoutKey}`);
  const chartGrow = fill.counts[0] * GROW_STEP;
  const { room } = fill;
  const contentRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // A hidden tab panel has no height, and its zero is not a measure.
    if (!isDesktop || room === null || !contentRef.current?.getBoundingClientRect().height) return;
    onUnfilled(Math.max(0, room - CHART_STEPS.length * GROW_STEP));
  }, [isDesktop, room, onUnfilled]);

  return (
    <Tile eyebrow="Prima e dopo" aside={aside} asideWhenClosed={asideWhenClosed} reading={reading} ariaLabel="Prima e dopo l'evento" className={className} collapse={collapse}>
      <div ref={fillBoxRef} className="flex flex-1 flex-col">
      <div ref={contentRef} style={fill.contentStyle} className="flex flex-col">
      <div className="mt-auto flex flex-wrap gap-x-3.5 gap-y-1.5 pt-3.5 text-[11px] text-muted-foreground" aria-hidden="true">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-[2px] w-3.5 rounded-full bg-muted-foreground" />
          Piano di oggi
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-[2px] w-3.5 rounded-full bg-[var(--scenario-base)]" />
          Dopo l&apos;evento
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3.5 border-t-[1.5px] border-dashed border-[var(--scenario-base)]" />
          {targetsDiffer ? 'Numero FIRE (grigio: senza l\'evento)' : 'Numero FIRE'}
        </span>
      </div>

      <div className="mt-auto pt-3" aria-hidden="true" />
      {/* The SVG's 100% height resolves against the absolutely positioned box, never against its own ratio. */}
      <div
        data-testid="whatif-chart"
        data-fill-grow={chartGrow}
        style={isDesktop ? { height: CHART_OWN_HEIGHT + chartGrow } : undefined}
        className={cn('relative', !isDesktop && 'min-h-[260px] flex-1')}
      >
        <div className="absolute inset-0">{chart}</div>
      </div>

      <div className="mt-auto pt-3.5">
        <NarrativeText segments={footer} className="border-t border-border pt-3.5 text-[11px] leading-[1.45] text-muted-foreground" figureClassName="font-medium" />
      </div>
      </div>
      <div style={fill.creditStyle} data-fill-credit="" aria-hidden="true" />
      </div>
    </Tile>
  );
}
