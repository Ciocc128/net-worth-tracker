/**
 * RC3 — the saved review (doc/ribilanciamento-2027/revisione-trimestrale.md § 5.8, D-RC13, criterion 10), pure side.
 * Figures invented and round: the sketches' review (sell 42 ORO, buy 155 CRY and 29 TRD).
 */
import { describe, expect, it } from 'vitest';
import {
  canDeleteReview,
  describeReviewRegisterNote,
  findOpenReview,
  lastConfirmedReviewDate,
  patchReviewOrder,
  pickDefaultCashAccount,
  reviewProgress,
  salesSettled,
  skipRemainingOrders,
  statusOfOrders,
  toSavedReviewInput,
} from '@/lib/utils/savedReview';
import type { ReviewResult } from '@/lib/utils/rebalanceReview';
import type { SavedReviewOrder } from '@/types/rebalanceReview';
import type { Asset } from '@/types/assets';

const RESULT: ReviewResult = {
  orders: [
    { seq: 1, side: 'sell', assetId: 'ORO', quantity: 42, priceEur: 50, amountEur: 2100, treatment: 'other', treatmentConfirmed: true, tax: { taxEur: 31.2, gainEur: 420, lossesUsedEur: 300, newLossEur: 0 }, reason: { kind: 'sellToHalfBand', assetClass: 'commodity', fromPct: 13, toPct: 11.25 } },
    { seq: 2, side: 'buy', assetId: 'CRY', quantity: 155, priceEur: 25, amountEur: 3875, reason: { kind: 'cascade', fromPct: 7, toPct: 10, modelPct: 10 } },
    { seq: 3, side: 'buy', assetId: 'TRD', quantity: 29, priceEur: 40, amountEur: 1160, reason: { kind: 'cascade', fromPct: 18, toPct: 18.5, modelPct: 20 } },
  ],
  skipped: [],
  noBuys: null,
  cashInEur: 3000,
  proceedsEur: 2100,
  taxEur: 31.2,
  // K = 3.000 + 2.100 − 31,20 = 5.068,80; acquisti 3.875 + 1.160 = 5.035; restano 33,80.
  cashAvailableEur: 5068.8,
  buysEur: 5035,
  cashLeftEur: 33.8,
  lossesAfter: [],
  lossesUsedEur: 300,
  warnings: [],
};

const RULE = { band: { type: 'rule525' as const }, method: 'excessOnly' as const, sellTo: 'halfBand' as const, minSaleEur: 1000 };

function saved(): SavedReviewOrder[] {
  return toSavedReviewInput({ ownerId: 'u1', date: '2027-03-31', rule: RULE, cashInEur: 3000, cashAssetId: 'BRK', losses: [{ id: 'r2023', year: 2023, amountEur: 300 }], result: RESULT }).orders;
}

describe('toSavedReviewInput', () => {
  it('freezes every order as todo, with the figures of the proposal', () => {
    const input = toSavedReviewInput({ ownerId: 'u1', date: '2027-03-31', rule: RULE, cashInEur: 3000, cashAssetId: 'BRK', losses: [{ id: 'r2023', year: 2023, amountEur: 300 }], result: RESULT });
    expect(input.userId).toBe('u1');
    expect(input.cashAssetId).toBe('BRK');
    expect(input.orders.map((order) => [order.seq, order.status, order.quantity])).toEqual([[1, 'todo', 42], [2, 'todo', 155], [3, 'todo', 29]]);
    expect(input.cashLeftEur).toBe(33.8);
    expect(input.losses).toEqual([{ id: 'r2023', year: 2023, amountEur: 300 }]);
    // No account chosen: the key is absent, never `undefined` in the document.
    expect('cashAssetId' in toSavedReviewInput({ ownerId: 'u1', date: '2027-03-31', rule: RULE, cashInEur: 0, losses: [], result: RESULT })).toBe(false);
  });
});

describe('patchReviewOrder (criterion 10: the rows never recompute)', () => {
  it('registering the sale touches only its row; the buys keep their quantities', () => {
    const { orders, status } = patchReviewOrder(saved(), 1, { status: 'executed', transactionId: 'tx-1', executedAt: '2027-03-31', executedQuantity: 42, executedAmountEur: 2100 });
    expect(status).toBe('open');
    expect(orders[0]).toMatchObject({ status: 'executed', transactionId: 'tx-1', executedAt: '2027-03-31' });
    expect(orders.slice(1).map((order) => [order.quantity, order.amountEur, order.status])).toEqual([[155, 3875, 'todo'], [29, 1160, 'todo']]);
    expect(reviewProgress({ orders })).toEqual({ total: 3, executed: 1, skipped: 0, todo: 2 });
  });

  it('the review closes when no row is todo; back to todo drops the trace', () => {
    let orders = saved();
    orders = patchReviewOrder(orders, 1, { status: 'executed', transactionId: 'tx-1', executedAt: '2027-03-31', executedQuantity: 42, executedAmountEur: 2100 }).orders;
    orders = patchReviewOrder(orders, 2, { status: 'skipped', executedAt: '2027-04-01' }).orders;
    const last = patchReviewOrder(orders, 3, { status: 'executed', transactionId: 'tx-3', executedAt: '2027-04-01', executedQuantity: 29, executedAmountEur: 1160 });
    expect(last.status).toBe('closed');
    const reopened = patchReviewOrder(last.orders, 3, { status: 'todo' });
    expect(reopened.status).toBe('open');
    expect(reopened.orders[2]).not.toHaveProperty('transactionId');
    expect(reopened.orders[2]).not.toHaveProperty('executedAt');
  });

  it('an unknown seq changes nothing', () => {
    const before = saved();
    expect(patchReviewOrder(before, 9, { status: 'skipped', executedAt: '2027-04-01' }).orders).toEqual(before);
  });
});

