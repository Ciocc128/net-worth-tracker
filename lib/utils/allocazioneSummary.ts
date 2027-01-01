/**
 * Allocazione's numbers: what each tile of the redesigned page reads from the banded
 * `AllocationResult`, the three plans and the exposure payload.
 *
 * The domain rules stay where they are — the band, the roles, the invariant of the plans and the
 * leverage engine live in `allocationUtils.ts` / `leverageAwareAllocationUtils.ts` — and this
 * layer only DERIVES what the page shows: the class gaps a tile ranks, the current-vs-target
 * composition pair, one `PlanView` per mode, the slices of the next 1000 € the verdict names, the
 * ranked exposure rows and the pension look-through. Nothing here is fetched and nothing is
 * formatted: the words are `allocazioneNarrative.ts`'s.
 */

import type { AllocationData, Asset, AssetAllocationTarget, AssetClass } from '@/types/assets';
import type { ExposureEntry, ExposureViewData, PortfolioExposureData } from '@/types/exposure';
import type { SavedReviewOrder } from '@/types/rebalanceReview';
import type { ReviewResult } from '@/lib/utils/rebalanceReview';
import {
  ASSET_CLASS_CHART_INDEX,
  ASSET_CLASS_LABELS,
  assetClassSequenceIndex,
  buildContributionPlan,
  buildRebalancePlan,
  buildWithdrawalPlan,
  bandForTarget,
  classBandState,
  excessToHalfBand,
  holdingLabel,
  resolveMinSaleEur,
  resolveAllocationRole,
  type AllocatableHolding,
  type AllocationAction,
  type BalanceScore,
  type PlanNode,
  type ClassBandState,
  type RebalanceBand,
  type RebalanceMove,
  type RebalanceRule,
} from '@/lib/utils/allocationUtils';
import { findLastingReentry, lastIndexBeforeNow, projectClassTrajectory, rebandPoint, type AllocationCompare, type ClassTrajectoryPoint } from '@/lib/utils/accumulationPlanUtils';
import {
  planInstrumentContribution,
  planInstrumentRebalance,
  planInstrumentWithdrawal,
  type InstrumentTrade,
  type LeverageAwarePlan,
  type LeveragePlanInputs,
} from '@/lib/utils/leverageAwareAllocationUtils';
import { assetClassLegs } from '@/lib/utils/assetDisplayClass';
import { estimateSaleTax } from '@/lib/utils/saleTax';
import type { AccumulationPlan, MonthKey, PlanPosition } from '@/types/accumulationPlan';
import type { StripFigure } from '@/lib/utils/verdictStrip';
import type { SectionSpec } from '@/lib/hooks/useMobileSections';

/** Rows below this amount are noise, not a plan (shared with `PlanRow`). */
export const MIN_VISIBLE_AMOUNT = 0.5;

// ─── The phone composition (2026-10-15) ───────────────────────────────────────

/**
 * The ids of the page's rows below `desktop:` (`useMobileSections`, The Closed-Row Rule): THE
 * tile, Bilanciamento, is among them only as the target of a lifted block — it never closes
 * (The First-Screen Rule). The DOM ids are not narrative, so they live here
 * (the precedent of `overviewSummary.ts` and `performanceSummary.ts`).
 */
export const ALLOCAZIONE_SECTION_IDS = {
  bilanciamento: 'alloc-bilanciamento',
  perClasse: 'alloc-per-classe',
  piano: 'alloc-piano',
  esposizione: 'alloc-esposizione',
  previdenza: 'alloc-previdenza',
} as const;

/** The block of `BilanciamentoTile` the strip lifts: the KPI «Fuori posizione» — its VALUE only, the caption stays (The Lifted-Figure Rule). */
export const BILANCIAMENTO_MISALLOCATION_BLOCK = 'fuori-posizione';

/**
 * The rows below `desktop:`, in the DOM's order (The Closed-Row Rule): every tile but
 * Bilanciamento, which is THE tile and never closes (The First-Screen Rule). Module-level, so the controller
 * sees one stable list; `resolveAllocazioneSections` hands the page the rows PRESENT.
 */
const ALLOCAZIONE_SECTIONS: readonly SectionSpec[] = [
  { id: ALLOCAZIONE_SECTION_IDS.perClasse, eyebrow: 'Per classe' },
  { id: ALLOCAZIONE_SECTION_IDS.piano, eyebrow: 'Ordini' },
  { id: ALLOCAZIONE_SECTION_IDS.esposizione, eyebrow: 'Esposizione' },
  { id: ALLOCAZIONE_SECTION_IDS.previdenza, eyebrow: 'Previdenza' },
];

const NO_SECTIONS: readonly SectionSpec[] = [];

/**
 * The subset of `ALLOCAZIONE_SECTIONS` on the page: Previdenza only with a fund, the Esposizione
 * flagged when its read failed — and none while the page has no composed grid (no asset, no
 * banded allocation): the empty branch renders no row, so the controller knows none (since
 * 2026-10-16; until then the four rows were known there). Pure and here so
 * `__tests__/allocazioneSummary.test.ts` holds it.
 */
export function resolveAllocazioneSections(input: { hasRows: boolean; hasPension: boolean; exposureFailed: boolean }): readonly SectionSpec[] {
  if (!input.hasRows) return NO_SECTIONS;
  return ALLOCAZIONE_SECTIONS.flatMap((section) => {
    if (section.id === ALLOCAZIONE_SECTION_IDS.previdenza && !input.hasPension) return [];
    if (section.id === ALLOCAZIONE_SECTION_IDS.esposizione) return [{ ...section, failed: input.exposureFailed }];
    return [section];
  });
}

/** Below this share nothing is out of position: the threshold `describeBalance` prints «nulla» under. */
export const MISALLOCATION_FLOOR_PCT = 0.05;

/**
 * «Nulla è fuori posizione» is true under the floor AND with neither a leverage gap nor wealth in
 * classes the targets do not name — the reading's own condition (`describeBalance`), shared with the
 * strip cell since 2026-10-16: until then the cell said «nulla» under the floor alone, a word the
 * reading did not print when it said «lo 0,0% è fuori posizione e il 12% è in classi senza target».
 */
export function isNothingOutOfPosition(input: { misallocationPct: number; leverageGapPp: number; untargeted?: { pct: number } | null }): boolean {
  const hasLeverageGap = Math.abs(input.leverageGapPp) >= 0.5;
  const hasUntargeted = !!input.untargeted && input.untargeted.pct >= 0.5;
  return input.misallocationPct < MISALLOCATION_FLOOR_PCT && !hasLeverageGap && !hasUntargeted;
}

export interface AllocazioneStripInput {
  /** `computeBalanceScore(byAssetClass)` — band-independent. */
  balance: Pick<BalanceScore, 'misallocationPct'>;
  /** `buildClassBandRows(...)` of the active classes, on the page's band. */
  bandRows: Pick<ClassBandRow, 'state'>[];
  /** The exposure gap as the page reads it — the score's `leverageGapPp` only while leverage is in play, else 0 (what `describeBalance` gets). */
  leverageGapPp?: number;
  /** Wealth in classes the targets do not name, as the page reads it (what `describeBalance` gets). */
  untargeted?: { pct: number; labels: string[] } | null;
}

/**
 * The two figures of a phone's first screen (never a score): the share out of position — the KPI of
 * Bilanciamento, lifted from the tile — opening the Piano, and how many classes sit outside their
 * band («Fuori banda 2 su 5», D-RB6), opening Per classe. Both are read from the figures the tile
 * already prints (`__tests__/allocazioneSummary.test.ts` holds the identity). Neither is a gain or a
 * loss, so the tone is `neutral`.
 */
export function selectAllocazioneStrip({ balance, bandRows, leverageGapPp = 0, untargeted = null }: AllocazioneStripInput): StripFigure[] {
  // «nulla» exactly when the reading says it; otherwise the KPI's figure, «0,0%» included.
  const outOfPosition = !isNothingOutOfPosition({ misallocationPct: balance.misallocationPct, leverageGapPp, untargeted });
  const outOfBand = bandRows.filter((row) => row.state !== 'in').length;
  return [
    {
      label: 'Fuori posizione',
      value: outOfPosition ? balance.misallocationPct : null,
      format: 'percent',
      tone: 'neutral',
      opens: ALLOCAZIONE_SECTION_IDS.piano,
      ...(outOfPosition ? { lifts: { section: ALLOCAZIONE_SECTION_IDS.bilanciamento, block: BILANCIAMENTO_MISALLOCATION_BLOCK } } : { reason: 'nulla' }),
    },
    {
      label: 'Fuori banda',
      value: outOfBand,
      format: 'count',
      of: bandRows.length,
      tone: 'neutral',
      opens: ALLOCAZIONE_SECTION_IDS.perClasse,
    },
  ];
}

// ─── Per classe ───────────────────────────────────────────────────────────────

export interface ClassGap {
  assetClass: string;
  label: string;
  currentPercentage: number;
  targetPercentage: number;
  /** Signed drift in points: positive = over target. */
  differencePp: number;
  /** Signed drift in euro: positive = over target. */
  differenceValue: number;
  currentValue: number;
  action: AllocationAction;
  /** Neither allocated value nor a target — see `isDormantClass`. */
  dormant: boolean;
}

