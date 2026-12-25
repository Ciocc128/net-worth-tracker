'use client';

/**
 * The plot of «Mesi a confronto» (AndamentoTile.tsx; doc/cashflow-revisione/README.md § 5.2.1): each month's spending at
 * the same day, hung from the line of the mean. No line joins the points: a month does not follow from the one before
 * (D-CF42). A chunk of its own, drawn only when the view is open. Hand-written SVG in measured pixels, no Recharts.
 */

import { ChartHoverTip, CURRENT_SLOT_LABEL_CLASS, useChartHover } from '@/components/ui/chart-hover';
import { useElementHeight, useElementWidth } from '@/lib/hooks/useElementWidth';
import { useMediaQuery } from '@/lib/hooks/useMediaQuery';
import { DESKTOP_QUERY } from '@/lib/hooks/useCompactLayout';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { MONTHS_GUTTER, layoutMonthsComparison } from '@/lib/utils/monthsComparisonLayout';
import { MONTH_NAMES_SHORT } from '@/lib/utils/period';
import { MONTH_NAMES } from '@/lib/constants/months';
import type { MonthsComparison } from '@/lib/utils/spendingTrend';
import { cn } from '@/lib/utils';

const euro = (value: number) => cachedFormatCurrencyEUR(value, true);
/** The figure beside a point: the euro sign is on the three lines, twelve more would only be noise. */
const bare = (value: number) => euro(value).replace(/\s*€/, '');
/** Text over the lines and the stems stays readable on a ring of the tile's own colour. */
const HALO = { stroke: 'var(--card)', strokeWidth: 4, paintOrder: 'stroke' } as const;

interface MesiAConfrontoChartProps {
  comparison: MonthsComparison;
  /** The tile's reading, said before the months. */
  readingText: string;
}

export function MesiAConfrontoChart({ comparison, readingText }: MesiAConfrontoChartProps) {
  const [widthRef, width] = useElementWidth();
  const [heightRef, height] = useElementHeight();
  const compact = !useMediaQuery(DESKTOP_QUERY);
  const all = [...comparison.months, { ...comparison.current, kept: true }];
  const hover = useChartHover(all.length, 'slot');
  const hovered = hover.index !== null ? all[hover.index] : null;
  const delta = hovered ? hovered.value - comparison.average : 0;

  const label = [
    readingText,
    `Media ${euro(comparison.average)}, massimo ${euro(comparison.high.value)}, minimo ${euro(comparison.low.value)}.`,
    `${all.map((m) => `${MONTH_NAMES[m.month - 1]} ${m.year}: ${euro(m.value)}${m.kept ? '' : ' (fuori dalla media)'}`).join('; ')}.`,
  ].join(' ');

  const figures = all.map((m) => bare(m.value));
  const layout = width && height ? layoutMonthsComparison(comparison, figures, { width, height, compact }) : null;

  return (
    <div ref={widthRef} className="h-full w-full">
      <div ref={heightRef} className="relative h-full w-full" role="img" aria-label={label}>
        {layout && width && height && (
          <>
            <svg width={width} height={height} className="block overflow-visible" aria-hidden="true">
              {hover.index !== null && <rect x={hover.index * layout.slot} y={0} width={layout.slot} height={layout.axisY} fill="var(--foreground)" opacity={0.06} />}
              {(['high', 'low', 'average'] as const).map((id) => {
                const strong = id === 'average';
                return (
                  <line
                    key={id}
                    x1={0}
                    x2={layout.plotRight + 4}
                    y1={layout.references[id].y}
                    y2={layout.references[id].y}
                    stroke={strong ? 'var(--muted-foreground)' : 'var(--capital-invested)'}
                    strokeWidth={strong ? 1.75 : 1}
                    strokeDasharray={strong ? '5 4' : '2 3'}
                  />
                );
              })}
              {layout.marks.map((mark, i) => {
                const { year, month } = all[i];
                const key = `${year}-${month}`;
                if (!mark.kept && !mark.current) {
                  return <circle key={key} cx={mark.x} cy={mark.y} r={4} fill="var(--card)" stroke="var(--capital-invested)" strokeWidth={1.5} strokeDasharray="2 2" data-month-out={key} />;
                }
                return (
                  <g key={key} data-month-point={key}>
                    <line
                      x1={mark.x}
                      x2={mark.x}
                      y1={layout.references.average.y}
                      y2={mark.y}
                      stroke={mark.current ? 'var(--hero-series)' : 'var(--capital-invested)'}
                      strokeWidth={mark.current ? 4 : 3}
                    />
                    <circle cx={mark.x} cy={mark.y} r={mark.current ? 6 : 4.5} fill={mark.current ? 'var(--hero-series)' : 'var(--muted-foreground)'} stroke="var(--card)" strokeWidth={1.5} />
                  </g>
                );
              })}
              {layout.marks.map((mark, i) =>
                mark.label ? (
                  <text
                    key={`${all[i].year}-${all[i].month}`}
                    x={mark.label.x}
                    y={mark.label.y}
                    textAnchor={mark.label.anchor}
                    {...HALO}
                    className={cn('font-mono text-[11px] tabular-nums', mark.current ? 'fill-foreground font-semibold' : 'fill-muted-foreground')}
                  >
                    {mark.off === 'up' ? '↑ ' : mark.off === 'down' ? '↓ ' : ''}
                    {figures[i]}
                  </text>
                ) : null,
              )}
              {([['high', 'massimo', comparison.high.value], ['average', 'media', comparison.average], ['low', 'minimo', comparison.low.value]] as const).map(([id, word, value]) => (
                <text key={id} x={layout.plotRight + 9} y={layout.references[id].labelY} className="fill-muted-foreground text-[11px]">
                  <tspan>{word}</tspan>
                  <tspan x={layout.plotRight + 9} dy={13} className={cn('font-mono tabular-nums', id === 'average' && 'fill-foreground font-semibold')}>
                    {euro(value)}
                  </tspan>
                </text>
              ))}
            </svg>
            <div className="absolute bottom-0 left-0 grid items-center" style={{ right: MONTHS_GUTTER, gridTemplateColumns: `repeat(${all.length}, minmax(0, 1fr))` }}>
              {all.map((m, i) => (
                <span
                  key={`${m.year}-${m.month}`}
                  className={cn('text-center text-[11px]', i === all.length - 1 ? CURRENT_SLOT_LABEL_CLASS : 'text-muted-foreground', !m.kept && 'line-through opacity-70')}
                >
                  {compact ? MONTH_NAMES_SHORT[m.month - 1][0] : MONTH_NAMES_SHORT[m.month - 1]}
                </span>
              ))}
            </div>
            {hover.enabled && (
              <div className="absolute inset-y-0 left-0" style={{ right: MONTHS_GUTTER }} {...hover.handlers}>
                {hovered && hover.index !== null && (
                  <ChartHoverTip x={(hover.index + 0.5) / all.length} label={`${MONTH_NAMES[hovered.month - 1]} ${hovered.year}`}>
                    <span className="font-mono text-[13px] font-semibold tabular-nums text-card-foreground">{euro(hovered.value)}</span>
                    <span className="text-muted-foreground">
                      {Math.round(Math.abs(delta)) === 0 ? 'come la media' : `${euro(Math.abs(delta))} ${delta > 0 ? 'sopra' : 'sotto'} la media`}
                    </span>
                    {!hovered.kept && <span className="text-muted-foreground">fuori dalla media</span>}
                  </ChartHoverTip>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
