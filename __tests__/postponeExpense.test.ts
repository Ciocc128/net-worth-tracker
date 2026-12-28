/**
 * The money writes of «Da controllare» (doc/impegni-da-pagare/README.md § 9.2, cases § 10.4.2–10.4.5): «Sposta»,
 * «Non la pago più» and «Sì, pagato», against what is STORED. A fake Firestore whose transaction writes nothing
 * unless it commits. The account holds 1700 once the Weekend (−300) is settled, 2000 before (invented, round).
 * The cases marked R1–R4 come from the review of IM4.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Expense } from '@/types/expenses';

type Data = Record<string, unknown>;
const store = new Map<string, Data>();
let failCommit = false;
/** As the rules do: a document that is gone cannot be read. */
let rulesRefuseMissing = false;
const DELETE = '__delete__';

vi.mock('@/lib/firebase/config', () => ({ db: {} }));
vi.mock('firebase/firestore', () => {
  const apply = (path: string, data: Data) => {
    const next = { ...store.get(path), ...data };
    for (const [key, value] of Object.entries(data)) if (value === DELETE) delete next[key];
    store.set(path, next);
  };
  return {
    doc: (_db: unknown, name: string, id: string) => ({ path: `${name}/${id}`, id }),
    deleteField: () => DELETE,
    serverTimestamp: () => 'now',
    Timestamp: { fromDate: (date: Date) => ({ toDate: () => date }) },
    writeBatch: vi.fn(),
    runTransaction: async (_db: unknown, body: (tx: unknown) => Promise<unknown>) => {
      const writes: (() => void)[] = [];
      const result = await body({
        get: async (ref: { path: string; id: string }) => {
          const data = store.get(ref.path);
          if (!data && rulesRefuseMissing) throw Object.assign(new Error('denied'), { code: 'permission-denied' });
          return { id: ref.id, exists: () => !!data, data: () => data };
        },
        update: (ref: { path: string }, data: Data) => writes.push(() => apply(ref.path, data)),
        delete: (ref: { path: string }) => writes.push(() => store.delete(ref.path)),
      });
      if (failCommit) throw new Error('commit failed');
      writes.forEach((write) => write());
      return result;
    },
  };
});
// The fee's own rule is the REAL one (`prepareExpenseFee`): its effect on the account and its write are under test.
vi.mock('@/lib/services/expenseService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/services/expenseService')>();
  return {
    prepareExpenseFee: actual.prepareExpenseFee,
    StaleExpenseError: class StaleExpenseError extends Error {},
    expenseFromSnapshot: (snapshot: { id: string; data: () => Data }) => {
      const data = snapshot.data();
      return { ...data, id: snapshot.id, date: (data.date as { toDate: () => Date }).toDate() };
    },
    forgetPayslipLinks: async () => {},
  };
});
vi.mock('@/lib/services/cashBalanceReconciliation', () => ({ applyBalanceEffects: vi.fn() }));
vi.mock('@/lib/services/debtRepaymentService', () => ({ applyDebtRepayments: vi.fn() }));
vi.mock('@/lib/services/dashboardOverviewInvalidation', () => ({ invalidateDashboardOverviewSummary: async () => {} }));
vi.mock('@/lib/services/expenseTotalsClient', () => ({ markExpenseMonthsChanged: async () => {} }));

import { markPaymentPaid, postponeExpense, deleteExpenseWithFee } from '@/lib/services/recurringReminderService';
import { StaleExpenseError } from '@/lib/services/expenseService';
import { dayOfItalianDate } from '@/lib/utils/expectedPeriod';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';

const NOW = new Date('2027-04-15T12:00:00Z');
const DUE = new Date('2027-04-15T10:00:00Z');
const LATER = dayOfItalianDate('2027-04-30');

/** Store the row, with the account as that state leaves it, and return the copy the page holds. */
function weekend(extra: Partial<Expense> = {}): Expense {
  const row = { id: 'w', userId: 'u', type: 'variable', amount: -300, currency: 'EUR', date: DUE, linkedCashAssetId: 'conto', ...extra } as Expense;
  store.set('expenses/w', { ...row, date: { toDate: () => row.date } });
  store.set('assets/conto', { quantity: row.balancePending ? 2000 : 1700 });
  return row;
}

