/**
 * PUT and DELETE /api/dividends/[dividendId] with a linked expense of ANOTHER account — A4 of the
 * security review of 2026-11-11 (doc/sicurezza/README.md § 4 RS5, § 6 DR1–DR2, D-SI4): the
 * foreign expense and its balance stay untouched, the dividend itself is edited or deleted.
 *
 * Real routes and services over the in-memory Admin fake. Figures invented (WORKFLOW § 1.7).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { Timestamp } from 'firebase-admin/firestore';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));
vi.mock('@/lib/firebase/admin', async () => (await import('./helpers/adminFake')).adminModule);
vi.mock('@/lib/services/currencyConversionService', () => ({
  convertMultipleToEur: vi.fn(),
  getExchangeRateToEur: vi.fn(),
}));

import { adminDb, fake, bearer } from './helpers/adminFake';
import { getExchangeRateToEur } from '@/lib/services/currencyConversionService';
import { DELETE, PUT } from '@/app/api/dividends/[dividendId]/route';

const PAID = Timestamp.fromDate(new Date('2026-03-10T12:00:00Z'));
const VICTIM_ROW = { userId: 'owner-1', type: 'income', amount: 50, notes: 'Ornitorinco', linkedCashAssetId: 'acc-owner' };

const params = (dividendId: string) => ({ params: Promise.resolve({ dividendId }) });

beforeEach(() => {
  fake.reset();
  fake.allow('owner-1', 'member-1', 'stranger');
  fake.set('assets/acc-owner', { userId: 'owner-1', type: 'cash', assetClass: 'cash', currency: 'EUR', quantity: 8000 });
  fake.set('expenses/exp-v', { ...VICTIM_ROW });
  // The stranger's own dividend, written (before the rule was closed) with a link to the victim's row.
  fake.set('dividends/div-s', {
    userId: 'stranger', assetId: 'asset-s', assetTicker: 'FENI', assetName: 'Fenicottero',
    exDate: PAID, paymentDate: PAID, netAmount: 50, currency: 'EUR', expenseId: 'exp-v',
  });
  // The stranger has a dividend category, so the PUT really reaches the linked-row update.
  fake.set('assetAllocationTargets/stranger', { dividendIncomeCategoryId: 'cat-s' });
  fake.set('expenseCategories/cat-s', { userId: 'stranger', name: 'Fenicottero', type: 'income', subCategories: [] });
});

describe('a dividend linked to another account’s expense', () => {
  it('DR1 — DELETE removes the dividend and leaves the victim’s row and balance', async () => {
    const response = await DELETE(
      new NextRequest('http://localhost/api/dividends/div-s', { method: 'DELETE', headers: bearer('stranger') }),
      params('div-s'),
    );

    expect(response.status).toBe(200);
    expect(fake.get('expenses/exp-v')).toEqual(VICTIM_ROW);
    expect(fake.get('assets/acc-owner')?.quantity).toBe(8000);
    expect(fake.get('dividends/div-s')).toBeUndefined();
  });

  it('DR2 — PUT edits the dividend and leaves the victim’s row as it was', async () => {
    const response = await PUT(
      new NextRequest('http://localhost/api/dividends/div-s', {
        method: 'PUT',
        headers: { 'content-type': 'application/json', ...bearer('stranger') },
        body: JSON.stringify({ updates: { netAmount: 2500 } }),
      }),
      params('div-s'),
    );

    expect(response.status).toBe(200);
    expect(fake.get('dividends/div-s')?.netAmount).toBe(2500);
    expect(fake.get('expenses/exp-v')).toEqual(VICTIM_ROW);
    expect(fake.get('assets/acc-owner')?.quantity).toBe(8000);
  });
});

/**
 * A28 of doc/rendimenti-review/ren15b.md § 6 (D-REN83): a paid coupon of 50 (tax 13, net 37) credited to an account that
 * held 1000, corrected to 100 (tax 26, net 74).
 */
