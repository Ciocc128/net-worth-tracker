/**
 * The draft behind the «Tetto e budget» window (CF5, doc/cashflow-revisione/README.md § 5.9): pure
 * helpers that list what a new budget can point at, order the rows the window prints, build a new
 * item and work out what a «Salva» must write. The window edits a LOCAL copy of the whole
 * configuration; nothing here touches Firestore, so every rule is testable on plain objects.
 */

import type { BudgetItem, BudgetKind, BudgetPeriod } from '@/types/budget';
import type { ExpenseCategory, ExpenseType } from '@/types/expenses';
import { budgetItemKey, categoryKind } from '@/lib/utils/budgetUtils';

/** The three expense types a budget can span: «Tutte le variabili», «Tutte le fisse», «Tutti i debiti». */
export const BUDGET_TYPE_CHOICES = ['variable', 'fixed', 'debt'] as const;
type BudgetTypeChoice = (typeof BUDGET_TYPE_CHOICES)[number];

const TYPE_ROW_LABEL: Record<BudgetTypeChoice, string> = {
  variable: 'Tutte le variabili',
  fixed: 'Tutte le fisse',
  debt: 'Tutti i debiti',
};

/** Which of the window's three lists a row belongs to. */
export type BudgetSectionId = 'monthly' | 'annual' | 'income';

export function sectionOfItem(item: Pick<BudgetItem, 'kind' | 'period'>): BudgetSectionId {
  if (item.kind === 'income') return 'income';
  return item.period === 'annual' ? 'annual' : 'monthly';
}

/** What a new row in a section is: its kind and its horizon. */
export function sectionShape(section: BudgetSectionId): { kind: BudgetKind; period: BudgetPeriod } {
  if (section === 'income') return { kind: 'income', period: 'monthly' };
  return { kind: 'expense', period: section };
}

/** The row's name as the window prints it — a type budget reads «Tutte le variabili», never the raw id. */
export function budgetRowLabel(item: BudgetItem): string {
  if (item.scope === 'type') {
    if (item.expenseType === 'income') return 'Tutte le entrate';
    return TYPE_ROW_LABEL[item.expenseType as BudgetTypeChoice] ?? item.expenseType ?? '';
  }
  if (item.scope === 'subcategory') return `${item.categoryName ?? ''} › ${item.subCategoryName ?? ''}`;
  return item.categoryName ?? '';
}

/**
 * The rows of one section in the order the window prints them: the type budgets first (they span
 * the categories), then each category with its subcategories right under it; inside each group by
 * the saved `order`. A subcategory whose category has no row of its own keeps its place by the
 * category's first appearance, so the slice never floats away from its parent.
 */
export function orderSectionRows(items: BudgetItem[], section: BudgetSectionId, categories: ReadonlyArray<ExpenseCategory>): BudgetItem[] {
  const rows = items.filter((i) => sectionOfItem(i) === section);
  const byOrder = (a: BudgetItem, b: BudgetItem) => a.order - b.order;
  const types = rows.filter((i) => i.scope === 'type').sort(byOrder);
  const wholes = rows.filter((i) => i.scope === 'category').sort(byOrder);
  const slices = rows.filter((i) => i.scope === 'subcategory');
  const categoryIndex = new Map(categories.map((c, i) => [c.id, i]));
  const subIndex = (item: BudgetItem) => {
    const sub = categories.find((c) => c.id === item.categoryId)?.subCategories.findIndex((s) => s.id === item.subCategoryId);
    return sub == null || sub < 0 ? Number.MAX_SAFE_INTEGER : sub;
  };

  const out: BudgetItem[] = [...types];
  const placed = new Set<string>();
  for (const whole of wholes) {
    out.push(whole);
    for (const slice of slices.filter((s) => s.categoryId === whole.categoryId).sort((a, b) => subIndex(a) - subIndex(b) || byOrder(a, b))) {
      out.push(slice);
      placed.add(slice.id);
    }
  }
  // Slices whose category has no budget: grouped by category, in the category list's order.
  const loose = slices
    .filter((s) => !placed.has(s.id))
    .sort((a, b) => (categoryIndex.get(a.categoryId ?? '') ?? 0) - (categoryIndex.get(b.categoryId ?? '') ?? 0) || subIndex(a) - subIndex(b));
  return [...out, ...loose];
}

