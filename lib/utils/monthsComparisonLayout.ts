/**
 * The geometry of «Mesi a confronto» (doc/cashflow-revisione/README.md § 5.2.1, D-CF42, D-CF46): one point per month,
 * hung from the line of the mean. Pure, in pixels of a measured box, so what must never happen — an out-of-scale month
 * squashing the others, a label over another — is tested without a chart.
 */

import type { MonthsComparison } from '@/lib/utils/spendingTrend';

/** The band under the plot where the months' names stand. */
export const MONTHS_AXIS_HEIGHT = 22;
/** The gutter at the right where «massimo · media · minimo» and their figures stand. */
export const MONTHS_GUTTER = 74;
/** Room left on each side of the kept months, as a share of their spread. */
const DOMAIN_PAD_SHARE = 0.22;
/** The room when they all spent the same, in euro. */
const DOMAIN_PAD_FLAT = 200;
/** Two of the gutter's labels (a word over a figure) are never closer than this. */
const REFERENCE_GAP = 30;
/** Width of a character of an 11px tabular figure: an estimate on the wide side. */
const CHAR_WIDTH = 6.6;
const LABEL_LINE = 14;

export interface MonthsBox {
  width: number;
  height: number;
  /** Below `desktop:` only the period's month and the months off the scale carry their figure. */
  compact: boolean;
}

export interface MonthMark {
  x: number;
  y: number;
  kept: boolean;
  current: boolean;
  /** Off the scale: drawn at the edge of the plot with an arrow. Only a month out of the mean can be. */
  off: 'up' | 'down' | null;
  /** null = no room for the figure, which the hover and the accessible name still say. */
  label: { x: number; y: number; anchor: 'middle' } | null;
}

export interface MonthsLayout {
  /** One mark per closed month, then the period's. */
  marks: MonthMark[];
  slot: number;
  plotRight: number;
  axisY: number;
  /** The three lines, each with its own height and the height its label could take. */
  references: { high: ReferenceLine; average: ReferenceLine; low: ReferenceLine };
}

interface ReferenceLine {
  y: number;
  labelY: number;
}

/** The values the scale covers: the kept months and the period's own, with a margin. Never below zero. */
export function monthsDomain(comparison: MonthsComparison): { min: number; max: number } {
  const values = [comparison.low.value, comparison.high.value, comparison.current.value];
  const low = Math.min(...values);
  const high = Math.max(...values);
  const pad = (high - low) * DOMAIN_PAD_SHARE || DOMAIN_PAD_FLAT;
  return { min: Math.max(0, low - pad), max: high + pad };
}

/**
 * The three labels, top to bottom, at least `REFERENCE_GAP` apart: the mean keeps its line and the other two step
 * aside; only a box too short for that moves the mean too.
 */
function spreadLabels(high: number, average: number, low: number, bottom: number): [number, number, number] {
  const lowY = Math.min(Math.max(low, average + REFERENCE_GAP), bottom);
  const averageY = Math.min(average, lowY - REFERENCE_GAP);
  return [Math.min(high, averageY - REFERENCE_GAP), averageY, lowY];
}

/** `figures` are the printed figures, one per mark (the closed months, then the period's): their length is the room they take. */
export function layoutMonthsComparison(comparison: MonthsComparison, figures: readonly string[], box: MonthsBox): MonthsLayout {
  const { min, max } = monthsDomain(comparison);
  const all = [
    ...comparison.months.map(({ value, kept }) => ({ value, kept, current: false })),
    { value: comparison.current.value, kept: false, current: true },
  ];
  const offOf = (value: number) => (value > max ? 'up' : value < min ? 'down' : null);
  const plotRight = Math.max(box.width - MONTHS_GUTTER, 0);
  const slot = plotRight / all.length;
  const xAt = (i: number) => slot * (i + 0.5);
  const widthOf = (i: number, extra = 0) => (figures[i].length + extra) * CHAR_WIDTH;

  // The figures at an edge take a second line when two neighbours would touch; a third has no room and gives way.
  const rows = { up: [-Infinity, -Infinity], down: [-Infinity, -Infinity] };
  const edgeRow = all.map(({ value }, i) => {
    const off = offOf(value);
    if (!off) return null;
    const half = widthOf(i, 2) / 2;
    const x = Math.min(Math.max(xAt(i), half), plotRight - half);
    const row = rows[off].findIndex((end) => x - half >= end);
    if (row < 0) return { x, row: -1 };
    rows[off][row] = x + half;
    return { x, row };
  });
  const linesAt = (off: 'up' | 'down') => rows[off].filter((end) => end > -Infinity).length;
  // Each edge keeps room for its marker (12px) and its lines of figures; without off-scale months, for one figure.
  const has = (off: 'up' | 'down') => all.some(({ value }) => offOf(value) === off);
  const topRoom = has('up') ? 12 + linesAt('up') * LABEL_LINE : LABEL_LINE;
  // A scale stopped at zero has lost its margin below: the figure under the lowest point needs room of its own.
  const bottomRoom = has('down') ? 12 + linesAt('down') * LABEL_LINE : min === 0 ? 22 : 0;

  const axisY = box.height - MONTHS_AXIS_HEIGHT;
  const plotBottom = Math.max(axisY - bottomRoom, topRoom + 1);
  const yAt = (value: number) => topRoom + ((max - value) / (max - min)) * (plotBottom - topRoom);

  const marks = all.map(({ value, kept, current }, i): MonthMark => {
    const off = offOf(value);
    const x = xAt(i);
    if (off) {
      const y = off === 'up' ? topRoom - 6 : plotBottom + 6;
      const edge = edgeRow[i];
      const label =
        edge && edge.row >= 0
          ? { x: edge.x, y: off === 'up' ? topRoom - 15 - edge.row * LABEL_LINE : plotBottom + 22 + edge.row * LABEL_LINE, anchor: 'middle' as const }
          : null;
      return { x, y, kept, current, off, label };
    }
    const y = yAt(value);
    // Away from the mean, where the stem is not.
    const labelY = value < comparison.average ? y + (current ? 19 : 17) : y - (current ? 11 : 9);
    const label = current
      ? // Under its own point; only a figure wider than its slot steps left of it, never into the gutter.
        { x: Math.min(x, plotRight - widthOf(i) / 2), y: labelY, anchor: 'middle' as const }
      : !box.compact && widthOf(i) + 2 <= slot
        ? { x, y: labelY, anchor: 'middle' as const }
        : null;
    return { x, y, kept, current, off, label };
  });

  // A wide figure of the period steps over the month before it: that one gives way.
  const last = marks[marks.length - 1];
  const before = marks[marks.length - 2];
  if (last?.label && before?.label && !last.off && !before.off) {
    const apart = last.label.x - before.label.x >= (widthOf(marks.length - 1) + widthOf(marks.length - 2)) / 2;
    if (!apart && Math.abs(last.label.y - before.label.y) < LABEL_LINE) before.label = null;
  }

  const [highY, averageY, lowY] = [comparison.high.value, comparison.average, comparison.low.value].map(yAt);
  const [highLabel, averageLabel, lowLabel] = spreadLabels(highY, averageY, lowY, box.height - LABEL_LINE);
  return {
    marks,
    slot,
    plotRight,
    axisY,
    references: { high: { y: highY, labelY: highLabel }, average: { y: averageY, labelY: averageLabel }, low: { y: lowY, labelY: lowLabel } },
  };
}
