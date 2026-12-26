/**
 * «Impegni da pagare» (doc/impegni-da-pagare/README.md §§ 5.1, 5.2): the single expenses already decided
 * and not yet paid, and the words about them. Pure; days are Italian calendar days.
 *
 * Today every row has a certain day (IM2 adds `expectedFrom`, a month or a period without one).
 */
import type { Expense } from '@/types/expenses';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import { isSeriesRow } from '@/lib/utils/recurringReminders';
import { rowSubtitle } from '@/lib/utils/expenseRowSubtitle';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { MONTH_NAMES } from '@/lib/constants/months';
import type { Narrative, NarrativeSegment } from '@/lib/utils/narrative';

/** Rows the tile shows before «Mostra le altre N». */
export const COMMITMENTS_PREVIEW_ROWS = 5;

/** Beyond this many months the reading names the first expense instead of every month. */
const MAX_LISTED_MONTHS = 3;

const prose = (text: string): NarrativeSegment => ({ text });
const figure = (text: string): NarrativeSegment => ({ text, mono: true });
const euro = (value: number) => cachedFormatCurrencyEUR(value, true);

function parseIso(iso: string): { year: number; month: number; day: number } {
  const [year, month, day] = iso.split('-').map(Number);
  return { year, month, day };
}

const monthName = (month: number) => MONTH_NAMES[month - 1].toLowerCase();

/**
 * An expense (not an income nor a transfer), single (no series), not a fee row (the fee follows its own
 * row) and dated after today. A row «Fuori dal budget» stays: it is money to pay all the same.
 */
function isCommitment(row: Expense, todayIso: string): boolean {
  if (!(row.amount < 0) || row.type === 'income' || row.type === 'transfer') return false;
  if (isSeriesRow(row) || row.feeOfTransferId || row.feeOfTradeId) return false;
  return getItalyDateIso(row.date) > todayIso;
}

/** The commitments, in the order the money has to be there (D-IM7): by day, then the larger first, then `id`. */
export function selectCommitments(rows: readonly Expense[], todayIso: string): Expense[] {
  return rows
    .filter((row) => isCommitment(row, todayIso))
    .sort(
      (a, b) =>
        getItalyDateIso(a.date).localeCompare(getItalyDateIso(b.date)) ||
        Math.abs(b.amount) - Math.abs(a.amount) ||
        a.id.localeCompare(b.id),
    );
}

export function totalCommitments(rows: readonly Expense[]): number {
  return rows.reduce((sum, row) => sum + Math.abs(row.amount), 0);
}

/** What is promised AFTER the running month: this month's rows are already inside the ceiling (§ 5.2). */
export function totalBeyondMonth(rows: readonly Expense[], todayIso: string): number {
  const month = todayIso.slice(0, 7);
  return totalCommitments(rows.filter((row) => getItalyDateIso(row.date).slice(0, 7) > month));
}

/** What the closed row answers: the total, «900 €». */
export function describeCommitmentsAnswer(rows: readonly Expense[]): Narrative {
  return [figure(euro(totalCommitments(rows)))];
}

/** «a gennaio», «ad aprile»; the year only from twelve months ahead, where the name alone would mislead. */
function inMonth(monthKey: string, todayIso: string): string {
  const { year, month } = parseIso(`${monthKey}-01`);
  const today = parseIso(todayIso);
  const distance = (year - today.year) * 12 + (month - today.month);
  const name = monthName(month);
  return `${/^[aeiou]/.test(name) ? 'ad' : 'a'} ${name}${distance >= 12 ? ` ${year}` : ''}`;
}

/**
 * «Hai promesso 400 €: 100 € a gennaio e 300 € ad aprile.» Whole euros, each rounded after its own sum.
 * `rows` are `selectCommitments`' (sorted); null with none.
 */
export function describeCommitmentsReading(rows: readonly Expense[], todayIso: string): Narrative | null {
  if (rows.length === 0) return null;
  const byMonth = new Map<string, number>();
  for (const row of rows) {
    const key = getItalyDateIso(row.date).slice(0, 7);
    byMonth.set(key, (byMonth.get(key) ?? 0) + Math.abs(row.amount));
  }
  const parts = [...byMonth];
  const total = figure(euro(totalCommitments(rows)));

  if (parts.length === 1) return [prose('Hai promesso '), total, prose(` ${inMonth(parts[0][0], todayIso)}.`)];
  if (parts.length > MAX_LISTED_MONTHS) {
    return [
      prose('Hai promesso '),
      total,
      prose(` in ${rows.length} spese: la prima è ${inMonth(parts[0][0], todayIso)}, `),
      figure(euro(Math.abs(rows[0].amount))),
      prose('.'),
    ];
  }
  const listed = parts.flatMap(([key, sum], index) => [
    ...(index === 0 ? [] : [prose(index === parts.length - 1 ? ' e ' : ', ')]),
    figure(euro(sum)),
    prose(` ${inMonth(key, todayIso)}`),
  ]);
  return [prose('Hai promesso '), total, prose(': '), ...listed, prose('.')];
}

/** «15 gennaio 2027»; the year is left out when it is today's. */
function describeDay(iso: string, todayIso: string): string {
  const { year, month, day } = parseIso(iso);
  return `${day} ${monthName(month)}${year === parseIso(todayIso).year ? '' : ` ${year}`}`;
}

/**
 * A row's second line: when · category · account. The category is left out when it is already the row's
 * name; `compact` (the phone) drops the account.
 */
export function describeCommitmentSubtitle(
  row: Expense,
  todayIso: string,
  { accountName, compact = false }: { accountName?: string; compact?: boolean } = {},
): string {
  // `rowSubtitle` puts the category only on a row whose title is its note, and the account last.
  const category = rowSubtitle({ notes: row.notes, categoryName: row.categoryName }, null, true);
  return [describeDay(getItalyDateIso(row.date), todayIso), category, compact ? null : accountName?.trim()]
    .filter(Boolean)
    .join(' · ');
}

/** «Mostra l'altra» / «Mostra le altre 3», or null when every row is already on screen. */
export function describeShowMore(total: number): string | null {
  const hidden = total - COMMITMENTS_PREVIEW_ROWS;
  if (hidden <= 0) return null;
  return hidden === 1 ? "Mostra l'altra" : `Mostra le altre ${hidden}`;
}
