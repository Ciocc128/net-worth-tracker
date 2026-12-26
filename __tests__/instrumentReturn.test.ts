/**
 * What an instrument earned over its whole history (REN5): the acceptance cases of doc/rendimenti-review/ren5.md § 6.
 *
 * Every expected figure is the specification's own, worked out by hand there and recomputed by Codex or by a separate
 * script; the arithmetic is above each assertion. Day 0 is the first operation, at noon, so a case never
 * depends on the timezone of the run except where the day boundary is the case (A15).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeInstrumentReturn, receiptGrossCents, type InstrumentReturn } from '@/lib/utils/instrumentReturn';
import { replayTransactionsWithEffects } from '@/lib/utils/assetTransactionUtils';
import { estimateSaleTax } from '@/lib/utils/saleTax';
import type { DividendReceipt } from '@/lib/utils/performanceAttribution';
import type { AssetTransaction } from '@/types/assetTransactions';

const DAY = 86_400_000;
const ORIGIN = Date.UTC(2023, 0, 2, 12);
const at = (day: number) => new Date(ORIGIN + day * DAY);
const isoOf = (day: number) => at(day).toISOString().slice(0, 10);

let sequence = 0;
interface Extra {
  fees?: number;
  /** Euros per unit, when they are not the native price. */
  eur?: number;
  baseline?: boolean;
}
const trade = (type: AssetTransaction['type'], when: number | Date, quantity: number, price: number, extra: Extra = {}): AssetTransaction => {
  const createdAt = new Date(ORIGIN + (sequence += 1));
  return {
    id: `t${String(sequence).padStart(4, '0')}`, userId: 'u', assetId: 'a', type, date: when instanceof Date ? when : at(when),
    quantity, pricePerUnit: price, priceEur: extra.eur ?? price, fees: extra.fees, isBaseline: extra.baseline, createdAt, updatedAt: createdAt,
  };
};
const buy = (when: number | Date, quantity: number, price: number, extra?: Extra) => trade('buy', when, quantity, price, extra);
const sell = (when: number, quantity: number, price: number, extra?: Extra) => trade('sell', when, quantity, price, extra);
const adjust = (when: number, quantity: number, price: number, eur?: number) => trade('adjustment', when, quantity, price, { eur });
const opening = (when: number, quantity: number, price: number, eur?: number) => trade('buy', when, quantity, price, { eur, baseline: true });

const receipt = (day: number, gross: number | undefined, extra: Partial<DividendReceipt> = {}): DividendReceipt => ({
  assetId: 'a', paymentDate: at(day), netAmount: (gross ?? 0) * 0.74, taxAmount: (gross ?? 0) * 0.26, grossAmount: gross, currency: 'EUR', ...extra,
});

/** `price` in EUR; `usd` makes the instrument foreign, with `eur` its converted price. */
function read(input: { trades: AssetTransaction[]; receipts?: DividendReceipt[]; today: number | string; price?: number; usd?: { eur?: number } }): InstrumentReturn {
  const result = computeInstrumentReturn({
    price: input.usd
      ? { currency: 'USD', currentPrice: 100, currentPriceEur: input.usd.eur }
      : { currency: 'EUR', currentPrice: input.price ?? 1 },
    transactions: input.trades,
    receipts: input.receipts ?? [],
    todayIso: typeof input.today === 'string' ? input.today : isoOf(input.today),
  });
  expect(result).not.toBeNull();
  return result!;
}

/** Gain in euro, percentages with two decimals. */
function expectTotal(result: InstrumentReturn, gain: number, percent: number, basis: 'history' | 'cost' = 'history') {
  expect(result.missingData).toBeNull();
  expect(result.total?.gainCents).toBe(Math.round(gain * 100));
  expect(result.total!.percentage * 100).toBeCloseTo(percent, 2);
  expect(result.total?.basis).toBe(basis);
}
function expectXirr(result: InstrumentReturn, kind: 'annual' | 'period', percent: number, spanDays?: number) {
  expect(result.missingXirr).toBeNull();
  expect(result.xirr?.kind).toBe(kind);
  expect(result.xirr!.rate * 100).toBeCloseTo(percent, 2);
  if (spanDays !== undefined) expect(result.xirr?.spanDays).toBe(spanDays);
}
function expectNoXirr(result: InstrumentReturn, reason: InstrumentReturn['missingXirr']) {
  expect(result.xirr).toBeNull();
  expect(result.missingXirr).toBe(reason);
}
function expectWithheld(result: InstrumentReturn, reason: InstrumentReturn['missingData']) {
  expect(result).toMatchObject({ total: null, xirr: null, missingXirr: null, missingData: reason });
}

