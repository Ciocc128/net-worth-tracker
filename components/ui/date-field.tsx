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
import dynamic from 'next/dynamic';
import { CalendarDays } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { useMediaQuery } from '@/lib/hooks/useMediaQuery';
import { cn } from '@/lib/utils';
import {
  isoToItalianDate,
  isoToItalianMonth,
  isWithinBounds,
  parseItalianDate,
  parseItalianMonth,
} from '@/lib/utils/dateField';

/** The media query that gives a field the app's calendar (D-CD1). */
export const DATE_FIELD_POINTER_QUERY = '(hover: hover) and (pointer: fine)';

const DateFieldCalendar = dynamic(() => import('./date-field-calendar'), {
  ssr: false,
  // The popover's own size while the chunk arrives, so it does not jump when the grid lands.
  loading: () => <div className="h-[19.5rem] w-[17.5rem]" aria-hidden="true" />,
});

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
        className={cn(containerClassName, className)}
      />
    );
  }

  return <DesktopDateField {...props} ref={forwardedRef} />;
});

const DesktopDateField = React.forwardRef<HTMLInputElement, DateFieldProps>(function DesktopDateField(
  { id, name, value, onChange, onBlur, mode = 'date', min, max, disabled, required, className, containerClassName, ...aria },
  forwardedRef,
) {
  const format = mode === 'month' ? isoToItalianMonth : isoToItalianDate;
  const parse = mode === 'month' ? parseItalianMonth : parseItalianDate;
  const placeholder = mode === 'month' ? 'mm/aaaa' : 'gg/mm/aaaa';

  const [text, setText] = React.useState(() => format(value));
  const [open, setOpen] = React.useState(false);
  // Whether the open popover takes the focus (keyboard: ↓ or the icon) or leaves it in the text.
  const [focusGrid, setFocusGrid] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const boxRef = React.useRef<HTMLDivElement | null>(null);
  const contentRef = React.useRef<HTMLDivElement | null>(null);

  // The value moved from outside (a reset, a prefill, a pick): the text follows, unless it already
  // says the same day in another spelling the reader is still typing. Adjusted during render, the
  // pattern React prescribes for state derived from a prop.
  const [shownValue, setShownValue] = React.useState(value);
  if (value !== shownValue) {
    setShownValue(value);
    if (parse(text) !== value) setText(format(value));
  }

  const setRefs = React.useCallback(
    (node: HTMLInputElement | null) => {
      inputRef.current = node;
      if (typeof forwardedRef === 'function') forwardedRef(node);
      else if (forwardedRef) forwardedRef.current = node;
    },
    [forwardedRef],
  );

  const parsed = parse(text);
  const outOfBounds = parsed !== null && !isWithinBounds(parsed, min, max);

  const handleTextChange = (next: string) => {
    setText(next);
    if (next.trim() === '') {
      if (value !== '') onChange('');
      return;
    }
    const iso = parse(next);
    if (iso && isWithinBounds(iso, min, max) && iso !== value) onChange(iso);
  };

  // Leaving the field: a text that is not a whole day inside the bounds goes back to the last valid
  // value (D-CD3), which is what the field holds anyway; a valid one is rewritten in full.
  const settleText = () => {
    setText(format(value));
  };

  const openCalendar = (withFocus: boolean) => {
    if (disabled) return;
    setFocusGrid(withFocus);
    setOpen(true);
  };

  // Already open (a click put it there): ↓ moves the focus into it, on the day the grid offers
  // (the picked one, else today), the one react-day-picker leaves in the Tab order.
  const focusCalendar = () => {
    const target =
      contentRef.current?.querySelector<HTMLElement>('[data-day] button[tabindex="0"], button[aria-pressed="true"]') ??
      contentRef.current?.querySelector<HTMLElement>('button:not([disabled])');
    target?.focus();
  };

  const handlePick = (iso: string) => {
    onChange(iso);
    setText(format(iso));
    setOpen(false);
    inputRef.current?.focus();
  };

  const insideBox = (target: EventTarget | null) =>
    target instanceof Node && boxRef.current !== null && boxRef.current.contains(target);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div ref={boxRef} className={cn('relative', containerClassName)} data-slot="date-field">
          <Input
            ref={setRefs}
            id={id}
            name={name}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            placeholder={placeholder}
            value={text}
            disabled={disabled}
            required={required}
            aria-invalid={aria['aria-invalid'] || outOfBounds || undefined}
            aria-describedby={aria['aria-describedby']}
            aria-haspopup="dialog"
            aria-expanded={open}
            onChange={(event) => handleTextChange(event.target.value)}
            onClick={() => openCalendar(false)}
            onBlur={() => {
              settleText();
              onBlur?.();
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                if (open) focusCalendar();
                else openCalendar(true);
              } else if (event.key === 'Enter') {
                settleText();
                setOpen(false);
              } else if (event.key === 'Escape' && open) {
                // The popover closes; the dialog around the field must not close with it.
                event.stopPropagation();
                setOpen(false);
              }
            }}
            className={cn('pr-10 tabular-nums', className)}
          />
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            aria-label={mode === 'month' ? 'Apri il calendario dei mesi' : 'Apri il calendario'}
            onClick={() => (open ? focusCalendar() : openCalendar(true))}
            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-muted-foreground transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
          >
            <CalendarDays className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </PopoverAnchor>
      <PopoverContent
        ref={contentRef}
        align="start"
        className="w-auto p-0"
        aria-label={mode === 'month' ? 'Scegli il mese' : 'Scegli la data'}
        onOpenAutoFocus={(event) => {
          if (!focusGrid) event.preventDefault();
        }}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onEscapeKeyDown={() => inputRef.current?.focus()}
        onInteractOutside={(event) => {
          // The field and its icon are the anchor, not «outside»: clicking them keeps the popover.
          if (insideBox(event.target)) event.preventDefault();
        }}
      >
        <DateFieldCalendar
          mode={mode}
          value={parsed !== null && !outOfBounds ? parsed : value}
          min={min}
          max={max}
          autoFocus={focusGrid}
          onPick={handlePick}
        />
      </PopoverContent>
    </Popover>
  );
});
