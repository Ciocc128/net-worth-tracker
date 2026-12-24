/**
 * The «no holes» probe (doc/tile-senza-buchi/README.md § 7.2, D-TL1, D-TL5), shared by the specs of the
 * pages the tile rule reaches. Geometry only, on a grid of tiles at `desktop:`:
 *
 *   - OUTSIDE: under every tile there is another tile, one grid gap below, or the bottom of the grid;
 *   - INSIDE: a tile is taller than its content by at most `maxTile` px, and no blank band inside it
 *     grew by more than `maxRow` px: the slack is spread over the rows, never piled above the footer;
 *   - whatever a tile asks for, no blank band is taller than `MAX_BLANK`, and the page has its columns.
 *
 * «Taller than its content» is measured, not inferred: the cells are un-stretched for an instant
 * (`align-self: start`) and measured again in the same task, so nothing is painted in between.
 *
 * A helper, not a spec: no project collects it (`testMatch`), it only exports.
 */

import { expect, type Page } from '@playwright/test';

/** D-TL5, as the owner confirmed it on 2026-12-22. */
export const MAX_ROW_AIR = 8;
export const MAX_TILE_AIR = 48;
/** The tallest blank band a tile may show, whoever asked for it: the widest one of Strategia's tiles is 45, plus a breath. */
export const MAX_BLANK = 56;

export interface NoHolesOptions {
  /** The columns the page is drawn on at `desktop:`. A page fallen back to one column has no hole, and is not the page. */
  columns: number;
  /**
   * The tile, or the tiles, (by label) that have run out of real rows, the accepted limit of a small portfolio (D-TL9): the caps
   * on its inside fall, every other tile keeps them and the columns still end together. Only for a case whose spec also
   * asserts that every real row is already drawn.
   */
  outOfRows?: string | string[];
  /**
   * The one tile (by its label) whose chart takes all the room by itself, with no `data-fill-grow` to say by how much: it is
   * taller than it would be alone because the chart is, which is not air. Its blank bands keep both caps.
   */
  stretchedChart?: string;
}

export interface TileReport {
  label: string;
  /** px of empty grid under the tile. */
  below: number;
  /** px the tile is taller than its content. */
  air: number;
  /** px the blank band that grew the most gained. */
  band: number;
  /** px of the tallest blank band, bottom padding included, as it is drawn: what `band` cannot see when the tile asks for it. */
  blank: number;
  /** px from the left of the page: tiles of one column share it. */
  left: number;
  height: number;
}

