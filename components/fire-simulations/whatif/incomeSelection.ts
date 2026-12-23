/**
 * The job-loss income picker's keys and sum — UI-side on purpose: the pure What If layer is
 * category-agnostic and receives only the SUM of the sources the user ticked (doc/guide/fire.md § FIRE,
 * What If and Goals). Selection is keyed per subcategory leaf so a category can be partially
 * selected (one partner's salary lost, the other retained).
 */

import type { IncomeSourceCategory } from '@/lib/services/fireService';

/** The sentinel `buildIncomeSourceBreakdown` (fireService) uses for income recorded without a subcategory. */
export const NO_SUBCATEGORY_ID = '__none__';

export function leafKey(categoryId: string, subCategoryId: string): string {
  return `${categoryId}::${subCategoryId}`;
}

export function categoryLeafKeys(category: IncomeSourceCategory): string[] {
  return category.subCategories.map((sub) => leafKey(category.categoryId, sub.subCategoryId));
}

export function collectLeafKeys(sources: IncomeSourceCategory[]): string[] {
  return sources.flatMap(categoryLeafKeys);
}

/** Lines of the picker drawn before «Mostra tutte», at `desktop:` (D-TL8, doc/tile-senza-buchi/README.md § 5). */
export const MAX_INCOME_LINES = 12;

/** A category recorded without subcategories: one line, its own leaf. */
export function isSingleLeafCategory(category: IncomeSourceCategory): boolean {
  return category.subCategories.length === 1 && category.subCategories[0].subCategoryId === NO_SUBCATEGORY_ID;
}

/** The lines of the whole picker: a category's own, plus one a subcategory when it has any. */
export function countIncomeLines(sources: IncomeSourceCategory[]): number {
  return sources.reduce((sum, category) => sum + 1 + (isSingleLeafCategory(category) ? 0 : category.subCategories.length), 0);
}

export interface ClosedIncomeList {
  /** The categories with the subcategories that are drawn, in their order. */
  sources: IncomeSourceCategory[];
  /** The leaves that are not drawn. */
  hiddenKeys: string[];
}

/**
 * The picker closed on `max` lines, a category's own line included. The leaves of `pinned` come first, each with its
 * category's line, then the others from the top, passing over what does not fit; the order on screen never changes. A pinned leaf is left out only when
 * the pinned ones alone are more than the lines there are.
 */
export function closeIncomeList(sources: IncomeSourceCategory[], pinned: Set<string>, max: number = MAX_INCOME_LINES): ClosedIncomeList {
  if (countIncomeLines(sources) <= max) return { sources, hiddenKeys: [] };
  const drawn = new Map<string, Set<string>>();
  let lines = 0;
  const take = (wanted: (key: string) => boolean) => {
    for (const category of sources) {
      for (const key of categoryLeafKeys(category)) {
        const own = drawn.get(category.categoryId);
        if (!wanted(key) || own?.has(key)) continue;
        const cost = (own ? 0 : 1) + (isSingleLeafCategory(category) ? 0 : 1);
        // Not the end: a later entry may cost one line where this one costs two.
        if (lines + cost > max) continue;
        lines += cost;
        if (own) own.add(key);
        else drawn.set(category.categoryId, new Set([key]));
      }
    }
  };
  take((key) => pinned.has(key));
  take((key) => !pinned.has(key));
  const isDrawn = (category: IncomeSourceCategory, subCategoryId: string) => drawn.get(category.categoryId)?.has(leafKey(category.categoryId, subCategoryId)) ?? false;
  return {
    sources: sources
      .filter((category) => drawn.has(category.categoryId))
      .map((category) => ({ ...category, subCategories: category.subCategories.filter((sub) => isDrawn(category, sub.subCategoryId)) })),
    hiddenKeys: sources.flatMap((category) => category.subCategories.filter((sub) => !isDrawn(category, sub.subCategoryId)).map((sub) => leafKey(category.categoryId, sub.subCategoryId))),
  };
}

/** The annual income of the ticked leaves — the one figure the pure layer receives. */
export function sumSelectedIncome(sources: IncomeSourceCategory[], selected: Set<string>): number {
  let total = 0;
  for (const category of sources) {
    for (const sub of category.subCategories) {
      if (selected.has(leafKey(category.categoryId, sub.subCategoryId))) total += sub.annualAmount;
    }
  }
  return total;
}
