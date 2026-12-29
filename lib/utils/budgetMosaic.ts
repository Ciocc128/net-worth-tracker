/**
 * The mosaic «Spese e budget per categoria» of Cashflow › Tracciamento (doc/cashflow-revisione/README.md § 5.5,
 * CF6; D-CF9, D-CF10, D-CF14, D-CF18, D-CF19, P5): where the month's money went, and how much can still be
 * spent in the ceiling and in every budget.
 *
 * Every area is in euro. The ceiling is the FRAME and holds everything: a category with a monthly budget is a
 * CONTAINER worth `max(budget, used)` whose empty top is what is left in that budget; a category without one is
 * full, worth what it used; the frame's own empty space is the ceiling not used by anything. The sum of every
 * empty space is R, the «puoi spendere ancora» of the verdict (`trackingBudget.ts`), because both count the
 * same rows: spending (`type` neither income nor transfer, a negative amount) that `countsTowardBudget`, booked
 * and dated ahead. The «Fuori dal budget» rows stay out and are listed under the mosaic. What is set aside in the
 * month (doc/impegni-da-pagare/README.md § 9.4) is one cell of its own inside the ceiling, outside every category.
 *
 * Pure and SDK-free: no DOM, no pixels except the squarified layout (`layoutMosaic`), which works in any unit.
 */

import type { Expense, ExpenseType } from '@/types/expenses';
import type { BudgetItem } from '@/types/budget';
import { countsTowardBudget } from '@/lib/utils/budgetUtils';
import { getItalyDate, getItalyDateIso, toDate } from '@/lib/utils/dateHelpers';
import { hasNoDay } from '@/lib/utils/expectedPeriod';
import { isSetAside, splitMonthSpending, sumAmounts } from '@/lib/utils/judgedMonth';

/** The spending types a budget «per tipo» can name. */
export type SpendingType = Exclude<ExpenseType, 'income' | 'transfer'>;

/** A category's share of the base below which, with no budget and no calendar, it joins «Altre N» (§ 5.5 rule 8). */
export const OTHERS_SHARE = 0.02;

/** The id of a sub-category bucket for the rows that carry none. */
export const NO_SUBCATEGORY_ID = '__none__';

// ─── What the period spent, per category ─────────────────────────────────────

export interface MosaicBucket {
  id: string;
  name: string;
  /** Booked up to today. */
  spent: number;
  /** Dated after today. */
  scheduled: number;
  /** The days (of the month) of the rows dated ahead, ascending, unique. */
  scheduledDays: number[];
  /** Something in the calendar has no certain day (lib/utils/expectedPeriod.ts). */
  undatedAhead?: boolean;
  /** Set aside and not paid yet: only in the year's reading, where it fills the annual budget (§ 9.4). */
  setAside?: number;
}

export interface MosaicCategorySpending extends MosaicBucket {
  type: SpendingType;
  /** The category's sub-categories that spent, the rows without one under `NO_SUBCATEGORY_ID`. */
  subs: MosaicBucket[];
}

export interface MosaicExcludedRow {
  /** The row's notes, or its category's name. */
  label: string;
  category: string;
  amount: number;
}

export interface MosaicSpending {
  categories: MosaicCategorySpending[];
  /** «Fuori dal budget» rows, largest first: out of the mosaic, said in a line under it (D-CF10). */
  excluded: MosaicExcludedRow[];
  /** P: what is set aside in the month and paid later, the «Accantonati» cell; 0 outside a month's judgement. */
  setAside: number;
  /** A: the rows paid this month and set aside in an earlier one, largest first: no cell, a line under the mosaic. */
  elsewhere: (MosaicExcludedRow & { month: string })[];
}

/**
 * How the rows are read (doc/impegni-da-pagare/README.md § 9.1): `money` by date, where the money went; `month` as the
 * ceiling judges that month; `year` as the annual budgets do, the caller having picked the year's rows (`rowsJudgedInYear`).
 */
export type MosaicReadingMode = { kind: 'money' } | { kind: 'month'; month: string } | { kind: 'year' };
const MONEY: MosaicReadingMode = { kind: 'money' };

