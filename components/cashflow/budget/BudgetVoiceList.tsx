'use client';

import { useId, useState } from 'react';
import { ChevronRight, X } from 'lucide-react';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { BudgetDeleteButton, FIELD_CLEAR_CLASS } from '@/components/cashflow/budget/BudgetDeleteButton';
import { PlanAmountField } from '@/components/cashflow/budget/PlanAmountField';
import type { BudgetDraft, DraftVoice } from '@/lib/utils/budgetPlanDraft';
import type { VoiceForecast } from '@/lib/utils/budgetPlan';
import type { ReplacedNote, VoiceNote } from '@/lib/utils/budgetPlanNarrative';
import { describeBudgetDeleteConsequence } from '@/lib/utils/budgetNarrative';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { EMPTY_DRAFT, EURO, isEmptyDraft, problemText, seedDraft, type NumberDraft } from '@/lib/utils/numberInput';
import type { BudgetPeriod } from '@/types/budget';
import { cn } from '@/lib/utils';

/** One line of «Categorie di spesa»: a type, a category, a subcategory, or «Senza categoria». */
export interface VoiceRow {
  key: string;
  /** Null for a line that cannot hold a budget («Senza categoria»). */
  voice: DraftVoice | null;
  name: string;
  /** The name with its category, for the controls' accessible names. */
  fullName: string;
  chip: string | null;
  indented: boolean;
  forecast: VoiceForecast;
  /** What is spent in the closed months of the year (during the year) or in the history's. */
  spent: number;
  note: VoiceNote | null;
  /** The rows written by hand that a series replaced, on a line of their own under the note. */
  replaced: ReplacedNote | null;
  draft: BudgetDraft | null;
  period: BudgetPeriod;
  /** The figure of «Usa»; null with a budget or nothing to expect. */
  proposal: number | null;
  /** The figure of «Aggiungili»: the promised expenses on top of the usual ones; null when it adds nothing. */
  withPromised: number | null;
  /** What the budget leaves or adds against the forecast (D-PB33); null when there is nothing to say. */
  gap: string | null;
  /** Undefined without subcategories. */
  expanded?: boolean;
}

export interface VoiceActions {
  onAmount: (row: VoiceRow, field: NumberDraft) => void;
  onPeriod: (row: VoiceRow, period: BudgetPeriod) => void;
  onToggle: (row: VoiceRow) => void;
  announce: (text: string) => void;
}

interface VoiceListProps extends VoiceActions {
  rows: VoiceRow[];
  layout: 'phone' | 'tablet' | 'table';
  /** «Ultimi 12 mesi» or «Speso nel 2027». */
  spentTitle: string;
  forecastTitle: string;
  disabled: boolean;
  /** «Salva» was refused: every row says what it cannot read. */
  refused: boolean;
}

const euro = (value: number) => cachedFormatCurrencyEUR(value, true);
const PERIODS = [
  { value: 'monthly', label: 'Mese' },
  { value: 'annual', label: 'Anno' },
] as const;

export const TEXT_ACTION_CLASS =
  'inline-flex min-h-11 items-center whitespace-nowrap rounded font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 pointer-fine:min-h-8';

/** A pill 44px tall in all, for a finger: the option fills it and the marker keeps its inset. */
export const TOUCH_PILL_CLASS = 'pointer-coarse:gap-0 pointer-coarse:p-0 pointer-coarse:[&_.bg-segment-active]:inset-[3px]';
const CARD_PILL_CLASS = 'gap-0 p-0 [&_.bg-segment-active]:inset-[3px]';
const CARD_OPTION_CLASS = 'h-11 flex-1 text-[13px] [@media(hover:hover)_and_(pointer:fine)]:h-11';

