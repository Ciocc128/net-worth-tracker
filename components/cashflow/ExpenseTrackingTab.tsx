/**
 * Cashflow › Tracciamento — a verdict over a tile grid (2026-08-22).
 *
 * The tab answers «come sta andando il mese (o il periodo scelto)?» before any number: the
 * rule-generated verdict (lib/utils/cashflowNarrative.ts) sits at the top next to the period
 * picker, and under it a 12-column bento of tiles, each answering ONE question with a reading
 * line over its figures. The inventory (TransactionFeed / ExpenseTable) is the last tile.
 *
 *   Below desktop:    ONE sequence, the desktop DOM (DESIGN.md → The First-Screen Rule;
 *                     composed since 2026-10-12): title → [periodo · Aggiungi] in the
 *                     verdict's axis slot → the first sentence (or the title alone) → the strip of
 *                     three — Entrate, Spese, Risparmio, the trio of THE tile lifted whole — → the
 *                     calendar's scope line → «Il perché» → Cashflow del periodo, open, its trio's
 *                     values hidden and its chart at 120px → «Il resto della pagina» → Spese,
 *                     Entrate, Andamento del mese (a month only), Risparmio nel tempo, Movimenti as closed rows (`useMobileSections`,
 *                     doc/guide/cashflow-tracciamento.md § Composizione mobile). The «+» saves and
 *                     opens Movimenti on the row it wrote, the focus on it.
 *   Desktop (12 col): Andamento del mese (6) | Spese e budget per categoria (6; 12 when the period is not a month)
 *                     Entrate, spese e risparmio (12, «Da dove entrano» inside; first when the period is not a month)
 *                     Impegni da pagare (12, only with something promised and the period containing today)
 *                     Movimenti (12)
 *
 * ONE period axis governs the verdict and every tile — and what the tab READS: the page hands it
 * the rows of `trackingWindow(period)` (lib/utils/expenseWindows.ts: the period and the twelve
 * months before it), not the account's history, so the period lives in the page beside that read
 * and a new period is a new read. While one is in flight the pickers stay mounted and the tiles
 * wait as a skeleton. The toolbar filters (search, categories,
 * subcategory, account, owner, sort) narrow ONLY the Movimenti list: a verdict computed on the
 * «Alimentari» filter would read «speso più di quanto è entrato» over a slice that has no
 * income by construction.
 *
 * FILTER ARCHITECTURE (unchanged): period → type/category → subcategory, with the cascading
 * reset (changing the category selection resets the subcategory). The owner filter
 * («Intestatario», lib/utils/movementsOwnerFilter.ts) exists only with Divisione on. Every
 * number the tiles show is born in lib/utils/tracciamentoSummary.ts; the words in
 * cashflowNarrative.ts.
 */
'use client';

import { lazy, Suspense, useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getBudgetConfig, saveBudgetConfig } from '@/lib/services/budgetService';
import { useAuth } from '@/contexts/AuthContext';
import { useActiveAccount } from '@/contexts/ActiveAccountContext';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { Expense, ExpenseCategory, ExpenseType, EXPENSE_TYPE_LABELS } from '@/types/expenses';
import type { FamilyMember } from '@/types/assets';
import {
  OWNER_FILTER_ALL,
  listOwnerFilterOptions,
  matchesOwnerFilter,
} from '@/lib/utils/movementsOwnerFilter';
import { MOVEMENT_TYPE_ORDER, splitCategorySelection } from '@/lib/utils/movementsTypeFilter';
import {
  getExpensesByRecurringParentId,
  getExpensesByInstallmentParentId,
} from '@/lib/services/expenseService';
import { reverseAppliedBalances } from '@/lib/services/cashBalanceReconciliation';
import { isRepayableDebt } from '@/lib/utils/mortgageRepayment';
import { queryKeys } from '@/lib/query/queryKeys';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { X, Search, Download, Plus, ArrowRight } from 'lucide-react';
import Link from 'next/link';

import { ExpenseDialog, type SavedExpense } from '@/components/expenses/ExpenseDialog';
import { ExpenseTable } from '@/components/expenses/ExpenseTable';
import { SeriesDeleteDialog, resolveSeriesDeleteMode, type SeriesDeleteRequest } from '@/components/expenses/SeriesDeleteDialog';
import type { LinkSeriesRequest } from '@/components/expenses/LinkSeriesDialog';
import { useAssets } from '@/lib/hooks/useAssets';
import { TransactionFeed } from '@/components/cashflow/TransactionFeed';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { MobileFiltersDrawer } from '@/components/cashflow/MobileFiltersDrawer';
import { PageVerdict, type PendingVerdict } from '@/components/ui/page-verdict';
import { TILE_CELL_CLASS, TILE_FOOTER_ACTION_CLASS, TILE_ROW_CELL_CLASS, TILE_SURFACE_CLASS } from '@/components/ui/tile';
import { TileGridSkeleton } from '@/components/ui/tile-grid-skeleton';
import { ErrorNotice } from '@/components/ui/error-notice';
import { VerdictStrip } from '@/components/ui/verdict-strip';
import { PageRest } from '@/components/ui/page-rest';
import { NarrativeText } from '@/components/ui/narrative-text';
import { useMobileSections, type SectionSpec } from '@/lib/hooks/useMobileSections';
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
import { liftedBlocks } from '@/lib/utils/verdictStrip';
import { narrativeToText } from '@/lib/utils/narrative';
import { describeReadFailure, resolveSurfaceState } from '@/lib/utils/statesNarrative';
import { CategoryTile } from '@/components/dashboard/overview/CategoryTile';
import { EntrateSpeseRisparmioTile, isCashflowPeriodoLiftedBlock, type FlowsView, type IncomeSources } from '@/components/cashflow/tiles/EntrateSpeseRisparmioTile';
import { MovimentiTile } from '@/components/cashflow/tiles/MovimentiTile';
import { MosaicoTile } from '@/components/cashflow/tiles/MosaicoTile';
import { buildAnnualQuota } from '@/lib/utils/annualQuota';
import type { BudgetWindowValues } from '@/components/cashflow/budget/BudgetPlanDialog';
import { lazyComponent, usePreloadWhenIdle } from '@/components/ui/lazy-component';
import {
  NO_SUBCATEGORY_ID,
  buildAnnualMosaic,
  buildBudgetMosaic,
  buildBudgetRows,
  collectMosaicSpending,
  typeFrameLabel,
  type BudgetRow,
  type MosaicCell,
  type MosaicScope,
  type SpendingType,
} from '@/lib/utils/budgetMosaic';
import { describeBudgetMosaic, describeElsewhereLine, describeExcludedLine, describeMosaicAnswer, describeMosaicHead } from '@/lib/utils/budgetMosaicNarrative';
import { countsTowardBudget, reconcileBudgetItems } from '@/lib/utils/budgetUtils';
import { mergeRowsById, monthRangeOf, rowsJudgedInYear, setAsideBeyond, splitJudgedRows, sumAmounts, toMonthKey, withSetAsideOf } from '@/lib/utils/judgedMonth';
import { DaControllareTile } from '@/components/cashflow/tiles/DaControllareTile';
import { ImpegniTile } from '@/components/cashflow/tiles/ImpegniTile';
import { describeCommitmentsAnswer, selectCommitments, totalBeyondMonth } from '@/lib/utils/commitments';
import { describeExportNote } from '@/lib/utils/expectedPeriod';
import type { PostponeTarget } from '@/lib/services/recurringReminderService';
import { StaleExpenseError } from '@/lib/services/expenseService';
import { useRecurringReminders } from '@/lib/hooks/useRecurringReminders';
import { selectPlanReminder } from '@/lib/utils/budgetPlanReminder';
import { buildRenewal, describeDebitRemoved, describePostponedToDay, describePostponedToPeriod, describeRenewed, periodContainsToday, reminderName, type SeriesEnd } from '@/lib/utils/recurringReminders';
import { DEFAULT_ALERT_THRESHOLDS } from '@/types/budget';
import { getItalyMonthYear } from '@/lib/utils/dateHelpers';
import { AndamentoTile } from '@/components/cashflow/tiles/AndamentoTile';
import { useTrendMonths } from '@/lib/hooks/useTrendMonths';
import { NO_TREND_CHOICE, toggleTrendMonth } from '@/lib/utils/trendMonths';
import { Skeleton } from '@/components/ui/skeleton';
import {
  TREND_STORAGE_KEY,
  TREND_VIEW_STORAGE_KEY,
  buildSpendingTrend,
  parseTrendChoice,
  parseTrendView,
  readSpendingTrend,
  resolveTrendComparison,
  type TrendComparisonId,
  type TrendView,
} from '@/lib/utils/spendingTrend';

import { format } from 'date-fns';
import { toast } from 'sonner';
import { PeriodPicker } from '@/components/ui/period-picker';
import { type Period } from '@/lib/utils/period';
import { MultiSelect, type MultiSelectGroup } from '@/components/ui/multi-select';
import { getExpenseDate } from '@/lib/utils/expenseHelpers';
import { cn } from '@/lib/utils';
import { projectMonthEnd } from '@/lib/utils/spendingProjection';
import { resolveTrackingBudget, selectNoCeilingStrip, selectTrackingBudgetStrip } from '@/lib/utils/trackingBudget';
import {
  TRACKING_REST_ID,
  TRACKING_SECTION_IDS,
  buildTrailingMonthFlows,
  selectSavingsCells,
  computeComparisonDelta,
  filterExpensesByPeriod,
  isScheduledRow,
  rankCategories,
  resolveAnchorMonth,
  resolveFlowWindow,
  resolvePeriodCalendar,
  FEED_PAGE_SIZE,
  growFeedWindow,
  selectTracciamentoStrip,
  splitSpendingAtDate,
  summarizeMovements,
  summarizePeriodCashflow,
  summarizeScheduled,
  summarizeSavingsHistory,
} from '@/lib/utils/tracciamentoSummary';
import {
  TRACKING_CLOSED_ASIDES,
  appendCommitmentsClause,
  buildCashflowVerdict,
  describeFlowsReading,
  describeFlowsWindow,
  describeMovements,
  describeFilteredMovements,
  describeMovementsCount,
  describePreviousPeriodLabel,
  describeSavingsViewReading,
  describeSpendingTrend,
  describeLeftOut,
  describeSetAsideNotes,
  periodReference,
  describeMonthsComparison,
  describeTrendMonths,
  describeTrackingClosedAnswers,
  describeTrackingScope,
  buildTrackingBudgetVerdict,
  describeCeilingClosing,
} from '@/lib/utils/cashflowNarrative';
import { describeCategoryShare } from '@/lib/utils/cashflowSharedNarrative';
import { RowAnswers } from '@/components/ui/row-answers';

/** The budget window is a chunk of its own, fetched while the page is idle: opened a few times a year, it is not the page's weight. */
const BudgetPlanDialog = lazyComponent(() => import('@/components/cashflow/budget/BudgetPlanDialog').then((m) => m.BudgetPlanDialog));
/** «Collega la serie…» too: opened from one row's detail, once per series. */
const LinkSeriesDialog = lazyComponent(() => import('@/components/expenses/LinkSeriesDialog').then((m) => m.LinkSeriesDialog));
const IDLE_CHUNKS = [BudgetPlanDialog, LinkSeriesDialog];

/**
 * The rows of the phone composition, in the DOM's order (The Closed-Row Rule; CF10, D-CF17): with a month
 * «Andamento del mese» is THE tile and every other tile a row — Spese e budget, Entrate spese e risparmio,
 * Movimenti, Entrate per categoria; with any other period there is no Andamento and «Entrate, spese e
 * risparmio» is THE tile. Module-level, as the controller asks (a literal array would rebuild every handler
 * on every render). No row ever carries `failed`: the tab reads two keys, and a failed read is the whole
 * tab's `ErrorNotice`.
 */
const TRACKING_SECTIONS: readonly SectionSpec[] = [
  { id: TRACKING_SECTION_IDS.spese, eyebrow: 'Spese e budget per categoria' },
  { id: TRACKING_SECTION_IDS.periodo, eyebrow: 'Entrate, spese e risparmio' },
  { id: TRACKING_SECTION_IDS.impegni, eyebrow: 'Impegni da pagare' },
  { id: TRACKING_SECTION_IDS.movimenti, eyebrow: 'Movimenti' },
  { id: TRACKING_SECTION_IDS.entrate, eyebrow: 'Entrate per categoria' },
];
/**
 * The four compositions, with and without Andamento and «Impegni da pagare» (a row only while something is
 * promised): module-level, as the controller asks. The rows are always on the composed tab: their DOM order
 * is the tablet's (since 2026-10-16).
 */
const composition = (withTrend: boolean, withCommitments: boolean) => {
  const sections = TRACKING_SECTIONS.filter(
    (section) => (withTrend || section.id !== TRACKING_SECTION_IDS.periodo) && (withCommitments || section.id !== TRACKING_SECTION_IDS.impegni),
  );
  return { sections, order: sections.map((section) => section.id) };
};
const TRACKING_COMPOSITIONS = {
  trend: { plain: composition(true, false), committed: composition(true, true) },
  noTrend: { plain: composition(false, false), committed: composition(false, true) },
};

