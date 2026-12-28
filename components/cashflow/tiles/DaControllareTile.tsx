'use client';

import { Bell, Target } from 'lucide-react';
import type { PlanReminder } from '@/lib/utils/budgetPlanReminder';
import { describeSetAsideRow } from '@/lib/utils/judgedMonth';
import { cn } from '@/lib/utils';
import type { Ref } from 'react';
import { Tile } from '@/components/ui/tile';
import { ExpenseAmount, CategorySquare } from '@/components/cashflow/tiles/expenseRowParts';
import {
  describeDebitCheckSubtitle,
  describeDebitCheckTitle,
  describePaymentCheckTitle,
  describeReminderReading,
  describeRenewLabel,
  describeSeriesEndSubtitle,
  describeSeriesEndTitle,
  reminderName,
  type SeriesEnd,
} from '@/lib/utils/recurringReminders';
import { ALL_ARRIVED_MIN_ROWS } from '@/lib/constants/recurringReminders';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import type { Expense } from '@/types/expenses';

/** The row's two outlined buttons (D-PR7): no filled one, the second in the muted tone. */
const ACTION_CLASS =
  'inline-flex items-center justify-center rounded-full border border-border bg-card px-3 text-xs font-medium whitespace-nowrap transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 h-11 desktop:h-8 [@media(pointer:fine)]:h-8 max-desktop:flex-1';

interface DaControllareTileProps {
  /** Single rows asking «hai pagato?» (doc/impegni-da-pagare § 9.2), shown first. */
  payments: Expense[];
  /** Series rows asking «è arrivato?». */
  checks: Expense[];
  ends: SeriesEnd[];
  /** January without a plan for the year (D-PB30): the last row. */
  plan: PlanReminder | null;
  /** The button of the plan's row, for the window to give the focus back to. */
  planButtonRef: Ref<HTMLButtonElement>;
  onOpenPlan: () => void;
  todayIso: string;
  /** Category id → icon name, for the square beside each row. */
  categoryIcons: ReadonlyMap<string, string | undefined>;
  accountNames: ReadonlyMap<string, string>;
  /** The demo: the buttons are off (D-PR8). */
  disabled: boolean;
  onOpenExpense: (expense: Expense) => void;
  onOpenRenewal: (end: SeriesEnd) => void;
  onArrived: (expense: Expense) => void;
  onAllArrived: (expenses: Expense[]) => void;
  onPaid: (expense: Expense) => void;
  onNotYet: (expense: Expense) => void;
  onMissing: (expense: Expense) => void;
  onRenew: (end: SeriesEnd) => void;
  onLetEnd: (end: SeriesEnd) => void;
}

function longDay(expense: Expense): string {
  const [year, month, day] = getItalyDateIso(expense.date).split('-').map(Number);
  const months = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
  return `${day} ${months[month - 1]} ${year}`;
}

interface Answer {
  label: string;
  /** The accessible name: it starts with the label and names the row. */
  name: string;
  onClick: (expense: Expense) => void;
}

interface QuestionRowProps {
  expense: Expense;
  title: string;
  todayIso: string;
  accountName: string | undefined;
  icon: string | undefined;
  disabled: boolean;
  onOpen: (expense: Expense) => void;
  yes: Answer;
  no: Answer;
}

/** A dated row with a question and its two answers: the row opens it, the buttons sit beside it. */
function QuestionRow({ expense, title, todayIso, accountName, icon, disabled, onOpen, yes, no }: Readonly<QuestionRowProps>) {
  const disabledTitle = disabled ? 'Non disponibile nella demo' : undefined;
  // «accantonata a dicembre» on a payment to confirm; a recurring debit never is.
  const setAside = describeSetAsideRow(expense, todayIso);
  const subtitle = (options: { accountName?: string; compact?: boolean }) => [describeDebitCheckSubtitle(expense, todayIso, options), setAside].filter(Boolean).join(' · ');
  return (
    <li data-row="" data-reminder-id={expense.id} className="flex flex-col gap-2 py-2.5 desktop:flex-row desktop:items-center desktop:gap-4">
      <button
        type="button"
        onClick={() => onOpen(expense)}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <CategorySquare icon={icon} />
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-medium leading-snug text-foreground">{title}</span>
          <span className="hidden text-xs text-muted-foreground desktop:block">
            {subtitle({ accountName })}
          </span>
          <span className="block text-xs text-muted-foreground desktop:hidden">
            {subtitle({ compact: true })}
          </span>
        </span>
        <ExpenseAmount value={expense.amount} />
      </button>
      <div className="flex gap-2 max-desktop:w-full">
        <button type="button" className={ACTION_CLASS} disabled={disabled} title={disabledTitle} aria-label={yes.name} onClick={() => yes.onClick(expense)}>
          {yes.label}
        </button>
        <button
          type="button"
          className={cn(ACTION_CLASS, 'text-muted-foreground')}
          disabled={disabled}
          title={disabledTitle}
          aria-label={no.name}
          onClick={() => no.onClick(expense)}
        >
          {no.label}
        </button>
      </div>
    </li>
  );
}

/**
 * «Da controllare» (doc/promemoria-ricorrenze § 5.8, § 6; doc/impegni-da-pagare § 9.2): the single
 * expenses come to their day, the debits of recurring series and
 * instalments that were due and nobody has answered, and the recurring series close to their end.
 * Neutral by decision (D-PR7): the tile's own surface, muted bell and words, two outlined buttons per
 * row and no filled one. A row is a button that opens the row (or the renewal with changes); the two
 * answers sit beside it, never inside it.
 */
