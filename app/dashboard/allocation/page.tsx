'use client';

/**
 * ALLOCAZIONE — a verdict over tiles (2026-08-25)
 *
 * The page answers «sono allineato al piano, e cosa faccio con i prossimi soldi?» before it shows
 * a number: a rule-generated verdict (lib/utils/allocazioneNarrative.ts) is born from each class's
 * state against its band — in banda · sopra · sotto, with the cure the saved rule gives it (RB1,
 * doc/ribilanciamento-2027 § 5.6; no score since D-RB6) — and where the next money goes, over a
 * 12-column grid of tiles that each answer one question with a reading line above their figures.
 *
 * The page has NO period axis — an allocation is always read today. Its one control is the
 * rebalance BAND (±2 · ±5 · 5/25 · custom), which re-classifies every state and COMPRA/VENDI/OK
 * across the verdict, the ring, the Piano and the Per classe chips; it lives in the Bilanciamento
 * tile's aside, next to the ring it qualifies (Alt A of the canvas, chosen on 2026-08-25).
 * «Fuori posizione» is band-INDEPENDENT (`computeBalanceScore`) and never moves with the band.
 *
 * THREE TABS (fork; Accumulo since 2026-10-07, doc/pac-ottimizzatore § RV1; Strategia since RU8,
 * 2026-11-23, doc/allocazione-strategia/README.md): «Bilanciamento» (the page as upstream has it,
 * default), «Accumulo» (`?tab=accumulo`; the plan and its month, `AccumuloTab`) and «Strategia»
 * (`?tab=strategia`; the class targets, the model portfolio and its criteria, `StrategiaTab`). Under
 * the tab bar, on the three of them, the chain of the weights (`AllocazioneChain`): Target → Modello →
 * Piano → Rata, each cell a link. The class targets' draft is held HERE (`useTargetsDraft`), so a visit
 * to another tab loses nothing; Strategia's tab wears a dot while it differs from the saved document.
 * Accumulo and Strategia are chunks of their own (`lazyComponent`, preloaded once the data is in).
 * The band is page state shared by every tab. The verdict follows the tab:
 * Bilanciamento's carries the accumulation plan's installment in place of Versa when a plan is
 * active (PO3, `pac` in `buildAllocazioneVerdict`). Accumulo is composed like the shared pages
 * below `desktop:` (strip, THE tile, closed rows; tappa A, doc/guide/accumulo.md § Composizione mobile).
 *
 * Bilanciamento:
 *   Desktop (12 col): Bilanciamento(5) | Per classe(7), ending on the same line (The No-Holes Rule)
 *                     Piano(12)
 *                     Esposizione(12)
 *                     Previdenza(12, only with a pension fund)
 *   Below desktop:    ONE sequence, the DOM above (DESIGN.md → The First-Screen Rule,
 *                     since 2026-10-15): the verdict's title → the first sentence → the strip of
 *                     two figures («Fuori posizione», the largest drift) → «Il perché» →
 *                     Bilanciamento open, its KPI value lifted into the strip → «Il resto della
 *                     pagina» → Per classe, Piano, Esposizione, Previdenza as closed rows
 *                     (`useMobileSections`, doc/guide/allocazione.md § Composizione mobile) →
 *                     the Dettaglio. No `order-*`: the phone reads the DOM.
 *   Esposizione and Previdenza are closed rows at 1440 too (D-ST7, as Intestatari in the Panoramica),
 *   not remembered there; the Esposizione reads its profiles only once its row has been opened.
 *   The targets are edited in Strategia: the pencil on Per classe and the strip's first cell go there.
 *
 * The «Dettaglio» disclosure under the grid holds the two holdings lists the old hero kept in
 * popovers — Non negoziabili (inside the total, untouchable) and Esclusi (outside it).
 *
 * ALLOCATION ROLES: every asset carries an `allocationRole` — `tradable`, `frozen`, or `excluded`
 * — and `partitionByAllocationRole` splits them BEFORE `compareAllocations`, never downstream (see
 * `allocationUtils.ts` for why the filter cannot live after the comparison: it would break the
 * Σ(current − target) = 0 invariant the plans rely on). `frozen` counts in the denominator and in
 * the percentages but never appears in a plan; `excluded` leaves the page entirely, denominator
 * included — which is why the header's total is SMALLER than the Panoramica net worth, and the
 * Bilanciamento footer says so. `Asset.excludeFromAllocation` survives only as a read-fallback in
 * `resolveAllocationRole`; never reintroduce it as a write path.
 *
 * The Piano's amount (default 1000 €) is page state on purpose: the verdict's last clause is the
 * VERSA answer at that amount whatever mode the tile shows, so the two can never disagree.
 * No component computes a figure or writes a sentence: numbers come from
 * lib/utils/allocazioneSummary.ts, words from lib/utils/allocazioneNarrative.ts.
 */

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Compass, Scale, TrendingUp } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useActiveAccount } from '@/contexts/ActiveAccountContext';
import { queryKeys } from '@/lib/query/queryKeys';
import { useAssets } from '@/lib/hooks/useAssets';
import { useSettings } from '@/lib/hooks/useSettings';
import { useGoalData } from '@/lib/hooks/useGoalData';
import { useFreshness } from '@/lib/hooks/useFreshness';
import { usePortfolioExposureState } from '@/lib/hooks/usePortfolioExposure';
import { useMobileSections } from '@/lib/hooks/useMobileSections';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { useMarketAnchors } from '@/lib/hooks/useMarketAnchors';
import { useTargetsDraft } from '@/lib/hooks/useTargetsDraft';
import { resolveRiskFreeEstimate } from '@/lib/utils/riskFreeRate';
import { composeTargets } from '@/lib/utils/targetsDraft';
import { EMPTY_DRAFT, EURO, isUnreadable, previewValue, readableValue, seedDraft } from '@/lib/utils/numberInput';
import { classesWithTarget, countInBand, rebandPoint } from '@/lib/utils/accumulationPlanUtils';
import { projectModelEnd } from '@/lib/utils/planModelOutcome';
import { ACCUMULO_HREF, ALLOCATION_TAB_IDS, buildAllocationChain, STRATEGIA_TARGET_HREF, type AllocationTabId } from '@/lib/utils/allocationChain';
import { assessModelCoherence, classTargetPercentages, modelClassMix, outsideModelByClass } from '@/lib/utils/modelPortfolio';
import { describeOutsideModelLine } from '@/lib/utils/weightOptimizerNarrative';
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
import { VERDICT_REST_SECTION } from '@/lib/utils/mobileSections';
import { liftedBlocks } from '@/lib/utils/verdictStrip';
import { calculateAssetValue } from '@/lib/services/assetService';
import {
  compareAllocations,
  deriveTargetLeverageRatio,
  resolveEffectiveTargets,
} from '@/lib/services/assetAllocationService';
import type { LeveragePlanInputs } from '@/lib/utils/leverageAwareAllocationUtils';
import type { Asset } from '@/types/assets';
import {
  applyRebalanceBand,
  computeBalanceScore,
  partitionByAllocationRole,
  buildHoldings,
  sumHoldingsByClass,
  sumHoldingsBySubCategory,
  sumTradableByClass,
  findOrphanedTargets,
  stripOrphanedSubTargets,
  DEFAULT_REBALANCE_RULE,
  rebalanceBandsEqual,
  resolveRebalanceRule,
  resolveReviewEvery,
  type AllocatableHolding,
  type RebalanceBand,
} from '@/lib/utils/allocationUtils';
import {
  ALLOCAZIONE_SECTION_IDS,
  buildCompositionPair,
  buildPensionLookThrough,
  buildPlanView,
  findPacSubstitutions,
  listPlanBuyAssetIds,
  activeClassGaps,
  buildPageBandRows,
  hasAboveWithoutTarget,
  estimatePlanSaleTax,
  resolvePlanEffects,
  isActingCure,
  planSaleNodes,
  resolveAllocazioneSections,
  selectAllocazioneStrip,
  summarizeClassGaps,
  selectCountedGaps,
  summarizeBandRows,
  summarizeHoldings,
  summarizeNextMoney,
  summarizeUntargeted,
  type PlanInputs,
  type PlanMode,
} from '@/lib/utils/allocazioneSummary';
import {
  ALLOCAZIONE_CLOSED_ASIDES,
  buildAllocazioneVerdict,
  describeAllocazioneClosedAnswers,
  describeAllocazioneHeader,
  describeBalance,
  describeBalanceFooter,
  describeBandChange,
  describeBandRing,
  describeClassCure,
  describeClasses,
  describeOutOfBandCaption,
  describePerClasseFooter,
  describePension,
  describePensionAside,
  describePlan,
  rebalanceFundedByUntargeted,
  describePlanFooter,
  describePacOverlap,
  PIANO_CLOSED_ASIDE_WITH_PLAN,
  describeOpenInstallmentAction,
  describePlanBuys,
} from '@/lib/utils/allocazioneNarrative';
import { cn } from '@/lib/utils';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageVerdict } from '@/components/ui/page-verdict';
import { PageTabs, type TabDef } from '@/components/layout/PageTabs';
import { usePublishOpenTab, useViewAreas } from '@/contexts/ViewAreasContext';
import { filterTabsByArea } from '@/lib/utils/viewAreas';
import { pageTabPanelId } from '@/components/layout/PageTabBar';
import { TabsContent } from '@/components/ui/tabs';
import { VerdictStrip } from '@/components/ui/verdict-strip';
import { PageRest } from '@/components/ui/page-rest';
import { RowAnswers } from '@/components/ui/row-answers';
import { TILE_CELL_CLASS, TILE_FOOTER_ACTION_CLASS, TILE_ROW_CELL_CLASS, type TileCollapse } from '@/components/ui/tile';
import { LazyTransactionDialog } from '@/components/dialogs/lazyAmountDialogs';
import { windowLoadFallback } from '@/components/dialogs/WindowLoadNotice';
import { lazyComponent, usePreloadWhenIdle } from '@/components/ui/lazy-component';
import { AllocazioneChain } from '@/components/allocation/AllocazioneChain';
import { TileGridSkeleton } from '@/components/ui/tile-grid-skeleton';
import { ErrorNotice } from '@/components/ui/error-notice';
import { describeReadFailure } from '@/lib/utils/statesNarrative';
import type { TileSkeletonCell } from '@/lib/utils/tileGridSkeleton';
import { BilanciamentoTile, isBilanciamentoLiftedBlock } from '@/components/allocation/tiles/BilanciamentoTile';
import { PianoTile } from '@/components/allocation/tiles/PianoTile';
import { liveTaxLosses, totalTaxLossEur } from '@/lib/utils/taxLosses';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import { buildRebalanceReview, type ReviewOrder, type ReviewResult } from '@/lib/utils/rebalanceReview';
import { reviewStatus } from '@/lib/utils/reviewCalendar';
import {
  REVIEW_FOOTER,
  describeCashLeft,
  describeDueReviewSentence,
  describeLossesAfterSales,
  describeReviewCashLine,
  describeReviewHead,
  describeReviewLossesRow,
  describeReviewOrder,
  describeReviewOrdersBrief,
  listReviewWarnings,
  describeSavedOrderState,
  describeSavedReviewHead,
  needsExecutionOrderNote,
  describeIdleReviewHead,
} from '@/lib/utils/reviewNarrative';
import {
  canDeleteReview,
  describeReviewRegisterNote,
  findOpenReview,
  lastConfirmedReviewDate,
  pickDefaultCashAccount,
  salesSettled,
  toSavedReviewInput,
} from '@/lib/utils/savedReview';
import { useRebalanceReviewMutations, useRebalanceReviews } from '@/lib/hooks/useRebalanceReviews';
import { unitPriceEur } from '@/lib/utils/costBasisEur';
import { describeWriteError } from '@/lib/utils/dialogNarrative';
import type { ReviewPanelOrder, ReviewPanelProps } from '@/components/allocation/ReviewPanel';
import type { SavedReviewOrder } from '@/types/rebalanceReview';
import type { TaxLossRow } from '@/types/assets';
import type { Narrative } from '@/lib/utils/narrative';
import { isLoanAsset } from '@/types/assets';
import { useModelPortfolio } from '@/lib/hooks/useModelPortfolio';
import { PerClasseTile } from '@/components/allocation/tiles/PerClasseTile';
import { EsposizioneTile } from '@/components/allocation/tiles/EsposizioneTile';
import { PrevidenzaTile } from '@/components/allocation/tiles/PrevidenzaTile';
import { AllocazioneDettaglio } from '@/components/allocation/AllocazioneDettaglio';
import { useLiveAccumuloPlan } from '@/lib/hooks/useLiveAccumuloPlan';
import { isPlanDone, summarizePacMonth } from '@/lib/utils/accumuloSummary';
import { getAssetDisplayTicker } from '@/lib/utils/assetDisplay';