/**
 * Where each cell sits at 1440 (D-CF16, D-TL21): placed explicitly, because the DOM keeps the phone's order (Andamento,
 * the mosaic, Entrate spese e risparmio, Movimenti, Entrate per categoria) and the grid reads otherwise. «Entrate per
 * categoria» is a row below `desktop:` only: from there up it is «Da dove entrano», inside Entrate, spese e risparmio.
 */
const LAYOUT_WITH_TREND = {
  spese: 'desktop:col-span-6 desktop:col-start-7 desktop:row-start-1',
  periodo: 'desktop:col-span-12 desktop:col-start-1 desktop:row-start-2',
  entrate: 'desktop:hidden',
  movimenti: 'desktop:col-span-12 desktop:col-start-1 desktop:row-start-3',
} as const;
/** «Impegni da pagare» takes row 3 whole and Movimenti moves to row 4, with a month and without (§ 6). */
const COMMITMENTS_CELL_CLASS = 'desktop:col-span-12 desktop:col-start-1 desktop:row-start-3';
const MOVIMENTI_AFTER_COMMITMENTS_CLASS = 'desktop:col-span-12 desktop:col-start-1 desktop:row-start-4';
/**
 * Not a month, no Andamento (D-CF35, D-TL21): «Entrate, spese e risparmio» leads the page, the mosaic takes row 2,
 * Movimenti row 3, each of them whole.
 */
const LAYOUT_WITHOUT_TREND = {
  spese: 'desktop:col-span-12 desktop:col-start-1 desktop:row-start-2',
  periodo: 'desktop:col-span-12 desktop:col-start-1 desktop:row-start-1',
  entrate: 'desktop:hidden',
  movimenti: 'desktop:col-span-12 desktop:col-start-1 desktop:row-start-3',
} as const;

const SKELETON_CELLS_WITH_TREND = [
  { span: 6, lines: 8 },
  { span: 6, lines: 8 },
  { span: 12, lines: 6 },
  // «Entrate per categoria», a tile of its own below `desktop:` only.
  { span: 4, lines: 4, belowDesktop: true },
  { span: 12, lines: 8 },
];
/** Not a month (D-CF35, D-TL21): Entrate spese e risparmio 12, the mosaic 12, Movimenti 12. */
const SKELETON_CELLS = [
  { span: 12, lines: 6 },
  { span: 4, lines: 6, belowDesktop: true },
  { span: 12, lines: 6 },
  { span: 12, lines: 8 },
];

// ─── Main component ───────────────────────────────────────────────────────────

interface ExpenseTrackingTabProps {
  /**
   * The rows of `trackingWindow(period)`: the period whole, scheduled rows included, and the twelve
   * months before it — what the delta, the flow chart and the savings history read behind the
   * period. NOT the account's history: a row outside the window is simply not here.
   */
  windowExpenses: Expense[];
  /**
   * The rows set aside in the window's months, paid whenever (doc/impegni-da-pagare § 9.4); null while they are not read,
   * and then nothing is judged: no ceiling, no budgets, no comparison of spending. The totals never read them.
   */
  setAsideExpenses: Expense[] | null;
  /** The page's axis, owned by the page because the window it reads follows it. */
  period: Period;
  onPeriodChange: (period: Period) => void;
  /** The oldest and newest row of the account: the pickers' month grid is on between them (`pickerMonthRange`). */
  bounds: { oldest: Date; newest: Date } | null | undefined;
  categories: ExpenseCategory[];
  /** The period's window or the categories are being read for the first time. */
  loading: boolean;
  /** The queries behind `windowExpenses`/`categories` failed: say so, never render zeros. */
  loadFailed: boolean;
  onRefresh: () => Promise<void>;
  /** id→name map for cash assets; built in the parent to avoid a cross-domain subscription here. */
  assetNameMap: Map<string, string>;
  /** Cashflow › Divisione is on: the owner filter and the owner chips exist. */
  splitEnabled: boolean;
  /** The household, from the settings — the people a row can be attributed to. */
  familyMembers: FamilyMember[];
  /**
   * The «Intestatario» filter this tab should open on, from `?owner=` — how «Attribuisci spese»
   * on Divisione hands over the rows to work through. Null on every other entry, which leaves
   * the filter where the reader left it.
   */
  initialOwnerId?: string | null;
  /**
   * The tab is the one on screen. Every Cashflow tab stays mounted (`forceMount`), and a
   * `role="alert"` under `display: none` is never heard: `PageRest` remounts on activation
   * (`key`), so the failed-reads announcement — were there one — speaks for the tab that shows.
   */
  active: boolean;
}

interface ListFilters {
  selectedTypes: ExpenseType[];
  selectedCatIds: string[];
  /** 'all', or a subcategory id — only meaningful when ONE plain category is selected. */
  subCategoryId: string;
  searchQuery: string;
  /** 'all', or an account id present in the period. */
  accountId: string;
  /** 'all', 'common', 'unassigned' or a member id (movementsOwnerFilter.ts). */
  ownerId: string;
  /** The members that still exist, for the «unassigned» case. */
  knownMemberIds: Set<string>;
}

/**
 * Cumulative AND filtering (progressive narrowing): every active filter must match —
 * type/category, then subcategory, then the free-text search, then the account, then the
 * owner. OR would widen the list (Type="income" OR Category="groceries"); AND narrows it.
 */
function applyListFilters(expenses: Expense[], filters: ListFilters): Expense[] {
  let filtered = expenses;

  if (filters.selectedTypes.length > 0 || filters.selectedCatIds.length > 0) {
    const typeSet = new Set(filters.selectedTypes);
    const catIdSet = new Set(filters.selectedCatIds);
    filtered = filtered.filter((e) => typeSet.has(e.type) || catIdSet.has(e.categoryId));
  }

  if (filters.subCategoryId !== 'all') {
    filtered = filtered.filter((e) => e.subCategoryId === filters.subCategoryId);
  }

  // Free-text search across notes, category name, subcategory name — plus amount. The
  // Italian decimal comma is normalised to a dot so "76,45" and "76.45" both work, then
  // substring-matched against the absolute amount with two decimals: "76" matches 76,45 /
  // 176 / 1276, "76,45" the exact amount. The sign is ignored — the UI never shows it.
  const q = filters.searchQuery.trim().toLowerCase();
  if (q) {
    const amountQuery = q.replace(',', '.');
    const isNumericQuery = amountQuery !== '' && !Number.isNaN(Number(amountQuery));
    filtered = filtered.filter((e) => {
      if (
        e.notes?.toLowerCase().includes(q) ||
        e.categoryName.toLowerCase().includes(q) ||
        e.subCategoryName?.toLowerCase().includes(q)
      ) {
        return true;
      }
      return isNumericQuery && Math.abs(e.amount).toFixed(2).includes(amountQuery);
    });
  }

  if (filters.accountId !== 'all') {
    filtered = filtered.filter((e) => e.linkedCashAssetId === filters.accountId);
  }

  if (filters.ownerId !== OWNER_FILTER_ALL) {
    filtered = filtered.filter((e) => matchesOwnerFilter(e, filters.ownerId, filters.knownMemberIds));
  }

  return filtered;
}

// Module-level loader: an `import()` inside the component keeps the React Compiler from compiling it.
const loadExpenseService = () => import('@/lib/services/expenseService');
const loadReminderService = () => import('@/lib/services/recurringReminderService');

/** «Quando la paghi?», a chunk of its own: it is opened from one button of «Da controllare». */
const PostponeExpenseModal = lazy(() =>
  import('@/components/cashflow/PostponeExpenseModal').then((module) => ({ default: module.PostponeExpenseModal })),
);

/** A refused answer says why (kept out of the component: it branches). */
function describeAnswerError(error: unknown, fallback: string): string {
  return error instanceof StaleExpenseError ? 'La voce è cambiata nel frattempo: riprova' : fallback;
}

/** The toast after «Sposta» (kept out of the component: it branches). */
function describePostponed(
  expense: Expense,
  target: PostponeTarget,
  returned: number,
  accountName: string | undefined,
  todayIso: string,
): string {
  if (target.kind === 'period') return describePostponedToPeriod(expense, target.from, target.until, todayIso);
  return describePostponedToDay(expense, target.date, todayIso, accountName ? { amount: returned, accountName } : null);
}

/** One row answers with `markDebitChecked`, several with `markDebitsChecked` (kept out of the component: it branches). */
async function writeArrivedAnswer(
  markOne: (id: string, day: string) => Promise<void>,
  markMany: (ids: readonly string[], day: string) => Promise<void>,
  ids: string[],
  day: string,
): Promise<void> {
  if (ids.length === 1) await markOne(ids[0], day);
  else await markMany(ids, day);
}

/** What «Non è arrivato» frees in the month's «puoi spendere ancora»: the row's amount, only with a ceiling, in the running month and inside the budget; else null. */
function amountFreedInRunningMonth(
  hasCeiling: boolean,
  expense: Expense,
  today: { year: number; month: number },
  expenseMonth: { year: number; month: number },
): number | null {
  const inRunningMonth = expenseMonth.year === today.year && expenseMonth.month === today.month;
  return hasCeiling && inRunningMonth && countsTowardBudget(expense) ? Math.abs(expense.amount) : null;
}

/** The message after «Rinnova», when it wrote rows. */
function toastRenewed(name: string, written: { count: number; first: Date | null; last: Date | null }): void {
  if (written.first && written.last) toast.success(describeRenewed(name, written.count, written.first, written.last));
}

/** Where the desktop list view is remembered; read once at mount, written on every switch. */
const LIST_VIEW_STORAGE_KEY = 'cashflow.movimenti.vista';

function readStoredListView(): 'feed' | 'table' {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(LIST_VIEW_STORAGE_KEY) === 'table' ? 'table' : 'feed';
  } catch {
    return 'feed';
  }
}

/** The comparison of «Andamento del mese» the reader chose on this device, null when none (or no storage). */
function readStoredTrendChoice(): TrendComparisonId | null {
  try {
    return typeof window === 'undefined' ? null : parseTrendChoice(window.localStorage.getItem(TREND_STORAGE_KEY));
  } catch {
    return null;
  }
}

function writeStoredTrendChoice(choice: TrendComparisonId): void {
  try {
    window.localStorage.setItem(TREND_STORAGE_KEY, choice);
  } catch {
    // A blocked storage loses only the memory of the choice, never the choice.
  }
}

/** The view of «Andamento del mese» the reader chose on this device (`cashflow.andamento.vista`). */
function readStoredTrendView(): TrendView {
  try {
    return parseTrendView(typeof window === 'undefined' ? null : window.localStorage.getItem(TREND_VIEW_STORAGE_KEY));
  } catch {
    return 'giorno';
  }
}

function writeStoredTrendView(view: TrendView): void {
  try {
    window.localStorage.setItem(TREND_VIEW_STORAGE_KEY, view);
  } catch {
    // A blocked storage loses only the memory of the switch, never the switch.
  }
}

/** The view of «Entrate, spese e risparmio» the reader chose on this device (`cashflow.periodo.vista`). */
const FLOWS_VIEW_STORAGE_KEY = 'cashflow.periodo.vista';

function readStoredFlowsView(): FlowsView {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(FLOWS_VIEW_STORAGE_KEY) === 'risparmio' ? 'risparmio' : 'flussi';
  } catch {
    return 'flussi';
  }
}

function writeStoredFlowsView(view: FlowsView): void {
  try {
    window.localStorage.setItem(FLOWS_VIEW_STORAGE_KEY, view);
  } catch {
    // A blocked storage loses only the memory of the switch, never the switch.
  }
}

function writeStoredListView(view: 'feed' | 'table'): void {
  try {
    window.localStorage.setItem(LIST_VIEW_STORAGE_KEY, view);
  } catch {
    // A blocked storage loses only the memory of the switch, never the switch.
  }
}

/**
 * CHECKLIST: When adding new ExpenseType values:
 * 1. Update EXPENSE_TYPE_LABELS in types/expenses.ts
 * 2. Add the dot, badge (and series, if it is a flow) colour in lib/constants/expenseTypeColors.ts
 * 3. Update the ORDER arrays in this file
 * 4. Add type validation in ExpenseDialog schema
 */
