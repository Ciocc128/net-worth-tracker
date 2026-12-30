'use client';

/**
 * AccumuloTab — Allocazione's second tab, «sto portando il portafoglio dove voglio, e cosa compro
 * questo mese?» (doc/pac-ottimizzatore § RV1, PO2). The page hands it the plan on today's figures
 * (`useLiveAccumuloPlan`, doc/accumulo-semplice § 5.1); it owns what its tiles share, the class trajectory and the
 * verdict (`buildAccumuloVerdict`), so the verdict and the tiles can never name different figures. The grid is the render's (`doc/pac-ottimizzatore/render-accumulo.html`):
 *
 *   plan open:   Questo mese (7) | Dove porta il piano (5)     — a draft or a finished plan has no
 *                                                              trajectory: Questo mese takes the row
 *   no plan:     Accumulo (12)                              — the empty state, RV4
 *   closed plans: Piani conclusi (12); with a month too long for Dove porta il piano to match, under it (5):
 *                 the page's second arrangement (TB2, D-TL3), chosen when it opens and kept
 * The model portfolio and the criteria moved to Allocazione › Strategia with RU8 (D-ST8): this tab is
 * the plan and its month only.
 * Below `desktop:` ONE sequence, the DOM's (doc/contributi-upstream/composizione-mobile.md § 3, 2026-10-18;
 * DESIGN.md → The First-Screen Rule): the verdict's title → the first sentence → the strip (Rata ·
 * Investito · the class farthest from its band) → «Il perché» (the band's re-entry) → Questo mese open →
 * «Il resto della pagina» → Dove porta il piano, Piani conclusi as closed rows (`useMobileSections`, memory
 * `mobile-sections:allocation:accumulo`; the keys of the rows that left are ignored). No `order-*`.
 */
import { useCallback, useMemo, useState } from 'react';
import type { Asset, AssetAllocationTarget } from '@/types/assets';
import type { RebalanceBand, RebalanceMethod } from '@/lib/utils/allocationUtils';
import { compareAllocations } from '@/lib/services/assetAllocationService';
import { calculateAssetValue } from '@/lib/services/assetService';
import { classesWithTarget, countInBand, projectClassTrajectory, readTodayClasses, rebandPoint, selectClassStripRows, type ClassTrajectoryPoint } from '@/lib/utils/accumulationPlanUtils';
import {
  ACCUMULO_SECTION_IDS,
  isPlanDone,
  resolveAccumuloSections,
  resolveAccumuloVerdictInput,
  selectAccumuloStrip,
  selectClosedPlans,
  summarizeDraftTotal,
  selectUpcomingInstallments,
} from '@/lib/utils/accumuloSummary';
import { ACCUMULO_CLOSED_ASIDES, describeAccumuloClosedAnswers, describeAccumuloVerdict, describeBandReentry } from '@/lib/utils/accumulationNarrative';
import { VERDICT_REST_SECTION } from '@/lib/utils/mobileSections';
import { useMobileSections } from '@/lib/hooks/useMobileSections';
import { useTabletComposition, useTabletStage } from '@/lib/hooks/useTabletComposition';
import {
  COMPACT_GRID_CLASS,
  COMPACT_GRID_WRAPPER_CLASS,
  INDEX_CLASS,
  LEAD_CELL_CLASS,
  REST_CELL_CLASS,
  STAGE_CLASS,
  STAGE_WRAPPER_CLASS,
  VERDICT_CELL_CLASS,
} from '@/lib/utils/tabletComposition';
import type { LiveAccumulo } from '@/lib/hooks/useLiveAccumuloPlan';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { comparePlanToModel } from '@/lib/utils/modelPortfolio';
import { useModelPortfolio } from '@/lib/hooks/useModelPortfolio';
import { resolveSurfaceState, describeReadFailure } from '@/lib/utils/statesNarrative';
import { describeAccumulationReadFailure, ACCUMULO_TILE_EYEBROW } from '@/lib/utils/accumulationNarrative';
import { chooseArrangement, type Arrangement } from '@/lib/utils/tileFill';
import { cn } from '@/lib/utils';
import { PageVerdict } from '@/components/ui/page-verdict';
import { TILE_CELL_CLASS, TILE_ROW_CELL_CLASS } from '@/components/ui/tile';
import { VerdictStrip } from '@/components/ui/verdict-strip';
import { PageRest } from '@/components/ui/page-rest';
import { RowAnswers } from '@/components/ui/row-answers';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorNotice } from '@/components/ui/error-notice';
import { QuestoMeseTile } from '@/components/allocation/tiles/QuestoMeseTile';
import { ClassiDelPianoTile } from '@/components/allocation/tiles/ClassiDelPianoTile';
import { AccumuloVuotoTile } from '@/components/allocation/tiles/AccumuloVuotoTile';
import { PianiConclusiTile } from '@/components/allocation/tiles/PianiConclusiTile';
import { AccumulationPlanDialog } from '@/components/allocation/AccumulationPlanDialog';
import { DEPS } from '@/components/allocation/tiles/accumuloShared';

