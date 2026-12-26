/**
 * REN15a on a real Firestore (doc/rendimenti-review/ren15a.md § 5): the cases of `helpers/ren15aCases.ts`, plus what only a
 * real server can say — its conditional batches and its size limit. Skipped without the emulator (`scripts/checkRen11Emulator.sh`).
 */
import { afterAll, describe, expect, it, vi } from 'vitest';

const { limit } = vi.hoisted(() => ({ limit: { bytes: 921_600 } }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase/config', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('@/lib/utils/expenseDays', async (original) => Object.defineProperty({ ...(await original<object>()) }, 'EXPENSE_DAYS_MAX_BYTES', { get: () => limit.bytes, enumerable: true }));

import { describeRen15aCases } from './helpers/ren15aCases';
import { italy as at, syntheticYear } from './helpers/expenseDaysSize';

const enabled = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
describeRen15aCases('ren15a-owner', limit, { skip: !enabled });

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
