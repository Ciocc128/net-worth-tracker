'use client';

/**
 * A `NumberField` inside a react-hook-form: the form holds the `NumberDraft`, the refusal of its schema is printed
 * under the field (doc/specs/virgola-importi.md § 4.4). A leaf: a key re-renders this field and not the form.
 */

import { Controller, type Control, type FieldPath, type FieldValues } from 'react-hook-form';
import { NumberField, type NumberFieldProps } from '@/components/ui/number-field';
import { EMPTY_DRAFT, type NumberDraft } from '@/lib/utils/numberInput';

type FormNumberFieldProps<Input extends FieldValues, Output> = Omit<NumberFieldProps, 'name' | 'value' | 'onChange' | 'onBlur' | 'inputRef' | 'error'> & {
  readonly control: Control<Input, unknown, Output>;
  readonly name: FieldPath<Input>;
};

export function FormNumberField<Input extends FieldValues, Output>({ control, name, ...props }: FormNumberFieldProps<Input, Output>) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <NumberField
          id={name}
          {...props}
          name={field.name}
          inputRef={field.ref}
          value={(field.value as NumberDraft | undefined) ?? EMPTY_DRAFT}
          onChange={field.onChange}
          onBlur={field.onBlur}
          error={fieldState.error?.message}
        />
      )}
    />
  );
}