export async function measureTiles(page: Page, gridTestId: string): Promise<TileReport[]> {
  return page.getByTestId(gridTestId).evaluate((grid) => {
    const gap = parseFloat(getComputedStyle(grid).rowGap) || 0;
    // A `sr-only` line is no cell, and a wrapper that is `display: contents` at this width (the index of the landscape stage) stands for its children.
    const laidOut = (el: Element): Element[] => (getComputedStyle(el).display === 'contents' ? Array.from(el.children).flatMap(laidOut) : [el]);
    const cells = Array.from(grid.children).flatMap(laidOut).filter((el): el is HTMLElement => el instanceof HTMLElement && el.getBoundingClientRect().height > 0 && getComputedStyle(el).position !== 'absolute');
    const tileOf = (cell: HTMLElement) => cell.querySelector<HTMLElement>(':scope > section') ?? cell.querySelector<HTMLElement>(':scope > :only-child > section') ?? cell;
    // A tile taken out of the flow to be as tall as its neighbour (Patrimonio's Conti and Operazioni) asks for nothing:
    // measured in the flow for the instant its own height is read.
    const lifted = cells.flatMap((cell) => [tileOf(cell), tileOf(cell).parentElement!].filter((el) => cell.contains(el) && el !== cell && getComputedStyle(el).position === 'absolute')).map((el) => ({ el, position: el.style.position }));
    // The blank bands of a tile, top to bottom: what no text, control or drawn bar covers. Only what is SEEN inside the
    // tile counts: a `sr-only` line is absolute, stays behind when the page scrolls and would read as ink far below it.
    // What keeps its place without being drawn (`visibility: hidden`, `opacity: 0`) is blank too.
    const seen = (el: Element) => !el.closest('.sr-only') && el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    const bands = (tile: HTMLElement): number[] => {
      const box = tile.getBoundingClientRect();
      const inked: Array<[number, number]> = [];
      const ink = (r: DOMRect) => {
        if (r.height <= 1 || r.width <= 1 || r.bottom <= box.top || r.top >= box.bottom) return;
        inked.push([Math.max(r.top, box.top) - box.top, Math.min(r.bottom, box.bottom) - box.top]);
      };
      const walker = document.createTreeWalker(tile, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent?.trim() || !node.parentElement || !seen(node.parentElement)) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        Array.from(range.getClientRects()).forEach(ink);
      }
      for (const el of Array.from(tile.querySelectorAll('button, input, svg, [role="switch"]'))) {
        if (seen(el)) ink(el.getBoundingClientRect());
      }
      inked.sort((a, b) => a[0] - b[0]);
      const out: number[] = [];
      let bottom = 0;
      for (const [top, end] of inked) {
        if (top > bottom + 0.5) out.push(top - bottom);
        bottom = Math.max(bottom, end);
      }
      out.push(box.height - bottom);
      return out;
    };
    const rects = cells.map((cell) => tileOf(cell).getBoundingClientRect());
    const gridBottom = grid.getBoundingClientRect().bottom;
    const laid = cells.map((cell) => bands(tileOf(cell)));
    const before = cells.map((cell) => cell.style.alignSelf);
    // The rows a list added in its room are content, not air (D-TL2): without the credit the tile asks for them too.
    const credits = Array.from(grid.querySelectorAll<HTMLElement>('[data-fill-credit]')).map((credit) => ({ credit, margin: credit.style.marginTop }));
    credits.forEach(({ credit }) => (credit.style.marginTop = '0px'));
    cells.forEach((cell) => (cell.style.alignSelf = 'start'));
    lifted.forEach(({ el }) => (el.style.position = 'relative'));
    const natural = cells.map((cell) => ({ height: tileOf(cell).getBoundingClientRect().height, bands: bands(tileOf(cell)) }));
    cells.forEach((cell, i) => (cell.style.alignSelf = before[i]));
    lifted.forEach(({ el, position }) => (el.style.position = position));
    credits.forEach(({ credit, margin }) => (credit.style.marginTop = margin));
    return cells.map((cell, i) => {
      const r = rects[i];
      const under = rects.filter((o, j) => j !== i && o.top >= r.bottom - 1 && o.left < r.right - 1 && o.right > r.left + 1).map((o) => o.top - gap);
      const floor = under.length > 0 ? Math.min(...under) : gridBottom;
      const sameBands = laid[i].length === natural[i].bands.length;
      return {
        label: tileOf(cell).getAttribute('aria-label') ?? '',
        below: Math.round(floor - r.bottom),
        air: Math.round(r.height - natural[i].height),
        band: Math.round(sameBands ? Math.max(0, ...laid[i].map((b, k) => b - natural[i].bands[k])) : Math.max(...laid[i]) - Math.max(...natural[i].bands)),
        blank: Math.round(Math.max(...laid[i])),
        left: Math.round(r.left),
        height: Math.round(r.height),
      };
    });
  });
}

/** Waits for the layout to hold still, then asserts the rule on every tile of the grid. */
export async function expectNoHoles(page: Page, gridTestId: string, context: string, { columns, outOfRows, stretchedChart }: NoHolesOptions): Promise<TileReport[]> {
  let last = '';
  await expect
    .poll(async () => {
      const now = JSON.stringify(await measureTiles(page, gridTestId));
      const still = now === last;
      last = now;
      return still;
    }, { intervals: [300], timeout: 20_000 })
    .toBe(true);
  const tiles = JSON.parse(last) as TileReport[];
  const table = `${context}\n${tiles.map((t) => `  ${t.label}: sotto ${t.below}, aria ${t.air}, fascia +${t.band}, bianco ${t.blank}, alto ${t.height}`).join('\n')}`;
  expect(new Set(tiles.map((t) => t.left)).size, `colonne · ${table}`).toBe(columns);
  expect(Math.max(...tiles.map((t) => t.below)), `vuoto fra i tile · ${table}`).toBeLessThanOrEqual(1);
  const free = outOfRows === undefined ? [] : [outOfRows].flat();
  const capped = tiles.filter((t) => !free.includes(t.label));
  expect(capped.length, `tile senza limiti: ${free.join(', ')} · ${table}`).toBe(tiles.length - free.length);
  expect(Math.max(...capped.map((t) => t.blank)), `fascia bianca · ${table}`).toBeLessThanOrEqual(MAX_BLANK);
  const measured = capped.filter((t) => t.label !== stretchedChart);
  if (stretchedChart) expect(measured.length, `tile col grafico: ${stretchedChart} · ${table}`).toBe(capped.length - 1);
  expect(Math.max(...measured.map((t) => t.air)), `bianco dentro un tile · ${table}`).toBeLessThanOrEqual(MAX_TILE_AIR + 1);
  expect(Math.max(...capped.map((t) => t.band)), `respiro fra due righe · ${table}`).toBeLessThanOrEqual(MAX_ROW_AIR + 1);
  return tiles;
}