afterEach(() => vi.restoreAllMocks());

const ren51 = () => [buy(0, 10, 100, { fees: 10 }), sell(100, 4, 120, { fees: 5 })];
const ren53 = () => [opening(0, 10, 100)];

describe('the whole history: total and XIRR on the same money', () => {
  it('REN5.1 fees, a partial sale, a coupon', () => {
    // 6 × 110 = 660, sale 480 − 5 = 475, coupon 30, purchase 1000 + 10: 660 + 475 + 30 − 1010 = 155; 155 / 1010.
    const result = read({ trades: ren51(), receipts: [receipt(200, 30)], today: 400, price: 110 });
    expectTotal(result, 155, 15.35);
    expectXirr(result, 'annual', 21.57);
    expect(result.total).toMatchObject({ incomeCents: 3000, feeCents: 1500 });
  });

  it('REN5.2 a repurchase counts in the denominator, and 400 invested days are enough for an annual rate', () => {
    // −1000 + 1000 − 1000 + 1100 = 100; 100 / 2000.
    const result = read({ trades: [buy(0, 10, 100), sell(200, 10, 100), buy(400, 10, 100)], today: 600, price: 110 });
    expectTotal(result, 100, 5);
    expectXirr(result, 'annual', 8.87);
  });

  it('N6 same-day legs cancel to the cent', () => {
    // 33 × 0.10 is 3.3000000000000003: 330 cents, as its sale. 100 / 1003.30; −1000 then +1100 a year later is 10%.
    const result = read({ trades: [buy(0, 10, 100), sell(365, 10, 110), buy(730, 33, 0.1), sell(730, 1, 1.1), sell(730, 32, 0.06875)], today: 800 });
    expectTotal(result, 100, 9.97);
    expectXirr(result, 'annual', 10, 730);
  });

  it('A1 a purchase fee is a loss for both figures', () => {
    // 1000 − 1010 = −10; −10 / 1010.
    const result = read({ trades: [buy(0, 10, 100, { fees: 10 })], today: 365, price: 100 });
    expectTotal(result, -10, -0.99);
    expectXirr(result, 'annual', -0.99);
  });

  it('A2 a coupon counts gross', () => {
    // 1100 + 100 − 1000 = 200. −1000(z − 1.1)(z + 1) = 0: 10%.
    const result = read({ trades: [buy(0, 10, 100)], receipts: [receipt(365, 100)], today: 730, price: 110 });
    expectTotal(result, 200, 20);
    expectXirr(result, 'annual', 10);
  });

  it('A3 under a year the rate is of the period, never annualized', () => {
    // 2310 − 2000 = 310. −q − √q + 2.31 = 0: √q = 1.1, q = 1.21.
    const result = read({ trades: [buy(0, 10, 100), buy(30, 10, 100)], today: 60, price: 115.5 });
    expectTotal(result, 310, 15.5);
    expectXirr(result, 'period', 21, 60);
  });

  it('A4 the 365th invested day makes it annual', () => {
    const trades = [buy(0, 10, 100)];
    expectXirr(read({ trades, today: 364, price: 110 }), 'period', 10, 364);
    expectXirr(read({ trades, today: 365, price: 110 }), 'annual', 10, 365);
  });

  it('A5 a closed instrument reads the same whenever the window is opened', () => {
    // 1080 + 20 − 1000 = 100. 10 idle days of 190 are under a tenth.
    for (const today of [190, 900]) {
      const result = read({ trades: [buy(0, 10, 100), sell(180, 10, 108)], receipts: [receipt(190, 20)], today });
      expectTotal(result, 100, 10);
      expectXirr(result, 'period', 10.57, 190);
    }
  });

  it('A8 a total loss has a total and no rate', () => {
    const result = read({ trades: [buy(0, 10, 100), sell(365, 10, 0)], today: 400 });
    expectTotal(result, -1000, -100);
    expectNoXirr(result, 'noRoot');
  });

  it('A12 an announced coupon does not count', () => {
    expectTotal(read({ trades: ren51(), receipts: [receipt(200, 30), receipt(401, 40)], today: 400, price: 110 }), 155, 15.35);
  });

  it('A16 opened today: a flat total, no rate and nothing to explain', () => {
    const result = read({ trades: [buy(0, 10, 100)], today: 0, price: 100 });
    expectTotal(result, 0, 0);
    expectNoXirr(result, null);
  });

  it('I3 a repurchase on the day of the sale leaves no idle day', () => {
    // 1100 − 1100 cancel on day 365. 1210 + 1100 − 1000 − 1100 = 210; 210 / 2100; √1.21 = 1.1.
    const result = read({ trades: [buy(0, 10, 100), sell(365, 10, 110), buy(365, 10, 110)], today: 730, price: 121 });
    expectTotal(result, 210, 10);
    expectXirr(result, 'annual', 10, 730);
  });

  it('has no figure without operations', () => {
    expect(computeInstrumentReturn({ price: { currency: 'EUR', currentPrice: 1 }, transactions: [], receipts: [receipt(0, 5)], todayIso: isoOf(1) })).toBeNull();
  });
});

