/**
 * `rebuildAllExpenseTotals` on ANY Admin Firestore (doc/totali-mensili/README.md § 5.4, § 7): the
 * app passes `adminDb`; the seeds, `mirror:seed`, `backup:restore` and `expense-totals:build` pass
 * their own instance and never import the app's `lib/firebase/admin` (like `scripts/lib/allowUser.ts`).
 *
 * One read of every row of the account (E), every year from the oldest row's to the newest's (the
 * running year included) written whole, and a year left without rows deleted. One batch per year, with
 * the monthly document and the daily one (doc/rendimenti-review/ren15a.md § 3).
 */

import type { Firestore } from 'firebase-admin/firestore';
import type { Expense } from '@/types/expenses';
import { italyMonthOf, monthKeyOf, yearTotalsSummary } from '@/lib/utils/expenseTotals';
import {
  EXPENSE_YEAR_RETRIES,
  ExpenseYearConflict,
  buildExpenseYearWrite,
  commitExpenseYear,
  deleteExpenseYear,
  expenseFromDoc,
  missingExpenseYear,
  readExpenseYear,
  readExpenseYearRows,
  readExpenseYears,
  type ExpenseYearWrite,
} from '@/lib/server/expenseYearWrite';

/** One year of a run: what the rows give now against the document that was there (null: none). */
export interface RebuildAllYear {
  year: number;
  /** months of the year with at least one row */
  monthsWithRows: number;
  after: { rowCount: number; amountSum: number };
  before: { rowCount: number; amountSum: number } | null;
  /** The daily document: its size before the limit, its cells, and the months left on their rows. */
  days: { bytes: number; oversize: boolean; cells: number; rowsOnly: { month: number; reason: 'currency' | 'pending' }[] };
}

export interface RebuildAllResult {
  rowsRead: number;
  years: number[];
  deletedYears: number[];
  perYear: RebuildAllYear[];
}

function describeDays({ days, daysBytes }: ExpenseYearWrite): RebuildAllYear['days'] {
  const out: RebuildAllYear['days'] = { bytes: daysBytes, oversize: days?.oversize ?? false, cells: 0, rowsOnly: [] };
  for (let month = 1; month <= 12; month++) {
    const entry = days?.months[monthKeyOf(month)];
    if (!entry) continue;
    out.cells += entry.cells.length;
    if (entry.rowsOnly) out.rowsOnly.push({ month, reason: entry.rowsOnly });
  }
  return out;
}

export async function rebuildAllExpenseTotalsIn(db: Firestore, userId: string, now: Date = new Date(), options: { dryRun?: boolean } = {}): Promise<RebuildAllResult> {
  // The documents first: a rebuild that commits while the rows are being read must be a conflict.
  const states = await readExpenseYears(db, userId);
  const rowsSnap = await db.collection('expenses').where('userId', '==', userId).get();
  const rows = rowsSnap.docs.map((doc) => expenseFromDoc(doc.id, doc.data()));
  const byYear = new Map<number, Expense[]>();
  for (const row of rows) {
    const { year } = italyMonthOf(row.date);
    const list = byYear.get(year);
    if (list) list.push(row);
    else byYear.set(year, [row]);
  }
  const years: number[] = [];
  if (byYear.size > 0) {
    const last = Math.max(...byYear.keys(), italyMonthOf(now).year);
    for (let year = Math.min(...byYear.keys()); year <= last; year++) years.push(year);
  }
  const kept = new Set(years);
  const deletedYears = [...states.keys()].filter((year) => !kept.has(year)).sort((a, b) => a - b);

  const perYear: RebuildAllYear[] = [];
  for (const year of years) {
    const state = states.get(year) ?? missingExpenseYear(year);
    let write = buildExpenseYearWrite(userId, state, 'all', byYear.get(year) ?? [], now);
    if (!options.dryRun) {
      write = await againOnConflict(async (attempt) => {
        const latest = attempt === 0 ? state : await readExpenseYear(db, userId, year);
        const next = attempt === 0 ? write : buildExpenseYearWrite(userId, latest, 'all', await readExpenseYearRows(db, userId, year), now);
        await commitExpenseYear(db, userId, latest, next);
        return next;
      });
    }
    perYear.push({
      year,
      monthsWithRows: Object.values(write.totals.months).filter((entry) => entry && entry.rowCount > 0).length,
      after: yearTotalsSummary(write.totals),
      before: state.totals ? yearTotalsSummary(state.totals) : null,
      days: describeDays(write),
    });
  }
  if (!options.dryRun) {
    for (const year of deletedYears) {
      await againOnConflict(async (attempt) => {
        if (attempt === 0) return deleteExpenseYear(db, userId, states.get(year)!);
        // Someone wrote the year meanwhile: it may have rows now.
        const latest = await readExpenseYear(db, userId, year);
        const found = await readExpenseYearRows(db, userId, year);
        if (found.length === 0) return deleteExpenseYear(db, userId, latest);
        await commitExpenseYear(db, userId, latest, buildExpenseYearWrite(userId, latest, 'all', found, now));
      });
    }
  }
  return { rowsRead: rows.length, years, deletedYears, perYear };
}

async function againOnConflict<T>(body: (attempt: number) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await body(attempt);
    } catch (error) {
      if (!(error instanceof ExpenseYearConflict) || attempt >= EXPENSE_YEAR_RETRIES) throw error;
    }
  }
}
