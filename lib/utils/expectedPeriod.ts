/**
 * A spending row whose day is not known yet (doc/impegni-da-pagare/README.md §§ 5.3–5.5, D-IM6…D-IM9).
 *
 * `expectedFrom` is the first month it can happen; `date` holds the LAST day of the last one, so every total
 * reads the row with no exception. That day is a technical value: no surface prints it (§ 5.5), they call
 * `describeExpenseWhen` instead. Pure; days are Italian calendar days, months are «YYYY-MM».
 */
import type { Expense, ExpenseType } from '@/types/expenses';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import { getExpenseDate } from '@/lib/utils/expenseHelpers';
import { MONTH_NAMES } from '@/lib/constants/months';

/** How far ahead «Entro» can go: the window the list reads ends there (`reminderWindow`). */
export const EXPECTED_MONTHS_AHEAD = 13;

/** Only a spending row can lack its day: a debt, an income and a transfer keep theirs (§ 5.4). */
export function canLackDay(type: ExpenseType): boolean {
  return type === 'fixed' || type === 'variable';
}

/**
 * The ONE test of «this row has no certain day». The type is part of it: a category moved to debt or income
 * rewrites its rows' type and leaves the field behind.
 */
export function hasNoDay(expense: Pick<Expense, 'expectedFrom' | 'type'>): boolean {
  return !!expense.expectedFrom && canLackDay(expense.type);
}

export const monthKeyOf = (iso: string): string => iso.slice(0, 7);

export function addMonthKey(monthKey: string, months: number): string {
  const [year, month] = monthKey.split('-').map(Number);
  const index = year * 12 + (month - 1) + months;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** The last month the row can happen in: the month of its technical date. */
export function untilMonthOf(expense: Pick<Expense, 'date'>): string {
  return monthKeyOf(getItalyDateIso(getExpenseDate(expense.date)));
}

/**
 * The technical date of a period: the last day of «Entro», at 10:00 UTC. The list takes the Italian day of it,
 * the period filters and the CSV the device's: this hour is that same day for both from UTC-10 to UTC+13.
 */
export function lastDayOfMonth(monthKey: string): Date {
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(Date.UTC(year, month, 0, 10));
}

/**
 * A day picked as «YYYY-MM-DD» as a Date, at 10:00 UTC like `lastDayOfMonth`: the same Italian day on any device
 * from UTC-10 to UTC+13. Local midnight in Tokyo is still the day before in Italy, and the row would count as due.
 */
export function dayOfItalianDate(iso: string): Date {
  return new Date(`${iso}T10:00:00Z`);
}

export interface ExpectedPeriod {
  from: string;
  until: string;
}

/** What opens under «Non so il giorno»: the written date's month if it is still to come, otherwise the next one. */
export function initialExpectedPeriod(dateIso: string | null, todayIso: string): ExpectedPeriod {
  const current = monthKeyOf(todayIso);
  const written = dateIso && dateIso > todayIso ? monthKeyOf(dateIso) : addMonthKey(current, 1);
  const max = addMonthKey(current, EXPECTED_MONTHS_AHEAD);
  const month = written > max ? max : written;
  return { from: month, until: month };
}

/**
 * Why a period cannot be saved, per field, or nothing (§ 5.3). `savedFrom` is the month the row already
 * carries: once it is past it stays acceptable, while «Entro» has to be valid again.
 */
export function expectedPeriodProblems(
  period: Partial<ExpectedPeriod>,
  todayIso: string,
  savedFrom?: string,
): { path: 'expectedFrom' | 'expectedUntil'; message: string }[] {
  const current = monthKeyOf(todayIso);
  const { from, until } = period;
  const problems: { path: 'expectedFrom' | 'expectedUntil'; message: string }[] = [];
  if (!from) problems.push({ path: 'expectedFrom', message: 'Scegli da quale mese' });
  else if (from < current && from !== savedFrom) problems.push({ path: 'expectedFrom', message: 'Da questo mese in poi' });
  if (!until) problems.push({ path: 'expectedUntil', message: 'Scegli entro quale mese' });
  else if (until < current) problems.push({ path: 'expectedUntil', message: 'Il periodo è passato: scegli un mese da questo in poi' });
  else if (until > addMonthKey(current, EXPECTED_MONTHS_AHEAD)) problems.push({ path: 'expectedUntil', message: 'Al massimo 13 mesi avanti' });
  else if (from && until < from) problems.push({ path: 'expectedUntil', message: '«Entro» viene prima di «Da»' });
  return problems;
}

/** «aprile» from «2027-04». */
export function monthNameOf(monthKey: string): string {
  return MONTH_NAMES[Number(monthKey.slice(5, 7)) - 1].toLowerCase();
}

/** «aprile», «aprile 2027» — the year is left out when it is today's. */
export function describeMonth(monthKey: string, todayIso: string): string {
  const year = monthKey.slice(0, 4);
  return `${monthNameOf(monthKey)}${year === todayIso.slice(0, 4) ? '' : ` ${year}`}`;
}

/** «aprile 2027», «tra maggio e settembre 2027», «tra dicembre 2026 e febbraio 2027». */
export function describePeriod({ from, until }: ExpectedPeriod, todayIso: string): string {
  if (from >= until) return describeMonth(until, todayIso);
  const first = from.slice(0, 4) === until.slice(0, 4) ? monthNameOf(from) : describeMonth(from, todayIso);
  // Two different years are both written, even when one is today's.
  if (from.slice(0, 4) !== until.slice(0, 4)) {
    return `tra ${monthNameOf(from)} ${from.slice(0, 4)} e ${monthNameOf(until)} ${until.slice(0, 4)}`;
  }
  return `tra ${first} e ${describeMonth(until, todayIso)}`;
}

/** What stands where a date would, for a row with no day; null when the row has one. */
export function describeExpenseWhen(expense: Pick<Expense, 'expectedFrom' | 'type' | 'date'>, now: Date): string | null {
  if (!hasNoDay(expense)) return null;
  return describePeriod({ from: expense.expectedFrom as string, until: untilMonthOf(expense) }, getItalyDateIso(now));
}

/** The CSV's note: the row's own, plus «(aprile 2027, giorno da definire)» when its date is a technical one. */
export function describeExportNote(expense: Pick<Expense, 'notes' | 'expectedFrom' | 'type' | 'date'>, now: Date): string {
  const when = describeExpenseWhen(expense, now);
  const note = expense.notes || '';
  if (!when) return note;
  return [note, `(${when}, giorno da definire)`].filter(Boolean).join(' ');
}