/** `day` is null for a row with no certain day: it is in the calendar, but on no day to name. */
function addTo(bucket: MosaicBucket, amount: number, ahead: boolean, day: number | null, setAside: boolean) {
  if (ahead && setAside) bucket.setAside = (bucket.setAside ?? 0) + amount;
  else if (ahead) {
    bucket.scheduled += amount;
    if (day === null) bucket.undatedAhead = true;
    else if (!bucket.scheduledDays.includes(day)) bucket.scheduledDays.push(day);
  } else bucket.spent += amount;
}

/**
 * The spending of `rows` per category and sub-category, split at today (the Italian day of `now`). The rows are
 * the caller's slice: the month's for the month mosaic, the year's for the year's. `mode` is the money unless asked.
 */
export function collectMosaicSpending(allRows: readonly Expense[], now: Date, mode: MosaicReadingMode = MONEY): MosaicSpending {
  const labelOf = (row: Expense): MosaicExcludedRow => ({ label: row.notes?.trim() || row.categoryName, category: row.categoryName, amount: Math.abs(row.amount) });
  let rows = allRows;
  let setAside = 0;
  let elsewhere: MosaicSpending['elsewhere'] = [];
  if (mode.kind === 'month') {
    const sets = splitMonthSpending(allRows, mode.month, now);
    rows = [...sets.spent, ...sets.scheduled, ...sets.excluded];
    setAside = sumAmounts(sets.setAside);
    elsewhere = sets.elsewhere.map((row) => ({ ...labelOf(row), month: row.spendingMonth as string })).sort((a, b) => b.amount - a.amount);
  }
  const todayIso = getItalyDateIso(now);
  const byCategory = new Map<
    string,
    MosaicCategorySpending & { subMap: Map<string, MosaicBucket> }
  >();
  const excluded: MosaicExcludedRow[] = [];
  for (const row of rows) {
    if (row.type === 'income' || row.type === 'transfer' || row.amount >= 0) continue;
    const amount = Math.abs(row.amount);
    if (!countsTowardBudget(row)) {
      excluded.push(labelOf(row));
      continue;
    }
    const date = toDate(row.date);
    const ahead = getItalyDateIso(date) > todayIso;
    const day = hasNoDay(row) ? null : getItalyDate(date).getDate();
    const isAside = mode.kind === 'year' && isSetAside(row);
    let category = byCategory.get(row.categoryId);
    if (!category) {
      category = {
        id: row.categoryId,
        name: row.categoryName,
        type: row.type,
        spent: 0,
        scheduled: 0,
        scheduledDays: [],
        subs: [],
        subMap: new Map(),
      };
      byCategory.set(row.categoryId, category);
    }
    addTo(category, amount, ahead, day, isAside);
    const subId = row.subCategoryId || NO_SUBCATEGORY_ID;
    let sub = category.subMap.get(subId);
    if (!sub) {
      sub = {
        id: subId,
        name: row.subCategoryId ? row.subCategoryName || 'Senza nome' : 'Senza sottocategoria',
        spent: 0,
        scheduled: 0,
        scheduledDays: [],
      };
      category.subMap.set(subId, sub);
    }
    addTo(sub, amount, ahead, day, isAside);
  }
  const categories = Array.from(byCategory.values()).map(({ subMap, ...category }) => ({
    ...category,
    scheduledDays: [...category.scheduledDays].sort((a, b) => a - b),
    subs: Array.from(subMap.values()).map((s) => ({
      ...s,
      scheduledDays: [...s.scheduledDays].sort((a, b) => a - b),
    })),
  }));
  excluded.sort((a, b) => b.amount - a.amount);
  return { categories, excluded, setAside, elsewhere };
}

// ─── The mosaic ──────────────────────────────────────────────────────────────

/** Which level the mosaic shows: the ceiling, a type's budget (the pill, D-CF19), a category (the drill, D-CF18). */
export type MosaicScope =
  | { kind: 'all' }
  | { kind: 'type'; type: SpendingType }
  | { kind: 'category'; categoryId: string };

/** `setAside`: «Accantonati», a kind of its own so that `mergeOthers` never folds it into «Altre N» (D-IM30). */
export type MosaicCellKind = 'budget' | 'category' | 'others' | 'setAside';

