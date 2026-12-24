'use client';

import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useScrollsVertically } from '@/lib/hooks/useScrollsVertically';
import type { Asset } from '@/types/assets';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { MONTH_NAMES } from '@/lib/constants/months';
import { describeMonthTrades, monthWithPrepositionA } from '@/lib/utils/patrimonioNarrative';
import type { MonthTradeRow, MonthTradesSummary } from '@/lib/utils/patrimonioSummary';
import { getItalyMonthYear } from '@/lib/utils/dateHelpers';
import { getAssetDisplayTicker } from '@/lib/utils/assetDisplay';
import { useActionColors } from '@/lib/hooks/useActionColors';
import { ActionChip } from '@/components/allocation/ActionChip';
import { Tile, TILE_FOOTER_ACTION_CLASS, type TileCollapse } from '@/components/ui/tile';

/** Rows shown by default; beyond these the footer expands to the whole month in place. */
const MAX_ROWS = 5;
/** The rows the hero's height holds at 1440 (TB6): five under the label of the earlier ones, one more where there is no label (an empty month, or six trades and more). */
const FILL_ROWS = 5;
/** px of a row at 1440: 36 asked, 32 to 44 drawn (D-TL5), so the list ends at the footer without scrolling for a few px. */
const FILL_ROW_CLASS = 'desktop:max-h-[44px] desktop:min-h-[32px] desktop:flex-[1_1_36px] desktop:py-0';

const NO_ROWS: MonthTradeRow[] = [];

