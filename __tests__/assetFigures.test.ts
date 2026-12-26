/** The typed figures of the instrument form (doc/specs/virgola-importi.md § 2.3, 4.2–4.7, 6.2.4, 6.2.5, 6.3.2). Every figure is invented. */
import { describe, expect, it } from 'vitest';
import {
  EMPTY_BROKER,
  brokersAverage,
  compositionRowProblem,
  compositionTotal,
  convertOwnerShares,
  countedOwnerShares,
  hasUnreadShare,
  isWholeSum,
  ownerShareRule,
  quantityRule,
  readAssetFigures,
  readCouponSteps,
  readOwnerShares,
  shownAssetFigures,
  type AssetFigureContext,
  type AssetFigureDrafts,
} from '@/lib/utils/assetFigures';
import { EMPTY_DRAFT, EURO, PERCENT, PRECISE, isAmbiguous, priceRule, readableValue, seedDraft, typeDraft, type NumberRule } from '@/lib/utils/numberInput';

const PRICE = priceRule('EUR');
const written = (text: string, rule: NumberRule) => typeDraft(EMPTY_DRAFT, text, rule);
const unreadable = written('1,5,0', EURO);

const context = (over: Partial<AssetFigureContext> = {}): AssetFigureContext => ({
  type: 'etf',
  assetClass: 'equity',
  isEuroIndexed: false,
  hasCouponSteps: true,
  isLedgerEdit: false,
  isCreate: true,
  isCreatedEmpty: false,
  ...over,
});
const drafts = (over: Partial<AssetFigureDrafts> = {}): AssetFigureDrafts => ({
  quantity: seedDraft(0, PRECISE),
  manualPrice: EMPTY_DRAFT,
  averageCost: EMPTY_DRAFT,
  taxRate: EMPTY_DRAFT,
  totalExpenseRatio: EMPTY_DRAFT,
  leverageRatio: EMPTY_DRAFT,
  debtInterestRate: EMPTY_DRAFT,
  bondCouponRate: EMPTY_DRAFT,
  bondNominalValue: EMPTY_DRAFT,
  bondFinalPremiumRate: EMPTY_DRAFT,
  bondIndexationCoefficient: EMPTY_DRAFT,
  ...over,
});
const read = (over: Partial<AssetFigureDrafts>, where: Partial<AssetFigureContext> = {}) =>
  readAssetFigures(drafts(over), context(where), { currency: 'EUR', price: PRICE });

describe('quantityRule', () => {
  it('is an amount where the value lives in the quantity, a count elsewhere', () => {
    expect(readableValue(written('1.234', quantityRule('cash', 'EUR')))).toBe(1234);
    expect(isAmbiguous(written('1.234', quantityRule('etf', 'EUR')))).toBe(true);
  });

  it('lets only an account go below zero, as a bank writes it (6.3.2)', () => {
    expect(readableValue(written('2\u202f500,50- €', quantityRule('cash', 'EUR')))).toBe(-2500.5);
    expect(readableValue(written('-250', quantityRule('loan', 'EUR')))).toBeNull();
    expect(readableValue(written('-250', quantityRule('etf', 'EUR')))).toBeNull();
  });
});

describe('readAssetFigures', () => {
  it('leaves out what is empty and keeps an explicit 0', () => {
    const { figures, problems } = read({ quantity: written('10', PRECISE), taxRate: written('0', PERCENT) });
    expect(problems).toEqual([]);
    expect(figures).toEqual({ quantity: 10, taxRate: 0 });
  });

  it('is not stopped by a field the type does not show, and gives back what was stored there', () => {
    const typedOver = { ...typeDraft(seedDraft(0.2, PERCENT), '1,5,0', PERCENT) };
    const { figures, problems } = read({ totalExpenseRatio: typedOver, leverageRatio: unreadable }, { type: 'stock' });
    expect(problems).toEqual([]);
    expect(figures.totalExpenseRatio).toBe(0.2);
    expect(figures).not.toHaveProperty('leverageRatio');
  });

  it('gives back quantity and average cost of a ledger instrument whole (6.2.4)', () => {
    const { figures } = read(
      { quantity: seedDraft(0.00000001, PRECISE), averageCost: seedDraft(97.3872612345, PRICE) },
      { isCreate: false, isLedgerEdit: true }
    );
    expect(figures).toMatchObject({ quantity: 0.00000001, averageCost: 97.3872612345 });
  });

  it.each<[string, Partial<AssetFigureDrafts>, Partial<AssetFigureContext>, string]>([
    ['an emptied quantity', { quantity: EMPTY_DRAFT }, {}, 'quantity'],
    ['a leverage above 10', { leverageRatio: written('10,5', PRECISE) }, {}, 'leverageRatio'],
    ['a TAN above 30%', { debtInterestRate: written('31', PERCENT) }, { type: 'loan', assetClass: 'cash' }, 'debtInterestRate'],
    ['a rate above 100%', { taxRate: written('126', PERCENT) }, {}, 'taxRate'],
    ['a coupon that cannot be read', { bondCouponRate: unreadable }, { type: 'bond', assetClass: 'bonds' }, 'bondCouponRate'],
    ['a price of 0', { manualPrice: written('0', PRICE) }, { isCreate: false, isLedgerEdit: true }, 'manualPrice'],
  ])('stops on %s', (_, over, where, field) => {
    expect(read(over, where).problems.map(({ path }) => path)).toEqual([[field]]);
  });

  it('asks an instrument created empty for no opening figure', () => {
    const shown = shownAssetFigures(context({ isCreatedEmpty: true }));
    expect(shown.has('quantity')).toBe(false);
    expect(shown.has('averageCost')).toBe(false);
  });
});

