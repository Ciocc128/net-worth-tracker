/**
 * The payslip's salary in Cashflow — the pure side (doc/buste-paga/README.md § 21.6, DB3, D-BP70…D-BP75).
 *
 * Which income row of the month a payslip updates (C-R2), what it writes there (C-R3) and the sentences the review and the
 * detail say about it. No Firebase, no React: the service (`lib/services/payslipIncome.ts`) writes, the dialogs show.
 *
 * Rows: the account's rows from the payslip's month to its value date's month (`payslipRowsWindow`). Amounts are compared in
 * cents, dates by their Italian day.
 */
import { fromZonedTime } from 'date-fns-tz';
import { ITALY_TIMEZONE, getItalyDateIso } from '@/lib/utils/dateHelpers';
import { analisiMonthWindow, type ExpenseWindow } from '@/lib/utils/expenseWindows';
import { formatCurrency } from '@/lib/utils/formatters';
import { MONTH_NAMES } from '@/lib/payslips/payslipNarrative';
import type { Expense } from '@/types/expenses';
import type { PayslipCashflowIncome, PayslipSettings } from '@/types/payslip';

/** What of a payslip the match reads. `id` is absent in the review (the payslip is not saved yet). */
export interface PayslipIncomeSource {
  id?: string;
  employerId: string;
  period: string; // 'YYYY-MM'
  sequence: number;
  valueDate?: string;
  linkedExpenseId?: string;
  /** The row of the payslip a «Sostituisci» replaces: still its candidate once the delete has unlinked it. Never preferred. */
  replacedExpenseId?: string;
  totals: { netPay: number };
}

export type IncomeMatch =
  /** No link for the employer, or a supplementary payslip (§ 21.3): nothing shows. */
  | { kind: 'none' }
  /** Net pay 0 (incapienza, C-R3): nothing is written. */
  | { kind: 'skip' }
  | { kind: 'update'; row: Expense }
  /** No row in the month (D-BP75): the app offers to create it. */
  | { kind: 'create' }
  /** Two or more rows: the person picks one (C-R2). */
  | { kind: 'choose'; rows: Expense[] };

/**
 * The rows the payslips name by id (the pointed one, the replaced one) that the window does not hold: they are read one by one,
 * wherever they are by now. A window alone cannot promise them: the value date may be far, or the row moved by hand.
 */
export function missingRowIds(payslip: Pick<PayslipIncomeSource, 'linkedExpenseId' | 'replacedExpenseId'>, rows: readonly Expense[]): string[] {
  const ids = [payslip.linkedExpenseId, payslip.replacedExpenseId].filter((id): id is string => !!id);
  return [...new Set(ids)].filter((id) => !rows.some((row) => row.id === id));
}

/** The row a «Sostituisci» has unlinked, with the payslip it was: it means nothing for another employer or month. */
export interface FreedIncomeRow {
  expenseId: string;
  employerId: string;
  period: string;
}

export function freedRowFor(freed: FreedIncomeRow | undefined, employerId: string, period: string | undefined): string | undefined {
  return freed && freed.employerId === employerId && freed.period === period ? freed.expenseId : undefined;
}

/** What a save does to Cashflow. Creating is a decision of its own, never the fallback of a row that is not known. */
export type IncomeWrite = { kind: 'update'; row: Expense } | { kind: 'create' };

/** The write the match stands for, or null while there is nothing to write: no link, a net of 0, a row still to be picked. */
export function incomeWriteOf(match: IncomeMatch, chosenId: string | null): IncomeWrite | null {
  if (match.kind === 'update' || match.kind === 'create') return match;
  const chosen = match.kind === 'choose' ? match.rows.find((row) => row.id === chosenId) : undefined;
  return chosen ? { kind: 'update', row: chosen } : null;
}

export const toCents = (euros: number): number => Math.round(euros * 100);

/** The employer's link, if any (C-R1). */
export function incomeLinkOf(settings: PayslipSettings | null | undefined, employerId: string): PayslipCashflowIncome | undefined {
  const link = settings?.employers?.find((e) => e.id === employerId)?.cashflowIncome;
  return link?.categoryId ? link : undefined;
}

/**
 * The window of the read of a payslip's rows: a month either side of its own, further when the value date is. The row is written
 * ON the value date (C-R3), and keeps that date when a later payslip has none or another one (a «Sostituisci»): read from the
 * payslip's month alone, a salary paid the month after would be out of sight and created twice.
 */
export function payslipRowsWindow(payslip: Pick<PayslipIncomeSource, 'period' | 'valueDate'>): ExpenseWindow {
  const month = (iso: string, shift = 0) => {
    const [y, m] = iso.split('-').map(Number);
    const moved = new Date(Date.UTC(y, m - 1 + shift, 1));
    return analisiMonthWindow(moved.getUTCFullYear(), moved.getUTCMonth() + 1);
  };
  const before = month(payslip.period, -1).from;
  const after = month(payslip.period, 1).to;
  const paid = payslip.valueDate ? month(payslip.valueDate) : null;
  return { from: paid && paid.from < before ? paid.from : before, to: paid && paid.to > after ? paid.to : after };
}

/** 'YYYY-MM' of a row, by its Italian day. */
const rowPeriod = (date: Date): string => getItalyDateIso(date).slice(0, 7);