/** Below this, a euro figure is a rounding artefact rather than an allocation. */
const DORMANT_VALUE_EUR = 0.5;
/** Below this, a target percentage is «none declared» rather than a real instruction. */
const DORMANT_TARGET_PCT = 0.05;

/**
 * A class that holds nothing inside the allocated total AND targets nothing.
 *
 * It exists in `byAssetClass` only because the target document carries a 0% entry for it, and it
 * cannot be off target by construction — so an `OK` chip on it is a verdict on a void. The owner's
 * real estate is the case that made this necessary: the house is `excluded`, so Per classe printed
 * «Immobili · OK · 0,0% · 0% · 0 €» while the Previdenza tile, two tiles below on the same screen,
 * printed «Immobili 60.000 € · 20%». The row stays — a target entry the reader configured must
 * not vanish — but it drops the verdict, leaves the «N classi su M» denominator and is never named
 * among the classes «in linea».
 *
 * This is NOT the orphaned target (`findOrphanedTargets`), which is a POSITIVE target stranded
 * behind excluded value: that one is a setting to fix and gets a warning. A dormant class asks for
 * nothing.
 */
export function isDormantClass(data: Pick<AllocationData, 'currentValue' | 'targetPercentage'>): boolean {
  return Math.abs(data.currentValue) < DORMANT_VALUE_EUR && Math.abs(data.targetPercentage) < DORMANT_TARGET_PCT;
}

/** One row per class, in the app-wide class order, so a class sits where Storico puts it. */
export function summarizeClassGaps(
  byAssetClass: Record<string, AllocationData>,
  labels: Record<string, string> = ASSET_CLASS_LABELS,
): ClassGap[] {
  return Object.entries(byAssetClass)
    .map(([assetClass, data]) => ({
      assetClass,
      label: labels[assetClass] ?? assetClass,
      currentPercentage: data.currentPercentage,
      targetPercentage: data.targetPercentage,
      differencePp: data.difference,
      differenceValue: data.differenceValue,
      currentValue: data.currentValue,
      action: data.action,
      dormant: isDormantClass(data),
    }))
    .sort((a, b) => assetClassSequenceIndex(a.assetClass) - assetClassSequenceIndex(b.assetClass));
}

/**
 * The classes a verdict may speak about: everything the reader has money in or a plan for.
 *
 * The page counts, ranks and names classes through this, never through the raw `summarizeClassGaps`
 * — «4 classi su 8» counted two classes that can never be off target, which made the page report
 * 50% where the honest reading is 4 of 6 funded classes.
 */
export function activeClassGaps(gaps: ClassGap[]): ClassGap[] {
  return gaps.filter((gap) => !gap.dormant);
}

/** The class farthest from its target in EURO — what the Per classe reading names. */
export function largestGapByValue(gaps: ClassGap[]): ClassGap | null {
  if (gaps.length === 0) return null;
  return gaps.reduce((best, gap) => (Math.abs(gap.differenceValue) > Math.abs(best.differenceValue) ? gap : best));
}

/** The classes the band classifies as off target, farthest in POINTS first — the verdict's list. */
export function offTargetGaps(gaps: ClassGap[]): ClassGap[] {
  return gaps.filter((gap) => gap.action !== 'OK').sort((a, b) => Math.abs(b.differencePp) - Math.abs(a.differencePp));
}

// ─── Band states (D-RB5–D-RB9, doc/ribilanciamento-2027/README.md § 5.3–5.6) ──────

/**
 * What the page says about a class against its band, for the saved rule's method:
 *  - `none`: in the band, nothing to do;
 *  - `buy` / `sellToTarget`: `trade` («Riporta al target»), back to the target;
 *  - `sellToHalfBand`: `excessOnly` above the band, a sale at the next review down to half the band;
 *  - `belowMinimum`: `excessOnly` above the band, but the sale would stay under the minimum order;
 *  - `contributions`: below the band, without sales — the next money cures it;
 *  - `dilute`: above the band with `contributionsOnly` — the next money dilutes it;
 *  - `reenter`: out of the band but the active accumulation plan brings it back inside, to the end (D-SP15);
 *  - `endsBelow`: above the band, but the active plan takes it under: change the plan, never sell (D-SP17);
 *  - `planShort`: below the band, and the active plan does not leave it inside: its purchases are the plan's, so the
 *    cure is the plan, not an order (D-SP7);
 *  - `noSale`: above the band, but the review sells nothing of it (`noSaleWhy`);
 *  - `openSale`: a confirmed review still has sales of it to register; `excessEur` is their amount, as Ordini prints it.
 */
export type ClassCure = 'none' | 'buy' | 'sellToTarget' | 'sellToHalfBand' | 'belowMinimum' | 'contributions' | 'dilute' | 'reenter' | 'endsBelow' | 'planShort' | 'noSale' | 'openSale';

export interface ClassBandRow {
  assetClass: string;
  label: string;
  state: ClassBandState;
  cure: ClassCure;
  currentPercentage: number;
  targetPercentage: number;
  /** Signed drift in points: positive = over target. */
  differencePp: number;
  /** The band of this class's target, in points. */
  bandPp: number;
  /** Points beyond the band's edge (0 inside it): the verdict names the farthest first. */
  beyondEdgePp: number;
  /** `excessOnly` above the band: the euro of exposure down to half the band (base constant). 0 otherwise. */
  excessEur: number;
  /** The month the active plan brings the class back inside its band; only with `cure === 'reenter'`. */
  reentryMonth: MonthKey | null;
  /** Where the active plan leaves the class, against this row's band; null without an active plan. */
  planEnd: { percentage: number; targetPercentage: number; state: ClassBandState; month: MonthKey } | null;
  /**
   * Only with `cure === 'noSale'`: the engine's reason, a target of 0 today, the saved band (`rule`), or `unverified`:
   * nobody could ask the engine, so neither a sale nor its absence can be said.
   */
  noSaleWhy?: 'belowMinimum' | 'noCandidate' | 'coveredByOtherSale' | 'noTarget' | 'rule' | 'openReview' | 'unverified';
  /** The sale the review makes on the SAVED band while the band being tried says none (D-SP15); absent otherwise. */
  ruleSale?: { cure: 'sellToHalfBand' | 'sellToTarget' | 'openSale'; excessEur: number };
}

export interface ClassBandInput {
  /** The classes that count (`selectCountedGaps`). */
  gaps: ClassGap[];
  /** The band in force on the page (Bilanciamento's trial included). */
  band: RebalanceBand;
  /** The saved rule: its method and minimum. */
  rule: RebalanceRule;
  /** The market base of the allocation, `M` of § 5.4. */
  marketValue: number;
  /** `findBandReentries(...)` of the active plan; absent without one. */
  reentries?: Partial<Record<string, MonthKey>>;
  /** `findClassesEndingBelow(...)` of the active plan; absent without one. */
  endsBelow?: string[];
  /** The end of the active plan; absent without one. */
  end?: PlanEnd;
}

/**
 * The state and the cure of every active class (§ 5.3), farthest beyond the band's edge first, then
 * in the app-wide class order. The state is the band's; the cure depends on the saved method and,
 * with an active plan, on whether its trajectory brings the class back inside (D-RB8).
 */
export function buildClassBandRows(input: ClassBandInput): ClassBandRow[] {
  const minSale = resolveMinSaleEur(input.rule);
  return input.gaps
    .map((gap): ClassBandRow => {
      const data = { difference: gap.differencePp, targetPercentage: gap.targetPercentage };
      const state = classBandState(data, input.band);
      const bandPp = bandForTarget(input.band, gap.targetPercentage);
      const excessEur = state === 'above' && input.rule.method === 'excessOnly' ? excessToHalfBand(data, input.band, input.marketValue) : 0;
      const reentryMonth = state !== 'in' ? (input.reentries?.[gap.assetClass] ?? null) : null;
      let cure: ClassCure = 'none';
      if (state !== 'in') {
        if (reentryMonth) cure = 'reenter';
        else if (state === 'above' && input.endsBelow?.includes(gap.assetClass)) cure = 'endsBelow';
        else if (state === 'below' && input.end) cure = 'planShort';
        else if (state === 'below') cure = input.rule.method === 'trade' ? 'buy' : 'contributions';
        else if (input.rule.method === 'trade') cure = 'sellToTarget';
        else if (input.rule.method === 'contributionsOnly') cure = 'dilute';
        else cure = excessEur >= minSale ? 'sellToHalfBand' : 'belowMinimum';
      }
      return {
        assetClass: gap.assetClass,
        label: gap.label,
        state,
        cure,
        currentPercentage: gap.currentPercentage,
        targetPercentage: gap.targetPercentage,
        differencePp: gap.differencePp,
        bandPp,
        beyondEdgePp: Math.max(0, Math.abs(gap.differencePp) - bandPp),
        excessEur,
        reentryMonth,
        planEnd: planEndOf(input.end, gap.assetClass, input.band),
      };
    })
    .sort((a, b) => b.beyondEdgePp - a.beyondEdgePp || assetClassSequenceIndex(a.assetClass) - assetClassSequenceIndex(b.assetClass));
}

