/**
 * The invented year of REN15a's size gate (doc/rendimenti-review/ren15a.md § 2, § 6): six accounts, 20 categories with five
 * subcategories, 28 days, 3% transfers, ids of 20 characters. Random categories make more cells than a normal account.
 */
import type { Expense } from '@/types/expenses';
import { italy, pad, rng } from './expenseHistoryFixture';

export { italy };
const id = (kind: string, n: number) => `${kind}${n}`.padEnd(20, 'x');

export function syntheticYear(count: number, options: { twoAccounts?: boolean; year?: number } = {}): Expense[] {
  const random = rng(15);
  const pick = (n: number) => Math.floor(random() * n);
  return Array.from({ length: count }, (_, i) => {
    const date = italy(`${options.year ?? 2025}-${pad(1 + (i % 12))}-${pad(1 + pick(28))}T12:00:00`);
    const transfer = random() < 0.03;
    const category = pick(20);
    const account = pick(6);
    const base = { id: id('row', i), userId: 'owner', currency: 'EUR', date, createdAt: date, updatedAt: date, linkedCashAssetId: id('conto', account) };
    const destination = { transferCashAssetId: id('conto', (account + 1) % 6) };
    if (transfer) return { ...base, ...destination, type: 'transfer', categoryId: id('giro', 0), categoryName: 'Giroconto', amount: 100 } as Expense;
    const sub = pick(5);
    return {
      ...base,
      ...(options.twoAccounts ? destination : {}),
      type: 'variable',
      categoryId: id('cat', category),
      categoryName: `Categoria ${category}`,
      subCategoryId: id(`sub${category}-`, sub),
      subCategoryName: `Voce ${sub}`,
      amount: -(1 + pick(9000)) / 100,
    } as Expense;
  });
}
