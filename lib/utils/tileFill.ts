/**
 * The arithmetic of a page with no holes (doc/tile-senza-buchi/README.md § 4, D-TL2): which extra rows a tile
 * draws in the room its neighbours leave. Pure: `useFillRows` measures and calls it.
 */

export interface FillPlan {
  /** Per list, how many of its rows are drawn, from the first. */
  counts: number[];
  /** px the drawn rows take. */
  taken: number;
}

/**
 * Fills a room with the rows of each list in turn, in their order, given their heights. A row is drawn whole or not at
 * all, and a list stops at the first that does not fit, so nothing is skipped in its middle. What a list leaves goes to
 * the next one.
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
