'use client';

/**
 * ESPOSIZIONE — «a cosa sono esposto davvero?»: five views (Titoli · Settori · Emittenti · Paesi ·
 * Valute) as ranked rows closed by the READ residual, one at a time (the toggle as the aside), a
 * coverage line above the list that names what the base doesn't cover and WHY, and — when a row
 * is opened — the instruments behind it, as a flat block under the list.
 *
 * This is the one tile of the page that owns its data. Every other tile reads the assets the page
 * already holds; the look-through comes from `/api/portfolio/exposure` (curated tables cascaded
 * with Yahoo Finance behind a 24h server cache, see `lib/server/portfolioExposureService.ts`), so
 * it is fetched here, on mount — the old collapsible waited for a click, but a tile is always
 * visible and its reading line needs the payload to say anything at all. The figures come from
 * `summarizeExposure` / `summarizeExposureCoverage` / `summarizeExposureHighlights`
 * (`allocazioneSummary.ts`), the words from `describeExposure` and its coverage/footer siblings
 * (`allocazioneNarrative.ts`): this file only renders.
 *
 * Five tabs stay one list with a view switch because the question is one — what am I really
 * exposed to — and each cut is an answer to it, not a tile of its own (the One-Tile-One-Question
 * Rule). Three views (Titoli/Settori/Paesi) measure NOTIONAL — leverage counts, the view switch's
 * base label says so via the coverage line; two (Emittenti/Valute) measure MARKET VALUE — leverage
 * does not multiply a currency or a counterparty exposure. The drill-down is a single block under
 * the list rather than a panel inside each row: one row was ever open at a time in the old card
 * too, and keeping the sources out of the rows leaves the ranked columns aligned. No sign colour
 * anywhere: an exposure is a share of a base, neither a gain nor a loss.
 */

import { useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { usePortfolioExposure } from '@/lib/hooks/usePortfolioExposure';
import { Skeleton } from '@/components/ui/skeleton';
import {
  summarizeExposure,
  summarizeExposureCoverage,
  summarizeExposureHighlights,
  type ExposureRow,
  type ExposureRowSource,
  type ExposureViewKey,
} from '@/lib/utils/allocazioneSummary';
import { describeExposure, describeExposureCoverage, describeExposureEmpty, describeExposureFooter } from '@/lib/utils/allocazioneNarrative';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { formatPercentage } from '@/lib/services/chartService';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Tile, TILE_SUB_EYEBROW_CLASS, type TileCollapse } from '@/components/ui/tile';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { RankedRows, type RankedRow } from '@/components/ui/ranked-rows';

interface EsposizioneTileProps {
  userId: string;
  /**
   * Whether the exposure may be read: below `desktop:` the page passes it only once the row has
   * been opened (`collapse.mounted`), so a closed Esposizione downloads nothing (2026-10-15).
   */
  enabled?: boolean;
  /** The row of the phone composition (The Closed-Row Rule); absent at 1440. */
  collapse?: TileCollapse;
  asideWhenClosed?: string;
  className?: string;
}

/** Rows the tile ranks; the rest folds into the residual so the shares still add up. */
const VISIBLE_ROWS = 6;

// Short labels because five options in a `SegmentedPill size="sm"` must fit at 390 without
// scrolling (the pill scrolls inside itself past the tile's width) — see doc/guide/convenzioni.md → Allocazione — Esposizione.
const VIEW_OPTIONS: ReadonlyArray<{ value: ExposureViewKey; label: string }> = [
  { value: 'holdings', label: 'Titoli' },
  { value: 'sectors', label: 'Settori' },
  { value: 'issuers', label: 'Emittenti' },
  { value: 'geography', label: 'Paesi' },
  { value: 'currency', label: 'Valute' },
];

/** Accessible name of the list, per view — spelled out in full for the screen reader. */
const LIST_LABELS: Record<ExposureViewKey, string> = {
  holdings: 'Titoli più pesanti',
  sectors: 'Settori',
  issuers: 'Emittenti degli strumenti',
  geography: 'Composizione geografica',
  currency: 'Composizione valutaria',
};

/**
 * The formula line is worth printing only when it says more than the amount: a weight of 1 is a
 * direct stock («100% di 6000 € = 6000 €» repeats the figure) and a missing base value is a v1
 * cached document that never stored it.
 */
