/**
 * The arithmetic of a page with no holes (doc/tile-senza-buchi/README.md § 4, D-TL2): which extra rows a tile
 * draws in the room its neighbours leave. Pure: `useFillRows` measures and calls it.
 */

export interface FillPlan {
  /** Per list, how many of its units are drawn, from the first. */
  counts: number[];
  /** px the drawn units take. */
  taken: number;
}

/**
 * Fills a room with the units of each list in turn, in their order. A unit is one row, or rows that stay together
 * (a group of equivalent instruments): it is drawn whole or not at all, and a list stops at the first that does not
 * fit, so nothing is skipped in its middle. What a list leaves goes to the next one.
 */
export function planFill(room: number, lists: number[][]): FillPlan {
  // Half a pixel of tolerance: the room is a difference of fractional heights.
  const limit = room > 0 ? room + 0.5 : 0;
  let taken = 0;
  const counts = lists.map((heights) => {
    let count = 0;
    while (count < heights.length && heights[count] > 0 && taken + heights[count] <= limit) taken += heights[count++];
    return count;
  });
  return { counts, taken };
}

/** The fewest leading units whose rows reach `min` (all of them when they never do): what a closed list always shows. */
export function leadingUnits(rowsPerUnit: number[], min: number): number {
  let rows = 0;
  let units = 0;
  while (units < rowsPerUnit.length && rows < min) rows += rowsPerUnit[units++];
  return units;
}
