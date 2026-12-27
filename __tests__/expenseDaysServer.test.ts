/**
 * REN15a's writers, reader and nightly repair on the fake Admin SDK (doc/rendimenti-review/ren15a.md § 5–6): the cases shared
 * with the emulator, then the ones about budget, time and counts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Timestamp } from 'firebase-admin/firestore';

const { limit } = vi.hoisted(() => ({ limit: { bytes: 921_600 } }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase/config', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('@/lib/firebase/admin', async () => (await import('./helpers/adminFake')).adminModule);
vi.mock('@/lib/utils/expenseDays', async (original) => Object.defineProperty({ ...(await original<object>()) }, 'EXPENSE_DAYS_MAX_BYTES', { get: () => limit.bytes, enumerable: true }));

import { adminDb, fake } from './helpers/adminFake';
import { TODAY, describeRen15aCases, italy } from './helpers/ren15aCases';
import { rebuildAllExpenseTotals, verifyExpenseTotals } from '@/lib/server/expenseTotals';
import { rebuildAllExpenseTotalsIn } from '@/lib/server/expenseTotalsRebuildAll';
import { ExpenseYearConflict, againOnConflict } from '@/lib/server/expenseYearWrite';
import { repairExpenseDays, type RepairAccount } from '@/lib/server/expenseDaysRepair';
import type { ExpenseDaysYear } from '@/types/expenseTotals';
import type { Firestore } from 'firebase-admin/firestore';

describeRen15aCases('owner', limit);

const pad = (n: number) => String(n).padStart(2, '0');
let n = 0;
/** `count` rows of −1 in one month, saved on their date. */
function storeMonth(uid: string, year: number, month: number, count: number, fields: Record<string, unknown> = {}) {
  for (let i = 0; i < count; i++) {
    const at = Timestamp.fromDate(italy(`${year}-${pad(month)}-${pad(1 + (i % 28))}T12:00:00`));
    fake.set(`expenses/${uid}-${++n}`, { userId: uid, type: 'variable', categoryId: 'spesa', categoryName: 'Spesa', amount: -1, currency: 'EUR', linkedCashAssetId: 'A', date: at, createdAt: at, updatedAt: at, ...fields });
  }
}
const accountOf = async (uid: string, at: Date): Promise<RepairAccount> => {
  const { known, historicalRows } = await verifyExpenseTotals(uid, at);
  return { userId: uid, known, historicalRows };
};
const checkedAt = (uid: string, at: Date) => fake.set(`expense-totals-meta/${uid}`, { userId: uid, lastVerifiedAt: Timestamp.fromDate(at) });
const daysOf = (uid: string, year: number) => fake.get(`expense-days/${uid}_${year}`) as unknown as ExpenseDaysYear | undefined;
const expenseReads = () => fake.reads.filter((path) => path.startsWith('expenses/')).length;
const evening = (day: number) => italy(`2025-05-${day}T19:00:00`);

