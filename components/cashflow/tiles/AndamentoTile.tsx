'use client';

import type { Narrative } from '@/lib/utils/narrative';
import { narrativeToText } from '@/lib/utils/narrative';
import { monthsViewUnavailableReason, type SpendingTrend, type TrendComparison, type TrendComparisonId, type TrendView } from '@/lib/utils/spendingTrend';
import { MONTH_NAMES } from '@/lib/constants/months';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { SeriesLegend, type SeriesLegendItem } from '@/components/ui/series-legend';
import { Tile, type TileCollapse } from '@/components/ui/tile';
import { lazyComponent } from '@/components/ui/lazy-component';
import { cn } from '@/lib/utils';

/** Each plot is a chunk of its own: Tracciamento's first load carries neither. Module level, never in a render. */
const AndamentoChart = lazyComponent(() => import('@/components/cashflow/tiles/AndamentoChart').then((m) => m.AndamentoChart));
const MesiAConfrontoChart = lazyComponent(() => import('@/components/cashflow/tiles/MesiAConfrontoChart').then((m) => m.MesiAConfrontoChart));

interface AndamentoTileProps {
  trend: SpendingTrend;
  /** The comparison drawn; null when none is available (the area alone). */
  chosen: TrendComparison | null;
  onChoose: (id: TrendComparisonId) => void;
  /** The view the reader chose; «Mesi a confronto» is drawn only where the trend has it. */
  view: TrendView;
  onViewChange: (view: TrendView) => void;
  /** The day-by-day reading. */
  reading: Narrative;
  /** The reading of «Mesi a confronto»; null where the view is off. */
  monthsReading: Narrative | null;
  /** The monthly ceiling for the «oltre il tetto» zone: a running or future month only; null otherwise. */
  cap?: number | null;
  /** The line naming the months the mean left out (`describeExcludedMonths`); null when none. */
  excludedLine?: string | null;
  /** THE tile's anchor (`trk-andamento`, CF10): with a month the tile leads the page and is never a row. */
  id?: string;
  /** The row below `desktop:` (`useMobileSections().collapse(id)`); `undefined` at 1440 and when it leads. */
  collapse?: TileCollapse;
  /** What the closed row says beside its eyebrow («giorno per giorno»). */
  asideWhenClosed?: string;
  className?: string;
}

/**
 * «Sto spendendo più o meno del solito, a questo punto del mese?» — the month's spending accumulated
 * day by day as the fading area of Storico › Evoluzione, against ONE dashed comparison the pill picks
 * (D-AM3, D-AM11). Every figure is born in `lib/utils/spendingTrend.ts`, the reading in
 * `describeSpendingTrend`; the plot is the app's Recharts door, ticks in `CHART_TICK_STYLE`. With a
 * fine pointer a tooltip reads the day; a touch gets none — the reading says it (The Hover Reading Rule).
 *
 * A second view, «Mesi a confronto» (D-CF42), sets the month beside each closed one at the same day; the pill in the
 * head switches, and stands where the month's name was: the period picker and the legend already say it.
 */
export function AndamentoTile({ trend, chosen, onChoose, view, onViewChange, reading, monthsReading, id, collapse, asideWhenClosed, className, cap = null, excludedLine = null }: AndamentoTileProps) {
  // A comparison is a baseline, not a series: the neutral grey of Capitale e mercato's invested
  // capital and of Rendimenti's benchmark, never a palette slot.
  const comparisonColor = 'var(--capital-invested)';
  const monthName = MONTH_NAMES[trend.month - 1];
  const showCalendar = trend.scheduledTotal > 0;
  const hasArea = trend.spent.length > 0;
  // A remembered view that this month does not have gives way without being forgotten, like an off comparison.
  const months = view === 'mesi' && monthsReading ? trend.monthsComparison : null;
  const monthsOff = monthsViewUnavailableReason(trend);
  const shownReading = months && monthsReading ? monthsReading : reading;

  const dayLegend: SeriesLegendItem[] = [
    ...(hasArea ? [{ label: `${monthName} ${trend.year}`, colors: ['var(--hero-series)'] }] : []),
    ...(showCalendar ? [{ label: 'Già in calendario', colors: ['var(--hero-series)'] }] : []),
    ...(chosen ? [{ label: chosen.label, colors: [comparisonColor] }] : []),
  ];
  const legend: SeriesLegendItem[] = months
    ? [
        { label: `${monthName} ${trend.year}`, colors: ['var(--hero-series)'] },
        { label: months.day === null ? 'Altri mesi, interi' : `Altri mesi, fino al ${months.day}`, colors: ['var(--muted-foreground)'] },
      ]
    : dayLegend;

  return (
    <Tile
      eyebrow="Andamento del mese"
      aside={
        // On a tablet the pill stands beside the eyebrow: its 44px targets eat into the head's own margins, so THE tile
        // still ends above the fold at 1024 (e2e/cashflow.tablet.spec.ts).
        <div className="sm:max-desktop:-my-1.5">
          <SegmentedPill size="sm"
            options={[
              { value: 'giorno', label: 'Giorno per giorno' },
              { value: 'mesi', label: 'Mesi a confronto', ...(monthsOff ? { unavailable: { reason: monthsOff } } : {}) },
            ]}
            value={months ? 'mesi' : 'giorno'}
            onChange={onViewChange}
            layoutId="andamento-vista"
            ariaLabel="Vista del riquadro"
            semantics="radio"
          />
        </div>
      }
      reading={shownReading}
      {...(collapse ? { collapse } : { id })}
      asideWhenClosed={asideWhenClosed}
      className={className}
    >
      {!months && (
        <div className="mt-3">
          <SegmentedPill size="sm"
            options={trend.comparisons.map((comparison) => ({
              value: comparison.id,
              label: comparison.label,
              ...(comparison.available ? {} : { unavailable: { reason: comparison.reason ?? 'Non disponibile' } }),
            }))}
            // No comparison drawn = nothing selected (the pill's own rule for a value no option matches).
            value={(chosen?.id ?? '') as TrendComparisonId}
            onChange={onChoose}
            layoutId="andamento-confronto"
            ariaLabel="Confronta con"
            semantics="radio"
          />
        </div>
      )}

      {/* The plot is the element that stretches: absolute inside a flex-1 box (Evoluzione's way), up to 640px at
          1440 (CF10): beside a taller mosaic the legend stays under the plot and the rest of the tile is blank.
          «Mesi a confronto» has no second pill: on a phone its plot takes that room, so the switch moves little. */}
      <div className={cn('relative mt-3 flex-1 desktop:min-h-[190px] desktop:max-h-[640px]', months ? 'max-desktop:min-h-[208px]' : 'max-desktop:min-h-[160px]')}>
        <div className="absolute inset-0">
          {months ? (
            <MesiAConfrontoChart comparison={months} readingText={narrativeToText(shownReading)} fallback={<div className="h-full w-full" aria-hidden="true" />} />
          ) : (
            <AndamentoChart
              trend={trend}
              chosen={chosen}
              comparisonColor={comparisonColor}
              cap={cap}
              ariaLabel={`Spesa cumulata di ${monthName.toLowerCase()} ${trend.year}, giorno per giorno. ${narrativeToText(reading)}`}
              fallback={<div className="h-full w-full" aria-hidden="true" />}
            />
          )}
        </div>
      </div>

      {excludedLine && <p className="mt-2 text-xs text-muted-foreground">{excludedLine}</p>}
      {legend.length > 0 && <SeriesLegend items={legend} className="mt-2.5" />}
    </Tile>
  );
}