describe('the steps of a coupon', () => {
  it('names the step that cannot be read', () => {
    const steps = [
      { yearFrom: 1, yearTo: 2, rate: written('2,50', PERCENT) },
      { yearFrom: 3, yearTo: 4, rate: written('2,5,0', PERCENT) },
    ];
    expect(readCouponSteps(steps, true).problems.map(({ path }) => path)).toEqual([['bondCouponRateSchedule', 1, 'rate']]);
    expect(readCouponSteps(steps, false).problems).toEqual([]);
    expect(readCouponSteps(steps.slice(0, 1), true).steps).toEqual([{ yearFrom: 1, yearTo: 2, rate: 2.5 }]);
  });
});

describe('the composition', () => {
  it('sums the rows, an empty one as 0, and does not sum around one it cannot read', () => {
    expect(compositionTotal([written('60,5', PERCENT), written('39,5', PERCENT), EMPTY_DRAFT])).toBe(100);
    expect(compositionTotal([written('60', PERCENT), unreadable])).toBeNull();
  });

  it('refuses a row above 100', () => {
    expect(compositionRowProblem(written('140', PERCENT))).toBe('Una percentuale non può superare il 100%');
    expect(compositionRowProblem(EMPTY_DRAFT)).toBeNull();
  });
});

describe('brokersAverage', () => {
  const row = (qty: string, price: string) => ({ qty: written(qty, PRECISE), price: written(price, PRICE) });

  it('weighs the complete rows: 10 at 50 and 30 at 70 is 65', () => {
    expect(brokersAverage([row('10', '50'), row('30', '70'), EMPTY_BROKER])).toBe(65);
    expect(brokersAverage([EMPTY_BROKER])).toBeNull();
  });

  it('keeps eight decimals and gives no average around a row it cannot read', () => {
    expect(brokersAverage([row('1', '10'), row('2', '20')])).toBe(16.66666667);
    expect(brokersAverage([row('10', '50'), row('1,5,0', '70')])).toBe('unread');
  });
});

describe('the quotas of the owners', () => {
  const etf = { type: 'etf' as const, currency: 'EUR' };
  const shares = [
    { memberId: 'anna', amount: written('33,3333', PERCENT) },
    { memberId: 'bruno', amount: EMPTY_DRAFT },
    { memberId: 'rest', amount: written('1,5,0', PERCENT) },
  ];

  it('writes the positive ones and leaves out the member who takes the rest', () => {
    expect(countedOwnerShares(shares, 'rest').map(({ memberId }) => memberId)).toEqual(['anna', 'bruno']);
    expect(readOwnerShares(shares, 'rest', 'percent')).toEqual([{ memberId: 'anna', percent: 33.3333 }]);
    expect(readOwnerShares([{ memberId: 'anna', amount: written('12,5', PRECISE) }], '__none__', 'units')).toEqual([{ memberId: 'anna', units: 12.5 }]);
  });

  it('converts and comes back to the figure that was there, unless it is written over', () => {
    const units = convertOwnerShares(shares.slice(0, 1), 'units', 7, ownerShareRule('units', etf));
    expect(readableValue(units[0].amount)).toBe(2.333331);
    const back = convertOwnerShares(units, 'percent', 7, PERCENT);
    expect(back[0].amount).toBe(shares[0].amount);

    const over = [{ ...units[0], amount: typeDraft(units[0].amount, '3,5', PRECISE) }];
    expect(readableValue(convertOwnerShares(over, 'percent', 7, PERCENT)[0].amount)).toBe(50);
    // The base has moved: the old percent is no longer that quota.
    expect(readableValue(convertOwnerShares(units, 'percent', 14, PERCENT)[0].amount)).toBe(16.6667);
  });

  it('keeps what cannot be read as it is', () => {
    const [, , third] = convertOwnerShares(shares, 'units', 7, ownerShareRule('units', etf));
    expect(third.amount.text).toBe('1,5,0');
    expect(readableValue(third.amount)).toBeNull();
  });
});

describe('another type or currency under figures already written (Codex review of VI2)', () => {
  it('refuses a nominal in euro on a bond that has become a USD one', () => {
    const bond = context({ type: 'bond', assetClass: 'bonds' });
    const typed = drafts({ bondNominalValue: written('1.000 €', EURO) });
    expect(readAssetFigures(typed, bond, { currency: 'EUR', price: PRICE })).toMatchObject({ figures: { bondNominalValue: 1000 }, problems: [] });
    const inDollars = readAssetFigures(typed, bond, { currency: 'USD', price: priceRule('USD') });
    expect(inDollars.problems).toEqual([{ path: ['bondNominalValue'], message: 'Qui serve un numero senza unità' }]);
    expect(inDollars.figures.bondNominalValue).toBeUndefined();
  });

  it('refuses a quota written as a percent where quote are asked', () => {
    const half = [{ memberId: 'a', amount: written('50%', PERCENT) }];
    expect(hasUnreadShare(half, undefined, PERCENT)).toBe(false);
    expect(hasUnreadShare(half, undefined, PRECISE)).toBe(true);
    // The member who takes the rest has no figure of their own.
    expect(hasUnreadShare(half, 'a', PRECISE)).toBe(false);
  });
});

it('isWholeSum takes three thirds typed to two decimals, and nothing further', () => {
  const thirds = compositionTotal([1, 2, 3].map(() => written('33,33', PERCENT)))!;
  expect([thirds, 99.99, 100, 100.01].map(isWholeSum)).toEqual([true, true, true, true]);
  expect([99.9899, 100.0101, 90].map(isWholeSum)).toEqual([false, false, false]);
});