describe('time out of the market', () => {
  it('A6 two ten-day holdings years apart have no rate: it would read +173%', () => {
    // 1010 − 1000 twice = 20; 20 / 2000. 20 invested days of 1010.
    const result = read({ trades: [buy(0, 10, 100), sell(10, 10, 101), buy(1000, 10, 100)], today: 1010, price: 101 });
    expectTotal(result, 20, 1);
    expectNoXirr(result, 'idle');
  });

  it('A18 nor does one day of holding with a dividend a month later: it would read +64.46%', () => {
    const result = read({ trades: [buy(0, 10, 100), sell(1, 10, 101)], receipts: [receipt(31, 10)], today: 60 });
    expectTotal(result, 20, 2);
    expectNoXirr(result, 'idle');
  });

  it('A25 units resold every time never end a day invested', () => {
    const result = read({ trades: [buy(0, 1, 100), sell(0, 1, 100), buy(10, 1, 100), sell(10, 1, 100)], today: 20 });
    expectTotal(result, 0, 0);
    expectNoXirr(result, 'idle');
  });

  it('accepts idle days up to a tenth of the span, and not one more', () => {
    // Sold on day 90: 10 idle of 100, then 11 of 101.
    const closed = (paidOn: number) => read({ trades: [buy(0, 10, 100), sell(90, 10, 101)], receipts: [receipt(paidOn, 10)], today: 200 });
    expect(closed(100).xirr?.kind).toBe('period');
    expectNoXirr(closed(101), 'idle');
  });
});

describe('what the solver can say', () => {
  it('A7 two rates are no rate', () => {
    // −1000, +6000, −11000, +6000 a year apart: −(z − 1)(z − 2)(z − 3).
    const trades = [buy(0, 10, 100), sell(365, 5, 1200), buy(730, 5, 2200), sell(1095, 10, 600)];
    const result = read({ trades, today: 1200 });
    expectTotal(result, 0, 0);
    expectNoXirr(result, 'multiple');
  });

  it('A17 no rate explains a repurchase much larger than what was earned', () => {
    // 1100 + 19600 − 21000 = −300. Net −400 on day 730: 1000z² − 1100z + 400 has discriminant −390 000.
    const result = read({ trades: [buy(0, 10, 100), sell(365, 10, 110), buy(730, 200, 100)], today: 730, price: 98 });
    expectTotal(result, -300, -1.43);
    expectNoXirr(result, 'noRoot');
  });

  it('A25b every day at zero fits any rate', () => {
    // Day 0: −200 + 200. Day 10: 0.
    const result = read({ trades: [buy(0, 20, 10), sell(0, 10, 20), sell(10, 10, 0)], today: 20 });
    expectTotal(result, 0, 0);
    expectNoXirr(result, 'indeterminate');
  });

  it('says nothing on screen and warns without amounts when the input is refused', () => {
    // A trade dated after today: its leg falls outside the span.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result = read({ trades: [buy(0, 10, 100), buy(20, 1, 777)], today: 10, price: 100 });
    expectNoXirr(result, null);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls[0])).not.toContain('777');
  });
});

