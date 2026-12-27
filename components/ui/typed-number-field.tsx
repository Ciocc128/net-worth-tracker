'use client';

/**
 * A `NumberField` over a figure the screen holds as a number (a target, a plan's weight): the text stays with the
 * screen's state (`TypedFigure`), the number follows the last reading (doc/specs/virgola-importi.md § 4.1, § 4.5).
 */

import { NumberField, type NumberFieldProps } from '@/components/ui/number-field';
import { isEmptyDraft, previewValue, shownDraft, zeroWhenEmpty, type NumberDraft, type TypedFigure } from '@/lib/utils/numberInput';

type TypedNumberFieldProps = Omit<NumberFieldProps, 'value' | 'onChange'> & {
  /** The figure the screen holds. */
  readonly figure: number | undefined;
  readonly typed: TypedFigure | undefined;
  readonly onTyped: (typed: TypedFigure, figure: number | undefined) => void;
  /** What an empty field is worth to the screen. */
  readonly emptyFigure?: number;
  /** Leaving an empty field writes the 0 it is worth (§ 4.3). */
  readonly zeroOnBlur?: boolean;
};

export function TypedNumberField({ figure, typed, onTyped, emptyFigure, zeroOnBlur = false, onBlur, rule, ...props }: TypedNumberFieldProps) {
  const draft = shownDraft(typed, figure, rule);
  const write = (next: NumberDraft) => {
    const applied = previewValue(next) ?? emptyFigure;
    onTyped({ draft: next, applied }, applied);
  };
  return (
    <NumberField
      {...props}
      rule={rule}
      value={draft}
      onChange={write}
      onBlur={() => {
        if (zeroOnBlur && isEmptyDraft(draft)) write(zeroWhenEmpty(draft, rule));
        onBlur?.();
      }}
    />
  );
}
