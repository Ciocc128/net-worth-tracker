/**
 * Deleting a payslip unlinks its income row (review of PR #409, S3): the rows in memory must be read again before the next
 * payslip is matched, or the month looks empty and a second income is created. Real React Query client; figures invented.
 */
import { MutationObserver, QueryClient, QueryObserver } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

const server = vi.hoisted(() => ({ linkedPayslipId: undefined as string | undefined }));

vi.mock('@/lib/firebase/config', () => ({ db: {}, auth: {} }));
vi.mock('@/lib/services/hicpReadService', () => ({ getHicpItaly: vi.fn() }));
vi.mock('@/lib/services/payslipService', () => ({
  deletePayslip: async () => {
    server.linkedPayslipId = undefined;
    return 'e-1';
  },
}));

import { deletePayslipOptions } from '@/lib/hooks/usePayslips';
import { queryKeys } from '@/lib/query/queryKeys';
import { matchIncomeRow, type PayslipIncomeSource } from '@/lib/utils/payslipIncome';
import type { Expense } from '@/types/expenses';

const link = { categoryId: 'stipendio', cashAssetId: 'conto' };
const reloaded: PayslipIncomeSource = { employerId: 'fenicottero', period: '2026-11', sequence: 1, valueDate: '2026-11-27', totals: { netPay: 1800 } };

describe('deleting a payslip', () => {
  it('leaves its income row to be updated by the next payslip of the month, never «Crea»', async () => {
    server.linkedPayslipId = 'p-old';
    const client = new QueryClient();
    const queryKey = queryKeys.expenses.range('owner', 'from', 'to');
    const readRows = async () =>
      [{ id: 'e-1', userId: 'owner', type: 'income', categoryId: 'stipendio', amount: 1800, date: new Date('2026-11-27T11:00:00Z'), linkedPayslipId: server.linkedPayslipId }] as Expense[];
    await client.fetchQuery({ queryKey, queryFn: readRows });
    // The open window reads the rows of the month.
    const stop = new QueryObserver(client, { queryKey, queryFn: readRows, staleTime: Infinity }).subscribe(() => {});
    const match = () => matchIncomeRow(client.getQueryData<Expense[]>(queryKey)!, link, reloaded).kind;
    expect(match()).toBe('create'); // the row is the old payslip's

    // Nothing runs after this: the same state a «Sostituisci» is left in when its save fails.
    await new MutationObserver(client, deletePayslipOptions(client, 'uploader')).mutate({ id: 'p-old', accountId: 'owner' });
    expect(match()).toBe('update');
    stop();
    client.clear();
  });
});
