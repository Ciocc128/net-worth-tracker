/**
 * «Su quale tetto pesa?» in the expense window (doc/impegni-da-pagare/README.md § 9.4, D-IM33): one choice for a
 * single future expense, in place of the «Fuori dal budget» switch. Pure; months are «YYYY-MM».
 *
 * The form keeps the two stored fields (`excludeFromBudget`, `spendingMonth`), never both, and the choice is read
 * off them: when the choice goes away «Nessuno» is already the switch left on.
 */
import type { Expense, ExpenseType } from '@/types/expenses';
import { canLackDay, monthKeyOf, monthNameOf } from '@/lib/utils/expectedPeriod';
import { isSetAside, monthNear, type SetAsideRow } from '@/lib/utils/judgedMonth';
import { MONTH_NAMES } from '@/lib/constants/months';

export type CeilingChoice = 'payment' | 'setAside' | 'none';

export interface CeilingFields {
  excludeFromBudget: boolean;
  /** Empty when the row is not set aside. */
  spendingMonth: string;
}

/** The month the edited row is already set aside in; a field left behind on a row that no longer qualifies is none. */
export function savedSetAsideMonth(row: SetAsideRow | null | undefined): string | null {
  return row && isSetAside(row) ? (row.spendingMonth as string) : null;
}

export interface CeilingQuestion {
  /** The month the row is paid in: of its date, or the last possible one. */
  paymentMonth: string;
  /** The one month it can be set aside in: the row's own, or today's (D-IM28). */
  setAsideMonth: string;
}

export interface CeilingFormRow {
  type: ExpenseType;
  /** A series, an instalment plan, one of their rows, or a fee, which follows its row. */
  isPartOfAnother: boolean;
  /** Null while the date or «Entro» is empty. */
  paymentMonth: string | null;
  /** `savedSetAsideMonth` of the edited row. */
  savedMonth: string | null;
  /** What the form holds now. */
  spendingMonth?: string;
}

function questionOn(row: CeilingFormRow, setAsideMonth: string): CeilingQuestion | null {
  if (!canLackDay(row.type) || row.isPartOfAnother || !row.paymentMonth) return null;
  return row.paymentMonth > setAsideMonth ? { paymentMonth: row.paymentMonth, setAsideMonth } : null;
}

/**
 * The question on screen, or null when «Fuori dal budget» stays a switch. A month already pressed stays the one
 * offered even if midnight changes today's: `settleSpendingMonth` says so at the save, instead of a button that moves.
 */
export function ceilingQuestionFor(row: CeilingFormRow, todayIso: string): CeilingQuestion | null {
  return questionOn(row, row.spendingMonth || (row.savedMonth ?? monthKeyOf(todayIso)));
}

export function ceilingChoiceOf(fields: { excludeFromBudget?: boolean; spendingMonth?: string }): CeilingChoice {
  if (fields.excludeFromBudget) return 'none';
  return fields.spendingMonth ? 'setAside' : 'payment';
}

/** What a choice leaves in the form: the other choice's field is always cleared. */
export function fieldsOfChoice(choice: CeilingChoice, question: CeilingQuestion): CeilingFields {
  return { excludeFromBudget: choice === 'none', spendingMonth: choice === 'setAside' ? question.setAsideMonth : '' };
}

/**
 * What the save does with the month in the form. `stale`: the month changed between the choice and the save, so it is
 * no longer one the row can be set aside in; nothing is saved and `question` is what to show instead (null: the
 * payment month has come, and only the switch is left).
 */
export function settleSpendingMonth(
  row: CeilingFormRow,
  todayIso: string,
): { stale: false; spendingMonth: string | undefined } | { stale: true; question: CeilingQuestion | null } {
  if (!row.spendingMonth || !ceilingQuestionFor(row, todayIso)) return { stale: false, spendingMonth: undefined };
  const offered = row.savedMonth ?? monthKeyOf(todayIso);
  if (row.spendingMonth !== offered) return { stale: true, question: questionOn(row, offered) };
  return { stale: false, spendingMonth: row.spendingMonth };
}

// ─── Words ────────────────────────────────────────────────────────────────────

export const CEILING_QUESTION = 'Su quale tetto pesa?';

const capitalised = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The three buttons, in order. */
export function ceilingOptions({ paymentMonth, setAsideMonth }: CeilingQuestion, undated: boolean): { value: CeilingChoice; label: string }[] {
  return [
    { value: 'payment', label: undated ? 'Quando la paghi' : capitalised(monthNear(paymentMonth, setAsideMonth)) },
    { value: 'setAside', label: capitalised(monthNameOf(setAsideMonth)) },
    { value: 'none', label: 'Nessuno' },
  ];
}

/** «il 15 aprile», «l'8 aprile», «il 1° aprile». */
function onDay(dayIso: string): string {
  const day = Number(dayIso.slice(8, 10));
  const article = day === 8 || day === 11 ? 'l’' : 'il ';
  return `${article}${day === 1 ? '1°' : day} ${MONTH_NAMES[Number(dayIso.slice(5, 7)) - 1].toLowerCase()}`;
}

/** The line under the buttons. `accountDayIso` is the day a linked account moves, null when none does or the day is not known. */
export function describeCeilingChoice(choice: CeilingChoice, question: CeilingQuestion, accountDayIso: string | null, savedMonth: string | null = null): string {
  if (choice === 'none') return 'Non pesa sul tetto né sui budget di nessun mese.';
  const payment = monthNear(question.paymentMonth, question.setAsideMonth);
  if (choice === 'payment') return `È una spesa di ${payment}, già in programma.`;
  const account = accountDayIso ? ` Il conto si muove ${onDay(accountDayIso)}.` : '';
  // Saved in an earlier month, perhaps closed by now: nothing happens «adesso».
  const lead = savedMonth === question.setAsideMonth ? 'L’hai già accantonata' : 'La accantoni adesso';
  return `${lead}: pesa sul tetto e sui budget di ${monthNameOf(question.setAsideMonth)}, non su quelli di ${payment}.${account}`;
}

/** The refusal when the month changed between opening the window and saving. */
export function describeStaleCeilingChoice(question: CeilingQuestion | null): string {
  return question
    ? `Intanto è cominciato ${monthNameOf(question.setAsideMonth)}: controlla su quale tetto pesa e salva di nuovo.`
    : 'Intanto è cambiato mese: la spesa pesa sul mese in cui la paghi. Controlla e salva di nuovo.';
}

/**
 * Whether a fee takes its ceiling from its row (`null`: the row is gone). An income's or a transfer's keeps its own
 * «Fuori dal budget», since those rows weigh on no ceiling; any other has no choice of its own, or the two would part
 * until the row's next save.
 */
export function feeFollowsItsRow(parentType: ExpenseType | null): boolean {
  return parentType !== null && parentType !== 'transfer' && parentType !== 'income';
}

/** On a fee that follows its row, in place of the choice. */
export function describeFeeCeiling(fee: Expense): string {
  const month = savedSetAsideMonth(fee);
  if (month) return `Segue la voce a cui appartiene: pesa sul tetto di ${monthNameOf(month)}.`;
  return fee.excludeFromBudget ? 'Segue la voce a cui appartiene: non pesa su nessun tetto.' : 'Segue la voce a cui appartiene: il tetto si sceglie da lì.';
}
