/**
 * The state the two ledger windows (Movimenti and the trade editor) are allowed to show, and which
 * instrument they are about (FIX Movimenti, doc/rendimenti-review/fix-movimenti.md § 3 and § 4).
 *
 * THE PROPERTY: figures and trade actions are available only when BOTH reads — the owner's assets and
 * the instrument's trades — have settled successfully and no trade write is running. Held here against
 * two real `QueryObserver`s with controlled promises, in both completion orders: a test cannot choose
 * the order of two Firestore reads in a browser.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MutationObserver, onlineManager, QueryClient, QueryObserver } from '@tanstack/react-query';

const { useIsMutatingMock } = vi.hoisted(() => ({ useIsMutatingMock: vi.fn(() => 0) }));

// The hooks are read, not rendered: each one hands back the options it was given.
vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-query')>()),
  useMutation: (options: unknown) => options,
  useQueryClient: () => ({}),
  useIsMutating: useIsMutatingMock,
}));
vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));

import {
  useCreateAssetTransaction,
  useDeleteAssetTransaction,
  usePendingTradeWrites,
  useUpdateAssetTransaction,
} from '@/lib/hooks/useAssetTransactions';
import { queryKeys } from '@/lib/query/queryKeys';
import { isSellAllOutdated, resolveLedgerViewState, resolveSelectedInstrument, type ReadStatus } from '@/lib/utils/ledgerViewState';

const OWNER = 'u1';

const read = (overrides: Partial<ReadStatus> = {}): ReadStatus => ({
  isSuccess: true,
  isError: false,
  fetchStatus: 'idle',
  ...overrides,
});

const resolve = (assets: ReadStatus, ledger: ReadStatus, pendingWrites = 0, tradeCount = 1) =>
  resolveLedgerViewState({ assets, ledger, isInstrumentHeld: true, pendingWrites, tradeCount });

describe('resolveLedgerViewState', () => {
  it('should show and allow everything only when both reads settled', () => {
    expect(resolve(read(), read())).toEqual({ read: 'ready', canWrite: true, isEmpty: false });
  });

  it.each([
    ['fetching', read({ fetchStatus: 'fetching' })],
    ['paused', read({ fetchStatus: 'paused' })],
    ['never read (disabled)', read({ isSuccess: false })],
    ['failed and being read again', read({ isError: true, isSuccess: false, fetchStatus: 'fetching' })],
  ])('should wait while either read is %s', (_, unsettled) => {
    const waiting = { read: 'loading', canWrite: false, isEmpty: false };
    expect(resolve(unsettled, read())).toEqual(waiting);
    expect(resolve(read(), unsettled)).toEqual(waiting);
  });

  it('should call the read unreadable when either failed and nothing is in flight', () => {
    const failed = read({ isError: true, isSuccess: false });
    const unreadable = { read: 'unreadable', canWrite: false, isEmpty: false };
    expect(resolve(failed, read())).toEqual(unreadable);
    expect(resolve(read(), failed)).toEqual(unreadable);
  });

  it.each(['fetching', 'paused'] as const)('should report a settled ledger failure while the assets read is %s', (fetchStatus) => {
    const failed = read({ isError: true, isSuccess: false });
    expect(resolve(read({ fetchStatus }), failed)).toEqual({ read: 'unreadable', canWrite: false, isEmpty: false });
  });

  it('should keep the actions locked while a trade is being written', () => {
    expect(resolve(read(), read(), 1)).toEqual({ read: 'ready', canWrite: false, isEmpty: false });
  });

  it('should say «no trades» only after a successful read', () => {
    expect(resolve(read(), read(), 0, 0).isEmpty).toBe(true);
    expect(resolve(read(), read({ fetchStatus: 'fetching' }), 0, 0).isEmpty).toBe(false);
    expect(resolve(read(), read({ isError: true, isSuccess: false }), 0, 0).isEmpty).toBe(false);
  });
});

describe('isSellAllOutdated', () => {
  const pressed = { type: 'sell', sellAllQuantity: 10, heldQuantity: 10 };

  it('should accept the number the shortcut wrote while it is still the whole position', () => {
    expect(isSellAllOutdated(pressed)).toBe(false);
  });

  it.each([12, 8, 0])('should refuse it once the holding is %s', (heldQuantity) => {
    expect(isSellAllOutdated({ ...pressed, heldQuantity })).toBe(true);
  });

  it('should leave a quantity typed by hand, and another type of trade, alone', () => {
    expect(isSellAllOutdated({ ...pressed, sellAllQuantity: null, heldQuantity: 12 })).toBe(false);
    expect(isSellAllOutdated({ ...pressed, type: 'buy', heldQuantity: 12 })).toBe(false);
  });
});

describe('resolveSelectedInstrument', () => {
  const fund = { id: 'fund', quantity: 15 };
  const selection = { ownerId: OWNER, assetId: 'fund' };
  const assetsById = new Map([['fund', fund]]);

  it('should hand back the live object, not the one that was selected', () => {
    const refetched = { id: 'fund', quantity: 9 };
    expect(resolveSelectedInstrument({ selection, ownerId: OWNER, assetsById, assetsRead: true }).asset).toBe(fund);
    expect(resolveSelectedInstrument({ selection, ownerId: OWNER, assetsById: new Map([['fund', refetched]]), assetsRead: true }).asset).toBe(refetched);
  });

  it('should keep a position that holds zero units', () => {
    const closed = { id: 'fund', quantity: 0 };
    expect(resolveSelectedInstrument({ selection, ownerId: OWNER, assetsById: new Map([['fund', closed]]), assetsRead: true })).toEqual({ asset: closed, isGone: false });
  });

  it('should drop a selection of another account', () => {
    expect(resolveSelectedInstrument({ selection, ownerId: 'u2', assetsById, assetsRead: true })).toEqual({ asset: null, isGone: true });
  });

  it('should drop an instrument a successful read no longer holds, not one still being read', () => {
    const gone = { selection, ownerId: OWNER, assetsById: new Map<string, typeof fund>() };
    expect(resolveSelectedInstrument({ ...gone, assetsRead: true })).toEqual({ asset: null, isGone: true });
    expect(resolveSelectedInstrument({ ...gone, assetsRead: false })).toEqual({ asset: null, isGone: false });
  });

  it('should have nothing to drop without a selection', () => {
    expect(resolveSelectedInstrument({ selection: null, ownerId: OWNER, assetsById, assetsRead: true })).toEqual({ asset: null, isGone: false });
  });
});

/** A read the test answers by hand. */
function controlled<T>() {
  const calls: { resolve: (value: T) => void; reject: (error: Error) => void }[] = [];
  const queryFn = () => new Promise<T>((resolve, reject) => calls.push({ resolve, reject }));
  return { queryFn, calls, last: () => calls[calls.length - 1] };
}

