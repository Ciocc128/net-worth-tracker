/**
 * Recording and deleting a pension contribution: every document in one transaction, or none (REN15b § 3.4, D-REN83;
 * cases A19–A22, A31, A32 of doc/rendimenti-review/ren15b.md § 6). Real routes and use case over the in-memory Admin
 * fake, which does not enforce reads-before-writes: `npm run emulators:pension` does. Figures invented and round.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase/admin', async () => (await import('./helpers/adminFake')).adminModule);

import { adminDb, bearer, fake } from './helpers/adminFake';
import { POST } from '@/app/api/pension/contributions/route';
import { DELETE } from '@/app/api/pension/contributions/[contributionId]/route';

const DAY = '2026-03-16T00:00:00.000Z';

const post = (contribution: Record<string, unknown>, uid = 'owner-1') =>
  POST(
    new NextRequest('http://localhost/api/pension/contributions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...bearer(uid) },
      body: JSON.stringify({ userId: 'owner-1', contribution: { assetId: 'fund', date: DAY, ...contribution } }),
    })
  );
const remove = (id: string, uid = 'owner-1') =>
  DELETE(new NextRequest(`http://localhost/api/pension/contributions/${id}`, { method: 'DELETE', headers: bearer(uid) }), {
    params: Promise.resolve({ contributionId: id }),
  });

const quantityOf = (id: string) => fake.get(`assets/${id}`)?.quantity;
const inCollection = (name: string) => [...fake.docs.entries()].filter(([path]) => path.startsWith(`${name}/`)).map(([, data]) => data);
const userMessageOf = async (response: Response) => (await response.json()).userMessage as string;

/** Runs the transaction to its end and refuses the commit, as Firestore does when it cannot write. */
function failNextCommit() {
  vi.spyOn(adminDb, 'runTransaction').mockImplementationOnce(async (body) => {
    await body({ get: (ref: { get: () => unknown }) => ref.get(), set: () => {}, update: () => {}, delete: () => {} } as never);
    throw new Error('UNAVAILABLE');
  });
}

beforeEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  fake.reset();
  fake.allow('owner-1', 'stranger');
  fake.set('assets/fund', { userId: 'owner-1', name: 'Fondo', type: 'pensionFund', quantity: 1000, currentPrice: 1 });
  fake.set('assets/account', { userId: 'owner-1', name: 'Conto', type: 'cash', assetClass: 'cash', quantity: 1000, currentPrice: 1 });
  fake.set('expenseCategories/cat', { userId: 'owner-1', type: 'transfer', name: 'Giroconti' });
});

