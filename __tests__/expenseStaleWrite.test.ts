/**
 * The write side of IM2's money rules (doc/impegni-da-pagare/README.md §§ 5.3–5.5), from Codex's review of
 * PR #391: an edit opened on a row that changed since is refused, a row with no certain day never names an
 * account, and only a transfer keeps a destination.
 *
 * Firestore is mocked at the module boundary; `stored` is the one document the fake holds.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Expense, ExpenseFormData } from '@/types/expenses';

/** The documents the fake holds, by id. A transaction commits its writes only if it ends without throwing. */
const docs = new Map<string, Record<string, unknown>>();
const writes: Record<string, unknown>[] = [];
const snapshot = (ref: { id: string }) => ({ exists: () => docs.has(ref.id), data: () => docs.get(ref.id) });
let minted = 0;

vi.mock('@/lib/firebase/config', () => ({ db: {} }));
vi.mock('@/lib/services/dashboardOverviewInvalidation', () => ({ invalidateDashboardOverviewSummary: vi.fn() }));
vi.mock('@/lib/services/expenseTotalsClient', () => ({ markExpenseMonthsChanged: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, name: string) => ({ collectionName: name }),
  doc: (_ref: unknown, _name?: string, id?: string) => ({ id: id ?? `new-${++minted}` }),
  getDoc: async (ref: { id: string }) => snapshot(ref),
  updateDoc: async (_ref: unknown, data: Record<string, unknown>) => void writes.push(data),
  runTransaction: async (_db: unknown, run: (tx: unknown) => Promise<void>) => {
    const staged: Record<string, unknown>[] = [];
    const stage = (_ref: unknown, data: Record<string, unknown> = { deleted: true }) => void staged.push(data);
    await run({ get: async (ref: { id: string }) => snapshot(ref), set: stage, update: stage, delete: stage });
    writes.push(...staged);
  },
  writeBatch: () => ({ set: (_ref: unknown, data: Record<string, unknown>) => writes.push(data), commit: async () => undefined }),
  getDocs: vi.fn(),
  addDoc: vi.fn(),
  deleteDoc: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  orderBy: vi.fn(),
  limit: vi.fn(),
  deleteField: () => '__deleteField__',
  serverTimestamp: () => '__serverTimestamp__',
  Timestamp: { now: () => new Date('2026-12-25T12:00:00Z'), fromDate: (date: Date) => date },
}));

import { createExpenseSettledOnDate, prepareExpenseFee, StaleExpenseError, updateExpense } from '@/lib/services/expenseService';

const NOW = new Date(2026, 11, 25, 12);
const opened = { id: 'row-1', userId: 'owner', type: 'variable', amount: -100, date: new Date(2026, 11, 25), linkedCashAssetId: 'a', balancePending: true } as unknown as Expense;
const form = (extra: Partial<ExpenseFormData> = {}): ExpenseFormData => ({
  type: 'variable', categoryId: 'c', amount: 100, currency: 'EUR', date: new Date(2027, 3, 30), isRecurring: false, isInstallment: false, ...extra,
});

beforeEach(() => {
  writes.length = 0;
  docs.clear();
  docs.set('row-1', { ...opened });
});

const feeCategory = { categoryId: 'cat-fees', categoryName: 'Commissioni', type: 'fixed' as const };
const newFee = () => prepareExpenseFee('owner', { id: 'row-1', date: NOW, currency: 'EUR', linkedCashAssetId: 'a' }, null, { kind: 'create', amount: 5 }, feeCategory, 'Commissione', NOW);

