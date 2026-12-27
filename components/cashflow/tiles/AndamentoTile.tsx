'use client';

import { useRef, useState } from 'react';
import type { Narrative } from '@/lib/utils/narrative';
import { narrativeToText } from '@/lib/utils/narrative';
import { monthsViewUnavailableReason, type SpendingTrend, type TrendComparison, type TrendComparisonId, type TrendView } from '@/lib/utils/spendingTrend';
import { MONTH_NAMES } from '@/lib/constants/months';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { SeriesLegend, type SeriesLegendItem } from '@/components/ui/series-legend';
import { Tile, type TileCollapse } from '@/components/ui/tile';
import { lazyComponent } from '@/components/ui/lazy-component';
import { Button } from '@/components/ui/button';
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/ui/drawer';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useMediaQuery } from '@/lib/hooks/useMediaQuery';
import { DESKTOP_QUERY } from '@/lib/hooks/useCompactLayout';
import type { TrendMonthChoice } from '@/lib/utils/trendMonths';
import { cn } from '@/lib/utils';

/** Each plot, and the window of the months, is a chunk of its own: Tracciamento's first load carries none. Module level, never in a render. */
const AndamentoChart = lazyComponent(() => import('@/components/cashflow/tiles/AndamentoChart').then((m) => m.AndamentoChart));
const MesiAConfrontoChart = lazyComponent(() => import('@/components/cashflow/tiles/MesiAConfrontoChart').then((m) => m.MesiAConfrontoChart));
const ScegliMesi = lazyComponent(() => import('@/components/cashflow/tiles/ScegliMesi').then((m) => m.ScegliMesi));

export interface MonthChoiceProps {
  /** `describeTrendMonths`: how many months, and who left out which. */
  line: string;
  months: readonly TrendMonthChoice[];
  onToggle: (month: TrendMonthChoice) => void;
  /** null when there is no choice of the reader's to undo. */
  onReset: (() => void) | null;
  /** Why nothing can be chosen (demo, settings not read); null when it can. */
  disabledReason: string | null;
}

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
  /** The months behind the mean, and how the reader changes them (D-CF43); null while the mean is off. */
  monthChoice: MonthChoiceProps | null;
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
export function AndamentoTile({ trend, chosen, onChoose, view, onViewChange, reading, monthsReading, id, collapse, asideWhenClosed, className, cap = null, monthChoice }: AndamentoTileProps) {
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
    // The legend's copy of TREND_ACTUAL_LABEL: importing it would pull the lazy chart into the first load.
    ...(trend.actualCurve ? [{ label: 'Con le spese fuori dal budget', colors: ['var(--hero-series)'] }] : []),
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
        <div className="mt-3 sm:max-desktop:mt-1">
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
          Its floor there is 180px: with the row of «Scegli i mesi», 190 made the tile stretch a short mosaic (D-TL2).
          «Mesi a confronto» has no second pill: on a phone its plot takes that room, so the switch moves little. */}
      <div className={cn('relative mt-3 flex-1 sm:max-desktop:mt-1 desktop:min-h-[180px] desktop:max-h-[640px]', months ? 'max-sm:min-h-[224px] sm:max-desktop:min-h-[216px]' : 'max-desktop:min-h-[160px]')}>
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

      {/* The line and its button; from `sm:` the legend stands under the line, beside the 44px button, so the row costs
          no height of its own. */}
      <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 sm:max-desktop:mt-0">
        {monthChoice && (
          <>
            <p className="text-xs text-muted-foreground">{monthChoice.line}</p>
            <div className="sm:row-span-2">
              <MonthChoiceButton {...monthChoice} />
            </div>
          </>
        )}
        {legend.length > 0 && <SeriesLegend items={legend} className="col-span-2 mt-2 sm:col-span-1 sm:mt-1" />}
      </div>
    </Tile>
  );
}

/** «Scegli i mesi»: the window opens beside its button at 1440, from the bottom below `desktop:` (D-CF43). */
function MonthChoiceButton({ line, months, onToggle, onReset, disabledReason }: MonthChoiceProps) {
  const [open, setOpen] = useState(false);
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const button = (
    <Button
      ref={buttonRef}
      variant="outline"
      className="h-11 rounded-full px-3 text-[12px] desktop:h-8"
      disabled={disabledReason !== null}
      title={disabledReason ?? undefined}
      aria-label={disabledReason ? `Scegli i mesi — ${disabledReason}` : undefined}
      aria-haspopup="dialog"
      // The chunk leaves before the click lands, so the window opens drawn.
      onPointerEnter={() => void ScegliMesi.preload().catch(() => {})}
      {...(desktop ? {} : { onClick: () => setOpen(true) })}
    >
      Scegli i mesi
    </Button>
  );
  const body = (
    <ScegliMesi
      months={months}
      line={line}
      onToggle={onToggle}
      onReset={onReset}
      onDone={() => setOpen(false)}
      fallback={({ failed, retry }) =>
        failed ? (
          <Button variant="outline" onClick={retry}>
            Non si è aperta: riprova
          </Button>
        ) : (
          <div className="h-60" aria-hidden="true" />
        )
      }
    />
  );

  if (desktop) {
    return (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>{button}</PopoverTrigger>
        <PopoverContent className="w-[372px]" aria-label="Mesi nella media">
          <p className="mb-0.5 text-sm font-semibold">Mesi nella media</p>
          {body}
        </PopoverContent>
      </Popover>
    );
  }
  return (
    <>
      {button}
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerContent
          className="max-h-[92dvh]"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            buttonRef.current?.focus();
          }}
        >
          <DrawerHeader className="pb-1 text-left">
            <DrawerTitle>Mesi nella media</DrawerTitle>
            <DrawerDescription className="sr-only">Scegli i mesi che contano nella media di Andamento del mese.</DrawerDescription>
          </DrawerHeader>
          <div className="overflow-y-auto px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{body}</div>
        </DrawerContent>
      </Drawer>
    </>
  );
}
