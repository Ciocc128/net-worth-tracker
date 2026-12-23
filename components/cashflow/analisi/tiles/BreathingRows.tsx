import type { CSSProperties, ReactNode } from 'react';
import type { FillRows } from '@/lib/hooks/useFillRows';
import { breathingShare } from '@/lib/utils/tileFill';

/** The content's style when what no row took goes to `lines` rows, up to 8px each (D-TL5): it grows by that and no more. */
export function breathingStyle(fill: FillRows, lines: number): CSSProperties {
  const grow = Number(fill.contentStyle.flexGrow);
  return { ...fill.contentStyle, flexGrow: grow * breathingShare((fill.room ?? 0) * grow, lines) };
}

/**
 * The box of a `RankedRows` list whose rows breathe in what a taller neighbour leaves its tile, after the extra rows the
 * caller drew there. Past that the list has run out of rows, and the rest stays blank above the footer (D-TL9). Below
 * `desktop:` a tile is never stretched.
 */
export function BreathingRows({ boxRef, fill, lines, children }: { boxRef: (node: HTMLElement | null) => void; fill: FillRows; lines: number; children: ReactNode }) {
  return (
    <div ref={boxRef} className="flex flex-1 flex-col">
      <div
        style={breathingStyle(fill, lines)}
        className="flex flex-col [&>ul]:flex-1 [&>ul>li]:flex [&>ul>li]:flex-auto [&>ul>li]:items-center"
      >
        {children}
      </div>
      <div style={fill.creditStyle} data-fill-credit="" aria-hidden="true" />
    </div>
  );
}
