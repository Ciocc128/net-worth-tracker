'use client';

/**
 * The plot of «Andamento del mese» (AndamentoTile.tsx), a chunk of its own: recharts is the heavy part of the
 * tile and Tracciamento draws it only for a month, so the tab's first load never carries it
 * (`lazyComponent`, doc/guide/velocita.md). Fed by `buildTrendData`; the words and the pill stay in the tile.
 */

import { useId } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  useActiveTooltipLabel,
  usePlotArea,
  useXAxisScale,
  useYAxisScale,
} from '@/components/ui/charts/recharts';
import { useChartMotion } from '@/lib/hooks/useChartMotion';
import { useMediaQuery } from '@/lib/hooks/useMediaQuery';
import { DESKTOP_QUERY } from '@/lib/hooks/useCompactLayout';
import { MONTH_NAMES_SHORT } from '@/lib/utils/period';
import { scissorsAt, scissorsRestDay, type SpendingTrend, type TrendComparison } from '@/lib/utils/spendingTrend';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { MONTH_NAMES } from '@/lib/constants/months';
import { CHART_TICK_STYLE } from '@/components/cashflow/costCenterStyles';

interface TrendDatum {
  day: number;
  spent: number | null;
  calendar: number | null;
  comparison: number | null;
  /** The highest normal month at this day (the scissors' top, D-CF36): only for the y domain, never drawn as a series. */
  high: number | null;
}

const TOOLTIP_STYLE = {
  backgroundColor: 'var(--card)',
  border: '1px solid var(--border)',
  borderRadius: '8px',
  padding: '8px 10px',
  boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
  maxWidth: 260,
} as const;

/**
 * The ordinate's tick: thousands keep one decimal when the step is not whole («0,5k €», «1,5k €»). The shared
 * `formatCurrencyCompact` rounds to the thousand, so a month under ~3.000 € whose ticks sit at 500 € steps read
 * «1k € · 1k € · 2k €» — repeated and wrong labels on the axis.
 */
