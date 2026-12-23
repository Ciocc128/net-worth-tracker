'use client';

import type { ReactNode, Ref } from 'react';
import { NumberField, type NumberFieldProps } from '@/components/ui/number-field';
import { EURO, isEmptyDraft, unitOf, type NumberDraft, type NumberRule } from '@/lib/utils/numberInput';
import { cn } from '@/lib/utils';

interface PlanAmountFieldProps {
  id?: string;
  value: NumberDraft;
  onChange: (draft: NumberDraft) => void;
  ariaLabel: string;
  /** Euro by default; the savings can be a percentage. */
  rule?: NumberRule;
  placeholder?: string;
  /** Beyond a figure that cannot be read (a percentage above 100). */
  error?: string;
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
  /** A column has no room under the field: the row prints the message. */
  externalMessage?: NumberFieldProps['externalMessage'];
  refused?: boolean;
}

/** An amount of the «Piano dei budget» window: the app's `NumberField` with its unit inside. */
export function PlanAmountField({
  value,
  rule = EURO,
  proposed,
  column,
  bareWhenEmpty = column,
  className,
  inputClassName,
  children,
  ...field
}: PlanAmountFieldProps) {
  const bare = bareWhenEmpty && isEmptyDraft(value);
  return (
    <NumberField
      {...field}
      value={value}
      rule={rule}
      boxClassName={className}
      className={cn(
        'h-full bg-card font-mono tabular-nums placeholder:font-sans',
        column && 'text-right',
        bare ? 'pr-3' : 'pr-8',
        proposed && 'border-dashed',
        inputClassName,
      )}
      messageClassName="mt-1 w-full text-[12.5px]"
    >
      {!bare && (
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[12px] text-muted-foreground" aria-hidden="true">
          {unitOf(rule)}
        </span>
      )}
      {children}
    </NumberField>
  );
}
