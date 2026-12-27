/**
 * The typed figures of Allocazione, Accumulo and the goals (doc/specs/virgola-importi.md § 4.3, § 4.7): the rule of
 * each field and what stops its save. The class targets' own are in `targetsDraft.ts`, beside the slice that keeps them.
 */
import { EURO, PERCENT, PRECISE, adoptRule, decimalsOf, draftProblem, readableValue, seedDraft, type NumberDraft, type NumberLimits, type NumberRule, type TypedFigure } from '@/lib/utils/numberInput';

// ─── Allocazione ──────────────────────────────────────────────────────────────

export const TAX_LOSS_AMOUNT_LIMITS: NumberLimits = { required: 'Inserisci il residuo', positive: 'Il residuo deve essere maggiore di zero' };

/** A weight of the model portfolio: the sum to 100 is the only ceiling. */
export const MODEL_WEIGHT: NumberRule = { kind: 'percent', min: 0 };

// ─── Accumulo ─────────────────────────────────────────────────────────────────

/** A weight of the plan. */
export const PLAN_WEIGHT: NumberRule = { kind: 'percent', min: 0 };

/** «Quante quote vendi»: whole shares, fewer than all of them (selling all is «Vendi»). */
export const partialSaleRule = (held: number): NumberRule => ({ kind: 'integer', min: 0, max: Math.max(0, Math.ceil(held) - 1) });

export function partialSaleProblem(draft: NumberDraft, held: number): string | null {
  const rule = partialSaleRule(held);
  return draftProblem(draft, rule, { max: { value: rule.max ?? 0, message: `Al massimo ${rule.max} quote: per venderle tutte scegli «Vendi»` } });
}

/** What of a plan's draft the fields write: the figure each one shows. */
export interface PlanFigures {
  liquidity: { reserveEur: number; monthlyInflowEur: number };
  positions: { id: string; label: string; targetPercentage: number; memberAssetIds: string[] }[];
  disposals: { assetId: string; quantity?: number }[];
}

/**
 * The first text of the plan's editor that cannot be saved, with the name of its field. Only a field that is on
 * screen counts: a sale already executed has none, and a figure the app has written over since blocks nothing.
 */
export function planFigureProblem(
  draft: PlanFigures,
  typed: Record<string, TypedFigure | undefined>,
  assetsById: ReadonlyMap<string, { name: string; quantity: number }>,
  lockedSaleIds: ReadonlySet<string>
): string | null {
  const read = (key: string, figure: number | undefined, label: string, problemOf: (draft: NumberDraft) => string | null): string | null => {
    const entry = typed[key];
    if (!entry || !Object.is(entry.applied, figure)) return null;
    const message = problemOf(entry.draft);
    return message === null ? null : `${label}: ${message.charAt(0).toLowerCase()}${message.slice(1)}`;
  };
  const found = [
    read('reserve', draft.liquidity.reserveEur, 'Riserva', (value) => draftProblem(value, EURO)),
    read('inflow', draft.liquidity.monthlyInflowEur, 'Afflusso mensile', (value) => draftProblem(value, EURO)),
    ...draft.positions.map((position) => read(`weight:${position.id}`, position.targetPercentage, position.label, (value) => draftProblem(value, PLAN_WEIGHT))),
    ...draft.positions
      .filter((position) => position.memberAssetIds.length === 1 && !lockedSaleIds.has(position.memberAssetIds[0]))
      .map((position) => {
        const assetId = position.memberAssetIds[0];
        const asset = assetsById.get(assetId);
        const quantity = draft.disposals.find((disposal) => disposal.assetId === assetId && disposal.quantity !== undefined)?.quantity;
        return asset ? read(`sale:${assetId}`, quantity, asset.name, (value) => partialSaleProblem(value, asset.quantity)) : null;
      }),
  ];
  return found.find((message) => message !== null) ?? null;
}

const EXECUTED_QUANTITY: NumberLimits = { required: 'Inserisci le quote', positive: 'Le quote devono essere maggiori di zero' };
const EXECUTED_AMOUNT: NumberLimits = { required: 'Inserisci il controvalore', positive: 'Il controvalore deve essere maggiore di zero' };

export interface ManualRecordDrafts {
  /** Absent for a sale recorded by hand, which has a figure in euro only. */
  quantity?: NumberDraft;
  amount: NumberDraft;
}

export type ManualRecord =
  | { ok: true; quantity?: number; amount: number }
  | { ok: false; quantityProblem: string | null; amountProblem: string | null };

/** A line recorded by hand: both figures, both above zero (D-VI8). What was not done is «Salta». */
export function readManualRecord({ quantity, amount }: ManualRecordDrafts): ManualRecord {
  const quantityProblem = quantity ? draftProblem(quantity, PRECISE, EXECUTED_QUANTITY) : null;
  const amountProblem = draftProblem(amount, EURO, EXECUTED_AMOUNT);
  if (quantityProblem !== null || amountProblem !== null) return { ok: false, quantityProblem, amountProblem };
  return { ok: true, quantity: quantity ? (readableValue(quantity) ?? undefined) : undefined, amount: readableValue(amount) ?? 0 };
}

// ─── Obiettivi ────────────────────────────────────────────────────────────────

export const GOAL_SHARE_LIMITS: NumberLimits = { max: { value: 100, message: 'Una percentuale non può superare il 100%' } };
export const GOAL_SHARE: NumberRule = PERCENT;
/** An amount that may stay empty; written, it is above zero. */
export const GOAL_TARGET_LIMITS: NumberLimits = { positive: "L'importo deve essere maggiore di zero" };
export const GOAL_CONTRIBUTION_LIMITS: NumberLimits = { positive: 'Il contributo deve essere maggiore di zero' };
export const COST_CEILING_LIMITS: NumberLimits = { positive: 'Il tetto deve essere maggiore di zero' };

export type QuotaMode = 'percent' | 'units';
export interface Quota {
  mode: QuotaMode;
  draft: NumberDraft;
}

/**
 * The % | quote switch of an assignment: the figure follows, so what is typed keeps its meaning («40%» ↔ «40 quote»).
 * Back and forth without writing gives the figure of before, never one rounded twice (§ 4.2).
 *
 * @param convert The same quota in the other form, or null without a figure to convert.
 */
export function switchQuota(current: Quota, before: Quota | null, next: QuotaMode, rules: Record<QuotaMode, NumberRule>, convert: (value: number) => number): { quota: Quota; before: Quota } {
  if (before?.mode === next && !current.draft.edited) return { quota: before, before: current };
  const value = readableValue(current.draft);
  const rule = rules[next];
  const draft =
    value === null || value <= 0
      ? adoptRule(current.draft, rule)
      : seedDraft(Number(convert(value).toFixed(decimalsOf(rule))), rule);
  return { quota: { mode: next, draft }, before: current };
}
