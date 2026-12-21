import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/config', () => ({ db: {} }));
vi.mock('@/lib/utils/authFetch', () => ({ authenticatedFetch: vi.fn() }));
vi.mock('@/lib/services/dashboardOverviewInvalidation', () => ({
  invalidateDashboardOverviewSummary: vi.fn(),
}));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn(),
  getDoc: vi.fn(),
  setDoc: vi.fn(),
  deleteField: vi.fn(),
}));

// The Firebase chain is mocked as in budgetNarrative.test.ts.
import type { BudgetItem } from '@/types/budget';
import type { ExpenseCategory } from '@/types/expenses';
import { budgetRowLabel, buildBudgetItem, listBudgetChoices, orderSectionRows } from '@/lib/utils/budgetDraft';

const category = (id: string, name: string, type: ExpenseCategory['type'], subs: string[] = []): ExpenseCategory => ({
  id,
  userId: 'u',
  name,
  type,
  subCategories: subs.map((s) => ({ id: `${id}-${s}`, name: s })),
  createdAt: new Date(2026, 0, 1),
  updatedAt: new Date(2026, 0, 1),
});

const CATEGORIES = [
  category('cibo', 'Cibo', 'variable', ['Spesa', 'Ristoranti']),
  category('casa', 'Casa', 'fixed', ['Affitto']),
  category('stip', 'Stipendio', 'income'),
];

const item = (over: Partial<BudgetItem> & Pick<BudgetItem, 'id' | 'scope'>): BudgetItem => ({
  kind: 'expense',
  period: 'monthly',
  amount: 100,
  order: 0,
  ...over,
});

describe('listBudgetChoices', () => {
  it('offers types, categories and subcategories of a month list, minus the targets that already hold a budget', () => {
    const items = [item({ id: 'c', scope: 'category', categoryId: 'cibo' }), item({ id: 't', scope: 'type', expenseType: 'fixed' })];
    const labels = listBudgetChoices('monthly', CATEGORIES, items).map((c) => c.label);
    expect(labels).toEqual(['Tutte le variabili', 'Tutti i debiti', 'Casa', 'Cibo › Spesa', 'Cibo › Ristoranti', 'Casa › Affitto']);
  });

  it('offers only income categories to the income targets, and no type', () => {
    expect(listBudgetChoices('income', CATEGORIES, []).map((c) => c.label)).toEqual(['Stipendio']);
  });
});

describe('orderSectionRows and buildBudgetItem', () => {
  it('prints the types first and each subcategory right under its category', () => {
    const rows = [
      item({ id: 's2', scope: 'subcategory', categoryId: 'cibo', categoryName: 'Cibo', subCategoryId: 'cibo-Ristoranti', subCategoryName: 'Ristoranti', order: 3 }),
      item({ id: 'k', scope: 'category', categoryId: 'casa', categoryName: 'Casa', order: 1 }),
      item({ id: 'c', scope: 'category', categoryId: 'cibo', categoryName: 'Cibo', order: 0 }),
      item({ id: 't', scope: 'type', expenseType: 'variable', order: 2 }),
      item({ id: 's1', scope: 'subcategory', categoryId: 'cibo', categoryName: 'Cibo', subCategoryId: 'cibo-Spesa', subCategoryName: 'Spesa', order: 4 }),
      item({ id: 'y', period: 'annual', scope: 'category', categoryId: 'casa', categoryName: 'Casa' }),
    ];
    expect(orderSectionRows(rows, 'monthly', CATEGORIES).map((r) => r.id)).toEqual(['t', 'c', 's1', 's2', 'k']);
    expect(budgetRowLabel(rows[3])).toBe('Tutte le variabili');
  });

  it('builds a new item after the last order of its kind and period', () => {
    const existing = [item({ id: 'c', scope: 'category', categoryId: 'cibo', order: 4 }), item({ id: 'y', period: 'annual', scope: 'category', categoryId: 'casa', order: 9 })];
    const choice = listBudgetChoices('monthly', CATEGORIES, existing).find((c) => c.label === 'Casa › Affitto')!;
    const built = buildBudgetItem(choice, 'monthly', 700, existing, 'new');
    expect(built).toMatchObject({ id: 'new', kind: 'expense', period: 'monthly', scope: 'subcategory', categoryId: 'casa', subCategoryId: 'casa-Affitto', amount: 700, order: 5 });
  });
});
