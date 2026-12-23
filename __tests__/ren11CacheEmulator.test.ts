import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { RulesTestContext, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { Timestamp } from 'firebase-admin/firestore';
import { readFileSync, writeFileSync } from 'node:fs';
import { dehydrate, hydrate, QueryClient } from '@tanstack/react-query';
import { deserializeFromPersist, serializeForPersist } from '@/lib/utils/queryPersistence';
import { PERSIST_CACHE_VERSION } from '@/lib/constants/persistCache';
import type { PerformanceData } from '@/types/performance';
import type { PerformanceInputs } from '@/lib/services/performanceService';
import type { MonthlySnapshot } from '@/types/assets';

// A single emulator hosts the three independent processes (Rome writes, UTC and New York read).
// The browser persister's exact codec is exercised between processes, along with Query hydration.
const stage = process.env.REN11_CACHE_STAGE;
const artifact = process.env.REN11_CACHE_ARTIFACT;
const enabled = Boolean(process.env.FIRESTORE_EMULATOR_HOST && stage && artifact);
const OWNER = 'ren11-cache-owner';
const NOW = new Date('2025-12-31T22:59:59.999Z');
const NEW_YEAR = new Date('2025-12-31T23:00:00Z');
const { client } = vi.hoisted(() => ({ client: { db: undefined as ReturnType<RulesTestContext['firestore']> | undefined } }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase/config', () => ({ get db() { return client.db; }, auth: { currentUser: null } }));

const snapshots = [
  { year: 2025, month: 7, totalNetWorth: 1000 },
  { year: 2025, month: 8, totalNetWorth: 1200 },
  { year: 2025, month: 11, totalNetWorth: 1200 },
] as MonthlySnapshot[];
const inputs: PerformanceInputs = { snapshots, settings: null, assets: [], contributions: [], trades: [], dividends: [] };
let env: RulesTestEnvironment;
let admin: typeof import('@/lib/firebase/admin').adminDb;

function checkAugust(data: PerformanceData) {
  // 1200 − 1000 − 200 = 0 and no movement through November. A lost row gives +20%.
  expect(data.allTime.cashFlows).toHaveLength(1);
  expect(data.allTime.cashFlows[0]).toMatchObject({ month: '2025-08', netCashFlow: 200 });
  expect(data.allTime.numberOfMonths).toBe(4);
  expect(data.allTime.roi).toBeCloseTo(0);
  expect(data.ytd.timeWeightedReturn).toBeCloseTo(0);
}

describe.skipIf(!enabled)('REN11 C8/C9 cross-process performance cache', () => {
  beforeAll(async () => {
    const { initializeTestEnvironment } = await import('@firebase/rules-unit-testing');
    env = await initializeTestEnvironment({ projectId: process.env.GCLOUD_PROJECT || 'demo-net-worth' });
    client.db = env.authenticatedContext(OWNER).firestore();
    admin = (await import('@/lib/firebase/admin')).adminDb;
  });
  afterAll(async () => {
    if (!admin) return;
    if (stage === 'last-read') {
      await Promise.all(['allowed-users', 'performance-cache', 'expenses'].map(collection => admin.collection(collection).doc(OWNER).delete()));
    }
    await env.cleanup();
    await admin.terminate();
  });

  it('writes and restores August by key through Firestore and the persisted query codec', async () => {
    const { getAllPerformanceData, prepareMonthlyReturnsHeatmap, resolvePerformanceSetup } = await import('@/lib/services/performanceService');
    const { queryKeys } = await import('@/lib/query/queryKeys');
    const setup = resolvePerformanceSetup(inputs, NOW);
    const key = queryKeys.performance.data(OWNER, setup.cacheKey);
    const cache = admin.collection('performance-cache').doc(OWNER);
    const expense = admin.collection('expenses').doc(OWNER);
    const queryClient = new QueryClient();
    try {
      if (stage === 'write') {
        expect(process.env.TZ).toBe('Europe/Rome');
        await admin.collection('allowed-users').doc(OWNER).set({ allowedAt: Timestamp.now() });
        const date = Timestamp.fromDate(new Date('2025-07-31T22:00:00Z'));
        await expense.set({ userId: OWNER, date, createdAt: date, updatedAt: date, amount: 200, type: 'income', categoryId: 'income', categoryName: 'Test' });
        // Pre-REN11 entry must be ignored, even though its age is within TTL.
        await cache.set({ userId: OWNER, cacheKey: 'v10-fork-old', cachedAt: Timestamp.now(), data: {} });
        const cold = await getAllPerformanceData(OWNER, false, inputs, NOW);
        checkAugust(cold);
        await vi.waitFor(async () => expect((await cache.get()).data()?.cacheKey).toBe(setup.cacheKey), { timeout: 5000 });
        queryClient.setQueryData(key, cold);
        writeFileSync(artifact!, serializeForPersist({ timestamp: Date.now(), buster: PERSIST_CACHE_VERSION, clientState: dehydrate(queryClient) }));
        // Remove the input: a warm read must still return the stored figures, while a forced read recomputes.
        await expense.delete();
      } else {
        expect(['UTC', 'America/New_York']).toContain(process.env.TZ);
        const warm = await getAllPerformanceData(OWNER, false, inputs, NOW);
        checkAugust(warm);
        const persisted = deserializeFromPersist<{ buster: string; clientState: ReturnType<typeof dehydrate> }>(readFileSync(artifact!, 'utf8'));
        expect(persisted.buster).toBe(PERSIST_CACHE_VERSION);
        hydrate(queryClient, persisted.clientState);
        const restored = queryClient.getQueryData<PerformanceData>(key)!;
        checkAugust(restored);
        for (const data of [warm, restored]) {
          expect(data.allTime.startDate).toBeInstanceOf(Date);
          const heatmap = prepareMonthlyReturnsHeatmap(snapshots, data.allTime.cashFlows);
          expect(heatmap[0].months.find(m => m.month === 8)?.return).toBeCloseTo(0);
        }
        if (stage === 'last-read') {
          const next = await getAllPerformanceData(OWNER, false, inputs, NEW_YEAR);
          expect(next.ytd).toMatchObject({ nominalPeriodStart: { year: 2026, month: 1 }, startMonth: null, endMonth: null, numberOfMonths: 0, hasInsufficientData: true });
          expect(resolvePerformanceSetup(inputs, NEW_YEAR).cacheKey).not.toBe(setup.cacheKey);
          // Forced recalculation sees the removed deposit: (1200 − 1000) / 1000 = +20% ROI.
          const forced = await getAllPerformanceData(OWNER, true, inputs, NEW_YEAR);
          expect(forced.allTime.roi).toBeCloseTo(20);
          await vi.waitFor(async () => expect((await cache.get()).data()?.cacheKey).toBe(resolvePerformanceSetup(inputs, NEW_YEAR).cacheKey), { timeout: 5000 });
        }
      }
    } finally {
      queryClient.clear();
    }
  }, 30_000);
});
