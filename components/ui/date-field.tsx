'use client';

/**
 * DateField — one date (or month) field for the whole app (doc/calendario-campi-data/README.md).
 *
 * Two faces, ONE value contract (D-CD1, D-CD5): the value is the ISO string `<input type="date">`
 * holds (`YYYY-MM-DD`; `YYYY-MM` in month mode; `''` for none), and `onChange` hands back the same.
 *
 *   - With a mouse (`(hover: hover) and (pointer: fine)`): a text field the reader types in Italian
 *     (`gg/mm/aaaa`, `mm/aaaa`) with a calendar icon, and the app's calendar in a popover anchored
 *     under the field — Safari's own small calendar on macOS never opens.
 *   - On touch (iPhone, iPad, an Android phone): the native `<input type="date">`, so iOS and
 *     iPadOS keep their wheel picker.
 *
 * The calendar's body (react-day-picker and its locale) is a lazy chunk loaded on the first open
 * (D-CD6), so a route's first load carries only this shell.
 */

import * as React from 'react';
import { Input } from '@/components/ui/input';
import { useMediaQuery } from '@/lib/hooks/useMediaQuery';
import { cn } from '@/lib/utils';
import { isoToItalianDate, isoToItalianMonth } from '@/lib/utils/dateField';

/** The media query that gives a field the app's calendar (D-CD1). */
export const DATE_FIELD_POINTER_QUERY = '(hover: hover) and (pointer: fine)';

/**
 * The mouse face, loaded after the page (D-CD6): the Popover and the field's logic stay out of every
 * route's first load. While it arrives the field shows its value read-only, in the same box, so
 * nothing moves when the real field lands.
 */
const loadDesktopDateField = () => import('./date-field-desktop');
const DesktopDateField = React.lazy(loadDesktopDateField);

// With a mouse, start fetching the desktop face as soon as a page that has a date field loads: it
// stays out of the first load, and is there by the time a dialog opens.
if (typeof window !== 'undefined' && window.matchMedia?.(DATE_FIELD_POINTER_QUERY).matches) {
  void loadDesktopDateField();
}

export interface DateFieldProps {
  readonly id?: string;
  readonly name?: string;
  /** ISO `YYYY-MM-DD` (`YYYY-MM` in month mode), `''` for none. */
  readonly value: string;
  /** Called with a whole, valid ISO value inside `[min, max]`, or `''` when the field is emptied. */
  readonly onChange: (iso: string) => void;
  readonly onBlur?: () => void;
  readonly mode?: 'date' | 'month';
  readonly min?: string;
  readonly max?: string;
  readonly disabled?: boolean;
  readonly required?: boolean;
  /** Classes of the text box itself (height, font), on both faces. */
  readonly className?: string;
  /** Classes of the field's outer box (width, flex) — on touch, merged into the native input's. */
  readonly containerClassName?: string;
  readonly 'aria-invalid'?: boolean;
  readonly 'aria-describedby'?: string;
}

export const DateField = React.forwardRef<HTMLInputElement, DateFieldProps>(function DateField(
  props,
  forwardedRef,
) {
  const hasMouse = useMediaQuery(DATE_FIELD_POINTER_QUERY);
  const { id, name, value, onChange, onBlur, mode = 'date', min, max, disabled, required, className, containerClassName } = props;

  if (!hasMouse) {
    return (
      <Input
        ref={forwardedRef}
        id={id}
        name={name}
        type={mode}
        value={value}
        min={min}
        max={max}
        disabled={disabled}
        required={required}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        aria-invalid={props['aria-invalid']}
        aria-describedby={props['aria-describedby']}
        // iOS ignores `box-sizing` on the native look and draws the field wider and taller than its column.
        className={cn('appearance-none text-left [&::-webkit-date-and-time-value]:text-left', containerClassName, className)}
      />
    );
  }

  return (
    <React.Suspense
      fallback={
        <div className={cn('relative', containerClassName)} data-slot="date-field">
          <Input
            id={id}
            type="text"
            readOnly
            value={mode === 'month' ? isoToItalianMonth(value) : isoToItalianDate(value)}
            className={cn('pr-10 tabular-nums', className)}
          />
        </div>
      }
    >
      <DesktopDateField {...props} ref={forwardedRef} />
    </React.Suspense>
  );
});

