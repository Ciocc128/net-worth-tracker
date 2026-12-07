'use client';

/**
 * The body of DateField's popover (doc/calendario-campi-data/README.md § 6), a lazy chunk: the day
 * grid on react-day-picker through the app's `Calendar`, or a grid of twelve months.
 *
 * Italian throughout: the week starts on Monday (the `it` locale), the month and the year are two
 * selects in the caption, today is marked, and «Oggi» picks it when the bounds allow.
 */

import * as React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Calendar } from '@/components/ui/calendar';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import { isoToLocalDate, isWithinBounds, localDateToIso } from '@/lib/utils/dateField';

const MONTHS_SHORT = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'] as const;
const MONTHS_LONG = [
  'gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno',
  'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre',
] as const;

/**
 * The day grid's own classes over the shared `Calendar` (the PeriodPicker keeps its own): the two
 * caption selects drawn as the app's controls (the native select sits invisible over its label, so
 * the OS list opens on click), today in the primary colour, the picked day filled.
 */
const DAY_GRID_CLASSES = {
  month_caption: 'flex h-8 items-center px-1',
  dropdowns: 'flex items-center gap-1.5',
  dropdown_root:
    'relative inline-flex h-8 items-center rounded-md border border-input px-2 hover:bg-accent focus-within:ring-2 focus-within:ring-ring',
  dropdown: 'absolute inset-0 w-full cursor-pointer opacity-0',
  caption_label: 'inline-flex items-center gap-1 text-sm font-medium capitalize [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-muted-foreground',
  nav: 'absolute top-0 right-1 z-10 flex h-8 items-center gap-1',
  day: 'h-9 w-9 p-0 text-center text-sm rounded-md',
  today: '[&>button]:font-semibold [&>button]:text-primary',
  selected:
    'rounded-md bg-primary [&>button]:text-primary-foreground [&>button]:hover:bg-primary [&>button]:hover:text-primary-foreground',
};

/** The grid's controls named in Italian (react-day-picker's defaults are English, and the selects have none). */
const DAY_GRID_LABELS = {
  labelMonthDropdown: () => 'Mese',
  labelYearDropdown: () => 'Anno',
  labelPrevious: () => 'Mese precedente',
  labelNext: () => 'Mese successivo',
};

/** How far the year select reaches when the field sets no bound (D-CD4): bonds and pensions run long. */
const YEARS_BACK = 60;
const YEARS_AHEAD = 50;

interface DateFieldCalendarProps {
  readonly mode: 'date' | 'month';
  readonly value: string;
  readonly min?: string;
  readonly max?: string;
  readonly autoFocus: boolean;
  readonly onPick: (iso: string) => void;
}

export default function DateFieldCalendar(props: DateFieldCalendarProps) {
  return props.mode === 'month' ? <MonthGrid {...props} /> : <DayGrid {...props} />;
}

function DayGrid({ value, min, max, autoFocus, onPick }: DateFieldCalendarProps) {
  const todayIso = getItalyDateIso();
  const today = isoToLocalDate(todayIso)!;
  const selected = isoToLocalDate(value);
  const todayAllowed = isWithinBounds(todayIso, min, max);

  // The month shown: the value's, else today's, else the nearest bound's.
  const initialMonth = selected ?? (todayAllowed ? today : isoToLocalDate((min && todayIso < min ? min : max) ?? todayIso)!);
  const [month, setMonth] = React.useState<Date>(initialMonth);

  // A day typed in the field while the popover is open moves the grid to it.
  const [shownValue, setShownValue] = React.useState(value);
  if (value !== shownValue) {
    setShownValue(value);
    if (selected) setMonth(selected);
  }

  const minDate = min ? isoToLocalDate(min) : undefined;
  const maxDate = max ? isoToLocalDate(max) : undefined;
  const startMonth = minDate ?? new Date(today.getFullYear() - YEARS_BACK, 0, 1);
  const endMonth = maxDate ?? new Date(today.getFullYear() + YEARS_AHEAD, 11, 1);
  const disabled = [
    ...(minDate ? [{ before: minDate }] : []),
    ...(maxDate ? [{ after: maxDate }] : []),
  ];

  return (
    <div className="flex flex-col">
      <Calendar
        mode="single"
        required
        selected={selected}
        onSelect={(date: Date) => onPick(localDateToIso(date))}
        month={month}
        onMonthChange={setMonth}
        today={today}
        startMonth={startMonth}
        endMonth={endMonth}
        disabled={disabled}
        captionLayout="dropdown"
        autoFocus={autoFocus}
        formatters={{ formatMonthDropdown: (date: Date) => MONTHS_LONG[date.getMonth()] }}
        classNames={DAY_GRID_CLASSES}
        labels={DAY_GRID_LABELS}
      />
      <div className="flex items-center justify-between border-t border-border px-3 py-2">
        <span className="text-xs text-muted-foreground">Oggi è il {todayIso.slice(8, 10)}/{todayIso.slice(5, 7)}/{todayIso.slice(0, 4)}</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!todayAllowed}
          onClick={() => onPick(todayIso)}
        >
          Oggi
        </Button>
      </div>
    </div>
  );
}

