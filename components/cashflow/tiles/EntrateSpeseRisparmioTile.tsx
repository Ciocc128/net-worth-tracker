'use client';

import type { LeftOutWords, SetAsideNotes } from '@/lib/utils/cashflowNarrative';
import type { CSSProperties, ReactNode } from 'react';
import type { Narrative } from '@/lib/utils/narrative';
import {
  flowsPlotMinHeight,
  TRACKING_TRIO_BLOCK,
  type CategoryRanking,
  type MonthFlow,
  type PeriodCashflowTotals,
  type PeriodDelta,
  type SavingsCell,
} from '@/lib/utils/tracciamentoSummary';
import { formatPercentageIt, withTypographicMinus } from '@/lib/utils/formatters';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { cn } from '@/lib/utils';
import { NarrativeText } from '@/components/ui/narrative-text';
import { Tile, TILE_SUB_EYEBROW_CLASS, type TileCollapse } from '@/components/ui/tile';
import { CategoryIconSquare } from '@/components/ui/category-icon-square';
import { RankedRows } from '@/components/ui/ranked-rows';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { ChartHoverTip, CURRENT_SLOT_LABEL_CLASS, CurrentSlotBand, useChartHover } from '@/components/ui/chart-hover';
import { netFigureClass } from '@/lib/utils/netFigureClass';
import { CashflowKpiTrio } from './CashflowKpiTrio';
import { FlowBarsChart } from './FlowBarsChart';

/** The one block of this tile a phone's strip lifts: the trio's three values (doc/guide/cashflow-tracciamento.md). */
export type CashflowPeriodoLiftedBlock = typeof TRACKING_TRIO_BLOCK;

/** Narrows `liftedBlocks(strip, id)` at the call site (the convention of `LIFTED_FIGURE_CLASS`). */
export function isCashflowPeriodoLiftedBlock(block: string): block is CashflowPeriodoLiftedBlock {
  return block === TRACKING_TRIO_BLOCK;
}

export type FlowsView = 'flussi' | 'risparmio';

const VIEW_OPTIONS = [
  { value: 'flussi', label: 'Entrate e spese' },
  { value: 'risparmio', label: 'Risparmio' },
] as const;

/** «Da dove entrano» (D-TL21): the period's income by category, drawn inside the tile from `desktop:` only. */
export interface IncomeSources {
  ranking: CategoryRanking;
  iconOf: (categoryKey: string) => string | undefined;
  /** The category that filters Movimenti: its row is lit and wears a ×. */
  activeKey: string | null;
  onSelect: (categoryKey: string) => void;
  /** «Tutte in Analisi →», on the heading's line. */
  link: ReactNode;
}

interface EntrateSpeseRisparmioTileProps {
  /**
   * The tile's anchor (`trk-periodo`). THE tile when the period is not a month; with a month «Andamento del
   * mese» leads and this is a closed row below `desktop:` (CF10, D-CF17).
   */
  id?: string;
  /** The row below `desktop:` (`useMobileSections().collapse(id)`); `undefined` when it is THE tile, and at 1440. */
  collapse?: TileCollapse;
  /** The closed row's answer («risparmio ~1.800 €»). */
  asideWhenClosed?: string;
  eyebrow: string;
  /** The calendar's «giorno 14 di 31» beside the pill; absent for any period but a running month. */
  aside?: ReactNode;
  view: FlowsView;
  onViewChange: (view: FlowsView) => void;
  /** Each view's reading (`describeFlowsReading` / `describeSavingsViewReading`): from `desktop:` both hold their room (D-TL22). */
  readings: Record<FlowsView, Narrative | null>;
  totals: PeriodCashflowTotals;
  /** Against the previous period; null when there is none (a custom range). */
  delta: PeriodDelta | null;
  /** The caption of a delta («luglio», «2025»); null when there is no previous period. */
  previousLabel: string | null;
  /** The trio's words about «Fuori dal budget» (doc/impegni-da-pagare § 9.3). */
  expensesLeftOut: LeftOutWords;
  /** The trio's notes about what is set aside (§ 9.4). */
  setAsideNotes: SetAsideNotes | null;
  /** The window's months, oldest first: ONE window for both views (D-CF12). */
  flows: MonthFlow[];
  /** The month the page is about, highlighted; null for a year or a range. */
  highlightKey: string | null;
  /** «Ultimi 12 mesi · Gen–Dic 2026» (`describeFlowsWindow`). */
  windowLabel: string;
  /** The Risparmio view's three figures (`selectSavingsCells`). */
  savingsCells: SavingsCell[];
  /**
   * The blocks the phone's strip already prints (`liftedBlocks(strip, id).filter(isCashflowPeriodoLiftedBlock)`):
   * the trio's three values hide below `desktop:`, its rate and deltas stay (The Lifted-Figure Rule).
   */
  liftedFigures?: readonly CashflowPeriodoLiftedBlock[];
  /** Below `desktop:` the same list is its own row, «Entrate per categoria». */
  sources: IncomeSources;
  /** A month clicked in a chart opens that month as the page's period. */
  onSelectMonth?: (month: { year: number; month: number }) => void;
  className?: string;
}

