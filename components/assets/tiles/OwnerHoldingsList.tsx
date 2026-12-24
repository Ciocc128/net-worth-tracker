'use client';

import { dealOwnerHoldings, type OwnerHolding, type OwnershipRow } from '@/lib/utils/assetOwnership';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { useFillRows } from '@/lib/hooks/useFillRows';
import { BreathingRows } from '@/components/ui/breathing-rows';

/** px of a holding's line and of the closing line («3 asset», «e altri 2»), as drawn. */
const HOLDING_HEIGHT = 22;
const CLOSING_HEIGHT = 20;

interface OwnerHoldingsListProps {
  /** `summarizeOwnership(...).rows`. */
  rows: OwnershipRow[];
  /** `listOwnerHoldings`, on the same assets and members. */
  holdings: Map<string, OwnerHolding[]>;
}

/**
 * «Di chi è, e che cosa?» — Patrimonio's Intestatari at 1440 (D-TL24): one group per person, name · share · euro, and under
 * it the largest things they hold, as many as the taller neighbours leave room for; «e altri N» counts the rest. With no
 * room at all it is the name and «N asset», so the tile never asks for more height than that.
 */
export function OwnerHoldingsList({ rows, holdings }: OwnerHoldingsListProps) {
  const groups = rows.map((row) => ({ row, key: row.key, held: holdings.get(row.key) ?? [], count: holdings.get(row.key)?.length ?? 0 }));
  const deal = dealOwnerHoldings(groups);
  // A group's last holding takes the place of its closing line.
  const [boxRef, fill] = useFillRows([deal.map((entry) => (entry.last ? HOLDING_HEIGHT - CLOSING_HEIGHT : HOLDING_HEIGHT))], groups.map((group) => group.count).join('|'));
  const shown = new Map<string, number>();
  deal.slice(0, fill.counts[0]).forEach(({ key }) => shown.set(key, (shown.get(key) ?? 0) + 1));

  return (
    <div className="mt-2 hidden flex-1 flex-col desktop:flex">
      <BreathingRows boxRef={boxRef} fill={fill} lines={rows.length}>
        <ul className="flex flex-col divide-y divide-border" aria-label="Patrimonio per intestatario">
          {groups.map(({ row, held }) => {
            const listed = held.slice(0, shown.get(row.key) ?? 0);
            const left = held.length - listed.length;
            return (
              <li key={row.key} className="py-2">
                <div className="flex min-w-0 flex-1 flex-col">
                  <div className="flex items-baseline gap-3">
                    <span className="line-clamp-2 min-w-0 flex-1 break-words text-[13px] font-medium text-foreground">{row.label}</span>
                    <span className="w-[34px] shrink-0 text-right font-mono text-[11px] tabular-nums text-muted-foreground">{Math.round(Math.max(0, row.sharePct ?? 0))}%</span>
                    <span className="w-[84px] shrink-0 text-right font-mono text-[13px] font-medium tabular-nums text-foreground">{cachedFormatCurrencyEUR(row.value, true)}</span>
                  </div>
                  {listed.map((holding, i) => (
                    <div
                      key={holding.id}
                      data-fill-row=""
                      data-fill-replaces={i === held.length - 1 ? CLOSING_HEIGHT : undefined}
                      className="flex h-[22px] items-end gap-3 text-[12px] leading-[18px] text-muted-foreground"
                    >
                      <span className="min-w-0 flex-1 truncate" title={holding.name}>{holding.name}</span>
                      <span className="shrink-0 font-mono tabular-nums">{cachedFormatCurrencyEUR(holding.value, true)}</span>
                    </div>
                  ))}
                  {left > 0 && (
                    <span className="flex h-5 items-end text-[11px] leading-4 text-muted-foreground">{listed.length === 0 ? `${left} asset` : left === 1 ? 'e un altro' : `e altri ${left}`}</span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </BreathingRows>
    </div>
  );
}
