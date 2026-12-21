/**
 * The strip under a phone's verdict: at most four figures, each READ from a tile's `*Summary`
 * (never recomputed), each opening the row that explains it (The First-Screen Rule, written into
 * DESIGN.md on 2026-10-17; the contract is this module's exports since 2026-10-10: The
 * Lifted-Figure Rule, the printed zero of doc/guide/convenzioni.md § Layout and Color Tokens, the wide cell of
 * DESIGN.md → Page Verdict).
 *
 * A page's `select<Page>Strip(summary)` builds the figures; `VerdictStrip` renders them;
 * `formatStripFigure` is the ONE formatter, so a cell prints exactly what the tile's reading
 * prints (`__tests__/hallOfFameSummary.test.ts` holds the identity). Pure and SDK-free: it
 * imports from `formatters`, never from `chartService`.
 */

import { cachedFormatCurrencyEUR, formatCurrency, formatNumberIt, formatPercentageIt, isPrintedZero } from '@/lib/utils/formatters';
import type { NarrativeSegment } from '@/lib/utils/narrative';

export type StripFormat =
  | 'signed-currency'
  | 'currency'
  | 'approx-currency'
  | 'signed-percent'
  | 'percent'
  | 'points'
  | 'pp'
  | 'ratio'
  | 'rank'
  | 'count';

export interface StripFigure {
  /** The cell's label, in the sub-eyebrow («Quest'anno», «Entrate record»). */
  label: string;
  /** `null` when the figure cannot be measured: the cell prints `reason`, never a zero. */
  value: number | null;
  format: StripFormat;
  /**
   * The sign colour. Absent, a `signed-*` format follows the value's sign and the others stay
   * uncoloured; `neutral` silences the colour on a signed format (a gap to a target).
   */
  tone?: 'positive' | 'negative' | 'neutral';
  /** The section the cell opens: a row id, `VERDICT_REST_SECTION`, or THE tile's id. */
  opens: string;
  /** What the cell says instead of a figure when `value` is `null`. Required then. */
  reason?: string;
  /** The block of a tile this figure repeats — hidden there on a phone (The Lifted-Figure Rule). */
  lifts?: { section: string; block: string };
  /** The decimals the tile prints with; absent = the format's default. */
  decimals?: number;
  /** `count` only: the whole the count is out of, «2 su 5». */
  of?: number;
}

export const MAX_STRIP_FIGURES = 4;

const MINUS = '−';

/**
 * True when a formatted figure prints as a zero: the sign is decided on the TEXT (The Comma
 * Rule), so «−0,004» is a zero too. Since 2026-10-10 (doc/guide/convenzioni.md § Layout and Color Tokens): a printed zero takes
 * no sign anywhere — the strip here, the Panoramica's `signedCurrency`/`signedPercent` and the
 * shared `salesNarrative` since 2026-10-11, the tiles whose figure a cell repeats since
 * 2026-10-12 (`withTypographicMinus`, the same rule, in `lib/utils/formatters.ts`), Patrimonio's
 * since 2026-10-14. Defined there since 2026-10-12, so a tile and its cell read ONE definition.
 */
export { isPrintedZero } from '@/lib/utils/formatters';

/**
 * «+1,2 pt» — points of difference against a benchmark (`RendimentoTile`'s `formatPoints`): a
 * whole number bare, otherwise one decimal. With the tile's own `decimals` the raw value is
 * formatted directly — rounding to one decimal first printed «+1,20 pt» for 1,234 (2026-10-10).
 */
function formatPoints(value: number, decimals?: number): string {
  const magnitude = Math.abs(value);
  if (decimals !== undefined) return `${formatNumberIt(magnitude, decimals)} pt`;
  const points = Math.round(magnitude * 10) / 10;
  return `${formatNumberIt(points, points === Math.round(points) ? 0 : 1)} pt`;
}

/** The unsigned text of a figure, in the format's own face. */
function unsignedText(value: number, format: StripFormat, decimals?: number, of?: number): string {
  const magnitude = Math.abs(value);
  switch (format) {
    case 'signed-currency':
    case 'currency':
      return decimals === undefined ? cachedFormatCurrencyEUR(magnitude, true) : formatCurrency(magnitude, 'EUR', decimals);
    case 'approx-currency':
      return `~${decimals === undefined ? cachedFormatCurrencyEUR(magnitude, true) : formatCurrency(magnitude, 'EUR', decimals)}`;
    case 'signed-percent':
    case 'percent':
      return formatPercentageIt(magnitude, decimals ?? 1);
    case 'points':
      return formatPoints(magnitude, decimals);
    case 'pp':
      return `${formatPercentageIt(magnitude, decimals ?? 1).replace('%', '')} pp`;
    case 'ratio':
      return formatNumberIt(magnitude, decimals ?? 2);
    case 'rank':
      return `${Math.round(magnitude)}°`;
    case 'count':
      return of === undefined ? String(Math.round(magnitude)) : `${Math.round(magnitude)} su ${of}`;
  }
}

/**
 * A value longer than this takes a row of its own below `tablet:`: «+123.456,78 €» does not fit a
 * third of 358px (2026-10-10); from 768 a third is ~240px and every cell shares the one row
 * (2026-10-16). A `null` cell's `reason` counts the same way («nessuno snapshot prima di questo
 * mese» is a wide cell too; first seen on the Panoramica, 2026-10-11).
 */
