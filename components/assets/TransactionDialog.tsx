'use client';

/**
 * TransactionDialog — register / edit one trade in the asset ledger (Registro operazioni asset).
 *
 * Phase C UI over the Fase B Admin API. Three operation types share one form:
 *   - Compra  (buy)        → adds units at a price; optional fees + cash settlement.
 *   - Vendi   (sell)       → removes units; shows an ESTIMATED realized P&L preview run through the
 *                            SAME pure engine the server uses (Cross-Component Metric Consistency).
 *   - Rettifica (adjustment) → absolute reset of quantity + PMC (splits, corrections). No fees, no
 *                            settlement, no realized P&L.
 *
 * Correctness notes:
 *   - `priceEur` is server-resolved; the client can only ESTIMATE it via the asset's
 *     current conversion ratio (`currentPriceEur / currentPrice`) — hence "stimato" on the preview.
 *     The authoritative realized figure comes back in the mutation response.
 *   - The success toast fires AFTER the request resolves (toast-after-reconcile rule).
 *   - Bond quotes go through the SAME `resolveBondPrice` rule AssetDialog and the price cron use
 *     (`lib/utils/bondPricing.ts`) — never a re-implementation. A BTP€i's quote is real, so the
 *     form asks for the indexation coefficient at the trade date and the trade remembers it.
 *   - Baseline trades are locked to quantity/PMC/note edits; the type selector is
 *     disabled in edit mode (changing a trade's type is a delete+recreate, kept out of v1).
 *   - The held quantity, «Vendi tutto» and the submit wait for both reads (assets and this asset's
 *     trades) to be current: a sale of an old quantity is a valid partial sale the reader did not
 *     ask for (`resolveLedgerViewState`, doc/rendimenti-review/fix-movimenti.md). For the same
 *     reason a «Vendi tutto» number that the position has since left behind cannot be saved
 *     (`isSellAllOutdated`, D3); a quantity typed by hand is the reader's and stays.
 *   - Editing a saved sale, «Vendi tutto» is not the holding today (that sale is already off it) but
 *     what this sale may take on its date (`maxSellableQuantity`).
 *   - The figures are `NumberDraft`s (doc/specs/virgola-importi.md): `readTradeFigures` says which count, and a
 *     draft's own `edited` tells what the reader wrote from what the app put there («Vendi tutto», the tax).
 *   - The date has ONE floor, the asset's own baseline (a migrated asset), and the future as the
 *     only ceiling: any past purchase is recorded with its real date (2026-09-13). A date in a
 *     past month turns the settlement clause into a warning — the balance moves today, not then.
 */

import type { AssetTransactionMutationResult } from '@/lib/services/assetTransactionService';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Controller, useForm, useWatch, type FieldErrors } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { motion, useReducedMotion } from 'framer-motion';
import { toast } from 'sonner';
import { useActiveAccount } from '@/contexts/ActiveAccountContext';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { useAssets } from '@/lib/hooks/useAssets';
import {
  useAssetTransactions,
  useCreateAssetTransaction,
  useUpdateAssetTransaction,
  usePendingTradeWrites,
} from '@/lib/hooks/useAssetTransactions';
import {
  maxSellableQuantity,
  replayTransactions,
  replayTransactionsWithEffects,
  LedgerValidationError,
} from '@/lib/utils/assetTransactionUtils';
import { isSellAllOutdated, resolveLedgerViewState, resolveLiveInstrument } from '@/lib/utils/ledgerViewState';
import { describeReadFailure } from '@/lib/utils/statesNarrative';
import {
  isBondQuotedInPercent,
  openBondPrice,
  priceConvention,
  resolveEditedBondPrice,
  type BondQuoteBasis,
  type OpenedBondPrice,
} from '@/lib/utils/bondPricing';
import { latestIndexationCoefficient, resolveInflationIndexation } from '@/lib/utils/couponUtils';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';

import { cachedFormatCurrencyEUR, formatCurrency } from '@/lib/utils/formatters';
import {
  describeChangedPricing,
  describeFormRefusal,
  describeModalStatus, describeOutdatedSellAll,
  describeSettlementTiming,
  describeTradeIntent,
  describeWithheldTaxField,
  describeWriteError,
  type ModalStatus,
} from '@/lib/utils/dialogNarrative';
import { prefillWithheldTax, resolveWithheldTaxToSend } from '@/lib/utils/saleTax';
import { roundToCents } from '@/lib/utils/cents';
import { numberDraftSchema } from '@/lib/utils/numberFieldSchema';
import { EMPTY_DRAFT, EURO, PRECISE, isEmptyDraft, isUnreadable, priceRule, readableValue, seedDraft, type ReadingChoice } from '@/lib/utils/numberInput';
import { readTradeFigures, resolveClearedToSend, resolveFeesToSend, shownTradeFigures, type TradeFigureContext } from '@/lib/utils/tradeFigures';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { ErrorNotice } from '@/components/ui/error-notice';
import { TILE_SUB_EYEBROW_CLASS } from '@/components/ui/tile';
import { Button } from '@/components/ui/button';
import { DateField } from '@/components/ui/date-field';
import { FormNumberField } from '@/components/ui/form-number-field';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import type { Asset } from '@/types/assets';
import type {
  AssetTransaction,
  AssetTransactionFormData,
  AssetTransactionType,
  AssetTransactionUpdate,
} from '@/types/assetTransactions';

// Sentinel for "no settlement account" — a Radix Select item value can never be the empty string.
const NO_SETTLEMENT = '__none__';

const TYPE_OPTIONS: { key: AssetTransactionType; label: string }[] = [
  { key: 'buy', label: 'Compra' },
  { key: 'sell', label: 'Vendi' },
  { key: 'adjustment', label: 'Rettifica' },
];