/**
 * The classes the page counts beside an active plan (D-SP37, D-SP38): `classesWithTarget` of today and of the ends it
 * compares, so that one still empty today and out of band at the end is not lost. A class held without a target is
 * `untargeted`: named apart, never against a band. Without a plan, `countedClasses` is absent and the classes that count
 * are those with a target today (D-BV1, doc/specs/vendite-bilanciamento.md): the review sells no other.
 */
export function selectCountedGaps(gaps: ClassGap[], countedClasses?: readonly string[]): { counted: ClassGap[]; untargeted: ClassGap[] } {
  const hasTarget = (gap: ClassGap) => (countedClasses ? countedClasses.includes(gap.assetClass) : gap.targetPercentage > 0);
  return { counted: gaps.filter(hasTarget), untargeted: gaps.filter((gap) => !hasTarget(gap) && !gap.dormant) };
}

/**
 * The rows of Bilanciamento. The band being tried decides the states and what the plan brings back; what the
 * review sells, with a plan or without (D-BV2), is read from its ENGINE's orders and never worked out again here: the saved band (D-SP15), whole shares,
 * the minimum order and a target of 0 today can each cancel a sale that the class's drift alone would announce. Once a
 * review is CONFIRMED its frozen orders are the ones to make, whatever today's prices would propose.
 */
export function buildPageBandRows(
  input: Omit<ClassBandInput, 'reentries' | 'endsBelow' | 'end'> & {
    effect?: PlanEffect;
    /** The review on the page's allocation and the saved rule (`buildRebalanceReview`); null while it cannot be computed. */
    review: Pick<ReviewResult, 'orders' | 'skipped'> | null;
    /** The orders of the confirmed review still open; absent without one. */
    openOrders?: Pick<SavedReviewOrder, 'side' | 'status' | 'amountEur' | 'reason'>[];
  },
): ClassBandRow[] {
  const { effect, review, openOrders, ...page } = input;
  const rows = buildClassBandRows({ ...page, ...effect });
  const announcesSale = (row: ClassBandRow) => row.cure === 'sellToHalfBand' || row.cure === 'sellToTarget' || row.cure === 'belowMinimum';
  if (openOrders) {
    return rows.map((row) => {
      const toDoEur = openOrders
        .filter((order) => order.side === 'sell' && order.status === 'todo' && order.reason.assetClass === row.assetClass)
        .reduce((sum, order) => sum + order.amountEur, 0);
      if (toDoEur <= 0) return announcesSale(row) ? { ...row, cure: 'noSale', noSaleWhy: 'openReview', excessEur: 0 } : row;
      const sale = { cure: 'openSale', excessEur: toDoEur } as const;
      return announcesSale(row) ? { ...row, ...sale } : { ...row, ruleSale: sale };
    });
  }
  if (!review) return rows.map((row) => (announcesSale(row) ? { ...row, cure: 'noSale', noSaleWhy: 'unverified', excessEur: 0 } : row));
  return rows.map((row) => {
    const sales = review.orders.filter((order) => order.side === 'sell' && order.reason.assetClass === row.assetClass);
    const announces = announcesSale(row);
    if (sales.length > 0) {
      const soldPp = Math.max(...sales.map((order) => order.reason.fromPct)) - Math.min(...sales.map((order) => order.reason.toPct));
      const cure = sales[0].reason.kind === 'sellToTarget' ? 'sellToTarget' : 'sellToHalfBand';
      const sale = { cure, excessEur: (soldPp / 100) * page.marketValue } as const;
      return announces ? { ...row, ...sale } : { ...row, ruleSale: sale };
    }
    if (!announces) return row;
    const why = review.skipped.find((entry) => entry.assetClass === row.assetClass)?.why;
    const onTrial = row.bandPp !== bandForTarget(page.rule.band, row.targetPercentage);
    if (row.cure === 'belowMinimum' && why === 'belowMinimum' && !onTrial) return row;
    const noSaleWhy = why === 'belowMinimum' || why === 'noCandidate' || why === 'coveredByOtherSale' ? why : row.targetPercentage <= 0 ? 'noTarget' : 'rule';
    return { ...row, cure: 'noSale', noSaleWhy, excessEur: 0 };
  });
}

/** A class above its band whose target is 0 today: the engine never sells it, so the idle review must not say that none is above. */
export function hasAboveWithoutTarget(rows: ClassBandRow[]): boolean {
  return rows.some((row) => row.state === 'above' && row.targetPercentage <= 0);
}

function planEndOf(end: PlanEnd | undefined, assetClass: string, band: RebalanceBand): ClassBandRow['planEnd'] {
  const entry = end?.byClass[assetClass as AssetClass];
  if (!end || !entry) return null;
  return {
    percentage: entry.currentPct,
    targetPercentage: entry.targetPct,
    state: classBandState({ difference: entry.driftPp, targetPercentage: entry.targetPct }, band),
    month: end.month,
  };
}

/** A cure that asks the reader to trade now or at the review: the verdict's warning tone. */
export function isActingCure(cure: ClassCure): boolean {
  return cure === 'buy' || cure === 'sellToTarget' || cure === 'sellToHalfBand' || cure === 'openSale';
}

/** «N su M in banda» and the classes out of it, by direction — the ring, the KPI, the strip. */
export function summarizeBandRows(rows: ClassBandRow[]): { inBand: number; total: number; above: ClassBandRow[]; below: ClassBandRow[] } {
  return {
    inBand: rows.filter((row) => row.state === 'in').length,
    total: rows.length,
    above: rows.filter((row) => row.state === 'above'),
    below: rows.filter((row) => row.state === 'below'),
  };
}

/**
 * D-SP15 (updates D-RB8): the first month, the current one included, from which the active plan's trajectory
 * keeps each class inside the band to the end, for the classes out of it TODAY on the page (`outOfBand`). A
 * class the plan does not leave inside is absent. The band is the one the trajectory was projected with.
 */
export function findBandReentries(input: {
  trajectory: ClassTrajectoryPoint[];
  /** `monthIndexOf(plan, today)`. */
  currentIndex: number;
  outOfBand: string[];
}): Partial<Record<string, MonthKey>> {
  const out: Partial<Record<string, MonthKey>> = {};
  for (const assetClass of input.outOfBand) {
    const month = findLastingReentry(input.trajectory, assetClass as AssetClass, lastIndexBeforeNow(input.trajectory, input.currentIndex))?.month;
    if (month && month !== 'baseline') out[assetClass] = month;
  }
  return out;
}

/** D-SP17: the classes the plan leaves UNDER the band: selling one that is above it today would deepen that. */
export function findClassesEndingBelow(trajectory: ClassTrajectoryPoint[], assetClasses: string[]): string[] {
  const end = trajectory[trajectory.length - 1]?.byClass ?? {};
  return assetClasses.filter((assetClass) => {
    const entry = end[assetClass as AssetClass];
    return !!entry && entry.outOfBand && entry.driftPp < 0;
  });
}

/** The last point of the live calendar, with the month it is read at. */
export type PlanEnd = Pick<ClassTrajectoryPoint, 'byClass'> & { month: MonthKey };

export interface PlanEffect {
  reentries: Partial<Record<string, MonthKey>>;
  endsBelow: string[];
  end: PlanEnd;
}

type ClassesOnBand = { band: RebalanceBand; byAssetClass: Record<string, AllocationData> | undefined };

/**
 * What the active plan does to the classes (§ 5.6), and where it leaves each of them: `page` on the band being tried in the page,
 * `review` on the SAVED one, because a trial must not decide which sales the review proposes. Nothing once the
 * plan's months are over: what was measured then says nothing about what comes next.
 */
export function resolvePlanEffects(input: {
  /** The live plan as if what is already in Movimenti were confirmed (`LivePlan.settled`). */
  plan: AccumulationPlan;
  currentIndex: number;
  allAssets: Asset[];
  targets: AssetAllocationTarget;
  compare: AllocationCompare;
  trial: ClassesOnBand;
  saved: ClassesOnBand;
}): { page?: PlanEffect; review?: PlanEffect } {
  const { plan, currentIndex, allAssets, targets, compare } = input;
  if (currentIndex > plan.months) return {};
  const projected = projectClassTrajectory({ plan, allAssets, installments: plan.installments, targets, band: input.saved.band, compare, currentIndex });
  const last = projected[projected.length - 1];
  if (!last || last.month === 'baseline') return {};
  const month = last.month;
  const read = ({ band, byAssetClass }: ClassesOnBand): PlanEffect | undefined => {
    if (!byAssetClass) return undefined;
    const states = Object.entries(byAssetClass).map(([assetClass, data]) => ({ assetClass, state: classBandState(data, band) }));
    const outOfBand = states.filter(({ state }) => state !== 'in').map(({ assetClass }) => assetClass);
    const trajectory = projected.map((point) => rebandPoint(point, band));
    const end = trajectory[trajectory.length - 1];
    return {
      reentries: findBandReentries({ trajectory, currentIndex, outOfBand }),
      endsBelow: findClassesEndingBelow(trajectory, states.filter(({ state }) => state === 'above').map(({ assetClass }) => assetClass)),
      end: { month, byClass: end.byClass },
    };
  };
  return { page: read(input.trial), review: read(input.saved) };
}

