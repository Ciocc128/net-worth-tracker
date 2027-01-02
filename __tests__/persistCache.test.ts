/**
 * The allowlist of the persisted queries: which keys reach IndexedDB, whose they are,
 * and that the demo account's never do. Pinned against `lib/query/queryKeys.ts` itself, so a key
 * that changes shape turns this red before a page reads a stale one.
 */
import { describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { persistQueryClientRestore, type PersistedClient } from '@tanstack/react-query-persist-client';
import {
  isPersistableQuery,
  isQueryPersistenceEnabled,
  PERSIST_CACHE_DB_NAME,
  PERSIST_CACHE_KEY,
  PERSIST_CACHE_MAX_AGE_MS,
  PERSIST_CACHE_STORE_NAME,
  PERSIST_CACHE_VERSION,
  PERSISTED_GC_TIME_MS,
  PERSISTED_QUERY_PREFIXES,
  resolvePersistedOwner,
} from '@/lib/constants/persistCache';
import { performanceKeyOf } from '@/lib/query/performanceQueries';
import { queryKeys } from '@/lib/query/queryKeys';
import { buildCacheKey, type PerformanceSetup } from '@/lib/services/performanceService';
import {
  PERSISTED_CACHE_DB_NAME,
  PERSISTED_CACHE_RECORD_KEY,
  PERSISTED_CACHE_STORE_NAME,
} from '../e2e/persistedCache';

vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));

const OWNER = 'owner-uid';
const DEMO = 'demo-uid';

describe('isPersistableQuery', () => {
  it('should persist every collection key of the allowlist, read through its hook', () => {
    const persisted = [
      queryKeys.assets.all(OWNER),
      queryKeys.snapshots.all(OWNER),
      queryKeys.expenses.all(OWNER),
      queryKeys.expenses.categories(OWNER),
      queryKeys.dashboard.overview(OWNER),
      queryKeys.settings.all(OWNER),
      queryKeys.pensionContributions.all(OWNER),
      queryKeys.assetTransactions.all(OWNER),
      queryKeys.assetTransactions.meta(OWNER),
      queryKeys.costCenters.all(OWNER),
      queryKeys.hallOfFame.all(OWNER),
      queryKeys.goals.all(OWNER),
      queryKeys.dividendReceipts.all(OWNER),
      queryKeys.performance.data(OWNER, 'v8-cache-key'),
      queryKeys.performance.yields(OWNER, 'ytd:2026-01-01T00:00:00.000Z:2026-10-04:9'),
      queryKeys.marketAnchors.all(OWNER),
    ];
    for (const key of persisted) expect(isPersistableQuery(key, DEMO), key.join('/')).toBe(true);
    expect(persisted).toHaveLength(PERSISTED_QUERY_PREFIXES.length);
  });

  it('should persist a longer key under a persisted prefix (a per-fund list, the mortgage instalments)', () => {
    expect(isPersistableQuery(queryKeys.pensionContributions.byAsset(OWNER, 'fund-1'), DEMO)).toBe(true);
    expect(isPersistableQuery([...queryKeys.assets.all(OWNER), 'mortgage-instalments', ['house']], DEMO)).toBe(true);
    expect(isPersistableQuery(queryKeys.snapshots.range(OWNER, 2024, 1, 2024, 12), DEMO)).toBe(true);
    // A window of the expenses and the collection's bounds: persisted with their prefix, never for the demo.
    expect(isPersistableQuery(queryKeys.expenses.range(OWNER, '2025-08-31T22:00:00.000Z', '2026-09-30T21:59:59.999Z'), DEMO)).toBe(true);
    expect(isPersistableQuery(queryKeys.expenses.bounds(OWNER), DEMO)).toBe(true);
    expect(isPersistableQuery(queryKeys.expenses.range(DEMO, '2025-08-31T22:00:00.000Z', '2026-09-30T21:59:59.999Z'), DEMO)).toBe(false);
  });

  it('should keep out the metrics computed on expenses nobody could vouch for (REN12a)', () => {
    const inputs = { snapshots: [], base: { options: {}, pensionEntryMonth: null, pensionFlows: [], portfolioFlows: [] }, riskFreeRate: 2, captureKey: 'k1' } as unknown as Parameters<typeof buildCacheKey>[0];
    const setup = { cacheKeyFor: (expenseFingerprint: string | null) => buildCacheKey({ ...inputs, expenseFingerprint }) } as unknown as PerformanceSetup;
    const keyOf = (fingerprint: string | null) => queryKeys.performance.data(OWNER, performanceKeyOf(setup, { fingerprint, capture: { year: 2026, month: 10, state: 'none', captureKey: 'k1' }, readAt: 123 }));

    // The real key, not a copy of its text: renaming the mark on one side only turns this red.
    expect(isPersistableQuery(keyOf(null), DEMO)).toBe(false);
    expect(isPersistableQuery(keyOf('1767225600000|12|abc'), DEMO)).toBe(true);
  });

  it('should keep the assistant, the benchmarks, the FX rates and the Esposizione out', () => {
    expect(isPersistableQuery(queryKeys.assistant.threads(OWNER), DEMO)).toBe(false);
    expect(isPersistableQuery(queryKeys.assistant.context(OWNER, 2026, 9), DEMO)).toBe(false);
    expect(isPersistableQuery(queryKeys.benchmarks.returns('sp500', '2026-01'), DEMO)).toBe(false);
    expect(isPersistableQuery(queryKeys.benchmarks.fxRates(), DEMO)).toBe(false);
    expect(isPersistableQuery(queryKeys.instrumentProfiles.byAssets(OWNER, ['asset-1']), DEMO)).toBe(false);
    expect(isPersistableQuery(queryKeys.portfolio.exposure(OWNER), DEMO)).toBe(false);
    expect(isPersistableQuery(queryKeys.budgetHistory.months(OWNER, ['2026-09']), DEMO)).toBe(false);
  });

  it('should NEVER persist the demo account, on any key of the allowlist', () => {
    expect(isPersistableQuery(queryKeys.expenses.all(DEMO), DEMO)).toBe(false);
    expect(isPersistableQuery(queryKeys.dashboard.overview(DEMO), DEMO)).toBe(false);
    expect(isPersistableQuery(queryKeys.settings.all(DEMO), DEMO)).toBe(false);
    expect(isPersistableQuery(queryKeys.performance.data(DEMO, 'v8-cache-key'), DEMO)).toBe(false);
    expect(isPersistableQuery(queryKeys.performance.yields(DEMO, 'ytd'), DEMO)).toBe(false);
    expect(isPersistableQuery(queryKeys.marketAnchors.all(DEMO), DEMO)).toBe(false);
  });

  it('should not persist a key with no owner (a hook mounted before the sign-in resolves)', () => {
    expect(isPersistableQuery(queryKeys.assets.all(''), DEMO)).toBe(false);
    expect(isPersistableQuery(['assets'], DEMO)).toBe(false);
    expect(isPersistableQuery(['dashboard', 'overview'], DEMO)).toBe(false);
  });

  it('should treat a key whose second segment is not a string as ownerless', () => {
    expect(isPersistableQuery(['assets', 42], DEMO)).toBe(false);
  });
});

