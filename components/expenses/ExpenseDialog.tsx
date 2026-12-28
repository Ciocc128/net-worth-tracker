'use client';

/**
 * ExpenseDialog / ExpenseDrawer Component
 *
 * Two-step form for creating cashflow entries, single-step for editing them.
 *
 * Step 1 — type picker (create mode only), the same shape as `AssetDialog`'s: the type decides
 * which categories exist, which accounts are asked for and whether the row moves one balance or
 * two, so asking for it first turns a form with five conditional shapes into five plain forms.
 * Edit mode skips it: the type of a saved row is changed from inside the form, where the notice
 * explaining what the change does to the balances lives.
 *
 * Step 2 — the form itself:
 *   - Type: a "Cambia tipo" back link in create mode; the Select in edit mode (all five types are
 *     selectable there — onSubmit reconciles balances from BOTH the old and the new type's shape)
 *   - Primary fields: Importo + Data, Categoria, Sottocategoria, Note, Conto Collegato — and, on a
 *     transfer, «Commissione»: a fee typed there becomes a spending row of its own, linked to the
 *     transfer (lib/utils/transferFee.ts); on a debt, «Riduce il debito di»: the property whose
 *     mortgage the instalment repays, by its principal, on its date (lib/utils/mortgageRepayment.ts)
 *   - "Impostazioni avanzate" Collapsible: Centro di Costo, Link, Acquisto Rateale, Ricorrenza Mensile
 *
 * Advanced section auto-expands when editing a record with advanced data set.
 * On mobile (<=768 px): vaul Drawer bottom sheet with drag-to-dismiss.
 * On desktop: Dialog modal.
 */

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useForm, useFormState, Controller, useWatch, type FieldErrors, type UseFormReturn } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { useActiveAccount } from '@/contexts/ActiveAccountContext';
import {
  Expense,
  ExpenseFormData,
  ExpenseType,
  EXPENSE_TYPE_LABELS,
  ExpenseCategory,
  RecurrenceFrequency,
} from '@/types/expenses';
import { CostCenter } from '@/types/costCenters';
import { resolveCostCenterColor } from '@/lib/utils/costCenterColors';
import { useChartColors } from '@/lib/hooks/useChartColors';
import { useCostCenters } from '@/lib/hooks/useCostCenters';
import { useAssets } from '@/lib/hooks/useAssets';
import { useSettings } from '@/lib/hooks/useSettings';
import { useExpenseCategories } from '@/lib/hooks/useExpenses';
import { Skeleton } from '@/components/ui/skeleton';
import { Asset, FamilyMember } from '@/types/assets';
import { createExpenseSettledOnDate, getFeeOf, prepareExpenseFee, StaleExpenseError, updateExpense, type ExpenseFee } from '@/lib/services/expenseService';
import { getFeeParentType } from '@/lib/services/setAsideExpenseService';
import { setSeriesDebitCheck } from '@/lib/services/recurringReminderService';
import { MonthSelect } from '@/components/expenses/MonthSelect';
import { describeRenewed, paymentCheckOnSave, reminderName, selectDebitChecks } from '@/lib/utils/recurringReminders';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import {
  canLackDay,
  expectedPeriodProblems,
  hasNoDay,
  initialExpectedPeriod,
  lastDayOfMonth,
  monthKeyOf,
  untilMonthOf,
} from '@/lib/utils/expectedPeriod';
import { spendingMonthToStore } from '@/lib/utils/judgedMonth';
import {
  CEILING_QUESTION,
  ceilingChoiceOf,
  ceilingOptions,
  ceilingQuestionFor,
  describeCeilingChoice,
  describeFeeCeiling,
  feeFollowsItsRow,
  describeStaleCeilingChoice,
  fieldsOfChoice,
  savedSetAsideMonth,
  settleSpendingMonth,
  type CeilingChoice,
  type CeilingFormRow,
  type CeilingQuestion,
} from '@/lib/utils/ceilingChoice';
import { applyDebtRepaymentEdit, applyDebtRepayments } from '@/lib/services/debtRepaymentService';
import { debtBalanceOf, isRepayableDebt, splitInstalment } from '@/lib/utils/mortgageRepayment';
import { applyBalanceEffects } from '@/lib/services/cashBalanceReconciliation';
import { editedRowSettlement } from '@/lib/utils/cashSettlement';
import { describeLinkedPayslip } from '@/lib/utils/payslipIncome';
import type { Narrative } from '@/lib/utils/narrative';
import {
  describeExpenseFeeNote,
  expenseFeeCategoryLabel,
  isFeeRow,
  normalizeExpenseFee,
  planExpenseFee,
  resolveExpenseFeeCategory,
  type ExpenseFeeSettings,
} from '@/lib/utils/expenseFee';
import Link from 'next/link';
import { ensureTransferCategory } from '@/lib/services/expenseCategoryService';
import { resolveEquivalentCategory } from '@/lib/utils/expenseCategoryMatching';
import { queryKeys } from '@/lib/query/queryKeys';
import { deleteField } from 'firebase/firestore';
import { CategoryManagementDialog } from '@/components/expenses/CategoryManagementDialog';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DateField } from '@/components/ui/date-field';
import { Label } from '@/components/ui/label';
import { NumberField, type NumberFieldProps } from '@/components/ui/number-field';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SearchableCombobox, type ComboboxOption } from '@/components/ui/searchable-combobox';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { Switch } from '@/components/ui/switch';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { it } from 'date-fns/locale';
import {
  ChevronDown,
  ChevronLeft,
  ArrowLeftRight,
  CreditCard,
  Receipt,
  ShoppingCart,
  Tag,
  TrendingUp,
  type LucideIcon,
} from 'lucide-react';
import { getLazyIcon } from '@/components/expenses/IconPickerPopover';
import { formatCurrency } from '@/lib/utils/formatters';
import {
  buildRecurrenceDates,
  canTypeRecur,
  DEFAULT_RECURRENCE_COUNT,
  DEFAULT_RECURRENCE_FREQUENCY,
  MAX_RECURRENCE_OCCURRENCES,
  RECURRENCE_FREQUENCY_LABELS,
  resolveRecurrenceFrequency,
} from '@/lib/utils/recurrenceDates';
import {
  describeExpenseIntent,
  describeFormRefusal,
  describeDebtRepaymentField,
  describeModalStatus,
  describeExpenseFeeField,
  describeWriteError,
  EXPENSE_TYPE_PICKER_READING,
  EXPENSE_FEE_NEEDS_CATEGORY,
  EXPENSE_FEE_READING,
  EXPENSE_FEE_UNREAD,
  EXPENSE_STALE,
  EXPENSE_BUDGET_EXCLUSION_LABEL,
  EXPENSE_BUDGET_EXCLUSION_HINT,
  EXPENSE_BUDGET_EXCLUSION_SERIES_HINT,
  EXPENSE_UNDATED_INTENT,
  type ModalStatus,
} from '@/lib/utils/dialogNarrative';
import { cn } from '@/lib/utils';
import { INSTALLMENT_TOTAL_LIMITS, installmentCountProblem, readExpenseFigures, shownInstallments } from '@/lib/utils/expenseFigures';
import { splitIntoInstallments, sumInstallments } from '@/lib/utils/installments';
import { numberDraftSchema } from '@/lib/utils/numberFieldSchema';
import { EMPTY_DRAFT, EURO, draftProblem, isEmptyDraft, isUnreadable, readableValue, seedDraft, type NumberDraft } from '@/lib/utils/numberInput';


// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

/** The form is saving a row with no certain day: asked for, on a type that can lack it, and not a series. */
function isUndated(data: { noDay?: boolean; type: ExpenseType; isRecurring?: boolean; isInstallment?: boolean }): boolean {
  return !!data.noDay && canLackDay(data.type) && !data.isRecurring && !data.isInstallment;
}

const expenseSchema = z
  .object({
    type: z.enum(['fixed', 'variable', 'debt', 'income', 'transfer']),
    categoryId: z.string().min(1, "Categoria è obbligatoria"),
    subCategoryId: z.string().optional(),
    // Optional here, required by the superRefine below — an instalment plan states its cost in
    // its own fields («Importo totale»), and this one is neither read nor saved for it.
    // Every euro here is a `NumberDraft`: `readExpenseFigures` says which count and what they read as.
    amount: numberDraftSchema,
    currency: z.string().min(1, "Valuta è obbligatoria"),
    date: z.date(),
    notes: z.string().optional(),
    link: z.string().url({ message: 'Inserisci un URL valido' }).optional().or(z.literal('')),
    isRecurring: z.boolean().optional(),
    recurringFrequency: z.enum(['monthly', 'yearly']).optional(),
    // Both checked below, and only for a series: switched off, their fields keep what they were left with.
    recurringDay: z.number().or(z.nan()).optional(),
    recurringCount: z.number().or(z.nan()).optional(),
    isInstallment: z.boolean().optional(),
    installmentMode: z.enum(['auto', 'manual']).optional(),
    // Checked by `readExpenseFigures`, and only with the plan on: switched off, the field keeps the `NaN` it was emptied to.
    installmentCount: z.number().or(z.nan()).optional(),
    installmentTotalAmount: numberDraftSchema,
    installmentAmounts: z.array(numberDraftSchema.optional()).optional(),
    installmentStartDate: z.date().optional(),
    linkedCashAssetId: z.string().optional(),
    transferCashAssetId: z.string().optional(),
    // The row's fee (lib/utils/expenseFee.ts). Empty means «no fee», like zero — `normalizeExpenseFee`
    // decides; a text that cannot be read is neither, and stops the save.
    fee: numberDraftSchema,
    // A debt row's loan (lib/utils/mortgageRepayment.ts); '__none__' = none, like the accounts.
    debtAssetId: z.string().optional(),
    // «Estinzione anticipata»: the whole amount is principal (lib/utils/mortgageRepayment.ts).
    isDebtPayoff: z.boolean().optional(),
    // «Fuori dal budget»: Budget skips the row, every other total keeps it (types/expenses.ts).
    excludeFromBudget: z.boolean().optional(),
    // «Su quale tetto pesa?» (doc/impegni-da-pagare § 9.4): the month the row is set aside in, never with the flag above.
    spendingMonth: z.string().optional(),
    // «Chiedimi se è arrivato» (doc/promemoria-ricorrenze § 5.7): on unless switched off.
    askDebitCheck: z.boolean().optional(),
    // «Non so il giorno» (doc/impegni-da-pagare § 5.4): the two months, and the «Da» the row already carries.
    noDay: z.boolean().optional(),
    expectedFrom: z.string().optional(),
    expectedUntil: z.string().optional(),
    savedExpectedFrom: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (!isUndated(data)) return;
    const period = { from: data.expectedFrom, until: data.expectedUntil };
    for (const { path, message } of expectedPeriodProblems(period, getItalyDateIso(new Date()), data.savedExpectedFrom)) {
      ctx.addIssue({ code: 'custom', path: [path], message });
    }
  })
  .superRefine((data, ctx) => {
    // The cost of the thing is declared ONCE: here, or in the instalment plan's own fields.
    for (const { path, message } of readExpenseFigures(data).problems) ctx.addIssue({ code: 'custom', path, message });
  })
  .superRefine((data, ctx) => {
    // A transfer IS the pair of accounts: the two labels carried an asterisk the schema did
    // not honour (doc/guide/dialog.md § Two-Step Create Dialogs, «a marker on a label is a claim the validation has to honour»),
    // so a transfer saved without them moved no money and nothing said so (2026-09-13). The
    // Select stores the `__none__` sentinel, which counts as empty here.
    if (data.type !== 'transfer') return;
    const origin = data.linkedCashAssetId && data.linkedCashAssetId !== '__none__' ? data.linkedCashAssetId : null;
    const destination = data.transferCashAssetId && data.transferCashAssetId !== '__none__' ? data.transferCashAssetId : null;
    if (!origin) ctx.addIssue({ code: 'custom', path: ['linkedCashAssetId'], message: 'Scegli il conto di origine' });
    if (!destination) ctx.addIssue({ code: 'custom', path: ['transferCashAssetId'], message: 'Scegli il conto o l’immobile di destinazione' });
    if (origin && destination && origin === destination) {
      ctx.addIssue({ code: 'custom', path: ['transferCashAssetId'], message: 'Origine e destinazione devono essere due conti diversi' });
    }
  })
  .superRefine((data, ctx) => {
    // The ceiling depends on the cadence, so it cannot live on the field's own schema, and
    // the message has to name the cadence's own unit — which is why this is a superRefine
    // and not a second .refine (whose params must be a literal in zod 4).
    // 360 monthly occurrences and 40 yearly ones both stay under the 500-operation limit of
    // the writeBatch that creates the series, and of the one that deletes it.
    if (!data.isRecurring) return;
    const refuse = (path: 'recurringDay' | 'recurringCount', message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (Number.isNaN(data.recurringDay)) refuse('recurringDay', 'Inserisci il giorno del mese');
    else if (data.recurringDay !== undefined && (data.recurringDay < 1 || data.recurringDay > 31)) refuse('recurringDay', 'Un giorno tra 1 e 31');
    if (data.recurringCount === undefined) return;
    if (Number.isNaN(data.recurringCount)) return refuse('recurringCount', 'Inserisci quante volte si ripete');
    if (data.recurringCount < 1) return refuse('recurringCount', 'Inserisci almeno 1');
    const frequency = data.recurringFrequency ?? DEFAULT_RECURRENCE_FREQUENCY;
    const max = MAX_RECURRENCE_OCCURRENCES[frequency];
    if (data.recurringCount > max) {
      ctx.addIssue({
        code: 'custom',
        path: ['recurringCount'],
        message: `Massimo ${max} ${frequency === 'yearly' ? 'anni' : 'mesi'}`,
      });
    }
  })
  .transform((data) => ({ ...data, ...readExpenseFigures(data).figures }));

/** What the fields hold (drafts) and what a save receives (numbers). */
type ExpenseFormInput = z.input<typeof expenseSchema>;
type ExpenseFormValues = z.output<typeof expenseSchema>;
type ExpenseForm = UseFormReturn<ExpenseFormInput, unknown, ExpenseFormValues>;

type FigureName = 'amount' | 'fee' | 'installmentTotalAmount' | `installmentAmounts.${number}`;

/** A euro field of the form: the draft in the form's state, the error under it. */
function EuroField({ control, name, ...props }: { control: ExpenseForm['control']; name: FigureName } & Pick<NumberFieldProps, 'id' | 'placeholder' | 'disabled' | 'describedBy' | 'ariaLabel' | 'boxClassName'>) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <NumberField
          {...props}
          name={field.name}
          inputRef={field.ref}
          // An instalment added by raising their number has no draft yet.
          value={(field.value as NumberDraft | undefined) ?? EMPTY_DRAFT}
          onChange={field.onChange}
          onBlur={field.onBlur}
          rule={EURO}
          error={fieldState.error?.message}
        />
      )}
    />
  );
}

/** The fields behind «Impostazioni avanzate»: a refusal on one of them opens the section. */
const ADVANCED_FIELDS = new Set(['link', 'installmentTotalAmount', 'installmentCount', 'installmentStartDate', 'installmentAmounts', 'recurringCount', 'recurringDay']);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// Sentence case, like every other title in the app: a modal title is a sentence about an act,
// not a headline in a newspaper.
const CREATE_TITLES: Record<ExpenseType, string> = {
  variable: 'Nuova spesa variabile',
  fixed: 'Nuova spesa fissa',
  debt: 'Nuovo debito',
  income: 'Nuova entrata',
  transfer: 'Nuovo trasferimento',
};