function VoiceName({ row, onToggle, strong }: { row: VoiceRow; onToggle: VoiceActions['onToggle']; strong?: boolean }) {
  const name = (
    <span className={cn('min-w-0 truncate', strong && 'font-semibold')} title={row.fullName}>
      {row.name}
    </span>
  );
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {row.expanded === undefined ? (
        name
      ) : (
        <button
          type="button"
          aria-expanded={row.expanded}
          aria-label={`Sottocategorie di ${row.name}`}
          onClick={() => onToggle(row)}
          className="-my-3 flex min-h-11 min-w-0 items-center gap-1 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-fine:my-0 pointer-fine:min-h-8"
        >
          {name}
          <ChevronRight
            className={cn('h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none', row.expanded && 'rotate-90')}
            aria-hidden="true"
          />
        </button>
      )}
      {row.chip && <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-normal text-muted-foreground">{row.chip}</span>}
    </span>
  );
}

const NOTE_STYLE: Partial<Record<VoiceNote['tone'], React.CSSProperties>> = {
  calendar: { color: 'color-mix(in oklab, var(--hero-series) 65%, var(--foreground))' },
};

function VoiceNoteLine({ row, onAmount, disabled }: { row: VoiceRow; onAmount: VoiceActions['onAmount']; disabled: boolean }) {
  const { note, withPromised } = row;
  if (!note) return null;
  return (
    <span className={cn('block text-[12px]', note.tone === 'warning' ? 'text-warning-foreground' : 'text-muted-foreground')} style={NOTE_STYLE[note.tone]}>
      {note.text}
      {withPromised !== null && (
        <>
          {note.tone === 'warning' ? ' ' : ' · '}
          {/* The target is taller than the line it stands in: the margins give the height back. */}
          <button
            type="button"
            className={cn(TEXT_ACTION_CLASS, '-my-3.5 pointer-fine:-my-2')}
            disabled={disabled}
            aria-label={`Aggiungili: budget di ${row.fullName} a ${euro(withPromised)}`}
            title={`Somma le spese già promesse a quelle di sempre: ${euro(withPromised)}`}
            onClick={() => onAmount(row, seedDraft(withPromised, EURO))}
          >
            Aggiungili
          </button>
        </>
      )}
    </span>
  );
}

/** Which rows left the forecast because a series stands for them: closed until asked (D-PB27). */
function VoiceReplacedLine({ note }: { note: ReplacedNote | null }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  if (!note) return null;
  return (
    <span className="block text-[12px]">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="flex min-h-11 items-center rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-fine:min-h-6"
        style={NOTE_STYLE.calendar}
      >
        {/* One run of text, the chevron held to its last word: as a flex item of its own it stood apart from a wrapped line. */}
        <span>
          {note.summary.slice(0, note.summary.lastIndexOf(' ') + 1)}
          <span className="whitespace-nowrap">
            {note.summary.slice(note.summary.lastIndexOf(' ') + 1)}
            <ChevronRight
              className={cn('ml-1 inline-block h-3.5 w-3.5 align-[-2px] transition-transform motion-reduce:transition-none', open && 'rotate-90')}
              aria-hidden="true"
            />
          </span>
        </span>
      </button>
      {open && (
        <span id={id} className="mb-1 block rounded-lg bg-muted px-3 py-2 text-foreground">
          {note.detail}
        </span>
      )}
    </span>
  );
}

function VoiceGap({ text }: { text: string | null }) {
  if (text === null) return null;
  return (
    <span className="mt-1 block text-right text-[12px] leading-[1.45] text-muted-foreground" data-forecast-gap="">
      {text}
    </span>
  );
}

function VoicePeriod({ row, onPeriod, disabled, card }: { row: VoiceRow; onPeriod: VoiceActions['onPeriod']; disabled: boolean; card?: boolean }) {
  return (
    <SegmentedPill
      size="sm"
      semantics="radio"
      options={PERIODS}
      value={row.period}
      onChange={(period) => onPeriod(row, period)}
      layoutId="budget-periodo"
      ariaLabel={`Periodo del budget di ${row.fullName}`}
      disabled={disabled}
      className={card ? cn(CARD_PILL_CLASS, 'flex flex-1') : TOUCH_PILL_CLASS}
      optionClassName={card ? CARD_OPTION_CLASS : undefined}
    />
  );
}

