/**
 * What ONE instrument earned over its whole recorded history, before tax (REN5, doc/rendimenti-review/ren5.md):
 * every purchase, sale and repurchase, gross dividends and coupons, every commission once.
 *
 * Total and XIRR are two readings of the SAME signed cents (`collectLegs`), so they cannot answer different
 * questions. A figure the records cannot support is withheld with its reason, never approximated: an opening
 * position has a cost but no purchase dates, a receipt without euros has no amount, and two rates that both fit
 * the flows are no rate.
 *
 * Not the ledger's replay: `replayTransactions` owns average costs, realized P&L and the taxable gain, and an
 * adjustment there resets the euro cost at the rate of the adjustment day. Here the euros really paid are carried
 * across it (`foldLedger`).
 *
 * Pure: no Firebase, no clock. Today's Italian date is an input.
 */

import type { Asset } from '@/types/assets';
import type { AssetTransaction } from '@/types/assetTransactions';
import type { DividendReceipt } from '@/lib/utils/performanceAttribution';
import { EPSILON, sortTransactionsForReplay } from '@/lib/utils/assetTransactionUtils';
import { toCents } from '@/lib/utils/cents';
import { isEurNative } from '@/lib/utils/costBasisEur';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import { solveDatedXirr, type DatedXirrFlow } from '@/lib/utils/datedXirr';

/** The instrument's own fields the figures need; the quantity comes from its trades. */
export type InstrumentPrice = Pick<Asset, 'currency' | 'currentPrice' | 'currentPriceEur'>;

/** Days with units in hand from which a rate may be annual (D-REN57). */
export const MIN_ANNUAL_INVESTED_DAYS = 365;
/** Under that, days without units may be at most this share of the span: `periodReturn` compounds them too. */
export const MAX_IDLE_SHARE = 0.1;
/** Relative tolerance on the native cost of an adjustment: within it nothing was corrected (§ 2.4). */
const ADJUSTMENT_TOLERANCE = 0.001;
const MS_PER_DAY = 86_400_000;

/** Why there is no figure at all, in the order the window names them. */
export type MissingData = 'receiptAmount' | 'price' | 'openingRate' | 'clearedPosition' | 'zeroCost';

/** Why there is a total and no XIRR. */
export type MissingXirr = 'opening' | 'adjustment' | 'idle' | 'multiple' | 'noRoot' | 'unresolved' | 'indeterminate';

export interface InstrumentTotal {
  /** `cost`: measured from an opening position or a corrected cost, not from every purchase («Guadagno sul costo»). */
  basis: 'history' | 'cost';
  gainCents: number;
  /** Fraction of everything spent on purchases, repurchases included. */
  percentage: number;
  /** Gross receipts and commissions already inside the gain. */
  incomeCents: number;
  feeCents: number;
  /** With basis `cost`: an opening position, or an adjustment alone. */
  hasOpening: boolean;
  /** The euro cost of a foreign opening position stands on a rate that is not the purchase's. */
  isOpeningCostApproximate: boolean;
}

export interface InstrumentXirr {
  kind: 'annual' | 'period';
  /** Fraction: 0.1 = +10%. */
  rate: number;
  /** The full span, first operation to end. */
  spanDays: number;
}

export interface InstrumentReturn {
  total: InstrumentTotal | null;
  missingData: MissingData | null;
  xirr: InstrumentXirr | null;
  missingXirr: MissingXirr | null;
  /** Receipts paid before the first operation; `cents` is null when one has no reliable euro amount. */
  earlierReceipts: { count: number; cents: number | null } | null;
}

/** Days from the epoch of an Italian civil date: a difference of two is never off by a clock change. */
function civilDay(iso: string): number {
  const [year, month, day] = iso.split('-').map(Number);
  return Date.UTC(year, month - 1, day) / MS_PER_DAY;
}

const italyDay = (date: Date) => civilDay(getItalyDateIso(date));

const isAmount = (value: number | undefined): value is number => typeof value === 'number' && Number.isFinite(value);

/**
 * The gross of a receipt in euro cents, or null when the record cannot say it (§ 2.5). Stricter than
 * `distributionGrossEur`, which falls back to nets and to native amounts and stays with Rendimenti until REN17b.
 */
export function receiptGrossCents(receipt: DividendReceipt): number | null {
  if (!receipt.currency) return null;

  // A net without its tax is not a gross. (The readers print a missing net as 0.)
  const fromNet = receipt.netAmount > 0 && isAmount(receipt.taxAmount) ? receipt.netAmount + receipt.taxAmount : undefined;
  const native = isAmount(receipt.grossAmount) ? receipt.grossAmount : fromNet;
  if (!isAmount(native)) return null;

  // In euro the native amount IS the euro amount: a `grossAmountEur` beside it is left over from another currency.
  if (receipt.currency.toUpperCase() === 'EUR') return toCents(native);

  if (!isAmount(receipt.grossAmountEur)) return null;
  if (isAmount(receipt.exchangeRate)) {
    const gap = Math.abs(native * receipt.exchangeRate - receipt.grossAmountEur);
    if (gap > 0.01 + EPSILON) return null;
  }
  return toCents(receipt.grossAmountEur);
}