const EDIT_TITLES: Record<ExpenseType, string> = {
  variable: 'Modifica spesa',
  fixed: 'Modifica spesa',
  debt: 'Modifica debito',
  income: 'Modifica entrata',
  transfer: 'Modifica trasferimento',
};

/**
 * One entry per `ExpenseType`, shared by the step-1 picker cards and the edit-mode Select.
 * `Icon` is the component, not a rendered node: the two surfaces need different sizes.
 */
interface TypeOption {
  value: ExpenseType;
  label: string;
  description: string;
  Icon: LucideIcon;
}

const TYPE_OPTIONS: TypeOption[] = [
  { value: 'variable', label: 'Spesa variabile', description: 'Ristorante, shopping, svago, imprevisti', Icon: ShoppingCart },
  { value: 'fixed', label: 'Spesa fissa', description: 'Affitto, abbonamenti, bollette, utenze', Icon: Receipt },
  { value: 'debt', label: 'Debito / rata', description: 'Mutuo, prestito, finanziamento ricorrente', Icon: CreditCard },
  { value: 'income', label: 'Entrata', description: 'Stipendio, bonus, dividendi, rimborsi', Icon: TrendingUp },
  { value: 'transfer', label: 'Trasferimento', description: 'Sposta denaro tra conti', Icon: ArrowLeftRight },
];

/**
 * Options of the cadence pill. Module-level: SegmentedPill animates its indicator with a
 * Framer `layoutId`, and a new array identity on every render is exactly what makes such an
 * indicator flicker on unrelated state changes.
 */
const RECURRENCE_FREQUENCY_OPTIONS = [
  { value: 'monthly' as const, label: RECURRENCE_FREQUENCY_LABELS.monthly },
  { value: 'yearly' as const, label: RECURRENCE_FREQUENCY_LABELS.yearly },
];

function isAdvancedPrePopulated(expense: Expense | null | undefined): boolean {
  if (!expense) return false;
  return !!(expense.costCenterId || expense.link || expense.isInstallment || expense.isRecurring);
}

// ---------------------------------------------------------------------------
// DebitCheckRow — the switch «Chiedimi se è arrivato» (doc/promemoria-ricorrenze § 5.7)
// ---------------------------------------------------------------------------

interface DebitCheckRowProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  hint: string;
}

/** The ONE row of the switch, in the creation blocks (Ricorrenza, Rate) and in the edit block «Serie». */
function DebitCheckRow({ checked, onCheckedChange, hint }: Readonly<DebitCheckRowProps>) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="space-y-0.5 min-w-0">
        <Label htmlFor="askDebitCheck" className="text-sm font-medium cursor-pointer">
          Chiedimi se è arrivato
        </Label>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <Switch id="askDebitCheck" checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}

const DEBIT_CHECK_CREATE_HINT = 'Il giorno di ogni addebito Cashflow ti chiede di controllarlo.';
const DEBIT_CHECK_EDIT_HINT = 'Vale per tutta la serie.';

/** «Ricorrenza mensile · 12 voci», «Rate · 6 voci»: what the edit block says the series is. */
function describeSeries(expense: Expense): string {
  if (expense.isInstallment) {
    return expense.installmentTotal ? `Rate · ${expense.installmentTotal} voci` : 'Rate';
  }
  const cadence = resolveRecurrenceFrequency(expense.recurringFrequency) === 'yearly' ? 'annuale' : 'mensile';
  return expense.recurringTerm ? `Ricorrenza ${cadence} · ${expense.recurringTerm} voci` : `Ricorrenza ${cadence}`;
}

// ---------------------------------------------------------------------------
// InstallmentPreview — module-level component (never defined inside render)
// ---------------------------------------------------------------------------

interface InstallmentPreviewProps {
  /** Null while the total cannot be read: the split is «—», never the last one that could. */
  total: number | null;
  count: number;
}

function InstallmentPreview({ total, count }: Readonly<InstallmentPreviewProps>) {
  if (total === null) return <p className="text-sm text-foreground/80">—</p>;
  const base = Math.floor((total / count) * 100) / 100;
  const remainder = total - base * count;
  const last = base + remainder;
  if (Math.abs(remainder) < 0.01) {
    return (
      <p className="text-sm text-foreground/80">
        {count} rate da {formatCurrency(base)}
      </p>
    );
  }
  return (
    <p className="text-sm text-foreground/80">
      {count - 1} rate da {formatCurrency(base)} + 1 rata da {formatCurrency(last)}
    </p>
  );
}

function calculateInstallmentDate(startDate: Date, monthOffset: number): Date {
  const date = new Date(startDate);
  date.setMonth(date.getMonth() + monthOffset);
  return date;
}

// ---------------------------------------------------------------------------
// ExpenseTypePicker — step 1 of the create flow
// ---------------------------------------------------------------------------

interface ExpenseTypePickerProps {
  /** The form's current type, so the picker can be re-opened on the choice already made. */
  selectedType: ExpenseType;
  onSelect: (type: ExpenseType) => void;
}

/**
 * Card picker over the five expense types.
 *
 * `role="radiogroup"` / `role="radio"` exposes the mutually exclusive choice to screen readers;
 * `aria-checked` reflects the form default (variable) until the user picks, exactly as
 * `AssetDialog`'s picker does. One column on a phone, two from `sm:` up — five cards means the
 * last one spans both columns rather than leaving a hole in the grid.
 */
