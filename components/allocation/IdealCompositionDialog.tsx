'use client';

/**
 * IdealCompositionDialog — «Calcola il modello dai criteri» (doc/accumulo-semplice/README.md § 6, D-SP6), Strategia's
 * standalone weight optimizer. Every candidate is an instrument (or a group) straight from the portfolio —
 * `buildStandaloneCandidates` — so it works with no plan open. Opening the window IS the request: it calculates at once and
 * again at every change, and saves only from its footer. «Crea un PAC» hands the seeded positions to the CALLER, which opens
 * `AccumulationPlanDialog` itself (never two modals stacked).
 *
 * Two ways: «Partire da zero» (`ideal`) and «Vendere poco» (`targeted`, doc/weight-optimizer-targeted-ate.md §9), with a tax
 * cap in euro, a «Non vendere» box per row (dialog state, never persisted) and the estimated tax per row in sale. `reachable`
 * is no longer offered: getting closer without selling is the plan's job. The weights are shares of what is held today, with
 * no amount to invest on top (`allocableBaseEur`).
 */
import { useMemo, useState, type MouseEvent } from 'react';
import Link from 'next/link';
import type { Asset, AssetAllocationTarget, AssetClass, IdealAllocationSettings } from '@/types/assets';
import { allocableBaseEur, buildCalculationResult, buildCalculationRows, calculationReadState, formatCalculationDiff, savingRescales, trimPct } from '@/lib/utils/modelCalculation';
import type { PlanPosition, PlanDisposal, OptimizerSnapshot } from '@/types/accumulationPlan';
import { resolveAllocationRole, type RebalanceBand } from '@/lib/utils/allocationUtils';
import {
  buildStandaloneCandidates,
  findSecondLevelGaps,
  hasSpecificAssetTargets,
  runOptimizer,
  taxPerEuroSoldOf,
  type OptimizerResult,
  type OptimizerSaleInput,
} from '@/lib/utils/weightOptimizer';
import { isPlanDone } from '@/lib/utils/accumuloSummary';
import { monthIndexOf, toMonthKey, planMemberAssetIds, weightsToSeedPositions, seedDisposalsFromSale, unitPriceEur } from '@/lib/utils/accumulationPlanUtils';
import { groupMembers, modelGroups, proposalToModelWeights, describeModelExclusions, MODEL_NO_TRADABLE_INSTRUMENTS } from '@/lib/utils/modelPortfolio';
import { useSaveModelPortfolio } from '@/lib/hooks/useModelPortfolio';
import { modelRevision } from '@/lib/utils/accumulationPlanWrites';
import { describeWriteError } from '@/lib/utils/dialogNarrative';
import { toast } from 'sonner';
import type { ModelPortfolio } from '@/types/modelPortfolio';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { calculateAssetValue } from '@/lib/services/assetService';
import { useInstrumentProfiles } from '@/lib/hooks/useInstrumentProfiles';
import { useOptimizerGeographyReference } from '@/lib/hooks/useOptimizerGeographyReference';
import { useAccumulationPlans, selectOpenPlan } from '@/lib/hooks/useAccumulationPlan';
import { cn } from '@/lib/utils';
import { formatPercentageIt } from '@/lib/utils/formatters';
import { describeReadFailure } from '@/lib/utils/statesNarrative';
import {
  describeSecondLevelGaps,
  describeTargetedSaleTotal,
  formatSaleTaxCell,
  IDEAL_COMPOSITION_ACTION_CREATE_PAC,
  IDEAL_COMPOSITION_COL_LOCK,
  IDEAL_COMPOSITION_COL_TAX,
  IDEAL_COMPOSITION_LOCK_FROZEN,
  IDEAL_COMPOSITION_LOCK_UNKNOWN_BASIS,
  IDEAL_COMPOSITION_PLAN_NOTE,
  IDEAL_COMPOSITION_RESCALE_NOTE,
  IDEAL_COMPOSITION_RESCALE_OTHERS_NOTE,
  IDEAL_COMPOSITION_RESULT_TITLE,
  IDEAL_COMPOSITION_TAX_CAP_LABEL,
  IDEAL_COMPOSITION_TITLE,
  MODEL_COL_DIFF,
  MODEL_COL_INSTRUMENT,
  MODEL_COL_MODEL,
  MODEL_COL_TODAY,
  MODEL_SAVE_ACTION,
  MODEL_SAVE_REPLACES_NOTE,
  MODEL_SAVED_TOAST,
  OBJECTIVES_ACTION_CANCEL,
  OPTIMIZER_ACTION_MODIFY_IN_SETTINGS,
  OPTIMIZER_OBJECTIVES_HREF,
  OPTIMIZER_LOADING_PROFILES,
  OPTIMIZER_MODE_ARIA_LABEL,
  OPTIMIZER_MODE_LABELS,
  OPTIMIZER_MODE_READINGS,
  OPTIMIZER_PLAN_FAILURE_SUBJECT,
  OPTIMIZER_PROFILES_FAILURE_CONSEQUENCE,
  OPTIMIZER_PROFILES_FAILURE_SUBJECT,
  OPTIMIZER_SPECIFIC_ASSETS_NOTE,
  OPTIMIZER_STATUS_INFEASIBLE_BOUNDS,
  OPTIMIZER_STATUS_NO_CANDIDATES,
  OPTIMIZER_WAITING_FOR_NETWORK,
} from '@/lib/utils/weightOptimizerNarrative';
import { INDEX_PROFILES } from '@/lib/constants/instrumentProfiles';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { NumberField } from '@/components/ui/number-field';
import { EMPTY_DRAFT, EURO, isUnreadable, previewValue } from '@/lib/utils/numberInput';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { ErrorNotice } from '@/components/ui/error-notice';
import { OptimizerClassConstraint, OptimizerNotices } from '@/components/allocation/OptimizerReport';