export function formatTrendTick(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${(value / 1_000_000).toLocaleString('it-IT', { useGrouping: 'always', maximumFractionDigits: 1 })} Mln\u00A0€`;
  if (abs >= 1_000) return `${(value / 1_000).toLocaleString('it-IT', { useGrouping: 'always', maximumFractionDigits: 1 })}k\u00A0€`;
  return `${Math.round(value)}\u00A0€`;
}

/** The days the axis names: the first, the 8th, 15th, 22nd and the last of the month. */
export function trendAxisTicks(daysInMonth: number): number[] {
  return [...new Set([1, 8, 15, 22, daysInMonth])];
}

/**
 * The chart's rows (module-level and pure so the tile stays a layout): the spent area runs to today,
 * the calendar line starts AT today's value (so the two touch) and runs to the month's last day, the
 * comparison covers the whole axis. A past month has no calendar, a future one has no area.
 */
export function buildTrendData(trend: SpendingTrend, chosen: TrendComparison | null): TrendDatum[] {
  const spentDays = trend.spent.length;
  const showCalendar = trend.scheduledTotal > 0;
  return Array.from({ length: trend.daysInMonth }, (_, i) => {
    const day = i + 1;
    return {
      day,
      spent: day <= spentDays ? trend.spent[i] : null,
      calendar: showCalendar && day >= Math.max(spentDays, 1) ? trend.withCalendar[i] : null,
      comparison: chosen?.series?.[i] ?? null,
      high: trend.envelope ? (trend.envelope.high[i]?.value ?? null) : null,
    };
  });
}

/**
 * The y domain's top: the highest value drawn, and always the ceiling with a margin above it so the «oltre il tetto»
 * zone has room (D-CF8); with the scissors drawn, their top on every day too, so the capsule never leaves the plot
 * (D-CF36). `null` = let the chart decide (no ceiling and no scissors to keep in view).
 */
export function trendYMax(data: readonly TrendDatum[], cap: number | null, withScissors = false): number | null {
  if (!cap && !withScissors) return null;
  let max = cap ?? 0;
  for (const d of data) {
    for (const v of [d.spent, d.calendar, d.comparison, withScissors ? d.high : null]) if (v !== null && v > max) max = v;
  }
  if (max <= 0) return null;
  const withRoom = cap && max === cap ? cap * 1.25 : max * 1.08;
  return Math.ceil(withRoom / 100) * 100;
}

/** Where the two labels of the capsule sit: never clipped, never on each other (D-CF36). */
export interface ScissorsLabelLayout {
  /** The labels' x and anchor: right of the capsule, left of it in the last third of the month. */
  x: number;
  anchor: 'start' | 'end';
  /** Baselines of the top («novembre 2.075 €») and the bottom («aprile 1.403 €») label. */
  topY: number;
  bottomY: number;
}

/** The two labels' line height and the gap between the capsule and the text. */
const SCISSORS_LINE = 12;
const SCISSORS_GAP = 8;

/**
 * The labels of the capsule at `cx` from `yHigh` (top, smaller y) to `yLow`, inside the plot `[top, bottom]` and
 * `[left, right]`: beside the capsule's two ends, pushed apart when closer than a line, pushed back inside the plot
 * when they would leave it. Pure, so the geometry is tested without a chart.
 */
export function layoutScissorsLabels(
  cx: number,
  yHigh: number,
  yLow: number,
  plot: { left: number; right: number; top: number; bottom: number },
  inLastThird: boolean,
): ScissorsLabelLayout {
  const anchor = inLastThird ? 'end' : 'start';
  const x = inLastThird ? Math.max(plot.left, cx - SCISSORS_GAP) : Math.min(plot.right, cx + SCISSORS_GAP);
  let topY = yHigh - 3;
  let bottomY = yLow + SCISSORS_LINE - 2;
  if (bottomY - topY < SCISSORS_LINE + 2) {
    const mid = (topY + bottomY) / 2;
    topY = mid - (SCISSORS_LINE + 2) / 2;
    bottomY = mid + (SCISSORS_LINE + 2) / 2;
  }
  const minTop = plot.top + SCISSORS_LINE - 2;
  const maxBottom = plot.bottom - 3;
  if (topY < minTop) {
    bottomY += minTop - topY;
    topY = minTop;
  }
  if (bottomY > maxBottom) {
    topY -= bottomY - maxBottom;
    bottomY = maxBottom;
  }
  return { x, anchor, topY, bottomY };
}

/**
 * «La forbice di oggi» (D-CF36): a vertical capsule from the lowest to the highest normal month at the day, with the
 * month and the figure at its two ends. At rest on `restDay` (today; a closed month's last day); with the pointer
 * on the plot it follows the day under it, and back on `restDay` when the pointer leaves. Drawn last, over the series.
 */
function ScissorsCapsule({ trend, restDay }: { trend: SpendingTrend; restDay: number }) {
  const plot = usePlotArea();
  const xScale = useXAxisScale();
  const yScale = useYAxisScale();
  const active = useActiveTooltipLabel();
  const hovered = typeof active === 'number' ? active : typeof active === 'string' && active !== '' ? Number(active) : null;
  const day = hovered !== null && Number.isFinite(hovered) ? hovered : restDay;
  const scissors = scissorsAt(trend, day);
  if (!plot || !xScale || !yScale || !scissors) return null;
  const cx = Number(xScale(day));
  const yHigh = Number(yScale(scissors.high.value));
  const yLow = Number(yScale(scissors.low.value));
  if (![cx, yHigh, yLow].every(Number.isFinite)) return null;
  const height = Math.max(yLow - yHigh, 8);
  const top = yLow - yHigh < 8 ? (yHigh + yLow) / 2 - 4 : yHigh;
  const labels = layoutScissorsLabels(
    cx,
    yHigh,
    yLow,
    { left: plot.x, right: plot.x + plot.width, top: plot.y, bottom: plot.y + plot.height },
    day > (trend.daysInMonth * 2) / 3,
  );
  const text = (point: { month: number; value: number }) => `${MONTH_NAMES[point.month - 1].toLowerCase()} ${cachedFormatCurrencyEUR(point.value, true)}`;
  const labelProps = {
    x: labels.x,
    textAnchor: labels.anchor,
    fontSize: 10.5,
    fill: 'var(--muted-foreground)',
    stroke: 'var(--card)',
    strokeWidth: 3,
    paintOrder: 'stroke',
    className: 'font-mono tabular-nums',
  } as const;
  return (
    <g pointerEvents="none" data-scissors-day={day}>
      <rect x={cx - 4} y={top} width={8} height={height} rx={4} fill="var(--capital-invested)" fillOpacity={0.5} />
      <text {...labelProps} y={labels.topY}>
        {text(scissors.high)}
      </text>
      <text {...labelProps} y={labels.bottomY}>
        {text(scissors.low)}
      </text>
    </g>
  );
}

interface TrendTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: TrendDatum }>;
  monthShort: string;
  comparisonLabel: string | null;
}

function TrendTooltip({ active, payload, monthShort, comparisonLabel }: TrendTooltipProps) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  const mine = point.spent ?? point.calendar;
  return (
    <div style={TOOLTIP_STYLE} className="flex flex-col gap-1 text-[11px]">
      <span className="font-mono text-xs font-medium text-muted-foreground">
        {point.day} {monthShort}
      </span>
      {mine !== null && (
        <span className="text-muted-foreground">
          {point.spent !== null ? 'Speso' : 'Con il calendario'}{' '}
          <span className="font-mono text-[13px] font-semibold tabular-nums text-card-foreground">{cachedFormatCurrencyEUR(mine, true)}</span>
        </span>
      )}
      {comparisonLabel && point.comparison !== null && (
        <span className="text-muted-foreground">
          {comparisonLabel} <span className="font-mono font-semibold tabular-nums text-card-foreground">{cachedFormatCurrencyEUR(point.comparison, true)}</span>
        </span>
      )}
    </div>
  );
}


interface AndamentoChartProps {
  trend: SpendingTrend;
  chosen: TrendComparison | null;
  comparisonColor: string;
  ariaLabel: string;
  /** The monthly ceiling for a running or future month; null draws no zone. */
  cap?: number | null;
}

export function AndamentoChart({ trend, chosen, comparisonColor, ariaLabel, cap = null }: AndamentoChartProps) {
  const chartMotion = useChartMotion();
  const gradientId = useId().replace(/:/g, '');
  const finePointer = useMediaQuery('(pointer: fine)');
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const data = buildTrendData(trend, chosen);
  const monthName = MONTH_NAMES[trend.month - 1];
  const monthShort = MONTH_NAMES_SHORT[trend.month - 1];
  const showCalendar = trend.scheduledTotal > 0;
  const hasArea = trend.spent.length > 0;
  // The scissors only from `desktop:` with a mouse (D-CF36): below it the plot keeps the curve, the mean and the zone.
  const restDay = scissorsRestDay(trend);
  const showScissors = finePointer && desktop && trend.envelope !== null && restDay !== null;
  const yMax = trendYMax(data, cap, showScissors);

  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart
        data={data}
        margin={{ top: 8, right: 16, left: 0, bottom: 0 }}
        role="img"
        aria-label={ariaLabel}
        accessibilityLayer={false}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--hero-series)" stopOpacity={0.35} />
            <stop offset="100%" stopColor="var(--hero-series)" stopOpacity={0.02} />
          </linearGradient>
          {/* The zone above the ceiling: the theme's third colour, stronger at the line and fading upward (D-CF8). */}
          <linearGradient id={`${gradientId}-cap`} x1="0" y1="1" x2="0" y2="0">
            <stop offset="0%" stopColor="var(--chart-3)" stopOpacity={0.24} />
            <stop offset="100%" stopColor="var(--chart-3)" stopOpacity={0.06} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
        <XAxis dataKey="day" ticks={trendAxisTicks(trend.daysInMonth)} tick={CHART_TICK_STYLE} axisLine={false} tickLine={false} interval={0} />
        <YAxis tickFormatter={formatTrendTick} tick={CHART_TICK_STYLE} axisLine={false} tickLine={false} width={52} domain={[0, yMax ?? 'auto']} allowDataOverflow={false} />
        {finePointer && (
          <Tooltip
            content={<TrendTooltip monthShort={monthShort} comparisonLabel={chosen?.label ?? null} />}
            cursor={{ stroke: 'var(--foreground)', strokeOpacity: 0.25, strokeWidth: 1 }}
          />
        )}
        {cap !== null && yMax !== null && (
          <ReferenceArea
            y1={cap}
            y2={yMax}
            fill={`url(#${gradientId}-cap)`}
            stroke="none"
            ifOverflow="hidden"
            label={{ value: `oltre il tetto di ${cachedFormatCurrencyEUR(cap, true)}`, position: 'insideBottomLeft', fontSize: 10, fill: 'var(--muted-foreground)' }}
          />
        )}
        {trend.today !== null && <ReferenceLine x={trend.today} stroke="var(--muted-foreground)" strokeOpacity={0.6} strokeDasharray="2 3" />}
        {chosen && (
          <Line
            {...chartMotion}
            type="monotone"
            dataKey="comparison"
            name={chosen.label}
            stroke={comparisonColor}
            strokeWidth={1.75}
            strokeDasharray="5 4"
            dot={false}
            activeDot={false}
          />
        )}
        {showCalendar && (
          <Line
            {...chartMotion}
            type="stepAfter"
            dataKey="calendar"
            name="Già in calendario"
            stroke="var(--hero-series)"
            strokeOpacity={0.7}
            strokeWidth={2}
            strokeDasharray="3 3"
            dot={false}
            activeDot={false}
          />
        )}
        {hasArea && (
          <Area
            {...chartMotion}
            type="monotone"
            dataKey="spent"
            name={`${monthName} ${trend.year}`}
            stroke="var(--hero-series)"
            strokeWidth={2}
            fill={`url(#${gradientId})`}
            dot={false}
            activeDot={{ r: 4, strokeWidth: 1.5, stroke: 'var(--foreground)', fill: 'var(--hero-series)' }}
          />
        )}
        {showScissors && restDay !== null && <ScissorsCapsule trend={trend} restDay={restDay} />}
      </ComposedChart>
    </ResponsiveContainer>
  );
}