/** The fields of a trade. Which figures count, and their limits, depend on the instrument: `readTradeFigures`. */
const transactionSchema = (context: TradeFigureContext) =>
  z
    .object({
      type: z.enum(['buy', 'sell', 'adjustment']),
      date: z.string().min(1, 'Serve una data per registrare l’operazione'),
      quantity: numberDraftSchema,
      pricePerUnit: numberDraftSchema,
      fees: numberDraftSchema,
      linkedCashAssetId: z.string(),
      // Sell only: the tax the broker withheld, prefilled with the estimate (lib/utils/saleTax.ts).
      withheldTaxEur: numberDraftSchema,
      // BTP€i only: the indexation coefficient at the trade date (the quote is real, the euro is not).
      indexationCoefficient: numberDraftSchema,
      note: z.string().max(500, 'Massimo 500 caratteri').optional(),
    })
    .superRefine((data, ctx) => {
      for (const { field, message } of readTradeFigures(data, context).problems) ctx.addIssue({ code: 'custom', path: [field], message });
    })
    .transform((data) => ({ ...data, ...readTradeFigures(data, context).figures }));

/** What the fields hold (drafts) and what a save receives (numbers). */
type TransactionFormInput = z.input<ReturnType<typeof transactionSchema>>;
type TransactionFormValues = z.output<ReturnType<typeof transactionSchema>>;

/** The field names as the refusal sentence prints them, in the order the reader meets them. */
const FIELD_LABELS: [keyof TransactionFormInput, string][] = [
  ['date', 'Data'],
  ['quantity', 'Quantità'],
  ['pricePerUnit', 'Prezzo'],
  ['indexationCoefficient', 'Coefficiente di indicizzazione'],
  ['fees', 'Commissioni'],
  ['withheldTaxEur', 'Tasse trattenute'],
  ['note', 'Note'],
];

interface TransactionDialogProps {
  open: boolean;
  onClose: () => void;
  asset: Asset;
  /** Present = edit mode (same field-visibility logic as create). */
  transaction?: AssetTransaction | null;
  /** Opens a new trade already filled in (the PAC's «Registra»). Ignored in edit mode. */
  /**
   * `withheldTaxEur` (RC1, D-RC5): the tax the review estimated WITH the carry-forward; when present «Tasse trattenute»
   * starts from it instead of the plain estimate. Still a prefill: the figure on the broker's statement wins when typed.
   */
  prefill?: { type: 'buy' | 'sell'; quantity: number; linkedCashAssetId?: string; note?: string; withheldTaxEur?: number };
  /** Called once a NEW trade is saved: the server's result, the form data and the estimated EUR unit price (the PAC links its line with them). */
  onCreated?: (result: AssetTransactionMutationResult, data: AssetTransactionFormData, priceEur: number) => void;
}

/**
 * Estimate a trade's per-unit EUR price for the CLIENT-SIDE preview only. The server resolves the
 * authoritative value from historical FX; here we scale the native price by the asset's
 * current conversion ratio. GBp is normalized to GBP first, mirroring `calculateAssetValue`.
 */
function estimateTradePriceEur(asset: Asset, pricePerUnitNative: number): number {
  const currency = (asset.currency || 'EUR').toUpperCase();
  if (currency === 'EUR') return pricePerUnitNative;

  // currentPrice may be in pence for GBp listings — divide by 100 before taking the ratio.
  const nativeCurrent = asset.currency === 'GBp' ? asset.currentPrice / 100 : asset.currentPrice;
  if (asset.currentPriceEur && asset.currentPriceEur > 0 && nativeCurrent > 0) {
    return pricePerUnitNative * (asset.currentPriceEur / nativeCurrent);
  }
  // Last resort: no conversion available — the server will correct it. Same pre-migration FX
  // caveat already documented for `calculateUnrealizedGains`.
  return pricePerUnitNative;
}

/** The sale's marginal realized P&L and its own taxable gain; throws on a sequence the ledger refuses. */
function previewSaleEffect(
  base: AssetTransaction[],
  draft: AssetTransaction
): { value: number; taxableGain: number } {
  const replayed = replayTransactionsWithEffects([...base, draft]);
  const without = replayTransactions(base).realizedPnlEur;
  // The tax base is the draft's own effect: the price difference, no commission on either side.
  const taxableGain = replayed.effects.find((effect) => effect.transactionId === draft.id)?.taxableGainEur ?? 0;
  return { value: replayed.state.realizedPnlEur - without, taxableGain };
}

interface TradeInWords {
  type: AssetTransactionType;
  asset: Asset;
  quantity: number | null;
  /** The native price the engine sees. */
  pricePerUnit: number | undefined;
  feesEur: number;
}

/** The euro a trade moves (an adjustment: the position's new value at the new PMC); null until quantity and price are there. */
function tradeSummary({ type, asset, quantity, pricePerUnit, feesEur }: TradeInWords): { totalEur: number | null } | null {
  if (pricePerUnit === undefined || quantity === null || quantity <= 0) return null;
  const gross = quantity * estimateTradePriceEur(asset, pricePerUnit);
  if (type === 'buy') return { totalEur: gross + feesEur };
  if (type === 'sell') return { totalEur: gross - feesEur };
  return { totalEur: gross };
}

/**
 * Estimated realized P&L for a sell: replay the SAME engine on the prospective sequence and take the marginal
 * realized versus the current sequence (delta of cumulative realized), so the preview always agrees with the
 * server figure (up to the estimated FX).
 */
