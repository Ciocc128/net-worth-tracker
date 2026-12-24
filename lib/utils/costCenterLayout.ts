/**
 * How the tiles of Centri di costo stand at `desktop:` (doc/tile-senza-buchi/README.md § 5, D-TL27…D-TL29). Pure: it
 * takes counts, never a measure, so a page is drawn once and never moves. The heights are the tiles' own, as drawn at
 * 1440 (at 1920 they are within 20px); `e2e/senza-buchi.centri.spec.ts` fails when one of them drifts.
 */

const GAP = 12;
/** «Mostra tutte», «Altri N centri fermi»: the line that closes a shortened list. */
const CLOSING_LINE = 44;

// ─── The list ─────────────────────────────────────────────────────────────────

const LIST_ROW = 59;
/** What the rows of Centri take by breathing (D-TL5), when Dormienti under Totale makes the left column the taller one. */
const LIST_BREATH = 48;
/** Centri and Dormienti without their rows. */
const LIST_CHROME = 124;
/** Dormienti on five columns: its footer takes two lines. */
const DORMANT_UNDER_CHROME = 138;
/** Totale without its chart, and the chart it is drawn with when it has a neighbour below. */
const TOTAL_FIGURES = 338;
const TOTAL_CHART = 104;
/** Past this the twelve bars are a tower. Held up to about fifteen active centers: beyond, every row of Centri is drawn and the chart follows. */
const MAX_CHART = 520;
/** From this many active centers their list alone is as tall as Totale with Dormienti under it. */
const CENTERS_WITH_DORMANT_UNDER = 9;

export interface CenterListLayout {
  /** Dormienti under Totale, Centri alone on the right; otherwise the two lists are stacked beside Totale. */
  dormantUnderTotal: boolean;
  /** Dormant rows drawn; the others are named by their chip in Centri. */
  dormantRows: number;
}

/** The list at `desktop:` (D-TL27): the chart fills what the lists leave, up to its ceiling, then Dormienti moves or shortens. */
export function centerListLayout({ active, dormant }: { active: number; dormant: number }): CenterListLayout {
  const dormantUnderTotal = active >= CENTERS_WITH_DORMANT_UNDER;
  const centri = LIST_CHROME + active * LIST_ROW;
  const room = dormantUnderTotal ? centri + LIST_BREATH - TOTAL_FIGURES - TOTAL_CHART : TOTAL_FIGURES + MAX_CHART - centri;
  return { dormantUnderTotal, dormantRows: rowsThatFit(dormant, room - GAP - (dormantUnderTotal ? DORMANT_UNDER_CHROME : LIST_CHROME), LIST_ROW) };
}

// ─── The detail ───────────────────────────────────────────────────────────────

const CATEGORY_ROW = 36;
/** CategorieTile folds what is past the fifth into «Altro». */
const MAX_CATEGORY_ROWS = 6;
const CATEGORY_CHROME = 125;
const SUBCATEGORY_ROW = 46;
const SUBCATEGORY_CHROME = 118;
const WIDE_COST = 367;
const WIDE_COST_WITH_BUDGET = 443;
/** Ciclo di vita with its dates on two columns, and what a column of dates adds. */
const LIFECYCLE = 231;
const LIFECYCLE_ONE_COLUMN = 57;
/** What Costo's figures and chart take without looking spread out. */
const COST_BREATH = 36;
/** With one category Per sottocategoria sets the height of the chart beside it: six rows keep it under `MAX_CHART`. */
const MAX_ROWS_UNDER_COST = 6;

export interface CenterDetailLayout {
  /** `dates`: the months stand in Ciclo di vita, under the dates, with the one list there is under Costo. `wide`: beside Costo's figures. */
  months: 'dates' | 'wide';
  /** Costo's three figures one per line, to stand as tall as the two tiles on their right. Only for `wide`. */
  figuresInLines: boolean;
  /** Ciclo di vita's dates two by two, when the column has no room for one per line. Only for `wide`. */
  datesInTwoColumns: boolean;
  /** False when one subcategory holds the whole cost: Costo said again (D-TL29). */
  showSubCategories: boolean;
  /** Subcategory rows drawn before «Mostra tutte». */
  subCategoryRows: number;
}

export function centerDetailLayout({ categories, subCategories, hasBudget }: { categories: number; subCategories: number; hasBudget: boolean }): CenterDetailLayout {
  const showSubCategories = subCategories !== 1;
  if (categories > 1 && showSubCategories) {
    const left = (hasBudget ? WIDE_COST_WITH_BUDGET : WIDE_COST) + GAP + CATEGORY_CHROME + Math.min(categories, MAX_CATEGORY_ROWS) * CATEGORY_ROW;
    const room = left + COST_BREATH - LIFECYCLE - GAP - SUBCATEGORY_CHROME;
    const rows = rowsThatFit(subCategories, room, SUBCATEGORY_ROW);
    const datesInTwoColumns = rows < subCategories || rows * SUBCATEGORY_ROW + LIFECYCLE_ONE_COLUMN > room;
    return { months: 'wide', figuresInLines: true, datesInTwoColumns, showSubCategories, subCategoryRows: rows };
  }
  // One list at most: Per sottocategoria, or Per categoria when no row has a subcategory. It stands under Costo. Without
  // a list and without a ceiling Costo is too short to stand beside dates and months.
  const months = categories > 1 || subCategories > 1 || (subCategories === 1 && hasBudget) ? 'dates' : 'wide';
  return { months, figuresInLines: false, datesInTwoColumns: false, showSubCategories, subCategoryRows: subCategories <= MAX_ROWS_UNDER_COST ? subCategories : MAX_ROWS_UNDER_COST - 1 };
}

/** All the rows when they fit, otherwise as many as leave place for the closing line; never none. */
function rowsThatFit(count: number, room: number, row: number): number {
  if (count * row <= room) return count;
  return Math.min(count, Math.max(1, Math.floor((room - CLOSING_LINE) / row)));
}
