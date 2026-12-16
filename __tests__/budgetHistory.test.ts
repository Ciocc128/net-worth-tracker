/**
 * Tests for lib/utils/budgetHistory.ts — the monthly record of the budget configuration the
 * cron captures, and how the trailing months resolve THEIR ceiling from it: a month with a
 * record reads against its own ceiling, the running month against today's, a closed month
 * before the records began against today's too — and says so.
 */

import { describe, expect, it } from 'vitest';
import type { BudgetItem } from '@/types/budget';
import { buildBudgetHistoryRecord, monthKeyOf } from '@/lib/utils/budgetHistory';

const NOW = new Date(2026, 7, 23, 12);
const item: BudgetItem = { id: 'i', kind: 'expense', scope: 'category', period: 'monthly', categoryId: 'c', categoryName: 'Casa', amount: 1250, order: 0 };

describe('monthKeyOf', () => {
  it('is the Italian calendar month, zero-padded', () => {
    expect(monthKeyOf(NOW)).toBe('2026-08');
    expect(monthKeyOf(new Date(2026, 0, 1, 12))).toBe('2026-01');
  });
});

describe('buildBudgetHistoryRecord', () => {
  it('freezes the configuration under the month of capture, defaults filled', () => {
    const record = buildBudgetHistoryRecord('u1', { items: [item], overallMonthlyAmount: 4000 }, NOW);
    expect(record).toEqual({
      userId: 'u1',
      month: '2026-08',
      overallMonthlyAmount: 4000,
      items: [item],
      alertsEnabled: true,
      alertThresholds: [50, 75, 90, 100],
      capturedAt: NOW,
    });
  });

  it('leaves the ceiling out when there is none — undefined never reaches Firestore', () => {
    const record = buildBudgetHistoryRecord('u1', { items: [], alertsEnabled: false, alertThresholds: [90] }, NOW);
    expect('overallMonthlyAmount' in record).toBe(false);
    expect(record.alertsEnabled).toBe(false);
    expect(record.alertThresholds).toEqual([90]);
  });
});