/**
 * The classes the account HOLDS but the targets do not name: they never enter `byAssetClass`, so
 * the score's Σdrift reads them as a negative «leverage gap» (doc/guide/allocazione.md). The page
 * names them instead of calling a house «esposizione sotto il target di leva».
 */
export function untargetedClassLabels(
  holdings: AllocatableHolding[],
  byAssetClass: Record<string, AllocationData>,
  labels: Record<string, string> = ASSET_CLASS_LABELS,
): string[] {
  const seen = new Set<string>();
  for (const holding of holdings) {
    if (holding.value > 0 && !(holding.assetClass in byAssetClass)) seen.add(holding.assetClass);
  }
  return Array.from(seen)
    .sort((a, b) => assetClassSequenceIndex(a) - assetClassSequenceIndex(b))
    .map((key) => labels[key] ?? key);
}

/** What the page reads as «patrimonio senza target» (AR5, D-RA6): euro, share of the allocated total, the classes' names. */
export interface UntargetedWealth {
  value: number;
  pct: number;
  labels: string[];
}

/** Under this share of the allocated total the page says nothing about untargeted wealth. */
export const UNTARGETED_FLOOR_PCT = 0.5;

/**
 * The wealth held in classes the targets do not name, as ONE figure for the Bilanciamento tile's
 * third KPI, the verdict and the Piano's reading (AR5, D-RA6). `null` under 0,5% of `marketValue`
 * and whenever leverage is in play (there a negative Σdrift is read as an exposure gap, not as this).
 * Without leverage `pct` equals `−leverageGapPp` of the balance score.
 */
export function summarizeUntargeted(
  holdings: AllocatableHolding[],
  byAssetClass: Record<string, AllocationData>,
  marketValue: number,
  options: { leverageInPlay?: boolean; labels?: Record<string, string> } = {},
): UntargetedWealth | null {
  if (options.leverageInPlay || !(marketValue > 0)) return null;
  const value = holdings
    .filter((holding) => holding.value > 0 && !(holding.assetClass in byAssetClass))
    .reduce((sum, holding) => sum + holding.value, 0);
  const pct = (value / marketValue) * 100;
  if (pct < UNTARGETED_FLOOR_PCT) return null;
  return { value, pct, labels: untargetedClassLabels(holdings, byAssetClass, options.labels) };
}

// ─── Bilanciamento: current vs target ─────────────────────────────────────────

export interface CompositionSegment {
  key: string;
  label: string;
  /** Segment WIDTH, 0-100; the segments of one bar sum to 100. */
  pct: number;
  /** The figure the legend prints when it differs from the width (the leveraged %). */
  displayPct?: number;
  /** The class's chart slot (`ASSET_CLASS_CHART_INDEX`), the same hue on Storico. */
  chartIndex: number;
}

export interface CompositionPair {
  current: CompositionSegment[];
  target: CompositionSegment[];
}

/**
 * The two stacked bars of the Bilanciamento tile: the current mix on the NOTIONAL total (the
 * shares fill the bar even under leverage, where the leveraged % is the label) and the target
 * mix on the comparison's EFFECTIVE `targetPercentage` (normalised, since a leveraged target
 * sums above 100) — never the raw Settings, where a fixed-amount cash target keeps a stale
 * percentage beside it.
 */
export function buildCompositionPair(
  byAssetClass: Record<string, AllocationData>,
  notionalValue: number,
  hasLeveragedExposure: boolean,
  labels: Record<string, string> = ASSET_CLASS_LABELS,
): CompositionPair {
  const segment = (key: string, pct: number, displayPct?: number): CompositionSegment => ({
    key,
    label: labels[key] ?? key,
    pct,
    ...(displayPct !== undefined ? { displayPct } : {}),
    chartIndex: ASSET_CLASS_CHART_INDEX[key] ?? 0,
  });

  const current =
    notionalValue > 0
      ? Object.entries(byAssetClass)
          .map(([key, data]) =>
            segment(key, (data.currentValue / notionalValue) * 100, hasLeveragedExposure ? data.currentPercentage : undefined),
          )
          .filter((seg) => seg.pct > 0)
          .sort((a, b) => b.pct - a.pct)
      : [];

  const targetEntries = Object.entries(byAssetClass).filter(([, data]) => data.targetPercentage > 0);
  const targetSum = targetEntries.reduce((sum, [, target]) => sum + target.targetPercentage, 0);
  const target =
    targetSum > 0
      ? targetEntries
          .map(([key, t]) =>
            segment(key, (t.targetPercentage * 100) / targetSum, hasLeveragedExposure ? t.targetPercentage : undefined),
          )
          .sort((a, b) => b.pct - a.pct)
      : [];

  return { current, target };
}

export interface CompositionLegendEntry {
  key: string;
  label: string;
  chartIndex: number;
  /** The printed figure on each side; null where the class is missing from that bar. */
  current: number | null;
  target: number | null;
}

/**
 * ONE legend for the two bars, in the current bar's order (largest first) with the target-only
 * classes appended: a class held with no target, or targeted but not held, still gets its row,
 * with a gap on the side it is missing from — the legend never hides a mismatch.
 */
export function buildCompositionLegend(pair: CompositionPair): CompositionLegendEntry[] {
  const printed = (segment: CompositionSegment): number => segment.displayPct ?? segment.pct;
  const targetByKey = new Map(pair.target.map((segment) => [segment.key, segment]));
  const entries: CompositionLegendEntry[] = pair.current.map((segment) => {
    const target = targetByKey.get(segment.key);
    return { key: segment.key, label: segment.label, chartIndex: segment.chartIndex, current: printed(segment), target: target ? printed(target) : null };
  });
  const held = new Set(pair.current.map((segment) => segment.key));
  for (const segment of pair.target) {
    if (held.has(segment.key)) continue;
    entries.push({ key: segment.key, label: segment.label, chartIndex: segment.chartIndex, current: null, target: printed(segment) });
  }
  return entries;
}

// ─── Piano ────────────────────────────────────────────────────────────────────

export type PlanMode = 'rebalance' | 'contribute' | 'withdraw';

export interface PlanInputs {
  /** Banded by-class result. */
  byAssetClass: Record<string, AllocationData>;
  /** MUST already have orphaned sub-targets stripped (`stripOrphanedSubTargets`). */
  bySubCategory: Record<string, AllocationData>;
  bySpecificAsset: Record<string, AllocationData>;
  holdings: AllocatableHolding[];
  /** Euro a plan may actually sell per class (`sumTradableByClass`). */
  tradableByClass: Record<string, number>;
  /** Present only when the portfolio has leveraged exposure: the instrument engine takes over. */
  leverage?: LeveragePlanInputs;
  labels?: Record<string, string>;
}

export type PlanView =
  | {
      mode: 'rebalance';
      /**
       * What the tile draws, class → instrument, with or without leverage. Under leverage a class
       * the engine both sells and buys in (a 1× ETF swapped for a 2× one) is TWO moves, one per
       * action, so every row stays one action with one chip.
       */
      moves: RebalanceMove[];
      /**
       * The leverage engine's own orders, one per instrument, which the reading names; null on the
       * class-level plan. The tile never draws them flat: `moves` is the same trades grouped.
       */
      trades: InstrumentTrade[] | null;
      resultingLeverageRatio: number | null;
    }
  | {
      mode: 'contribute';
      amount: number;
      /** Class → instrument, with or without leverage (under leverage, the engine's trades grouped). */
      nodes: PlanNode[];
      /** The leverage engine's orders, for the reading and the verdict; null without leverage. */
      trades: InstrumentTrade[] | null;
      /** Labels of the classes over target that receive nothing. */
      overTarget: string[];
    }
  | {
      mode: 'withdraw';
      /** What the reader asked to RECEIVE. «Prelevare 1000 €» means 1000 € in hand. */
      amount: number;
      /**
       * What the plan actually sells so that `amount` reaches the account — the requested figure
       * grossed up by the withholding. Equals `amount` when the tax is not estimable or is zero.
       */
      grossAmount: number;
      /** Whether `grossAmount` is a grossed-up figure, i.e. worth naming beside the request. */
      grossedUp: boolean;
      nodes: PlanNode[];
      trades: InstrumentTrade[] | null;
      /** Everything a withdrawal may sell (the tradable slice, never the frozen one). */
      tradableTotal: number;
      /** True when the GROSS the request needs is more than the tradable total can give. */
      exceedsPortfolio: boolean;
      /** Labels of the classes over target — the ones a withdrawal drains first. */
      overTarget: string[];
    };

const visible = (nodes: PlanNode[]): PlanNode[] => nodes.filter((node) => node.amount >= MIN_VISIBLE_AMOUNT);

