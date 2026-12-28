'use client';

import type { Ref } from 'react';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { NarrativeText } from '@/components/ui/narrative-text';
import { PlanAmountField } from '@/components/cashflow/budget/PlanAmountField';
import { TEXT_ACTION_CLASS, TOUCH_PILL_CLASS } from '@/components/cashflow/budget/BudgetVoiceList';
import type { BudgetPlan, IncomeProposal } from '@/lib/utils/budgetPlan';
import { describeIncomeHistory, describeIncomeProposedOn, describeSavings, describeSpendable } from '@/lib/utils/budgetPlanNarrative';
import { describeOutsideInManualIncome } from '@/lib/utils/budgetNarrative';
import { savingsRule } from '@/lib/utils/budgetPlanDraft';
import type { NumberDraft } from '@/lib/utils/numberInput';
import { formatEuroMinus } from '@/lib/utils/formatters';
import type { BudgetYearPlan } from '@/types/budget';
import { cn } from '@/lib/utils';

interface PlanLedgerProps {
  year: number;
  plan: BudgetPlan;
  proposal: IncomeProposal | null;
  lastYear: { year: number; income: number } | null;
  income: {
    source: BudgetYearPlan['incomeSource'];
    field: NumberDraft;
    value: number | null;
    /** Set when the figure is the one saved from the history on that day. */
    proposedOn: Date | null;
    onSource: (source: BudgetYearPlan['incomeSource']) => void;
    onField: (draft: NumberDraft) => void;
    onRecalculate: () => void;
  };
  savings: {
    mode: BudgetYearPlan['savingsMode'];
    field: NumberDraft;
    /** A figure that reads but is no savings (a percentage above 100). */
    error?: string;
    onMode: (mode: BudgetYearPlan['savingsMode']) => void;
    onField: (draft: NumberDraft) => void;
    inputRef: Ref<HTMLInputElement>;
  };
  layout: 'phone' | 'tablet' | 'table';
  disabled: boolean;
  /** «Salva» was refused: the fields say what they cannot read. */
  refused: boolean;
}

const CELL_CLASS = 'min-w-0 rounded-xl border border-border px-4 py-3.5';
const CELL_HEAD_CLASS = 'flex min-h-9 flex-wrap items-center justify-between gap-x-1.5 text-[13px] text-muted-foreground pointer-coarse:min-h-11';
const NOTE_CLASS = 'mt-2 text-[12.5px] leading-[1.45] text-muted-foreground';
const FIELD_INPUT_CLASS = 'text-[20px] md:text-[20px]';