describe('every key builder under a persisted prefix', () => {
  /**
   * The builders of `queryKeys` whose FIRST parameter is the owner's uid and whose key falls under
   * a persisted prefix. Declared by hand on purpose: a new builder under one of those prefixes turns
   * this red until someone has checked that its first argument really is the owner — the persister
   * reads that segment as the uid, and an asset id or a label there would slip past the demo guard.
   * Seen red both ways on 2026-09-30, this case alone: a builder keyed by an asset id
   * (`['assets', assetId]`, the dead `assets.byId` removed that day) fails the declaration; one with
   * the owner out of position (`['assets', 'range', uid]`) fails the position.
   */
  const OWNER_KEYED_BUILDERS = [
    'assetTransactions.all',
    'assetTransactions.byAsset',
    'assetTransactions.meta',
    'assets.all',
    'costCenters.all',
    'dashboard.overview',
    'dividendReceipts.all',
    'expenses.all',
    'expenses.bounds',
    'expenses.categories',
    'expenses.dividendIncomes',
    'expenses.fingerprint',
    'expenses.flows',
    'expenses.month',
    'expenses.range',
    'expenses.setAside',
    'expenses.yearIncome',
    'goals.all',
    'hallOfFame.all',
    'marketAnchors.all',
    'pensionContributions.all',
    'pensionContributions.byAsset',
    'performance.data',
    'performance.yields',
    'settings.all',
    'snapshots.all',
    'snapshots.range',
  ];

  type KeyBuilder = (...args: string[]) => readonly unknown[];

  it('should carry its first argument right after the prefix, and be declared as owner-keyed', () => {
    const underAPrefix: string[] = [];

    for (const [group, builders] of Object.entries(queryKeys)) {
      for (const [name, builder] of Object.entries(builders)) {
        // One distinct sentinel per position: the owner segment must be the FIRST argument.
        const key = (builder as unknown as KeyBuilder)('arg0', 'arg1', 'arg2', 'arg3', 'arg4');
        const owner = resolvePersistedOwner(key);
        if (owner === null) continue;
        expect(owner, `${group}.${name}`).toBe('arg0');
        underAPrefix.push(`${group}.${name}`);
      }
    }

    expect(underAPrefix.sort()).toEqual(OWNER_KEYED_BUILDERS);
  });
});

