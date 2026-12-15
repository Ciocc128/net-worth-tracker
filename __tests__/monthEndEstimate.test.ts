/**
 * CF1 — the ONE month-end estimate (doc/cashflow-revisione/README.md § 5.1, D-CF4, D-CF23).
 *
 * Reference scenario, worked out by hand (December, 31 days, today the 14th):
 *   F = 893 (rent and instalments, booked), V = 313 (booked variable rows), booked total 1.206,
 *   C = 94 (rows dated after today), X = 0.
 *   E_tetto = F + V/d × n + C = 893 + 313/14 × 31 + 94 = 893 + 693,0714… + 94 = 1.680,07
 *   (the old estimate scaled F too: 1.206/14 × 31 + 94 = 2.670,43 + 94 = 2.764,43).
 */
import { describe, expect, it, vi } from 'vitest';
import type { Expense } from '@/types/expenses';
import { projectMonthEnd } from '@/lib/utils/spendingProjection';
import { buildSpendingForecast, projectCrossingDay, resolveBudgetCalendar, splitMonthlyTotalExpenses } from '@/lib/utils/budgetUtils';
import { splitSpendingAtDate } from '@/lib/utils/tracciamentoSummary';
import { projectCashflowMonthEnd } from '@/lib/utils/overviewNarrative';

vi.mock('@/lib/firebase/config', () => ({ db: {} }));
vi.mock('@/lib/utils/authFetch', () => ({ authenticatedFetch: vi.fn() }));

const now = new Date(2026, 11, 14, 12);

function row(overrides: Partial<Expense> & { amount: number; date: Date }): Expense {
  return {
    id: crypto.randomUUID(),
    userId: 'u1',
    type: 'variable',
    categoryId: 'c',
    categoryName: 'Cat',
    currency: 'EUR',
    createdAt: overrides.date,
    updatedAt: overrides.date,
    ...overrides,
  } as Expense;
}

const D = (day: number) => new Date(2026, 11, day, 12);
const EXPENSES: Expense[] = [
  row({ type: 'fixed', amount: -800, date: D(1) }), // rent
  row({ type: 'debt', amount: -93, date: D(5) }), // instalment
  row({ type: 'variable', amount: -200, date: D(8) }),
  row({ type: 'variable', amount: -113, date: D(12) }),
  row({ type: 'variable', amount: -94, date: D(20) }), // scheduled
  row({ type: 'income', amount: 2500, date: D(3) }),
  row({ type: 'transfer', amount: -400, date: D(4) }),
];

describe('projectMonthEnd', () => {
  it('counts the fixed rows once: 893 + 313/14×31 + 94 ≈ 1.680,07', () => {
    expect(projectMonthEnd({ fixedToDate: 893, spentToDate: 1206, scheduled: 94 }, 14, 31)).toBeCloseTo(1680.0714, 3);
  });

  it('without fixed rows it is the old pace plus the calendar', () => {
    expect(projectMonthEnd({ spentToDate: 1206, scheduled: 94 }, 14, 31)).toBeCloseTo(2764.4286, 3);
  });

  it('is null on a calendar that has not started', () => {
    expect(projectMonthEnd({ spentToDate: 100, scheduled: 0 }, 0, 31)).toBeNull();
  });
});

describe('the budget split and forecast', () => {
  it('splits the fixed share of the booked rows', () => {
    expect(splitMonthlyTotalExpenses(EXPENSES, 2026, 12, now)).toEqual({ fixedToDate: 893, spentToDate: 1206, scheduled: 94 });
  });

  it('forecasts 1.680,07, not 2.764,43 (the false «rischia di sforare»)', () => {
    const split = splitMonthlyTotalExpenses(EXPENSES, 2026, 12, now);
    const forecast = buildSpendingForecast(split, 1900, now);
    expect(forecast.projectedTotal).toBeCloseTo(1680.0714, 3);
    expect(forecast.estimatedOverspend).toBe(0);
  });

  it('a «Fuori dal budget» row stays out of the budget estimate', () => {
    const withExcluded = [...EXPENSES, row({ type: 'variable', amount: -50, date: D(10), excludeFromBudget: true })];
    expect(splitMonthlyTotalExpenses(withExcluded, 2026, 12, now)).toEqual({ fixedToDate: 893, spentToDate: 1206, scheduled: 94 });
  });

  it('the crossing day paces only the variable rows: 313/14 = 22,36 a day from the 15th', () => {
    const calendar = resolveBudgetCalendar(now);
    // Limit 1.600, pace 313/14 = 22,357 a day, the 94 landing on the 20th: day 27 → 1206 + 290,6 + 94 = 1.590,6 (under);
    // day 28 → 1206 + 313 + 94 = 1.613 (over). So the 28th.
    expect(projectCrossingDay(1206, [{ day: 20, amount: 94 }], 1600, calendar, 893)).toBe(28);
    // The old pace (1206/14 = 86,14 a day): day 18 → 1.550,6, day 19 → 1.636,7 (with the 94): the 19th, a false alarm.
    expect(projectCrossingDay(1206, [{ day: 20, amount: 94 }], 1600, calendar)).toBe(19);
  });
});

describe('Tracciamento and Panoramica read the same estimate', () => {
  it('«tutte le spese» counts a «Fuori dal budget» row once: 943 + 313/14×31 + 94', () => {
    const withExcluded = [...EXPENSES, row({ type: 'variable', amount: -50, date: D(10), excludeFromBudget: true })];
    const split = splitSpendingAtDate(withExcluded, now);
    expect(split).toEqual({ fixedToDate: 943, spentToDate: 1256, scheduled: 94 });
    // 943 + (1256 − 943)/14 × 31 + 94 = 943 + 693,0714 + 94 = 1.730,07
    expect(projectMonthEnd(split, 14, 31)).toBeCloseTo(1730.0714, 3);
  });

  it('the Panoramica payload gives the same figure, and an old payload the old one', () => {
    // expenses = booked 1.206 + scheduled 94 = 1.300
    expect(projectCashflowMonthEnd({ expenses: 1300, expensesScheduled: 94, expensesOnceToDate: 893 }, 14, 31)).toBeCloseTo(1680.0714, 3);
    expect(projectCashflowMonthEnd({ expenses: 1300, expensesScheduled: 94 }, 14, 31)).toBeCloseTo(2764.4286, 3);
  });
});