/**
 * Drop a level that repeats the one above it.
 *
 * A plan is class → sub-category → instrument, and a sub-category that receives the whole of its
 * class's move and holds exactly ONE instrument prints the same euro figure twice under two
 * different names: «ETF Obbligazionari a Breve Termine +3000 €» over «iShares … (CSBGE3) +3000 €»,
 * «DBMFE +5000 €» over «iMGP DBi Managed Futures (DBMFE) +5000 €», «Bitcoin −2000 €» over
 * «WisdomTree Physical Bitcoin (WBIT) −2000 €». A third of the leg rows were that on a real
 * account, and they made the Piano tile ~1060px tall beside a ~380px neighbour.
 *
 * The CHILD survives, not the parent: the instrument is the row you can act on, and its
 * sub-category is still named in Per classe. A node with two children keeps its level — «All
 * World» over VWCE and SWDA is a real split, not a repetition.
 *
 * It takes the list whose OWN level may disappear, so the caller decides how deep the rule starts:
 * a rebalance hands it `move.children` (the sub-categories may go), the flow plans hand it each
 * class's children and keep the class, which carries the chip, the drift and the action.
 */
export function collapseRepeatedLevels(nodes: PlanNode[]): PlanNode[] {
  return nodes.map((node) => {
    const children = collapseRepeatedLevels(node.children.filter((child) => child.amount >= MIN_VISIBLE_AMOUNT));
    const [only] = children;
    // «Carries the whole move» is measured at the app's own noise floor: below half a euro the two
    // rows print the same figure, whatever the split's residual.
    if (children.length === 1 && Math.abs(only.amount - node.amount) < MIN_VISIBLE_AMOUNT) return { ...only };
    return { ...node, children };
  });
}

function overTargetLabels(byAssetClass: Record<string, AllocationData>, labels: Record<string, string>): string[] {
  return Object.entries(byAssetClass)
    .filter(([, data]) => data.action === 'VENDI')
    .map(([key]) => labels[key] ?? key);
}

/**
 * The withholding is a small fraction of the gross, so the fixed point settles in two or three
 * passes; the cap is there for the case where the tradable total stalls it.
 */
const GROSS_UP_MAX_PASSES = 6;
/** Below a euro the two gross figures print the same, so the loop has converged. */
const GROSS_UP_TOLERANCE = 1;

/**
 * How much a withdrawal must SELL so that `requestedNet` reaches the account.
 *
 * «Prelevare 1000 €» means 1000 € in hand — that is what the word means to a reader, and until
 * 2026-09-21 the plan sold exactly 1000 € and the sentence admitted that 920 € arrived. Grossing
 * up is not a division by (1 − rate): the withholding depends on WHICH instruments the plan
 * drains and on how much gain each of them carries, and which instruments it drains depends on the
 * amount. So it is a fixed point — `gross = requestedNet + tax(plan(gross))` — solved by
 * iteration, which converges because the tax grows far more slowly than the gross.
 *
 * `planFor` is the planner — the class split or the leverage engine — capped at the tradable
 * total. The fixed point is the same whichever of the two decides what is sold, because both hand
 * back the sold instruments as `nodes` whose leaves are keyed by holding id.
 *
 * Three honest exits. When the tax is not estimable (a leg without an EUR cost basis or a rate)
 * the plan sells the requested figure unchanged and nothing promises a net. When the gross the
 * request needs exceeds the tradable total, the plan sells everything it can and the caller says
 * the request cannot be met. When nothing being sold carries a gain, gross equals net.
 */
function solveWithdrawalGross<P extends { nodes: PlanNode[] }>(
  requestedNet: number,
  holdings: AllocatableHolding[],
  tradableTotal: number,
  planFor: (gross: number) => P,
): { grossAmount: number; requiredGross: number; plan: P } {
  let gross = Math.max(0, requestedNet);
  let plan = planFor(gross);
  if (gross === 0) return { grossAmount: 0, requiredGross: 0, plan };

  let tax = estimatePlanSaleTax(plan.nodes, holdings)?.tax ?? null;
  // Not estimable: sell what was asked, exactly as before the gross-up existed.
  if (tax === null) return { grossAmount: Math.min(requestedNet, tradableTotal), requiredGross: requestedNet, plan };

  for (let pass = 0; pass < GROSS_UP_MAX_PASSES; pass += 1) {
    const next = requestedNet + tax;
    if (Math.abs(next - gross) < GROSS_UP_TOLERANCE) break;
    gross = next;
    plan = planFor(gross);
    const estimate = estimatePlanSaleTax(plan.nodes, holdings)?.tax ?? null;
    if (estimate === null) break;
    tax = estimate;
  }

  return { grossAmount: Math.min(gross, tradableTotal), requiredGross: gross, plan };
}

// ─── The leverage engine's trades, as the Piano's tree ────────────────────────

/** The bucket of a trade no holding matches — not expected, since both come from one asset list. */
const UNMATCHED_CLASS = 'unmatched';
const UNMATCHED_LABEL = 'Altri strumenti';

interface TradeLeg {
  assetClass: string;
  /** Always positive; the direction is the trade's sign. */
  amount: number;
  node: PlanNode;
}

/**
 * One engine trade cut into the sleeves it moves, one per class.
 *
 * The engine trades whole ASSETS, but a composite leveraged ETF sits in several classes at once
 * (60% Azioni, 40% Obbligazioni) and the tree is read by class. Each sleeve takes the share of the
 * order its value holds in the asset — the composition percentage, the weight `buildHoldings`
 * splits value and cost basis by — so the legs sum to the order and each is keyed by its holding
 * id, which is what `estimatePlanSaleTax` prices. A sleeve carries the whole order in
 * `order` (amount and ticker), so the reader can put «NTSG · Azioni» and «NTSG · Obbligazioni» back together.
 */
function splitTradeIntoLegs(trade: InstrumentTrade, sleeves: AllocatableHolding[]): TradeLeg[] {
  const size = Math.abs(trade.amount);
  const isBuy = trade.amount > 0;
  const total = sleeves.reduce((sum, sleeve) => sum + sleeve.value, 0);

  if (total <= 0) {
    // Unpriceable on purpose: `estimatePlanSaleTax` reports a leaf with no holding as unknown
    // rather than guessing a zero, and the euros stay in the tree instead of vanishing from it.
    const ticker = trade.displayTicker || trade.ticker;
    const label = ticker && ticker !== trade.name ? `${trade.name} (${ticker})` : trade.name;
    return [{
      assetClass: UNMATCHED_CLASS,
      amount: size,
      node: { key: trade.assetId, label, amount: size, currentValue: 0, newValue: 0, newPercentage: 0, targetPercentage: 0, children: [], isInstrument: true },
    }];
  }

  return sleeves.map((sleeve) => {
    const amount = (size * sleeve.value) / total;
    return {
      assetClass: sleeve.assetClass,
      amount,
      node: {
        key: sleeve.id,
        label: holdingLabel(sleeve),
        amount,
        currentValue: sleeve.value,
        newValue: isBuy ? sleeve.value + amount : Math.max(0, sleeve.value - amount),
        newPercentage: 0,
        targetPercentage: 0,
        children: [],
        isInstrument: true,
        ...(sleeves.length > 1 ? { order: { amount: size, label: trade.displayTicker || trade.ticker || trade.name } } : {}),
      },
    };
  });
}

/** Every visible leg of `trades`, bucketed by class; a trade finds its sleeves through `assetId`. */
function legsByClass(trades: InstrumentTrade[], holdings: AllocatableHolding[]): Map<string, TradeLeg[]> {
  const sleevesByAsset = new Map<string, AllocatableHolding[]>();
  for (const holding of holdings) {
    const assetId = holding.assetId ?? holding.id;
    sleevesByAsset.set(assetId, [...(sleevesByAsset.get(assetId) ?? []), holding]);
  }
  const byClass = new Map<string, TradeLeg[]>();
  for (const trade of trades) {
    for (const leg of splitTradeIntoLegs(trade, sleevesByAsset.get(trade.assetId) ?? [])) {
      if (leg.amount < MIN_VISIBLE_AMOUNT) continue;
      byClass.set(leg.assetClass, [...(byClass.get(leg.assetClass) ?? []), leg]);
    }
  }
  return byClass;
}

const byAmountDesc = (a: { amount: number }, b: { amount: number }): number => b.amount - a.amount;

const classLabel = (assetClass: string, labels: Record<string, string>): string =>
  assetClass === UNMATCHED_CLASS ? UNMATCHED_LABEL : (labels[assetClass] ?? assetClass);

/**
 * A Versa or Preleva of the leverage engine as the class → instrument tree the plan without
 * leverage draws, so the two engines read the same and the withholding can be priced on the sold
 * legs. The class row's «→ %» is where the ENGINE leaves the class — notional over the post-trade
 * market base, the measure Per classe prints — not a re-derivation from the legs' market euros,
 * which would drop the leverage each of those euros carries.
 */
