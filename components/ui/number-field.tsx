'use client';

/**
 * NumberField — the field of every typed figure (doc/specs/virgola-importi.md § 4).
 *
 * A TEXT field, not `type="number"`: the browser's number field reads a comma by its own language, and
 * «1234,50» became 123450 in an English one. What is typed is read by `lib/utils/numberInput.ts`, the same
 * everywhere; the parent keeps the whole `NumberDraft`, so a field that is not mounted can still refuse a save.
 *
 * Thousands grouped at rest, digits and comma while writing, everything selected on entry. A figure that
 * cannot be read is said on leaving, not while typing; several cells pasted and a pasted figure with two
 * readings are said at once, because nothing else on screen would.
 */

import * as React from 'react';
import { Input } from '@/components/ui/input';
import {
  editingText,
  holdsSeveralCells,
  isAmbiguous,
  problemText,
  readingChoices,
  refuseCells,
  restingText,
  restoresPaste,
  toggleSign,
  typeDraft,
  type NumberDraft,
  type NumberRule,
  type ReadingChoice,
} from '@/lib/utils/numberInput';
import { cn } from '@/lib/utils';

export interface NumberFieldProps {
  readonly id?: string;
  readonly name?: string;
  readonly value: NumberDraft;
  readonly onChange: (draft: NumberDraft) => void;
  readonly onBlur?: () => void;
  readonly rule: NumberRule;
  /** The form's own error (an empty required field, a limit), printed under the field like the reading's. */
  readonly error?: string;
  /** A limit of the field: like what cannot be read, said on leaving or on a refused save, not while typing. */
  readonly limitError?: string | null;
  /** The arrows of the fields that step a figure. */
  readonly onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
  /** The id of the hint, read when there is no error. */
  readonly describedBy?: string;
  readonly ariaLabel?: string;
  readonly placeholder?: string;
  readonly disabled?: boolean;
  readonly autoFocus?: boolean;
  readonly inputRef?: React.Ref<HTMLInputElement>;
  /** Classes of the text box. */
  readonly className?: string;
  /** Classes of the box around it (width, height). */
  readonly boxClassName?: string;
  readonly messageClassName?: string;
  /** What stands inside the box: a unit, a clear button. */
  readonly children?: React.ReactNode;
  /** A dense row prints the message on a line of its own, with this id, from the moment `onReveal` says so. */
  readonly externalMessage?: { readonly id: string; readonly onReveal: (revealed: boolean) => void };
  /** A refused save: what cannot be read is said even in a field nobody has left yet. */
  readonly refused?: boolean;
  /** The words of a choice between two readings («1,234 quote»); the figure alone by default. */
  readonly describeChoice?: (choice: ReadingChoice) => string;
}

const choiceLabel = (choice: ReadingChoice) => choice.label;

const sameFigure = (typed: string, copied: string) => typed.trim() === copied.replace(/\r?\n$/, '').trim();

