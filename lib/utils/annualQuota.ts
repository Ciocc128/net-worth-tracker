/**
 * The monthly share of the annual budgets (doc/cashflow-revisione/README.md § 5.5.1, CF6b; D-CF26–D-CF32):
 * «the annual expenses of this month stay within their average, and does the year keep the pace?». Pure, no DOM.
 *
 * `Q = Σ annual budgets ÷ 12`, unrounded. Counted: the annual budgets of a CATEGORY, and the annual budgets of a
 * SUB-CATEGORY only when its category has no annual budget of its own (no double count); the annual budgets «per
 * tipo» stay out. A month's `used` is what those categories spent, booked plus dated ahead, over the rows that
 * count toward the budget (`countsTowardBudget`, the same rule as the mosaic), each in the month it is JUDGED in: a
 * row set aside fills the month it was decided in, whole (doc/impegni-da-pagare/README.md § 9.4). Only a running or a future month
 * has a row: the closed months, a year, «da inizio anno» and a free period have none (D-CF31).
 */

import type { Expense } from '@/types/expenses';
import type { BudgetItem } from '@/types/budget';
import { countsTowardBudget } from '@/lib/utils/budgetUtils';
import { getItalyDateIso, toDate } from '@/lib/utils/dateHelpers';
import { isSetAside, judgedMonthOf } from '@/lib/utils/judgedMonth';

export interface AnnualQuotaPart {
  label: string;
  amount: number;
}

export interface AnnualQuotaMonth {
  /** 1 = January. */
  month: number;
  /** Booked up to today. */
  spent: number;
  /** Dated after today. */
  scheduled: number;
  /** Set aside in this month and not paid yet. */
  setAside: number;
  /** `spent + scheduled + setAside`. */
  used: number;
  /** Against the chosen month: before it, it, or after it. */
  position: 'before' | 'chosen' | 'after';
  /** What filled the month, largest first (only the positive ones). */
  parts: AnnualQuotaPart[];
}

export interface AnnualQuota {
  year: number;
  /** The chosen month, 1 = January: the period's month, or today's in the running year's view (the pace's end). */
  chosen: number;
  /**
   * The chosen month is lit (a month period); false in the running year's view (D-CF40), where the row has no month
   * of its own and the sentence says only the pace.
   */
  lit: boolean;
  /** `Σ annual budgets ÷ 12`, unrounded. */
  quota: number;
  /** `Σ annual budgets`. */
  yearTotal: number;
  /** How many categories (or sub-categories) the quota counts. */
  categories: number;
  months: AnnualQuotaMonth[];
  /** `U`: spent from January to the chosen month. */
  sinceJanuary: number;
  /** `E = Q × k`: what the pace allows up to the chosen month. */
  expected: number;
  /** The chosen month's `used − Q` when positive, else 0. */
  overQuota: number;
  /** The chosen month's `Q − used` when positive, else 0. */
  left: number;
  /** `U − E` when positive, else 0. */
  overPace: number;
  /** `(12Q − U) ÷ (12 − k)` when the pace is exceeded, the year can still be kept and `k < 12`; else null. */
  adviceMonthly: number | null;
  /** `U − 12Q` when the year's budgets are exceeded (no advice then), else 0. */
  overYear: number;
}

interface Counted {
  categoryIds: Set<string>;
  subKeys: Set<string>;
  labels: Map<string, string>;
  total: number;
  count: number;
}

function countedBudgets(items: readonly BudgetItem[]): Counted {
  const annual = items.filter((i) => i.kind === 'expense' && i.period === 'annual');
  const categoryIds = new Set<string>();
  const subKeys = new Set<string>();
  const labels = new Map<string, string>();
  let total = 0;
  let count = 0;
  const withCategory = new Set(
    annual.filter((i) => i.scope === 'category' && i.categoryId).map((i) => i.categoryId as string),
  );
  for (const item of annual) {
    if (item.scope === 'category' && item.categoryId) {
      if (categoryIds.has(item.categoryId)) continue;
      categoryIds.add(item.categoryId);
      labels.set(item.categoryId, item.categoryName ?? 'Categoria');
      total += item.amount;
      count += 1;
    } else if (
      item.scope === 'subcategory' &&
      item.categoryId &&
      item.subCategoryId &&
      !withCategory.has(item.categoryId)
    ) {
      const key = `${item.categoryId}/${item.subCategoryId}`;
      if (subKeys.has(key)) continue;
      subKeys.add(key);
      labels.set(key, item.subCategoryName ?? 'Sottocategoria');
      total += item.amount;
      count += 1;
    }
  }
  return { categoryIds, subKeys, labels, total, count };
}

