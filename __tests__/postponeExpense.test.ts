/**
 * «Non ancora» → «Sposta» (doc/impegni-da-pagare/README.md § 9.2, cases § 10.4.3 and 10.4.4): what is written and
 * what goes back to the account. The account starts at 2000 and the Weekend is −300 (invented, round); the real
 * settlement rule (`cashSettlement`) is used, the Firestore writes are recorded.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Expense } from '@/types/expenses';

let written: { updates: Record<string, unknown>; expected: unknown }[] = [];
let balance = 1700;
let feeRow: Expense | null = null;
let feePlans: string[] = [];
let debtCalls: { date: Date }[] = [];

vi.mock('@/lib/firebase/config', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), writeBatch: vi.fn(), deleteField: () => '__deleteField__' }));
vi.mock('@/lib/services/expenseService', () => ({
  getFeeOf: async () => feeRow,
  prepareExpenseFee: (_user: string, _parent: unknown, existing: Expense | null, plan: { kind: string }) => {
    feePlans.push(plan.kind);
    return { effects: [], feeExpenseId: existing?.id ?? null, existing, write: () => {}, after: async () => {} };
  },
  updateExpense: async (_id: string, updates: Record<string, unknown>, _c: unknown, _s: unknown, guard: { expected: unknown }) => {
    written.push({ updates, expected: guard.expected });
  },
}));
vi.mock('@/lib/services/cashBalanceReconciliation', () => ({
  applyBalanceEffects: async (effects: { delta: number }[]) => {
    for (const { delta } of effects) balance += delta;
    return effects.length > 0;
  },
  reverseAppliedBalances: async () => false,
}));
vi.mock('@/lib/services/debtRepaymentService', () => ({
  applyDebtRepayments: async () => false,
  applyDebtRepaymentEdit: async (_id: string, _before: unknown, after: { date: Date }) => {
    debtCalls.push(after);
    return false;
  },
}));

import { postponeExpense } from '@/lib/services/recurringReminderService';

const NOW = new Date('2027-04-15T12:00:00');

function weekend(extra: Partial<Expense> = {}): Expense {
  return {
    id: 'w',
    userId: 'u',
    type: 'variable',
    amount: -300,
    currency: 'EUR',
    date: new Date('2027-04-15T12:00:00'),
    linkedCashAssetId: 'conto',
    ...extra,
  } as Expense;
}

beforeEach(() => {
  written = [];
  balance = 1700;
  feeRow = null;
  feePlans = [];
  debtCalls = [];
});

describe('to a new day', () => {
  it('after the settlement: the 300 come back (2000), the row waits again and forgets its answer', async () => {
    const expense = weekend();
    const result = await postponeExpense(expense, { kind: 'day', date: new Date('2027-04-30T00:00:00') }, NOW);
    // 1700 + 300 given back: the new day is still to come.
    expect(balance).toBe(2000);
    expect(result).toEqual({ accountsMoved: true, returned: 300 });
    expect(written[0].expected).toBe(expense);
    expect(written[0].updates).toMatchObject({ balancePending: true, debitCheck: '__deleteField__', debitCheckOn: '__deleteField__' });
    expect(written[0].updates).not.toHaveProperty('linkedCashAssetId');
  });

  it('before the settlement the account does not move at all', async () => {
    balance = 2000;
    const result = await postponeExpense(weekend({ balancePending: true }), { kind: 'day', date: new Date('2027-04-30T00:00:00') }, NOW);
    expect(balance).toBe(2000);
    expect(result).toEqual({ accountsMoved: false, returned: 0 });
  });

  it('a fee row follows its row, and a debt is asked to give back', async () => {
    feeRow = { id: 'fee', type: 'variable', amount: -2 } as Expense;
    await postponeExpense(weekend({ transferFeeExpenseId: 'fee', type: 'debt', debtAssetId: 'loan' }), { kind: 'day', date: new Date('2027-04-30T00:00:00') }, NOW);
    expect(feePlans).toEqual(['update']);
    expect(written[0].updates.transferFeeExpenseId).toBe('fee');
    expect(debtCalls).toHaveLength(1);
  });
});

describe('with no day (§ 10.4.4)', () => {
  it('May–June: the money comes back, the row loses its account and is dated on 30 June', async () => {
    await postponeExpense(weekend(), { kind: 'period', from: '2027-05', until: '2027-06' }, NOW);
    expect(balance).toBe(2000);
    expect(written[0].updates).toMatchObject({ expectedFrom: '2027-05', linkedCashAssetId: null, balancePending: false });
    expect((written[0].updates.date as Date).toISOString().slice(0, 10)).toBe('2027-06-30');
  });

  it('a row with a fee keeps its day', async () => {
    await expect(
      postponeExpense(weekend({ transferFeeExpenseId: 'fee' }), { kind: 'period', from: '2027-05', until: '2027-06' }, NOW),
    ).rejects.toThrow();
    expect(written).toEqual([]);
  });
});
