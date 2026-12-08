/** The payslip the review window saves, built from a preparation or from the manual form (doc/buste-paga/README.md § 11.2). */
import type { Payslip, PayslipSettings } from '@/types/payslip';
import type { PayslipDraft } from '@/lib/services/payslipService';
import { buildManualPayslip, MANUAL_PARSER, type ManualPayslipForm } from '../manualEntry';
import { applyUserMappings, findPrevious, recomputeChecks, resolveEmployer, type EmployerChoice } from './review';
import type { PreparedUpload } from './prepare';

export interface DraftContext {
  accountId: string;
  settings: Pick<PayslipSettings, 'employers' | 'codeMappings'> | null | undefined;
  saved: readonly Payslip[];
}

export function buildParsedDraft(p: Extract<PreparedUpload, { mode: 'parsed' }>, ctx: DraftContext): { draft: PayslipDraft; employer: EmployerChoice } {
  const employer = resolveEmployer(p.employer, ctx.settings);
  const data = applyUserMappings(p.data, employer.id, ctx.settings);
  const previous = findPrevious(ctx.saved, employer.id, data.period);
  return {
    employer,
    draft: {
      ...data,
      accountId: ctx.accountId,
      employerId: employer.id,
      sequence: 1,
      parser: p.parser,
      fieldSources: p.sources,
      manualEdits: {},
      checks: recomputeChecks(data, previous, false),
    },
  };
}

export function buildManualDraft(form: ManualPayslipForm, employer: EmployerChoice, ctx: DraftContext): PayslipDraft {
  const data = buildManualPayslip(form);
  const previous = findPrevious(ctx.saved, employer.id, data.period);
  return {
    ...data,
    accountId: ctx.accountId,
    employerId: employer.id,
    sequence: 1,
    parser: MANUAL_PARSER,
    fieldSources: {},
    manualEdits: {},
    checks: recomputeChecks(data, previous, true),
  };
}
