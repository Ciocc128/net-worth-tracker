/**
 * ACCUMULATION PLAN SERVICE (client SDK) — persistence for the PAC (Accumulo) tile.
 *
 * One document per plan in `accumulationPlans`, on the `pensionContributionService.ts` model:
 * client SDK, `db` from `@/lib/firebase/config`, reads filtered by `userId` equality only (no
 * `orderBy`, no composite index — the sort by `createdAt` happens in memory, same reasoning as
 * `getPensionContributions`).
 *
 * A client-SDK transaction can `tx.get()` a specific document ref but never run a query, so D12
 * (at most one plan in `draft`/`active` per account) is enforced with a best-effort pre-read in
 * `createDraftPlan`, not atomically — the same limit every other client-SDK write in this codebase
 * accepts. `updateDraftPlan` and `activatePlan` DO have a `planId`, so their own status guard runs
 * inside a `runTransaction`.
 *
 * Errors meant for the user are thrown with `userFacingError` (`lib/utils/dialogNarrative.ts`), so
 * `describeWriteError` can surface them verbatim instead of a generic Firestore message.
 */
import {
  collection,
  deleteField,
  doc,
  getDocs,
  query,
  runTransaction,
  where,
  type Transaction,
} from 'firebase/firestore';
import { db } from '@/lib/firebase/config';
import { removeUndefinedDeep } from '@/lib/utils/firestoreData';
import { userFacingError } from '@/lib/utils/dialogNarrative';
import { accumulationPlanDraftSchema, validateDraftAgainstAssets } from '@/lib/utils/accumulationPlanSchema';
import { describeDraftIssue, ACCUMULO_REACTIVATE_REFUSED } from '@/lib/utils/accumulationNarrative';
import { canReactivatePlan } from '@/lib/utils/accumuloSummary';
import {
  resolvePositionStates,
  proceedsOfDisposal,
  computeUsableLiquidity,
  computeAvailability,
  consecutiveSlots,
  scheduleInstallments,
  buildClassMeasurement,
  type PlanDeps,
  type AllocationCompare,
  type PlanRevisionInput,
} from '@/lib/utils/accumulationPlanUtils';
import { buildRevisedPlan } from '@/lib/utils/accumulationLivePlan';
import { ACCUMULATION_PLANS_COLLECTION, docToAccumulationPlan } from '@/lib/utils/accumulationPlanDoc';
import {
  PlanWriteRefusal,
  applyLineWrite,
  assertCashCovers,
  assertRevision,
  lineWriteFields,
  readSourceCash,
  toShownTrade,
  type PlanLinePatch,
  type PlanLineWrite,
} from '@/lib/utils/accumulationPlanWrites';
import { parseWriteResponse } from '@/lib/services/assetTransactionService';
import { authenticatedFetch } from '@/lib/utils/authFetch';
import { readModelForWrite, writeModelInTransaction, type ModelWrite } from '@/lib/services/modelPortfolioService';
import type {
  AccumulationPlan,
  AccumulationPlanDraft,
  AccumulationPlanStatus,
  ClassMeasurement,
  PlanBaseline,
  PlanDisposal,
} from '@/types/accumulationPlan';
import type { AssetTransaction } from '@/types/assetTransactions';
import type { Asset, AssetAllocationTarget } from '@/types/assets';

/**
 * A transaction on the plan as stored now. `PlanWriteRefusal` carries the reader's sentence, so it is marked
 * user-facing here, once.
 */
async function runPlanTransaction<T>(planId: string, body: (tx: Transaction, plan: AccumulationPlan) => Promise<T>): Promise<T> {
  const ref = doc(db, ACCUMULATION_PLANS_COLLECTION, planId);
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) throw userFacingError('Il piano non esiste più.');
      return body(tx, docToAccumulationPlan(snap.id, snap.data() as Record<string, unknown>));
    });
  } catch (error) {
    throw error instanceof PlanWriteRefusal ? userFacingError(error.message) : error;
  }
}

