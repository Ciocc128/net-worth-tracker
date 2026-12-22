'use client';

/**
 * EffettoTile — «cosa farebbe Bilanciamento con questi target?» (AR6, D-RA5, D-AR7,
 * doc/allocazione-revisione/README.md § 5.5).
 *
 * A reading of the targets' DRAFT, not an action: it follows every keystroke (the effect is memoised on
 * the draft by the caller) and writes nothing; the page's one filled button stays «Salva i target».
 * With a draft that cannot be measured it says the problem and shows no row. Below `desktop:` it is a
 * closed row (`collapse`, `strategia-effetto`) answering «compri … · vendi …».
 */

import { ActionChip } from '@/components/allocation/ActionChip';
import { TargetTick } from '@/components/allocation/TargetTick';
import { NarrativeSegments } from '@/components/ui/narrative-text';
import { Tile, TILE_FILL_LIST_CLASS, TILE_FOOTER_ACTION_CLASS, type TileCollapse } from '@/components/ui/tile';
import { useActionColors } from '@/lib/hooks/useActionColors';
import { cn } from '@/lib/utils';
import { cachedFormatCurrencyEUR, formatPercentageIt } from '@/lib/utils/formatters';
import { STRATEGIA_ANCHORS } from '@/lib/utils/allocationChain';
import { describeModelGap, describeTargetsEffect, describeTargetsEffectProblem } from '@/lib/utils/allocazioneNarrative';
import type { RebalanceBand } from '@/lib/utils/allocationUtils';
import type { TargetsEffectResult } from '@/lib/utils/targetsEffect';

interface EffettoTileProps {
  effect: TargetsEffectResult;
  band: RebalanceBand;
  collapse?: TileCollapse;
}

export function EffettoTile({ effect, band, collapse }: EffettoTileProps) {
  const actionColors = useActionColors();
  const problem = 'problem' in effect ? effect.problem : null;
  const reading = problem ? describeTargetsEffectProblem(problem) : describeTargetsEffect(effect as Exclude<TargetsEffectResult, { problem: unknown }>, band);
  const measured = problem ? null : (effect as Exclude<TargetsEffectResult, { problem: unknown }>);

  const body = (
    <>
      {measured && measured.rows.length > 0 && (
        <ul className={cn(TILE_FILL_LIST_CLASS, 'mt-3 divide-y divide-border')} aria-label="Effetto per classe">
          {measured.rows.map((row) => (
            <li key={row.assetClass} className="py-2.5">
              <div className="flex items-center justify-between gap-3">
                <p className="min-w-0 truncate text-[13px] font-medium text-foreground">{row.label}</p>
                <div className="flex shrink-0 items-center gap-2.5">
                  <span className="font-mono text-[12px] tabular-nums text-muted-foreground">
                    {formatPercentageIt(row.currentPct, 1)} → {formatPercentageIt(row.targetPct, 1)}
                  </span>
                  <ActionChip action={row.action} color={actionColors[row.action]} />
                  <span className="w-[88px] text-right font-mono text-[13px] font-semibold tabular-nums">
                    {row.action === 'OK' ? '—' : cachedFormatCurrencyEUR(row.amount, true)}
                  </span>
                </div>
              </div>
              <TargetTick currentPercentage={row.currentPct} targetPercentage={row.targetPct} className="mt-1.5" />
            </li>
          ))}
        </ul>
      )}
      <div className="mt-auto flex flex-col gap-1.5 border-t border-border pt-3.5 text-[11px] leading-[1.45] text-muted-foreground">
        {measured && measured.modelGaps.length > 0 && (
          <>
            {measured.modelGaps.map((gap) => (
              <p key={gap.assetClass}>
                <NarrativeSegments segments={describeModelGap(gap)} figureClassName="font-normal" />{' '}
                <a href={`#${STRATEGIA_ANCHORS.model}`} className={TILE_FOOTER_ACTION_CLASS}>
                  Vai al portafoglio modello
                </a>
              </p>
            ))}
          </>
        )}
        <p>Nulla si scrive finché non premi «Salva i target».</p>
      </div>
    </>
  );

  return collapse ? (
    <Tile eyebrow="Effetto dei target" asideWhenClosed="cosa muoverebbero" reading={reading} collapse={collapse}>
      {body}
    </Tile>
  ) : (
    <Tile eyebrow="Effetto dei target" aside="oggi → target · si aggiorna mentre scrivi" reading={reading}>
      {body}
    </Tile>
  );
}
