'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { NarrativeSegments, NarrativeText } from '@/components/ui/narrative-text';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { TILE_EYEBROW_CLASS } from '@/components/ui/tile';
import { AlertThresholds } from '@/components/cashflow/budget/AlertThresholds';
import { BudgetVoiceList, TEXT_ACTION_CLASS, type VoiceRow } from '@/components/cashflow/budget/BudgetVoiceList';
import { IncomeTargets } from '@/components/cashflow/budget/IncomeTargets';
import { PlanAmountField } from '@/components/cashflow/budget/PlanAmountField';
import { PlanBarChart } from '@/components/cashflow/budget/PlanBarChart';
import { PlanDisclosure } from '@/components/cashflow/budget/PlanDisclosure';
import { PlanLedger } from '@/components/cashflow/budget/PlanLedger';
import { useElementWidth } from '@/lib/hooks/useElementWidth';
import { useJudgedExpenses } from '@/lib/hooks/useJudgedExpenses';
import { mergeRowsById } from '@/lib/utils/judgedMonth';
import { useMediaQuery } from '@/lib/hooks/useMediaQuery';
import { queryKeys } from '@/lib/query/queryKeys';
import { readExpenseTotalsYear } from '@/lib/services/expenseTotalsClient';
import { budgetRowLabel, listBudgetChoices, type BudgetChoice } from '@/lib/utils/budgetDraft';
import {
  UNCATEGORIZED_ID,
  addPromisedAmount,
  buildPlanCategories,
  computeBudgetPlan,
  createPlanReader,
  fitVariableBudgets,
  forecastAmount,
  incomeOfYear,
  isValidSavings,
  outsideBudget,
  proposeIncome,
  proposePeriod,
  savingsInEuro,
  upsertYearPlan,
  type PlanCategory,
  type VoiceForecast,
  type YearPlanDraft,
} from '@/lib/utils/budgetPlan';
import {
  draftsOf,
  findDraft,
  itemsOf,
  restartAmounts,
  sameBudgets,
  savingsRule,
  writeAmount,
  writeAmounts,
  writePeriod,
  type BudgetDraft,
  type DraftVoice,
} from '@/lib/utils/budgetPlanDraft';
import {
  describeAlerts,
  describeAverageWindow,
  describeForecastGap,
  describeIncomeTargets,
  describeJanuaryReview,
  describePlanOpening,
  describeReplaced,
  describeVoiceNote,
} from '@/lib/utils/budgetPlanNarrative';
import {
  describeAnnualShare,
  describeCeilingExcess,
  describeFitAnnouncement,
  describeFitShortfall,
  describeMonthlyOverCeiling,
  describePlanVerdict,
} from '@/lib/utils/budgetNarrative';
import { describeModalStatus, describeWriteError, type ModalStatus } from '@/lib/utils/dialogNarrative';
import { getItalyMonthYear } from '@/lib/utils/dateHelpers';
import { planWindow } from '@/lib/utils/expenseWindows';
import { cachedFormatCurrencyEUR, formatNumberIt } from '@/lib/utils/formatters';
import { EURO, isEmptyDraft, isUnreadable, readableValue, rereadDraft, seedDraft, type NumberDraft } from '@/lib/utils/numberInput';
import type { BudgetItem, BudgetYearPlan } from '@/types/budget';
import type { ExpenseCategory } from '@/types/expenses';
import { cn } from '@/lib/utils';

/** The whole configuration the window edits as a draft — and hands back on «Salva». */
export interface BudgetWindowValues {
  items: BudgetItem[];
  overallMonthlyAmount: number | undefined;
  alertsEnabled: boolean;
  alertThresholds: number[];
  /** Every year's plan, the ones the window does not show included: the document is replaced. */
  yearPlans: Record<string, BudgetYearPlan> | undefined;
}

export interface BudgetPlanDialogProps {
  open: boolean;
  onClose: () => void;
  /** The control that opened the window: the focus returns to it (Safari does not focus a clicked button). */
  returnFocusTo: React.RefObject<HTMLElement | null>;
  categories: ExpenseCategory[];
  /** Whose history the averages are read from; null before the account resolves. */
  ownerId: string | null;
  /** The tab's clock: the planned year and its 12 closed months. */
  now: Date;
  /** The day of the account's first row: the months the averages are on. */
  oldest: Date | null;
  saved: BudgetWindowValues;
  isDemo: boolean;
  /** Writes the configuration; the window closes when it resolves and stays open, draft included, when it rejects. */
  onSave: (values: BudgetWindowValues) => Promise<void>;
}

