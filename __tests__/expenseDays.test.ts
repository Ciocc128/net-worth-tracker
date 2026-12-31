/**
 * The daily cells as pure functions (doc/rendimenti-review/ren15a.md § 2–3, § 5): building, choosing the source, cents and size.
 * Figures invented; expected values worked out by hand in the specification.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/config', () => ({ db: {}, auth: { currentUser: null } }));

import type { Expense } from '@/types/expenses';
import type { ExpenseDaysYear, ExpenseTotalsYear, ItalyMonth } from '@/types/expenseTotals';
import { EXPENSE_DAYS_MAX_BYTES, buildMonthDays, datedMonthRows, expenseDaysPairOf, firestoreDocumentBytes, monthsToRepair } from '@/lib/utils/expenseDays';
import { buildMonthTotals, loadExpenseFlows, monthKeyOf } from '@/lib/utils/expenseTotals';
import { buildExpenseYearWrite, missingExpenseYear } from '@/lib/server/expenseYearWrite';
import { fromPerformanceExpenseWire, toPerformanceExpenseWire } from '@/lib/utils/performanceExpenses';
import { getCashFlowsFromExpenses } from '@/lib/services/performanceService';
import { ROWS, expectSame, sourceOf } from './helpers/expenseHistoryFixture';
import { MARCH, TODAY, allFromCells, asExpense, dailyCents, italy, legsOf, marchRows, noneFromCells, total } from './helpers/ren15aCases';
import { syntheticYear } from './helpers/expenseDaysSize';

const cellsOf = (rows: Expense[]) => buildMonthDays(rows, buildMonthTotals(rows)).cells;
const yearOf = (rows: Expense[], year = 2025, now = TODAY) => buildExpenseYearWrite('owner', missingExpenseYear(year), 'all', rows, now);
/** One closed month's rows as the server would answer them from the cells, or none. */
const throughCells = (rows: Expense[], m: ItalyMonth = MARCH, now = TODAY) => {
  const { totals, days } = yearOf(rows, m.year, now);
  return [...datedMonthRows('owner', [totals], [days!], [m]).values()].flat();
};
const row = (amount: number, date: string, fields: Partial<Expense> = {}) => asExpense(`${date}${amount}${JSON.stringify(fields)}`, { amount, date: italy(date), type: amount < 0 ? 'variable' : 'income', categoryId: 'x', ...fields } as never);