/** What the server does to a due row while the page still shows it pending. */
function serverSettles() {
  const stored = { ...store.get('expenses/w') };
  delete stored.balancePending;
  store.set('expenses/w', stored);
  store.set('assets/conto', { quantity: 1700 });
}

const balance = () => store.get('assets/conto')!.quantity;
const stored = () => store.get('expenses/w')!;

beforeEach(() => {
  store.clear();
  failCommit = false;
  rulesRefuseMissing = false;
});

describe('«Sposta» to a new day', () => {
  it('after the settlement: the 300 come back (1700 + 300), the row waits again and forgets its answer', async () => {
    const result = await postponeExpense(weekend(), { kind: 'day', date: LATER }, NOW);
    expect(balance()).toBe(2000);
    expect(result).toEqual({ accountsMoved: true, returned: 300 });
    expect(stored()).toMatchObject({ balancePending: true, linkedCashAssetId: 'conto' });
    expect(stored()).not.toHaveProperty('debitCheck');
  });

  it('before the settlement the account does not move at all', async () => {
    const result = await postponeExpense(weekend({ balancePending: true }), { kind: 'day', date: LATER }, NOW);
    expect(balance()).toBe(2000);
    expect(result).toEqual({ accountsMoved: false, returned: 0 });
  });

  it('settled while the window was open: what is stored is given back, once', async () => {
    const shown = weekend({ balancePending: true });
    serverSettles();
    await postponeExpense(shown, { kind: 'day', date: LATER }, NOW);
    expect(balance()).toBe(2000);
  });

  it('R2: a write that fails leaves row, account and loan as they were', async () => {
    const shown = weekend({ type: 'debt', debtAssetId: 'loan', debtPrincipalRepaid: 250 });
    store.set('assets/loan', { type: 'loan', quantity: 1000 });
    failCommit = true;
    await expect(postponeExpense(shown, { kind: 'day', date: LATER }, NOW)).rejects.toThrow();
    expect(balance()).toBe(1700);
    expect(stored()).not.toHaveProperty('balancePending');
    expect(store.get('assets/loan')!.quantity).toBe(1000);
  });

  it('a debt takes its principal back: 1000 + 250', async () => {
    const shown = weekend({ type: 'debt', debtAssetId: 'loan', debtPrincipalRepaid: 250 });
    store.set('assets/loan', { type: 'loan', quantity: 1000 });
    await postponeExpense(shown, { kind: 'day', date: LATER }, NOW);
    expect(store.get('assets/loan')!.quantity).toBe(1250);
    expect(stored()).not.toHaveProperty('debtPrincipalRepaid');
  });

  it('the fee gives back with its row (1698 + 300 + 2) and moves to the new day with it', async () => {
    const shown = weekend({ transferFeeExpenseId: 'fee' });
    store.set('expenses/fee', { type: 'variable', amount: -2, date: { toDate: () => DUE }, linkedCashAssetId: 'conto' });
    store.set('assets/conto', { quantity: 1698 });
    const result = await postponeExpense(shown, { kind: 'day', date: LATER }, NOW);
    expect(balance()).toBe(2000);
    expect(result.returned).toBe(302);
    expect(store.get('expenses/fee')).toMatchObject({ amount: -2, balancePending: true });
    expect((store.get('expenses/fee')!.date as { toDate: () => Date }).toDate()).toEqual(LATER);
    expect(stored().transferFeeExpenseId).toBe('fee');
  });

  // § 9.4: set aside in December, paid in April, moved to the end of April or to a period: still December's.
  it.each([
    { kind: 'day' as const, date: LATER },
    { kind: 'period' as const, from: '2027-05', until: '2027-09' },
  ])('keeps the month it was set aside in: %o', async (target) => {
    await postponeExpense(weekend({ spendingMonth: '2026-12' }), target, NOW);
    expect(balance()).toBe(2000);
    expect(stored().spendingMonth).toBe('2026-12');
  });

  it('the fee follows its row on the ceiling it weighs on, in both fields', async () => {
    const shown = weekend({ transferFeeExpenseId: 'fee', spendingMonth: '2026-12' });
    store.set('expenses/fee', { type: 'variable', amount: -2, date: { toDate: () => DUE }, linkedCashAssetId: 'conto', excludeFromBudget: true });
    await postponeExpense(shown, { kind: 'day', date: LATER }, NOW);
    expect(store.get('expenses/fee')).toMatchObject({ spendingMonth: '2026-12' });
    expect(store.get('expenses/fee')).not.toHaveProperty('excludeFromBudget');
  });

  it('a row already moved elsewhere is refused and nothing moves', async () => {
    const shown = weekend();
    store.set('expenses/w', { ...stored(), date: { toDate: () => LATER } });
    await expect(postponeExpense(shown, { kind: 'day', date: LATER }, NOW)).rejects.toThrow(StaleExpenseError);
    expect(balance()).toBe(1700);
  });

  it('R4: the day picked is that day in Italy whatever the device zone', () => {
    // 10:00 UTC is 12:00 in Rome, 19:00 in Tokyo, 00:00 in Honolulu: the same calendar day.
    expect(dayOfItalianDate('2027-04-16').toISOString()).toBe('2027-04-16T10:00:00.000Z');
    expect(getItalyDateIso(dayOfItalianDate('2027-04-16'))).toBe('2027-04-16');
  });
});

