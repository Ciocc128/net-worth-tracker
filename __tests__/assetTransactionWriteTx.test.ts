import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Integration test for the trade-ledger write transaction (assetTransactionUseCase).
 *
 * Runs the REAL use-case transaction body against a fake Admin `runTransaction` whose `tx.get`
 * throws once a write has happened — exactly as the live Firestore SDK does (doc/guide/convenzioni.md § Firestore
 * Writes → `runTransaction`). A regression to interleaved read/write, or a missing pre-read of a touched cash
 * account, would fail here. Template: __tests__/updateCashAssetBalancesAtomic.test.ts.
 *
 * Covers: create with cash settlement, edit moving the settlement to a different cash account (two
 * aggregated deltas), delete reversing the cash, and the holdingStartDate: undefined → field-left-
 * untouched rule on the derived asset write; and a trade registered from, confirmed on or taken off a line of the
 * accumulation plan (doc/accumulo-semplice/README.md § 5.4, cases 16 and 24–26).
 */

// ─── In-memory Firestore, keyed by `${collection}/${id}` ────────────────────
// Hoisted so the vi.mock factory (also hoisted) can reference it before the imports run.
const mocks = vi.hoisted(() => ({
  store: new Map<string, Record<string, unknown>>(),
  counter: { next: 0 },
  invalidate: vi.fn().mockResolvedValue(undefined),
  syncOpenPayments: vi.fn().mockResolvedValue({ updated: 0, deleted: 0, created: 0 }),
}));
const store = mocks.store;
const docKey = (collection: string, id: string) => `${collection}/${id}`;

vi.mock('server-only', () => ({}));

// FX is network-bound: mock it away. EUR trades → priceEur === pricePerUnit (identity).
vi.mock('@/lib/server/tradeFxService', () => ({
  resolveTradePriceEur: vi.fn(async (_currency: string, pricePerUnit: number) => pricePerUnit),
  resolveBaselinePriceEur: vi.fn(
    async (asset: { averageCost?: number; currentPrice: number }) => asset.averageCost ?? asset.currentPrice
  ),
  TradeFxUnavailableError: class TradeFxUnavailableError extends Error {},
}));

vi.mock('@/lib/services/dashboardOverviewInvalidation.server', () => ({
  invalidateDashboardOverviewSummaryServer: (...args: unknown[]) => mocks.invalidate(...args),
}));

vi.mock('@/lib/server/assetAdminRepository', () => ({
  getUserAssetsAdmin: vi.fn(async () => []),
}));

// The dividends follow the ledger after the commit (doc/dividendi-quantita RQ7): mocked here,
// its own behaviour is in dividendLedgerSync.test.ts.
vi.mock('@/lib/server/dividendLedgerSync', () => ({
  syncOpenPaymentsForAsset: (...args: unknown[]) => mocks.syncOpenPayments(...args),
}));

vi.mock('@/lib/firebase/admin', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { FieldValue } = require('firebase-admin/firestore');
  const key = (collection: string, id: string) => `${collection}/${id}`;
  type Filter = { field: string; value: unknown };
  const { store, counter } = mocks;

  const makeDocRef = (collection: string, id: string) => ({
    id,
    _collection: collection,
    get: async () => {
      const data = store.get(key(collection, id));
      return { exists: data !== undefined, id, data: () => data };
    },
  });
  const makeQuery = (collection: string, filters: Filter[]): Record<string, unknown> => ({
    _collection: collection,
    _filters: filters,
    where: (field: string, _op: string, value: unknown) =>
      makeQuery(collection, [...filters, { field, value }]),
    run: () => {
      const docs: { id: string; data: () => Record<string, unknown> }[] = [];
      for (const [k, value] of store) {
        if (!k.startsWith(`${collection}/`)) continue;
        if (filters.every((f) => value[f.field] === f.value)) {
          docs.push({ id: k.slice(collection.length + 1), data: () => value });
        }
      }
      return { docs };
    },
  });

  const adminDb = {
    collection: (name: string) => ({
      doc: (id?: string) => makeDocRef(name, id ?? `auto-${++counter.next}`),
      where: (field: string, _op: string, value: unknown) => makeQuery(name, [{ field, value }]),
    }),
    batch: () => {
      const ops: { collection: string; id: string; data: Record<string, unknown> }[] = [];
      return {
        set: (ref: { _collection: string; id: string }, data: Record<string, unknown>) =>
          ops.push({ collection: ref._collection, id: ref.id, data }),
        commit: async () => {
          for (const op of ops) store.set(key(op.collection, op.id), { ...op.data });
        },
      };
    },
    // Serializable like the real one: a second transaction reads what the first has committed.
    runTransaction: (fn: (tx: unknown) => Promise<void>) => {
      const run = queue.then(() => runOne(fn));
      queue = run.catch(() => {});
      return run;
    },
  };
  let queue: Promise<unknown> = Promise.resolve();
  const runOne = async (fn: (tx: unknown) => Promise<void>) => {
      let hasWritten = false;
      const pending: { type: 'set' | 'update' | 'delete'; collection: string; id: string; data?: Record<string, unknown> }[] = [];
      const tx = {
        get: async (refOrQuery: { _collection: string; id?: string; _filters?: Filter[]; run?: () => unknown }) => {
          if (hasWritten) {
            throw new Error('Firestore transactions require all reads to be executed before all writes.');
          }
          if (refOrQuery._filters) return refOrQuery.run!();
          const data = store.get(key(refOrQuery._collection, refOrQuery.id as string));
          return { exists: data !== undefined, id: refOrQuery.id, data: () => data };
        },
        set: (ref: { _collection: string; id: string }, data: Record<string, unknown>) => {
          hasWritten = true;
          pending.push({ type: 'set', collection: ref._collection, id: ref.id, data });
        },
        update: (ref: { _collection: string; id: string }, data: Record<string, unknown>) => {
          hasWritten = true;
          pending.push({ type: 'update', collection: ref._collection, id: ref.id, data });
        },
        delete: (ref: { _collection: string; id: string }) => {
          hasWritten = true;
          pending.push({ type: 'delete', collection: ref._collection, id: ref.id });
        },
      };

      await fn(tx);

      for (const write of pending) {
        const k = key(write.collection, write.id);
        if (write.type === 'delete') {
          store.delete(k);
          continue;
        }
        if (write.type === 'set') {
          store.set(k, { ...(write.data as Record<string, unknown>) });
          continue;
        }
        // update: merge, honoring FieldValue.delete() sentinels as key removals.
        const merged = { ...(store.get(k) ?? {}) };
        for (const [field, value] of Object.entries(write.data as Record<string, unknown>)) {
          if (value instanceof FieldValue) delete merged[field];
          else merged[field] = value;
        }
        store.set(k, merged);
      }
  };

  return { adminDb };
});