/** EUR price of one unit, or null: `unitPriceEur` would hand back the native price of a foreign instrument. */
function reliablePriceEur(price: InstrumentPrice): number | null {
  const value = isEurNative(price) ? price.currentPrice : price.currentPriceEur;
  return isAmount(value) && value > 0 ? value : null;
}

interface LedgerFold {
  quantity: number;
  /** Trades as signed cents on their Italian day. */
  legs: { day: number; cents: number }[];
  purchaseCents: number;
  feeCents: number;
  /** What the adjustments added to (or took from) the cost without a purchase. */
  correctionCents: number;
  hasOpening: boolean;
  hasCostAdjustment: boolean;
  isCleared: boolean;
  /** Quantity at the end of each day with a trade, in order. */
  dayEnds: { day: number; quantity: number }[];
  lastSaleDay: number | null;
}

/** One pass over the sorted trades. */
function foldLedger(trades: AssetTransaction[]): LedgerFold {
  const fold: LedgerFold = {
    quantity: 0, legs: [], purchaseCents: 0, feeCents: 0, correctionCents: 0,
    hasOpening: false, hasCostAdjustment: false, isCleared: false, dayEnds: [], lastSaleDay: null,
  };
  // The open position's cost, in the native currency and in the euros really paid, fees out of both.
  let nativeCost = 0;
  let economicCost = 0;

  for (const trade of trades) {
    const day = italyDay(trade.date);
    const fees = trade.fees ?? 0;

    if (trade.type === 'buy') {
      const cents = toCents(trade.quantity * trade.priceEur + fees);
      fold.legs.push({ day, cents: -cents });
      fold.purchaseCents += cents;
      fold.feeCents += toCents(fees);
      fold.hasOpening ||= trade.isBaseline === true;
      fold.quantity += trade.quantity;
      nativeCost += trade.quantity * trade.pricePerUnit;
      economicCost += trade.quantity * trade.priceEur;
    } else if (trade.type === 'sell') {
      fold.legs.push({ day, cents: toCents(trade.quantity * trade.priceEur - fees) });
      fold.feeCents += toCents(fees);
      fold.lastSaleDay = day;
      const left = fold.quantity - trade.quantity;
      const keptShare = left > EPSILON ? left / fold.quantity : 0;
      fold.quantity = left > EPSILON ? left : 0;
      nativeCost *= keptShare;
      economicCost *= keptShare;
    } else {
      const adjusted = applyAdjustment(trade, { quantity: fold.quantity, nativeCost, economicCost });
      if (adjusted.outcome === 'cleared') fold.isCleared = true;
      if (adjusted.outcome === 'corrected') fold.hasCostAdjustment = true;
      if (adjusted.outcome === 'corrected') fold.correctionCents += toCents(adjusted.economicCost - economicCost);
      fold.quantity = trade.quantity > EPSILON ? trade.quantity : 0;
      nativeCost = trade.quantity * trade.pricePerUnit;
      economicCost = adjusted.economicCost;
    }

    const last = fold.dayEnds.at(-1);
    if (last?.day === day) last.quantity = fold.quantity;
    else fold.dayEnds.push({ day, quantity: fold.quantity });
  }
  return fold;
}

/** What an adjustment does to the euros paid for the open position. The first case that applies wins (§ 2.4). */
function applyAdjustment(
  trade: AssetTransaction,
  open: { quantity: number; nativeCost: number; economicCost: number },
): { outcome: 'none' | 'cleared' | 'corrected'; economicCost: number } {
  const isOpen = open.quantity > EPSILON;
  if (trade.quantity <= EPSILON) return { outcome: isOpen ? 'cleared' : 'none', economicCost: 0 };
  if (!isOpen || open.nativeCost <= EPSILON) {
    return { outcome: 'corrected', economicCost: trade.quantity * trade.priceEur };
  }

  // The margin keeps the limit itself inside on BOTH sides: 100.000 → 99.900 divides to a hair more than 0.1%.
  const moved = (after: number, before: number) => Math.abs(after - before) > before * (ADJUSTMENT_TOLERANCE + 1e-9);
  const nativeCost = trade.quantity * trade.pricePerUnit;
  // A split moves BOTH and cancels out. Each must move by more than the tolerance itself: 9 units more on 10.000 with
  // the average cost retyped at two decimals is a correction, and read as a split it would invent a gain.
  const isSplit =
    moved(trade.quantity, open.quantity) &&
    moved(trade.pricePerUnit, open.nativeCost / open.quantity) &&
    !moved(nativeCost, open.nativeCost);
  if (isSplit) return { outcome: 'none', economicCost: open.economicCost };

  // The ratio keeps the rate paid at purchase; the adjustment's own `priceEur` is at the rate of its day.
  return { outcome: 'corrected', economicCost: open.economicCost * (nativeCost / open.nativeCost) };
}

/** Days of [start, end) that end with units in hand. */
function countInvestedDays(dayEnds: LedgerFold['dayEnds'], end: number): number {
  return dayEnds.reduce((total, { day, quantity }, index) => {
    const until = Math.min(dayEnds[index + 1]?.day ?? end, end);
    return quantity > 0 && until > day ? total + (until - day) : total;
  }, 0);
}

