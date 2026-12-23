/**
 * FIRE › E se with more or less data on the base account (TB3, doc/tile-senza-buchi/README.md § 6): last year's ledger,
 * which is the year the plan reads, with as many income sources as a case needs. Last year on purpose: the base seed
 * writes this month only, so the figures do not depend on the month the suite runs in, and removing these rows gives
 * the account back as it was. Invented round figures (WORKFLOW.md § 1 rule 7).
 *
 * A helper, not a spec: no project collects it (`testMatch`), it only exports.
 */

import { remove, write } from './accumuloFixture';

const OWNER = 'test-user-1';
/** `laborIncomeCategoryIds` of the base seed: the category the page ticks on its own. */
const LABOR_CATEGORY = 'seed-cat-income';
const YEARLY_INCOME = 60_000;
const YEARLY_EXPENSES = 30_000;
const MAX_ROWS = 40;
const expenseId = (n: number) => `e2e-whatif-${n}`;

export interface WhatIfShape {
  /** One entry a category: 0 = no subcategory, one line; k = its own line plus k subcategories. */
  groups: number[];
  /** Which category is labour income, the only one ticked at the opening; none = the page ticks them all. */
  labor?: number;
  /** The first category and its first subcategory have names as long as a person may write one. */
  longNames?: boolean;
}

export const LONG_CATEGORY = 'Compensi per collaborazioni occasionali e consulenze professionali';
export const LONG_SUBCATEGORY = 'Rimborsi e indennità di trasferta riconosciuti a fine anno';
export const categoryName = (group: number) => `Entrata inventata ${group + 1}`;
export const subCategoryName = (group: number, sub: number) => `Voce ${group + 1}.${sub + 1}`;

export async function seedWhatIfFixture({ groups, labor, longNames = false }: WhatIfShape): Promise<void> {
  await removeWhatIfFixture();
  const date = new Date(new Date().getFullYear() - 1, 5, 10, 12);
  const leaves = groups.flatMap((subs, group) => Array.from({ length: Math.max(1, subs) }, (_, sub) => ({ group, sub: subs === 0 ? null : sub })));
  const row = { userId: OWNER, currency: 'EUR', date, createdAt: date, updatedAt: date };
  await Promise.all([
    ...leaves.map(({ group, sub }, n) =>
      write(`expenses/${expenseId(n)}`, {
        ...row,
        type: 'income',
        categoryId: group === labor ? LABOR_CATEGORY : `e2e-whatif-cat-${group}`,
        categoryName: longNames && group === 0 ? LONG_CATEGORY : categoryName(group),
        ...(sub === null ? {} : { subCategoryId: `e2e-whatif-sub-${group}-${sub}`, subCategoryName: longNames && group === 0 && sub === 0 ? LONG_SUBCATEGORY : subCategoryName(group, sub) }),
        amount: YEARLY_INCOME / leaves.length,
      }),
    ),
    write(`expenses/${expenseId(MAX_ROWS)}`, { ...row, type: 'fixed', categoryId: 'seed-cat-home', categoryName: 'Casa', amount: -YEARLY_EXPENSES }),
  ]);
}

export async function removeWhatIfFixture(): Promise<void> {
  await Promise.all(Array.from({ length: MAX_ROWS + 1 }, (_, n) => remove(`expenses/${expenseId(n)}`)));
}