const euro = (value: number) => cachedFormatCurrencyEUR(value, true);
const whole = (value: number) => formatNumberIt(Math.abs(value), 0);
const sameThresholds = (a: number[], b: number[]) => a.length === b.length && a.every((t, i) => t === b[i]);

const TYPE_CHIP: Partial<Record<ExpenseCategory['type'], string>> = { fixed: 'fisso', variable: 'variabile', debt: 'debito' };
const PLAN_BODY_ID = 'budget-plan-body';
/** Layout follows the WINDOW's width (§ 6.2: 640 and 880px), read on its body, 48px narrower. */
const TABLE_BODY_WIDTH = 880 - 48;
const TABLET_BODY_WIDTH = 640 - 48;

const categoryVoice = (category: Pick<ExpenseCategory, 'id' | 'name'>): DraftVoice => ({
  kind: 'expense',
  scope: 'category',
  categoryId: category.id,
  categoryName: category.name,
});

const voiceKey = (voice: DraftVoice) => [voice.scope, voice.expenseType, voice.categoryId, voice.subCategoryId].join(':');

interface IncomeDraft {
  source: BudgetYearPlan['incomeSource'];
  /** What is typed with «A mano». */
  field: NumberDraft;
  /** The figure saved from the history; null = today's proposal. */
  saved: { income: number; proposedAt: Date } | null;
}

/** What «Adatta le variabili» or «Riparti dalle previsioni» replaced, until something else is written. */
interface Rewrite {
  kind: 'fit' | 'restart';
  before: BudgetDraft[];
  count: number;
}

/**
 * «Piano dei budget · {year}» (PB2, doc/pianificazione-budget/README.md § 6; it replaces «Tetto e
 * budget»): the savings one wants lead, what is left of the income is what can be spent, and every
 * spending category stands beside its average and its forecast. ONE window to plan the year and to
 * correct it later. Everything typed is a local draft: «Salva» writes it, the window closes only once the
 * write went through (D-PB24). Every figure comes from `budgetPlan.ts`, every sentence from the narrative
 * modules.
 *
 * Mounted only while open and once the configuration has been read: the draft is born from the saved
 * values, and one born empty would erase the document.
 */