describe('an edit computed from a row that changed since', () => {
  it('writes the row and its new fee together when the row is still the one the form opened', async () => {
    await updateExpense('row-1', { notes: 'x' }, 'Casa', undefined, { expected: opened, fee: newFee() });
    expect(writes).toHaveLength(2);
  });

  // D-REN72 (doc/rendimenti-review/ren15a.md § 4.2): the transaction too, for the row and for the fee it changes.
  it('stamps both with the time of arrival', async () => {
    const feeRow = { ...opened, id: 'fee-1', amount: -5 } as Expense;
    docs.set('fee-1', { ...feeRow });
    const fee = prepareExpenseFee('owner', { id: 'row-1', date: NOW, currency: 'EUR', linkedCashAssetId: 'a' }, feeRow, { kind: 'update', amount: 7 }, null, '', NOW);
    await updateExpense('row-1', { notes: 'x' }, 'Casa', undefined, { expected: opened, fee });
    expect(writes.map((data) => data.updatedAt)).toEqual(['__serverTimestamp__', '__serverTimestamp__']);
  });

  // doc/impegni-da-pagare § 9.4: a change of the ceiling alone reaches the fee; a transfer has none to pass on.
  describe('the fee and the ceiling its row weighs on', () => {
    const APRIL = new Date(2027, 3, 15);
    const feeRow = { ...opened, id: 'fee-1', amount: -5, date: APRIL } as Expense;
    const feeWrite = async (ceiling?: { excludeFromBudget?: boolean; spendingMonth?: string }, row = feeRow) => {
      docs.set('fee-1', { ...row });
      const fee = prepareExpenseFee('owner', { id: 'row-1', date: APRIL, currency: 'EUR', linkedCashAssetId: 'a', ceiling }, row, { kind: 'update', amount: 5 }, null, '', NOW);
      await updateExpense('row-1', { notes: 'x' }, 'Casa', undefined, { expected: opened, fee });
      return writes[0];
    };
    it('set aside, or out of the budget, with its row', async () => {
      const setAside = await feeWrite({ spendingMonth: '2026-12' });
      expect(setAside.spendingMonth).toBe('2026-12');
      expect(setAside.excludeFromBudget).not.toBe(true);
      writes.length = 0;
      const none = await feeWrite({ excludeFromBudget: true });
      expect(none.excludeFromBudget).toBe(true);
      expect(none.spendingMonth).not.toBe('2026-12');
    });
    it('a debt fee cannot be set aside', async () => {
      expect((await feeWrite({ spendingMonth: '2026-12' }, { ...feeRow, type: 'debt' } as Expense)).spendingMonth).not.toBe('2026-12');
    });
    // Codex on PR #410: a set-aside expense turned into a transfer left its month on the fee.
    it('keeps its own switch under a transfer, never the month of the expense it was', async () => {
      const update = await feeWrite(undefined, { ...feeRow, spendingMonth: '2026-12' } as Expense);
      expect(update).not.toHaveProperty('excludeFromBudget');
      expect(update).toHaveProperty('spendingMonth');
      expect(update.spendingMonth).not.toBe('2026-12');
    });
  });

  it('a new row and its new fee are born set aside together, and only while the month comes before the date', async () => {
    const fee = { amount: 5, category: feeCategory, notes: 'Commissione' };
    await createExpenseSettledOnDate('owner', form({ spendingMonth: '2026-12' }), 'Casa', undefined, NOW, fee);
    expect(writes.map((data) => data.spendingMonth)).toEqual(['2026-12', '2026-12']);
    writes.length = 0;
    await createExpenseSettledOnDate('owner', form({ spendingMonth: '2027-04' }), 'Casa', undefined, NOW);
    expect(writes[0]).not.toHaveProperty('spendingMonth');
  });

  // Codex round 2, R3a: two tabs paying the same row left a second fee behind.
  it('writes neither the row nor the fee once the row has moved', async () => {
    docs.set('row-1', { ...opened, balancePending: undefined });
    await expect(updateExpense('row-1', { notes: 'x' }, 'Casa', undefined, { expected: opened, fee: newFee() })).rejects.toBeInstanceOf(StaleExpenseError);
    expect(writes).toHaveLength(0);
  });

  // Codex round 3, R3b: a category renamed, or a debit confirmed, in another session.
  it.each([
    [{ categoryName: 'Vacanze' }, {}, 'Viaggi'],
    [{ debitCheck: 'arrived' }, { debitCheck: 'edited' }, undefined],
  ])('refuses to write over what changed meanwhile: %o', async (stored, written, categoryName) => {
    docs.set('row-1', { ...opened, ...stored });
    await expect(updateExpense('row-1', { notes: 'x', ...written } as Partial<ExpenseFormData>, categoryName, undefined, { expected: opened })).rejects.toBeInstanceOf(StaleExpenseError);
    expect(writes).toHaveLength(0);
  });

  it('refuses a fee row that moved since the form read it', async () => {
    const feeRow = { ...opened, id: 'fee-1', amount: -5 } as Expense;
    docs.set('fee-1', { ...feeRow, balancePending: undefined });
    const fee = prepareExpenseFee('owner', { id: 'row-1', date: NOW, currency: 'EUR' }, feeRow, { kind: 'delete' }, null, '', NOW);
    await expect(updateExpense('row-1', { notes: 'x' }, 'Casa', undefined, { expected: opened, fee })).rejects.toBeInstanceOf(StaleExpenseError);
    expect(writes).toHaveLength(0);
  });

  it('refuses a row deleted meanwhile', async () => {
    docs.clear();
    await expect(updateExpense('row-1', { notes: 'x' }, 'Casa', undefined, { expected: opened })).rejects.toBeInstanceOf(StaleExpenseError);
  });
});

