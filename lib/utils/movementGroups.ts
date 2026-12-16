import type { Expense } from '@/types/expenses';
import { isScheduledRow } from '@/lib/utils/tracciamentoSummary';
import { formatSignedEuro } from '@/lib/utils/formatters';

/**
 * The shape of the Movimenti list (CF8, doc/cashflow-revisione/README.md § 5.7, D-CF13): the rows
 * still to come sit in ONE group «Da qui a fine mese» above the ones that happened, each day and the
 * group carry their total. Pure, so the feed and the table read the same split and the same sums.
 */

/** The group's title; the period is a month (current or future), so «fine mese» is always true. */
export const UPCOMING_GROUP_LABEL = 'Da qui a fine mese';

/**
 * A row's effect on the money, signed: an income adds, a transfer is net-zero (it moves money
 * between the reader's own accounts), anything else takes away. The magnitude is the row's
 * absolute amount, as `summarizeMovements` reads it.
 */
export function signedMovementAmount(expense: Pick<Expense, 'type' | 'amount'>): number {
  if (expense.type === 'transfer') return 0;
  const magnitude = Math.abs(expense.amount);
  return expense.type === 'income' ? magnitude : -magnitude;
}

/** The net of a list of rows: what the day (or the table) adds up to. */
export function sumSignedMovements(expenses: ReadonlyArray<Pick<Expense, 'type' | 'amount'>>): number {
  return expenses.reduce((total, expense) => total + signedMovementAmount(expense), 0);
}

/**
 * The rows dated after today, apart from the ones that happened, each list keeping the order it
 * came in. A row dated today is never upcoming (`isScheduledRow`: by Italian calendar day).
 */
export function splitUpcoming<T extends Expense>(expenses: ReadonlyArray<T>, now: Date): { upcoming: T[]; happened: T[] } {
  const upcoming: T[] = [];
  const happened: T[] = [];
  for (const expense of expenses) (isScheduledRow(expense, now) ? upcoming : happened).push(expense);
  return { upcoming, happened };
}

/**
 * The group's total: what leaves and what comes in, apart — «−94,40 € · +3.100,00 €». A transfer
 * is neither. Only the side that has rows is printed; with none of either, an empty string.
 */
export function describeUpcomingTotal(expenses: ReadonlyArray<Pick<Expense, 'type' | 'amount'>>): string {
  let out = 0;
  let incoming = 0;
  for (const expense of expenses) {
    const signed = signedMovementAmount(expense);
    if (signed < 0) out += signed;
    else incoming += signed;
  }
  const parts: string[] = [];
  if (out !== 0) parts.push(formatSignedEuro(out, false));
  if (incoming !== 0) parts.push(formatSignedEuro(incoming, false));
  return parts.join(' · ');
}

/** «−35,03 €», «+120,00 €» — a day's net; a day of transfers only is «0,00 €». */
export function describeDayTotal(expenses: ReadonlyArray<Pick<Expense, 'type' | 'amount'>>): string {
  return formatSignedEuro(sumSignedMovements(expenses), false);
}
