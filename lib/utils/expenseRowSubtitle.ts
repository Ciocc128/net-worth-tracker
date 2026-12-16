import type { Expense } from '@/types/expenses';

/**
 * The row's title in the compact feed: the note when the row has one, else the category.
 * Shared with the row's accessible name, so the two never drift apart.
 */
export function rowTitle(expense: Pick<Expense, 'notes' | 'categoryName'>): string {
  return expense.notes?.trim() || expense.categoryName;
}

/**
 * The row's second line (UM4 P12, D-UM11; CF8, D-CF13): «categoria · conto», the category never on
 * both lines.
 *
 * - A row WITH a note has the note as its title, so the second line names where it belongs:
 *   «Alimentari · Spesa · Conto BNL» (category, sub-category and account, each only when there is one).
 * - A row WITHOUT a note already has the category as its title, so the second line says something
 *   new: the sub-category and the account — «Spesa · Conto BNL» — or nothing (an empty string: the
 *   row keeps its height, the line is just blank).
 * - `compact` is the phone's line (D-CF13: «a 390 solo la categoria»): the category of a row with a
 *   note, the sub-category of one without, and no account.
 */
export function rowSubtitle(
  expense: Pick<Expense, 'notes' | 'categoryName' | 'subCategoryName'>,
  accountName?: string | null,
  compact = false,
): string {
  const subCategory = expense.subCategoryName?.trim() || null;
  const account = compact ? null : accountName?.trim() || null;
  if (expense.notes?.trim()) {
    return [expense.categoryName, compact ? null : subCategory, account].filter(Boolean).join(' · ');
  }
  return [subCategory, account].filter(Boolean).join(' · ');
}