export const SET_ASIDE_CELL_KEY = '__set_aside__';

export interface MosaicCell {
  key: string;
  kind: MosaicCellKind;
  label: string;
  /** The category of the cell (the sub-category's parent inside a drill); absent on «Altre N». */
  categoryId?: string;
  /** Inside a drill, the sub-category (`NO_SUBCATEGORY_ID` for the rows without one). */
  subCategoryId?: string;
  spent: number;
  scheduled: number;
  /** Set aside and not paid yet: the whole «Accantonati» cell, or a part of an annual budget. */
  setAside: number;
  used: number;
  /** The container's budget; null for a full cell. */
  budget: number | null;
  /** What is left in the budget, `max(0, budget − used)`; 0 for a full cell. */
  left: number;
  /** The empty top as DRAWN: `left`, scaled down when the ceiling leaves less (P5), 0 past the frame. */
  drawnLeft: number;
  /** Used past the budget (the red part), 0 otherwise. */
  over: number;
  /** The cell's area in euro: `used + drawnLeft`. */
  size: number;
  scheduledDays: number[];
  undatedAhead?: boolean;
  /** A category with sub-categories that spent: the tap enters it (D-CF18). */
  drillable: boolean;
  /** The categories merged into «Altre N», largest first. */
  members?: { label: string; amount: number }[];
}

export type MosaicFrameKind = 'ceiling' | 'budget' | 'plain';

export interface MosaicFrame {
  /** «Tetto», «Spese variabili», the category's name. */
  label: string;
  kind: MosaicFrameKind;
  /** The frame's area: the ceiling, the budget, or — `plain`, a category without budget — what it used. */
  amount: number;
}

export interface BudgetMosaic {
  scope: MosaicScope;
  /** Null without a ceiling (only budgets, nothing set, a closed period): the cells stand on their own. */
  frame: MosaicFrame | null;
  cells: MosaicCell[];
  /** Σ used of the cells, the frame's «1.300 di 1.900 €». */
  used: number;
  /** The frame's own empty space (0 without a frame, past the frame, or when P5 squeezes). */
  free: number;
  /** Every empty space: the frame's plus the containers' drawn ones. With a frame it is `frame − used` (≥ 0). */
  remaining: number;
  /** Σ `left` of the containers, before any squeeze. */
  budgetsLeft: number;
  /** P5: the containers' empty tops were scaled down because the ceiling leaves less than they hold. */
  squeezed: boolean;
  /** Used past the frame (the strip outside it); 0 when it holds. */
  overFrame: number;
  /** Past the frame: the budgets that still had room, which the frame no longer leaves (criterion 4). */
  vanished: { label: string; amount: number }[];
  /** The type budgets of the month, for the pill «Tutte · Variabili» (only at the root). */
  typeBudgets: { type: SpendingType; amount: number }[];
  /** True when budgets are read at all (a running or future month); false for a closed period. */
  budgetsOn: boolean;
}

export interface BuildMosaicInput {
  spending: MosaicSpending;
  /** The budget configuration's items (reconciled against the live categories). */
  items: readonly BudgetItem[];
  /** `overallMonthlyAmount`; null or 0 = none. */
  ceiling: number | null | undefined;
  /** A running or a future month: budgets and the ceiling apply. Otherwise only where the money went. */
  budgetsOn: boolean;
  scope: MosaicScope;
}

const isMonthlyExpense = (item: BudgetItem) => item.kind === 'expense' && item.period === 'monthly';

function bucketCell(
  bucket: MosaicBucket,
  key: string,
  budget: number | null,
  extra: Partial<MosaicCell>,
): MosaicCell {
  const setAside = bucket.setAside ?? 0;
  const used = bucket.spent + bucket.scheduled + setAside;
  const left = budget !== null ? Math.max(0, budget - used) : 0;
  return {
    key,
    kind: budget !== null ? 'budget' : 'category',
    label: bucket.name,
    spent: bucket.spent,
    scheduled: bucket.scheduled,
    setAside,
    used,
    budget,
    left,
    drawnLeft: left,
    over: budget !== null ? Math.max(0, used - budget) : 0,
    size: used + left,
    scheduledDays: bucket.scheduledDays,
    ...(bucket.undatedAhead ? { undatedAhead: true } : {}),
    drillable: false,
    ...extra,
  };
}

