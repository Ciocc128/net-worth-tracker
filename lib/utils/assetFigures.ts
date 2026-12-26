/**
 * The typed figures of the instrument form (doc/specs/virgola-importi.md § 2.3, § 4.3–4.7): the rule of each field,
 * which ones the save takes for the type chosen, what they read as and what stops it.
 *
 * A field that the type does not show is not asked for and blocks nothing: it gives back what the form opened with,
 * so a TER typed by mistake on a stock is not saved and the one already on the document is not lost.
 */
import { isLedgerAssetType } from '@/types/assetTransactions';
import type { AssetClass, AssetOwnerShare, AssetType } from '@/types/assets';
import { hasMarketPrice } from '@/lib/utils/assetPricing';
import { sliceUnit } from '@/lib/utils/assetSlice';
import {
  EMPTY_DRAFT,
  PERCENT,
  PRECISE,
  amountRule,
  decimalsOf,
  draftProblem,
  isUnreadable,
  readableValue,
  rereadDraft,
  seedDraft,
  type NumberDraft,
  type NumberLimits,
  type NumberRule,
} from '@/lib/utils/numberInput';

// ─── The rules ────────────────────────────────────────────────────────────────

export const LEVERAGE: NumberRule = { kind: 'precise', min: 1, max: 10 };
export const DEBT_RATE: NumberRule = { kind: 'percent', min: 0, max: 30 };

const SIGNED_EURO: NumberRule = { kind: 'euro', signed: true };
const SIGNED_AMOUNT: NumberRule = { kind: 'euro', signed: true, unit: null };

/**
 * «Quantità» is an amount of money where the value lives in it at price 1 (an account, a property, a fund, a loan)
 * and a count everywhere else. Only an account goes below zero.
 */
export function quantityRule(type: AssetType, currency: string | undefined): NumberRule {
  const amount = amountRule(currency);
  if (type === 'cash') return amount.unit === null ? SIGNED_AMOUNT : SIGNED_EURO;
  return type === 'realestate' || type === 'pensionFund' || type === 'loan' ? amount : PRECISE;
}

// ─── The figures of the form ──────────────────────────────────────────────────

/** The one-figure fields, each a `NumberDraft` in the form. */
export type AssetFigureName =
  | 'quantity'
  | 'manualPrice'
  | 'averageCost'
  | 'taxRate'
  | 'totalExpenseRatio'
  | 'leverageRatio'
  | 'debtInterestRate'
  | 'bondCouponRate'
  | 'bondNominalValue'
  | 'bondFinalPremiumRate'
  | 'bondIndexationCoefficient';

export type AssetFigureDrafts = Record<AssetFigureName, NumberDraft>;
export type AssetFigures = Partial<Record<AssetFigureName, number>> & { quantity: number };

export interface AssetFigureContext {
  type: AssetType;
  assetClass: AssetClass;
  subCategory?: string;
  /** `watchBondInflationIndexation === 'euro'`: a BTP€i. */
  isEuroIndexed: boolean;
  /** A coupon paid once at maturity has one rate and no steps. */
  hasCouponSteps: boolean;
  /** An instrument of the ledger being edited: quantity and average cost come from its trades. */
  isLedgerEdit: boolean;
  isCreate: boolean;
  /** «Nuovo asset» of Accumulo: it is born at 0 with no opening trade. */
  isCreatedEmpty: boolean;
}

export interface FigureProblem {
  path: (string | number)[];
  message: string;
}

const percentLimits = (name: string): NumberLimits => ({
  min: { value: 0, message: `${name} non può essere sotto lo 0%` },
  max: { value: 100, message: `${name} non può superare il 100%` },
});

const LIMITS: Record<AssetFigureName, NumberLimits> = {
  quantity: { required: 'Inserisci la cifra' },
  manualPrice: { positive: 'Il prezzo deve essere maggiore di zero' },
  averageCost: { positive: 'Il prezzo di carico deve essere maggiore di zero' },
  taxRate: { nonnegative: "L'aliquota non può essere negativa", max: { value: 100, message: "L'aliquota non può superare il 100%" } },
  totalExpenseRatio: { nonnegative: 'Il TER non può essere negativo', max: { value: 100, message: 'Il TER non può superare il 100%' } },
  leverageRatio: { min: { value: 1, message: 'La leva deve essere almeno 1' }, max: { value: 10, message: 'Leva massima 10' } },
  debtInterestRate: { nonnegative: 'Il TAN non può essere negativo', max: { value: 30, message: 'Un TAN tra 0 e 30%' } },
  bondCouponRate: percentLimits('Il tasso'),
  bondNominalValue: { positive: 'Il valore nominale deve essere positivo' },
  bondFinalPremiumRate: percentLimits('Il premio'),
  bondIndexationCoefficient: { positive: 'Il coefficiente deve essere positivo' },
};