const VIEW_W = 600;
const VIEW_H = 140;
const BAR_SHARE = 0.62;

/**
 * The savings rate per month: a surplus above the zero line, a deficit below it (the loss colour). Months
 * without income draw no bar (a missing denominator is not a zero); a month still in the calendar is drawn
 * lighter. NO line for the mean: it is a figure of the tile (D-CF12). Hand-written SVG like `FlowBarsChart`.
 */
function SavingsBars({ months, highlightKey, minHeight, onSelectMonth }: { months: MonthFlow[]; highlightKey: string | null; minHeight: number; onSelectMonth?: EntrateSpeseRisparmioTileProps['onSelectMonth'] }) {
  const rates = months.map((m) => m.savingsRate ?? 0);
  const top = Math.max(...rates, 1);
  const bottom = Math.min(...rates, 0);
  const span = top - bottom;
  const yOf = (rate: number) => ((top - rate) / span) * VIEW_H;
  const baseline = yOf(0);
  const slot = VIEW_W / months.length;
  const barWidth = slot * BAR_SHARE;
  const rateText = (rate: number) => withTypographicMinus(rate, formatPercentageIt(Math.abs(rate), 0));
  const label = months.map((m) => `${m.label}: ${m.savingsRate === null ? 'nessuna entrata' : rateText(m.savingsRate)}`).join('; ');

  const hover = useChartHover(months.length, 'slot');
  const hovered = hover.index !== null ? months[hover.index] : null;
  const select = (m: MonthFlow) => onSelectMonth?.({ year: m.year, month: m.month });

  return (
    <div className="flex flex-1 flex-col">
      <div
        className={cn('relative min-h-[88px] flex-1 desktop:min-h-[var(--savings-min-h)]', onSelectMonth && 'cursor-pointer')}
        style={{ '--savings-min-h': `${minHeight}px` } as CSSProperties}
        onClick={
          onSelectMonth
            ? (event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                if (rect.width <= 0) return;
                const fraction = Math.min(Math.max((event.clientX - rect.left) / rect.width, 0), 1);
                select(months[Math.min(months.length - 1, Math.floor(fraction * months.length))]);
              }
            : undefined
        }
        {...(hover.enabled ? hover.handlers : {})}
      >
        <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full" role="img" aria-label={`Tasso di risparmio per mese. ${label}`}>
          <CurrentSlotBand index={months.findIndex((m) => m.key === highlightKey)} slot={slot} height={VIEW_H} />
          {hover.index !== null && <rect x={hover.index * slot} y={0} width={slot} height={VIEW_H} fill="var(--foreground)" opacity={0.06} />}
          {months.map((month, i) => {
            if (month.savingsRate === null) return null;
            const rate = month.savingsRate;
            const y = rate >= 0 ? yOf(rate) : baseline;
            const height = Math.max(Math.abs(yOf(rate) - baseline), 1);
            const dim = month.scheduled ? 0.45 : highlightKey !== null && month.key !== highlightKey ? 0.6 : 1;
            return (
              <g key={month.key}>
                <title>{`${month.label}: ${rateText(rate)}`}</title>
                <rect x={i * slot + (slot - barWidth) / 2} y={y} width={barWidth} height={height} fill={rate < 0 ? 'var(--sign-chart-loss)' : 'var(--flow-in)'} fillOpacity={dim} />
              </g>
            );
          })}
          <line x1={0} y1={baseline} x2={VIEW_W} y2={baseline} stroke="var(--border)" vectorEffect="non-scaling-stroke" />
        </svg>
        {hovered && hover.index !== null && (
          <ChartHoverTip x={(hover.index + 0.5) / months.length} label={`${hovered.label} ${hovered.year}${hovered.scheduled ? ' · in calendario' : ''}`}>
            <span className={cn('font-mono text-[13px] font-semibold tabular-nums', hovered.savingsRate === null ? 'text-muted-foreground' : hovered.savingsRate < 0 ? 'text-destructive' : 'text-positive')}>
              {hovered.savingsRate === null ? 'nessuna entrata' : rateText(hovered.savingsRate)}
            </span>
            <span className="font-mono tabular-nums text-muted-foreground">
              entrate {cachedFormatCurrencyEUR(hovered.income)} · spese {cachedFormatCurrencyEUR(hovered.expenses)}
            </span>
          </ChartHoverTip>
        )}
      </div>
      <div className="mt-1.5 grid" style={{ gridTemplateColumns: `repeat(${months.length}, minmax(0, 1fr))` }}>
        {months.map((month) => {
          const labelClass = cn('text-center font-mono text-[11px] tabular-nums', month.key === highlightKey ? CURRENT_SLOT_LABEL_CLASS : 'text-muted-foreground', month.scheduled && 'opacity-60');
          return onSelectMonth ? (
            <button key={month.key} type="button" onClick={() => select(month)} aria-label={`Apri ${month.label} ${month.year}`} className={cn(labelClass, 'rounded-sm py-1 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring')}>
              {month.label}
            </button>
          ) : (
            <span key={month.key} className={labelClass} aria-hidden="true">{month.label}</span>
          );
        })}
      </div>
    </div>
  );
}