/**
 * The quota's figures for `chosenMonth` (1–12) of `year`, from the year's rows. `null` when no annual budget
 * counts (no row). Whether the period qualifies (a running or future month) is the caller's.
 */
export function buildAnnualQuota(
  rows: readonly Expense[],
  items: readonly BudgetItem[],
  year: number,
  chosenMonth: number,
  now: Date,
  options: { lit?: boolean } = {},
): AnnualQuota | null {
  const counted = countedBudgets(items);
  if (counted.count === 0 || counted.total <= 0) return null;
  const quota = counted.total / 12;
  const todayIso = getItalyDateIso(now);

  const spent = new Array<number>(12).fill(0);
  const scheduled = new Array<number>(12).fill(0);
  const setAside = new Array<number>(12).fill(0);
  const parts = Array.from({ length: 12 }, () => new Map<string, number>());

  for (const row of rows) {
    if (row.type === 'income' || row.type === 'transfer' || row.amount >= 0) continue;
    if (!countsTowardBudget(row)) continue;
    const judged = judgedMonthOf(row);
    if (!judged?.startsWith(`${year}-`)) continue;
    const key =
      counted.categoryIds.has(row.categoryId)
        ? row.categoryId
        : row.subCategoryId && counted.subKeys.has(`${row.categoryId}/${row.subCategoryId}`)
          ? `${row.categoryId}/${row.subCategoryId}`
          : null;
    if (key === null) continue;
    const m = Number(judged.slice(5, 7)) - 1;
    const amount = Math.abs(row.amount);
    if (getItalyDateIso(toDate(row.date)) <= todayIso) spent[m] += amount;
    else if (isSetAside(row)) setAside[m] += amount;
    else scheduled[m] += amount;
    parts[m].set(key, (parts[m].get(key) ?? 0) + amount);
  }

  const months: AnnualQuotaMonth[] = Array.from({ length: 12 }, (_, i) => ({
    month: i + 1,
    spent: spent[i],
    scheduled: scheduled[i],
    setAside: setAside[i],
    used: spent[i] + scheduled[i] + setAside[i],
    position: i + 1 < chosenMonth ? 'before' : i + 1 === chosenMonth ? 'chosen' : 'after',
    parts: Array.from(parts[i].entries())
      .map(([key, amount]) => ({ label: counted.labels.get(key) ?? key, amount }))
      .filter((p) => p.amount > 0)
      .sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label, 'it')),
  }));

  const chosen = months[chosenMonth - 1];
  const sinceJanuary = months.slice(0, chosenMonth).reduce((sum, m) => sum + m.used, 0);
  const expected = quota * chosenMonth;
  const overPace = Math.max(0, sinceJanuary - expected);
  const yearLeft = 12 * quota - sinceJanuary;
  return {
    year,
    chosen: chosenMonth,
    lit: options.lit ?? true,
    quota,
    yearTotal: counted.total,
    categories: counted.count,
    months,
    sinceJanuary,
    expected,
    overQuota: Math.max(0, chosen.used - quota),
    left: Math.max(0, quota - chosen.used),
    overPace,
    adviceMonthly: overPace > 0 && yearLeft > 0 && chosenMonth < 12 ? yearLeft / (12 - chosenMonth) : null,
    overYear: yearLeft < 0 ? -yearLeft : 0,
  };
}

/** A container grows past its quota up to twice it (§ 5.5.1); beyond that it stops and carries «↑». */
export const QUOTA_GROWTH_CAP = 2;
