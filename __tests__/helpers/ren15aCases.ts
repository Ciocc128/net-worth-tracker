/**
 * The cases of REN15a that write and read Firestore (doc/rendimenti-review/ren15a.md § 5), run twice: on the fake Admin SDK
 * (`expenseDaysServer.test.ts`) and on the emulator (`ren15aEmulator.test.ts`). Same rows, same figures, worked
 * out by hand in the specification. Everything invented.
 *
 * The calling file mocks `server-only`, `@/lib/firebase/config`, `@/lib/firebase/admin` when it is the fake, and the size
 * limit (`limit.bytes`).
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fromZonedTime } from 'date-fns-tz';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import type { Expense } from '@/types/expenses';
import type { ExpenseDaysYear, ExpenseTotalsYear } from '@/types/expenseTotals';
import type { MonthlySnapshot } from '@/types/assets';
import { buildMonthTotals, expenseTotalsYearFromData, isAggregatedRow, italyMonthEnd, italyMonthStart, monthKeyOf, rowCountOf } from '@/lib/utils/expenseTotals';
import { firestoreDocumentBytes } from '@/lib/utils/expenseDays';
import { appliedBalanceEffectsOf } from '@/lib/utils/cashSettlement';
import { roundToCents } from '@/lib/utils/cents';

export const italy = (iso: string) => fromZonedTime(iso, 'Europe/Rome');
/** «Today» of the cases. */
export const TODAY = italy('2025-05-20T19:00:00');
export const MARCH = { year: 2025, month: 3 };

type RowFields = Partial<Omit<Expense, 'date' | 'updatedAt'>> & { amount: number; date: Date; updatedAt?: Date };

const SALARY = { type: 'income', categoryId: 'stipendio', categoryName: 'Stipendio' } as const;
const GROCERIES = { type: 'variable', categoryId: 'spesa', categoryName: 'Spesa' } as const;

/** § 5: d1–d8. */
export const MARCH_ROWS: Record<string, RowFields> = {
  d1: { ...SALARY, amount: 100, date: italy('2025-03-01T00:00:00'), linkedCashAssetId: 'A' },
  d2: { ...SALARY, amount: 100, date: italy('2025-03-29T12:00:00'), linkedCashAssetId: 'B' },
  d3: { ...GROCERIES, amount: -40, date: italy('2025-03-10T09:00:00'), linkedCashAssetId: 'A' },
  d4: { ...GROCERIES, amount: -60, date: italy('2025-03-10T18:00:00'), linkedCashAssetId: 'A' },
  d5: { ...GROCERIES, amount: 20, date: italy('2025-03-10T12:00:00'), linkedCashAssetId: 'A' },
  d6: { ...GROCERIES, amount: -30, date: italy('2025-03-10T12:00:00') },
  d7: { type: 'transfer', categoryId: 'giro', categoryName: 'Giroconto', amount: 300, date: italy('2025-03-20T12:00:00'), linkedCashAssetId: 'A', transferCashAssetId: 'B' },
  d8: { type: 'variable', categoryId: 'comm', categoryName: 'Commissioni', amount: -5, date: italy('2025-03-12T12:00:00'), feeOfTradeId: 'trade-1' },
};

export const asExpense = (id: string, { date, ...rest }: RowFields): Expense =>
  ({ id, userId: 'owner', type: 'variable', categoryId: '', categoryName: '', currency: 'EUR', createdAt: date, updatedAt: date, ...rest, date }) as Expense;
export const marchRows = (): Expense[] => Object.entries(MARCH_ROWS).map(([id, fields]) => asExpense(id, fields));

/** What the rows did to each account; `none` = moved no account. Real and daily rows alike. */
export function legsOf(rows: Expense[]): Record<string, number> {
  const legs: Record<string, number> = {};
  const add = (account: string, delta: number) => (legs[account] = roundToCents((legs[account] ?? 0) + delta));
  for (const row of rows) {
    if (row.type !== 'transfer' && !row.linkedCashAssetId) add('none', row.amount);
    for (const { assetId, delta } of appliedBalanceEffectsOf(row)) add(assetId, delta);
  }
  return legs;
}

