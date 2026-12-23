'use client';

import Link from 'next/link';
import type { DashboardOverviewTopAsset } from '@/types/dashboardOverview';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { formatPercentage } from '@/lib/services/chartService';
import { getMetricValueColor } from '@/lib/utils/metricColors';
import { describeNetOfDebtCaption } from '@/lib/utils/patrimonioNarrative';
import { cn } from '@/lib/utils';
import type { TileCollapse } from '@/components/ui/tile';
import { BreathingRows } from '@/components/ui/breathing-rows';
import { DESKTOP_QUERY } from '@/lib/hooks/useCompactLayout';
import { useFillRows } from '@/lib/hooks/useFillRows';
import { useMediaQuery } from '@/lib/hooks/useMediaQuery';
import { OverviewTile } from './OverviewTile';

/** Rows at every width; at `desktop:` the room beside Composizione shows more of the fifteen in the payload (D-TL2). */
const BASE_ROWS = 5;
/** px of a row with its hairline, before it is drawn. */
const ROW_HEIGHT = 36.5;

interface AssetPrincipaliTileProps {
  topAssets: DashboardOverviewTopAsset[];
  assetCount: number;
  /** The row below `desktop:` (`useMobileSections().collapse(id)`); `undefined` at 1440. */
  collapse?: TileCollapse;
  /** What the closed row says beside its eyebrow (`describeOverviewAsides`). */
  asideWhenClosed?: string;
  className?: string;
}

/**
 * "Cosa pesa di più?" — the largest positions with weight and return, a doorway to Patrimonio.
 * `returnPercent` is null for positions without a cost basis (cash, imports): rendered as "–",
 * never as 0, which would claim a measured flat return.
 */
export function AssetPrincipaliTile({ topAssets, assetCount, collapse, asideWhenClosed, className }: AssetPrincipaliTileProps) {
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const extras = isDesktop ? topAssets.slice(BASE_ROWS) : [];
  const [boxRef, fill] = useFillRows((_room, drawn) => [extras.map((asset) => drawn[asset.id] ?? ROW_HEIGHT)], `${isDesktop}|${topAssets.length}`);
  const rows = topAssets.slice(0, BASE_ROWS + fill.counts[0]);

  return (
    <OverviewTile
      eyebrow="Asset principali"
      aside={
        <span>
          {rows.length} di {assetCount} · valore · peso · rendimento
        </span>
      }
      asideWhenClosed={asideWhenClosed}
      collapse={collapse}
      className={className}
    >
      {rows.length === 0 ? (
        <p className="mt-3 text-[13px] text-muted-foreground">Aggiungi asset per iniziare.</p>
      ) : (
        <div className="mt-2 flex flex-1 flex-col">
        <BreathingRows boxRef={boxRef} fill={fill} lines={rows.length}>
        <div className="flex flex-col divide-y divide-border">
          {rows.map((asset, i) => (
            <div key={asset.id} data-fill-row={i >= BASE_ROWS ? asset.id : undefined} className="flex items-center gap-3 py-2">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-[13px] text-foreground">{asset.name}</span>
                {/* A property net of its mortgage says so (owner, 2026-10-17): the figure beside it is the equity, not the house. */}
                {asset.debtNetted ? (
                  <span className="truncate font-mono text-[11px] tabular-nums text-muted-foreground">{describeNetOfDebtCaption(asset.debtNetted)}</span>
                ) : null}
              </span>
              <span className="w-[84px] shrink-0 text-right font-mono text-[13px] tabular-nums text-foreground">
                {cachedFormatCurrencyEUR(asset.totalValue, true)}
              </span>
              <span className="w-[48px] shrink-0 text-right font-mono text-[11px] tabular-nums text-muted-foreground">
                {formatPercentage(asset.portfolioPercent, 1)}
              </span>
              <span
                className={cn(
                  'w-[56px] shrink-0 text-right font-mono text-[12px] tabular-nums',
                  getMetricValueColor(asset.returnPercent, 'percentage'),
                )}
              >
                {asset.returnPercent === null
                  ? '–'
                  : `${asset.returnPercent >= 0 ? '+' : '−'}${formatPercentage(Math.abs(asset.returnPercent), 1)}`}
              </span>
            </div>
          ))}
        </div>
        </BreathingRows>
        </div>
      )}
      <p className="mt-auto border-t border-border pt-3.5 text-[11px] text-muted-foreground">
        {assetCount > rows.length ? `Tutti e ${assetCount} in ` : 'Dettaglio in '}
        <Link href="/dashboard/assets" className="text-foreground underline-offset-2 hover:underline">
          Patrimonio
        </Link>
        .
      </p>
    </OverviewTile>
  );
}
