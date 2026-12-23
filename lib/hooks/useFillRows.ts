'use client';

/**
 * How many extra rows a tile's lists draw in the room it was given (D-TL2, doc/tile-senza-buchi/README.md
 * § 7.1). The rows are ordinary rows, marked `data-fill-row`; what keeps them from making the tile taller
 * is the CREDIT, an empty last box whose negative margin takes back their height. So the tile always asks for the
 * height it has without them, the room is what the neighbours leave, and it is followed both ways, up and
 * down, with no loop.
 *
 * A chart takes the room the same way, after the rows (§ 4, step 2): its list is of equal steps (`growSteps`), and the
 * element that grew says by how much in `data-fill-grow`, so the pixels count as extra, not as its own height.
 *
 * What is left under one row's height goes to the content, whose rows breathe (`contentStyle`).
 */

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { planFill } from '@/lib/utils/tileFill';

const MAX_REREADS = 4;

/** The heights of the marked rows as drawn, by the id in `data-fill-row`; a row not drawn yet is absent. */
export type DrawnHeights = Readonly<Record<string, number>>;
const NONE_DRAWN: DrawnHeights = {};

export interface FillRows {
  /** On the box's first child, which holds everything, the extra rows included. */
  contentStyle: CSSProperties;
  /** On its second and last child, an empty `div`. */
  creditStyle: CSSProperties;
  /** Per list, how many of its rows are drawn. */
  counts: number[];
  /** What the rows with an id took when they were drawn. */
  drawn: DrawnHeights;
  /** px the neighbours leave, rows and steps included; null until the box is measured with the current `measureKey`. */
  room: number | null;
}

/**
 * `lists`: per list, in the order they take the room, the height of each row (`planFill`); a function of the room when
 * what a list may take depends on it, and of the rows already drawn when a height is only an estimate (a name that may
 * wrap): the row carries its id in `data-fill-row`, and from its first draw the plan counts what it really takes.
 *
 * `measureKey` names the layout the caller reads `room` in: a new key measures again in the commit that brings it, and
 * until then `room` is null. A choice made once on `room` (the page's arrangement) needs it, or it would be made on the
 * measure of the layout before.
 */
export function useFillRows(lists: number[][] | ((room: number, drawn: DrawnHeights) => number[][]), measureKey = ''): [boxRef: (node: HTMLElement | null) => void, fill: FillRows] {
  const [measured, setMeasured] = useState<{ key: string; room: number; drawn: DrawnHeights } | null>(null);
  const room = measured?.room ?? 0;
  const drawn = measured?.drawn ?? NONE_DRAWN;
  // The words around the rows can wrap differently with one row more: past a few readings of the SAME box only a
  // smaller room is believed, so a count that would swing between two values settles on the lower one.
  const settled = useRef({ height: -1, room: 0, reads: 0 });
  // Of one width: names wrap differently at another.
  const heights = useRef<{ width: number; drawn: DrawnHeights }>({ width: -1, drawn: NONE_DRAWN });
  const observer = useRef<ResizeObserver | null>(null);

  const boxRef = useCallback((box: HTMLElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    const content = box?.firstElementChild;
    if (!box || !(content instanceof HTMLElement)) return;
    settled.current = { height: -1, room: 0, reads: 0 };
    const read = () => {
      // The content's own height, without the share of the room it is drawn with. Same task, never painted.
      const grow = content.style.flexGrow;
      content.style.flexGrow = '0';
      const natural = content.getBoundingClientRect().height;
      // A row on its way out (`popLayout`) is still in the DOM, out of the flow: it takes no height.
      const rows = Array.from(content.querySelectorAll<HTMLElement>('[data-fill-row]')).filter((row) => getComputedStyle(row).position !== 'absolute');
      const width = Math.round(box.getBoundingClientRect().width);
      const known: Record<string, number> = heights.current.width === width ? { ...heights.current.drawn } : {};
      rows.forEach((row) => {
        if (row.dataset.fillRow) known[row.dataset.fillRow] = row.getBoundingClientRect().height;
      });
      heights.current = { width, drawn: sameHeights(known, heights.current.drawn) ? heights.current.drawn : known };
      const nextDrawn = heights.current.drawn;
      // A row that takes the place of a shorter one (a list's «Altre N») counts for what it adds to it.
      const extra = rows.reduce((sum, row) => sum + row.getBoundingClientRect().height - Number(row.dataset.fillReplaces ?? 0), 0)
        + Array.from(content.querySelectorAll<HTMLElement>('[data-fill-grow]')).reduce((sum, el) => sum + Number(el.dataset.fillGrow), 0);
      content.style.flexGrow = grow;
      const height = Math.round(box.getBoundingClientRect().height);
      const next = Math.max(0, Math.round((height - natural + extra) * 2) / 2);
      const last = settled.current;
      if (height !== last.height) settled.current = { height, room: next, reads: 0 };
      else if (next !== last.room) {
        if (last.reads >= MAX_REREADS && next > last.room) return;
        settled.current = { height, room: next, reads: last.reads + 1 };
      }
      setMeasured((current) => (current?.key === measureKey && current.room === next && current.drawn === nextDrawn ? current : { key: measureKey, room: next, drawn: nextDrawn }));
    };
    read();
    observer.current = new ResizeObserver(read);
    observer.current.observe(box);
    observer.current.observe(content);
  }, [measureKey]);
  useEffect(() => () => observer.current?.disconnect(), []);

  const { counts, taken } = planFill(room, typeof lists === 'function' ? lists(room, drawn) : lists);
  // A pair, for the reason `useElementWidth` gives. `boxRef` goes on the box that takes the tile's free height
  // (`flex flex-1 flex-col`).
  return [boxRef, {
    counts,
    drawn,
    room: measured?.key === measureKey ? room : null,
    // A sum of grow factors under 1 hands out only that share of the free space: the part no row took.
    contentStyle: { flexGrow: room > taken ? (room - taken) / room : 0, flexShrink: 0, flexBasis: 'auto' },
    creditStyle: { flex: 'none', marginTop: -taken },
  }];
}

function sameHeights(a: DrawnHeights, b: DrawnHeights): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}
