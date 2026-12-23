import type { DashboardOverviewPayload } from '@/types/dashboardOverview';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { formatPercentage } from '@/lib/services/chartService';
import { describeLiquidity } from '@/lib/utils/overviewNarrative';
import { signTextClass } from '@/lib/utils/metricColors';
import { cn } from '@/lib/utils';
import type { TileCollapse } from '@/components/ui/tile';
import { breathingRows } from '@/components/ui/breathing-rows';
import { OverviewTile, TILE_EYEBROW_CLASS } from './OverviewTile';

interface SintesiTileProps {
  metrics: DashboardOverviewPayload['metrics'];
  hasCostBasisTracking: boolean;
  /** The row below `desktop:` (`useMobileSections().collapse(id)`); `undefined` at 1440. */
  collapse?: TileCollapse;
  /** What the closed row says beside its eyebrow (`describeOverviewAsides`). */
  asideWhenClosed?: string;
  className?: string;
}

/**
 * "Quanto è liquidabile?" — the three-way split of the gross total, then the net figure after
 * estimated taxes when cost-basis tracking makes it knowable.
 */
export function SintesiTile({ metrics, hasCostBasisTracking, collapse, asideWhenClosed, className }: SintesiTileProps) {
  const total = metrics.totalValue;
  const rows = [
    { label: 'Liquidità', value: metrics.cashNetWorth },
    { label: 'Liquidabili', value: metrics.liquidInvestmentsNetWorth },
    { label: 'Illiquidi', value: metrics.illiquidNetWorth },
  ];

  return (
    <OverviewTile
      eyebrow="Sintesi patrimoniale"
      asideWhenClosed={asideWhenClosed}
      collapse={collapse}
      reading={describeLiquidity(metrics.cashNetWorth, metrics.liquidInvestmentsNetWorth, total)}
      className={className}
    >
      {total > 0 ? (
        <div className="mt-2.5 flex flex-1 flex-col">
          {breathingRows(
            <div className="flex flex-col">
              {rows.map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-3 border-b border-border py-2 last:border-b-0">
                  <span className="text-[13px] text-muted-foreground">{row.label}</span>
                  <span className="flex items-baseline gap-2.5 whitespace-nowrap">
                    <span className="font-mono text-[14px] tabular-nums text-foreground">
                      {cachedFormatCurrencyEUR(row.value)}
                    </span>
                    <span className="w-[44px] text-right font-mono text-[11px] tabular-nums text-muted-foreground">
                      {formatPercentage((row.value / total) * 100, 1)}
                    </span>
                  </span>
                </div>
              ))}
              {hasCostBasisTracking && <NetTotal metrics={metrics} />}
              {hasCostBasisTracking && <NetTotalCaption metrics={metrics} className="pt-1.5" />}
            </div>,
            rows.length + (hasCostBasisTracking ? 2 : 0),
          )}
        </div>
      ) : (
        <>
          <p className="mt-3 text-[13px] text-muted-foreground">
            Il riepilogo per classe apparirà dopo il primo asset.
          </p>
          {hasCostBasisTracking && <NetTotal metrics={metrics} className="mt-auto border-t border-border" />}
          {hasCostBasisTracking && <NetTotalCaption metrics={metrics} className="pt-1.5" />}
        </>
      )}
    </OverviewTile>
  );
}

/** The total after the estimated taxes, the last of the tile's rows; its caption is a line of its own, to breathe as one. */
function NetTotal({ metrics, className }: Pick<SintesiTileProps, 'metrics' | 'className'>) {
  return (
    <div className={cn('flex flex-col gap-1.5 pt-3.5', className)}>
      <p className={TILE_EYEBROW_CLASS}>Patrimonio netto</p>
      <p className="font-mono text-[22px] font-bold leading-none tracking-[0.01em] tabular-nums text-foreground">
        {cachedFormatCurrencyEUR(metrics.netTotal)}
      </p>
    </div>
  );
}

function NetTotalCaption({ metrics, className }: Pick<SintesiTileProps, 'metrics' | 'className'>) {
  return (
    <p className={cn('text-[11px] text-muted-foreground', className)}>
      dopo{' '}
      <span className="font-mono tabular-nums text-cost-figure">
        {cachedFormatCurrencyEUR(metrics.estimatedTaxes, true)}
      </span>{' '}
      di tasse stimate su{' '}
      <span className={cn('font-mono tabular-nums', signTextClass(metrics.unrealizedGains))}>
        {metrics.unrealizedGains >= 0 ? '+' : '−'}
        {cachedFormatCurrencyEUR(Math.abs(metrics.unrealizedGains), true)}
      </span>
    </p>
  );
}
