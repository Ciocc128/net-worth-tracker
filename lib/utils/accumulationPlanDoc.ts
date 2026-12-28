/**
 * accumulationPlanDoc — an `accumulationPlans` document as the domain reads it (Timestamp → Date at the
 * boundary), for the client service and the server use cases alike.
 */
import { toDate } from '@/lib/utils/dateHelpers';
import type {
  AccumulationPlan,
  AccumulationPlanStatus,
  ClassMeasurement,
  Installment,
  InstallmentLine,
  OptimizerSnapshot,
  PlanBaseline,
  PlanDisposal,
  PlanLiquidity,
  PlanPosition,
  PlanRevision,
} from '@/types/accumulationPlan';
import type { AssetClass } from '@/types/assets';

export const ACCUMULATION_PLANS_COLLECTION = 'accumulationPlans';

function toClassMeasurement(data: Record<string, unknown> | undefined): ClassMeasurement | undefined {
  if (!data) return undefined;
  return {
    measuredAt: toDate(data.measuredAt as never),
    classNotionalEur: (data.classNotionalEur ?? {}) as Partial<Record<AssetClass, number>>,
    marketBaseEur: data.marketBaseEur as number,
  };
}

function toInstallment(data: Record<string, unknown>): Installment {
  return {
    index: data.index as number,
    month: data.month as string,
    lines: (data.lines ?? []) as InstallmentLine[],
    carryInEur: (data.carryInEur ?? {}) as Record<string, number>,
    confirmedAt: data.confirmedAt ? toDate(data.confirmedAt as never) : undefined,
    measurement: toClassMeasurement(data.measurement as Record<string, unknown> | undefined),
    ...(data.recalibrationDismissed
      ? { recalibrationDismissed: data.recalibrationDismissed as Installment['recalibrationDismissed'] }
      : {}),
  };
}

function toRevisions(data: unknown): PlanRevision[] | undefined {
  if (!Array.isArray(data)) return undefined;
  return (data as Record<string, unknown>[]).map((revision) => ({
    at: toDate(revision.at as never),
    fromIndex: revision.fromIndex as number,
    before: revision.before as PlanRevision['before'],
  }));
}

function toOptimizerSnapshot(data: Record<string, unknown> | undefined): OptimizerSnapshot | undefined {
  if (!data) return undefined;
  return {
    computedAt: toDate(data.computedAt as never),
    mode: data.mode as OptimizerSnapshot['mode'],
    settingsUsed: data.settingsUsed as OptimizerSnapshot['settingsUsed'],
    weights: (data.weights ?? []) as OptimizerSnapshot['weights'],
    objectives: (data.objectives ?? []) as OptimizerSnapshot['objectives'],
    ...(Array.isArray(data.conflicts) ? { conflicts: data.conflicts as NonNullable<OptimizerSnapshot['conflicts']> } : {}),
    ...(typeof data.taxCapEur === 'number' ? { taxCapEur: data.taxCapEur } : {}),
    ...(Array.isArray(data.lockedKeys) ? { lockedKeys: data.lockedKeys as string[] } : {}),
  };
}

function toPlanBaseline(data: Record<string, unknown> | undefined): PlanBaseline | undefined {
  if (!data) return undefined;
  return {
    capturedAt: toDate(data.capturedAt as never),
    positionValuesEur: (data.positionValuesEur ?? {}) as Record<string, number>,
    sourceCashEur: data.sourceCashEur as number,
    pricesEur: (data.pricesEur ?? {}) as Record<string, number>,
    measurement: toClassMeasurement(data.measurement as Record<string, unknown>)!,
  };
}

export function docToAccumulationPlan(id: string, data: Record<string, unknown>): AccumulationPlan {
  return {
    id,
    userId: data.userId as string,
    name: data.name as string,
    status: data.status as AccumulationPlanStatus,
    ...(typeof data.revision === 'number' ? { revision: data.revision } : {}),
    startMonth: data.startMonth as string,
    months: data.months as number,
    liquidity: data.liquidity as PlanLiquidity,
    positions: (data.positions ?? []) as PlanPosition[],
    disposals: (data.disposals ?? []) as PlanDisposal[],
    baseline: toPlanBaseline(data.baseline as Record<string, unknown> | undefined),
    installments: ((data.installments ?? []) as Record<string, unknown>[]).map(toInstallment),
    residualEur: data.residualEur as number | undefined,
    optimizerSnapshot: toOptimizerSnapshot(data.optimizerSnapshot as Record<string, unknown> | undefined),
    revisions: toRevisions(data.revisions),
    createdAt: toDate(data.createdAt as never),
    updatedAt: toDate(data.updatedAt as never),
    activatedAt: data.activatedAt ? toDate(data.activatedAt as never) : undefined,
    closedAt: data.closedAt ? toDate(data.closedAt as never) : undefined,
  };
}
