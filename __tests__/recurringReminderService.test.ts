/**
 * The writes of the recurring-expense reminders (doc/promemoria-ricorrenze § 5.4, § 5.7): answer
 * fields only, one batch per 450 rows, and the series switch touches only the rows that differ.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Expense } from '@/types/expenses';

const updates: { id: string; data: Record<string, unknown> }[] = [];
let commits = 0;
let seriesRows: Expense[] = [];

vi.mock('@/lib/firebase/config', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, name: string, id: string) => ({ collectionName: name, id }),
  writeBatch: () => ({
    update: (ref: { id: string }, data: Record<string, unknown>) => updates.push({ id: ref.id, data }),
    commit: async () => {
      commits += 1;
    },
  }),
  deleteField: () => '__deleteField__',
}));
const calls: string[] = [];
vi.mock('@/lib/services/expenseService', () => ({
  getSeriesOf: async () => seriesRows,
  getFeeOf: async (row: { transferFeeExpenseId?: string }) =>
    row.transferFeeExpenseId ? ({ id: 'fee1', userId: 'u', amount: -1, feeOfTransferId: 'a' } as Expense) : null,
  deleteExpenseRows: async (_user: string, rows: Expense[]) => {
    calls.push(`delete:${rows.map((r) => r.id).join(',')}`);
  },
  restoreExpenseRows: async (_user: string, rows: Expense[]) => {
    calls.push(`restore:${rows.map((r) => r.id).join(',')}`);
    return { appliedEffects: [{ assetId: 'cash', delta: -6.99 }], appliedDebtRows: [] };
  },
  renewRecurringSeries: async () => ({ count: 0, first: null, last: null }),
}));
vi.mock('@/lib/services/cashBalanceReconciliation', () => ({
  reverseAppliedBalances: async (rows: Expense[]) => {
    calls.push(`reverse:${rows.map((r) => r.id).join(',')}`);
    return true;
  },
  applyBalanceEffects: async () => {
    calls.push('apply');
    return true;
  },
}));
vi.mock('@/lib/services/debtRepaymentService', () => ({ applyDebtRepayments: async () => false }));

import {
  removeMissingDebit,
  undoDebitRemoval,
  confirmSeriesEnd,
  markDebitChecked,
  markDebitsChecked,
  setSeriesDebitCheck,
} from '@/lib/services/recurringReminderService';

function row(id: string, extra: Partial<Expense> = {}): Expense {
  return { id, userId: 'u', isRecurring: true, recurringParentId: 'p', amount: -10, ...extra } as Expense;
}

beforeEach(() => {
  updates.length = 0;
  commits = 0;
  seriesRows = [];
  calls.length = 0;
});

describe('answers', () => {
  it('«È arrivato» writes the answer and its day on the row, nothing else', async () => {
    await markDebitChecked('a', '2026-12-15');
    expect(updates).toEqual([{ id: 'a', data: { debitCheck: 'arrived', debitCheckOn: '2026-12-15' } }]);
  });

  it('«Sono tutti arrivati» marks every row shown', async () => {
    await markDebitsChecked(['a', 'b', 'c'], '2026-12-15');
    expect(updates.map((u) => u.id)).toEqual(['a', 'b', 'c']);
    expect(updates.every((u) => u.data.debitCheck === 'all' && u.data.debitCheckOn === '2026-12-15')).toBe(true);
  });

  it('«Lascia finire» writes seriesEndConfirmedOn on the last row', async () => {
    await confirmSeriesEnd('z', '2026-12-15');
    expect(updates).toEqual([{ id: 'z', data: { seriesEndConfirmedOn: '2026-12-15' } }]);
  });
});

describe('setSeriesDebitCheck', () => {
  it('switching off writes debitCheckOff on every row that does not have it, in batches under 500', async () => {
    seriesRows = Array.from({ length: 360 }, (_, i) => row(`r${i}`, i < 10 ? { debitCheckOff: true } : {}));
    const written = await setSeriesDebitCheck('u', seriesRows[0], false);
    expect(written).toBe(350);
    expect(updates.every((u) => Object.keys(u.data).join() === 'debitCheckOff' && u.data.debitCheckOff === true)).toBe(true);
    expect(commits).toBe(1);
  });

  it('switching on removes the field from the rows that have it and never touches an answer', async () => {
    seriesRows = [row('a', { debitCheckOff: true }), row('b'), row('c', { debitCheckOff: true, debitCheck: 'arrived' })];
    expect(await setSeriesDebitCheck('u', seriesRows[0], true)).toBe(2);
    expect(updates.map((u) => u.id)).toEqual(['a', 'c']);
    expect(updates.every((u) => Object.keys(u.data).join() === 'debitCheckOff' && u.data.debitCheckOff === '__deleteField__')).toBe(true);
  });

  it('splits a long series over several batches', async () => {
    seriesRows = Array.from({ length: 1000 }, (_, i) => row(`r${i}`));
    await setSeriesDebitCheck('u', seriesRows[0], false);
    expect(commits).toBe(3);
  });
});

describe('«Non è arrivato» and «Annulla» (§ 5.4)', () => {
  it('gives back what the row and its fee applied BEFORE deleting them, in one go', async () => {
    const netflix = row('a', { transferFeeExpenseId: 'fee1', amount: -6.99 });
    const { rows, accountsMoved } = await removeMissingDebit(netflix);
    expect(rows.map((r) => r.id)).toEqual(['a', 'fee1']);
    expect(accountsMoved).toBe(true);
    expect(calls).toEqual(['reverse:a,fee1', 'delete:a,fee1']);
  });

  it('«Annulla» writes the same rows back and then applies their effects on the accounts', async () => {
    const rows = [row('a'), row('fee1')];
    const { accountsMoved } = await undoDebitRemoval('u', rows, new Date('2026-12-15T12:00:00'));
    expect(calls).toEqual(['restore:a,fee1', 'apply']);
    expect(accountsMoved).toBe(true);
  });
});