interface AccumuloTabProps {
  ownerId: string;
  accumulo: LiveAccumulo;
  allAssets: Asset[];
  targets: AssetAllocationTarget | null;
  band: RebalanceBand;
  /** The saved rule's method (D-RB11): a concluded plan says whether the next money follows the rule. */
  method?: RebalanceMethod;
  targetLeverageRatio: number;
  /** `projectModelEnd(...)`: where the plan would end with the model's weights; null when they are the plan's. */
  modelEnd: ClassTrajectoryPoint | null;
  /** The page re-reads assets and settings. */
  onAssetsChanged: () => void;
}

export function AccumuloTab({ ownerId, accumulo, allAssets, targets, band, method = 'trade', targetLeverageRatio, modelEnd, onAssetsChanged }: AccumuloTabProps) {
  const isDemo = useDemoMode();
  const { plansQuery, today, currentIndex, live } = accumulo;
  const plan = live?.plan;
  const settled = live?.settled;
  const modelQuery = useModelPortfolio(ownerId);
  const model = modelQuery.data ?? null;

  const isActive = plan?.status === 'active';
  const done = !!plan && isActive && isPlanDone(plan, currentIndex);
  const showTrajectory = isActive && !done && !!targets;
  const trajectory = useMemo(
    () =>
      settled && showTrajectory && targets
        ? projectClassTrajectory({ plan: settled, allAssets, installments: settled.installments, targets, band, compare: compareAllocations, currentIndex })
        : [],
    [settled, showTrajectory, allAssets, targets, band, currentIndex],
  );
  // «Oggi» is today's portfolio in every reader, never the estimate at the end of the current month (§ 5.6).
  const todayClasses = useMemo(() => (targets ? readTodayClasses(allAssets, targets, band, compareAllocations) : {}), [allAssets, targets, band]);
  // One set for the tile, the model's box and the chain: today, the plan's end and the model's.
  const countedClasses = useMemo(
    () => classesWithTarget(todayClasses, trajectory[trajectory.length - 1]?.byClass, modelEnd?.byClass),
    [todayClasses, trajectory, modelEnd],
  );
  const classRows = useMemo(
    () => selectClassStripRows(trajectory, todayClasses, currentIndex, band, countedClasses),
    [trajectory, todayClasses, currentIndex, band, countedClasses],
  );
  const reentry = useMemo(
    () => (trajectory.length > 0 ? describeBandReentry(trajectory, currentIndex, todayClasses) : ''),
    [trajectory, currentIndex, todayClasses],
  );

  const sourceCashEur = useMemo(
    () => allAssets.filter((asset) => asset.assetClass === 'cash' && asset.type === 'cash').reduce((sum, asset) => sum + calculateAssetValue(asset), 0),
    [allAssets],
  );
  const draftTotalEur = useMemo(() => (plan?.status === 'draft' ? summarizeDraftTotal(plan, allAssets, DEPS) : 0), [plan, allAssets]);

  const verdictInput = useMemo(
    () =>
      resolveAccumuloVerdictInput({ plan, currentIndex, sourceCashEur, hasModel: !!model, lineStates: live?.lineStates ?? {}, draftTotalEur, reentry, method }),
    [plan, currentIndex, sourceCashEur, model, live, draftTotalEur, reentry, method],
  );
  const verdict = useMemo(() => describeAccumuloVerdict(verdictInput), [verdictInput]);

  // ─── The phone composition (2026-10-18) ──────────────────────────────────────
  const closedPlans = useMemo(() => selectClosedPlans(plansQuery.data), [plansQuery.data]);
  const hasClasses = !!plan && showTrajectory;
  const difference = plan && model ? comparePlanToModel(plan.positions, model) : null;
  // Always the cells of the DOM, in its order; THE tile (Questo mese, or the empty state) is not among them.
  const sectionSpecs = useMemo(
    () => resolveAccumuloSections({ hasClasses, hasClosedPlans: closedPlans.length > 0 }),
    [hasClasses, closedPlans.length],
  );
  const sections = useMobileSections({ route: 'allocation', tab: 'accumulo', sections: sectionSpecs });
  const stageRef = useTabletStage();
  const tablet = useTabletComposition({ sections, order: sectionSpecs.map((section) => section.id) });
  const strip = useMemo(() => selectAccumuloStrip({ verdictInput, classRows }), [verdictInput, classRows]);
  const restCollapse = sections.collapse(VERDICT_REST_SECTION);
  const stripEyebrows = { ...sections.eyebrows, [ACCUMULO_SECTION_IDS.mese]: 'la rata del mese', [VERDICT_REST_SECTION]: 'il perché' };
  const rowAnswers = useMemo(
    () =>
      describeAccumuloClosedAnswers({
        classRows,
        planStartMonth: plan?.startMonth ?? null,
        lastClosedMonth: closedPlans[0] ? (closedPlans[0].installments[closedPlans[0].installments.length - 1]?.month ?? closedPlans[0].startMonth) : null,
      }),
    [plan, classRows, closedPlans],
  );

  // «Cambia il piano», from the installment (the plan as it is) or from the model's box (its weights).
  const [revising, setRevising] = useState<'plan' | 'model' | null>(null);
  const canRevise = !!live?.live && live.rewritableIndexes.length > 0;

  // The page's arrangement (D-TL3, doc/tile-senza-buchi/README.md § 5): chosen on the first measure of a plan, before
  // the first paint, and kept while the page is open, whatever is registered or resized afterwards.
  const [arranged, setArranged] = useState<{ planId: string; arrangement: Arrangement } | null>(null);
  const planId = plan?.id;
  const hasClosedPlans = closedPlans.length > 0;
  const handleUnfilled = useCallback(
    (left: number) => {
      if (planId) setArranged((current) => (current?.planId === planId ? current : { planId, arrangement: chooseArrangement(left, hasClosedPlans) }));
    },
    [planId, hasClosedPlans],
  );
  const closedUnderClasses = hasClasses && hasClosedPlans && arranged?.planId === planId && arranged?.arrangement === 'second';

  /**
   * What a strip cell opens: «Rata» THE tile (it never closes: the page scrolls to it), «Investito» the
   * Dove porta il piano row through the controller, the class cell the verdict's «Il perché».
   */
  const handleStripOpen = (section: string) => {
    if (section === VERDICT_REST_SECTION) {
      restCollapse?.onOpenChange(true);
      return;
    }
    if (section === ACCUMULO_SECTION_IDS.mese) {
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const lead = document.getElementById(ACCUMULO_SECTION_IDS.mese);
      lead?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
      // A row's button is disabled until the day's prices are in, and a disabled button takes no focus.
      lead?.querySelector<HTMLElement>('button:not(:disabled)')?.focus({ preventScroll: true });
      return;
    }
    sections.reveal(section);
  };

  const surfaceState = resolveSurfaceState({ loading: plansQuery.isLoading || modelQuery.isLoading || (!!plan && !targets), failed: plansQuery.isError });

  if (surfaceState === 'loading') {
    return (
      <div className="mt-4 space-y-3">
        <Skeleton className="h-10 w-2/3 max-w-[560px]" />
        <Skeleton className="h-4 w-1/2 max-w-[420px]" />
        <div className="grid grid-cols-1 gap-3 desktop:grid-cols-12">
          <Skeleton className="h-64 desktop:col-span-7" />
          <Skeleton className="h-64 desktop:col-span-5" />
        </div>
      </div>
    );
  }

  if (surfaceState === 'failed') {
    return (
      <div className="mt-4">
        <ErrorNotice
          className="max-w-[920px]"
          onRetry={() => void plansQuery.refetch()}
          notice={describeReadFailure({ subject: ACCUMULO_TILE_EYEBROW, consequence: describeAccumulationReadFailure(), canRetry: true })}
        />
      </div>
    );
  }

  return (
    <div className="mt-4 flex flex-col gap-3">
      {/* The stage: the verdict over the grid; on a tablet in landscape the answer on the left (verdict and
          THE tile) and the index on the right (lib/utils/tabletComposition.ts). */}
      <RowAnswers value={rowAnswers}>
        <div className={STAGE_WRAPPER_CLASS}>
          <div ref={stageRef} className={STAGE_CLASS}>
            <div data-stage="verdict" className={cn('pt-1', VERDICT_CELL_CLASS)}>
              <PageVerdict
                verdict={verdict}
                ariaLabel="Verdetto sul piano di accumulo"
                strip={<VerdictStrip figures={strip} onOpen={handleStripOpen} eyebrows={stripEyebrows} />}
                restCollapse={restCollapse}
              />
            </div>

            <div className={COMPACT_GRID_WRAPPER_CLASS}>
              {/* At 1440 Questo mese (7) and Dove porta il piano (5) share row 1 and end together (The No-Holes Rule),
                  Piani conclusi takes row 2, or closes the right column in the second arrangement; a
                  draft or a finished plan has no trajectory, so Questo mese takes the whole row. «Il resto» and
                  the rows are ONE index on a tablet in landscape. */}
              <div data-testid="accumulo-grid" className={cn(COMPACT_GRID_CLASS, closedUnderClasses && 'desktop:grid-rows-[1fr_auto]')}>
                {!plan && (
                  <div data-stage="lead" className={cn(TILE_CELL_CLASS, LEAD_CELL_CLASS, 'desktop:col-span-12 desktop:row-start-1')}>
                    <AccumuloVuotoTile
                      ownerId={ownerId}
                      allAssets={allAssets}
                      targets={targets}
                      band={band}
                      targetLeverageRatio={targetLeverageRatio}
                      model={model}
                      today={today}
                      onAssetsChanged={onAssetsChanged}
                    />
                  </div>
                )}

                {live && targets && (
                  <div
                    id={ACCUMULO_SECTION_IDS.mese}
                    data-stage="lead"
                    className={cn(TILE_CELL_CLASS, LEAD_CELL_CLASS, 'scroll-mt-24 desktop:row-start-1', showTrajectory ? 'desktop:col-span-7' : 'desktop:col-span-12', closedUnderClasses && 'desktop:row-span-2')}
                  >
                    <QuestoMeseTile
                      ownerId={ownerId}
                      live={live}
                      accumulo={accumulo}
                      allAssets={allAssets}
                      targets={targets}
                      band={band}
                      targetLeverageRatio={targetLeverageRatio}
                      model={model}
                      onRevise={() => setRevising('plan')}
                      onAssetsChanged={onAssetsChanged}
                    />
                  </div>
                )}

                <div className={INDEX_CLASS}>
                  <PageRest sections={sections} className={REST_CELL_CLASS} />

                  {plan && showTrajectory && (
                    <div className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(ACCUMULO_SECTION_IDS.classi), 'desktop:col-span-5 desktop:col-start-8 desktop:row-start-1')}>
                      <ClassiDelPianoTile
                        plan={plan}
                        trajectory={trajectory}
                        rows={classRows}
                        endInBand={countInBand(trajectory[trajectory.length - 1], countedClasses)}
                        model={difference && difference.count > 0 ? { weightsDiffer: difference.weightsDiffer, inBand: modelEnd && countInBand(rebandPoint(modelEnd, band), countedClasses), onRevise: isDemo ? null : () => setRevising('model'), canRevise } : null}
                        currentIndex={currentIndex}
                        band={band}
                        onUnfilled={handleUnfilled}
                        upcoming={selectUpcomingInstallments(plan, currentIndex)}
                        collapse={sections.collapse(ACCUMULO_SECTION_IDS.classi)}
                        asideWhenClosed={ACCUMULO_CLOSED_ASIDES[ACCUMULO_SECTION_IDS.classi]}
                      />
                    </div>
                  )}

                  {closedPlans.length > 0 && (
                    <div className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(ACCUMULO_SECTION_IDS.conclusi), 'desktop:row-start-2', closedUnderClasses ? 'desktop:col-span-5 desktop:col-start-8' : 'desktop:col-span-12')}>
                      <PianiConclusiTile
                        ownerId={ownerId}
                        plans={closedPlans}
                        allPlans={plansQuery.data ?? []}
                        targets={targets}
                        narrow={closedUnderClasses}
                        collapse={sections.collapse(ACCUMULO_SECTION_IDS.conclusi)}
                        asideWhenClosed={ACCUMULO_CLOSED_ASIDES[ACCUMULO_SECTION_IDS.conclusi]}
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </RowAnswers>

      {revising && live && targets && (
        <AccumulationPlanDialog
          open
          onClose={() => setRevising(null)}
          ownerId={ownerId}
          plan={accumulo.plan ?? live.plan}
          revise={accumulo}
          reviseFromModel={revising === 'model'}
          allAssets={allAssets}
          targets={targets}
          band={band}
          targetLeverageRatio={targetLeverageRatio}
          model={model}
          onAssetsChanged={onAssetsChanged}
          onSaved={() => setRevising(null)}
        />
      )}
    </div>
  );
}
