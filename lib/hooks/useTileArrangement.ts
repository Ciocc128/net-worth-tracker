'use client';

/**
 * Chooses, once per opening, which of a page's declared arrangements its grid takes (D-TL3,
 * doc/tile-senza-buchi/README.md § 4). The choice is an attribute on the grid, `data-arrangement="0|1"`,
 * read by the cells' own classes: no state, no re-render, and React never writes over it.
 *
 * It measures for real: every arrangement is applied and read un-stretched, inside one layout effect,
 * so nothing is painted before the choice. It runs when the page's data is `ready` at `desktop:` and
 * never again while the page is open: a row that opens lengthens the page, it does not move a tile.
 */

import { useLayoutEffect, useRef, type RefObject } from 'react';
import { useCompactLayout } from '@/lib/hooks/useCompactLayout';
import { pickArrangement, type MeasuredTile } from '@/lib/utils/tileFill';

/** The columns of an arrangement, by the `data-tile` of their cells. */
export type TileColumns = readonly (readonly string[])[];

export interface TileArrangementOptions {
  /** A module constant: the first is the page's usual one. */
  arrangements: readonly TileColumns[];
  /** The `data-tile`s whose rows can breathe. A module constant. */
  absorbing: readonly string[];
  /** Everything that decides a tile's height has been read (or failed). */
  ready: boolean;
}

function measure(grid: HTMLElement, name: string, absorbing: readonly string[]): MeasuredTile {
  const cell = grid.querySelector<HTMLElement>(`:scope > [data-tile="${name}"]`);
  const fill = cell?.querySelector<HTMLElement>('[data-fill-capacity]');
  return {
    height: cell?.getBoundingClientRect().height ?? 0,
    capacity: Number(fill?.dataset.fillCapacity ?? 0),
    absorbs: absorbing.includes(name),
  };
}

export function useTileArrangement({ arrangements, absorbing, ready }: TileArrangementOptions): RefObject<HTMLDivElement | null> {
  const gridRef = useRef<HTMLDivElement>(null);
  const chosen = useRef(false);
  const compact = useCompactLayout();

  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid || !ready || compact || chosen.current) return;
    const gap = parseFloat(getComputedStyle(grid).rowGap) || 0;
    grid.style.alignItems = 'start';
    const measured = arrangements.map((columns, index) => {
      grid.dataset.arrangement = String(index);
      return columns.map((names) => names.map((name) => measure(grid, name, absorbing)));
    });
    grid.style.alignItems = '';
    grid.dataset.arrangement = String(pickArrangement(measured, gap));
    chosen.current = true;
  }, [arrangements, absorbing, ready, compact]);

  return gridRef;
}
