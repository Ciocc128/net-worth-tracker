/**
 * REN15b's writer on a real Firestore (doc/rendimenti-review/ren15b.md § 9 points 1 and 2; C1, C3, C18): what the in-memory fake
 * cannot say, a reading fixed in the past and the size of a stored string. Skipped without the emulator
 * (`scripts/checkRen11Emulator.sh`). The month is the real one: the emulator's clock cannot be set.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Timestamp } from 'firebase-admin/firestore';
import { SNAPSHOT_CAPTURES_COLLECTION, preciseIso } from '@/lib/utils/runningMonthCapture';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));
vi.mock('@/lib/helpers/priceUpdater', () => ({ updateUserAssetPrices: async () => ({ updated: 0, failed: [], message: 'ok', failures: [], anomalies: [] }) }));

const enabled = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const UID = 'ren15b-owner';
const OWNED = ['assets', 'expenses', 'assetTransactions', 'dividends', 'pensionContributions', 'monthly-snapshots'];

describe.skipIf(!enabled)('REN15b — the photo and its copy at one instant', () => {
  let db: typeof import('@/lib/firebase/admin').adminDb;
  let take: () => ReturnType<typeof import('@/lib/server/portfolioSnapshot').createPortfolioSnapshot>;

  const clean = async () => {
    for (const name of OWNED) await Promise.all((await db.collection(name).where('userId', '==', UID).get()).docs.map((doc) => doc.ref.delete()));
    await db.collection(SNAPSHOT_CAPTURES_COLLECTION).doc(UID).delete();
    await db.collection('dashboardOverviewSummaries').doc(UID).delete();
  };
  const put = (path: string, data: object) => db.doc(path).set({ userId: UID, ...data });
  const copy = async () => (await db.collection(SNAPSHOT_CAPTURES_COLLECTION).doc(UID).get()).data()!;
  const rows = async () => JSON.parse((await copy()).rows) as Record<string, Array<Record<string, unknown>>>;
  const snapshot = async () => (await db.collection('monthly-snapshots').where('userId', '==', UID).get()).docs[0].data();

  /** 3 units at 100 paid with 300 of cash: trade, holding and account in one transaction, as the app writes them. */
  const buy = () =>
    db.runTransaction(async (tx) => {
      tx.set(db.doc('assetTransactions/ren15b-buy'), { userId: UID, assetId: 'ren15b-etf', type: 'buy', date: Timestamp.now(), quantity: 3, pricePerUnit: 100 });
      tx.update(db.doc('assets/ren15b-etf'), { quantity: 8 });
      tx.update(db.doc('assets/ren15b-cash'), { quantity: 200 });
    });

  beforeAll(async () => {
    db = (await import('@/lib/firebase/admin')).adminDb;
    const { createPortfolioSnapshot } = await import('@/lib/server/portfolioSnapshot');
    take = () => createPortfolioSnapshot(UID, { writtenBy: 'cron' });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await clean();
  });
  afterEach(clean);
  const portfolio = async () => {
    await put('assets/ren15b-etf', { type: 'etf', assetClass: 'equity', ticker: 'ETF', name: 'Etf', quantity: 5, currentPrice: 100, currency: 'EUR' });
    await put('assets/ren15b-cash', { type: 'cash', assetClass: 'cash', ticker: 'CONTO', name: 'Conto', quantity: 500, currentPrice: 1, currency: 'EUR' });
  };

  it('C1: a purchase that commits between the time and the reading is in neither; the next photo has both sides', async () => {
    await portfolio();
    const real = db.runTransaction.bind(db);
    const spy = vi.spyOn(db, 'runTransaction').mockImplementation((async (body: never, options?: { readOnly?: boolean }) => {
      if (options?.readOnly) {
        spy.mockRestore();
        await buy();
      }
      return real(body, options as never);
    }) as typeof db.runTransaction);

    // 5 × 100 + 500 = 1000, and no trade: never 800 of holding against 500 of cash, nor a trade the value does not have.
    expect(await take()).toMatchObject({ capture: 'saved', data: { totalNetWorth: 1000 } });
    expect((await snapshot()).byAsset.map((row: { quantity: number }) => row.quantity).sort()).toEqual([5, 500]);
    expect((await rows()).trades).toEqual([]);

    // 8 × 100 + 200 = 1000, with the trade.
    expect(await take()).toMatchObject({ capture: 'saved', data: { totalNetWorth: 1000 } });
    expect((await snapshot()).byAsset.map((row: { quantity: number }) => row.quantity).sort()).toEqual([200, 8]);
    expect((await rows()).trades).toMatchObject([{ id: 'ren15b-buy', quantity: 3 }]);
  });

  it('§ 9.1: a reading fixed at a time answers alike for a document, a query and an empty query', async () => {
    const ref = db.doc('expenses/ren15b-row');
    await put(ref.path, { amount: 50 });
    const { readTime } = await ref.get();
    await ref.delete();
    await put('expenses/ren15b-later', { amount: 100 });
    const mine = db.collection('expenses').where('userId', '==', UID);
    const seen = await db.runTransaction(
      async (tx) => {
        const [doc, all, none] = await Promise.all([tx.get(ref), tx.get(mine), tx.get(mine.where('amount', '==', 100))]);
        return { doc: doc.data()?.amount, all: all.docs.map((d) => d.id), none: none.size };
      },
      { readOnly: true, readTime },
    );
    expect(seen).toEqual({ doc: 50, all: ['ren15b-row'], none: 0 });
  });

  it('the stored times keep Firestore’s precision and match between the two documents', async () => {
    await portfolio();
    await put('expenses/ren15b-row', { date: Timestamp.now(), amount: -50, type: 'variable' });
    await take();
    const [stored, saved, source] = [await copy(), await snapshot(), await db.doc('expenses/ren15b-row').get()];
    expect(saved.captureId).toBe(stored.captureId);
    expect(saved.updatedAt.isEqual(stored.capturedAt)).toBe(true);
    expect((await rows()).expenses[0].createTime).toBe(preciseIso(source.createTime!));
  });

  it('C3, C18: a string far above 1.500 bytes, with accents and emoji, is saved and read back whole', async () => {
    await portfolio();
    const name = 'perché 🦩 '.repeat(100);
    for (let start = 0; start < 1200; start += 400) {
      const batch = db.batch();
      for (let i = start; i < start + 400; i++) batch.set(db.doc(`expenses/ren15b-${i}`), { userId: UID, date: Timestamp.now(), amount: -50, type: 'variable', categoryName: name.slice(0, 400) });
      await batch.commit();
    }
    expect(await take()).toMatchObject({ capture: 'saved' });
    const stored = await copy();
    expect(Buffer.byteLength(stored.rows)).toBeGreaterThan(600_000);
    expect((await rows()).expenses).toHaveLength(1200);
    expect((await rows()).expenses.every((row) => row.categoryName === name.slice(0, 400))).toBe(true);
  }, 30_000);
});
