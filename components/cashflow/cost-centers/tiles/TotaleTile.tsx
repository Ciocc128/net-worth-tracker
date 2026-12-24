'use client';

import type { Narrative } from '@/lib/utils/narrative';
import type { CenterMonthStack, CostCentersSummary } from '@/lib/utils/costCenterSummary';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { cn } from '@/lib/utils';
import { resolveHeroValueClass } from '@/components/dashboard/overview/PatrimonioTile';
import { Tile, TILE_SUB_EYEBROW_CLASS } from '@/components/ui/tile';
import { NarrativeText } from '@/components/ui/narrative-text';
import { CenterStackBars } from './CenterStackBars';

interface TotaleTileProps {
  /** THE tile's anchor (`cdc-totale`): open at every width, never a row (The First-Screen Rule). */
  id?: string;
  summary: CostCentersSummary;
  stack: CenterMonthStack;
  /** The caption beside the bars' sub-eyebrow («per centro · agosto in corso»). */
  stackCaption: Narrative;
  aside: Narrative;
  reading: Narrative;
  /** «2025, intero» — last year's KPI caption. */
  lastYearCaption: Narrative;
  /** The archived centers the total leaves out; null when there are none. */
  footer: Narrative | null;
  palette: string[];
  /** A row of its own at `desktop:` (D-TL20): the figures on the left, the months on the right. */
  wide?: boolean;
  className?: string;
}

const WIDE_CLASS = 'desktop:grid desktop:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] desktop:gap-x-10';

const KPI_VALUE_CLASS = 'font-mono text-[22px] font-bold leading-none tracking-[0.01em] tabular-nums text-foreground';

function Kpi({ label, value, caption }: { label: string; value: string; caption: Narrative }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <p className={TILE_SUB_EYEBROW_CLASS}>{label}</p>
      <p className={KPI_VALUE_CLASS}>{value}</p>
      <NarrativeText segments={caption} className="text-[11px] text-muted-foreground" figureClassName="font-medium" />
    </div>
  );
}

/**
 * «Quanto mi costano i progetti?» in figures — the dominant tile of the list: the lifetime
 * cost of the active centers (the hero), three windows that name themselves (this year, last
 * year, the trailing twelve months' average), the trailing months stacked by center (the
 * element that stretches when the tile spans two rows), and the archived centers the total
 * leaves out as the footer. Every figure is the `CostCentersSummary`'s; the tile computes nothing.
 */
export function TotaleTile({ id, summary, stack, stackCaption, aside, reading, lastYearCaption, footer, palette, wide = false, className }: TotaleTileProps) {
  return (
    <Tile id={id} eyebrow="Totale" aside={<NarrativeText segments={aside} figureClassName="font-medium" />} reading={reading} className={className} ariaLabel="Totale dei centri di costo">
      <div className={cn('flex flex-1 flex-col', wide && WIDE_CLASS)}>
      <div className="max-desktop:contents">
      <div className="mt-4 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <p className={resolveHeroValueClass(summary.total)}>{cachedFormatCurrencyEUR(summary.total, true)}</p>
        <p className="text-[13px] text-muted-foreground">
          in <span className="font-mono tabular-nums text-foreground">{summary.count}</span> {summary.count === 1 ? 'movimento' : 'movimenti'}
        </p>
      </div>

      <div className="mt-5 grid grid-cols-3 gap-3.5">
        <Kpi label="Quest'anno" value={cachedFormatCurrencyEUR(summary.ytd, true)} caption={[{ text: 'da gennaio' }]} />
        <Kpi label="Anno scorso" value={cachedFormatCurrencyEUR(summary.lastYear, true)} caption={lastYearCaption} />
        <Kpi
          // NOT «Al mese»: the detail's «Al mese» divides a center's WHOLE cost by the months
          // since its first expense; this one is the trailing year over twelve. Two magnitudes
          // under one label read as one figure that changed between two screens.
          label="Media 12 mesi"
          value={cachedFormatCurrencyEUR(summary.trailingAverage, true)}
          caption={[{ text: 'al mese, ultimi ' }, { text: '12', mono: true }]}
        />
      </div>

      </div>
      <div className="flex flex-1 flex-col">
      <div className={cn('mt-5 flex items-baseline justify-between gap-3', wide && 'desktop:mt-4')}>
        <p className={TILE_SUB_EYEBROW_CLASS}>Ultimi {stack.months.length} mesi</p>
        <NarrativeText segments={stackCaption} className="text-[11px] text-muted-foreground" figureClassName="font-medium" />
      </div>
      <CenterStackBars stack={stack} palette={palette} className="mt-2.5 flex-1" />
      </div>
      </div>

      {footer && (
        <div className={cn('mt-auto border-t border-border pt-3.5', wide && 'desktop:mt-3.5')}>
          <NarrativeText segments={footer} className="text-[11px] text-muted-foreground" figureClassName="font-medium" />
        </div>
      )}
    </Tile>
  );
}
