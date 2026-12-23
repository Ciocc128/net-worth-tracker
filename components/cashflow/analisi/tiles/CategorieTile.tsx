'use client';

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { Narrative } from '@/lib/utils/narrative';
import type { CategorySlice } from '@/lib/utils/cashflowComposition';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { cn } from '@/lib/utils';
import { Tile, TILE_FOOTER_ACTION_CLASS, type TileCollapse } from '@/components/ui/tile';
import { RankedRows } from '@/components/ui/ranked-rows';
import { DESKTOP_QUERY } from '@/lib/hooks/useCompactLayout';
import { useFillRows } from '@/lib/hooks/useFillRows';
import { useMediaQuery } from '@/lib/hooks/useMediaQuery';
import { BreathingRows } from './BreathingRows';

/** Rows shown before «Mostra tutte» takes over — enough for the shape, not a whole taxonomy. At `desktop:` the room beside a taller neighbour shows more. */
const VISIBLE_ROWS = 8;
/** px of a row with its hairline at `desktop:`, a name on one line; one that wraps is counted as drawn. */
const ROW_HEIGHT = 36.5;
/** Under this many rows the tile is stretched by its grid row and shows the comparison total (N7). */
const SHORT_LIST_ROWS = 3;

interface CategorieTileProps {
  eyebrow: string;
  kind: 'expenses' | 'income';
  /** The whole composition, ranked, keyed by category id. */
  slices: CategorySlice[];
  total: number;
  reading: Narrative | null;
  /** The category focused elsewhere on the page (`aria-current` on its row). */
  activeKey: string | null;
  onSelect: (slice: CategorySlice) => void;
  emptyCopy: string;
  /** N7 (UM5a): the same total in the comparison period, shown under a short list; null when there is none to compare. */
  reference?: { label: string; amount: number } | null;
  labelClassName?: string;
  /** The row below `desktop:` (`useMobileSections().collapse(id)`); `undefined` at 1440. */
  collapse?: TileCollapse;
  /** What the closed row says beside its eyebrow, in words (The Closed-Row Rule). */
  asideWhenClosed?: string;
  className?: string;
}

/**
 * «Dove vanno / da dove arrivano i soldi?» — the FULL composition of the period (Analisi is
 * where Tracciamento's «Tutte le categorie» link lands), as ranked rows a click opens. The
 * first eight rows show by default and the rest fold into a residual row, so the tile keeps
 * the grid's rhythm and the list still visibly adds up to its total. At `desktop:` a tile shorter than its neighbour
 * shows more of them before its rows breathe (D-TL2).
 */
export function CategorieTile({ eyebrow, kind, slices, total, reading, activeKey, onSelect, emptyCopy, reference = null, labelClassName, collapse, asideWhenClosed, className }: CategorieTileProps) {
  const [showAll, setShowAll] = useState(false);
  const bySliceKey = new Map(slices.map((slice) => [slice.key, slice]));

  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  // Past the eight, all but the last: that one takes the place of the residual row, so it costs no room.
  const extras = isDesktop ? slices.slice(VISIBLE_ROWS, -1) : [];
  const [boxRef, fill] = useFillRows(
    (_room, drawn) => [extras.map((slice) => drawn[slice.key] ?? ROW_HEIGHT)],
    // Another list is measured afresh, or a change of period would keep the room of the one before.
    `${isDesktop}|${showAll}|${slices.length}`,
  );
  const filled = fill.counts[0];
  const fold = isDesktop && filled === extras.length ? Math.max(VISIBLE_ROWS, slices.length) : VISIBLE_ROWS + filled;

  // A focused category beyond the fold stays visible: the row the reader clicked must not vanish.
  const activeHidden = activeKey !== null && slices.findIndex((slice) => slice.key === activeKey) >= fold;
  const expanded = showAll || activeHidden;
  const visible = expanded ? slices : slices.slice(0, fold);
  const hidden = expanded ? [] : slices.slice(fold);
  const hiddenAmount = hidden.reduce((sum, slice) => sum + slice.value, 0);
  const hiddenLabel = hidden.length === 1 ? "Un'altra categoria" : `Altre ${hidden.length} categorie`;

  return (
    <Tile
      eyebrow={eyebrow}
      collapse={collapse}
      asideWhenClosed={asideWhenClosed}
      // A row keeps a TEXT aside beside its eyebrow (`Tile`), open; closed it says words, never this amount.
      aside={collapse ? cachedFormatCurrencyEUR(total, true) : <span className="font-mono tabular-nums">{cachedFormatCurrencyEUR(total, true)}</span>}
      reading={reading}
      className={className}
    >
      {slices.length === 0 ? (
        <p className="mt-3 text-[13px] text-muted-foreground">{emptyCopy}</p>
      ) : (
        <div className="mt-2 flex flex-1 flex-col">
          <BreathingRows boxRef={boxRef} fill={fill} lines={visible.length + (hidden.length > 0 ? 1 : 0)}>
          <RankedRows
            rows={visible.map((slice, i) => ({ fill: i >= VISIBLE_ROWS && i < VISIBLE_ROWS + filled, key: slice.key, label: slice.name, amount: slice.value, percentage: slice.percentage }))}
            color={kind === 'income' ? 'var(--flow-in)' : 'var(--flow-out)'}
            labelClassName={labelClassName}
            ariaLabel={eyebrow}
            activeKey={activeKey}
            onRowClick={(row) => {
              const slice = bySliceKey.get(row.key);
              if (slice) onSelect(slice);
            }}
            remainders={
              hidden.length > 0
                ? [{ label: hiddenLabel, amount: hiddenAmount, percentage: total > 0 ? (hiddenAmount / total) * 100 : 0 }]
                : null
            }
          />
          </BreathingRows>
          {slices.length < SHORT_LIST_ROWS && reference && reference.amount > 0 && (
            <p className="mt-3 text-[11px] text-muted-foreground">
              Nello stesso periodo, {reference.label}: <span className="font-mono tabular-nums text-foreground">{cachedFormatCurrencyEUR(reference.amount, true)}</span>
            </p>
          )}
          <div className="mt-auto flex items-center justify-between gap-3 border-t border-border pt-3.5 text-[11px] text-muted-foreground">
            <span>Una riga apre la scheda della categoria.</span>
            {slices.length > VISIBLE_ROWS && !activeHidden && (
              <button
                type="button"
                onClick={() => setShowAll((value) => !value)}
                aria-expanded={expanded}
                // Every row fits: nothing to open. It keeps its place, or the footer's height would change the room.
                className={cn(TILE_FOOTER_ACTION_CLASS, 'shrink-0 gap-1 hover:text-muted-foreground', !expanded && hidden.length === 0 && 'invisible')}
              >
                {expanded ? 'Mostra meno' : `Mostra tutte (${slices.length})`}
                <ChevronDown className={cn('h-3 w-3 transition-transform', expanded && 'rotate-180')} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}
    </Tile>
  );
}