/** The figures the form shows for this type: the only ones asked for. */
export function shownAssetFigures(context: AssetFigureContext): Set<AssetFigureName> {
  const { type, assetClass, subCategory, isLedgerEdit, isCreate, isCreatedEmpty } = context;
  const isLedgerCreate = isCreate && isLedgerAssetType(type);
  const opensEmpty = isLedgerCreate && isCreatedEmpty;
  const shown = new Set<AssetFigureName>();
  if (!isLedgerEdit && !opensEmpty) shown.add('quantity');
  if (isLedgerAssetType(type)) {
    shown.add('taxRate');
    if (!isLedgerEdit && !opensEmpty) shown.add('averageCost');
  }
  if (type === 'etf' || type === 'commodity' || type === 'crypto') shown.add('totalExpenseRatio');
  if (type === 'etf') shown.add('leverageRatio');
  if (type === 'loan') shown.add('debtInterestRate');
  if (hasMarketPrice(type, subCategory || undefined) && !isLedgerCreate) shown.add('manualPrice');
  if (type === 'bond' && assetClass === 'bonds') {
    for (const name of ['bondCouponRate', 'bondNominalValue', 'bondFinalPremiumRate'] as const) shown.add(name);
    if (context.isEuroIndexed) shown.add('bondIndexationCoefficient');
  }
  return shown;
}

/** The rule of a refusal's words: the unit and the decimals a field asks for. */
function ruleOf(name: AssetFigureName, context: AssetFigureContext, currency: string, price: NumberRule): NumberRule {
  switch (name) {
    case 'quantity':
      return quantityRule(context.type, currency);
    case 'manualPrice':
    case 'averageCost':
      return price;
    case 'leverageRatio':
      return LEVERAGE;
    case 'debtInterestRate':
      return DEBT_RATE;
    case 'bondNominalValue':
      return amountRule(currency);
    case 'bondIndexationCoefficient':
      return PRECISE;
    default:
      return PERCENT;
  }
}

export function readAssetFigures(
  drafts: AssetFigureDrafts,
  context: AssetFigureContext,
  { currency, price }: { currency: string; price: NumberRule }
): { figures: AssetFigures; problems: FigureProblem[] } {
  const shown = shownAssetFigures(context);
  const problems: FigureProblem[] = [];
  const figures: AssetFigures = { quantity: 0 };
  for (const name of Object.keys(LIMITS) as AssetFigureName[]) {
    const draft = drafts[name];
    if (!shown.has(name)) {
      if (draft.origin !== null) figures[name] = draft.origin;
      continue;
    }
    const message = draftProblem(draft, ruleOf(name, context, currency, price), LIMITS[name]);
    if (message !== null) problems.push({ path: [name], message });
    else {
      const value = readableValue(draft);
      if (value !== null) figures[name] = value;
    }
  }
  if (shown.has('quantity') && context.type !== 'cash' && figures.quantity < 0) {
    problems.push({ path: ['quantity'], message: 'La quantità non può essere negativa' });
  }
  return { figures, problems };
}

// ─── The steps of a coupon ────────────────────────────────────────────────────

export interface CouponStepDraft {
  yearFrom: number;
  yearTo: number;
  rate: NumberDraft;
}

export function readCouponSteps(steps: readonly CouponStepDraft[] | undefined, isShown: boolean): { steps: { yearFrom: number; yearTo: number; rate: number }[] | undefined; problems: FigureProblem[] } {
  const problems: FigureProblem[] = [];
  const read = steps?.map(({ rate, ...years }, index) => {
    if (!isShown) return { ...years, rate: rate.origin ?? 0 };
    const message = draftProblem(rate, PERCENT, { required: 'Inserisci il tasso', ...percentLimits('Il tasso') });
    if (message !== null) problems.push({ path: ['bondCouponRateSchedule', index, 'rate'], message });
    return { ...years, rate: readableValue(rate) ?? 0 };
  });
  return { steps: read, problems };
}

// ─── The composition ──────────────────────────────────────────────────────────

/** What a sum to 100 may miss, in ten-thousandths of a point: 0,01, for three thirds typed to two decimals. */
const SUM_TOLERANCE = 100;
/** Counted in whole ten-thousandths, the precision of a row: in binary 100 − 99,99 is more than 0,01. */
export const isWholeSum = (total: number): boolean => Math.abs(Math.round(total * 10_000) - 1_000_000) <= SUM_TOLERANCE;
const SHARE_LIMITS = percentLimits('Una percentuale');

