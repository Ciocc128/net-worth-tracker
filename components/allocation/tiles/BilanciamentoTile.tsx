'use client';

/**
 * BILANCIAMENTO — «quanto sono lontano dal piano?»: the band toggle as the aside, the ring of the band
 * states beside two KPIs (three under leverage), the ring's legend, the current and the target mix as
 * two stacked bars over ONE legend, and a footer on what the total holds but cannot move and what it
 * leaves out.
 *
 * Two measurements on purpose (D-RB6, doc/ribilanciamento-2027/README.md § 5.6). «Fuori posizione» is
 * band-INDEPENDENT (`computeBalanceScore`): it follows the convergence whatever band is picked. The
 * ring and «Fuori banda» are the band's: one arc per class in the colour of its state, «N su M in
 * banda» in the middle — they move with the toggle in the aside. The score this ring used to carry
 * («Allineato al 92%» with every class in band) is gone. A drift is neither a gain nor a loss: nothing
 * here wears a sign token — the arcs take the action hues, every figure stays `text-foreground`.
 *
 * Two bars over one legend, rather than a legend per bar: the question is the DISTANCE between
 * the two mixes, and two tracks sharing a left edge show it as a misalignment of segment
 * boundaries; «58,3% → 55%» beside each swatch says the same distance in numbers, once.
 *
 * At `desktop:` the tile ends on Per classe's line (TB2, doc/tile-senza-buchi/README.md § 5). In the room it is given the
 * legend becomes one row a class, with the euro of both sides, then the ring and the two bars grow. The tile
 * computes nothing: figures come from `allocazioneSummary.ts`, words from `allocazioneNarrative.ts`.
 */

import type { ReactNode } from 'react';
import type { Narrative } from '@/lib/utils/narrative';
import type { RebalanceBand } from '@/lib/utils/allocationUtils';
import { BILANCIAMENTO_MISALLOCATION_BLOCK, buildCompositionLegend, type CompositionPair, type CompositionSegment } from '@/lib/utils/allocazioneSummary';
import { formatLeverage } from '@/lib/utils/allocazioneNarrative';
import type { UntargetedWealth } from '@/lib/utils/allocazioneSummary';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { formatPercentage } from '@/lib/services/chartService';
import { useChartColors } from '@/lib/hooks/useChartColors';
import { CHART_COLORS } from '@/lib/constants/colors';
import { cn } from '@/lib/utils';
import { LIFTED_FIGURE_CLASS, Tile, TILE_SUB_EYEBROW_CLASS } from '@/components/ui/tile';
import { NarrativeText } from '@/components/ui/narrative-text';
import { CompositionBar, type CompositionBarSegment } from '@/components/ui/composition-bar';
import { BandToggle } from '@/components/allocation/BandToggle';
import { BandRing, BAND_STATE_ACTION, type BandRingArc } from '@/components/allocation/BandRing';
import { useActionColors } from '@/lib/hooks/useActionColors';
import { useMediaQuery } from '@/lib/hooks/useMediaQuery';
import { DESKTOP_QUERY } from '@/lib/hooks/useCompactLayout';
import { useElementHeight, useElementWidth } from '@/lib/hooks/useElementWidth';
import { useFillRows } from '@/lib/hooks/useFillRows';
import { GROW_STEP, growSteps } from '@/lib/utils/tileFill';

/** The one block of this tile a strip cell can lift: the «Fuori posizione» KPI (its value; the caption stays). */
export type BilanciamentoLiftedBlock = typeof BILANCIAMENTO_MISALLOCATION_BLOCK;

/** Narrows the `string[]` of `liftedBlocks` at the call site, the convention of every lifting tile (`LIFTED_FIGURE_CLASS`). */
export function isBilanciamentoLiftedBlock(block: string): block is BilanciamentoLiftedBlock {
  return block === BILANCIAMENTO_MISALLOCATION_BLOCK;
}

