'use client';

/**
 * PlanLineRow — one purchase or one sale of the plan in «Rata di {mese}» (doc/accumulo-semplice/README.md § 6): the
 * instrument, what to trade, its state when there is something to say about it, and the actions of that state.
 *
 * The row decides nothing about the plan: it hands the tab an action and the plan's version it was decided on
 * (`capture`). A form left open keeps the version of when it was opened, so a plan that changed meanwhile refuses it.
 */
import { useState } from 'react';
import type { LineMatch, LineUiState } from '@/lib/utils/accumulationPlanMatching';
import type { PlanLineWrite } from '@/lib/utils/accumulationPlanWrites';
import type { PlanLineAction } from '@/lib/hooks/useAccumulationPlan';
import type { ManualRecordDrafts } from '@/lib/utils/allocationFigures';
import { EURO, PRECISE, seedDraft } from '@/lib/utils/numberInput';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ManualRecordFields } from '@/components/allocation/ManualRecordFields';
import { LineStateChip, ROW_ACTION_CLASS, ROW_UNDO_CLASS } from '@/components/allocation/tiles/accumuloShared';
import {
  ACCUMULO_ACTION_CONFIRM,
  ACCUMULO_ACTION_IGNORE_MATCH,
  ACCUMULO_ACTION_MARK_EXECUTED,
  ACCUMULO_ACTION_REGISTER,
  ACCUMULO_ACTION_SKIP,
  ACCUMULO_ACTION_UNDO_EXECUTED,
  ACCUMULO_ACTION_UNDO_SKIP,
  ACCUMULO_ACTION_UNLINK,
  ACCUMULO_LINE_STATUS_LABEL,
  ACCUMULO_MATCH_CHOOSE,
  DELETED_INSTRUMENT_PLAN_NOTE,
  describeMatchCandidate,
  describeMatchNote,
} from '@/lib/utils/accumulationNarrative';

interface PlanLineRowProps {
  name: string;
  /** The ticker, with the month when it is not the tile's. */
  detail: string;
  /** «5 quote · erano 6 · 560 €». */
  figures: string;
  state: LineUiState;
  match?: LineMatch;
  /** The line is closed by trades of Movimenti (else by hand). */
  linked: boolean;
  /** The instrument no longer exists: nothing to register. */
  deleted: boolean;
  /** The tile's one filled button. */
  primary: boolean;
  /** Demo: the row only reads. */
  readOnly: boolean;
  /** A write is in flight, or the figures are not today's (§ 5.1): nothing may be written. */
  disabled: boolean;
  /** What «Segna eseguita» starts from; a sale has no quantity. */
  manual: { quantity?: number; amountEur: number };
  capture: () => PlanLineWrite;
  onRegister: () => void;
  onIgnore: () => void;
  /** Resolves to false when the write was refused: an open form then stays open. */
  onWrite: (write: PlanLineWrite, action: PlanLineAction) => Promise<boolean>;
}

