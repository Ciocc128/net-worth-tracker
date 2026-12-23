'use client';

import type { DashboardOverviewCostDriver, DashboardOverviewPayload } from '@/types/dashboardOverview';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { formatPercentage } from '@/lib/services/chartService';
import { annualPortfolioCostTotal, describeCosts } from '@/lib/utils/overviewNarrative';
import { cn } from '@/lib/utils';
import type { TileCollapse } from '@/components/ui/tile';
import { BreathingRows } from '@/components/ui/breathing-rows';
import { DESKTOP_QUERY } from '@/lib/hooks/useCompactLayout';
import { useFillRows } from '@/lib/hooks/useFillRows';
import { useMediaQuery } from '@/lib/hooks/useMediaQuery';
import { OverviewTile, TILE_SUB_EYEBROW_CLASS } from './OverviewTile';

/** Drivers at every width; at `desktop:` the room beside a taller tile shows more (D-TL2). */
const BASE_DRIVERS = 3;
/** px of a row with its hairline, before it is drawn. */
const ROW_HEIGHT = 36.5;

interface CostiTileProps {
  metrics: DashboardOverviewPayload['metrics'];
  flags: DashboardOverviewPayload['flags'];
  /** Held instruments by annual TER cost, largest first. */
  costDrivers: DashboardOverviewCostDriver[];
  /** The row below `desktop:` (`useMobileSections().collapse(id)`); `undefined` at 1440. */
  collapse?: TileCollapse;
  /** What the closed row says beside its eyebrow (`describeOverviewAsides`). */
  asideWhenClosed?: string;
  /**
   * A cell over half the page at `desktop:`: the figures stand at the left of the instruments (D-TL18), if there are more of
   * these than the base ones. With fewer the list would end well above its neighbour.
   */
  wide?: boolean;
  className?: string;
}

/**
 * "Quanto mi costa, e per cosa?" — weighted TER and the estimated annual cost (TER + stamp
 * duty) side by side, then the instruments the TER cost actually comes from.
 */
export function CostiTile({ metrics, flags, costDrivers, collapse, asideWhenClosed, wide = false, className }: CostiTileProps) {
  const annualTotal = annualPortfolioCostTotal(metrics);
  const bothPresent = flags.hasTERTracking && flags.hasStampDuty;
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const beside = isDesktop && wide && costDrivers.length > BASE_DRIVERS;
  const extras = isDesktop ? costDrivers.slice(BASE_DRIVERS) : [];
  const [boxRef, fill] = useFillRows((_room, drawn) => [extras.map((driver) => drawn[driver.id] ?? ROW_HEIGHT)], `${isDesktop}|${beside}|${costDrivers.length}`);
  const drivers = costDrivers.slice(0, BASE_DRIVERS + fill.counts[0]);

  const figures = (
    <>
      <div
        className={cn(
          'grid content-center',
          beside ? 'mt-3.5 gap-[18px]' : 'mt-4 gap-4',
          flags.hasTERTracking && !beside ? 'grid-cols-2' : 'grid-cols-1',
        )}
      >
        {flags.hasTERTracking && (
          <div className="flex min-w-0 flex-col gap-1.5">
            <p className={TILE_SUB_EYEBROW_CLASS}>TER medio</p>
            <p className="font-mono text-[22px] font-bold leading-none tracking-[0.01em] tabular-nums text-foreground">
              {formatPercentage(metrics.portfolioTER)}
            </p>
          </div>
        )}
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className={TILE_SUB_EYEBROW_CLASS}>Costo annuo</p>
          {/* --cost-figure: ink by default, as upstream (a cost is a fact the reading already judges);
              a theme may make it stand out without the red of a decision — Lime Frost amber. */}
          <p className="font-mono text-[22px] font-bold leading-none tracking-[0.01em] tabular-nums text-cost-figure">
            {cachedFormatCurrencyEUR(annualTotal, true)}
          </p>
        </div>
      </div>
      <p className="mt-2 content-center text-[11px] text-muted-foreground">
        {bothPresent ? (
          <>
            TER <span className="font-mono tabular-nums">{cachedFormatCurrencyEUR(metrics.annualPortfolioCost, true)}</span>
            {' · '}bollo <span className="font-mono tabular-nums">{cachedFormatCurrencyEUR(metrics.annualStampDuty, true)}</span>
          </>
        ) : flags.hasTERTracking ? (
          'costi di gestione stimati'
        ) : (
          'imposta di bollo stimata'
        )}
      </p>
    </>
  );
  const list = (
    <>
      {/* The drivers follow the figures and are part of the answer, not a footer: pinned to the bottom they left
          ~110px of nothing under the TER line beside a taller tile (measured 2026-09-13). */}
      {drivers.length > 0 && <p className={cn(TILE_SUB_EYEBROW_CLASS, 'content-center pb-0.5', !beside && 'mt-4 border-t border-border pt-3.5')}>Pesano di più</p>}
      {drivers.map((driver, i) => (
        <div
          key={driver.id}
          data-fill-row={i >= BASE_DRIVERS ? driver.id : undefined}
          className="flex items-center justify-between gap-3 border-b border-border py-[8px] last:border-b-0"
        >
          <span className="min-w-0 truncate text-[13px] text-foreground">{driver.name}</span>
          <span className="flex shrink-0 items-baseline gap-2">
            <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
              {formatPercentage(driver.totalExpenseRatio)}
            </span>
            <span className="w-[52px] text-right font-mono text-[13px] tabular-nums text-foreground">
              {cachedFormatCurrencyEUR(driver.annualCost, true)}
            </span>
          </span>
        </div>
      ))}
    </>
  );

  return (
    <OverviewTile
      eyebrow="Costi"
      aside="stima annua"
      asideWhenClosed={asideWhenClosed}
      collapse={collapse}
      reading={describeCosts(annualTotal, metrics.totalValue)}
      className={className}
    >
      {beside ? (
        <div className="flex flex-1 gap-6">
          <div className="min-w-0 basis-2/7">{figures}</div>
          <div className="mt-3.5 flex min-w-0 flex-1 flex-col border-l border-border pl-6">
            <BreathingRows boxRef={boxRef} fill={fill} lines={1 + drivers.length}>
              <div className="flex flex-col">{list}</div>
            </BreathingRows>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col">
          <BreathingRows boxRef={boxRef} fill={fill} lines={2 + (drivers.length > 0 ? 1 + drivers.length : 0)}>
            <div className="flex flex-col">
              {figures}
              {list}
            </div>
          </BreathingRows>
        </div>
      )}
    </OverviewTile>
  );
}
