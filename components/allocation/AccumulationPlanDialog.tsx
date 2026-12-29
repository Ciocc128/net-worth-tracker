'use client';

/**
 * AccumulationPlanDialog — the plan's one window (doc/accumulo-semplice/README.md § 5.5, § 6, D-SP3): create a plan, edit
 * its draft, «Cambia il piano» on a running one. Money and instruments on the left, «Cosa cambia» on the right, and
 * every figure from the calendar the save would write.
 *
 * The weights are the model portfolio's or the plan's own (`accumulationPlanEdit`): there is no field for them.
 *
 * A caller mounts it when it opens. The plan and the model it opened on are kept, so a re-read of the page never
 * throws away what the reader is choosing, and a version saved elsewhere refuses the save (D-SP14).
 */
import { useDeferredValue, useMemo, useState } from 'react';
import { toast } from 'sonner';
import type { Asset, AssetAllocationTarget } from '@/types/assets';
import type { ModelPortfolio } from '@/types/modelPortfolio';
import type { AccumulationPlan, AccumulationPlanDraft, OptimizerSnapshot, PlanDisposal, PlanPosition } from '@/types/accumulationPlan';
import type { RebalanceBand } from '@/lib/utils/allocationUtils';
import {
  addMonths,
  buildDraftPreview,
  diffRevisionDisposals,
  isIntactInstallment,
  listAddableAssets,
  selectRewritableInstallments,
  toMonthKey,
  type DraftPreview,
  type PlanRevisionInput,
} from '@/lib/utils/accumulationPlanUtils';
import {
  applyEdit,
  availableSources,
  changeSource,
  isUnchangedSale,
  lockedSales,
  moveSale,
  openPlanEdit,
  replaceInstrument,
  separateInstruments,
  setSale,
  type PlanEdit,
  type PlanEditContext,
} from '@/lib/utils/accumulationPlanEdit';
import { buildCurrentPreview, buildRevisionPreview, type RevisedPlanResult } from '@/lib/utils/accumulationLivePlan';
import { validateDraftAgainstAssets } from '@/lib/utils/accumulationPlanSchema';
import { modelRevision } from '@/lib/utils/accumulationPlanWrites';
import { planFigureProblem } from '@/lib/utils/allocationFigures';
import type { TypedFigure } from '@/lib/utils/numberInput';
import { compareAllocations } from '@/lib/services/assetAllocationService';
import type { ModelWrite } from '@/lib/services/modelPortfolioService';
import { useActivatePlan, useCreateDraftPlan, useRevisePlan, useUpdateDraftPlan } from '@/lib/hooks/useAccumulationPlan';
import { useAnnualCashflow } from '@/lib/hooks/useAnnualCashflow';
import { useAssetLedgerMeta, useAssetTransactions } from '@/lib/hooks/useAssetTransactions';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import type { LiveAccumulo } from '@/lib/hooks/useLiveAccumuloPlan';
import { describeModalStatus, describeWriteError, type ModalStatus } from '@/lib/utils/dialogNarrative';
import {
  ACCUMULO_ACTION_CANCEL,
  ACCUMULO_ACTION_SAVE_DRAFT,
  DELETED_INSTRUMENT_LABEL,
  describeDraftIssue,
  describeInsufficientLiquidityWarning,
  describeSuggestedInflow,
  describeUnpricedWarning,
  suggestMonthlyInflow,
} from '@/lib/utils/accumulationNarrative';
import {
  PLAN_ACTION_ACTIVATE,
  PLAN_ACTION_SAVE,
  PLAN_MODEL_CHANGES_NOTE,
  PLAN_NEEDS_MODEL_READING,
  PLAN_NOTHING_TO_BUY,
  PLAN_READING_NEW_ASSET,
  PLAN_TITLE_DRAFT,
  PLAN_TITLE_NEW,
  PLAN_TITLE_REVISE,
  describeFinalLeverage,
  describeMoneyToInvest,
  describeNewPlan,
  describeRewrite,
  planCoveragePct,
  selectInstrumentRows,
  selectMonthRows,
  summarizePlanChange,
} from '@/lib/utils/planDialogView';
import { Button } from '@/components/ui/button';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { AssetDialog } from '@/components/assets/AssetDialog';
import { DEPS } from '@/components/allocation/tiles/accumuloShared';
import { DEFAULT_PLAN_NAME, PlanMoneyFields } from '@/components/allocation/plan/PlanMoneyFields';
import { PlanInstruments, type InstrumentActions, type ReplacementOption } from '@/components/allocation/plan/PlanInstruments';
import { PlanChangePanel } from '@/components/allocation/plan/PlanChangePanel';
import { PlanMonths } from '@/components/allocation/plan/PlanMonths';