/** One thing a new budget can point at: a type, a category or a subcategory. */
export interface BudgetChoice {
  /** `budgetItemKey` of the item it would create: the one-budget-per-target rule reads it. */
  key: string;
  label: string;
  scope: BudgetItem['scope'];
  group: 'Tipi' | 'Categorie' | 'Sottocategorie';
  expenseType?: BudgetItem['expenseType'];
  categoryId?: string;
  categoryName?: string;
  subCategoryId?: string;
  subCategoryName?: string;
}

/**
 * What a new row of `section` can point at: the types (expense sections only), the categories of
 * its kind and their subcategories — minus every target that already has a budget, in any
 * section (a target holds ONE budget, as the single-item dialog refused before).
 */
export function listBudgetChoices(
  section: BudgetSectionId,
  categories: ReadonlyArray<ExpenseCategory>,
  items: ReadonlyArray<BudgetItem>,
): BudgetChoice[] {
  const { kind } = sectionShape(section);
  const taken = new Set(items.map((i) => `${i.kind}:${budgetItemKey(i)}`));
  const out: BudgetChoice[] = [];

  if (kind === 'expense') {
    for (const type of BUDGET_TYPE_CHOICES) {
      const key = budgetItemKey({ scope: 'type', expenseType: type });
      if (!taken.has(`expense:${key}`)) out.push({ key, label: TYPE_ROW_LABEL[type], scope: 'type', group: 'Tipi', expenseType: type });
    }
  }
  for (const category of categories.filter((c) => categoryKind(c) === kind)) {
    const catKey = budgetItemKey({ scope: 'category', categoryId: category.id });
    if (!taken.has(`${kind}:${catKey}`)) {
      out.push({ key: catKey, label: category.name, scope: 'category', group: 'Categorie', categoryId: category.id, categoryName: category.name });
    }
  }
  for (const category of categories.filter((c) => categoryKind(c) === kind)) {
    for (const sub of category.subCategories) {
      const key = budgetItemKey({ scope: 'subcategory', categoryId: category.id, subCategoryId: sub.id });
      if (taken.has(`${kind}:${key}`)) continue;
      out.push({
        key,
        label: `${category.name} › ${sub.name}`,
        scope: 'subcategory',
        group: 'Sottocategorie',
        categoryId: category.id,
        categoryName: category.name,
        subCategoryId: sub.id,
        subCategoryName: sub.name,
      });
    }
  }
  return out;
}

/** A new item for `choice` in `section`, ordered after the section's last row. */
export function buildBudgetItem(
  choice: BudgetChoice,
  section: BudgetSectionId,
  amount: number,
  existing: ReadonlyArray<BudgetItem>,
  id: string,
): BudgetItem {
  const { kind, period } = sectionShape(section);
  const maxOrder = existing.filter((i) => i.kind === kind && i.period === period).reduce((max, i) => Math.max(max, i.order), -1);
  const item: BudgetItem = { id, kind, period, scope: choice.scope, amount, order: maxOrder + 1 };
  if (choice.scope === 'type') item.expenseType = choice.expenseType as Exclude<ExpenseType, 'transfer'>;
  if (choice.categoryId) {
    item.categoryId = choice.categoryId;
    item.categoryName = choice.categoryName;
  }
  if (choice.subCategoryId) {
    item.subCategoryId = choice.subCategoryId;
    item.subCategoryName = choice.subCategoryName;
  }
  return item;
}

export interface BudgetItemsDiff {
  /** New rows and rows whose amount changed. */
  upserts: BudgetItem[];
  /** Ids of the rows that went away. */
  removedIds: string[];
}

/**
 * What «Salva» must write: only the rows that are new or changed, and the ones removed. A draft
 * that was not touched yields nothing, so the type, subcategory and income budgets saved before
 * come back identical (the round-trip the acceptance criterion asks for).
 */
export function diffBudgetItems(saved: ReadonlyArray<BudgetItem>, draft: ReadonlyArray<BudgetItem>): BudgetItemsDiff {
  const savedById = new Map(saved.map((i) => [i.id, i]));
  const draftIds = new Set(draft.map((i) => i.id));
  const upserts = draft.filter((i) => {
    const before = savedById.get(i.id);
    return !before || before.amount !== i.amount;
  });
  const removedIds = saved.filter((i) => !draftIds.has(i.id)).map((i) => i.id);
  return { upserts, removedIds };
}