/**
 * C-R2: the income rows of the linked category (and sub-category, when written), without the ones another payslip has written.
 * `freePayslipIds` are payslips about to go (the one a «Sostituisci» replaces): their rows are free. A row counts when it is in
 * the payslip's month, when this payslip (or a replaced one) wrote it, or when it is dated on the value date. A row this payslip
 * points at or wrote wins over the others; a replaced payslip's row is only one candidate more, so with another beside it the
 * person picks.
 */
export function matchIncomeRow(
  rows: readonly Expense[],
  link: PayslipCashflowIncome | undefined,
  payslip: PayslipIncomeSource,
  freePayslipIds: readonly string[] = [],
): IncomeMatch {
  if (!link || payslip.sequence > 1) return { kind: 'none' };
  if (toCents(payslip.totals.netPay) <= 0) return { kind: 'skip' };
  const wrote = (row: Expense) => !!row.linkedPayslipId && (row.linkedPayslipId === payslip.id || freePayslipIds.includes(row.linkedPayslipId));
  const candidates = rows
    .filter((row) => row.type === 'income' && row.categoryId === link.categoryId)
    .filter((row) => !link.subCategoryId || row.subCategoryId === link.subCategoryId)
    .filter((row) => !row.linkedPayslipId || wrote(row))
    .filter(
      (row) =>
        rowPeriod(row.date) === payslip.period ||
        row.id === payslip.linkedExpenseId ||
        row.id === payslip.replacedExpenseId ||
        wrote(row) ||
        getItalyDateIso(row.date) === payslip.valueDate,
    )
    .sort((a, b) => a.date.getTime() - b.date.getTime());
  const own = candidates.find((row) => row.id === payslip.linkedExpenseId) ?? candidates.find((row) => !!payslip.id && row.linkedPayslipId === payslip.id);
  if (own) return { kind: 'update', row: own };
  if (candidates.length === 0) return { kind: 'create' };
  if (candidates.length === 1) return { kind: 'update', row: candidates[0] };
  return { kind: 'choose', rows: candidates };
}

/** An ISO day as an instant: noon of that Italian day, as the rest of the app stores a picked date. */
export function italianNoon(isoDay: string): Date {
  return fromZonedTime(`${isoDay}T12:00:00.000`, ITALY_TIMEZONE);
}

/** The last day of the payslip's month, for a new row of a payslip without a value date. */
function endOfPeriod(period: string): string {
  const [y, m] = period.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${period}-${String(last).padStart(2, '0')}`;
}

export interface IncomeTarget {
  amount: number;
  date: Date;
  cashAssetId?: string;
}

/**
 * C-R3 (D-BP72, D-BP73): the net pay, on the value date; without one, the row keeps its date (a new row takes the month's last
 * day). The account is the row's own; a new row takes the link's.
 */
export function incomeTarget(payslip: PayslipIncomeSource, link: PayslipCashflowIncome, row?: Pick<Expense, 'date' | 'linkedCashAssetId'>): IncomeTarget {
  const date = payslip.valueDate ? italianNoon(payslip.valueDate) : row ? row.date : italianNoon(endOfPeriod(payslip.period));
  return { amount: toCents(payslip.totals.netPay) / 100, date, cashAssetId: row ? row.linkedCashAssetId : link.cashAssetId };
}

/** Whether the row already says what the payslip says: the same cents on the same Italian day. */
export function incomeMatchesTarget(row: Pick<Expense, 'amount' | 'date'>, target: IncomeTarget): boolean {
  return toCents(Math.abs(row.amount)) === toCents(target.amount) && getItalyDateIso(row.date) === getItalyDateIso(target.date);
}

const monthName = (period: string): string => MONTH_NAMES[Number(period.slice(5, 7)) - 1] ?? period;

/** '27/11' */
export function dayMonth(date: Date): string {
  const iso = getItalyDateIso(date);
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

/** The review's checkbox (C-R4), or the sentence in its place. */
export function describeIncomeAction(match: IncomeMatch, period: string): string {
  const month = monthName(period);
  switch (match.kind) {
    case 'create':
      return `Crea l’entrata di ${month} in Cashflow`;
    case 'choose':
      return `Aggiorna un’entrata di ${month} in Cashflow`;
    case 'skip':
      return `Netto 0,00 €: l’entrata di ${month} resta com’è.`;
    default:
      return `Aggiorna l’entrata di ${month} in Cashflow`;
  }
}

/** The detail's sentence on a saved payslip (C-R4): it matches, or what differs. */
export function describeIncomeState(row: Pick<Expense, 'amount' | 'date'>, target: IncomeTarget, period: string): { same: boolean; text: string } {
  const month = monthName(period);
  if (incomeMatchesTarget(row, target)) return { same: true, text: `L’entrata di ${month} coincide con il cedolino.` };
  const rowDay = dayMonth(row.date);
  const targetDay = dayMonth(target.date);
  const was = formatCurrency(Math.abs(row.amount));
  const now = formatCurrency(target.amount);
  return {
    same: false,
    text: rowDay === targetDay ? `L’entrata dice ${was}, il cedolino ${now}.` : `L’entrata dice ${was} il ${rowDay}, il cedolino ${now} il ${targetDay}.`,
  };
}

/**
 * C-R6: the expense dialog's line on a row a payslip wrote. The payslip itself is private to who uploaded it (the co-owner
 * cannot read it), so the month is the row's own: the payslip writes its month's row.
 */
export function describeLinkedPayslip(row: Pick<Expense, 'date' | 'linkedPayslipId'>): string | null {
  if (!row.linkedPayslipId) return null;
  const iso = getItalyDateIso(row.date);
  return `Aggiornata dal cedolino di ${MONTH_NAMES[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}.`;
}