const DAY_MONTH = new Intl.DateTimeFormat('it-IT', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Rome' });

interface MovimentiTileProps {
  summary: MonthTradesSummary;
  /** Current calendar month, 1-12 — the tile's scope. */
  month: number;
  /** Whether the trade ledger exists for this account (the migration has run). */
  ledgerReady: boolean;
  /** The ledger is still being fetched: say so instead of "Nessuna operazione". */
  loading?: boolean;
  assetsById: Map<string, Asset>;
  /** The trades before the month, newest first (`listEarlierTrades`): the reference rows of a month with few of its own (D-AS10, D-TL2). */
  earlier?: MonthTradeRow[];
  /** A row opens the instrument's movements (AssetMovementsDialog). */
  onOpenMovements: (asset: Asset) => void;
  /** The row below `desktop:` (`useMobileSections().collapse(id)`); `undefined` at 1440. */
  collapse?: TileCollapse;
  /** What the closed row says beside its eyebrow, in words (The Closed-Row Rule). */
  asideWhenClosed?: string;
  /**
   * At 1440 the cell is as tall as the hero beside it (R4, D-RU17): the rows take the height that is
   * left and scroll inside, the footer stays. Off with the hero absent (the overview unread).
   */
  scrollBody?: boolean;
  className?: string;
}

/**
 * "Cosa ho mosso questo mese?" — the month's buys and sells from the trade ledger, newest
 * first, and the net money that went into the portfolio. Adjustments and migration baselines
 * are not trades and never appear (see summarizeMonthTrades).
 */
export function MovimentiTile({ summary, month, ledgerReady, loading = false, assetsById, earlier = NO_ROWS, onOpenMovements, collapse, asideWhenClosed, scrollBody = false, className }: MovimentiTileProps) {
  // The month's trades, the latest five by default — the footer expands to all of them in place.
  const [showAll, setShowAll] = useState(false);
  const actionColors = useActionColors();
  // At 1440, beside the hero, the rows the month leaves free go to the trades before it; elsewhere an empty month shows
  // three of the month before, and a month with trades shows its own alone.
  const fills = scrollBody && !collapse;
  const latest = fills ? FILL_ROWS + 1 : MAX_ROWS;
  const rows = showAll ? summary.rows : summary.rows.slice(0, latest);
  const previousMonth = ((month + 10) % 12) + 1;
  const reference = !ledgerReady || loading || showAll
    ? NO_ROWS
    : fills
      ? earlier.slice(0, summary.count === 0 ? FILL_ROWS + 1 : Math.max(0, FILL_ROWS - summary.count))
      : summary.count === 0
        ? earlier.filter((row) => getItalyMonthYear(row.date).month === previousMonth).slice(0, 3)
        : NO_ROWS;
  const [bodyRef, bodyScrolls] = useScrollsVertically<HTMLDivElement>(`${rows.length}:${reference.length}:${summary.count}`);
  const bodyClass = cn('flex flex-col divide-y divide-border', scrollBody && 'desktop:min-h-0 desktop:flex-1 desktop:overflow-y-auto desktop:overscroll-contain lime-quiet-scroll');
  const bodyScrollProps = bodyScrolls ? { tabIndex: 0, role: 'region', 'aria-label': 'Operazioni del mese, elenco scorrevole' } : {};
  const monthName = MONTH_NAMES[month - 1].toLowerCase();
  const operations = summary.count === 1 ? 'operazione' : 'operazioni';

  const renderRow = (row: MonthTradeRow) => {
    const asset = assetsById.get(row.assetId);
        const isBuy = row.type === 'buy';
        return (
          <button
            key={row.id}
            type="button"
            onClick={() => asset && onOpenMovements(asset)}
            disabled={!asset}
            className={cn(
              '-mx-2 flex items-center gap-2.5 rounded-md px-2 py-2 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:hover:bg-transparent',
              fills && FILL_ROW_CLASS,
            )}
            aria-label={`${DAY_MONTH.format(row.date)}, ${asset ? getAssetDisplayTicker(asset) : 'strumento eliminato'}, ${isBuy ? 'acquisto' : 'vendita'}, ${cachedFormatCurrencyEUR(row.amountEur)}`}
          >
            <span className="w-[38px] shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
              {DAY_MONTH.format(row.date)}
            </span>
            <span className="min-w-0 flex-1 truncate text-[13px] text-foreground">
              {asset ? getAssetDisplayTicker(asset) : <span className="text-muted-foreground">Strumento eliminato</span>}
            </span>
            {/* The same chip Allocazione gives a trade: an action, not a gain or a loss. */}
            <ActionChip action={isBuy ? 'COMPRA' : 'VENDI'} color={isBuy ? actionColors.COMPRA : actionColors.VENDI} />

            <span className="w-[84px] shrink-0 text-right font-mono text-[13px] tabular-nums text-foreground">
              {cachedFormatCurrencyEUR(row.amountEur)}
            </span>
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          </button>
        );
  };

  const allPrevious = reference.every((row) => getItalyMonthYear(row.date).month === previousMonth);
  const referenceLabel = allPrevious
    ? `${summary.count === 0 ? 'Gli ultimi, di' : 'Prima, a'} ${MONTH_NAMES[previousMonth - 1].toLowerCase()}`
    : 'Le ultime, prima di questo mese';

  return (
    <Tile
      eyebrow="Operazioni del mese"
      collapse={collapse}
      asideWhenClosed={asideWhenClosed}
      aside={
        // A row keeps a TEXT aside beside its eyebrow (`Tile`): the same words there, without the mono span.
        collapse ? (
          ledgerReady ? `${monthName} · ${summary.count} ${operations}` : monthName
        ) : ledgerReady ? (
          <span>
            {monthName} · <span className="font-mono tabular-nums">{summary.count}</span> {operations}
          </span>
        ) : (
          monthName
        )
      }
      reading={ledgerReady && !loading ? describeMonthTrades(summary.bought, summary.sold, month) : null}
      className={className}
    >
      {!ledgerReady ? (
        <p className="mt-3 text-[13px] text-muted-foreground">Il registro delle operazioni non è ancora attivo.</p>
      ) : loading ? (
        <p className="mt-3 text-[13px] text-muted-foreground">Lettura del registro…</p>
      ) : rows.length > 0 ? (
        <div ref={bodyRef} className={cn('mt-2.5', bodyClass)} {...bodyScrollProps}>
          {rows.map(renderRow)}
          {reference.length > 0 && <p className="pb-1 pt-3 text-[11px] text-muted-foreground">{referenceLabel}</p>}
          {reference.map(renderRow)}
        </div>
      ) : reference.length > 0 ? (
        <div className={cn('mt-3', scrollBody && 'desktop:flex desktop:min-h-0 desktop:flex-1 desktop:flex-col')}>
          <p className="text-[11px] text-muted-foreground">{referenceLabel}</p>
          <div ref={bodyRef} className={cn('mt-1', bodyClass)} {...bodyScrollProps}>{reference.map(renderRow)}</div>
        </div>
      ) : null}
      {ledgerReady && !loading && summary.count > 0 && (
        <p className="mt-auto border-t border-border pt-3.5 text-[11px] text-muted-foreground">
          Netto{' '}
          <span className="font-mono tabular-nums text-foreground">
            {summary.net >= 0 ? '+' : '−'}
            {cachedFormatCurrencyEUR(Math.abs(summary.net), true)}
          </span>{' '}
          {summary.net >= 0 ? 'investiti' : 'disinvestiti'} {monthWithPrepositionA(month)}
          {summary.count > latest && (
            <>
              {' · '}
              {showAll ? `tutte le ${summary.count}` : `qui le ultime ${latest} di ${summary.count}`}
              {' · '}
              <button
                type="button"
                onClick={() => setShowAll((v) => !v)}
                aria-expanded={showAll}
                className={TILE_FOOTER_ACTION_CLASS}
              >
                {showAll ? `Mostra le ultime ${latest}` : 'Mostra tutte'}
              </button>
            </>
          )}
        </p>
      )}
    </Tile>
  );
}