/** A row's refusal in words; an empty row is worth 0. */
export const compositionRowProblem = (percentage: NumberDraft): string | null => draftProblem(percentage, PERCENT, SHARE_LIMITS);

/** The sum of the rows, null while one of them cannot be read. */
export function compositionTotal(percentages: readonly NumberDraft[]): number | null {
  return percentages.some(isUnreadable) ? null : percentages.reduce((sum, draft) => sum + (readableValue(draft) ?? 0), 0);
}

// ─── The average of several brokers ───────────────────────────────────────────

export interface BrokerEntry {
  qty: NumberDraft;
  price: NumberDraft;
}

export const EMPTY_BROKER: BrokerEntry = { qty: EMPTY_DRAFT, price: EMPTY_DRAFT };

/** The weighted average cost: `unread` while a row cannot be read, null with no complete row. */
export function brokersAverage(entries: readonly BrokerEntry[]): number | null | 'unread' {
  if (entries.some(({ qty, price }) => isUnreadable(qty) || isUnreadable(price))) return 'unread';
  let units = 0;
  let cost = 0;
  for (const entry of entries) {
    const qty = readableValue(entry.qty) ?? 0;
    const price = readableValue(entry.price) ?? 0;
    if (qty <= 0 || price <= 0) continue;
    units += qty;
    cost += qty * price;
  }
  // Eight decimals, as many as the field can show: the average «Usa» writes is the one that is saved (D-VI7).
  return units > 0 ? Number((cost / units).toFixed(8)) : null;
}

// ─── The owners' quotas ───────────────────────────────────────────────────────

export type OwnerSharesMode = 'percent' | 'units';

export interface OwnerShareDraft {
  memberId: string;
  amount: NumberDraft;
  /** The figure this one was converted from, to give it back whole when the form of the quotas returns. */
  convertedFrom?: { amount: NumberDraft; base: number };
}

/** The rule of a quota: a percent, a count of quote, or the money of an account or a property. */
export function ownerShareRule(mode: OwnerSharesMode, asset: { type: AssetType; subCategory?: string; currency: string }): NumberRule {
  if (mode === 'percent') return PERCENT;
  const unit = sliceUnit(asset);
  return unit.kind === 'units' ? PRECISE : amountRule(unit.currency);
}

/** The rows that count: not the rest member's, whose row is computed. */
export function countedOwnerShares(shares: readonly OwnerShareDraft[] | undefined, restMemberId: string | undefined): OwnerShareDraft[] {
  const rest = restMemberId && restMemberId !== '__none__' ? restMemberId : null;
  return (shares ?? []).filter((share) => share.memberId !== rest);
}

/** Whether a quota that counts cannot be read under the rule its form has now. */
export const hasUnreadShare = (shares: readonly OwnerShareDraft[] | undefined, restMemberId: string | undefined, rule: NumberRule): boolean =>
  countedOwnerShares(shares, restMemberId).some(({ amount }) => draftProblem(amount, rule) !== null);

/** The quotas a save writes: the positive ones, in the form they are typed in. */
export function readOwnerShares(shares: readonly OwnerShareDraft[] | undefined, restMemberId: string | undefined, mode: OwnerSharesMode): AssetOwnerShare[] {
  return countedOwnerShares(shares, restMemberId).flatMap(({ memberId, amount }) => {
    const value = readableValue(amount) ?? 0;
    if (value <= 0) return [];
    return [mode === 'percent' ? { memberId, percent: value } : { memberId, units: value }];
  });
}

/**
 * The quotas in the other form: 50% of 100 quote is 50 quote. Going back without touching anything gives back the
 * figure that was there, instead of rounding it twice (§ 4.2).
 */
export function convertOwnerShares(shares: readonly OwnerShareDraft[], next: OwnerSharesMode, base: number, rule: NumberRule): OwnerShareDraft[] {
  return shares.map(({ memberId, amount, convertedFrom }) => {
    if (convertedFrom && !amount.edited && convertedFrom.base === base) return { memberId, amount: convertedFrom.amount };
    const value = readableValue(amount);
    if (value === null) return { memberId, amount: rereadDraft(amount, rule) };
    const converted = next === 'percent' ? (base > 0 ? (value / base) * 100 : 0) : (value / 100) * base;
    return { memberId, amount: seedDraft(Number(converted.toFixed(decimalsOf(rule))), rule), convertedFrom: { amount, base } };
  });
}