export function DaControllareTile({
  payments,
  checks,
  ends,
  plan,
  planButtonRef,
  onOpenPlan,
  todayIso,
  categoryIcons,
  accountNames,
  disabled,
  onOpenExpense,
  onOpenRenewal,
  onArrived,
  onAllArrived,
  onPaid,
  onNotYet,
  onMissing,
  onRenew,
  onLetEnd,
}: DaControllareTileProps) {
  const total = payments.length + checks.length + ends.length + (plan ? 1 : 0);
  if (total === 0) return null;
  const reading = describeReminderReading(checks, ends, todayIso, payments, plan?.year ?? null);
  const disabledTitle = disabled ? 'Non disponibile nella demo' : undefined;

  return (
    <Tile
      eyebrow="Da controllare"
      beside={<Bell className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />}
      aside={`${total} ${total === 1 ? 'voce' : 'voci'}`}
      reading={reading ? [{ text: reading }] : null}
    >
      <ul className="mt-3 divide-y divide-border/60" data-reminders="">
        {payments.map((expense) => {
          const name = reminderName(expense);
          return (
            <QuestionRow
              key={expense.id}
              expense={expense}
              title={describePaymentCheckTitle(expense)}
              todayIso={todayIso}
              accountName={expense.linkedCashAssetId ? accountNames.get(expense.linkedCashAssetId) : undefined}
              icon={categoryIcons.get(expense.categoryId)}
              disabled={disabled}
              onOpen={onOpenExpense}
              yes={{ label: 'Sì, pagato', name: `Sì, pagato ${name} del ${longDay(expense)}`, onClick: onPaid }}
              no={{ label: 'Non ancora', name: `Non ancora: ${name} del ${longDay(expense)}`, onClick: onNotYet }}
            />
          );
        })}
        {checks.map((expense) => {
          const name = reminderName(expense);
          return (
            <QuestionRow
              key={expense.id}
              expense={expense}
              title={describeDebitCheckTitle(expense)}
              todayIso={todayIso}
              accountName={expense.linkedCashAssetId ? accountNames.get(expense.linkedCashAssetId) : undefined}
              icon={categoryIcons.get(expense.categoryId)}
              disabled={disabled}
              onOpen={onOpenExpense}
              yes={{
                label: 'È arrivato',
                name: `${expense.isInstallment ? 'È arrivata' : 'È arrivato'} ${name} del ${longDay(expense)}`,
                onClick: onArrived,
              }}
              no={{ label: 'Non è arrivato', name: `Non è arrivato: elimina ${name} del ${longDay(expense)}`, onClick: onMissing }}
            />
          );
        })}
        {checks.length >= ALL_ARRIVED_MIN_ROWS && (
          <li className="py-2.5" data-row="">
            <button
              type="button"
              className={cn(ACTION_CLASS, 'max-desktop:w-full max-desktop:flex-none')}
              disabled={disabled}
              title={disabledTitle}
              onClick={() => onAllArrived(checks)}
            >
              Sono tutti arrivati
            </button>
          </li>
        )}
        {ends.map((end) => {
          const label = describeRenewLabel(end);
          return (
            <li key={end.parentId} data-row="" data-reminder-id={end.parentId} className="flex flex-col gap-2 py-2.5 desktop:flex-row desktop:items-center desktop:gap-4">
              <button
                type="button"
                onClick={() => onOpenRenewal(end)}
                disabled={disabled || end.term === null}
                title={disabledTitle}
                className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <CategorySquare icon={categoryIcons.get(end.last.categoryId)} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-medium leading-snug text-foreground">{describeSeriesEndTitle(end, todayIso)}</span>
                  <span className="hidden text-xs text-muted-foreground desktop:block">{describeSeriesEndSubtitle(end)}</span>
                  <span className="block text-xs text-muted-foreground desktop:hidden">{describeSeriesEndSubtitle(end, { compact: true })}</span>
                </span>
              </button>
              <div className="flex gap-2 max-desktop:w-full">
                {label && (
                  <button type="button" className={ACTION_CLASS} disabled={disabled} title={disabledTitle} onClick={() => onRenew(end)}>
                    {label}
                  </button>
                )}
                <button
                  type="button"
                  className={cn(ACTION_CLASS, 'text-muted-foreground')}
                  disabled={disabled}
                  title={disabledTitle}
                  aria-label={`Lascia finire ${reminderName(end.last)}`}
                  onClick={() => onLetEnd(end)}
                >
                  Lascia finire
                </button>
              </div>
            </li>
          );
        })}
        {plan && (
          <li data-row="" data-reminder-id="piano-budget" className="flex flex-col gap-2 py-2.5 desktop:flex-row desktop:items-center desktop:gap-4">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-muted">
                <Target className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              </div>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-medium leading-snug text-foreground">Piano dei budget {plan.year}</span>
                {plan.subtitle && <span className="block text-xs text-muted-foreground">{plan.subtitle}</span>}
              </span>
            </div>
            <div className="flex gap-2 max-desktop:w-full">
              <button
                type="button"
                ref={planButtonRef}
                className={ACTION_CLASS}
                disabled={disabled}
                title={disabledTitle}
                onClick={onOpenPlan}
              >
                Apri il piano
              </button>
            </div>
          </li>
        )}
      </ul>
    </Tile>
  );
}