function groupFlowTrades(plan: LeverageAwarePlan, inputs: PlanInputs, labels: Record<string, string>): PlanNode[] {
  const nodes: PlanNode[] = [];
  for (const [assetClass, legs] of legsByClass(plan.trades, inputs.holdings)) {
    const notionalAfter = plan.resultingNotionalByAssetClass[assetClass] ?? 0;
    nodes.push({
      key: assetClass,
      label: classLabel(assetClass, labels),
      amount: legs.reduce((sum, leg) => sum + leg.amount, 0),
      currentValue: inputs.byAssetClass[assetClass]?.currentValue ?? 0,
      newValue: notionalAfter,
      newPercentage: plan.resultingMarketTotal > 0 ? (notionalAfter / plan.resultingMarketTotal) * 100 : 0,
      targetPercentage: inputs.byAssetClass[assetClass]?.targetPercentage ?? 0,
      children: legs.map((leg) => leg.node).sort(byAmountDesc),
    });
  }
  return visible(nodes).sort(byAmountDesc);
}

/**
 * A Ribilancia of the leverage engine as class moves with their instruments under them.
 *
 * Unlike the class plan, the engine may sell AND buy inside one class — swapping a 1× ETF for a
 * 2× one is how it moves the leverage without moving the mix — so a class yields up to two moves,
 * one per action: a row is one order direction with one chip, never a net no broker fills. Moves
 * sort by size like `buildRebalancePlan`'s, and nothing is capped by frozen wealth, because the
 * engine's candidates are the tradable assets only.
 */
function groupRebalanceTrades(plan: LeverageAwarePlan, inputs: PlanInputs, labels: Record<string, string>): RebalanceMove[] {
  const sides = [
    ['VENDI', legsByClass(plan.trades.filter((trade) => trade.amount < 0), inputs.holdings)],
    ['COMPRA', legsByClass(plan.trades.filter((trade) => trade.amount > 0), inputs.holdings)],
  ] as const;
  const moves: RebalanceMove[] = [];
  for (const [action, byClass] of sides) {
    for (const [assetClass, legs] of byClass) {
      const amount = legs.reduce((sum, leg) => sum + leg.amount, 0);
      const currentPercentage = inputs.byAssetClass[assetClass]?.currentPercentage ?? 0;
      const targetPercentage = inputs.byAssetClass[assetClass]?.targetPercentage ?? 0;
      moves.push({
        assetClass,
        label: classLabel(assetClass, labels),
        action,
        amount,
        requestedAmount: amount,
        limitedByFrozen: false,
        differencePp: currentPercentage - targetPercentage,
        currentPercentage,
        targetPercentage,
        children: legs.map((leg) => leg.node).sort(byAmountDesc),
      });
    }
  }
  return moves.filter((move) => move.amount >= MIN_VISIBLE_AMOUNT).sort(byAmountDesc);
}

/** The plan the Piano tile shows for a mode and an amount, from the same inputs the page holds. */
export function buildPlanView(mode: PlanMode, amount: number, inputs: PlanInputs): PlanView {
  const labels = inputs.labels ?? ASSET_CLASS_LABELS;
  const { leverage } = inputs;
  const safeAmount = Number.isFinite(amount) && amount > 0 ? amount : 0;

  if (mode === 'rebalance') {
    if (leverage) {
      const plan = planInstrumentRebalance(
        leverage.tradableAssets,
        leverage.currentNotionalByAssetClass,
        leverage.currentNotionalTotal,
        leverage.currentMarketTotal,
        leverage.targetPercentageByAssetClass,
        leverage.targetLeverageRatio,
      );
      return { mode, moves: groupRebalanceTrades(plan, inputs, labels), trades: plan.trades, resultingLeverageRatio: plan.resultingLeverageRatio };
    }
    return {
      mode,
      // With the descent every move names the instruments to trade, like Versa and Preleva do: a
      // class-level «vendi 25.000 € di azioni» is not an order anyone can take to a broker.
      moves: buildRebalancePlan(inputs.byAssetClass, inputs.tradableByClass, labels, {
        bySubCategory: inputs.bySubCategory,
        bySpecificAsset: inputs.bySpecificAsset,
        holdings: inputs.holdings,
      }).map((move) => ({ ...move, children: collapseRepeatedLevels(move.children) })),
      trades: null,
      resultingLeverageRatio: null,
    };
  }

  if (mode === 'contribute') {
    if (leverage) {
      if (safeAmount <= 0) return { mode, amount: safeAmount, nodes: [], trades: [], overTarget: [] };
      const plan = planInstrumentContribution(
        leverage.tradableAssets,
        leverage.currentNotionalByAssetClass,
        leverage.currentNotionalTotal,
        leverage.currentMarketTotal,
        leverage.targetPercentageByAssetClass,
        safeAmount,
        leverage.targetLeverageRatio,
      );
      return { mode, amount: safeAmount, nodes: groupFlowTrades(plan, inputs, labels), trades: plan.trades, overTarget: [] };
    }
    const nodes =
      safeAmount > 0
        ? visible(buildContributionPlan(inputs.byAssetClass, inputs.bySubCategory, inputs.bySpecificAsset, inputs.holdings, safeAmount, labels)).map(
            (node) => ({ ...node, children: collapseRepeatedLevels(node.children) }),
          )
        : [];
    const funded = new Set(nodes.map((node) => node.key));
    const overTarget = Object.entries(inputs.byAssetClass)
      .filter(([key, data]) => data.action === 'VENDI' && !funded.has(key))
      .map(([key]) => labels[key] ?? key);
    return { mode, amount: safeAmount, nodes, trades: null, overTarget };
  }

  const tradableTotal = Object.values(inputs.tradableByClass).reduce((sum, value) => sum + value, 0);
  if (leverage) {
    // The same fixed point as the class plan: the engine is asked for the GROSS, and the tax is
    // priced on the legs it sells — the sleeves of the assets it drains, keyed by holding id.
    const solved = solveWithdrawalGross(safeAmount, inputs.holdings, tradableTotal, (gross) => {
      if (gross <= 0) return { nodes: [] as PlanNode[], trades: [] as InstrumentTrade[] };
      const plan = planInstrumentWithdrawal(
        leverage.tradableAssets,
        leverage.currentNotionalByAssetClass,
        leverage.currentNotionalTotal,
        leverage.currentMarketTotal,
        leverage.targetPercentageByAssetClass,
        Math.min(gross, tradableTotal),
        leverage.targetLeverageRatio,
      );
      return { nodes: groupFlowTrades(plan, inputs, labels), trades: plan.trades };
    });
    return {
      mode,
      amount: safeAmount,
      grossAmount: solved.grossAmount,
      grossedUp: solved.grossAmount - safeAmount >= GROSS_UP_TOLERANCE,
      nodes: solved.plan.nodes,
      trades: solved.plan.trades,
      tradableTotal,
      exceedsPortfolio: solved.requiredGross > 0 && solved.requiredGross >= tradableTotal,
      overTarget: [],
    };
  }

  const solved = solveWithdrawalGross(safeAmount, inputs.holdings, tradableTotal, (gross) => ({
    nodes: visible(buildWithdrawalPlan(inputs.byAssetClass, inputs.bySubCategory, inputs.holdings, Math.min(gross, tradableTotal), labels)).map(
      (node) => ({ ...node, children: collapseRepeatedLevels(node.children) }),
    ),
  }));
  return {
    mode,
    amount: safeAmount,
    grossAmount: solved.grossAmount,
    grossedUp: solved.grossAmount - safeAmount >= GROSS_UP_TOLERANCE,
    nodes: solved.plan.nodes,
    trades: null,
    tradableTotal,
    exceedsPortfolio: solved.requiredGross > 0 && solved.requiredGross >= tradableTotal,
    overTarget: overTargetLabels(inputs.byAssetClass, labels),
  };
}

// ─── The tax a proposed sale would pay ────────────────────────────────────────

export interface SaleTaxEstimate {
  /** Gross euro the plan sells. */
  gross: number;
  /** What the broker would withhold, or null when a leg cannot be estimated. */
  tax: number | null;
  /** `gross − tax`; null whenever `tax` is. */
  net: number | null;
  /** What is missing, so the reading can say it instead of printing a figure it cannot stand behind. */
  unknownReason: 'cost-basis' | 'rate' | null;
}

/** Every node with no children: on a sell tree these are the instruments, keyed by holding id. */
function planLeaves(nodes: PlanNode[]): PlanNode[] {
  return nodes.flatMap((node) => (node.children.length > 0 ? planLeaves(node.children) : [node]));
}

/**
 * The capital-gains tax a plan's SELL legs would pay, and the net that reaches the account.
 *
 * In regime amministrato the broker withholds on the day of the sale, so «vendi 25.000 €» is a
 * gross figure and the reader receives less — on a product whose defensible claim is Italian
 * fiscal fidelity, quoting only the gross is the one number it declines to finish. The estimate
 * reuses `estimateSaleTax`, the app's ONE tax rule, on the same basis the sale ledger taxes: the
 * price difference of the slice being sold, fees excluded.
 *
 * Selling a fraction f of a position realizes the fraction f of its unrealized gain, so the
 * taxable gain of a leg is `amount × (value − costBasisEur) / value`, floored at zero — a position
 * at a loss pays nothing, and no loss compensation (minusvalenze pregresse) is modelled.
 *
 * Returns `null` when the plan sells nothing. When ANY taxable leg lacks its inputs the tax is
 * `null` WITH a reason, never a silent zero: a missing cost basis would otherwise read as «no gain,
 * no tax», which is the most flattering possible lie.
 */
