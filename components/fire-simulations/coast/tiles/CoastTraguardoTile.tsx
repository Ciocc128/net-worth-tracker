'use client';

/**
 * TRAGUARDO — «quanto manca al Coast FIRE?»: the shortfall (or the surplus, once the target is
 * behind) as the hero figure, the progress as a chip over a 3px track with the liquid read and
 * what the number discounts beside it, then the projection filling the tile's free height —
 * the three scenarios compounding from today's free capital, and the capital required at the
 * target age as the dashed line, which steps with the fund when it re-enters.
 *
 * WHY the gap and not the Coast number is the hero: the page's question is «posso smettere di
 * versare?», and the gap is the one figure that answers it in money — the Coast number itself
 * is in the reading, the caption and the Scenari tile. The chart is passed in as `chart` so this
 * tile knows nothing about Recharts: a shell with a reading, a number, a track and a footer.
 *
 * The track fills to the progress capped at 100%, in `--scenario-base` (the base scenario's hue) and
 * in the gain token once the target is reached: reaching Coast is a fact with a sign; being at
 * 76% is not, so the chip stays neutral.
 */

import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import type { Narrative } from '@/lib/utils/narrative';
import type { CoastStage, CoastTarget } from '@/lib/utils/coastFireView';
import { cn } from '@/lib/utils';
import { formatPercentage } from '@/lib/services/chartService';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';

const formatCurrencyEUR = (value: number): string => cachedFormatCurrencyEUR(Math.round(value), true);
import { Tile, TILE_SUB_EYEBROW_CLASS } from '@/components/ui/tile';
import { NarrativeText } from '@/components/ui/narrative-text';
import { resolveHeroValueClass } from '@/components/dashboard/overview/PatrimonioTile';
import { SettledCurrencyValue, SettledPercentageValue } from '@/components/fire-simulations/SettledValue';

interface CoastTraguardoTileProps {
  /** `describeCoastTarget(target)`. */
  reading: Narrative;
  target: CoastTarget;
  /** `describeCoastTargetCaption(target)` — the liquid read and what the number discounts. */
  caption: Narrative;
  /** The projection, or the message that replaces it. */
  chart: ReactNode;
  /** `describeCoastTargetFooter(...)` — the dashed line in words. */
  footer: Narrative;
  /** `describeCoastRegimeMethod(target)` — the line under the strip's last cell. */
  stagesMethod?: Narrative;
  className?: string;
}