const planRef = (planId: string) => doc(db, ACCUMULATION_PLANS_COLLECTION, planId);
const nextRevision = (plan: AccumulationPlan) => (plan.revision ?? 0) + 1;

/** The source accounts' balance now, read inside the transaction (§ 5.4, Copertura). */
async function readSourceCashIn(tx: Transaction, plan: AccumulationPlan): Promise<number> {
  const snaps = await Promise.all(plan.liquidity.sourceCashAssetIds.map((id) => tx.get(doc(db, 'assets', id))));
  return readSourceCash(plan, snaps.flatMap((snap) => (snap.exists() ? [{ ...(snap.data() as Asset), id: snap.id }] : [])));
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/** All of an owner's plans, newest first. Sorted in memory — see the module note on query shape. */
export async function getAccumulationPlans(ownerId: string): Promise<AccumulationPlan[]> {
  const snapshot = await getDocs(
    query(collection(db, ACCUMULATION_PLANS_COLLECTION), where('userId', '==', ownerId))
  );
  return snapshot.docs
    .map((snap) => docToAccumulationPlan(snap.id, snap.data() as Record<string, unknown>))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

/** What the window edits: the same fields in a new draft, in a saved one and in the plan it activates. */
const draftFields = (draft: AccumulationPlanDraft) => ({
  name: draft.name,
  startMonth: draft.startMonth,
  months: draft.months,
  liquidity: draft.liquidity,
  positions: draft.positions,
  disposals: draft.disposals,
  optimizerSnapshot: draft.optimizerSnapshot,
});

function newDraftFields(ownerId: string, draft: AccumulationPlanDraft): Omit<AccumulationPlan, 'id'> {
  const now = new Date();
  return { userId: ownerId, status: 'draft', ...draftFields(draft), installments: [], createdAt: now, updatedAt: now };
}

/** D12, best effort: a client transaction cannot run the query. */
async function assertNoOpenPlan(ownerId: string): Promise<void> {
  const existing = await getAccumulationPlans(ownerId);
  if (existing.some((plan) => plan.status === 'draft' || plan.status === 'active')) {
    throw userFacingError('Esiste già un piano di accumulo in bozza o attivo: chiudilo prima di crearne un altro.');
  }
}

/**
 * Validate the draft's shape and write it as a new `draft` plan with an empty calendar. With `model`, the change of
 * instrument the reader made on both is written in the same transaction (D-SP12).
 */
export async function createDraftPlan(ownerId: string, draft: AccumulationPlanDraft, model?: ModelWrite): Promise<string> {
  accumulationPlanDraftSchema.parse(draft);
  await assertNoOpenPlan(ownerId);
  const payload = removeUndefinedDeep(newDraftFields(ownerId, draft));
  const docRef = doc(collection(db, ACCUMULATION_PLANS_COLLECTION));
  try {
    await runTransaction(db, async (tx) => {
      const storedModel = model ? await readModelForWrite(tx, ownerId, model) : null;
      tx.set(docRef, payload);
      if (model) writeModelInTransaction(tx, ownerId, model, storedModel);
    });
  } catch (error) {
    throw error instanceof PlanWriteRefusal ? userFacingError(error.message) : error;
  }
  return docRef.id;
}

/**
 * Replace a draft's editable fields — refused once the plan has left `draft`. Returns the draft's new revision.
 * `model`: as in `createDraftPlan`.
 */
export async function updateDraftPlan(planId: string, draft: AccumulationPlanDraft, expectedRevision: number, model?: ModelWrite): Promise<number> {
  accumulationPlanDraftSchema.parse(draft);
  return runPlanTransaction(planId, async (tx, plan) => {
    if (plan.status !== 'draft') throw userFacingError('Il piano non è più una bozza: non può essere modificato da qui.');
    assertRevision(plan, expectedRevision);
    const storedModel = model ? await readModelForWrite(tx, plan.userId, model) : null;
    tx.update(
      planRef(planId),
      removeUndefinedDeep({
        ...draftFields(draft),
        revision: nextRevision(plan),
        updatedAt: new Date(),
      })
    );
    if (model) writeModelInTransaction(tx, plan.userId, model, storedModel);
    return nextRevision(plan);
  });
}

export interface ActivatePlanInput {
  allAssets: Asset[];
  targets: AssetAllocationTarget;
  compare: AllocationCompare;
  deps: PlanDeps;
  today: Date;
}

/**
 * What activating `plan` writes: the disposals' proceeds and the buy prices frozen at today's market, the calendar
 * (`scheduleInstallments`) and the baseline measurement (month 0 of the trajectory, D11). It only reads.
 */
async function activationFields(tx: Transaction, plan: AccumulationPlan, input: ActivatePlanInput) {
  const { allAssets, targets, compare, deps, today } = input;
  const assetsById = new Map(allAssets.map((asset) => [asset.id, asset]));
  const liquidity = computeUsableLiquidity(plan.liquidity, assetsById, plan.disposals, plan.months, deps);
  assertCashCovers(await readSourceCashIn(tx, plan), liquidity.sourceCashEur);

  const disposals: PlanDisposal[] = plan.disposals.map((disposal) => ({
    ...disposal,
    estimatedProceedsEur: proceedsOfDisposal(disposal, assetsById.get(disposal.assetId), deps),
  }));
  const states = resolvePositionStates(plan.positions, assetsById, deps, disposals);
  const { installments, residualEur } = scheduleInstallments({
    states,
    slots: consecutiveSlots(plan.startMonth, plan.months),
    availability: computeAvailability({
      sourceCashEur: liquidity.sourceCashEur, liquidity: plan.liquidity, disposals, committed: [], assetsById, deps, currentIndex: 1, lastIndex: plan.months,
    }),
  });

  const positionValuesEur: Record<string, number> = {};
  const pricesEur: Record<string, number> = {};
  for (const state of states) {
    positionValuesEur[state.positionId] = state.currentValueEur;
    if (!state.unpriced) pricesEur[state.buyAssetId] = state.buyPriceEur;
  }

  const baseline: PlanBaseline = {
    capturedAt: today,
    positionValuesEur,
    sourceCashEur: liquidity.sourceCashEur,
    pricesEur,
    measurement: buildClassMeasurement(compare(allAssets, targets), today),
  };

  return { status: 'active' as AccumulationPlanStatus, disposals, installments, residualEur, baseline, activatedAt: today, updatedAt: today };
}

/** Turn the saved draft into the active plan, in one transaction that confirms it is still the one the reader saw. */
export async function activatePlan(planId: string, input: ActivatePlanInput & { expectedRevision: number }): Promise<void> {
  await runPlanTransaction(planId, async (tx, plan) => {
    if (plan.status !== 'draft') throw userFacingError('Solo una bozza può essere attivata.');
    assertRevision(plan, input.expectedRevision);
    tx.update(planRef(planId), removeUndefinedDeep({ ...(await activationFields(tx, plan, input)), revision: nextRevision(plan) }));
  });
}

/**
 * «Attiva il piano» from its window: what the reader composed becomes the active plan, over the saved draft or as a
 * new document, and the model takes the same change of instrument. One transaction (D-SP14, case 17): refused, it
 * leaves neither a draft on a model that is no longer there nor half of the change. Returns the plan's id.
 */
export async function activateDraft(
  ownerId: string,
  saved: { planId: string; expectedRevision: number } | null,
  draft: AccumulationPlanDraft,
  input: ActivatePlanInput & { model?: ModelWrite }
): Promise<string> {
  accumulationPlanDraftSchema.parse(draft);
  const readModel = (tx: Transaction, owner: string) => (input.model ? readModelForWrite(tx, owner, input.model) : null);

  if (saved) {
    await runPlanTransaction(saved.planId, async (tx, plan) => {
      if (plan.status !== 'draft') throw userFacingError('Solo una bozza può essere attivata.');
      assertRevision(plan, saved.expectedRevision);
      const storedModel = await readModel(tx, plan.userId);
      const fields = await activationFields(tx, { ...plan, ...draftFields(draft) }, input);
      tx.update(planRef(saved.planId), removeUndefinedDeep({ ...draftFields(draft), ...fields, revision: nextRevision(plan) }));
      if (input.model) writeModelInTransaction(tx, plan.userId, input.model, storedModel);
    });
    return saved.planId;
  }

  await assertNoOpenPlan(ownerId);
  const docRef = doc(collection(db, ACCUMULATION_PLANS_COLLECTION));
  const created = newDraftFields(ownerId, draft);
  try {
    await runTransaction(db, async (tx) => {
      const storedModel = await readModel(tx, ownerId);
      const fields = await activationFields(tx, { id: docRef.id, ...created }, input);
      tx.set(docRef, removeUndefinedDeep({ ...created, ...fields }));
      if (input.model) writeModelInTransaction(tx, ownerId, input.model, storedModel);
    });
  } catch (error) {
    throw error instanceof PlanWriteRefusal ? userFacingError(error.message) : error;
  }
  return docRef.id;
}

/**
 * Close a line or a sale by hand, skip it, or take that back. A line LINKED to a ledger trade goes through the
 * server instead (`confirmPlanTrades`, `unlinkPlanTrades`): the trade's `planRef` can only be written there.
 */
export async function writePlanLine(planId: string, write: PlanLineWrite, patch: PlanLinePatch): Promise<void> {
  await runPlanTransaction(planId, async (tx, plan) => {
    const sourceCashEur = write.calendar ? await readSourceCashIn(tx, plan) : 0;
    const updated = applyLineWrite(plan, write, patch, { sourceCashEur, now: new Date() });
    tx.update(planRef(planId), removeUndefinedDeep(lineWriteFields(updated)));
  });
}

async function postPlanLines(planId: string, body: object): Promise<void> {
  const response = await authenticatedFetch(`/api/accumulation-plans/${encodeURIComponent(planId)}/lines`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  await parseWriteResponse(response, 'Il piano non è stato aggiornato. Riprova.');
}

/** «Conferma»: the trades, as shown, become the line's (one server transaction, § 5.4). */
export function confirmPlanTrades(ownerId: string, planId: string, write: PlanLineWrite, trades: AssetTransaction[]): Promise<void> {
  return postPlanLines(planId, { userId: ownerId, action: 'confirm', ...write, trades: trades.map(toShownTrade) });
}

/** «Scollega»: the line is to do again, its trades stay in Movimenti. */
export function unlinkPlanTrades(ownerId: string, planId: string, write: PlanLineWrite): Promise<void> {
  return postPlanLines(planId, { userId: ownerId, action: 'unlink', ...write });
}

/**
 * D11: freezes the trajectory's point of a closed installment, on the portfolio its trades have already updated.
 * It belongs to ONE closing, named by its `confirmedAt`: when the installment is open again, was closed again since
 * or is already measured, nothing is written.
 */
export async function writeClosingMeasurement(planId: string, index: number, closedAt: Date, measurement: ClassMeasurement): Promise<void> {
  await runPlanTransaction(planId, async (tx, plan) => {
    const installment = plan.installments.find((i) => i.index === index);
    if (installment?.confirmedAt?.getTime() !== closedAt.getTime() || installment.measurement) return;
    const installments = plan.installments.map((i) => (i === installment ? { ...i, measurement } : i));
    tx.update(planRef(planId), removeUndefinedDeep({ installments, revision: nextRevision(plan), updatedAt: new Date() }));
  });
}

export interface RevisePlanInput {
  allAssets: Asset[];
  deps: PlanDeps;
  today: Date;
  transactions: AssetTransaction[];
  /** Proposed trades the reader turned down (`LivePlanInput.ignored`). */
  ignored?: ReadonlySet<string>;
  expectedRevision: number;
  /** The model the weights were chosen against; `input` when it is written too. */
  model: ModelWrite;
}

/**
 * RP4 «Rivedi il piano»: re-reads the plan and the model inside the transaction, refuses anything but the
 * `active` plan the reader saw, validates the revised plan against the live portfolio and writes the new
 * calendar of the rewritable installments (`buildRevisedPlan`).
 */
export async function revisePlan(planId: string, revision: PlanRevisionInput, input: RevisePlanInput): Promise<void> {
  const { allAssets, deps, today, transactions, ignored } = input;
  const assetsById = new Map(allAssets.map((asset) => [asset.id, asset]));

  await runPlanTransaction(planId, async (tx, plan) => {
    if (plan.status !== 'active') throw userFacingError('Solo un piano attivo può essere rivisto.');
    assertRevision(plan, input.expectedRevision);

    const result = buildRevisedPlan(plan, revision, { assetsById, deps, today, transactions, ignored });
    if (!result.ok) {
      throw userFacingError(
        'assetId' in result
          ? describeDraftIssue({ code: result.issue, label: assetsById.get(result.assetId)?.name ?? result.assetId })
          : describeDraftIssue({ code: result.issue })
      );
    }
    assertCashCovers(await readSourceCashIn(tx, result.plan), result.liquidity.sourceCashEur);
    const storedModel = await readModelForWrite(tx, plan.userId, input.model);

    const issues = validateDraftAgainstAssets(
      {
        name: result.plan.name,
        startMonth: result.plan.startMonth,
        months: result.plan.months,
        liquidity: result.plan.liquidity,
        positions: result.plan.positions,
        // Executed sales already left the ledger, skipped ones never will: only the pending ones are checked.
        disposals: result.plan.disposals.filter((d) => d.status === 'planned'),
      },
      assetsById,
      result.toConfirm
    );
    if (issues.length > 0) throw userFacingError(issues[0].message);

    tx.update(
      planRef(planId),
      removeUndefinedDeep({
        months: result.plan.months,
        liquidity: result.plan.liquidity,
        positions: result.plan.positions,
        disposals: result.plan.disposals,
        installments: result.plan.installments,
        residualEur: result.plan.residualEur,
        revisions: result.plan.revisions,
        revision: nextRevision(plan),
        updatedAt: today,
      })
    );
    writeModelInTransaction(tx, plan.userId, input.model, storedModel);
  });
}

/** Close a plan (`completed` or `cancelled`) — no further edits after this. */
export async function closePlan(
  planId: string,
  status: Extract<AccumulationPlanStatus, 'completed' | 'cancelled'>,
  expectedRevision: number
): Promise<void> {
  await runPlanTransaction(planId, async (tx, plan) => {
    if (plan.status !== 'active') throw new PlanWriteRefusal();
    assertRevision(plan, expectedRevision);
    const now = new Date();
    tx.update(planRef(planId), { status, closedAt: now, revision: nextRevision(plan), updatedAt: now });
  });
}

/**
 * AL12 «Riattiva»: an interrupted plan goes back to `active`, `closedAt` removed. The transaction re-reads
 * the plan and re-checks its own conditions (`cancelled`, stopped under 30 days ago); "no other plan is open"
 * is read just before it, because a client transaction cannot run a query. The months already past come
 * back `late` for the matcher, as they were before the stop.
 */
export async function reactivatePlan(ownerId: string, planId: string, today: Date, expectedRevision: number): Promise<void> {
  const plans = await getAccumulationPlans(ownerId);
  await runPlanTransaction(planId, async (tx, plan) => {
    if (!canReactivatePlan(plan, plans.filter((other) => other.id !== planId), today)) throw userFacingError(ACCUMULO_REACTIVATE_REFUSED);
    assertRevision(plan, expectedRevision);
    tx.update(planRef(planId), { status: 'active' as AccumulationPlanStatus, closedAt: deleteField(), revision: nextRevision(plan), updatedAt: new Date() });
  });
}

/** Delete a plan still in `draft`, and still the draft the reader saw: another window may have saved changes to it. */
export async function deleteDraftPlan(planId: string, expectedRevision: number): Promise<void> {
  await runPlanTransaction(planId, async (tx, plan) => {
    if (plan.status !== 'draft') throw userFacingError('Solo una bozza può essere eliminata da qui.');
    assertRevision(plan, expectedRevision);
    tx.delete(planRef(planId));
  });
}
