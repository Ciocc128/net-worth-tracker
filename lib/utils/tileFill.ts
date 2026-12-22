/**
 * The arithmetic of a page with no holes (doc/tile-senza-buchi/README.md § 4, D-TL2): how many extra rows a list
 * draws in the room its neighbours leave. Pure: `useFillRows` measures and calls it.
 */

/** The rows of a fixed height that fit whole in a room, never more than there are. */
export function rowsThatFit(room: number, rowHeight: number, available: number): number {
  if (!(room > 0) || !(rowHeight > 0)) return 0;
  // Half a pixel of tolerance: the room is a difference of fractional heights.
  return Math.max(0, Math.min(available, Math.floor((room + 0.5) / rowHeight)));
}
