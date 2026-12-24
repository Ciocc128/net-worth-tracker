'use client';

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { Narrative } from '@/lib/utils/narrative';
import type { CostCenterSubCategorySlice } from '@/types/costCenters';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { formatPercentage } from '@/lib/services/chartService';
import { cn } from '@/lib/utils';
import { Tile, type TileCollapse } from '@/components/ui/tile';
import { breathingRows } from '@/components/ui/breathing-rows';
import { NarrativeText } from '@/components/ui/narrative-text';

interface SottocategorieTileProps {
  slices: CostCenterSubCategorySlice[];
  /** Rows drawn at `desktop:` before «Mostra tutte» (`centerDetailLayout`); below it every row is. */
  desktopRows: number;
  excludedKeys: ReadonlySet<string>;
  /** The total over the rows still included — the base of every share shown. */
  netTotal: number;
  /** «1 esclusa»; null while nothing is excluded. */
  aside: Narrative | null;
  reading: Narrative;
  footer: Narrative;
  color: string;
  onToggle: (key: string) => void;
  onReset: () => void;
  /** The row below `desktop:` (`useMobileSections().collapse(id)`); `undefined` at 1440. */
  collapse?: TileCollapse;
  /** What the closed row says beside its eyebrow («in totale», «2 escluse»). */
  asideWhenClosed?: string;
  className?: string;
}

/**
 * «Quanto costa al netto di X?» — one level under the categories, every subcategory a
 * toggle row: pressing it excludes the row from a net total the reading names. The lens is
 * session-only and lives in this tile alone; the hero, the budget and the other tiles keep
 * the real spend (the footer says so). Rows stay operable when excluded, so they keep their
 * contrast: the line-through carries the state, never an opacity.
 */
export function SottocategorieTile({ slices, desktopRows, excludedKeys, netTotal, aside, reading, footer, color, onToggle, onReset, collapse, asideWhenClosed, className }: SottocategorieTileProps) {
  const [expanded, setExpanded] = useState(false);
  const shortened = slices.length > desktopRows;
  const visibleRows = expanded ? slices.length : desktopRows;
  const hasMultipleCategories = new Set(slices.map((slice) => slice.categoryName)).size > 1;
  const maxIncluded = Math.max(...slices.filter((slice) => !excludedKeys.has(slice.key)).map((slice) => slice.total), 0);

  return (
    <Tile
      eyebrow="Per sottocategoria"
      // A string while nothing is excluded, so a closed-or-open row keeps it beside the eyebrow;
      // with the lens on it carries a control («Reimposta»), which a row moves into its panel.
      aside={
        aside ? (
          <span className="flex items-center gap-1.5">
            <NarrativeText segments={aside} figureClassName="font-medium" />
            <span aria-hidden="true">·</span>
            <button type="button" onClick={onReset} className="-my-3 px-1 py-3 text-foreground underline underline-offset-2 hover:no-underline">
              Reimposta
            </button>
          </span>
        ) : (
          'in totale'
        )
      }
      reading={reading}
      collapse={collapse}
      asideWhenClosed={asideWhenClosed}
      className={className}
    >
      {breathingRows(
        <ul className="mt-2 flex flex-col divide-y divide-border">
          {slices.map((slice, index) => {
            const excluded = excludedKeys.has(slice.key);
            const share = !excluded && netTotal > 0 ? (slice.total / netTotal) * 100 : null;
            return (
              <li key={slice.key} className={cn(index >= visibleRows && 'desktop:!hidden')}>
                <button
                  type="button"
                  // Pressed = the row COUNTS. It was `aria-pressed={excluded}`, so a screen reader
                  // heard «premuto» on the very rows the user had taken out of the total.
                  aria-pressed={!excluded}
                  onClick={() => onToggle(slice.key)}
                  className={cn(
                    'flex min-h-[44px] w-full items-center gap-3 py-2 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset desktop:-mx-2 desktop:w-[calc(100%+16px)] desktop:rounded-md desktop:px-2',
                    hasMultipleCategories && 'desktop:py-1',
                    excluded && 'text-muted-foreground',
                  )}
                >
                  <span className="sr-only">Conta nel totale: </span>
                  <span className="flex w-[150px] shrink-0 flex-col desktop:w-[170px]">
                    <span className={cn('truncate text-[13px]', excluded ? 'line-through' : 'text-foreground')}>{slice.subCategoryName}</span>
                    {hasMultipleCategories && <span className="truncate text-[11px] text-muted-foreground">{slice.categoryName}</span>}
                  </span>
                  <span className="h-[3px] min-w-[40px] flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                    {!excluded && <span className="block h-full rounded-full" style={{ width: `${maxIncluded > 0 ? (slice.total / maxIncluded) * 100 : 0}%`, background: color }} />}
                  </span>
                  <span className={cn('w-[64px] shrink-0 text-right font-mono text-[13px] tabular-nums', excluded ? 'line-through' : 'text-foreground')}>
                    {cachedFormatCurrencyEUR(slice.total, true)}
                  </span>
                  <span className="w-[34px] shrink-0 text-right font-mono text-[11px] tabular-nums text-muted-foreground">
                    {share === null ? '—' : formatPercentage(share, 0)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>,
        visibleRows,
      )}
      {shortened && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((open) => !open)}
          className={cn(
            'hidden min-h-[44px] w-full items-center justify-center gap-1.5 text-[13px] text-foreground transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset desktop:flex',
            // Closed, the last row drawn still has the line that parts it from the hidden ones.
            expanded && 'border-t border-border',
          )}
        >
          {expanded ? 'Mostra meno' : `Mostra tutte (${slices.length})`}
          <ChevronDown className={cn('h-3.5 w-3.5 text-muted-foreground', expanded && 'rotate-180')} aria-hidden="true" />
        </button>
      )}
      <div className="mt-auto border-t border-border pt-3.5">
        <NarrativeText segments={footer} className="text-[11px] text-muted-foreground" figureClassName="font-medium" />
      </div>
    </Tile>
  );
}