describe('opening position (D-REN56)', () => {
  it('REN5.3 a gain on the cost, no rate', () => {
    const result = read({ trades: ren53(), today: 200, price: 120 });
    expectTotal(result, 200, 20, 'cost');
    expectNoXirr(result, 'opening');
    expect(result.total).toMatchObject({ hasOpening: true, isOpeningCostApproximate: false });
  });

  it('A11 earlier coupons stay out and are named', () => {
    // 1200 + 30 − 1000 = 230. The 50 of the day before is excluded.
    const result = read({ trades: ren53(), receipts: [receipt(-1, 50), receipt(10, 30)], today: 200, price: 120 });
    expectTotal(result, 230, 23, 'cost');
    expect(result.earlierReceipts).toEqual({ count: 1, cents: 5000 });
  });

  it('A24 an earlier coupon without euros withholds nothing and is only counted', () => {
    const result = read({ trades: ren53(), receipts: [receipt(-1, 50, { currency: 'USD' }), receipt(10, 30)], today: 200, price: 120 });
    expectTotal(result, 230, 23, 'cost');
    expect(result.earlierReceipts).toEqual({ count: 1, cents: null });
  });

  it('A14 later trades and a full sale do not bring the rate back', () => {
    // 1800 − 1000 − 500 = 300; 300 / 1500.
    const result = read({ trades: [...ren53(), buy(50, 5, 100), sell(500, 15, 120)], today: 600 });
    expectTotal(result, 300, 20, 'cost');
    expectNoXirr(result, 'opening');
  });

  it('I1 opening, sale, coupon after it, repurchase', () => {
    // 1095 + 50 + 650 − (1000 + 605) = 190; 190 / 1605. Realized 1095 − 1000 = 95.
    const trades = [opening(0, 10, 100), sell(30, 10, 110, { fees: 5 }), buy(100, 5, 120, { fees: 5 })];
    const result = read({ trades, receipts: [receipt(40, 50)], today: 200, price: 130 });
    expectTotal(result, 190, 11.84, 'cost');
    expectNoXirr(result, 'opening');
    expect(replayTransactionsWithEffects(trades).state.realizedPnlEur).toBeCloseTo(95, 6);
  });

  it('A23 euros equal to dollars may be the migration’s last resort: withheld', () => {
    expectWithheld(read({ trades: [opening(0, 10, 100, 100)], today: 200, usd: { eur: 110 } }), 'openingRate');
    // With a rate of its own the total is there, on an approximate cost.
    const result = read({ trades: [opening(0, 10, 100, 90)], today: 200, usd: { eur: 99 } });
    expectTotal(result, 90, 10, 'cost');
    expect(result.total?.isOpeningCostApproximate).toBe(true);
  });
});