describe('skip, delete, settle', () => {
  it('«Salta gli ordini rimasti» skips only the todo rows and closes', () => {
    const one = patchReviewOrder(saved(), 1, { status: 'executed', transactionId: 'tx-1', executedAt: '2027-03-31', executedQuantity: 42, executedAmountEur: 2100 }).orders;
    const { orders, status } = skipRemainingOrders(one, '2027-04-02');
    expect(status).toBe('closed');
    expect(orders.map((order) => order.status)).toEqual(['executed', 'skipped', 'skipped']);
    expect(statusOfOrders([])).toBe('closed');
  });

  it('a review can be cancelled only while nothing reached the ledger', () => {
    expect(canDeleteReview({ orders: saved() })).toBe(true);
    const one = patchReviewOrder(saved(), 1, { status: 'executed', transactionId: 'tx-1', executedAt: '2027-03-31', executedQuantity: 42, executedAmountEur: 2100 }).orders;
    expect(canDeleteReview({ orders: one })).toBe(false);
  });

  it('the carry-forward is proposed once every sale is settled and one was registered', () => {
    expect(salesSettled({ orders: saved() })).toBe(false);
    const one = patchReviewOrder(saved(), 1, { status: 'executed', transactionId: 'tx-1', executedAt: '2027-03-31', executedQuantity: 42, executedAmountEur: 2100 }).orders;
    expect(salesSettled({ orders: one })).toBe(true);
    const skippedOnly = patchReviewOrder(saved(), 1, { status: 'skipped', executedAt: '2027-03-31' }).orders;
    expect(salesSettled({ orders: skippedOnly })).toBe(false);
  });
});

describe('reading the list of reviews', () => {
  const at = (date: string, status: 'open' | 'closed', created = 0) => ({ date, status, createdAt: new Date(created) });

  it('the open review, and the last confirmed date (open or closed)', () => {
    const reviews = [at('2026-12-31', 'closed'), at('2027-03-31', 'open'), at('2026-09-30', 'closed')];
    expect(findOpenReview(reviews)?.date).toBe('2027-03-31');
    expect(lastConfirmedReviewDate(reviews)).toBe('2027-03-31');
    expect(findOpenReview([at('2026-12-31', 'closed')])).toBeNull();
    expect(lastConfirmedReviewDate([])).toBeNull();
  });

  it('the register note: «Revisione del 31/03/2027, 2 di 3»', () => {
    expect(describeReviewRegisterNote('2027-03-31', 2, 3)).toBe('Revisione del 31/03/2027, 2 di 3');
  });
});

describe('pickDefaultCashAccount (D-RC11)', () => {
  const cash = (id: string, value: number) => ({ id, name: id, type: 'cash', quantity: value, currentPrice: 1 }) as unknown as Asset;
  const etf = (id: string, pointer?: string) => ({ id, name: id, type: 'etf', dividendCashAssetId: pointer }) as unknown as Asset;
  const valueOf = (asset: Asset) => asset.quantity * asset.currentPrice;
  const accounts = [cash('BANCA', 5000), cash('BRK', 3000)];

  it('the account most of the model\'s instruments credit', () => {
    const assets = [...accounts, etf('A', 'BRK'), etf('B', 'BRK'), etf('C', 'BANCA')];
    const model = { weights: [{ assetId: 'A', targetPercentage: 40 }, { assetId: 'B', targetPercentage: 40 }, { assetId: 'C', targetPercentage: 20 }] };
    expect(pickDefaultCashAccount({ cashAccounts: accounts, assets, model, valueOf })?.id).toBe('BRK');
  });

  it('else the account\'s default, else the largest balance, else none', () => {
    expect(pickDefaultCashAccount({ cashAccounts: accounts, assets: accounts, model: null, defaultCashAssetId: 'BRK', valueOf })?.id).toBe('BRK');
    expect(pickDefaultCashAccount({ cashAccounts: accounts, assets: accounts, model: null, valueOf })?.id).toBe('BANCA');
    expect(pickDefaultCashAccount({ cashAccounts: [], assets: [], model: null, valueOf })).toBeNull();
  });
});
