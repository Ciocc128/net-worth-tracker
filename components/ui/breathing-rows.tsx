'use client';

import type { CSSProperties, ReactNode } from 'react';
import { useFillRows, type FillRows } from '@/lib/hooks/useFillRows';
import { breathingShare } from '@/lib/utils/tileFill';

/** The content's style when what no row took goes to `lines` rows, up to 8px each (D-TL5): it grows by that and no more. */
export function breathingStyle(fill: FillRows, lines: number): CSSProperties {
  const grow = Number(fill.contentStyle.flexGrow);
  return { ...fill.contentStyle, flexGrow: grow * breathingShare((fill.room ?? 0) * grow, lines) };
}

/**
 * The box of a list (`RankedRows`, or a `div` of rows) whose rows breathe in what a taller neighbour leaves its tile, after the extra rows the
 * caller drew there. Past that the list has run out of rows, and the rest stays blank above the footer (D-TL9). Below
 * `desktop:` a tile is never stretched.
 */
export function BreathingRows({ boxRef, fill, lines, children }: { boxRef: (node: HTMLElement | null) => void; fill: FillRows; lines: number; children: ReactNode }) {
  return (
    <div ref={boxRef} className="flex flex-1 flex-col">
      <div
        style={breathingStyle(fill, lines)}
        className="flex flex-col [&>div]:flex-1 [&>div>*]:flex-auto [&>ul]:flex-1 [&>ul>li]:flex [&>ul>li]:flex-auto [&>ul>li]:items-center"
      >
        {children}
      </div>
      <div style={fill.creditStyle} data-fill-credit="" aria-hidden="true" />
    </div>
  );
}

/** What a tile shared with a page that never stretches it takes as a prop, so only the page that does loads the measuring. */
export type WrapRows = (rows: ReactNode, lines: number) => ReactNode;

const NO_EXTRA_ROWS: number[][] = [[]];

function BreathingList({ lines, children }: { lines: number; children: ReactNode }) {
  const [boxRef, fill] = useFillRows(NO_EXTRA_ROWS, String(lines));
  return <BreathingRows boxRef={boxRef} fill={fill} lines={lines}>{children}</BreathingRows>;
}

/** `WrapRows` for a list that has no more rows to show: its own breathe. */
export const breathingRows: WrapRows = (rows, lines) => <BreathingList lines={lines}>{rows}</BreathingList>;
