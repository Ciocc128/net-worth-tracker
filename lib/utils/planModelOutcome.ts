/**
 * planModelOutcome — where the plan would end with the model portfolio's weights (doc/accumulo-semplice/README.md
 * § 5.6, `M`). It is what «Cambia il piano» shows when it opens on the model: the same edit, the same revision, the
 * same calendar, so that the sentence on the page and «Cosa cambia» in the window never disagree.
 */
import type { ModelPortfolio } from '@/types/modelPortfolio';
import type { AccumulationPlan } from '@/types/accumulationPlan';
import { buildRevisionPreview } from './accumulationLivePlan';
import { applyEdit, openPlanEdit, openRevisionDraft, revisionOf } from './accumulationPlanEdit';
import { matchPlanExecutions, salesToConfirm } from './accumulationPlanMatching';
import { validateDraftAgainstAssets } from './accumulationPlanSchema';
import { monthIndexOf, toMonthKey, type ClassTrajectoryPoint } from './accumulationPlanUtils';
import { comparePlanToModel } from './modelPortfolio';

/**
 * The last point of the plan revised to the model's weights; null when the model says what the plan already does, or
 * when the window could not save it (the checks of its «Salva» included). `plan` is the SAVED one, which is what a revision starts from.
 */
export function projectModelEnd(plan: AccumulationPlan, model: ModelPortfolio, context: Parameters<typeof buildRevisionPreview>[2]): ClassTrajectoryPoint | null {
  if (comparePlanToModel(plan.positions, model).count === 0) return null;
  const edit = openPlanEdit({ plan, model, allAssets: context.allAssets, deps: context.deps }, true);
  if (edit.source !== 'model') return null;
  const draft = applyEdit(openRevisionDraft(plan, monthIndexOf(plan, toMonthKey(context.today))), edit, context.assetsById);
  const toConfirm = salesToConfirm(matchPlanExecutions(plan, context.transactions, context.today, false, context.ignored).matches);
  if (validateDraftAgainstAssets(draft, context.assetsById, toConfirm).length > 0) return null;
  const result = buildRevisionPreview(plan, revisionOf(plan, draft), context);
  return result.ok ? result.preview.trajectory[result.preview.trajectory.length - 1] : null;
}
