'use client';

/**
 * React Query hooks for the `accumulationPlans` collection (the PAC / Accumulo tile).
 *
 * `ownerId` is always the owner's (`useActiveAccount`), never the viewer's — a delegated member
 * manages a plan on the shared account's data. Every mutation re-reads the plans when it SETTLES, a refusal
 * included: «Il piano è cambiato» means the figures on screen are old. It stays pending until they are read, so
 * that the next action starts from the plan's new version. Only a trade linked to a line touches the ledger
 * (its `planRef`); `assets` are written by the trade itself (`useCreateAssetTransaction`).
 */

import { useQuery, useMutation, useIsMutating, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query/queryKeys';
import {
  getAccumulationPlans,
  createDraftPlan,
  updateDraftPlan,
  activatePlan,
  activateDraft,
  writePlanLine,
  confirmPlanTrades,
  unlinkPlanTrades,
  writeClosingMeasurement,
  revisePlan,
  closePlan,
  reactivatePlan,
  deleteDraftPlan,
  type ActivatePlanInput,
  type RevisePlanInput,
} from '@/lib/services/accumulationPlanService';
import { assetsQueryOptions } from '@/lib/hooks/useAssets';
import { compareAllocations } from '@/lib/services/assetAllocationService';
import { buildClassMeasurement, type PlanRevisionInput } from '@/lib/utils/accumulationPlanUtils';
import type { PlanLinePatch, PlanLineWrite } from '@/lib/utils/accumulationPlanWrites';
import type { AccumulationPlan, AccumulationPlanDraft, AccumulationPlanStatus } from '@/types/accumulationPlan';
import type { AssetTransaction, PlanLineTarget } from '@/types/assetTransactions';
import type { ModelWrite } from '@/lib/services/modelPortfolioService';
import type { AssetAllocationTarget } from '@/types/assets';

/** All of the owner's accumulation plans. */
export function useAccumulationPlans(ownerId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.accumulationPlans.all(ownerId || ''),
    queryFn: () => getAccumulationPlans(ownerId!),
    enabled: !!ownerId,
  });
}

/** The one plan the tile shows (D12: at most one `draft` or `active` per account), if there is one. */
export function selectOpenPlan(plans: AccumulationPlan[] | undefined): AccumulationPlan | undefined {
  return plans?.find((plan) => plan.status === 'draft' || plan.status === 'active');
}

function rereadPlans(queryClient: QueryClient, ownerId: string): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: queryKeys.accumulationPlans.all(ownerId) });
}

function usePlanMutation<Variables, Result>(ownerId: string, mutationFn: (variables: Variables) => Promise<Result>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: queryKeys.accumulationPlans.all(ownerId),
    mutationFn,
    onSettled: () => rereadPlans(queryClient, ownerId),
  });
}

/** Writes on the account's plans still in flight, their re-read included. */
export function usePendingPlanWrites(ownerId: string): number {
  return useIsMutating({ mutationKey: queryKeys.accumulationPlans.all(ownerId) });
}

/** After a write that may carry the model too. Also when it is refused: the model may be what changed. */
function rereadModel(queryClient: QueryClient, ownerId: string, model: ModelWrite | undefined): Promise<void> | undefined {
  return model && queryClient.invalidateQueries({ queryKey: queryKeys.modelPortfolio.byOwner(ownerId) });
}

export function useCreateDraftPlan(ownerId: string) {
  const queryClient = useQueryClient();
  return usePlanMutation(ownerId, ({ draft, model }: { draft: AccumulationPlanDraft; model?: ModelWrite }) =>
    createDraftPlan(ownerId, draft, model).finally(() => rereadModel(queryClient, ownerId, model))
  );
}

export function useUpdateDraftPlan(ownerId: string) {
  const queryClient = useQueryClient();
  return usePlanMutation(
    ownerId,
    ({ planId, draft, expectedRevision, model }: { planId: string; draft: AccumulationPlanDraft; expectedRevision: number; model?: ModelWrite }) =>
      updateDraftPlan(planId, draft, expectedRevision, model).finally(() => rereadModel(queryClient, ownerId, model))
  );
}

/** The draft as saved. */
export function useActivatePlan(ownerId: string) {
  return usePlanMutation(ownerId, ({ planId, input }: { planId: string; input: Parameters<typeof activatePlan>[1] }) => activatePlan(planId, input));
}