const TaxLossesDialog = lazyComponent(() => import('@/components/allocation/TaxLossesDialog').then((m) => m.TaxLossesDialog));

/** The grid's geometry, for the skeleton: the same spans as the tiles below. */
const SKELETON_CELLS: TileSkeletonCell[] = [
  { span: 5, lines: 10 },
  { span: 7, lines: 8 },
  { span: 12, lines: 6 },
  { span: 12, lines: 3 },
  { span: 6, lines: 7 },
  { span: 6, lines: 7 },
  { span: 12, lines: 4 },
];

const ALLOCATION_TABS: TabDef[] = [
  { value: 'bilanciamento', label: 'Bilanciamento', icon: Scale },
  { value: 'strategia', label: 'Strategia', icon: Compass },
  { value: 'accumulo', label: 'Accumulo', icon: TrendingUp },
];

function getInitialTab(param: string | null): AllocationTabId {
  return (ALLOCATION_TAB_IDS as readonly string[]).includes(param ?? '') ? (param as AllocationTabId) : 'bilanciamento';
}

// Accumulo and Strategia are chunks of their own (P6, D-RU23): a tab draws its skeleton until its chunk
// arrives, and both are preloaded once the page's data is in. Never import a VALUE from these modules
// here: it would put them back in the page's initial graph (types only).
const AccumuloTab = lazyComponent(() => import('@/components/allocation/AccumuloTab').then((m) => m.AccumuloTab));
const StrategiaTab = lazyComponent(() => import('@/components/allocation/StrategiaTab').then((m) => m.StrategiaTab));
const LAZY_TABS = [AccumuloTab, StrategiaTab];
const ACCUMULO_SKELETON_CELLS: TileSkeletonCell[] = [{ span: 7, lines: 8 }, { span: 5, lines: 8 }];
const STRATEGIA_SKELETON_CELLS: TileSkeletonCell[] = [{ span: 12, lines: 10 }, { span: 7, lines: 8 }, { span: 5, lines: 6 }];

/** The Versa/Preleva amount the page opens with: the verdict needs one to name the next money. */
const DEFAULT_PLAN_AMOUNT = seedDraft(1000, EURO);

const EMPTY_HOLDINGS: AllocatableHolding[] = [];
const EMPTY_ASSETS: Asset[] = [];