describe('«Sposta» with no day (§ 10.4.4)', () => {
  it('May–June: the money comes back, the row loses its account and is dated on 30 June', async () => {
    await postponeExpense(weekend(), { kind: 'period', from: '2027-05', until: '2027-06' }, NOW);
    expect(balance()).toBe(2000);
    expect(stored()).toMatchObject({ expectedFrom: '2027-05', linkedCashAssetId: null, balancePending: false });
    expect((stored().date as { toDate: () => Date }).toDate().toISOString().slice(0, 10)).toBe('2027-06-30');
  });

  it('R6: on the last day of April, «entro aprile» is accepted and gives the 300 back', async () => {
    const lastDay = new Date('2027-04-30T12:00:00Z');
    // The technical date of the period is today: the guard on a future day is for a certain day only (§ 5.3).
    await postponeExpense(weekend(), { kind: 'period', from: '2027-04', until: '2027-04' }, lastDay);
    expect(balance()).toBe(2000);
    expect(stored()).toMatchObject({ expectedFrom: '2027-04', linkedCashAssetId: null, balancePending: false });
  });

  it('a row with a fee keeps its day', async () => {
    const shown = weekend({ transferFeeExpenseId: 'fee' });
    await expect(postponeExpense(shown, { kind: 'period', from: '2027-05', until: '2027-06' }, NOW)).rejects.toThrow();
    expect(balance()).toBe(1700);
  });
});

describe('«Non la pago più»', () => {
  it('R1: settled while the window was open, the 300 come back and «Annulla» gets the settled row', async () => {
    const shown = weekend({ balancePending: true });
    serverSettles();
    const { rows } = await deleteExpenseWithFee(shown);
    expect(balance()).toBe(2000);
    expect(store.has('expenses/w')).toBe(false);
    // The rows handed to «Annulla» are the stored ones: applied, so restoring charges the 300 once.
    expect(rows[0].balancePending).toBeUndefined();
  });

  it('row and fee are read and given back together: 1698 + 300 + 2', async () => {
    const shown = weekend({ transferFeeExpenseId: 'fee' });
    store.set('expenses/fee', { type: 'variable', amount: -2, date: { toDate: () => DUE }, linkedCashAssetId: 'conto' });
    store.set('assets/conto', { quantity: 1698 });
    const { rows } = await deleteExpenseWithFee(shown);
    expect(rows.map((row) => row.id)).toEqual(['w', 'fee']);
    expect(balance()).toBe(2000);
    expect(store.has('expenses/fee')).toBe(false);
  });

  it('a row moved elsewhere meanwhile is not deleted', async () => {
    const shown = weekend();
    store.set('expenses/w', { ...stored(), date: { toDate: () => LATER } });
    await expect(deleteExpenseWithFee(shown)).rejects.toThrow(StaleExpenseError);
    expect(store.has('expenses/w')).toBe(true);
    expect(balance()).toBe(1700);
  });
});