export function estimatePlanSaleTax(nodes: PlanNode[], holdings: AllocatableHolding[]): SaleTaxEstimate | null {
  const byId = new Map(holdings.map((holding) => [holding.id, holding]));
  const leaves = planLeaves(nodes).filter((leaf) => leaf.amount >= MIN_VISIBLE_AMOUNT);
  const gross = leaves.reduce((sum, leaf) => sum + leaf.amount, 0);
  if (gross < MIN_VISIBLE_AMOUNT) return null;

  let tax = 0;
  let unknownReason: SaleTaxEstimate['unknownReason'] = null;

  for (const leaf of leaves) {
    const holding = byId.get(leaf.key);
    // A leaf that is not a holding cannot be priced; on a sell tree it should not happen, and
    // reporting it as unknown is the honest branch if it ever does.
    if (!holding) {
      unknownReason ??= 'cost-basis';
      continue;
    }
    if (!holding.taxableOnSale || holding.value <= 0) continue;
    if (holding.costBasisEur === undefined) {
      unknownReason ??= 'cost-basis';
      continue;
    }
    if (holding.taxRate === undefined) {
      unknownReason ??= 'rate';
      continue;
    }
    const gainFraction = (holding.value - holding.costBasisEur) / holding.value;
    const taxableGain = leaf.amount * Math.max(0, gainFraction);
    tax += estimateSaleTax(taxableGain, holding.taxRate) ?? 0;
  }

  if (unknownReason) return { gross, tax: null, net: null, unknownReason };
  return { gross, tax, net: gross - tax, unknownReason: null };
}

/** The sell legs of a plan, per mode: a rebalance sells only where it is over target. */
export function planSaleNodes(view: PlanView): PlanNode[] {
  if (view.mode === 'rebalance') return view.moves.filter((move) => move.action === 'VENDI').flatMap((move) => move.children);
  if (view.mode === 'withdraw') return view.nodes;
  return [];
}

export interface MoneySlice {
  key: string;
  label: string;
  amount: number;
  /** A class of the pro-rata plan, or a real instrument of the leverage engine. */
  kind: 'class' | 'instrument';
}

export interface NextMoney {
  amount: number;
  /** Where the money goes, largest slice first; empty when nothing would be bought. */
  slices: MoneySlice[];
}

/** The verdict's «con 1000 € in più compreresti…»: the Versa answer at the plan's amount. */
export function summarizeNextMoney(inputs: PlanInputs, amount: number): NextMoney {
  const view = buildPlanView('contribute', amount, inputs);
  if (view.mode !== 'contribute') return { amount: 0, slices: [] };
  if (view.trades) {
    return {
      amount: view.amount,
      slices: view.trades
        .filter((trade) => trade.amount >= MIN_VISIBLE_AMOUNT)
        .map((trade) => ({ key: trade.assetId, label: trade.displayTicker || trade.ticker, amount: trade.amount, kind: 'instrument' as const }))
        .sort((a, b) => b.amount - a.amount),
    };
  }
  return {
    amount: view.amount,
    slices: view.nodes
      .map((node) => ({ key: node.key, label: node.label, amount: node.amount, kind: 'class' as const }))
      .sort((a, b) => b.amount - a.amount),
  };
}

// ─── Non negoziabili · Esclusi ────────────────────────────────────────────────

export interface HoldingsGroup {
  count: number;
  total: number;
  /** Largest first. */
  holdings: AllocatableHolding[];
  /** The same holdings with each one's share of the GROUP's total, 0-100 (null when the total is 0). */
  rows: Array<{ holding: AllocatableHolding; sharePct: number | null }>;
}

/**
 * `count` is the number of ASSETS, not of rows: a composite asset (a 70/30 pension fund) is one
 * holding per component in `buildHoldings` (`id` = `{assetId}:{index}`), and «2 asset» for one
 * fund would be a lie the reader cannot decode.
 */
export function summarizeHoldings(holdings: AllocatableHolding[]): HoldingsGroup {
  const sorted = [...holdings].sort((a, b) => b.value - a.value);
  const assetIds = new Set(sorted.map((holding) => holding.id.replace(/:\d+$/, '')));
  const total = sorted.reduce((sum, holding) => sum + holding.value, 0);
  const rows = sorted.map((holding) => ({ holding, sharePct: total > 0 ? (holding.value / total) * 100 : null }));
  return { count: assetIds.size, total, holdings: sorted, rows };
}

// ─── Esposizione ──────────────────────────────────────────────────────────────
//
// Five views since 2026-09 (was three): Titoli · Settori · Geografia · Valuta · Emittenti. The
// engine (`exposureEngine.ts`) already returns each view as `ExposureViewData` — entries whose
// `exposurePct` is a share of THAT VIEW'S OWN base, plus a three-bucket `coverage` (letta /
// nonApplicabile / nonLetta). This layer only reshapes that into the UI's row/remainder shape and
// derives the highlight sentences — no aggregation happens here, all of it already happened in
// the engine.

export type ExposureViewKey = 'holdings' | 'sectors' | 'geography' | 'currency' | 'issuers';

export interface ExposureRowSource {
  ticker: string;
  name: string;
  amount: number;
  /** The slice's weight inside the source (0-1) and the source's contributing value, when known
   *  — «5% di 120.000 € = 6000 €». */
  weight?: number;
  baseValue?: number;
}

export interface ExposureRow {
  key: string;
  label: string;
  caption?: string;
  amount: number;
  /** Share of the VIEW'S OWN base, one decimal — Titoli/Settori/Geografia's base is a notional
   *  sub-total, Valuta/Emittenti's is the allocatable market value. Never the whole portfolio. */
  percentage: number;
  sources: ExposureRowSource[];
}

export interface ExposureView {
  rows: ExposureRow[];
  /** The READ portion the rows don't show (a long tail past `limit`) — never folds in
   *  `nonApplicabile`/`nonLetta`, which `summarizeExposureCoverage` reports separately, in words
   *  that don't pretend a profile could fix a structurally-absent look-through. Null when every
   *  read entry is already shown. */
  remainder: { label: string; amount: number; percentage: number } | null;
}

const round1 = (value: number): number => Math.round(value * 10) / 10;

function viewData(exposure: PortfolioExposureData, view: ExposureViewKey): ExposureViewData {
  switch (view) {
    case 'holdings':
      return exposure.holdings;
    case 'sectors':
      return exposure.sectors;
    case 'geography':
      return exposure.geography;
    case 'currency':
      return exposure.currency;
    case 'issuers':
      return exposure.issuers;
  }
}

function toRow(entry: ExposureEntry, view: ExposureViewKey): ExposureRow {
  return {
    key: entry.key,
    label: entry.label,
    caption: view === 'holdings' ? entry.key : undefined, // the ticker symbol, next to the company name
    amount: entry.exposureEur,
    percentage: round1(entry.exposurePct * 100),
    sources: entry.sources.map((source) => ({
      ticker: source.ticker,
      name: source.assetName,
      amount: source.contributionEur,
      weight: source.weight,
      baseValue: source.baseValueEur,
    })),
  };
}

/** One label for every view: what the rows leave out (past `limit`) is the rest of what WAS read. */
const REMAINDER_LABEL = 'Resto del portafoglio';

/** The rows of one exposure view, the largest `limit` of them, closed by the READ residual. */
export function summarizeExposure(exposure: PortfolioExposureData, view: ExposureViewKey, limit: number): ExposureView {
  const data = viewData(exposure, view);
  const sorted = [...data.entries].sort((a, b) => b.exposureEur - a.exposureEur);
  const rows = sorted.slice(0, Math.max(0, limit)).map((entry) => toRow(entry, view));
  const shown = rows.reduce((sum, row) => sum + row.amount, 0);
  const restAmount = data.coverage.read.amountEur - shown;
  const restPct = data.coverage.baseEur > 0 ? round1((restAmount / data.coverage.baseEur) * 100) : 0;
  const remainder = restAmount > 0.5 && restPct > 0 ? { label: REMAINDER_LABEL, amount: restAmount, percentage: restPct } : null;
  return { rows, remainder };
}

/** What a view's base IS, in words — printed by the coverage line so a percentage is never ambiguous. */
const VIEW_BASE_LABELS: Record<ExposureViewKey, string> = {
  holdings: 'azionario',
  sectors: 'azionario',
  geography: 'azionario e obbligazionario',
  currency: 'portafoglio allocabile',
  issuers: 'portafoglio allocabile',
};

export interface ExposureCoverageSummary {
  view: ExposureViewKey;
  baseLabel: string;
  baseEur: number;
  readEur: number;
  readPct: number; // 0-100, one decimal
  notApplicableEur: number;
  notApplicableInstruments: string[];
  unreadEur: number;
  unreadInstruments: string[];
}

