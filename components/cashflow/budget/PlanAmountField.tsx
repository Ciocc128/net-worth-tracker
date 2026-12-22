'use client';

import { useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { Input } from '@/components/ui/input';
import { isAmountInvalid, parsePlanAmount, plainAmountText, restingAmountText } from '@/lib/utils/budgetPlanDraft';
import { cn } from '@/lib/utils';

interface PlanAmountFieldProps {
  id?: string;
  /** The typed text, as the draft keeps it. */
  value: string;
  onChange: (text: string) => void;
  ariaLabel: string;
  unit?: '€' | '%';
  placeholder?: string;
  /** Beyond an unreadable text (a percentage above 100). */
  invalid?: boolean;
  disabled?: boolean;
  /** A figure the window proposes, not one that was typed. */
  proposed?: boolean;
  /** Right-aligned with its unit beside it, as in a column; otherwise the unit stands at the far end. */
  column?: boolean;
  /** The unit goes with a figure: «nessuno» stands without it (a column's does always). */
  bareWhenEmpty?: boolean;
  className?: string;
  inputClassName?: string;
  /** The × of a budget. */
  children?: ReactNode;
  inputRef?: Ref<HTMLInputElement>;
}

/**
 * An amount of the «Piano dei budget» window: thousands grouped at rest (D-SM1), plain digits while it
 * is edited, so a digit typed at the end never lands inside a broken group. A text field, not
 * `type="number"`: the browser's number field cannot print «36.000».
 */
export function PlanAmountField({
  id,
  value,
  onChange,
  ariaLabel,
  unit = '€',
  placeholder,
  invalid,
  disabled,
  proposed,
  column,
  bareWhenEmpty = column,
  className,
  inputClassName,
  children,
  inputRef,
}: PlanAmountFieldProps) {
  const [editing, setEditing] = useState(false);
  const focused = useRef<HTMLInputElement | null>(null);
  // «1.500» becoming «1500» on focus drops the selection Tab had made, and typing would append to the old figure.
  useLayoutEffect(() => {
    if (editing) focused.current?.select();
  }, [editing]);
  const amount = parsePlanAmount(value);
  const plain = editing && amount !== null && value.includes('.') ? plainAmountText(amount) : value;
  const empty = value.trim() === '';

  return (
    <span className={cn('relative block', className)}>
      <Input
        ref={inputRef}
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={editing ? plain : restingAmountText(value)}
        onFocus={(event) => {
          focused.current = event.currentTarget;
          setEditing(true);
        }}
        onBlur={() => setEditing(false)}
        onChange={(event) => onChange(event.target.value)}
        aria-label={ariaLabel}
        aria-invalid={invalid || isAmountInvalid(value) ? true : undefined}
        placeholder={placeholder}
        disabled={disabled}
        className={cn(
          'h-full bg-card font-mono tabular-nums placeholder:font-sans',
          column && 'text-right',
          bareWhenEmpty && empty ? 'pr-3' : 'pr-8',
          proposed && 'border-dashed',
          inputClassName,
        )}
      />
      {!(bareWhenEmpty && empty) && (
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[12px] text-muted-foreground" aria-hidden="true">
          {unit}
        </span>
      )}
      {children}
    </span>
  );
}
