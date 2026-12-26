/**
 * The write side of IM2's money rules (doc/impegni-da-pagare/README.md §§ 5.3–5.5), from Codex's review of
 * PR #391: an edit opened on a row that changed since is refused, a row with no certain day never names an
 * account, and only a transfer keeps a destination.
 *
 * Firestore is mocked at the module boundary; `stored` is the one document the fake holds.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Expense, ExpenseFormData } from '@/types/expenses';

let stored: Record<string, unknown> | undefined;
const writes: Record<string, unknown>[] = [];
const snapshot = () => ({ exists: () => stored !== undefined, data: () => stored });

vi.mock('@/lib/firebase/config', () => ({ db: {} }));
vi.mock('@/lib/services/dashboardOverviewInvalidation', () => ({ invalidateDashboardOverviewSummary: vi.fn() }));
vi.mock('@/lib/services/expenseTotalsClient', () => ({ markExpenseMonthsChanged: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, name: string) => ({ collectionName: name }),
  doc: () => ({ id: 'row-1' }),
  getDoc: async () => snapshot(),
  updateDoc: async (_ref: unknown, data: Record<string, unknown>) => void writes.push(data),
  runTransaction: async (_db: unknown, run: (tx: unknown) => Promise<void>) =>
    run({ get: async () => snapshot(), update: (_ref: unknown, data: Record<string, unknown>) => writes.push(data) }),
  writeBatch: () => ({ set: (_ref: unknown, data: Record<string, unknown>) => writes.push(data), commit: async () => undefined }),
  getDocs: vi.fn(),
  addDoc: vi.fn(),
  deleteDoc: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  orderBy: vi.fn(),
  limit: vi.fn(),
  deleteField: () => '__deleteField__',
  Timestamp: { now: () => new Date('2026-12-25T12:00:00Z'), fromDate: (date: Date) => date },
}));

import { assertExpensesUnchanged, createExpenseSettledOnDate, StaleExpenseError, updateExpense } from '@/lib/services/expenseService';

const NOW = new Date(2026, 11, 25, 12);
const opened = { id: 'row-1', userId: 'owner', type: 'variable', amount: -100, date: new Date(2026, 11, 25), linkedCashAssetId: 'a', balancePending: true } as unknown as Expense;
const form = (extra: Partial<ExpenseFormData> = {}): ExpenseFormData => ({
  type: 'variable', categoryId: 'c', amount: 100, currency: 'EUR', date: new Date(2027, 3, 30), isRecurring: false, isInstallment: false, ...extra,
});

beforeEach(() => {
  writes.length = 0;
  stored = { ...opened };
});

describe('an edit computed from a row that changed since', () => {
  it('writes when the row is still the one the form opened', async () => {
    await assertExpensesUnchanged([opened, null]);
    await updateExpense('row-1', { notes: 'x' }, 'Casa', undefined, opened);
    expect(writes).toHaveLength(1);
  });

  it('refuses both the check and the write once the server has settled the row', async () => {
    stored = { ...opened, balancePending: undefined };
    await expect(assertExpensesUnchanged([opened])).rejects.toBeInstanceOf(StaleExpenseError);
    await expect(updateExpense('row-1', { notes: 'x' }, 'Casa', undefined, opened)).rejects.toBeInstanceOf(StaleExpenseError);
    expect(writes).toHaveLength(0);
  });

  it('refuses a row deleted meanwhile', async () => {
    stored = undefined;
    await expect(assertExpensesUnchanged([opened])).rejects.toBeInstanceOf(StaleExpenseError);
  });
});

describe('a row with no certain day and the accounts', () => {
  it('is never created or saved naming an account', async () => {
    const undated = form({ expectedFrom: '2027-04', linkedCashAssetId: 'a' });
    await expect(createExpenseSettledOnDate('owner', undated, 'Casa', undefined, NOW)).rejects.toThrow();
    await expect(updateExpense('row-1', undated)).rejects.toThrow();
    expect(writes).toHaveLength(0);
  });
});

describe('a destination picked before the type changed', () => {
  it('is not written on a row that is not a transfer', async () => {
    await createExpenseSettledOnDate('owner', form({ transferCashAssetId: 'b' }), 'Casa', undefined, NOW);
    expect(writes[0]).not.toHaveProperty('transferCashAssetId');
  });
});
