import type { ReactNode } from 'react';
import { useFillRows } from '@/lib/hooks/useFillRows';
import { breathingShare } from '@/lib/utils/tileFill';

const NO_EXTRA_ROWS: number[][] = [];

/**
 * A `RankedRows` list whose rows share what a taller neighbour leaves its tile, up to 8px each (D-TL5). Past that the
 * list has run out of rows, and the rest stays blank above the footer (D-TL9). Below `desktop:` a tile is never stretched.
 */
export function BreathingRows({ rows, children }: { rows: number; children: ReactNode }) {
  // Another number of rows is another list: measured afresh, or a change of period would keep the room of the one before.
  const [boxRef, { room }] = useFillRows(NO_EXTRA_ROWS, String(rows));
  return (
    <div ref={boxRef} className="flex flex-1 flex-col">
      <div
        style={{ flex: `${breathingShare(room ?? 0, rows)} 0 auto` }}
        className="flex flex-col [&>ul]:flex-1 [&>ul>li]:flex [&>ul>li]:flex-auto [&>ul>li]:items-center"
      >
        {children}
      </div>
    </div>
  );
}
