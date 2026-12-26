'use client';

/**
 * «Quanto vale il fondo oggi?» — the dominant tile of Previdenza (5 columns, 2 rows).
 *
 * Same anatomy as the Patrimonio hero, on purpose: a pension fund is a net-worth position the
 * reader already knows how to read there — the live value as the hero figure, the month's market
 * effect as a chip, the value series as an edge-to-edge sparkline
 * that stretches with the tile's free height, the fund count and the last manual update pinned
 * as the footer. The difference that is the page's own: the sparkline's
 * window is named in the «Andamento» aside («nov 2025 → oggi · valore vivo») because the series
 * closes on today's live value, not on a snapshot — a reader who knows the last point is
 * hand-updated reads the curve correctly.
 *
 * The component computes nothing: the figures, the chip strings and every sentence arrive from
 * `pensionSummary.ts` / `pensionNarrative.ts`, and the only work here is formatting the two
 * labels under the curve. With `paidIn` the curve gains the paid-in capital as a dashed line and those
 * labels become its legend (D-PD5). `reading` is null when the contributions failed to load, and then the tile
 * simply shows no reading — the orchestrator says why elsewhere.
 */

import { RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import { ASIDE_LINK_CLASS } from '@/components/pension/pensionStyles';
import type { Narrative } from '@/lib/utils/narrative';
import type { PensionValuePoint } from '@/lib/utils/pensionReturn';
import type { FondoOggiChip } from '@/lib/utils/pensionNarrative';
import type { DashboardOverviewSparklinePoint } from '@/types/dashboardOverview';
import type { PaidInCapitalLine } from '@/lib/utils/pensionSummary';
import { cachedFormatCurrencyEUR, formatSignedEuro, printedSign } from '@/lib/utils/formatters';
import { getMetricValueColor, signTextClass } from '@/lib/utils/metricColors';
import { cn } from '@/lib/utils';
import { Tile, TILE_SUB_EYEBROW_CLASS } from '@/components/ui/tile';
import { OverviewAnimatedCurrency } from '@/components/dashboard/OverviewAnimatedCurrency';
import { NetWorthSparkline } from '@/components/dashboard/NetWorthSparkline';
import { resolveHeroValueClass } from '@/components/dashboard/overview/PatrimonioTile';

export interface FondoOggiTileProps {
  /** The reading line under the eyebrow; null when the contributions failed to load (no reading is drawn). */
  reading: Narrative | null;
  /** The tile's scope, right of the eyebrow: «Fondo Cometa · oggi» / «2 fondi · oggi». */
  aside: string;
  /** The secondary fact pinned at the bottom: fund count, how the value is kept, the last update. */
  footer: string;
  /** Live value of every fund — the hero figure. */
  value: number;
  /** The grouped chips under the hero, already formatted (`buildFondoOggiChips`); an empty list draws no row. */
  chips: FondoOggiChip[];
  /** The value series the sparkline draws: snapshots with the funds, closed on the live value. Fewer than 2 points draw no chart. */
  series: PensionValuePoint[];
  /** The sparkline's window, as the aside of «Andamento»: «nov 2025 → oggi · valore vivo». */
  seriesAside: string;
  /** The paid-in capital under the curve (`summarizePaidInCapital`); null draws the curve alone. */
  paidIn: PaidInCapitalLine | null;
  /** What stands in the curve's place when there is none (`describeFondoOggiNoChart`). */
  chartAbsence: string;
  /**
   * Opens «Aggiorna valore» from the footer below `desktop:`, for the reader who scrolled past the
   * header; from `desktop:` the header's band does not scroll and the button is its only home (D-PD7).
   */
  onUpdateValue?: () => void;
  /** Passed through to the tile's `section`. */
  className?: string;
}

/**
 * One chip of the grouped row: the figure in a tinted pill, its caption under it. The pill is
 * sign-coloured only when the narrative gave it a sign (the month's market effect); the paid-in
 * total stays on the muted surface.
 */
function FondoChip({ chip }: { chip: FondoOggiChip }) {
  // `signTextClass` reads a number, the chip carries a sign: the figure is already a string,
  // so the sign is mapped to ±1 to keep the one source of the chip tokens.
  const Icon = chip.sign === 'negative' ? TrendingDown : TrendingUp;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span
        className={cn(
          'inline-flex w-fit max-w-full items-center gap-1.5 whitespace-nowrap',
          'font-mono text-[13px] font-medium leading-none tabular-nums',
          chip.sign ? signTextClass(chip.sign === 'positive' ? 1 : -1) : 'text-foreground',
        )}
      >
        {chip.sign && <Icon className="h-[13px] w-[13px] shrink-0" aria-hidden="true" />}
        <span>{chip.value}</span>
      </span>
      <span className="text-[11px] text-muted-foreground">{chip.caption}</span>
    </div>
  );
}

/**
 * The legend of the two lines, on the row the curve's end labels take otherwise, so the tile is no taller.
 * The market's figure needs the width of a tablet; on a phone Rendimento says it.
 */