interface BilanciamentoTileProps {
  /** `describeBalance(...)`. */
  reading: Narrative;
  /**
   * The blocks the verdict's strip already prints, hidden below `desktop:` (The Lifted-Figure Rule):
   * `liftedBlocks(strip, 'alloc-bilanciamento').filter(isBilanciamentoLiftedBlock)`. Only the KPI's
   * VALUE hides; «… € da spostare», which nothing else prints, stays under the label.
   */
  liftedFigures?: readonly BilanciamentoLiftedBlock[];
  band: RebalanceBand;
  onBandChange: (band: RebalanceBand) => void;
  /** The band of the saved rule (AR4): the line under the pill says whether the pill is it or a trial. */
  ruleBand: RebalanceBand;
  /** One arc per active class: its target and its state against the band (D-RB6). */
  bandArcs: BandRingArc[];
  /** `describeBandRing(...)`, the ring's accessible name. */
  ringLabel: string;
  /** Share of the allocated total that sits in the wrong class, and the euro it amounts to. */
  misallocationPct: number;
  misallocationValue: number;
  outOfBandCount: number;
  classCount: number;
  /** `describeOutOfBandCaption(...)`: «Obbligazioni sopra, Azioni sotto». */
  outOfBandCaption: string;
  /** The third KPI, only when the portfolio or its target is leveraged. */
  leverage: { current: number; target: number } | null;
  /** AR5 (D-RA6): the third KPI of a portfolio with no leverage but wealth in classes the targets leave out. */
  untargeted?: UntargetedWealth | null;
  /** `buildCompositionPair(...)`. */
  composition: CompositionPair;
  /** Each class's euro today and at its target, for the legend's rows; the page's banded allocation. */
  classValues?: Record<string, { currentValue: number; targetValue: number }>;
  /** `describeBalanceFooter(...)`; null when nothing is frozen or excluded. */
  footer: Narrative | null;
  className?: string;
}

const BAND_STATE_WORD = { in: 'in banda', above: 'sopra', below: 'sotto' } as const;

/** One class of the legend as a row (`useFillRows`). */
const LEGEND_ROW_HEIGHT = 32;
/**
 * The two bars together may grow by this much in the tile's room. A bar (10px) is shorter than its label's line (16px),
 * and what it grows up to there costs the tile nothing: only the rest is asked of the room, or it would never settle.
 */
const BARS_GROW_MAX = 32;
const BAR_FREE_GROWTH = 6;
/**
 * The ring, 84px: at `desktop:` it is drawn at `RING_DESKTOP` where the figures beside it are at least that tall, which
 * costs the tile nothing, and in the room it goes on past their height up to `RING_MAX`. Its column is as wide as the
 * ring can get (`RING_SHARE` of the tile), whatever its size now: were it to follow the ring, the figures beside it
 * would wrap differently at every step and the room would never settle.
 */
const RING_SIZE = 84;
const RING_DESKTOP = 132;
const RING_MAX = 200;
const RING_SHARE = 0.28;

const KPI_VALUE_CLASS = 'mt-1.5 font-mono text-[22px] font-bold leading-none tracking-[0.01em] tabular-nums text-foreground';

function Kpi({ label, value, caption, lifted = false }: { label: string; value: ReactNode; caption: string; lifted?: boolean }) {
  return (
    <div className="min-w-0">
      <p className={TILE_SUB_EYEBROW_CLASS}>{label}</p>
      <p className={cn(KPI_VALUE_CLASS, lifted && LIFTED_FIGURE_CLASS)}>{value}</p>
      <p className="mt-1.5 text-[11px] leading-[1.4] text-muted-foreground">{caption}</p>
    </div>
  );
}

function describeBar(kind: string, segments: CompositionBarSegment[]): string {
  return `Composizione ${kind}: ${segments.map((segment) => `${segment.label} ${formatPercentage(segment.displayPct ?? segment.pct, 1)}`).join(', ')}`;
}

/** A label in the sub-eyebrow register and the bar; the two rows share the label width so the tracks align. */
function BarRow({ label, segments, ariaLabel, extraHeight }: { label: string; segments: CompositionBarSegment[]; ariaLabel: string; extraHeight: number }) {
  return (
    <div className="flex items-center gap-3">
      <span className={cn(TILE_SUB_EYEBROW_CLASS, 'w-14 shrink-0')}>{label}</span>
      <div className="min-w-0 flex-1">
        <CompositionBar segments={segments} ariaLabel={ariaLabel} showLegend={false} extraHeight={extraHeight} />
      </div>
    </div>
  );
}

