/**
 * DB3 — `applyPayslipToIncome` (doc/buste-paga/README.md § 21.6 C-R5, C-R6, DB-K12) over the REAL expense service and a fake
 * Firestore: the row written, the balance effects applied, the months of the totals marked, the two pointers. Figures invented.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Data = Record<string, unknown>;
const store = new Map<string, Data>(); // 'collection/id' → data
const writes: { op: string; path: string; data?: Data }[] = [];
const marked: { dates: unknown[]; reason: string }[] = [];
const applied: { assetId: string; delta: number }[][] = [];
let nextId = 0;

vi.mock('@/lib/firebase/config', () => ({ db: {} }));
vi.mock('firebase/firestore', () => {
  class Timestamp {
    constructor(private readonly d: Date) {}
    static fromDate(d: Date) { return new Timestamp(d); }
    static now() { return new Timestamp(new Date('2026-11-15T11:00:00Z')); }
    toDate() { return this.d; }
  }
  const ref = (path: string) => ({ path, id: path.split('/')[1] });
  return {
    Timestamp,
    collection: (_db: unknown, name: string) => ({ name }),
    doc: (a: { name?: string }, b?: string, c?: string) => (c !== undefined ? ref(`${b}/${c}`) : b !== undefined && a.name === undefined ? ref(`${b}/x`) : ref(`${a.name}/new-${++nextId}`)),
    getDoc: async (r: { path: string; id: string }) => {
      // The rules refuse the read of a missing document; a lost connection is another thing.
      if (r.path === 'expenses/gone') throw Object.assign(new Error('refused'), { code: 'permission-denied' });
      if (r.path === 'expenses/offline') throw Object.assign(new Error('offline'), { code: 'unavailable' });
      const snap = store.get(r.path); // a snapshot: what the document held at the read
      return { id: r.id, exists: () => snap !== undefined, data: () => snap };
    },
    updateDoc: async (r: { path: string }, data: Data) => {
      writes.push({ op: 'update', path: r.path, data });
      const next = { ...(store.get(r.path) ?? {}), ...data };
      store.set(r.path, Object.fromEntries(Object.entries(next).filter(([, value]) => value !== '__deleteField__')));
    },
    runTransaction: async (_db: unknown, body: (tx: unknown) => Promise<void>) => {
      const ops: (() => void)[] = [];
      await body({
        get: async (r: { path: string }) => ({ exists: () => store.has(r.path), data: () => store.get(r.path) }),
        update: (r: { path: string }, data: Data) => ops.push(() => { writes.push({ op: 'update', path: r.path, data }); store.set(r.path, { ...store.get(r.path), ...data }); }),
      });
      ops.forEach((op) => op());
    },
    writeBatch: () => {
      const ops: (() => void)[] = [];
      return {
        set: (r: { path: string }, data: Data) => ops.push(() => { writes.push({ op: 'set', path: r.path, data }); store.set(r.path, data); }),
        update: () => undefined,
        delete: () => undefined,
        commit: async () => ops.forEach((op) => op()),
      };
    },
    deleteField: () => '__deleteField__',
    serverTimestamp: () => '__serverTimestamp__',
    addDoc: vi.fn(), getDocs: vi.fn(), deleteDoc: vi.fn(), query: vi.fn(), where: vi.fn(), orderBy: vi.fn(), limit: vi.fn(), setDoc: vi.fn(), Bytes: {},
  };
});
vi.mock('@/lib/services/dashboardOverviewInvalidation', () => ({ invalidateDashboardOverviewSummary: async () => undefined }));
vi.mock('@/lib/services/expenseTotalsClient', () => ({
  markExpenseMonthsChanged: async (_owner: string, dates: unknown[], reason: string) => { marked.push({ dates, reason }); },
}));
vi.mock('@/lib/services/cashBalanceReconciliation', () => ({
  applyBalanceEffects: async (effects: { assetId: string; delta: number }[]) => { applied.push(effects); return effects.length > 0; },
}));

import { applyPayslipToIncome, readIncomeRow } from '@/lib/services/payslipIncome';
import { deletePayslip } from '@/lib/services/payslipService';
import { StaleExpenseError } from '@/lib/services/expenseService';
import type { Expense } from '@/types/expenses';

const noon = (iso: string) => new Date(`${iso}T12:00:00`);
const link = { categoryId: 'stipendio', cashAssetId: 'conto' };
const payslip = (extra: Data = {}) => ({ id: 'p-nov', employerId: 'fenicottero', period: '2026-11', sequence: 1, valueDate: '2026-11-10', totals: { netPay: 1800 }, ...extra });
const row = (date: Date, extra: Partial<Expense> = {}): Expense =>
  ({ id: 'e-1', userId: 'owner', type: 'income', categoryId: 'stipendio', categoryName: 'Stipendio', amount: 2100, currency: 'EUR', date, linkedCashAssetId: 'conto', ...extra }) as Expense;
const NOW = noon('2026-11-15');
const updateOf = (expense: Expense) => ({ kind: 'update' as const, row: expense });
/** The document of a row, as Firestore holds it. */
const stored = (expense: Expense) => store.set('expenses/e-1', { ...expense, date: { toDate: () => expense.date } });