interface AccumulationPlanDialogProps {
  open: boolean;
  onClose: () => void;
  ownerId: string;
  /** The draft or the running plan being edited, as saved; `null` for a new one. */
  plan: AccumulationPlan | null;
  allAssets: Asset[];
  targets: AssetAllocationTarget;
  band: RebalanceBand;
  /** deriveTargetLeverageRatio(targets). */
  targetLeverageRatio: number;
  /** An instrument was created from here: the page must read its assets again. */
  onAssetsChanged: () => void;
  onSaved: (planId: string) => void;
  /** A new plan on the weights `IdealCompositionDialog` has just calculated, instead of the model's. */
  seedDraft?: { positions: PlanPosition[]; disposals?: PlanDisposal[]; optimizerSnapshot?: OptimizerSnapshot };
  model?: ModelPortfolio | null;
  /** AL15 «Rivedi dal modello»: the window opens on the model's weights whatever the plan's are. */
  reviseFromModel?: boolean;
  /** «Cambia il piano» on an ACTIVE plan: the page's live reads, so that window and page print the same figures. */
  revise?: Pick<LiveAccumulo, 'currentIndex' | 'today' | 'transactions' | 'ignored'>;
}

const NEW_PLAN_MONTHS = 12;
const MAX_MONTHS = 60;
/** About 1120px (§ 6): the instruments' table and «Cosa cambia» side by side. */
const DIALOG_CLASS = 'sm:max-w-[1120px]';

/** The plan's money and months as the window opens; the instruments are the edit's. A revision starts at the first installment it can rewrite (D-SP19). */
function openDraft(plan: AccumulationPlan | null, currentIndex: number | null): AccumulationPlanDraft {
  if (!plan) {
    return {
      name: DEFAULT_PLAN_NAME, startMonth: addMonths(toMonthKey(new Date()), 1), months: NEW_PLAN_MONTHS,
      liquidity: { sourceCashAssetIds: [], reserveEur: 0, monthlyInflowEur: 0 }, positions: [], disposals: [],
    };
  }
  const first = currentIndex === null ? undefined : selectRewritableInstallments(plan, currentIndex)[0];
  return {
    name: plan.name,
    startMonth: first?.month ?? plan.startMonth,
    months: first ? plan.months - (first.index - 1) : plan.months,
    liquidity: plan.liquidity,
    positions: plan.positions,
    disposals: plan.disposals,
  };
}

/** RP4/AL11: the revision writes the new sales and the changes to the saved ones; executed sales stay as they are. */
function revisionOf(plan: AccumulationPlan, from: AccumulationPlanDraft): PlanRevisionInput {
  const changes = diffRevisionDisposals(plan, from.disposals);
  return {
    monthlyInflowEur: from.liquidity.monthlyInflowEur,
    reserveEur: from.liquidity.reserveEur,
    remainingMonths: from.months,
    positions: from.positions,
    disposals: changes.newDisposals,
    sourceCashAssetIds: from.liquidity.sourceCashAssetIds,
    removedDisposalAssetIds: changes.removedDisposalAssetIds,
    movedDisposalMonthIndexes: changes.movedDisposalMonthIndexes,
  };
}

