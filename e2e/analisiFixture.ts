/**
 * Analisi with more or fewer categories (TB4, doc/tile-senza-buchi/README.md § 6), on the Analisi account: today's month and
 * the six before it, with as many categories over their average, under it, new and of income as a case needs. The months are
 * relative to the day of the run, so «Fuori scala» always has its average. The account keeps its own January rows
 * (scripts/seedAnalisiE2E.mts), which are far enough from any case to change no count but the category lists'.
 * Invented round figures (WORKFLOW.md § 1 rule 7).
 *
 * The monthly totals of the account are dropped first: a missing year is read from its rows (`planExpenseFlows`), so the
 * six months are these whatever month the suite runs in. The seed writes them again before the next suite.
 *
 * A helper, not a spec: no project collects it (`testMatch`), it only exports.
 */

import { remove, write } from './accumuloFixture';

const OWNER = 'test-user-analisi';
const AVERAGE = 200;
const REFERENCE_MONTHS = 6;
const MAX_ROWS = 260;
const expenseId = (n: number) => `e2e-tb4-${n}`;

export interface AnalisiShape {
  /** Spending categories over their average by more than both thresholds. */
  hot: number;
  /** Spending categories with an average and under a threshold: the references. */
  near: number;
  /** Spending categories of this month alone: no average, so in no list of «Fuori scala». */
  fresh?: number;
  income: number;
  /** Every reference has a name on two lines, and spends 199 (the first: −0,5% on its average) or 150 this month. */
  wrapped?: boolean;
  /** With `wrapped`, this month's amounts fall by 50 from 2.500 and the names may be short on one side: the reviewer's shape. */
  long?: 'expenses' | 'income';
  /** Income categories of last month alone: in the year, not in this month. */
  incomeBefore?: number;
  /** The first of each kind has a name as long as a person may write one. */
  longNames?: boolean;
}

export const LONG_NAME = 'Manutenzione straordinaria della casa e del giardino';
export const hotName = (n: number) => `Sopra ${n + 1}`;
export const wrappedName = (n: number) => `Manutenzione straordinaria dell'automobile e del giardino ${n}`;
export const nearName = (n: number) => `Vicina ${n + 1}`;

export async function seedAnalisiFixture({ hot, near, fresh = 0, income, longNames = false, wrapped = false, incomeBefore = 0, long }: AnalisiShape): Promise<void> {
  await removeAnalisiFixture();
  const now = new Date();
  const day = (monthsAgo: number) => new Date(now.getFullYear(), now.getMonth() - monthsAgo, 1, 12);
  const rows: Array<{ type: string; id: string; name: string; amount: number; date: Date }> = [];
  const name = (n: number, plain: string) => (longNames && n === 0 ? LONG_NAME : plain);
  const category = (id: string, label: string, thisMonth: number, average: number) => {
    rows.push({ type: 'variable', id, name: label, amount: -thisMonth, date: day(0) });
    if (average > 0) for (let m = 1; m <= REFERENCE_MONTHS; m++) rows.push({ type: 'variable', id, name: label, amount: -average, date: day(m) });
  };
  // Over: +50%, +55%, … Near: +20%, +15%, … down to well under the average.
  for (let n = 0; n < hot; n++) category(`e2e-tb4-hot-${n}`, name(n, hotName(n)), AVERAGE * 1.5 + n * 10, AVERAGE);
  for (let n = 0; n < near; n++) category(`e2e-tb4-near-${n}`, wrapped ? wrappedName(n) : name(n, nearName(n)), wrapped ? (n === 0 ? 199 : 150) : AVERAGE * 1.2 - n * 10, AVERAGE);
  for (let n = 0; n < fresh; n++) category(`e2e-tb4-fresh-${n}`, `Nuova ${n + 1}`, 60 + n * 10, 0);
  for (let n = 0; n < income; n++) rows.push({ type: 'income', id: `e2e-tb4-income-${n}`, name: name(n, `Entrata ${n + 1}`), amount: 2500 - n * 100, date: day(0) });
  if (long) {
    rows.length = 0;
    for (let n = 0; n < near; n++) category(`e2e-tb4-near-${n}`, long === 'expenses' ? wrappedName(n) : `Spesa ${n + 1}`, 2500 - n * 50, 0);
    for (let n = 0; n < income; n++) rows.push({ type: 'income', id: `e2e-tb4-income-${n}`, name: long === 'income' ? wrappedName(n) : `Entrata ${n + 1}`, amount: 2500 - n * 50, date: day(0) });
  }
  for (let n = 0; n < incomeBefore; n++) rows.push({ type: 'income', id: `e2e-tb4-before-${n}`, name: `Entrata di prima ${n + 1}`, amount: 1000 - n * 100, date: day(1) });
  if (rows.length > MAX_ROWS) throw new Error(`${rows.length} rows, more than the fixture removes`);
  await Promise.all(
    rows.map((row, n) =>
      write(`expenses/${expenseId(n)}`, { userId: OWNER, type: row.type, categoryId: row.id, categoryName: row.name, amount: row.amount, currency: 'EUR', date: row.date, createdAt: row.date, updatedAt: row.date }),
    ),
  );
}

export async function removeAnalisiFixture(): Promise<void> {
  const year = new Date().getFullYear();
  await Promise.all([
    ...Array.from({ length: MAX_ROWS }, (_, n) => remove(`expenses/${expenseId(n)}`)),
    ...[year - 1, year].map((y) => remove(`expense-totals/${OWNER}_${y}`)),
  ]);
}