/**
 * «Altre N» (§ 5.5 rule 8): a full cell with no calendar, under 2% of the base, joins it — but only when there
 * are at least two such cells: a single one stays itself.
 */
function mergeOthers(cells: MosaicCell[], base: number): MosaicCell[] {
  const small = cells.filter(
    (c) => c.kind === 'category' && c.scheduled === 0 && c.used < OTHERS_SHARE * base,
  );
  if (small.length < 2) return cells;
  const smallKeys = new Set(small.map((c) => c.key));
  const spent = small.reduce((sum, c) => sum + c.spent, 0);
  const members = [...small]
    .sort((a, b) => b.used - a.used)
    .map((c) => ({ label: c.label, amount: c.used }));
  const others: MosaicCell = {
    key: '__others__',
    kind: 'others',
    label: `Altre ${small.length}`,
    spent,
    scheduled: 0,
    setAside: 0,
    used: spent,
    budget: null,
    left: 0,
    drawnLeft: 0,
    over: 0,
    size: spent,
    scheduledDays: [],
    drillable: false,
    members,
  };
  return [...cells.filter((c) => !smallKeys.has(c.key)), others];
}

const TYPE_FRAME_LABEL: Record<SpendingType, string> = {
  fixed: 'Spese fisse',
  variable: 'Spese variabili',
  debt: 'Debiti',
};

export function typeFrameLabel(type: SpendingType): string {
  return TYPE_FRAME_LABEL[type];
}

/**
 * The mosaic of one level. The rules of § 5.5, with P5 (D-CF33): when the containers' empty tops hold more
 * than the frame leaves, each is scaled by `(frame − used) ÷ Σ left`, so the frame is worth its amount and
 * every white adds up to what can still be spent.
 */