function canRenderFormula(source: ExposureRowSource): source is ExposureRowSource & { weight: number; baseValue: number } {
  return (
    typeof source.weight === 'number' &&
    source.weight > 0 &&
    source.weight < 1 &&
    typeof source.baseValue === 'number' &&
    source.baseValue > 0
  );
}

/** Mirrors the geometry of a `RankedRows` row, so nothing shifts when the data lands. */
function SkeletonRow() {
  return (
    <div className="flex items-center gap-3 py-2">
      <Skeleton className="h-3 w-[128px] shrink-0" />
      <Skeleton className="h-[3px] flex-1 rounded-full" />
      <Skeleton className="h-3 w-[64px] shrink-0" />
      <Skeleton className="h-3 w-[34px] shrink-0" />
    </div>
  );
}

/**
 * The instruments behind one exposure: ticker, name, contribution, and the formula when it is
 * known. It mounts inside the tile's persistent live region (see the body), never as one itself:
 * a region created together with its content is not announced.
 */
function SourcesBlock({ row }: { row: ExposureRow }) {
  const count = row.sources.length;
  return (
    <div className="mt-3 border-t border-border pt-3">
      <p className={TILE_SUB_EYEBROW_CLASS}>
        {row.label} · {count} {count === 1 ? 'fonte' : 'fonti'}
      </p>
      <ul className="mt-1 flex flex-col divide-y divide-border" aria-label={`Fonti di ${row.label}`}>
        {row.sources.map((source, index) => (
          <li key={`${source.ticker}-${index}`} className="py-2 text-[12px]">
            <div className="flex items-baseline justify-between gap-3">
              <span className="flex min-w-0 items-baseline gap-1.5">
                <span className="shrink-0 font-medium text-foreground">{source.ticker}</span>
                <span className="min-w-0 truncate text-muted-foreground">{source.name}</span>
              </span>
              <span className="shrink-0 font-mono tabular-nums text-foreground">{cachedFormatCurrencyEUR(source.amount, true)}</span>
            </div>
            {canRenderFormula(source) && (
              <p className="mt-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                {formatPercentage(source.weight * 100, 2)} di {cachedFormatCurrencyEUR(source.baseValue, true)} ={' '}
                {cachedFormatCurrencyEUR(source.amount, true)}
              </p>
            )}
          </li>
        ))}
        {count > 1 && (
          <li className="flex items-baseline justify-between gap-3 py-2 text-[12px]">
            <span className="font-medium text-foreground">Totale {row.label}</span>
            <span className="shrink-0 font-mono font-semibold tabular-nums text-foreground">{cachedFormatCurrencyEUR(row.amount, true)}</span>
          </li>
        )}
      </ul>
    </div>
  );
}

