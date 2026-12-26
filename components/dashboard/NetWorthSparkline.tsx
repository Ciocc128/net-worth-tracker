'use client';

/**
 * HERO SPARKLINE — net worth trend over historical snapshots.
 *
 * Intentionally minimal: no axes, no grid, no legend. The variation chips above already
 * carry the numeric context; this chart adds the visual shape of the trend. With
 * `interactive`, a mouse over the plot names the nearest snapshot (desktop only — see
 * components/ui/chart-hover.tsx); the overlay positions against the caller's `relative` box,
 * the same one that holds the absolute SVG.
 *
 * Props:
 *   filled      — renders an area chart with gradient fill (edge-to-edge in hero card via parent -mx)
 *   color       — stroke and gradient color; accepts CSS vars like "var(--chart-1)"
 *   height      — SVG height in px (default 48)
 *   interactive — hover reading of each point (requires a positioned parent, as the hero tile's)
 *   reference   — a second, dashed line on the same scale (Previdenza's paid-in capital), one entry per
 *                 point and null only before it starts; the room between the two lines is tinted. Without
 *                 it nothing about the chart changes.
 *
 * When filled=true, start/end labels are NOT rendered internally — the parent
 * is expected to render them outside the component (below the -mx container).
 * When filled=false (default), labels are rendered inline as before.
 */

import { useEffect, useId, useRef, useState } from 'react';
import { DashboardOverviewSparklinePoint } from '@/types/dashboardOverview';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { MONTH_NAMES_SHORT } from '@/lib/utils/period';
import { ChartHoverTip, useChartHover } from '@/components/ui/chart-hover';

interface NetWorthSparklineProps {
  data: DashboardOverviewSparklinePoint[];
  filled?: boolean;   // default false — add area gradient when true
  color?: string;     // default "var(--chart-2)"
  height?: number;    // default 48
  interactive?: boolean; // default false
  /** `values` has one entry per point of `data`; the labels name the two lines in the hover reading. */
  reference?: { values: Array<number | null>; label: string; valueLabel: string };
}

/**
 * Catmull-Rom → cubic Bézier conversion.
 * Produces a smooth SVG path through all data points, or its stretch between two of them
 * (the points outside it still bend its ends).
 */
function catmullRomPath(pts: [number, number][], from = 0, to = pts.length - 1): string {
  if (pts.length < 2) return '';
  const d: string[] = [`M ${pts[from][0]},${pts[from][1]}`];
  for (let i = from; i < to; i++) {
    const p0 = pts[Math.max(i - 1, 0)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(i + 2, pts.length - 1)];
    const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
    const cp1y = p1[1] + (p2[1] - p0[1]) / 6;
    const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
    const cp2y = p2[1] - (p3[1] - p1[1]) / 6;
    d.push(`C ${cp1x},${cp1y} ${cp2x},${cp2y} ${p2[0]},${p2[1]}`);
  }
  return d.join(' ');
}

