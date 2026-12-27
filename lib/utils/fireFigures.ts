/**
 * The typed figures of FIRE and its simulations (doc/specs/virgola-importi.md § 4.3, § 4.7): the rule of each
 * field and its limits. The words of a limit are the ones the screens already used; where a limit was only the
 * browser's (`min`, `max`) it is now an error with a message, never a silent clamp (D-VI7).
 */
import { EURO, draftProblem, previewValue, type NumberDraft, type NumberLimits, type NumberRule } from '@/lib/utils/numberInput';
import type { DatedFlowKind } from '@/types/assets';

// ─── Il mio piano ─────────────────────────────────────────────────────────────

export const PLAN_SWR: NumberRule = { kind: 'percent', min: 0, max: 100 };
const SWR_MESSAGE = 'Serve un valore sopra 0 e fino a 100.';
export const PLAN_SWR_LIMITS: NumberLimits = { required: SWR_MESSAGE, positive: SWR_MESSAGE, max: { value: 100, message: SWR_MESSAGE } };
export const PLAN_EXPENSES_LIMITS: NumberLimits = { positive: 'Serve un importo sopra 0, oppure lascia vuoto.' };
export const PLAN_FUND_LIMITS: NumberLimits = { nonnegative: 'Serve un importo da 0 in su, oppure lascia vuoto.' };
export const PENSION_GROSS_LIMITS: NumberLimits = { nonnegative: 'Serve un importo da 0 in su, oppure lascia vuoto.' };

/** An `expense` flow may be negative (it stops an expense); the other kinds say the direction themselves. */
export const flowAmountRule = (kind: DatedFlowKind): NumberRule => (kind === 'expense' ? SIGNED_EURO : EURO);
export const FLOW_AMOUNT_LIMITS: NumberLimits = { required: "Scrivi l'importo." };

// ─── E se… ────────────────────────────────────────────────────────────────────

/** A yearly change: «−6000» saves less. */
export const SIGNED_EURO: NumberRule = { kind: 'euro', signed: true };

// ─── The simulations (Dopo il FIRE, Proiezione) ───────────────────────────────

export const MIN_SIMULATIONS = 1_000;
export const MAX_SIMULATIONS = 50_000;
export const SIMULATIONS: NumberRule = { kind: 'integer', min: MIN_SIMULATIONS, max: MAX_SIMULATIONS };
const SIMULATIONS_MESSAGE = 'Scrivi un numero da 1.000 a 50.000';
export const SIMULATIONS_LIMITS: NumberLimits = { min: { value: MIN_SIMULATIONS, message: SIMULATIONS_MESSAGE }, max: { value: MAX_SIMULATIONS, message: SIMULATIONS_MESSAGE } };

/** A class weight: no ceiling per row, the sum (100–300) is the rule. */
export const CLASS_WEIGHT: NumberRule = { kind: 'percent', min: 0 };

/** What an empty field is worth to a simulation: the default where there is one, else nothing. */
export const figureOr = (draft: NumberDraft, fallback: number): number => previewValue(draft) ?? fallback;

/**
 * Whether every field of a run can be read and is inside its limits (§ 4.5: a run starts from the button only,
 * and not with a field that says why it cannot be read). Empty fields fall to their default and do not stop it.
 */
export function canReadRun(fields: readonly { draft: NumberDraft; rule: NumberRule; limits?: NumberLimits }[]): boolean {
  return fields.every(({ draft, rule, limits }) => draftProblem(draft, rule, limits) === null);
}