export function PlanLineRow(props: PlanLineRowProps) {
  const { state, match, linked, deleted, disabled, manual, capture, onWrite } = props;
  const [form, setForm] = useState<{ write: PlanLineWrite; drafts: ManualRecordDrafts } | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());

  const candidates = state === 'toConfirm' ? (match?.transactions ?? []) : [];
  // A trade that names this line is its own; the others are only possible ones, and with several the reader says which.
  const mustChoose = candidates.length > 1 && candidates.some((trade) => !trade.planRef);
  const trades = mustChoose ? candidates.filter((trade) => chosen.has(trade.id)) : candidates;
  const isDue = state === 'todo' || state === 'late';
  const act = (action: PlanLineAction) => void onWrite(capture(), action);

  const openForm = () =>
    setForm({
      write: capture(),
      drafts: {
        ...(manual.quantity !== undefined ? { quantity: seedDraft(manual.quantity, PRECISE) } : {}),
        amount: seedDraft(Number(manual.amountEur.toFixed(2)), EURO),
      },
    });
  const saveForm = async (figures: { quantity?: number; amount: number }) => {
    if (!form) return;
    const patch = { status: 'executed' as const, executedAmountEur: figures.amount, ...(figures.quantity !== undefined ? { executedQuantity: figures.quantity } : {}) };
    if (await onWrite(form.write, { kind: 'patch', patch })) setForm(null);
  };

  return (
    <li className="py-2">
      {/* The name takes the room and wraps (never cut — fork-scelte-ui.md § 1); the state and its actions stack at the
          right on a phone and sit in one line from `desktop:`. */}
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 break-words text-[13px] text-foreground">{props.name}</span>
          <span className="mt-0.5 block font-mono text-[11px] tabular-nums text-muted-foreground">
            {props.detail && `${props.detail} · `}
            {props.figures}
          </span>
        </span>
        <div className="flex shrink-0 flex-col items-end gap-1 desktop:flex-row desktop:items-center desktop:gap-3">
          {state !== 'todo' && <LineStateChip state={state} label={ACCUMULO_LINE_STATUS_LABEL[state]} />}
          {deleted && isDue && <span className="text-[11px] text-muted-foreground">{DELETED_INSTRUMENT_PLAN_NOTE}</span>}
          {!props.readOnly && (
            <>
              {state === 'toConfirm' && (
                <span className="flex shrink-0 gap-1.5">
                  <Button variant="outline" className={ROW_ACTION_CLASS} disabled={disabled} onClick={props.onIgnore}>
                    {ACCUMULO_ACTION_IGNORE_MATCH}
                  </Button>
                  <Button variant="outline" className={ROW_ACTION_CLASS} disabled={disabled || trades.length === 0} onClick={() => act({ kind: 'confirm', trades })}>
                    {ACCUMULO_ACTION_CONFIRM}
                  </Button>
                </span>
              )}
              {isDue && !deleted && (
                <Button variant={props.primary ? 'default' : 'outline'} className={ROW_ACTION_CLASS} disabled={disabled} onClick={props.onRegister}>
                  {ACCUMULO_ACTION_REGISTER}
                </Button>
              )}
              {state === 'late' && (
                <span className="flex shrink-0 gap-1.5">
                  <Button variant="outline" className={ROW_ACTION_CLASS} disabled={disabled} onClick={openForm}>
                    {ACCUMULO_ACTION_MARK_EXECUTED}
                  </Button>
                  <Button variant="outline" className={ROW_ACTION_CLASS} disabled={disabled} onClick={() => act({ kind: 'patch', patch: { status: 'skipped' } })}>
                    {ACCUMULO_ACTION_SKIP}
                  </Button>
                </span>
              )}
              {(state === 'lostLink' || (state === 'executed' && linked)) && (
                <Button variant="ghost" className={ROW_UNDO_CLASS} disabled={disabled} onClick={() => act({ kind: 'unlink' })}>
                  {ACCUMULO_ACTION_UNLINK}
                </Button>
              )}
              {(state === 'skipped' || (state === 'executed' && !linked)) && (
                <Button variant="ghost" className={ROW_UNDO_CLASS} disabled={disabled} onClick={() => act({ kind: 'patch', patch: { status: 'planned' } })}>
                  {state === 'skipped' ? ACCUMULO_ACTION_UNDO_SKIP : ACCUMULO_ACTION_UNDO_EXECUTED}
                </Button>
              )}
            </>
          )}
        </div>
      </div>
      {state === 'toConfirm' && match && !mustChoose && <p className="mt-1 text-[11px] text-muted-foreground">{describeMatchNote(match.quantity, match.amountEur)}</p>}
      {mustChoose && (
        <fieldset className="mt-1">
          <legend className="text-[11px] text-muted-foreground">{ACCUMULO_MATCH_CHOOSE}</legend>
          {candidates.map((trade) => (
            <label key={trade.id} className="flex min-h-11 items-center gap-2 font-mono text-[11px] tabular-nums text-foreground desktop:min-h-7">
              <Checkbox
                checked={chosen.has(trade.id)}
                disabled={props.readOnly || disabled}
                onCheckedChange={(checked) =>
                  setChosen((current) => {
                    const next = new Set(current);
                    if (checked === true) next.add(trade.id);
                    else next.delete(trade.id);
                    return next;
                  })
                }
              />
              {describeMatchCandidate(trade)}
            </label>
          ))}
        </fieldset>
      )}
      {form && (
        <div className="mt-1.5">
          <ManualRecordFields
            value={form.drafts}
            onChange={(drafts) => setForm({ ...form, drafts })}
            onCancel={() => setForm(null)}
            onSave={(figures) => void saveForm(figures)}
            inputClassName="h-11 desktop:h-8"
            buttonClassName={ROW_ACTION_CLASS}
          />
        </div>
      )}
    </li>
  );
}