// Codex on PR #409, D2 (D-REN83): the parent keeps its origin skipped, and the fee names that same account.
describe('the fee of a row whose account was missing', () => {
  const parent = { id: 'row-1', date: NOW, currency: 'EUR', linkedCashAssetId: 'a', settlementSkipped: ['a'] };

  it('a new fee is marked too and moves nothing, so its delete gives nothing back', async () => {
    const fee = prepareExpenseFee('owner', parent, null, { kind: 'create', amount: 5 }, feeCategory, 'Commissione', NOW);
    expect(fee.effects).toEqual([]);
    await updateExpense('row-1', { notes: 'x' }, 'Casa', undefined, { expected: opened, fee });
    const row = writes.find((data) => data.amount === -5)!;
    expect(row).toMatchObject({ linkedCashAssetId: 'a', settlementSkipped: ['a'] });
    expect(prepareExpenseFee('owner', parent, { ...row, id: 'fee-1' } as unknown as Expense, { kind: 'delete' }, null, '', NOW).effects).toEqual([]);
  });

  it('a fee moved to that account with its parent gives back the old one alone', () => {
    const existing = { ...opened, id: 'fee-1', amount: -5, linkedCashAssetId: 'b', balancePending: undefined } as Expense;
    const fee = prepareExpenseFee('owner', parent, existing, { kind: 'update', amount: 7 }, null, '', NOW);
    expect(fee.effects).toEqual([{ assetId: 'b', delta: 5 }]);
  });

  it('on a day still to come the fee waits, with no mark', async () => {
    const later = new Date(2027, 3, 30);
    const fee = prepareExpenseFee('owner', { ...parent, date: later }, null, { kind: 'create', amount: 5 }, feeCategory, 'Commissione', NOW);
    await updateExpense('row-1', { notes: 'x' }, 'Casa', undefined, { expected: opened, fee });
    const row = writes.find((data) => data.amount === -5)!;
    expect(row.balancePending).toBe(true);
    expect(row).not.toHaveProperty('settlementSkipped');
  });
});

describe('a row with no certain day and the accounts', () => {
  it('is never created or saved naming an account', async () => {
    const undated = form({ expectedFrom: '2027-04', linkedCashAssetId: 'a' });
    await expect(createExpenseSettledOnDate('owner', undated, 'Casa', undefined, NOW)).rejects.toThrow();
    await expect(updateExpense('row-1', undated)).rejects.toThrow();
    expect(writes).toHaveLength(0);
  });

  // Codex round 3, R1: an `undefined` is dropped from the write, so the stored months stay.
  it('refuses an account beside an `undefined` period', async () => {
    docs.set('row-1', { type: 'variable', amount: -100, expectedFrom: '2027-05' });
    await expect(updateExpense('row-1', { expectedFrom: undefined, linkedCashAssetId: 'a' })).rejects.toThrow();
    expect(writes).toHaveLength(0);
  });

  // Codex round 2, R1: the months are on the stored row, the account in the partial update.
  it('refuses a partial update that would give an account to a stored row with no day', async () => {
    docs.set('row-1', { type: 'variable', amount: -100, expectedFrom: '2027-04' });
    await expect(updateExpense('row-1', { linkedCashAssetId: 'a' })).rejects.toThrow();
    expect(writes).toHaveLength(0);
  });
});

describe('a destination picked before the type changed', () => {
  it('is not written on a row that is not a transfer', async () => {
    await createExpenseSettledOnDate('owner', form({ transferCashAssetId: 'b' }), 'Casa', undefined, NOW);
    expect(writes[0]).not.toHaveProperty('transferCashAssetId');
  });
});
