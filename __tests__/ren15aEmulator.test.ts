/**
 * REN15a on a real Firestore (doc/rendimenti-review/ren15a.md § 5): the cases of `helpers/ren15aCases.ts`, plus what only a
 * real server can say — its conditional batches and its size limit. Skipped without the emulator (`scripts/checkRen11Emulator.sh`).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { Timestamp } from 'firebase-admin/firestore';

const { limit, client } = vi.hoisted(() => ({ limit: { bytes: 921_600 }, client: { db: undefined as unknown } }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase/config', () => ({ get db() { return client.db; }, auth: { currentUser: null } }));
// The requests that follow a write (rebuild, Panoramica) never leave: the offline device's do not either.
vi.mock('@/lib/utils/authFetch', () => ({ authenticatedFetch: async () => { throw new Error('offline'); } }));
vi.mock('@/lib/utils/expenseDays', async (original) => Object.defineProperty({ ...(await original<object>()) }, 'EXPENSE_DAYS_MAX_BYTES', { get: () => limit.bytes, enumerable: true }));

import { describeRen15aCases } from './helpers/ren15aCases';
import { italy as at, syntheticYear } from './helpers/expenseDaysSize';

const enabled = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
describeRen15aCases('ren15a-owner', limit, { skip: !enabled });

describe.skipIf(!enabled)('D-REN72 — the browser stamps a row with the time of arrival', () => {
  const OWNER = 'ren15a-device';
  let env: RulesTestEnvironment;
  beforeAll(async () => {
    const { initializeTestEnvironment } = await import('@firebase/rules-unit-testing');
    env = await initializeTestEnvironment({ projectId: process.env.GCLOUD_PROJECT || 'demo-net-worth' });
    client.db = env.authenticatedContext(OWNER).firestore();
    const { adminDb } = await import('@/lib/firebase/admin');
    await adminDb.collection('allowed-users').doc(OWNER).set({ allowedAt: Timestamp.now() });
  });
  afterAll(async () => {
    vi.useRealTimers();
    const { adminDb } = await import('@/lib/firebase/admin');
    const mine = await adminDb.collection('expenses').where('userId', '==', OWNER).get();
    await Promise.all(mine.docs.map((doc) => doc.ref.delete()));
    await adminDb.collection('allowed-users').doc(OWNER).delete();
    await env.cleanup();
  });

  it('a change stamped by a device ten days behind is a recent change', async () => {
    const { adminDb } = await import('@/lib/firebase/admin');
    const { createExpenseSettledOnDate, linkSeriesToCashAccount, updateExpense } = await import('@/lib/services/expenseService');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const real = Date.now();
    const device = new Date(real - 10 * 86_400_000);
    vi.useFakeTimers({ toFake: ['Date'], now: device });
    const stamps = async () => (await adminDb.collection('expenses').where('userId', '==', OWNER).get()).docs.map((doc) => (doc.data().updatedAt as Timestamp).toMillis());
    /** Every row stamped after `since`, by the server's clock and not the device's. */
    const arrivedAfter = async (since: number) => {
      const found = await stamps();
      expect(found).toHaveLength(2);
      expect(Math.min(...found)).toBeGreaterThanOrEqual(since);
    };
    const form = { type: 'fixed', categoryId: 'casa', amount: 50, currency: 'EUR', date: new Date(real + 30 * 86_400_000), isRecurring: true, recurringFrequency: 'monthly', recurringCount: 2, recurringDay: 5 } as const;
    // The emulator shares this machine's clock; a second of margin for its rounding.
    const { ids, parents } = await createExpenseSettledOnDate(OWNER, form as never, 'Casa', undefined, device);
    expect(parents[0].updatedAt).toEqual(parents[0].createdAt);
    await arrivedAfter(real - 1000);

    await new Promise((resolve) => setTimeout(resolve, 50));
    const first = Math.max(...(await stamps()));
    expect(await linkSeriesToCashAccount(OWNER, parents[0], 'A', device)).toBe(2);
    await arrivedAfter(first + 1);

    const second = Math.max(...(await stamps()));
    await new Promise((resolve) => setTimeout(resolve, 50));
    for (const id of ids) await updateExpense(id, { linkedCashAssetId: 'B' });
    await arrivedAfter(second + 1);
  });
});

describe.skipIf(!enabled)('the size limit on a real server', () => {
  afterAll(async () => {
    const { adminDb } = await import('@/lib/firebase/admin');
    for (const name of ['expense-totals', 'expense-days']) await adminDb.collection(name).doc('ren15a-size_2025').delete();
    await adminDb.terminate();
  });

  it('stores the largest year under the limit', async () => {
    const { adminDb } = await import('@/lib/firebase/admin');
    const { buildExpenseYearWrite, commitExpenseYear, missingExpenseYear, readExpenseYear } = await import('@/lib/server/expenseYearWrite');
    limit.bytes = 921_600;
    // The most rows whose document still fits.
    const state = missingExpenseYear(2025);
    const writeOf = (count: number) => buildExpenseYearWrite('ren15a-size', state, 'all', syntheticYear(count), at('2026-01-02T19:00:00'));
    let write = writeOf(7_600);
    for (let count = 7_600; write.days!.oversize; count -= 50) write = writeOf(count - 50);
    expect(write.daysBytes).toBeGreaterThan(880_000);
    await commitExpenseYear(adminDb, 'ren15a-size', state, write);
    expect((await readExpenseYear(adminDb, 'ren15a-size', 2025)).days).toEqual(write.days);
  }, 60_000);
});