type XirrReading = Pick<InstrumentReturn, 'xirr' | 'missingXirr'>;

function readXirr(flows: DatedXirrFlow[], spanDays: number, investedDays: number): XirrReading {
  const missing = (missingXirr: MissingXirr | null): XirrReading => ({ xirr: null, missingXirr });
  const isAnnual = investedDays >= MIN_ANNUAL_INVESTED_DAYS;
  if (!isAnnual && spanDays - investedDays > MAX_IDLE_SHARE * spanDays) return missing('idle');

  const result = solveDatedXirr({ durationDays: spanDays, flows, includeAnnual: isAnnual });
  switch (result.status) {
    case 'unique':
      if (!isAnnual) return { xirr: { kind: 'period', rate: result.periodReturn, spanDays }, missingXirr: null };
      if (result.annual.status !== 'available') return missing('unresolved');
      return { xirr: { kind: 'annual', rate: result.annual.value, spanDays }, missingXirr: null };
    case 'multiple':
    case 'noRoot':
    case 'unresolved':
    case 'indeterminate':
      return missing(result.status);
    // Opened today: there is no time to measure, and nothing to explain.
    case 'insufficientDates':
      return missing(null);
    case 'invalidInput':
      console.warn('Instrument return: the XIRR input was refused', { flowCount: flows.length, spanDays, operation: 'computeInstrumentReturn' });
      return missing(null);
  }
}

/**
 * The figures of one instrument, or null without operations. The caller has already replayed the ledger
 * (`replayTransactions` throws on an invalid one): an invalid history has no figure at all.
 *
 * @param todayIso - Today's Italian date, 'YYYY-MM-DD'
 */
export function computeInstrumentReturn(input: {
  price: InstrumentPrice;
  transactions: AssetTransaction[];
  receipts: DividendReceipt[];
  todayIso: string;
}): InstrumentReturn | null {
  const trades = sortTransactionsForReplay(input.transactions);
  if (trades.length === 0) return null;

  const today = civilDay(input.todayIso);
  const start = italyDay(trades[0].date);
  const ledger = foldLedger(trades);

  const receipts = input.receipts.map((receipt) => ({ day: italyDay(receipt.paymentDate), cents: receiptGrossCents(receipt) }));
  const counted = receipts.filter(({ day }) => day >= start && day <= today);
  const earlier = receipts.filter(({ day }) => day < start);
  const earlierReceipts =
    earlier.length === 0
      ? null
      : {
          count: earlier.length,
          cents: earlier.some(({ cents }) => cents === null) ? null : earlier.reduce((sum, { cents }) => sum + (cents ?? 0), 0),
        };

  const withheld = (missingData: MissingData): InstrumentReturn => ({
    total: null, missingData, xirr: null, missingXirr: null, earlierReceipts,
  });

  const isForeign = !isEurNative(input.price);
  const isOpen = ledger.quantity > 0;
  const priceEur = reliablePriceEur(input.price);
  const legs = [...ledger.legs];
  let incomeCents = 0;
  for (const { day, cents } of counted) {
    if (cents === null) return withheld('receiptAmount');
    legs.push({ day, cents });
    incomeCents += cents;
  }
  if (isOpen) {
    if (priceEur === null) return withheld('price');
    legs.push({ day: today, cents: toCents(ledger.quantity * priceEur) });
  }
  // Equal euro and native prices: the migration's last resort stored the native cost as euros, or the rate was 1.
  if (isForeign && trades.some((t) => t.isBaseline === true && t.priceEur > 0 && t.priceEur === t.pricePerUnit)) {
    return withheld('openingRate');
  }
  if (ledger.isCleared) return withheld('clearedPosition');
  const spentCents = ledger.purchaseCents + ledger.correctionCents;
  if (spentCents <= 0) return withheld('zeroCost');

  const gainCents = legs.reduce((sum, leg) => sum + leg.cents, 0) - ledger.correctionCents;
  const total: InstrumentTotal = {
    basis: ledger.hasOpening || ledger.hasCostAdjustment ? 'cost' : 'history',
    gainCents,
    percentage: gainCents / spentCents,
    incomeCents,
    feeCents: ledger.feeCents,
    hasOpening: ledger.hasOpening,
    isOpeningCostApproximate: ledger.hasOpening && isForeign,
  };
  const reading = { total, missingData: null, earlierReceipts };
  if (total.basis === 'cost') {
    return { ...reading, xirr: null, missingXirr: ledger.hasOpening ? 'opening' : 'adjustment' };
  }

  // A closed instrument ends with its last money, so it reads the same whenever the window is opened (D-REN58).
  const end = isOpen ? today : Math.max(ledger.lastSaleDay ?? start, ...counted.map(({ day }) => day));
  const flows = legs.map(({ day, cents }) => ({ offsetDays: day - start, amountCents: cents }));
  return { ...reading, ...readXirr(flows, end - start, countInvestedDays(ledger.dayEnds, end)) };
}