function describeRefusal(result: Extract<RevisedPlanResult, { ok: false }>, assetsById: Map<string, Asset>): string {
  return result.issue === 'duplicate_asset'
    ? describeDraftIssue({ code: result.issue, label: assetsById.get(result.assetId)?.name ?? DELETED_INSTRUMENT_LABEL })
    : describeDraftIssue({ code: result.issue });
}

export function AccumulationPlanDialog({
  open, onClose, ownerId, plan: planNow, allAssets, targets, band, targetLeverageRatio, onAssetsChanged, onSaved, seedDraft, model: modelNow = null, revise, reviseFromModel = false,
}: AccumulationPlanDialogProps) {
  const isDemo = useDemoMode();
  const [plan] = useState(planNow);
  const [model] = useState(modelNow);
  const context: PlanEditContext = { plan, seed: seedDraft, model, allAssets, deps: DEPS };

  const [draft, setDraft] = useState<AccumulationPlanDraft>(() => openDraft(plan, revise?.currentIndex ?? null));
  const [edit, setEdit] = useState<PlanEdit>(() => openPlanEdit(context, reviseFromModel));
  const [typed, setTyped] = useState<Record<string, TypedFigure>>({});
  const [status, setStatus] = useState<ModalStatus>({ phase: 'idle' });
  /** The position waiting for the instrument «+ Nuovo asset» is creating. */
  const [newAssetFor, setNewAssetFor] = useState<string | null>(null);
  const [createdAssetIds, setCreatedAssetIds] = useState<string[]>([]);
  // The draft once written: an activation refused after it is tried again on that draft, never on a second one.
  const [written, setWritten] = useState<{ planId: string; revision: number } | null>(plan && { planId: plan.id, revision: plan.revision ?? 0 });

  const assetsById = useMemo(() => new Map(allAssets.map((asset) => [asset.id, asset])), [allAssets]);
  const cashAccounts = useMemo(() => allAssets.filter((asset) => asset.assetClass === 'cash'), [allAssets]);
  const sources = availableSources(context);
  const optimizerSnapshot = edit.source === 'model' ? model?.optimizerSnapshot : (plan?.optimizerSnapshot ?? seedDraft?.optimizerSnapshot);
  const full = useMemo(() => ({ ...applyEdit(draft, edit, assetsById), optimizerSnapshot }), [draft, edit, assetsById, optimizerSnapshot]);

  // ── What the choices lead to ───────────────────────────────────────────────

  const today = revise?.today;
  const transactions = revise?.transactions;
  const ignored = revise?.ignored;
  const previewContext = useMemo(() => ({ allAssets, assetsById, targets, band, compare: compareAllocations, deps: DEPS }), [allAssets, assetsById, targets, band]);
  const running = useMemo(
    () => (plan && today && transactions ? { plan, context: { ...previewContext, today, transactions, ignored } } : null),
    [plan, today, transactions, ignored, previewContext],
  );
  const now = useMemo(() => running && buildCurrentPreview(running.plan, running.context), [running]);
  // The typing never waits for the calendar.
  const settled = useDeferredValue(full);
  const { preview, refusal } = useMemo((): { preview: DraftPreview | null; refusal: string | null } => {
    if (running) {
      const result = buildRevisionPreview(running.plan, revisionOf(running.plan, settled), running.context);
      return result.ok ? { preview: result.preview, refusal: null } : { preview: null, refusal: describeRefusal(result, assetsById) };
    }
    const readable = settled.positions.length > 0 && settled.months >= 1 && settled.months <= MAX_MONTHS;
    return { preview: readable ? buildDraftPreview({ draft: settled, ...previewContext }) : null, refusal: null };
  }, [running, settled, previewContext, assetsById]);

  const locked = useMemo(() => (revise ? lockedSales(plan) : new Set<string>()), [revise, plan]);
  const rows = useMemo(
    () => selectInstrumentRows({ positions: settled.positions, disposals: settled.disposals, preview, assetsById, lockedSaleIds: locked, deps: DEPS }),
    [settled, preview, assetsById, locked],
  );
  const change = useMemo(() => preview && summarizePlanChange(now, preview), [now, preview]);
  const coveragePct = preview && planCoveragePct(preview);
  const unpriced = (preview?.unpricedPositionIds ?? []).flatMap((id) => full.positions.find((position) => position.id === id && position.targetPercentage > 0)?.label ?? []);

  // ── The reading: what stops the save, or what the save does ────────────────

  const issues = useMemo(() => validateDraftAgainstAssets(full, assetsById), [full, assetsById]);
  const figureProblem = planFigureProblem(full, typed, assetsById, locked);
  const reading = createdAssetIds.some((id) => !assetsById.has(id));
  const nothingToBuy = full.positions.every((position) => position.targetPercentage <= 0) && full.disposals.some((disposal) => disposal.quantity === undefined);
  const problem =
    figureProblem ??
    (sources.length === 0 ? PLAN_NEEDS_MODEL_READING : reading ? PLAN_READING_NEW_ASSET : nothingToBuy ? PLAN_NOTHING_TO_BUY : (issues[0]?.message ?? refusal));
  const months = Array.from({ length: Math.min(Math.max(draft.months, 0), MAX_MONTHS) }, (_, i) => addMonths(draft.startMonth, i));
  const describeAct = () => {
    if (!revise || !plan) return describeNewPlan(months);
    const kept = plan.installments.filter((i) => i.month < draft.startMonth || !isIntactInstallment(i)).map((i) => i.month);
    return describeRewrite(months.filter((month) => !kept.includes(month)), kept);
  };
  const busy = status.phase === 'submitting';
  const blocked = isDemo || busy || problem !== null;

  // ── The reader's changes ───────────────────────────────────────────────────

  const untype = (assetId: string) => setTyped((current) => Object.fromEntries(Object.entries(current).filter(([key]) => key !== `sale:${assetId}`)));
  const sell = (assetId: string, sale: { quantity?: number } | null) => {
    const asset = assetsById.get(assetId);
    if (asset) setEdit((current) => setSale(current, asset, sale, DEPS));
  };
  const actions: InstrumentActions = {
    replace: (positionId, assetId) => setEdit((current) => replaceInstrument(current, positionId, assetId, allAssets)),
    replaceWithNew: setNewAssetFor,
    split: (positionId) => setEdit((current) => separateInstruments(current, positionId, allAssets, DEPS)),
    sellPart: (assetId, quantity, next) => {
      const key = `sale:${assetId}`;
      setTyped((current) => ({ ...current, [key]: next }));
      sell(assetId, { quantity });
    },
    sellAll: (assetId) => {
      untype(assetId);
      sell(assetId, {});
    },
    keep: (assetId) => {
      untype(assetId);
      sell(assetId, null);
    },
    moveSale: (assetId, monthIndex) => setEdit((current) => moveSale(current, assetId, monthIndex)),
  };

  // AL10: only the ledger tells a never-bought instrument from a sold-out one. A running plan has already read it.
  const ledgerMetaQuery = useAssetLedgerMeta(revise ? undefined : ownerId);
  const tradesQuery = useAssetTransactions(ownerId, undefined, { enabled: !revise && !!ledgerMetaQuery.data });
  const trades = transactions ?? (ledgerMetaQuery.data ? tradesQuery.data : undefined);
  const tradedAssetIds = useMemo(() => (trades ? new Set(trades.map((trade) => trade.assetId)) : null), [trades]);
  /** What can buy in a position's place: anything tradable, but not a member of another group nor an instrument being sold. */
  const optionsFor = (positionId: string): ReplacementOption[] => {
    const buyer = full.positions.find((position) => position.id === positionId)?.buyAssetId;
    const groups = edit.composition.filter((position) => position.id !== positionId && position.memberAssetIds.length > 1);
    const weighted = new Set(edit.composition.filter((position) => position.id !== positionId && position.targetPercentage > 0).map((position) => position.buyAssetId));
    return listAddableAssets(allAssets, { positions: groups, disposals: edit.disposals }, tradedAssetIds)
      .filter(({ asset }) => asset.id !== buyer)
      .map((entry) => ({ ...entry, inPlan: weighted.has(entry.asset.id) }))
      .sort((a, b) => Number(a.inPlan) - Number(b.inPlan));
  };

  // RP7: offered to a plan being made, or to a running one without an inflow.
  const wantsSuggestion = !revise || draft.liquidity.monthlyInflowEur === 0;
  const cashflowQuery = useAnnualCashflow(ownerId, { enabled: wantsSuggestion });
  const suggested = suggestMonthlyInflow(cashflowQuery.data?.annualSavings ?? 0);
  const suggestion =
    wantsSuggestion && cashflowQuery.data && suggested > 0 && suggested !== draft.liquidity.monthlyInflowEur
      ? { monthlyEur: suggested, text: describeSuggestedInflow(suggested, cashflowQuery.data.referenceYear, cashflowQuery.data.isAnnualized) }
      : null;

  // ── Saving ─────────────────────────────────────────────────────────────────

  const createMutation = useCreateDraftPlan(ownerId);
  const updateMutation = useUpdateDraftPlan(ownerId);
  const activateMutation = useActivatePlan(ownerId);
  const reviseMutation = useRevisePlan(ownerId);

  /** The model as the window opened on it, with what replaces it when an instrument changed on both (D-SP12). */
  const modelWrite = (): ModelWrite => ({
    expectedRevision: modelRevision(model),
    ...(edit.modelChanged && edit.model ? { input: { weights: edit.model, origin: 'manual' as const, optimizerSnapshot: model?.optimizerSnapshot }, allAssets } : {}),
  });

  const writeDraft = async (modelToo?: ModelWrite): Promise<{ planId: string; revision: number }> => {
    const next = written
      ? { planId: written.planId, revision: await updateMutation.mutateAsync({ planId: written.planId, draft: full, expectedRevision: written.revision, model: modelToo }) }
      : { planId: await createMutation.mutateAsync({ draft: full, model: modelToo }), revision: 0 };
    setWritten(next);
    return next;
  };

  const submit = async (write: () => Promise<string>) => {
    setStatus({ phase: 'submitting' });
    try {
      onSaved(await write());
      onClose();
    } catch (error) {
      const message = describeWriteError(error);
      setStatus({ phase: 'error', message });
      // The empty tab gives way to the draft as soon as it exists, and this window goes with it.
      if (!plan) toast.error(message);
    }
  };

  const saveDraft = () => submit(async () => (await writeDraft(edit.modelChanged ? modelWrite() : undefined)).planId);

  const activate = () =>
    submit(async () => {
      const { planId, revision } = await writeDraft();
      await activateMutation.mutateAsync({
        planId,
        // A plan on its own weights does not depend on the model.
        input: { allAssets, targets, compare: compareAllocations, deps: DEPS, today: new Date(), expectedRevision: revision, model: edit.source === 'model' ? modelWrite() : undefined },
      });
      return planId;
    });

  const saveRevision = () =>
    submit(async () => {
      if (!plan || !revise) throw new Error('A revision needs a running plan.');
      await reviseMutation.mutateAsync({
        planId: plan.id,
        revision: revisionOf(plan, full),
        input: { allAssets, deps: DEPS, today: revise.today, transactions: revise.transactions, ignored: revise.ignored, expectedRevision: plan.revision ?? 0, model: modelWrite() },
      });
      return plan.id;
    });

  const firstIndex = revise && plan ? (selectRewritableInstallments(plan, revise.currentIndex)[0]?.index ?? 1) : 1;
  const movableIds = new Set(revise ? edit.disposals.filter((d) => !locked.has(d.assetId) && isUnchangedSale(edit, d)).map((d) => d.assetId) : []);
  const notes = preview ? [describeMoneyToInvest(preview.liquidity), describeFinalLeverage(preview.outcome.leverageRatio, targetLeverageRatio)].filter(Boolean) : [];

  return (
    <>
      <ResponsiveModal
        open={open}
        onClose={onClose}
        width="xl"
        dialogClassName={DIALOG_CLASS}
        title={revise ? PLAN_TITLE_REVISE : plan ? PLAN_TITLE_DRAFT : PLAN_TITLE_NEW}
        reading={describeModalStatus(status, { idle: [{ text: problem ?? describeAct() }], submitting: 'Salvataggio in corso…' })}
        footerNote={edit.modelChanged ? PLAN_MODEL_CHANGES_NOTE : undefined}
        footer={
          <>
            <Button variant="outline" onClick={onClose}>{ACCUMULO_ACTION_CANCEL}</Button>
            {revise ? (
              <Button onClick={() => void saveRevision()} disabled={blocked}>{PLAN_ACTION_SAVE}</Button>
            ) : (
              <>
                <Button variant="outline" onClick={() => void saveDraft()} disabled={isDemo || busy || reading || figureProblem !== null || sources.length === 0}>
                  {ACCUMULO_ACTION_SAVE_DRAFT}
                </Button>
                <Button onClick={() => void activate()} disabled={blocked}>{PLAN_ACTION_ACTIVATE}</Button>
              </>
            )}
          </>
        }
      >
        <div className="@container">
          <div className="grid gap-5 @[900px]:grid-cols-[minmax(0,1fr)_340px] @[900px]:gap-7">
            {change && (
              <div className="@[900px]:order-last">
                <PlanChangePanel change={change} notes={notes} />
              </div>
            )}
            {/* A second container: the fields and the table look at their own column, not at the window. */}
            <div className="@container min-w-0 space-y-5">
              <PlanMoneyFields
                draft={draft}
                onChange={(next) => setDraft((current) => ({ ...current, ...next }))}
                typed={typed}
                onTyped={(key, next) => setTyped((current) => ({ ...current, [key]: next }))}
                cashAccounts={cashAccounts}
                revising={!!revise}
                suggestion={suggestion}
              />
              {coveragePct !== null && (
                <p className="rounded-lg border border-warning-border bg-warning p-3 text-[12px] text-warning-foreground">{describeInsufficientLiquidityWarning(coveragePct)}</p>
              )}
              {unpriced.length > 0 && (
                <p className="rounded-lg border border-warning-border bg-warning p-3 text-[12px] text-warning-foreground">{describeUnpricedWarning(unpriced)}</p>
              )}
              <PlanInstruments
                rows={rows}
                sources={sources}
                source={edit.source}
                own={edit.own}
                onSource={(source) => setEdit((current) => changeSource(current, source, context))}
                firstMonth={draft.startMonth}
                assetsById={assetsById}
                optionsFor={optionsFor}
                disposals={full.disposals}
                movable={{ assetIds: movableIds, firstIndex, months: Math.min(Math.max(draft.months, 1), MAX_MONTHS) }}
                typed={typed}
                actions={actions}
              />
              {preview && sources.length > 0 && <PlanMonths rows={selectMonthRows(preview, assetsById)} />}
            </div>
          </div>
        </div>
      </ResponsiveModal>

      {newAssetFor && (
        <AssetDialog
          open
          onClose={() => setNewAssetFor(null)}
          createEmpty
          onCreated={(assetId) => {
            setEdit((current) => replaceInstrument(current, newAssetFor, assetId, allAssets));
            setCreatedAssetIds((current) => [...current, assetId]);
            onAssetsChanged();
            setNewAssetFor(null);
          }}
        />
      )}
    </>
  );
}