export function CoastTraguardoTile({ reading, target, caption, chart, footer, stagesMethod, className }: CoastTraguardoTileProps) {
  const heroValue = target.reached ? target.surplus : target.gap;
  const fill = Math.min(100, Math.max(0, target.progressPct));

  return (
    <Tile
      eyebrow="Verso il FIRE"
      aside={`scenario base · reale ${target.realReturnRate.toLocaleString('it-IT', { useGrouping: 'always', maximumFractionDigits: 2 })}%`}
      reading={reading}
      ariaLabel="Verso il FIRE (Coast)"
      className={className}
    >
      {/* At `desktop:` the tile is a whole row (TB6): the figures beside the curve. The stages stand one under
          the other, their figures in three columns, so the column is tall enough for a curve that is not squashed. */}
      <div className="flex flex-1 flex-col desktop:grid desktop:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] desktop:gap-x-10">
      <div className="max-desktop:contents">
      <p className={cn(TILE_SUB_EYEBROW_CLASS, 'mt-3.5')}>
        {target.reached ? 'Oltre il numero Coast FIRE' : 'Mancano al numero Coast FIRE'}
        {target.isBridge && ' · modello ponte'}
      </p>
      <SettledCurrencyValue value={heroValue} compact className={cn('mt-1.5 block leading-none', resolveHeroValueClass(heroValue))} />

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        {/* The chip is a flex box, and a flex item strips its leading whitespace: the words carry
            their own gap instead of a space that would never paint. */}
        {/* ONE name for the figure on the tile: «numero Coast FIRE», as the reading and the
            sub-eyebrow say it — «numero Coast» beside them read as a third thing (2026-09-23). */}
        <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-[9px] bg-muted px-3 py-[6px] font-mono text-[12px] font-semibold leading-none tabular-nums text-foreground">
          <SettledPercentageValue value={target.progressPct} />
          <span>del numero Coast FIRE</span>
        </span>
        {caption.length > 0 && <NarrativeText segments={caption} className="min-w-0 text-[11px] leading-[1.4] text-muted-foreground" figureClassName="font-medium" />}
      </div>
      <div
        className="mt-2.5 h-[3px] overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label="Progresso verso il numero Coast FIRE"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(fill)}
        // The bar caps at 100; the text says the true share, so 140% is not announced as 100.
        aria-valuetext={`${formatPercentage(target.progressPct, 1)} del numero Coast FIRE`}
      >
        <div className={cn('h-full rounded-full', target.reached ? 'bg-positive' : 'bg-[var(--scenario-base)]')} style={{ width: `${fill}%` }} />
      </div>

      {/* §17.6: the same walk at three dates. One margin grows at the real return, so the cells agree; each is read for itself. */}
      {target.stages.length > 1 && (
        <div className="mt-4">
          <ol aria-label="Tappe del Coast FIRE" className="grid grid-cols-1 gap-3 max-desktop:[@media(min-width:640px)]:grid-flow-col max-desktop:[@media(min-width:640px)]:auto-cols-fr max-desktop:[@media(min-width:640px)]:gap-4">
            {target.stages.map((stage) => (
              <StageCell key={stage.key} stage={stage} past={stage.key === 'today'} />
            ))}
          </ol>
          {stagesMethod && stagesMethod.length > 0 && (
            <NarrativeText segments={stagesMethod} className="mt-2.5 text-[11px] leading-[1.4] text-muted-foreground" figureClassName="font-medium" />
          )}
        </div>
      )}

      </div>

      {/* The chart stretches with the tile's free height: the SVG's 100% height resolves
          against the absolutely positioned box, never against its own ratio. */}
      {/* Below `desktop:` the plot yields to 120px, never the reading (The First-Screen Rule, since 2026-10-15). */}
      <div className="relative mt-4 flex-1 max-desktop:min-h-[120px] desktop:min-h-[340px]">
        <div className="absolute inset-0">{chart}</div>
      </div>
      </div>

      <NarrativeText segments={footer} className="mt-3.5 border-t border-border pt-3.5 text-[11px] leading-[1.45] text-muted-foreground" figureClassName="font-medium" />
    </Tile>
  );
}

function StageCell({ stage, past }: { stage: CoastStage; past: boolean }) {
  return (
    <li className="min-w-0 border-t border-border pt-2.5 desktop:grid desktop:grid-cols-3 desktop:items-baseline desktop:gap-x-4">
      <p className={cn(TILE_SUB_EYEBROW_CLASS, 'desktop:col-span-3')}>{stage.label}</p>
      <p className="mt-1 text-[11px] text-muted-foreground">
        servono <span className="font-mono text-[13px] font-semibold tabular-nums text-foreground">{formatCurrencyEUR(stage.required)}</span>
      </p>
      <p className="text-[11px] text-muted-foreground">
        {stage.depleted ? (
          <span className="font-mono text-[13px] font-semibold text-foreground">{stage.depletionYear === null ? 'esaurito' : `esaurito nel ${stage.depletionYear}`}</span>
        ) : (
          <>
            {past ? 'ne hai' : 'ne avrai'} <span className="font-mono text-[13px] font-semibold tabular-nums text-foreground">{formatCurrencyEUR(stage.onCourse)}</span>
          </>
        )}
      </p>
      {stage.enough ? (
        <p className="mt-0.5 flex items-center gap-1 text-[11px] font-medium text-positive">
          <Check className="h-3 w-3" aria-hidden="true" />
          basta
        </p>
      ) : (
        <p className="mt-0.5 text-[11px] text-foreground">
          mancano <span className="font-mono font-semibold tabular-nums">{formatCurrencyEUR(stage.shortfall)}</span>
        </p>
      )}
    </li>
  );
}