describe('building a month', () => {
  it('T1, T2 — seven cells, the two purchases of one day together; every account keeps its legs', () => {
    const totals = buildMonthTotals(marchRows());
    expect(totals).toMatchObject({ rowCount: 8, amountSum: 385 });
    expect(totals.cells.map((cell) => [cell.categoryId, cell.sum, cell.count]).sort()).toEqual([['comm', -5, 1], ['giro', 300, 1], ['spesa', -130, 3], ['spesa', 20, 1], ['stipendio', 200, 2]]);
    const cells = cellsOf(marchRows());
    expect(cells).toHaveLength(7);
    expect(cells).toContainEqual(expect.objectContaining({ day: 10, account: 'A', sum: -100, count: 2 }));
    const rows = throughCells(marchRows());
    expect(legsOf(rows)).toEqual({ A: -280, B: 400, none: -35 });
    expect(total(rows)).toEqual({ sum: 385, count: 8 });
  });

  it('T4 — the same cells whatever the order of the rows', () => {
    expect(cellsOf(marchRows().reverse())).toEqual(cellsOf(marchRows()));
  });

  it('T9 — a day changes the daily cells and not the monthly ones', () => {
    const moved = marchRows().map((r) => (r.id === 'd2' ? { ...r, date: italy('2025-03-05T12:00:00') } : r));
    const figures = (rows: Expense[]) => buildMonthTotals(rows).cells;
    expect(figures(moved)).toEqual(figures(marchRows()));
    expect(cellsOf(moved)).toContainEqual(expect.objectContaining({ day: 5, account: 'B', sum: 100 }));
  });

  it('T11 — a deleted account is not «not linked»', () => {
    const cells = cellsOf(marchRows());
    expect(cells.filter((cell) => cell.account === '').reduce((sum, cell) => sum + cell.sum, 0)).toBe(-35);
    expect(cells.some((cell) => cell.account === 'A')).toBe(true);
  });

  it('T12, T12b — the Italian day, on the nights the clocks change and on 29 February', () => {
    expect(cellsOf([row(1, '2025-03-30T00:30:00'), row(2, '2025-03-30T23:30:00'), row(4, '2025-03-31T00:30:00')]).map((c) => [c.day, c.sum])).toEqual([[30, 3], [31, 4]]);
    // 26 October 2025: 02:30 exists twice, at 00:30 and 01:30 UTC.
    const twice = ['2025-10-26T00:30:00Z', '2025-10-26T01:30:00Z'].map((at, i) => ({ ...row(50, '2025-10-26T12:00:00'), id: `${i}`, date: new Date(at) }));
    expect(cellsOf(twice)).toEqual([expect.objectContaining({ day: 26, sum: 100, count: 2 })]);

    const leap = { year: 2024, month: 2 };
    const { totals, days } = yearOf([row(10, '2024-02-29T12:00:00')], 2024);
    expect(expenseDaysPairOf(leap, totals.months['02']!, days)).toBe('cells');
    // The same two halves on a February of 28 days.
    expect(expenseDaysPairOf({ year: 2025, month: 2 }, totals.months['02']!, days)).toBe('broken');
  });

  it('T16b — another currency keeps the month on its rows; a missing one is euro', () => {
    const rows = [row(100, '2025-03-10T12:00:00'), row(100, '2025-03-11T12:00:00', { currency: 'USD' })];
    expect(buildMonthDays(rows, buildMonthTotals(rows))).toEqual({ rowsOnly: 'currency', cells: [] });
    expect(buildMonthDays([row(100, '2025-03-10T12:00:00', { currency: undefined })], buildMonthTotals(rows)).rowsOnly).toBeNull();
  });

  it('gives cells and an identifier to closed months only', () => {
    const { totals, days } = yearOf([row(1, '2025-04-10T12:00:00'), row(2, '2025-05-10T12:00:00'), row(3, '2025-06-10T12:00:00')]);
    expect(Object.keys(days!.months).sort()).toEqual(['01', '02', '03', '04']);
    expect(Object.entries(totals.months).filter(([, month]) => month!.rebuildId).map(([key]) => key).sort()).toEqual(['01', '02', '03', '04']);
  });
});

describe('choosing the source', () => {
  const damaged: [string, (totals: ExpenseTotalsYear, days: ExpenseDaysYear) => void][] = [
    ['another version', (_, days) => { days.schemaVersion = 2; }],
    ['no identifier in the totals', (totals) => { delete totals.months['03']!.rebuildId; }],
    ['no identifier in either', (totals, days) => { delete totals.months['03']!.rebuildId; delete (days.months['03'] as { rebuildId?: string }).rebuildId; }],
    ['another identifier', (_, days) => { days.months['03']!.rebuildId = 'altro'; }],
    ['no month', (_, days) => { delete days.months['03']; }],
    ['a cell that does not exist', (_, days) => { days.months['03']!.cells[0].cell = 9; }],
    ['day 32', (_, days) => { days.months['03']!.cells[0].day = 32; }],
    ['a sum that is no number', (_, days) => { days.months['03']!.cells[0].sum = NaN; }],
    ['a count of zero', (_, days) => { days.months['03']!.cells.push({ ...days.months['03']!.cells[0], sum: 0, count: 0 }); }],
    ['a sum one cent off', (_, days) => { days.months['03']!.cells[0].sum += 0.01; }],
    ['a row more', (_, days) => { days.months['03']!.cells[0].count += 1; }],
    ['a cell less', (_, days) => { days.months['03']!.cells.pop(); }],
  ];
  it.each(damaged)('refuses %s, and the repair finds it', (_name, damage) => {
    const { totals, days } = yearOf(marchRows());
    expect(expenseDaysPairOf(MARCH, totals.months['03']!, days)).toBe('cells');
    expect(monthsToRepair(totals, days, TODAY)).toEqual([]);
    damage(totals, days!);
    expect(expenseDaysPairOf(MARCH, totals.months['03']!, days)).toBe('broken');
    expect(monthsToRepair(totals, days, TODAY)).toEqual([{ month: 3, rowCount: 8 }]);
  });

  it('`dated` without a server source is an error, not the monthly rows', async () => {
    await expect(loadExpenseFlows('owner', sourceOf(marchRows(), []), { now: TODAY, dated: true })).rejects.toThrow('server only');
  });

  it('REN1 retains the original side and precision evidence on the wire', () => {
    const evidence = { settlementSkipped: ['a'], expectedFrom: '2025-03', transferFeeExpenseId: 'fee', feeOfTransferId: 'parent', debtAssetId: 'loan' };
    const wire = toPerformanceExpenseWire({ ...marchRows()[0], ...evidence });
    expect(fromPerformanceExpenseWire(JSON.parse(JSON.stringify(wire)))).toMatchObject(evidence);
  });

  it('a pending row says so on the wire', () => {
    const wire = toPerformanceExpenseWire({ ...marchRows()[0], balancePending: true });
    expect(fromPerformanceExpenseWire(JSON.parse(JSON.stringify(wire))).balancePending).toBe(true);
  });
});

