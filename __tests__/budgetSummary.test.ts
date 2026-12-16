/**
 * Tests for lib/utils/budgetSummary.ts — every number the Budget tab prints: the ceiling's
 * standing against the calendar, the income targets, the annual budgets on their own axis,
 * the per-category rows, the trailing months and the alert split. Pure; dates are stamped at
 * noon like the rest of the suite, with one midnight fixture for the scheduled split.
 */

import { describe, expect, it } from 'vitest';
import type { Expense } from '@/types/expenses';

import {
  summarizeCeiling,
} from '@/lib/utils/budgetSummary';

// August 22nd 2026 at noon: day 22 of 31, 9 days left, 71% of the month gone.
const NOW = new Date(2026, 7, 22, 12);

function expense(overrides: Partial<Expense> & { amount: number; date: Date }): Expense {
  return {
    id: `e-${Math.random()}`,
    userId: 'u',
    type: overrides.amount > 0 ? 'income' : 'variable',
    categoryId: 'c-food',
    categoryName: 'Alimentari',
    currency: 'EUR',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  } as Expense;
}

describe('summarizeCeiling', () => {
  const august: Expense[] = [
    expense({ amount: -1150, categoryId: 'c-home', type: 'fixed', date: new Date(2026, 7, 1, 12) }),
    expense({ amount: -1760, date: new Date(2026, 7, 10, 12) }),
    expense({ amount: 4200, categoryId: 'c-pay', date: new Date(2026, 7, 3, 12) }),
  ];

  it('returns null without a ceiling — the tile has nothing to measure against', () => {
    expect(summarizeCeiling(undefined, august, NOW)).toBeNull();
    expect(summarizeCeiling(0, august, NOW)).toBeNull();
  });

  it('reads the month against the calendar: spent share, elapsed share, days left', () => {
    const s = summarizeCeiling(4000, august, NOW)!;
    expect(s.spent).toBe(2910);
    expect(s.usedPct).toBeCloseTo(72.75);
    expect(s.spentToDatePct).toBeCloseTo(72.75);
    expect(s.calendarPct).toBeCloseTo((22 / 31) * 100);
    expect(s.calendar.daysLeft).toBe(9);
    expect(s.remaining).toBe(1090);
    expect(s.dailyAllowance).toBeCloseTo(1090 / 9);
    expect(s.exceeded).toBe(false);
  });

  it('projects with the app rule: pace on what is booked to date, scheduled rows added as they are', () => {
    const withInstalment = [...august, expense({ amount: -150, date: new Date(2026, 7, 27) })];
    const s = summarizeCeiling(4000, withInstalment, NOW)!;
    expect(s.spent).toBe(3060); // the instalment is booked in the month
    expect(s.spentToDate).toBe(2910);
    expect(s.scheduled).toBe(150);
    expect(s.spentToDatePct).toBeCloseTo(72.75);
    expect(s.usedPct).toBeCloseTo((3060 / 4000) * 100);
    // The rent (1150) lands once: 1150 + 1760/22 × 31 + 150 = 1150 + 2480 + 150 = 3780 (the old pace scaled it too: 4250,45).
    expect(s.projection).toBeCloseTo(1150 + (1760 / 22) * 31 + 150);
  });

  it('has no projection in the first days of the month', () => {
    const day2 = new Date(2026, 7, 2, 12);
    const s = summarizeCeiling(4000, august.slice(0, 1), day2)!;
    expect(s.calendar.canForecast).toBe(false);
    expect(s.projection).toBeNull();
  });

  it('flags an exceeded ceiling with nothing left and no daily allowance', () => {
    const s = summarizeCeiling(2500, august, NOW)!;
    expect(s.exceeded).toBe(true);
    expect(s.remaining).toBe(0);
    expect(s.dailyAllowance).toBe(0);
  });

  it('names the day the ceiling was crossed, and the overrun, the real pace and the pace the ceiling holds', () => {
    const over = [...august, expense({ amount: -1000, date: new Date(2026, 7, 13, 12) }), expense({ amount: -300, date: new Date(2026, 7, 20, 12) })];
    const s = summarizeCeiling(3000, over, NOW)!;
    expect(s.exceeded).toBe(true);
    expect(s.crossedOn).toBe(13); // 1150 + 1760 (10th) = 2910, + 1000 on the 13th > 3000
    expect(s.overBy).toBe(1210);
    // The pace of the variable rows only: (4210 − 1150 of rent) / 22 = 139,09 a day.
    expect(s.dailyPace).toBeCloseTo(3060 / 22);
    expect(s.sustainablePace).toBeCloseTo(3000 / 31);
    expect(s.projectedCrossingDay).toBeNull(); // already over: a fact, not a projection
  });

  it('projects the day the pace will cross a ceiling still holding', () => {
    // 2910 by the 22nd, of which 1150 of rent that lands once; the variable 1760 paces 80 a day:
    // 3500 is crossed when 2910 + 80k > 3500, k = 8 (590 / 80 = 7,4) → the 30th.
    const s = summarizeCeiling(3500, august, NOW)!;
    expect(s.exceeded).toBe(false);
    expect(s.crossedOn).toBeNull();
    expect(s.overBy).toBe(0);
    expect(s.projectedCrossingDay).toBe(30);
    // 2910 + 80 × 9 = 3630 > 3600: only on the 31st; the month ends at 3630, so 3700 holds.
    expect(summarizeCeiling(3600, august, NOW)!.projectedCrossingDay).toBe(31);
    expect(summarizeCeiling(3700, august, NOW)!.projectedCrossingDay).toBeNull();
  });

  it('a scheduled row can put the crossing in the future', () => {
    const withInstalment = [...august, expense({ amount: -200, date: new Date(2026, 7, 28, 12) })];
    const s = summarizeCeiling(3000, withInstalment, NOW)!;
    expect(s.spent).toBe(3110);
    expect(s.exceeded).toBe(true);
    expect(s.crossedOn).toBe(28); // the booked rows alone stay under; the instalment on the 28th crosses
  });

  it('has no daily allowance on the last day of the month', () => {
    const s = summarizeCeiling(4000, august, new Date(2026, 7, 31, 12))!;
    expect(s.calendar.daysLeft).toBe(0);
    expect(s.dailyAllowance).toBeNull();
  });
});