describe('recording', () => {
  it('A19 — a TFR of 100 raises the fund and writes its contribution, with no movement in the cashflow', async () => {
    expect((await post({ source: 'tfr', amount: 100 })).status).toBe(200);

    expect(quantityOf('fund')).toBe(1100); // 1000 + 100
    expect(inCollection('pensionContributions')).toHaveLength(1);
    expect(inCollection('pensionContributions')[0]).toMatchObject({
      userId: 'owner-1', assetId: 'fund', source: 'tfr', amount: 100, taxYear: 2026, deductible: false,
    });
    expect(inCollection('expenses')).toHaveLength(0);
  });

  it('A19, A21 — a refused commit leaves neither the money nor the record', async () => {
    const before = new Map(fake.docs);
    failNextCommit();
    expect((await post({ source: 'voluntary', amount: 400, sourceCashAssetId: 'account' })).status).toBe(500);
    expect([...fake.docs]).toEqual([...before]);
  });

  it('A21, A22 — a voluntary 400 takes the account to 600 and the fund to 1400, with its transfer', async () => {
    expect((await post({ source: 'voluntary', amount: 400, sourceCashAssetId: 'account' })).status).toBe(200);

    expect(quantityOf('account')).toBe(600); // 1000 − 400
    expect(quantityOf('fund')).toBe(1400); // 1000 + 400
    const [transfer] = inCollection('expenses');
    expect(transfer).toMatchObject({
      userId: 'owner-1', type: 'transfer', categoryId: 'cat', categoryName: 'Giroconti', amount: 400, currency: 'EUR',
      date: Timestamp.fromDate(new Date(DAY)), notes: 'Versamento volontario al fondo pensione', isRecurring: false,
      linkedCashAssetId: 'account', transferCashAssetId: 'fund',
    });
    const [contribution] = inCollection('pensionContributions');
    expect(contribution).toMatchObject({ source: 'voluntary', deductible: true, sourceCashAssetId: 'account' });
    expect(fake.get(`expenses/${contribution.linkedExpenseId}`)).toBe(transfer);
  });

  // Codex on PR #409, B4: rounded one by one, 100,005 gave the fund 100,01 and took 100 from the account.
  it('takes the amount to the cent once, so the delete brings both back', async () => {
    const response = await post({ source: 'voluntary', amount: 100.006, sourceCashAssetId: 'account' });
    expect(response.status).toBe(200);
    expect([quantityOf('fund'), quantityOf('account')]).toEqual([1100.01, 899.99]);
    expect(inCollection('pensionContributions')[0].amount).toBe(100.01);
    expect(inCollection('expenses')[0].amount).toBe(100.01);
    const [id] = [...fake.docs.keys()].filter((path) => path.startsWith('pensionContributions/')).map((path) => path.split('/')[1]);
    expect((await remove(id)).status).toBe(200);
    expect([quantityOf('fund'), quantityOf('account')]).toEqual([1000, 1000]);
  });

  it('the amount of the finding: fund and account move by the same cents', async () => {
    await post({ source: 'voluntary', amount: 100.005, sourceCashAssetId: 'account' });
    const { amount } = inCollection('pensionContributions')[0] as { amount: number };
    expect(amount).toBe(Math.round(amount * 100) / 100);
    expect((quantityOf('fund') as number) + (quantityOf('account') as number)).toBe(2000);
  });

  it('refuses less than a cent', async () => {
    expect((await post({ source: 'tfr', amount: 0.004 })).status).toBe(422);
    expect(quantityOf('fund')).toBe(1000);
  });

  it('two payments sent together both reach the fund', async () => {
    await Promise.all([post({ source: 'tfr', amount: 100 }), post({ source: 'employer', amount: 50 })]);
    expect(quantityOf('fund')).toBe(1150); // 1000 + 100 + 50
  });

  it('creates the transfer category when the account has none', async () => {
    fake.docs.delete('expenseCategories/cat');
    await post({ source: 'voluntary', amount: 400, sourceCashAssetId: 'account' });
    expect(inCollection('expenseCategories')).toMatchObject([{ userId: 'owner-1', type: 'transfer', name: 'Trasferimenti' }]);
    expect(fake.get(`expenseCategories/${inCollection('expenses')[0].categoryId}`)).toBeDefined();
  });

  it('a voluntary payment withheld from payroll credits the fund alone', async () => {
    await post({ source: 'voluntary', amount: 50 });
    expect(quantityOf('fund')).toBe(1050);
    expect(quantityOf('account')).toBe(1000);
    expect(inCollection('expenses')).toHaveLength(0);
  });

  it('ignores an origin account sent with a nature that has none', async () => {
    await post({ source: 'tfr', amount: 100, sourceCashAssetId: 'account' });
    expect(quantityOf('account')).toBe(1000);
    expect(inCollection('pensionContributions')[0]).not.toHaveProperty('sourceCashAssetId');
  });

  it('A32 — createdAt is Firestore’s own time, whatever the clock of the device or of the server', async () => {
    // 23:30 of 31 March in Italy, one hour ahead: 00:30 of 1 April.
    vi.useFakeTimers({ now: new Date('2026-03-31T22:30:00Z'), toFake: ['Date'] });
    await post({ source: 'tfr', amount: 100, createdAt: '2026-04-01T00:30:00.000Z' });
    const { createdAt } = inCollection('pensionContributions')[0];
    expect((createdAt as FieldValue).isEqual(FieldValue.serverTimestamp())).toBe(true);
  });

  it('the tax year is the Italian year of the payment', async () => {
    // 23:30 UTC of 31 December is 00:30 of 1 January in Italy.
    await post({ source: 'tfr', amount: 100, date: '2026-12-31T23:30:00.000Z' });
    expect(inCollection('pensionContributions')[0].taxYear).toBe(2027);
  });

  it('keeps an explicit tax year one year away, and refuses one further', async () => {
    expect((await post({ source: 'tfr', amount: 100, taxYear: 2025 })).status).toBe(200);
    expect(inCollection('pensionContributions')[0].taxYear).toBe(2025);
    expect((await post({ source: 'tfr', amount: 100, taxYear: 2024 })).status).toBe(422);
  });

  it.each([
    ['a fund that is gone', { assetId: 'gone' }, 404, /non è stato trovato/],
    ['an instrument that is not a fund', { assetId: 'account' }, 422, /Fondo Pensione/],
    ['an account that is gone', { source: 'voluntary', sourceCashAssetId: 'gone' }, 404, /conto di origine/],
    // A money-market ETF is of class `cash`: debiting it would take euros from its share count.
    ['a money-market ETF as the account', { source: 'voluntary', sourceCashAssetId: 'etf' }, 422, /solo da un conto/],
    ['the account of someone else', { source: 'voluntary', sourceCashAssetId: 'foreign' }, 404, /conto di origine/],
  ])('refuses %s and writes nothing', async (_name, fields, status, message) => {
    fake.set('assets/etf', { userId: 'owner-1', type: 'etf', assetClass: 'cash', quantity: 50, currentPrice: 1 });
    fake.set('assets/foreign', { userId: 'stranger', type: 'cash', assetClass: 'cash', quantity: 1000, currentPrice: 1 });
    const before = new Map(fake.docs);
    const response = await post({ source: 'tfr', amount: 100, ...fields });
    expect(response.status).toBe(status);
    expect(await userMessageOf(response)).toMatch(message);
    expect([...fake.docs]).toEqual([...before]);
  });

  it('refuses a fund whose value is in the price', async () => {
    fake.set('assets/fund', { userId: 'owner-1', name: 'Fondo', type: 'pensionFund', quantity: 1, currentPrice: 2500 });
    const response = await post({ source: 'tfr', amount: 100 });
    expect(response.status).toBe(422);
    expect(await userMessageOf(response)).toMatch(/prezzo unitario di 2500 invece di 1/);
    expect(quantityOf('fund')).toBe(1);
  });

  it.each([{ amount: 0 }, { amount: -100 }, { amount: null }, { source: 'bonus' }, { date: 'ieri' }])('refuses %o', async (fields) => {
    expect((await post({ source: 'tfr', amount: 100, ...fields })).status).toBe(400);
    expect(quantityOf('fund')).toBe(1000);
  });
});