beforeEach(() => {
  fake.reset();
  limit.bytes = 921_600;
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('the nightly budget (D-REN69)', () => {
  it('T19c — ten years of 300 rows a month in four nights, newest first, nothing twice', async () => {
    for (let year = 2015; year <= 2024; year++) for (let month = 1; month <= 12; month++) storeMonth('u', year, month, 300);
    await rebuildAllExpenseTotals('u', evening(19));
    for (let year = 2015; year <= 2024; year++) fake.docs.delete(`expense-days/u_${year}`);
    checkedAt('u', evening(19));
    const nights: number[] = [];
    const built = () => Array.from({ length: 10 }, (_, i) => Object.keys(daysOf('u', 2015 + i)?.months ?? {}).length);
    const after: number[][] = [];
    for (let day = 20; day <= 24; day++) {
      const account = await accountOf('u', evening(day));
      fake.clearLog();
      const report = await repairExpenseDays([account], { startedAt: evening(day), clock: () => evening(day).getTime() });
      expect(report.rowsRead).toBe(expenseReads());
      expect(report.rowsPlanned).toBe(report.rowsRead);
      nights.push(report.rowsRead);
      after.push(built());
    }
    expect(nights).toEqual([9900, 9900, 9900, 6300, 0]);
    // 33 months: 2024, 2023 and nine of 2022
    expect(after[0]).toEqual([0, 0, 0, 0, 0, 0, 0, 9, 12, 12]);
    expect(Object.keys(daysOf('u', 2022)!.months)).toHaveLength(12);
    expect(after[3]).toEqual(Array(10).fill(12));
  }, 60_000);

  it('T19e — the months never rebuilt after closing share the same budget between two accounts', async () => {
    // 20 months each, October 2023 – May 2025 excluded: 2023-08 … 2025-03
    for (const uid of ['a', 'b']) {
      for (let i = 0; i < 20; i++) storeMonth(uid, 2023 + Math.floor((7 + i) / 12), ((7 + i) % 12) + 1, 300);
      await rebuildAllExpenseTotals(uid, evening(19));
      for (const year of [2023, 2024, 2025]) {
        const doc = fake.get(`expense-totals/${uid}_${year}`) as { months: Record<string, Record<string, unknown>> };
        const stale = (month: string) => Timestamp.fromDate(italy(`${year}-${month}-20T19:00:00`));
        const months = Object.fromEntries(Object.entries(doc.months).map(([month, entry]) => [month, (entry.rowCount as number) > 0 ? { ...entry, builtAt: stale(month) } : entry]));
        fake.set(`expense-totals/${uid}_${year}`, { ...doc, months });
      }
      checkedAt(uid, evening(19));
    }
    const nightly: number[] = [];
    for (let day = 20; day <= 22; day++) {
      const accounts = [await accountOf('a', evening(day)), await accountOf('b', evening(day))];
      const report = await repairExpenseDays(accounts, { startedAt: evening(day), clock: () => evening(day).getTime() });
      nightly.push(report.months);
    }
    expect(nightly).toEqual([33, 7, 0]);
  }, 60_000);

  it('takes from the budget the rows of the missing years the check has just built', async () => {
    storeMonth('u', 2023, 6, 10);
    storeMonth('u', 2024, 6, 10);
    await rebuildAllExpenseTotals('u', evening(19));
    fake.docs.delete('expense-days/u_2024');
    fake.docs.delete('expense-totals/u_2023');
    const account = await accountOf('u', evening(20));
    expect(account.historicalRows).toBe(10);
    const run = (budget: number) => repairExpenseDays([account], { startedAt: evening(20), budget, clock: () => evening(20).getTime() });
    expect(await run(19)).toMatchObject({ months: 0, left: 1 });
    expect(await run(20)).toMatchObject({ months: 1, left: 0 });
  });

  it('takes from it the running year too, when the check builds it whole', async () => {
    storeMonth('u', 2025, 5, 10);
    storeMonth('u', 2024, 6, 10);
    await rebuildAllExpenseTotals('u', evening(19));
    checkedAt('u', evening(19));
    fake.docs.delete('expense-days/u_2024');
    // The running month alone is not historical work.
    expect((await accountOf('u', evening(19))).historicalRows).toBe(0);
    fake.docs.delete('expense-totals/u_2025');
    const account = await accountOf('u', evening(20));
    expect(account.historicalRows).toBe(10);
    const run = (budget: number) => repairExpenseDays([account], { startedAt: evening(20), budget, clock: () => evening(20).getTime() });
    expect(await run(19)).toMatchObject({ months: 0, left: 1 });
    expect(await run(20)).toMatchObject({ months: 1, left: 0 });
  });

  it('T19f — a month larger than the budget waits its turn, then is done alone', async () => {
    storeMonth('u', 2024, 6, 5);
    storeMonth('u', 2024, 5, 30);
    storeMonth('u', 2024, 4, 5);
    await rebuildAllExpenseTotals('u', evening(19));
    fake.docs.delete('expense-days/u_2024');
    const months: string[][] = [];
    for (let day = 20; day <= 22; day++) {
      const account = await accountOf('u', evening(day));
      await repairExpenseDays([account], { startedAt: evening(day), budget: 20, clock: () => evening(day).getTime() });
      months.push(Object.keys(daysOf('u', 2024)!.months).sort());
    }
    expect(months).toEqual([['06'], ['05', '06'], ['04', '05', '06']]);
  });
});

describe('the time left (T19f)', () => {
  /** Two years to repair, the newest first. */
  async function twoYears() {
    storeMonth('u', 2023, 6, 5);
    storeMonth('u', 2024, 6, 5);
    await rebuildAllExpenseTotals('u', evening(19));
    fake.docs.delete('expense-days/u_2023');
    fake.docs.delete('expense-days/u_2024');
    return accountOf('u', evening(20));
  }
  /** `during` runs inside the next reading of the rows. */
  function whileReading(during: () => unknown) {
    const real = adminDb.collection;
    vi.spyOn(adminDb, 'collection').mockImplementation(((name: string) => {
      if (name === 'expenses') return { where: () => ({ where: () => ({ where: () => ({ get: async () => { await during(); return { docs: [] }; } }) }) }) };
      return real(name);
    }) as typeof adminDb.collection);
  }

  it('starts no year after 180 seconds', async () => {
    const account = await twoYears();
    const at = (seconds: number) => () => evening(20).getTime() + seconds * 1000;
    expect(await repairExpenseDays([account], { startedAt: evening(20), clock: at(180) })).toMatchObject({ months: 0, rowsRead: 0, left: 2 });
    expect(await repairExpenseDays([account], { startedAt: evening(20), clock: at(179) })).toMatchObject({ months: 2, left: 0 });
  });

  it('the clock reaches 260 seconds while a year is being read: nothing written', async () => {
    const account = await twoYears();
    let seconds = 100;
    whileReading(() => (seconds = 260));
    const report = await repairExpenseDays([account], { startedAt: evening(20), clock: () => evening(20).getTime() + seconds * 1000 });
    expect(report).toMatchObject({ months: 0, errors: 0, left: 2 });
    expect(daysOf('u', 2024)).toBeUndefined();
  });

  it('a reading that never ends does not hold the phase, and writes nothing when it does end', async () => {
    const account = await twoYears();
    vi.useFakeTimers();
    let release = () => {};
    whileReading(() => new Promise<void>((resolve) => (release = resolve)));
    const phase = repairExpenseDays([account], { startedAt: evening(20), clock: () => evening(20).getTime() + 100_000 });
    await vi.advanceTimersByTimeAsync(160_000);
    expect(await phase).toMatchObject({ months: 0, errors: 0, left: 2 });
    release();
    await vi.advanceTimersByTimeAsync(1000);
    expect(daysOf('u', 2024)).toBeUndefined();
  });

  it('one attempt: a year someone else has just written waits for the next night; a failure stops nothing else', async () => {
    const account = await twoYears();
    const { ...totals } = fake.get('expense-totals/u_2024')!;
    fake.set('expense-totals/u_2024', totals); // another write
    fake.clearLog();
    expect(await repairExpenseDays([account], { startedAt: evening(20), clock: () => evening(20).getTime() })).toMatchObject({ conflicts: 1, months: 1, left: 1, rowsRead: 10 });
    expect(daysOf('u', 2024)).toBeUndefined();
    expect(daysOf('u', 2023)).toBeDefined();

    fake.docs.delete('expense-days/u_2023');
    const again = await accountOf('u', evening(21));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const batch = adminDb.batch;
    vi.spyOn(adminDb, 'batch').mockImplementationOnce(() => ({ ...batch(), commit: async () => { throw new Error('UNAVAILABLE'); } }));
    expect(await repairExpenseDays([again], { startedAt: evening(21), clock: () => evening(21).getTime() })).toMatchObject({ errors: 1, months: 1, left: 1 });
  });
});

describe('rebuilds of one year that start together', () => {
  it('waits longer and longer before each new attempt, then gives up; another failure is not tried again', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const start = Date.now();
    const attempts: number[] = [];
    const run = againOnConflict(async () => {
      attempts.push(Date.now() - start);
      throw new ExpenseYearConflict('busy');
    });
    const outcome = expect(run).rejects.toBeInstanceOf(ExpenseYearConflict);
    await vi.runAllTimersAsync();
    await outcome;
    // Half of 250, 1000 and 4000 ms.
    expect(attempts).toEqual([0, 125, 625, 2625]);

    let calls = 0;
    await expect(againOnConflict(async () => { calls += 1; throw new Error('UNAVAILABLE'); })).rejects.toThrow('UNAVAILABLE');
    expect(calls).toBe(1);
  });
});

describe('the ordinary check', () => {
  it('T19d — an import that stopped halfway: the next check rebuilds only the months of its rows', async () => {
    storeMonth('u', 2024, 1, 5);
    await rebuildAllExpenseTotals('u', evening(19));
    checkedAt('u', evening(19));
    const imported = { updatedAt: Timestamp.fromDate(evening(20)), type: 'income', categoryId: 'stipendio', amount: 100 };
    storeMonth('u', 2025, 2, 200, imported);
    storeMonth('u', 2025, 3, 200, imported);
    const { report } = await verifyExpenseTotals('u', italy('2025-05-20T20:00:00'));
    expect(report).toMatchObject({ changed: ['2025-02', '2025-03'], mismatched: [], missingYears: [] });
    const months = (fake.get('expense-totals/u_2025') as { months: Record<string, { rowCount: number; amountSum: number }> }).months;
    expect(months['02'].rowCount + months['03'].rowCount).toBe(400);
    expect(months['02'].amountSum + months['03'].amountSum).toBe(40_000);
  });
});

describe('the dry run', () => {
  it('says size, cells and months on their rows, and writes nothing', async () => {
    storeMonth('u', 2025, 2, 3);
    storeMonth('u', 2025, 3, 3, { currency: 'USD' });
    storeMonth('u', 2025, 4, 3, { balancePending: true });
    const { perYear } = await rebuildAllExpenseTotalsIn(adminDb as unknown as Firestore, 'u', TODAY, { dryRun: true });
    expect(perYear[0].days).toMatchObject({ oversize: false, cells: 3, rowsOnly: [{ month: 3, reason: 'currency' }, { month: 4, reason: 'pending' }] });
    expect(perYear[0].days.bytes).toBeGreaterThan(300);
    expect(fake.writes).toEqual([]);
  });
});
