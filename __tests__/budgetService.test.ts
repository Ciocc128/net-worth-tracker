/**
 * The budget document and its `yearPlans` (doc/pianificazione-budget/README.md § 5.1, § 10.5).
 * The document is REPLACED on every save, so what is not passed back is gone.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const stored: { data: Record<string, unknown> | null } = { data: null };

vi.mock('@/lib/firebase/config', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  doc: () => ({}),
  getDoc: async () => ({ exists: () => stored.data !== null, data: () => stored.data }),
  setDoc: async (_ref: unknown, payload: Record<string, unknown>) => {
    stored.data = payload;
  },
}));

import { getBudgetConfig, saveBudgetConfig } from '@/lib/services/budgetService';
import type { BudgetYearPlan } from '@/types/budget';

const savedAt = new Date(2026, 11, 20, 12);
const plan = (income: number): BudgetYearPlan => ({ income, incomeSource: 'manual', savingsMode: 'amount', savingsValue: 9000, savedAt });

/** What Firestore hands back for a stored Date. */
const timestamp = (date: Date) => ({ toDate: () => date });

beforeEach(() => {
  stored.data = null;
});

describe('yearPlans in the budget document', () => {
  it('writes every year passed, whole (21)', async () => {
    await saveBudgetConfig('u', [], { yearPlans: { '2026': plan(30000), '2027': plan(36000) } });
    expect(stored.data!.yearPlans).toEqual({ '2026': plan(30000), '2027': plan(36000) });
  });

  it('writes no undefined field, and no empty map', async () => {
    await saveBudgetConfig('u', [], { yearPlans: { '2027': { ...plan(36000), incomeProposedAt: undefined } } });
    expect(Object.keys((stored.data!.yearPlans as Record<string, object>)['2027'])).not.toContain('incomeProposedAt');
    await saveBudgetConfig('u', [], { yearPlans: {} });
    expect('yearPlans' in stored.data!).toBe(false);
  });

  it('reads the dates back as Dates', async () => {
    stored.data = {
      userId: 'u',
      items: [],
      yearPlans: { '2027': { ...plan(36000), incomeSource: 'history', savedAt: timestamp(savedAt), incomeProposedAt: timestamp(savedAt) } },
    };
    const read = (await getBudgetConfig('u'))!.yearPlans!['2027'];
    expect([read.savedAt, read.incomeProposedAt]).toEqual([savedAt, savedAt]);
  });

  it('leaves yearPlans absent on a document without it (22)', async () => {
    stored.data = { userId: 'u', items: [] };
    expect((await getBudgetConfig('u'))!.yearPlans).toBeUndefined();
  });
});