export function ExpenseTrackingTab({
  windowExpenses,
  setAsideExpenses,
  period,
  onPeriodChange,
  bounds,
  categories,
  loading,
  loadFailed,
  onRefresh,
  assetNameMap,
  splitEnabled,
  familyMembers,
  initialOwnerId = null,
  active,
}: ExpenseTrackingTabProps) {
  const { user } = useAuth();
  const { ownerId } = useActiveAccount();
  const isDemo = useDemoMode();
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  // «Rinnova con modifiche» (the tile «Da controllare»): the dialog opens in creation with the series' last row as its template.
  const [renewal, setRenewal] = useState<{ seriesId: string; template: Expense; term: number; startDate: Date } | null>(null);
  // The reminder rows answered and not yet gone from the reread: hidden at once, the refetch confirms.
  const [answeredReminders, setAnsweredReminders] = useState<ReadonlySet<string>>(new Set());
  const [postponing, setPostponing] = useState<Expense | null>(null);

  // One clock per mount, like the Panoramica: the verdict's tense, the projection's day, the
  // end of a year still running.
  const now = useMemo(() => new Date(), []);
  // A wait is a skeleton and a failed read a notice (see `pending` below).
  const surface = resolveSurfaceState({ loading: loading, failed: loadFailed });

  // ── «Da controllare» and «Impegni da pagare» share ONE window read (useRecurringReminders), only while
  // the period on screen contains today (D-PR12); a failed or pending read gives neither. ──
  const remindersWanted = !!ownerId && periodContainsToday(period, now);
  const reminders = useRecurringReminders(ownerId ?? undefined, now, remindersWanted && surface === 'ready');
  const commitments = useMemo(() => (reminders ? selectCommitments(reminders.rows, reminders.todayIso) : []), [reminders]);
  const hasCommitments = commitments.length > 0;

  // The rows of the phone composition and the verdict's «Il perché» (The Closed-Row Rule, since
  // 2026-10-12): at 1440 every `collapse()` is `undefined` and the tab is the tab of every width.
  // The memory is per tab (`mobile-sections:cashflow:tracking`), the rest id prefixed — five
  // verdicts share one DOM.
  const hasTrend = period.kind === 'month';
  // With a month «Andamento del mese» is THE tile (D-CF17); with any other period it does not exist.
  const andamentoLeads = hasTrend;
  const LAYOUT = andamentoLeads ? LAYOUT_WITH_TREND : LAYOUT_WITHOUT_TREND;
  const composed = TRACKING_COMPOSITIONS[hasTrend ? 'trend' : 'noTrend'][hasCommitments ? 'committed' : 'plain'];
  const sections = useMobileSections({
    route: 'cashflow',
    tab: 'tracking',
    sections: composed.sections,
    restId: TRACKING_REST_ID,
  });
  // At 768 the same rows on two columns, in landscape in the index (2026-10-16, lib/utils/tabletComposition.ts).
  const stageRef = useTabletStage();
  const tablet = useTabletComposition({ sections, order: composed.order });

  // The row the «+» just saved, on a phone: Movimenti opens on it and the focus lands on its
  // button (`TransactionFeed.focusRowId`, the modal's `returnFocusTo`). Forgotten by the next
  // gesture — a period, a filter, «Carica altri», another save — never by an effect (2026-10-12).
  const [savedRowId, setSavedRowId] = useState<string | null>(null);
  const savedRowRef = useRef<HTMLButtonElement | null>(null);
  const forgetSavedRow = () => setSavedRowId(null);

  // Opens the add-expense dialog when the bottom-nav "+" button fires the custom event — never
  // in demo (2026-10-12): the FAB is not drawn there (`isAddExpenseFabShown`), and a stray event
  // must not open a form that writes to the shared account (`useDemoMode` gates every mutation).
  useEffect(() => {
    const handler = () => {
      if (isDemo) return;
      setEditingExpense(null);
      setDialogOpen(true);
    };
    window.addEventListener('cashflow:add-expense', handler);
    return () => window.removeEventListener('cashflow:add-expense', handler);
  }, [isDemo]);
  // The one question a series adds to a delete from the feed: «solo questa o tutte?»
  const [seriesRequest, setSeriesRequest] = useState<SeriesDeleteRequest | null>(null);
  // «Collega la serie…» from a series row's detail (LinkSeriesDialog).
  const [linkRequest, setLinkRequest] = useState<LinkSeriesRequest | null>(null);
  // The cash accounts: the detail names the account a row moves, and a series is linked to one.
  const { data: allAssets } = useAssets(ownerId ?? undefined);
  const cashAccounts = useMemo(() => (allAssets ?? []).filter((a) => a.type === 'cash' && a.assetClass === 'cash'), [allAssets]);
  // Every asset's name: a transfer can land on a property (a deposit on a house, 2026-10-10), not only on an account.
  const accountNames = useMemo(() => new Map((allAssets ?? []).map((a) => [a.id, a.name.trim()])), [allAssets]);
  // Loans an instalment can repay (lib/utils/mortgageRepayment.ts); the names cover every loan
  // and property, so a row whose debt was repaid in full still names what it repaid.
  const repayableLoans = useMemo(() => (allAssets ?? []).filter(isRepayableDebt), [allAssets]);
  const propertyNames = useMemo(() => new Map((allAssets ?? []).filter((a) => a.type === 'loan' || a.type === 'realestate').map((a) => [a.id, a.name.trim()])), [allAssets]);

  // Desktop list view: the day-grouped feed (default, shared with mobile) or the dense table.
  // Remembered (localStorage), like Patrimonio's toggles: a reader who works in the table
  // should not re-pick it on every visit (it reset to «Feed» until 2026-09-14).
  const [desktopListView, setDesktopListView] = useState<'feed' | 'table'>(() => readStoredListView());
  const changeListView = (view: 'feed' | 'table') => {
    setDesktopListView(view);
    writeStoredListView(view);
  };

  // The comparison of «Andamento del mese»: written only when the reader touches the pill, so an
  // off comparison never erases what they chose (doc/andamento-spese/README.md § 5.4).
  const [trendChoice, setTrendChoice] = useState<TrendComparisonId | null>(() => readStoredTrendChoice());
  const chooseTrend = (id: TrendComparisonId) => {
    setTrendChoice(id);
    writeStoredTrendChoice(id);
  };

  // «Giorno per giorno» or «Mesi a confronto» (D-CF42), remembered on this device.
  const [trendView, setTrendView] = useState<TrendView>(() => readStoredTrendView());
  const chooseTrendView = (view: TrendView) => {
    setTrendView(view);
    writeStoredTrendView(view);
  };

  // Which view of «Entrate, spese e risparmio» is open, remembered on this device (D-CF12).
  const [flowsView, setFlowsView] = useState<FlowsView>(() => readStoredFlowsView());
  const chooseFlowsView = (view: FlowsView) => {
    setFlowsView(view);
    writeStoredFlowsView(view);
  };

  // The feed's visible window, stored WITH the filters it belongs to: when the filters change
  // the key no longer matches and the window falls back to the first page, with no effect
  // and no extra render (doc/guide/convenzioni.md → React Query and Derived State).
  const [feedWindow, setFeedWindow] = useState<{ filterKey: string; count: number } | null>(null);

  // Free-text search — applied after type/category filters.
  const [searchQuery, setSearchQuery] = useState('');

  // Sort key for the mobile/tablet flat list.
  const [mobileSortKey, setMobileSortKey] = useState<
    'date-desc' | 'date-asc' | 'amount-desc' | 'amount-asc' | 'category-asc'
  >('date-desc');

  // Multi-select category filter: selectedTypes covers all categories of a type;
  // selectedCatIds covers individually picked categories.
  const [selectedTypes, setSelectedTypes] = useState<ExpenseType[]>([]);
  const [selectedCatIds, setSelectedCatIds] = useState<string[]>([]);
  const [selectedSubCategoryId, setSelectedSubCategoryId] = useState<string>('all');

  // Conto corrente filter — 'all' means no account filter applied.
  const [selectedAccountId, setSelectedAccountId] = useState<string>('all');

  // Intestatario filter (Divisione only) — 'all' means no owner filter applied.
  const [selectedOwnerId, setSelectedOwnerId] = useState<string>(initialOwnerId ?? OWNER_FILTER_ALL);
  // A link arriving from Divisione changes `?owner=` without remounting this tab (it is
  // `forceMount`), so the initializer above would never run again. Settled DURING render on the
  // param as its subject — never `useEffect + setState`, which would paint one frame of the old
  // filter (doc/guide/convenzioni.md § Motion → react-hooks/set-state-in-effect, answer 3).
  const [ownerParamSeen, setOwnerParamSeen] = useState<string | null | undefined>(initialOwnerId);
  if (ownerParamSeen !== initialOwnerId) {
    setOwnerParamSeen(initialOwnerId);
    setSelectedOwnerId(initialOwnerId ?? OWNER_FILTER_ALL);
  }

  // Receives individual category IDs from MultiSelect; promotes to type-level when
  // ALL categories of a type are selected (covers deleted-category edge case).
  const handleSelectCategories = (values: string[]) => {
    forgetSavedRow();
    const { selectedTypes: newTypes, selectedCatIds: newCatIds } = splitCategorySelection(values, categories);
    setSelectedTypes(newTypes);
    setSelectedCatIds(newCatIds);
    setSelectedSubCategoryId('all');
  };

  // Resets what the toolbar owns — never the period, which is the page's axis (the picker's).
  const handleResetFilters = () => {
    forgetSavedRow();
    setSelectedTypes([]);
    setSelectedCatIds([]);
    setSelectedSubCategoryId('all');
    setSearchQuery('');
    setSelectedAccountId('all');
    setSelectedOwnerId(OWNER_FILTER_ALL);
    setMobileSortKey('date-desc');
  };

  // Every gesture that moves the list forgets the saved row: the same setters, one line each.
  const handlePeriodChange = (next: Period) => {
    forgetSavedRow();
    onPeriodChange(next);
  };
  const handleSearchChange = (query: string) => {
    forgetSavedRow();
    setSearchQuery(query);
  };
  const handleSubCategoryChange = (id: string) => {
    forgetSavedRow();
    setSelectedSubCategoryId(id);
  };
  const handleAccountChange = (id: string) => {
    forgetSavedRow();
    setSelectedAccountId(id);
  };
  const handleOwnerChange = (id: string) => {
    forgetSavedRow();
    setSelectedOwnerId(id);
  };
  const handleSortChange = (key: typeof mobileSortKey) => {
    forgetSavedRow();
    setMobileSortKey(key);
  };

  // The period slice: the calendar's bounds, whole. «Il 2026» is January → December even in
  // August, so a materialised instalment due in October is in the tiles AND in the list.
  // `scheduled` is the part of it that has not happened yet: the verdict names it, the list
  // marks each such row, and no figure passes a forecast off as a fact.
  //
  // The toolbar filters below narrow `filteredExpenses` (the Movimenti list), never this.
  const expenses = useMemo(() => filterExpensesByPeriod(windowExpenses, period), [windowExpenses, period]);
  const scheduled = useMemo(() => summarizeScheduled(expenses, now), [expenses, now]);

  const handleAddExpense = () => {
    setEditingExpense(null);
    setDialogOpen(true);
  };

  /**
   * Export the current filtered view as a semicolon-delimited CSV.
   * Semicolon delimiter is standard in Italian Excel. BOM ensures UTF-8 recognition.
   */
  // Sanitize a cell value against CSV formula injection (OWASP A03).
  // Strings starting with =, +, -, @, TAB, or CR are prefixed with a single quote,
  // which Excel/LibreOffice treat as a text literal, not a formula.
  const sanitizeCSVCell = (s: string): string => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);

  const handleExportCSV = () => {
    const headers = [
      'Data',
      'Tipo',
      'Categoria',
      'Sottocategoria',
      'Importo (\u20ac)',
      'Note',
      'Conto',
      'Link',
    ];
    const rows = filteredExpenses.map((e) => [
      format(getExpenseDate(e.date), 'dd/MM/yyyy'),
      EXPENSE_TYPE_LABELS[e.type] || e.type,
      sanitizeCSVCell(e.categoryName),
      sanitizeCSVCell(e.subCategoryName || ''),
      e.amount.toFixed(2).replace('.', ','),
      // The Data column keeps the technical date, which a spreadsheet can sort: the note says it is one.
      sanitizeCSVCell(describeExportNote(e, now)),
      sanitizeCSVCell(e.linkedCashAssetId ? (assetNameMap.get(e.linkedCashAssetId) ?? '') : ''),
      sanitizeCSVCell(e.link || ''),
    ]);
    const csvContent = [headers, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(';'))
      .join('\n');
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cashflow-${format(new Date(), 'yyyy-MM-dd')}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 100);
    toast.success('Export completato');
  };

  const handleEditExpense = (expense: Expense) => {
    setEditingExpense(expense);
    setDialogOpen(true);
  };

  const handleDialogClose = () => {
    setDialogOpen(false);
    setEditingExpense(null);
    setRenewal(null);
  };

  /**
   * A save on a phone opens Movimenti on the row it wrote (since 2026-10-12): only when the row is in
   * the period and passes the list's filters — read off the ROW, since the list in this closure
   * precedes the refetch — otherwise nothing opens, period and filters stay, the toast says it
   * saved. `reveal` opens the row, scrolls to it and focuses its trigger; the feed then moves the
   * focus to the row's button when it lands (or the modal does, closing on `returnFocusTo`).
   */
  const handleSuccess = async (saved: SavedExpense | null) => {
    forgetSavedRow();
    if (saved && sections.compact) {
      const inPeriod = filterExpensesByPeriod([saved.row], period).length === 1;
      const passesFilters = applyListFilters([saved.row], listFilters).length === 1;
      if (inPeriod && passesFilters) {
        setSavedRowId(saved.id);
        sections.reveal(TRACKING_SECTION_IDS.movimenti);
      }
    }
    // Trigger parent refresh (re-fetch all data)
    await onRefresh();
  };

  const deleteSingleExpense = useCallback(
    async (expense: Expense) => {
      // Read before the try: the React Compiler refuses a logical expression inside a try/catch.
      const invalidationOwner = user && ownerId ? ownerId : null;
      try {
        // The row, its fee and what they applied to the accounts, in one write on the row AS STORED: the server may
        // have settled it since this list was read (mirror of ExpenseTable's delete).
        const { deleteExpenseWithFee } = await loadReminderService();
        const { accountsMoved } = await deleteExpenseWithFee(expense);
        if (accountsMoved) {
          if (invalidationOwner) queryClient.invalidateQueries({ queryKey: queryKeys.assets.all(invalidationOwner) });
        }
        if (invalidationOwner) queryClient.invalidateQueries({ queryKey: queryKeys.costCenters.all(invalidationOwner) });
        toast.success('Voce eliminata con successo');
        await onRefresh();
      } catch (error) {
        console.error('Error deleting expense:', error);
        toast.error(describeAnswerError(error, "Errore nell'eliminazione della voce"));
        if (error instanceof StaleExpenseError) await onRefresh();
      }
    },
    [user, ownerId, queryClient, onRefresh],
  );

  /**
   * Delete a transaction from the feed's detail. A plain row reaches here on the SECOND press
   * of the detail's armed «Elimina» (the reading printed the consequence in between), so it is
   * deleted immediately. A row of an instalment plan or a recurring series reaches here on the
   * first press, unarmed, and opens `SeriesDeleteDialog` — the one question the series adds,
   * «solo questa o tutte?» (the same modal the table uses) — which is its confirmation.
   */
  const handleDeleteExpense = useCallback(
    (expense: Expense) => {
      const mode = resolveSeriesDeleteMode(expense);
      if (mode) {
        setSeriesRequest({ expense, mode });
        return;
      }
      void deleteSingleExpense(expense);
    },
    [deleteSingleExpense],
  );

  const deleteAllRecurringExpenses = async (recurringParentId: string) => {
    // The series query is scoped by owner (firestore.rules refuses an unscoped list), so
    // without an owner there is nothing to delete — and no way to ask for it.
    if (!ownerId) return;
    const invalidationOwner = user && ownerId ? ownerId : null;
    try {
      // Give back what the occurrences already happened have applied, their fees included, in one
      // transaction (lib/utils/expenseFee.ts: each occurrence may carry a fee row of its own).
      const seriesExpenses = await getExpensesByRecurringParentId(ownerId, recurringParentId);
      const { deleteRecurringExpenses, getFeesOf } = await loadExpenseService();
      if (await reverseAppliedBalances([...seriesExpenses, ...(await getFeesOf(ownerId, seriesExpenses))])) {
        if (invalidationOwner) queryClient.invalidateQueries({ queryKey: queryKeys.assets.all(invalidationOwner) });
      }
      await deleteRecurringExpenses(ownerId, recurringParentId);
      if (invalidationOwner) queryClient.invalidateQueries({ queryKey: queryKeys.costCenters.all(invalidationOwner) });
      toast.success('Tutte le voci ricorrenti sono state eliminate');
      await onRefresh();
    } catch (error) {
      console.error('Error deleting recurring expenses:', error);
      toast.error("Errore nell'eliminazione delle voci ricorrenti");
    }
  };

  const deleteAllInstallmentExpenses = async (installmentParentId: string) => {
    // The series query is scoped by owner (firestore.rules refuses an unscoped list), so
    // without an owner there is nothing to delete — and no way to ask for it.
    if (!ownerId) return;
    const invalidationOwner = user && ownerId ? ownerId : null;
    try {
      // Give back what the instalments already due have applied, their fees included, in one transaction.
      const seriesExpenses = await getExpensesByInstallmentParentId(ownerId, installmentParentId);
      const { deleteInstallmentExpenses, getFeesOf } = await loadExpenseService();
      if (await reverseAppliedBalances([...seriesExpenses, ...(await getFeesOf(ownerId, seriesExpenses))])) {
        if (invalidationOwner) queryClient.invalidateQueries({ queryKey: queryKeys.assets.all(invalidationOwner) });
      }
      await deleteInstallmentExpenses(ownerId, installmentParentId);
      if (invalidationOwner) queryClient.invalidateQueries({ queryKey: queryKeys.costCenters.all(invalidationOwner) });
      toast.success('Tutte le rate sono state eliminate');
      await onRefresh();
    } catch (error) {
      console.error('Error deleting installment expenses:', error);
      toast.error("Errore nell'eliminazione delle rate");
    }
  };

  // Build grouped MultiSelect options: one group per ExpenseType with real categories.
  // The MultiSelect component handles group-level select-all natively via its toggleGroup.
  const categoryMultiSelectOptions = useMemo((): MultiSelectGroup[] => {
    return MOVEMENT_TYPE_ORDER.map((type) => {
      const cats = categories.filter((c) => c.type === type);
      if (cats.length === 0) return null;
      return {
        heading: EXPENSE_TYPE_LABELS[type],
        options: cats.map((cat) => ({ value: cat.id, label: cat.name })),
        collapseGroupBadge: true,
      };
    }).filter((g): g is NonNullable<typeof g> => g !== null);
  }, [categories]);

  // Expand type-level selections to individual IDs so MultiSelect checkboxes stay in sync.
  const multiSelectValue = useMemo(() => {
    const result: string[] = [];
    for (const type of selectedTypes) {
      categories.filter((c) => c.type === type).forEach((c) => result.push(c.id));
    }
    result.push(...selectedCatIds);
    return result;
  }, [selectedTypes, selectedCatIds, categories]);

  // Subcategory options: only when exactly ONE plain category is selected.
  const soloSelectedCategory = useMemo(() => {
    if (selectedCatIds.length !== 1) return null;
    return categories.find((c) => c.id === selectedCatIds[0]) ?? null;
  }, [categories, selectedCatIds]);

  const subCategoryOptions = useMemo(() => {
    if (!soloSelectedCategory) return [];
    return soloSelectedCategory.subCategories.map((sub) => ({
      ...sub,
      categoryName: soloSelectedCategory.name,
      categoryId: soloSelectedCategory.id,
    }));
  }, [soloSelectedCategory]);

  // Account options: accounts that appear in the LISTED rows — the filter narrows the list,
  // so an account that only a scheduled row touches must still be offered.
  // Only shown when at least 2 distinct accounts exist (otherwise the filter is useless).
  const accountOptions = useMemo(() => {
    const ids = new Set<string>();
    for (const e of expenses) {
      if (e.linkedCashAssetId) ids.add(e.linkedCashAssetId);
    }
    return Array.from(ids).map((id) => ({
      id,
      name: assetNameMap.get(id) ?? id,
    }));
  }, [expenses, assetNameMap]);

  // A selected account that no longer appears in the period (the user moved to a month with
  // no movement on it) is no filter at all: derived, never reset through an effect.
  const effectiveAccountId = accountOptions.some((a) => a.id === selectedAccountId) ? selectedAccountId : 'all';

  // Owner options exist only with Divisione on: «Tutti · In comune · {members}», plus «Senza
  // intestatario» when the period holds rows of a deleted member. A selection the options no
  // longer offer (the feature switched off, a member removed) is no filter — derived, never reset.
  const ownerOptions = useMemo(
    () => (splitEnabled ? listOwnerFilterOptions(expenses, familyMembers) : []),
    [splitEnabled, expenses, familyMembers],
  );
  const knownMemberIds = useMemo(() => new Set(familyMembers.map((member) => member.id)), [familyMembers]);
  const memberNames = useMemo(
    () => (splitEnabled ? new Map(familyMembers.map((member) => [member.id, member.name])) : null),
    [splitEnabled, familyMembers],
  );
  const effectiveOwnerId = ownerOptions.some((option) => option.value === selectedOwnerId)
    ? selectedOwnerId
    : OWNER_FILTER_ALL;

  // A list filter is active when the toolbar narrows the inventory — the period is not a filter.
  const hasActiveFilters =
    selectedTypes.length > 0 ||
    selectedCatIds.length > 0 ||
    selectedSubCategoryId !== 'all' ||
    searchQuery !== '' ||
    effectiveAccountId !== 'all' ||
    effectiveOwnerId !== OWNER_FILTER_ALL;

  // Count of active drawer-internal filters shown on the mobile "Filtri" badge.
  // Period and search are excluded — they are always visible inline on mobile.
  const mobileActiveFilterCount = useMemo(() => {
    let count = 0;
    if (searchQuery.trim() !== '') count++;
    if (selectedTypes.length > 0 || selectedCatIds.length > 0) count++;
    if (selectedSubCategoryId !== 'all') count++;
    if (effectiveAccountId !== 'all') count++;
    if (effectiveOwnerId !== OWNER_FILTER_ALL) count++;
    return count;
  }, [searchQuery, selectedTypes, selectedCatIds, selectedSubCategoryId, effectiveAccountId, effectiveOwnerId]);

  // The list's filters, as one object: the Movimenti list reads them, and so does a save on a
  // phone, to know whether the row it wrote would be listed.
  const listFilters: ListFilters = {
    selectedTypes,
    selectedCatIds,
    subCategoryId: soloSelectedCategory ? selectedSubCategoryId : 'all',
    searchQuery,
    accountId: effectiveAccountId,
    ownerId: effectiveOwnerId,
    knownMemberIds,
  };

  // Left to the React Compiler: a manual useMemo here could not be preserved (its inputs are
  // themselves derived) and the skip would have un-memoized the whole component.
  const filteredExpenses = applyListFilters(expenses, listFilters);

  // The feed shows the first page again whenever the filters change (the stored window
  // belongs to the filters it was opened under).
  const filterKey = JSON.stringify([period, selectedTypes, selectedCatIds, selectedSubCategoryId, searchQuery, effectiveAccountId, effectiveOwnerId]);
  const mobileShowCount = feedWindow?.filterKey === filterKey ? feedWindow.count : FEED_PAGE_SIZE;
  // `shown` is what the feed draws, which may exceed the stored window after a save from the «+»
  // (the feed widens to the saved row): the next page starts from there, or rows went away.
  const showMore = (shown: number) => {
    forgetSavedRow();
    setFeedWindow({ filterKey, count: growFeedWindow({ stored: mobileShowCount, shown }) });
  };

  // categoryId → { icon, color } lookup for mobile row icon badges.
  const categoryMetaMap = useMemo(
    () => new Map(categories.map((c) => [c.id, { icon: c.icon, color: c.color }])),
    [categories],
  );

  // Sort the filtered list for the mobile/tablet flat list.
  // date-desc also gets an explicit sort — never rely on Firestore document order.
  const mobileSortedExpenses = useMemo(() => {
    return [...filteredExpenses].sort((a, b) => {
      switch (mobileSortKey) {
        case 'date-desc':
          return getExpenseDate(b.date).getTime() - getExpenseDate(a.date).getTime();
        case 'date-asc':
          return getExpenseDate(a.date).getTime() - getExpenseDate(b.date).getTime();
        case 'amount-desc':
          return Math.abs(b.amount) - Math.abs(a.amount);
        case 'amount-asc':
          return Math.abs(a.amount) - Math.abs(b.amount);
        case 'category-asc':
          return a.categoryName.localeCompare(b.categoryName, 'it');
        default:
          return 0;
      }
    });
  }, [filteredExpenses, mobileSortKey]);

  // ─── Tile figures (lib/utils/tracciamentoSummary.ts) and words (cashflowNarrative.ts) ──

  const totals = useMemo(() => summarizePeriodCashflow(expenses), [expenses]);

  // TWO lists, never mixed (doc/impegni-da-pagare § 9.1): `expenses` and `windowExpenses` are the money, by date;
  // `judgedRows` adds the rows set aside in the window's months, for what judges a month.
  const judgementReady = setAsideExpenses !== null;
  const judgedRows = useMemo(() => (setAsideExpenses ? mergeRowsById(windowExpenses, setAsideExpenses) : windowExpenses), [windowExpenses, setAsideExpenses]);

  // The delta compares like with like. `totals` spans the whole period — for a year still
  // running that includes months the previous year cannot match, for the month in progress the
  // days not yet lived — so the percentages are computed on the two comparable windows instead
  // (`describeComparisonPhrase` names them: «su gen–ago 2025», «sui primi 14 giorni di agosto»).
  // Only the delta is scoped; every figure the tiles print stays the period's own.
  const delta = useMemo(() => {
    return computeComparisonDelta(judgedRows, period, now, judgementReady);
  }, [judgedRows, period, now, judgementReady]);

  const previousLabel = describePreviousPeriodLabel(period, now);
  // What «Fuori dal budget» does to Spese and its change (doc/impegni-da-pagare § 9.3, D-IM35): the amount inside the
  // period's figure, and inside its lived part for the verdict, which prints that one.
  const leftOut = useMemo(() => {
    const range = monthRangeOf(period);
    const whole = splitJudgedRows(expenses, range);
    const lived = splitJudgedRows(expenses.filter((row) => !isScheduledRow(row, now)), range);
    return { period: whole.leftOut, periodReason: whole.reason, elsewhere: whole.elsewhere, lived: lived.leftOut, livedReason: lived.reason };
  }, [expenses, period, now]);
  const expensesLeftOut = describeLeftOut(leftOut.period, delta, leftOut.periodReason, periodReference(period));
  // «più 400 € accantonati» and «di cui 400 € accantonati» (§ 9.4). A custom range may cut a month: it has no such notes.
  const setAsideNotes = useMemo(() => {
    if (!judgementReady || period.kind === 'custom') return null;
    const aside = setAsideBeyond(judgedRows, monthRangeOf(period));
    return describeSetAsideNotes({
      setAside: sumAmounts(aside),
      paid: sumAmounts(aside.filter((row) => !isScheduledRow(row, now))),
      elsewhere: leftOut.elsewhere,
      savings: totals.net,
    });
  }, [judgementReady, judgedRows, period, now, leftOut.elsewhere, totals.net]);

  // ONE window of months for both views of «Entrate, spese e risparmio» (D-CF12, CF7, D-CF38): a month among the last
  // twelve sits in the twelve that end at today's month (highlighted), an older or future one in the twelve that end at
  // it; a year's own twelve, January → the month of a year to date, a range's own months.
  const flows = useMemo(() => {
    const window = resolveFlowWindow(period, now);
    return buildTrailingMonthFlows(windowExpenses, window.endYear, window.endMonth, window.count, now);
  }, [windowExpenses, period, now]);
  const anchor = useMemo(() => resolveAnchorMonth(period, now), [period, now]);
  // Only a month is ONE highlighted column; a year or a range is the whole axis.
  const highlightKey = period.kind === 'month' ? `${anchor.year}-${String(anchor.month).padStart(2, '0')}` : null;

  // The window's closed months are ranked once (mean, best, worst, deficits); the running month is drawn, never ranked.
  const savingsHistory = useMemo(() => summarizeSavingsHistory(flows, now), [flows, now]);
  const hasCalendar = scheduled.count > 0;
  const savingsCells = useMemo(() => selectSavingsCells({ period, totals, history: savingsHistory, hasCalendar }), [period, totals, savingsHistory, hasCalendar]);
  const flowsReadings = useMemo(() => {
    const read = { period, now, totals, history: savingsHistory, hasCalendar };
    return { flussi: describeFlowsReading(read), risparmio: describeSavingsViewReading(read) };
  }, [period, now, totals, savingsHistory, hasCalendar]);

  // Where spending lands at the current pace — only while the month is still running (the strip's «Fine mese» cell).
  const calendar = resolvePeriodCalendar(period, now);
  const projected = useMemo((): number | null => {
    if (!calendar) return null;
    // A row dated after today (an instalment, a recurring entry) is neither spent yet nor to
    // be scaled by the days left: it is added as it is.
    return projectMonthEnd(splitSpendingAtDate(expenses, now, { setAsideOnce: true }), calendar.dayOfMonth, calendar.daysInMonth);
  }, [calendar, expenses, now]);

  // D-CF40: «2026» or «da inizio anno» of the running year show the year's budgets; a closed year and a range do not.
  const currentYear = (period.kind === 'year' || period.kind === 'ytd') && period.year === getItalyMonthYear(now).year ? period.year : null;
  const currentYearView = currentYear !== null;

  // The months the reader chose for the mean, from the account's settings (D-CF45).
  const trendMonths = useTrendMonths(ownerId ?? undefined);
  // «Andamento del mese»: a month only, from the rows the tab already reads (no new read, D-AM10).
  const trend = useMemo(() => (period.kind === 'month' ? buildSpendingTrend(judgedRows, period, now, trendMonths.choice, judgementReady) : null), [judgedRows, period, now, trendMonths.choice, judgementReady]);
  const trendChosen = useMemo(() => (trend ? resolveTrendComparison(trend, trendChoice) : null), [trend, trendChoice]);
  // The monthly ceiling, drawn as the «oltre il tetto» zone in a running or future month (D-CF8, CF2).
  const { data: budgetConfig, isSuccess: budgetConfigRead } = useQuery({
    queryKey: ['budget-config', ownerId],
    queryFn: () => getBudgetConfig(ownerId as string),
    // A month for the ceiling and the budgets; the running year for its «Budget dell'anno» block (D-CF40).
    // Any other period asks it for the pencil alone: a window opened on a configuration not read would erase it.
    enabled: !!ownerId,
    staleTime: 5 * 60 * 1000,
  });
  const trendCap = budgetConfig?.overallMonthlyAmount && budgetConfig.overallMonthlyAmount > 0 ? budgetConfig.overallMonthlyAmount : null;
  const trendMonthsLine = trend ? describeTrendMonths(trend) : null;
  const trendMonthChoice =
    trend && trendMonthsLine
      ? {
          line: trendMonthsLine,
          months: trend.months,
          onToggle: (month: (typeof trend.months)[number]) => trendMonths.save({ choice: toggleTrendMonth(trendMonths.choice, trend, month) }),
          onReset: trend.choiceIgnored || trend.months.some((m) => m.manual !== null) ? () => trendMonths.save({ choice: NO_TREND_CHOICE, reset: true }) : null,
          disabledReason: isDemo ? 'Non disponibile in modalità demo' : trendMonths.failed ? 'Le impostazioni non si sono caricate' : null,
        }
      : null;
  const trendReading = useMemo(() => (trend ? readSpendingTrend(trend, trendChosen, trendCap) : null), [trend, trendChosen, trendCap]);

  // ─── The mosaic «Spese e budget per categoria» (CF6, § 5.5) ─────────────────────
  // Budgets apply to a running or a future month once the configuration is read; any other period says only
  // where the money went (rule 6). The rows are the verdict's own: the mosaic's R is the verdict's «restano».
  const budgetsOn = useMemo(() => {
    if (period.kind !== 'month' || !budgetConfigRead || !judgementReady) return false;
    const today = getItalyMonthYear(now);
    return period.year > today.year || (period.year === today.year && period.month >= today.month);
  }, [period, budgetConfigRead, judgementReady, now]);
  const budgetItems = useMemo(
    () => (budgetConfig && categories.length > 0 ? reconcileBudgetItems(categories, budgetConfig.items) : (budgetConfig?.items ?? [])),
    [budgetConfig, categories],
  );
  // With a ceiling or a budget to hold them the rows are read as the month judges them; without, the mosaic is where the
  // money went.
  const nothingSet = budgetsOn && !(budgetConfig?.overallMonthlyAmount && budgetConfig.overallMonthlyAmount > 0) && !budgetItems.some((i) => i.kind === 'expense');
  const mosaicMonth = budgetsOn && !nothingSet && period.kind === 'month' ? toMonthKey(period.year, period.month) : null;
  const mosaicSpending = useMemo(
    () =>
      mosaicMonth
        ? collectMosaicSpending(withSetAsideOf(expenses, judgedRows, mosaicMonth), now, { kind: 'month', month: mosaicMonth })
        : collectMosaicSpending(expenses, now),
    [expenses, judgedRows, mosaicMonth, now],
  );
  // The pill's type and the category entered; a level the period no longer has falls back to the root (derived).
  const [mosaicType, setMosaicType] = useState<SpendingType | null>(null);
  const [mosaicDrill, setMosaicDrill] = useState<string | null>(null);
  const rootMosaic = useMemo(
    () => buildBudgetMosaic({ spending: mosaicSpending, items: budgetItems, ceiling: budgetConfig?.overallMonthlyAmount, budgetsOn, scope: { kind: 'all' } }),
    [mosaicSpending, budgetItems, budgetConfig, budgetsOn],
  );
  const effectiveType = mosaicType && rootMosaic.typeBudgets.some((t) => t.type === mosaicType) ? mosaicType : null;
  const effectiveDrill = mosaicDrill && mosaicSpending.categories.some((c) => c.id === mosaicDrill) ? mosaicDrill : null;
  const viewMosaic = useMemo(() => {
    const scope: MosaicScope = effectiveDrill
      ? { kind: 'category', categoryId: effectiveDrill }
      : effectiveType
        ? { kind: 'type', type: effectiveType }
        : { kind: 'all' };
    return scope.kind === 'all'
      ? rootMosaic
      : buildBudgetMosaic({ spending: mosaicSpending, items: budgetItems, ceiling: budgetConfig?.overallMonthlyAmount, budgetsOn, scope });
  }, [rootMosaic, mosaicSpending, budgetItems, budgetConfig, budgetsOn, effectiveDrill, effectiveType]);
  const budgetRows = useMemo(() => buildBudgetRows(rootMosaic, mosaicSpending), [rootMosaic, mosaicSpending]);
  // The year's budgets show while their year is open (D-CF40): a running or future month, or the running year's view.
  const annualYear = budgetsOn && period.kind === 'month' ? period.year : currentYear !== null && budgetConfigRead && judgementReady ? currentYear : null;
  const annualCells = useMemo(() => {
    if (annualYear === null) return null;
    const cells = buildAnnualMosaic(collectMosaicSpending(rowsJudgedInYear(judgedRows, annualYear), now, { kind: 'year' }), budgetItems);
    return cells.length ? cells : null;
  }, [annualYear, judgedRows, now, budgetItems]);
  // CF6b (§ 5.5.1): the quota of the annual budgets, for a running or a future month (D-CF31) and, with no month lit,
  // for the running year's view (D-CF40): the pace runs to today's month.
  const annualQuota = useMemo(() => {
    if (annualYear === null) return null;
    const lit = period.kind === 'month';
    const chosenMonth = lit ? period.month : getItalyMonthYear(now).month;
    return buildAnnualQuota(judgedRows, budgetItems, annualYear, chosenMonth, now, { lit });
  }, [annualYear, period, judgedRows, now, budgetItems]);
  const quotaChosenIsToday = currentYearView || (period.kind === 'month' && (() => {
    const today = getItalyMonthYear(now);
    return period.year === today.year && period.month === today.month;
  })());
  const subRowsOf = (categoryId: string): BudgetRow[] => {
    const sub = buildBudgetMosaic({ spending: mosaicSpending, items: budgetItems, ceiling: null, budgetsOn, scope: { kind: 'category', categoryId } });
    return sub.cells.map((c) => ({ key: c.subCategoryId ?? c.key, label: c.label, categoryId, used: c.used, scheduled: c.scheduled, budget: c.budget, left: c.left, over: c.over, drillable: false }));
  };
  const mosaicFilterCategory = selectedTypes.length === 0 && selectedCatIds.length === 1 ? selectedCatIds[0] : null;
  const mosaicFilterSub = mosaicFilterCategory && selectedSubCategoryId !== 'all' ? selectedSubCategoryId : null;
  const mosaicFilterLabel = mosaicFilterCategory
    ? (() => {
        const category = categories.find((c) => c.id === mosaicFilterCategory);
        const sub = mosaicFilterSub ? category?.subCategories.find((x) => x.id === mosaicFilterSub) : null;
        return sub ? `${category?.name} › ${sub.name}` : (category?.name ?? null);
      })()
    : null;
  // The categories MultiSelect keeps its own state from `defaultValue`: a filter set by the mosaic remounts it.
  const [filterEpoch, setFilterEpoch] = useState(0);
  const setCategoryFilter = (categoryId: string | null, subId: string | null = null) => {
    forgetSavedRow();
    setSelectedTypes([]);
    setSelectedCatIds(categoryId ? [categoryId] : []);
    setSelectedSubCategoryId(subId ?? 'all');
    setFilterEpoch((n) => n + 1);
  };
  const selectMosaicCategory = (categoryId: string, drillable: boolean) => {
    if (drillable) {
      setMosaicDrill(categoryId);
      setCategoryFilter(categoryId);
      return;
    }
    setCategoryFilter(mosaicFilterCategory === categoryId && !mosaicFilterSub ? null : categoryId);
  };
  const selectMosaicSub = (categoryId: string, subId: string) => {
    if (subId === NO_SUBCATEGORY_ID) return setCategoryFilter(categoryId);
    setCategoryFilter(categoryId, mosaicFilterSub === subId ? null : subId);
  };
  const handleMosaicCell = (cell: MosaicCell) => {
    if (!cell.categoryId) return;
    if (effectiveDrill) return selectMosaicSub(cell.categoryId, cell.subCategoryId ?? NO_SUBCATEGORY_ID);
    if (cell.subCategoryId) return selectMosaicSub(cell.categoryId, cell.subCategoryId);
    selectMosaicCategory(cell.categoryId, cell.drillable);
  };
  const leaveMosaicDrill = () => {
    setMosaicDrill(null);
    setCategoryFilter(null);
  };
  const clearMosaicFilter = () => {
    if (effectiveDrill) setMosaicDrill(null);
    setCategoryFilter(null);
  };
  const mosaicSelectedKey = effectiveDrill ? (mosaicFilterSub ?? null) : mosaicFilterCategory;
  // What has no cell: «Fuori dal budget», and what an earlier month set aside.
  const mosaicNotes = [
    describeExcludedLine(mosaicSpending.excluded, rootMosaic.frame?.kind === 'ceiling'),
    mosaicMonth ? describeElsewhereLine(mosaicSpending.elsewhere, mosaicMonth) : null,
  ]
    .filter(Boolean)
    .join(' ');
  const drilledCategory = effectiveDrill ? mosaicSpending.categories.find((c) => c.id === effectiveDrill) : null;

  // «Piano dei budget» from the mosaic's pencil (D-CF11, D-PB1), the one place the budgets are edited, written on «Salva».
  const [budgetWindowOpen, setBudgetWindowOpen] = useState(false);
  usePreloadWhenIdle(IDLE_CHUNKS, budgetConfigRead);
  const budgetWindowOpenerRef = useRef<HTMLButtonElement | null>(null);
  // Opened from «Da controllare» instead of the pencil: the focus goes back there.
  // A saved plan takes the reminder's row with it: the focus then falls back to the pencil.
  const planReminderRef = useRef<HTMLButtonElement | null>(null);
  const reminderReturnRef = useMemo(
    () => ({
      get current() {
        return planReminderRef.current ?? budgetWindowOpenerRef.current;
      },
    }),
    [],
  );
  const [openedFromReminder, setOpenedFromReminder] = useState(false);
  // A refused write rejects: the window stays open with its draft and says why (D-PB24).
  const saveBudgetWindow = async (values: BudgetWindowValues) => {
    if (!ownerId) return;
    const { items, ...settings } = values;
    await saveBudgetConfig(ownerId, items, settings);
    await queryClient.invalidateQueries({ queryKey: ['budget-config', ownerId] });
  };

  // The verdict on the monthly ceiling (CF4, D-CF3, D-CF5): a running or future month under it says what
  // can still be spent; every other state keeps the generic verdict, closing with the ceiling's sentence.
  // Until the budget document is read the verdict stays generic — never a false «Imposta un tetto».
  const ceilingState = useMemo(
    () =>
      resolveTrackingBudget({
        period,
        rows: period.kind === 'month' ? withSetAsideOf(expenses, judgedRows, toMonthKey(period.year, period.month)) : expenses,
        now,
        ceiling: budgetConfig?.overallMonthlyAmount,
        configKnown: budgetConfigRead && judgementReady,
      }),
    [period, expenses, judgedRows, now, budgetConfig, budgetConfigRead, judgementReady],
  );
  // Only the running month says what is promised beyond it (doc/impegni-da-pagare § 5.2).
  const hasCeiling = ceilingState.kind === 'budget' || ceilingState.kind === 'exceeded';
  const promisedLater = period.kind === 'month' && hasCommitments && reminders ? totalBeyondMonth(commitments, reminders.todayIso, hasCeiling) : 0;
  const verdict = useMemo(() => {
    if (ceilingState.kind === 'budget' && period.kind === 'month') {
      return appendCommitmentsClause(buildTrackingBudgetVerdict(ceilingState.reading, period.month), promisedLater);
    }
    const generic = buildCashflowVerdict({ period, now, totals, delta, scheduled, leftOut });
    const closing = describeCeilingClosing(ceilingState);
    return appendCommitmentsClause(closing ? { ...generic, sentence: [...generic.sentence, ...closing] } : generic, promisedLater);
  }, [ceilingState, period, now, totals, delta, scheduled, leftOut, promisedLater]);

  const expenseRanking = useMemo(() => rankCategories(expenses, 'expenses'), [expenses]);
  const incomeRanking = useMemo(
    () => rankCategories(expenses, 'income', 5, { now, withMonth: period.kind !== 'month' }),
    [expenses, now, period.kind],
  );
  // What the closed rows answer — in the landscape index and, since CF10, as the row's own aside on a phone
  // (§ 6.2: «restano 600 €», «risparmio ~1.800 €», «3.100 € in calendario»).
  const rowAnswers = useMemo(
    () => {
      const answers = describeTrackingClosedAnswers({ expenseRanking, incomeRanking, spendingTrend: trendReading, flows: { totals, scheduled } });
      // With the ceiling the mosaic's row answers what is left in it, «restano 600 €» (§ 6.2), and
      // «Impegni da pagare» its total.
      const composedAnswers: typeof answers = {
        ...answers,
        ...(rootMosaic.frame?.kind === 'ceiling' ? { [TRACKING_SECTION_IDS.spese]: describeMosaicAnswer(rootMosaic) } : {}),
        ...(commitments.length > 0 ? { [TRACKING_SECTION_IDS.impegni]: describeCommitmentsAnswer(commitments, reminders?.todayIso ?? '') } : {}),
      };
      return composedAnswers;
    },
    [expenseRanking, incomeRanking, trendReading, rootMosaic, totals, scheduled, commitments, reminders],
  );
  const closedAside = (id: string, fallback: string): string => {
    const answer = rowAnswers[id];
    // The answers are short word-and-figure pairs whose segments carry no spaces of their own (the index
    // draws them with a gap), so the plain aside joins them with one.
    return answer ? answer.map((segment) => segment.text).join(' ') : fallback;
  };

  // The inventory describes what is LISTED: with a filter on, the reading counts the filtered
  // rows. `now` splits them into happened and scheduled — the clause the tiles above need.
  const movementsSummary = useMemo(() => summarizeMovements(filteredExpenses, now), [filteredExpenses, now]);

  // ─── The phone composition (2026-10-12) ───────────────────────────────────────────
  // The strip is the trio of THE tile, lifted whole (doc/guide/cashflow-tracciamento.md § Composizione
  // mobile): the PERIOD's totals, so the scope line under it says how much of them is still in the
  // calendar (The Binding-Clause Rule, at every width). The cells open the two category rows and the
  // savings history.
  // With the ceiling leading the verdict the strip is the budget's (Restano · Al giorno · Fine mese) and the
  // scope line goes: its calendar clause is in the sentence. The trio then stays whole in THE tile, which
  // lifts nothing; CF7 moves it.
  const strip =
    ceilingState.kind === 'budget'
      ? selectTrackingBudgetStrip(ceilingState.reading)
      : ceilingState.kind === 'no-ceiling'
        ? selectNoCeilingStrip({ totals, projected })
        : selectTracciamentoStrip({ totals });
  const scope = ceilingState.kind === 'budget' ? null : describeTrackingScope(period, now, scheduled);
  const liftedFigures = liftedBlocks(strip, TRACKING_SECTION_IDS.periodo).filter(isCashflowPeriodoLiftedBlock);
  // THE tile is no row: a strip cell that names it (Fine mese → Andamento; Risparmio → Entrate, spese e risparmio
  // when no month leads) scrolls to it and lands on its first control, every other cell opens its row (CF10).
  const leadId = andamentoLeads ? TRACKING_SECTION_IDS.andamento : TRACKING_SECTION_IDS.periodo;
  const stripEyebrows = { ...sections.eyebrows, [leadId]: andamentoLeads ? 'Andamento del mese' : 'Entrate, spese e risparmio' };
  const handleStripOpen = (section: string) => {
    if (section !== leadId) {
      sections.reveal(section);
      return;
    }
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const lead = document.getElementById(leadId);
    lead?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    lead?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  };

  // A wait is a skeleton, a failed read a notice — and in both the pickers stay: the read that is
  // waited for, or that failed, is the read of ONE period, and the way out of it is another period.
  // The picker under the title is the verdict's `axis` slot in every state (`PageVerdict.pending`,
  // DESIGN.md → Page Verdict): the same element, so the one that asked for the new period keeps its focus.
  const pending: PendingVerdict | undefined =
    surface === 'failed'
      ? {
          kind: 'failed',
          notice: (
            <ErrorNotice
              notice={describeReadFailure({
                consequence: 'I movimenti non sono stati letti: il mese non è misurabile, e uno zero qui sarebbe falso.',
                untouched: 'I movimenti registrati non sono stati toccati.',
              })}
            />
          ),
        }
      : surface === 'loading'
        ? { kind: 'loading' }
        : undefined;

  // The axis below `desktop:`: the period (the page's axis) and the landscape add button (the
  // portrait FAB in the bottom nav is the only «add» there), 44px tall — the one add affordance of
  // a tablet in landscape, a touch target (2026-10-16).
  const axis = (
    <div className="flex flex-wrap items-center justify-center gap-2 tablet:justify-start">
      <PeriodPicker value={period} onChange={handlePeriodChange} bounds={bounds} className="shrink-0 max-w-[190px]" />
      <Button
        size="sm"
        onClick={handleAddExpense}
        disabled={isDemo}
        aria-label={isDemo ? 'Aggiungi — non disponibile in modalità demo' : 'Aggiungi voce'}
        title={isDemo ? 'Non disponibile in modalità demo' : undefined}
        className="max-desktop:portrait:hidden h-11 shrink-0"
      >
        <Plus className="mr-1.5 h-4 w-4" />
        Aggiungi
      </Button>
    </div>
  );

  // ── «Da controllare» (doc/promemoria-ricorrenze): the recurring debits to check and the series about to end. ──
  const reminderCategoryIcons = useMemo(() => new Map(categories.map((c) => [c.id, c.icon])), [categories]);
  const visiblePayments = useMemo(() => (reminders?.payments ?? []).filter((row) => !answeredReminders.has(row.id)), [reminders, answeredReminders]);
  const visibleChecks = useMemo(() => (reminders?.checks ?? []).filter((row) => !answeredReminders.has(row.id)), [reminders, answeredReminders]);
  const visibleEnds = useMemo(() => (reminders?.ends ?? []).filter((end) => !answeredReminders.has(end.parentId)), [reminders, answeredReminders]);

  const hideReminders = (ids: string[]) => setAnsweredReminders((previous) => new Set([...previous, ...ids]));
  const showReminders = (ids: string[]) =>
    setAnsweredReminders((previous) => {
      const next = new Set(previous);
      ids.forEach((id) => next.delete(id));
      return next;
    });
  const refreshExpenses = () => {
    if (ownerId) void queryClient.invalidateQueries({ queryKey: queryKeys.expenses.all(ownerId) });
  };

  const refreshAccounts = () => {
    if (!ownerId) return;
    void queryClient.invalidateQueries({ queryKey: queryKeys.assets.all(ownerId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.costCenters.all(ownerId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.overview(ownerId) });
  };

  const answerArrived = async (rows: Expense[]) => {
    const ids = rows.map((row) => row.id);
    // Read before the try: the React Compiler refuses a logical expression inside a try/catch.
    const answerDay = reminders?.todayIso ?? '';
    hideReminders(ids);
    try {
      const { markDebitChecked, markDebitsChecked } = await loadReminderService();
      await writeArrivedAnswer(markDebitChecked, markDebitsChecked, ids, answerDay);
      refreshExpenses();
    } catch (error) {
      console.error('Error answering the reminder:', error);
      showReminders(ids);
      toast.error('Non sono riuscito a salvare la risposta');
    }
  };

  // «Sì, pagato» is guarded on the row as shown (a row moved in another tab must keep asking).
  const answerPaid = async (expense: Expense) => {
    const answerDay = reminders?.todayIso ?? '';
    hideReminders([expense.id]);
    try {
      const { markPaymentPaid } = await loadReminderService();
      await markPaymentPaid(expense, answerDay);
      refreshExpenses();
    } catch (error) {
      console.error('Error answering the payment question:', error);
      showReminders([expense.id]);
      refreshExpenses();
      toast.error(describeAnswerError(error, 'Non sono riuscito a salvare la risposta'));
    }
  };

  const answerMissing = async (expense: Expense) => {
    hideReminders([expense.id]);
    // Read before the try: the React Compiler refuses a conditional expression inside a try/catch.
    const today = getItalyMonthYear(now);
    const expenseMonth = getItalyMonthYear(expense.date);
    const freed = amountFreedInRunningMonth(ceilingState.kind === 'budget', expense, today, expenseMonth);
    try {
      const { deleteExpenseWithFee, undoDebitRemoval } = await loadReminderService();
      const { rows } = await deleteExpenseWithFee(expense);
      refreshAccounts();
      refreshExpenses();
      toast.success(describeDebitRemoved(expense, now, freed), {
        duration: 8000,
        action: {
          label: 'Annulla',
          onClick: () => {
            void (async () => {
              try {
                await undoDebitRemoval(expense.userId, rows, new Date());
                showReminders([expense.id]);
                refreshAccounts();
                refreshExpenses();
              } catch (error) {
                console.error('Error restoring the row:', error);
                toast.error('Non sono riuscito a rimettere la voce');
              }
            })();
          },
        },
      });
    } catch (error) {
      console.error('Error removing the missing debit:', error);
      showReminders([expense.id]);
      refreshExpenses();
      toast.error(describeAnswerError(error, "Errore nell'eliminazione della voce"));
    }
  };

  // «Sposta» of «Quando la paghi?» (doc/impegni-da-pagare § 9.2). Resolves false when nothing was written
  // and the modal should stay open to say so.
  const answerPostpone = async (expense: Expense, target: PostponeTarget): Promise<boolean> => {
    // Read before the try: the React Compiler refuses a logical expression inside a try/catch.
    const answerDay = reminders?.todayIso ?? '';
    const accountName = expense.linkedCashAssetId ? accountNames.get(expense.linkedCashAssetId) : undefined;
    try {
      const { postponeExpense } = await loadReminderService();
      const written = await postponeExpense(expense, target, new Date());
      hideReminders([expense.id]);
      refreshExpenses();
      refreshAccounts();
      toast.success(describePostponed(expense, target, written.returned, accountName, answerDay));
      return true;
    } catch (error) {
      console.error('Error postponing the expense:', error);
      if (!(error instanceof StaleExpenseError)) return false;
      refreshExpenses();
      toast.error(describeAnswerError(error, ''));
      return true;
    }
  };

  const answerRenew = async (end: SeriesEnd) => {
    if (end.term === null || !ownerId) return;
    hideReminders([end.parentId]);
    try {
      const { renewSeries } = await loadReminderService();
      const written = await renewSeries(ownerId, end.last, end.term, new Date());
      refreshExpenses();
      toastRenewed(reminderName(end.last), written);
    } catch (error) {
      console.error('Error renewing the series:', error);
      showReminders([end.parentId]);
      toast.error('Non sono riuscito a rinnovare la ricorrenza');
    }
  };

  const answerLetEnd = async (end: SeriesEnd) => {
    const answerDay = reminders?.todayIso ?? '';
    hideReminders([end.parentId]);
    try {
      const { confirmSeriesEnd } = await loadReminderService();
      await confirmSeriesEnd(end.last.id, answerDay);
      refreshExpenses();
    } catch (error) {
      console.error('Error confirming the end of the series:', error);
      showReminders([end.parentId]);
      toast.error('Non sono riuscito a salvare la risposta');
    }
  };

  const openRenewal = (end: SeriesEnd) => {
    if (end.term === null) return;
    const first = buildRenewal(end.last, end.term).rows[0];
    if (!first) return;
    setEditingExpense(null);
    setRenewal({ seriesId: end.parentId, template: end.last, term: end.term, startDate: first.date });
    setDialogOpen(true);
  };

  // January without a plan for the year (D-PB30). The rule is a module of its own: the plan's stays in the window's chunk.
  const planReminder = selectPlanReminder({
    config: budgetConfigRead ? { ceiling: budgetConfig?.overallMonthlyAmount, items: budgetItems, yearPlans: budgetConfig?.yearPlans } : null,
    now,
    oldest: bounds === undefined ? undefined : (bounds?.oldest ?? null),
  });

  const reminderTile =
    surface === 'ready' && reminders && (visiblePayments.length + visibleChecks.length + visibleEnds.length > 0 || planReminder) ? (
      <DaControllareTile
        payments={visiblePayments}
        checks={visibleChecks}
        ends={visibleEnds}
        plan={planReminder}
        planButtonRef={planReminderRef}
        onOpenPlan={() => {
          setOpenedFromReminder(true);
          setBudgetWindowOpen(true);
        }}
        todayIso={reminders.todayIso}
        categoryIcons={reminderCategoryIcons}
        accountNames={accountNames}
        disabled={isDemo}
        onOpenExpense={handleEditExpense}
        onOpenRenewal={openRenewal}
        onArrived={(row) => void answerArrived([row])}
        onAllArrived={(rows) => void answerArrived(rows)}
        onPaid={(row) => void answerPaid(row)}
        onNotYet={setPostponing}
        onMissing={(row) => void answerMissing(row)}
        onRenew={(end) => void answerRenew(end)}
        onLetEnd={(end) => void answerLetEnd(end)}
      />
    ) : null;

  const periodRows = (
    // ── Verdict, with the one period axis beside it on desktop (a second instance of the same
    // control, `hidden desktop:block`, DESIGN.md → Page Verdict) ─────────────────────────────────
    <div data-stage="verdict" className={VERDICT_CELL_CLASS}>
    <div className="flex items-start justify-between gap-6 pt-1">
      <div className="min-w-0 flex-1">
        <PageVerdict
          verdict={verdict}
          ariaLabel="Verdetto del periodo"
          axis={axis}
          pending={pending}
          strip={pending ? undefined : <VerdictStrip figures={strip} onOpen={handleStripOpen} eyebrows={stripEyebrows} />}
          scope={pending || !scope ? undefined : <NarrativeText segments={scope} className="text-[13px] leading-[1.45] text-muted-foreground" figureClassName="font-medium" />}
          restCollapse={sections.collapse(TRACKING_REST_ID)}
        />
      </div>
      <div className="desktop:block hidden">
        <PeriodPicker value={period} onChange={handlePeriodChange} bounds={bounds} className="shrink-0" />
      </div>
    </div>
    {/* «Da controllare»: under the verdict, before THE tile, only with something to answer (D-PR5). */}
    {reminderTile && <div className="mt-4">{reminderTile}</div>}
    </div>
  );

  // The dialogs sit in the same place of both returns below, so an open one survives a reread.
  const dialogs = (
    <>
      {budgetWindowOpen && (
        <BudgetPlanDialog
          fallback={null}
          open={budgetWindowOpen}
          onClose={() => setBudgetWindowOpen(false)}
          returnFocusTo={openedFromReminder ? reminderReturnRef : budgetWindowOpenerRef}
          categories={categories}
          ownerId={ownerId ?? null}
          now={now}
          oldest={bounds?.oldest ?? null}
          saved={{
            items: budgetItems,
            overallMonthlyAmount: budgetConfig?.overallMonthlyAmount,
            alertsEnabled: budgetConfig?.alertsEnabled ?? true,
            alertThresholds: budgetConfig?.alertThresholds ?? DEFAULT_ALERT_THRESHOLDS,
            yearPlans: budgetConfig?.yearPlans,
          }}
          isDemo={isDemo}
          onSave={saveBudgetWindow}
        />
      )}
      {postponing && (
        <Suspense fallback={null}>
          <PostponeExpenseModal
            expense={postponing}
            accountName={postponing.linkedCashAssetId ? (accountNames.get(postponing.linkedCashAssetId) ?? null) : null}
            onClose={() => setPostponing(null)}
            onMove={answerPostpone}
            onDrop={(expense) => void answerMissing(expense)}
          />
        </Suspense>
      )}
      {/* Expense Dialog: on a phone the focus goes back to the row it saved, not to the FAB. */}
      <ExpenseDialog
        open={dialogOpen}
        onClose={handleDialogClose}
        expense={editingExpense}
        renewalOf={renewal}
        onSuccess={handleSuccess}
        returnFocusTo={savedRowRef}
      />

      {/* «Solo questa o tutte?» — for a row of an instalment plan or a recurring series deleted from the feed */}
      <SeriesDeleteDialog
        request={seriesRequest}
        onClose={() => setSeriesRequest(null)}
        onDeleteOne={(expense) => {
          setSeriesRequest(null);
          void deleteSingleExpense(expense);
        }}
        onDeleteAll={(expense) => {
          setSeriesRequest(null);
          if (expense.isInstallment && expense.installmentParentId) {
            void deleteAllInstallmentExpenses(expense.installmentParentId);
          } else if (expense.isRecurring && expense.recurringParentId) {
            void deleteAllRecurringExpenses(expense.recurringParentId);
          }
        }}
      />

      {/* «Collega la serie a un conto» — the occurrences still to come move the account on their date */}
      {ownerId && (
        <LinkSeriesDialog
          fallback={null}
          request={linkRequest}
          ownerId={ownerId}
          cashAccounts={cashAccounts}
          loans={repayableLoans}
          now={now}
          onClose={() => setLinkRequest(null)}
          onLinked={() => void onRefresh()}
        />
      )}
    </>
  );

  if (surface !== 'ready') {
    return (
      <div className="space-y-4">
        {periodRows}
        {surface === 'loading' && <TileGridSkeleton verdict={false} cells={hasTrend ? SKELETON_CELLS_WITH_TREND : SKELETON_CELLS} />}
        {dialogs}
      </div>
    );
  }

  const feed = (
    <TransactionFeed
      transactions={mobileSortedExpenses}
      now={now}
      totalCount={filteredExpenses.length}
      showCount={mobileShowCount}
      onLoadMore={showMore}
      grouped={mobileSortKey === 'date-desc' || mobileSortKey === 'date-asc'}
      upcomingGroup={period.kind === 'month'}
      onEdit={handleEditExpense}
      onDelete={handleDeleteExpense}
      onLinkSeries={(expense, target) => {
        const mode = resolveSeriesDeleteMode(expense);
        if (mode) setLinkRequest({ expense, mode, target });
      }}
      accountNames={accountNames}
      propertyNames={repayableLoans.length > 0 ? propertyNames : undefined}
      isDemo={isDemo}
      hasActiveFilters={hasActiveFilters}
      categoryMetaMap={categoryMetaMap}
      memberNames={memberNames}
      emptyHint="Nessun movimento registrato nel periodo: aggiungi la prima voce per iniziare a tracciare."
      focusRowId={savedRowId}
      focusRowRef={savedRowRef}
      surface="flat"
    />
  );

  // The full breakdown lives on Analisi: the tiles carry the top five and the residual. The
  // words stay 11px, the target does not (`TILE_FOOTER_ACTION_CLASS`: 32px on a pointer, 44 on
  // touch — it measured 147×17 until 2026-09-14).
  const analisiLink = (
    <Link href="/dashboard/analisi" className={cn(TILE_FOOTER_ACTION_CLASS, 'gap-1 text-muted-foreground hover:text-foreground')}>
      Tutte le categorie in Analisi
      <ArrowRight className="h-3 w-3" aria-hidden="true" />
    </Link>
  );

  const selectIncomeCategory = (id: string | undefined) => {
    if (!id || !categories.some((c) => c.id === id)) return;
    setCategoryFilter(mosaicFilterCategory === id && !mosaicFilterSub ? null : id);
  };
  // «Da dove entrano» inside Entrate, spese e risparmio from `desktop:` (D-TL21), «Entrate per categoria» below it: the
  // same ranking and the same filter on Movimenti.
  const incomeSources: IncomeSources = {
    ranking: incomeRanking,
    iconOf: (key) => categoryMetaMap.get(key)?.icon,
    activeKey: mosaicFilterCategory,
    onSelect: selectIncomeCategory,
    link: (
      <Link href="/dashboard/analisi" aria-label="Tutte le categorie in Analisi" className={cn(TILE_FOOTER_ACTION_CLASS, 'gap-1 text-muted-foreground hover:text-foreground')}>
        Tutte in Analisi
        <ArrowRight className="h-3 w-3" aria-hidden="true" />
      </Link>
    ),
  };

  // One element, two places: it leads the page when the period is not a month, and is a row of the index otherwise.
  const flowsTile = (
    <EntrateSpeseRisparmioTile
      id={TRACKING_SECTION_IDS.periodo}
      eyebrow="Entrate, spese e risparmio"
      aside={
        calendar ? (
          <span className="font-mono tabular-nums">
            giorno {calendar.dayOfMonth} di {calendar.daysInMonth}
          </span>
        ) : undefined
      }
      view={flowsView}
      onViewChange={chooseFlowsView}
      readings={flowsReadings}
      totals={totals}
      delta={delta}
      previousLabel={previousLabel}
      expensesLeftOut={expensesLeftOut}
      setAsideNotes={setAsideNotes}
      flows={flows}
      highlightKey={highlightKey}
      windowLabel={describeFlowsWindow(flows, period.kind === 'month')}
      savingsCells={savingsCells}
      liftedFigures={liftedFigures}
      sources={incomeSources}
      onSelectMonth={({ year, month }) => onPeriodChange({ kind: 'month', year, month })}
      collapse={andamentoLeads ? sections.collapse(TRACKING_SECTION_IDS.periodo) : undefined}
      asideWhenClosed={closedAside(TRACKING_SECTION_IDS.periodo, 'il periodo')}
    />
  );

  // The phone's filters sit INSIDE the tile they narrow, and so does a second handle on the
  // period: a search is read over a window ("quanto ho speso di caffè quest'anno?"), and with
  // the only picker four tiles up, changing the window meant scrolling away from the answer.
  // The two pickers drive the SAME `period` — one axis with two handles, never two axes.
  const mobileToolbar = (
    <MobileFiltersDrawer
      period={period}
      onPeriodChange={handlePeriodChange}
      bounds={bounds}
      searchQuery={searchQuery}
      onSearchChange={handleSearchChange}
      categoryMultiSelectOptions={categoryMultiSelectOptions}
      multiSelectValue={multiSelectValue}
      onCategoryChange={handleSelectCategories}
      soloSelectedCategory={soloSelectedCategory}
      subCategoryOptions={subCategoryOptions}
      selectedSubCategoryId={selectedSubCategoryId}
      onSubCategoryChange={handleSubCategoryChange}
      accountOptions={accountOptions}
      selectedAccountId={effectiveAccountId}
      onAccountChange={handleAccountChange}
      ownerOptions={ownerOptions}
      selectedOwnerId={effectiveOwnerId}
      onOwnerChange={handleOwnerChange}
      activeFilterCount={mobileActiveFilterCount}
      shownCount={filteredExpenses.length}
      totalCount={expenses.length}
      onReset={handleResetFilters}
      mobileSortKey={mobileSortKey}
      onSortChange={(v) => handleSortChange(v as typeof mobileSortKey)}
      sortOptions={[
        { value: 'date-desc', label: 'Più recente', shortLabel: 'Recente' },
        { value: 'date-asc', label: 'Meno recente', shortLabel: 'Meno rec.' },
        { value: 'amount-desc', label: 'Importo maggiore', shortLabel: '€ decr.' },
        { value: 'amount-asc', label: 'Importo minore', shortLabel: '€ cresc.' },
        { value: 'category-asc', label: 'Categoria A→Z', shortLabel: 'Cat. A→Z' },
      ]}
    />
  );

  // The desktop toolbar of the Movimenti tile: the filters that narrow the list, the view
  // switch and the export. Below `desktop:` the same filters live in MobileFiltersDrawer.
  const movimentiToolbar = (
    <div className="flex flex-wrap items-center gap-2">
      {/* Ricerca testo */}
      <div className="relative min-w-[160px] flex-1">
        <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2" />
        <Input
          value={searchQuery}
          onChange={(e) => handleSearchChange(e.target.value)}
          placeholder="Cerca note, categorie, importo..."
          className="h-9 rounded-full pr-8 pl-8 text-sm"
          aria-label="Cerca nelle note, categoria, sottocategoria o importo"
        />
        {searchQuery && (
          <button
            onClick={() => handleSearchChange('')}
            className="text-muted-foreground hover:text-foreground absolute top-1/2 right-2.5 -translate-y-1/2 transition-colors"
            aria-label="Cancella ricerca"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Categorie */}
      <div className="min-w-[180px] flex-1">
        <MultiSelect
          key={filterEpoch}
          options={categoryMultiSelectOptions}
          defaultValue={multiSelectValue}
          onValueChange={handleSelectCategories}
          placeholder="Tutte le categorie"
          searchable
          hideSelectAll
          singleLine
          maxCount={2}
          className="w-full rounded-full"
          popoverClassName="w-[280px] desktop:w-[320px]"
          resetOnDefaultValueChange={false}
        />
      </div>

      {/* Sottocategoria — only when a single category is selected */}
      {soloSelectedCategory && subCategoryOptions.length > 0 && (
        <div className="w-[160px] shrink-0">
          <Select value={selectedSubCategoryId} onValueChange={handleSubCategoryChange}>
            <SelectTrigger id="filter-subcategory" aria-label="Filtra per sottocategoria" className="w-full rounded-full">
              <SelectValue placeholder="Tutte" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tutte</SelectItem>
              {subCategoryOptions.map((sub) => (
                <SelectItem key={sub.id} value={sub.id}>
                  {sub.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Conto corrente — only shown when 2+ accounts appear in the period */}
      {accountOptions.length >= 2 && (
        <div className="w-[160px] shrink-0">
          <Select value={effectiveAccountId} onValueChange={handleAccountChange}>
            <SelectTrigger id="filter-account" aria-label="Filtra per conto corrente" className="w-full rounded-full">
              <SelectValue placeholder="Tutti i conti" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tutti i conti</SelectItem>
              {accountOptions.map((acc) => (
                <SelectItem key={acc.id} value={acc.id}>
                  {acc.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Intestatario — only with Divisione on (the options are empty otherwise) */}
      {ownerOptions.length > 0 && (
        <div className="w-[160px] shrink-0">
          <Select value={effectiveOwnerId} onValueChange={handleOwnerChange}>
            <SelectTrigger id="filter-owner" aria-label="Filtra per intestatario" className="w-full rounded-full">
              <SelectValue placeholder="Tutti" />
            </SelectTrigger>
            <SelectContent>
              {ownerOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Ordina — feed only; the table sorts via its own column headers. */}
      {desktopListView === 'feed' && (
        <div className="w-[150px] shrink-0">
          <Select value={mobileSortKey} onValueChange={(v) => handleSortChange(v as typeof mobileSortKey)}>
            <SelectTrigger aria-label="Ordina movimenti" className="w-full rounded-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="date-desc">Più recente</SelectItem>
              <SelectItem value="date-asc">Meno recente</SelectItem>
              <SelectItem value="amount-desc">Importo maggiore</SelectItem>
              <SelectItem value="amount-asc">Importo minore</SelectItem>
              <SelectItem value="category-asc">Categoria A→Z</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Ripristina — only when filters are active */}
      {hasActiveFilters && (
        <Button
          variant="ghost"
          size="sm"
          onClick={handleResetFilters}
          className="text-muted-foreground hover:text-foreground h-9 shrink-0 gap-1.5 px-2.5"
        >
          <X className="h-3.5 w-3.5" />
          Ripristina
        </Button>
      )}

      <div className="ml-auto flex shrink-0 items-center gap-2">
        {/* Feed (default, shared with mobile) vs the dense table for power users. */}
        <SegmentedPill
          size="sm"
          layoutId="movimenti-list-view"
          ariaLabel="Vista elenco movimenti"
          options={[
            { value: 'feed', label: 'Feed' },
            { value: 'table', label: 'Tabella' },
          ]}
          value={desktopListView}
          onChange={changeListView}
        />
        <Button
          variant="outline"
          size="icon"
          onClick={handleExportCSV}
          disabled={filteredExpenses.length === 0}
          aria-label="Esporta voci come CSV"
          title="Esporta CSV"
          className="text-muted-foreground hover:text-foreground h-8 w-8 rounded-full"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );

  return (
    // In portrait below 1440 the bottom nav's «+» floats above the pill (2026-10-23): `main` reserves
    // room for the pill alone, so the tab adds the «+»'s height and the end of the list clears it.
    <div className="space-y-4 max-desktop:portrait:pb-16">
      {/* The stage: the verdict over the grid; on a tablet in landscape the answer on the left
          (verdict and THE tile) and the index on the right (lib/utils/tabletComposition.ts). */}
      <div className={STAGE_WRAPPER_CLASS}>
      <div ref={stageRef} className={STAGE_CLASS}>
      {periodRows}

      {/* ── Tile grid: ONE sequence, the DOM order is the reading order at every width
          (The First-Screen Rule) — THE tile, «Il resto della pagina», then the rows (inside the index) ── */}
      <div className={COMPACT_GRID_WRAPPER_CLASS}>
      <div className={COMPACT_GRID_CLASS} data-testid="tracciamento-grid">
        {/* THE tile (D-CF17): «Andamento del mese» with a month, «Entrate, spese e risparmio» otherwise. At 1440
            (D-CF16, D-TL21) row 1 is Andamento 6 + the mosaic 6, row 2 Entrate spese e risparmio 12, row 3
            Movimenti 12; the DOM keeps the phone's order and the grid places each cell. */}
        {andamentoLeads && trend && trendReading ? (
          <div data-stage="lead" className={cn(TILE_CELL_CLASS, LEAD_CELL_CLASS, 'desktop:col-span-6 desktop:col-start-1 desktop:row-start-1')}>
            {trendMonths.settled ? (
            <AndamentoTile
              id={TRACKING_SECTION_IDS.andamento}
              trend={trend}
              chosen={trendChosen}
              onChoose={chooseTrend}
              view={trendView}
              onViewChange={chooseTrendView}
              reading={describeSpendingTrend(trendReading)}
              monthsReading={trend.monthsComparison ? describeMonthsComparison(trend.monthsComparison) : null}
              cap={trendReading.cap}
              monthChoice={trendMonthChoice}
            />
            ) : (
              // The mean waits for the chosen months: its figures never change under the reader's eyes.
              <div className={cn(TILE_SURFACE_CLASS, 'min-h-[393px] max-sm:min-h-[480px] flex-1 p-5')} role="status" aria-label="Caricamento di Andamento del mese">
                <Skeleton className="mb-3 h-2.5 w-24" />
                <Skeleton className="h-[13px] w-4/5" />
              </div>
            )}
          </div>
        ) : (
          <div data-stage="lead" className={cn(TILE_CELL_CLASS, LEAD_CELL_CLASS, LAYOUT.periodo)}>
          {flowsTile}
          </div>
        )}

        <RowAnswers value={rowAnswers}>
        <div className={INDEX_CLASS}>
        <PageRest key={active ? 'attiva' : 'inattiva'} sections={sections} className={REST_CELL_CLASS} />

        <div className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(TRACKING_SECTION_IDS.spese), LAYOUT.spese)}>
          <MosaicoTile
            id={TRACKING_SECTION_IDS.spese}
            root={rootMosaic}
            view={viewMosaic}
            reading={describeBudgetMosaic(viewMosaic)}
            aside={describeMosaicHead(viewMosaic)}
            rows={budgetRows}
            subRows={subRowsOf}
            annual={annualCells}
            quota={annualQuota}
            quotaChosenIsToday={quotaChosenIsToday}
            annualLabel={annualYear !== null ? `${annualYear}, da gennaio` : ''}
            excludedLine={mosaicNotes || null}
            invite={nothingSet ? 'Imposta un tetto per vedere quanto puoi ancora spendere.' : null}
            typePill={
              rootMosaic.typeBudgets.length > 0 && !effectiveDrill
                ? {
                    options: [{ value: 'all', label: 'Tutte' }, ...rootMosaic.typeBudgets.map((t) => ({ value: t.type, label: typeFrameLabel(t.type).replace(/^Spese /, '').replace(/^./, (c) => c.toUpperCase()) }))],
                    value: effectiveType ?? 'all',
                    onChange: (value) => setMosaicType(value === 'all' ? null : (value as SpendingType)),
                  }
                : null
            }
            drill={
              drilledCategory
                ? { back: effectiveType ? typeFrameLabel(effectiveType) : 'Tetto', label: drilledCategory.name, onBack: leaveMosaicDrill }
                : null
            }
            selectedKey={mosaicSelectedKey}
            selectedCategoryId={mosaicFilterCategory}
            selectedSubId={mosaicFilterSub}
            onSelectCell={handleMosaicCell}
            onSelectCategory={(id) => {
              const drillable = mosaicSpending.categories.find((c) => c.id === id)?.subs.some((x) => x.id !== NO_SUBCATEGORY_ID) ?? false;
              if (!drillable) return selectMosaicCategory(id, false);
              setCategoryFilter(mosaicFilterCategory === id ? null : id);
            }}
            onSelectSub={selectMosaicSub}
            onClearFilter={clearMosaicFilter}
            filterLabel={mosaicFilterLabel}
            onEdit={() => {
              setOpenedFromReminder(false);
              setBudgetWindowOpen(true);
            }}
            editReady={budgetConfigRead}
            editRef={budgetWindowOpenerRef}
            editDisabledReason={isDemo ? 'Modifica — non disponibile in modalità demo' : null}
            collapse={sections.collapse(TRACKING_SECTION_IDS.spese)}
            asideWhenClosed={closedAside(TRACKING_SECTION_IDS.spese, TRACKING_CLOSED_ASIDES.spese)}
          />
        </div>

        {andamentoLeads && (
          <div className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(TRACKING_SECTION_IDS.periodo), LAYOUT.periodo)}>
          {flowsTile}
          </div>
        )}

        {hasCommitments && reminders && (
          <div className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(TRACKING_SECTION_IDS.impegni), COMMITMENTS_CELL_CLASS)}>
          <div className={cn(TILE_CELL_CLASS, 'flex-1')}>
          <ImpegniTile
            id={TRACKING_SECTION_IDS.impegni}
            rows={commitments}
            todayIso={reminders.todayIso}
            categoryIcons={reminderCategoryIcons}
            accountNames={accountNames}
            disabled={isDemo}
            onOpenExpense={handleEditExpense}
            collapse={sections.collapse(TRACKING_SECTION_IDS.impegni)}
            asideWhenClosed={closedAside(TRACKING_SECTION_IDS.impegni, '')}
          />
          </div>
          </div>
        )}

        <div className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(TRACKING_SECTION_IDS.movimenti), hasCommitments ? MOVIMENTI_AFTER_COMMITMENTS_CLASS : LAYOUT.movimenti)}>
          <div className={cn(TILE_CELL_CLASS, 'flex-1')}>
          <MovimentiTile
            aside={describeMovementsCount(filteredExpenses.length, expenses.length)}
            reading={(mosaicFilterLabel ? describeFilteredMovements(mosaicFilterLabel, filteredExpenses, period, now) : null) ?? describeMovements(movementsSummary)}
            toolbar={movimentiToolbar}
            mobileToolbar={mobileToolbar}
            collapse={sections.collapse(TRACKING_SECTION_IDS.movimenti)}
            asideWhenClosed={narrativeToText(describeMovementsCount(filteredExpenses.length, expenses.length))}
          >
            {mosaicFilterLabel && (
              <div className="mb-2 flex desktop:hidden">
                <button
                  type="button"
                  onClick={clearMosaicFilter}
                  aria-label={`Togli il filtro ${mosaicFilterLabel}`}
                  className="inline-flex h-11 items-center gap-1.5 rounded-full border border-border bg-muted/60 px-3 text-xs font-medium text-foreground"
                >
                  {mosaicFilterLabel}
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
            {desktopListView === 'feed' ? (
              feed
            ) : (
              <>
                {/* The table is a desktop view: below `desktop:` the switch is not offered, so the feed renders. */}
                <div className="hidden desktop:block">
                  <ExpenseTable
                    expenses={filteredExpenses}
                    now={now}
                    onEdit={handleEditExpense}
                    onRefresh={onRefresh}
                    isDemo={isDemo}
                    hasActiveFilters={hasActiveFilters}
                    categories={categories}
                    memberNames={memberNames}
                    accountNames={accountNames}
                    upcomingGroup={period.kind === 'month'}
                  />
                </div>
                <div className="desktop:hidden">{feed}</div>
              </>
            )}
          </MovimentiTile>
          </div>
        </div>

        <div className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(TRACKING_SECTION_IDS.entrate), LAYOUT.entrate)}>
          <CategoryTile
            eyebrow="Entrate per categoria"
            total={incomeRanking.total}
            categories={incomeRanking.rows}
            reading={describeCategoryShare(incomeRanking, 'income')}
            color="var(--flow-in)"
            emptyCopy="Nessuna entrata registrata nel periodo."
            labelClassName="min-w-[72px]"
            footer={analisiLink}
            iconOf={incomeSources.iconOf}
            activeCategoryKey={mosaicFilterCategory}
            onSelectCategory={(row) => selectIncomeCategory(row.categoryKey)}
            collapse={sections.collapse(TRACKING_SECTION_IDS.entrate)}
            asideWhenClosed={closedAside(TRACKING_SECTION_IDS.entrate, TRACKING_CLOSED_ASIDES.entrate)}
          />
        </div>
        </div>
        </RowAnswers>
      </div>
      </div>
      </div>
      </div>

      {dialogs}
    </div>
  );
}