function VoiceAmount({
  row,
  onAmount,
  announce,
  onArmedChange,
  onReveal,
  refused,
  disabled,
  className,
}: Pick<VoiceActions, 'onAmount' | 'announce'> & {
  row: VoiceRow;
  onArmedChange: (armed: boolean) => void;
  onReveal: (revealed: boolean) => void;
  refused: boolean;
  disabled: boolean;
  className: string;
}) {
  const field = row.draft?.field ?? EMPTY_DRAFT;
  const clear = () => onAmount(row, EMPTY_DRAFT);
  return (
    <PlanAmountField
      column
      value={field}
      onChange={(next) => onAmount(row, next)}
      ariaLabel={`Budget di ${row.fullName}`}
      placeholder="nessuno"
      disabled={disabled}
      className={className}
      externalMessage={{ id: messageIdOf(row), onReveal }}
      refused={refused}
    >
      {!isEmptyDraft(field) &&
        (row.draft?.saved ? (
          <BudgetDeleteButton variant="field" label={row.fullName} kind="expense" disabled={disabled} onDelete={clear} announce={announce} onArmedChange={onArmedChange} />
        ) : (
          <button type="button" aria-label={`Togli il budget di ${row.fullName}`} onClick={clear} disabled={disabled} className={FIELD_CLEAR_CLASS}>
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ))}
    </PlanAmountField>
  );
}

/** Without history there is no forecast to print, unless the calendar already holds something. */
const shownForecast = ({ forecast }: VoiceRow) => (forecast.months > 0 || forecast.singlesAhead > 0 || forecast.seriesAhead > 0 ? forecast.forecast : null);

/** The message of a figure that cannot be read stands in the row, where there is room for it. */
const messageIdOf = (row: VoiceRow) => `budget-error-${row.key.replace(/[^\w-]/g, '-')}`;

function UseForecast({ row, onAmount, disabled }: { row: VoiceRow; onAmount: VoiceActions['onAmount']; disabled: boolean }) {
  if (row.proposal === null) return null;
  return (
    <button
      type="button"
      className={TEXT_ACTION_CLASS}
      disabled={disabled}
      aria-label={`Usa ${euro(row.proposal)} per ${row.fullName}`}
      onClick={() => onAmount(row, seedDraft(row.proposal, EURO))}
    >
      Usa&nbsp;<span className="font-mono tabular-nums">{euro(row.proposal)}</span>
    </button>
  );
}

const HEAD_CLASS = 'whitespace-nowrap px-1 py-1.5 text-right text-[12px] font-medium text-muted-foreground';
const FIGURE_CLASS = 'whitespace-nowrap px-1 text-right font-mono tabular-nums';