const invalidateMock = mocks.invalidate;

import {
  createAssetTransaction,
  updateAssetTransaction,
  deleteAssetTransaction,
  TradeUseCaseError,
} from '@/lib/server/assetTransactionUseCase';
import { confirmPlanTrades, unlinkPlanTrades, type PlanLink } from '@/lib/server/accumulationPlanLines';
import { toShownTrade } from '@/lib/utils/accumulationPlanWrites';
import { docToAccumulationPlan } from '@/lib/utils/accumulationPlanDoc';
import { docToAssetTransaction } from '@/lib/server/assetTransactionDoc';
import type { InstallmentLine } from '@/types/accumulationPlan';
import type { PlanLineTarget } from '@/types/assetTransactions';
import { resolveTradePriceEur } from '@/lib/server/tradeFxService';

const OWNER = 'owner-1';
const BASELINE_DATE = new Date(2024, 0, 1);

function seedMeta() {
  store.set(docKey('assetTransactionsMeta', OWNER), { userId: OWNER, baselineDate: BASELINE_DATE });
}
function seedAsset(overrides: Record<string, unknown> = {}) {
  store.set(docKey('assets', 'asset-1'), {
    userId: OWNER,
    type: 'etf',
    assetClass: 'equity',
    currency: 'EUR',
    quantity: 0,
    ...overrides,
  });
}
function seedCash(id: string, quantity: number) {
  store.set(docKey('assets', id), { userId: OWNER, assetClass: 'cash', type: 'cash', quantity });
}

