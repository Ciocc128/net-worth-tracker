'use client';

/**
 * DELTA — «di quanto cambia?»: every figure of the plan as one row — before → after on the
 * right, the signed change under it — in two blocks, the FIRE plan and, when an age is saved in
 * Coast FIRE, the Coast plan. The rows come formatted from `buildDeltaRows` (words), the sign
 * from the direction that is good for that row: a year later is a loss, a lower FIRE number a
 * gain, a bigger Coast gap a loss. An unchanged row says «invariato», muted — never a «+0 €».
 *
 * Only the rows that change are shown (FEAT FIRE 2026-10-05, `buildDeltaView`): the others are one
 * closing line, and when nothing moves the tile is one sentence. The order never reshuffles, the
 * rows only disappear. For a job loss of today the decomposed hit sits under the rows (`effect`).
 *
 * At `desktop:` the blocks run in balanced columns (TB3, doc/tile-senza-buchi/README.md § 5): two under the chart, three
 * on the whole row. A block is never cut, except the FIRE list when there is no
 * `effect` to fill the third column, between two rows.
 */

import type { ReactNode } from 'react';
import type { Narrative } from '@/lib/utils/narrative';
import { DELTA_NOTHING_MOVES, type DeltaRow, type DeltaView } from '@/lib/utils/whatIfNarrative';
import { cn } from '@/lib/utils';
import { Tile, TILE_SUB_EYEBROW_CLASS, type TileCollapse } from '@/components/ui/tile';
import { NarrativeText } from '@/components/ui/narrative-text';

interface DeltaTileProps {
  /** `describeDelta(summary)`. */
  reading: Narrative;
  view: DeltaView;
  /** The Coast target age, for the block's label. */
  coastRetirementAge: number | null;
  /** `describeDeltaFooter(hasCoast)`. */
  footer: Narrative;
  /** The job-loss decomposition, when there is one. */
  effect?: ReactNode;
  /** The row of the phone composition (The Closed-Row Rule); absent at 1440. */
  collapse?: TileCollapse;
  asideWhenClosed?: string;
  className?: string;
}

function RowList({ rows, ariaLabel }: { rows: DeltaRow[]; ariaLabel: string }) {
  return (
    <ul className="mt-1 flex flex-col divide-y divide-border desktop:block" aria-label={ariaLabel}>
      {/* The label keeps its line; when the values need the room («Raggiunto → Raggiunto» in a
          3-column tile) they drop to a second line, right-aligned, instead of splitting the label
          in three (the Per classe row's rule). */}
      {rows.map((row) => (
        <li key={row.key} className="flex break-inside-avoid flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2">
          <span className="min-w-0 text-[13px] text-muted-foreground">{row.label}</span>
          <span className="ml-auto flex shrink-0 flex-col items-end">
            <span className="font-mono text-[13px] tabular-nums">
              <span className="text-muted-foreground">{row.before}</span>
              <span className="mx-1 text-muted-foreground/50" aria-hidden="true">
                →
              </span>
              <span className="sr-only">diventa</span>
              <span className="font-semibold text-foreground">{row.after}</span>
            </span>
            {row.change && (
              <span
                className={cn(
                  'font-mono text-[11px] tabular-nums',
                  row.sign === 'positive' && 'text-positive',
                  row.sign === 'negative' && 'text-destructive',
                  !row.sign && 'text-muted-foreground',
                )}
              >
                {row.change}
              </span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function DeltaTile({ reading, view, coastRetirementAge, footer, effect, collapse, asideWhenClosed, className }: DeltaTileProps) {
  if (view.nothingMoves) {
    return <Tile eyebrow="Delta" aside="prima → dopo" asideWhenClosed={asideWhenClosed} reading={DELTA_NOTHING_MOVES} ariaLabel="Delta dell'evento" className={className} collapse={collapse}>{null}</Tile>;
  }
  return (
    <Tile eyebrow="Delta" aside="prima → dopo" asideWhenClosed={asideWhenClosed} reading={reading} ariaLabel="Delta dell'evento" className={className} collapse={collapse}>
      <div className="mt-3.5 desktop:columns-[340px] desktop:gap-8">
        {view.fire.length > 0 && (
          <div className={effect ? 'break-inside-avoid' : undefined}>
            <p className={cn(TILE_SUB_EYEBROW_CLASS, 'break-after-avoid')}>FIRE</p>
            <RowList rows={view.fire} ariaLabel="Prima e dopo per il FIRE" />
          </div>
        )}

        {view.coast && (
          <div className={cn('break-inside-avoid', view.fire.length > 0 && 'mt-4')}>
            <p className={TILE_SUB_EYEBROW_CLASS}>Coast FIRE{coastRetirementAge !== null && ` · a ${coastRetirementAge} anni`}</p>
            <RowList rows={view.coast} ariaLabel="Prima e dopo per il Coast FIRE" />
          </div>
        )}

        {view.unchangedLine && <p className="mt-3 break-inside-avoid text-[12px] leading-[1.45] text-muted-foreground">{view.unchangedLine}</p>}

        {effect && <div className="break-inside-avoid">{effect}</div>}
      </div>

      <div className="mt-auto desktop:pt-3.5">
        <NarrativeText segments={footer} className="border-t border-border pt-3.5 text-[11px] leading-[1.45] text-muted-foreground" />
      </div>
    </Tile>
  );
}
