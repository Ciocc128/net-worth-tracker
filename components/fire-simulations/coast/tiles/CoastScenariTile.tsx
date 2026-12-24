'use client';

/**
 * SCENARI — «e se il mercato rende diversamente?»: Bear · Base · Bull as rows, each with its
 * real return as a caption — and the two parameters it is the difference of, as the Calcolatore
 * prints them — and its own Coast number today, with the progress and the gap (or the surplus)
 * under it. The base row is set semibold: it is the scenario the verdict and the Traguardo run on.
 *
 * The swatch takes the same colour the projection gives that series (`SCENARIO_COLOR`, theme
 * tokens defaulting to slots 5 / 1 / 2), so a row and its line share a hue on every
 * theme. The old page had the same numbers as three peer cards; inside a tile they are rows, so
 * the three Coast numbers read as one comparison.
 *
 * A caption is a fact, so it takes the full muted ink: `text-muted-foreground/70` measured
 * 2,60:1 in light on these rows (2026-09-23). The footer is ONE line, the method behind «Come si
 * calcola».
 */

import type { Narrative } from '@/lib/utils/narrative';
import type { CoastScenarioRow } from '@/lib/utils/coastFireView';
import { SCENARIO_COLOR } from '@/lib/constants/scenarioColors';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { formatPercentage } from '@/lib/services/chartService';
import { cn } from '@/lib/utils';
import { Tile, type TileCollapse } from '@/components/ui/tile';
import { NarrativeSegments } from '@/components/ui/narrative-text';
import { TileMethodNote } from '@/components/ui/tile-method-note';

interface CoastScenariTileProps {
  /** `describeCoastScenarios(rows)`. */
  reading: Narrative;
  rows: CoastScenarioRow[];
  /** The one line that stays on the tile. */
  footer: Narrative;
  /** The method, one paragraph per entry, behind «Come si calcola». */
  method: readonly string[];
  /** The row of the phone composition (The Closed-Row Rule); absent at 1440. */
  collapse?: TileCollapse;
  asideWhenClosed?: string;
  /** Rows at `desktop:` too: the tile shares its line with a short Afflussi. */
  stacked?: boolean;
  className?: string;
}


const formatRate = (value: number) => `${value.toLocaleString('it-IT', { useGrouping: 'always', maximumFractionDigits: 2 })}%`;
const compact = (value: number) => cachedFormatCurrencyEUR(Math.round(value), true);

export function CoastScenariTile({ reading, rows, footer, method, collapse, asideWhenClosed, stacked = false, className }: CoastScenariTileProps) {

  return (
    <Tile eyebrow="Scenari" aside="rendimento reale" asideWhenClosed={asideWhenClosed} reading={reading} ariaLabel="Scenari Coast FIRE" className={className} collapse={collapse}>
      <ul className={cn('mt-2.5 flex flex-col divide-y divide-border', !stacked && 'desktop:grid desktop:grid-cols-3 desktop:gap-x-10 desktop:divide-y-0')} aria-label="Numero Coast FIRE per scenario">
        {rows.map((row) => {
          const isBase = row.key === 'base';
          return (
            <li key={row.key} className="flex items-center justify-between gap-3 py-2">
              <span className="flex min-w-0 items-center gap-2.5">
                <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ background: SCENARIO_COLOR[row.key] }} aria-hidden="true" />
                <span className="min-w-0">
                  <span className={cn('block text-[13px] text-foreground', isBase && 'font-semibold')}>{row.label}</span>
                  <span className="block font-mono text-[11px] tabular-nums text-muted-foreground">
                    {formatRate(row.realReturnRate)} reale · {formatRate(row.growthRate)} − {formatRate(row.inflationRate)}
                  </span>
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span className={cn('block font-mono text-[14px] tabular-nums text-foreground', isBase && 'font-semibold')}>{compact(row.coastNumberToday)}</span>
                <span className="block font-mono text-[11px] tabular-nums text-muted-foreground">
                  {formatPercentage(row.progressPct, 1)} · {row.reached ? `superato di ${compact(row.surplus)}` : `mancano ${compact(row.gap)}`}
                </span>
              </span>
            </li>
          );
        })}
      </ul>

      <TileMethodNote subject="Scenari Coast FIRE" summary={<NarrativeSegments segments={footer} figureClassName="font-medium" />}>
        {method.map((paragraph) => (
          <span key={paragraph}>{paragraph}</span>
        ))}
      </TileMethodNote>
    </Tile>
  );
}