export function NetWorthSparkline({
  data,
  filled = false,
  color = 'var(--chart-2)',
  height = 48,
  interactive = false,
  reference,
}: NetWorthSparklineProps) {
  const [ready, setReady] = useState(false);
  // Hooks before the early return: the hover state exists whether or not the chart renders.
  const hover = useChartHover(data.length, 'nearest');
  const rafRef = useRef<number | null>(null);
  // useId gives a stable per-instance ID so multiple sparklines don't conflict on gradient IDs
  const uid = useId();
  const gradId = `spark-grad-${uid.replace(/:/g, '')}`;

  useEffect(() => {
    // Defer one rAF tick so the browser finishes layout before we paint SVG.
    rafRef.current = requestAnimationFrame(() => setReady(true));
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  if (!ready || data.length < 2) return null;

  const values = data.map(d => d.totalNetWorth);
  const referenceValues = reference?.values.filter((v): v is number => v !== null) ?? [];
  const minVal = Math.min(...values, ...referenceValues);
  const maxVal = Math.max(...values, ...referenceValues);
  const range = maxVal - minVal || 1;

  // Coordinate space: W=100 (percentage), H=height (px)
  const W = 100;
  const H = height;
  const padT = 4;
  const padB = 4;
  const innerH = H - padT - padB;

  const toPoint = (v: number, i: number): [number, number] => [
    (i / (values.length - 1)) * W,
    padT + innerH - ((v - minVal) / range) * innerH,
  ];
  const pts = values.map(toPoint);
  // The same smoothing as the value: it is linear in the figures, so where the two are equal month after
  // month the curves coincide between the months too.
  const linePath = catmullRomPath(pts);
  const refStart = reference?.values.findIndex((v) => v !== null) ?? -1;
  const refPts = refStart < 0 ? [] : reference!.values.slice(refStart).map((v, i) => toPoint(v ?? minVal, refStart + i));
  // The line starts mid-curve: before it, a point as far from the value as its first one, so both bend alike there.
  const lead: [number, number][] =
    refStart > 0 ? [[pts[refStart - 1][0], pts[refStart - 1][1] + refPts[0][1] - pts[refStart][1]]] : [];
  const refCurve = [...lead, ...refPts];
  const refPath = refPts.length >= 2 ? catmullRomPath(refCurve, lead.length) : null;
  // The value curve's own stretch over the same months, closed backwards along the reference.
  const gapPath = refPath ? `${catmullRomPath(pts, refStart)} ${catmullRomPath([...refCurve].reverse(), 0, refPts.length - 1).replace(/^M/, 'L')} Z` : null;

  const isPositive = values[values.length - 1] >= values[0];
  // When filled, use the caller-provided CSS-var color for stroke (the hero always
  // passes filled=true with color="var(--chart-1)").
  // When unfilled, fall back to the theme-aware sign tokens so the stroke follows the
  // active theme — never a hardcoded hex (see DESIGN.md "The Sign-Color Token Rule").
  const strokeColor = filled
    ? color
    : isPositive
      ? 'var(--positive)'
      : 'var(--destructive)';

  const areaPath = filled
    ? `${linePath} L ${pts[pts.length - 1][0]},${H} L ${pts[0][0]},${H} Z`
    : null;

  const showHover = interactive && hover.enabled;
  const hoveredIndex = showHover ? hover.index : null;
  const hoveredPoint = hoveredIndex !== null ? data[hoveredIndex] : null;
  const hoveredReference = hoveredIndex !== null ? (reference?.values[hoveredIndex] ?? null) : null;
  const hoveredXY = hoveredIndex !== null ? pts[hoveredIndex] : null;

  return (
    <div>
      {/* preserveAspectRatio="none" lets the SVG stretch to fill the container width
          while keeping the specified height — important for edge-to-edge area fill. */}
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        width="100%"
        height={H}
        style={{ display: 'block' }}
        aria-hidden="true"
      >
        {filled && (
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              {/* CSS variables work in SVG stopColor in all modern browsers */}
              <stop offset="0%" stopColor={color} stopOpacity={0.22} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
        )}
        {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}
        {gapPath && <path d={gapPath} fill={strokeColor} fillOpacity={0.35} data-series="gap" />}
        {refPath && (
          <path d={refPath} stroke="var(--muted-foreground)" strokeWidth={1.5} strokeDasharray="5 4" fill="none" vectorEffect="non-scaling-stroke" data-series="reference" />
        )}
        {/* 2 px at ANY width: the SVG stretches (preserveAspectRatio="none"), a scaling stroke would thin out. */}
        <path d={linePath} stroke={strokeColor} strokeWidth={2} fill="none" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        {hoveredXY && (
          <line x1={hoveredXY[0]} y1={0} x2={hoveredXY[0]} y2={H} stroke="var(--foreground)" strokeOpacity={0.25} vectorEffect="non-scaling-stroke" />
        )}
      </svg>
      {showHover && (
        // The hit area, the dot and the tip are HTML: an SVG circle would stretch with the
        // plot (preserveAspectRatio="none"); percentages of the positioned parent do not.
        <div className="absolute inset-0" {...hover.handlers}>
          {hoveredXY && hoveredPoint && (
            <>
              <span
                className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card"
                style={{ left: `${hoveredXY[0]}%`, top: `${(hoveredXY[1] / H) * 100}%`, background: strokeColor }}
                aria-hidden="true"
              />
              <ChartHoverTip x={hoveredXY[0] / W} label={`${MONTH_NAMES_SHORT[hoveredPoint.month - 1]} ${hoveredPoint.year}`}>
                <span className="font-mono text-[13px] font-semibold tabular-nums text-foreground">
                  {hoveredReference !== null && <span className="font-normal text-muted-foreground">{reference?.valueLabel} </span>}
                  {cachedFormatCurrencyEUR(hoveredPoint.totalNetWorth)}
                </span>
                {hoveredReference !== null && (
                  <span className="font-mono tabular-nums text-muted-foreground">
                    {reference?.label} <span className="text-foreground">{cachedFormatCurrencyEUR(hoveredReference)}</span>
                  </span>
                )}
              </ChartHoverTip>
            </>
          )}
        </div>
      )}
      {/* Labels only when not filled — filled mode expects the parent to render labels outside */}
      {!filled && (
        <div className="flex justify-between mt-0.5">
          <span className="text-[11px] text-muted-foreground">
            {cachedFormatCurrencyEUR(values[0])}
          </span>
          <span className="text-[11px] text-muted-foreground">
            {cachedFormatCurrencyEUR(values[values.length - 1])}
          </span>
        </div>
      )}
    </div>
  );
}