export function buildBudgetMosaic({
  spending,
  items,
  ceiling,
  budgetsOn,
  scope,
}: BuildMosaicInput): BudgetMosaic {
  const monthly = budgetsOn ? items.filter(isMonthlyExpense) : [];
  const categoryBudget = new Map<string, number>();
  const subBudget = new Map<string, number>();
  const typeBudgets: { type: SpendingType; amount: number }[] = [];
  for (const item of monthly) {
    if (item.scope === 'category' && item.categoryId)
      categoryBudget.set(item.categoryId, item.amount);
    else if (item.scope === 'subcategory' && item.categoryId && item.subCategoryId)
      subBudget.set(`${item.categoryId}/${item.subCategoryId}`, item.amount);
    else if (item.scope === 'type' && item.expenseType && item.expenseType !== 'income')
      typeBudgets.push({ type: item.expenseType as SpendingType, amount: item.amount });
  }

  let frame: MosaicFrame | null = null;
  let cells: MosaicCell[];

  if (scope.kind === 'category') {
    const category = spending.categories.find((c) => c.id === scope.categoryId);
    const subs = category?.subs ?? [];
    cells = subs.map((sub) =>
      bucketCell(
        sub,
        sub.id,
        sub.id !== NO_SUBCATEGORY_ID
          ? (subBudget.get(`${scope.categoryId}/${sub.id}`) ?? null)
          : null,
        {
          categoryId: scope.categoryId,
          subCategoryId: sub.id,
        },
      ),
    );
    // A sub-category budget that spent nothing yet is still a container: all of it is left.
    for (const [key, amount] of subBudget) {
      const [catId, subId] = key.split('/');
      if (catId !== scope.categoryId || cells.some((c) => c.subCategoryId === subId)) continue;
      const name =
        items.find((i) => i.scope === 'subcategory' && i.subCategoryId === subId)
          ?.subCategoryName ?? 'Sottocategoria';
      cells.push(
        bucketCell({ id: subId, name, spent: 0, scheduled: 0, scheduledDays: [] }, subId, amount, {
          categoryId: catId,
          subCategoryId: subId,
        }),
      );
    }
    const budget = categoryBudget.get(scope.categoryId);
    const used = cells.reduce((sum, c) => sum + c.used, 0);
    frame = {
      label: category?.name ?? '',
      kind: budget !== undefined ? 'budget' : 'plain',
      amount: budget ?? used,
    };
  } else {
    const typeBudget =
      scope.kind === 'type' ? typeBudgets.find((t) => t.type === scope.type) : undefined;
    const inScope = spending.categories.filter(
      (c) => scope.kind !== 'type' || c.type === scope.type,
    );
    cells = inScope.map((category) =>
      bucketCell(category, category.id, categoryBudget.get(category.id) ?? null, {
        categoryId: category.id,
        drillable: category.subs.some((s) => s.id !== NO_SUBCATEGORY_ID),
      }),
    );
    // A monthly category budget with nothing spent yet: an empty container (only at the root, where the type is not known).
    if (scope.kind === 'all') {
      for (const [catId, amount] of categoryBudget) {
        if (cells.some((c) => c.categoryId === catId)) continue;
        const name =
          items.find((i) => i.scope === 'category' && i.categoryId === catId)?.categoryName ??
          'Categoria';
        cells.push(
          bucketCell(
            { id: catId, name, spent: 0, scheduled: 0, scheduledDays: [] },
            catId,
            amount,
            { categoryId: catId },
          ),
        );
      }
    }
    if (scope.kind === 'type' && typeBudget)
      frame = { label: TYPE_FRAME_LABEL[scope.type], kind: 'budget', amount: typeBudget.amount };
    else if (scope.kind === 'all' && budgetsOn && ceiling && ceiling > 0) {
      frame = { label: 'Tetto', kind: 'ceiling', amount: ceiling };
      // Only inside the ceiling: without one there is nothing it takes room from (§ 9.4).
      if (spending.setAside > 0) {
        const bucket = { id: SET_ASIDE_CELL_KEY, name: 'Accantonati', spent: 0, scheduled: 0, scheduledDays: [], setAside: spending.setAside };
        cells.push(bucketCell(bucket, SET_ASIDE_CELL_KEY, null, { kind: 'setAside' }));
      }
    }
  }

  const used = cells.reduce((sum, c) => sum + c.used, 0);
  const base = frame && frame.kind !== 'plain' ? frame.amount : used;
  cells = mergeOthers(cells, base);
  const budgetsLeft = cells.reduce((sum, c) => sum + c.left, 0);

  let free = 0;
  let overFrame = 0;
  let squeezed = false;
  const vanished: { label: string; amount: number }[] = [];

  if (frame && frame.kind !== 'plain') {
    if (used > frame.amount) {
      // Past the frame (§ 5.5 rule 5): the containers shrink to what they used, the frame stays its amount.
      overFrame = used - frame.amount;
      for (const cell of cells) {
        if (cell.left > 0) vanished.push({ label: cell.label, amount: cell.left });
        cell.drawnLeft = 0;
        cell.size = cell.used;
      }
      vanished.sort((a, b) => b.amount - a.amount);
    } else {
      const room = frame.amount - used;
      if (budgetsLeft > room) {
        // P5: the empty tops hold more than the frame leaves; scaled in proportion, the frame keeps its worth.
        squeezed = true;
        const k = budgetsLeft > 0 ? room / budgetsLeft : 0;
        for (const cell of cells) {
          cell.drawnLeft = cell.left * k;
          cell.size = cell.used + cell.drawnLeft;
        }
      } else free = room - budgetsLeft;
    }
  }

  cells = cells
    .filter((c) => c.size > 0)
    .sort((a, b) => b.size - a.size || a.label.localeCompare(b.label, 'it'));
  const remaining = free + cells.reduce((sum, c) => sum + c.drawnLeft, 0);

  return {
    scope,
    frame,
    cells,
    used,
    free,
    remaining,
    budgetsLeft,
    squeezed,
    overFrame,
    vanished,
    typeBudgets: scope.kind === 'all' ? typeBudgets.sort((a, b) => b.amount - a.amount) : [],
    budgetsOn,
  };
}

/**
 * The year's mosaic (§ 5.5 rule 9): one container per annual expense budget of a category (and of a
 * sub-category whose category has none, the quota's rule § 5.5.1), filled by the whole year — booked and dated
 * ahead to December. No frame, no «Altre N». `spending` is the year's.
 */
