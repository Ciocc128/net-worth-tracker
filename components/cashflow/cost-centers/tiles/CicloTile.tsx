'use client';

import type { Narrative } from '@/lib/utils/narrative';
import type { CenterMonthStack, CenterSummary } from '@/lib/utils/costCenterSummary';
import { formatDate } from '@/lib/utils/formatters';
import { toDate } from '@/lib/utils/dateHelpers';
import { cn } from '@/lib/utils';
import { Tile, TILE_SUB_EYEBROW_CLASS, type TileCollapse } from '@/components/ui/tile';
import { NarrativeText } from '@/components/ui/narrative-text';
import { CenterStackBars } from './CenterStackBars';

interface CicloTileProps {
  summary: CenterSummary;
  /** «attivo» / «fermo» / «archiviato» — the closed row's words too. */
  aside: string;
  reading: Narrative;
  footer: Narrative;
  /** The center's trailing months, drawn here at `desktop:` when Costo gives them up (`centerDetailLayout`, D-TL28). */
  months?: { stack: CenterMonthStack; caption: Narrative; palette: string[] };
  /** At `desktop:` the dates two by two instead of one per line; without `months` only. */
  twoColumns?: boolean;
  /** The row below `desktop:` (`useMobileSections().collapse(id)`); `undefined` at 1440. */
  collapse?: TileCollapse;
  className?: string;
}

const ONE_COLUMN_CLASS = 'desktop:flex-1 desktop:[&>div]:max-h-[45px] desktop:[&>div]:flex-1';
const TWO_COLUMNS_CLASS = 'desktop:mb-4 desktop:grid desktop:grid-cols-2 desktop:gap-x-6 desktop:divide-y-0 desktop:[&>div]:border-t desktop:[&>div]:border-border';
/** The dates on one line, label over value: the months take the width under them. */
const STRIP_CLASS =
  'desktop:mt-4 desktop:grid desktop:auto-cols-fr desktop:grid-flow-col desktop:gap-3.5 desktop:divide-y-0 desktop:[&>div]:flex-col desktop:[&>div]:items-start desktop:[&>div]:gap-1 desktop:[&>div]:py-0';

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd className="m-0 font-mono text-[13px] tabular-nums text-foreground">{value}</dd>
    </div>
  );
}

/**
 * «Il progetto è vivo?» — the dates that answer it: when the center was created, its
 * first and last expense, how many months carried a spend. The lifecycle itself (active,
 * dormant past 90 days, archived) is the reading; the actions that change it sit beside
 * the verdict, not here. At `desktop:` it also answers with the trailing months, when Costo is too short to hold them.
 */
export function CicloTile({ summary, aside, reading, footer, months, twoColumns = false, collapse, className }: CicloTileProps) {
  return (
    <Tile eyebrow="Ciclo di vita" aside={aside} reading={reading} collapse={collapse} asideWhenClosed={aside} className={className}>
      <dl className={cn('mt-2 flex flex-col divide-y divide-border', months ? STRIP_CLASS : twoColumns ? TWO_COLUMNS_CLASS : ONE_COLUMN_CLASS)}>
        <Row label="Creato" value={formatDate(toDate(summary.center.createdAt))} />
        {summary.firstDate && <Row label="Prima spesa" value={formatDate(summary.firstDate)} />}
        {summary.lastDate && <Row label="Ultima spesa" value={formatDate(summary.lastDate)} />}
        {summary.center.archivedAt && <Row label="Archiviato" value={formatDate(toDate(summary.center.archivedAt))} />}
        {summary.monthsSpan > 0 && <Row label="Mesi con spese" value={`${summary.monthsWithSpending} su ${summary.monthsSpan}`} />}
      </dl>
      {months && (
        <div className="hidden flex-1 flex-col pb-4 desktop:flex">
          <div className="mt-5 flex items-baseline justify-between gap-3">
            <p className={TILE_SUB_EYEBROW_CLASS}>Ultimi {months.stack.months.length} mesi</p>
            <NarrativeText segments={months.caption} className="text-[11px] text-muted-foreground" figureClassName="font-medium" />
          </div>
          <CenterStackBars stack={months.stack} palette={months.palette} legend={false} plotClassName="min-h-[104px]" className="mt-2.5 flex-1" />
        </div>
      )}
      <div className="mt-auto border-t border-border pt-3.5">
        <NarrativeText segments={footer} className="text-[11px] text-muted-foreground" figureClassName="font-medium" />
      </div>
    </Tile>
  );
}
