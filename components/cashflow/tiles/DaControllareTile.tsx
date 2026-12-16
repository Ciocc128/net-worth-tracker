'use client';

import { Suspense, useState } from 'react';
import { Bell } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Tile } from '@/components/ui/tile';
import { LAZY_CATEGORY_ICONS } from '@/components/expenses/IconPickerPopover';
import { cachedFormatCurrencyEUR, splitEuroCents } from '@/lib/utils/formatters';
import {
  describeDebitCheckSubtitle,
  describeDebitCheckTitle,
  describeReminderReading,
  describeRenewLabel,
  describeSeriesEndSubtitle,
  describeSeriesEndTitle,
  reminderName,
  type SeriesEnd,
} from '@/lib/utils/recurringReminders';
import { ALL_ARRIVED_MIN_ROWS, REMINDER_VISIBLE_ROWS } from '@/lib/constants/recurringReminders';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import type { Expense } from '@/types/expenses';

/** The row's two outlined buttons (D-PR7): no filled one, the second in the muted tone. */
const ACTION_CLASS =
  'inline-flex items-center justify-center rounded-full border border-border bg-card px-3 text-xs font-medium whitespace-nowrap transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 h-11 desktop:h-8 [@media(pointer:fine)]:h-8 max-desktop:flex-1';

interface DaControllareTileProps {
  checks: Expense[];
  ends: SeriesEnd[];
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
  onMissing: (expense: Expense) => void;
  onRenew: (end: SeriesEnd) => void;
  onLetEnd: (end: SeriesEnd) => void;
}

function longDay(expense: Expense): string {
  const [year, month, day] = getItalyDateIso(expense.date).split('-').map(Number);
  const months = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
  return `${day} ${months[month - 1]} ${year}`;
}

function CategorySquare({ icon }: { icon: string | undefined }) {
  const Icon = icon ? LAZY_CATEGORY_ICONS[icon] : undefined;
  return (
    <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-muted" data-movement-icon="">
      {Icon ? (
        <Suspense fallback={<span className="h-2 w-2 rounded-full bg-muted-foreground" />}>
          <Icon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        </Suspense>
      ) : (
        <span className="h-2 w-2 rounded-full bg-muted-foreground" />
      )}
    </div>
  );
}

function Amount({ value }: { value: number }) {
  const { whole, cents } = splitEuroCents(`−${cachedFormatCurrencyEUR(Math.abs(value))}`);
  return (
    <span className="shrink-0 font-mono text-[15px] font-medium tabular-nums text-foreground">
      {whole}
      {cents && <span className="text-[11px] text-muted-foreground">{cents}</span>}
    </span>
  );
}

/**
 * «Da controllare» (doc/promemoria-ricorrenze § 5.8, § 6): the debits of recurring series and
 * instalments that were due and nobody has answered, and the recurring series close to their end.
 * Neutral by decision (D-PR7): the tile's own surface, muted bell and words, two outlined buttons per
 * row and no filled one. A row is a button that opens the row (or the renewal with changes); the two
 * answers sit beside it, never inside it.
 */
export function DaControllareTile({
  checks,
  ends,
  todayIso,
  categoryIcons,
  accountNames,
  disabled,
  onOpenExpense,
  onOpenRenewal,
  onArrived,
  onAllArrived,
  onMissing,
  onRenew,
  onLetEnd,
}: DaControllareTileProps) {
  const [expanded, setExpanded] = useState(false);
  const total = checks.length + ends.length;
  if (total === 0) return null;
  // Closed, the tile shows the first REMINDER_VISIBLE_ROWS rows (checks first, then series ends):
  // eleven rows would fill a phone's first screen. «Sono tutti arrivati» still answers every check.
  const hidden = expanded ? 0 : Math.max(0, total - REMINDER_VISIBLE_ROWS);
  const shownChecks = hidden ? checks.slice(0, REMINDER_VISIBLE_ROWS) : checks;
  const shownEnds = hidden ? ends.slice(0, Math.max(0, REMINDER_VISIBLE_ROWS - checks.length)) : ends;
  const reading = describeReminderReading(checks, ends, todayIso);
  const disabledTitle = disabled ? 'Non disponibile nella demo' : undefined;

  return (
    <Tile
      eyebrow="Da controllare"
      beside={<Bell className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />}
      aside={`${total} ${total === 1 ? 'voce' : 'voci'}`}
      reading={reading ? [{ text: reading }] : null}
    >
      <ul className="mt-3 divide-y divide-border/60" data-reminders="">
        {shownChecks.map((expense) => {
          const title = describeDebitCheckTitle(expense);
          const accountName = expense.linkedCashAssetId ? accountNames.get(expense.linkedCashAssetId) : undefined;
          const subtitle = describeDebitCheckSubtitle(expense, todayIso, { accountName });
          const compactSubtitle = describeDebitCheckSubtitle(expense, todayIso, { compact: true });
          const name = reminderName(expense);
          return (
            <li key={expense.id} data-row="" data-reminder-id={expense.id} className="flex flex-col gap-2 py-2.5 desktop:flex-row desktop:items-center desktop:gap-4">
              <button
                type="button"
                onClick={() => onOpenExpense(expense)}
                className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <CategorySquare icon={categoryIcons.get(expense.categoryId)} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-medium leading-snug text-foreground">{title}</span>
                  <span className="hidden text-xs text-muted-foreground desktop:block">{subtitle}</span>
                  <span className="block text-xs text-muted-foreground desktop:hidden">{compactSubtitle}</span>
                </span>
                <Amount value={expense.amount} />
              </button>
              <div className="flex gap-2 max-desktop:w-full">
                <button
                  type="button"
                  className={ACTION_CLASS}
                  disabled={disabled}
                  title={disabledTitle}
                  aria-label={`${expense.isInstallment ? 'È arrivata' : 'È arrivato'} ${name} del ${longDay(expense)}`}
                  onClick={() => onArrived(expense)}
                >
                  È arrivato
                </button>
                <button
                  type="button"
                  className={cn(ACTION_CLASS, 'text-muted-foreground')}
                  disabled={disabled}
                  title={disabledTitle}
                  aria-label={`Non è arrivato: elimina ${name} del ${longDay(expense)}`}
                  onClick={() => onMissing(expense)}
                >
                  Non è arrivato
                </button>
              </div>
            </li>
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
        {shownEnds.map((end) => {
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
        {total > REMINDER_VISIBLE_ROWS && (
          <li className="py-2.5" data-row="">
            <button
              type="button"
              className={cn(ACTION_CLASS, 'text-muted-foreground max-desktop:w-full max-desktop:flex-none')}
              aria-expanded={expanded}
              onClick={() => setExpanded((open) => !open)}
            >
              {expanded ? 'Mostra meno' : `Mostra le altre ${total - REMINDER_VISIBLE_ROWS}`}
            </button>
          </li>
        )}
      </ul>
    </Tile>
  );
}