function PaidInLegend({ value, paidIn }: { value: number; paidIn: PaidInCapitalLine }) {
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] tabular-nums text-muted-foreground" data-testid="paid-in-legend">
      <span className="flex items-center gap-1.5 whitespace-nowrap">
        <span className="w-3.5 border-t-2 border-[var(--hero-series)]" aria-hidden="true" />
        <span>
          valore <span className="text-foreground">{cachedFormatCurrencyEUR(value, true)}</span>
        </span>
      </span>
      <span className="flex items-center gap-1.5 whitespace-nowrap">
        <span className="w-3.5 border-t-2 border-dashed border-muted-foreground" aria-hidden="true" />
        <span>
          entrato <span className="text-foreground">{cachedFormatCurrencyEUR(paidIn.paidIn, true)}</span>
        </span>
      </span>
      <span className="ml-auto hidden whitespace-nowrap tablet:inline">
        mercato <span className={getMetricValueColor(printedSign(paidIn.marketGain, 0), 'percentage')}>{formatSignedEuro(paidIn.marketGain)}</span>
      </span>
    </div>
  );
}

/**
 * The dominant tile of Previdenza: the funds' live value, the two chips, the value series and
 * the footer. Spans two rows from `desktop:`, so the sparkline is the element that stretches
 * (`flex-1`) — the number and the chips keep their size.
 */
export function FondoOggiTile({
  reading,
  aside,
  footer,
  value,
  chips,
  series,
  seriesAside,
  paidIn,
  chartAbsence,
  onUpdateValue,
  className,
}: FondoOggiTileProps) {
  const hasSparkline = series.length >= 2;
  // The sparkline reads the Panoramica's point shape; a pension point is the same three fields
  // under another name, so the mapping is a rename, not a computation.
  const sparklineData: DashboardOverviewSparklinePoint[] = series.map((point) => ({
    year: point.year,
    month: point.month,
    totalNetWorth: point.value,
  }));

  return (
    <Tile eyebrow="Il fondo oggi" aside={aside} reading={reading} ariaLabel="Il fondo oggi" className={className}>
      <OverviewAnimatedCurrency
        value={value}
        animateOnMount={true}
        className={cn('mt-2.5 block leading-none', resolveHeroValueClass(value))}
      />

      {/* The chips as ONE grouped row from tablet up, a column on phones. */}
      {chips.length > 0 && (
        <div className="mt-4 flex flex-col gap-2.5 tablet:flex-row tablet:flex-wrap tablet:items-start tablet:gap-x-2.5 tablet:gap-y-2">
          {chips.map((chip) => (
            <FondoChip key={chip.caption} chip={chip} />
          ))}
        </div>
      )}

      {hasSparkline && (
        <>
          {/* The label keeps its width and the window wraps: at a phone's width the aside is the
              longer of the two, and a `shrink-0` on it would push it past the tile's edge. */}
          <div className="mt-5 flex items-center justify-between gap-3">
            <p className={cn('shrink-0', TILE_SUB_EYEBROW_CLASS)}>Andamento</p>
            <span className="min-w-0 text-right font-mono text-[11px] tabular-nums text-muted-foreground">{seriesAside}</span>
          </div>
          {/* Edge-to-edge (the -mx matches the tile padding). The SVG is absolutely positioned
              so its 100% height resolves against the flex-sized box instead of its own viewBox
              ratio — an in-flow SVG with height:100% in an auto-height parent grows to
              width × (viewBox height / width). preserveAspectRatio="none" makes the stretch safe. */}
          {/* Below `desktop:` the curve yields to 120px, never the reading (The First-Screen
              Rule, since 2026-10-15): THE tile stays open on a phone and the first closed row
              has to come into view. */}
          <div className="relative -mx-5 mt-3 flex-1 max-desktop:min-h-[120px] desktop:min-h-[180px] [&_svg]:absolute [&_svg]:inset-0 [&_svg]:h-full [&_svg]:w-full">
            <NetWorthSparkline data={sparklineData} filled={true} color="var(--hero-series)" height={180} interactive reference={paidIn ? { values: paidIn.capital, label: 'entrato', valueLabel: 'valore' } : undefined} />
          </div>
          {paidIn ? (
            <PaidInLegend value={series[series.length - 1].value} paidIn={paidIn} />
          ) : (
            <div className="mt-1.5 flex justify-between font-mono text-[11px] tabular-nums text-muted-foreground">
              <span>{cachedFormatCurrencyEUR(series[0].value, true)}</span>
              <span>{cachedFormatCurrencyEUR(series[series.length - 1].value, true)}</span>
            </div>
          )}
        </>
      )}

      {/* Without the curve the tile has nothing to stretch: the words sit in the middle of the room left. */}
      {!hasSparkline && (
        <div className="flex flex-1 flex-col justify-center py-4">
          <p className="text-[13px] leading-[1.45] text-muted-foreground">{chartAbsence}</p>
        </div>
      )}

      {/* Pinned with mt-auto only when nothing above stretches: with a sparkline the chart takes
          the free height and the footer follows it. */}
      <div
        className={cn(
          'flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-border pt-3.5 text-[11px] text-muted-foreground',
          hasSparkline ? 'mt-3.5' : 'pt-4',
        )}
      >
        <p className="min-w-0 font-mono tabular-nums">{footer}</p>
        {onUpdateValue && (
          <button type="button" onClick={onUpdateValue} className={cn(ASIDE_LINK_CLASS, 'shrink-0 desktop:hidden')}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Aggiorna valore
          </button>
        )}
      </div>
    </Tile>
  );
}
