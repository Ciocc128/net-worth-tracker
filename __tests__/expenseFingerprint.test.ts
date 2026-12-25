/**
 * The fingerprint of the expenses (doc/rendimenti-review/ren12a.md § 2): equal only for equal rows.
 * Figures invented and round.
 */
import { describe, expect, it } from 'vitest';
import {
  buildExpenseFingerprint,
  changedSince,
  isUsableVerification,
  MAX_CHANGED_EXPENSE_ROWS,
} from '@/lib/utils/expenseFingerprint';
import type { Expense } from '@/types/expenses';

const V = new Date('2026-10-04T17:00:00Z');
const NOW = new Date('2026-10-05T08:00:00Z');

function row(overrides: Partial<Expense> = {}): Expense {
  return {
    id: 'a', userId: 'owner', type: 'income', categoryId: 'stipendio', categoryName: 'Stipendio', amount: 200, currency: 'EUR',
    date: new Date('2026-08-10T10:00:00Z'), createdAt: new Date('2026-08-10T10:00:00Z'), updatedAt: new Date('2026-10-05T07:00:00Z'),
    ...overrides,
  } as Expense;
}
const of = (changedRows: Expense[], rowCount = 10, lastVerifiedAt: Date | null = V) =>
  buildExpenseFingerprint({ lastVerifiedAt, rowCount, changedRows, now: NOW });

describe('buildExpenseFingerprint', () => {
  it('is the same for the same rows, whatever their order', () => {
    const [a, b] = [row(), row({ id: 'b' })];
    expect(of([a, b])).toBe(of([b, a]));
    expect(of([a, b])).toMatch(/^v\d+n10c[0-9a-f]{20}$/);
  });

  it.each<[string, Partial<Expense>]>([
    ['the amount', { amount: 300 }],
    ['the month', { date: new Date('2026-09-10T10:00:00Z') }],
    ['the type', { type: 'variable' }],
    ['the category', { categoryId: 'dividendi' }],
    ['the subcategory', { subCategoryId: 'bonus' }],
    ['the account', { linkedCashAssetId: 'conto' }],
    ['the trade of a fee', { feeOfTradeId: 'trade' }],
    ['the instant of the edit', { updatedAt: new Date('2026-10-05T07:00:01Z') }],
    ['the identity', { id: 'z' }],
  ])('changes with %s of a changed row', (_name, change) => {
    expect(of([row(change)])).not.toBe(of([row()]));
  });

  it('changes with the count and with the last check: a deletion leaves no row to hash', () => {
    expect(of([], 9)).not.toBe(of([], 10));
    expect(of([], 10, new Date(V.getTime() - 1))).not.toBe(of([], 10));
  });

  it('is null when nobody can vouch: never checked, a check in the future, too many changed rows', () => {
    expect(of([], 10, null)).toBeNull();
    expect(of([], 10, new Date(NOW.getTime() + 1))).toBeNull();
    expect(isUsableVerification(new Date(Number.NaN), NOW)).toBe(false);
    const many = (count: number) => Array.from({ length: count }, (_, index) => row({ id: `r${index}` }));
    expect(of(many(MAX_CHANGED_EXPENSE_ROWS))).not.toBeNull();
    expect(of(many(MAX_CHANGED_EXPENSE_ROWS + 1))).toBeNull();
  });

  it('looks for changes from 24 hours before the check, for the devices that are behind', () => {
    expect(changedSince(V)).toEqual(new Date('2026-10-03T17:00:00Z'));
  });
});
