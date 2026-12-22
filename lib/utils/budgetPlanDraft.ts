/**
 * The draft behind the «Piano dei budget» window (PB2, doc/pianificazione-budget/README.md § 6): what is
 * typed in its fields, turned into the budget items the plan is computed on and «Salva» writes. Pure
 * and SDK-free; the figures themselves are `budgetPlan.ts`'s.
 *
 * A draft is a budget item plus its typed text: an EMPTY text is «no budget» (the item is not
 * written), an unreadable one keeps the last good amount in the account and blocks «Salva».
 */

import type { BudgetItem, BudgetPeriod } from '@/types/budget';
import { changeItemPeriod, forecastAmount, switchPeriod, type BudgetVoice, type PeriodDraft, type PlanCategory } from '@/lib/utils/budgetPlan';
import { formatNumberIt } from '@/lib/utils/formatters';

// ─── The text of an amount ────────────────────────────────────────────────────

const GROUPED = /^\d{1,3}(\.\d{3})+(,\d+)?$/;
const PLAIN = /^\d+(,\d+)?$/;
/** «99.5» from a keyboard with no comma; three digits after the dot are thousands (`GROUPED`). */
const DOT_DECIMAL = /^\d+\.\d{1,2}$/;

/** «36.000», «36000», «99,50» → a number; null when empty, negative or not a number. */
export function parsePlanAmount(text: string): number | null {
  const clean = text.replace(/[€%\s]/g, '');
  if (GROUPED.test(clean) || PLAIN.test(clean)) return Number(clean.replace(/\./g, '').replace(',', '.'));
  return DOT_DECIMAL.test(clean) ? Number(clean) : null;
}

/** The text of a field being edited: no thousands, so typing a digit never breaks a group. */
export function plainAmountText(value: number): string {
  return String(Math.round(value * 100) / 100).replace('.', ',');
}

/** The text of a field at rest: thousands grouped (D-SM1), the cents only when there are some. */
export function restingAmountText(text: string): string {
  const value = parsePlanAmount(text);
  if (value === null) return text;
  return formatNumberIt(value, Number.isInteger(value) ? 0 : 2);
}

export const isAmountInvalid = (text: string) => text.trim() !== '' && parsePlanAmount(text) === null;

// ─── The budgets ──────────────────────────────────────────────────────────────

export interface BudgetDraft {
  /** `amount` is the last good figure; the text decides whether the budget exists. */
  item: BudgetItem;
  text: string;
  /** It was in the saved configuration: taking it off asks twice. */
  saved: boolean;
  origin?: PeriodDraft['origin'];
}

/** What a row of the window points at, with the names a new item carries. */
export type DraftVoice = BudgetVoice & Pick<BudgetItem, 'categoryName' | 'subCategoryName'>;

export function draftsOf(items: readonly BudgetItem[]): BudgetDraft[] {
  return items.map((item) => ({ item, text: plainAmountText(item.amount), saved: true }));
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
  return drafts.filter((draft) => draft.text.trim() !== '').map((draft) => draft.item);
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
  return [...drafts, change({ item: { ...voice, id: newId, amount: 0, period, order: last + 1 }, text: '', saved: false })];
}

/** Types in a field; `period` is the one the row shows, for a budget born here. */
export function writeAmount(drafts: readonly BudgetDraft[], voice: DraftVoice, period: BudgetPeriod, text: string, newId: string): BudgetDraft[] {
  return withDraft(drafts, voice, period, newId, (draft) => ({
    ...draft,
    text,
    item: { ...draft.item, amount: parsePlanAmount(text) ?? draft.item.amount },
  }));
}

/** The pill Mese · Anno: a figure is converted, and going back untouched restores it (D-PB22). */
export function writePeriod(drafts: readonly BudgetDraft[], voice: DraftVoice, from: BudgetPeriod, to: BudgetPeriod, newId: string): BudgetDraft[] {
  const items = drafts.map((draft) => draft.item);
  return withDraft(drafts, voice, from, newId, (draft) => {
    const readable = parsePlanAmount(draft.text) !== null;
    if (!readable) return { ...draft, origin: undefined, item: changeItemPeriod(draft.item, to, draft.item.amount, items) };
    const next = switchPeriod({ period: draft.item.period, amount: draft.item.amount, origin: draft.origin }, to);
    return {
      ...draft,
      origin: next.origin,
      text: plainAmountText(next.amount),
      item: changeItemPeriod(draft.item, next.period, next.amount, items),
    };
  });
}

/** Writes new figures by item id, each in its own period («Adatta le variabili»). */
export function writeAmounts(drafts: readonly BudgetDraft[], amounts: Record<string, number>): BudgetDraft[] {
  return drafts.map((draft) => {
    const amount = amounts[draft.item.id];
    return amount === undefined ? draft : { ...draft, item: { ...draft.item, amount }, text: plainAmountText(amount) };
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
