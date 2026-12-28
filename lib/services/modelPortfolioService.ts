/**
 * MODEL PORTFOLIO SERVICE (client SDK) — persistence of the PAC's model portfolio
 * (doc/pac-ottimizzatore/README.md § RM1): ONE document per account, `modelPortfolios/{ownerId}`.
 *
 * Client SDK, `db` from `@/lib/firebase/config`, on the `accumulationPlanService.ts` model. A failed
 * validation or a missing rule is thrown with `userFacingError`, so `describeWriteError` shows the
 * sentence instead of a generic Firestore message (the rule is deployed by hand, see the guide).
 */
import { deleteDoc, doc, getDoc, runTransaction, type DocumentData, type Transaction } from 'firebase/firestore';
import { db } from '@/lib/firebase/config';
import { toDate } from '@/lib/utils/dateHelpers';
import { removeUndefinedDeep } from '@/lib/utils/firestoreData';
import { userFacingError } from '@/lib/utils/dialogNarrative';
import { validateModelWeights } from '@/lib/utils/modelPortfolio';
import { PlanWriteRefusal, assertModelRevision } from '@/lib/utils/accumulationPlanWrites';
import type { OptimizerSnapshot } from '@/types/accumulationPlan';
import type { Asset } from '@/types/assets';
import type { ModelPortfolio, ModelPortfolioInput, ModelPortfolioWeight } from '@/types/modelPortfolio';

export const MODEL_PORTFOLIOS_COLLECTION = 'modelPortfolios';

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

/** The owner's model portfolio, or `null` when none was saved yet. */
export async function getModelPortfolio(ownerId: string): Promise<ModelPortfolio | null> {
  const snapshot = await getDoc(doc(db, MODEL_PORTFOLIOS_COLLECTION, ownerId));
  if (!snapshot.exists()) return null;
  const data = snapshot.data() as Record<string, unknown>;
  return {
    userId: data.userId as string,
    weights: (data.weights ?? []) as ModelPortfolioWeight[],
    origin: data.origin === 'optimizer' ? 'optimizer' : 'manual',
    optimizerSnapshot: toOptimizerSnapshot(data.optimizerSnapshot as Record<string, unknown> | undefined),
    ...(typeof data.revision === 'number' ? { revision: data.revision } : {}),
    updatedAt: toDate(data.updatedAt as never),
  };
}

/** The version of the model a write was decided on (`modelRevision`), and what replaces it, when something does. */
export interface ModelWrite {
  expectedRevision: number | null;
  input?: ModelPortfolioInput;
  allAssets?: Asset[];
}

/** Reads and checks the model inside a transaction: the first half, before any write. */
export async function readModelForWrite(tx: Transaction, ownerId: string, write: ModelWrite): Promise<DocumentData | null> {
  if (write.input) {
    const problem = validateModelWeights(write.input.weights, new Map((write.allAssets ?? []).map((asset) => [asset.id, asset])));
    if (problem) throw userFacingError(problem);
  }
  const snap = await tx.get(doc(db, MODEL_PORTFOLIOS_COLLECTION, ownerId));
  const stored = snap.exists() ? snap.data() : null;
  assertModelRevision(stored, write.expectedRevision);
  return stored;
}

/** The second half: replaces the model, one version up. A no-op when the write only checks. */
export function writeModelInTransaction(tx: Transaction, ownerId: string, write: ModelWrite, stored: DocumentData | null): void {
  if (!write.input) return;
  tx.set(
    doc(db, MODEL_PORTFOLIOS_COLLECTION, ownerId),
    removeUndefinedDeep({
      userId: ownerId,
      weights: write.input.weights,
      origin: write.input.origin,
      optimizerSnapshot: write.input.optimizerSnapshot,
      revision: ((stored?.revision as number | undefined) ?? 0) + 1,
      updatedAt: new Date(),
    }),
  );
}

/**
 * Replaces the model. Refuses (PZ3) Σ ≠ 100 ± 0,01, an unknown asset, a `frozen` asset or a cash account, and a
 * model that is no longer the one the reader had on screen (`expectedRevision`, null = none yet).
 */
export async function saveModelPortfolio(
  ownerId: string,
  input: ModelPortfolioInput,
  allAssets: Asset[],
  expectedRevision: number | null,
): Promise<void> {
  const write: ModelWrite = { expectedRevision, input, allAssets };
  try {
    await runTransaction(db, async (tx) => writeModelInTransaction(tx, ownerId, write, await readModelForWrite(tx, ownerId, write)));
  } catch (error) {
    throw error instanceof PlanWriteRefusal ? userFacingError(error.message) : error;
  }
}

export async function deleteModelPortfolio(ownerId: string): Promise<void> {
  await deleteDoc(doc(db, MODEL_PORTFOLIOS_COLLECTION, ownerId));
}
