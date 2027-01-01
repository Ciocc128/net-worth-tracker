'use client';

/**
 * PortafoglioModelloTile — «qual è il portafoglio a cui voglio arrivare, e quanto ne sono lontano?»
 * (doc/pac-ottimizzatore § RM1–RM4, PO1, PO10–PO12). Replaces Composizione ideale: the weights the
 * optimizer proposes are no longer ephemeral, they become THE model portfolio — one saved set of
 * market weights per instrument, with its date and origin — and a PAC starts from it.
 *
 * The tile shows «oggi · modello · differenza» (`describeModelVsToday`) and owns the four ways to
 * change it: «Calcola dai criteri» (`IdealCompositionDialog`, which saves its result), «Scrivi i pesi a mano»
 * (`ModelEditDialog`), «Aggiungi strumento da valutare» (`AssetDialog` in the empty mode, D7) and, from
 * the calculation, «Crea un PAC con questi pesi» — it chooses between that dialog and
 * `AccumulationPlanDialog` so two modals are never stacked. The tile itself calculates nothing: opening that
 * window does.
 */
import { DELETED_INSTRUMENT_LABEL } from '@/lib/utils/accumulationNarrative';
import { runGuarded } from '@/lib/utils/runGuarded';
import { Fragment, useMemo, useState } from 'react';
import { toast } from 'sonner';
import Link from 'next/link';
import type { Asset, AssetAllocationTarget, IdealAllocationSettings } from '@/types/assets';
import type { AccumulationPlan, PlanPosition, PlanDisposal, OptimizerSnapshot } from '@/types/accumulationPlan';
import type { ModelPortfolio } from '@/types/modelPortfolio';
import type { RebalanceBand } from '@/lib/utils/allocationUtils';
import { calculateAssetValue, getAssetById } from '@/lib/services/assetService';
import { getAssetDisplayTicker } from '@/lib/utils/assetDisplay';
import {
  addModelCandidate,
  assessSavedModelCoherence,
  describeModelExclusions,
  describeModelVsToday,
  MODEL_NO_TRADABLE_INSTRUMENTS,
  modelRole,
  planPositionsToModelWeights,
} from '@/lib/utils/modelPortfolio';
import { NarrativeText } from '@/components/ui/narrative-text';
import { describeWriteError } from '@/lib/utils/dialogNarrative';
import { cachedFormatCurrencyEUR, formatPercentageIt } from '@/lib/utils/formatters';
import {
  describeModelCoherence,
  describeModelCoherenceTitle,
  describeModelOrigin,
  describeModelStage,
  describeModelDebtNote,
  describeModelTileAside,
  MODEL_ACTION_ADD_CANDIDATE,
  MODEL_ACTION_EDIT,
  MODEL_ACTION_RECALCULATE,
  MODEL_ACTION_USE_PLAN,
  MODEL_SAVED_TOAST,
  MODEL_ADD_CANDIDATE_NEEDS_MODEL,
  MODEL_CANDIDATE_TAG,
  MODEL_COL_DIFF,
  MODEL_COL_INSTRUMENT,
  MODEL_COL_MODEL,
  MODEL_COL_TODAY,
  MODEL_GROUP_NO_BUY,
  MODEL_OUTSIDE_LABEL,
  MODEL_OUTSIDE_NOTE,
  MODEL_RECALCULATE_NEEDS_OBJECTIVES,
  MODEL_SHOW_LESS,
  describeModelOutsideNames,
  describeModelClosedGroup,
  describeModelShowAll,
  MODEL_SHOW_MEMBERS,
  MODEL_TILE_EMPTY_READING,
  MODEL_TILE_EYEBROW,
  MODEL_TILE_READ_FAILURE_READING,
  OPTIMIZER_ACTION_MODIFY_IN_SETTINGS,
  OPTIMIZER_OBJECTIVES_HREF,
} from '@/lib/utils/weightOptimizerNarrative';
import type { Narrative } from '@/lib/utils/narrative';
import { cn } from '@/lib/utils';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { useFillRows } from '@/lib/hooks/useFillRows';
import { useMediaQuery } from '@/lib/hooks/useMediaQuery';
import { DESKTOP_QUERY } from '@/lib/hooks/useCompactLayout';
import { useSaveModelPortfolio } from '@/lib/hooks/useModelPortfolio';
import { modelRevision } from '@/lib/utils/accumulationPlanWrites';
import { Tile, TILE_FOOTER_ACTION_CLASS, TILE_SUB_EYEBROW_CLASS, type TileCollapse } from '@/components/ui/tile';
import { Button } from '@/components/ui/button';
import { AssetDialog } from '@/components/assets/AssetDialog';
import { IdealCompositionDialog } from '@/components/allocation/IdealCompositionDialog';
import { AccumulationPlanDialog } from '@/components/allocation/AccumulationPlanDialog';
import { ModelEditDialog } from '@/components/allocation/ModelEditDialog';
import { isModelCoherent } from '@/lib/utils/strategiaRead';
import { heldTradables } from '@/lib/utils/accumulationPlanUtils';
import { DEPS, TILE_ACTION_CLASS } from '@/components/allocation/tiles/accumuloShared';