/** REN1's contract on cents (D-REN71): the full daily key first, then one rounding for each group. */
export function dailyCents(rows: Expense[]): Record<string, { count: number; sum: number; cents: number }> {
  const groups: Record<string, { count: number; sum: number; cents: number }> = {};
  for (const row of rows) {
    const day = new Intl.DateTimeFormat('sv', { timeZone: 'Europe/Rome', dateStyle: 'short' }).format(row.date);
    const key = JSON.stringify([day, row.linkedCashAssetId ?? '', row.transferCashAssetId ?? '', row.type ?? '', row.categoryId, row.subCategoryId ?? '', !!row.feeOfTradeId, row.amount < 0]);
    const group = (groups[key] ??= { count: 0, sum: 0, cents: 0 });
    group.count += rowCountOf(row);
    group.sum += row.amount;
  }
  for (const group of Object.values(groups)) group.cents = Math.round(roundToCents(group.sum) * 100);
  return groups;
}

export const total = (rows: Expense[]) => ({ sum: roundToCents(rows.reduce((sum, row) => sum + row.amount, 0)), count: rows.reduce((sum, row) => sum + rowCountOf(row), 0) });
export const allFromCells = (rows: Expense[]) => rows.length > 0 && rows.every(isAggregatedRow);
export const noneFromCells = (rows: Expense[]) => rows.length > 0 && !rows.some(isAggregatedRow);

/** Month-end values of the whole portfolio. */
const snapshots = (...values: [year: number, month: number, total: number][]) => values.map(([year, month, totalNetWorth]) => ({ year, month, totalNetWorth })) as MonthlySnapshot[];