/** The plan as its window has it, saved draft or new, written and activated at once. */
export function useActivateDraft(ownerId: string) {
  const queryClient = useQueryClient();
  return usePlanMutation(
    ownerId,
    ({ saved, draft, input }: { saved: { planId: string; expectedRevision: number } | null; draft: AccumulationPlanDraft; input: ActivatePlanInput & { model?: ModelWrite } }) =>
      activateDraft(ownerId, saved, draft, input).finally(() => rereadModel(queryClient, ownerId, input.model))
  );
}

/** What closes or reopens a line: by hand, with the trades found in Movimenti, or taking them off it. */
export type PlanLineAction = { kind: 'patch'; patch: PlanLinePatch } | { kind: 'confirm'; trades: AssetTransaction[] } | { kind: 'unlink' };

/**
 * D11: once an installment is closed, its point of the trajectory is measured on the portfolio re-read after the
 * trade. Best effort: without it the point stays «previsto», and nothing the reader did is lost.
 */
async function measureClosedInstallment(queryClient: QueryClient, ownerId: string, targets: AssetAllocationTarget, planId: string, target: PlanLineTarget): Promise<void> {
  if (target.kind !== 'installment') return;
  try {
    const plan = (await getAccumulationPlans(ownerId)).find((p) => p.id === planId);
    const installment = plan?.installments.find((i) => i.index === target.index);
    if (!installment?.confirmedAt || installment.measurement) return;
    const assets = await queryClient.fetchQuery({ ...assetsQueryOptions(ownerId), staleTime: 0 });
    await writeClosingMeasurement(planId, target.index, installment.confirmedAt, buildClassMeasurement(compareAllocations(assets, targets), new Date()));
  } catch (error) {
    console.error('[useAccumulationPlan] closing measurement not written:', error);
  }
}

export function useWritePlanLine(ownerId: string, targets: AssetAllocationTarget) {
  const queryClient = useQueryClient();
  return usePlanMutation(ownerId, async ({ planId, write, action }: { planId: string; write: PlanLineWrite; action: PlanLineAction }) => {
    if (action.kind === 'patch') await writePlanLine(planId, write, action.patch);
    else {
      if (action.kind === 'confirm') await confirmPlanTrades(ownerId, planId, write, action.trades);
      else await unlinkPlanTrades(ownerId, planId, write);
      await queryClient.invalidateQueries({ queryKey: queryKeys.assetTransactions.all(ownerId) });
    }
    await measureClosedInstallment(queryClient, ownerId, targets, planId, write.target);
  });
}

/** After «Registra» has closed the installment's last line (the trade and the line are one write of the server's). */
export function useMeasureInstallment(ownerId: string, targets: AssetAllocationTarget) {
  const queryClient = useQueryClient();
  return usePlanMutation(ownerId, ({ planId, target }: { planId: string; target: PlanLineTarget }) =>
    measureClosedInstallment(queryClient, ownerId, targets, planId, target)
  );
}

export function useRevisePlan(ownerId: string) {
  const queryClient = useQueryClient();
  return usePlanMutation(ownerId, ({ planId, revision, input }: { planId: string; revision: PlanRevisionInput; input: RevisePlanInput }) =>
    revisePlan(planId, revision, input).finally(() => rereadModel(queryClient, ownerId, input.model))
  );
}

export function useClosePlan(ownerId: string) {
  return usePlanMutation(
    ownerId,
    ({ planId, status, expectedRevision }: { planId: string; status: Extract<AccumulationPlanStatus, 'completed' | 'cancelled'>; expectedRevision: number }) =>
      closePlan(planId, status, expectedRevision)
  );
}

export function useReactivatePlan(ownerId: string) {
  return usePlanMutation(ownerId, ({ planId, expectedRevision }: { planId: string; expectedRevision: number }) =>
    reactivatePlan(ownerId, planId, new Date(), expectedRevision)
  );
}

export function useDeleteDraftPlan(ownerId: string) {
  return usePlanMutation(ownerId, ({ planId, expectedRevision }: { planId: string; expectedRevision: number }) => deleteDraftPlan(planId, expectedRevision));
}
