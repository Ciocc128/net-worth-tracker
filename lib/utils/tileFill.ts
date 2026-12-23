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

/** px a chart grows by at a time: small enough that what is left is under one step a tile's rows never notice. */
export const GROW_STEP = 8;

/** The list of a chart that may grow by at most `max` px, for `planFill`: whole steps, taken from the first. */
export function growSteps(max: number): number[] {
  return Array<number>(Math.max(0, Math.floor(max / GROW_STEP))).fill(GROW_STEP);
}

/**
 * How many rows go beside a chart that may grow by at most `chartMax` px: none while the chart alone fills the room, then
 * the fewest that bring it back under its ceiling. A chart at its ceiling would leave what is short of one row as air.
 */
export function rowsBesideChart(room: number, chartMax: number, rowHeights: number[]): number[] {
  let taken = 0;
  let count = 0;
  while (count < rowHeights.length && room - taken - chartMax >= GROW_STEP && taken + rowHeights[count] <= room) taken += rowHeights[count++];
  return rowHeights.slice(0, count);
}

/** D-TL5: the air a tile may hold, and the most a row may breathe. */
export const MAX_TILE_AIR = 48;
export const MAX_ROW_AIR = 8;

/**
 * The share of the free `air` that goes to `rows` rows, 8px each at most (D-TL5), as a grow factor under 1: what is over it
 * stays blank at the end of a list that has no more rows to show (D-TL9).
 */
export function breathingShare(air: number, rows: number): number {
  return air > 0 ? Math.min(1, (rows * MAX_ROW_AIR) / air) : 0;
}

export type Arrangement = 'first' | 'second';

/**
 * The page's arrangement (D-TL3), from what the shorter column's chart could not fill at its ceiling in the first
 * one: the second only when it is more than the air that tile may hold (`maxAir`: less where it has few rows to spread
 * it over) and the page has the tile that moves.
 */
export function chooseArrangement(left: number, hasMovingTile: boolean, maxAir: number = MAX_TILE_AIR): Arrangement {
  return hasMovingTile && left > maxAir ? 'second' : 'first';
}