describe('deleting', () => {
  /** Account 600 and fund 1400: the state after a voluntary 400. */
  beforeEach(() => {
    fake.set('assets/account', { ...fake.get('assets/account'), quantity: 600 });
    fake.set('assets/fund', { ...fake.get('assets/fund'), quantity: 1400 });
    fake.set('expenses/transfer', { userId: 'owner-1', type: 'transfer', amount: 400, date: Timestamp.fromDate(new Date(DAY)) });
    fake.set('pensionContributions/c', {
      userId: 'owner-1', assetId: 'fund', source: 'voluntary', amount: 400, linkedExpenseId: 'transfer', sourceCashAssetId: 'account',
    });
  });

  it('gives back both legs and removes the transfer with the contribution', async () => {
    expect((await remove('c')).status).toBe(200);
    expect(quantityOf('account')).toBe(1000); // 600 + 400
    expect(quantityOf('fund')).toBe(1000); // 1400 − 400
    expect(fake.get('expenses/transfer')).toBeUndefined();
    expect(fake.get('pensionContributions/c')).toBeUndefined();
  });

  it('A20 — a TFR gives back the fund alone', async () => {
    fake.set('pensionContributions/tfr', { userId: 'owner-1', assetId: 'fund', source: 'tfr', amount: 100 });
    expect((await remove('tfr')).status).toBe(200);
    expect(quantityOf('fund')).toBe(1300); // 1400 − 100
    expect(quantityOf('account')).toBe(600);
  });

  it('A20 — a refused commit leaves both the money and the record', async () => {
    const before = new Map(fake.docs);
    failNextCommit();
    expect((await remove('c')).status).toBe(500);
    expect([...fake.docs]).toEqual([...before]);
  });

  it.each([
    ['the fund', 'assets/fund', { account: 1000, fund: undefined }],
    ['the account', 'assets/account', { account: undefined, fund: 1000 }],
    ['the transfer row', 'expenses/transfer', { account: 1000, fund: 1000 }],
  ])('A31 — with %s gone, gives back what is left and removes the contribution', async (_name, path, expected) => {
    fake.docs.delete(path);
    expect((await remove('c')).status).toBe(200);
    expect({ account: quantityOf('account'), fund: quantityOf('fund') }).toEqual(expected);
    expect(fake.get('expenses/transfer')).toBeUndefined();
    expect(fake.get('pensionContributions/c')).toBeUndefined();
  });

  it('never touches a fund, an account or a row of someone else', async () => {
    fake.set('pensionContributions/c', { ...fake.get('pensionContributions/c'), assetId: 'f2', sourceCashAssetId: 'a2', linkedExpenseId: 'e2' });
    for (const path of ['assets/f2', 'assets/a2', 'expenses/e2']) fake.set(path, { userId: 'stranger', quantity: 1000 });
    expect((await remove('c')).status).toBe(200);
    for (const path of ['assets/f2', 'assets/a2', 'expenses/e2']) expect(fake.get(path)).toEqual({ userId: 'stranger', quantity: 1000 });
    expect(fake.get('pensionContributions/c')).toBeUndefined();
  });

  it('a second delete at the same time gives nothing back twice', async () => {
    const statuses = (await Promise.all([remove('c'), remove('c')])).map((response) => response.status).sort();
    expect(statuses).toEqual([200, 404]);
    expect(quantityOf('account')).toBe(1000);
    expect(quantityOf('fund')).toBe(1000);
  });

  it('refuses a stranger', async () => {
    expect((await remove('c', 'stranger')).status).toBe(403);
    expect(fake.get('pensionContributions/c')).toBeDefined();
  });
});