/** Income − savings = what one can spend (§ 6.1, step 1). */
export function PlanLedger({ year, plan, proposal, lastYear, income, savings, layout, disabled, refused }: PlanLedgerProps) {
  const stacked = layout === 'phone';
  const written = plan.savings === null ? null : { mode: savings.mode, euro: plan.savings, income: income.value };
  return (
    <div className={cn(
        'grid',
        stacked && 'gap-3',
        // A finger's pills are wider: on a tablet the income's cell takes what its two options need.
        layout === 'tablet' && 'grid-cols-[minmax(0,1.36fr)_12px_minmax(0,1fr)_12px_minmax(0,1fr)] items-center gap-2',
        layout === 'table' && 'grid-cols-[minmax(0,1.12fr)_18px_minmax(0,1fr)_18px_minmax(0,1fr)] items-center gap-2',
      )}>
      <div role="group" aria-label={`Entrate ${year}`} className={cn(CELL_CLASS, 'self-stretch')}>
        <div className={CELL_HEAD_CLASS}>
          <span className="whitespace-nowrap">Entrate {year}</span>
          <SegmentedPill
            size="sm"
            semantics="radio"
            options={[
              { value: 'history', label: 'Dallo storico', unavailable: proposal || income.proposedOn ? undefined : { reason: 'nessuna entrata da leggere' } },
              { value: 'manual', label: 'A mano' },
            ]}
            value={income.source}
            onChange={income.onSource}
            layoutId="piano-entrate"
            ariaLabel="Da dove arrivano le entrate"
            disabled={disabled}
            className={TOUCH_PILL_CLASS}
          />
        </div>
        <PlanAmountField
          className="mt-1.5 h-11 pointer-fine:h-10"
          inputClassName={FIELD_INPUT_CLASS}
          value={income.field}
          onChange={income.onField}
          ariaLabel={`Entrate ${year}`}
          placeholder={`quanto, nel ${year}?`}
          proposed={income.source === 'history'}
          disabled={disabled}
          refused={refused}
        />
        {income.source === 'history' && income.proposedOn ? (
          <p className={NOTE_CLASS}>
            {describeIncomeProposedOn(income.proposedOn)}{' '}
            {proposal && (
              <button type="button" onClick={income.onRecalculate} disabled={disabled} className={cn(TEXT_ACTION_CLASS, '-my-3')}>
                Ricalcola
              </button>
            )}
          </p>
        ) : income.source === 'manual' && plan.outside >= 0.5 ? (
          <NarrativeText segments={describeOutsideInManualIncome(plan.outside)} className={NOTE_CLASS} figureClassName="font-semibold" />
        ) : (
          proposal && <NarrativeText segments={describeIncomeHistory(proposal, lastYear, income.source === 'history')} className={NOTE_CLASS} figureClassName="font-semibold" />
        )}
      </div>

      {!stacked && <Operator sign="−" />}

      <div
        role="group"
        aria-label="Risparmio che vuoi"
        className={cn(CELL_CLASS, 'self-stretch bg-outline-surface')}
        style={{ borderColor: 'color-mix(in oklab, var(--positive) 45%, var(--border))' }}
      >
        <div className={CELL_HEAD_CLASS}>
          <span className="min-w-0 flex-1">Risparmio che vuoi</span>
          <SegmentedPill
            size="sm"
            semantics="radio"
            options={[
              { value: 'amount', label: '€' },
              { value: 'percent', label: '%' },
            ]}
            value={savings.mode}
            onChange={savings.onMode}
            layoutId="piano-risparmio"
            ariaLabel="Risparmio in euro o in percentuale"
            disabled={disabled}
            className={cn(TOUCH_PILL_CLASS, 'shrink-0')}
            optionClassName="pointer-coarse:min-w-11"
          />
        </div>
        <PlanAmountField
          className="mt-1.5 h-11 pointer-fine:h-10"
          inputClassName={cn(FIELD_INPUT_CLASS, 'placeholder:text-[15px]')}
          inputRef={savings.inputRef}
          value={savings.field}
          onChange={savings.onField}
          ariaLabel="Risparmio che vuoi"
          rule={savingsRule(savings.mode)}
          placeholder={`quanto, nel ${year}?`}
          error={savings.error}
          disabled={disabled}
          refused={refused}
        />
        <NarrativeText segments={describeSavings(written, proposal)} className={NOTE_CLASS} figureClassName="font-semibold" />
      </div>

      {!stacked && <Operator sign="=" />}

      <div role="group" aria-label="Spesa possibile" className={cn(CELL_CLASS, 'self-stretch')}>
        <div className={CELL_HEAD_CLASS}>Spesa possibile</div>
        <p className="mt-1.5 font-mono text-[26px] font-semibold leading-[1.5] tracking-[-0.01em] tabular-nums">
          {plan.spendable === null ? '—' : formatEuroMinus(plan.spendable)}
        </p>
        <NarrativeText segments={describeSpendable(plan)} className={NOTE_CLASS} figureClassName="font-semibold" />
      </div>
    </div>
  );
}

function Operator({ sign }: { sign: string }) {
  return (
    <span className="text-center text-[18px] text-muted-foreground" aria-hidden="true">
      {sign}
    </span>
  );
}
