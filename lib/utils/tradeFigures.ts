/**
 * The typed figures of a trade (doc/specs/virgola-importi.md § 4.3–4.7): which of them the save takes, what they
 * read as and what stops it. A field that is not on screen (the fee of an adjustment, the tax of a purchase)
 * neither enters the write nor blocks it.
 */
import { EURO, PRECISE, draftProblem, readableValue, type NumberDraft, type NumberLimits, type NumberRule } from '@/lib/utils/numberInput';
import type { AssetTransactionType } from '@/types/assetTransactions';

export interface TradeFigureDrafts {
  type: AssetTransactionType;
  quantity: NumberDraft;
  pricePerUnit: NumberDraft;
  fees: NumberDraft;
  withheldTaxEur: NumberDraft;
  indexationCoefficient: NumberDraft;
}

export type TradeFigureName = Exclude<keyof TradeFigureDrafts, 'type'>;

export interface TradeFigures {
  quantity: number | undefined;
  pricePerUnit: number | undefined;
  fees: number | undefined;
  withheldTaxEur: number | undefined;
  indexationCoefficient: number | undefined;
}

export interface TradeFigureContext {
  /** `priceRule` of the instrument: euro, a quote, another currency. */
  price: NumberRule;
  isBaseline: boolean;
  /** A BTP€i: the coefficient at the trade date is part of its price. */
  isEuroIndexed: boolean;
}

export interface TradeFigureProblem {
  field: TradeFigureName;
  message: string;
}

const POSITIVE_QUANTITY: NumberLimits = { required: 'Inserisci la quantità', positive: 'La quantità deve essere maggiore di zero' };
/** An adjustment can close the position: zero is a quantity. */
const ADJUSTED_QUANTITY: NumberLimits = { required: 'Inserisci la quantità', nonnegative: 'La quantità non può essere negativa' };
const PRICE_LIMITS: NumberLimits = { required: 'Inserisci il prezzo', nonnegative: 'Il prezzo non può essere negativo' };
const FEE_LIMITS: NumberLimits = { nonnegative: 'Le commissioni non possono essere negative' };
const TAX_LIMITS: NumberLimits = { nonnegative: 'Le tasse non possono essere negative' };
const COEFFICIENT_LIMITS: NumberLimits = {
  required: 'Serve il coefficiente di indicizzazione alla data dell’operazione',
  positive: 'Il coefficiente deve essere positivo',
};

/** The figures on screen for this trade: the others are not asked for. */
export function shownTradeFigures(type: AssetTransactionType, { isBaseline, isEuroIndexed }: Pick<TradeFigureContext, 'isBaseline' | 'isEuroIndexed'>): Set<TradeFigureName> {
  const shown = new Set<TradeFigureName>(['quantity', 'pricePerUnit']);
  if (isEuroIndexed) shown.add('indexationCoefficient');
  if (type !== 'adjustment' && !isBaseline) shown.add('fees');
  if (type === 'sell' && !isBaseline) shown.add('withheldTaxEur');
  return shown;
}

export function readTradeFigures(drafts: TradeFigureDrafts, context: TradeFigureContext): { figures: TradeFigures; problems: TradeFigureProblem[] } {
  const shown = shownTradeFigures(drafts.type, context);
  const problems: TradeFigureProblem[] = [];
  const read = (field: TradeFigureName, rule: NumberRule, limits: NumberLimits): number | undefined => {
    if (!shown.has(field)) return undefined;
    const message = draftProblem(drafts[field], rule, limits);
    if (message === null) return readableValue(drafts[field]) ?? undefined;
    problems.push({ field, message });
    return undefined;
  };
  const figures: TradeFigures = {
    quantity: read('quantity', PRECISE, drafts.type === 'adjustment' ? ADJUSTED_QUANTITY : POSITIVE_QUANTITY),
    pricePerUnit: read('pricePerUnit', context.price, PRICE_LIMITS),
    indexationCoefficient: read('indexationCoefficient', PRECISE, COEFFICIENT_LIMITS),
    fees: read('fees', EURO, FEE_LIMITS),
    withheldTaxEur: read('withheldTaxEur', EURO, TAX_LIMITS),
  };
  return { figures, problems };
}

/**
 * The `fees` a form sends. An absent key means «keep the old value» to the API, so a fee taken away from a trade
 * that had one goes out as 0; until VI2 it stayed on the trade and in Cashflow.
 */
export function resolveFeesToSend(fees: number | undefined, storedFees: number | undefined): number | undefined {
  if (fees !== undefined && fees > 0) return fees;
  return storedFees !== undefined && storedFees > 0 ? 0 : undefined;
}

/**
 * The settlement account or the note an edit sends: the form's value, or null when the trade had one and the form has
 * none. Leaving the key out would keep the stored value (`AssetTransactionUpdate`).
 */
export function resolveClearedToSend(value: string | undefined, stored: string | undefined): string | null | undefined {
  if (value) return value;
  return stored ? null : undefined;
}
