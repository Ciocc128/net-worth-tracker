/**
 * The January reminder of the budget plan (doc/pianificazione-budget/README.md § 11.5, criteria 41). Figures are
 * invented and round (WORKFLOW.md rule 7).
 */
import { describe, expect, it } from 'vitest';

import type { BudgetItem } from '@/types/budget';
import { selectPlanReminder, type PlanReminderInput } from '@/lib/utils/budgetPlanReminder';
import { describeReminderReading } from '@/lib/utils/recurringReminders';

const at = (year: number, month: number, day: number) => new Date(year, month - 1, day, 12);
const budget: BudgetItem = { id: 'a', kind: 'expense', scope: 'category', categoryId: 'a', amount: 100, period: 'monthly', order: 0 };
const select = (now: Date, extra: Partial<PlanReminderInput> = {}) =>
  selectPlanReminder({ config: { ceiling: 2500, items: [], yearPlans: undefined }, now, oldest: at(2024, 3, 1), ...extra });

describe('selectPlanReminder', () => {
  it('asks from the 1st to the 31st of January (41)', () => {
    const expected = { year: 2027, subtitle: 'Le medie comprendono tutto il 2026.' };
    expect(select(at(2027, 1, 1))).toEqual(expected);
    expect(select(at(2027, 1, 31))).toEqual(expected);
    expect(select(at(2026, 12, 31))).toBeNull();
    expect(select(at(2027, 2, 1))).toBeNull();
  });

  it('wants a ceiling or a spending budget, a read configuration and no plan of the year (41)', () => {
    const now = at(2027, 1, 8);
    const config = { ceiling: undefined, items: [budget], yearPlans: undefined };
    expect(select(now, { config })).not.toBeNull();
    expect(select(now, { config: { ...config, items: [] } })).toBeNull();
    expect(select(now, { config: { ...config, items: [{ ...budget, kind: 'income' }] } })).toBeNull();
    expect(select(now, { config: null })).toBeNull();
    const plan = { income: 36000, incomeSource: 'manual' as const, savingsMode: 'amount' as const, savingsValue: 9000, savedAt: now };
    expect(select(now, { config: { ...config, yearPlans: { '2027': plan } } })).toBeNull();
    // Last year's plan is not this year's.
    expect(select(now, { config: { ...config, yearPlans: { '2026': plan } } })).not.toBeNull();
  });

  it('says what the averages hold of the year before, and waits for the first day of the account', () => {
    const now = at(2027, 1, 8);
    expect(select(now, { oldest: at(2026, 1, 20) })?.subtitle).toBe('Le medie comprendono tutto il 2026.');
    expect(select(now, { oldest: at(2026, 7, 1) })?.subtitle).toBe('Le medie comprendono anche dicembre 2026.');
    expect(select(now, { oldest: at(2027, 1, 2) })?.subtitle).toBeNull();
    expect(select(now, { oldest: null })?.subtitle).toBeNull();
    expect(select(now, { oldest: undefined })).toBeNull();
  });
});

describe('the reading of «Da controllare»', () => {
  it('names the plan after the other questions', () => {
    expect(describeReminderReading([], [], '2027-01-08', [], 2027)).toBe('Il piano dei budget 2027 è da fare.');
  });
});