export function NumberField({
  id,
  name,
  value,
  onChange,
  onBlur,
  rule,
  error,
  limitError,
  onKeyDown,
  describedBy,
  ariaLabel,
  placeholder,
  disabled,
  autoFocus,
  inputRef,
  className,
  boxClassName,
  messageClassName,
  children,
  externalMessage,
  refused = false,
  describeChoice = choiceLabel,
}: NumberFieldProps) {
  const ownId = React.useId();
  const messageId = externalMessage?.id ?? `${id ?? ownId}-error`;
  const input = React.useRef<HTMLInputElement | null>(null);
  // `entered` until the first key: only then may the app rewrite «1.234,50» as «1234,50» under the cursor.
  const [face, setFace] = React.useState<'rest' | 'entered' | 'writing'>('rest');
  const [revealed, setRevealed] = React.useState(false);
  /** A paste or drop whose `input` event has not arrived yet. */
  const pending = React.useRef<string | null>(null);
  /** The texts that came whole from a paste, to know them again after an undo. */
  const pastedTexts = React.useRef<Set<string> | null>(null);

  // Rewriting the text on entry drops the selection Tab had made, and typing would append to the old figure.
  React.useLayoutEffect(() => {
    if (face === 'entered') input.current?.select();
  }, [face]);

  // The caller's ref (a form's, to focus the first refused field) and the field's own are the same element.
  React.useImperativeHandle(inputRef, () => input.current as HTMLInputElement);

  const change = (draft: NumberDraft, say: boolean) => {
    setRevealed(say);
    externalMessage?.onReveal(say);
    onChange(draft);
  };

  const write = (text: string, pasted: boolean) => {
    setFace('writing');
    if (pasted) pastedTexts.current = new Set(pastedTexts.current).add(text);
    const next = typeDraft(value, text, rule, { pasted });
    change(next, pasted && isAmbiguous(next));
  };

  // `onInput`, not `onChange`: React swallows a change that leaves the same text, and pasting «1,234» over
  // «1,234» is still a paste to ask about (D-VI6).
  const handleInput = (event: React.FormEvent<HTMLInputElement>) => {
    const text = event.currentTarget.value;
    const inputType = (event.nativeEvent as InputEvent).inputType ?? '';
    const copied = pending.current;
    pending.current = null;
    const inserted = copied !== null || inputType === 'insertFromPaste' || inputType === 'insertFromDrop';
    const restored = pastedTexts.current !== null && restoresPaste(inputType, text, pastedTexts.current);
    write(text, restored || (inserted && (copied === null || sameFigure(text, copied))));
  };

  /** Several cells never reach the field: it would show «1 500» for `1` and `500`, a figure nobody wrote. */
  const handleTransfer = (event: React.SyntheticEvent, copied: string) => {
    if (holdsSeveralCells(copied)) {
      event.preventDefault();
      change(refuseCells(value), true);
      return;
    }
    if (copied === '') return;
    pending.current = copied;
    // A browser that fires no `input` for an unchanged text would leave the paste unread.
    setTimeout(() => {
      if (pending.current === null) return;
      pending.current = null;
      if (input.current && sameFigure(input.current.value, copied)) write(input.current.value, true);
    });
  };

  const choose = (choice: ReadingChoice) => {
    change(typeDraft(value, choice.text, rule), false);
    input.current?.focus();
  };

  const message = (revealed || refused ? (problemText(value, rule) ?? limitError) : null) ?? error ?? null;
  const choices = message === null ? [] : readingChoices(value, rule);

  return (
    <>
      <span className={cn('relative block', boxClassName)}>
        {rule.signed && (
          <button
            type="button"
            aria-label="Cambia segno"
            disabled={disabled}
            // The keyboard stays up: the tap must not take the focus from the figure being written.
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => {
              if (document.activeElement !== input.current) input.current?.focus();
              setFace('writing');
              change(toggleSign(value, rule), isAmbiguous(value));
            }}
            className="absolute inset-y-0 left-0 z-10 hidden w-11 items-center justify-center rounded-md text-lg text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 pointer-coarse:flex"
          >
            ±
          </button>
        )}
        <Input
          ref={input}
          id={id}
          name={name}
          type="text"
          inputMode={rule.kind === 'integer' && !rule.signed ? 'numeric' : 'decimal'}
          autoComplete="off"
          value={face === 'rest' ? restingText(value, rule) : face === 'entered' ? editingText(value, rule) : value.text}
          onInput={handleInput}
          onKeyDown={onKeyDown}
          // Everything is read in `onInput`; React asks for this one beside a controlled `value`.
          onChange={() => {}}
          onPaste={(event) => handleTransfer(event, event.clipboardData.getData('text/plain'))}
          onDrop={(event) => handleTransfer(event, event.dataTransfer.getData('text/plain'))}
          onFocus={() => setFace((current) => (current === 'rest' ? 'entered' : current))}
          onBlur={() => {
            setFace('rest');
            setRevealed(true);
            externalMessage?.onReveal(true);
            onBlur?.();
          }}
          aria-label={ariaLabel}
          aria-invalid={message !== null ? true : undefined}
          aria-describedby={message !== null ? messageId : describedBy}
          placeholder={placeholder}
          disabled={disabled}
          autoFocus={autoFocus}
          className={cn(rule.signed && 'pointer-coarse:h-11 pointer-coarse:pl-11', className)}
        />
        {children}
      </span>
      {!externalMessage && message !== null && (
        <p id={messageId} role="alert" className={cn('text-sm text-destructive', messageClassName)}>
          {message}
        </p>
      )}
      {choices.length > 0 && (
        <span className={cn('flex flex-wrap gap-2', messageClassName)}>
          {choices.map((choice) => (
            <button
              key={choice.text}
              type="button"
              onClick={() => choose(choice)}
              className="inline-flex h-11 items-center rounded-md border border-input bg-card px-3 font-mono text-sm tabular-nums hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-fine:h-9"
            >
              {describeChoice(choice)}
            </button>
          ))}
        </span>
      )}
    </>
  );
}