// Codex on PR #409, D1 (A33 of doc/rendimenti-review/ren15b.md): the list still shows the transfer waiting.
describe('deleting a row from a list read before the server settled it', () => {
  const giroconto = { type: 'transfer', amount: 400, linkedCashAssetId: 'a', transferCashAssetId: 'b' } as const;

  it('gives back the leg that moved, and nothing to the account that was missing', async () => {
    const shown = weekend({ ...giroconto, balancePending: true });
    const settled: Data = { ...stored(), settlementSkipped: ['b'] };
    delete settled.balancePending;
    store.set('expenses/w', settled);
    store.set('assets/a', { quantity: 600 }); // 1000 − 400
    expect((await deleteExpenseWithFee(shown)).accountsMoved).toBe(true);
    expect(store.get('assets/a')!.quantity).toBe(1000);
    expect(store.has('assets/b')).toBe(false);
    expect(store.has('expenses/w')).toBe(false);
  });

  it.each([false, true])('a row already deleted in another tab is refused, and gives nothing back twice (rules: %s)', async (rules) => {
    rulesRefuseMissing = rules;
    const shown = weekend();
    store.delete('expenses/w');
    await expect(deleteExpenseWithFee(shown)).rejects.toThrow(StaleExpenseError);
    expect(balance()).toBe(1700);
  });

  it('a fee deleted on its own unlinks itself from its parent', async () => {
    weekend({ transferFeeExpenseId: 'fee' });
    const fee = { id: 'fee', userId: 'u', type: 'variable', amount: -2, date: DUE, linkedCashAssetId: 'conto', feeOfTransferId: 'w' } as Expense;
    store.set('expenses/fee', { ...fee, date: { toDate: () => DUE } });
    await deleteExpenseWithFee(fee);
    expect(balance()).toBe(1702); // 1700 + 2
    expect(store.has('expenses/fee')).toBe(false);
    expect(stored()).not.toHaveProperty('transferFeeExpenseId');
  });
});

// The lists must use the write above, and the dialog must hand the fee its row's mark (D2): no unit test renders them.
describe('the screens', () => {
  const sourceOf = (file: string) => readFileSync(path.resolve(__dirname, '..', file), 'utf8');

  it.each(['components/cashflow/ExpenseTrackingTab.tsx', 'components/expenses/ExpenseTable.tsx'])('%s deletes one row as stored', (file) => {
    const [, rest] = sourceOf(file).split('const deleteSingleExpense = ');
    const body = rest.slice(0, rest.indexOf('Voce eliminata con successo'));
    expect(body).toContain('await deleteExpenseWithFee(expense)');
    expect(body).not.toContain('reverseAppliedBalances');
  });

  it('ExpenseDialog tells the fee which accounts its row skipped', () => {
    const [, call] = sourceOf('components/expenses/ExpenseDialog.tsx').split('= prepareExpenseFee(');
    expect(call.slice(0, call.indexOf(');'))).toContain('settlementSkipped: settlement.settlementSkipped');
  });
});

describe('«Sì, pagato»', () => {
  it('writes the answer, also when the server settled the row meanwhile', async () => {
    const shown = weekend({ balancePending: true });
    serverSettles();
    await markPaymentPaid(shown, '2027-04-15');
    expect(stored()).toMatchObject({ debitCheck: 'arrived', debitCheckOn: '2027-04-15' });
  });

  it('R3: a row moved in another tab is not answered, so it asks on its new day', async () => {
    const shown = weekend();
    store.set('expenses/w', { ...stored(), date: { toDate: () => LATER } });
    await expect(markPaymentPaid(shown, '2027-04-15')).rejects.toThrow(StaleExpenseError);
    expect(stored()).not.toHaveProperty('debitCheck');
  });
});
