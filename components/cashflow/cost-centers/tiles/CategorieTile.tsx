'use client';

import type { Narrative } from '@/lib/utils/narrative';
import type { CostCenterCategorySlice } from '@/types/costCenters';
import { Tile, type TileCollapse } from '@/components/ui/tile';
import { breathingRows } from '@/components/ui/breathing-rows';
import { NarrativeText } from '@/components/ui/narrative-text';
import { RankedRows } from '@/components/ui/ranked-rows';

interface CategorieTileProps {
  /** Sorted by the pure layer; the «Altro» tail slice, when present, is the last one. */
  slices: CostCenterCategorySlice[];
  reading: Narrative;
  footer: Narrative;
  /** The center's own colour — the bars take it, as the list's swatch and the hero's bars do. */
  color: string;
  /** The row below `desktop:` (`useMobileSections().collapse(id)`); `undefined` at 1440. */
  collapse?: TileCollapse;
  /** What the closed row says beside its eyebrow («in totale»). */
  asideWhenClosed?: string;
  className?: string;
}

const OTHER_KEY = 'Altro';

/**
 * «Di cosa è fatto il costo?» — the center's spending by category as ranked rows: label,
 * 3px bar (rank), mono amount, share; the «Altro» tail closes the list as the residual so
 * the shares visibly add up (The Narrative Honesty Rule).
 */
export function CategorieTile({ slices, reading, footer, color, collapse, asideWhenClosed, className }: CategorieTileProps) {
  const named = slices.filter((slice) => slice.key !== OTHER_KEY);
  const other = slices.find((slice) => slice.key === OTHER_KEY);

  return (
    <Tile eyebrow="Per categoria" aside="in totale" reading={reading} collapse={collapse} asideWhenClosed={asideWhenClosed} className={className}>
      {named.length > 0 && (
        <div className="mt-2 flex flex-1 flex-col [&_li>div]:w-full">
          {breathingRows(<RankedRows
            rows={named.map((slice) => ({ key: slice.key, label: slice.categoryName, amount: slice.total, percentage: slice.pct * 100 }))}
            color={color}
            remainders={other ? [{ label: other.categoryName, amount: other.total, percentage: other.pct * 100 }] : null}
          />, slices.length)}
        </div>
      )}
      <div className="mt-auto border-t border-border pt-3.5">
        <NarrativeText segments={footer} className="text-[11px] text-muted-foreground" figureClassName="font-medium" />
      </div>
    </Tile>
  );
}