export function BudgetPlanDialog({ open, onClose, returnFocusTo, categories, ownerId, now, oldest, saved, isDemo, onSave }: BudgetPlanDialogProps) {
  const [bodyRef, bodyWidth] = useElementWidth();
  const savingsRef = useRef<HTMLInputElement | null>(null);
  const phoneViewport = useMediaQuery('(max-width: 639px)');
  const sheet = useMediaQuery('(max-width: 768px)');
  const layout = bodyWidth === null ? (phoneViewport ? 'phone' : 'table') : bodyWidth >= TABLE_BODY_WIDTH ? 'table' : bodyWidth >= TABLET_BODY_WIDTH ? 'tablet' : 'phone';
  const phone = layout === 'phone';

  // ─── The history ────────────────────────────────────────────────────────────

  const window = useMemo(() => planWindow(now), [now]);
  // With the rows set aside in those months and paid after the window: one history, whole or not read (impegni-da-pagare § 9.4).
  const { rows: windowRows, setAside: setAsideRows, windowQuery: history, setAsideQuery: setAside } = useJudgedExpenses(ownerId ?? undefined, window);
  const lastYearNumber = getItalyMonthYear(now).year - 1;
  const { data: lastYearIncome = null } = useQuery({
    queryKey: queryKeys.expenses.yearIncome(ownerId ?? '', lastYearNumber),
    queryFn: async () => incomeOfYear(await readExpenseTotalsYear(ownerId as string, lastYearNumber)),
    enabled: !!ownerId,
  });
  const rows = useMemo(() => (windowRows && setAsideRows ? mergeRowsById(windowRows, setAsideRows) : undefined), [windowRows, setAsideRows]);
  const readAgain = () => {
    if (history.isError) void history.refetch();
    if (setAside.isError) void setAside.refetch();
  };
  const context = useMemo(() => ({ rows: rows ?? [], now, oldest }), [rows, now, oldest]);
  const reader = useMemo(() => createPlanReader(context), [context]);
  const { year, remaining, months } = reader;
  const proposal = useMemo(() => proposeIncome(context), [context]);
  const outside = useMemo(() => outsideBudget(context), [context]);
  // Every spending category with its forecast, read once: the budgets of the draft are laid on it below.
  const forecasts = useMemo(() => {
    const all = categories.map(
      (c): BudgetItem => ({ id: c.id, kind: 'expense', scope: 'category', categoryId: c.id, amount: 0, period: 'monthly', order: 0 }),
    );
    return buildPlanCategories(categories, all, context);
  }, [categories, context]);

  // ─── The draft ──────────────────────────────────────────────────────────────

  const savedPlan = saved.yearPlans?.[String(year)];
  const [drafts, setDrafts] = useState<BudgetDraft[]>(() => draftsOf(saved.items));
  const [ceilingField, setCeilingField] = useState(() => seedDraft(saved.overallMonthlyAmount, EURO));
  const [alertsEnabled, setAlertsEnabled] = useState(saved.alertsEnabled);
  const [thresholds, setThresholds] = useState<number[]>(saved.alertThresholds);
  const savedFromHistory =
    savedPlan?.incomeSource === 'history' ? { income: savedPlan.income, proposedAt: savedPlan.incomeProposedAt ?? savedPlan.savedAt } : null;
  const [incomeDraft, setIncomeDraft] = useState<IncomeDraft>(() => ({
    source: savedPlan?.incomeSource ?? 'history',
    field: seedDraft(savedPlan?.incomeSource === 'manual' ? savedPlan.income : null, EURO),
    saved: savedFromHistory,
  }));
  const [savingsMode, setSavingsMode] = useState<BudgetYearPlan['savingsMode']>(savedPlan?.savingsMode ?? 'amount');
  const [savingsField, setSavingsField] = useState(() => seedDraft(savedPlan?.savingsValue, savingsRule(savedPlan?.savingsMode ?? 'amount')));
  const [savingsBefore, setSavingsBefore] = useState<{ mode: BudgetYearPlan['savingsMode']; field: NumberDraft } | null>(null);

  const [rewrite, setRewrite] = useState<Rewrite | null>(null);
  const [shortfall, setShortfall] = useState<number | null>(null);
  // Voices brought in by «Aggiungi un budget»: a row stays while its field is still empty.
  const [added, setAdded] = useState<DraftVoice[]>([]);
  const [adding, setAdding] = useState(false);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(
    () => new Set(saved.items.flatMap((i) => (i.kind === 'expense' && i.scope === 'subcategory' && i.categoryId ? [i.categoryId] : []))),
  );
  const [announcement, setAnnouncement] = useState('');
  const [status, setStatus] = useState<ModalStatus>({ phase: 'idle' });
  /** «Salva» met a figure it cannot read: the fields say so until something is written. */
  const [refused, setRefused] = useState(false);

  /** Anything written ends the undo of a rewrite, and an old refusal. */
  const touch = () => {
    setRewrite(null);
    setShortfall(null);
    setRefused(false);
    if (status.phase === 'error') setStatus({ phase: 'idle' });
  };
  const editDrafts = (next: BudgetDraft[]) => {
    touch();
    setDrafts(next);
  };

  const items = useMemo(() => itemsOf(drafts), [drafts]);
  const ceiling = readableValue(ceilingField) ?? undefined;

  // The income: the saved figure, today's proposal in whole euros (as printed), or what is typed.
  const incomeSource = incomeDraft.source === 'history' && !incomeDraft.saved && !proposal ? 'manual' : incomeDraft.source;
  const income = incomeSource === 'manual' ? readableValue(incomeDraft.field) : (incomeDraft.saved?.income ?? Math.round(proposal!.income));
  const incomeInvalid = incomeSource === 'manual' && isUnreadable(incomeDraft.field);

  const savingsValue = readableValue(savingsField);
  const savingsEmpty = isEmptyDraft(savingsField);
  const savingsInvalid = !savingsEmpty && (savingsValue === null || !isValidSavings(savingsMode, savingsValue));
  const savings =
    savingsEmpty || savingsInvalid || savingsValue === null || (savingsMode === 'percent' && income === null)
      ? null
      : savingsInEuro(income ?? 0, savingsMode, savingsValue);
  // A percentage of an income still to write is not a missing savings: the plan asks for the income.
  const savingsForPlan = savings ?? (!savingsEmpty && !savingsInvalid ? 0 : null);

  const lines = useMemo(
    (): PlanCategory[] =>
      forecasts.map((line) => ({
        ...line,
        budget: items.find((i) => i.kind === 'expense' && i.scope === 'category' && i.categoryId === line.categoryId) ?? null,
      })),
    [forecasts, items],
  );
  // Only the categories enter the account of the plan: a type or a subcategory does not blank it.
  const unread = drafts.some(({ item, field }) => item.kind === 'expense' && item.scope === 'category' && isUnreadable(field));
  const plan = useMemo(
    () => computeBudgetPlan({ lines, remaining, income, savings: savingsForPlan, outside, ceiling, unread }),
    [lines, remaining, income, savingsForPlan, outside, ceiling, unread],
  );
  const verdict = describePlanVerdict(plan);

  // ─── What «Salva» writes ────────────────────────────────────────────────────

  const yearPlanDraft = (instant: Date): YearPlanDraft => ({
    income,
    incomeSource,
    savingsMode,
    savingsValue: savingsInvalid ? null : savingsValue,
    incomeProposedAt: incomeSource === 'history' ? (incomeDraft.saved?.proposedAt ?? instant) : undefined,
  });
  const hasPlan = income !== null && !savingsEmpty;
  const planUnchanged = savedPlan
    ? hasPlan &&
      savedPlan.income === income &&
      savedPlan.incomeSource === incomeSource &&
      savedPlan.savingsMode === savingsMode &&
      savedPlan.savingsValue === savingsValue &&
      (incomeSource === 'manual' || incomeDraft.saved !== null)
    : !hasPlan;
  const unchanged =
    planUnchanged &&
    ceiling === saved.overallMonthlyAmount &&
    alertsEnabled === saved.alertsEnabled &&
    sameThresholds(thresholds, saved.alertThresholds) &&
    sameBudgets(items, saved.items);
  const invalid = savingsInvalid || incomeInvalid || isUnreadable(ceilingField) || drafts.some((draft) => isUnreadable(draft.field));
  const ready = rows !== undefined;
  const saving = status.phase === 'submitting';
  // With a figure it cannot read «Salva» stays on: pressed, it writes nothing and goes to that field.
  const canSave = ready && !isDemo && (invalid || !unchanged) && !saving;

  const unreadTarget = drafts.some((draft) => draft.item.kind === 'income' && isUnreadable(draft.field));
  const revealUnread = () => {
    setRefused(true);
    // A subcategory in a closed row is not on screen: its category opens.
    const hidden = drafts.flatMap(({ item, field }) => (item.scope === 'subcategory' && item.categoryId && isUnreadable(field) ? [item.categoryId] : []));
    setExpanded((current) => new Set([...current, ...hidden]));
    requestAnimationFrame(() => document.getElementById(PLAN_BODY_ID)?.querySelector<HTMLElement>('input[aria-invalid="true"]')?.focus());
  };

  const handleSave = async () => {
    if (!canSave) return;
    if (invalid) {
      revealUnread();
      return;
    }
    setStatus({ phase: 'submitting' });
    const instant = new Date();
    try {
      await onSave({
        items,
        overallMonthlyAmount: ceiling,
        alertsEnabled,
        alertThresholds: thresholds,
        yearPlans: upsertYearPlan(saved.yearPlans, year, yearPlanDraft(instant), instant),
      });
    } catch (error) {
      setStatus({ phase: 'error', message: describeWriteError(error) });
      return;
    }
    onClose();
  };

  // The first question of the window is the savings: with a mouse the empty field takes the focus.
  const asksSavings = ready && !savedPlan && !sheet;
  useEffect(() => {
    if (!asksSavings) return;
    const frame = requestAnimationFrame(() => savingsRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [asksSavings]);

  // ─── The rows ───────────────────────────────────────────────────────────────

  const buildRow = (
    voice: DraftVoice | null,
    names: { key: string; name: string; fullName: string; chip: string | null; indented?: boolean; expanded?: boolean },
    forecast: VoiceForecast,
  ): VoiceRow => {
    const draft = voice ? findDraft(drafts, voice) : null;
    const budget = draft && !isEmptyDraft(draft.field) ? draft.item : null;
    const proposed = proposePeriod(forecast);
    const period = draft?.item.period ?? proposed;
    // The row keeps its last good figure, but nothing is said from it while the field cannot be read.
    const readable = budget && !isUnreadable(draft!.field) ? budget : null;
    return {
      ...names,
      voice,
      indented: names.indented ?? false,
      forecast,
      spent: remaining < 12 ? forecast.spentInClosedMonths : forecast.total,
      note: describeVoiceNote(forecast, remaining, voice && !budget ? proposed : null, readable),
      replaced: describeReplaced(forecast.replaced),
      draft,
      period,
      proposal: voice && !budget ? forecastAmount(forecast, period, remaining) : null,
      withPromised: voice ? addPromisedAmount(forecast, period, remaining, readable?.amount ?? null) : null,
      gap: describeForecastGap(forecast, readable, remaining),
    };
  };

  const addedKeys = new Set(added.map(voiceKey));
  const savedCategoryIds = new Set(saved.items.flatMap((i) => (i.kind === 'expense' && i.scope === 'category' && i.categoryId ? [i.categoryId] : [])));
  const isListed = (line: PlanCategory) =>
    line.budget !== null ||
    line.forecast.total > 0 ||
    line.forecast.forecast > 0 ||
    savedCategoryIds.has(line.categoryId) ||
    expanded.has(line.categoryId) ||
    addedKeys.has(voiceKey({ kind: 'expense', scope: 'category', categoryId: line.categoryId }));

  const voiceRows: VoiceRow[] = [];
  const typeVoices: DraftVoice[] = [
    ...saved.items.filter((i) => i.kind === 'expense' && i.scope === 'type').map((i): DraftVoice => ({ kind: 'expense', scope: 'type', expenseType: i.expenseType })),
    ...added.filter((voice) => voice.scope === 'type'),
  ];
  for (const voice of typeVoices) {
    const name = budgetRowLabel({ ...voice, id: '', amount: 0, period: 'monthly', order: 0 });
    voiceRows.push(buildRow(voice, { key: voiceKey(voice), name, fullName: name, chip: 'tipo' }, reader.forecast(voice)));
  }
  for (const line of lines.filter(isListed)) {
    const category = categories.find((c) => c.id === line.categoryId);
    if (!category || line.categoryId === UNCATEGORIZED_ID) {
      voiceRows.push(buildRow(null, { key: line.categoryId, name: line.name, fullName: line.name, chip: null }, line.forecast));
      continue;
    }
    const isExpanded = expanded.has(category.id);
    voiceRows.push(
      buildRow(
        categoryVoice(category),
        {
          key: category.id,
          name: category.name,
          fullName: category.name,
          chip: TYPE_CHIP[category.type] ?? null,
          expanded: category.subCategories.length > 0 ? isExpanded : undefined,
        },
        line.forecast,
      ),
    );
    if (!isExpanded) continue;
    for (const sub of category.subCategories) {
      const voice: DraftVoice = { ...categoryVoice(category), scope: 'subcategory', subCategoryId: sub.id, subCategoryName: sub.name };
      voiceRows.push(
        buildRow(voice, { key: voiceKey(voice), name: sub.name, fullName: `${category.name} › ${sub.name}`, chip: null, indented: true }, reader.forecast(voice)),
      );
    }
  }

  // What the list does not show yet: the types, and the categories with neither spending nor a budget.
  const shown = new Set([...typeVoices.map(voiceKey), ...lines.filter(isListed).map((line) => voiceKey({ kind: 'expense', scope: 'category', categoryId: line.categoryId }))]);
  const choices = listBudgetChoices('monthly', categories, items).filter(
    (choice) => choice.scope !== 'subcategory' && !shown.has(voiceKey({ kind: 'expense', scope: choice.scope, expenseType: choice.expenseType, categoryId: choice.categoryId })),
  );
  const addVoice = (choice: BudgetChoice) => {
    setAdded((current) => [
      ...current,
      { kind: 'expense', scope: choice.scope, expenseType: choice.expenseType, categoryId: choice.categoryId, categoryName: choice.categoryName },
    ]);
    setAdding(false);
  };

  // ─── The two rewrites ───────────────────────────────────────────────────────

  const replaceAmounts = (kind: Rewrite['kind'], amounts: Record<string, number>) => {
    const count = Object.keys(amounts).length;
    setShortfall(null);
    setRewrite({ kind, before: drafts, count });
    setDrafts(writeAmounts(drafts, amounts));
    setAnnouncement(kind === 'fit' ? describeFitAnnouncement(count) : 'Budget riportati alle previsioni.');
  };
  const fit = () => {
    if (plan.over === null) return;
    const result = fitVariableBudgets(lines, plan.over, remaining);
    if (result.status === 'insufficient') setShortfall(result.missing);
    else replaceAmounts('fit', result.amounts);
  };
  const undoRewrite = () => {
    if (!rewrite) return;
    setDrafts(rewrite.before);
    setRewrite(null);
    setAnnouncement(rewrite.kind === 'fit' ? 'Riduzione annullata.' : 'Cifre di prima rimesse.');
  };
  const restart = restartAmounts(lines, remaining);

  // ─── The fields of the ledger ───────────────────────────────────────────────

  const changeIncomeSource = (source: BudgetYearPlan['incomeSource']) => {
    touch();
    if (source === 'manual') setIncomeDraft((current) => ({ ...current, source, field: seedDraft(income, EURO) }));
    else setIncomeDraft((current) => ({ ...current, source, saved: savedFromHistory }));
  };
  // € ↔ %: the same savings in the other unit, and going back untouched restores what was written.
  const changeSavingsMode = (mode: BudgetYearPlan['savingsMode']) => {
    touch();
    setSavingsMode(mode);
    if (savingsBefore && savingsBefore.mode === mode && !savingsField.edited) {
      setSavingsField(savingsBefore.field);
      setSavingsBefore(null);
      return;
    }
    // Nothing to convert: the text stays, and is read again as what the pill now says it is.
    if (savingsValue === null || !income) {
      setSavingsField(rereadDraft(savingsField, savingsRule(mode)));
      return;
    }
    const converted =
      mode === 'percent' ? Math.round((savingsValue / income) * 1000) / 10 : Math.round((income * savingsValue) / 100);
    setSavingsBefore({ mode: savingsMode, field: savingsField });
    setSavingsField(seedDraft(converted, savingsRule(mode)));
  };

  // ─── Render ─────────────────────────────────────────────────────────────────

  // On a phone the opening scrolls away with the body: the header stays, and the rows need its height.
  const reading =
    phoneViewport && status.phase === 'idle'
      ? null
      : describeModalStatus(status, { idle: [{ text: describePlanOpening(now, false, !!savedPlan) }], submitting: 'Salvataggio…' });

  const ceilingControl = (
    <div className="flex flex-wrap items-center gap-x-2 text-[12.5px] text-muted-foreground">
      <label htmlFor="overall-budget">Tetto del mese</label>
      <PlanAmountField
        id="overall-budget"
        className="h-11 w-[104px] pointer-fine:h-8 sm:w-[120px]"
        inputClassName="text-foreground"
        value={ceilingField}
        onChange={(field) => {
          touch();
          setCeilingField(field);
        }}
        refused={refused}
        ariaLabel="Tetto del mese"
        placeholder="nessuno"
        bareWhenEmpty
        disabled={isDemo}
      />
      {plan.proposedCeiling !== null && (
        <span className="flex items-center gap-2 whitespace-nowrap pointer-coarse:gap-0">
          <span>
            proposto <span className="font-mono tabular-nums">{euro(plan.proposedCeiling)}</span>
          </span>
          {ceiling !== plan.proposedCeiling && (
            <button
              type="button"
              className={cn(TEXT_ACTION_CLASS, 'pointer-coarse:-mr-2 pointer-coarse:min-w-11 pointer-coarse:justify-center')}
              aria-label={`Usa ${euro(plan.proposedCeiling)} come tetto`}
              disabled={isDemo}
              onClick={() => {
                touch();
                setCeilingField(seedDraft(plan.proposedCeiling, EURO));
              }}
            >
              Usa
            </button>
          )}
        </span>
      )}
    </div>
  );
  const ceilingNotes = (plan.monthlyOverCeiling || plan.ceilingExcess !== null) && (
    <div className={cn('flex flex-col gap-1 text-[12.5px] leading-[1.45]', phone ? 'mt-2' : 'mb-3 text-right')}>
      {plan.monthlyOverCeiling && (
        <NarrativeText segments={describeMonthlyOverCeiling(plan.monthlyOverCeiling)} className="text-warning-foreground [&_span]:text-inherit" figureClassName="font-semibold" />
      )}
      {plan.ceilingExcess !== null && (
        <NarrativeText segments={describeCeilingExcess(plan.ceilingExcess)} className="text-muted-foreground" figureClassName="font-semibold" />
      )}
    </div>
  );
  const peaks = plan.annualShare && plan.status === 'ok' && (
    <NarrativeText segments={describeAnnualShare(plan.annualShare)} className="mt-2.5 text-[12.5px] leading-[1.45] text-muted-foreground" figureClassName="font-semibold" />
  );
  const fitted = rewrite?.kind === 'fit' ? rewrite : null;
  const warns = verdict.tone === 'warning';
  const verdictBox = (
    <div
      data-plan-verdict={verdict.tone}
      className={cn(
        'mt-3.5 flex gap-x-4 gap-y-2.5 rounded-xl border px-4 py-3 text-[13px] leading-[1.45]',
        phone ? 'flex-col' : 'items-center justify-between',
        warns ? 'border-warning-border bg-warning text-warning-foreground' : 'border-border',
      )}
    >
      <p className={cn(warns && '[&_span]:text-inherit')}>
        <NarrativeSegments segments={verdict.sentence} figureClassName="font-semibold" />
        {fitted && ` ${describeFitAnnouncement(fitted.count)}`}
        {shortfall !== null && (
          <>
            {' '}
            <NarrativeSegments segments={describeFitShortfall(shortfall)} figureClassName="font-semibold" />
          </>
        )}
      </p>
      {(fitted || verdict.canFit) && (
        <Button variant="outline" className="h-11 shrink-0 text-foreground pointer-fine:h-9" onClick={fitted ? undoRewrite : fit} disabled={isDemo}>
          {fitted ? 'Annulla la riduzione' : 'Adatta le variabili'}
        </Button>
      )}
    </div>
  );

  const januaryReview = describeJanuaryReview(savedPlan?.savedAt ?? null, now, months);
  const incomeTargets = items.filter((item) => item.kind === 'income').length;
  const over = plan.over !== null && Math.round(plan.over) > 0;

  return (
    <ResponsiveModal
      open={open}
      onClose={onClose}
      eyebrow="Cashflow"
      title={`Piano dei budget · ${year}`}
      reading={reading}
      width="xl"
      returnFocusTo={returnFocusTo}
      drawerCloseLabel={phoneViewport ? 'Annulla' : undefined}
      footer={
        <>
          {!phoneViewport && (
            <Button variant="outline" className="h-11 pointer-fine:h-9" onClick={onClose}>
              Annulla
            </Button>
          )}
          <Button className="h-11 pointer-fine:h-9" onClick={handleSave} disabled={!canSave}>
            {savingsEmpty ? 'Salva' : 'Salva il piano'}
          </Button>
        </>
      }
    >
      <div ref={bodyRef} id={PLAN_BODY_ID} className={cn('flex flex-col', phone ? 'gap-4' : 'gap-6')}>
        {!ready ? (
          history.isError || setAside.isError ? (
            <div className="flex flex-col items-start gap-3 text-[13px]">
              <p>Lo storico delle spese non si legge: senza, il piano non ha medie né previsioni.</p>
              <Button variant="outline" className="h-11 pointer-fine:h-9" onClick={readAgain}>
                Riprova
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-6" aria-busy="true" aria-label="Leggo lo storico">
              <Skeleton className="h-36 w-full rounded-xl" />
              <Skeleton className="h-24 w-full rounded-xl" />
              <Skeleton className="h-80 w-full rounded-xl" />
            </div>
          )
        ) : (
          <>
            {phoneViewport && <p className="text-[13px] leading-[1.45]">{describePlanOpening(now, true, !!savedPlan)}</p>}
            {januaryReview && <p className="rounded-xl border border-border bg-muted px-4 py-3 text-[13px] leading-[1.45]">{januaryReview}</p>}
            {/* z-20: a segmented pill's label is `z-10` itself and, coming later in the DOM, painted over the strip. */}
            {phone && (
              <div className="sticky -top-4 z-20 -mx-4 -mt-3 bg-card px-4 pb-1 pt-3" data-plan-strip>
                <dl className="grid grid-cols-3 divide-x divide-border rounded-xl border border-border">
                  <StripCell label="Entrate" value={income} />
                  <StripCell label="Risparmio" value={savings} />
                  <StripCell label={over ? 'Oltre' : 'Margine'} value={plan.over} warns={over} />
                </dl>
              </div>
            )}

            <section aria-label="Il piano dell'anno">
              {!phone && (
                <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-x-3">
                  <h3 className={TILE_EYEBROW_CLASS}>Il piano dell&apos;anno</h3>
                  <span className="text-[12px] text-muted-foreground">{describeAverageWindow(now, months)}</span>
                </div>
              )}
              <PlanLedger
                year={year}
                plan={plan}
                proposal={proposal}
                lastYear={lastYearIncome === null ? null : { year: lastYearNumber, income: lastYearIncome }}
                layout={layout}
                disabled={isDemo}
                refused={refused}
                income={{
                  source: incomeSource,
                  field: incomeSource === 'manual' ? incomeDraft.field : seedDraft(income ?? 0, EURO),
                  value: income,
                  proposedOn: incomeDraft.saved?.proposedAt ?? null,
                  onSource: changeIncomeSource,
                  onField: (field) => {
                    touch();
                    setIncomeDraft((current) => ({ ...current, source: 'manual', field }));
                  },
                  onRecalculate: () => {
                    touch();
                    setIncomeDraft((current) => ({ ...current, saved: null }));
                  },
                }}
                savings={{
                  mode: savingsMode,
                  field: savingsField,
                  error: savingsInvalid && !isUnreadable(savingsField) ? 'Al massimo 100%' : undefined,
                  onMode: changeSavingsMode,
                  onField: (field) => {
                    touch();
                    setSavingsField(field);
                  },
                  inputRef: savingsRef,
                }}
              />
            </section>

            <section aria-label="Come si divide la spesa">
              {phone ? (
                <>
                  {ceilingControl}
                  {ceilingNotes}
                  {peaks}
                  {verdictBox}
                </>
              ) : (
                <>
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <h3 className={TILE_EYEBROW_CLASS}>Come si divide la spesa</h3>
                    {ceilingControl}
                  </div>
                  {ceilingNotes}
                  <PlanBarChart plan={plan} />
                  {verdictBox}
                  {peaks}
                </>
              )}
            </section>

            <section aria-label="Categorie di spesa">
              <div className="flex flex-wrap items-center justify-between gap-x-3">
                <h3 className={TILE_EYEBROW_CLASS}>Categorie di spesa</h3>
                {rewrite?.kind === 'restart' ? (
                  <button type="button" className={cn(TEXT_ACTION_CLASS, 'text-[12.5px]')} onClick={undoRewrite} disabled={isDemo}>
                    Rimetti le cifre di prima
                  </button>
                ) : (
                  <button
                    type="button"
                    className={cn(TEXT_ACTION_CLASS, 'text-[12.5px]')}
                    onClick={() => replaceAmounts('restart', restart)}
                    disabled={isDemo || Object.keys(restart).length === 0}
                  >
                    Riparti dalle previsioni
                  </button>
                )}
              </div>
              <BudgetVoiceList
                rows={voiceRows}
                layout={layout}
                spentTitle={remaining < 12 ? `Speso nel ${year}` : months === 1 ? 'Ultimo mese' : `Ultimi ${months || 12} mesi`}
                forecastTitle={`Previsione ${year}`}
                disabled={isDemo}
                refused={refused}
                onAmount={(row, field) => row.voice && editDrafts(writeAmount(drafts, row.voice, row.period, field, crypto.randomUUID()))}
                onPeriod={(row, period) => row.voice && editDrafts(writePeriod(drafts, row.voice, row.period, period, crypto.randomUUID()))}
                onToggle={(row) =>
                  setExpanded((current) => {
                    const next = new Set(current);
                    if (!next.delete(row.key)) next.add(row.key);
                    return next;
                  })
                }
                announce={setAnnouncement}
              />
              {choices.length > 0 &&
                (adding ? (
                  <div className="mt-2 flex items-center gap-2">
                    <Select
                      value=""
                      onValueChange={(key) => {
                        const choice = choices.find((candidate) => candidate.key === key);
                        if (choice) addVoice(choice);
                      }}
                    >
                      <SelectTrigger aria-label="Cosa vuoi limitare" className="max-w-sm flex-1 data-[size=default]:h-11 pointer-fine:data-[size=default]:h-9">
                        <SelectValue placeholder="Scegli cosa vuoi limitare" />
                      </SelectTrigger>
                      <SelectContent>
                        {(['Tipi', 'Categorie'] as const).map((group) => {
                          const inGroup = choices.filter((choice) => choice.group === group);
                          return inGroup.length === 0 ? null : (
                            <SelectGroup key={group}>
                              <SelectLabel>{group === 'Tipi' ? 'Tipi' : 'Categorie senza spese'}</SelectLabel>
                              {inGroup.map((choice) => (
                                <SelectItem key={choice.key} value={choice.key}>
                                  {choice.label}
                                </SelectItem>
                              ))}
                            </SelectGroup>
                          );
                        })}
                      </SelectContent>
                    </Select>
                    <Button variant="ghost" className="h-11 pointer-fine:h-9" onClick={() => setAdding(false)}>
                      Chiudi
                    </Button>
                  </div>
                ) : (
                  <button type="button" className={cn(TEXT_ACTION_CLASS, 'mt-1 text-[12.5px]')} onClick={() => setAdding(true)} disabled={isDemo}>
                    {choices.some((choice) => choice.scope === 'category') ? '+ Budget per tipo o altra categoria' : '+ Budget per tipo'}
                  </button>
                ))}
            </section>

            <PlanDisclosure title="Obiettivi di entrata" answer={describeIncomeTargets(incomeTargets)} forceOpen={refused && unreadTarget}>
              <IncomeTargets
                drafts={drafts}
                onChange={editDrafts}
                categories={categories}
                disabled={isDemo}
                refused={refused}
                announce={setAnnouncement}
              />
            </PlanDisclosure>
            <PlanDisclosure title="Avvisi soglia" answer={describeAlerts(alertsEnabled, thresholds)}>
              <AlertThresholds
                enabled={alertsEnabled}
                thresholds={thresholds}
                onEnabledChange={setAlertsEnabled}
                onThresholdsChange={setThresholds}
                disabled={isDemo}
              />
            </PlanDisclosure>
          </>
        )}

        <span role="status" aria-live="polite" className="sr-only">
          {announcement}
        </span>
      </div>
    </ResponsiveModal>
  );
}

function StripCell({ label, value, warns }: { label: string; value: number | null; warns?: boolean }) {
  return (
    <div className="px-3 py-2">
      <dt className="text-[12px] text-muted-foreground">{label}</dt>
      <dd className={cn('font-mono text-[16px] font-semibold tabular-nums', warns && 'text-warning-foreground')}>{value === null ? '—' : whole(value)}</dd>
    </div>
  );
}
