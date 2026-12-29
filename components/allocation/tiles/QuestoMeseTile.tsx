'use client';

/**
 * QuestoMeseTile — «Rata di {mese}»: cosa compro questo mese? (doc/accumulo-semplice/README.md § 6).
 *
 * The left half of Allocazione's Accumulo tab: the open installment of the LIVE plan (`LiveAccumulo`), so its
 * quantities are the ones today's prices give until the first purchase is saved. The tab owns the plan read and
 * the verdict. Three states, all with a plan: `draft`, `active`, `done`. Every figure comes from
 * `accumulationPlanUtils.ts` and `accumuloSummary.ts`, every word from `accumulationNarrative.ts`.
 *
 * Late purchases and sales come first, then the installment, then the other sales. «Registra» writes the trade and
 * the plan's line in ONE server transaction (`planLink`): the quantities saved are those on screen when its window
 * opened, and a plan that changed meanwhile registers nothing (§ 5.4).
 *
 * At `desktop:` the active tile ends on Classi del piano's line (TB2, doc/tile-senza-buchi/README.md § 5): a month with few
 * purchases lists the coming installments in the room it is given, then its rows breathe.
 */
import { useMemo, useRef, useState } from 'react';
import type { Asset, AssetAllocationTarget } from '@/types/assets';
import type { InstallmentLine, PlanDisposal } from '@/types/accumulationPlan';
import type { PlanLineTarget } from '@/types/assetTransactions';
import type { ModelPortfolio } from '@/types/modelPortfolio';
import type { RebalanceBand } from '@/lib/utils/allocationUtils';
import {
  addMonths,
  computeUsableLiquidity,
  displayedProceedsOfDisposal,
  projectPlanOutcome,
  resolvePositionStates,
  summarizeReserve,
} from '@/lib/utils/accumulationPlanUtils';
import { disposalLineKey, installmentLineKey, salesToConfirm } from '@/lib/utils/accumulationPlanMatching';
import { captureLineWrite, type PlanLineWrite } from '@/lib/utils/accumulationPlanWrites';
import type { LivePlan } from '@/lib/utils/accumulationLivePlan';
import { findOpenInstallment, isPlanDone, selectUpcomingInstallments, summarizeInstallment } from '@/lib/utils/accumuloSummary';
import { compareAllocations } from '@/lib/services/assetAllocationService';
import { getAssetDisplayTicker } from '@/lib/utils/assetDisplay';
import {
  useActivatePlan,
  useClosePlan,
  useDeleteDraftPlan,
  useMeasureInstallment,
  usePendingPlanWrites,
  useWritePlanLine,
  type PlanLineAction,
} from '@/lib/hooks/useAccumulationPlan';
import type { LiveAccumulo } from '@/lib/hooks/useLiveAccumuloPlan';
import { validateDraftAgainstAssets } from '@/lib/utils/accumulationPlanSchema';
import { toast } from 'sonner';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { useArmedDelete } from '@/lib/hooks/useArmedDelete';
import { useMediaQuery } from '@/lib/hooks/useMediaQuery';
import { DESKTOP_QUERY } from '@/lib/hooks/useCompactLayout';
import { useFillRows } from '@/lib/hooks/useFillRows';
import { cn } from '@/lib/utils';
import { Tile, TILE_FILL_LIST_CLASS, TILE_SUB_EYEBROW_CLASS } from '@/components/ui/tile';
import { Button } from '@/components/ui/button';
import { NarrativeText } from '@/components/ui/narrative-text';
import { AccumulationPlanDialog } from '@/components/allocation/AccumulationPlanDialog';
import { AccumulationCalendarDialog } from '@/components/allocation/AccumulationCalendarDialog';
import { PlanLineRow } from '@/components/allocation/tiles/PlanLineRow';
import { UpcomingInstallments, upcomingRowHeights } from '@/components/allocation/tiles/UpcomingInstallments';
import { TransactionDialog } from '@/components/assets/TransactionDialog';
import { DEPS, DraftBox, ROW_ACTION_CLASS, TILE_ACTION_CLASS } from '@/components/allocation/tiles/accumuloShared';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import { cachedFormatCurrencyEUR, formatNumberIt } from '@/lib/utils/formatters';
import { armedActionLabel, describeWriteError } from '@/lib/utils/dialogNarrative';
import {
  ACCUMULO_ACTION_ACTIVATE,
  ACCUMULO_ACTION_CALENDAR,
  ACCUMULO_ACTION_CLOSE,
  ACCUMULO_ACTION_CLOSE_VERB,
  ACCUMULO_ACTION_DELETE_DRAFT,
  ACCUMULO_ACTION_DELETE_DRAFT_VERB,
  ACCUMULO_ACTION_EDIT,
  ACCUMULO_ACTION_REVIEW_FROM_MODEL,
  ACCUMULO_ACTION_REVISE,
  ACCUMULO_ACTION_STOP,
  ACCUMULO_ACTION_STOP_VERB,
  ACCUMULO_DISPOSALS_SECTION_TITLE,
  ACCUMULO_DONE_BOX_DRIFT,
  ACCUMULO_DONE_BOX_EXECUTED,
  ACCUMULO_DONE_BOX_RESIDUAL,
  ACCUMULO_DRAFT_BOX_DISPOSALS,
  ACCUMULO_DRAFT_BOX_INFLOWS,
  ACCUMULO_DRAFT_BOX_LIQUIDITY,
  ACCUMULO_DRAFT_BOX_POSITIONS,
  ACCUMULO_LATE_SECTION_TITLE,
  ACCUMULO_LOST_LINK_SECTION_TITLE,
  ACCUMULO_MONTH_FOLLOWS_PRICES,
  ACCUMULO_MONTH_NOT_LIVE,
  ACCUMULO_MONTH_OVER_READING,
  ACCUMULO_MONTH_TILE_DONE_EYEBROW,
  ACCUMULO_MONTH_TILE_DRAFT_EYEBROW,
  DELETED_INSTRUMENT_LABEL,
  describeAccumulationOutcomeFooter,
  describeLateLineMonth,
  describeLineFigures,
  describeMonthReading,
  describeMonthsBarCaption,
  describeMonthTileAside,
  describeMonthTileEyebrow,
  describePlanModelDivergence,
  describeRegisterNote,
  describeRegisterSaleNote,
  describeReserveWarning,
  describeSaleMonth,
  describeShortfall,
  type MonthReadingInput,
} from '@/lib/utils/accumulationNarrative';
import { modelRole, comparePlanToModel } from '@/lib/utils/modelPortfolio';

