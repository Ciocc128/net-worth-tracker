/**
 * The draft behind the «Piano dei budget» window (PB2, doc/pianificazione-budget/README.md § 6): what is
 * typed in its fields, turned into the budget items the plan is computed on and «Salva» writes. Pure
 * and SDK-free; the figures themselves are `budgetPlan.ts`'s.
 *
 * A draft is a budget item plus its field (`NumberDraft`): an EMPTY one is «no budget» (the item is not
 * written), an unreadable one keeps the last good amount in the account and stops «Salva».
 */

import type { BudgetItem, BudgetPeriod, BudgetYearPlan } from '@/types/budget';
import { changeItemPeriod, forecastAmount, switchPeriod, type BudgetVoice, type PeriodDraft, type PlanCategory } from '@/lib/utils/budgetPlan';
import { EMPTY_DRAFT, EURO, isEmptyDraft, readableValue, seedDraft, type NumberDraft, type NumberRule } from '@/lib/utils/numberInput';

// ─── The rules of the fields ──────────────────────────────────────────────────

/** The savings follow their pill; as a percentage they stop at 100 with one decimal (`isValidSavings`). */
export const savingsRule = (mode: BudgetYearPlan['savingsMode']): NumberRule =>
  mode === 'percent' ? { kind: 'percent', decimals: 1, min: 0, max: 100 } : EURO;

// ─── The budgets ──────────────────────────────────────────────────────────────

export interface BudgetDraft {
  /** `amount` is the last good figure; the field decides whether the budget exists. */
  item: BudgetItem;
  field: NumberDraft;
  /** It was in the saved configuration: taking it off asks twice. */
  saved: boolean;
  origin?: PeriodDraft['origin'];
}

/** What a row of the window points at, with the names a new item carries. */
export type DraftVoice = BudgetVoice & Pick<BudgetItem, 'categoryName' | 'subCategoryName'>;

export function draftsOf(items: readonly BudgetItem[]): BudgetDraft[] {
  return items.map((item) => ({ item, field: seedDraft(item.amount, EURO), saved: true }));
}

const sameVoice = (item: BudgetItem, voice: DraftVoice) =>
  item.kind === voice.kind &&
  item.scope === voice.scope &&
  (voice.scope === 'type'
    ? item.expenseType === voice.expenseType
    : item.categoryId === voice.categoryId && (voice.scope === 'category' || item.subCategoryId === voice.subCategoryId));

export function findDraft(drafts: readonly BudgetDraft[], voice: DraftVoice): BudgetDraft | null {
  return drafts.find((draft) => sameVoice(draft.item, voice)) ?? null;
}

/** The items the drafts stand for: a budget with an empty field is not one. */
export function itemsOf(drafts: readonly BudgetDraft[]): BudgetItem[] {
  return drafts.filter((draft) => !isEmptyDraft(draft.field)).map((draft) => draft.item);
}

function withDraft(
  drafts: readonly BudgetDraft[],
  voice: DraftVoice,
  period: BudgetPeriod,
  newId: string,
  change: (draft: BudgetDraft) => BudgetDraft,
): BudgetDraft[] {
  const current = findDraft(drafts, voice);
  if (current) return drafts.map((draft) => (draft === current ? change(draft) : draft));
  const last = drafts
    .filter((d) => d.item.kind === voice.kind && d.item.period === period)
    .reduce((max, d) => Math.max(max, d.item.order), -1);
  return [...drafts, change({ item: { ...voice, id: newId, amount: 0, period, order: last + 1 }, field: EMPTY_DRAFT, saved: false })];
}

/** A budget with its field rewritten: the amount follows it as long as it can be read. */
export function withField(draft: BudgetDraft, field: NumberDraft): BudgetDraft {
  return { ...draft, field, item: { ...draft.item, amount: readableValue(field) ?? draft.item.amount } };
}

/** Writes in a field; `period` is the one the row shows, for a budget born here. */
export function writeAmount(drafts: readonly BudgetDraft[], voice: DraftVoice, period: BudgetPeriod, field: NumberDraft, newId: string): BudgetDraft[] {
  return withDraft(drafts, voice, period, newId, (draft) => withField(draft, field));
}

/** The pill Mese · Anno: a figure is converted, and going back untouched restores it (D-PB22). */
export function writePeriod(drafts: readonly BudgetDraft[], voice: DraftVoice, from: BudgetPeriod, to: BudgetPeriod, newId: string): BudgetDraft[] {
  const items = drafts.map((draft) => draft.item);
  return withDraft(drafts, voice, from, newId, (draft) => {
    const readable = readableValue(draft.field) !== null;
    if (!readable) return { ...draft, origin: undefined, item: changeItemPeriod(draft.item, to, draft.item.amount, items) };
    const next = switchPeriod({ period: draft.item.period, amount: draft.item.amount, origin: draft.origin }, to);
    return {
      ...draft,
      origin: next.origin,
      field: seedDraft(next.amount, EURO),
      item: changeItemPeriod(draft.item, next.period, next.amount, items),
    };
  });
}

/** Writes new figures by item id, each in its own period («Adatta le variabili»). */
export function writeAmounts(drafts: readonly BudgetDraft[], amounts: Record<string, number>): BudgetDraft[] {
  return drafts.map((draft) => {
    const amount = amounts[draft.item.id];
    return amount === undefined ? draft : { ...draft, item: { ...draft.item, amount }, field: seedDraft(amount, EURO) };
  });
}

/** «Riparti dalle previsioni»: every category with a budget at the figure of «Usa», in its period. */
export function restartAmounts(lines: readonly PlanCategory[], remaining: number): Record<string, number> {
  const amounts: Record<string, number> = {};
  for (const { budget, forecast } of lines) {
    const amount = budget && forecastAmount(forecast, budget.period, remaining);
    if (budget && amount !== null && amount !== budget.amount) amounts[budget.id] = amount;
  }
  return amounts;
}

/** Whether «Salva» has budgets to write: a figure, a period, one more or one less. */
export function sameBudgets(a: readonly BudgetItem[], b: readonly BudgetItem[]): boolean {
  return (
    a.length === b.length &&
    a.every((item) => {
      const other = b.find((candidate) => candidate.id === item.id);
      return other !== undefined && other.amount === item.amount && other.period === item.period;
    })
  );
}