function previewSale({
  type,
  asset,
  quantity,
  pricePerUnit,
  feesEur,
  existingTransactions,
  transaction,
  ownerId,
}: TradeInWords & {
  existingTransactions: AssetTransaction[];
  transaction: AssetTransaction | null | undefined;
  ownerId: string | null | undefined;
}): { value: number; taxableGain: number } | { error: string } | null {
  if (type !== 'sell' || pricePerUnit === undefined || quantity === null || quantity <= 0) return null;
  const draft: AssetTransaction = {
    id: transaction?.id ?? '__draft__',
    userId: ownerId || '',
    assetId: asset.id,
    type: 'sell',
    date: new Date(),
    quantity,
    pricePerUnit,
    priceEur: estimateTradePriceEur(asset, pricePerUnit),
    fees: feesEur > 0 ? feesEur : undefined,
    isBaseline: false,
    createdAt: transaction?.createdAt ?? new Date(),
    updatedAt: new Date(),
  };
  // Exclude the edited trade so an edit re-prices against the rest of the history.
  const base = existingTransactions.filter((t) => t.id !== transaction?.id);
  try {
    return previewSaleEffect(base, draft);
  } catch (error) {
    if (error instanceof LedgerValidationError) return { error: error.userMessage };
    return { error: 'Sequenza non valida.' };
  }
}

/** «1,234 quote · 98,72 €»: a choice between two readings says what each is worth, when the other figure is there. */
function describeTradeChoice(label: string, asset: Asset, units: number | null, price: number | undefined): string {
  if (units === null || units <= 0 || price === undefined) return label;
  return `${label} · ${cachedFormatCurrencyEUR(units * estimateTradePriceEur(asset, price))}`;
}