interface QuestoMeseTileProps {
  ownerId: string;
  /** The open plan (`draft`, `active` or finished) on today's figures: the tab handles «no plan». */
  live: LivePlan;
  accumulo: LiveAccumulo;
  allAssets: Asset[];
  targets: AssetAllocationTarget;
  band: RebalanceBand;
  /** deriveTargetLeverageRatio(targets), for the plan's window. */
  targetLeverageRatio: number;
  /** The model portfolio: where the plan's window takes its weights from (D-SP2). */
  model?: ModelPortfolio | null;
  onAssetsChanged: () => void;
}

export function QuestoMeseTile({
  ownerId,
  live,
  accumulo,
  allAssets,
  targets,
  band,
  targetLeverageRatio,
  model = null,
  onAssetsChanged,
}: QuestoMeseTileProps) {
  const isDemo = useDemoMode();
  const { plan, settled, currentIndex, lineStates, matches } = live;
  // The plan as stored: what a revision edits, and the quantities «erano» names.
  const saved = accumulo.plan ?? plan;
  const expectedRevision = plan.revision ?? 0;

  const [planDialogOpen, setPlanDialogOpen] = useState(false);
  const [reviseOpen, setReviseOpen] = useState(false);
  const [reviseFromModel, setReviseFromModel] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [register, setRegister] = useState<{
    asset: Asset;
    write: PlanLineWrite;
    prefill: { type: 'buy' | 'sell'; quantity: number; linkedCashAssetId?: string; note: string };
  } | null>(null);

  const deleteDraftRef = useRef<HTMLButtonElement>(null);
  const stopRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const deleteDraftMutation = useDeleteDraftPlan(ownerId);
  const closeMutation = useClosePlan(ownerId);
  const activateMutation = useActivatePlan(ownerId);
  const writeLineMutation = useWritePlanLine(ownerId, targets);
  const measureMutation = useMeasureInstallment(ownerId, targets);
  const busy = usePendingPlanWrites(ownerId) > 0;

  const reportFailure = (error: unknown) => void toast.error(describeWriteError(error));
  const deleteDraftArmed = useArmedDelete(deleteDraftRef, () => deleteDraftMutation.mutate({ planId: plan.id, expectedRevision }, { onError: reportFailure }));
  const stopArmed = useArmedDelete(stopRef, () => closeMutation.mutate({ planId: plan.id, status: 'cancelled', expectedRevision }, { onError: reportFailure }));
  const closeArmed = useArmedDelete(closeRef, () => closeMutation.mutate({ planId: plan.id, status: 'completed', expectedRevision }, { onError: reportFailure }));

  // Only the active tile has a neighbour to end with; in the other states the box is not drawn and the room stays 0.
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const upcoming = selectUpcomingInstallments(plan, currentIndex);
  const [fillBoxRef, fill] = useFillRows([isDesktop ? upcomingRowHeights(upcoming) : []]);
  const upcomingShown = fill.counts[0];

  const assetsById = useMemo(() => new Map(allAssets.map((asset) => [asset.id, asset])), [allAssets]);

  const writeLine = async (write: PlanLineWrite, action: PlanLineAction): Promise<boolean> => {
    try {
      await writeLineMutation.mutateAsync({ planId: plan.id, write, action });
      return true;
    } catch (error) {
      reportFailure(error);
      return false;
    }
  };

  const sourceAccounts = plan.liquidity.sourceCashAssetIds.map((id) => assetsById.get(id)).filter((a): a is Asset => !!a);

  const registerDialog = register && (
    <TransactionDialog
      open
      onClose={() => setRegister(null)}
      asset={register.asset}
      prefill={register.prefill}
      planLink={{ planId: plan.id, ...register.write }}
      onCreated={() => measureMutation.mutate({ planId: plan.id, target: register.write.target })}
    />
  );

  const planDialog = planDialogOpen && (
    <AccumulationPlanDialog
      open={planDialogOpen}
      onClose={() => setPlanDialogOpen(false)}
      ownerId={ownerId}
      plan={plan}
      allAssets={allAssets}
      targets={targets}
      band={band}
      targetLeverageRatio={targetLeverageRatio}
      model={model}
      onAssetsChanged={onAssetsChanged}
      onSaved={() => setPlanDialogOpen(false)}
    />
  );

  const reviseDialog = reviseOpen && (
    <AccumulationPlanDialog
      open={reviseOpen}
      onClose={() => setReviseOpen(false)}
      ownerId={ownerId}
      plan={saved}
      revise={accumulo}
      reviseFromModel={reviseFromModel}
      allAssets={allAssets}
      targets={targets}
      band={band}
      targetLeverageRatio={targetLeverageRatio}
      model={model}
      onAssetsChanged={onAssetsChanged}
      onSaved={() => setReviseOpen(false)}
    />
  );

  const calendarDialog = calendarOpen && (
    <AccumulationCalendarDialog open={calendarOpen} onClose={() => setCalendarOpen(false)} live={live} ownerId={ownerId} allAssets={allAssets} targets={targets} band={band} />
  );

  // ── draft ────────────────────────────────────────────────────────────────
  if (plan.status === 'draft') {
    const liquidity = computeUsableLiquidity(plan.liquidity, assetsById, plan.disposals, plan.months, DEPS);
    const draftIssues = validateDraftAgainstAssets(plan, assetsById);

    const handleActivate = async () => {
      try {
        await activateMutation.mutateAsync({
          planId: plan.id,
          input: { allAssets, targets, compare: compareAllocations, deps: DEPS, today: new Date(), expectedRevision },
        });
      } catch (error) {
        toast.error(describeWriteError(error));
      }
    };

    return (
      <>
        <Tile eyebrow={ACCUMULO_MONTH_TILE_DRAFT_EYEBROW}>
          <div className="mt-3 grid grid-cols-2 gap-3 tablet:grid-cols-4">
            <DraftBox label={ACCUMULO_DRAFT_BOX_LIQUIDITY} value={cachedFormatCurrencyEUR(liquidity.availableNowEur, true)} />
            <DraftBox label={ACCUMULO_DRAFT_BOX_DISPOSALS} value={cachedFormatCurrencyEUR(liquidity.disposalProceedsEur, true)} />
            <DraftBox label={ACCUMULO_DRAFT_BOX_INFLOWS} value={cachedFormatCurrencyEUR(liquidity.inflowTotalEur, true)} />
            <DraftBox label={ACCUMULO_DRAFT_BOX_POSITIONS} value={`${plan.positions.length}`} />
          </div>
          <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border pt-3.5">
            <Button
              ref={deleteDraftRef}
              variant="outline"
              className={TILE_ACTION_CLASS}
              disabled={isDemo || busy}
              onClick={deleteDraftArmed.onClick}
              onBlur={deleteDraftArmed.onBlur}
            >
              {deleteDraftArmed.armed ? armedActionLabel(ACCUMULO_ACTION_DELETE_DRAFT_VERB) : ACCUMULO_ACTION_DELETE_DRAFT}
            </Button>
            <Button variant="outline" className={TILE_ACTION_CLASS} onClick={() => setPlanDialogOpen(true)}>
              {ACCUMULO_ACTION_EDIT}
            </Button>
            <Button className={TILE_ACTION_CLASS} disabled={isDemo || busy || draftIssues.length > 0} onClick={() => void handleActivate()}>
              {ACCUMULO_ACTION_ACTIVATE}
            </Button>
          </div>
        </Tile>
        {planDialog}
      </>
    );
  }

  // ── active / done ────────────────────────────────────────────────────────
  const done = isPlanDone(plan, currentIndex);
  const states = resolvePositionStates(plan.positions, assetsById, DEPS, settled.disposals);
  const outcome = projectPlanOutcome(states, settled.installments, settled.residualEur ?? 0, assetsById, plan.positions, DEPS);

  // ── active ───────────────────────────────────────────────────────────────
  // Past its last month the plan has no open installment: only late rows are left.
  const current = findOpenInstallment(plan, currentIndex) ?? null;
  const savedLineOf = (index: number, positionId: string) => saved.installments.find((i) => i.index === index)?.lines.find((l) => l.positionId === positionId);
  const followsPrices = !!current && live.rewritableIndexes.includes(current.index);
  const summary = current ? summarizeInstallment(current) : null;
  const currentLines = current ? current.lines.filter((line) => line.plannedQuantity > 0 || line.status !== 'planned') : [];

  const { sourceCashEur: planSourceCashEur, belowReserve } = summarizeReserve(plan.liquidity, assetsById, DEPS);

  const maxDrift = outcome.maxDriftPositionId
    ? { label: outcome.positions.find((p) => p.positionId === outcome.maxDriftPositionId)?.label ?? '', deltaPp: outcome.maxAbsDriftPp }
    : null;

  const monthsClosed = plan.installments.filter((installment) => summarizeInstallment(installment).closed).length;
  const monthsCaption = describeMonthsBarCaption({
    startMonth: plan.startMonth,
    endMonth: plan.installments[plan.installments.length - 1]?.month ?? plan.startMonth,
    closedCount: monthsClosed,
    totalMonths: plan.months,
  });

  const nameOfLine = (line: InstallmentLine) => plan.positions.find((p) => p.id === line.positionId)?.label ?? assetsById.get(line.assetId)?.name ?? DELETED_INSTRUMENT_LABEL;
  const tickerOf = (assetId: string) => {
    const asset = assetsById.get(assetId);
    return asset ? getAssetDisplayTicker(asset) : '';
  };

  // The day the prices are from: said once in the reading when it is the same for every purchase, else on the rows.
  const todayIso = getItalyDateIso(accumulo.today);
  const priceDateOf = (line: InstallmentLine): Date | null => {
    const at = line.status === 'planned' ? assetsById.get(line.assetId)?.lastPriceUpdate : undefined;
    return at instanceof Date && getItalyDateIso(at) !== todayIso ? at : null;
  };
  const priceDates = followsPrices ? currentLines.map(priceDateOf) : [];
  const samePriceDay = new Set(priceDates.map((at) => (at ? getItalyDateIso(at) : ''))).size <= 1;
  const prices: MonthReadingInput['prices'] = !live.live ? 'saved' : !followsPrices ? null : samePriceDay ? (priceDates[0] ?? 'today') : 'latest';

  type Row = { key: string; target: PlanLineTarget; line?: InstallmentLine; disposal?: PlanDisposal; month?: string; late: boolean };
  const lineRow = (index: number, line: InstallmentLine, late: boolean, month?: string): Row => ({
    key: installmentLineKey(index, line.positionId),
    target: { kind: 'installment', index, positionId: line.positionId },
    line,
    late,
    month,
  });
  const saleRows: Row[] = plan.disposals.map((disposal) => ({
    key: disposalLineKey(disposal.assetId),
    target: { kind: 'disposal', assetId: disposal.assetId },
    disposal,
    late: disposal.status === 'planned' && (disposal.monthIndex ?? 1) < currentIndex,
    month: addMonths(plan.startMonth, (disposal.monthIndex ?? 1) - 1),
  }));
  const lateRows = [
    ...plan.installments
      .filter((installment) => installment.index < currentIndex)
      .flatMap((installment) => installment.lines.filter((line) => line.status === 'planned').map((line) => lineRow(installment.index, line, true, installment.month))),
    ...saleRows.filter((row) => row.late),
  ];
  // A past purchase whose trade was deleted or changed in Movimenti: closed for the calendar, but its figures are no longer true.
  const lostRows = plan.installments
    .filter((installment) => installment.index < currentIndex)
    .flatMap((installment) => installment.lines.map((line) => lineRow(installment.index, line, true, installment.month)))
    .filter((row) => lineStates[row.key] === 'lostLink');
  const monthRows = current ? currentLines.map((line) => lineRow(current.index, line, false)) : [];
  const otherSales = saleRows.filter((row) => !row.late);

  const stateOf = (row: Row) => lineStates[row.key] ?? 'todo';
  const instrumentOf = (row: Row) => assetsById.get(row.line?.assetId ?? row.disposal!.assetId);
  // N5 (UM5a): one filled button, on the first row that can be registered, in the order the list prints them.
  const primaryKey = [...lateRows, ...monthRows, ...otherSales].find((row) => instrumentOf(row) && ['todo', 'late'].includes(stateOf(row)))?.key;

  const toBuy = monthRows.filter((row) => ['todo', 'late'].includes(stateOf(row)));
  const toConfirmCount = monthRows.filter((row) => stateOf(row) === 'toConfirm').length;
  const reading = summary
    ? describeMonthReading({
        totalEur: summary.totalEur,
        toBuyCount: toBuy.length,
        toBuyEur: toBuy.reduce((sum, row) => sum + row.line!.plannedAmountEur, 0),
        settledCount: summary.lines.length - toBuy.length,
        toConfirmCount,
        prices,
        shortfallEur: live.shortfallEur,
      })
    : ACCUMULO_MONTH_OVER_READING;
  const note = !live.live ? ACCUMULO_MONTH_NOT_LIVE : followsPrices && toBuy.length > 0 && toConfirmCount === 0 ? ACCUMULO_MONTH_FOLLOWS_PRICES : null;

  const madeSales = salesToConfirm(matches);
  /** What a row asks to trade and what it is worth: a sale already in Movimenti as it was made, a late purchase at today's price, as the calculation counts it. */
  const figuresOf = (row: Row): { quantity?: number; amountEur: number; text: string } => {
    const asset = instrumentOf(row);
    const made = row.disposal && madeSales.get(row.disposal.assetId);
    if (made) return { quantity: made.quantity, amountEur: made.amountEur, text: describeLineFigures({ quantity: made.quantity, savedQuantity: null, amountEur: made.amountEur }) };
    if (row.disposal) {
      const amountEur = row.disposal.status === 'executed' ? (row.disposal.executedAmountEur ?? 0) : displayedProceedsOfDisposal(row.disposal, asset, DEPS);
      const quantity = row.disposal.quantity ?? asset?.quantity ?? 0;
      return { amountEur, text: row.disposal.status === 'planned' ? describeLineFigures({ quantity, savedQuantity: null, amountEur }) : cachedFormatCurrencyEUR(amountEur, true) };
    }
    const line = row.line!;
    if (line.status === 'executed') {
      const quantity = line.executedQuantity ?? line.plannedQuantity;
      const amountEur = line.executedAmountEur ?? line.plannedAmountEur;
      return { quantity, amountEur, text: describeLineFigures({ quantity, savedQuantity: null, amountEur }) };
    }
    const amountEur = line.plannedAmountEur;
    const savedQuantity = followsPrices && !row.late ? (savedLineOf(current!.index, line.positionId)?.plannedQuantity ?? 0) : null;
    return {
      quantity: line.plannedQuantity,
      amountEur,
      text: describeLineFigures({ quantity: line.plannedQuantity, savedQuantity, amountEur, priceFrom: followsPrices && !row.late && !samePriceDay ? priceDateOf(line) : null }),
    };
  };

  const openRegister = (row: Row) => {
    const asset = instrumentOf(row);
    if (!asset) return;
    const { amountEur } = figuresOf(row);
    const covering = row.line ? sourceAccounts.find((account) => DEPS.valueOf(account) >= amountEur) : undefined;
    setRegister({
      asset,
      write: captureLineWrite(live, row.target),
      prefill: {
        type: row.line ? 'buy' : 'sell',
        quantity: row.line ? row.line.plannedQuantity : (row.disposal!.quantity ?? asset.quantity),
        linkedCashAssetId: (covering ?? sourceAccounts[0])?.id,
        note: row.target.kind === 'installment' ? describeRegisterNote(plan.name, row.target.index, plan.months) : describeRegisterSaleNote(plan.name),
      },
    });
  };

  const renderRow = (row: Row) => {
    const figures = figuresOf(row);
    const month = row.disposal ? row.disposal.status === 'planned' && row.month && describeSaleMonth(row.month) : row.month && describeLateLineMonth(row.month);
    return (
      <PlanLineRow
        key={row.key}
        name={row.line ? nameOfLine(row.line) : (instrumentOf(row)?.name ?? DELETED_INSTRUMENT_LABEL)}
        detail={[tickerOf(row.line?.assetId ?? row.disposal!.assetId), month].filter(Boolean).join(' · ')}
        figures={figures.text}
        state={stateOf(row)}
        match={matches.find((m) => (row.line ? m.kind === 'installment' && installmentLineKey(m.index!, m.positionId!) : m.kind === 'disposal' && disposalLineKey(m.assetId)) === row.key)}
        linked={((row.line ?? row.disposal)?.transactionIds?.length ?? 0) > 0}
        deleted={!instrumentOf(row)}
        primary={row.key === primaryKey}
        readOnly={isDemo}
        disabled={busy || !live.live}
        manual={{ quantity: figures.quantity, amountEur: figures.amountEur }}
        capture={() => captureLineWrite(live, row.target)}
        onRegister={() => openRegister(row)}
        onIgnore={() => accumulo.ignore(row.key)}
        onWrite={writeLine}
      />
    );
  };

  // ── done ─────────────────────────────────────────────────────────────────
  if (done) {
    // A trade changed after its line was closed: here is the only place left to take the link off, a sale's above all.
    const lostLinks = [...lostRows, ...saleRows.filter((row) => stateOf(row) === 'lostLink')];
    const closedCount = plan.installments.filter((installment) => installment.lines.every((line) => line.status !== 'planned')).length;
    const avgAbsDrift = outcome.positions.length > 0 ? outcome.positions.reduce((sum, p) => sum + Math.abs(p.driftPp), 0) / outcome.positions.length : 0;

    return (
      <>
        <Tile eyebrow={ACCUMULO_MONTH_TILE_DONE_EYEBROW}>
          <div className="mt-3 grid grid-cols-3 gap-3">
            <DraftBox label={ACCUMULO_DONE_BOX_EXECUTED} value={`${closedCount} / ${plan.months}`} />
            <DraftBox label={ACCUMULO_DONE_BOX_RESIDUAL} value={cachedFormatCurrencyEUR(outcome.residualEur, true)} />
            <DraftBox label={ACCUMULO_DONE_BOX_DRIFT} value={formatNumberIt(avgAbsDrift, 1) + ' pp'} />
          </div>
          {lostLinks.length > 0 && (
            <div className="my-3">
              <p className={TILE_SUB_EYEBROW_CLASS}>{ACCUMULO_LOST_LINK_SECTION_TITLE}</p>
              <ul className="mt-1.5 divide-y divide-border">{lostLinks.map(renderRow)}</ul>
            </div>
          )}
          <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border pt-3.5">
            <Button variant="outline" className={TILE_ACTION_CLASS} onClick={() => setCalendarOpen(true)}>
              {ACCUMULO_ACTION_CALENDAR}
            </Button>
            <Button
              ref={closeRef}
              className={TILE_ACTION_CLASS}
              disabled={isDemo || busy || !live.live}
              onClick={closeArmed.onClick}
              onBlur={closeArmed.onBlur}
            >
              {closeArmed.armed ? armedActionLabel(ACCUMULO_ACTION_CLOSE_VERB) : ACCUMULO_ACTION_CLOSE}
            </Button>
          </div>
        </Tile>
        {calendarDialog}
      </>
    );
  }

  // AL15: does the plan still say what the model says?
  const divergence = model ? comparePlanToModel(plan.positions, model) : null;
  const canRevise = live.live && live.rewritableIndexes.length > 0;

  return (
    <>
      <Tile
        eyebrow={current ? describeMonthTileEyebrow(current.month) : ACCUMULO_LATE_SECTION_TITLE}
        reading={reading}
        aside={describeMonthTileAside(Math.min(Math.max(currentIndex, 1), plan.months), plan.months)}
      >
        {note && <p className="mt-1 text-[11px] text-muted-foreground">{note}</p>}
        {live.shortfallEur > 0 && monthRows.length > 0 && (
          <p className="mt-2 text-[12px] text-warning-foreground">
            <NarrativeText segments={describeShortfall(live.shortfallEur)} className="inline" />
          </p>
        )}
        {belowReserve && (
          <p className="mt-2 text-[12px] text-warning-foreground">
            <NarrativeText
              segments={describeReserveWarning({ sourceCashEur: planSourceCashEur, reserveEur: plan.liquidity.reserveEur, belowReserve: true }) ?? []}
              className="inline"
            />
          </p>
        )}

        {divergence && divergence.count > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-muted/40 p-3">
            <p className="text-[12px] leading-[1.5] text-foreground">{describePlanModelDivergence(divergence.count, !!model && modelRole(model) === 'final')}</p>
            {!isDemo && (
              <Button
                variant="outline"
                className={ROW_ACTION_CLASS}
                disabled={!canRevise}
                onClick={() => {
                  setReviseFromModel(true);
                  setReviseOpen(true);
                }}
              >
                {ACCUMULO_ACTION_REVIEW_FROM_MODEL}
              </Button>
            )}
          </div>
        )}

        <div ref={fillBoxRef} className="mt-3 flex min-w-0 flex-1 flex-col">
        <div style={fill.contentStyle} className="flex min-w-0 flex-col">
        {lateRows.length > 0 && (
          <div style={{ flex: `${lateRows.length} 0 auto` }} className="mb-3 flex flex-col">
            {current && <p className={TILE_SUB_EYEBROW_CLASS}>{ACCUMULO_LATE_SECTION_TITLE}</p>}
            <ul className={cn(TILE_FILL_LIST_CLASS, 'flex-1 divide-y divide-border')}>{lateRows.map(renderRow)}</ul>
          </div>
        )}
        {monthRows.length > 0 && (
          <ul style={{ flex: `${monthRows.length} 0 auto` }} className={cn(TILE_FILL_LIST_CLASS, 'divide-y divide-border')}>
            {monthRows.map(renderRow)}
          </ul>
        )}
        {lostRows.length > 0 && (
          <div className="mt-3">
            <p className={TILE_SUB_EYEBROW_CLASS}>{ACCUMULO_LOST_LINK_SECTION_TITLE}</p>
            <ul className="mt-1.5 divide-y divide-border">{lostRows.map(renderRow)}</ul>
          </div>
        )}
        {otherSales.length > 0 && (
          <div className="mt-3">
            <p className={TILE_SUB_EYEBROW_CLASS}>{ACCUMULO_DISPOSALS_SECTION_TITLE}</p>
            <ul className="mt-1.5 divide-y divide-border">{otherSales.map(renderRow)}</ul>
          </div>
        )}

        <UpcomingInstallments upcoming={upcoming} shown={upcomingShown} />
        </div>
        <div style={fill.creditStyle} data-fill-credit="" aria-hidden="true" />
        </div>

        {/* Months bar (§10.2 point 3): one 3px segment per month. A closed month takes the theme's
            progress fill (`--progress-fill`, the foreground by default, mid slate in Lime Frost —
            «no near-black bar anywhere», doc/guide/fork-scelte-ui.md § 2). */}
        <div className="mt-3 flex gap-[3px]" role="img" aria-label={monthsCaption}>
          {plan.installments.map((installment) => {
            const hasLate = installment.index < currentIndex && installment.lines.some((line) => line.status === 'planned');
            const closed = summarizeInstallment(installment).closed;
            const isCurrent = installment.index === currentIndex;
            return (
              <div
                key={installment.index}
                className={`h-[3px] flex-1 rounded-full ${hasLate ? 'bg-destructive' : closed ? 'bg-[var(--progress-fill)]' : isCurrent ? 'bg-muted-foreground/60' : 'bg-muted'}`}
              />
            );
          })}
        </div>
        <p className="mt-1.5 font-mono text-[11px] tabular-nums text-muted-foreground desktop:mb-3.5">{monthsCaption}</p>

        <div className="mt-auto border-t border-border pt-3.5">
          <NarrativeText segments={describeAccumulationOutcomeFooter({ maxDrift, residualEur: outcome.residualEur, reserve: { eur: plan.liquidity.reserveEur, intact: !belowReserve } })} className="text-[11px] leading-[1.5] text-muted-foreground" />
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <Button variant="outline" className={TILE_ACTION_CLASS} disabled={isDemo || !canRevise} onClick={() => { setReviseFromModel(false); setReviseOpen(true); }}>
              {ACCUMULO_ACTION_REVISE}
            </Button>
            <Button variant="outline" className={TILE_ACTION_CLASS} onClick={() => setCalendarOpen(true)}>
              {ACCUMULO_ACTION_CALENDAR}
            </Button>
            <Button
              ref={stopRef}
              variant="ghost"
              className={cn(TILE_ACTION_CLASS, 'ml-auto text-muted-foreground')}
              disabled={isDemo || busy || !live.live}
              onClick={stopArmed.onClick}
              onBlur={stopArmed.onBlur}
            >
              {stopArmed.armed ? armedActionLabel(ACCUMULO_ACTION_STOP_VERB) : ACCUMULO_ACTION_STOP}
            </Button>
          </div>
        </div>
      </Tile>

      {calendarDialog}
      {registerDialog}
      {reviseDialog}
    </>
  );
}