beforeEach(() => {
  store.clear();
  writes.length = 0;
  marked.length = 0;
  applied.length = 0;
  nextId = 0;
});

describe('applyPayslipToIncome (DB-K12)', () => {
  it('a past row 2.100,00 → 1.800,00 on its account: the account goes down by 300,00, both months marked, both pointers', async () => {
    const old = noon('2026-11-01');
    stored(row(old));
    store.set('payslips/p-nov', { userId: 'uploader' });
    const result = await applyPayslipToIncome({ ownerId: 'owner', payslip: payslip(), link, write: updateOf(row(old)), categoryName: 'Stipendio', now: NOW });

    expect(result).toEqual({ expenseId: 'e-1', balancesMoved: true });
    // −2.100 given back, +1.800 applied: −300 on «conto».
    expect(applied).toEqual([[{ assetId: 'conto', delta: -300 }]]);
    const update = writes.find((w) => w.path === 'expenses/e-1')!;
    expect(update.data).toMatchObject({ type: 'income', amount: 1800, balancePending: false, linkedPayslipId: 'p-nov' });
    expect((update.data!.date as { toDate(): Date }).toDate().toISOString()).toBe('2026-11-10T11:00:00.000Z');
    // The old date and the new one: the months of the totals.
    expect(marked).toHaveLength(1);
    expect(marked[0].reason).toBe('expense_updated');
    expect((marked[0].dates[0] as { toDate(): Date }).toDate()).toBe(old);
    expect((marked[0].dates[1] as Date).toISOString()).toBe('2026-11-10T11:00:00.000Z');
    expect(writes.find((w) => w.path === 'payslips/p-nov')?.data).toMatchObject({ linkedExpenseId: 'e-1' });
  });

  it('a value date still to come: the row waits for its day and the account gives back what the row had applied', async () => {
    const old = noon('2026-11-01');
    stored(row(old));
    await applyPayslipToIncome({ ownerId: 'owner', payslip: payslip({ valueDate: '2026-11-27' }), link, write: updateOf(row(old)), categoryName: 'Stipendio', now: NOW });
    expect(writes.find((w) => w.path === 'expenses/e-1')?.data).toMatchObject({ amount: 1800, balancePending: true });
    expect(applied).toEqual([[{ assetId: 'conto', delta: -2100 }]]);
  });

  it('a future row still waiting: nothing moves now, the row keeps waiting', async () => {
    const old = noon('2026-11-27');
    stored(row(old, { balancePending: true }));
    await applyPayslipToIncome({ ownerId: 'owner', payslip: payslip({ valueDate: '2026-11-27' }), link, write: updateOf(row(old, { balancePending: true })), categoryName: 'Stipendio', now: NOW });
    expect(applied).toEqual([[]]);
    expect(writes.find((w) => w.path === 'expenses/e-1')?.data).toMatchObject({ amount: 1800, balancePending: true });
  });

  // Codex on PR #409, B3: the page still shows the salary waiting, the server settled it and its account was missing.
  it('a row settled meanwhile is refused: its mark stays and no account moves', async () => {
    const old = noon('2026-11-10');
    stored(row(old, { settlementSkipped: ['conto'] }));
    const shown = row(old, { balancePending: true });
    await expect(applyPayslipToIncome({ ownerId: 'owner', payslip: payslip(), link, write: updateOf(shown), categoryName: 'Stipendio', now: NOW })).rejects.toBeInstanceOf(StaleExpenseError);
    expect(store.get('expenses/e-1')).toMatchObject({ amount: 2100, settlementSkipped: ['conto'] });
    expect(writes).toEqual([]);
    expect(applied).toEqual([]);
  });

  // Review of PR #409, S1: «Sostituisci» deletes the old payslip first, which unlinks the row the page still shows linked.
  describe('«Sostituisci»', () => {
    const old = noon('2026-11-10');
    const shown = row(old, { linkedPayslipId: 'p-old' });
    const replace = async () => {
      const unlinkedExpenseId = await deletePayslip('p-old');
      return applyPayslipToIncome({ ownerId: 'owner', payslip: payslip(), link, write: updateOf(shown), unlinkedExpenseId, categoryName: 'Stipendio', now: NOW });
    };
    beforeEach(() => {
      stored(shown);
      store.set('payslips/p-old', { userId: 'uploader', linkedExpenseId: 'e-1' });
    });

    it('the row follows the new payslip at the first attempt', async () => {
      await replace();
      expect(store.get('expenses/e-1')).toMatchObject({ amount: 1800, linkedPayslipId: 'p-nov' });
      expect(applied).toEqual([[{ assetId: 'conto', delta: -300 }]]); // −2100 + 1800
    });

    it.each([{ amount: 2000 }, { linkedPayslipId: 'p-other' }])('a row changed by someone else is still refused: %o', async (change) => {
      const unlinkedExpenseId = await deletePayslip('p-old');
      store.set('expenses/e-1', { ...store.get('expenses/e-1'), ...change });
      await expect(
        applyPayslipToIncome({ ownerId: 'owner', payslip: payslip(), link, write: updateOf(shown), unlinkedExpenseId, categoryName: 'Stipendio', now: NOW }),
      ).rejects.toBeInstanceOf(StaleExpenseError);
      expect(applied).toEqual([]);
    });
  });

  it('no row: one is created on the link\'s account with the net pay, and it moves the account if its day has come', async () => {
    const result = await applyPayslipToIncome({ ownerId: 'owner', payslip: payslip(), link, write: { kind: 'create' }, categoryName: 'Stipendio', now: NOW });
    const created = writes.find((w) => w.op === 'set' && w.path.startsWith('expenses/'))!;
    expect(created.data).toMatchObject({ userId: 'owner', type: 'income', categoryId: 'stipendio', amount: 1800, linkedCashAssetId: 'conto', linkedPayslipId: 'p-nov', notes: 'Cedolino di novembre 2026' });
    expect(created.data!.balancePending).toBeUndefined();
    expect(applied).toEqual([[{ assetId: 'conto', delta: 1800 }]]);
    expect(writes.find((w) => w.path === 'payslips/p-nov')?.data).toMatchObject({ linkedExpenseId: result.expenseId });
  });

  it('a payslip moving to another row lets go of the old one', async () => {
    const old = noon('2026-11-01');
    stored(row(old));
    store.set('expenses/e-old', { userId: 'owner', linkedPayslipId: 'p-nov' });
    await applyPayslipToIncome({ ownerId: 'owner', payslip: payslip({ linkedExpenseId: 'e-old' }), link, write: updateOf(row(old)), categoryName: 'Stipendio', now: NOW });
    expect(writes.find((w) => w.path === 'expenses/e-old')?.data).toEqual({ linkedPayslipId: '__deleteField__' });
  });

  it('the same row again: the payslip is not rewritten', async () => {
    const old = noon('2026-11-01');
    stored(row(old));
    await applyPayslipToIncome({ ownerId: 'owner', payslip: payslip({ linkedExpenseId: 'e-1' }), link, write: updateOf(row(old)), categoryName: 'Stipendio', now: NOW });
    expect(writes.some((w) => w.path.startsWith('payslips/'))).toBe(false);
  });
});

describe('readIncomeRow', () => {
  it('a row gone is none; any other failure is thrown, never read as «no row»', async () => {
    await expect(readIncomeRow('gone')).resolves.toBeNull();
    await expect(readIncomeRow('never-there')).resolves.toBeNull();
    await expect(readIncomeRow('offline')).rejects.toThrow('offline');
  });
});
