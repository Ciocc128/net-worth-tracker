/** The zod side of `numberInput.ts`: a form keeps a `NumberDraft`, a save gets a number or an error beside the field. */
import * as z from 'zod';
import { draftProblem, readableValue, type NumberDraft, type NumberLimits, type NumberRule } from '@/lib/utils/numberInput';

/** A draft as it is: for a form that decides later which of its fields count (the instalment modes). */
export const numberDraftSchema = z.custom<NumberDraft>((value) => typeof value === 'object' && value !== null && 'reading' in value);

/** A required figure: `number` on the way out. */
export function numberFieldSchema(rule: NumberRule, limits: NumberLimits & { required: string }) {
  return numberDraftSchema.transform((draft, ctx): number => {
    const problem = draftProblem(draft, rule, limits);
    const value = readableValue(draft);
    if (problem !== null || value === null) {
      // `continue`: the form's other rules still run, so one refusal names every field.
      ctx.addIssue({ code: 'custom', message: problem ?? limits.required, input: draft, continue: true });
      return z.NEVER;
    }
    return value;
  });
}
