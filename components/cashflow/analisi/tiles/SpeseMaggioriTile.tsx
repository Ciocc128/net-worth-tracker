import type { Narrative } from '@/lib/utils/narrative';
import type { TopExpenseRow, TopExpenses } from '@/lib/utils/analisiSummary';
import { Tile, type TileCollapse } from '@/components/ui/tile';
import { RankedRows, type RankedRow } from '@/components/ui/ranked-rows';
import { useFillRows } from '@/lib/hooks/useFillRows';
import { BreathingRows } from '@/components/ui/breathing-rows';

const NO_EXTRA_ROWS: number[][] = [];

interface SpeseMaggioriTileProps {
  top: TopExpenses;
  reading: Narrative | null;
  /** A row opens the Scheda of its category (or subcategory). */
  onSelect: (row: TopExpenseRow) => void;
  /** The row below `desktop:` (`useMobileSections().collapse(id)`); `undefined` at 1440. */
  collapse?: TileCollapse;
  /** What the closed row says beside its eyebrow, in words (The Closed-Row Rule). */
  asideWhenClosed?: string;
  className?: string;
}

/**
 * «Quali sono le spese più grandi?» — the largest single rows of the period as ranked rows:
 * the category, the day and the subcategory as the caption, the amount, its share of the
 * period's spending. Only the top rows are carried, so the aside says «5 di 412».
 */
export function SpeseMaggioriTile({ top, reading, onSelect, collapse, asideWhenClosed, className }: SpeseMaggioriTileProps) {
  const byKey = new Map(top.rows.map((row) => [row.key, row]));
  const rows: RankedRow[] = top.rows.map((row) => ({ key: row.key, label: row.label, caption: row.caption, amount: row.amount, percentage: row.percentage }));
  // Another number of rows is another list: measured afresh, or a change of period would keep the room of the one before.
  const [boxRef, fill] = useFillRows(NO_EXTRA_ROWS, String(rows.length));

  return (
    <Tile
      eyebrow="Spese maggiori"
      collapse={collapse}
      asideWhenClosed={asideWhenClosed}
      aside={
        // A row keeps a TEXT aside beside its eyebrow (`Tile`): the same words there, without the mono spans.
        top.count > 0 && collapse ? (
          `${top.rows.length} di ${top.count}`
        ) : top.count > 0 ? (
          <span>
            <span className="font-mono tabular-nums">{top.rows.length}</span> di <span className="font-mono tabular-nums">{top.count}</span>
          </span>
        ) : undefined
      }
      reading={reading}
      className={className}
    >
      {rows.length === 0 ? (
        <p className="mt-3 text-[13px] text-muted-foreground">Nessuna spesa registrata nel periodo.</p>
      ) : (
        <div className="mt-2 flex flex-1 flex-col">
          <BreathingRows boxRef={boxRef} fill={fill} lines={rows.length}>
          <RankedRows
            rows={rows}
            color="var(--flow-out)"
            // 46% is the most a 4-column tile can give the label beside the bar's 40px floor, the amount
            // and the share; a long caption («30 set · Asilo nido · in calendario») wraps in RankedRows
            // rather than truncating, so the column never needs to grow past it (2026-09-14).
            labelClassName="w-[46%] min-w-[120px]"
            ariaLabel="Spese maggiori del periodo"
            onRowClick={(row) => {
              const source = byKey.get(row.key);
              if (source) onSelect(source);
            }}
          />
          </BreathingRows>
          <p className="mt-auto border-t border-border pt-3.5 text-[11px] text-muted-foreground">Quota sulle spese del periodo; una serie che si ripete conta una volta; una riga apre la scheda della voce.</p>
        </div>
      )}
    </Tile>
  );
}