/** «Categorie di spesa» (§ 6.1): a table from 880px of window, cards below it (§ 6.2). */
export function BudgetVoiceList({ rows, layout, spentTitle, forecastTitle, disabled, refused, onAmount, onPeriod, onToggle, announce }: VoiceListProps) {
  const [armedKey, setArmedKey] = useState<string | null>(null);
  const armedChange = (row: VoiceRow) => (armed: boolean) => setArmedKey((current) => (armed ? row.key : current === row.key ? null : current));
  // The rows whose field was left (or took several cells): what they cannot read is said from then on.
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(new Set());
  const revealChange = (row: VoiceRow) => (reveal: boolean) =>
    setRevealed((current) => {
      if (current.has(row.key) === reveal) return current;
      const next = new Set(current);
      if (reveal) next.add(row.key);
      else next.delete(row.key);
      return next;
    });
  const consequence = (row: VoiceRow) => {
    if (armedKey === row.key) return <span className="block text-[11px] text-destructive">{describeBudgetDeleteConsequence('expense', row.fullName)}</span>;
    const problem = row.draft && (refused || revealed.has(row.key)) ? problemText(row.draft.field, EURO) : null;
    return problem === null ? null : (
      <span id={messageIdOf(row)} role="alert" className="block text-[12px] text-destructive">
        {problem}
      </span>
    );
  };

  if (layout === 'table') {
    return (
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr className="border-b border-border">
            <th scope="col" className={cn(HEAD_CLASS, 'pl-1.5 text-left')}>Categoria</th>
            <th scope="col" className={HEAD_CLASS}>Media al mese</th>
            <th scope="col" className={HEAD_CLASS}>{spentTitle}</th>
            <th scope="col" className={HEAD_CLASS}>{forecastTitle}</th>
            <td />
            <th scope="col" className={HEAD_CLASS}>Budget</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} data-voice={row.fullName} className="border-b border-border">
              <th scope="row" className={cn('w-full max-w-0 px-1.5 py-1.5 text-left font-normal', row.indented && 'pl-6')}>
                <VoiceName row={row} onToggle={onToggle} />
                {consequence(row) ?? <VoiceNoteLine row={row} onAmount={onAmount} disabled={disabled} />}
                <VoiceReplacedLine note={row.replaced} />
              </th>
              <td className={FIGURE_CLASS}>{row.forecast.months > 0 ? euro(row.forecast.monthly) : '—'}</td>
              <td className={FIGURE_CLASS}>{row.forecast.months > 0 ? euro(row.spent) : '—'}</td>
              <td className={cn(FIGURE_CLASS, 'font-semibold')}>{shownForecast(row) === null ? '—' : euro(shownForecast(row)!)}</td>
              <td className="px-1 text-right">{row.voice && <UseForecast row={row} onAmount={onAmount} disabled={disabled} />}</td>
              <td className="py-1.5 pl-1 pr-1.5">
                {row.voice && (
                  <>
                    <div className="flex items-center justify-end gap-2">
                      <VoiceAmount
                        row={row}
                        onAmount={onAmount}
                        announce={announce}
                        onArmedChange={armedChange(row)}
                        onReveal={revealChange(row)}
                        refused={refused}
                        disabled={disabled}
                        className="h-11 w-[108px] pointer-fine:h-8"
                      />
                      <VoicePeriod row={row} onPeriod={onPeriod} disabled={disabled} />
                    </div>
                    <VoiceGap text={row.gap} />
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }

  const tablet = layout === 'tablet';
  return (
    <ul className="flex flex-col">
      {rows.map((row) => (
        <li
          key={row.key}
          data-voice={row.fullName}
          className={cn('border-b border-border py-3', row.indented && 'pl-4', tablet && 'grid grid-cols-[minmax(0,1fr)_330px] items-center gap-x-4')}
        >
          <div className="min-w-0">
            <div className="flex min-h-6 items-center justify-between gap-2 text-[15px]">
              <VoiceName row={row} onToggle={onToggle} strong />
              {row.voice && (
                <span className="-my-2.5 shrink-0">
                  <UseForecast row={row} onAmount={onAmount} disabled={disabled} />
                </span>
              )}
            </div>
            <p className="text-[13px] text-muted-foreground">
              media <Figure value={row.forecast.months > 0 ? row.forecast.monthly : null} />
              /mese · previsione <Figure value={shownForecast(row)} />
            </p>
            {consequence(row) ?? <VoiceNoteLine row={row} onAmount={onAmount} disabled={disabled} />}
            <VoiceReplacedLine note={row.replaced} />
          </div>
          {row.voice && (
            <div className={cn(!tablet && 'mt-2')}>
              <div className="flex gap-2.5">
                <VoicePeriod row={row} onPeriod={onPeriod} disabled={disabled} card />
                <VoiceAmount
                  row={row}
                  onAmount={onAmount}
                  announce={announce}
                  onArmedChange={armedChange(row)}
                  onReveal={revealChange(row)}
                  refused={refused}
                  disabled={disabled}
                  className="h-11 min-w-0 flex-1"
                />
              </div>
              <VoiceGap text={row.gap} />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

function Figure({ value }: { value: number | null }) {
  return <span className="font-mono font-semibold tabular-nums text-foreground">{value === null ? '—' : euro(value)}</span>;
}