interface PortafoglioModelloTileProps {
  ownerId: string;
  allAssets: Asset[];
  targets: AssetAllocationTarget | null;
  targetLeverageRatio: number;
  idealAllocation: IdealAllocationSettings | null;
  band: RebalanceBand;
  /** The saved model, `null` when none; `readFailed` when the read itself failed (rule not deployed). */
  model: ModelPortfolio | null;
  /** The open plan: an active one with no model saved offers «Usa i pesi del piano» (AL14). */
  plan?: AccumulationPlan | null;
  readFailed: boolean;
  /** The row of the phone composition (The Closed-Row Rule); absent at 1440. */
  collapse?: TileCollapse;
  asideWhenClosed?: string;
  onAssetsChanged: () => void;
}

type View = 'closed' | 'composition' | 'pac' | 'edit' | 'candidate';

const HEAD_CLASS = 'py-1.5 pr-2 text-xs font-medium text-muted-foreground';
const NUM_CELL_CLASS = 'py-1.5 pr-2 text-right font-mono tabular-nums';

/** At `desktop:` a model of more rows than this opens on `MODEL_ROWS_CLOSED` weights, a group in one row, and as many more as the column has room for. */
const MODEL_ROWS_WHOLE = 12;
const MODEL_ROWS_CLOSED = 8;
/** The height of an extra row (`useFillRows`): a weight (name and ticker, one line each) and an instrument outside the model. */
const MODEL_ROW_HEIGHT = 49;
const OUTSIDE_ROW_HEIGHT = 36;

function signedEur(value: number): string {
  const rounded = Math.round(value);
  if (rounded === 0) return cachedFormatCurrencyEUR(0, true);
  return `${rounded > 0 ? '+' : '−'}${cachedFormatCurrencyEUR(Math.abs(rounded), true)}`;
}