type CalculationMode = 'ideal' | 'targeted';

const MODE_OPTIONS = [
  { value: 'ideal' as const, label: OPTIMIZER_MODE_LABELS.ideal },
  { value: 'targeted' as const, label: OPTIMIZER_MODE_LABELS.targeted },
];

/** The approved sketch's width (D-SP6): the choices and the result beside the weights. */
const DIALOG_CLASS = 'sm:max-w-[1060px]';

const LABEL_CLASS = 'text-xs font-medium text-muted-foreground';
const HEAD_CLASS = 'py-2 pr-3 text-xs font-medium text-muted-foreground';
const NUM_CELL_CLASS = 'whitespace-nowrap py-2 pr-3 text-right font-mono tabular-nums';
/** The € difference shows where the table's own column has room for it; «Tasse» takes a column of its own first
 *  (six columns measured 393px in a 356px body at 390, collaudo, 2026-09-27). */
const DIFF_CLASS: Record<CalculationMode, string> = { ideal: 'hidden @[440px]:table-cell', targeted: 'hidden @[560px]:table-cell' };

/** Why a row's «Non vendere» box is ticked and cannot be unticked, or null when it is free. */
function forcedLockReason(asset: Asset | undefined): string | null {
  if (!asset) return null;
  if (resolveAllocationRole(asset) === 'frozen') return IDEAL_COMPOSITION_LOCK_FROZEN;
  if (taxPerEuroSoldOf(asset) === null) return IDEAL_COMPOSITION_LOCK_UNKNOWN_BASIS;
  return null;
}

