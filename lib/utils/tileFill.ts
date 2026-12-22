/**
 * The arithmetic of a page with no holes (doc/tile-senza-buchi/README.md § 4, D-TL1–D-TL5): which of its
 * two declared arrangements a page opens with, and how many extra rows a list draws in the room its
 * neighbour leaves. Pure: `useTileArrangement` and `useFillRows` measure and call these.
 */

/** D-TL5: the most a tile may be taller than its content, once its lists and charts have grown. */
export const MAX_TILE_AIR = 48;

export interface MeasuredTile {
  /** Its height with nothing stretching it, in px. */
  height: number;
  /** What it can add with real content (hidden rows, a chart below its maximum), in px. */
  capacity: number;
  /** Whether its rows may breathe. A tile that never absorbs keeps its height. */
  absorbs: boolean;
}

/** An arrangement as its columns, each a top-to-bottom run of measured tiles. */
export type MeasuredArrangement = readonly (readonly MeasuredTile[])[];

/** The px no tile can absorb: what the shorter columns lack, less the room their tiles can fill. */
export function arrangementExcess(columns: MeasuredArrangement, gap: number): number {
  const lengths = columns.map((tiles) => tiles.reduce((sum, tile) => sum + tile.height, 0) + gap * Math.max(0, tiles.length - 1));
  const longest = Math.max(0, ...lengths);
  return columns.reduce((worst, tiles, i) => {
    const absorbed = tiles.reduce((sum, tile) => sum + tile.capacity + (tile.absorbs ? MAX_TILE_AIR : 0), 0);
    return Math.max(worst, longest - lengths[i] - absorbed);
  }, 0);
}

/**
 * The arrangement a page opens with: the first one that absorbs everything, or the one that leaves the
 * least. A tie goes to the earlier: a page moves its tiles only when that helps (D-TL3).
 */
export function pickArrangement(arrangements: readonly MeasuredArrangement[], gap: number): number {
  let best = 0;
  let bestExcess = Infinity;
  arrangements.forEach((columns, index) => {
    const excess = arrangementExcess(columns, gap);
    if (excess < bestExcess) {
      best = index;
      bestExcess = excess;
    }
  });
  return best;
}

/** The rows of a fixed height that fit whole in a room, never more than there are. */
export function rowsThatFit(room: number, rowHeight: number, available: number): number {
  if (!(room > 0) || !(rowHeight > 0)) return 0;
  // Half a pixel of tolerance: the room is a difference of fractional heights.
  return Math.max(0, Math.min(available, Math.floor((room + 0.5) / rowHeight)));
}