export function PortafoglioModelloTile({
  ownerId,
  allAssets,
  targets,
  targetLeverageRatio,
  idealAllocation,
  band,
  model,
  plan = null,
  readFailed,
  collapse,
  asideWhenClosed,
  onAssetsChanged,
}: PortafoglioModelloTileProps) {
  const isDemo = useDemoMode();
  const saveModel = useSaveModelPortfolio(ownerId);
  const [view, setView] = useState<View>('closed');
  const [pacSeed, setPacSeed] = useState<{ positions: PlanPosition[]; disposals?: PlanDisposal[]; optimizerSnapshot: OptimizerSnapshot } | undefined>(undefined);

  const assetsById = useMemo(() => new Map(allAssets.map((asset) => [asset.id, asset])), [allAssets]);
  const nameOf = (assetId: string): string => assetsById.get(assetId)?.name ?? DELETED_INSTRUMENT_LABEL;
  const labelOf = (assetId: string): string => {
    const asset = assetsById.get(assetId);
    return asset ? getAssetDisplayTicker(asset) || asset.name : assetId;
  };

  const comparison = useMemo(() => (model ? describeModelVsToday(model.weights, allAssets, calculateAssetValue) : null), [model, allAssets]);
  const [showAll, setShowAll] = useState(false);
  // A weight of zero buys nothing (D-SP8): its instruments are named with what is outside the model (D-SP5).
  const modelRows = useMemo(() => (comparison?.rows ?? []).filter((row) => row.modelPct > 0 || row.candidate), [comparison]);
  const zeroWeightIds = useMemo(
    () => (comparison?.rows ?? []).filter((row) => !(row.modelPct > 0 || row.candidate)).flatMap((row) => row.memberAssetIds).filter((id) => assetsById.has(id) && calculateAssetValue(assetsById.get(id)!) > 0),
    [comparison, assetsById],
  );
  const outsideIds = useMemo(() => [...(comparison?.outside.assetIds ?? []), ...zeroWeightIds], [comparison, zeroWeightIds]);
  // Below `desktop:` there is one column and no room to share: every weight is drawn (D-TL, § 6.4).
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const longModel = isDesktop && modelRows.reduce((sum, row) => sum + row.memberAssetIds.length, 0) > MODEL_ROWS_WHOLE;
  // Closed, a group of equivalent instruments is ONE row that says how many it stands for: every weight then takes the
  // same height wherever a group sits, and no group can ask for more rows than the column has (D-TL2).
  const closed = longModel && !showAll;
  const minRows = closed ? Math.min(MODEL_ROWS_CLOSED, modelRows.length) : modelRows.length;
  // Largest first.
  const outsideRows = useMemo(
    () => outsideIds.map((id) => ({ id, valueEur: calculateAssetValue(assetsById.get(id)!) })).sort((a, b) => b.valueEur - a.valueEur),
    [outsideIds, assetsById],
  );
  const outsideValueEur = outsideRows.reduce((sum, row) => sum + row.valueEur, 0);
  // The rows that fill the column's room (D-TL2): a closed model's own weights, then what is outside the model.
  const [fillBoxRef, fill] = useFillRows([
    modelRows.slice(minRows).map(() => MODEL_ROW_HEIGHT),
    outsideRows.map(() => OUTSIDE_ROW_HEIGHT),
  ]);
  const [weightsAdded, outsideShown] = fill.counts;
  const shownRows = modelRows.slice(0, minRows + weightsAdded);
  const isFillRow = (index: number) => index >= minRows;
  const allWeightsShown = shownRows.length === modelRows.length;
  const nothingClosed = closed && allWeightsShown && modelRows.every((row) => row.memberAssetIds.length === 1);
  const debtNote = useMemo(() => describeModelDebtNote(allAssets, calculateAssetValue), [allAssets]);
  const toBuyEur = comparison ? comparison.rows.reduce((sum, row) => sum + Math.max(0, row.diffEur), 0) : 0;

  // RB2 (D-RB4): the model's mix per class with look-through against the saved targets and the saved band.
  const coherence = useMemo(() => assessSavedModelCoherence(model, allAssets, targets, band, calculateAssetValue), [model, targets, allAssets, band]);
  const isStage = !!model && modelRole(model) === 'stage';

  const objectivesOn = !!idealAllocation?.enabled;
  // Mini-bars share ONE scale across the rows, so a long bar is a big weight on every row.
  const barScale = comparison ? Math.max(1, ...modelRows.flatMap((row) => [row.todayPct, row.modelPct])) * 1.12 : 1;

  // Instruments = rows of the model with a weight above zero, a group counts one (D-SP8).
  const instrumentCount = modelRows.filter((row) => row.modelPct > 0).length;

  const reading: Narrative = readFailed
    ? [{ text: MODEL_TILE_READ_FAILURE_READING }]
    : !model || !comparison
      ? [{ text: MODEL_TILE_EMPTY_READING }]
      : [
          { text: `${instrumentCount} strument${instrumentCount === 1 ? 'o' : 'i'} da comprare. ` },
          // D-RB3: a «Raggiungibile» model is a stage and says how to get the final weights.
          ...(isStage && model.optimizerSnapshot
            ? describeModelStage(model.origin, model.optimizerSnapshot)
            : ([{ text: `${describeModelOrigin(model.origin, model.updatedAt, model.optimizerSnapshot)} ` }] as Narrative)),
          ...(toBuyEur >= 1
            ? ([{ text: 'Mancano ' }, { text: cachedFormatCurrencyEUR(toBuyEur, true), mono: true }, { text: ' di acquisti.' }] as Narrative)
            : ([{ text: 'Il portafoglio è già sul modello.' }] as Narrative)),
        ];

  // AL14: with an active plan and no model, the plan's weights (and groups) become the model.
  const canUsePlan = !model && !readFailed && !!plan && plan.status === 'active';
  const handleUsePlan = async () => {
    if (!plan) return;
    const fit = planPositionsToModelWeights(plan.positions, assetsById, (asset) => asset.quantity);
    if (fit.portfolioWeights.length === 0) {
      toast.error(MODEL_NO_TRADABLE_INSTRUMENTS);
      return;
    }
    await runGuarded(
      async () => {
        await saveModel.mutateAsync({
          expectedRevision: modelRevision(model),
          input: { weights: fit.portfolioWeights, origin: 'manual', optimizerSnapshot: plan.optimizerSnapshot },
          allAssets,
        });
        toast.success(MODEL_SAVED_TOAST);
        if (fit.excluded.length > 0) toast.info(describeModelExclusions(fit.excluded, labelOf));
      },
      (error) => {
        toast.error(describeWriteError(error));
      },
    );
  };

  // Without a model an instrument to evaluate can only start one, and only where no holding could.
  const canAddCandidate = !!model || (!readFailed && heldTradables(allAssets, DEPS).length === 0);
  const handleCandidateCreated = async (assetId: string) => {
    setView('closed');
    onAssetsChanged();
    await runGuarded(
      async () => {
        // The page has not re-read the assets yet: validate against the new one explicitly.
        const created = await getAssetById(assetId);
        await saveModel.mutateAsync({
          expectedRevision: modelRevision(model),
          // The first instrument of a portfolio with cash only is the whole model (D-SP13): its weight is edited afterwards.
          input: model
            ? { weights: addModelCandidate(model.weights, assetId), origin: model.origin, optimizerSnapshot: model.optimizerSnapshot }
            : { weights: [{ assetId, targetPercentage: 100, candidate: true }], origin: 'manual' },
          allAssets: created ? [...allAssets.filter((asset) => asset.id !== created.id), created] : allAssets,
        });
      },
      (error) => {
        toast.error(describeWriteError(error));
      },
    );
  };

  return (
    <>
      <Tile
        eyebrow={MODEL_TILE_EYEBROW}
        aside={comparison ? describeModelTileAside(comparison.baseEur) : undefined}
        asideWhenClosed={asideWhenClosed}
        collapse={collapse}
        reading={reading}
      >
        {/* D-SP5: the box speaks only when the model does not translate the targets; the coherent case is said by «Target per classe». */}
        {coherence && coherence.rows.length > 0 && !isModelCoherent(coherence) && (
          <div className="mt-3 rounded-2xl border border-border bg-muted/30 px-4 py-3" data-testid="model-coherence" data-state={coherence.state}>
            <p className="text-[13px] font-medium text-foreground">{describeModelCoherenceTitle(coherence)}</p>
            <NarrativeText segments={describeModelCoherence(coherence)} className="mt-0.5 text-[13px] text-muted-foreground" figureClassName="font-normal text-foreground" />
          </div>
        )}

        {comparison && comparison.rows.length > 0 && (
          <div ref={fillBoxRef} className="mt-3 flex flex-1 flex-col">
          <div style={fill.contentStyle} className="flex flex-col">
            <div className="flex flex-auto flex-col overflow-x-auto">
            <table className="w-full flex-auto text-[13px]">
              <thead>
                <tr className="border-b border-border text-left">
                  <th scope="col" className={HEAD_CLASS}>
                    {MODEL_COL_INSTRUMENT}
                  </th>
                  <th scope="col" className={`${HEAD_CLASS} text-right`}>
                    {MODEL_COL_TODAY}
                  </th>
                  <th scope="col" className={`${HEAD_CLASS} text-right`}>
                    {MODEL_COL_MODEL}
                  </th>
                  <th scope="col" className={`${HEAD_CLASS} pr-0 text-right`}>
                    {MODEL_COL_DIFF}
                  </th>
                </tr>
              </thead>
              <tbody>
                {shownRows.map((row, index) => (
                  <Fragment key={row.assetId}>
                  <tr data-fill-row={isFillRow(index) ? '' : undefined} className="border-b border-border last:border-0">
                    {/* A row that fills the room keeps to one line: its height is what the count divides by. */}
                    <th scope="row" className={cn('py-1.5 pr-2 text-left font-normal text-foreground', isFillRow(index) && 'w-full max-w-0')}>
                      <span className={cn('block', isFillRow(index) && 'truncate')}>{nameOf(row.assetId)}</span>
                      <span className={cn('block text-[11px] text-muted-foreground', isFillRow(index) && 'truncate')}>
                        {closed && row.memberAssetIds.length > 1 ? describeModelClosedGroup(labelOf(row.assetId), row.memberAssetIds.length) : labelOf(row.assetId)}
                        {row.candidate && (
                          <span className="ml-1.5 rounded-full bg-muted px-2 py-0.5 text-[11px]">{MODEL_CANDIDATE_TAG}</span>
                        )}
                      </span>
                    </th>
                    <td className={`${NUM_CELL_CLASS} text-muted-foreground`}>{formatPercentageIt(row.todayPct, 1)}</td>
                    <td className={`${NUM_CELL_CLASS} text-foreground`}>
                      <span className="inline-flex items-center justify-end gap-2">
                        <span className="relative hidden h-[3px] w-14 rounded-full bg-muted tablet:inline-block" aria-hidden="true">
                          <span className="absolute inset-y-0 left-0 rounded-full bg-muted-foreground/60" style={{ width: `${(row.todayPct / barScale) * 100}%` }} />
                          <span className="absolute -inset-y-[3px] w-px bg-foreground" style={{ left: `${(row.modelPct / barScale) * 100}%` }} />
                        </span>
                        {formatPercentageIt(row.modelPct, 1)}
                      </span>
                    </td>
                    <td className={`${NUM_CELL_CLASS} pr-0 ${row.diffEur >= 1 ? 'text-positive' : 'text-muted-foreground'}`}>{signedEur(row.diffEur)}</td>
                  </tr>
                  {/* AL16: a group is drawn as in the Target step — the buyer is the head, the others indented. */}
                  {!closed && row.memberAssetIds.slice(1).map((memberId) => (
                    <tr key={memberId} className="border-b border-border last:border-0">
                      <th scope="row" className="py-1.5 pl-5 pr-2 text-left font-normal text-foreground">
                        {nameOf(memberId)}
                        <span className="block text-[11px] text-muted-foreground">
                          {labelOf(memberId)} · {MODEL_GROUP_NO_BUY}
                        </span>
                      </th>
                      <td colSpan={3} />
                    </tr>
                  ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
            </div>
            {longModel && (
              <button
                type="button"
                aria-expanded={showAll}
                onClick={() => setShowAll((open) => !open)}
                // Nothing is closed: nothing to ask for, but the line stays, or its height would make room for one row less.
                className={cn(TILE_FOOTER_ACTION_CLASS, 'mt-2 self-start text-[11px]', nothingClosed && 'invisible')}
              >
                {showAll ? MODEL_SHOW_LESS : allWeightsShown ? MODEL_SHOW_MEMBERS : describeModelShowAll(modelRows.length)}
              </button>
            )}
            {outsideRows.length > 0 && (
              <p className="mt-2 text-[12px] text-muted-foreground">
                <span className={TILE_SUB_EYEBROW_CLASS}>{MODEL_OUTSIDE_LABEL}</span>{' '}
                {describeModelOutsideNames(outsideRows.map((row) => labelOf(row.id)), outsideShown)} ·{' '}
                <span className="font-mono tabular-nums">{cachedFormatCurrencyEUR(outsideValueEur, true)}</span>
              </p>
            )}
            {/* One a row where the column has room; the line above names the rest. */}
            {outsideShown > 0 && (
              <ul aria-label={MODEL_OUTSIDE_LABEL} data-testid="model-outside-rows">
                {outsideRows.slice(0, outsideShown).map((row) => (
                  <li key={row.id} data-fill-row="" style={{ height: OUTSIDE_ROW_HEIGHT }} className="flex items-center justify-between gap-3 border-t border-border text-[13px] first:border-t-0">
                    <span className="min-w-0 truncate text-foreground">{nameOf(row.id)}</span>
                    <span className="shrink-0 font-mono tabular-nums text-muted-foreground">{cachedFormatCurrencyEUR(row.valueEur, true)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div style={fill.creditStyle} data-fill-credit="" aria-hidden="true" />
          </div>
        )}
        {comparison && comparison.rows.length > 0 && (
          <>
            {outsideRows.length > 0 && <p className="mt-2 text-[11px] text-muted-foreground">{MODEL_OUTSIDE_NOTE}</p>}
            {debtNote && <p className="mt-1 text-[11px] text-muted-foreground">{debtNote}</p>}
          </>
        )}

        {!objectivesOn && (
          <p className="mt-3 text-[12px] text-muted-foreground">
            {MODEL_RECALCULATE_NEEDS_OBJECTIVES}{' '}
            <Link href={OPTIMIZER_OBJECTIVES_HREF} className="underline underline-offset-2">
              {OPTIMIZER_ACTION_MODIFY_IN_SETTINGS}
            </Link>
          </p>
        )}
        {!canAddCandidate && !readFailed && <p className="mt-1 text-[11px] text-muted-foreground">{MODEL_ADD_CANDIDATE_NEEDS_MODEL}</p>}

        <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border pt-3.5">
          <Button variant="outline" className={TILE_ACTION_CLASS} onClick={() => setView('composition')} disabled={!targets || !objectivesOn}>
            {MODEL_ACTION_RECALCULATE}
          </Button>
          {canUsePlan && (
            <Button className={TILE_ACTION_CLASS} onClick={() => void handleUsePlan()} disabled={isDemo || saveModel.isPending}>
              {MODEL_ACTION_USE_PLAN}
            </Button>
          )}
          <Button variant="outline" className={TILE_ACTION_CLASS} onClick={() => setView('edit')} disabled={isDemo || readFailed}>
            {MODEL_ACTION_EDIT}
          </Button>
          <Button variant="outline" className={TILE_ACTION_CLASS} onClick={() => setView('candidate')} disabled={isDemo || !canAddCandidate}>
            {MODEL_ACTION_ADD_CANDIDATE}
          </Button>
        </div>
      </Tile>

      {view === 'composition' && targets && idealAllocation?.enabled && (
        <IdealCompositionDialog
          open
          onClose={() => setView('closed')}
          ownerId={ownerId}
          allAssets={allAssets}
          targets={targets}
          targetLeverageRatio={targetLeverageRatio}
          idealAllocation={idealAllocation}
          band={band}
          model={model}
          onCreatePac={(seed) => {
            setPacSeed(seed);
            setView('pac');
          }}
        />
      )}

      {view === 'pac' && targets && (
        <AccumulationPlanDialog
          open
          onClose={() => setView('closed')}
          ownerId={ownerId}
          plan={null}
          allAssets={allAssets}
          targets={targets}
          band={band}
          targetLeverageRatio={targetLeverageRatio}
          seedDraft={pacSeed}
          model={model}
          onAssetsChanged={onAssetsChanged}
          onSaved={() => setView('closed')}
        />
      )}

      {view === 'edit' && (
        <ModelEditDialog open onClose={() => setView('closed')} ownerId={ownerId} model={model} allAssets={allAssets} labelOf={labelOf} />
      )}

      {view === 'candidate' && (
        <AssetDialog open onClose={() => setView('closed')} createEmpty onCreated={(assetId) => void handleCandidateCreated(assetId)} />
      )}
    </>
  );
}
