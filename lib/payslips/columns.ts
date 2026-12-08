/** Column assignment by the RIGHT edge of the header found in the text (D-BP3; doc/buste-paga/README.md § 6.3).
 *  An amount aligned right keeps its right edge whatever its length, its centre does not. */
import type { PdfTextItem } from './pdfText';

export interface ColumnAnchor {
  key: string;
  right: number;
}

/**
 * Finds each header's text on the row at `y` (± `tolY`) and returns its right edge.
 * `headers` maps a column key to the header text as printed. A header missing from the row is skipped.
 */
export function anchorsFromHeaders(
  items: PdfTextItem[],
  headers: Record<string, string>,
  y: number,
  tolY = 2,
): ColumnAnchor[] {
  const row = items.filter((it) => Math.abs(it.y - y) <= tolY);
  const anchors: ColumnAnchor[] = [];
  for (const [key, text] of Object.entries(headers)) {
    const hit = row.find((it) => it.str.trim() === text);
    if (hit) anchors.push({ key, right: hit.right });
  }
  return anchors;
}

/**
 * The anchor with the smallest |item.right − anchor.right|; `null` when even that exceeds `tolerance`
 * (the caller records an «importo fuori colonna» problem and puts the field in review).
 */
export function assignColumn(
  item: PdfTextItem,
  anchors: ColumnAnchor[],
  tolerance = 20,
): { key: string; distance: number } | null {
  let best: { key: string; distance: number } | null = null;
  for (const a of anchors) {
    const distance = Math.abs(item.right - a.right);
    if (!best || distance < best.distance) best = { key: a.key, distance };
  }
  return best && best.distance <= tolerance ? best : null;
}