export function describeRen15aCases(owner: string, limit: { bytes: number }, options: { skip?: boolean } = {}) {
  describe.skipIf(options.skip)('REN15a on Firestore', () => {
    let db: Firestore;
    let app: typeof import('@/lib/server/expenseTotals') & typeof import('@/lib/server/performanceExpenses') & typeof import('@/lib/server/expenseDaysRepair') & typeof import('@/lib/services/performanceService');

    beforeAll(async () => {
      db = (await import('@/lib/firebase/admin')).adminDb as unknown as Firestore;
      app = {
        ...(await import('@/lib/server/expenseTotals')),
        ...(await import('@/lib/server/performanceExpenses')),
        ...(await import('@/lib/server/expenseDaysRepair')),
        ...(await import('@/lib/services/performanceService')),
      };
    });
    beforeEach(async () => {
      vi.restoreAllMocks();
      limit.bytes = 921_600;
      for (const name of ['expenses', 'expense-totals', 'expense-days']) {
        const mine = await db.collection(name).where('userId', '==', owner).get();
        await Promise.all(mine.docs.map((doc) => doc.ref.delete()));
      }
      await db.collection('expense-totals-meta').doc(owner).delete();
    });

    // ── The rows and the documents ──
    const rowRef = (id: string) => db.collection('expenses').doc(`${owner}-${id}`);
    async function store(id: string, fields: RowFields) {
      const { date, updatedAt = date, ...rest } = fields;
      const at = Timestamp.fromDate(date);
      await rowRef(id).set({ type: 'variable', categoryId: 'spesa', categoryName: 'Spesa', currency: 'EUR', ...rest, userId: owner, date: at, createdAt: at, updatedAt: Timestamp.fromDate(updatedAt) });
    }
    const storeMarch = () => Promise.all(Object.entries(MARCH_ROWS).map(([id, fields]) => store(id, fields)));
    const edit = (id: string, patch: Partial<RowFields>, at: Date = MARCH_ROWS[id]?.date ?? TODAY) =>
      rowRef(id).update({ ...patch, ...(patch.date ? { date: Timestamp.fromDate(patch.date) } : {}), updatedAt: Timestamp.fromDate(at) });
    const totalsRef = (year: number) => db.collection('expense-totals').doc(`${owner}_${year}`);
    const daysRef = (year: number) => db.collection('expense-days').doc(`${owner}_${year}`);
    const totalsOf = async (year = 2025) => expenseTotalsYearFromData((await totalsRef(year).get()).data()!) as ExpenseTotalsYear;
    const daysOf = async (year = 2025) => (await daysRef(year).get()).data() as ExpenseDaysYear | undefined;
    const monthOf = async (month: number, year = 2025) => ({ totals: (await totalsOf(year)).months[monthKeyOf(month)]!, days: (await daysOf(year))?.months[monthKeyOf(month)] });
    const checkedAt = (at: Date) => db.collection('expense-totals-meta').doc(owner).set({ userId: owner, lastVerifiedAt: Timestamp.fromDate(at) });

    /** March stored, built, checked: the state every case starts from. */
    async function settled(now = TODAY) {
      await storeMarch();
      await app.rebuildAllExpenseTotals(owner, now);
      await checkedAt(now);
    }
    const read = async (dated: boolean, now = TODAY) => (await app.readPerformanceExpenses(owner, { now, ...(dated ? { dated: true as const } : {}) })).rows;
    /** The month as the version before REN15a rebuilt it: no condition, no identifier, no daily cells. */
    async function previousVersionRebuild(m: { year: number; month: number }, builtAt: Date, rows?: Expense[]) {
      const found = rows ?? (await db.collection('expenses').where('userId', '==', owner).where('date', '>=', Timestamp.fromDate(italyMonthStart(m))).where('date', '<=', Timestamp.fromDate(italyMonthEnd(m))).get()).docs.map((doc) => app.expenseFromDoc(doc.id, doc.data()));
      await totalsRef(m.year).update({ [`months.${monthKeyOf(m.month)}`]: { builtAt, ...buildMonthTotals(found) } });
    }
    /** One evening: the check, then the last phase of the cron. */
    async function night(at: Date) {
      const verified = await app.verifyExpenseTotals(owner, at);
      const repaired = await app.repairExpenseDays([{ userId: owner, known: verified.known, historicalRows: verified.historicalRows }], { startedAt: at, clock: () => at.getTime() });
      return { report: verified.report, repaired };
    }
    /** Runs `during` once, between the reading of the rows and the next commit. */
    function beforeNextCommit(during: () => Promise<unknown>) {
      const real = db.batch.bind(db);
      vi.spyOn(db, 'batch').mockImplementationOnce(() => {
        const batch = real();
        const commit = batch.commit.bind(batch);
        batch.commit = async () => {
          await during();
          return commit();
        };
        return batch;
      });
    }

    it('T1 — March: five monthly cells of 385 and seven daily ones, tied by one identifier', async () => {
      await settled();
      const { totals, days } = await monthOf(3);
      expect(totals).toMatchObject({ rowCount: 8, amountSum: 385 });
      expect(totals.cells).toHaveLength(5);
      expect(days!.cells).toHaveLength(7);
      expect(days!.rebuildId).toBe(totals.rebuildId);
      const rows = await read(true);
      expect(allFromCells(rows)).toBe(true);
      expect(legsOf(rows)).toEqual({ A: -280, B: 400, none: -35 });
      expect(legsOf(rows)).toEqual(legsOf(marchRows()));
    });

    it('T3 — only the monthly document of before: the repair gives two days and two accounts', async () => {
      await store('d1', MARCH_ROWS.d1);
      await store('d2', MARCH_ROWS.d2);
      await app.rebuildAllExpenseTotals(owner, TODAY);
      await daysRef(2025).delete();
      await previousVersionRebuild(MARCH, TODAY);
      await checkedAt(TODAY);
      const before = [(await rowRef('d1').get()).data(), (await rowRef('d2').get()).data()];
      expect((await monthOf(3)).totals.cells).toEqual([expect.objectContaining({ sum: 200, count: 2 })]);
      expect((await night(italy('2025-05-21T19:00:00'))).repaired).toMatchObject({ months: 1, rowsRead: 2, left: 0 });
      const { totals, days } = await monthOf(3);
      expect(days!.cells).toEqual([
        { cell: 0, day: 1, account: 'A', destination: '', sum: 100, count: 1 },
        { cell: 0, day: 29, account: 'B', destination: '', sum: 100, count: 1 },
      ]);
      expect(totals).toMatchObject({ rowCount: 2, amountSum: 200 });
      expect([(await rowRef('d1').get()).data(), (await rowRef('d2').get()).data()]).toEqual(before);
    });

    it('T5 — no daily data yet: the eight rows, each once; without `dated` the five totals of today', async () => {
      await settled();
      await daysRef(2025).delete();
      const dated = await read(true);
      expect(dated.map((row) => row.id).sort()).toEqual(Object.keys(MARCH_ROWS).map((id) => `${owner}-${id}`));
      const monthly = await read(false);
      expect(allFromCells(monthly)).toBe(true);
      expect(monthly).toHaveLength(5);
    });

    it('T6, T7 — a salary changes account: from the cells after the rebuild, from the rows when it failed', async () => {
      await settled();
      const cells = (await monthOf(3)).totals.cells;
      const later = italy('2025-05-23T10:00:00');
      await edit('d1', { linkedCashAssetId: 'B' }, later);
      const failed = await read(true, italy('2025-05-23T11:00:00'));
      expect(noneFromCells(failed)).toBe(true);
      expect(legsOf(failed)).toEqual({ A: -380, B: 500, none: -35 });

      await app.rebuildExpenseTotals(owner, [MARCH], later);
      expect((await monthOf(3)).totals.cells).toEqual(cells);
      await checkedAt(italy('2025-05-25T19:00:00')); // two evenings on: not a recent change any more
      const rebuilt = await read(true, italy('2025-05-25T20:00:00'));
      expect(allFromCells(rebuilt)).toBe(true);
      expect(legsOf(rebuilt)).toEqual({ A: -380, B: 500, none: -35 });
    });

    it.each([
      ['T8 — later', italy('2025-05-20T20:00:00')],
      ['T8b — at the same time', TODAY],
    ])('%s, the previous version rebuilds only the monthly half: the rows, not −100', async (_name, builtAt) => {
      await settled();
      await edit('d4', { amount: -80 });
      await previousVersionRebuild(MARCH, builtAt);
      const rows = await read(true);
      expect(noneFromCells(rows)).toBe(true);
      const groceries = rows.filter((row) => row.linkedCashAssetId === 'A' && row.categoryId === 'spesa' && row.amount < 0);
      expect(total(groceries).sum).toBe(-120);
      expect(total(rows)).toEqual({ sum: 365, count: 8 });
      expect(legsOf(rows)).toEqual({ A: -300, B: 400, none: -35 });
    });

    it('T8c, T8e — an account changed under the previous version is not believed, then repaired once', async () => {
      await settled();
      await edit('d1', { linkedCashAssetId: 'B' });
      await previousVersionRebuild(MARCH, TODAY); // same time, sums and counts
      const rows = await read(true);
      expect(noneFromCells(rows)).toBe(true);
      expect(legsOf(rows)).toMatchObject({ A: -380, B: 500 });

      expect((await night(italy('2025-05-21T19:00:00'))).repaired).toMatchObject({ months: 1, rowsPlanned: 8, rowsRead: 8 });
      const repaired = await read(true, italy('2025-05-21T20:00:00'));
      expect(allFromCells(repaired)).toBe(true);
      expect(repaired).toHaveLength(7);
      expect(legsOf(repaired)).toMatchObject({ A: -380, B: 500 });
      expect((await night(italy('2025-05-22T19:00:00'))).repaired).toMatchObject({ months: 0, rowsRead: 0, left: 0 });
    });

    it('T8d — a damaged daily sum is refused: 385, never 435', async () => {
      await settled();
      const days = (await daysOf())!;
      const damaged = days.months['03']!;
      damaged.cells = damaged.cells.map((cell) => (cell.day === 1 ? { ...cell, sum: 150 } : cell));
      await daysRef(2025).set(days);
      const rows = await read(true);
      expect(noneFromCells(rows)).toBe(true);
      expect(total(rows).sum).toBe(385);
    });

    it('T9b — the transfer goes to C', async () => {
      await settled();
      await edit('d7', { transferCashAssetId: 'C' });
      await app.rebuildExpenseTotals(owner, [MARCH], TODAY);
      const rows = await read(true);
      expect(allFromCells(rows)).toBe(true);
      expect(legsOf(rows)).toEqual({ A: -280, B: 100, C: 300, none: -35 });
      expect(total(rows).sum).toBe(385);
    });

    it('T9c — a salary moves to the last evening of 2024: both years rebuilt', async () => {
      await settled();
      await edit('d1', { date: italy('2024-12-31T23:30:00') });
      await app.rebuildExpenseTotals(owner, [MARCH, { year: 2024, month: 12 }], TODAY);
      const rows = await read(true);
      expect(allFromCells(rows)).toBe(true);
      const march = rows.filter((row) => row.date >= italyMonthStart(MARCH));
      expect(total(march)).toEqual({ sum: 285, count: 7 });
      expect(legsOf(march).A).toBe(-380);
      expect((await monthOf(12, 2024)).days!.cells).toEqual([{ cell: 0, day: 31, account: 'A', destination: '', sum: 100, count: 1 }]);
    });

    it('T10 — an instalment of a future month has no daily cell until its month has closed', async () => {
      await store('rata', { type: 'debt', amount: -50, date: italy('2025-06-05T12:00:00'), linkedCashAssetId: 'A', balancePending: true, updatedAt: TODAY });
      await app.rebuildExpenseTotals(owner, [{ year: 2025, month: 6 }], TODAY);
      expect((await monthOf(6)).totals).toMatchObject({ rowCount: 1 });
      expect((await monthOf(6)).totals.rebuildId).toBeUndefined();
      expect((await monthOf(6)).days).toBeUndefined();
      await checkedAt(italy('2025-06-30T19:00:00'));
      await edit('rata', { balancePending: false }, italy('2025-06-05T19:00:00'));
      expect((await night(italy('2025-07-01T19:00:00'))).report.closed).toEqual(['2025-06']);
      expect((await monthOf(6)).days!.cells).toEqual([{ cell: 0, day: 5, account: 'A', destination: '', sum: -50, count: 1 }]);
    });

    it('T10b — a payment still waiting keeps its month on the rows, with its state', async () => {
      const rata = { type: 'debt', date: italy('2025-04-10T12:00:00'), linkedCashAssetId: 'A' } as const;
      await store('pagata', { ...rata, amount: -100 });
      await store('attesa', { ...rata, amount: -50, balancePending: true });
      await app.rebuildAllExpenseTotals(owner, TODAY);
      await checkedAt(TODAY);
      expect((await monthOf(4)).totals.cells).toEqual([expect.objectContaining({ sum: -150, count: 2 })]);
      expect((await monthOf(4)).days).toMatchObject({ rowsOnly: 'pending', cells: [] });
      const waiting = await read(true);
      expect(noneFromCells(waiting)).toBe(true);
      expect(waiting.map((row) => [row.amount, row.balancePending === true]).sort()).toEqual([[-100, false], [-50, true]]);
      expect(legsOf(waiting)).toEqual({ A: -100 });
      // Nothing to repair: the pair is valid as it is.
      expect((await night(italy('2025-05-21T19:00:00'))).repaired.months).toBe(0);

      await edit('attesa', { balancePending: false }, italy('2025-05-22T18:00:00'));
      expect((await night(italy('2025-05-22T19:00:00'))).report.changed).toEqual(['2025-04']);
      expect((await monthOf(4)).days!.cells).toEqual([{ cell: 0, day: 10, account: 'A', destination: '', sum: -150, count: 2 }]);
      expect(noneFromCells(await read(true, italy('2025-05-22T20:00:00')))).toBe(true); // still recent
    });

    it('T10c — an account linked offline arrives after the check, with the time of arrival', async () => {
      const at = italy('2025-04-04T21:00:00');
      await store('rata', { type: 'debt', amount: -50, date: italy('2025-03-31T12:00:00'), updatedAt: italy('2025-03-20T12:00:00') });
      await app.rebuildAllExpenseTotals(owner, italy('2025-03-31T19:00:00'));
      await checkedAt(italy('2025-03-31T19:00:00'));
      await night(italy('2025-04-01T19:00:00'));
      await night(italy('2025-04-04T19:00:00'));
      expect((await monthOf(3)).days!.cells).toEqual([{ cell: 0, day: 31, account: '', destination: '', sum: -50, count: 1 }]);
      expect(allFromCells(await read(true, italy('2025-04-04T20:00:00')))).toBe(true);

      await edit('rata', { linkedCashAssetId: 'A', balancePending: true }, at);
      const arrived = await read(true, italy('2025-04-04T22:00:00'));
      expect(arrived).toEqual([expect.objectContaining({ id: `${owner}-rata`, linkedCashAssetId: 'A', balancePending: true })]);
      expect(legsOf(arrived)).toEqual({});

      await edit('rata', { balancePending: false }, italy('2025-04-05T18:59:00'));
      await night(italy('2025-04-05T19:00:00'));
      expect((await monthOf(3)).days!.cells).toEqual([{ cell: 0, day: 31, account: 'A', destination: '', sum: -50, count: 1 }]);
    });

    it('T13 — a row saved after the last check of the month: March 375, rebuilt once though two steps find it', async () => {
      await storeMarch();
      await app.rebuildAllExpenseTotals(owner, italy('2025-03-31T19:00:00'));
      await checkedAt(italy('2025-03-31T19:00:00'));
      await store('d9', { ...GROCERIES, amount: -10, date: italy('2025-03-31T21:00:00'), linkedCashAssetId: 'A' });
      const { report, repaired } = await night(italy('2025-04-01T19:00:00'));
      expect(report).toMatchObject({ changed: ['2025-03'], closed: [], mismatched: [] });
      expect(repaired.months).toBe(0);
      expect((await monthOf(3)).totals).toMatchObject({ rowCount: 9, amountSum: 375 });
      await checkedAt(TODAY);
      const rows = await read(true);
      expect(allFromCells(rows)).toBe(true);
      expect(total(rows)).toEqual({ sum: 375, count: 9 });
    });

    it('T13b — a month that simply closed moves to the totals, once', async () => {
      await storeMarch();
      // The last row touched: 10 March, long before the check that follows the end of the month.
      for (const id of Object.keys(MARCH_ROWS)) await edit(id, {}, italy('2025-03-10T12:00:00'));
      await app.rebuildAllExpenseTotals(owner, italy('2025-03-31T19:00:00'));
      await checkedAt(italy('2025-03-31T19:00:00'));
      expect((await night(italy('2025-04-01T19:00:00'))).report).toMatchObject({ changed: [], closed: ['2025-03'] });
      expect((await night(italy('2025-04-02T19:00:00'))).report).toMatchObject({ changed: [], closed: [] });
      await checkedAt(TODAY);
      expect(total(await read(false))).toEqual({ sum: 385, count: 8 });
      expect(allFromCells(await read(false))).toBe(true);
      expect(allFromCells(await read(true))).toBe(true);
    });

    it('T14, T14c — a year too large keeps its totals and a marker; only a whole rebuild takes it off', async () => {
      limit.bytes = 400;
      await settled();
      expect((await monthOf(3)).totals).toMatchObject({ rowCount: 8, amountSum: 385 });
      expect(await daysOf()).toMatchObject({ oversize: true, months: {} });
      expect(noneFromCells(await read(true))).toBe(true);

      limit.bytes = 921_600;
      await edit('d4', { amount: -80 });
      await app.rebuildExpenseTotals(owner, [MARCH], TODAY);
      expect((await monthOf(3)).totals).toMatchObject({ rowCount: 8, amountSum: 365 });
      expect(await daysOf()).toMatchObject({ oversize: true, months: {} });
      expect((await night(italy('2025-05-21T19:00:00'))).repaired.months).toBe(0);
      const later = italy('2025-05-21T20:00:00');
      const rows = await read(true, later);
      expect(noneFromCells(rows)).toBe(true);
      expect(total(rows)).toEqual({ sum: 365, count: 8 });

      await app.rebuildAllExpenseTotals(owner, later);
      expect((await monthOf(3)).days!.cells).toHaveLength(7);
      expect(allFromCells(await read(true, later))).toBe(true);
    });

    it('T14d — two rebuilds that fit alone and not together: both totals, one marker', async () => {
      await settled();
      const size = firestoreDocumentBytes('expense-days', `${owner}_2025`, (await daysOf())!);
      // Room for one more cell (106 bytes with an account of one letter) and not for two.
      limit.bytes = size + 150;
      await store('gen', { ...GROCERIES, amount: -7, date: italy('2025-01-10T12:00:00'), linkedCashAssetId: 'A' });
      await store('feb', { ...GROCERIES, amount: -9, date: italy('2025-02-10T12:00:00'), linkedCashAssetId: 'A' });
      beforeNextCommit(() => app.rebuildExpenseTotals(owner, [{ year: 2025, month: 2 }], TODAY));
      await app.rebuildExpenseTotals(owner, [{ year: 2025, month: 1 }], TODAY);
      expect((await monthOf(1)).totals.amountSum).toBe(-7);
      expect((await monthOf(2)).totals.amountSum).toBe(-9);
      expect(await daysOf()).toMatchObject({ oversize: true, months: {} });
    });

    it('T14e — an older reading cannot overwrite a newer one', async () => {
      await settled();
      beforeNextCommit(async () => {
        await edit('d4', { amount: -80 });
        await app.rebuildExpenseTotals(owner, [MARCH], TODAY);
      });
      await app.rebuildExpenseTotals(owner, [MARCH], TODAY);
      expect((await monthOf(3)).totals.amountSum).toBe(365);
      const rows = await read(true);
      expect(allFromCells(rows)).toBe(true);
      expect(legsOf(rows).A).toBe(-300);
    });

    it('the year read while someone rebuilds March: the next write is a conflict, March keeps its new cells', async () => {
      await settled();
      const { readExpenseYear, readExpenseYears } = await import('@/lib/server/expenseYearWrite');
      const real = db.collection.bind(db);
      let queries = 0;
      let rebuilt = () => {};
      const afterRebuild = new Promise<void>((resolve) => (rebuilt = resolve));
      // March is edited and rebuilt between the two queries. If they left together, the monthly one answers last: the bad order.
      const spy = vi.spyOn(db, 'collection').mockImplementation(((name: string) => {
        const ofOwner = real(name).where('userId', '==', owner);
        queries += 1;
        return { where: () => ({ get: async () => {
          await new Promise((resolve) => setTimeout(resolve, 0));
          if (queries > 1 && name === 'expense-totals') {
            await afterRebuild;
            return ofOwner.get();
          }
          const found = await ofOwner.get();
          spy.mockRestore();
          await edit('d4', { amount: -80 });
          await app.rebuildExpenseTotals(owner, [MARCH], TODAY);
          rebuilt();
          return found;
        } }) };
      }) as unknown as typeof db.collection);
      const states = await readExpenseYears(db, owner);
      const before = states.get(2025)!;
      const march = (state: typeof before) => [state.totals!.months['03']!.rebuildId, state.days!.months['03']!.rebuildId];
      // Old totals with new cells: the condition of the next write cannot hold.
      expect(march(before)[0]).not.toBe(march(before)[1]);
      await app.rebuildExpenseTotals(owner, [{ year: 2025, month: 2 }], TODAY, states);
      const [monthly, daily] = march(await readExpenseYear(db, owner, 2025));
      expect(daily).toBe(monthly);
      expect((await monthOf(3)).totals.amountSum).toBe(365);
      expect(allFromCells(await read(true))).toBe(true);
    });

    it('T14f — the previous version commits an older reading last: the rows at once, the pair after the check', async () => {
      await settled();
      const older = marchRows();
      await edit('d4', { amount: -80 });
      await app.rebuildExpenseTotals(owner, [MARCH], TODAY);
      await previousVersionRebuild(MARCH, TODAY, older);
      expect((await monthOf(3)).totals.amountSum).toBe(385);
      const rows = await read(true);
      expect(noneFromCells(rows)).toBe(true);
      expect(total(rows).sum).toBe(365);
      expect(legsOf(rows).A).toBe(-300);
      await night(italy('2025-05-21T19:00:00'));
      expect((await monthOf(3)).totals.amountSum).toBe(365);
      expect(allFromCells(await read(true, italy('2025-05-21T20:00:00')))).toBe(true);
    });

    it('a rebuild that always finds the year changed fails, and writes nothing', async () => {
      await settled();
      const real = db.batch.bind(db);
      // Another time at each write: Firestore keeps the `updateTime` of a write that changes nothing.
      let minutes = 0;
      const batches = vi.spyOn(db, 'batch').mockImplementation(() => {
        const batch = real();
        const commit = batch.commit.bind(batch);
        batch.commit = async () => {
          await previousVersionRebuild(MARCH, new Date(TODAY.getTime() + ++minutes * 60_000));
          return commit();
        };
        return batch;
      });
      await expect(app.rebuildExpenseTotals(owner, [MARCH], TODAY)).rejects.toThrow('written by someone else');
      expect(batches).toHaveBeenCalledTimes(4); // once, and three times again
      expect((await monthOf(3)).totals.rebuildId).toBeUndefined();
      // The random pauses between the attempts add up to 5.25 seconds at most: over Vitest's 5.
    }, 20_000);

    it('two first rebuilds of the same missing year: the second starts again and loses nothing', async () => {
      await storeMarch();
      await store('gen', { ...GROCERIES, amount: -7, date: italy('2025-01-10T12:00:00') });
      beforeNextCommit(() => app.rebuildExpenseTotals(owner, [MARCH], TODAY));
      await app.rebuildExpenseTotals(owner, [{ year: 2025, month: 1 }], TODAY);
      expect((await monthOf(3)).days!.cells).toHaveLength(7);
      expect((await monthOf(1)).days!.cells).toHaveLength(1);
    });

    it('a year left without rows loses both documents, also when only the daily one was there', async () => {
      await settled();
      await store('old', { ...GROCERIES, amount: -10, date: italy('2023-06-10T12:00:00') });
      await app.rebuildAllExpenseTotals(owner, TODAY);
      await rowRef('old').delete();
      await daysRef(2021).set({ userId: owner, year: 2021, schemaVersion: 1, oversize: false, months: {} });
      const { deletedYears } = await app.rebuildAllExpenseTotals(owner, TODAY);
      expect(deletedYears).toEqual([2021, 2023, 2024]);
      for (const year of deletedYears) {
        expect((await totalsRef(year).get()).exists).toBe(false);
        expect((await daysRef(year).get()).exists).toBe(false);
      }
    });

    it('T16 — three old deposits imported today: 0% each month, from the rows and then from the cells', async () => {
      const imported = italy('2025-05-20T10:00:00');
      // An older row, so the account existed before the import.
      await store('still', { type: 'transfer', amount: 10, date: italy('2024-12-10T12:00:00') });
      await app.rebuildAllExpenseTotals(owner, italy('2025-05-19T20:00:00'));
      await checkedAt(italy('2025-05-19T20:00:00'));
      for (const month of ['01', '02', '03']) await store(`imp-${month}`, { ...SALARY, amount: 100, date: italy(`2025-${month}-15T12:00:00`), linkedCashAssetId: 'A', updatedAt: imported });
      await app.rebuildExpenseTotals(owner, [1, 2, 3].map((month) => ({ year: 2025, month })), imported);
      // 1000 → 1100 → 1200 → 1300: each month 100 − 100 = 0
      const history = snapshots([2024, 12, 1000], [2025, 1, 1100], [2025, 2, 1200], [2025, 3, 1300]);
      const returns = (rows: Expense[]) => app.calculateTimeWeightedReturn(history, app.getCashFlowsFromExpenses(rows, italy('2025-01-01T00:00:00'), italy('2025-03-31T23:59:59')));
      const before = italy('2025-05-20T11:00:00');
      for (const dated of [true, false]) {
        const rows = await read(dated, before);
        expect(noneFromCells(rows.filter((row) => row.type === 'income'))).toBe(true);
        expect(returns(rows)).toBeCloseTo(0, 9);
      }
      // The evening of the 21st: a day later than the import, no longer a recent change.
      await night(italy('2025-05-21T20:00:00'));
      for (const dated of [true, false]) {
        const rows = await read(dated, italy('2025-05-21T21:00:00'));
        expect(allFromCells(rows)).toBe(true);
        expect(total(rows.filter((row) => row.type === 'income'))).toEqual({ sum: 300, count: 3 });
        expect(returns(rows)).toBeCloseTo(0, 9);
      }
    });

    it('T18b — a dividend stays a real row beside the daily cells, once', async () => {
      await storeMarch();
      await store('div', { type: 'income', categoryId: 'dividendi', amount: 50, date: italy('2025-03-10T12:00:00'), linkedCashAssetId: 'A' });
      await app.rebuildAllExpenseTotals(owner, TODAY);
      await checkedAt(TODAY);
      const { rows } = await app.readPerformanceExpenses(owner, { now: TODAY, dividendCategoryId: 'dividendi', dated: true });
      expect(rows).toHaveLength(8);
      expect(rows.filter((row) => !isAggregatedRow(row)).map((row) => row.id)).toEqual([`${owner}-div`]);
      expect(total(rows)).toEqual({ sum: 435, count: 9 });
    });
  });
}