export function TransactionDialog({ open, onClose, asset: named, transaction, prefill, onCreated }: TransactionDialogProps) {
  const { ownerId } = useActiveAccount();
  const isDemo = useDemoMode();
  const reducedMotion = useReducedMotion();
  const layoutId = useId();
  const isEdit = !!transaction;
  // Primitives, not the `prefill` object: a parent re-render must never re-reset a form the reader is typing in.
  const { type: prefillType, quantity: prefillQuantity, linkedCashAssetId: prefillCash, note: prefillNote, withheldTaxEur: prefillTax } = prefill ?? {};
  const isBaseline = transaction?.isBaseline === true;

  const assetsQuery = useAssets(ownerId);
  const { asset, isHeld } = useMemo(() => resolveLiveInstrument(assetsQuery.data, named), [assetsQuery.data, named]);
  const { data: allAssets = [] } = assetsQuery;
  const ledgerQuery = useAssetTransactions(ownerId, asset.id, {
    enabled: open,
  });
  const { data: existingTransactions = [], isSuccess: ledgerLoaded } = ledgerQuery;
  const pendingWrites = usePendingTradeWrites(ownerId);
  // An asset with a tracked quantity and an empty ledger: its first operation would overwrite that
  // quantity, so the owner confirms registering it as the opening position (server guard, 409).
  const needsOpening = !transaction && isHeld && ledgerLoaded && existingTransactions.length === 0 && Math.abs(asset.quantity) > 1e-9;
  const [withOpening, setWithOpening] = useState(true);

  const createMutation = useCreateAssetTransaction(ownerId || '');
  const updateMutation = useUpdateAssetTransaction(ownerId || '');
  // The modal's reading IS the status line, so a failure lands there and not in a paragraph of
  // its own at the bottom of the form (DESIGN.md → The Status-Is-The-Reading Rule).
  const [status, setStatus] = useState<ModalStatus>({ phase: 'idle' });
  const submitting = createMutation.isPending || updateMutation.isPending;
  const view = resolveLedgerViewState({
    assets: assetsQuery,
    ledger: ledgerQuery,
    isInstrumentHeld: isHeld,
    pendingWrites,
    tradeCount: existingTransactions.length,
  });
  // Its own write reads as «submitting», not as a lock; and a closing dialog keeps its last face
  // instead of turning into the reread its save has just started.
  const isLocked = open && !submitting && !view.canWrite;
  // What «Vendi tutto» wrote in the quantity; it counts until the owner types their own.
  const [soldAll, setSoldAll] = useState<number | null>(null);

  // Cash accounts eligible as a settlement target.
  const cashAssets = useMemo(
    () => allAssets.filter((a) => a.type === 'cash' && a.assetClass === 'cash'),
    [allAssets]
  );

  // Bond % of par ↔ EUR conversion (same rule as AssetDialog and the price cron): a bond with an
  // ISIN, the nominal defaulting to 1 € per unit. A BTP€i also scales by its coefficient.
  const isBondWithIsin = isBondQuotedInPercent(asset);
  const bondNominal = asset.bondDetails?.nominalValue;
  const isBondPctMode = isBondWithIsin;
  const isEuroIndexed = !!asset.bondDetails && resolveInflationIndexation(asset.bondDetails) === 'euro';
  const convention = priceConvention(asset, bondNominal, isEuroIndexed);
  // The coefficient the form proposes: the trade's own on edit, else the latest one known today.
  const knownCoefficient = isEuroIndexed
    ? (transaction?.indexationCoefficient ?? latestIndexationCoefficient(asset.bondDetails?.indexationCoefficients, new Date()) ?? undefined)
    : undefined;

  const todayIso = useMemo(() => new Date().toISOString().split('T')[0], []);
  // The only floor a trade date has is the asset's OWN opening position (a migrated asset; the
  // replay refuses anything before it). An asset without a baseline accepts any past date, so a
  // purchase made years before the ledger existed is recorded with its real date (2026-09-13).
  const ownBaseline = useMemo(
    () => existingTransactions.find((t) => t.isBaseline === true),
    [existingTransactions]
  );
  const minDateIso = ownBaseline ? getItalyDateIso(ownBaseline.date) : undefined;

  const pricedIn = priceRule(asset.currency, isBondPctMode);
  const figureContext = useMemo<TradeFigureContext>(() => ({ price: pricedIn, isBaseline, isEuroIndexed }), [pricedIn, isBaseline, isEuroIndexed]);
  const resolver = useMemo(() => zodResolver(transactionSchema(figureContext)), [figureContext]);

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    getValues,
    control,
    formState: { errors },
  } = useForm<TransactionFormInput, unknown, TransactionFormValues>({
    resolver,
    defaultValues: {
      type: 'buy',
      date: todayIso,
      quantity: EMPTY_DRAFT,
      pricePerUnit: EMPTY_DRAFT,
      fees: EMPTY_DRAFT,
      linkedCashAssetId: NO_SETTLEMENT,
      withheldTaxEur: EMPTY_DRAFT,
      indexationCoefficient: EMPTY_DRAFT,
      note: '',
    },
  });

  const type = useWatch({ control, name: 'type' });
  const date = useWatch({ control, name: 'date' });
  const quantityDraft = useWatch({ control, name: 'quantity' });
  const priceDraft = useWatch({ control, name: 'pricePerUnit' });
  const feesDraft = useWatch({ control, name: 'fees' });
  const linkedCashAssetId = useWatch({ control, name: 'linkedCashAssetId' });
  const taxDraft = useWatch({ control, name: 'withheldTaxEur' });
  const coefficientDraft = useWatch({ control, name: 'indexationCoefficient' });
  // What the fields read as now; null when empty or unreadable, and the summary then prints «—».
  const quantity = readableValue(quantityDraft);
  const pricePerUnit = readableValue(priceDraft);
  const indexationCoefficient = readableValue(coefficientDraft) ?? undefined;
  const sellAllQuantity = quantityDraft.edited ? null : soldAll;
  // The scaling of the typed quote, live: nominal per unit and (BTP€i) the typed coefficient.
  const quoteBasis = useMemo<BondQuoteBasis>(
    () => ({ nominalValue: bondNominal, indexationCoefficient: isEuroIndexed ? indexationCoefficient : undefined }),
    [bondNominal, isEuroIndexed, indexationCoefficient]
  );
  // What the form opened on: the way the instrument is priced, and the stored price with the quote it is shown
  // as, which an edit that leaves it alone sends back as it was read. Taken once per opening: computed again on a
  // reread it would follow a new nominal, and the quote in the field would save another price.
  const [opening, setOpening] = useState<{ convention: string; price: OpenedBondPrice | null } | null>(null);
  const openedPrice = opening?.price ?? null;
  const storedPrice = useMemo(
    () => (transaction && isBondPctMode ? openBondPrice(transaction.pricePerUnit, { nominalValue: bondNominal, indexationCoefficient: knownCoefficient }) : null),
    [transaction, isBondPctMode, bondNominal, knownCoefficient]
  );

  // One opening over one trade. A reread of the instrument (a new coefficient, a new bond detail) or a
  // recomputed prefill is not a new subject: it must not rewrite what the reader has typed.
  const formSubject = open ? `${asset.id}|${transaction?.id ?? 'new'}` : null;

  // The status line belongs to that subject: it goes back to idle during render when the subject
  // changes (React's «adjusting state when a prop changes») — the same moment the reset effect below
  // fires — never from the effect itself (`react-hooks/set-state-in-effect`).
  const [statusSubject, setStatusSubject] = useState<string | null>(null);
  if (statusSubject !== formSubject) {
    setStatusSubject(formSubject);
    if (formSubject) {
      setStatus({ phase: 'idle' });
      setSoldAll(null);
      setOpening({ convention, price: storedPrice });
    }
  }

  // Reset on open (Dialog Form Reset Pattern), once per subject, and enumerate EVERY field in the
  // new-record branch so stale values never carry across opens.
  const filledSubject = useRef<string | null>(null);
  useEffect(() => {
    if (filledSubject.current === formSubject) return;
    filledSubject.current = formSubject;
    if (!formSubject) return;
    if (transaction) {
      // Back-convert the stored euro to the quote the user typed, with the coefficient the trade
      // remembers (or the latest known, for a trade saved before the field existed).
      reset({
        type: transaction.type,
        date: transaction.date.toISOString().split('T')[0],
        quantity: seedDraft(transaction.quantity, PRECISE),
        pricePerUnit: seedDraft(openedPrice?.quote ?? transaction.pricePerUnit, pricedIn),
        fees: seedDraft(transaction.fees, EURO),
        linkedCashAssetId: transaction.linkedCashAssetId ?? NO_SETTLEMENT,
        withheldTaxEur: seedDraft(transaction.withheldTaxEur, EURO),
        indexationCoefficient: seedDraft(knownCoefficient, PRECISE),
        note: transaction.note ?? '',
      });
    } else {
      reset({
        type: prefillType ?? 'buy',
        date: todayIso,
        quantity: seedDraft(prefillQuantity, PRECISE),
        pricePerUnit: EMPTY_DRAFT,
        fees: EMPTY_DRAFT,
        linkedCashAssetId: prefillCash ?? NO_SETTLEMENT,
        withheldTaxEur: EMPTY_DRAFT,
        indexationCoefficient: seedDraft(knownCoefficient, PRECISE),
        note: prefillNote ?? '',
      });
    }
  }, [formSubject, transaction, prefillType, prefillQuantity, prefillCash, prefillNote, reset, todayIso, openedPrice, pricedIn, knownCoefficient]);

  const isAdjustment = type === 'adjustment';
  const heldQuantity = asset.quantity;
  // An edited sale is already off the holding, so what it may sell is read from the ledger, on the form's date.
  const isEditedSale = transaction?.type === 'sell';
  const sellableQuantity = isEditedSale
    ? maxSellableQuantity(existingTransactions, { ...transaction, date: date ? new Date(date) : transaction.date })
    : heldQuantity;
  // Judged only on current reads: during a reread or our own save the holding is in motion.
  const isSellAllStale =
    open && !submitting && !isLocked && isSellAllOutdated({ type, sellAllQuantity, heldQuantity: sellableQuantity });

  // The nominal, the ISIN, the indexation or the currency changed under the open form: the price in the field means another one.
  const isPricingStale = open && !submitting && !isLocked && opening !== null && opening.convention !== convention;

  // Native price the engine sees (bond BI quote → EUR-per-unit; everything else passthrough).
  const resolvedPricePerUnit = useMemo(() => {
    if (pricePerUnit === null) return undefined;
    return resolveEditedBondPrice(pricePerUnit, quoteBasis, isBondWithIsin, openedPrice);
  }, [pricePerUnit, quoteBasis, isBondWithIsin, openedPrice]);

  // Live EUR figures for the summary (estimated for non-EUR assets — server resolves the real FX).
  const currency = asset.currency || 'EUR';
  const isEur = currency.toUpperCase() === 'EUR';
  const shown = shownTradeFigures(type, { isBaseline, isEuroIndexed });
  const areFeesUnread = shown.has('fees') && isUnreadable(feesDraft);
  const isTaxUnread = shown.has('withheldTaxEur') && isUnreadable(taxDraft);
  const feesEur = shown.has('fees') ? Math.max(readableValue(feesDraft) ?? 0, 0) : 0;
  // One of the figures the total is made of cannot be read: the summary stays and prints «—».
  const isTotalUnread =
    isPricingStale || areFeesUnread || isUnreadable(quantityDraft) || isUnreadable(priceDraft) || (isEuroIndexed && isUnreadable(coefficientDraft));

  const summary = isTotalUnread ? { totalEur: null } : tradeSummary({ type, asset, quantity, pricePerUnit: resolvedPricePerUnit, feesEur });
  const realizedPreview = isTotalUnread
    ? null
    : previewSale({ type, asset, quantity, pricePerUnit: resolvedPricePerUnit, feesEur, existingTransactions, transaction, ownerId });

  const isTaxTyped = taxDraft.edited;
  // «Tasse trattenute» on a NEW sale follows the estimate until the owner types in it: the gain
  // moves with quantity, price and fees, and a prefill frozen at the first keystroke would be the
  // estimate of another trade. An edit never prefills — it shows what the trade stores, and an old
  // sale with no tax stays empty, or re-saving it would lower its account today.
  // From the review (RC1) the estimate already counts the carry-forward: it is the prefill, as long as the sale is
  // the quantity the review proposed (a changed quantity falls back to the plain estimate, which follows the gain).
  const plainEstimatedTax = prefillWithheldTax(
    realizedPreview && 'value' in realizedPreview ? realizedPreview.taxableGain : null,
    asset.taxRate
  );
  const estimatedTax = prefillTax !== undefined && quantity === prefillQuantity ? roundToCents(prefillTax) : plainEstimatedTax;
  useEffect(() => {
    if (!open || isEdit || type !== 'sell' || isTaxTyped) return;
    setValue('withheldTaxEur', seedDraft(estimatedTax, EURO));
  }, [open, isEdit, type, isTaxTyped, estimatedTax, setValue]);

  const taxEur = shown.has('withheldTaxEur') ? Math.max(readableValue(taxDraft) ?? 0, 0) : 0;
  const hasSettlement = linkedCashAssetId !== NO_SETTLEMENT;
  // An old sale credited its account gross: typing a tax now takes it out of the account TODAY.
  const isLegacySettledSell = isEdit && transaction?.type === 'sell' && !!transaction.linkedCashAssetId && transaction.withheldTaxEur === undefined;

  /** A refused save is said in the reading line; react-hook-form takes the focus to the first refused field. */
  const onInvalid = (fieldErrors: FieldErrors<TransactionFormInput>) => {
    const values = getValues();
    const refused = FIELD_LABELS.filter(([key]) => fieldErrors[key]);
    const isEmpty = (value: TransactionFormInput[keyof TransactionFormInput]) => (typeof value === 'object' ? isEmptyDraft(value) : !value);
    setStatus({
      phase: 'error',
      message: describeFormRefusal(
        refused.filter(([key]) => isEmpty(values[key])).map(([, label]) => label),
        refused.filter(([key]) => !isEmpty(values[key])).map(([, label]) => label)
      ),
    });
  };

  const inCurrency = isBondPctMode ? '%' : ` ${isEur ? '€' : currency}`;
  const describeQuantityChoice = (choice: ReadingChoice) => describeTradeChoice(`${choice.label} quote`, asset, choice.value, resolvedPricePerUnit);
  const describePriceChoice = (choice: ReadingChoice) =>
    describeTradeChoice(`${choice.label}${inCurrency}`, asset, quantity, resolveEditedBondPrice(choice.value, quoteBasis, isBondWithIsin, null));

  const onSubmit = async (data: TransactionFormValues) => {
    if (isDemo || !ownerId || isLocked || isSellAllStale || isPricingStale) return;

    const { quantity: qty, pricePerUnit: quote } = data;
    // The schema has refused a trade without them: this only tells the types.
    if (qty === undefined || quote === undefined) return;

    const taxValue =
      data.type === 'sell' && !isBaseline
        ? resolveWithheldTaxToSend({ fieldValue: data.withheldTaxEur, storedTax: transaction?.withheldTaxEur })
        : undefined;
    if (taxValue !== undefined && summary && summary.totalEur !== null && taxValue > summary.totalEur) {
      setStatus({ phase: 'error', message: 'Le tasse trattenute superano il ricavato della vendita.' });
      return;
    }

    setStatus({ phase: 'submitting' });
    const coefficientValue = data.indexationCoefficient;
    const price = resolveEditedBondPrice(quote, { nominalValue: bondNominal, indexationCoefficient: coefficientValue }, isBondWithIsin, openedPrice);
    const settlement =
      data.linkedCashAssetId && data.linkedCashAssetId !== NO_SETTLEMENT
        ? data.linkedCashAssetId
        : undefined;
    const noteValue = data.note?.trim() ? data.note.trim() : undefined;
    const feeValue = resolveFeesToSend(data.fees, transaction?.fees);

    // A nested function so the try below wraps ONE await: the React Compiler cannot lower
    // conditionals inside a try block.
    const persist = async () => {
      if (transaction) {
        // Edit. Baseline trades accept only quantity/pricePerUnit/note (server enforces it too).
        // «Nessuno» and an emptied note are sent as null: an absent key would keep what the trade stores.
        const sentNote = resolveClearedToSend(noteValue, transaction.note);
        const updates: AssetTransactionUpdate = isBaseline
          ? { quantity: qty, pricePerUnit: price, indexationCoefficient: coefficientValue, note: sentNote }
          : {
              date: new Date(data.date),
              quantity: qty,
              pricePerUnit: price,
              indexationCoefficient: coefficientValue,
              ...(data.type === 'adjustment'
                ? {}
                : { fees: feeValue, linkedCashAssetId: resolveClearedToSend(settlement, transaction.linkedCashAssetId) }),
              ...(taxValue !== undefined ? { withheldTaxEur: taxValue } : {}),
              note: sentNote,
            };
        const result = await updateMutation.mutateAsync({ transactionId: transaction.id, updates });
        toast.success(
          result.realizedPnlEur !== undefined
            ? `Operazione aggiornata · P&L realizzato ${formatSignedEur(result.realizedPnlEur)}`
            : 'Operazione aggiornata'
        );
      } else {
        const formData: AssetTransactionFormData = {
          assetId: asset.id,
          type: data.type,
          date: new Date(data.date),
          quantity: qty,
          pricePerUnit: price,
          indexationCoefficient: coefficientValue,
          ...(data.type === 'adjustment' ? {} : { fees: feeValue, linkedCashAssetId: settlement }),
          ...(taxValue !== undefined ? { withheldTaxEur: taxValue } : {}),
          note: noteValue,
        };
        const result = await createMutation.mutateAsync({ ...formData, ...(needsOpening && withOpening ? { withOpening: true } : {}) });
        onCreated?.(result, formData, estimateTradePriceEur(asset, formData.pricePerUnit));
        toast.success(
          result.realizedPnlEur !== undefined
            ? `Operazione registrata · P&L realizzato ${formatSignedEur(result.realizedPnlEur)}`
            : 'Operazione registrata'
        );
      }
      onClose();
    };

    try {
      await persist();
    } catch (error) {
      // A 422 body carries the server's own Italian, marked user-facing by the service; anything
      // else is translated rather than shown, so an SDK string never reaches the reader.
      setStatus({ phase: 'error', message: describeWriteError(error) });
    }
  };

  const priceLabel = isBondPctMode
    ? 'Prezzo (quotazione Borsa Italiana)'
    : isAdjustment
      ? `Nuovo PMC (${currency})`
      : `Prezzo per unità (${currency})`;

  const formId = 'transaction-form';

  // The reading: what this operation does while idle, what is happening while it saves, and why
  // it failed if it did. One sentence, in the one place the reader is already looking. While the
  // holding is being reread it says that instead; over a failed read the notice below says it all.
  const statusReading = describeModalStatus(submitting ? { phase: 'submitting' } : status, {
    idle: describeTradeIntent({
      type,
      isBaseline,
      hasSettlement,
      isDemo,
    }),
    submitting:
      type === 'sell'
        ? 'Sto registrando la vendita e aggiornando la posizione.'
        : 'Sto registrando l’operazione e aggiornando la posizione.',
  });
  const reading = isLocked
    ? view.read === 'unreadable'
      ? null
      : 'Sto leggendo il registro.'
    : isPricingStale
      ? describeChangedPricing()
      : isSellAllStale
        ? describeOutdatedSellAll(sellableQuantity, formatQty(sellableQuantity), isEditedSale)
        : statusReading;

  const footer = (
    <>
      <Button type="button" variant="outline" onClick={onClose}>
        Annulla
      </Button>
      <Button
        type="submit"
        form={formId}
        disabled={isDemo || submitting || isLocked || isSellAllStale || isPricingStale}
        aria-label={isDemo ? 'Non disponibile in modalità demo' : undefined}
      >
        {submitting ? 'Salvataggio...' : isEdit ? 'Salva modifiche' : 'Registra operazione'}
      </Button>
    </>
  );

  return (
    <ResponsiveModal
      open={open}
      onClose={onClose}
      eyebrow={`Registro operazioni · ${asset.name}`}
      title={isEdit ? 'Modifica operazione' : 'Registra operazione'}
      reading={reading}
      width="md"
      footer={footer}
    >
      <form id={formId} onSubmit={handleSubmit(onSubmit, onInvalid)} className="space-y-4">
        {isLocked && view.read === 'unreadable' && (
          <ErrorNotice
            notice={describeReadFailure({
              subject: 'Registro',
              consequence: 'La posizione di questo strumento non è stata riletta: l’operazione non si può salvare.',
              untouched: 'Le operazioni salvate non sono state toccate.',
              canRetry: true,
            })}
            onRetry={() => {
              void ledgerQuery.refetch();
              if (assetsQuery.isError) void assetsQuery.refetch();
            }}
          />
        )}

        {/* Type selector — segmented pill (DESIGN.md Variant B). Disabled in edit; locked for baseline. */}
        <div
          role="radiogroup"
          aria-label="Tipo di operazione"
          className={cn(
            'flex items-center gap-1 rounded-lg bg-muted p-1',
            isEdit && 'opacity-60'
          )}
        >
          {TYPE_OPTIONS.map((option) => {
            const isActive = type === option.key;
            return (
              <button
                key={option.key}
                type="button"
                role="radio"
                aria-checked={isActive}
                disabled={isEdit}
                onClick={() => setValue('type', option.key)}
                className={cn(
                  'relative flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed',
                  isActive ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {isActive && (
                  <motion.div
                    layoutId={`trade-type-pill-${layoutId}`}
                    className="absolute inset-0 rounded-md bg-segment-active shadow-sm"
                    transition={
                      reducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 400, damping: 35 }
                    }
                  />
                )}
                <span className="relative z-10">{option.label}</span>
              </button>
            );
          })}
        </div>

        {isBaseline && (
          <p className="text-xs text-muted-foreground">
            Posizione iniziale: puoi modificarne solo quantità, prezzo e nota.
          </p>
        )}

        {needsOpening && (
          <div className="flex items-start gap-2 rounded-md border p-3">
            <Checkbox
              id="trade-opening"
              checked={withOpening}
              onCheckedChange={(checked) => setWithOpening(checked === true)}
              className="mt-0.5"
            />
            <Label htmlFor="trade-opening" className="text-sm font-normal leading-snug">
              Registra anche la posizione iniziale: {Number(asset.quantity.toFixed(6))} quote già tracciate
              senza operazioni, al PMC dell’asset. Non muove denaro. Senza, la prima operazione
              sovrascriverebbe la quantità.
            </Label>
          </div>
        )}

        {/* Data — hidden for baseline (its date is locked to the migration day). */}
        {!isBaseline && (
          <div className="space-y-2">
            <Label htmlFor="trade-date">Data</Label>
            <Controller
              control={control}
              name="date"
              render={({ field }) => (
                <DateField
                  ref={field.ref}
                  id="trade-date"
                  name={field.name}
                  min={minDateIso}
                  max={todayIso}
                  value={field.value ?? ''}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                />
              )}
            />
            {errors.date && <p className="text-sm text-destructive">{errors.date.message}</p>}
            {ownBaseline && (
              <p className="text-xs text-muted-foreground">
                Le operazioni di questo asset partono dalla posizione iniziale del{' '}
                {formatItDate(ownBaseline.date)}.
              </p>
            )}
          </div>
        )}

        {/* Quantità */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="trade-quantity">
              {isAdjustment ? 'Nuova quantità' : 'Quantità'}
            </Label>
            {type === 'sell' && sellableQuantity > 0 && !isLocked && (
              <button
                type="button"
                onClick={() => {
                  setValue('quantity', seedDraft(sellableQuantity, PRECISE), { shouldValidate: !!errors.quantity });
                  setSoldAll(sellableQuantity);
                }}
                className="text-xs font-medium text-primary hover:text-primary/80 transition-colors"
              >
                Vendi tutto ({formatQty(sellableQuantity)})
              </button>
            )}
          </div>
          <FormNumberField
            control={control}
            name="quantity"
            id="trade-quantity"
            rule={PRECISE}
            placeholder={isAdjustment ? 'es. 10' : 'es. 5'}
            describedBy={type === 'sell' ? 'trade-quantity-hint' : undefined}
            describeChoice={describeQuantityChoice}
          />
          {type === 'sell' && (
            <p id="trade-quantity-hint" className="text-xs text-muted-foreground">
              {isEditedSale ? 'Quantità vendibile' : 'Quantità posseduta'}: {isLocked ? '—' : formatQty(sellableQuantity)}
            </p>
          )}
        </div>

        {/* Prezzo / Nuovo PMC */}
        <div className="space-y-2">
          <Label htmlFor="trade-price">{priceLabel}</Label>
          <FormNumberField
            control={control}
            name="pricePerUnit"
            id="trade-price"
            rule={pricedIn}
            placeholder={isBondPctMode ? 'es. 100 (quotazione Borsa Italiana)' : 'es. 85,1234'}
            describeChoice={describePriceChoice}
          />
          {isBondPctMode && resolvedPricePerUnit !== undefined && (
            <p className="text-xs font-medium text-primary">
              ≈ {formatCurrency(resolvedPricePerUnit)} per unità
            </p>
          )}
        </div>

        {/* BTP€i: the quote is real — the euro paid is quote × coefficient at the trade date. */}
        {isEuroIndexed && (
          <div className="space-y-2">
            <Label htmlFor="trade-indexation-coefficient">Coefficiente di indicizzazione alla data</Label>
            <FormNumberField
              control={control}
              name="indexationCoefficient"
              id="trade-indexation-coefficient"
              rule={PRECISE}
              placeholder="es. 1,23456"
              describedBy="trade-indexation-coefficient-hint"
            />
            <p id="trade-indexation-coefficient-hint" className="text-xs text-muted-foreground">
              Dal contratto della banca o dalla tabella giornaliera del MEF per il giorno dell&apos;operazione.
            </p>
          </div>
        )}

        {/* Commissioni + Conto di regolamento — buy/sell only, and never for a baseline (its editable
            fields are limited to quantity/PMC/note). */}
        {!isAdjustment && !isBaseline && (
          <>
            <div className="space-y-2">
              <Label htmlFor="trade-fees">Commissioni (€)</Label>
              <FormNumberField control={control} name="fees" id="trade-fees" rule={EURO} placeholder="es. 1,00" describedBy="trade-fees-hint" />
              <p id="trade-fees-hint" className="text-xs text-muted-foreground">
                Non entra nel PMC: va in Cashflow come spesa, nella categoria delle commissioni scelta in Impostazioni.
              </p>
            </div>

            {type === 'sell' && (
              <div className="space-y-2">
                <Label htmlFor="trade-withheld-tax">
                  Tasse trattenute (€){' '}
                  <span className="font-normal text-muted-foreground">(opzionale)</span>
                </Label>
                <FormNumberField
                  control={control}
                  name="withheldTaxEur"
                  id="trade-withheld-tax"
                  rule={EURO}
                  placeholder="es. 26,00"
                  describedBy="trade-withheld-tax-hint"
                />
                <p id="trade-withheld-tax-hint" className="text-xs text-muted-foreground">
                  {describeWithheldTaxField({ isEdit, isLegacySettledSell, hasEstimate: estimatedTax !== undefined, isTyped: isTaxTyped })}
                </p>
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="trade-settlement">Conto di regolamento</Label>
              <Select
                value={linkedCashAssetId ?? NO_SETTLEMENT}
                onValueChange={(value) => setValue('linkedCashAssetId', value)}
              >
                <SelectTrigger id="trade-settlement" aria-label="Conto di regolamento">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_SETTLEMENT}>Nessuno</SelectItem>
                  {cashAssets.map((cash) => (
                    <SelectItem key={cash.id} value={cash.id}>
                      {cash.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {describeSettlementTiming(date ?? '', todayIso)}
              </p>
            </div>
          </>
        )}

        {isAdjustment && (
          <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
            Imposta la posizione da questa data: per split, correzioni o strumenti valorizzati a
            versamento. Nessuna plusvalenza realizzata.
          </p>
        )}

        {/* Note */}
        <div className="space-y-2">
          <Label htmlFor="trade-note">Note</Label>
          <Textarea
            id="trade-note"
            rows={2}
            placeholder="Facoltativo"
            {...register('note')}
          />
          {errors.note && <p className="text-sm text-destructive">{errors.note.message}</p>}
        </div>

        {/* What the save will do — a sub-tile on the muted surface, at the tile's cadence. */}
        {summary && (
          <div className="space-y-1 rounded-xl bg-muted p-3.5">
            <p className={TILE_SUB_EYEBROW_CLASS}>Cosa succede al salvataggio</p>
            <div className="flex items-baseline justify-between gap-3 pt-1.5 text-sm">
              <span className="text-muted-foreground">
                {isEur ? 'Totale' : 'Totale stimato'}
              </span>
              <span className="font-mono font-semibold tabular-nums text-foreground">
                {summary.totalEur === null ? '—' : cachedFormatCurrencyEUR(summary.totalEur)}
              </span>
            </div>
            {type === 'sell' && realizedPreview && 'value' in realizedPreview && (
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="text-muted-foreground">P&L realizzato stimato</span>
                <span
                  className={cn(
                    'font-mono font-semibold tabular-nums',
                    realizedPreview.value > 0
                      ? 'text-positive'
                      : realizedPreview.value < 0
                        ? 'text-destructive'
                        : 'text-muted-foreground'
                  )}
                >
                  {formatSignedEur(realizedPreview.value)}
                </span>
              </div>
            )}
            {type === 'sell' && (taxEur > 0 || isTaxUnread) && (
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="text-muted-foreground">Tasse trattenute</span>
                <span className="font-mono font-semibold tabular-nums text-foreground">
                  {isTaxUnread ? '—' : cachedFormatCurrencyEUR(-taxEur)}
                </span>
              </div>
            )}
            {type === 'sell' && hasSettlement && (
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="text-muted-foreground">
                  {isEur ? 'Accredito sul conto' : 'Accredito sul conto stimato'}
                </span>
                <span className="font-mono font-semibold tabular-nums text-foreground">
                  {summary.totalEur === null || isTaxUnread ? '—' : cachedFormatCurrencyEUR(roundToCents(summary.totalEur - taxEur))}
                </span>
              </div>
            )}
            {type === 'sell' && realizedPreview && 'error' in realizedPreview && (
              <p className="text-xs text-destructive">{realizedPreview.error}</p>
            )}
          </div>
        )}
      </form>
    </ResponsiveModal>
  );
}

// ── Local formatting helpers ────────────────────────────────────────────────

/** Signed EUR, e.g. "+1.234,56 €" / "−89,00 €" — sign always explicit for P&L figures. */
function formatSignedEur(value: number): string {
  const sign = value > 0 ? '+' : '';
  return `${sign}${cachedFormatCurrencyEUR(value)}`;
}

/** Compact quantity display (up to 8 decimals for crypto, trailing zeros trimmed). */
function formatQty(value: number): string {
  return value.toLocaleString('it-IT', { useGrouping: 'always', maximumFractionDigits: 8 });
}

/** DD/MM/YYYY of the Italian calendar day (a baseline is dated to start-of-day Italy), without pulling date-fns into this module. */
function formatItDate(date: Date): string {
  return new Intl.DateTimeFormat('it-IT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Europe/Rome',
  }).format(date);
}