describe('T15 — cents, from the cells and from the rows', () => {
  const centsOf = (rows: Expense[]) => Object.values(dailyCents(rows)).map((group) => group.cents).sort((a, b) => a - b);
  it.each([
    ['−0.10 and −0.20 in one cell', [row(-0.1, '2025-03-05T09:00:00'), row(-0.2, '2025-03-05T10:00:00')], [-30]],
    ['+0.004 twice in one cell', [row(0.004, '2025-03-05T09:00:00'), row(0.004, '2025-03-05T10:00:00')], [1]],
    ['+1.005 and −1.005 in two cells', [row(1.005, '2025-03-05T09:00:00'), row(-1.005, '2025-03-05T09:00:00')], [-101, 101]],
    ['+0.004 on two days', [row(0.004, '2025-03-01T09:00:00'), row(0.004, '2025-03-29T09:00:00')], [0, 0]],
  ])('%s', (_name, rows, cents) => {
    expect(centsOf(rows)).toEqual(cents);
    expect(centsOf(throughCells(rows))).toEqual(cents);
  });
});

describe('T18 — five years of history with invented accounts', () => {
  const now = italy('2026-03-15T12:00:00');
  // Accounts by turns: none, two of them, one deleted since. A transfer has a destination.
  const rows = ROWS.map((r, i) => ({
    ...r,
    ...(i % 4 ? { linkedCashAssetId: ['conto-a', 'conto-b', 'conto-cancellato'][(i % 4) - 1] } : {}),
    ...(r.type === 'transfer' ? { transferCashAssetId: i % 2 ? 'conto-c' : 'conto-b' } : {}),
  })) as Expense[];
  const written = [...new Set(rows.map((r) => r.date.getUTCFullYear()))].map((year) => yearOf(rows, year, now));
  const source = { ...sourceOf(rows, written.map((w) => w.totals)), readDatedRows: async (years: ExpenseTotalsYear[], months: ItalyMonth[], excluded?: string) => datedMonthRows('owner', years, written.map((w) => w.days!), months, excluded) };

  it('keeps count, sum and cents of every day and account, and Rendimenti\'s flows', async () => {
    const dated = await loadExpenseFlows('owner', source, { now, dated: true });
    const closed = (list: Expense[]) => list.filter((r) => r.date < italy('2026-03-01T00:00:00'));
    expect(allFromCells(closed(dated))).toBe(true);
    expect(noneFromCells(dated.filter((r) => r.date.getUTCFullYear() === 2026 && r.date.getUTCMonth() === 2))).toBe(true);
    const [actual, expected] = [dailyCents(closed(dated)), dailyCents(closed(rows))];
    expect(Object.keys(actual).sort()).toEqual(Object.keys(expected).sort());
    for (const [key, group] of Object.entries(expected)) {
      expect(actual[key].count).toBe(group.count);
      expect(actual[key].cents).toBe(group.cents);
      expect(Math.abs(actual[key].sum - group.sum)).toBeLessThanOrEqual(0.005);
    }
    const flows = (list: Expense[]) => getCashFlowsFromExpenses(list, italy('2021-01-01T00:00:00'), italy('2026-02-28T23:59:59'), 'dividendi');
    expectSame(flows(dated), flows(rows));
    // Future months stay monthly.
    expect(dated.filter((r) => r.date > italy('2026-04-01T00:00:00')).every((r) => /^agg:\d{4}-\d{2}:/.test(r.id))).toBe(true);
  }, 60_000);

  it('reads the real rows of the dividend category once', async () => {
    const counted = { ...source, readDatedRows: vi.fn(source.readDatedRows),
      readCategoryRows: vi.fn(source.readCategoryRows!), readRows: vi.fn(source.readRows) };
    const dated = await loadExpenseFlows('owner', counted, { now, dated: true, realRowsCategoryId: 'dividendi' });
    // 5 complete years and January–February. Even with monthly trades the only live range is March.
    expect(counted.readDatedRows).toHaveBeenCalledTimes(1);
    const months = counted.readDatedRows.mock.calls[0][1];
    expect(months).toHaveLength(62);
    expect(new Set(months.map(m => m.year)).size).toBe(6);
    expect(counted.readCategoryRows).toHaveBeenCalledTimes(1);
    expect(counted.readRows).toHaveBeenCalledTimes(1);
    expect(await counted.readRows.mock.results[0].value).toHaveLength(rows.filter(row =>
      row.date >= italy('2026-03-01T00:00:00') && row.date < italy('2026-04-01T00:00:00')).length);
    const dividends = dated.filter((r) => r.categoryId === 'dividendi');
    expect(new Set(dividends.map((r) => r.id)).size).toBe(dividends.length);
    expect(total(dated).count).toBe(rows.length);
  }, 60_000);
});