describe('adjustments (D-REN59)', () => {
  it('A9 a split changes nothing', () => {
    const result = read({ trades: [buy(0, 10, 100), adjust(100, 20, 50)], today: 365, price: 60 });
    expectTotal(result, 200, 20);
    expectXirr(result, 'annual', 20);
  });

  it('A9b nor does it re-price the dollars paid', () => {
    // 20 × 48 − 900 = 60; the adjustment's own euros (800) would give 160.
    const result = read({ trades: [buy(0, 10, 100, { eur: 90 }), adjust(100, 20, 50, 40)], today: 365, usd: { eur: 48 } });
    expectTotal(result, 60, 6.67);
  });

  it('A9c an average cost corrected alone is not a split, however small', () => {
    // 100 000 → 100 090: value 100 090 − cost 100 000 − correction 90 = 0.
    const result = read({ trades: [buy(0, 1000, 100), adjust(100, 1000, 100.09)], today: 365, price: 100.09 });
    expectTotal(result, 0, 0, 'cost');
    expectNoXirr(result, 'adjustment');
  });

  it('A9d nor is a quantity corrected alone', () => {
    // 10 009 × 10 − 100 000 − 90 = 0, never +90.
    const result = read({ trades: [buy(0, 10_000, 10), adjust(100, 10_009, 10)], today: 365, price: 10 });
    expectTotal(result, 0, 0, 'cost');
    expectNoXirr(result, 'adjustment');
  });

  it('nor the same correction with the average cost retyped at two decimals', () => {
    // 10 000 at 10.001, then 10 009 at 10.00: native cost 100 010 → 100 090, +0.08%, and both terms «changed».
    // 100 090 − 100 010 − 80 = 0. Read as a split it would be +80.
    const result = read({ trades: [buy(0, 10_000, 10.001), adjust(100, 10_009, 10)], today: 365, price: 10 });
    expectTotal(result, 0, 0, 'cost');
    expectNoXirr(result, 'adjustment');
  });

  it.each([
    ['0.1% less', 49.95, -100, -0.1],
    ['0.1% more', 50.05, 100, 0.1],
  ])('takes a split whose cost moves by exactly %s, on both sides of the limit', (_, averageCost, gain, percentage) => {
    // 1000 at 100 → 2000: 99 900 or 100 100 against 100 000.
    const result = read({ trades: [buy(0, 1000, 100), adjust(100, 2000, averageCost)], today: 365, price: averageCost });
    expectTotal(result, gain, percentage);
    expect(result.xirr).not.toBeNull();
  });

  it.each([49.9495, 50.0505])('and corrects the cost just beyond it, at %s', (averageCost) => {
    // 99 899 and 100 101.
    const result = read({ trades: [buy(0, 1000, 100), adjust(100, 2000, averageCost)], today: 365, price: averageCost });
    expectTotal(result, 0, 0, 'cost');
    expectNoXirr(result, 'adjustment');
  });

  it('A10 more units is a correction of the cost, not a gain', () => {
    // 1320 − 1000 − 200 = 120; 120 / 1200. Never 32%.
    const result = read({ trades: [buy(0, 10, 100), adjust(100, 12, 100)], today: 365, price: 110 });
    expectTotal(result, 120, 10, 'cost');
    expectNoXirr(result, 'adjustment');
    expect(result.total?.hasOpening).toBe(false);
  });

  it('A19 a position cleared without a sale has no total', () => {
    const trades = [buy(0, 10, 100), sell(50, 4, 120), adjust(100, 0, 0)];
    expectWithheld(read({ trades, today: 365 }), 'clearedPosition');
    expect(replayTransactionsWithEffects(trades).state.realizedPnlEur).toBeCloseTo(80, 6);
  });

  it('A20 split, sale and correction carry the euros really paid', () => {
    // Economic cost 900, 900, 450, 450 × 550 / 500 = 495: correction 45. 500 + 550 − 900 − 45 = 105; 105 / 945.
    const trades = [buy(0, 10, 100, { eur: 90 }), adjust(100, 20, 50, 40), sell(200, 10, 55, { eur: 50 }), adjust(300, 11, 50, 40)];
    expectTotal(read({ trades, today: 365, usd: { eur: 50 } }), 105, 11.11, 'cost');
  });

  it('A20b the same without the sale', () => {
    // 900 × 1100 / 1000 = 990: correction 90. 1100 − 990 = 110; 110 / 990.
    const trades = [buy(0, 10, 100, { eur: 90 }), adjust(100, 20, 50, 40), adjust(200, 22, 50, 40)];
    expectTotal(read({ trades, today: 365, usd: { eur: 50 } }), 110, 11.11, 'cost');
  });

  it('opens a position from zero at the adjustment’s own euros, and ignores zero to zero', () => {
    // Bought and sold flat, adjusted 0 → 0, then opened at 10 × 100: 1100 − 1000 = 100; 100 / (500 + 1000).
    const trades = [buy(0, 5, 100), sell(10, 5, 100), adjust(20, 0, 0), adjust(30, 10, 100)];
    const result = read({ trades, today: 365, price: 110 });
    expectTotal(result, 100, 6.67, 'cost');
    expectNoXirr(result, 'adjustment');
  });

  it('I2 a foreign split, a sale and fees', () => {
    // Sale 550 − 5 = 545, left 500: 1045 − 910 = 135; 135 / 910. One year: the same rate.
    const trades = [buy(0, 10, 100, { eur: 90, fees: 10 }), adjust(100, 20, 50, 40), sell(365, 10, 60, { eur: 55, fees: 5 })];
    const result = read({ trades, today: 365, usd: { eur: 50 } });
    expectTotal(result, 135, 14.84);
    expectXirr(result, 'annual', 14.84);
    // The replay resets the cost at the split's rate: 545 − 10 × 40 = 145, on purpose (§ 8).
    expect(replayTransactionsWithEffects(trades).state.realizedPnlEur).toBeCloseTo(145, 6);
  });
});

