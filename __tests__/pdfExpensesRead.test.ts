/**
 * The PDF reads the expenses once per export, through Rendimenti's reader, and keeps nothing between two
 * exports (doc/rendimenti-review/ren12a.md § 4). Until 2026-12-25 a module-level list served the rows of
 * the first export to every later one: seen red on that code (the second export printed 200).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { readPerformanceFlows } = vi.hoisted(() => ({ readPerformanceFlows: vi.fn() }));
vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));
vi.mock('@/lib/services/performanceReadingClient', () => ({ readPerformanceFlows }));
vi.mock('@/lib/services/assetAllocationService', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getSettings: async () => ({ dividendIncomeCategoryId: 'dividendi', cashflowHistoryStartYear: 2025, withdrawalRate: 4 }),
}));

import { fetchPDFData } from '@/lib/services/pdfDataService';
import type { Expense } from '@/types/expenses';
import type { PDFDataContext, SectionSelection } from '@/types/pdf';

const row = (type: string, amount: number, date: Date, aggregateCount?: number) =>
  ({ id: `${type}-${amount}`, type, amount, date, categoryId: type, categoryName: type, aggregateCount }) as unknown as Expense;
const context = { assets: [], snapshots: [], allocationTargets: {}, generatedAt: new Date() } as unknown as PDFDataContext;
const none: SectionSelection = { portfolio: false, allocation: false, history: false, cashflow: false, performance: false, fire: false, summary: false };
const answer = (rows: Expense[]) => readPerformanceFlows.mockResolvedValue({ fingerprint: 'v1', rows, capture: { year: 2026, month: 10, state: 'none', captureKey: 'k' } });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 9, 4, 12));
  readPerformanceFlows.mockReset();
});
afterEach(() => vi.useRealTimers());

describe('the expenses of an export', () => {
  it('are read once for cashflow, FIRE and summary, a month\'s total counting the movements it stands for', async () => {
    answer([
      row('income', 2000, new Date(2026, 2, 15), 2),
      row('variable', -600, new Date(2025, 5, 15), 12),
      row('variable', -50, new Date(2026, 9, 2)),
      // In the calendar for later this month: not income «to today».
      row('income', 500, new Date(2026, 9, 28)),
    ]);

    const data = await fetchPDFData('owner', context, { ...none, cashflow: true, fire: true, summary: true }, 'total');

    expect(readPerformanceFlows).toHaveBeenCalledTimes(1);
    expect(readPerformanceFlows).toHaveBeenCalledWith('owner', { dividendCategoryId: 'dividendi' });
    // 600 + 50 in 12 + 1 movements; 2 + 12 + 1 + 1 rows in all
    expect(data.cashflow!.byCategory[0]).toMatchObject({ amount: 650, transactionCount: 13 });
    expect(data.summary!.dataCompleteness.expenseCount).toBe(16);
    // Last full year: 2025. Income: 1 January → now.
    expect(data.fire).toMatchObject({ annualExpenses: 600, annualIncome: 2000 });
  });

  it('are read again by the next export', async () => {
    answer([row('income', 200, new Date(2026, 2, 15))]);
    expect((await fetchPDFData('owner', context, { ...none, cashflow: true }, 'total')).cashflow!.totalIncome).toBe(200);
    answer([row('income', 300, new Date(2026, 2, 15))]);
    expect((await fetchPDFData('owner', context, { ...none, cashflow: true }, 'total')).cashflow!.totalIncome).toBe(300);
  });

  it('are not read for a report without them', async () => {
    await fetchPDFData('owner', context, { ...none, history: true, performance: true }, 'monthly');
    expect(readPerformanceFlows).not.toHaveBeenCalled();
  });
});