export function buildAnnualMosaic(
  spending: MosaicSpending,
  items: readonly BudgetItem[],
): MosaicCell[] {
  const annual = items.filter((i) => i.kind === 'expense' && i.period === 'annual');
  const withCategoryBudget = new Set(
    annual.filter((i) => i.scope === 'category').map((i) => i.categoryId),
  );
  const cells: MosaicCell[] = [];
  for (const item of annual) {
    if (item.scope === 'category' && item.categoryId) {
      const category = spending.categories.find((c) => c.id === item.categoryId);
      const bucket = category ?? {
        id: item.categoryId,
        name: item.categoryName ?? 'Categoria',
        spent: 0,
        scheduled: 0,
        scheduledDays: [],
      };
      cells.push(
        bucketCell(bucket, `y/${item.categoryId}`, item.amount, {
          categoryId: item.categoryId,
          label: category?.name ?? item.categoryName ?? 'Categoria',
        }),
      );
    } else if (
      item.scope === 'subcategory' &&
      item.categoryId &&
      item.subCategoryId &&
      !withCategoryBudget.has(item.categoryId)
    ) {
      const sub = spending.categories
        .find((c) => c.id === item.categoryId)
        ?.subs.find((s) => s.id === item.subCategoryId);
      const bucket = sub ?? {
        id: item.subCategoryId,
        name: item.subCategoryName ?? 'Sottocategoria',
        spent: 0,
        scheduled: 0,
        scheduledDays: [],
      };
      cells.push(
        bucketCell(bucket, `y/${item.categoryId}/${item.subCategoryId}`, item.amount, {
          categoryId: item.categoryId,
          subCategoryId: item.subCategoryId,
          label: sub?.name ?? item.subCategoryName ?? 'Sottocategoria',
        }),
      );
    }
  }
  return cells.filter((c) => c.size > 0).sort((a, b) => b.size - a.size);
}

// ─── The squarified layout (Bruls, Huizing, van Wijk 2000) ───────────────────