/** The coverage line's numbers for one view — replaces the old "12 asset su 15 analizzati", which
 *  counted an asset as "analysed" even when nothing came back for it. */
export function summarizeExposureCoverage(exposure: PortfolioExposureData, view: ExposureViewKey): ExposureCoverageSummary {
  const { coverage } = viewData(exposure, view);
  return {
    view,
    baseLabel: VIEW_BASE_LABELS[view],
    baseEur: coverage.baseEur,
    readEur: coverage.read.amountEur,
    readPct: coverage.baseEur > 0 ? round1((coverage.read.amountEur / coverage.baseEur) * 100) : 0,
    notApplicableEur: coverage.notApplicable.amountEur,
    notApplicableInstruments: coverage.notApplicable.instruments,
    unreadEur: coverage.unread.amountEur,
    unreadInstruments: coverage.unread.instruments,
  };
}

export interface ExposureHighlights {
  topHolding: { name: string; pct: number; sourceCount: number } | null;
  topSector: { label: string; pct: number } | null;
  /** Share of the ALLOCATABLE portfolio (Emittenti's own base) — no re-normalisation needed since
   *  every allocatable instrument (funds AND stocks) now resolves to SOME issuer. */
  topIssuer: { family: string; pct: number } | null;
  topGeography: { label: string; pct: number } | null;
  topCurrency: { code: string; label: string; pct: number } | null;
  /** True when every base asset quotes in EUR (`quotationCurrencies`) while the top currency
   *  EXPOSURE is something else and dominant (>50%) — the contrast the Valuta view exists to
   *  surface: a portfolio that looks all-EUR at a glance can carry most of its real risk abroad. */
  currencyQuotationContrast: boolean;
}

/** What the Esposizione reading names: the heaviest holding, the first sector, the biggest
 *  issuer, the leading country, and the leading currency (with the EUR-quotation contrast when it
 *  applies — the plan's "quasi tutto il rischio è in dollari, ogni strumento quota in euro"). */
export function summarizeExposureHighlights(exposure: PortfolioExposureData): ExposureHighlights {
  const holding = [...exposure.holdings.entries].sort((a, b) => b.exposureEur - a.exposureEur)[0] ?? null;
  const sector = [...exposure.sectors.entries].sort((a, b) => b.exposureEur - a.exposureEur)[0] ?? null;
  const issuer = [...exposure.issuers.entries].sort((a, b) => b.exposureEur - a.exposureEur)[0] ?? null;
  const geography = [...exposure.geography.entries].sort((a, b) => b.exposureEur - a.exposureEur)[0] ?? null;
  const currency = [...exposure.currency.entries].sort((a, b) => b.exposureEur - a.exposureEur)[0] ?? null;

  const topCurrencyPct = currency ? round1(currency.exposurePct * 100) : 0;
  const allEurQuoted = exposure.quotationCurrencies.length === 1 && exposure.quotationCurrencies[0] === 'EUR';
  const currencyQuotationContrast = allEurQuoted && !!currency && currency.key !== 'EUR' && topCurrencyPct > 50;

  return {
    topHolding: holding ? { name: holding.label, pct: round1(holding.exposurePct * 100), sourceCount: holding.sources.length } : null,
    topSector: sector ? { label: sector.label, pct: round1(sector.exposurePct * 100) } : null,
    topIssuer: issuer ? { family: issuer.label, pct: round1(issuer.exposurePct * 100) } : null,
    topGeography: geography ? { label: geography.label, pct: round1(geography.exposurePct * 100) } : null,
    topCurrency: currency ? { code: currency.key, label: currency.label, pct: topCurrencyPct } : null,
    currencyQuotationContrast,
  };
}

// ─── Previdenza ───────────────────────────────────────────────────────────────

export interface ClassSlice {
  assetClass: string;
  label: string;
  value: number;
  percentage: number;
}

export interface PensionLookThrough {
  fundCount: number;
  fundValue: number;
  /** The funds' own mix, through their `composition`, largest first. */
  fundSlices: ClassSlice[];
  /** Every asset of the account by class — tradable, frozen AND excluded — largest first. */
  combinedSlices: ClassSlice[];
  combinedTotal: number;
  /** Whether the combined mix holds wealth the allocation excludes (the reading says «esclusi compresi»). */
  hasExcluded: boolean;
  /** Whether every fund is `frozen` — i.e. already inside the allocated total. */
  allFrozen: boolean;
}

/**
 * Every asset by class, a loan INCLUDED with its negative value (owner, 2026-10-17): «tutto il
 * patrimonio» is the net worth, so Immobili is the house minus its mortgage and Liquidità the
 * accounts minus a personal loan — the rule Composizione and Storico already follow. Until that
 * day a non-positive value was skipped and the tile printed the house GROSS beside a net total
 * elsewhere. A class below zero stays declared (a negative slice), never clamped.
 */
function toClassSlices(assets: Asset[], valueOf: (asset: Asset) => number, labels: Record<string, string>): ClassSlice[] {
  const byClass = new Map<string, number>();
  for (const asset of assets) {
    const value = valueOf(asset);
    if (value === 0) continue;
    for (const leg of assetClassLegs(asset, value)) {
      if (leg.weight === 0) continue;
      byClass.set(leg.assetClass, (byClass.get(leg.assetClass) ?? 0) + leg.weight);
    }
  }
  const total = Array.from(byClass.values()).reduce((sum, value) => sum + value, 0);
  if (total <= 0) return [];
  return Array.from(byClass.entries())
    .map(([assetClass, value]) => ({ assetClass, label: labels[assetClass] ?? assetClass, value, percentage: (value / total) * 100 }))
    .sort((a, b) => b.value - a.value);
}

/**
 * The Previdenza tile: the pension funds' own mix beside the whole account's — including the
 * excluded wealth, which is the ONE place on the page that shows it as part of the picture. Null
 * without a fund. The value function is injected so the module stays SDK-free.
 */
export function buildPensionLookThrough(
  assets: Asset[],
  valueOf: (asset: Asset) => number,
  labels: Record<string, string> = ASSET_CLASS_LABELS,
): PensionLookThrough | null {
  const funds = assets.filter((asset) => asset.type === 'pensionFund');
  if (funds.length === 0) return null;
  const combinedSlices = toClassSlices(assets, valueOf, labels);
  return {
    fundCount: funds.length,
    fundValue: funds.reduce((sum, fund) => sum + Math.max(0, valueOf(fund)), 0),
    fundSlices: toClassSlices(funds, valueOf, labels),
    combinedSlices,
    combinedTotal: combinedSlices.reduce((sum, slice) => sum + slice.value, 0),
    hasExcluded: assets.some((asset) => resolveAllocationRole(asset) === 'excluded' && valueOf(asset) > 0),
    allFrozen: funds.every((fund) => resolveAllocationRole(fund) === 'frozen'),
  };
}

// ─── Con un PAC attivo (AL17, D-AL4) ──────────────────────────────────────────

/** Whether a node (or any descendant) is an instrument; collects the instrument ids it buys. */
function collectInstrumentKeys(nodes: PlanNode[], out: Set<string>): void {
  for (const node of nodes) {
    if (node.isInstrument) out.add(node.key);
    collectInstrumentKeys(node.children, out);
  }
}

/**
 * The assets the Piano BUYS in the mode on screen, by asset id: Ribilancia's COMPRA legs, Versa's
 * nodes (under leverage, the engine's trades with a positive amount). Preleva buys nothing. A
 * sleeve of a composite instrument maps back to its asset. The plan engines are not touched: this
 * only reads what they already returned.
 */
export function listPlanBuyAssetIds(view: PlanView, holdings: AllocatableHolding[]): string[] {
  const assetIdOfHolding = new Map(holdings.map((holding) => [holding.id, holding.assetId ?? holding.id]));
  const ids = new Set<string>();
  if (view.mode === 'withdraw') return [];
  if (view.trades) {
    for (const trade of view.trades) if (trade.amount > 0) ids.add(trade.assetId);
    return Array.from(ids);
  }
  const keys = new Set<string>();
  if (view.mode === 'rebalance') {
    for (const move of view.moves) if (move.action === 'COMPRA') collectInstrumentKeys(move.children, keys);
  } else {
    collectInstrumentKeys(view.nodes, keys);
  }
  for (const key of keys) ids.add(assetIdOfHolding.get(key) ?? key);
  return Array.from(ids);
}

export interface PacSubstitution {
  /** The group member the Piano buys although the plan does not: the plan buys `buyAssetId` instead. */
  replacedAssetId: string;
  buyAssetId: string;
}

/** The instruments the Piano buys that the open plan replaced with another member of their group. */
export function findPacSubstitutions(positions: PlanPosition[], boughtAssetIds: Iterable<string>): PacSubstitution[] {
  const bought = new Set(boughtAssetIds);
  const out: PacSubstitution[] = [];
  for (const position of positions) {
    if (position.memberAssetIds.length < 2) continue;
    for (const memberId of position.memberAssetIds) {
      if (memberId !== position.buyAssetId && bought.has(memberId)) out.push({ replacedAssetId: memberId, buyAssetId: position.buyAssetId });
    }
  }
  return out;
}
