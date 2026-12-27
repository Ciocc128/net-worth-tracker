/**
 * «Impegni da pagare» (doc/impegni-da-pagare/README.md §§ 5.1–5.3): the single expenses already decided
 * and not yet paid, and the words about them. A row has a day, or a month or period without one
 * (lib/utils/expectedPeriod.ts). Pure; days are Italian calendar days.
 */
import type { Expense } from '@/types/expenses';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import { isSeriesRow } from '@/lib/utils/recurringReminders';
import { rowSubtitle } from '@/lib/utils/expenseRowSubtitle';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { describeSetAsideRow, isSetAside } from '@/lib/utils/judgedMonth';
import { describeMonth, describePeriod, hasNoDay, monthKeyOf } from '@/lib/utils/expectedPeriod';
import { MONTH_NAMES } from '@/lib/constants/months';
import type { Narrative, NarrativeSegment } from '@/lib/utils/narrative';

/** Rows the tile shows before «Mostra le altre N». */
export const COMMITMENTS_PREVIEW_ROWS = 5;

/** Beyond this many parts the reading names the first expense instead of every month or period. */
const MAX_LISTED_PARTS = 3;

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
 * row), and either dated after today or with no certain day: that one stays also once its period has
 * passed, until it gets a day, moves or goes (D-IM10). A row «Fuori dal budget» stays: it is money to pay
 * all the same.
 */
function isCommitment(row: Expense, todayIso: string): boolean {
  if (!(row.amount < 0) || row.type === 'income' || row.type === 'transfer') return false;
  if (isSeriesRow(row) || row.feeOfTransferId || row.feeOfTradeId) return false;
  return hasNoDay(row) || getItalyDateIso(row.date) > todayIso;
}

/** A row with no day whose last possible month is over: the month already counts it, the list asks about it. */
export function isOverdue(row: Expense, todayIso: string): boolean {
  return hasNoDay(row) && getItalyDateIso(row.date) < todayIso;
}

/** The first month the money can be needed: the day's month, or «Da» — today's once the period has begun. */
function firstMonthOf(row: Expense, todayIso: string): string {
  if (!hasNoDay(row)) return monthKeyOf(getItalyDateIso(row.date));
  const from = row.expectedFrom as string;
  const current = monthKeyOf(todayIso);
  return from < current ? current : from;
}

/**
 * The commitments, in the order the money has to be there (D-IM7): the overdue ones first, oldest first; then
 * by first possible month — inside one, the dated rows by day, then the others by end of period. Ties: the
 * larger first, then `id`.
 */
export function selectCommitments(rows: readonly Expense[], todayIso: string): Expense[] {
  const compare = (a: Expense, b: Expense): number => {
    const overdueA = isOverdue(a, todayIso);
    const overdueB = isOverdue(b, todayIso);
    if (overdueA !== overdueB) return overdueA ? -1 : 1;
    const dayA = getItalyDateIso(a.date);
    const dayB = getItalyDateIso(b.date);
    if (!overdueA) {
      const byMonth = firstMonthOf(a, todayIso).localeCompare(firstMonthOf(b, todayIso));
      if (byMonth !== 0) return byMonth;
      if (hasNoDay(a) !== hasNoDay(b)) return hasNoDay(a) ? 1 : -1;
    }
    return dayA.localeCompare(dayB) || Math.abs(b.amount) - Math.abs(a.amount) || a.id.localeCompare(b.id);
  };
  return rows.filter((row) => isCommitment(row, todayIso)).sort(compare);
}

export function totalCommitments(rows: readonly Expense[]): number {
  return rows.reduce((sum, row) => sum + Math.abs(row.amount), 0);
}

/**
 * What is promised AFTER the running month: this month's rows are already inside the ceiling (§ 5.2), and so are the
 * ones set aside in it when there is one (`hasCeiling`, § 9.4).
 */
export function totalBeyondMonth(rows: readonly Expense[], todayIso: string, hasCeiling = false): number {
  const month = todayIso.slice(0, 7);
  const isOnCeiling = (row: Expense) => hasCeiling && isSetAside(row) && row.spendingMonth === month;
  return totalCommitments(rows.filter((row) => getItalyDateIso(row.date).slice(0, 7) > month && !isOnCeiling(row)));
}

/** What the closed row answers: the total still ahead, «900 €», or «da rivedere» with only overdue rows. */
export function describeCommitmentsAnswer(rows: readonly Expense[], todayIso: string): Narrative {
  const ahead = rows.filter((row) => !isOverdue(row, todayIso));
  return ahead.length === 0 && rows.length > 0 ? [prose('da rivedere')] : [figure(euro(totalCommitments(ahead)))];
}

/** «gennaio», with the year only from twelve months away, where the name alone would mislead. */
function nearMonth(monthKey: string, todayIso: string): string {
  const { year, month } = parseIso(`${monthKey}-01`);
  const today = parseIso(todayIso);
  const distance = (year - today.year) * 12 + (month - today.month);
  return `${monthName(month)}${Math.abs(distance) >= 12 ? ` ${year}` : ''}`;
}

/** «a gennaio», «ad aprile», «tra maggio e settembre», «entro settembre» once the period has begun. */
function whenPhrase(row: Expense, todayIso: string): string {
  const until = monthKeyOf(getItalyDateIso(row.date));
  if (hasNoDay(row)) {
    const from = row.expectedFrom as string;
    if (from <= monthKeyOf(todayIso)) return `entro ${nearMonth(until, todayIso)}`;
    if (from < until) return `tra ${nearMonth(from, todayIso)} e ${nearMonth(until, todayIso)}`;
  }
  const name = nearMonth(until, todayIso);
  return `${/^[aeiou]/.test(name) ? 'ad' : 'a'} ${name}`;
}