describe('payslips (doc/buste-paga/README.md § 10.2)', () => {
  it('never reach IndexedDB: their keys are not persistable', () => {
    expect(isPersistableQuery(queryKeys.payslips.all(OWNER), DEMO)).toBe(false);
    expect(isPersistableQuery(queryKeys.payslips.byYear(OWNER, 2026), DEMO)).toBe(false);
    expect(isPersistableQuery(queryKeys.payslips.byYear(OWNER, 'all'), DEMO)).toBe(false);
    expect(isPersistableQuery(queryKeys.payslipSettings.byUser(OWNER), DEMO)).toBe(false);
  });
});

describe('resolvePersistedOwner', () => {
  it('should read the owner right after the prefix, one or two segments long', () => {
    expect(resolvePersistedOwner(queryKeys.assets.all(OWNER))).toBe(OWNER);
    expect(resolvePersistedOwner(queryKeys.dashboard.overview(OWNER))).toBe(OWNER);
  });

  it('should answer null off the allowlist', () => {
    expect(resolvePersistedOwner(queryKeys.assistant.memory(OWNER))).toBeNull();
    expect(resolvePersistedOwner(['dashboard', OWNER])).toBeNull();
  });
});

describe('the version', () => {
  /** What a browser finds on disk: the metrics and the fingerprint of a store written under `buster`. */
  async function restore(buster: string) {
    const client = new QueryClient();
    const state = (data: unknown) => ({ data, dataUpdatedAt: Date.now(), status: 'success', fetchStatus: 'idle' });
    const entry = (queryKey: readonly unknown[], data: unknown) => ({ queryKey, queryHash: JSON.stringify(queryKey), state: state(data) });
    const persisted = {
      timestamp: Date.now(),
      buster,
      clientState: { mutations: [], queries: [entry(queryKeys.performance.data(OWNER, 'v11-fork-key'), { snapshotCount: 2 })] },
    } as unknown as PersistedClient;
    await persistQueryClientRestore({
      queryClient: client,
      persister: { persistClient: () => {}, restoreClient: () => persisted, removeClient: () => {} },
      maxAge: PERSIST_CACHE_MAX_AGE_MS,
      buster: PERSIST_CACHE_VERSION,
    });
    return client.getQueryCache().getAll().length;
  }

  it('REN12.2 — restores nothing of the store written before the figures carried the fingerprint of their expenses', async () => {
    expect(await restore(PERSIST_CACHE_VERSION)).toBe(1); // the anchor: this store would be read
    expect(await restore('2')).toBe(0);
  });
});

describe('the retention', () => {
  it('should keep a persisted query in memory at least as long as the persisted cache is valid', () => {
    // A shorter gcTime would drop an inactive query from the next save: «riaprire dopo un'ora» found nothing.
    expect(PERSISTED_GC_TIME_MS).toBeGreaterThanOrEqual(PERSIST_CACHE_MAX_AGE_MS);
  });
});

describe('the store the Playwright setups strip', () => {
  it('should be named the same on both sides — a spec cannot import lib/', () => {
    expect(PERSISTED_CACHE_DB_NAME).toBe(PERSIST_CACHE_DB_NAME);
    expect(PERSISTED_CACHE_STORE_NAME).toBe(PERSIST_CACHE_STORE_NAME);
    expect(PERSISTED_CACHE_RECORD_KEY).toBe(PERSIST_CACHE_KEY);
  });
});

describe('isQueryPersistenceEnabled', () => {
  it('should be on by default and off only on the literal "false"', () => {
    expect(isQueryPersistenceEnabled(undefined)).toBe(true);
    expect(isQueryPersistenceEnabled('true')).toBe(true);
    expect(isQueryPersistenceEnabled('false')).toBe(false);
  });
});