function ExpenseTypePicker({ selectedType, onSelect }: Readonly<ExpenseTypePickerProps>) {
  return (
    // No introductory paragraph: the modal's reading line already says what the type decides,
    // and a second copy of it a row below is the same job done twice.
    <div>
      <div
        role="radiogroup"
        aria-label="Tipo di voce"
        className="grid grid-cols-1 sm:grid-cols-2 gap-3"
      >
        {TYPE_OPTIONS.map(({ value, label, description, Icon }, index) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={selectedType === value}
            onClick={() => onSelect(value)}
            className={cn(
              'flex items-start gap-3 rounded-lg border border-border bg-card p-4 text-left',
              'transition-colors duration-150 ease-out hover:bg-muted/40 hover:border-primary/30',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              index === TYPE_OPTIONS.length - 1 &&
                TYPE_OPTIONS.length % 2 !== 0 &&
                'sm:col-span-2'
            )}
          >
            <Icon className="h-5 w-5 mt-0.5 text-muted-foreground shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">{label}</p>
              <p className="text-xs text-muted-foreground leading-snug mt-0.5">{description}</p>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

/**
 * The row a save produced, as the readers will hand it out once the refetch lands: on a creation
 * the first parent written (a series hands its first occurrence), on an edit the row as
 * `updateExpense` wrote it. A host that wants to show the row at once (Tracciamento's «+» on a
 * phone, 2026-10-12) needs the row and not the id alone: its list in the closure precedes the
 * refetch, and whether the row is in the period or passes the filters is read off the row.
 */
export interface SavedExpense {
  id: string;
  row: Expense;
}

/** What the tile «Da controllare» hands the dialog to renew a series with changes. */
export interface RenewalRequest {
  seriesId: string;
  template: Expense;
  term: number;
  startDate: Date;
}

interface ExpenseDialogProps {
  open: boolean;
  onClose: () => void;
  expense?: Expense | null;
  /**
   * «Rinnova con modifiche» (doc/promemoria-ricorrenze § 5.5): open in CREATION with a recurring series'
   * last row as the template, the dates from `startDate`, `term` occurrences, and every row written into
   * the series `seriesId`. Rates and a single row are not offered.
   */
  renewalOf?: RenewalRequest | null;
  /** After the write and its balances, before the close; `saved` is the row (never `null` today — the type leaves room for a save that writes none). */
  onSuccess?: (saved: SavedExpense | null) => void;
  /**
   * The control the focus goes back to when the modal closes, where the opener never held it
   * (doc/guide/dialog.md): the row just saved on a phone, which the host's feed mounts.
   */
  returnFocusTo?: RefObject<HTMLElement | null>;
}

// ---------------------------------------------------------------------------
// FormBodyProps — shared between Dialog and Drawer renders
// ---------------------------------------------------------------------------

interface FormBodyProps {
  form: ExpenseForm;
  onSubmit: (data: ExpenseFormValues) => Promise<void>;
  /** The refusal: names the fields in the reading line and brings the first into view. */
  onInvalid: (errors: FieldErrors<ExpenseFormInput>) => void;
  selectedType: ExpenseType;
  selectedCategoryId: string | undefined;
  watchedSubCategoryId: string | undefined;
  watchedLinkedCashAssetId: string | undefined;
  watchedTransferCashAssetId: string | undefined;
  watchedIsInstallment: boolean | undefined;
  watchedInstallmentCount: number | undefined;
  watchedInstallmentMode: 'auto' | 'manual' | undefined;
  watchedInstallmentTotalAmount: NumberDraft;
  watchedInstallmentStartDate: Date | undefined;
  watchedInstallmentAmounts: (NumberDraft | undefined)[] | undefined;
  selectedIsRecurring: boolean | undefined;
  selectedRecurringFrequency: RecurrenceFrequency | undefined;
  /** One sentence naming how many rows the series will create and over which span, or null. */
  recurrencePreview: string | null;
  expense: Expense | null | undefined;
  loadingCategories: boolean;
  cashAssets: Asset[];
  costCenters: CostCenter[];
  costCentersEnabled: boolean;
  selectedCostCenterId: string;
  setSelectedCostCenterId: (id: string) => void;
  /** Cashflow › Divisione is on AND the household has someone to attribute a row to. */
  splitEnabled: boolean;
  familyMembers: FamilyMember[];
  /** '' means «in comune» — the default, and what every row written before this feature is. */
  personalMemberId: string;
  setPersonalMemberId: (id: string) => void;
  availableCategories: ComboboxOption[];
  availableSubCategories: ComboboxOption[];
  onCreateCategory: (name: string) => void;
  onCreateSubCategory: (name: string) => void;
  /** Re-points the category selection when the type changes. */
  onTypeChange: (type: ExpenseType) => void;
  /**
   * Returns to the step-1 type picker. Present in create mode ONLY — its absence is what tells
   * the body to render the type `Select` instead, so the two are never on screen together.
   */
  onBackToTypePicker?: () => void;
  /** What changing the type will do to this row, or null when it has not changed. */
  typeChangeNotice: string | null;
  /** «Commissione» can be typed: a category to land in, and the saved fee was read. */
  feeEnabled: boolean;
  /** The line under «Commissione»; null when no category is chosen (the link to Impostazioni shows). */
  feeHint: string | null;
  /** The row being edited IS a fee (it names the row it was charged for): it takes no fee of its own. */
  isFeeRowEdit: boolean;
  /** Where a transfer can land: the cash accounts, then the properties whose value lives in `quantity` (a deposit on a house). */
  transferDestinations: { accounts: Asset[]; properties: Asset[] };
  /** Loans a debt row can repay (`isRepayableDebt`, plus the one the row already names). */
  loans: Asset[];
  watchedDebtAssetId: string | undefined;
  watchedIsDebtPayoff: boolean | undefined;
  /** «Fuori dal budget» (types/expenses.ts): offered on spending types only. */
  watchedExcludeFromBudget: boolean | undefined;
  /** «Su quale tetto pesa?», or null when the switch stays (lib/utils/ceilingChoice.ts). */
  ceiling: CeilingInForm;
  /** The line of a fee row set aside with its parent; null on every other row. */
  feeCeilingNote: string | null;
  /** A fee's own «Fuori dal budget» (`feeFollowsItsRow`); true on every other row. */
  ownsBudgetSwitch: boolean;
  watchedAskDebitCheck: boolean | undefined;
  /** The dialog renews a series (`renewalOf`): rates and the recurrence switch are not offered. */
  isRenewal: boolean;
  /** «Non so il giorno» is offered: a single spending row with no fee of its own. */
  canOfferNoDay: boolean;
  /** Offered and chosen: months instead of a date, no account, no fee, no series. */
  undated: boolean;
  watchedExpectedFrom: string | undefined;
  watchedExpectedUntil: string | undefined;
  onToggleNoDay: () => void;
  /** The line under «Riduce il debito di»: principal vs interest of this instalment, on today's debt. */
  debtRepaymentHint: string;
  advancedOpen: boolean;
  setAdvancedOpen: (v: boolean) => void;
}

// ---------------------------------------------------------------------------
// ExpenseFormBody — shared form body, module-level to prevent remounts
// ---------------------------------------------------------------------------

interface CeilingInForm {
  row: CeilingFormRow;
  question: CeilingQuestion | null;
  choice: CeilingChoice;
  /** The day a linked account moves; null with no account, or with no certain day. */
  accountDayIso: string | null;
}

/** «Su quale tetto pesa?» as the form stands now (doc/impegni-da-pagare § 9.4, lib/utils/ceilingChoice.ts). */
function useCeilingQuestion(
  control: ExpenseForm['control'],
  { expense, undated, isPartOfAnother }: { expense: Expense | null | undefined; undated: boolean; isPartOfAnother: boolean },
): CeilingInForm {
  const [type, date, until, spendingMonth, excludeFromBudget, accountId] = useWatch({
    control,
    name: ['type', 'date', 'expectedUntil', 'spendingMonth', 'excludeFromBudget', 'linkedCashAssetId'],
  });
  const dayIso = !undated && date && !Number.isNaN(date.getTime()) ? getItalyDateIso(date) : null;
  const row: CeilingFormRow = {
    type,
    isPartOfAnother,
    paymentMonth: undated ? until || null : dayIso && monthKeyOf(dayIso),
    savedMonth: savedSetAsideMonth(expense),
    spendingMonth,
  };
  return {
    row,
    question: ceilingQuestionFor(row, getItalyDateIso(new Date())),
    choice: ceilingChoiceOf({ excludeFromBudget, spendingMonth }),
    accountDayIso: accountId && accountId !== '__none__' ? dayIso : null,
  };
}

/** A native radio drawn as a pill («Su quale tetto pesa?», «Spesa di»): 44px for the finger. */
const radioPillClass = (checked: boolean) =>
  cn(
    'inline-flex h-11 cursor-pointer items-center rounded-full border px-4 text-sm transition-colors',
    'focus-within:outline-none focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2',
    checked ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background text-foreground hover:bg-muted'
  );

function ExpenseFormBody({
  form,
  onSubmit,
  onInvalid,
  selectedType,
  selectedCategoryId,
  watchedSubCategoryId,
  watchedLinkedCashAssetId,
  watchedTransferCashAssetId,
  watchedIsInstallment,
  watchedInstallmentCount,
  watchedInstallmentMode,
  watchedInstallmentTotalAmount,
  watchedInstallmentStartDate,
  watchedInstallmentAmounts,
  selectedIsRecurring,
  selectedRecurringFrequency,
  recurrencePreview,
  expense,
  loadingCategories,
  cashAssets,
  costCenters,
  costCentersEnabled,
  selectedCostCenterId,
  setSelectedCostCenterId,
  splitEnabled,
  familyMembers,
  personalMemberId,
  setPersonalMemberId,
  availableCategories,
  availableSubCategories,
  onCreateCategory,
  onCreateSubCategory,
  onTypeChange,
  onBackToTypePicker,
  typeChangeNotice,
  feeEnabled,
  feeHint,
  isFeeRowEdit,
  transferDestinations,
  loans,
  watchedDebtAssetId,
  watchedIsDebtPayoff,
  watchedExcludeFromBudget,
  ceiling: { question: ceilingQuestion, choice: ceilingChoice, accountDayIso },
  feeCeilingNote,
  ownsBudgetSwitch,
  watchedAskDebitCheck,
  isRenewal,
  canOfferNoDay,
  undated,
  watchedExpectedFrom,
  watchedExpectedUntil,
  onToggleNoDay,
  debtRepaymentHint,
  advancedOpen,
  setAdvancedOpen,
}: Readonly<FormBodyProps>) {
  const { register, control, handleSubmit, setValue, setError, clearErrors, getValues } = form;
  // Subscribed HERE, not read off `form.formState`: `form` is the same object on every render, so
  // under the React Compiler the parent hands down unchanged props and this body would never
  // re-render to show a field's error (seen in e2e/cashflow.tracciamento.spec.ts, 2026-10-05).
  const { errors } = useFormState({ control });
  const chartColors = useChartColors();
  // An archived center is closed: it takes no new expense. The one this expense is ALREADY
  // linked to stays listed, or opening an old row would show «Nessun centro» and unlink it on save.
  const linkableCostCenters = costCenters.filter((center) => !center.archivedAt || center.id === selectedCostCenterId);
  const recurringFrequency = selectedRecurringFrequency ?? DEFAULT_RECURRENCE_FREQUENCY;
  // «—» while one of the instalments on screen cannot be read.
  const instalments = shownInstallments(watchedInstallmentAmounts, watchedInstallmentCount);
  const installmentSum = instalments.length === 0 || instalments.some(isUnreadable) ? null : sumInstallments(instalments.map((draft) => readableValue(draft) ?? 0));
  // The error of the plan as a whole (its sum, or no instalments yet), not of one of them.
  // The sum's own refusal: the resolver files it under `root`, because the instalments are fields of their own.
  const installmentsError = errors.installmentAmounts?.root?.message ?? null;
  return (
    <form id="expense-form" onSubmit={handleSubmit(onSubmit, onInvalid)} className="space-y-5">

      {/* ---- Tipo di voce ----
           Create mode reached this form through the step-1 picker, so the type is already
           settled and the control here would be a second way to do the same thing: a back
           link to the picker instead. Edit mode keeps the Select — it is the only place a
           saved row can change type, and `typeChangeNotice` below explains the consequences. */}
      {onBackToTypePicker ? (
        <button
          type="button"
          onClick={onBackToTypePicker}
          className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors duration-150"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          Cambia tipo
        </button>
      ) : (
        <div className="space-y-2">
          <Label htmlFor="type">Tipo di voce</Label>
          <Controller
            control={control}
            name="type"
            render={({ field }) => (
              <Select
                value={field.value}
                onValueChange={(value: ExpenseType) => {
                  field.onChange(value);
                  onTypeChange(value);
                  if (!canTypeRecur(value)) {
                    setValue('isRecurring', false);
                  }
                }}
              >
                <SelectTrigger id="type" aria-label="Tipo di voce da registrare">
                  <span className={cn(!field.value && 'text-muted-foreground')}>
                    {field.value
                      ? EXPENSE_TYPE_LABELS[field.value as ExpenseType]
                      : 'Seleziona tipo'}
                  </span>
                </SelectTrigger>
                <SelectContent>
                  {TYPE_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      <div className="flex flex-col gap-0.5 py-0.5">
                        <span className="font-medium flex items-center gap-1.5">
                          <option.Icon className="h-3.5 w-3.5" aria-hidden="true" />
                          {option.label}
                        </span>
                        <span className="text-xs text-muted-foreground font-normal">{option.description}</span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
          {typeChangeNotice && (
            <p className="text-xs text-warning-foreground">{typeChangeNotice}</p>
          )}
        </div>
      )}

      {/* ---- Importo + Data ----
           With «Acquisto rateale» on, the plan declares the cost («Importo totale») and this
           field is HIDDEN: it used to be required and then silently overwritten by the plan,
           so typing 100 here and 600 there saved 600 without a word. The date then takes the
           whole row. The toggle is creation-only, so an existing instalment row still edits
           its own amount here. */}
      <div className={cn('grid grid-cols-1 gap-4', !watchedIsInstallment && 'sm:grid-cols-2')}>
        {!watchedIsInstallment && (
          <div className="space-y-2 min-w-0">
            <Label htmlFor="amount">Importo (euro) *</Label>
            <EuroField control={control} name="amount" id="amount" placeholder="0,00" />
            {selectedType !== 'income' && selectedType !== 'transfer' && (
              <p className="text-xs text-muted-foreground">Salvato come negativo</p>
            )}
          </div>
        )}

        <div className="space-y-1 min-w-0">
          {undated ? (
            <div className="grid grid-cols-2 gap-3">
              <MonthSelect
                id="expectedFrom"
                label="Da"
                value={watchedExpectedFrom ?? ''}
                error={errors.expectedFrom?.message}
                onChange={(month) => {
                  setValue('expectedFrom', month);
                  // «Da» past «Entro» carries «Entro» with it.
                  if (month > (getValues('expectedUntil') ?? '')) setValue('expectedUntil', month);
                }}
              />
              <MonthSelect
                id="expectedUntil"
                label="Entro"
                value={watchedExpectedUntil ?? ''}
                error={errors.expectedUntil?.message}
                onChange={(month) => setValue('expectedUntil', month)}
              />
            </div>
          ) : (
            <div className="space-y-2 min-w-0">
              <Label htmlFor="date">Data *</Label>
              <Controller
                control={control}
                name="date"
                render={({ field }) => (
                  <DateField
                    id="date"
                    aria-invalid={!!errors.date}
                    value={field.value ? format(field.value, 'yyyy-MM-dd') : ''}
                    onChange={(iso) => {
                      if (!iso) return;
                      const date = new Date(iso + 'T00:00:00');
                      if (!Number.isNaN(date.getTime())) field.onChange(date);
                    }}
                    onBlur={field.onBlur}
                  />
                )}
              />
            </div>
          )}
          {canOfferNoDay && (
            <button
              type="button"
              onClick={onToggleNoDay}
              className="inline-flex min-h-11 items-center rounded-md text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {undated ? 'So il giorno' : 'Non so il giorno'}
            </button>
          )}
        </div>
      </div>

      {/* ---- Categoria + Sottocategoria ---- */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="categoryId">Categoria *</Label>
          {loadingCategories ? (
            <Skeleton className="h-9 rounded-md" />
          ) : (
            <>
              <SearchableCombobox
                id="categoryId"
                options={availableCategories}
                value={selectedCategoryId || ''}
                onValueChange={(value) => {
                  setValue('categoryId', value);
                  setValue('subCategoryId', '');
                }}
                placeholder="Seleziona"
                searchPlaceholder="Cerca..."
                emptyMessage="Nessuna categoria disponibile"
                showBadge={false}
                onCreateOption={onCreateCategory}
                createOptionLabel="Aggiungi categoria"
              />
              {errors.categoryId && (
                <p className="text-sm text-destructive">{errors.categoryId.message}</p>
              )}
            </>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="subCategoryId">
            Sottocategoria <span className="text-muted-foreground font-normal">(opzionale)</span>
          </Label>
          <SearchableCombobox
            id="subCategoryId"
            options={availableSubCategories}
            value={watchedSubCategoryId || ''}
            onValueChange={(value) => setValue('subCategoryId', value || undefined)}
            placeholder={selectedCategoryId ? 'Seleziona' : 'Prima seleziona categoria'}
            searchPlaceholder="Cerca..."
            emptyMessage="Nessuna sottocategoria disponibile"
            showBadge={false}
            disabled={!selectedCategoryId}
            onCreateOption={selectedCategoryId ? onCreateSubCategory : undefined}
            createOptionLabel="Aggiungi sottocategoria"
          />
        </div>
      </div>

      {/* ---- Note ---- */}
      <div className="space-y-2">
        <Label htmlFor="notes">Note / Descrizione</Label>
        <textarea
          id="notes"
          {...register('notes')}
          placeholder="es. Spesa supermercato Conad"
          className="w-full min-h-[72px] rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 resize-none"
        />
      </div>

      {/* ---- Conto collegato ---- */}
      {cashAssets.length > 0 && selectedType === 'transfer' ? (
        /* Transfer: dual-account selector (origin + destination) */
        <div className="space-y-3">
          <div className="space-y-2">
            <Label htmlFor="linkedCashAssetId">
              Conto di Origine *
            </Label>
            <Select
              value={watchedLinkedCashAssetId || '__none__'}
              onValueChange={(value) => setValue('linkedCashAssetId', value)}
            >
              <SelectTrigger
                id="linkedCashAssetId"
                aria-invalid={!!errors.linkedCashAssetId}
                aria-describedby={errors.linkedCashAssetId ? 'linkedCashAssetId-error' : undefined}
              >
                <SelectValue placeholder="Seleziona conto" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Seleziona conto</SelectItem>
                {cashAssets.map((asset) => (
                  <SelectItem key={asset.id} value={asset.id}>
                    {asset.name} ({asset.currency})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.linkedCashAssetId && (
              <p id="linkedCashAssetId-error" role="alert" className="text-sm text-destructive">
                {errors.linkedCashAssetId.message}
              </p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="transferCashAssetId">
              Destinazione *
            </Label>
            <Select
              value={watchedTransferCashAssetId || '__none__'}
              onValueChange={(value) => setValue('transferCashAssetId', value)}
            >
              <SelectTrigger
                id="transferCashAssetId"
                aria-invalid={!!errors.transferCashAssetId}
                aria-describedby={errors.transferCashAssetId ? 'transferCashAssetId-error' : 'transferCashAssetId-hint'}
              >
                <SelectValue placeholder="Seleziona conto o immobile" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Seleziona conto o immobile</SelectItem>
                <SelectGroup>
                  <SelectLabel>Conti</SelectLabel>
                  {transferDestinations.accounts
                    .filter((a) => a.id !== watchedLinkedCashAssetId || watchedLinkedCashAssetId === '__none__')
                    .map((asset) => (
                      <SelectItem key={asset.id} value={asset.id}>
                        {asset.name} ({asset.currency})
                      </SelectItem>
                    ))}
                </SelectGroup>
                {/* A deposit on a house (2026-10-10): the money leaves the account and becomes value of the
                    property — net-zero, like any transfer. Only a property whose value lives in `quantity`
                    (price 1, as the form writes it) can take it; the pension fund has its own flow. */}
                {transferDestinations.properties.length > 0 && (
                  <SelectGroup>
                    <SelectLabel>Immobili</SelectLabel>
                    {transferDestinations.properties.map((asset) => (
                      <SelectItem key={asset.id} value={asset.id}>
                        {asset.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                )}
              </SelectContent>
            </Select>
            {errors.transferCashAssetId && (
              <p id="transferCashAssetId-error" role="alert" className="text-sm text-destructive">
                {errors.transferCashAssetId.message}
              </p>
            )}
          </div>
          <p id="transferCashAssetId-hint" className="text-xs text-muted-foreground">
            {transferDestinations.properties.some((a) => a.id === watchedTransferCashAssetId)
              ? 'Il conto scende e il valore dell’immobile sale dello stesso importo alla data del trasferimento: una caparra o un acconto non è una spesa, è patrimonio che cambia forma.'
              : 'I due saldi si muovono alla data del trasferimento: subito se è oggi o passata, quel giorno se è futura.'}
          </p>
        </div>
      ) : selectedType === 'transfer' ? (
        /* No cash account at all: the schema refuses the transfer, so say why before the click. */
        <p role="alert" className="text-sm text-destructive">
          Un trasferimento sposta soldi tra due conti correnti: crea prima i conti in Patrimonio.
        </p>
      ) : undated && cashAssets.length > 0 ? (
        <p className="text-sm text-muted-foreground">Il conto lo scegli quando sai il giorno.</p>
      ) : cashAssets.length > 0 ? (
        <div className="space-y-2">
          <Label htmlFor="linkedCashAssetId">
            {selectedType === 'income' ? 'Conto di Accredito' : 'Conto di Prelievo'}
            <span className="text-muted-foreground font-normal ml-1">(opzionale)</span>
          </Label>
          <Select
            value={watchedLinkedCashAssetId || '__none__'}
            onValueChange={(value) => setValue('linkedCashAssetId', value)}
          >
            <SelectTrigger id="linkedCashAssetId">
              <SelectValue placeholder="Nessun conto" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__">Nessun conto</SelectItem>
              {cashAssets.map((asset) => (
                <SelectItem key={asset.id} value={asset.id}>
                  {asset.name} ({asset.currency})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            Il saldo si muove alla data della voce: subito se è oggi o passata, quel giorno se è futura; in una serie, ogni voce alla sua data.
          </p>
        </div>
      ) : null}

      {/* ---- Commissione: the bank's charge for this row, a spending row of its own
          (lib/utils/expenseFee.ts) in the category chosen in Impostazioni, on the row's account and
          date; on a series, one per occurrence. A fee row never takes a fee of its own. */}
      {cashAssets.length > 0 && !isFeeRowEdit && !undated && (
        <div className="space-y-2">
          <Label htmlFor="fee">
            Commissione <span className="text-muted-foreground font-normal">(opzionale)</span>
          </Label>
          <EuroField control={control} name="fee" id="fee" placeholder="0,00" disabled={!feeEnabled} describedBy="fee-hint" />
          <p id="fee-hint" className="text-xs text-muted-foreground">
            {feeHint ?? (
              <>
                {EXPENSE_FEE_NEEDS_CATEGORY}{' '}
                <Link href="/dashboard/settings?tab=cashflow" className="underline underline-offset-2 hover:text-foreground">
                  Impostazioni › Cashflow
                </Link>
                .
              </>
            )}
          </p>
        </div>
      )}

      {/* ---- Prestito: the loan whose debt this instalment repays ----
          Only on a debt row, and only when a loan carries a debt: the principal of each
          occurrence lowers it on the row's own date (lib/utils/mortgageRepayment.ts). */}
      {selectedType === 'debt' && loans.length > 0 && (
        <div className="space-y-3">
          <div className="space-y-2">
            <Label htmlFor="debtAssetId">
              Riduce il debito di <span className="text-muted-foreground font-normal">(opzionale)</span>
            </Label>
            <Select value={watchedDebtAssetId || '__none__'} onValueChange={(value) => setValue('debtAssetId', value)}>
              <SelectTrigger id="debtAssetId" aria-describedby="debtAssetId-hint">
                <SelectValue placeholder="Nessun prestito" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Nessun prestito</SelectItem>
                {loans.map((asset) => (
                  <SelectItem key={asset.id} value={asset.id}>
                    {asset.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p id="debtAssetId-hint" className="text-xs text-muted-foreground">
              {debtRepaymentHint}
            </p>
          </div>
          {/* An early repayment is one row, never a series: all principal, the costs on its fee. */}
          {watchedDebtAssetId && watchedDebtAssetId !== '__none__' && !selectedIsRecurring && !watchedIsInstallment && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                id="isDebtPayoff"
                className="h-4 w-4 rounded"
                checked={!!watchedIsDebtPayoff}
                onChange={(event) => setValue('isDebtPayoff', event.target.checked)}
              />
              <span>Estinzione anticipata (parziale o totale): tutto l&apos;importo riduce il debito</span>
            </label>
          )}
        </div>
      )}

      {/* ---- Fuori dal budget (owner, 2026-10-17) ----
          A spending row Budget must not count: a purchase made for someone else, refunded later.
          Spending types only — an income or a transfer is never in a budget's spending — and in
          the main body, since it is decided row by row; the hint says what stays (the cashflow)
          and what goes (the ceiling, the per-category budgets). On a series or an instalment plan
          every occurrence takes the same flag (lib/services/expenseService.ts).
          A single row still to come asks «Su quale tetto pesa?» instead (doc/impegni-da-pagare § 9.4). */}
      {feeCeilingNote && <p className="text-xs text-muted-foreground">{feeCeilingNote}</p>}
      {ceilingQuestion && (
        <fieldset className="space-y-2" aria-describedby="ceilingChoice-hint">
          <legend className="text-sm font-medium leading-none">{CEILING_QUESTION}</legend>
          <div className="flex flex-wrap gap-2">
            {ceilingOptions(ceilingQuestion, undated).map((option) => {
              const checked = ceilingChoice === option.value;
              return (
                <label key={option.value} className={radioPillClass(checked)}>
                  <input
                    type="radio"
                    name="ceilingChoice"
                    className="sr-only"
                    value={option.value}
                    checked={checked}
                    onChange={() => {
                      const fields = fieldsOfChoice(option.value, ceilingQuestion);
                      setValue('excludeFromBudget', fields.excludeFromBudget);
                      setValue('spendingMonth', fields.spendingMonth);
                    }}
                  />
                  {option.label}
                </label>
              );
            })}
          </div>
          <p id="ceilingChoice-hint" className="text-xs text-muted-foreground" aria-live="polite">
            {describeCeilingChoice(ceilingChoice, ceilingQuestion, accountDayIso, savedSetAsideMonth(expense))}
          </p>
        </fieldset>
      )}
      {!ceilingQuestion && ownsBudgetSwitch && selectedType !== 'income' && selectedType !== 'transfer' && (
        <div className="space-y-1">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              id="excludeFromBudget"
              className="h-4 w-4 rounded"
              checked={!!watchedExcludeFromBudget}
              onChange={(event) => {
                setValue('excludeFromBudget', event.target.checked);
                // A month chosen before the date moved is kept in the form («So il giorno» starts from today, § 9.4)
                // and dropped by the save; answering the switch answers the question too.
                setValue('spendingMonth', '');
              }}
            />
            <span>{EXPENSE_BUDGET_EXCLUSION_LABEL}</span>
          </label>
          <p id="excludeFromBudget-hint" className="text-xs text-muted-foreground">
            {EXPENSE_BUDGET_EXCLUSION_HINT}
            {(selectedIsRecurring || watchedIsInstallment) && ` ${EXPENSE_BUDGET_EXCLUSION_SERIES_HINT}`}
          </p>
        </div>
      )}

      {/* ---- Divisione: di chi è questa voce (feature-gated) ----
          In the MAIN body and not behind «Impostazioni avanzate», unlike the cost centre: in a
          household that splits its spending this is touched on most rows, and the default
          («In comune») is the one that costs no interaction at all.
          Native radios rather than the SegmentedPill primitive — this picks a VALUE, not a
          panel, so `role=radio` is what a screen reader should meet, and the browser gives the
          arrow-key behaviour for free. */}
      {splitEnabled && familyMembers.length > 0 && selectedType !== 'transfer' && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium leading-none">
            {selectedType === 'income' ? 'Entrata di' : 'Spesa di'}
          </legend>
          <div className="flex flex-wrap gap-2">
            {[{ id: '', name: 'In comune' }, ...familyMembers].map((option) => {
              const checked = personalMemberId === option.id;
              return (
                <label
                  key={option.id || '__common__'}
                  className={radioPillClass(checked)}
                >
                  <input
                    type="radio"
                    name="personalMemberId"
                    className="sr-only"
                    value={option.id}
                    checked={checked}
                    onChange={() => setPersonalMemberId(option.id)}
                  />
                  {option.name}
                </label>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground">
            {selectedType === 'income'
              ? 'Gli stipendi intestati a una persona danno le quote della Divisione.'
              : 'Le voci in comune si dividono in proporzione agli stipendi; le personali restano a chi le ha fatte.'}
          </p>
        </fieldset>
      )}

      {/* ================================================================
          IMPOSTAZIONI AVANZATE
      ================================================================ */}
      <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className={cn(
              'group w-full flex items-center justify-between px-4 py-3',
              'rounded-xl border border-border/60 bg-muted/20',
              'text-sm font-medium hover:bg-muted/40 transition-colors duration-150',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
            )}
          >
            <span>Impostazioni avanzate</span>
            <ChevronDown
              className={cn(
                'h-4 w-4 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none',
                'group-data-[state=open]:rotate-180',
              )}
            />
          </button>
        </CollapsibleTrigger>

        <CollapsibleContent className="space-y-5 pt-4">

          {/* ---- Centro di costo (feature-gated) ---- */}
          {costCentersEnabled && linkableCostCenters.length > 0 && (
            <div className="space-y-2">
              <Label htmlFor="costCenter">Centro di Costo</Label>
              <Select value={selectedCostCenterId} onValueChange={setSelectedCostCenterId}>
                <SelectTrigger id="costCenter">
                  <SelectValue placeholder="Nessun centro di costo" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Nessun centro di costo</SelectItem>
                  {linkableCostCenters.map((center) => (
                    <SelectItem key={center.id} value={center.id}>
                      <span className="flex items-center gap-2">
                        {/* The stored colour is a SLOT («chart-1»), not a CSS colour: painted as it
                            is, the dot was invisible. Same resolver, same swatch as the Centri tile. */}
                        <span
                          className="inline-block h-2 w-2 shrink-0 rounded-[2px]"
                          style={{ background: resolveCostCenterColor(center.color, center.id, chartColors) }}
                          aria-hidden="true"
                        />
                        {center.name}
                        {center.archivedAt && <span className="text-muted-foreground">· archiviato</span>}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* ---- Link ---- */}
          <div className="space-y-2">
            <Label htmlFor="link">
              Link
              <span className="text-muted-foreground font-normal ml-1">(opzionale)</span>
            </Label>
            <Input
              id="link"
              type="url"
              {...register('link')}
              aria-invalid={errors.link ? true : undefined}
              placeholder="https://www.amazon.it/ordini/..."
              className={errors.link ? 'border-destructive' : ''}
            />
            {errors.link && (
              <p className="text-sm text-destructive">{errors.link.message}</p>
            )}
          </div>

          {/* ---- Acquisto rateale (solo spese variabili/fisse, solo creazione) ---- */}
          {!expense && !isRenewal && !undated && (selectedType === 'variable' || selectedType === 'fixed') && (
            <div className="space-y-4 rounded-xl border border-border/60 bg-muted/30 p-4">
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <Label htmlFor="isInstallment" className="text-sm font-medium cursor-pointer">
                    Acquisto rateale
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Crea rate mensili con importi personalizzabili
                  </p>
                </div>
                <Switch
                  id="isInstallment"
                  checked={watchedIsInstallment || false}
                  onCheckedChange={(checked) => {
                    setValue('isInstallment', checked);
                    if (checked) {
                      setValue('isRecurring', false);
                      setValue('installmentMode', 'auto');
                      setValue('installmentStartDate', getValues('date'));
                      // Carry over an amount already typed before the toggle was flipped —
                      // the field is hidden from here on, so this is its last chance to
                      // become the plan's total instead of being silently dropped.
                      const currentAmount = getValues('amount');
                      if (!isEmptyDraft(currentAmount)) setValue('installmentTotalAmount', currentAmount);
                    }
                  }}
                />
              </div>

              {watchedIsInstallment && (
                <Tabs
                  value={watchedInstallmentMode ?? 'auto'}
                  onValueChange={(mode) =>
                    setValue('installmentMode', mode as 'auto' | 'manual')
                  }
                >
                  <TabsList className="grid w-full grid-cols-2">
                    <TabsTrigger value="auto">Calcolo automatico</TabsTrigger>
                    <TabsTrigger value="manual">Importi personalizzati</TabsTrigger>
                  </TabsList>

                  <TabsContent value="auto" className="space-y-4 mt-4">
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label htmlFor="installmentTotalAmount">Importo totale *</Label>
                        <EuroField control={control} name="installmentTotalAmount" id="installmentTotalAmount" placeholder="333,41" />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="installmentCount">Numero di rate *</Label>
                        <Input
                          id="installmentCount"
                          // eslint-disable-next-line no-restricted-syntax -- count or day of month
                          type="number"
                          min="2"
                          max="60"
                          placeholder="5"
                          {...register('installmentCount', { valueAsNumber: true })}
                          aria-invalid={errors.installmentCount ? true : undefined}
                          aria-describedby={errors.installmentCount ? 'installmentCount-error' : undefined}
                        />
                        {errors.installmentCount && (
                          <p id="installmentCount-error" role="alert" className="text-sm text-destructive">{errors.installmentCount.message}</p>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="installmentStartDate">Prima rata il *</Label>
                      <Controller
                        control={control}
                        name="installmentStartDate"
                        render={({ field }) => (
                          <DateField
                            id="installmentStartDate"
                            value={field.value ? format(field.value, 'yyyy-MM-dd') : ''}
                            onChange={(iso) => {
                              if (!iso) return;
                              const date = new Date(iso + 'T00:00:00');
                              if (!Number.isNaN(date.getTime())) field.onChange(date);
                            }}
                            onBlur={field.onBlur}
                          />
                        )}
                      />
                    </div>

                    {!isEmptyDraft(watchedInstallmentTotalAmount) && (watchedInstallmentCount ?? 0) > 1 && (
                      <div className="p-3 rounded-lg bg-primary/5 border border-primary/10">
                        <p className="text-xs font-medium text-muted-foreground mb-1.5">
                          Divisione
                        </p>
                        <InstallmentPreview
                          total={readableValue(watchedInstallmentTotalAmount)}
                          count={watchedInstallmentCount ?? 2}
                        />
                      </div>
                    )}
                  </TabsContent>

                  <TabsContent value="manual" className="space-y-4 mt-4">
                    {/* The total lives here too, not only in «auto»: it is the ONE place that
                        declares what the purchase costs, and the seed «Genera campi rate»
                        divides. The per-instalment fields below still win on save. */}
                    <div className="space-y-2">
                      <Label htmlFor="installmentTotalAmountManual">Importo totale *</Label>
                      <EuroField control={control} name="installmentTotalAmount" id="installmentTotalAmountManual" placeholder="333,41" />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label htmlFor="installmentCountManual">Numero di rate *</Label>
                        <Input
                          id="installmentCountManual"
                          // eslint-disable-next-line no-restricted-syntax -- count or day of month
                          type="number"
                          min="2"
                          max="60"
                          placeholder="5"
                          {...register('installmentCount', { valueAsNumber: true })}
                          aria-invalid={errors.installmentCount ? true : undefined}
                          aria-describedby={errors.installmentCount ? 'installmentCountManual-error' : undefined}
                        />
                        {errors.installmentCount && (
                          <p id="installmentCountManual-error" role="alert" className="text-sm text-destructive">{errors.installmentCount.message}</p>
                        )}
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="installmentStartDateManual">Prima rata il *</Label>
                        <Controller
                          control={control}
                          name="installmentStartDate"
                          render={({ field }) => (
                            <DateField
                              id="installmentStartDateManual"
                              value={field.value ? format(field.value, 'yyyy-MM-dd') : ''}
                              onChange={(iso) => {
                                if (!iso) return;
                                const date = new Date(iso + 'T00:00:00');
                                if (!Number.isNaN(date.getTime())) field.onChange(date);
                              }}
                              onBlur={field.onBlur}
                            />
                          )}
                        />
                      </div>
                    </div>

                    {(watchedInstallmentCount ?? 0) > 1 && (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            const count = getValues('installmentCount') ?? NaN;
                            const total = getValues('installmentTotalAmount');
                            const problem = draftProblem(total, EURO, INSTALLMENT_TOTAL_LIMITS);
                            const value = readableValue(total);
                            if (problem !== null || value === null) {
                              setError('installmentTotalAmount', { type: 'custom', message: problem ?? undefined }, { shouldFocus: true });
                              return;
                            }
                            const countProblem = installmentCountProblem(count);
                            if (countProblem !== null) {
                              setError('installmentCount', { type: 'custom', message: countProblem }, { shouldFocus: true });
                              return;
                            }
                            clearErrors(['installmentTotalAmount', 'installmentCount', 'installmentAmounts']);
                            setValue('installmentAmounts', splitIntoInstallments(value, count).map((each) => seedDraft(each, EURO)));
                          }}
                        >
                          Genera campi rate
                        </Button>

                        {watchedInstallmentAmounts &&
                          watchedInstallmentAmounts.length > 0 && (
                            <div className="-m-1 max-h-[240px] space-y-2 overflow-y-auto p-1">
                              {instalments.map(
                                (_, index) => {
                                  const installmentDate = calculateInstallmentDate(
                                    watchedInstallmentStartDate || new Date(),
                                    index
                                  );
                                  return (
                                    <div key={`installment-${index}`} className="flex items-center gap-2">
                                      <Label className="w-36 text-sm shrink-0 text-muted-foreground">
                                        Rata {index + 1} (
                                        {format(installmentDate, 'MMM yyyy', {
                                          locale: it,
                                        })}
                                        ):
                                      </Label>
                                      <div className="min-w-0 flex-1 space-y-1">
                                        <EuroField control={control} name={`installmentAmounts.${index}`} ariaLabel={`Rata ${index + 1}`} placeholder="0,00" />
                                      </div>
                                    </div>
                                  );
                                }
                              )}
                            </div>
                          )}

                        {watchedInstallmentAmounts &&
                          watchedInstallmentAmounts.length > 0 && (
                            <div className="flex justify-end px-1">
                              <span className="text-sm font-medium font-mono">
                                Totale: {installmentSum === null ? '—' : formatCurrency(installmentSum)}
                              </span>
                            </div>
                          )}
                        {installmentsError && (
                          <div role="alert" className="space-y-2">
                            <p className="text-sm text-destructive">{installmentsError}</p>
                            {installmentSum !== null && installmentSum > 0 && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-11 pointer-fine:h-8"
                                onClick={() => {
                                  setValue('installmentTotalAmount', seedDraft(installmentSum, EURO));
                                  clearErrors(['installmentTotalAmount', 'installmentAmounts']);
                                }}
                              >
                                Usa la somma come totale
                              </Button>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </TabsContent>
                </Tabs>
              )}

              {watchedIsInstallment && (
                <div className="space-y-3 border-t border-border/60 pt-4">
                  <DebitCheckRow
                    checked={watchedAskDebitCheck !== false}
                    onCheckedChange={(checked) => setValue('askDebitCheck', checked)}
                    hint={DEBIT_CHECK_CREATE_HINT}
                  />
                </div>
              )}
            </div>
          )}

          {/* ---- Ricorrenza (spese fisse/variabili/debiti, solo creazione) ----
               One toggle, not one per cadence: the two are mutually exclusive, and two
               switches kept out of sync by hand are a state machine the user has to run.
               `canTypeRecur` is the single source on which types may recur. */}
          {canTypeRecur(selectedType) && !expense && !undated && (
            <div className="space-y-4 rounded-xl border border-border/60 bg-muted/30 p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <Label htmlFor="isRecurring" className="text-sm font-medium cursor-pointer">
                    Ricorrenza
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Crea questa voce in anticipo per più mesi o più anni
                  </p>
                </div>
                <Switch
                  id="isRecurring"
                  checked={selectedIsRecurring || false}
                  onCheckedChange={(checked) => {
                    setValue('isRecurring', checked);
                    if (checked) setValue('isInstallment', false);
                  }}
                  disabled={watchedIsInstallment || isRenewal}
                />
              </div>

              {selectedIsRecurring && (
                <div className="space-y-4">
                  <Controller
                    control={control}
                    name="recurringFrequency"
                    render={({ field }) => (
                      <SegmentedPill size="sm"
                        options={RECURRENCE_FREQUENCY_OPTIONS}
                        value={field.value ?? DEFAULT_RECURRENCE_FREQUENCY}
                        onChange={(next) => {
                          field.onChange(next);
                          // The count means months on one cadence and years on the other, so
                          // carrying "12" across the switch would silently turn a year of
                          // payments into twelve. Re-propose the new cadence's default, but
                          // only while the user is still sitting on the old one's.
                          if (getValues('recurringCount') === DEFAULT_RECURRENCE_COUNT[recurringFrequency]) {
                            setValue('recurringCount', DEFAULT_RECURRENCE_COUNT[next]);
                          }
                        }}
                        layoutId="expense-recurrence-frequency"
                        ariaLabel="Cadenza della ricorrenza"
                      />
                    )}
                  />

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="recurringCount">
                        {recurringFrequency === 'yearly' ? 'Numero di anni *' : 'Numero di mesi *'}
                      </Label>
                      <Input
                        id="recurringCount"
                        // eslint-disable-next-line no-restricted-syntax -- count or day of month
                        type="number"
                        min="1"
                        max={MAX_RECURRENCE_OCCURRENCES[recurringFrequency]}
                        {...register('recurringCount', { valueAsNumber: true })}
                        aria-invalid={errors.recurringCount ? true : undefined}
                        className={errors.recurringCount ? 'border-destructive' : ''}
                      />
                      {errors.recurringCount && (
                        <p className="text-sm text-destructive">
                          {errors.recurringCount.message}
                        </p>
                      )}
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="recurringDay">Giorno del mese *</Label>
                      <Input
                        id="recurringDay"
                        // eslint-disable-next-line no-restricted-syntax -- count or day of month
                        type="number"
                        min="1"
                        max="31"
                        {...register('recurringDay', { valueAsNumber: true })}
                        aria-invalid={errors.recurringDay ? true : undefined}
                        className={errors.recurringDay ? 'border-destructive' : ''}
                      />
                      {errors.recurringDay && (
                        <p className="text-sm text-destructive">
                          {errors.recurringDay.message}
                        </p>
                      )}
                      <p className="text-xs text-muted-foreground">
                        {recurringFrequency === 'yearly'
                          ? 'Es: il 10 dello stesso mese, ogni anno'
                          : 'Es: il 10 di ogni mese'}
                      </p>
                    </div>
                  </div>

                  {/* The series is materialised as real future-dated rows, so it shows up in
                      Cashflow and Analisi straight away. Stating it costs one line; letting
                      the user discover it from an unexpected projection costs their trust. */}
                  {recurrencePreview && (
                    <p className="text-xs text-muted-foreground">{recurrencePreview}</p>
                  )}

                  <div className="border-t border-border/60 pt-4">
                    <DebitCheckRow
                      checked={watchedAskDebitCheck !== false}
                      onCheckedChange={(checked) => setValue('askDebitCheck', checked)}
                      hint={DEBIT_CHECK_CREATE_HINT}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ---- Serie (modifica di una voce di una ricorrenza o di una rata) ----
               The switch of a series that exists: it writes every row of the series on save
               (`setSeriesDebitCheck`), not just this one. Fees and transfers belong to no series. */}
          {expense && (expense.recurringParentId || expense.installmentParentId) && (
            <div className="space-y-3 rounded-xl border border-border/60 bg-muted/30 p-4">
              <div className="space-y-0.5">
                <p className="text-sm font-medium">Serie</p>
                <p className="text-xs text-muted-foreground">{describeSeries(expense)}</p>
              </div>
              <DebitCheckRow
                checked={watchedAskDebitCheck !== false}
                onCheckedChange={(checked) => setValue('askDebitCheck', checked)}
                hint={DEBIT_CHECK_EDIT_HINT}
              />
            </div>
          )}

        </CollapsibleContent>
      </Collapsible>

    </form>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------
const EMPTY_CATEGORIES: ExpenseCategory[] = [];
const EMPTY_ASSETS: Asset[] = [];
const EMPTY_COST_CENTERS: CostCenter[] = [];
const EMPTY_FAMILY_MEMBERS: FamilyMember[] = [];

export function ExpenseDialog({ open, onClose, expense, renewalOf = null, onSuccess, returnFocusTo }: Readonly<ExpenseDialogProps>) {
  const isRenewal = !expense && !!renewalOf;
  const { user } = useAuth();
  const { ownerId } = useActiveAccount();
  const queryClient = useQueryClient();

  // The modal's reading IS the status line: what the form wants, what it is doing, how it went.
  const [status, setStatus] = useState<ModalStatus>({ phase: 'idle' });

  // The four reads — categories, assets, settings, cost centres — from the keys every page shares
  // (2026-09-29), only while the dialog is open: on Cashflow they are already in the cache, so
  // «Nuova spesa» opens with nothing to wait for. Until 2026-09-29 each opening read them again.
  const readsEnabled = open && !!user;
  const { data: categories = EMPTY_CATEGORIES, isLoading: loadingCategories } = useExpenseCategories(ownerId, { enabled: readsEnabled });
  const { data: allAssets = EMPTY_ASSETS } = useAssets(ownerId, { enabled: readsEnabled });
  const { data: settings } = useSettings(ownerId, { enabled: readsEnabled });
  const { data: costCenters = EMPTY_COST_CENTERS } = useCostCenters(ownerId, { enabled: readsEnabled });
  const cashAssets = useMemo(() => allAssets.filter((a) => a.type === 'cash' && a.assetClass === 'cash'), [allAssets]);
  // Where a transfer can land: the accounts, and the properties whose value lives in `quantity`
  // at price 1 (as the form writes them) — a deposit on a house moves the account's money into
  // the property's value (2026-10-10). A property priced otherwise cannot take a euro delta.
  const transferDestinations = useMemo(
    () => ({
      accounts: cashAssets,
      properties: allAssets.filter((a) => a.type === 'realestate' && a.assetClass === 'realestate' && a.currentPrice === 1),
    }),
    [allAssets, cashAssets]
  );
  // Loans a debt row can repay. A loan already named by the row stays listed even once its debt
  // is repaid (and so does a property the migration has not reached).
  const loans = useMemo(() => allAssets.filter((a) => isRepayableDebt(a) || a.id === expense?.debtAssetId), [allAssets, expense?.debtAssetId]);
  // A fee row names the row it was charged for and takes no fee of its own.
  const isFeeRowEdit = !!expense && isFeeRow(expense);
  const defaultDebitCashAssetId = settings?.defaultDebitCashAssetId || '__none__';
  const defaultCreditCashAssetId = settings?.defaultCreditCashAssetId || '__none__';
  const costCentersEnabled = settings?.costCentersEnabled ?? false;
  const [selectedCostCenterId, setSelectedCostCenterId] = useState<string>('__none__');
  // Divisione: '' is «in comune», the default. Stored as its own state rather than a form field
  // because it is not validated and has no error state — same shape as the cost centre above.
  const splitEnabled = settings?.expenseSplitEnabled ?? false;
  const spendingRolesEnabled = settings?.spendingRolesEnabled ?? false;
  const familyMembers = useMemo(() => settings?.familyMembers ?? EMPTY_FAMILY_MEMBERS, [settings]);
  const [personalMemberId, setPersonalMemberId] = useState<string>('');
  // Where a new fee lands (Impostazioni › Cashflow), read with the other settings; null until the
  // settings document has answered (the field waits, it does not guess).
  const feeSettings = useMemo<ExpenseFeeSettings | null>(
    () => (settings === undefined ? null : { transferFeeCategoryId: settings?.transferFeeCategoryId, transferFeeSubCategoryId: settings?.transferFeeSubCategoryId }),
    [settings],
  );
  // The fee row the edited row already carries, stored WITH the row it was read for
  // (doc/guide/convenzioni.md § React Query and Derived State → state belonging to a subject): a stale read falls back to «loading».
  const [savedFeeRead, setSavedFeeRead] = useState<{ expenseId: string; failed: boolean; fee: Expense | null } | null>(null);
  // Whether the edited fee follows its row, stored with the fee it was read for: until it is known there is no switch.
  const [feeFollowsRead, setFeeFollowsRead] = useState<{ expenseId: string; follows: boolean } | null>(null);
  const [categoryDialogOpen, setCategoryDialogOpen] = useState(false);
  const [categoryInitialName, setCategoryInitialName] = useState('');
  const [categoryEditTarget, setCategoryEditTarget] = useState<ExpenseCategory | null>(null);
  const [subCategoryInitialName, setSubCategoryInitialName] = useState('');
  const [advancedOpen, setAdvancedOpen] = useState(() => isAdvancedPrePopulated(expense));
  // 1 = type picker, 2 = form. Edit mode never leaves step 2 (see the file header).
  const [step, setStep] = useState<1 | 2>(() => (expense || renewalOf ? 2 : 1));

  const form = useForm<ExpenseFormInput, unknown, ExpenseFormValues>({
    resolver: zodResolver(expenseSchema),
    defaultValues: {
      type: 'variable',
      currency: 'EUR',
      date: new Date(),
      isRecurring: false,
      recurringFrequency: DEFAULT_RECURRENCE_FREQUENCY,
      recurringCount: DEFAULT_RECURRENCE_COUNT[DEFAULT_RECURRENCE_FREQUENCY],
      isInstallment: false,
      installmentMode: 'auto',
      installmentCount: 2,
      amount: EMPTY_DRAFT,
      installmentTotalAmount: EMPTY_DRAFT,
      installmentAmounts: [],
      linkedCashAssetId: '__none__',
      transferCashAssetId: '__none__',
      fee: EMPTY_DRAFT,
      debtAssetId: '__none__',
      isDebtPayoff: false,
    },
  });
  const { reset, setValue, getValues, control, formState: { isSubmitting } } = form;

  const selectedType = useWatch({ control, name: 'type' }) as ExpenseType;
  const selectedCategoryId = useWatch({ control, name: 'categoryId' });
  const selectedIsRecurring = useWatch({ control, name: 'isRecurring' });
  const selectedRecurringFrequency = useWatch({ control, name: 'recurringFrequency' });
  const selectedRecurringCount = useWatch({ control, name: 'recurringCount' });
  const selectedRecurringDay = useWatch({ control, name: 'recurringDay' });
  const selectedDate = useWatch({ control, name: 'date' });
  const watchedIsInstallment = useWatch({ control, name: 'isInstallment' });
  const watchedInstallmentCount = useWatch({ control, name: 'installmentCount' });
  const watchedInstallmentMode = useWatch({ control, name: 'installmentMode' });
  const watchedInstallmentTotalAmount = useWatch({ control, name: 'installmentTotalAmount' });
  const watchedInstallmentStartDate = useWatch({ control, name: 'installmentStartDate' });
  const watchedInstallmentAmounts = useWatch({ control, name: 'installmentAmounts' });
  const watchedLinkedCashAssetId = useWatch({ control, name: 'linkedCashAssetId' });
  const watchedTransferCashAssetId = useWatch({ control, name: 'transferCashAssetId' });
  const watchedSubCategoryId = useWatch({ control, name: 'subCategoryId' });
  const watchedFee = useWatch({ control, name: 'fee' });
  const watchedDebtAssetId = useWatch({ control, name: 'debtAssetId' });
  const watchedIsDebtPayoff = useWatch({ control, name: 'isDebtPayoff' });
  const watchedExcludeFromBudget = useWatch({ control, name: 'excludeFromBudget' });
  const watchedAskDebitCheck = useWatch({ control, name: 'askDebitCheck' });
  const watchedAmount = useWatch({ control, name: 'amount' });
  const watchedNoDay = useWatch({ control, name: 'noDay' });
  const watchedExpectedFrom = useWatch({ control, name: 'expectedFrom' });
  const watchedExpectedUntil = useWatch({ control, name: 'expectedUntil' });

  const isEdit = !!expense;

  // «Non so il giorno» is for ONE spending row (§ 5.4): not a series or a plan, not a fee, not a row with one.
  const isSeriesEdit = !!expense && !!(expense.recurringParentId || expense.installmentParentId || expense.isRecurring || expense.isInstallment);
  const canOfferNoDay =
    canLackDay(selectedType) &&
    !renewalOf &&
    !selectedIsRecurring &&
    !watchedIsInstallment &&
    !isSeriesEdit &&
    !isFeeRowEdit &&
    !expense?.feeOfTradeId &&
    !expense?.transferFeeExpenseId;
  // Null while its row is being read, or could not be.
  const feeFollows = isFeeRowEdit && feeFollowsRead?.expenseId === expense?.id ? (feeFollowsRead?.follows ?? null) : null;
  const undated = canOfferNoDay && !!watchedNoDay;

  const ceiling = useCeilingQuestion(control, {
    expense,
    undated,
    isPartOfAnother: !!selectedIsRecurring || !!watchedIsInstallment || isSeriesEdit || isFeeRowEdit || !!expense?.feeOfTradeId || !!renewalOf,
  });

  const toggleNoDay = () => {
    const todayIso = getItalyDateIso(new Date());
    if (!undated) {
      const written = getValues('date');
      const period = initialExpectedPeriod(written ? format(written, 'yyyy-MM-dd') : null, todayIso);
      setValue('expectedFrom', period.from);
      setValue('expectedUntil', period.until);
      setValue('noDay', true);
      // The field goes off screen: what it held is not saved, and must not refuse the save either.
      setValue('fee', EMPTY_DRAFT);
      return;
    }
    // «So il giorno»: today, and the account a new row would open on.
    setValue('noDay', false);
    setValue('date', new Date());
    setValue('linkedCashAssetId', defaultDebitCashAssetId);
  };

  /**
   * What the series will actually write, in one sentence.
   *
   * The occurrences are real documents, not a rule: the user is about to add up to 360 rows to
   * their Cashflow, and the span they cover is the only thing that makes that number legible.
   * Built from the SAME `buildRecurrenceDates` the service uses, so the preview cannot promise
   * a last payment the write then places somewhere else.
   */
  const recurrencePreview = useMemo(() => {
    if (!selectedIsRecurring || !selectedDate || !selectedRecurringCount) return null;
    const frequency = selectedRecurringFrequency ?? DEFAULT_RECURRENCE_FREQUENCY;
    if (
      !Number.isFinite(selectedRecurringCount) ||
      selectedRecurringCount < 1 ||
      selectedRecurringCount > MAX_RECURRENCE_OCCURRENCES[frequency]
    ) {
      return null;
    }
    const dates = buildRecurrenceDates({
      start: selectedDate,
      frequency,
      count: selectedRecurringCount,
      dayOfMonth: selectedRecurringDay,
    });
    if (dates.length === 0) return null;
    const first = format(dates[0], 'dd/MM/yyyy');
    const last = format(dates[dates.length - 1], 'dd/MM/yyyy');
    if (dates.length === 1) return `Verrà creata 1 voce, il ${first}.`;
    return `Verranno create ${dates.length} voci, dal ${first} al ${last}.`;
  }, [
    selectedIsRecurring,
    selectedDate,
    selectedRecurringFrequency,
    selectedRecurringCount,
    selectedRecurringDay,
  ]);

  // A category written from here (a new one, the transfer stub) reaches the key every reader
  // shares: an invalidation, never a private copy of the list.
  const loadCategories = useCallback(
    () => queryClient.invalidateQueries({ queryKey: queryKeys.expenses.categories(ownerId || '') }),
    [queryClient, ownerId],
  );

  // The transfer category id fetched during THIS opening (see the auto-set effect below).
  const transferCategoryIdRef = useRef<string | null>(null);

  // The step, the status line, the advanced disclosure and the two non-form fields belong to
  // one opening over one row: they are adjusted during render when `open` or `expense` changes
  // (React's "adjusting state when a prop changes"), never from an effect
  // (`react-hooks/set-state-in-effect`). Re-running on every open is what makes a second
  // "nuova voce" start from the picker again — `expense` stays null between opens. The form
  // itself is reset in the effect further down: `reset` is not a state setter.
  const [openSubject, setOpenSubject] = useState<{
    open: boolean;
    expense: Expense | null | undefined;
    renewalOf: RenewalRequest | null;
  } | null>(null);
  if (!openSubject || openSubject.open !== open || openSubject.expense !== expense || openSubject.renewalOf !== renewalOf) {
    setOpenSubject({ open, expense, renewalOf });
    if (open) {
      setStatus({ phase: 'idle' });
      setStep(expense || renewalOf ? 2 : 1);
      const subject = expense ?? renewalOf?.template;
      setAdvancedOpen(isAdvancedPrePopulated(subject));
      setSelectedCostCenterId(subject?.costCenterId || '__none__');
      setPersonalMemberId(subject?.personalMemberId || '');
    }
  }

  useEffect(() => {
    if (!open) return;
    transferCategoryIdRef.current = null; // Reset transfer category cache on dialog open
  }, [open, expense]);

  useEffect(() => {
    if (!expense && !renewalOf) {
      setValue('subCategoryId', '');
    }
  }, [selectedCategoryId, expense, renewalOf, setValue]);

  // Auto-set transfer category when type changes to 'transfer'.
  // Guard with a ref to avoid re-fetching if the user toggles type back and forth.
  // Runs in edit mode too (a row re-typed INTO a transfer needs a transfer category),
  // but never overrides a transfer category already in place — whether the row's own
  // (transfer → transfer edits) or one the user picked by hand.
  useEffect(() => {
    if (selectedType === 'transfer' && user && ownerId && open) {
      const currentCategoryId = getValues('categoryId');
      if (categories.some((c) => c.id === currentCategoryId && c.type === 'transfer')) {
        return;
      }
      if (transferCategoryIdRef.current) {
        // Already fetched in this dialog session — reuse cached ID
        setValue('categoryId', transferCategoryIdRef.current);
        return;
      }
      // Use the already-loaded category list first to avoid an unnecessary Firestore
      // write (ensureTransferCategory creates the stub even on dialog cancel).
      const existingTransferCat = categories.find(c => c.type === 'transfer');
      if (existingTransferCat) {
        transferCategoryIdRef.current = existingTransferCat.id;
        setValue('categoryId', existingTransferCat.id);
        return;
      }
      ensureTransferCategory(ownerId).then((catId) => {
        transferCategoryIdRef.current = catId;
        setValue('categoryId', catId);
        loadCategories();
      }).catch(console.error);
    }
  }, [selectedType, user, ownerId, open, getValues, setValue, categories, loadCategories]);

  useEffect(() => {
    if (!open) return;
    if (expense) {
      reset({
        type: expense.type,
        categoryId: expense.categoryId,
        subCategoryId: expense.subCategoryId || '',
        amount: seedDraft(Math.abs(expense.amount), EURO),
        installmentTotalAmount: EMPTY_DRAFT,
        currency: expense.currency,
        date: expense.date,
        notes: expense.notes || '',
        link: expense.link || '',
        isRecurring: expense.isRecurring || false,
        recurringFrequency: resolveRecurrenceFrequency(expense.recurringFrequency),
        recurringDay: expense.recurringDay,
        // The length of a saved series is not editable from a single row: the toggle and its
        // fields are creation-only. 1 keeps the value valid without implying anything.
        recurringCount: 1,
        linkedCashAssetId: expense.linkedCashAssetId || '__none__',
        transferCashAssetId: expense.transferCashAssetId || '__none__',
        // Filled in when the fee row has been read (the effect below).
        fee: EMPTY_DRAFT,
        debtAssetId: expense.debtAssetId || '__none__',
        isDebtPayoff: expense.isDebtPayoff === true,
        excludeFromBudget: expense.excludeFromBudget === true,
        // A fee's month is its parent's: carried through at the save, not a field here.
        spendingMonth: isFeeRow(expense) ? '' : (savedSetAsideMonth(expense) ?? ''),
        askDebitCheck: expense.debitCheckOff !== true,
        noDay: hasNoDay(expense),
        expectedFrom: hasNoDay(expense) ? expense.expectedFrom : '',
        expectedUntil: hasNoDay(expense) ? untilMonthOf(expense) : '',
        savedExpectedFrom: expense.expectedFrom,
      });
    } else if (renewalOf) {
      // «Rinnova con modifiche»: the series' last row as the form's start, the dates from the month after it.
      const template = renewalOf.template;
      reset({
        type: template.type,
        categoryId: template.categoryId,
        subCategoryId: template.subCategoryId || '',
        amount: seedDraft(Math.abs(template.amount), EURO),
        installmentTotalAmount: EMPTY_DRAFT,
        currency: template.currency,
        date: renewalOf.startDate,
        notes: template.notes || '',
        link: template.link || '',
        isRecurring: true,
        recurringFrequency: resolveRecurrenceFrequency(template.recurringFrequency),
        recurringDay: template.recurringDay ?? template.date.getDate(),
        recurringCount: renewalOf.term,
        linkedCashAssetId: template.linkedCashAssetId || '__none__',
        transferCashAssetId: '__none__',
        // Filled in when the template's fee row has been read (the effect below).
        fee: EMPTY_DRAFT,
        debtAssetId: template.debtAssetId || '__none__',
        isDebtPayoff: false,
        excludeFromBudget: template.excludeFromBudget === true,
        spendingMonth: '',
        askDebitCheck: template.debitCheckOff !== true,
      });
    } else {
      reset({
        type: 'variable',
        categoryId: '',
        subCategoryId: '',
        amount: EMPTY_DRAFT,
        installmentTotalAmount: EMPTY_DRAFT,
        currency: 'EUR',
        date: new Date(),
        notes: '',
        link: '',
        isRecurring: false,
        recurringFrequency: DEFAULT_RECURRENCE_FREQUENCY,
        recurringDay: new Date().getDate(),
        recurringCount: DEFAULT_RECURRENCE_COUNT[DEFAULT_RECURRENCE_FREQUENCY],
        linkedCashAssetId: '__none__',
        transferCashAssetId: '__none__',
        fee: EMPTY_DRAFT,
        debtAssetId: '__none__',
        isDebtPayoff: false,
        excludeFromBudget: false,
        spendingMonth: '',
        askDebitCheck: true,
        noDay: false,
        expectedFrom: '',
        expectedUntil: '',
      });
    }
  }, [expense, renewalOf, reset, open]);

  // A NEW row opens on the default account of its type (Impostazioni › Cashflow) once the settings
  // have answered. Declared AFTER the reset effect above, so in the commit that opens the dialog
  // the reset clears the field first and this fills it — the order the old async loader had.
  useEffect(() => {
    if (!open || expense || renewalOf || !settings) return;
    const currentType = getValues('type');
    const defaultId = currentType === 'income' ? defaultCreditCashAssetId : defaultDebitCashAssetId;
    if (defaultId !== '__none__') setValue('linkedCashAssetId', defaultId);
  }, [open, expense, renewalOf, settings, defaultCreditCashAssetId, defaultDebitCashAssetId, getValues, setValue]);

  // The fee row of an edited row is read at each opening and its amount put in the field:
  // the fee is edited FROM its parent (lib/utils/expenseFee.ts). Promise-style, so the setters
  // run inside `.then` (see `loadCashAssets`), and after the reset above has cleared the field.
  useEffect(() => {
    if (!open || expense || !renewalOf?.template.transferFeeExpenseId) return;
    let cancelled = false;
    getFeeOf(renewalOf.template)
      .then((fee) => {
        // The field is open while the series' fee is read: a figure already typed stays.
        if (!cancelled && fee && !getValues('fee').edited) setValue('fee', seedDraft(Math.abs(fee.amount), EURO));
      })
      .catch((error) => console.error('Error loading the fee row of the series:', error));
    return () => {
      cancelled = true;
    };
  }, [open, expense, renewalOf, getValues, setValue]);

  useEffect(() => {
    if (!open || !expense || !expense.transferFeeExpenseId) return;
    let cancelled = false;
    getFeeOf(expense)
      .then((fee) => {
        if (cancelled) return;
        setSavedFeeRead({ expenseId: expense.id, failed: false, fee });
        if (fee) setValue('fee', seedDraft(Math.abs(fee.amount), EURO));
      })
      .catch((error) => {
        console.error('Error loading the fee row:', error);
        if (!cancelled) setSavedFeeRead({ expenseId: expense.id, failed: true, fee: null });
      });
    return () => {
      cancelled = true;
      // The reading belongs to this opening: the next one starts from «loading», or its empty field would delete the fee.
      setSavedFeeRead(null);
    };
  }, [open, expense, setValue]);

  useEffect(() => {
    if (!open || !expense || !isFeeRow(expense)) return;
    let cancelled = false;
    getFeeParentType(expense)
      .then((parentType) => {
        if (!cancelled) setFeeFollowsRead({ expenseId: expense.id, follows: feeFollowsItsRow(parentType) });
      })
      .catch((error) => console.error('Error loading the row of a fee:', error));
    return () => {
      cancelled = true;
      // The reading belongs to this opening: its row may have changed type before the next one, and that read may fail.
      setFeeFollowsRead(null);
    };
  }, [open, expense]);

  useEffect(() => {
    if (!expense && !renewalOf && open) {
      const defaultId =
        selectedType === 'income' ? defaultCreditCashAssetId : defaultDebitCashAssetId;
      if (defaultId !== '__none__') {
        setValue('linkedCashAssetId', defaultId);
      }
    }
  }, [defaultDebitCashAssetId, defaultCreditCashAssetId, selectedType, expense, renewalOf, open, setValue]);

  useEffect(() => {
    // A renewal keeps the series' own day: its first date can be a clamped one (the 30th of April for a 31st).
    if (selectedDate && selectedIsRecurring && !expense && !renewalOf) {
      setValue('recurringDay', selectedDate.getDate());
    }
  }, [selectedDate, selectedIsRecurring, expense, renewalOf, setValue]);

  const availableCategories = useMemo(
    () =>
      categories
        .filter((cat) => cat.type === selectedType)
        .sort((a, b) => a.name.localeCompare(b.name, 'it'))
        .map((cat) => {
          const LazyIcon = cat.icon ? getLazyIcon(cat.icon) : null;
          return {
            value: cat.id,
            label: cat.name,
            color: cat.color || 'var(--primary)',
            icon: LazyIcon ? (
              <Suspense fallback={<Tag className="h-3.5 w-3.5" aria-hidden="true" />}>
                <LazyIcon className="h-3.5 w-3.5" aria-hidden="true" />
              </Suspense>
            ) : undefined,
          };
        }),
    [categories, selectedType]
  );

  const selectedCategory = useMemo(
    () => categories.find((cat) => cat.id === selectedCategoryId),
    [categories, selectedCategoryId]
  );

  const availableSubCategories = useMemo(
    () =>
      (selectedCategory?.subCategories || [])
        .sort((a, b) => a.name.localeCompare(b.name, 'it'))
        .map((sub) => {
          const LazyIcon = sub.icon ? getLazyIcon(sub.icon) : null;
          return {
            value: sub.id,
            label: sub.name,
            icon: LazyIcon ? (
              <Suspense fallback={<Tag className="h-3.5 w-3.5" aria-hidden="true" />}>
                <LazyIcon className="h-3.5 w-3.5" aria-hidden="true" />
              </Suspense>
            ) : undefined,
          };
        }),
    [selectedCategory]
  );

  // The saved fee of an edited row: `ready` (read, or nothing to read), `loading` or `failed`.
  const savedFee = useMemo((): { state: 'ready' | 'loading' | 'failed'; fee: Expense | null } => {
    if (!expense || !expense.transferFeeExpenseId) return { state: 'ready', fee: null };
    if (savedFeeRead?.expenseId !== expense.id) return { state: 'loading', fee: null };
    return savedFeeRead.failed ? { state: 'failed', fee: null } : { state: 'ready', fee: savedFeeRead.fee };
  }, [expense, savedFeeRead]);

  const feeCategory = useMemo(
    () => resolveExpenseFeeCategory(categories, feeSettings),
    [categories, feeSettings]
  );

  // A saved fee keeps its own category, so it stays editable (and clearable) even after the
  // setting is removed; a new one needs the setting.
  const feeEnabled = savedFee.state === 'ready' && (savedFee.fee !== null || feeCategory !== null);
  const savedFeeAmount = savedFee.fee ? Math.abs(savedFee.fee.amount) : null;
  const feeHint =
    savedFee.state === 'loading'
      ? EXPENSE_FEE_READING
      : savedFee.state === 'failed'
        ? EXPENSE_FEE_UNREAD
        : describeExpenseFeeField({
            // Unreadable is not empty: the line keeps the saved fee instead of announcing its removal.
            amount: isUnreadable(watchedFee) ? savedFeeAmount : normalizeExpenseFee(readableValue(watchedFee)),
            categoryLabel: savedFee.fee
              ? expenseFeeCategoryLabel(savedFee.fee)
              : feeCategory
                ? expenseFeeCategoryLabel(feeCategory)
                : null,
            savedAmount: savedFeeAmount,
            type: selectedType,
            isSeries: !isEdit && (!!selectedIsRecurring || !!watchedIsInstallment),
          });

  const debtRepaymentHint = useMemo(() => {
    const loan = loans.find((asset) => asset.id === watchedDebtAssetId);
    if (!loan) return describeDebtRepaymentField({ loanName: null, debt: 0, instalment: null, split: null });
    const debt = debtBalanceOf(loan);
    const typed = readableValue(watchedAmount);
    const instalment = typed !== null && typed > 0 ? typed : null;
    const isPayoff = watchedIsDebtPayoff === true;
    return describeDebtRepaymentField({
      loanName: loan.name,
      debt,
      annualRatePct: loan.debtInterestRate,
      instalment,
      split: instalment === null ? null : splitInstalment(instalment, debt, loan.debtInterestRate, isPayoff),
      isPayoff,
    });
  }, [loans, watchedDebtAssetId, watchedAmount, watchedIsDebtPayoff]);

  const handleCategoryCreated = async () => {
    await loadCategories();
    setCategoryEditTarget(null);
    setSubCategoryInitialName('');
    setCategoryInitialName('');
  };

  const handleCreateCategory = (name: string) => {
    setCategoryEditTarget(null);
    setCategoryInitialName(name);
    setCategoryDialogOpen(true);
  };

  const handleCreateSubCategory = (name: string) => {
    if (!selectedCategory) return;
    setCategoryEditTarget(selectedCategory);
    setCategoryInitialName('');
    setSubCategoryInitialName(name);
    setCategoryDialogOpen(true);
  };

  /**
   * Field labels for the refusal sentence, in the words the form shows; a zod key that has no
   * control of its own (the instalment refine lands on the root) names the block.
   */
  const FIELD_LABELS: Partial<Record<string, string>> = {
    amount: 'Importo',
    date: 'Data',
    expectedFrom: 'Da',
    expectedUntil: 'Entro',
    categoryId: 'Categoria',
    subCategoryId: 'Sottocategoria',
    notes: 'Note',
    link: 'Link',
    linkedCashAssetId: selectedType === 'transfer' ? 'Conto di origine' : 'Conto',
    transferCashAssetId: 'Destinazione',
    fee: 'Commissione',
    debtAssetId: 'Prestito',
    installmentTotalAmount: 'Importo totale',
    installmentCount: 'Numero di rate',
    installmentStartDate: 'Prima rata',
    installmentAmounts: 'Importi delle rate',
    recurringCount: 'Occorrenze',
    recurringDay: 'Giorno del mese',
    '': 'Rate',
  };

  /**
   * A refused submit is a status of the form, so it lands in the reading line («Mancano 2 campi:
   * Importo e Categoria.», the Status-Is-The-Reading Rule) and the first refused field comes into
   * view — until 2026-09-14 the reading kept its idle sentence, zod said «Invalid input» in
   * English under the amount, and nothing scrolled.
   */
  const onInvalid = (fieldErrors: FieldErrors<ExpenseFormInput>) => {
    const values = getValues();
    const formEl = document.getElementById('expense-form');
    // The instalments share one key: the field is the first of them in error.
    const firstInstallment = Array.isArray(fieldErrors.installmentAmounts) ? fieldErrors.installmentAmounts.findIndex(Boolean) : 0;
    const nameOf = (key: string) => (key === 'installmentAmounts' ? `installmentAmounts.${firstInstallment}` : key);
    const fieldOf = (key: string) => (key ? formEl?.querySelector<HTMLElement>(`[name="${nameOf(key)}"], #${key}`) ?? null : null);
    // Named in the order the reader meets the fields, not in zod's.
    const keys = Object.keys(fieldErrors).sort((a, b) => {
      const ea = fieldOf(a);
      const eb = fieldOf(b);
      if (!ea || !eb) return ea ? -1 : eb ? 1 : 0;
      return ea.compareDocumentPosition(eb) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
    });
    const missing: string[] = [];
    const invalid: string[] = [];
    for (const key of keys) {
      const label = FIELD_LABELS[key] ?? key;
      const value = (values as Record<string, unknown>)[key];
      const isEmpty =
        (typeof value === 'object' && value !== null && 'reading' in value && isEmptyDraft(value as NumberDraft)) || value === undefined || value === '' || value === '__none__' || (typeof value === 'number' && Number.isNaN(value));
      (isEmpty ? missing : invalid).push(label);
    }
    setStatus({ phase: 'error', message: describeFormRefusal(missing, invalid) });

    const reveal = () => {
      const target = keys.length > 0 ? fieldOf(keys[0]) : null;
      if (target) {
        target.scrollIntoView({ block: 'center', behavior: 'smooth' });
        target.focus({ preventScroll: true });
      }
    };
    // A refused field in the closed section is not on the page yet: open it, then go there.
    if (!advancedOpen && keys.some((key) => ADVANCED_FIELDS.has(key))) {
      setAdvancedOpen(true);
      requestAnimationFrame(reveal);
    } else reveal();
  };

  const onSubmit = async (data: ExpenseFormValues) => {
    // Every refusal lands on the modal's reading line, where the reader is already looking —
    // a toast in the corner asks them to look away from the form that caused it.
    if (!user || !ownerId) {
      setStatus({ phase: 'error', message: 'La sessione è scaduta: rientra e riprova.' });
      return;
    }

    const category = categories.find((cat) => cat.id === data.categoryId);
    if (!category) {
      setStatus({ phase: 'error', message: 'La categoria scelta non esiste più: scegline un’altra.' });
      return;
    }

    // Saving over a fee that was never read could only guess: a second fee, or an orphan.
    if (savedFee.state !== 'ready') {
      setStatus({ phase: 'error', message: EXPENSE_FEE_UNREAD });
      return;
    }

    // The month changed while the window was open: the button no longer says what would be written (§ 9.4).
    const settledMonth = settleSpendingMonth(ceiling.row, getItalyDateIso(new Date()));
    if (settledMonth.stale) {
      setValue('spendingMonth', settledMonth.question?.setAsideMonth ?? '');
      setStatus({ phase: 'error', message: describeStaleCeilingChoice(settledMonth.question) });
      return;
    }

    setStatus({ phase: 'submitting' });

    let subCategoryName: string | undefined;
    if (data.subCategoryId) {
      subCategoryName = category.subCategories.find(
        (sub) => sub.id === data.subCategoryId
      )?.name;
    }

    // With no certain day the row is dated on the last day of «Entro» and names no account and no fee,
    // or the server would take the money that day without the expense having happened (D-IM8, D-IM9).
    const noDay = undated && !!data.expectedFrom && !!data.expectedUntil;
    const rowDate = noDay ? lastDayOfMonth(data.expectedUntil as string) : data.date;
    const expectedFrom = noDay ? data.expectedFrom : undefined;
    const linkedCashAssetId =
      noDay || data.linkedCashAssetId === '__none__' ? undefined : data.linkedCashAssetId;
    // Only a transfer has a destination: the field keeps one picked before the type changed.
    const transferCashAssetId =
      data.type !== 'transfer' || data.transferCashAssetId === '__none__' ? undefined : data.transferCashAssetId;
    const resolvedCostCenterId =
      selectedCostCenterId === '__none__' ? undefined : selectedCostCenterId;
    // A transfer is net-zero and belongs to no one: it moves money between the household's own
    // accounts, which is exactly what feeding a joint account looks like. Marking it personal
    // would put plumbing into somebody's column.
    const resolvedPersonalMemberId =
      splitEnabled && data.type !== 'transfer' && personalMemberId ? personalMemberId : undefined;
    const resolvedCostCenterName = resolvedCostCenterId
      ? costCenters.find((c) => c.id === resolvedCostCenterId)?.name
      : undefined;
    // The loan only exists on a debt row: re-typed away from one, the link goes, and the payoff flag with it.
    const resolvedDebtAssetId = data.type === 'debt' && data.debtAssetId && data.debtAssetId !== '__none__' ? data.debtAssetId : undefined;
    const resolvedIsDebtPayoff = !!resolvedDebtAssetId && data.isDebtPayoff === true;
    // «Fuori dal budget» is a spending row's flag: re-typed to income or transfer, it goes.
    const resolvedExcludeFromBudget = data.type !== 'income' && data.type !== 'transfer' && data.excludeFromBudget === true;
    // Set aside only while the row, as it will be saved, still is: a single spending row paid after that month.
    const resolvedSpendingMonth = spendingMonthToStore({
      type: data.type,
      date: rowDate,
      excludeFromBudget: resolvedExcludeFromBudget,
      spendingMonth: isFeeRowEdit ? (ceiling.row.savedMonth ?? undefined) : settledMonth.spendingMonth,
    });
    // A fee row takes no fee of its own; any other row may carry one (lib/utils/expenseFee.ts).
    // A saved fee left alone is sent back as it is, not rounded.
    const requestedFee = isFeeRowEdit || noDay ? null : data.fee !== undefined && data.fee === savedFeeAmount ? savedFeeAmount : normalizeExpenseFee(data.fee);
    const feeNote = describeExpenseFeeNote({
      type: data.type,
      destinationName: allAssets.find((asset) => asset.id === transferCashAssetId)?.name,
      label: data.notes?.trim() || category.name,
    });
    const newFee: ExpenseFee | undefined = requestedFee !== null && feeCategory ? { amount: requestedFee, category: feeCategory, notes: feeNote } : undefined;

    // The save is a function of its own, awaited in the try below: the React Compiler does not
    // compile conditional or logical expressions written inside a try/catch, and this body is full of them.
    const save = async () => {
      const expenseData: ExpenseFormData = {
        type: data.type,
        categoryId: data.categoryId,
        subCategoryId: data.subCategoryId,
        // An instalment plan overwrites this per row (createInstallmentExpenses), and its
        // own field is hidden — 0 is the honest placeholder, never a saved figure.
        amount: data.amount ?? 0,
        currency: data.currency,
        date: rowDate,
        expectedFrom,
        notes: data.notes,
        link: data.link,
        isRecurring: canTypeRecur(data.type) ? data.isRecurring : false,
        recurringFrequency: data.isRecurring
          ? (data.recurringFrequency ?? DEFAULT_RECURRENCE_FREQUENCY)
          : undefined,
        recurringDay: data.isRecurring ? data.recurringDay : undefined,
        recurringCount: data.isRecurring ? data.recurringCount : undefined,
        isInstallment: data.isInstallment,
        installmentMode: data.isInstallment ? data.installmentMode : undefined,
        installmentCount: data.isInstallment ? data.installmentCount : undefined,
        installmentTotalAmount:
          data.isInstallment && data.installmentMode === 'auto'
            ? data.installmentTotalAmount
            : undefined,
        installmentAmounts:
          data.isInstallment && data.installmentMode === 'manual'
            ? data.installmentAmounts
            : undefined,
        installmentStartDate: data.isInstallment ? data.installmentStartDate : undefined,
        linkedCashAssetId,
        transferCashAssetId,
        debtAssetId: resolvedDebtAssetId,
        isDebtPayoff: resolvedIsDebtPayoff || undefined,
        costCenterId: resolvedCostCenterId,
        costCenterName: resolvedCostCenterName,
        personalMemberId: resolvedPersonalMemberId,
        excludeFromBudget: resolvedExcludeFromBudget || undefined,
        spendingMonth: resolvedSpendingMonth,
        // A NEW series asked not to ask: every row is born with it (§ 5.7). An edit goes through
        // `setSeriesDebitCheck` instead (below), never through the row's own update.
        recurringParentId: isRenewal && data.isRecurring ? renewalOf?.seriesId : undefined,
        debitCheckOff:
          !expense && (data.isInstallment || (canTypeRecur(data.type) && data.isRecurring)) && data.askDebitCheck === false
            ? true
            : undefined,
      };

      // One «now» for the whole save: whether a row moves its account today or on its date
      // (lib/utils/cashSettlement.ts) must not change between the write and the balances.
      const now = new Date();
      // What the host is handed after the write (`onSuccess`), set by the branch that wrote it.
      let saved: SavedExpense | null = null;

      if (expense) {
        // Editing always has an amount: the instalment toggle is creation-only, so the field is
        // never hidden here. A transfer is stored positive, every other row by the sign of its type.
        const editedAmount = Math.abs(data.amount ?? 0);
        const settlement = editedRowSettlement(
          expense,
          { type: data.type, amount: editedAmount, date: rowDate, linkedCashAssetId, transferCashAssetId, debtAssetId: resolvedDebtAssetId },
          now,
        );
        // The fee row follows its parent (created, updated or deleted) and is written with it: the
        // parent's pointer is the fee's id, or nothing.
        const fee = prepareExpenseFee(
          ownerId,
          {
            id: expense.id,
            date: rowDate,
            currency: data.currency,
            linkedCashAssetId,
            settlementSkipped: settlement.settlementSkipped,
            // An income or a transfer weighs on no ceiling, so its fee keeps its own switch.
            ceiling: feeFollowsItsRow(data.type) ? { excludeFromBudget: resolvedExcludeFromBudget, spendingMonth: resolvedSpendingMonth } : undefined,
          },
          savedFee.fee,
          planExpenseFee(savedFee.fee, requestedFee),
          feeCategory,
          feeNote,
          now,
        );
        const updatesWithLink = {
          ...expenseData,
          linkedCashAssetId: linkedCashAssetId ?? null,
          // A row that has its day again loses the field, not keeps an empty one.
          expectedFrom: expectedFrom ?? deleteField(),
          transferCashAssetId: data.type === 'transfer' ? (transferCashAssetId ?? null) : null,
          costCenterId: resolvedCostCenterId ?? null,
          costCenterName: resolvedCostCenterName ?? null,
          // updateDoc only touches the fields it is handed and removeUndefinedDeep strips
          // undefined, so moving a row back to «in comune» has to be written explicitly.
          personalMemberId: resolvedPersonalMemberId ?? null,
          // `isRecurring: false` above is authoritative, but `recurringDay: undefined` is
          // stripped by removeUndefinedDeep before the write, leaving the old day behind
          // in Firestore. Reachable now that a debt can be turned into a plain expense
          // from this form — see doc/guide/convenzioni.md § Firestore Writes.
          recurringDay: expenseData.isRecurring ? expenseData.recurringDay : deleteField(),
          recurringFrequency: expenseData.isRecurring
            ? expenseData.recurringFrequency
            : deleteField(),
          // Form-only, and `updateExpense` spreads whatever it is handed: the number of
          // occurrences describes a creation, not a row, and must never reach the document.
          recurringCount: undefined,
          // The row's new date decides: still to come → it waits (the server settles it on the
          // day), today or past → it has moved its account(s) with the effects below.
          balancePending: settlement.pending,
          settlementSkipped: settlement.settlementSkipped ?? deleteField(),
          transferFeeExpenseId: fee.feeExpenseId ?? deleteField(),
          debtAssetId: resolvedDebtAssetId ?? deleteField(),
          isDebtPayoff: resolvedIsDebtPayoff ? true : deleteField(),
          // Absent means counted (types/expenses.ts), so unticking has to DELETE the field.
          excludeFromBudget: resolvedExcludeFromBudget ? true : deleteField(),
          spendingMonth: resolvedSpendingMonth ?? deleteField(),
        };
        // The series' switch changed (§ 5.7): every row of it follows, this one included. Turning the
        // reminder off is not an answer (§ 5.4), so only an unchanged switch can answer below.
        const isSeriesRow = !!(expense.recurringParentId || expense.installmentParentId);
        const askWas = expense.debitCheckOff !== true;
        const askNow = data.askDebitCheck !== false;
        const switchChanged = isSeriesRow && askWas !== askNow;
        // Saving a row that would ask «è arrivato?» answers it (§ 5.4): the reader looked at it.
        const todayIso = getItalyDateIso(now);
        const answersCheck = !switchChanged && selectDebitChecks([expense], todayIso).length > 0;
        // «Hai pagato?» (doc/impegni-da-pagare § 9.2) is judged on the row as it WILL be saved.
        const paymentAnswer = paymentCheckOnSave(
          { ...expense, type: data.type, amount: settlement.amount, date: rowDate, expectedFrom },
          todayIso,
        );
        const checkFields =
          answersCheck || paymentAnswer === 'answer'
            ? { debitCheck: 'edited', debitCheckOn: todayIso }
            : paymentAnswer === 'clear'
              ? { debitCheck: deleteField(), debitCheckOn: deleteField() }
              : {};
        await updateExpense(
          expense.id,
          { ...updatesWithLink, ...checkFields } as ExpenseFormData,
          category.name,
          subCategoryName,
          { expected: expense, fee }
        );
        if (switchChanged) await setSeriesDebitCheck(ownerId, expense, askNow);

        // Reconcile cash balances BEFORE confirming success — a failed transaction must not show
        // a success toast while balances are left inconsistent. One set of effects covers every
        // edit: the old row's APPLIED effect given back, the new one applied unless it waits for
        // its date — amount, account, type across the transfer boundary and date alike.
        const balancesMoved = await applyBalanceEffects([...settlement.effects, ...fee.effects]);
        // The property's debt: what the row had repaid given back, the edited row split again on
        // today's debt if it has happened (lib/utils/mortgageRepayment.ts → planDebtEdit).
        const debtMoved = await applyDebtRepaymentEdit(
          expense.id,
          expense,
          { type: data.type, amount: -editedAmount, debtAssetId: resolvedDebtAssetId, isDebtPayoff: resolvedIsDebtPayoff, date: rowDate },
          now,
        );
        const assetUpdated = balancesMoved || debtMoved;

        if (assetUpdated) {
          queryClient.invalidateQueries({ queryKey: queryKeys.assets.all(ownerId) });
          queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.overview(ownerId) });
        }

        // The row as `updateExpense` wrote it: the plain values (never a `deleteField()` sentinel),
        // the amount signed as the service signs it, the names denormalised.
        saved = {
          id: expense.id,
          row: {
            ...expense,
            ...expenseData,
            id: expense.id,
            userId: expense.userId,
            expectedFrom,
            amount: settlement.amount,
            categoryName: category.name,
            subCategoryName,
            linkedCashAssetId,
            transferCashAssetId: data.type === 'transfer' ? transferCashAssetId : undefined,
            costCenterId: resolvedCostCenterId,
            costCenterName: resolvedCostCenterName,
            personalMemberId: resolvedPersonalMemberId,
            balancePending: settlement.pending ? true : undefined,
            settlementSkipped: settlement.settlementSkipped,
            transferFeeExpenseId: fee.feeExpenseId ?? undefined,
            debtAssetId: resolvedDebtAssetId,
            isDebtPayoff: resolvedIsDebtPayoff ? true : undefined,
            excludeFromBudget: resolvedExcludeFromBudget ? true : undefined,
            spendingMonth: resolvedSpendingMonth,
            updatedAt: now,
          },
        };

        toast.success(data.type === 'transfer' ? 'Trasferimento aggiornato con successo' : 'Spesa aggiornata con successo');
      } else {
        // Every row of the shape carries its account; the rows already happened move it now
        // (in one transaction, BEFORE the success toast), the ones to come on their own date.
        // A row with a fee writes the pair in one batch, a series one pair per occurrence
        // (lib/utils/expenseFee.ts).
        const { ids: result, parents, appliedEffects, appliedDebtRows } = await createExpenseSettledOnDate(
          ownerId,
          expenseData,
          category.name,
          subCategoryName,
          now,
          newFee
        );
        // The first parent written — a series hands its first occurrence, the fees are not parents.
        saved = parents.length > 0 ? { id: result[0], row: parents[0] } : null;
        // The instalments already happened repay their loan now, in date order.
        const debtMoved = await applyDebtRepayments(appliedDebtRows);
        if ((await applyBalanceEffects(appliedEffects)) || debtMoved) {
          queryClient.invalidateQueries({ queryKey: queryKeys.assets.all(ownerId) });
          queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.overview(ownerId) });
        }

        // The ids list the parents first, then the fees: the counts name the parents.
        const parentCount = newFee ? result.length / 2 : result.length;
        const withFee = newFee ? ' con commissione' : '';
        if (data.type === 'transfer') {
          toast.success(newFee ? 'Trasferimento e commissione creati con successo' : 'Trasferimento creato con successo');
        } else {
          if (expenseData.isInstallment || expenseData.isRecurring) {
            if (expenseData.isInstallment) {
              const total =
                expenseData.installmentMode === 'auto'
                  ? expenseData.installmentTotalAmount
                  : expenseData.installmentAmounts?.reduce((sum, amt) => sum + amt, 0);
              toast.success(
                `${parentCount} rate${withFee} create con successo (Totale: ${formatCurrency(total || 0)})`
              );
            } else if (isRenewal && renewalOf) {
              const dates = result.slice(0, parentCount).length > 0 ? parents.map((row) => row.date) : [];
              toast.success(
                dates.length > 0
                  ? describeRenewed(reminderName(renewalOf.template), parentCount, dates[0], dates[dates.length - 1])
                  : `${parentCount} voci ricorrenti${withFee} create con successo`
              );
            } else {
              toast.success(`${parentCount} voci ricorrenti${withFee} create con successo`);
            }
          } else {
            toast.success(newFee ? 'Spesa e commissione create con successo' : 'Spesa creata con successo');
          }
        }
      }

      // Refresh the Cost Centers tab: its spend stats are derived from expenses,
      // so any create/edit (including adding, changing, or clearing a cost center)
      // must invalidate the shared ['cost-centers', userId] cache. Always fired —
      // an edit may move a transaction out of a center just as easily as into one.
      queryClient.invalidateQueries({ queryKey: queryKeys.costCenters.all(ownerId) });

      onSuccess?.(saved);
      onClose();
    };

    // A `.catch`, not a try block: the refusal needs a branch (see the note on `save`).
    await save().catch((error: unknown) => {
      console.error('Error saving expense:', error);
      const stale = error instanceof StaleExpenseError;
      if (stale) {
        queryClient.invalidateQueries({ queryKey: queryKeys.expenses.all(ownerId) });
        queryClient.invalidateQueries({ queryKey: queryKeys.assets.all(ownerId) });
        // The host reloads its rows: reopening must show the row as it is now.
        onSuccess?.(null);
      }
      setStatus({ phase: 'error', message: stale ? EXPENSE_STALE : describeWriteError(error) });
    });
  };

  const isTypePicker = !isEdit && !isRenewal && step === 1;

  // Both titles follow the SELECTED type, not the stored one: in edit mode the type is
  // now changeable, and a header still saying "Modifica entrata" while the form has
  // been switched to a spesa would contradict the control right below it. On step 1 no
  // type has been chosen yet, so the header names the flow instead.
  const dialogTitle = isTypePicker
    ? 'Che cosa vuoi registrare?'
    : isRenewal
      ? 'Rinnova la ricorrenza'
      : isEdit
      ? EDIT_TITLES[selectedType]
      : CREATE_TITLES[selectedType];

  // The eyebrow carries the context and, after a centred dot, the scope — which is where the
  // type badge went: a Badge beside the title was a second label register for the same fact.
  // The scope names ONE row's type, so it takes the picker's singular label («Spesa variabile»)
  // and not `EXPENSE_TYPE_LABELS`, which is the plural of a category group («Spese Variabili»).
  const dialogEyebrow = isTypePicker
    ? 'Nuova voce · Passo 1 di 2'
    // Step 2 keeps the counter: the eyebrow used to drop from «Passo 1 di 2» to the type alone.
    : `${isEdit ? 'Modifica voce' : isRenewal ? 'Rinnovo' : 'Nuova voce · Passo 2 di 2'} · ${TYPE_OPTIONS.find((o) => o.value === selectedType)?.label ?? ''}`;

  // DB3 (doc/buste-paga/README.md § 21.6 C-R6): a row a payslip wrote says so after its intent.
  const withLinkedPayslip = (intent: Narrative, line: string | null): Narrative => (line ? [...intent, { text: ` ${line}` }] : intent);
  const reading = describeModalStatus(isSubmitting ? { phase: 'submitting' } : status, {
    idle: isTypePicker
      ? EXPENSE_TYPE_PICKER_READING
      : undated
        ? EXPENSE_UNDATED_INTENT
        : withLinkedPayslip(describeExpenseIntent(selectedType), expense ? describeLinkedPayslip(expense) : null),
    submitting: isEdit ? 'Sto salvando le modifiche.' : 'Sto registrando la voce.',
  });

  const submitLabel = isSubmitting ? 'Salvataggio...' : isEdit ? 'Salva modifiche' : isRenewal ? 'Rinnova' : 'Crea voce';

  /**
   * Re-point the category when the type changes.
   *
   * Categories belong to exactly one type, so the current selection is always invalid
   * afterwards. Rather than clearing it outright, look for the same-named category under
   * the new type — the common reason to change the type at all is that the row was filed
   * under the wrong one of two same-named categories.
   */
  const handleTypeChange = useCallback(
    (nextType: ExpenseType) => {
      const match = resolveEquivalentCategory(
        categories,
        getValues('categoryId'),
        getValues('subCategoryId'),
        nextType
      );
      setValue('categoryId', match?.categoryId ?? '');
      setValue('subCategoryId', match?.subCategoryId ?? '');
      // A debt, an income and a transfer have a day: the months go. A row that came in without one
      // only holds its technical date, so the field comes back on today.
      if (!canLackDay(nextType) && getValues('noDay')) {
        setValue('noDay', false);
        if (getValues('savedExpectedFrom')) setValue('date', new Date());
      }
    },
    [categories, getValues, setValue]
  );

  /**
   * Picks the type in step 1 and advances to the form.
   *
   * Goes through `handleTypeChange` rather than setting the type alone: the picker can be
   * re-opened from "Cambia tipo" with a category already selected, and that category belongs to
   * the type the user is leaving. The `isRecurring` reset mirrors the edit-mode Select —
   * recurrence exists only for the spending types (`canTypeRecur`).
   */
  const handleTypeSelect = useCallback(
    (nextType: ExpenseType) => {
      handleTypeChange(nextType);
      setValue('type', nextType);
      if (!canTypeRecur(nextType)) {
        setValue('isRecurring', false);
      }
      // Only a purchase has an instalment plan: left on, it would hide the amount of every other type.
      if (nextType !== 'variable' && nextType !== 'fixed') setValue('isInstallment', false);
      setStep(2);
    },
    [handleTypeChange, setValue]
  );

  /**
   * What the reader needs to know before saving a type change, and nothing more.
   *
   * Crossing a balance boundary is the loud part: leaving or entering the transfer
   * type re-shapes which accounts move, while crossing the income line flips the
   * sign and corrects the linked account by twice the figure. The budget note tells
   * the user which totals silently gain or lose this row. The series note only
   * appears when the row actually belongs to one.
   */
  const typeChangeNotice = useMemo(() => {
    if (!expense || selectedType === expense.type) return null;

    const wasTransfer = expense.type === 'transfer';
    const isTransfer = selectedType === 'transfer';

    const notices: string[] = [];
    if (wasTransfer && !isTransfer) {
      notices.push(
        'Era un trasferimento: il movimento verrà stornato da entrambi i conti e il nuovo importo applicato al conto selezionato.'
      );
      notices.push('La voce entrerà nei totali di spesa/entrata e nei budget per tipo, se configurati.');
      if (savedFee.fee) {
        notices.push('La sua commissione verrà eliminata e il conto di origine riaccreditato di quanto aveva pagato.');
      }
    } else if (!wasTransfer && isTransfer) {
      notices.push(
        "Diventerà un trasferimento: l'effetto sul conto attuale verrà stornato e verranno aggiornati i saldi di origine e destinazione."
      );
      notices.push('I trasferimenti non rientrano nei totali di spesa/entrata né nei budget.');
    } else {
      if ((expense.type === 'income') !== (selectedType === 'income')) {
        notices.push(
          `L'importo cambierà segno (da ${EXPENSE_TYPE_LABELS[expense.type]} a ${EXPENSE_TYPE_LABELS[selectedType]}) e il saldo del conto collegato verrà corretto.`
        );
      }
      notices.push('La voce passerà sotto un altro budget per tipo, se ne hai configurati.');
    }
    if (expense.type === 'debt' && expense.debtAssetId) {
      notices.push('Non sarà più una rata del mutuo: la quota capitale che aveva ridotto il debito dell’immobile torna sul debito.');
    }
    if (expense.recurringParentId || expense.installmentParentId) {
      notices.push('Fa parte di una serie: il cambio riguarda solo questa voce.');
    }
    return notices.join(' ');
  }, [expense, selectedType, savedFee.fee]);

  const formBodyProps: FormBodyProps = {
    form,
    onSubmit,
    onInvalid,
    selectedType,
    selectedCategoryId,
    watchedSubCategoryId,
    watchedLinkedCashAssetId,
    watchedTransferCashAssetId,
    watchedIsInstallment,
    watchedInstallmentCount,
    watchedInstallmentMode,
    watchedInstallmentTotalAmount,
    watchedInstallmentStartDate,
    watchedInstallmentAmounts,
    selectedIsRecurring,
    selectedRecurringFrequency,
    recurrencePreview,
    expense,
    loadingCategories,
    cashAssets,
    costCenters,
    costCentersEnabled,
    selectedCostCenterId,
    setSelectedCostCenterId,
    splitEnabled,
    familyMembers,
    personalMemberId,
    setPersonalMemberId,
    availableCategories,
    availableSubCategories,
    onCreateCategory: handleCreateCategory,
    onCreateSubCategory: handleCreateSubCategory,
    onTypeChange: handleTypeChange,
    onBackToTypePicker: isEdit || isRenewal ? undefined : () => setStep(1),
    isRenewal,
    typeChangeNotice,
    feeEnabled,
    feeHint,
    isFeeRowEdit,
    transferDestinations,
    loans,
    watchedIsDebtPayoff,
    watchedDebtAssetId,
    watchedExcludeFromBudget,
    ceiling,
    feeCeilingNote: expense && feeFollows ? describeFeeCeiling(expense) : null,
    ownsBudgetSwitch: !isFeeRowEdit || feeFollows === false,
    watchedAskDebitCheck,
    debtRepaymentHint,
    advancedOpen,
    canOfferNoDay,
    undated,
    watchedExpectedFrom,
    watchedExpectedUntil,
    onToggleNoDay: toggleNoDay,
    setAdvancedOpen,
  };

  return (
    <>
      <ResponsiveModal
        open={open}
        onClose={onClose}
        eyebrow={dialogEyebrow}
        title={dialogTitle}
        reading={reading}
        width="lg"
        returnFocusTo={returnFocusTo}
        footer={
          /* Step 1 has nothing to submit: picking a card IS the action, so the only footer
             control is the way out. The modal lays the buttons out — «Annulla» then the
             primary in DOM order — so no caller branches on the viewport any more. */
          isTypePicker ? (
            <Button type="button" variant="outline" onClick={onClose}>
              Annulla
            </Button>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
                Annulla
              </Button>
              <Button type="submit" form="expense-form" disabled={isSubmitting}>
                {submitLabel}
              </Button>
            </>
          )
        }
      >
        {isTypePicker ? (
          <ExpenseTypePicker selectedType={selectedType} onSelect={handleTypeSelect} />
        ) : (
          <ExpenseFormBody {...formBodyProps} />
        )}
      </ResponsiveModal>

      <CategoryManagementDialog
        open={categoryDialogOpen}
        onClose={() => { setCategoryDialogOpen(false); setCategoryInitialName(''); setCategoryEditTarget(null); setSubCategoryInitialName(''); }}
        onSuccess={handleCategoryCreated}
        category={categoryEditTarget ?? undefined}
        initialType={selectedType}
        initialName={categoryInitialName}
        initialSubCategoryName={subCategoryInitialName}
        spendingRolesEnabled={spendingRolesEnabled}
      />
    </>
  );
}
