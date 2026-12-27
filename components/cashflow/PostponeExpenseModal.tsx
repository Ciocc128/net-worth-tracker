'use client';

/**
 * «Quando la paghi?» (doc/impegni-da-pagare/README.md § 9.2, D-IM24): what «Non ancora» opens. A new day from
 * tomorrow on, a period with no day («Non so il giorno»), or «Non la pago più». The page writes; this window
 * only asks. Closing it changes nothing.
 */
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { DateField } from '@/components/ui/date-field';
import { Label } from '@/components/ui/label';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { MonthSelect } from '@/components/expenses/MonthSelect';
import type { PostponeTarget } from '@/lib/services/recurringReminderService';
import { canLackDay, dayOfItalianDate, expectedPeriodProblems, initialExpectedPeriod } from '@/lib/utils/expectedPeriod';
import { addDaysIso, reminderName } from '@/lib/utils/recurringReminders';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import type { Expense } from '@/types/expenses';

const TEXT_BUTTON_CLASS =
  'inline-flex min-h-11 items-center rounded-md text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50';

interface PostponeExpenseModalProps {
  expense: Expense;
  /** The account the row moves, when it has one. */
  accountName: string | null;
  onClose: () => void;
  /** Writes the move. False: nothing was written, say so and stay open. */
  onMove: (expense: Expense, target: PostponeTarget) => Promise<boolean>;
  onDrop: (expense: Expense) => void;
}

export function PostponeExpenseModal({ expense, accountName, onClose, onMove, onDrop }: Readonly<PostponeExpenseModalProps>) {
  const todayIso = getItalyDateIso(new Date());
  const tomorrowIso = addDaysIso(todayIso, 1);
  // Empty on purpose: a proposed day that is wrong would move money.
  const [day, setDay] = useState('');
  const [period, setPeriod] = useState<{ from: string; until: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  // A debt keeps its day, and so does a row with a fee, as in the expense form (§ 5.4).
  const canOfferNoDay = canLackDay(expense.type) && !expense.transferFeeExpenseId;
  const problems = period ? expectedPeriodProblems(period, todayIso) : [];
  const errorOf = (path: 'expectedFrom' | 'expectedUntil') => problems.find((problem) => problem.path === path)?.message;
  const dayTooEarly = day !== '' && day < tomorrowIso;
  const ready = period ? problems.length === 0 : day !== '' && !dayTooEarly;

  const move = async () => {
    const target: PostponeTarget = period
      ? { kind: 'period', from: period.from, until: period.until }
      : { kind: 'day', date: dayOfItalianDate(day) };
    setBusy(true);
    setFailed(false);
    const done = await onMove(expense, target);
    setBusy(false);
    if (done) onClose();
    else setFailed(true);
  };

  const givenBack = accountName && !expense.balancePending ? ` Tornano su ${accountName} fino al nuovo giorno.` : '';
  const reading = `${reminderName(expense)}, ${cachedFormatCurrencyEUR(Math.abs(expense.amount))}.${givenBack}`;

  return (
    <ResponsiveModal
      open
      onClose={onClose}
      width="sm"
      eyebrow="Da controllare"
      title="Quando la paghi?"
      reading={
        failed
          ? { narrative: [{ text: 'Non sono riuscito a spostare la voce: riprova.' }], tone: 'negative' }
          : reading
      }
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            Annulla
          </Button>
          <Button type="button" onClick={() => void move()} disabled={!ready || busy}>
            Sposta
          </Button>
        </>
      }
    >
      <div className="space-y-2">
        {period ? (
          <div className="grid grid-cols-2 gap-3">
            <MonthSelect
              id="expectedFrom"
              label="Da"
              value={period.from}
              error={errorOf('expectedFrom')}
              // «Da» past «Entro» carries «Entro» with it.
              onChange={(from) => setPeriod({ from, until: from > period.until ? from : period.until })}
            />
            <MonthSelect
              id="expectedUntil"
              label="Entro"
              value={period.until}
              error={errorOf('expectedUntil')}
              onChange={(until) => setPeriod({ ...period, until })}
            />
          </div>
        ) : (
          <div className="space-y-2 min-w-0">
            <Label htmlFor="postpone-date">Data</Label>
            <DateField
              id="postpone-date"
              min={tomorrowIso}
              value={day}
              onChange={setDay}
              aria-invalid={dayTooEarly}
              aria-describedby={dayTooEarly ? 'postpone-date-error' : undefined}
            />
            {dayTooEarly && (
              <p id="postpone-date-error" role="alert" className="text-sm text-destructive">
                Da domani in poi
              </p>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-x-4">
          {canOfferNoDay ? (
            <button
              type="button"
              className={TEXT_BUTTON_CLASS}
              disabled={busy}
              onClick={() => setPeriod(period ? null : initialExpectedPeriod(day || null, todayIso))}
            >
              {period ? 'So il giorno' : 'Non so il giorno'}
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            className={TEXT_BUTTON_CLASS}
            disabled={busy}
            onClick={() => {
              onDrop(expense);
              onClose();
            }}
          >
            Non la pago più
          </button>
        </div>
      </div>
    </ResponsiveModal>
  );
}