describe('euros of a receipt, and missing data (D-REN60)', () => {
  const flat = (one: DividendReceipt) => read({ trades: [buy(0, 10, 100)], receipts: [one], today: 365, price: 100 });

  it('A13 a dollar receipt without euros withholds total and rate', () => {
    expectWithheld(flat(receipt(100, 20, { currency: 'USD' })), 'receiptAmount');
  });

  it('A21 in euro the amount is the gross, whatever an older currency left behind', () => {
    expectTotal(flat(receipt(100, 120, { grossAmountEur: 90, exchangeRate: 0.9 })), 120, 12);
  });

  it('A22 net and tax make a gross, the net alone does not', () => {
    expectTotal(flat(receipt(100, undefined, { netAmount: 74, taxAmount: 26 })), 100, 10);
    expectWithheld(flat(receipt(100, undefined, { netAmount: 74, taxAmount: undefined })), 'receiptAmount');
  });

  it('checks the euros against the rate that is recorded, within a cent', () => {
    const usd = (grossAmountEur: number, exchangeRate?: number) => receiptGrossCents(receipt(1, 100, { currency: 'USD', grossAmountEur, exchangeRate }));
    expect(usd(90, 0.9)).toBe(9000);
    expect(usd(90.01, 0.9)).toBe(9001);
    expect(usd(90.02, 0.9)).toBeNull();
    expect(usd(90)).toBe(9000);
  });

  it('does not take a record without a currency for euros, nor a missing net for zero', () => {
    expect(receiptGrossCents(receipt(1, 100, { currency: undefined }))).toBeNull();
    expect(receiptGrossCents(receipt(1, undefined, { netAmount: 0, taxAmount: 26 }))).toBeNull();
  });

  it('withholds an open position without a price in euro, and not a closed one', () => {
    const trades = [buy(0, 10, 100, { eur: 90 })];
    expectWithheld(read({ trades, today: 365, usd: {} }), 'price');
    expectWithheld(read({ trades: [buy(0, 10, 100)], today: 365, price: 0 }), 'price');
    expectTotal(read({ trades: [...trades, sell(365, 10, 110, { eur: 99 })], today: 400, usd: {} }), 90, 10);
  });

  it('withholds a percentage on nothing spent', () => {
    expectWithheld(read({ trades: [buy(0, 10, 0)], today: 365, price: 10 }), 'zeroCost');
  });
});

describe('days are Italian (A15)', () => {
  const annualFrom = (bought: string, before: [string, number], after: [string, number]) => {
    const trades = [buy(new Date(bought), 10, 100)];
    expectXirr(read({ trades, today: before[0], price: 110 }), 'period', 10, before[1]);
    expectXirr(read({ trades, today: after[0], price: 110 }), 'annual', 10, after[1]);
  };

  it('A15 a purchase at 23:30 UTC on 31 December is of 1 January', () => {
    annualFrom('2025-12-31T23:30:00Z', ['2026-12-31', 364], ['2027-01-01', 365]);
  });

  it('A15b a clock change does not shorten the year', () => {
    annualFrom('2026-03-28T23:30:00Z', ['2027-03-28', 364], ['2027-03-29', 365]);
  });
});

describe('beside the ledger', () => {
  it('F1 average costs, realized P&L and the estimated tax do not move', () => {
    const { state, effects } = replayTransactionsWithEffects(ren51());
    expect(state.averageCostEur).toBeCloseTo(100, 9);
    expect(state.realizedPnlEur).toBeCloseTo(75, 9); // 475 − 400
    expect(effects[1].taxableGainEur).toBeCloseTo(80, 9); // 4 × (120 − 100), no fee
    expect(estimateSaleTax(effects[1].taxableGainEur!, 26)).toBeCloseTo(20.8, 9);
    expect(6 * 110 - state.costBasisEur).toBeCloseTo(60, 9);
  });

  it('gain = realized + unrealized − purchase fees + gross distributions, on ledgers without adjustments', () => {
    const ledgers = [
      { trades: ren51(), gross: 30, price: 110 },
      { trades: [buy(0, 7, 33.337, { fees: 2.5 }), buy(9, 11, 41.013, { fees: 1.9 }), sell(40, 5, 47.77, { fees: 3 }), buy(77, 3, 29.99)], gross: 12.34, price: 38.123 },
    ];
    for (const { trades, gross, price } of ledgers) {
      const { state } = replayTransactionsWithEffects(trades);
      const purchaseFees = trades.filter((t) => t.type === 'buy').reduce((sum, t) => sum + (t.fees ?? 0), 0);
      const expected = state.realizedPnlEur + (state.quantity * price - state.costBasisEur) - purchaseFees + gross;
      const gain = read({ trades, receipts: [receipt(200, gross)], today: 400, price }).total!.gainCents;
      // Within a cent per leg: trades, receipt, open position.
      expect(Math.abs(gain - expected * 100)).toBeLessThanOrEqual(trades.length + 2);
    }
  });
});