const CELL_VALUE_CLASS = 'font-mono text-[clamp(15px,5.8cqw,22px)] font-bold leading-none tracking-[0.01em] tabular-nums';

/** The Risparmio view's three figures: the period's rate, the mean (or the best month) and the deficit months. */
function SavingsFigures({ cells }: { cells: SavingsCell[] }) {
  return (
    <div className="@container grid grid-cols-3 gap-3.5">
      {cells.map((cell, index) => {
        const value = cell.value ?? (cell.rate === null ? '—' : `${cell.approximate ? '~' : ''}${withTypographicMinus(cell.rate, formatPercentageIt(Math.abs(cell.rate), 0))}`);
        const tone = cell.value !== undefined ? 'text-foreground' : cell.rate === null ? 'text-muted-foreground' : index === 0 ? netFigureClass(cell.rate) : 'text-foreground';
        return (
          <div key={cell.label} className="flex min-w-0 flex-col gap-1.5">
            <p className={TILE_SUB_EYEBROW_CLASS}>{cell.label}</p>
            <p className={cn(CELL_VALUE_CLASS, tone)}>{value}</p>
            {cell.caption && (
              <p className="text-[11px] text-muted-foreground">
                {cell.shortCaption ? (
                  <>
                    <span className="desktop:hidden">{cell.caption}</span>
                    <span className="max-desktop:hidden">{cell.shortCaption}</span>
                  </>
                ) : (
                  cell.caption
                )}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Up to this many categories the rows keep the icon and the «3 voci» line; past it they are one line each (D-TL22). */
const ROOMY_ROWS = 2;

function SourceList({ sources: { ranking, iconOf, activeKey, onSelect, link }, className }: { sources: IncomeSources; className?: string }) {
  const roomy = ranking.rows.length <= ROOMY_ROWS;
  return (
    <div className={cn('max-desktop:hidden', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <p className={TILE_SUB_EYEBROW_CLASS}>Da dove entrano</p>
        <span className="text-[11px] text-muted-foreground">{link}</span>
      </div>
      {ranking.rows.length === 0 ? (
        <p className="mt-2 text-[13px] text-muted-foreground">Nessuna entrata registrata nel periodo.</p>
      ) : (
        <div className="mt-1">
          <RankedRows
            rows={ranking.rows.map((row) => ({
              key: row.categoryKey,
              label: row.category,
              amount: row.amount,
              percentage: row.percentage,
              subline: roomy ? row.detail : undefined,
              leading: roomy ? <CategoryIconSquare iconName={iconOf(row.categoryKey)} /> : undefined,
            }))}
            color="var(--flow-in)"
            activeKey={activeKey}
            activeIsFilter
            onRowClick={(row) => onSelect(row.key)}
            ariaLabel="Da dove entrano"
            remainders={ranking.remainder && ranking.remainder.amount >= 1 ? [{ label: 'Altre categorie', ...ranking.remainder }] : null}
          />
        </div>
      )}
    </div>
  );
}

/**
 * «Quanto entra, quanto esce e quanto resta, questo mese e mese dopo mese?» — the dominant tile of Tracciamento
 * (D-CF12): `CashflowPeriodoTile` and `RisparmioTile` in one, a pill in the head choosing between the bars of
 * entrate (green) and spese (blue) with the period's trio, and the savings rate per month with its three figures.
 * ONE window of months serves both; a click on a column opens that month. The rules are in
 * doc/cashflow-revisione/README.md § 5.6. From `desktop:` the tile is 12 columns wide: the figures and «Da dove
 * entrano» on the left, the months on the right (D-TL21, doc/tile-senza-buchi/README.md § 8).
 */
export function EntrateSpeseRisparmioTile({
  id,
  eyebrow,
  aside,
  view,
  onViewChange,
  readings,
  totals,
  delta,
  previousLabel,
  expensesLeftOut,
  setAsideNotes,
  flows,
  highlightKey,
  windowLabel,
  savingsCells,
  liftedFigures = [],
  sources,
  onSelectMonth,
  className,
  collapse,
  asideWhenClosed,
}: EntrateSpeseRisparmioTileProps) {
  const head = (
    <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1.5">
      {aside}
      <SegmentedPill size="sm" options={VIEW_OPTIONS} value={view} onChange={onViewChange} layoutId="cashflow-periodo-vista" ariaLabel="Vista del riquadro" semantics="radio" />
    </div>
  );
  const hasChart = flows.length >= 2;
  const slotOf = (which: FlowsView, className?: string) => ({
    className: cn(className, 'desktop:col-start-1 desktop:row-start-1', which !== view && 'max-desktop:hidden desktop:invisible'),
    'aria-hidden': which !== view || undefined,
  });
  // One floor for both views: switching the pill never moves what is under the tile (D-TL22).
  const plotMinHeight = flowsPlotMinHeight(sources.ranking.rows.length);

  return (
    <Tile {...(collapse ? { collapse } : { id })} eyebrow={eyebrow} aside={head} className={className} ariaLabel="Entrate, spese e risparmio" asideWhenClosed={asideWhenClosed}>
      {/* From `desktop:` the two views' readings share one cell, and so do their figures, the other view's unseen: a line that
          wraps in one of them holds the same room in both, and the pill moves nothing (D-TL22). The reading is drawn here and not
          by the tile, with the tile's own classes. */}
      <div className="desktop:grid">
        {VIEW_OPTIONS.map(({ value }) => {
          const reading = readings[value];
          return (
            reading && (
              <div key={value} {...slotOf(value, collapse ? undefined : 'mt-2')}>
                <NarrativeText segments={reading} className="text-[13px] leading-[1.45] text-foreground" />
              </div>
            )
          );
        })}
      </div>
      <div className={cn('flex flex-1 flex-col desktop:grid desktop:gap-x-10', hasChart ? 'desktop:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]' : 'desktop:grid-cols-2')}>
      {/* Without a chart (the first month of an account) the figures and the list are the two columns. */}
      <div className={hasChart ? 'flex flex-col' : 'contents'}>
      <div className="mt-4 desktop:grid">
        <div {...slotOf('flussi')}>
          <CashflowKpiTrio
            totals={totals}
            incomeDelta={delta?.income ?? null}
            expensesDelta={delta?.expenses ?? null}
            previousLabel={previousLabel}
            expensesLeftOut={expensesLeftOut} setAsideNotes={setAsideNotes}
            lifted={liftedFigures.includes(TRACKING_TRIO_BLOCK)}
            showCoverage={false}
          />
        </div>
        <div {...slotOf('risparmio')}>
          <SavingsFigures cells={savingsCells} />
        </div>
      </div>

      <SourceList sources={sources} className={hasChart ? 'mt-5' : 'mt-4'} />
      </div>

      {hasChart && (
        <div className="flex flex-1 flex-col">
          <div className="mt-5 flex items-center justify-between gap-3 desktop:mt-4">
            <p className={TILE_SUB_EYEBROW_CLASS}>{windowLabel}</p>
            <div className="flex gap-3 text-[11px] text-muted-foreground" aria-hidden="true">
              {view === 'flussi' ? (
                <>
                  <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px]" style={{ background: 'var(--flow-in)' }} />Entrate</span>
                  <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px]" style={{ background: 'var(--flow-out)' }} />Spese</span>
                </>
              ) : (
                <>
                  <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px]" style={{ background: 'var(--flow-in)' }} />risparmio</span>
                  <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px]" style={{ background: 'var(--sign-chart-loss)' }} />deficit</span>
                </>
              )}
            </div>
          </div>
          {view === 'flussi' ? (
            <FlowBarsChart minHeight={plotMinHeight} flows={flows} highlightKey={highlightKey} onSelectMonth={onSelectMonth} className="mt-2.5 flex-1" />
          ) : (
            <div className="mt-2.5 flex flex-1 flex-col">
              <SavingsBars months={flows} minHeight={plotMinHeight} highlightKey={highlightKey} onSelectMonth={onSelectMonth} />
            </div>
          )}
        </div>
      )}
      </div>
    </Tile>
  );
}