describe('the correction of a paid dividend is one save', () => {
  const put = (updates: Record<string, unknown>) =>
    PUT(
      new NextRequest('http://localhost/api/dividends/div-o', {
        method: 'PUT',
        headers: { 'content-type': 'application/json', ...bearer('owner-1') },
        body: JSON.stringify({ updates }),
      }),
      params('div-o'),
    );
  const corrected = { grossAmount: 100, taxAmount: 26, netAmount: 74, currency: 'EUR' };
  const state = () => ({
    net: fake.get('dividends/div-o')?.netAmount,
    row: fake.get('expenses/exp-o')?.amount,
    account: fake.get('assets/acc-owner')?.quantity,
  });

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    fake.set('assets/acc-owner', { ...fake.get('assets/acc-owner'), quantity: 1037 });
    fake.set('expenses/exp-o', {
      userId: 'owner-1', type: 'income', amount: 37, currency: 'EUR', date: PAID, categoryId: 'cat-o', categoryName: 'Cedole',
      subCategoryName: 'Titoli', linkedCashAssetId: 'acc-owner',
    });
    fake.set('dividends/div-o', {
      userId: 'owner-1', assetId: 'asset-o', assetTicker: 'ORNI', assetName: 'Ornitorinco', exDate: PAID, paymentDate: PAID,
      grossAmount: 50, taxAmount: 13, netAmount: 37, currency: 'EUR', dividendType: 'coupon', expenseId: 'exp-o',
    });
  });

  it('A28 — the record, the row and the account change together', async () => {
    const transactions = vi.spyOn(adminDb, 'runTransaction');
    expect((await put(corrected)).status).toBe(200);
    // 1037 + (74 − 37) = 1074.
    expect(state()).toEqual({ net: 74, row: 74, account: 1074 });
    expect(transactions).toHaveBeenCalledOnce();
  });

  it('A28 — a refused commit leaves all three as they were, and says so', async () => {
    vi.spyOn(adminDb, 'runTransaction').mockImplementationOnce(async (body) => {
      await body({ get: (ref: { get: () => unknown }) => ref.get(), update: () => {} } as never);
      throw new Error('UNAVAILABLE');
    });
    expect((await put(corrected)).status).toBe(500);
    expect(state()).toEqual({ net: 37, row: 37, account: 1037 });
  });

  it('without a dividend category in the settings the row follows, and keeps the names it has', async () => {
    await put(corrected);
    expect(fake.get('expenses/exp-o')).toMatchObject({ amount: 74, categoryName: 'Cedole', subCategoryName: 'Titoli' });
  });

  it('with one, the row takes its names', async () => {
    fake.set('assetAllocationTargets/owner-1', { dividendIncomeCategoryId: 'cat-o' });
    fake.set('expenseCategories/cat-o', { userId: 'owner-1', name: 'Rendite', type: 'income', subCategories: [] });
    await put(corrected);
    expect(fake.get('expenses/exp-o')).toMatchObject({ amount: 74, categoryName: 'Rendite', subCategoryName: null });
  });

  it('a new date or note alone reaches the row, and moves no money', async () => {
    await put({ paymentDate: '2026-03-12T12:00:00.000Z', notes: 'Rettifica' });
    const row = fake.get('expenses/exp-o');
    expect((row?.date as Timestamp).toDate().toISOString()).toBe('2026-03-12T12:00:00.000Z');
    expect(row?.notes).toBe('Dividendo ORNI - Ornitorinco | Rettifica');
    expect(state()).toEqual({ net: 37, row: 37, account: 1037 });
  });

  it('saves the dividend when its row is gone', async () => {
    fake.docs.delete('expenses/exp-o');
    expect((await put(corrected)).status).toBe(200);
    expect(state()).toEqual({ net: 74, row: undefined, account: 1037 });
  });

  // Codex on PR #409, B2: no rate the day it was paid, so 37 USD went to a USD account; the correction finds one (0,90).
  describe('credited in dollars', () => {
    beforeEach(() => {
      vi.mocked(getExchangeRateToEur).mockResolvedValue(0.9);
      fake.set('assets/acc-owner', { ...fake.get('assets/acc-owner'), currency: 'USD' });
      fake.set('expenses/exp-o', { ...fake.get('expenses/exp-o'), currency: 'USD' });
      fake.set('dividends/div-o', { ...fake.get('dividends/div-o'), currency: 'USD' });
    });

    it('the row and the account stay in dollars', async () => {
      expect((await put({ ...corrected, currency: 'USD' })).status).toBe(200);
      expect(fake.get('dividends/div-o')?.netAmountEur).toBeCloseTo(66.6, 6); // 74 × 0,90
      // 1037 + (74 − 37) = 1074 dollars, never 1037 + (66,60 − 37).
      expect(state()).toEqual({ net: 74, row: 74, account: 1074 });
      expect(fake.get('expenses/exp-o')?.currency).toBe('USD');
    });

    it('a correction to another currency is refused whole, and says what to do', async () => {
      const response = await put(corrected); // in euro
      expect(response.status).toBe(409);
      expect((await response.json()).userMessage).toContain('già stato accreditato in USD');
      expect(state()).toEqual({ net: 37, row: 37, account: 1037 });
      expect(fake.get('dividends/div-o')?.currency).toBe('USD');
    });
  });

  it('a row settled without its account gives that account nothing', async () => {
    fake.set('expenses/exp-o', { ...fake.get('expenses/exp-o'), settlementSkipped: ['acc-owner'] });
    await put(corrected);
    expect(state()).toEqual({ net: 74, row: 74, account: 1037 });
  });
});
