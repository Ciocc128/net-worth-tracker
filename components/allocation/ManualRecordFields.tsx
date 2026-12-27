'use client';

/**
 * The form of a line of the plan recorded by hand (shares and euro, or euro alone for a sale): on «Questo mese» and
 * in the calendar. Both figures are asked for and above zero (D-VI8); a refused save says why under the field.
 */

import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { NumberField } from '@/components/ui/number-field';
import { readManualRecord, type ManualRecordDrafts } from '@/lib/utils/allocationFigures';
import { EURO, PRECISE } from '@/lib/utils/numberInput';
import {
  ACCUMULO_ACTION_CANCEL,
  ACCUMULO_ACTION_SAVE,
  ACCUMULO_MANUAL_AMOUNT_LABEL,
  ACCUMULO_MANUAL_QUANTITY_LABEL,
} from '@/lib/utils/accumulationNarrative';
import { cn } from '@/lib/utils';

interface ManualRecordFieldsProps {
  value: ManualRecordDrafts;
  onChange: (value: ManualRecordDrafts) => void;
  onCancel: () => void;
  onSave: (figures: { quantity?: number; amount: number }) => void;
  inputClassName: string;
  buttonClassName: string;
}

export function ManualRecordFields({ value, onChange, onCancel, onSave, inputClassName, buttonClassName }: ManualRecordFieldsProps) {
  const id = useId();
  const [refused, setRefused] = useState(false);
  const read = readManualRecord(value);
  const problems = refused && !read.ok ? read : null;

  const save = () => {
    if (read.ok) return onSave({ quantity: read.quantity, amount: read.amount });
    setRefused(true);
    document.getElementById(`${id}-${read.quantityProblem !== null ? 'quantity' : 'amount'}`)?.focus();
  };

  return (
    <div className="flex items-start gap-2 rounded-lg bg-muted p-2.5">
      {value.quantity && (
        <div className="min-w-0 flex-1">
          <label htmlFor={`${id}-quantity`} className="block text-[11px] text-muted-foreground">
            {ACCUMULO_MANUAL_QUANTITY_LABEL}
          </label>
          <NumberField
            id={`${id}-quantity`}
            rule={PRECISE}
            value={value.quantity}
            onChange={(quantity) => onChange({ ...value, quantity })}
            refused={refused}
            error={problems?.quantityProblem ?? undefined}
            className={cn('mt-1 font-mono', inputClassName)}
            messageClassName="mt-1 text-[11px]"
          />
        </div>
      )}
      <div className="min-w-0 flex-1">
        <label htmlFor={`${id}-amount`} className="block text-[11px] text-muted-foreground">
          {ACCUMULO_MANUAL_AMOUNT_LABEL}
        </label>
        <NumberField
          id={`${id}-amount`}
          rule={EURO}
          value={value.amount}
          onChange={(amount) => onChange({ ...value, amount })}
          refused={refused}
          error={problems?.amountProblem ?? undefined}
          className={cn('mt-1 font-mono', inputClassName)}
          messageClassName="mt-1 text-[11px]"
        />
      </div>
      <Button variant="ghost" className={cn(buttonClassName, 'mt-5')} onClick={onCancel}>
        {ACCUMULO_ACTION_CANCEL}
      </Button>
      <Button className={cn(buttonClassName, 'mt-5')} onClick={save}>
        {ACCUMULO_ACTION_SAVE}
      </Button>
    </div>
  );
}
