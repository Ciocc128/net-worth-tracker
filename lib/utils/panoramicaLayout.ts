/**
 * Where the Panoramica's tiles stand at `desktop:` (TB5, doc/tile-senza-buchi/README.md § 5): classes only, the DOM never
 * changes. The two columns of D-RU5 end on the same line in both arrangements:
 *
 *   first   Patrimonio, its curve as tall as the month's column │ Cashflow · Entrate · Spese
 *           Composizione │ Asset principali
 *           Sintesi │ Costi · Obiettivo · Verso il FIRE
 *   second  Patrimonio, then Composizione │ Asset principali    │ Cashflow · Entrate · Spese
 *           Sintesi │ Costi · Obiettivo · Verso il FIRE
 *
 * The first is for a month with few categories, whose column would end above Composizione. Without the month's figures
 * (`hasMonth`) Patrimonio and Cashflow take a row each.
 */

import { MAX_ROW_AIR, MAX_TILE_AIR } from '@/lib/utils/tileFill';

/** px of the curve at `desktop:` on its own (`PatrimonioTile`'s `desktop:min-h-[180px]`). */
export const CURVE_OWN_HEIGHT = 180;
const GRID_GAP = 12;

/**
 * The second arrangement has two grids, which look the same: its lines are ordered, so the one between Patrimonio and
 * Composizione is either above or below the one between Entrate and Spese.
 */
export type PanoramicaArrangement = 'first' | 'second-above-spese' | 'second-beside-spese';

/** The first arrangement as drawn, in px. */
export interface FirstArrangementMeasure {
  patrimonio: number;
  /** Null without a curve: Patrimonio has nothing that grows. */
  curve: number | null;
  /** Composizione and Asset principali, side by side. */
  classes: number;
  /** From the top of Cashflow to the bottom of Entrate. */
  incomesBottom: number;
  /** Rows of Spese per categoria, «Altre categorie» included. */
  expenseRows: number;
}

/** The second as soon as its columns can end together: what the month's one lacks must fit in the air of Spese, its last tile (D-TL5). */
export function choosePanoramicaArrangement({ patrimonio, curve, classes, incomesBottom, expenseRows }: FirstArrangementMeasure): PanoramicaArrangement {
  if (curve === null) return 'second-above-spese';
  const month = patrimonio;
  const left = patrimonio - (curve - CURVE_OWN_HEIGHT) + GRID_GAP + classes;
  const patrimonioBottom = Math.max(left, month) - classes - GRID_GAP;
  const besideSpese = patrimonioBottom > incomesBottom;
  // Beside Spese, Patrimonio ends at least one gap under the incomes: the two lines are distinct.
  const pushed = besideSpese ? Math.max(0, incomesBottom + GRID_GAP - patrimonioBottom) : 0;
  if (left + pushed - month > Math.min(expenseRows * MAX_ROW_AIR, MAX_TILE_AIR)) return 'first';
  return besideSpese ? 'second-beside-spese' : 'second-above-spese';
}

export interface PanoramicaCells {
  grid: string;
  monthLabel: string;
  patrimonio: string;
  cashflow: string;
  entrate: string;
  spese: string;
  composizione: string;
  asset: string;
  /** The row of the tiles of `band`, Sintesi first. */
  bandRow: string;
  intestatari: string;
}

const LEFT = 'desktop:col-span-7 desktop:col-start-1';
const RIGHT = 'desktop:col-span-5 desktop:col-start-8';
const WIDE = 'desktop:col-span-12 desktop:col-start-1';
const CASHFLOW = `${RIGHT} desktop:row-start-2`;

const FIRST: PanoramicaCells = {
  grid: 'desktop:grid-rows-[auto_auto_auto_1fr]',
  monthLabel: 'desktop:block',
  patrimonio: `${LEFT} desktop:row-start-2 desktop:row-span-3`,
  cashflow: CASHFLOW,
  entrate: `${RIGHT} desktop:row-start-3`,
  spese: `${RIGHT} desktop:row-start-4`,
  composizione: 'desktop:col-span-5 desktop:col-start-1 desktop:row-start-5',
  asset: 'desktop:col-span-7 desktop:col-start-6 desktop:row-start-5',
  bandRow: 'desktop:row-start-6',
  intestatari: `${WIDE} desktop:row-start-7`,
};

// Asset principali never under 4 columns (D-RU5): at 3 the names shrink to one letter.
const SECOND_COMPOSIZIONE = 'desktop:col-span-3 desktop:col-start-1';
const SECOND_ASSET = 'desktop:col-span-4 desktop:col-start-4';

const SECOND_ABOVE_SPESE: PanoramicaCells = {
  ...FIRST,
  grid: 'desktop:grid-rows-[auto_auto_1fr_auto_auto]',
  patrimonio: `${LEFT} desktop:row-start-2 desktop:row-span-2`,
  entrate: `${RIGHT} desktop:row-start-3 desktop:row-span-2`,
  spese: `${RIGHT} desktop:row-start-5`,
  composizione: `${SECOND_COMPOSIZIONE} desktop:row-start-4 desktop:row-span-2`,
  asset: `${SECOND_ASSET} desktop:row-start-4 desktop:row-span-2`,
};

const SECOND_BESIDE_SPESE: PanoramicaCells = {
  ...FIRST,
  spese: `${RIGHT} desktop:row-start-4 desktop:row-span-2`,
  composizione: `${SECOND_COMPOSIZIONE} desktop:row-start-5`,
  asset: `${SECOND_ASSET} desktop:row-start-5`,
};

const NONE: PanoramicaCells = {
  ...FIRST,
  grid: '',
  monthLabel: '',
  patrimonio: `${WIDE} desktop:row-start-2`,
  cashflow: `${WIDE} desktop:row-start-3`,
  composizione: 'desktop:col-span-5 desktop:col-start-1 desktop:row-start-4',
  asset: 'desktop:col-span-7 desktop:col-start-6 desktop:row-start-4',
  bandRow: 'desktop:row-start-5',
  intestatari: `${WIDE} desktop:row-start-6`,
};

const CELLS: Record<PanoramicaArrangement, PanoramicaCells> = {
  first: FIRST,
  'second-above-spese': SECOND_ABOVE_SPESE,
  'second-beside-spese': SECOND_BESIDE_SPESE,
};

export function panoramicaCells(arrangement: PanoramicaArrangement, hasMonth: boolean): PanoramicaCells {
  return hasMonth ? CELLS[arrangement] : NONE;
}

const BAND_CELLS: Record<number, readonly string[]> = {
  1: [WIDE],
  2: ['desktop:col-span-5 desktop:col-start-1', 'desktop:col-span-7 desktop:col-start-6'],
  3: ['desktop:col-span-4 desktop:col-start-1', 'desktop:col-span-4 desktop:col-start-5', 'desktop:col-span-4 desktop:col-start-9'],
  4: ['desktop:col-span-3 desktop:col-start-1', 'desktop:col-span-3 desktop:col-start-4', 'desktop:col-span-3 desktop:col-start-7', 'desktop:col-span-3 desktop:col-start-10'],
};

/** The cells of the last band's tiles, in their order: Sintesi, then the ones the account has (`tiles` from 1 to 4). */
export function panoramicaBand(tiles: number): readonly string[] {
  return BAND_CELLS[tiles];
}