describe('the size of a year', () => {
  it('counts bytes as Firestore documents them', () => {
    // The worked example of the documentation: 147 bytes, 27 of them its parent path (`users/jeff/`, 6 + 5).
    const example = { type: 'Personal', done: false, priority: 1, description: 'Learn Cloud Firestore' };
    expect(firestoreDocumentBytes('tasks', 'my_task_id', example)).toBe(147 - 11);
    // A cell: 105 bytes without accounts, 125 with one of 20 characters, 145 with two.
    const id = 'x'.repeat(20);
    const bytes = (account: string, destination: string) =>
      firestoreDocumentBytes('c', 'd', { m: [{ cell: 1, day: 1, account, destination, sum: 1, count: 1 }] }) - firestoreDocumentBytes('c', 'd', { m: [] });
    expect([bytes('', ''), bytes(id, ''), bytes(id, id)]).toEqual([105, 125, 145]);
  });

  it('T14b — 921,600 bytes are kept, one more is not', () => {
    const now = italy('2026-01-02T19:00:00');
    // One cell per row; the length of one account id moves the size by single bytes.
    const rows = Array.from({ length: 27 * 12 }, (_, i) => row(-1, `2025-${monthKeyOf(1 + (i % 12))}-${monthKeyOf(1 + Math.floor(i / 12))}T12:00:00`));
    const withAccount = (length: number) => yearOf([{ ...rows[0], linkedCashAssetId: 'x'.repeat(length) }, ...rows.slice(1)], 2025, now);
    const base = withAccount(1).daysBytes;
    const fits = withAccount(1 + EXPENSE_DAYS_MAX_BYTES - base);
    expect(fits.daysBytes).toBe(921_600);
    expect(fits.days!.oversize).toBe(false);
    const over = withAccount(2 + EXPENSE_DAYS_MAX_BYTES - base);
    expect(over.daysBytes).toBe(921_601);
    expect(over.days).toMatchObject({ oversize: true, months: {} });
    expect(over.totals.months['01']!.rowCount).toBe(27);
  });

  it.each([
    [960, false, false],
    [3_600, false, false],
    [7_200, false, false],
    [12_000, false, true],
    [3_600, true, false],
    [7_200, true, true],
  ])('%i rows a year, two accounts on every row: %s → oversize: %s', (count, twoAccounts, oversize) => {
    const { totals, days, daysBytes } = yearOf(syntheticYear(count, { twoAccounts }), 2025, italy('2026-01-02T19:00:00'));
    const monthly = firestoreDocumentBytes('expense-totals', 'owner_2025', JSON.parse(JSON.stringify(totals)));
    if (process.env.REN15A_SIZES) console.info(`${count} rows${twoAccounts ? ', two accounts' : ''}: monthly ${Math.round(monthly / 1024)} KiB, daily ${Math.round(daysBytes / 1024)} KiB`);
    expect(days!.oversize).toBe(oversize);
    expect(monthly).toBeLessThan(400 * 1024);
  });
});
