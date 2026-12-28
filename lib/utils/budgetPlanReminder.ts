/**
 * The January reminder of the budget plan (doc/pianificazione-budget/README.md § 11.5, D-PB30): the plan opens only from
 * the mosaic's pencil, so «Da controllare» asks for it while the year has none.
 *
 * A module apart from `budgetPlan.ts` on purpose: the page reads this one, and the plan's calculations stay in the
 * window's chunk.
 */

import type { BudgetConfig, BudgetItem } from '@/types/budget';
import { getItalyMonthYear } from '@/lib/utils/dateHelpers';

export interface PlanReminder {
  year: number;
  /** What the averages now include; null when the account has nothing of the year before. */
  subtitle: string | null;
}

/** «tutto il 2026», or «anche dicembre 2026» when the history is shorter than the year. */
export function averagesCover(year: number, wholeYear: boolean): string {
  return wholeYear ? `tutto il ${year}` : `anche dicembre ${year}`;
}

export interface PlanReminderInput {
  /** Null while the configuration is not read. */
  config: {
    ceiling: number | undefined;
    items: readonly BudgetItem[];
    yearPlans: BudgetConfig['yearPlans'];
  } | null;
  now: Date;
  /** The day of the account's first row, null with none; undefined while it is not read. */
  oldest: Date | null | undefined;
}

/**
 * From 1 to 31 January (Italian calendar), for an account that has a ceiling or a spending budget and no plan for the
 * year. A plan saved in December counts: the window itself then asks to check it.
 */
export function selectPlanReminder({ config, now, oldest }: PlanReminderInput): PlanReminder | null {
  const { year, month } = getItalyMonthYear(now);
  if (month !== 1 || !config || oldest === undefined) return null;
  const budgets = (config.ceiling ?? 0) > 0 || config.items.some((item) => item.kind === 'expense');
  if (!budgets || config.yearPlans?.[String(year)]) return null;
  const first = oldest ? getItalyMonthYear(oldest) : null;
  const subtitle =
    first && first.year < year
      ? `Le medie comprendono ${averagesCover(year - 1, first.year < year - 1 || first.month === 1)}.`
      : null;
  return { year, subtitle };
}