export function EsposizioneTile({ userId, enabled = true, collapse, asideWhenClosed, className }: EsposizioneTileProps) {
  const [view, setView] = useState<ExposureViewKey>('holdings');
  const [activeKey, setActiveKey] = useState<string | null>(null);

  // Fetched on mount: the server answers from its 24h cache unless `refresh()` forces a recompute.
  const { data, isError, isFetching, refresh, refetch } = usePortfolioExposure(userId, enabled);
  const exposure = data?.exposure;
  const cached = data?.cached ?? false;
  // React Query keeps the last payload through a failed refresh, so "no data" and "error" are
  // two different states: a stale list beats an empty tile.
  const isLoading = !exposure && !isError;
  const isEmpty = !!exposure && exposure.allocatableAssets === 0;

  // The reading follows the VIEW: opening on the heaviest holding while the list ranks issuers
  // answered a question nobody asked — the only reading on the page that ignored its own state.
  const reading = useMemo(() => (exposure ? describeExposure(summarizeExposureHighlights(exposure), view) : null), [exposure, view]);
  const exposureView = useMemo(() => (exposure ? summarizeExposure(exposure, view, VISIBLE_ROWS) : null), [exposure, view]);
  const coverage = useMemo(() => (exposure ? summarizeExposureCoverage(exposure, view) : null), [exposure, view]);
  const rows = useMemo<RankedRow[]>(
    () =>
      (exposureView?.rows ?? []).map((row) => ({
        key: row.key,
        label: row.label,
        caption: row.caption,
        amount: row.amount,
        percentage: row.percentage,
      })),
    [exposureView],
  );
  const rowsByKey = useMemo(() => new Map((exposureView?.rows ?? []).map((row) => [row.key, row])), [exposureView]);

  // The open row must still be in the list AND have something to show; a key from another view
  // or a row without sources simply matches nothing.
  const activeRow = activeKey !== null ? (rowsByKey.get(activeKey) ?? null) : null;
  const openRow = activeRow && activeRow.sources.length > 0 ? activeRow : null;

  const handleViewChange = (next: ExposureViewKey) => {
    setView(next);
    setActiveKey(null);
  };

  // `RankedRows` takes one handler for every row: a row without sources is a dead end, so a click
  // on it changes nothing rather than opening an empty block.
  const handleRowClick = (row: RankedRow) => {
    const source = rowsByKey.get(row.key);
    if (!source || source.sources.length === 0) return;
    setActiveKey((current) => (current === row.key ? null : row.key));
  };

  const aside = !isEmpty && <SegmentedPill size="sm" semantics="radio" layoutId="exposure-view" options={VIEW_OPTIONS} value={view} onChange={handleViewChange} ariaLabel="Vista dell'esposizione" />;

  return (
    <Tile eyebrow="Esposizione" aside={aside} asideWhenClosed={asideWhenClosed} reading={reading} className={className} ariaLabel="Esposizione del portafoglio" collapse={collapse}>
      {isLoading && (
        <>
          <p className="mt-2 text-[13px] leading-[1.45] text-muted-foreground">Sto leggendo la composizione degli ETF…</p>
          <div className="mt-3 flex flex-col divide-y divide-border" aria-hidden="true">
            {Array.from({ length: 5 }).map((_, index) => (
              <SkeletonRow key={index} />
            ))}
          </div>
        </>
      )}

      {/* A failed «Aggiorna» over profiles already read keeps the list and adds this notice. As a row
          of the phone composition it is silent: the page's ONE live node for failed reads is
          `PageRest`'s announcement, and the row's red eyebrow says it (doc/guide/convenzioni.md § Accessibility). */}
      {isError && (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5" role={collapse ? undefined : 'alert'}>
          <p className="text-[13px] leading-[1.45] text-destructive">Errore nel caricamento dell&apos;esposizione.</p>
          <Button type="button" variant="outline" className="h-11 px-2.5 text-[11px] desktop:h-8" disabled={isFetching} onClick={() => refetch()}>
            Riprova
          </Button>
        </div>
      )}

      {isEmpty && <p className="mt-2 text-[13px] leading-[1.45] text-muted-foreground">Nessun ETF o azione da analizzare.</p>}

      {exposure && exposureView && !isEmpty && (
        <div className="mt-2">
          {/* The coverage line: what the view's base IS, how much of it is read, and — only when
              non-zero — the notApplicabile/nonLetta names. Replaces the old aside's blended
              "X asset su Y analizzati", which counted an asset as analysed even empty-handed. */}
          {coverage && <p className="mb-2 text-[12px] leading-[1.5] text-muted-foreground">{describeExposureCoverage(coverage)}</p>}
          {rows.length === 0 ? (
            <p className="mt-1 text-[13px] leading-[1.45] text-muted-foreground">{describeExposureEmpty(view)}</p>
          ) : (
            <RankedRows
              rows={rows}
              color="var(--exposure-bar)"
              remainders={exposureView.remainder ? [exposureView.remainder] : null}
              onRowClick={handleRowClick}
              activeKey={openRow?.key ?? null}
              ariaLabel={LIST_LABELS[view]}
              labelClassName="min-w-[128px]"
            />
          )}
          {/* The live region is rendered with the list, before any row is opened, so a screen
              reader is already watching it when the sources land; an `aria-live` on the block
              itself would be inserted together with its content and announce nothing. */}
          <div aria-live="polite">{openRow && <SourcesBlock row={openRow} />}</div>
        </div>
      )}

      <div className="mt-auto flex items-center justify-between gap-3 border-t border-border pt-3.5 text-[11px] leading-[1.5] text-muted-foreground">
        <p>
          {describeExposureFooter(exposure?.computedAt ?? null, exposure?.oldestProfileAsOf ?? null)}
          {cached ? ' Dalla cache.' : ''}
        </p>
        <Button
          type="button"
          variant="ghost"
          className="h-11 shrink-0 px-2 text-[11px] desktop:h-8"
          aria-label="Aggiorna l'esposizione"
          disabled={isFetching}
          onClick={() => refresh()}
        >
          <RefreshCw className={cn('size-3', isFetching && 'animate-spin')} aria-hidden="true" />
          Aggiorna
        </Button>
      </div>
    </Tile>
  );
}
