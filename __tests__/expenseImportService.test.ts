/**
 * The commit's failure path: a chunk that does not go through must still hand back the batch id,
 * after every other chunk has settled, or «Annulla import» cannot reach the saved rows (D-CSV3).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ImportPlan, PlannedExpenseRow } from '@/types/expenseImport';
import { ExpenseCategory } from '@/types/expenses';

const { commit, markChanged } = vi.hoisted(() => ({ commit: vi.fn(), markChanged: vi.fn() }));

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  doc: vi.fn(),
  getDocs: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  writeBatch: () => ({ set: vi.fn(), delete: vi.fn(), commit }),
  Timestamp: { fromDate: (d: Date) => d },
  serverTimestamp: () => 'server-time',
}));
vi.mock('@/lib/firebase/config', () => ({ db: {} }));
vi.mock('@/lib/services/dashboardOverviewInvalidation', () => ({ invalidateDashboardOverviewSummary: vi.fn() }));
vi.mock('@/lib/services/expenseTotalsClient', () => ({ markExpenseMonthsChanged: markChanged }));
vi.mock('@/lib/services/expenseCategoryService', () => ({ createCategory: vi.fn(), updateCategory: vi.fn() }));

import { commitImportPlan, ImportCommitError } from '@/lib/services/expenseImportService';

const category = {
  id: 'c1',
  userId: 'u1',
  name: 'Spesa',
  type: 'variable',
  subCategories: [],
  createdAt: new Date(2026, 0, 1),
  updatedAt: new Date(2026, 0, 1),
} as ExpenseCategory;

// 450 rows: two write chunks.
const plan = {
  validRows: Array.from(
    { length: 450 },
    (_, i): PlannedExpenseRow => ({
      line: i + 1,
      date: new Date(2026, 0, 5, 12),
      amount: 50,
      type: 'variable',
      categoryName: 'Spesa',
      categoryId: 'c1',
      currency: 'EUR',
    })
  ),
  categoriesToCreate: [],
  subCategoriesToCreate: [],
} as unknown as ImportPlan;

describe('commitImportPlan', () => {
  beforeEach(() => {
    commit.mockReset();
    markChanged.mockReset();
  });

  it('returns the batch id when every chunk is written', async () => {
    commit.mockResolvedValue(undefined);
    await expect(commitImportPlan('u1', plan, [category])).resolves.toMatchObject({ created: 450 });
  });

  it('waits for the other chunks and throws the batch id when one fails', async () => {
    let slowDone = false;
    commit
      .mockRejectedValueOnce(new Error('quota'))
      .mockImplementationOnce(() => new Promise<void>((resolve) => setTimeout(() => { slowDone = true; resolve(); }, 10)));

    const error = await commitImportPlan('u1', plan, [category]).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ImportCommitError);
    expect((error as ImportCommitError).importBatchId).toBeTruthy();
    expect(slowDone).toBe(true);
    // The written chunk changed its months: the totals are rebuilt all the same.
    expect(markChanged).toHaveBeenCalledWith('u1', 'all', 'expense_import');
  });
});