export function BilanciamentoTile({
  reading,
  liftedFigures = [],
  band,
  onBandChange,
  ruleBand,
  bandArcs,
  ringLabel,
  misallocationPct,
  misallocationValue,
  outOfBandCount,
  classCount,
  outOfBandCaption,
  leverage,
  untargeted = null,
  composition,
  classValues,
  footer,
  className,
}: BilanciamentoTileProps) {
  const chartColors = useChartColors();
  const actionColors = useActionColors();
  // The ring's legend: each state with the classes in it, only the states present (the sketch).
  const legendStates = (['in', 'above', 'below'] as const)
    .map((state) => ({ state, labels: bandArcs.filter((arc) => arc.state === state).map((arc) => arc.label) }))
    .filter((entry) => entry.labels.length > 0);
  // The class's slot is fixed by ASSET_CLASS_CHART_INDEX, so a class is the same hue here and on Storico.
  const colorOf = (segment: { chartIndex: number }): string =>
    chartColors[segment.chartIndex] ?? CHART_COLORS[segment.chartIndex] ?? CHART_COLORS[0];
  const toBarSegment = (segment: CompositionSegment): CompositionBarSegment => ({
    key: segment.key,
    label: segment.label,
    pct: segment.pct,
    ...(segment.displayPct !== undefined ? { displayPct: segment.displayPct } : {}),
    color: colorOf(segment),
  });

  const currentSegments = composition.current.map(toBarSegment);
  const targetSegments = composition.target.map(toBarSegment);
  const hasTarget = targetSegments.length > 0;
  const legend = buildCompositionLegend(composition);
  const legendLabel = hasTarget ? 'Classi: corrente → target' : 'Classi: corrente';
  const legendFigures = (entry: (typeof legend)[number]) =>
    `${entry.current === null ? '—' : formatPercentage(entry.current, 1)}${hasTarget ? ` → ${entry.target === null ? '—' : formatPercentage(entry.target, 0)}` : ''}`;

  // The room beside a taller Per classe (D-TL2): the legend in rows on two columns, then on one with the euro, then the
  // charts. The wrapped legend keeps its place under the rows, so what they take is only what they add to it.
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const [legendRef, legendHeight] = useElementHeight();
  const [figuresRef, figuresHeight] = useElementHeight();
  const [blockRef, blockWidth] = useElementWidth();
  const ringColumn = isDesktop && blockWidth !== null ? Math.max(RING_DESKTOP, Math.min(RING_MAX, Math.round(blockWidth * RING_SHARE))) : null;
  const extraOf = (rows: number) => (legendHeight === null ? 0 : Math.max(0, rows * LEGEND_ROW_HEIGHT - legendHeight));
  const oneColumn = extraOf(legend.length);
  const twoColumns = legend.length > 2 ? extraOf(Math.ceil(legend.length / 2)) : 0;
  const legendForms = twoColumns > 0 ? [twoColumns, oneColumn - twoColumns] : oneColumn > 0 ? [oneColumn] : [];
  const ringOwn = isDesktop && figuresHeight !== null && figuresHeight >= RING_DESKTOP ? RING_DESKTOP : RING_SIZE;
  const ringBlock = Math.max(ringOwn, figuresHeight ?? 0);
  const [fillBoxRef, fill] = useFillRows(
    isDesktop
      ? [legendForms, currentSegments.length > 0 && hasTarget ? growSteps(BARS_GROW_MAX) : [], growSteps((ringColumn ?? 0) - ringBlock)]
      : [[], [], []],
  );
  const legendInRows = fill.counts[0] > 0;
  const legendOnTwo = legendInRows && fill.counts[0] < legendForms.length;
  const legendRows = legendOnTwo ? Math.ceil(legend.length / 2) : legend.length;
  const rowsExtra = legendOnTwo ? twoColumns : oneColumn;
  const barsGrow = fill.counts[1] * GROW_STEP;
  const barExtra = barsGrow > 0 ? BAR_FREE_GROWTH + barsGrow / 2 : 0;
  const ringGrow = fill.counts[2] * GROW_STEP;
  const ringSize = ringGrow > 0 ? ringBlock + ringGrow : ringOwn;

  return (
    <Tile
      eyebrow="Bilanciamento"
      aside={<BandToggle band={band} onChange={onBandChange} ruleBand={ruleBand} />}
      reading={reading}
      className={className}
      ariaLabel="Bilanciamento dell'allocazione"
    >
      <div ref={fillBoxRef} className="mt-4 flex flex-1 flex-col desktop:mb-3.5">
      <div style={fill.contentStyle} className="flex flex-col">
      <div ref={blockRef} data-fill-grow={ringGrow} className="flex items-center gap-5 desktop:flex-[2_0_auto]">
        <div className="flex shrink-0 justify-center" style={ringColumn === null ? undefined : { width: ringColumn }}>
          <BandRing arcs={bandArcs} label={ringLabel} extraSize={ringSize - RING_SIZE} />
        </div>
        <div ref={figuresRef} className="grid min-w-0 flex-1 grid-cols-2 gap-x-4 gap-y-3">
          <Kpi
            label="Fuori posizione"
            value={formatPercentage(misallocationPct, 1)}
            caption={`${cachedFormatCurrencyEUR(misallocationValue, true)} da spostare`}
            lifted={liftedFigures.includes(BILANCIAMENTO_MISALLOCATION_BLOCK)}
          />
          <Kpi
            label="Fuori banda"
            value={
              <>
                {outOfBandCount}{' '}
                <span className="text-[13px] font-normal tracking-normal text-muted-foreground">su {classCount}</span>
              </>
            }
            caption={outOfBandCaption}
          />
          {untargeted && !leverage && (
            <Kpi
              label="Senza target"
              value={formatPercentage(untargeted.pct, 0)}
              caption={[cachedFormatCurrencyEUR(untargeted.value, true), ...(untargeted.labels.length > 0 ? [untargeted.labels.join(', ')] : [])].join(' · ')}
            />
          )}
          {leverage && <Kpi label="Leva" value={formatLeverage(leverage.current)} caption={`target ${formatLeverage(leverage.target)}`} />}
        </div>
      </div>

      {legendStates.length > 0 && (
        <div className="mt-3 desktop:flex-[1_0_auto]">
          <ul className="flex flex-wrap gap-x-4 gap-y-1" aria-label="Stati delle classi nell'anello">
            {legendStates.map((entry) => (
              <li key={entry.state} className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: actionColors[BAND_STATE_ACTION[entry.state]] }} aria-hidden="true" />
                <span>
                  {BAND_STATE_WORD[entry.state]} · {entry.labels.join(', ')}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-[11px] text-muted-foreground">archi lunghi quanto il target</p>
        </div>
      )}

      {currentSegments.length > 0 && (
        <div className="mt-4 flex flex-col gap-2.5" style={legendInRows ? { flex: `${legendRows} 0 auto` } : undefined}>
          <div data-fill-grow={barsGrow} className="flex flex-col gap-2.5">
            <BarRow label="Corrente" segments={currentSegments} ariaLabel={describeBar('corrente', currentSegments)} extraHeight={barExtra} />
            {hasTarget && <BarRow label="Target" segments={targetSegments} ariaLabel={describeBar('target', targetSegments)} extraHeight={barExtra} />}
          </div>
          <div className={cn('relative', legendInRows && 'flex-auto')}>
          <ul ref={legendRef} className={cn('flex flex-wrap gap-x-4 gap-y-1.5', legendInRows && 'invisible')} aria-label={legendLabel} aria-hidden={legendInRows || undefined}>
            {legend.map((entry) => (
              <li key={entry.key} className="flex items-center gap-1.5">
                <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ backgroundColor: colorOf(entry) }} aria-hidden="true" />
                <span className="text-[11px] text-muted-foreground">{entry.label}</span>
                <span className="font-mono text-[11px] tabular-nums text-foreground">{legendFigures(entry)}</span>
              </li>
            ))}
          </ul>
          {legendInRows && (
            <>
              <div data-fill-row="" style={{ height: rowsExtra }} aria-hidden="true" />
              <ul className={cn('absolute inset-0', legendOnTwo ? 'grid auto-rows-fr grid-cols-2 gap-x-6' : 'flex flex-col')} aria-label={legendLabel} data-testid="bilanciamento-legend-rows">
                {legend.map((entry, index) => {
                  const values = legendOnTwo ? undefined : classValues?.[entry.key];
                  return (
                    <li key={entry.key} className={cn('flex min-h-0 min-w-0 flex-1 items-center gap-2 border-border text-[12px]', index >= (legendOnTwo ? 2 : 1) && 'border-t')}>
                      <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ backgroundColor: colorOf(entry) }} aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate text-foreground">{entry.label}</span>
                      <span className="shrink-0 font-mono tabular-nums text-foreground">{legendFigures(entry)}</span>
                      {values && (
                        <span className="w-[176px] shrink-0 text-right font-mono text-[11px] tabular-nums text-muted-foreground">
                          {cachedFormatCurrencyEUR(values.currentValue, true)}
                          {hasTarget && ` → ${entry.target === null ? '—' : cachedFormatCurrencyEUR(values.targetValue, true)}`}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          </div>
        </div>
      )}
      </div>
      <div style={fill.creditStyle} data-fill-credit="" aria-hidden="true" />
      </div>

      {footer && (
        <div className="mt-auto border-t border-border pt-3.5">
          <NarrativeText segments={footer} className="text-[11px] leading-[1.5] text-muted-foreground" figureClassName="font-medium text-foreground" />
        </div>
      )}
    </Tile>
  );
}