interface IdealCompositionDialogProps {
  open: boolean;
  onClose: () => void;
  ownerId: string;
  allAssets: Asset[];
  targets: AssetAllocationTarget;
  targetLeverageRatio: number;
  idealAllocation: IdealAllocationSettings;
  /** The saved band: the classes stay within half of it (D-RB13). */
  band: RebalanceBand;
  /** The saved model portfolio: its instruments, even at 0 shares, are candidates (RO1, PO10). */
  model: ModelPortfolio | null;
  /** "Crea un PAC con questi pesi": hands the caller a fresh draft's seed — the caller opens
   *  `AccumulationPlanDialog` itself (never nested under this one). */
  onCreatePac: (seed: { positions: PlanPosition[]; disposals?: PlanDisposal[]; optimizerSnapshot: OptimizerSnapshot }) => void;
}

export function IdealCompositionDialog({
  open,
  onClose,
  ownerId,
  allAssets,
  targets,
  targetLeverageRatio,
  idealAllocation,
  band,
  model,
  onCreatePac,
}: IdealCompositionDialogProps) {
  const isDemo = useDemoMode();
  const [today] = useState(() => new Date());
  const saveModel = useSaveModelPortfolio(ownerId);
  // The model this window opened on: one saved elsewhere meanwhile refuses the save (D-SP14).
  const [expectedRevision] = useState(() => modelRevision(model));
  const [mode, setMode] = useState<CalculationMode>('ideal');
  const [taxCapInput, setTaxCapInput] = useState(EMPTY_DRAFT);
  const [lockedKeys, setLockedKeys] = useState<string[]>([]);

  const assetsById = useMemo(() => new Map(allAssets.map((a) => [a.id, a])), [allAssets]);

  const baseEur = useMemo(() => allocableBaseEur(allAssets, calculateAssetValue), [allAssets]);
  const isTargeted = mode === 'targeted';
  // The proposal keeps the last cap that was read, but nothing is saved or turned into a plan while the field cannot be read.
  const unreadFigures = isTargeted && isUnreadable(taxCapInput);
  const taxCapEur = previewValue(taxCapInput) ?? 0;
  const sale: OptimizerSaleInput | undefined = useMemo(
    () => (isTargeted ? { taxCapEur, lockedKeys } : undefined),
    [isTargeted, taxCapEur, lockedKeys]
  );

  const { referenceCountries, referenceAreas, referenceEstimatedShare } = useOptimizerGeographyReference(idealAllocation);

  // AL10: an open plan's instruments, even at 0 shares, are candidates beside the model's.
  const plansQuery = useAccumulationPlans(ownerId);
  const plansState = calculationReadState(plansQuery);
  const openPlan = selectOpenPlan(plansQuery.data);
  const evaluateAssetIds = useMemo(() => new Set([...(model?.weights ?? []).flatMap((w) => groupMembers(w)), ...planMemberAssetIds(openPlan)]), [model, openPlan]);
  const standalone = useMemo(
    () => buildStandaloneCandidates(allAssets, baseEur, calculateAssetValue, evaluateAssetIds, modelGroups(model?.weights ?? [])),
    [allAssets, baseEur, evaluateAssetIds, model]
  );
  const candidateAssetIds = useMemo(() => standalone.positions.map((p) => p.buyAssetId), [standalone.positions]);
  // The plan's instruments are candidates: calculating before it is read would answer twice, with different weights.
  const profilesQuery = useInstrumentProfiles(plansState === 'ready' ? ownerId : undefined, candidateAssetIds);
  const readState = plansState === 'ready' ? calculationReadState(profilesQuery) : plansState;

  const result: OptimizerResult | null = useMemo(() => {
    if (readState !== 'ready' || !profilesQuery.data) return null;
    const profilesByTicker = new Map(Object.entries(profilesQuery.data.profiles));
    return runOptimizer({
      positions: standalone.positions,
      assetsById,
      profilesByTicker,
      referenceCountries,
      settings: idealAllocation,
      mode,
      baseEur,
      valueOf: calculateAssetValue,
      targets,
      referenceAreas,
      referenceEstimatedShare,
      targetLeverageRatio,
      fixBounds: standalone.fixBounds,
      sale,
      classBand: band,
    });
  }, [
    band,
    readState,
    profilesQuery.data,
    standalone,
    assetsById,
    referenceCountries,
    idealAllocation,
    mode,
    baseEur,
    targets,
    referenceAreas,
    referenceEstimatedShare,
    targetLeverageRatio,
    sale,
  ]);

  const labelOf = (key: string): string => standalone.positions.find((p) => p.key === key)?.label ?? key;

  const secondLevelGapLines = describeSecondLevelGaps(
    findSecondLevelGaps(allAssets, targets, idealAllocation.factorObjectives.map((f) => f.assetClass), calculateAssetValue)
  );
  const showSpecificAssetsNote = hasSpecificAssetTargets(targets, Object.keys(targets) as AssetClass[]);

  // RM2 on the proposed weights: what the model / «Crea un PAC» can keep, rescaled to 100, and what it leaves out.
  const modelFit =
    result && result.status === 'ok'
      ? proposalToModelWeights(
          result.weights.map((w) => {
            // AL16: a group keeps its members; the key of a group candidate is its buyer.
            const members = standalone.positions.find((p) => p.key === w.key)?.memberAssetIds ?? [w.key];
            return { assetId: w.key, pct: w.proposedPct, ...(members.length > 1 ? { memberAssetIds: members } : {}) };
          }),
          assetsById,
          (a) => a.quantity,
        )
      : null;
  const keptWeights = (modelFit?.weights ?? []).map((w) => ({
    key: w.assetId,
    label: labelOf(w.assetId),
    proposedPct: w.pct,
    ...(w.memberAssetIds ? { memberAssetIds: w.memberAssetIds } : {}),
  }));
  // The table shows the calculation's weights; what is left out is redistributed on saving, and the note says so.
  const isExcluded = (modelFit?.excluded.length ?? 0) > 0;
  const rescales = savingRescales(keptWeights.map((kept) => result?.weights.find((w) => w.key === kept.key)?.proposedPct ?? 0));
  const savingNote = [
    modelFit && isExcluded ? describeModelExclusions(modelFit.excluded, labelOf) : '',
    rescales ? (isExcluded ? IDEAL_COMPOSITION_RESCALE_OTHERS_NOTE : IDEAL_COMPOSITION_RESCALE_NOTE) : '',
  ]
    .filter(Boolean)
    .join(' ');

  const buildSnapshot = (computed: OptimizerResult): OptimizerSnapshot => ({
    computedAt: new Date(),
    mode,
    settingsUsed: idealAllocation,
    weights: computed.weights.map((w) => ({ key: w.key, proposedPct: w.proposedPct })),
    objectives: computed.objectives,
    conflicts: computed.conflicts,
    ...(isTargeted ? { taxCapEur, lockedKeys } : {}),
  });

  const handleCreatePac = () => {
    if (!result || result.status !== 'ok' || openPlan) return;
    // B1: a frozen asset and a liquidity account never become PAC positions (RM2).
    const positions = weightsToSeedPositions(keptWeights);
    if (positions.length === 0) return;
    // RP2: «Vendere poco» seeds its sales too (partial for an instrument that stays in the plan).
    const disposals = seedDisposalsFromSale(
      result.sale?.perCandidate ?? [],
      new Set(keptWeights.map((w) => w.key)),
      assetsById,
      { valueOf: calculateAssetValue, priceOf: unitPriceEur }
    );
    onCreatePac({ positions, disposals, optimizerSnapshot: buildSnapshot(result) });
  };

  // RO3: the result becomes the model portfolio (RM2 weights, `origin: 'optimizer'`, the snapshot).
  const handleSaveModel = async () => {
    if (!result || result.status !== 'ok' || !modelFit || modelFit.portfolioWeights.length === 0) return;
    try {
      await saveModel.mutateAsync({
        expectedRevision,
        input: { weights: modelFit.portfolioWeights, origin: 'optimizer', optimizerSnapshot: buildSnapshot(result) },
        allAssets,
      });
      toast.success(MODEL_SAVED_TOAST);
      onClose();
    } catch (error) {
      toast.error(describeWriteError(error));
    }
  };

  const toggleLock = (key: string) =>
    setLockedKeys((current) => (current.includes(key) ? current.filter((k) => k !== key) : [...current, key]));

  const okResult = result?.status === 'ok' ? result : null;
  const saleByKey = new Map(okResult?.sale?.perCandidate.map((p) => [p.key, p]) ?? []);
  const referenceIndexLabel = idealAllocation.geography?.enabled ? (INDEX_PROFILES[idealAllocation.geography.referenceIndexId]?.label ?? null) : null;
  const resultRows = okResult ? buildCalculationResult(okResult.objectives, band, referenceIndexLabel, targets, baseEur) : [];
  // Known only once the plan is read: its instruments are candidates too.
  const noCandidates = (plansState === 'ready' && standalone.positions.length === 0) || result?.status === 'no_candidates';
  const failedQuery = noCandidates || readState !== 'failed' ? null : plansState === 'failed' ? plansQuery : profilesQuery;
  const calculating = !noCandidates && !failedQuery && !result;

  // The rows stand before the calculation answers, so a «Non vendere» can be ticked at once (targeted ATE §9.3).
  const tableRows = buildCalculationRows(
    standalone.positions.map((p) => ({
      key: p.key,
      label: p.label,
      // A group weighs what ALL its members are worth, as in the solver (`currentValueEur`).
      heldEur: p.memberAssetIds.reduce((sum, id) => {
        const member = assetsById.get(id);
        return member ? sum + calculateAssetValue(member) : sum;
      }, 0),
    })),
    okResult?.weights ?? null,
    baseEur,
    isTargeted ? 'today' : 'change',
  );

  const weightsTable = (
    <table className="w-full text-[13px]">
      <thead>
        <tr className="border-b border-border text-left">
          {isTargeted && (
            <th scope="col" className={HEAD_CLASS}>
              {IDEAL_COMPOSITION_COL_LOCK}
            </th>
          )}
          <th scope="col" className={HEAD_CLASS}>
            {MODEL_COL_INSTRUMENT}
          </th>
          <th scope="col" className={`${HEAD_CLASS} text-right`}>
            {MODEL_COL_TODAY}
          </th>
          <th scope="col" className={`${HEAD_CLASS} text-right`}>
            {MODEL_COL_MODEL}
          </th>
          <th scope="col" className={cn(HEAD_CLASS, 'text-right', DIFF_CLASS[mode], !isTargeted && 'pr-0')}>
            {MODEL_COL_DIFF}
          </th>
          {isTargeted && (
            <th scope="col" className={cn(HEAD_CLASS, 'pr-0 text-right')}>
              {IDEAL_COMPOSITION_COL_TAX}
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {tableRows.map((row) => {
          const saleRow = saleByKey.get(row.key);
          const lockReason = isTargeted ? forcedLockReason(assetsById.get(row.key)) : null;
          const boxId = `ideal-composition-lock-${row.key}`;
          const onRowClick = (event: MouseEvent<HTMLTableRowElement>) => {
            // The box and its label toggle on their own; the rest of the row is the 44px touch target.
            if (!isTargeted || lockReason !== null) return;
            if ((event.target as HTMLElement).closest('label, button')) return;
            toggleLock(row.key);
          };
          return (
            <tr
              key={row.key}
              onClick={onRowClick}
              className={cn('border-b border-border last:border-0', isTargeted && 'h-11 desktop:h-auto', isTargeted && lockReason === null && 'cursor-pointer')}
            >
              {isTargeted && (
                <td className="py-2 pr-3" title={lockReason ?? undefined}>
                  <Checkbox
                    id={boxId}
                    className="block"
                    checked={lockReason !== null || lockedKeys.includes(row.key)}
                    disabled={lockReason !== null}
                    onCheckedChange={() => toggleLock(row.key)}
                  />
                </td>
              )}
              <th scope="row" className="py-2 pr-3 text-left font-normal text-foreground">
                {isTargeted ? (
                  <Label htmlFor={boxId} title={lockReason ?? undefined} className="cursor-pointer text-[13px] font-normal">
                    {row.label}
                  </Label>
                ) : (
                  row.label
                )}
              </th>
              <td className={`${NUM_CELL_CLASS} text-muted-foreground`}>{formatPercentageIt(row.todayPct, 1)}</td>
              <td className={cn(NUM_CELL_CLASS, 'font-semibold text-foreground', !isTargeted && 'pr-0 @[440px]:pr-3')}>{row.modelPct === null ? '' : trimPct(row.modelPct)}</td>
              <td className={cn(NUM_CELL_CLASS, DIFF_CLASS[mode], !isTargeted && 'pr-0', (row.diffEur ?? 0) >= 0.5 ? 'text-positive' : 'text-muted-foreground')}>
                {row.diffEur === null ? '' : formatCalculationDiff(row.diffEur)}
              </td>
              {isTargeted && (
                <td className={cn(NUM_CELL_CLASS, 'pr-0 text-muted-foreground')}>
                  {saleRow ? formatSaleTaxCell(saleRow.soldEur, saleRow.taxEur) : ''}
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  const cannotUse = !okResult || keptWeights.length === 0 || unreadFigures;
  // A plan whose months are over is still «active» until it is closed, and Accumulo has nothing to change in it.
  const planRuns = openPlan?.status === 'active' && !isPlanDone(openPlan, monthIndexOf(openPlan, toMonthKey(today)));
  // Only where the plans were read and none is open: an account keeps one plan at a time.
  const offersPac = plansState === 'ready' && !openPlan;

  return (
    <ResponsiveModal
      open={open}
      onClose={onClose}
      width="xl"
      dialogClassName={DIALOG_CLASS}
      title={IDEAL_COMPOSITION_TITLE}
      footerNote={planRuns ? IDEAL_COMPOSITION_PLAN_NOTE : model ? MODEL_SAVE_REPLACES_NOTE : undefined}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {OBJECTIVES_ACTION_CANCEL}
          </Button>
          {offersPac && (
            <Button variant="outline" onClick={handleCreatePac} disabled={cannotUse}>
              {IDEAL_COMPOSITION_ACTION_CREATE_PAC}
            </Button>
          )}
          <Button onClick={() => void handleSaveModel()} disabled={isDemo || saveModel.isPending || cannotUse}>
            {MODEL_SAVE_ACTION}
          </Button>
        </>
      }
    >
      <div className="@container">
        <div className="grid gap-5 @[760px]:grid-cols-[300px_minmax(0,1fr)] @[760px]:grid-rows-[auto_1fr] @[760px]:gap-x-8">
          <div className="min-w-0 space-y-5">
            <div>
              <p className={LABEL_CLASS}>{OPTIMIZER_MODE_ARIA_LABEL}</p>
              <SegmentedPill
                size="sm"
                className="mt-2"
                options={MODE_OPTIONS}
                value={mode}
                onChange={setMode}
                layoutId="ideal-composition-mode"
                ariaLabel={OPTIMIZER_MODE_ARIA_LABEL}
                semantics="radio"
              />
              <p className="mt-2 text-[12px] leading-[1.5] text-muted-foreground">{OPTIMIZER_MODE_READINGS[mode]}</p>
            </div>

            {isTargeted && (
              <div>
                <label className="text-[13px] font-medium" htmlFor="ideal-composition-tax-cap">
                  {IDEAL_COMPOSITION_TAX_CAP_LABEL}
                </label>
                <NumberField
                  id="ideal-composition-tax-cap"
                  rule={EURO}
                  boxClassName="mt-1.5 w-40"
                  messageClassName="mt-1 text-[12px]"
                  value={taxCapInput}
                  onChange={setTaxCapInput}
                />
              </div>
            )}

            <section aria-label={IDEAL_COMPOSITION_RESULT_TITLE} className="rounded-xl bg-muted p-4">
              <p className={LABEL_CLASS}>{IDEAL_COMPOSITION_RESULT_TITLE}</p>
              {noCandidates && <p className="mt-2 text-[13px] text-foreground">{OPTIMIZER_STATUS_NO_CANDIDATES}</p>}
              {calculating && <p className="mt-2 text-[13px] text-muted-foreground">{readState === 'offline' ? OPTIMIZER_WAITING_FOR_NETWORK : OPTIMIZER_LOADING_PROFILES}</p>}
              {result?.status === 'infeasible_bounds' && <p className="mt-2 text-[13px] text-destructive">{OPTIMIZER_STATUS_INFEASIBLE_BOUNDS}</p>}
              {failedQuery && (
                <div className="mt-2">
                  <ErrorNotice
                    compact
                    onRetry={() => void failedQuery.refetch()}
                    notice={describeReadFailure({
                      subject: failedQuery === plansQuery ? OPTIMIZER_PLAN_FAILURE_SUBJECT : OPTIMIZER_PROFILES_FAILURE_SUBJECT,
                      consequence: OPTIMIZER_PROFILES_FAILURE_CONSEQUENCE,
                      canRetry: true,
                    })}
                  />
                </div>
              )}
              {okResult && (
                <>
                  <dl className="mt-1 divide-y divide-border">
                    {resultRows.map((row) => (
                      <div key={row.id} className="flex items-baseline justify-between gap-3 py-2 text-[13px]">
                        <dt className="min-w-0 text-muted-foreground">{row.label}</dt>
                        <dd className={cn('text-right font-semibold tabular-nums', row.missed ? 'text-warning-foreground' : 'text-foreground')}>{row.value}</dd>
                      </div>
                    ))}
                  </dl>
                  {okResult.sale && <p className="mt-2 text-[12px] leading-[1.5] text-foreground">{describeTargetedSaleTotal(okResult.sale)}</p>}
                  <OptimizerClassConstraint result={okResult} />
                </>
              )}
              {/* The criteria open in a dialog of this same page: this one gives way to it. */}
              <Link href={OPTIMIZER_OBJECTIVES_HREF} onClick={onClose} className="-mb-2 mt-1 inline-flex min-h-11 items-center text-[12px] underline underline-offset-2 desktop:min-h-8">
                {OPTIMIZER_ACTION_MODIFY_IN_SETTINGS}
              </Link>
            </section>
          </div>

          {/* A second container: the table looks at its own column, not at the window. */}
          <div className="@container min-w-0 @[760px]:col-start-2 @[760px]:row-span-2 @[760px]:row-start-1">
            {tableRows.length > 0 && weightsTable}
            {savingNote && <p className="mt-3 text-[12px] text-muted-foreground">{savingNote}</p>}
            {okResult && keptWeights.length === 0 && <p className="mt-3 text-[12px] text-muted-foreground">{MODEL_NO_TRADABLE_INSTRUMENTS}</p>}
          </div>

          {/* Under the result where there is room beside the weights, under the weights on a phone. */}
          <div className="min-w-0 space-y-5">
            {okResult && <OptimizerNotices result={okResult} labelOf={labelOf} />}
            {(secondLevelGapLines.length > 0 || showSpecificAssetsNote) && (
              <div className="space-y-1 text-[12px]">
                {secondLevelGapLines.map((line) => (
                  <p key={line} className="text-warning-foreground">
                    {line}
                  </p>
                ))}
                {showSpecificAssetsNote && <p className="text-muted-foreground">{OPTIMIZER_SPECIFIC_ASSETS_NOTE}</p>}
              </div>
            )}
          </div>
        </div>
      </div>
    </ResponsiveModal>
  );
}