function MonthGrid({ value, min, max, autoFocus, onPick }: DateFieldCalendarProps) {
  const todayMonth = getItalyDateIso().slice(0, 7);
  const valueYear = /^\d{4}-\d{2}$/.test(value) ? Number(value.slice(0, 4)) : Number(todayMonth.slice(0, 4));
  const [year, setYear] = React.useState(valueYear);

  const [shownValue, setShownValue] = React.useState(value);
  if (value !== shownValue) {
    setShownValue(value);
    if (/^\d{4}-\d{2}$/.test(value)) setYear(Number(value.slice(0, 4)));
  }

  const minYear = min ? Number(min.slice(0, 4)) : -Infinity;
  const maxYear = max ? Number(max.slice(0, 4)) : Infinity;
  const firstButton = React.useRef<HTMLButtonElement | null>(null);

  React.useEffect(() => {
    if (autoFocus) firstButton.current?.focus();
  }, [autoFocus]);

  const todayAllowed = isWithinBounds(todayMonth, min, max);

  return (
    <div className="flex w-[17.5rem] flex-col">
      <div className="flex items-center justify-between px-3 pt-3">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          aria-label="Anno precedente"
          disabled={year - 1 < minYear}
          onClick={() => setYear(year - 1)}
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <span className="text-sm font-medium tabular-nums" aria-live="polite">{year}</span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          aria-label="Anno successivo"
          disabled={year + 1 > maxYear}
          onClick={() => setYear(year + 1)}
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
      <div className="grid grid-cols-3 gap-1 p-3" role="group" aria-label={`Mesi del ${year}`}>
        {MONTHS_SHORT.map((label, index) => {
          const iso = `${year}-${String(index + 1).padStart(2, '0')}`;
          const isSelected = iso === value;
          const isCurrent = iso === todayMonth;
          const allowed = isWithinBounds(iso, min, max);
          const isFocusTarget = isSelected || (!/^\d{4}-\d{2}$/.test(value) && isCurrent) || (index === 0 && !value);
          return (
            <button
              key={iso}
              ref={isFocusTarget ? firstButton : undefined}
              type="button"
              disabled={!allowed}
              aria-pressed={isSelected}
              aria-label={`${MONTHS_LONG[index]} ${year}`}
              onClick={() => onPick(iso)}
              className={cn(
                'h-9 rounded-md text-sm capitalize transition-colors',
                'hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                'disabled:pointer-events-none disabled:opacity-40',
                isCurrent && !isSelected && 'font-semibold text-primary',
                isSelected && 'bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground',
              )}
            >
              {label}
            </button>
          );
        })}
      </div>
      <div className="flex justify-end border-t border-border px-3 py-2">
        <Button type="button" variant="ghost" size="sm" disabled={!todayAllowed} onClick={() => onPick(todayMonth)}>
          Questo mese
        </Button>
      </div>
    </div>
  );
}