export interface MosaicRect {
  index: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

function worstRatio(row: number[], side: number): number {
  const sum = row.reduce((a, b) => a + b, 0);
  let worst = 0;
  for (const v of row)
    worst = Math.max(worst, (side * side * v) / (sum * sum), (sum * sum) / (side * side * v));
  return worst;
}

/**
 * Lays `values` (any unit, already sorted largest first) into the `w × h` rectangle, each rectangle's area
 * proportional to its value: rows along the shorter side, grown while the worst aspect ratio improves.
 * Returns one rectangle per positive value, in input order of their index.
 */
export function layoutMosaic(values: readonly number[], w: number, h: number): MosaicRect[] {
  const total = values.reduce((a, b) => a + Math.max(0, b), 0);
  if (total <= 0 || w <= 0 || h <= 0) return [];
  const scale = (w * h) / total;
  const queue = values
    .map((v, index) => ({ index, area: Math.max(0, v) * scale }))
    .filter((e) => e.area > 0);
  const out: MosaicRect[] = [];
  let x = 0;
  let y = 0;
  let width = w;
  let height = h;
  while (queue.length > 0) {
    const side = Math.min(width, height);
    const row = [queue.shift()!];
    while (
      queue.length > 0 &&
      worstRatio(
        [...row, queue[0]].map((e) => e.area),
        side,
      ) <=
        worstRatio(
          row.map((e) => e.area),
          side,
        )
    ) {
      row.push(queue.shift()!);
    }
    const rowArea = row.reduce((sum, e) => sum + e.area, 0);
    const last = queue.length === 0;
    if (width >= height) {
      const rw = last ? width : rowArea / height;
      let yy = y;
      for (const [i, e] of row.entries()) {
        const rh = i === row.length - 1 ? y + height - yy : e.area / rw;
        out.push({ index: e.index, x, y: yy, w: rw, h: rh });
        yy += rh;
      }
      x += rw;
      width -= rw;
    } else {
      const rh = last ? height : rowArea / width;
      let xx = x;
      for (const [i, e] of row.entries()) {
        const rw = i === row.length - 1 ? x + width - xx : e.area / rh;
        out.push({ index: e.index, x: xx, y, w: rw, h: rh });
        xx += rw;
      }
      y += rh;
      height -= rh;
    }
  }
  return out;
}

/** The worst aspect ratio of a layout (`max(w/h, h/w)`), for the property test against a strip. */
export function worstAspect(rects: readonly MosaicRect[]): number {
  return rects.reduce((worst, r) => Math.max(worst, r.w / r.h, r.h / r.w), 1);
}

/**
 * How much of its label a cell of `w × h` px can carry (the sketch's measure): the name and the figure («58 di
 * 150 €») when both fit, the name alone, or nothing. Short of both, the cell is listed in the line under the mosaic and has a popover.
 */
export function fitMosaicLabel(
  name: string,
  w: number,
  h: number,
  figure = '',
): 'full' | 'name' | 'none' {
  // The figure is set in the numeric face, a little wider per character than the name.
  if (w >= Math.max(64, 6.3 * name.length + 16, 6.9 * figure.length + 16) && h >= 40) return 'full';
  if (w >= 5.3 * name.length + 10 && h >= 20) return 'name';
  return 'none';
}

// ─── The rows at 390 (D-CF17) ────────────────────────────────────────────────

export interface BudgetRow {
  key: string;
  label: string;
  categoryId?: string;
  used: number;
  scheduled: number;
  /** Set aside and not paid yet, inside an annual budget. */
  setAside?: number;
  budget: number | null;
  left: number;
  over: number;
  drillable: boolean;
}

export interface BudgetRows {
  /** The month's budgets (types first, then categories), fullest first. */
  budgets: BudgetRow[];
  /** The categories without a budget, largest first («Senza budget · N categorie»). */
  unbudgeted: BudgetRow[];
  unbudgetedTotal: number;
}

/**
 * The phone's rows from the same mosaic figures: the type budgets, then the month's budgets from the fullest
 * (`used ÷ budget`), then the categories without one (§ 5.5, «A 390»). `mosaic` is the root's.
 */
export function buildBudgetRows(mosaic: BudgetMosaic, spending: MosaicSpending): BudgetRows {
  const types: BudgetRow[] = mosaic.typeBudgets.map((t) => {
    const used = spending.categories
      .filter((c) => c.type === t.type)
      .reduce((sum, c) => sum + c.spent + c.scheduled, 0);
    const scheduled = spending.categories
      .filter((c) => c.type === t.type)
      .reduce((sum, c) => sum + c.scheduled, 0);
    return {
      key: `type/${t.type}`,
      label: TYPE_FRAME_LABEL[t.type],
      used,
      scheduled,
      budget: t.amount,
      left: Math.max(0, t.amount - used),
      over: Math.max(0, used - t.amount),
      drillable: false,
    };
  });
  const fromCell = (c: MosaicCell): BudgetRow => ({
    key: c.key,
    label: c.label,
    categoryId: c.categoryId,
    used: c.used,
    scheduled: c.scheduled,
    budget: c.budget,
    left: c.left,
    over: c.over,
    drillable: c.drillable,
  });
  const budgets = mosaic.cells
    .filter((c) => c.kind === 'budget')
    .map(fromCell)
    .sort((a, b) => b.used / (b.budget || 1) - a.used / (a.budget || 1));
  // The phone lists every category: «Altre N» is the mosaic's way to keep small tiles legible, not the list's.
  const unbudgeted: BudgetRow[] = [];
  for (const c of mosaic.cells) {
    if (c.kind === 'category') unbudgeted.push(fromCell(c));
    if (c.kind === 'others') {
      for (const m of c.members ?? []) {
        const category = spending.categories.find((s) => s.name === m.label);
        unbudgeted.push({
          key: category?.id ?? m.label,
          label: m.label,
          categoryId: category?.id,
          used: m.amount,
          scheduled: 0,
          budget: null,
          left: 0,
          over: 0,
          drillable: category ? category.subs.some((s) => s.id !== NO_SUBCATEGORY_ID) : false,
        });
      }
    }
  }
  unbudgeted.sort((a, b) => b.used - a.used);
  return {
    budgets: [...types, ...budgets],
    unbudgeted,
    unbudgetedTotal: unbudgeted.reduce((sum, r) => sum + r.used, 0),
  };
}
