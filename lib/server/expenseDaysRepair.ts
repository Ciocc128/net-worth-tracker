/**
 * The last phase of the evening cron (doc/rendimenti-review/ren15a.md § 6, D-REN69): it creates and repairs the
 * daily cells of the closed months, and rebuilds the older months that were never rebuilt after they ended.
 *
 * All this historical work shares one budget of rows a night, for every account, because the free plan allows 50,000
 * reads a day. No marker says where it stopped: the documents do. What is left is read from the rows, as before.
 */

import { rebuildExpenseYear, type KnownYears } from '@/lib/server/expenseTotals';
import { ExpenseYearConflict } from '@/lib/server/expenseYearWrite';
import { monthsToRepair } from '@/lib/utils/expenseDays';

export const REPAIR_ROWS_PER_NIGHT = 10_000;
/** From the start of the cron, which the platform kills at 300 seconds. */
export const REPAIR_LAST_START_MS = 180_000;
export const REPAIR_DEADLINE_MS = 260_000;

export interface RepairAccount {
  userId: string;
  /** The years as the nightly check left them: nothing is read again to find the work. */
  known: KnownYears;
  /** The rows the check already read tonight to build missing years. */
  historicalRows: number;
}

export interface RepairReport {
  /** Months rebuilt. */
  months: number;
  /** Rows the totals announced, and rows actually read. */
  rowsPlanned: number;
  rowsRead: number;
  /** Years someone else wrote meanwhile: the next night looks again. */
  conflicts: number;
  /** Years whose rebuild failed. */
  errors: number;
  /** Months left for the next nights. */
  left: number;
}

/** The phase's time is over: a rebuild still running must not commit. */
class RepairDeadline extends Error {}

export async function repairExpenseDays(
  accounts: RepairAccount[],
  options: { startedAt: Date; budget?: number; clock?: () => number },
): Promise<RepairReport> {
  const { startedAt, budget = REPAIR_ROWS_PER_NIGHT, clock = Date.now } = options;
  const elapsed = () => clock() - startedAt.getTime();
  const now = new Date(clock());
  const report: RepairReport = { months: 0, rowsPlanned: 0, rowsRead: 0, conflicts: 0, errors: 0, left: 0 };
  let spent = accounts.reduce((sum, account) => sum + account.historicalRows, 0);

  const work = accounts
    .flatMap((account) => [...account.known.values()].map((state) => ({ account, year: state.year, months: monthsToRepair(state.totals, state.days, now) })))
    .filter((year) => year.months.length > 0)
    // The sort is stable: within a year the accounts keep the cron's order.
    .sort((a, b) => b.year - a.year);
  report.left = work.reduce((sum, year) => sum + year.months.length, 0);

  for (const { account, year, months } of work) {
    if (elapsed() >= REPAIR_LAST_START_MS) break;
    const taken: number[] = [];
    let planned = 0;
    for (const { month, rowCount } of months) {
      // A month larger than a whole night's budget is done alone, when it comes first.
      const alone = rowCount > budget && spent === 0 && planned === 0;
      if (!alone && spent + planned + rowCount > budget) break;
      taken.push(month);
      planned += rowCount;
      if (alone) break;
    }
    if (taken.length === 0) break;
    report.rowsPlanned += planned;
    try {
      await beforeDeadline(REPAIR_DEADLINE_MS - elapsed(), (expired) =>
        rebuildExpenseYear(account.userId, year, taken, now, {
          known: account.known,
          // One attempt: a conflict means the year has just been rebuilt by whoever wrote it.
          retries: 0,
          onRowsRead: (rows) => {
            spent += rows;
            report.rowsRead += rows;
          },
          beforeCommit: () => {
            if (expired() || elapsed() >= REPAIR_DEADLINE_MS) throw new RepairDeadline();
          },
        }),
      );
      report.months += taken.length;
      report.left -= taken.length;
    } catch (error) {
      if (error instanceof RepairDeadline) break;
      if (error instanceof ExpenseYearConflict) report.conflicts += 1;
      else {
        report.errors += 1;
        console.error('[expense-days] repair failed', { userId: account.userId, year, error });
      }
    }
    // Months were left out of this year: older ones must wait for them.
    if (taken.length < months.length) break;
  }
  return report;
}

/** Runs `body` until it ends or the time is up; after that `expired()` stops it before it writes. */
async function beforeDeadline<T>(ms: number, body: (expired: () => boolean) => Promise<T>): Promise<T> {
  let isExpired = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const running = body(() => isExpired);
  // When the time wins the race nobody waits for `running` any more.
  running.catch(() => undefined);
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      isExpired = true;
      reject(new RepairDeadline());
    }, Math.max(0, ms));
  });
  try {
    return await Promise.race([running, deadline]);
  } finally {
    clearTimeout(timer);
  }
}