export default function AllocationPage() {
  const { user } = useAuth();
  const { ownerId } = useActiveAccount();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const isDemo = useDemoMode();
  // The tab follows `?tab=`: a click on the bar sets it at once (and replaces the URL), a link — a cell
  // of the strip, «Apri il portafoglio modello», a bookmark — moves the URL and the tab follows it,
  // settled during render (doc/guide/convenzioni.md § Motion, the third answer).
  const tabParam = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState<AllocationTabId>(() => getInitialTab(tabParam));
  const [seenTabParam, setSeenTabParam] = useState(tabParam);
  if (tabParam !== seenTabParam) {
    setSeenTabParam(tabParam);
    setActiveTab(getInitialTab(tabParam));
  }
  const queryClient = useQueryClient();

  // ─── The reads: three keys, shared with every other page (2026-09-29) ──────────
  // Assets, settings and the goal document come from the hooks, so a visit after Patrimonio or
  // Impostazioni opens on the cache; the page gates on EVERY query it reads (doc/guide/stati.md).
  const assetsQuery = useAssets(ownerId);
  const settingsQuery = useSettings(ownerId);
  const goalsQuery = useGoalData(ownerId);
  const { data: assetsData, isLoading: assetsLoading, isError: assetsError } = assetsQuery;
  const { data: settings, isLoading: settingsLoading, isError: settingsError } = settingsQuery;
  const { data: goalData, isLoading: goalsLoading, isError: goalsError } = goalsQuery;
  // The header's «Aggiornato alle…» while figures restored from the persisted cache are being
  // reread. The Esposizione's profiles stay out: they sit behind a server cache of their own.
  const freshness = useFreshness([assetsQuery, settingsQuery, goalsQuery]);
  const loading = assetsLoading || settingsLoading || goalsLoading;
  /** A failed load is not an empty set: it gets an alert, never a verdict about zeros. */
  const loadFailed = assetsError || settingsError || goalsError;
  // Full, unfiltered asset list — the Previdenza tile's «tutto il patrimonio» needs every role.
  const allAssets = useMemo(() => assetsData ?? [], [assetsData]);
  // The accumulation plan the Bilanciamento verdict names in place of Versa (PO3), with its live calendar: the one
  // the chain, the review and the Accumulo tab read too (doc/accumulo-semplice § 5.1).
  const accumulo = useLiveAccumuloPlan(ownerId ?? undefined, allAssets, assetsQuery.isSuccess);
  const { plansQuery, currentIndex: pacMonthIndex, live: livePlan } = accumulo;
  const openPlan = livePlan?.plan;
  const pac = useMemo(() => summarizePacMonth(openPlan, pacMonthIndex), [openPlan, pacMonthIndex]);
  const modelQuery = useModelPortfolio(ownerId);
  const model = modelQuery.data ?? null;
  usePreloadWhenIdle(LAZY_TABS, !loading && !loadFailed);

  // The class targets' draft (D-ST5): held by the page, edited in Strategia, seeded from the settings
  // document every page shares; the ECB estimate feeds the formula while no rate is typed.
  const marketAnchors = useMarketAnchors();
  const riskFreeEstimate = resolveRiskFreeEstimate(marketAnchors);
  const targetsController = useTargetsDraft({
    ownerId,
    document: settings,
    documentUpdatedAt: settingsQuery.dataUpdatedAt,
    riskFreeEstimate: riskFreeEstimate.value,
  });
  const targetsDirty = targetsController.dirty;
  // The viewer's view (doc/essenziale/README.md § 5.4): Accumulo leaves the bar when its area is off, and still opens
  // from `?tab=accumulo`, with the «non è nel tuo menu» line under the header.
  const { areas: viewAreas } = useViewAreas();
  const allocationTabs = useMemo(
    () =>
      filterTabsByArea('/dashboard/allocation', ALLOCATION_TABS, viewAreas, activeTab).map((tab) =>
        tab.value === 'strategia' ? { ...tab, unsaved: targetsDirty } : tab,
      ),
    [targetsDirty, viewAreas, activeTab],
  );
  usePublishOpenTab('/dashboard/allocation', activeTab);

  // A reload or a closed tab with the targets' draft pending asks first (the browser's own prompt);
  // an in-app link does not (the App Router has no guard), so the bar on Strategia is the reminder.
  useEffect(() => {
    if (!targetsDirty || isDemo) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [targetsDirty, isDemo]);

  // What the goals give the classes on the draft's tree — «Dai traguardi» of Strategia — computed only
  // where it is shown; `null` while no goal weighs (the reading says so).
  const draftSlice = targetsController.draft.slice;
  const goalPreview = useMemo(() => {
    if (activeTab !== 'strategia' || !settings?.goalBasedInvestingEnabled || !goalData || !assetsData || goalData.goals.length === 0) return null;
    const resolved = resolveEffectiveTargets({
      settings: { targets: composeTargets(draftSlice), goalBasedInvestingEnabled: true, goalDrivenAllocationEnabled: true },
      goalData,
      assets: assetsData,
    });
    return resolved.fromGoals ? { targets: resolved.targets, goalCount: goalData.goals.length } : null;
  }, [activeTab, settings, goalData, assetsData, draftSlice]);

  // The page's one control: the drift tolerance that decides COMPRA/VENDI/OK. Session-only; the
  // default matches the server's ±2 p.p. so the first render equals the persisted classification.
  // AR4 (D-RA3): the account's SAVED rule (5/25 for who never chose) is where Bilanciamento starts; the
  // pill is a trial for the session — `bandTrial` is `null` while the pill shows the rule. Accumulo and
  // the model read the rule's band, never the trial (D-AR1).
  const rebalanceRule = useMemo(() => resolveRebalanceRule(settings), [settings]);
  // RC1: the tax-loss carry-forward typed from the broker; its dialog opens from the review's row (RC3), and
  // «Aggiorna» opens it on the rows the review expects after its sales (`proposed`, D-RC4).
  const [taxLossesOpen, setTaxLossesOpen] = useState(false);
  const [taxLossesOpenCount, setTaxLossesOpenCount] = useState(0); // a fresh draft at every opening
  const [taxLossesProposed, setTaxLossesProposed] = useState<TaxLossRow[] | undefined>(undefined);
  const openTaxLosses = (proposed?: TaxLossRow[]) => {
    setTaxLossesProposed(proposed);
    setTaxLossesOpenCount((count) => count + 1);
    setTaxLossesOpen(true);
  };

  // ─── The review (RC3, doc/ribilanciamento-2027/revisione-trimestrale.md § 9.3) ───────────────
  // The saved reviews: the open one is shown frozen, the last confirmed date drives the cadence. A failed read
  // only hides the cadence from the verdict (the page never judges a set it did not read).
  const reviewsQuery = useRebalanceReviews(ownerId ?? undefined);
  const reviewMutations = useRebalanceReviewMutations(ownerId ?? '');
  const reviews = reviewsQuery.data;
  const openReview = useMemo(() => (reviews ? findOpenReview(reviews) : null), [reviews]);
  const lastReviewDate = useMemo(() => (reviews ? lastConfirmedReviewDate(reviews) : null), [reviews]);
  const todayIso = getItalyDateIso();
  const reviewEvery = resolveReviewEvery(rebalanceRule);
  const reviewCalendar = useMemo(
    () => (reviewsQuery.isSuccess ? reviewStatus(todayIso, reviewEvery, lastReviewDate) : null),
    [reviewsQuery.isSuccess, todayIso, reviewEvery, lastReviewDate],
  );
  // The review's inputs are page state (the verdict reads the same proposal): the money is typed or proposed by «Usa»,
  // never filled on its own (D-RC11); the date is today unless changed; the account is proposed.
  const [reviewCashInput, setReviewCashInput] = useState(EMPTY_DRAFT);
  const [reviewDate, setReviewDate] = useState(todayIso);
  const [reviewAccountChoice, setReviewAccountChoice] = useState<string | null>(null);
  const [registerOrder, setRegisterOrder] = useState<SavedReviewOrder | null>(null);
  const [reviewArmed, setReviewArmed] = useState<'skip' | 'cancel' | null>(null);
  const [bandTrial, setBandTrial] = useState<RebalanceBand | null>(null);
  const band: RebalanceBand = bandTrial ?? rebalanceRule.band;
  const setBand = (next: RebalanceBand) => setBandTrial(rebalanceBandsEqual(next, rebalanceRule.band) ? null : next);
  // The Piano opens on Versa when the rule cures with new money only; the switch stays free.
  const [planModeChoice, setPlanModeChoice] = useState<PlanMode | null>(null);
  // With «Taglia il sovrappeso» too (D-RB11): the purchases are the new money's, Ribilancia stays an exploration.
  // RC3: a due review or an open one opens the Piano on Revisione.
  // D-SP7: with an active plan the purchases are the plan's, so what is left to do here is the review.
  const pacActive = !!openPlan && openPlan.status === 'active' && !isPlanDone(openPlan, pacMonthIndex);
  const planMode: PlanMode =
    planModeChoice ?? (pacActive || openReview || reviewCalendar?.state === 'due' || rebalanceRule.method === 'trade' ? 'rebalance' : 'contribute');
  const setPlanMode = (next: PlanMode) => setPlanModeChoice(next);
  const [amountInput, setAmountInput] = useState(DEFAULT_PLAN_AMOUNT);
  const handleTabChange = (value: string) => {
    const next = getInitialTab(value);
    setActiveTab(next);
    router.replace(`${pathname}?tab=${next}`, { scroll: false });
  };

  // What the old `Promise.all` loader composed, now derived once the three reads have answered
  // (`undefined` = not read yet; a settings or goal document that does not exist is `null`).
  const composed = useMemo(() => {
    if (!assetsData || settings === undefined || goalData === undefined) return null;

    // Split by role BEFORE any allocation math (see `partitionByAllocationRole`). Goal-derived
    // targets keep reading the full asset list — a goal is funded by total wealth.
    const { tradable, frozen, excluded } = partitionByAllocationRole(assetsData);
    const inAllocation = [...tradable, ...frozen];

    // The ONE resolution of the targets the page measures against (goal-derived, manual or
    // default) — the periodic email reads the same function (lib/utils/allocationComparison.ts).
    const { targets: effectiveTargets, fromGoals } = resolveEffectiveTargets({ settings, goalData, assets: assetsData });

    return {
      targets: effectiveTargets,
      usingGoalTargets: fromGoals,
      // The owner's "Allocazione ideale" objectives (Allocazione › Strategia) — the PAC editor's
      // Ottimizzato view reads it; `null` before the first load, same as `targets`.
      idealAllocation: settings?.idealAllocation ?? null,
      allocation: compareAllocations(inAllocation, effectiveTargets),
      // Per-instrument rows of everything IN the allocation — tradable and frozen alike. Each
      // carries its own `tradable` flag: the frozen ones count in every total and percentage but
      // are never offered as a source or destination, so the plans reach the target by moving the others.
      holdings: buildHoldings(inAllocation, calculateAssetValue),
      // The same rows WITH the debts (a mortgage on a property in the allocation, a personal
      // loan): what the frozen group reports. Never handed to a planner (2026-10-17).
      reportedHoldings: buildHoldings(inAllocation, calculateAssetValue, { includeDebts: true }),
      // The `tradable` assets themselves: the trade CANDIDATES for the leverage-aware planner.
      tradableAssets: tradable,
      // The wealth this page deliberately ignores — the home you live in, and the mortgage that
      // follows it (owner, 2026-10-17: the excluded figure is NET of its debts). Reported only.
      excludedHoldings: buildHoldings(excluded, calculateAssetValue, { includeDebts: true }),
    };
  }, [assetsData, settings, goalData]);
  const targets = composed?.targets ?? null;
  const allocation = composed?.allocation ?? null;
  const usingGoalTargets = composed?.usingGoalTargets ?? false;
  const idealAllocation = composed?.idealAllocation ?? null;
  const holdings = composed?.holdings ?? EMPTY_HOLDINGS;
  const reportedHoldings = composed?.reportedHoldings ?? EMPTY_HOLDINGS;
  const tradableAssets = composed?.tradableAssets ?? EMPTY_ASSETS;
  const excludedHoldings = composed?.excludedHoldings ?? EMPTY_HOLDINGS;

  /** «Riprova» on a failed read, and a write of the PAC tab: invalidate the three keys, never a bare refetch (doc/guide/convenzioni.md § Caching). */
  const retryLoad = () => {
    if (!ownerId) return;
    queryClient.invalidateQueries({ queryKey: queryKeys.assets.all(ownerId) });
    queryClient.invalidateQueries({ queryKey: queryKeys.settings.all(ownerId) });
    queryClient.invalidateQueries({ queryKey: queryKeys.goals.all(ownerId) });
  };

  // ─── The numbers (pure layer) ───────────────────────────────────────────────
  // Re-classify the whole result under the active band; the verdict, the plan and the chips all
  // read the banded copy so they can never disagree.
  const bandedAllocation = useMemo(
    () => (allocation ? applyRebalanceBand(allocation, band) : null),
    [allocation, band],
  );
  const balanceScore = useMemo(
    () => (bandedAllocation ? computeBalanceScore(bandedAllocation.byAssetClass) : null),
    [bandedAllocation],
  );
  const tradableByClass = useMemo(() => sumTradableByClass(holdings), [holdings]);
  const frozenGroup = useMemo(() => summarizeHoldings(reportedHoldings.filter((h) => !h.tradable)), [reportedHoldings]);
  const excludedGroup = useMemo(() => summarizeHoldings(excludedHoldings), [excludedHoldings]);
  const targetLeverageRatio = useMemo(() => deriveTargetLeverageRatio(targets), [targets]);

  // The instrument-aware planner inputs — only when the portfolio actually has leverage.
  const leverageInputs = useMemo<LeveragePlanInputs | undefined>(() => {
    if (!allocation || !allocation.hasLeveragedExposure) return undefined;
    const currentNotionalByAssetClass: Record<string, number> = {};
    for (const [assetClass, data] of Object.entries(allocation.byAssetClass)) {
      currentNotionalByAssetClass[assetClass] = data.currentValue;
    }
    // The comparison's EFFECTIVE targets, on the market base (a fixed-amount cash target keeps a
    // stale percentage in Settings).
    const targetPercentageByAssetClass: Record<string, number> = {};
    for (const [assetClass, data] of Object.entries(allocation.byAssetClass)) {
      targetPercentageByAssetClass[assetClass] = data.targetPercentage;
    }
    return {
      tradableAssets,
      currentNotionalByAssetClass,
      currentNotionalTotal: allocation.notionalValue,
      currentMarketTotal: allocation.marketValue,
      targetPercentageByAssetClass,
      targetLeverageRatio,
    };
  }, [allocation, tradableAssets, targetLeverageRatio]);

  // A target whose entire value sits in excluded assets can never be reached by any buy or sell:
  // the verdict declares it, and it is stripped from the maps handed to the planners AND to the
  // Per classe rows (a COMPRA chip the user can never act on is the same lie in both places).
  const orphanedTargets = useMemo(
    () =>
      bandedAllocation
        ? findOrphanedTargets(
            bandedAllocation.byAssetClass,
            bandedAllocation.bySubCategory,
            sumHoldingsByClass(excludedHoldings),
            sumHoldingsBySubCategory(excludedHoldings),
          )
        : [],
    [bandedAllocation, excludedHoldings],
  );
  const actionableSubCategories = useMemo(
    () => (bandedAllocation ? stripOrphanedSubTargets(bandedAllocation.bySubCategory, orphanedTargets) : {}),
    [bandedAllocation, orphanedTargets],
  );

  const gaps = useMemo(() => (bandedAllocation ? summarizeClassGaps(bandedAllocation.byAssetClass) : []), [bandedAllocation]);
  // A class with neither allocated value nor a target cannot be off target, so it never counts in
  // «N classi su M» and is never named «in linea» — «Immobili · OK · 0 €» was a verdict on a void
  // while the Previdenza tile printed the same class at 60.000 € (`isDormantClass`).
  const activeGaps = useMemo(() => activeClassGaps(gaps), [gaps]);
  // D-SP15: with an active plan, a class out of its band today that the plan's trajectory leaves inside to the end
  // says «rientra con il piano a {mese}» instead of an action — the same projection as «Dove porta il piano».
  const settledPlan = livePlan?.settled;
  // The page's classes read the trial band; the review only the saved one (§ 5.6).
  const planEffects: ReturnType<typeof resolvePlanEffects> = useMemo(
    () =>
      pacActive && settledPlan && targets
        ? resolvePlanEffects({
            plan: settledPlan,
            currentIndex: pacMonthIndex,
            allAssets,
            targets,
            compare: compareAllocations,
            trial: { band, byAssetClass: bandedAllocation?.byAssetClass },
            saved: { band: rebalanceRule.band, byAssetClass: allocation?.byAssetClass },
          })
        : {},
    [pacActive, settledPlan, targets, pacMonthIndex, allAssets, band, bandedAllocation, rebalanceRule.band, allocation],
  );
  const { page: planEffect, review: savedPlanEffect } = planEffects;
  // § 5.6: where the plan would end with the model's weights. On the three tabs: the chain's count reads it too.
  const savedPlan = accumulo.plan;
  const { today: planToday, transactions: planTransactions, ignored: planIgnored } = accumulo;
  const modelEnd = useMemo(
    () =>
      pacActive && savedPlan && model && targets && livePlan?.live
        ? projectModelEnd(savedPlan, model, {
            allAssets,
            assetsById: new Map(allAssets.map((asset) => [asset.id, asset])),
            targets,
            band: rebalanceRule.band,
            compare: compareAllocations,
            deps: { valueOf: calculateAssetValue, priceOf: unitPriceEur },
            today: planToday,
            transactions: planTransactions,
            ignored: planIgnored,
          })
        : null,
    [pacActive, savedPlan, model, targets, livePlan?.live, allAssets, rebalanceRule.band, planToday, planTransactions, planIgnored],
  );
  // The classes that count are one set for the whole page: those with a target today and, beside a plan, at its end or at
  // the model's; one held without a target is only named (D-SP37, D-BV1).
  const countedClasses = useMemo(
    () => planEffect && [...new Set([...gaps.filter((gap) => gap.targetPercentage > 0).map((gap) => gap.assetClass), ...classesWithTarget(planEffect.end.byClass, modelEnd?.byClass)])],
    [gaps, planEffect, modelEnd],
  );
  const { counted: countedGaps, untargeted: untargetedGaps } = useMemo(() => selectCountedGaps(gaps, countedClasses), [gaps, countedClasses]);
  const untargetedClasses = useMemo(() => untargetedGaps.map((gap) => gap.label), [untargetedGaps]);
  const withModel = useMemo(
    () => (planEffect && modelEnd && countedClasses ? { plan: countInBand(planEffect.end, countedClasses), model: countInBand(rebandPoint(modelEnd, band), countedClasses) } : null),
    [planEffect, modelEnd, band, countedClasses],
  );
  // ─── The review's proposal (RC2's engine, on the page's own allocation and the SAVED rule) ─────
  const labelOfAsset = useMemo(() => {
    const byId = new Map(allAssets.map((asset) => [asset.id, asset]));
    return (assetId: string) => {
      const asset = byId.get(assetId);
      return asset ? getAssetDisplayTicker(asset) || asset.name : assetId;
    };
  }, [allAssets]);
  const cashAccounts = useMemo(() => allAssets.filter((asset) => asset.type === 'cash' && !isLoanAsset(asset)), [allAssets]);
  const reviewAccount = useMemo(() => {
    const chosen = reviewAccountChoice ? cashAccounts.find((account) => account.id === reviewAccountChoice) : undefined;
    return chosen ?? pickDefaultCashAccount({ cashAccounts, assets: allAssets, model, defaultCashAssetId: settings?.dividendCashAssetId, valueOf: calculateAssetValue });
  }, [reviewAccountChoice, cashAccounts, allAssets, model, settings?.dividendCashAssetId]);
  const reviewCashIn = previewValue(reviewCashInput) ?? 0;
  const reviewLosses = useMemo(() => liveTaxLosses(settings?.taxLosses, reviewDate), [settings?.taxLosses, reviewDate]);
  const reviewResult = useMemo<ReviewResult | null>(() => {
    if (!allocation || allocation.marketValue <= 0) return null;
    return buildRebalanceReview({
      date: reviewDate,
      cashInEur: reviewCashIn,
      rule: rebalanceRule,
      allocation,
      assets: allAssets,
      model,
      losses: reviewLosses,
      activePlan: savedPlanEffect ?? null,
      deps: { valueOf: calculateAssetValue, priceOf: unitPriceEur },
    });
  }, [allocation, reviewDate, reviewCashIn, rebalanceRule, allAssets, model, reviewLosses, savedPlanEffect]);

  // The states of the classes against the band (D-RB5): the verdict, the ring, «Fuori banda», Per classe.
  const bandRows = useMemo(
    () => buildPageBandRows({ gaps: countedGaps, band, rule: rebalanceRule, marketValue: bandedAllocation?.marketValue ?? 0, effect: planEffect, review: reviewResult, openOrders: openReview?.orders }),
    [countedGaps, band, rebalanceRule, bandedAllocation, planEffect, reviewResult, openReview],
  );
  const bandSummary = useMemo(() => summarizeBandRows(bandRows), [bandRows]);
  const classStates = useMemo(
    () =>
      Object.fromEntries(
        bandRows.map((row) => [row.assetClass, { state: row.state, cure: describeClassCure(row, rebalanceRule), bandPp: row.bandPp, acting: isActingCure(row.cure) || !!row.ruleSale }]),
      ),
    [bandRows, rebalanceRule],
  );
  const excludedByClass = useMemo(() => sumHoldingsByClass(excludedHoldings), [excludedHoldings]);
  const composition = useMemo(
    () =>
      bandedAllocation
        ? buildCompositionPair(bandedAllocation.byAssetClass, bandedAllocation.notionalValue, bandedAllocation.hasLeveragedExposure)
        : { current: [], target: [] },
    [bandedAllocation],
  );

  const planInputs = useMemo<PlanInputs | null>(
    () =>
      bandedAllocation
        ? {
            byAssetClass: bandedAllocation.byAssetClass,
            bySubCategory: actionableSubCategories,
            bySpecificAsset: bandedAllocation.bySpecificAsset,
            holdings,
            tradableByClass,
            leverage: leverageInputs,
          }
        : null,
    [bandedAllocation, actionableSubCategories, holdings, tradableByClass, leverageInputs],
  );
  const planAmount = previewValue(amountInput) ?? 0;
  // RC3: the old Ribilancia engine left the Piano (§ 9.3); Revisione draws the review, so the view behind it is Versa's.
  const flowMode: PlanMode = planMode === 'rebalance' ? 'contribute' : planMode;
  const planView = useMemo(
    () => (planInputs ? buildPlanView(flowMode, planAmount, planInputs) : null),
    [planInputs, flowMode, planAmount],
  );
  // AL17 (D-AL4): with an active plan the Piano says what the PAC buys this month, and which
  // instrument the plan bought in place of one this Piano proposes. The engines are untouched.
  const pacNote = useMemo(() => {
    if (!pac || !planView || planMode === 'rebalance') return null;
    const labelOfAsset = (assetId: string): string => {
      const asset = allAssets.find((candidate) => candidate.id === assetId);
      return asset ? getAssetDisplayTicker(asset) : (holdings.find((holding) => (holding.assetId ?? holding.id) === assetId)?.label ?? assetId);
    };
    const substitutions = findPacSubstitutions(openPlan?.positions ?? [], listPlanBuyAssetIds(planView, holdings)).map((item) => ({
      replaced: labelOfAsset(item.replacedAssetId),
      buying: labelOfAsset(item.buyAssetId),
    }));
    return describePacOverlap(pac, substitutions);
  }, [pac, planView, planMode, openPlan, holdings, allAssets]);
  const nextMoney = useMemo(
    () => (planInputs ? summarizeNextMoney(planInputs, planAmount) : null),
    [planInputs, planAmount],
  );
  // What the plan's SELL legs would actually deliver. The broker withholds on the day of the sale,
  // so «vendi 25.000 €» is gross; `null` (a missing EUR cost basis or rate on some leg) keeps the
  // reading silent and the footer's «non sono considerate» — never a flattering zero.
  const saleTax = useMemo(
    () => (planView ? estimatePlanSaleTax(planSaleNodes(planView), holdings) : null),
    [planView, holdings],
  );
  const pension = useMemo(() => buildPensionLookThrough(allAssets, calculateAssetValue), [allAssets]);
  const pensionFundNames = useMemo(
    () => allAssets.filter((asset) => asset.type === 'pensionFund').map((asset) => asset.name),
    [allAssets],
  );

  const hasAssets = activeGaps.length > 0;
  const leverageInPlay = !!bandedAllocation && (bandedAllocation.hasLeveragedExposure || targetLeverageRatio > 1.01);
  const leverageReading = useMemo(
    () => (bandedAllocation && leverageInPlay ? { current: bandedAllocation.leverageRatio, target: targetLeverageRatio } : null),
    [bandedAllocation, leverageInPlay, targetLeverageRatio],
  );
  // Without leverage a negative Σdrift is wealth in classes the targets do not name (a house held
  // with no `realestate` target), not «esposizione sotto il target di leva»: read it as what it is.
  const untargeted = useMemo(() => {
    if (!bandedAllocation || !balanceScore) return null;
    return summarizeUntargeted(holdings, bandedAllocation.byAssetClass, bandedAllocation.marketValue, { leverageInPlay });
  }, [bandedAllocation, balanceScore, leverageInPlay, holdings]);
  // The exposure gap as the reading gets it: the score's only while leverage is in play.
  const leverageGapPp = leverageInPlay && balanceScore ? balanceScore.leverageGapPp : 0;

  // ─── The phone composition (2026-10-15) ──────────────────────────────────────
  // The profiles' read state, observed without reading (the tile's hook is the one that reads,
  // and only once its row has been opened): a failed first read is an `ErrorNotice` row, a failed
  // «Aggiorna» over profiles already read keeps the tile — both flag the row (`failed`).
  const profilesState = usePortfolioExposureState(ownerId ?? undefined);
  const exposureFailed = profilesState.isError;
  const hasPension = pension !== null;
  // The rows exist only with the composed grid below (the Bilanciamento tab's): the empty branch and the
  // Accumulo tab render none, so the controller knows none (`resolveAllocazioneSections`, lib/utils/allocazioneSummary.ts).
  const hasRows = activeTab === 'bilanciamento' && hasAssets && !!bandedAllocation && !!balanceScore && !!planView;
  const sectionSpecs = useMemo(() => resolveAllocazioneSections({ hasRows, hasPension, exposureFailed }), [hasRows, hasPension, exposureFailed]);
  const sections = useMobileSections({ route: 'allocation', sections: sectionSpecs });
  // At 768 the same rows on two columns; on a tablet in landscape the index beside the verdict and
  // THE tile (lib/utils/tabletComposition.ts). The specs ARE the DOM's rows.
  const stageRef = useTabletStage();
  const tablet = useTabletComposition({ sections, order: sectionSpecs.map((section) => section.id) });
  const { reveal: handleStripOpen } = sections;
  // Esposizione and Previdenza are closed rows at 1440 too (D-ST7): rare readings, as Intestatari in the
  // Panoramica. Below `desktop:` the page's controller owns them; this state answers only where it
  // returns `undefined`, and is not remembered.
  const [desktopRows, setDesktopRows] = useState<Record<string, { open: boolean; mounted: boolean }>>({});
  const desktopCollapse = (id: string): TileCollapse => ({
    id,
    open: desktopRows[id]?.open ?? false,
    mounted: desktopRows[id]?.mounted ?? false,
    failed: false,
    onOpenChange: (open) => setDesktopRows((rows) => ({ ...rows, [id]: { open, mounted: open || (rows[id]?.mounted ?? false) } })),
  });
  const exposureCollapse = sections.collapse(ALLOCAZIONE_SECTION_IDS.esposizione) ?? desktopCollapse(ALLOCAZIONE_SECTION_IDS.esposizione);
  const pensionCollapse = sections.collapse(ALLOCAZIONE_SECTION_IDS.previdenza) ?? desktopCollapse(ALLOCAZIONE_SECTION_IDS.previdenza);
  // The Esposizione reads its profiles only once its row has been opened, at every width — React
  // Query fetches a key as soon as one observer is enabled, so the hook inside the tile is off until then.
  const exposureEnabled = exposureCollapse.mounted;
  // The two figures of the first screen, read from the balance and the gaps the tiles already
  // print, on the same leverage gap and untargeted wealth the Bilanciamento reading gets; the KPI
  // «Fuori posizione» hides its value on a phone (the strip has it).
  const strip = balanceScore ? selectAllocazioneStrip({ balance: balanceScore, bandRows, leverageGapPp, untargeted }) : [];
  const bilanciamentoLifted = liftedBlocks(strip, ALLOCAZIONE_SECTION_IDS.bilanciamento).filter(isBilanciamentoLiftedBlock);
  // What each closed row answers in the landscape index (2026-10-16): figures the page already has.
  // Memoized: a new map on every render would re-render every row.
  const reviewOrderCount = planMode === 'rebalance' ? (openReview?.orders.length ?? reviewResult?.orders.length) : undefined;
  const rowAnswers = useMemo(
    () => describeAllocazioneClosedAnswers({ gaps: countedGaps, planView, pension, reviewOrderCount }),
    [countedGaps, planView, pension, reviewOrderCount],
  );

  // ─── The words (pure layer) ─────────────────────────────────────────────────
  // The review's calendar in the verdict (§ 5.9): «vendita alla revisione di fine giugno»; while due, the headline and
  // what the review does. Absent while the reviews are unread (the RB1 sentence stays).
  const verdictReview = useMemo(() => {
    if (!reviewCalendar) return null;
    // An open review's orders are the ones to make: no figure of a new proposal over them (D-BV2).
    if (reviewCalendar.state !== 'due' || !reviewResult || openReview) return { status: reviewCalendar };
    return {
      status: reviewCalendar,
      ordersBrief: describeReviewOrdersBrief(reviewResult, labelOfAsset),
      dueSentence: describeDueReviewSentence(reviewResult, { labelOf: labelOfAsset, accountName: reviewAccount?.name ?? null }),
    };
  }, [reviewCalendar, reviewResult, openReview, labelOfAsset, reviewAccount]);
  const verdict = useMemo(
    () =>
      buildAllocazioneVerdict({
        hasAssets,
        excludedValue: excludedGroup.total,
        bandRows,
        untargetedClasses,
        rule: rebalanceRule,
        leverage: leverageReading,
        nextMoney,
        orphans: orphanedTargets,
        pac,
        withModel,
        review: verdictReview,
      }),
    [hasAssets, excludedGroup.total, bandRows, untargetedClasses, rebalanceRule, leverageReading, nextMoney, orphanedTargets, pac, withModel, verdictReview],
  );

  // The header (D-ST7): the portfolio over the net worth and what stays outside, on the three tabs;
  // where the weights come from is the strip's first cell. The outside is named by asset, heaviest first.
  const outsideNames = useMemo(() => {
    const names: string[] = [];
    for (const holding of [...excludedHoldings].sort((a, b) => b.value - a.value)) {
      if (holding.value > 0 && !names.includes(holding.label)) names.push(holding.label);
    }
    return names;
  }, [excludedHoldings]);
  const headerDescription = describeAllocazioneHeader({
    portfolioValue: bandedAllocation?.marketValue ?? 0,
    netWorth: (bandedAllocation?.marketValue ?? 0) + excludedGroup.total,
    outside: outsideNames,
  });

  const header = <PageHeader title="Allocazione" description={headerDescription} freshness={freshness} />;

  // The chain of the weights (D-ST2): the documents the page already read, no new read.
  // RB2: the model's coherence with the targets (D-RB4, on the SAVED band, never the session's trial)
  // and the instruments it does not name, per class (D-RB10).
  const modelCoherence = useMemo(() => {
    if (!model || !targets || !bandedAllocation) return null;
    const assetsById = new Map(allAssets.map((asset) => [asset.id, asset]));
    return assessModelCoherence(modelClassMix(model.weights, assetsById), classTargetPercentages(targets, bandedAllocation.marketValue), rebalanceRule.band);
  }, [model, targets, bandedAllocation, allAssets, rebalanceRule.band]);
  const outsideModelLines = useMemo(() => {
    if (!model) return undefined;
    const byClass = outsideModelByClass(model.weights, allAssets, calculateAssetValue);
    const labelOf = (assetId: string) => {
      const asset = allAssets.find((candidate) => candidate.id === assetId);
      return asset ? getAssetDisplayTicker(asset) || asset.name : assetId;
    };
    return Object.fromEntries(Object.entries(byClass).map(([assetClass, entry]) => [assetClass, describeOutsideModelLine(entry.assetIds.map(labelOf), entry.valueEur)]));
  }, [model, allAssets]);
  const chainCells = buildAllocationChain({
    activeTab,
    targets: {
      targets,
      source: usingGoalTargets ? 'goals' : settings?.autoCalculateEquityBonds ? 'formula' : 'manual',
      saved: !!settings?.targets,
    },
    model: { model, failed: modelQuery.isError, coherence: modelCoherence?.rows.length ? modelCoherence.state : null },
    plan: {
      plan: openPlan,
      currentIndex: pacMonthIndex,
      failed: plansQuery.isError,
      endInBand: savedPlanEffect && countedClasses ? countInBand(savedPlanEffect.end, countedClasses) : null,
    },
  });

  // ─── The review in the Piano (RC3): the proposal, or the confirmed review frozen ────────────────
  const assetById = new Map(allAssets.map((asset) => [asset.id, asset]));
  const orderTitle = (assetId: string) => {
    const asset = assetById.get(assetId);
    if (!asset) return assetId;
    const ticker = getAssetDisplayTicker(asset);
    return ticker && ticker !== asset.name ? `${asset.name} (${ticker})` : asset.name;
  };
  const buyRankOf = (orders: ReadonlyArray<ReviewOrder>, order: ReviewOrder) => orders.filter((other) => other.side === 'buy').indexOf(order);
  const lossUsers = (orders: ReadonlyArray<ReviewOrder>) =>
    orders.filter((order) => order.side === 'sell' && (order.tax?.lossesUsedEur ?? 0) > 0).map((order) => ({ label: labelOfAsset(order.assetId), usedEur: order.tax!.lossesUsedEur }));
  const reviewBusy = reviewMutations.confirm.isPending || reviewMutations.setOrder.isPending || reviewMutations.skipRemaining.isPending || reviewMutations.remove.isPending;
  const runReviewWrite = async (write: () => Promise<unknown>, done: string) => {
    try {
      await write();
      toast.success(done);
    } catch (error) {
      toast.error(describeWriteError(error));
    }
  };
  const confirmCurrentReview = () => {
    if (!ownerId || !reviewResult) return;
    void runReviewWrite(
      () =>
        reviewMutations.confirm.mutateAsync(
          toSavedReviewInput({ ownerId, date: reviewDate, rule: rebalanceRule, cashInEur: reviewCashIn, cashAssetId: reviewAccount?.id, losses: reviewLosses, result: reviewResult }),
        ),
      'Revisione confermata: registra gli ordini uno alla volta.',
    );
  };

  let reviewPanel: Omit<ReviewPanelProps, 'actionColors'> | null = null;
  let reviewReading: Narrative | null = null;
  if (openReview) {
    const settled = salesSettled(openReview);
    const sold = openReview.orders.filter((order) => order.side === 'sell' && order.status === 'executed').map((order) => labelOfAsset(order.assetId));
    const savedLosses = liveTaxLosses(settings?.taxLosses, todayIso);
    const lossesRow = describeReviewLossesRow({ rows: savedLosses, asOf: settings?.taxLosses?.asOf ?? null, date: openReview.date, users: settled ? [] : lossUsers(openReview.orders) });
    const losses = settled
      ? {
          title: lossesRow.title,
          detail: describeLossesAfterSales(sold, totalTaxLossEur(openReview.lossesAfter)),
          actionLabel: 'Aggiorna',
          onAction: () => openTaxLosses(openReview.lossesAfter),
        }
      : { ...lossesRow, actionLabel: 'Modifica', onAction: () => openTaxLosses() };
    const orders: ReviewPanelOrder[] = openReview.orders.map((order) => ({
      seq: order.seq,
      side: order.side,
      title: orderTitle(order.assetId),
      words: describeReviewOrder(order, { labelOf: labelOfAsset }, buyRankOf(openReview.orders, order)),
      amountEur: order.amountEur,
      state: describeSavedOrderState(order),
      ...(order.status === 'todo' && !isDemo && assetById.has(order.assetId)
        ? {
            onRegister: () => setRegisterOrder(order),
            onSkip: () =>
              void runReviewWrite(
                () => reviewMutations.setOrder.mutateAsync({ reviewId: openReview.id, seq: order.seq, patch: { status: 'skipped', executedAt: todayIso } }),
                'Ordine saltato.',
              ),
          }
        : {}),
    }));
    reviewReading = describeSavedReviewHead(openReview);
    reviewPanel = {
      warnings: [],
      losses,
      orders,
      orderMatters: openReview.orders.some((order) => order.side === 'sell' && !!order.tax && (order.tax.gainEur < 0 || order.tax.lossesUsedEur > 0)),
      cashLeft: describeCashLeft(openReview),
      footer: REVIEW_FOOTER,
      busy: reviewBusy,
      onSkipRemaining: isDemo
        ? null
        : () => {
            if (reviewArmed !== 'skip') return setReviewArmed('skip');
            setReviewArmed(null);
            void runReviewWrite(() => reviewMutations.skipRemaining.mutateAsync({ reviewId: openReview.id, todayIso }), 'Revisione chiusa: gli ordini rimasti sono saltati.');
          },
      onCancel:
        isDemo || !canDeleteReview(openReview)
          ? null
          : () => {
              if (reviewArmed !== 'cancel') return setReviewArmed('cancel');
              setReviewArmed(null);
              void runReviewWrite(() => reviewMutations.remove.mutateAsync(openReview.id), 'Revisione annullata.');
            },
      armed: reviewArmed,
    };
  } else if (reviewResult && pacActive && reviewCalendar?.state === 'notDue' && reviewResult.orders.length === 0) {
    // D-SP7: nothing to sell, the plan buys, the review is not due: when it is, and the carry-forward it will use.
    reviewReading = describeIdleReviewHead(reviewResult, reviewCalendar.dueDate, rebalanceRule, { aboveWithoutTarget: hasAboveWithoutTarget(bandRows), onTrial: bandTrial !== null });
    reviewPanel = {
      warnings: listReviewWarnings(reviewResult),
      losses: {
        ...describeReviewLossesRow({ rows: reviewLosses, asOf: settings?.taxLosses?.asOf ?? null, date: reviewDate, users: [] }),
        actionLabel: 'Modifica',
        onAction: () => openTaxLosses(),
      },
      orders: [],
      orderMatters: false,
      cashLeft: null,
      footer: REVIEW_FOOTER,
    };
  } else if (reviewResult) {
    const lossesRow = describeReviewLossesRow({ rows: reviewLosses, asOf: settings?.taxLosses?.asOf ?? null, date: reviewDate, users: lossUsers(reviewResult.orders) });
    const balance = reviewAccount ? calculateAssetValue(reviewAccount) : 0;
    reviewReading = describeReviewHead(reviewResult, { date: reviewDate, rule: rebalanceRule, labelOf: labelOfAsset });
    reviewPanel = {
      fields: {
        cashInput: reviewCashInput,
        onCashInputChange: setReviewCashInput,
        date: reviewDate,
        onDateChange: setReviewDate,
        accounts: cashAccounts.map((account) => ({ id: account.id, name: account.name })),
        accountId: reviewAccount?.id ?? null,
        onAccountChange: setReviewAccountChoice,
        cashLine: reviewAccount ? describeReviewCashLine(reviewAccount.name, balance) : null,
        onUseCash: reviewAccount && balance > 0 && readableValue(reviewCashInput) !== Math.floor(balance * 100) / 100 ? () => setReviewCashInput(seedDraft(Math.floor(balance * 100) / 100, EURO)) : null,
      },
      warnings: listReviewWarnings(reviewResult),
      losses: { ...lossesRow, actionLabel: 'Modifica', onAction: () => openTaxLosses() },
      orders: reviewResult.orders.map((order) => ({
        seq: order.seq,
        side: order.side,
        title: orderTitle(order.assetId),
        words: describeReviewOrder(order, { labelOf: labelOfAsset }, buyRankOf(reviewResult.orders, order)),
        amountEur: order.amountEur,
      })),
      orderMatters: needsExecutionOrderNote(reviewResult),
      cashLeft: describeCashLeft(reviewResult),
      footer: REVIEW_FOOTER,
      busy: reviewBusy,
      // The read of the saved reviews must have answered: «at most one open» is checked against it.
      // An unreadable amount would confirm the review of the last figure that was read.
      confirm: { onConfirm: confirmCurrentReview, disabled: isDemo || !reviewsQuery.isSuccess || isUnreadable(reviewCashInput) },
    };
  }
  const registerAsset = registerOrder ? assetById.get(registerOrder.assetId) : undefined;
  const handleRegistered = (result: { transactionId: string }, data: { quantity: number }, priceEur: number) => {
    if (!openReview || !registerOrder) return;
    void runReviewWrite(
      () =>
        reviewMutations.setOrder.mutateAsync({
          reviewId: openReview.id,
          seq: registerOrder.seq,
          patch: { status: 'executed', transactionId: result.transactionId, executedAt: getItalyDateIso(), executedQuantity: data.quantity, executedAmountEur: data.quantity * priceEur },
        }),
      'Ordine registrato nella revisione.',
    );
  };

  // ─── Loading and empty states ───────────────────────────────────────────────
  if (loading) {
    return (
      <PageContainer>
        {header}
        <TileGridSkeleton cells={SKELETON_CELLS} />
      </PageContainer>
    );
  }

  // A failed read comes BEFORE the empty branch: `[]` on failure is indistinguishable from `[]`
  // on a new account, and the empty branch would judge a set that was never read.
  if (loadFailed) {
    return (
      <PageContainer>
        {header}
        <ErrorNotice
          className="max-w-[920px]"
          onRetry={retryLoad}
          notice={describeReadFailure({
            consequence: 'Strumenti e obiettivi di allocazione non sono stati letti: senza di essi il piano non è calcolabile.',
            untouched: 'Il piano registrato non è stato toccato.',
            canRetry: true,
          })}
        />
      </PageContainer>
    );
  }

  // ─── Render ─────────────────────────────────────────────────────────────────
  return (
    <PageContainer>
      {header}

      <PageTabs
        tabs={allocationTabs}
        value={activeTab}
        onValueChange={handleTabChange}
        layoutId="allocation-tab"
        ariaLabel="Sezioni di Allocazione"
        renderedPanels={new Set([activeTab])}
      >
        {/* The chain of the weights, the same on the three tabs, between the bar and the verdict. */}
        <AllocazioneChain cells={chainCells} className="mt-4" />

        {/* Only the active panel is mounted: each carries its own verdict, and two sections with the
            page-verdict view-transition name would break the page scene. */}
        {activeTab === 'bilanciamento' && (
          <TabsContent
            value="bilanciamento"
            id={pageTabPanelId('allocation-tab', 'bilanciamento')}
            aria-label="Bilanciamento"
            // Radix names a Content after ITS trigger; these triggers are plain buttons, so the
            // generated reference points at nothing. The name is the label above.
            aria-labelledby={undefined}
            className="mt-4 flex flex-col gap-3"
          >
      {/* An account with nothing to allocate: the verdict alone (it says what is missing). */}
      {!hasAssets || !bandedAllocation || !balanceScore || !planView ? (
        <div className="pt-1">
          <PageVerdict verdict={verdict} ariaLabel="Verdetto sull'allocazione" />
        </div>
      ) : (
      <>
      {/* The stage: the verdict over the grid; on a tablet in landscape the answer on the left
          (verdict and THE tile) and the index on the right (lib/utils/tabletComposition.ts). */}
      <RowAnswers value={rowAnswers}>
      <div className={STAGE_WRAPPER_CLASS}>
      <div ref={stageRef} className={STAGE_CLASS}>
      <div data-stage="verdict" className={cn('pt-1', VERDICT_CELL_CLASS)}>
        <PageVerdict
          verdict={verdict}
          ariaLabel="Verdetto sull'allocazione"
          strip={<VerdictStrip figures={strip} onOpen={handleStripOpen} eyebrows={sections.eyebrows} />}
          restCollapse={sections.collapse(VERDICT_REST_SECTION)}
        />
        {/* The way to the plan the verdict judges; on a phone the chain's «Piano» cell, just above, is that link. */}
        {bandRows.some((row) => row.planEnd && row.planEnd.state !== 'in') && (
          <Link href={ACCUMULO_HREF} className={cn(TILE_FOOTER_ACTION_CLASS, 'mt-1 hidden text-[14px] underline desktop:inline-block')}>
            Vedi dove porta il piano
          </Link>
        )}

        {/* The band re-classifies the verdict, this page's plan and every chip at once. The region is
            mounted with the page, before anything changes, so a reader is already watching it when the
            text is rewritten — one created together with its content announces nothing. In the
            verdict's box, never a loose cell of the stage; `sr-only` is out of the flow, so the box
            measures what it did. */}
        <p className="sr-only" role="status" aria-live="polite">
          {describeBandChange({ band, outOfBandCount: bandSummary.total - bandSummary.inBand, classCount: bandSummary.total })}
        </p>
      </div>

      {/* At `desktop:` ONE arrangement, whatever the data (TB2, D-TL4, doc/tile-senza-buchi/README.md § 5): Bilanciamento
          beside Per classe, both stretched to the taller one's line (Bilanciamento fills its room with its legend in rows
          and its charts, Per classe spreads its rows), then Piano and Esposizione across the page. Beside a Piano whose
          length follows the orders any column was left short. Below `desktop:` the tiles are items of the grid in the
          DOM's order, ONE sequence, no `order-*` (The First-Screen Rule): Bilanciamento, «Il resto della pagina», Per
          classe, Piano, Esposizione, Previdenza. At 768 Bilanciamento on two columns, the closed rows two by two, an
          open row on the whole grid row; on a tablet in landscape the index beside the verdict and Bilanciamento. */}
      <div className={COMPACT_GRID_WRAPPER_CLASS}>
      <div data-testid="bilanciamento-grid" className={COMPACT_GRID_CLASS}>
        <div data-stage="lead" className={cn(TILE_CELL_CLASS, LEAD_CELL_CLASS, 'desktop:col-span-5')}>
          <BilanciamentoTile
            liftedFigures={bilanciamentoLifted}
            reading={describeBalance({
              marketValue: bandedAllocation.marketValue,
              misallocationPct: balanceScore.misallocationPct,
              leverageGapPp,
              above: bandSummary.above.map((row) => row.label),
              below: bandSummary.below.map((row) => row.label),
              classCount: bandSummary.total,
              band,
              untargeted,
            })}
            band={band}
            onBandChange={setBand}
            ruleBand={rebalanceRule.band}
            bandArcs={bandRows
              .map((row) => ({ key: row.assetClass, label: row.label, targetPercentage: row.targetPercentage, state: row.state }))
              .sort((a, b) => gaps.findIndex((gap) => gap.assetClass === a.key) - gaps.findIndex((gap) => gap.assetClass === b.key))}
            ringLabel={describeBandRing(bandRows)}
            misallocationPct={balanceScore.misallocationPct}
            misallocationValue={(balanceScore.misallocationPct / 100) * bandedAllocation.notionalValue}
            outOfBandCount={bandSummary.total - bandSummary.inBand}
            classCount={bandSummary.total}
            outOfBandCaption={describeOutOfBandCaption(bandRows)}
            leverage={leverageReading}
            untargeted={untargeted}
            composition={composition}
            classValues={bandedAllocation.byAssetClass}
            footer={describeBalanceFooter({
              frozen: frozenGroup,
              excluded: excludedGroup,
              netWorth: bandedAllocation.marketValue + excludedGroup.total,
            })}
          />
        </div>

        <div className={INDEX_CLASS}>
        <PageRest sections={sections} className={REST_CELL_CLASS} />

        <div className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(ALLOCAZIONE_SECTION_IDS.perClasse), 'desktop:col-span-7')}>
          <PerClasseTile
            collapse={sections.collapse(ALLOCAZIONE_SECTION_IDS.perClasse)}
            asideWhenClosed={ALLOCAZIONE_CLOSED_ASIDES[ALLOCAZIONE_SECTION_IDS.perClasse]}
            reading={describeClasses(bandRows, untargetedClasses)}
            classStates={classStates}
            belowActs={rebalanceRule.method === 'trade' && !pacActive}
            footerNote={describePerClasseFooter(band, rebalanceRule.method, pacActive)}
            aside="corrente · target · gap"
            editHref={STRATEGIA_TARGET_HREF}
            allocation={{ ...bandedAllocation, bySubCategory: actionableSubCategories }}
            targets={targets}
            orphans={orphanedTargets}
            excludedByClass={excludedByClass}
            outsideModelByClass={outsideModelLines}
          />
        </div>

        <div className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(ALLOCAZIONE_SECTION_IDS.piano), 'desktop:col-span-12')}>
          <PianoTile
            collapse={sections.collapse(ALLOCAZIONE_SECTION_IDS.piano)}
            asideWhenClosed={pacActive ? PIANO_CLOSED_ASIDE_WITH_PLAN : ALLOCAZIONE_CLOSED_ASIDES[ALLOCAZIONE_SECTION_IDS.piano]}
            withPlan={pacActive}
            planBuys={pac && pacActive ? { reading: describePlanBuys(pac), actionLabel: describeOpenInstallmentAction(pac), onOpen: () => handleTabChange('accumulo') } : null}
            mode={planMode}
            onModeChange={setPlanMode}
            amountInput={amountInput}
            onAmountInputChange={setAmountInput}
            reading={planMode === 'rebalance' && reviewReading ? reviewReading : describePlan(planView, band, saleTax, undefined, untargeted)}
            view={planView}
            footer={describePlanFooter(planMode, !!leverageInputs, saleTax?.tax !== null && saleTax?.tax !== undefined)}
            untargetedAction={rebalanceFundedByUntargeted(planView, untargeted) ? { strategiaHref: STRATEGIA_TARGET_HREF } : null}
            pacNote={pacNote ? { reading: pacNote, onOpenAccumulo: () => handleTabChange('accumulo') } : null}
            review={reviewPanel}
          />
        </div>

        {/* A failed FIRST read of the profiles is a failed row: silent below `desktop:` (`PageRest`
            carries the one live node), an alert at 1440, where the row is closed too (RU8, D-ST7)
            but no `PageRest` speaks for it. A failed «Aggiorna» over profiles already read keeps
            the tile with its own notice. An unread slice is never a failed read: `failed` is the
            query's `isError` alone. */}
        <div className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(ALLOCAZIONE_SECTION_IDS.esposizione), 'desktop:col-span-12')}>
          {user && ownerId && exposureFailed && !profilesState.hasProfiles ? (
            <ErrorNotice
              collapse={exposureCollapse}
              live={!sections.compact}
              onRetry={() => void profilesState.refetch()}
              notice={describeReadFailure({
                subject: 'Esposizione',
                consequence: 'Le composizioni degli strumenti quotati non sono state lette: senza di esse titoli, settori ed emittenti non si pesano.',
                untouched: 'Il portafoglio e i target registrati non sono stati toccati.',
                canRetry: true,
              })}
            />
          ) : (
            user &&
            ownerId && (
              <EsposizioneTile
                userId={ownerId}
                enabled={exposureEnabled}
                collapse={exposureCollapse}
                asideWhenClosed={ALLOCAZIONE_CLOSED_ASIDES[ALLOCAZIONE_SECTION_IDS.esposizione]}
              />
            )
          )}
        </div>

        {pension && (
          <div className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(ALLOCAZIONE_SECTION_IDS.previdenza), 'desktop:col-span-12')}>
            <PrevidenzaTile
              collapse={pensionCollapse}
              asideWhenClosed={ALLOCAZIONE_CLOSED_ASIDES[ALLOCAZIONE_SECTION_IDS.previdenza]}
              reading={describePension(pension)}
              aside={describePensionAside({ fundNames: pensionFundNames, fundValue: pension.fundValue, allFrozen: pension.allFrozen })}
              lookThrough={pension}
            />
          </div>
        )}
        </div>
      </div>
      </div>
      </div>
      </div>
      </RowAnswers>

          <AllocazioneDettaglio frozen={frozenGroup} excluded={excludedGroup} />
      </>
      )}
          </TabsContent>
        )}

        {activeTab === 'accumulo' && (
          <TabsContent
            value="accumulo"
            id={pageTabPanelId('allocation-tab', 'accumulo')}
            aria-label="Accumulo"
            aria-labelledby={undefined}
          >
            {ownerId && (
              <AccumuloTab
                fallback={<TileGridSkeleton cells={ACCUMULO_SKELETON_CELLS} className="mt-4" />}
                ownerId={ownerId}
                accumulo={accumulo}
                allAssets={allAssets}
                targets={targets}
                band={rebalanceRule.band}
                method={rebalanceRule.method}
                targetLeverageRatio={targetLeverageRatio}
                modelEnd={modelEnd}
                onAssetsChanged={retryLoad}
              />
            )}
          </TabsContent>
        )}

        {activeTab === 'strategia' && (
          <TabsContent
            value="strategia"
            id={pageTabPanelId('allocation-tab', 'strategia')}
            aria-label="Strategia"
            aria-labelledby={undefined}
          >
            {ownerId && (
              <StrategiaTab
                fallback={<TileGridSkeleton verdict={false} cells={STRATEGIA_SKELETON_CELLS} className="mt-4" />}
                ownerId={ownerId}
                accumulo={accumulo}
                allAssets={allAssets}
                targets={targets}
                band={rebalanceRule.band}
                targetLeverageRatio={targetLeverageRatio}
                idealAllocation={idealAllocation}
                onAssetsChanged={retryLoad}
                controller={targetsController}
                goalsEnabled={!!settings?.goalBasedInvestingEnabled}
                goalPreview={goalPreview}
                riskFreeEstimate={riskFreeEstimate}
                ruleIsDefault={rebalanceRule === DEFAULT_REBALANCE_RULE}
                lastReviewDate={lastReviewDate}
              />
            )}
          </TabsContent>
        )}
      </PageTabs>
      {ownerId && (
        <TaxLossesDialog fallback={null}
          key={taxLossesOpenCount}
          open={taxLossesOpen}
          onClose={() => setTaxLossesOpen(false)}
          ownerId={ownerId}
          saved={settings?.taxLosses}
          proposed={taxLossesProposed}
        />
      )}
      {registerOrder && registerAsset && openReview && (
        <LazyTransactionDialog
          fallback={windowLoadFallback}
          open
          onClose={() => setRegisterOrder(null)}
          asset={registerAsset}
          prefill={{
            type: registerOrder.side,
            quantity: registerOrder.quantity,
            linkedCashAssetId: openReview.cashAssetId,
            note: describeReviewRegisterNote(openReview.date, registerOrder.seq, openReview.orders.length),
            ...(registerOrder.side === 'sell' && registerOrder.tax?.taxEur != null ? { withheldTaxEur: registerOrder.tax.taxEur } : {}),
          }}
          onCreated={(result, data, priceEur) => handleRegistered(result, data, priceEur)}
        />
      )}
    </PageContainer>
  );
}
