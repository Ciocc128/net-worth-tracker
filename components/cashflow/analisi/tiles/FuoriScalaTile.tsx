import { DESKTOP_QUERY } from '@/lib/hooks/useCompactLayout';
import { useFillRows } from '@/lib/hooks/useFillRows';
import { useMediaQuery } from '@/lib/hooks/useMediaQuery';
import type { Narrative } from '@/lib/utils/narrative';
import type { SpendingAnomaly } from '@/lib/utils/cashflowComposition';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { formatPercentage } from '@/lib/services/chartService';
import { articleForPercent } from '@/lib/utils/patrimonioNarrative';
import { breathingShare } from '@/lib/utils/tileFill';
import { cn } from '@/lib/utils';
import { Tile, type TileCollapse } from '@/components/ui/tile';

interface FuoriScalaTileProps {
  anomalies: SpendingAnomaly[];
  /**
   * The categories not flagged, from the closest to its threshold: the first is the tile's reference when nothing is
   * flagged (D-AS10), the others fill the room beside a taller Spese maggiori (D-TL2).
   */
  nearest: SpendingAnomaly[];
  /** The month the anomalies were measured on («agosto 2026») — the tile's own window, named. */
  monthLabel: string;
  reading: Narrative;
  /** Whether the page's period IS this month; when not, the footer says the window is the tile's own. */
  followsPeriod: boolean;
  /**
   * Receives the whole anomaly, not just a name: two same-named categories of different types
   * produce two distinct rows that must lead to two distinct Schede.
   */
  onSelect: (anomaly: SpendingAnomaly) => void;
  /** The row below `desktop:` (`useMobileSections().collapse(id)`); `undefined` at 1440. */
  collapse?: TileCollapse;
  /** What the closed row says beside its eyebrow, in words (The Closed-Row Rule). */
  asideWhenClosed?: string;
  className?: string;
}

/** At `desktop:`, the px `useFillRows` counts with: a row, the hairline over every row but the first, the title over the extra ones. */
const ROW_HEIGHT = 35.5;
const HAIRLINE = 1;
const TITLE_HEIGHT = 20.5;
const LIST_CLASS = 'flex flex-col divide-y divide-border';

function CategoryRow({ row, flagged = false, onSelect }: { row: SpendingAnomaly; flagged?: boolean; onSelect: (row: SpendingAnomaly) => void }) {
  const percent = formatPercentage(Math.abs(row.deltaPercent), 0);
  // On its average as printed: «0%», with no sign.
  const sign = Math.round(row.deltaPercent) === 0 ? '' : row.deltaPercent > 0 ? '+' : '−';
  const [average, current] = [cachedFormatCurrencyEUR(row.referenceAverage, true), cachedFormatCurrencyEUR(row.currentTotal, true)];
  return (
    <button
      type="button"
      onClick={() => onSelect(row)}
      aria-label={`${row.categoryLabel}, ${flagged ? `${articleForPercent(row.deltaPercent, 0)}${percent} sopra la` : `${sign}${percent} sulla`} media: da ${average} a ${current}`}
      className="flex min-h-[44px] w-full items-center gap-2.5 py-2 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset desktop:-mx-2 desktop:min-h-0 desktop:w-[calc(100%+16px)] desktop:rounded-md desktop:px-2"
    >
      <span className="min-w-0 flex-1 truncate text-[13px] text-foreground">{row.categoryLabel}</span>
      <span className={cn('shrink-0 font-mono text-[13px] tabular-nums', flagged ? 'font-semibold text-destructive' : 'text-foreground')}>
        {sign}
        {percent}
      </span>
      <span className="shrink-0 whitespace-nowrap text-right font-mono text-[11px] tabular-nums text-muted-foreground">
        {average} → {current}
      </span>
    </button>
  );
}

/**
 * «Cosa è fuori scala questo mese?» — the spending categories that ran hot against their own
 * six-month average, as rows a click opens. The tile is measured on ONE month whatever the
 * period is (an Off-Axis tile): the aside names it, and the page omits the tile when no month
 * can be meant (a past year without a month, the history).
 *
 * At `desktop:` it ends on Spese maggiori's line: under the flagged rows, the categories closest to their threshold,
 * labelled as references, as many as the room holds (TB4, doc/tile-senza-buchi/README.md § 5).
 */
export function FuoriScalaTile({ anomalies, nearest, monthLabel, reading, followsPeriod, onSelect, collapse, asideWhenClosed, className }: FuoriScalaTileProps) {
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  // Nothing flagged: the first reference is the tile's own row at every width, not an extra one.
  const own = anomalies.length === 0 ? Math.min(1, nearest.length) : 0;
  const [fillBoxRef, fill] = useFillRows(
    [isDesktop ? nearest.slice(own).map((_, i) => ROW_HEIGHT + (i === 0 && own === 0 ? TITLE_HEIGHT : HAIRLINE)) : []],
    // Another month is another list: measured afresh, or it would keep the room of the one before.
    `${isDesktop}|${monthLabel}|${anomalies.length}|${nearest.length}`,
  );
  const references = nearest.slice(0, own + fill.counts[0]);
  // What no row took goes to the rows and the title, 8px each: the content grows by that and no more.
  const lines = anomalies.length + references.length + (references.length > 0 ? 1 : 0);
  const { flexGrow } = fill.contentStyle;
  const contentStyle = { ...fill.contentStyle, flexGrow: Number(flexGrow) * breathingShare((fill.room ?? 0) * Number(flexGrow), lines) };

  return (
    <Tile eyebrow="Fuori scala" aside={monthLabel} collapse={collapse} asideWhenClosed={asideWhenClosed} reading={reading} className={className}>
      <div ref={fillBoxRef} className="flex flex-1 flex-col">
        <div style={contentStyle} className="flex flex-col">
          {anomalies.length > 0 && (
            <ul style={{ flex: `${anomalies.length} 0 auto` }} className={cn(LIST_CLASS, 'mt-2')} aria-label={`Categorie fuori scala, ${monthLabel}`}>
              {anomalies.map((anomaly) => (
                <li key={anomaly.key} className="flex flex-auto items-center">
                  <CategoryRow row={anomaly} flagged onSelect={onSelect} />
                </li>
              ))}
            </ul>
          )}
          {references.length > 0 && (
            <>
              <p
                data-fill-row={own === 0 ? '' : undefined}
                className={cn('flex flex-auto items-end text-[11px] text-muted-foreground', own === 0 ? 'pt-1' : 'pb-1 pt-3')}
              >
                {references.length === 1 ? 'La più vicina alla soglia' : 'Le più vicine alla soglia'}
              </p>
              <ul style={{ flex: `${references.length} 0 auto` }} className={LIST_CLASS} aria-label={`Categorie più vicine alla soglia, ${monthLabel}`}>
                {references.map((row, i) => (
                  <li key={row.key} data-fill-row={i >= own ? '' : undefined} className="flex flex-auto items-center">
                    <CategoryRow row={row} onSelect={onSelect} />
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <div style={fill.creditStyle} data-fill-credit="" aria-hidden="true" />
      </div>
      <p className="mt-auto border-t border-border pt-3.5 text-[11px] text-muted-foreground">
        Media dei 6 mesi precedenti → mese. Sopra la media di oltre il 25% e di 50 €{anomalies.length > 0 ? '; una riga apre la scheda' : ''}.
        {!followsPeriod && <> Misurato su {monthLabel}, non sul periodo scelto.</>}
      </p>
    </Tile>
  );
}