/** «Una spesa doveva essere entro settembre: scrivi quando l'hai pagata.», or null with none. */
function overdueSentence(rows: readonly Expense[], todayIso: string): Narrative | null {
  if (rows.length === 0) return null;
  if (rows.length === 1) {
    const month = nearMonth(monthKeyOf(getItalyDateIso(rows[0].date)), todayIso);
    return [prose(`Una spesa doveva essere entro ${month}: scrivi quando l'hai pagata.`)];
  }
  return [figure(String(rows.length)), prose(' spese dovevano essere già pagate: scrivi quando.')];
}

/**
 * «Hai promesso 400 €: 100 € a gennaio e 300 € ad aprile.» Whole euros, each rounded after its own sum.
 * The overdue rows stay out of the total (their month counts them already) and get their own sentence.
 * `rows` are `selectCommitments`' (sorted); null with none.
 */
export function describeCommitmentsReading(rows: readonly Expense[], todayIso: string): Narrative | null {
  const ahead = rows.filter((row) => !isOverdue(row, todayIso));
  const overdue = overdueSentence(rows.filter((row) => isOverdue(row, todayIso)), todayIso);
  const promised = promisedSentence(ahead, todayIso);
  if (promised && overdue) return [...promised, prose(' '), ...overdue];
  return promised ?? overdue;
}

function promisedSentence(rows: readonly Expense[], todayIso: string): Narrative | null {
  if (rows.length === 0) return null;
  // One part per wording: a month-only row and a dated one of the same month read as one.
  const byPhrase = new Map<string, number>();
  for (const row of rows) {
    const phrase = whenPhrase(row, todayIso);
    byPhrase.set(phrase, (byPhrase.get(phrase) ?? 0) + Math.abs(row.amount));
  }
  const parts = [...byPhrase];
  const total = figure(euro(totalCommitments(rows)));

  if (parts.length === 1) return [prose('Hai promesso '), total, prose(` ${parts[0][0]}.`)];
  if (parts.length > MAX_LISTED_PARTS) {
    return [
      prose('Hai promesso '),
      total,
      prose(` in ${rows.length} spese: la prima è ${parts[0][0]}, `),
      figure(euro(Math.abs(rows[0].amount))),
      prose('.'),
    ];
  }
  const listed = parts.flatMap(([phrase, sum], index) => [
    ...(index === 0 ? [] : [prose(index === parts.length - 1 ? ' e ' : ', ')]),
    figure(euro(sum)),
    prose(` ${phrase}`),
  ]);
  return [prose('Hai promesso '), total, prose(': '), ...listed, prose('.')];
}

/** «15 gennaio 2027»; the year is left out when it is today's. */
function describeDay(iso: string, todayIso: string): string {
  const { year, month, day } = parseIso(iso);
  return `${day} ${monthName(month)}${year === parseIso(todayIso).year ? '' : ` ${year}`}`;
}

/** The «when» of a row's second line; `overdue` is the one the tile tints. */
export function describeCommitmentWhen(row: Expense, todayIso: string): { text: string; overdue: boolean } {
  const iso = getItalyDateIso(row.date);
  if (!hasNoDay(row)) return { text: describeDay(iso, todayIso), overdue: false };
  const from = row.expectedFrom as string;
  const until = monthKeyOf(iso);
  const current = monthKeyOf(todayIso);
  if (isOverdue(row, todayIso)) return { text: `doveva essere entro ${describeMonth(until, todayIso)}`, overdue: true };
  if (until === current) return { text: 'entro questo mese', overdue: false };
  if (from <= current) return { text: `entro ${describeMonth(until, todayIso)}`, overdue: false };
  return { text: describePeriod({ from, until }, todayIso), overdue: false };
}

/**
 * The rest of a row's second line: the month it was set aside in · category · account. The category is left out when it is already the
 * row's name; `compact` (the phone) drops the account.
 */
export function describeCommitmentDetail(
  row: Expense,
  { accountName, compact = false, todayIso }: { accountName?: string; compact?: boolean; /** Without it the set-aside month is not said. */ todayIso?: string } = {},
): string {
  // `rowSubtitle` puts the category only on a row whose title is its note, and the account last.
  const category = rowSubtitle({ notes: row.notes, categoryName: row.categoryName }, null, true);
  const setAside = todayIso ? describeSetAsideRow(row, todayIso) : null;
  return [setAside, category, compact ? null : accountName?.trim()].filter(Boolean).join(' · ');
}

/** The whole second line: when · category · account. */
export function describeCommitmentSubtitle(
  row: Expense,
  todayIso: string,
  options: { accountName?: string; compact?: boolean } = {},
): string {
  return [describeCommitmentWhen(row, todayIso).text, describeCommitmentDetail(row, { ...options, todayIso })].filter(Boolean).join(' · ');
}

/** «Mostra l'altra» / «Mostra le altre 3», or null when every row is already on screen. */
export function describeShowMore(total: number): string | null {
  const hidden = total - COMMITMENTS_PREVIEW_ROWS;
  if (hidden <= 0) return null;
  return hidden === 1 ? "Mostra l'altra" : `Mostra le altre ${hidden}`;
}