describe('assetTransactionUseCase — atomic write transaction', () => {
  beforeEach(() => {
    store.clear();
    invalidateMock.mockClear();
    mocks.counter.next = 0;
    seedMeta();
  });

  it('creates a buy with cash settlement, debiting the linked account (reads before writes)', async () => {
    seedAsset({ quantity: 0 });
    seedCash('cash-1', 10000);

    const result = await createAssetTransaction(OWNER, {
      assetId: 'asset-1',
      type: 'buy',
      date: new Date(),
      quantity: 10,
      pricePerUnit: 100,
      linkedCashAssetId: 'cash-1',
    });

    expect(result.derived).toEqual({ quantity: 10, averageCost: 100, averageCostEur: 100 });
    // 10 units × €100 debited from the cash account.
    expect(store.get(docKey('assets', 'cash-1'))!.quantity).toBe(9000);
    const asset = store.get(docKey('assets', 'asset-1'))!;
    expect(asset.quantity).toBe(10);
    expect(asset.averageCost).toBe(100);
    expect(asset.averageCostEur).toBe(100);
    expect(invalidateMock).toHaveBeenCalledWith(OWNER, 'asset_transaction_created');
  });

  it('CQ8: the open dividends follow the ledger after the commit, and a failure there never fails the trade (RQ8)', async () => {
    seedAsset({ quantity: 0 });
    mocks.syncOpenPayments.mockClear();
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const first = await createAssetTransaction(OWNER, { assetId: 'asset-1', type: 'buy', date: new Date(), quantity: 10, pricePerUnit: 100 });
    expect(first.paymentsSynced).toBe(true);
    expect(mocks.syncOpenPayments).toHaveBeenCalledWith(OWNER, 'asset-1');

    mocks.syncOpenPayments.mockRejectedValueOnce(new Error('boom'));
    const second = await createAssetTransaction(OWNER, { assetId: 'asset-1', type: 'buy', date: new Date(), quantity: 5, pricePerUnit: 100 });

    expect(second.derived.quantity).toBe(15); // the trade is written and answered
    expect(second.paymentsSynced).toBe(false); // and the answer says what did not follow (REN5)
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('stores the settled balance to the cent, without the binary noise of the sum (2026-10-07)', async () => {
    expect(4033.37 - 0.07).not.toBe(4033.3); // the raw sum is noisy
    seedAsset({ quantity: 0 });
    seedCash('cash-1', 4033.37);

    await createAssetTransaction(OWNER, {
      assetId: 'asset-1',
      type: 'buy',
      date: new Date(),
      quantity: 1,
      pricePerUnit: 0.07,
      linkedCashAssetId: 'cash-1',
    });

    expect(store.get(docKey('assets', 'cash-1'))!.quantity).toBe(4033.3);
  });

  it('writes a EUR-side averageCostEur distinct from the native averageCost for a foreign-currency buy', async () => {
    // A USD trade at 100 USD/quota, but the trade-date rate made it 90 EUR/quota: the native PMC
    // and the EUR PMC must diverge on the asset doc, otherwise G/P math re-mixes the two currencies
    // (the bug this write path exists to prevent).
    vi.mocked(resolveTradePriceEur).mockResolvedValueOnce(90);
    seedAsset({ quantity: 0, currency: 'USD' });
    seedCash('cash-1', 10000);

    const result = await createAssetTransaction(OWNER, {
      assetId: 'asset-1',
      type: 'buy',
      date: new Date(),
      quantity: 10,
      pricePerUnit: 100,
      linkedCashAssetId: 'cash-1',
    });

    expect(result.derived).toEqual({ quantity: 10, averageCost: 100, averageCostEur: 90 });
    const asset = store.get(docKey('assets', 'asset-1'))!;
    expect(asset.averageCost).toBe(100); // native PMC, USD
    expect(asset.averageCostEur).toBe(90); // EUR PMC at the trade-date rate
  });

  it('moves the settlement to a different cash account with two aggregated deltas', async () => {
    seedAsset({ quantity: 10, averageCost: 100 });
    seedCash('cash-1', 9000);
    seedCash('cash-2', 5000);
    store.set(docKey('assetTransactions', 't1'), {
      userId: OWNER,
      assetId: 'asset-1',
      type: 'buy',
      date: new Date(2024, 5, 1),
      quantity: 10,
      pricePerUnit: 100,
      priceEur: 100,
      linkedCashAssetId: 'cash-1',
      note: 'primo acquisto',
      createdAt: new Date(2024, 5, 1),
      updatedAt: new Date(2024, 5, 1),
    });

    await updateAssetTransaction(OWNER, 't1', { linkedCashAssetId: 'cash-2' });

    // cash-1 is refunded (+1000), cash-2 is debited (−1000).
    expect(store.get(docKey('assets', 'cash-1'))!.quantity).toBe(10000);
    expect(store.get(docKey('assets', 'cash-2'))!.quantity).toBe(4000);
    expect(store.get(docKey('assetTransactions', 't1'))!.linkedCashAssetId).toBe('cash-2');
  });

  it('takes the settlement account and the note off a trade sent as null', async () => {
    seedAsset({ quantity: 10, averageCost: 100 });
    seedCash('cash-1', 9000);
    store.set(docKey('assetTransactions', 't1'), {
      userId: OWNER,
      assetId: 'asset-1',
      type: 'buy',
      date: new Date(2024, 5, 1),
      quantity: 10,
      pricePerUnit: 100,
      priceEur: 100,
      linkedCashAssetId: 'cash-1',
      note: 'primo acquisto',
      createdAt: new Date(2024, 5, 1),
      updatedAt: new Date(2024, 5, 1),
    });

    await updateAssetTransaction(OWNER, 't1', { linkedCashAssetId: null, note: null });

    // The purchase of 10 × 100 is given back: 9000 + 1000.
    expect(store.get(docKey('assets', 'cash-1'))!.quantity).toBe(10000);
    const trade = store.get(docKey('assetTransactions', 't1'))!;
    expect(trade.linkedCashAssetId).toBeUndefined();
    expect(trade.note).toBeUndefined();
  });

  // Both requests read the trade before either commits (two tabs): the reversal must be applied once.
  it.each([
    ['two edits taking the account off', () => updateAssetTransaction(OWNER, 't1', { linkedCashAssetId: null })],
    ['two deletes', () => deleteAssetTransaction(OWNER, 't1')],
  ])('gives the money back once on %s at the same time', async (_name, write) => {
    seedAsset({ quantity: 10, averageCost: 100 });
    seedCash('cash-1', 9000);
    store.set(docKey('assetTransactions', 't1'), {
      userId: OWNER,
      assetId: 'asset-1',
      type: 'buy',
      date: new Date(2024, 5, 1),
      quantity: 10,
      pricePerUnit: 100,
      priceEur: 100,
      linkedCashAssetId: 'cash-1',
      createdAt: new Date(2024, 5, 1),
      updatedAt: new Date(2024, 5, 1),
    });

    const results = await Promise.allSettled([write(), write()]);

    // 9000 + the 10 × 100 of the purchase, once.
    expect(store.get(docKey('assets', 'cash-1'))!.quantity).toBe(10000);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({ reason: { status: 409 } });
  });

  it('credits a sell net of fees and of the tax the broker withheld, and stores the tax on the trade', async () => {
    seedAsset({ quantity: 10, averageCost: 100 });
    seedCash('cash-1', 1000);
    store.set(docKey('assetTransactions', 'buy-1'), {
      userId: OWNER,
      assetId: 'asset-1',
      type: 'buy',
      date: new Date(2024, 5, 1),
      quantity: 10,
      pricePerUnit: 100,
      priceEur: 100,
      createdAt: new Date(2024, 5, 1),
      updatedAt: new Date(2024, 5, 1),
    });

    const result = await createAssetTransaction(OWNER, {
      assetId: 'asset-1',
      type: 'sell',
      date: new Date(),
      quantity: 10,
      pricePerUnit: 150,
      fees: 5,
      linkedCashAssetId: 'cash-1',
      withheldTaxEur: 128.7,
    });

    // 1500 − 5 − 128,70 reach the account; the realized P&L stays gross of the tax.
    expect(store.get(docKey('assets', 'cash-1'))!.quantity).toBeCloseTo(2366.3, 9);
    expect(result.realizedPnlEur).toBeCloseTo(495, 9);
    const sell = [...store.entries()].find(([k, v]) => k.startsWith('assetTransactions/') && v.type === 'sell')![1];
    expect(sell.withheldTaxEur).toBe(128.7);
  });

  it('moves the account by the tax alone when a sell already settled is given one, and gives it back when cleared to 0', async () => {
    seedAsset({ quantity: 10, averageCost: 100 });
    seedCash('cash-1', 1000);
    store.set(docKey('assetTransactions', 'buy-1'), {
      userId: OWNER,
      assetId: 'asset-1',
      type: 'buy',
      date: new Date(2024, 5, 1),
      quantity: 10,
      pricePerUnit: 100,
      priceEur: 100,
      createdAt: new Date(2024, 5, 1),
      updatedAt: new Date(2024, 5, 1),
    });
    const created = await createAssetTransaction(OWNER, {
      assetId: 'asset-1',
      type: 'sell',
      date: new Date(),
      quantity: 10,
      pricePerUnit: 150,
      linkedCashAssetId: 'cash-1',
    });
    expect(store.get(docKey('assets', 'cash-1'))!.quantity).toBe(2500);

    await updateAssetTransaction(OWNER, created.transactionId, { withheldTaxEur: 130 });
    expect(store.get(docKey('assets', 'cash-1'))!.quantity).toBe(2370);

    await updateAssetTransaction(OWNER, created.transactionId, { withheldTaxEur: 0 });
    expect(store.get(docKey('assets', 'cash-1'))!.quantity).toBe(2500);
  });

  it('deletes a trade and reverses its cash settlement', async () => {
    seedAsset({ quantity: 10, averageCost: 100 });
    seedCash('cash-1', 9000);
    store.set(docKey('assetTransactions', 't1'), {
      userId: OWNER,
      assetId: 'asset-1',
      type: 'buy',
      date: new Date(2024, 5, 1),
      quantity: 10,
      pricePerUnit: 100,
      priceEur: 100,
      linkedCashAssetId: 'cash-1',
      createdAt: new Date(2024, 5, 1),
      updatedAt: new Date(2024, 5, 1),
    });

    await deleteAssetTransaction(OWNER, 't1');

    expect(store.get(docKey('assets', 'cash-1'))!.quantity).toBe(10000); // refunded
    expect(store.get(docKey('assets', 'asset-1'))!.quantity).toBe(0); // position emptied
    expect(store.has(docKey('assetTransactions', 't1'))).toBe(false);
    expect(invalidateMock).toHaveBeenCalledWith(OWNER, 'asset_transaction_deleted');
  });

  // REN15b (D-REN83): a trade settled on an account that is gone says so, and never gives that money back.
  it('names the missing settlement account on the trade, and gives nothing back to it later', async () => {
    seedAsset({ quantity: 10, averageCost: 100 });
    store.set(docKey('assetTransactions', 't1'), {
      userId: OWNER, assetId: 'asset-1', type: 'buy', date: new Date(2024, 5, 1), quantity: 10, pricePerUnit: 100, priceEur: 100,
      linkedCashAssetId: 'cash-gone', createdAt: new Date(2024, 5, 1), updatedAt: new Date(2024, 5, 1),
    });
    const trade = () => store.get(docKey('assetTransactions', 't1'))!;
    await updateAssetTransaction(OWNER, 't1', { pricePerUnit: 110 });
    expect(trade().settlementSkipped).toEqual(['cash-gone']);

    // The account is back (a restore): the edit to another one debits that one and leaves this alone.
    seedCash('cash-gone', 1000);
    seedCash('cash-1', 10000);
    await updateAssetTransaction(OWNER, 't1', { linkedCashAssetId: 'cash-1' });
    expect(store.get(docKey('assets', 'cash-gone'))!.quantity).toBe(1000);
    expect(store.get(docKey('assets', 'cash-1'))!.quantity).toBe(8900); // 10000 − 10 × 110
    expect(trade().settlementSkipped).toBeUndefined();
  });

  // Codex on PR #409, B1: the id of the missing account now belongs to someone else.
  it('leaves an account of another owner alone, and keeps the mark', async () => {
    seedAsset({ quantity: 10, averageCost: 110 });
    store.set(docKey('assetTransactions', 't1'), {
      userId: OWNER, assetId: 'asset-1', type: 'buy', date: new Date(2024, 5, 1), quantity: 10, pricePerUnit: 110, priceEur: 110,
      linkedCashAssetId: 'cash-gone', settlementSkipped: ['cash-gone'], createdAt: new Date(2024, 5, 1), updatedAt: new Date(2024, 5, 1),
    });
    store.set(docKey('assets', 'cash-gone'), { userId: 'someone-else', assetClass: 'cash', type: 'cash', quantity: 2000 });
    await updateAssetTransaction(OWNER, 't1', { note: 'Rettifica' });
    expect(store.get(docKey('assets', 'cash-gone'))!.quantity).toBe(2000); // never 2000 − 1100
    expect(store.get(docKey('assetTransactions', 't1'))).toMatchObject({ note: 'Rettifica', settlementSkipped: ['cash-gone'] });
  });

  it('leaves holdingStartDate untouched when the replay yields no new holding start', async () => {
    const originalHoldingStart = new Date(2020, 0, 1);
    seedAsset({ quantity: 10, averageCost: 100, holdingStartDate: originalHoldingStart });
    // A pre-existing baseline holding: adding to it (10 → 20) is NOT a 0→>0 transition, so replay
    // returns holdingStartDate: undefined and the asset write must NOT touch the stored value.
    store.set(docKey('assetTransactions', 'baseline-asset-1'), {
      userId: OWNER,
      assetId: 'asset-1',
      type: 'buy',
      isBaseline: true,
      date: BASELINE_DATE,
      quantity: 10,
      pricePerUnit: 100,
      priceEur: 100,
      createdAt: BASELINE_DATE,
      updatedAt: BASELINE_DATE,
    });

    await createAssetTransaction(OWNER, {
      assetId: 'asset-1',
      type: 'buy',
      date: new Date(),
      quantity: 10,
      pricePerUnit: 200,
    });

    const asset = store.get(docKey('assets', 'asset-1'))!;
    expect(asset.quantity).toBe(20);
    expect(asset.averageCost).toBe(150); // (10·100 + 10·200) / 20
    expect(asset.holdingStartDate).toBe(originalHoldingStart); // untouched, never deleteField()
  });

  it('blocks the first-ever trade on an asset that already carries a manually-tracked quantity', async () => {
    // No assetTransactions doc exists for asset-1, yet the asset already has a non-zero quantity
    // (imported data, or set after this owner's ledger migration already ran) — the exact XEON
    // "silent wipe" scenario: replaying just the new trade would overwrite it.
    seedAsset({ quantity: 2.568421, averageCost: 149.21 });

    await expect(
      createAssetTransaction(OWNER, {
        assetId: 'asset-1',
        type: 'buy',
        date: new Date(),
        quantity: 0.099953,
        pricePerUnit: 150.07,
      })
    ).rejects.toBeInstanceOf(TradeUseCaseError);

    // The asset doc must be untouched — no partial/incorrect write.
    const asset = store.get(docKey('assets', 'asset-1'))!;
    expect(asset.quantity).toBe(2.568421);
    expect(asset.averageCost).toBe(149.21);
    expect(store.has(docKey('assetTransactions', 'auto-1'))).toBe(false);
  });

  describe('the opening position of the first trade (withOpening, 2026-11-24)', () => {
    // Hand-worked: the asset tracks 2 shares at a PMC of 100 with no operation. The opening is a
    // baseline BUY of 2 @ 100 dated the day of the first trade; then
    //   buy 1 @ 130  → 3 shares, PMC (2·100 + 1·130) / 3 = 110
    //   adjustment to 5 shares at a PMC of 90 → 5 shares, PMC 90 (an adjustment replaces both).
    const tradeDate = new Date(2026, 10, 10, 12);

    it('writes the opening and the first buy together, and the quantity adds up instead of being overwritten', async () => {
      seedAsset({ quantity: 2, averageCost: 100 });
      seedCash('cash-1', 1000);

      const result = await createAssetTransaction(
        OWNER,
        { assetId: 'asset-1', type: 'buy', date: tradeDate, quantity: 1, pricePerUnit: 130 },
        { withOpening: true }
      );

      expect(result.derived).toEqual({ quantity: 3, averageCost: 110, averageCostEur: 110 });
      const asset = store.get(docKey('assets', 'asset-1'))!;
      expect(asset.quantity).toBe(3);
      expect(asset.averageCost).toBe(110);

      const opening = store.get(docKey('assetTransactions', 'baseline-asset-1'))!;
      expect(opening).toMatchObject({
        userId: OWNER,
        assetId: 'asset-1',
        type: 'buy',
        isBaseline: true,
        quantity: 2,
        pricePerUnit: 100,
        priceEur: 100,
      });
      expect(opening.date).toEqual(tradeDate);
      // Two trade docs in all: the opening and the buy.
      expect([...store.keys()].filter((k) => k.startsWith('assetTransactions/'))).toHaveLength(2);
    });

    it('moves no money for the opening: only the buy settles the account', async () => {
      seedAsset({ quantity: 2, averageCost: 100 });
      seedCash('cash-1', 1000);

      await createAssetTransaction(
        OWNER,
        {
          assetId: 'asset-1',
          type: 'buy',
          date: tradeDate,
          quantity: 1,
          pricePerUnit: 130,
          linkedCashAssetId: 'cash-1',
        },
        { withOpening: true }
      );

      // 1000 − 1·130 = 870; had the opening settled too, it would be 670.
      expect(store.get(docKey('assets', 'cash-1'))!.quantity).toBe(870);
    });

    it('lets an adjustment be the first operation once the opening is registered', async () => {
      seedAsset({ quantity: 2, averageCost: 100 });

      const result = await createAssetTransaction(
        OWNER,
        { assetId: 'asset-1', type: 'adjustment', date: tradeDate, quantity: 5, pricePerUnit: 90 },
        { withOpening: true }
      );

      expect(result.derived).toEqual({ quantity: 5, averageCost: 90, averageCostEur: 90 });
    });

    it('still refuses without the flag, and writes nothing', async () => {
      seedAsset({ quantity: 2, averageCost: 100 });

      await expect(
        createAssetTransaction(OWNER, {
          assetId: 'asset-1',
          type: 'adjustment',
          date: tradeDate,
          quantity: 5,
          pricePerUnit: 90,
        })
      ).rejects.toMatchObject({ status: 409 });

      expect(store.has(docKey('assetTransactions', 'baseline-asset-1'))).toBe(false);
      expect(store.get(docKey('assets', 'asset-1'))!.quantity).toBe(2);
    });

    it('writes no opening when there is no quantity to open with', async () => {
      seedAsset({ quantity: 0 });

      const result = await createAssetTransaction(
        OWNER,
        { assetId: 'asset-1', type: 'buy', date: tradeDate, quantity: 5, pricePerUnit: 100 },
        { withOpening: true }
      );

      expect(result.derived.quantity).toBe(5);
      expect(store.has(docKey('assetTransactions', 'baseline-asset-1'))).toBe(false);
    });

    it('writes no opening when the asset already has operations', async () => {
      seedAsset({ quantity: 10, averageCost: 100 });
      store.set(docKey('assetTransactions', 'old-1'), {
        userId: OWNER,
        assetId: 'asset-1',
        type: 'buy',
        date: new Date(2026, 0, 5, 12),
        quantity: 10,
        pricePerUnit: 100,
        priceEur: 100,
        createdAt: new Date(2026, 0, 5),
        updatedAt: new Date(2026, 0, 5),
      });

      const result = await createAssetTransaction(
        OWNER,
        { assetId: 'asset-1', type: 'buy', date: tradeDate, quantity: 5, pricePerUnit: 100 },
        { withOpening: true }
      );

      expect(result.derived.quantity).toBe(15);
      expect(store.has(docKey('assetTransactions', 'baseline-asset-1'))).toBe(false);
    });
  });

  it('allows the first-ever trade on a freshly created ledger asset (quantity starts at 0)', async () => {
    seedAsset({ quantity: 0 });

    const result = await createAssetTransaction(OWNER, {
      assetId: 'asset-1',
      type: 'buy',
      date: new Date(),
      quantity: 5,
      pricePerUnit: 100,
    });

    expect(result.derived).toEqual({ quantity: 5, averageCost: 100, averageCostEur: 100 });
  });

  describe('the fee of a trade in the cashflow (2026-10-21)', () => {
    function seedFeeCategory() {
      store.set(docKey('assetAllocationTargets', OWNER), { transferFeeCategoryId: 'cat-fee' });
      store.set(docKey('expenseCategories', 'cat-fee'), {
        userId: OWNER,
        name: 'Commissioni',
        type: 'variable',
        subCategories: [],
      });
    }
    const feeRows = () => [...store.entries()].filter(([k]) => k.startsWith('expenses/'));

    it('writes the fee as a cashflow row that moves no account, and keeps it out of the PMC', async () => {
      seedAsset({ quantity: 0, ticker: 'VWCE' });
      seedCash('cash-1', 10000);
      seedFeeCategory();

      await createAssetTransaction(OWNER, {
        assetId: 'asset-1',
        type: 'buy',
        date: new Date(),
        quantity: 10,
        pricePerUnit: 100,
        fees: 5,
        linkedCashAssetId: 'cash-1',
      });

      expect(store.get(docKey('assets', 'asset-1'))!.averageCostEur).toBe(100); // not 100.5
      expect(store.get(docKey('assets', 'cash-1'))!.quantity).toBe(8995); // the fee leaves ONCE
      const rows = feeRows();
      expect(rows).toHaveLength(1);
      const [rowKey, row] = rows[0];
      expect(row).toMatchObject({
        userId: OWNER,
        type: 'variable',
        categoryId: 'cat-fee',
        amount: -5,
        notes: 'Commissione su acquisto di VWCE',
      });
      expect(row.linkedCashAssetId).toBeUndefined();
      const trade = [...store.entries()].find(([k]) => k.startsWith('assetTransactions/'))!;
      expect(row.feeOfTradeId).toBe(trade[0].split('/')[1]);
      expect(trade[1].feeExpenseId).toBe(rowKey.split('/')[1]);
    });

    it('writes no row when no fee category is set, and the trade still goes through', async () => {
      seedAsset({ quantity: 0 });
      seedCash('cash-1', 10000);

      await createAssetTransaction(OWNER, {
        assetId: 'asset-1', type: 'buy', date: new Date(), quantity: 10, pricePerUnit: 100, fees: 5, linkedCashAssetId: 'cash-1',
      });

      expect(feeRows()).toHaveLength(0);
      expect(store.get(docKey('assets', 'cash-1'))!.quantity).toBe(8995);
    });

    it('creates the row when an old trade with fees is saved again, then moves and removes it with the trade', async () => {
      seedAsset({ quantity: 10, averageCost: 100, averageCostEur: 100.5 });
      seedCash('cash-1', 9000);
      seedFeeCategory();
      store.set(docKey('assetTransactions', 't1'), {
        userId: OWNER, assetId: 'asset-1', type: 'buy', date: new Date(2024, 5, 1), quantity: 10,
        pricePerUnit: 100, priceEur: 100, fees: 5, linkedCashAssetId: 'cash-1',
        createdAt: new Date(2024, 5, 1), updatedAt: new Date(2024, 5, 1),
      });

      await updateAssetTransaction(OWNER, 't1', { note: 'ricontrollata' });

      expect(store.get(docKey('assets', 'asset-1'))!.averageCostEur).toBe(100); // recomputed without the fee
      expect(feeRows()).toHaveLength(1);
      const feeId = store.get(docKey('assetTransactions', 't1'))!.feeExpenseId as string;
      expect(store.get(docKey('expenses', feeId))!.amount).toBe(-5);

      await updateAssetTransaction(OWNER, 't1', { fees: 8 });
      expect(store.get(docKey('expenses', feeId))!.amount).toBe(-8);
      expect(feeRows()).toHaveLength(1);

      await deleteAssetTransaction(OWNER, 't1');
      expect(feeRows()).toHaveLength(0);
    });
  });
});

/**
 * One write per action (doc/accumulo-semplice/README.md § 5.4). An invented plan of December and January that buys
 * one share of `asset-1` at 250 € in each, from an account with 1.000 €.
 */
describe('a trade and its line of the accumulation plan change together', () => {
  const PLAN = 'plan-1';
  const DECEMBER: PlanLineTarget = { kind: 'installment', index: 1, positionId: 'pA' };
  const buyLine = (extra: Partial<InstallmentLine> = {}): InstallmentLine => ({
    positionId: 'pA', assetId: 'asset-1', plannedQuantity: 1, priceEurAtPlan: 250, plannedAmountEur: 250, status: 'planned', ...extra,
  });
  const installments = () => [
    { index: 1, month: '2026-12', lines: [buyLine()], carryInEur: { pA: 0 } },
    { index: 2, month: '2027-01', lines: [buyLine()], carryInEur: { pA: 0 } },
  ];
  const seedAccount = (balance: number) =>
    store.set(docKey('assets', 'cash-1'), { userId: OWNER, assetClass: 'cash', type: 'cash', currency: 'EUR', quantity: balance, currentPrice: 1 });
  function seedPlan(id = PLAN, overrides: Record<string, unknown> = {}) {
    store.set(docKey('accumulationPlans', id), {
      userId: OWNER, name: 'Piano', status: 'active', startMonth: '2026-12', months: 2,
      liquidity: { sourceCashAssetIds: ['cash-1'], reserveEur: 0, monthlyInflowEur: 0 },
      positions: [{ id: 'pA', label: 'A', targetPercentage: 100, memberAssetIds: ['asset-1'], buyAssetId: 'asset-1' }],
      disposals: [], installments: installments(), createdAt: new Date(2026, 11, 1), updatedAt: new Date(2026, 11, 1),
      ...overrides,
    });
  }
  function seedTrade(id: string, pricePerUnit = 250) {
    const date = new Date(2026, 11, 10);
    store.set(docKey('assetTransactions', id), {
      userId: OWNER, assetId: 'asset-1', type: 'buy', date, quantity: 1, pricePerUnit, priceEur: pricePerUnit, linkedCashAssetId: 'cash-1', createdAt: date, updatedAt: date,
    });
  }
  /** What a window holds from the moment it opens: the calendar on screen and the plan's version. */
  const opened = (overrides: Partial<PlanLink> = {}): PlanLink => ({
    planId: PLAN, target: DECEMBER, expectedRevision: 0, calendar: { installments: installments(), residualEur: 500, sourceCashEur: 1000 }, ...overrides,
  });
  const register = (link: PlanLink, trade: Record<string, unknown> = {}) =>
    createAssetTransaction(
      OWNER,
      { assetId: 'asset-1', type: 'buy', date: new Date(2026, 11, 15), quantity: 1, pricePerUnit: 250, linkedCashAssetId: 'cash-1', ...trade } as never,
      { planLink: link } as never,
    );
  const plan = (id = PLAN) => docToAccumulationPlan(id, store.get(docKey('accumulationPlans', id))!);
  const december = (id = PLAN) => plan(id).installments[0].lines[0];
  const trades = () => [...store.keys()].filter((k) => k.startsWith('assetTransactions/'));
  const shown = (id: string) => [toShownTrade(docToAssetTransaction(id, store.get(docKey('assetTransactions', id))!))];
  const balance = () => store.get(docKey('assets', 'cash-1'))!.quantity;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 15, 12) });
    store.clear();
    mocks.counter.next = 0;
    seedMeta();
    seedAsset({ quantity: 0 });
    seedAccount(1000);
    seedPlan();
  });
  afterEach(() => vi.useRealTimers());

  it('case 16: two windows register the same 250 € line → one trade, one share, 250 € debited, the second refused', async () => {
    const results = await Promise.allSettled([register(opened()), register(opened())]);
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
    expect((results[1] as PromiseRejectedResult).reason.message).toBe('Il piano è cambiato, ricarica la pagina.');
    expect(trades()).toHaveLength(1);
    expect(store.get(docKey('assets', 'asset-1'))!.quantity).toBe(1);
    expect(balance()).toBe(750);
    const tradeId = trades()[0].split('/')[1];
    expect(december()).toMatchObject({ status: 'executed', transactionIds: [tradeId], executedQuantity: 1, executedAmountEur: 250 });
    expect(plan().revision).toBe(1);
    expect(store.get(trades()[0])!.planRef).toEqual({ planId: PLAN, ...DECEMBER });
  });

  it('the accounts hold less than when the window opened: nothing is written', async () => {
    seedAccount(900);
    await expect(register(opened())).rejects.toThrow(/meno soldi di prima/);
    expect(trades()).toHaveLength(0);
    expect(balance()).toBe(900);
    expect(december().status).toBe('planned');
  });

  it('a trade of another side, and a plan of another account, are refused whole', async () => {
    seedAsset({ quantity: 5, averageCost: 200 });
    seedTrade('t0');
    await expect(register(opened(), { type: 'sell' })).rejects.toThrow();
    seedPlan('other', { userId: 'someone-else' });
    await expect(register(opened({ planId: 'other' }))).rejects.toThrow(/Il piano è cambiato/);
    expect(trades()).toEqual(['assetTransactions/t0']);
    expect(balance()).toBe(1000);
  });

  it('confirming links the trade both ways, without a second trade or debit', async () => {
    seedTrade('t1');
    await confirmPlanTrades(OWNER, opened(), shown('t1'));
    expect(december()).toMatchObject({ status: 'executed', transactionIds: ['t1'], executedAmountEur: 250 });
    expect(store.get(docKey('assetTransactions', 't1'))!.planRef).toEqual({ planId: PLAN, ...DECEMBER });
    expect(trades()).toHaveLength(1);
    expect(balance()).toBe(1000);
  });

  it('case 24: the trade is deleted before Conferma → refused, the line still to do, the plan unchanged', async () => {
    seedTrade('t1');
    const seen = shown('t1');
    const before = JSON.stringify(store.get(docKey('accumulationPlans', PLAN)));
    store.delete(docKey('assetTransactions', 't1'));
    await expect(confirmPlanTrades(OWNER, opened(), seen)).rejects.toThrow('L’operazione è cambiata, ricarica la pagina.');
    expect(JSON.stringify(store.get(docKey('accumulationPlans', PLAN)))).toBe(before);
  });

  it('case 25: its price goes from 250 to 200 € → refused; after reloading it is confirmed for 200 €', async () => {
    seedTrade('t1');
    const seen = shown('t1');
    seedTrade('t1', 200);
    await expect(confirmPlanTrades(OWNER, opened(), seen)).rejects.toThrow(/L’operazione è cambiata/);
    expect(december().status).toBe('planned');
    await confirmPlanTrades(OWNER, opened(), shown('t1'));
    expect(december().executedAmountEur).toBe(200);
  });

  it('case 26: two lines, or two plans, confirm the same trade → the second is refused', async () => {
    seedTrade('t1');
    await confirmPlanTrades(OWNER, opened(), shown('t1'));
    const january = opened({ target: { kind: 'installment', index: 2, positionId: 'pA' }, expectedRevision: 1, calendar: { installments: [installments()[1]], residualEur: 500, sourceCashEur: 1000 } });
    await expect(confirmPlanTrades(OWNER, january, shown('t1'))).rejects.toThrow(/L’operazione è cambiata/);
    seedPlan('plan-2');
    await expect(confirmPlanTrades(OWNER, opened({ planId: 'plan-2' }), shown('t1'))).rejects.toThrow(/L’operazione è cambiata/);
    expect(december('plan-2').status).toBe('planned');
  });

  it('case 26 on a plan confirmed before the trades named it: its own lines are read', async () => {
    seedTrade('t1');
    const [first, second] = installments();
    seedPlan('plan-2', { status: 'completed', installments: [{ ...first, lines: [buyLine({ status: 'executed', transactionIds: ['t1'] })] }, second] });
    await expect(confirmPlanTrades(OWNER, opened(), shown('t1'))).rejects.toThrow(/L’operazione è cambiata/);
  });

  it('case 26 on the trade’s own side: it names another line, though no plan lists it', async () => {
    seedTrade('t1');
    store.get(docKey('assetTransactions', 't1'))!.planRef = { planId: 'plan-9', ...DECEMBER };
    await expect(confirmPlanTrades(OWNER, opened(), shown('t1'))).rejects.toThrow(/L’operazione è cambiata/);
    expect(december().status).toBe('planned');
  });

  it('«Scollega» reopens the line and leaves the trade in the ledger, free for another line', async () => {
    seedTrade('t1');
    await confirmPlanTrades(OWNER, opened(), shown('t1'));
    await unlinkPlanTrades(OWNER, { planId: PLAN, target: DECEMBER, expectedRevision: 1 });
    expect(december()).toEqual(buyLine());
    expect(plan().revision).toBe(2);
    expect(store.get(docKey('assetTransactions', 't1'))!.planRef).toBeUndefined();
    expect(trades()).toHaveLength(1);
  });
});