export const WIDE_CELL_CHARS = 9;

function isCurrencyFormat(format: StripFormat): boolean {
  return format === 'signed-currency' || format === 'currency' || format === 'approx-currency';
}

function isSignedFormat(format: StripFormat): boolean {
  return format === 'signed-currency' || format === 'signed-percent' || format === 'points';
}

/**
 * The cell's figure as ONE narrative segment, or `null` when there is no figure.
 *
 * Signs follow The Comma Rule: a negative amount takes the typographic «−» (U+2212) in front of
 * the absolute figure — `Intl` would print the hyphen-minus — and a `signed-*` format adds «+».
 * A printed zero is unsigned and uncoloured whatever its sign («0 €», «0,0%»: `isPrintedZero`);
 * «~» stays in front of the sign on an approximation.
 */
export function formatStripFigure(figure: StripFigure): NarrativeSegment | null {
  if (figure.value === null) return null;

  const { value, format } = figure;
  let { decimals } = figure;
  const negative = value < 0;
  const sign = negative ? MINUS : isSignedFormat(format) ? '+' : '';
  const compose = (unsignedFigure: string) =>
    // «~» precedes the sign: the approximation is of the signed figure, not of its magnitude.
    format === 'approx-currency' ? `~${sign}${unsignedFigure.slice(1)}` : `${sign}${unsignedFigure}`;

  let unsigned = unsignedText(value, format, decimals, figure.of);
  if (isPrintedZero(unsigned) || value === 0) return { text: unsigned, mono: true };
  let text = compose(unsigned);

  // A currency cell too long for a third of a phone drops its cents (2026-11-25): «23.038 €» keeps
  // the row of three, «23.038,00 €» used to take a row of its own. The tile keeps its cents.
  if (isCurrencyFormat(format) && decimals !== undefined && decimals > 0 && text.length > WIDE_CELL_CHARS) {
    decimals = 0;
    unsigned = unsignedText(value, format, decimals, figure.of);
    if (!isPrintedZero(unsigned)) text = compose(unsigned);
  }

  const toneSign =
    figure.tone === 'neutral'
      ? undefined
      : (figure.tone ?? (isSignedFormat(format) ? (negative ? 'negative' : 'positive') : undefined));

  return toneSign ? { text, mono: true, sign: toneSign } : { text, mono: true };
}

/**
 * The strip's currency cells with cents print them ALL or none (2026-12-14): the cut of
 * `formatStripFigure` is per cell, so «Entrate 2.206 €» next to «Risparmio 905,32 €» showed the same
 * concept at two precisions. When any currency cell with cents would be wider than
 * `WIDE_CELL_CHARS`, every currency cell of the strip prints whole euros; otherwise all keep the
 * cents. A strip where a nonzero cell would round to «0 €» keeps its cents (a figure is never
 * flattened to a zero). Every reader of a strip's texts goes through this, never through the cells.
 */
export function uniformStripFigures(figures: readonly StripFigure[]): readonly StripFigure[] {
  const withCents = figures.filter((f) => f.value !== null && isCurrencyFormat(f.format) && f.decimals !== undefined && f.decimals > 0);
  if (withCents.length === 0) return figures;
  const overflows = withCents.some((f) => {
    const probe = formatStripFigure({ ...f, decimals: f.decimals });
    // formatStripFigure already cut a wide cell; a cut cell has no comma left.
    return probe !== null && !probe.text.includes(',');
  });
  if (!overflows) return figures;
  const flattensToZero = withCents.some((f) => f.value !== 0 && isPrintedZero(unsignedText(Math.abs(f.value as number), f.format, 0)));
  if (flattensToZero) return figures;
  return figures.map((f) => (withCents.includes(f) ? { ...f, decimals: 0 } : f));
}

/**
 * What a page's strip must respect, as a list of errors (empty = valid): at most four cells, each
 * opening a known section, no two opening the same one, and a `null` value always with its
 * `reason`. `sections` is the ids the page can open — its rows, `VERDICT_REST_SECTION`, and THE
 * tile's id when a cell targets it (the page handles that one in its own `onOpen`).
 */
export function validateStrip(figures: readonly StripFigure[], sections: readonly string[]): string[] {
  const errors: string[] = [];
  if (figures.length > MAX_STRIP_FIGURES) {
    errors.push(`${figures.length} cells: at most ${MAX_STRIP_FIGURES}`);
  }
  const seen = new Set<string>();
  for (const figure of figures) {
    if (!sections.includes(figure.opens)) errors.push(`«${figure.label}» opens an unknown section «${figure.opens}»`);
    if (seen.has(figure.opens)) errors.push(`two cells open «${figure.opens}»`);
    seen.add(figure.opens);
    if (figure.value === null && !figure.reason) errors.push(`«${figure.label}» has no value and no reason`);
  }
  return errors;
}

/**
 * The blocks of `section` that the strip repeats, to hide below `desktop:` (`LIFTED_FIGURE_CLASS`).
 * A cell without a figure lifts nothing: a tile keeps a block the strip could not print.
 */
export function liftedBlocks(figures: readonly StripFigure[], section: string): string[] {
  return figures
    .filter((figure) => figure.value !== null && figure.lifts?.section === section)
    .map((figure) => figure.lifts!.block);
}