describe('the two reads behind a ledger window', () => {
  type Holding = { quantity: number };
  type Trade = { price: number };

  let client: QueryClient;
  let unsubscribes: Array<() => void>;

  beforeEach(() => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    unsubscribes = [];
  });

  afterEach(() => {
    for (const unsubscribe of unsubscribes) unsubscribe();
    onlineManager.setOnline(true);
    client.clear();
  });

  function mount() {
    const assetsRead = controlled<Holding>();
    const ledgerRead = controlled<Trade[]>();
    const assets = new QueryObserver(client, { queryKey: queryKeys.assets.all(OWNER), queryFn: assetsRead.queryFn });
    const ledger = new QueryObserver(client, { queryKey: queryKeys.assetTransactions.byAsset(OWNER, 'fund'), queryFn: ledgerRead.queryFn });
    unsubscribes.push(assets.subscribe(() => {}), ledger.subscribe(() => {}));
    const pendingWrites = () => client.isMutating({ mutationKey: queryKeys.assetTransactions.all(OWNER) });
    const view = () => {
      const trades = ledger.getCurrentResult().data ?? [];
      return resolveLedgerViewState({ assets: assets.getCurrentResult(), ledger: ledger.getCurrentResult(), isInstrumentHeld: true, pendingWrites: pendingWrites(), tradeCount: trades.length });
    };
    const settled = (observer: typeof assets | typeof ledger) => vi.waitFor(() => expect(observer.getCurrentResult().fetchStatus).toBe('idle'));
    return { assets, ledger, assetsRead, ledgerRead, view, settled, pendingWrites };
  }

  /** Both reads answered once: the window as it is when a trade is about to be saved. */
  async function mountRead() {
    const window = mount();
    window.assetsRead.last().resolve({ quantity: 10 });
    window.ledgerRead.last().resolve([{ price: 100 }]);
    await window.settled(window.assets);
    await window.settled(window.ledger);
    expect(window.view().read).toBe('ready');
    return window;
  }

  /** What the mutations' `onSuccess` does. */
  function invalidate() {
    void client.invalidateQueries({ queryKey: queryKeys.assetTransactions.all(OWNER) });
    void client.invalidateQueries({ queryKey: queryKeys.assets.all(OWNER) });
  }

  const waiting = { read: 'loading', canWrite: false, isEmpty: false };
  const ready = { read: 'ready', canWrite: true, isEmpty: false };

  it('should wait for the ledger when the assets come first', async () => {
    const window = await mountRead();
    invalidate();
    expect(window.view()).toEqual(waiting);

    window.assetsRead.last().resolve({ quantity: 15 });
    await window.settled(window.assets);
    expect(window.view()).toEqual(waiting);

    window.ledgerRead.last().resolve([{ price: 100 }, { price: 110 }]);
    await window.settled(window.ledger);
    expect(window.view()).toEqual(ready);
  });

  it('should wait for the assets when the ledger comes first', async () => {
    const window = await mountRead();
    invalidate();

    window.ledgerRead.last().resolve([{ price: 100 }, { price: 110 }]);
    await window.settled(window.ledger);
    // The new ledger against the old holding of 10 is the defect: nothing may be read from it.
    expect(window.assets.getCurrentResult().data).toEqual({ quantity: 10 });
    expect(window.view()).toEqual(waiting);

    window.assetsRead.last().resolve({ quantity: 15 });
    await window.settled(window.assets);
    expect(window.view()).toEqual(ready);
  });

  it('should still wait when the quantity did not change (a price edit)', async () => {
    const window = await mountRead();
    invalidate();

    window.assetsRead.last().resolve({ quantity: 10 });
    await window.settled(window.assets);
    expect(window.view()).toEqual(waiting);

    window.ledgerRead.last().resolve([{ price: 90 }]);
    await window.settled(window.ledger);
    expect(window.view()).toEqual(ready);
  });

  it('should wait while the reads are paused offline, cached data or not', async () => {
    const window = await mountRead();
    onlineManager.setOnline(false);
    invalidate();

    expect(window.assets.getCurrentResult().fetchStatus).toBe('paused');
    expect(window.ledger.getCurrentResult().fetchStatus).toBe('paused');
    expect(window.view()).toEqual(waiting);
  });

  it('should be unreadable after a first read that fails, never empty, and recover by reading again', async () => {
    const window = mount();
    window.assetsRead.last().resolve({ quantity: 10 });
    window.ledgerRead.last().reject(new Error('denied'));
    await window.settled(window.assets);
    await window.settled(window.ledger);
    expect(window.view()).toEqual({ read: 'unreadable', canWrite: false, isEmpty: false });

    // «Riprova».
    void window.ledger.refetch();
    expect(window.view()).toEqual(waiting);
    window.ledgerRead.last().resolve([]);
    await window.settled(window.ledger);
    expect(window.view()).toEqual({ read: 'ready', canWrite: true, isEmpty: true });
  });

  it('should be unreadable after a re-read that fails, although the old trades are cached', async () => {
    const window = await mountRead();
    invalidate();
    window.assetsRead.last().resolve({ quantity: 15 });
    window.ledgerRead.last().reject(new Error('denied'));
    await window.settled(window.assets);
    await window.settled(window.ledger);
    expect(window.ledger.getCurrentResult().data).toEqual([{ price: 100 }]);
    expect(window.view()).toEqual({ read: 'unreadable', canWrite: false, isEmpty: false });

    void window.ledger.refetch();
    expect(window.view()).toEqual(waiting);
    window.ledgerRead.last().resolve([{ price: 100 }, { price: 110 }]);
    await window.settled(window.ledger);
    expect(window.view()).toEqual(ready);
  });

  it('should show a failed re-read of the trades while the assets are still being read', async () => {
    const window = await mountRead();
    invalidate();
    window.ledgerRead.last().reject(new Error('denied'));
    await window.settled(window.ledger);
    expect(window.assets.getCurrentResult().fetchStatus).toBe('fetching');
    expect(window.view()).toEqual({ read: 'unreadable', canWrite: false, isEmpty: false });
  });

  it.each(['assets', 'ledger'] as const)('should stay locked from a saved write until both re-reads land, %s first', async (first) => {
    const window = await mountRead();
    const write = controlled<void>();
    const mutation = new MutationObserver(client, { mutationKey: queryKeys.assetTransactions.all(OWNER), mutationFn: write.queryFn, onSuccess: invalidate });
    const saving = mutation.mutate(undefined);
    await vi.waitFor(() => expect(write.calls).toHaveLength(1));
    write.last().resolve();
    await saving;
    // The write is over and no longer counted: the re-reads it started must already hold the lock.
    expect(window.pendingWrites()).toBe(0);
    expect(window.view()).toEqual(waiting);

    const answer = {
      assets: async () => {
        window.assetsRead.last().resolve({ quantity: 15 });
        await window.settled(window.assets);
      },
      ledger: async () => {
        window.ledgerRead.last().resolve([{ price: 100 }, { price: 110 }]);
        await window.settled(window.ledger);
      },
    };
    await answer[first]();
    expect(window.view()).toEqual(waiting);
    await answer[first === 'assets' ? 'ledger' : 'assets']();
    expect(window.view()).toEqual(ready);
  });

  it('should lock the actions while a write runs and give them back, with the same data, when it is rejected', async () => {
    const window = await mountRead();
    const write = controlled<void>();
    const onSuccess = vi.fn(invalidate);
    const mutation = new MutationObserver(client, { mutationKey: queryKeys.assetTransactions.all(OWNER), mutationFn: write.queryFn, onSuccess });

    const saving = mutation.mutate(undefined).catch((error: Error) => error.message);
    await vi.waitFor(() => expect(write.calls).toHaveLength(1));
    expect(window.view()).toEqual({ read: 'ready', canWrite: false, isEmpty: false });

    write.last().reject(new Error('refused'));
    expect(await saving).toBe('refused');
    expect(onSuccess).not.toHaveBeenCalled();
    expect(window.pendingWrites()).toBe(0);
    expect(window.ledger.getCurrentResult().data).toEqual([{ price: 100 }]);
    expect(window.view()).toEqual(ready);
    // Nothing was read again.
    expect(window.ledgerRead.calls).toHaveLength(1);
  });
});

describe('the key the pending writes are counted by', () => {
  it('should be carried by all three trade mutations of the account', () => {
    const key = queryKeys.assetTransactions.all(OWNER);
    // `useMutation` is mocked to return its options.
    const mutations: unknown[] = [useCreateAssetTransaction(OWNER), useUpdateAssetTransaction(OWNER), useDeleteAssetTransaction(OWNER)];
    expect(mutations.map((m) => (m as { mutationKey: unknown }).mutationKey)).toEqual([key, key, key]);

    usePendingTradeWrites(OWNER);
    expect(useIsMutatingMock).toHaveBeenLastCalledWith({ mutationKey: key });
  });
});
