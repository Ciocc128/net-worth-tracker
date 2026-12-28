/**
 * The snapshot of the running month and the copy of its movements, over the in-memory Admin fake —
 * doc/rendimenti-review/ren15b.md § 3.2 and § 6 (B4, B5, C2, C5, C13–C16, C19, C23, C24). What needs a real reading in the past is
 * in ren15bEmulator.test.ts. «Now» is 10 March 2025, 19:00 in Italy; figures invented and round.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { Timestamp } from 'firebase-admin/firestore';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));
vi.mock('@/lib/firebase/admin', async () => (await import('./helpers/adminFake')).adminModule);
const { updatePrices } = vi.hoisted(() => ({ updatePrices: vi.fn() }));
vi.mock('@/lib/helpers/priceUpdater', () => ({ updateUserAssetPrices: updatePrices }));
vi.mock('@/lib/services/hallOfFameService.server', () => ({ updateHallOfFame: vi.fn() }));

import { adminDb, bearer, fake } from './helpers/adminFake';
import { createPortfolioSnapshot } from '@/lib/server/portfolioSnapshot';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import { POST as manualRoute } from '@/app/api/portfolio/snapshot/manual/route';
import { POST as restoreRoute } from '@/app/api/portfolio/snapshot/restore/route';

const UID = 'owner-1';
const COPY = `snapshot-captures/${UID}`;
const march = `monthly-snapshots/${UID}-2025-3`;
const april = `monthly-snapshots/${UID}-2025-4`;
const at = (iso: string) => Timestamp.fromDate(new Date(iso));
const setClock = (iso: string) => vi.setSystemTime(new Date(iso));
const EVENING = '2025-03-10T18:00:00Z';

const expense = (date: string, amount: number, more = {}) => ({ userId: UID, date: at(date), amount, type: amount > 0 ? 'income' : 'variable', currency: 'EUR', ...more });
const cash = (quantity: number) => fake.set('assets/conto', { userId: UID, type: 'cash', assetClass: 'cash', ticker: 'CONTO', name: 'Conto', quantity, currentPrice: 1, currency: 'EUR' });
const take = () => createPortfolioSnapshot(UID, { writtenBy: 'cron' });
const rowsOf = () => JSON.parse(fake.get(COPY)!.rows as string) as Record<string, Array<{ id: string }>>;
const idsOf = (source: string) => rowsOf()[source].map((row) => row.id);

/** What happens around the transactions of one snapshot: `readOnly` is the reading, the others publish. */
const realRun = adminDb.runTransaction;
type Run = typeof realRun;
function around(hook: (options: { readOnly?: boolean } | undefined, go: () => Promise<unknown>, published: number) => Promise<unknown>) {
  let published = 0;
  vi.spyOn(adminDb, 'runTransaction').mockImplementation(((body: never, options?: { readOnly?: boolean }) =>
    hook(options, () => realRun(body, options as never), options?.readOnly ? published : ++published)) as Run);
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {});
});
afterAll(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
beforeEach(() => {
  adminDb.runTransaction = realRun;
  vi.mocked(console.log).mockClear();
  setClock(EVENING);
  fake.reset();
  fake.allow(UID);
  updatePrices.mockReset();
  updatePrices.mockResolvedValue({ updated: 0, failed: [], message: 'ok', failures: [], anomalies: [] });
  cash(1000);
});

describe('the pair', () => {
  it('value and copy carry one id and one time, and the copy holds every document of the month', async () => {
    fake.set('expenses/feb', expense('2025-02-28T22:59:59Z', -50)); // 23:59 in Italy: February
    fake.set('expenses/first', expense('2025-02-28T23:00:00Z', -50)); // midnight in Italy: 1 March
    fake.set('expenses/future', expense('2025-03-27T11:00:00Z', 500));
    fake.set('expenses/pending', expense('2025-03-20T11:00:00Z', -100, { balancePending: true, linkedCashAssetId: 'conto' }));
    fake.set('expenses/last', expense('2025-03-31T21:59:59Z', -50));
    fake.set('expenses/april', expense('2025-03-31T22:00:00Z', -50)); // midnight in Italy: 1 April
    fake.set('expenses/other', { ...expense('2025-03-05T11:00:00Z', -50), userId: 'stranger' });
    fake.set('assetTransactions/buy', { userId: UID, assetId: 'etf', type: 'buy', date: at('2025-03-04T11:00:00Z'), quantity: 3, pricePerUnit: 100 });
    fake.set('dividends/coupon', { userId: UID, assetId: 'btp', paymentDate: at('2025-03-10T11:00:00Z'), grossAmount: 50, taxAmount: 13, netAmount: 37 });
    // The month of a contribution is the one the fund's value moved in, not its accounting date (D-REN76).
    fake.set('pensionContributions/tfr', { userId: UID, assetId: 'fondo', source: 'tfr', amount: 100, date: at('2025-02-15T11:00:00Z'), createdAt: at('2025-03-03T11:00:00Z') });
    fake.set('pensionContributions/old', { userId: UID, assetId: 'fondo', source: 'tfr', amount: 100, date: at('2025-03-01T11:00:00Z'), createdAt: at('2025-02-28T11:00:00Z') });

    expect(await take()).toMatchObject({ status: 'created', capture: 'saved', snapshotId: `${UID}-2025-3`, data: { year: 2025, month: 3, totalNetWorth: 1000 } });

    const snapshot = fake.get(march)!;
    const copy = fake.get(COPY)!;
    expect(copy).toMatchObject({ userId: UID, year: 2025, month: 3, captureDay: '2025-03-10', schemaVersion: 1, oversize: false });
    expect(snapshot.captureId).toBe(copy.captureId);
    expect((snapshot.updatedAt as Timestamp).isEqual(copy.capturedAt as Timestamp)).toBe(true);
    expect(idsOf('expenses').sort()).toEqual(['first', 'future', 'last', 'pending']);
    expect(idsOf('trades')).toEqual(['buy']);
    expect(idsOf('dividends')).toEqual(['coupon']);
    expect(idsOf('contributions')).toEqual(['tfr']);
  });

  it('C5, C23: two captures in the same millisecond, equal to the euro, have two ids', async () => {
    await take();
    const first = fake.get(march)!.captureId;
    await take();
    expect(fake.get(march)!.captureId).not.toBe(first);
    expect(fake.get(COPY)!.captureId).toBe(fake.get(march)!.captureId);
  });

  it('B9, B18: the day is the Italian one, in both time zones of the suite', async () => {
    setClock('2025-03-10T23:30:00Z');
    await take();
    expect(fake.get(COPY)!.captureDay).toBe('2025-03-11');
    setClock('2025-03-30T22:30:00Z');
    await take();
    expect(fake.get(COPY)).toMatchObject({ captureDay: '2025-03-31', month: 3 });
  });

  it('too many rows: the pair is published, without them', async () => {
    fake.set('expenses/big', expense('2025-03-05T11:00:00Z', -50, { categoryName: 'a'.repeat(921_600) }));
    expect(await take()).toMatchObject({ capture: 'oversize' });
    expect(fake.get(COPY)).toMatchObject({ oversize: true, rows: '', captureId: fake.get(march)!.captureId });
  });

  it('no assets: nothing is written', async () => {
    fake.docs.delete('assets/conto');
    fake.clearLog();
    expect(await take()).toEqual({ status: 'no-assets', snapshotId: null });
    expect(fake.writes).toEqual([]);
  });
});

describe('a copy that fails never costs the month its value (C2, C13)', () => {
  it.each(['expenses', 'assetTransactions', 'dividends', 'pensionContributions'])('reading %s throws: the snapshot is saved, the old copy untouched', async (name) => {
    await take();
    const before = fake.get(COPY);
    cash(1100);
    const real = adminDb.collection;
    const spy = vi.spyOn(adminDb, 'collection').mockImplementation((asked: string) => {
      // The settlement asks `expenses` too, before the reading; it is allowed to fail and logged.
      if (asked === name) throw new Error('9 FAILED_PRECONDITION: The query requires an index');
      return real(asked);
    });
    const result = await take();
    spy.mockRestore();
    expect(result).toMatchObject({ status: 'updated', capture: 'failed', data: { totalNetWorth: 1100 } });
    expect(fake.get(march)).toMatchObject({ totalNetWorth: 1100 });
    expect(fake.get(march)).not.toHaveProperty('captureId');
    expect(fake.get(COPY)).toBe(before);
  });

  it('building throws', async () => {
    fake.set('expenses/bad', expense('2025-03-05T11:00:00Z', NaN));
    expect(await take()).toMatchObject({ status: 'created', capture: 'failed' });
    expect(fake.get(march)).toMatchObject({ totalNetWorth: 1000 });
    expect(fake.get(COPY)).toBeUndefined();
  });

  it('the reading at one instant throws: the assets are read again', async () => {
    around(async (options, go) => {
      if (options?.readOnly) throw new Error('read time');
      return go();
    });
    expect(await take()).toMatchObject({ status: 'created', capture: 'failed', data: { totalNetWorth: 1000 } });
    expect(fake.get(march)).not.toHaveProperty('captureId');
  });

  it('C13: the commit of the pair is refused', async () => {
    around(async (options, go, published) => {
      if (published === 1 && !options?.readOnly) throw new Error('3 INVALID_ARGUMENT');
      return go();
    });
    expect(await take()).toMatchObject({ status: 'created', capture: 'failed' });
    expect(fake.get(march)).toMatchObject({ totalNetWorth: 1000 });
    expect(fake.get(COPY)).toBeUndefined();
  });

  it('Firestore refuses the snapshot too: the error comes out, as today', async () => {
    around(async (options, go) => {
      if (!options?.readOnly) throw new Error('14 UNAVAILABLE');
      return go();
    });
    await expect(take()).rejects.toThrow('UNAVAILABLE');
  });
});

describe('a commit whose answer is lost', () => {
  it('C14: the pair stays, and nothing is written again', async () => {
    around(async (options, go, published) => {
      const result = await go();
      if (published === 1 && !options?.readOnly) {
        fake.clearLog();
        throw new Error('14 UNAVAILABLE');
      }
      return result;
    });
    expect(await take()).toMatchObject({ status: 'created', capture: 'saved' });
    expect(fake.get(COPY)!.captureId).toBe(fake.get(march)!.captureId);
    expect(fake.writes.filter((path) => path === march || path === COPY)).toEqual([]);
  });

  it('the SDK runs the transaction again by itself: our own write is not somebody else’s', async () => {
    around(async (options, go) => {
      if (options?.readOnly) return go();
      await go();
      return go();
    });
    expect(await take()).toMatchObject({ status: 'created', capture: 'saved' });
    expect(fake.writes.filter((path) => path === march)).toHaveLength(1);
  });
});

describe('somebody else writes meanwhile', () => {
  it('C15: a slow capture never replaces the later one with its older reading', async () => {
    let raced = false;
    around(async (options, go) => {
      if (!options?.readOnly && !raced) {
        raced = true;
        cash(1200);
        setClock('2025-03-10T18:00:05Z');
        await take();
      }
      return go();
    });
    // The first reading said 1000. The other capture published 1200, and the second reading finds it.
    expect(await take()).toMatchObject({ status: 'updated', capture: 'saved', data: { totalNetWorth: 1200 } });
    expect(fake.get(march)).toMatchObject({ totalNetWorth: 1200, captureId: fake.get(COPY)!.captureId });
  });

  it('it happens every time: after two more tries theirs stays, and is what the answer shows', async () => {
    let n = 0;
    around(async (options, go) => {
      if (!options?.readOnly) fake.set(march, { userId: UID, year: 2025, month: 3, totalNetWorth: 2000 + ++n, liquidNetWorth: 500, updatedAt: at(`2025-03-10T18:00:0${n}Z`), writtenBy: 'manual' });
      return go();
    });
    const result = await take();
    expect(result).toMatchObject({ status: 'updated', capture: 'superseded', data: { totalNetWorth: 2003, liquidNetWorth: 500 } });
    expect(n).toBe(3);
    expect(fake.get(march)).toMatchObject({ totalNetWorth: 2003, writtenBy: 'manual' });
    expect(fake.get(COPY)).toBeUndefined();
  });

  it('the tries are counted once for the month: a copy that fails at the third does not start them again', async () => {
    let n = 0;
    let readings = 0;
    around(async (options, go) => {
      if (options?.readOnly) {
        // Building the copy of the third reading fails, so the third publication is of the snapshot alone.
        if (++readings === 3) fake.set('expenses/bad', expense('2025-03-05T11:00:00Z', NaN));
      } else if (n < 3) {
        fake.set(march, { userId: UID, year: 2025, month: 3, totalNetWorth: 2000, liquidNetWorth: 2000, updatedAt: at(`2025-03-10T18:00:0${++n}Z`), writtenBy: 'manual' });
      }
      return go();
    });
    // Three publications found another writer: his 2000 stays. A fourth would have put 1000 in its place.
    expect(await take()).toMatchObject({ status: 'updated', capture: 'superseded', data: { totalNetWorth: 2000 } });
    expect(n).toBe(3);
    expect(fake.get(march)).toMatchObject({ totalNetWorth: 2000, writtenBy: 'manual' });
  });

  it('the snapshot alone has the same check: a manual figure entered after the reading is read again before it is replaced', async () => {
    around(async (options, go, published) => {
      if (options?.readOnly) return go();
      if (published === 1) {
        cash(1300);
        fake.set(march, { userId: UID, year: 2025, month: 3, totalNetWorth: 7000, updatedAt: at('2025-03-10T18:00:01Z') });
        throw new Error('3 INVALID_ARGUMENT');
      }
      return go();
    });
    // From the assets of the first reading it would have been 1000.
    expect(await take()).toMatchObject({ capture: 'failed', data: { totalNetWorth: 1300 } });
  });

  it('C19: a note edited meanwhile does not send anything back, and is kept', async () => {
    await take();
    let readings = 0;
    around(async (options, go) => {
      if (options?.readOnly) readings++;
      else fake.set(march, { ...fake.get(march)!, note: 'ornitorinco' });
      return go();
    });
    expect(await take()).toMatchObject({ capture: 'saved' });
    expect(readings).toBe(1);
    expect(fake.get(march)).toMatchObject({ note: 'ornitorinco', captureId: fake.get(COPY)!.captureId });
  });
});

describe('across midnight', () => {
  // 31 March at 23:59:59.9999 in Italy: `Timestamp.toDate()` rounds it to midnight, 1 April.
  const lastInstant = new Timestamp(at('2025-03-31T21:59:59Z').seconds, 999_900_000);

  it('the last tenth of a millisecond of March is still March', async () => {
    expect(getItalyDateIso(lastInstant.toDate())).toBe('2025-04-01');
    const { readMonthAtOneInstant } = await import('@/lib/server/snapshotCapture');
    const real = adminDb.collection;
    const spy = vi.spyOn(adminDb, 'collection').mockImplementation((name: string) => {
      const collection = real(name);
      return name !== 'monthly-snapshots' ? collection : { ...collection, doc: (id?: string) => {
        const ref = collection.doc(id);
        return { ...ref, get: async () => ({ ...(await ref.get()), readTime: lastInstant }) };
      } };
    });
    const reading = await readMonthAtOneInstant(UID, '2025-03-31', { year: 2025, month: 3 });
    spy.mockRestore();
    expect(reading).toMatchObject({ day: '2025-03-31', month: { year: 2025, month: 3 } });
    // The time itself stays whole: it is what the transaction reads at and what is stored.
    expect((reading as { readAt: Timestamp }).readAt.isEqual(lastInstant)).toBe(true);
  });

  it('a contribution created in that instant is of March, not of April’s copy', async () => {
    fake.set('pensionContributions/tfr', { userId: UID, assetId: 'fondo', source: 'tfr', amount: 100, date: at('2025-03-31T11:00:00Z'), createdAt: lastInstant });
    setClock('2025-04-02T18:00:00Z');
    await take();
    expect(idsOf('contributions')).toEqual([]);
    setClock('2025-03-31T18:00:00Z');
    fake.docs.delete(COPY);
    await take();
    expect(idsOf('contributions')).toEqual(['tfr']);
  });

  it('C16: started on 31 March at 23:59:58, read on 1 April: everything is of April', async () => {
    setClock('2025-03-31T21:59:58Z');
    fake.set('expenses/march', expense('2025-03-31T11:00:00Z', -50));
    fake.set('expenses/april', expense('2025-04-01T11:00:00Z', -20, { balancePending: true, linkedCashAssetId: 'conto' }));
    updatePrices.mockImplementationOnce(async () => {
      setClock('2025-03-31T22:00:03Z');
      return { updated: 0, failed: [], message: 'ok', failures: [], anomalies: [] };
    });
    // The settlement runs again for 1 April, so the 20 of that day have left the account: 1000 − 20 = 980.
    expect(await take()).toMatchObject({ snapshotId: `${UID}-2025-4`, capture: 'saved', data: { month: 4, totalNetWorth: 980 } });
    expect(fake.get(march)).toBeUndefined();
    expect(fake.get(COPY)).toMatchObject({ month: 4, captureDay: '2025-04-01' });
    expect(idsOf('expenses')).toEqual(['april']);
    expect(updatePrices).toHaveBeenCalledTimes(2);
  });

  it('a day that changes twice is an error, with nothing written', async () => {
    let day = 10;
    updatePrices.mockImplementation(async () => {
      setClock(`2025-03-${++day}T18:00:00Z`);
      return { updated: 0, failed: [], message: 'ok', failures: [], anomalies: [] };
    });
    await expect(take()).rejects.toThrow('changed twice');
    expect(fake.get(march)).toBeUndefined();
  });

  it('C24: March read before midnight and published after April’s capture keeps its value; April stays paired', async () => {
    setClock('2025-03-31T21:59:58Z');
    let raced = false;
    around(async (options, go) => {
      if (!options?.readOnly && !raced) {
        raced = true;
        setClock('2025-03-31T22:00:04Z');
        cash(1500);
        await take();
        setClock('2025-03-31T22:00:06Z');
      }
      return go();
    });
    expect(await take()).toMatchObject({ status: 'created', snapshotId: `${UID}-2025-3`, capture: 'superseded', data: { month: 3, totalNetWorth: 1000 } });
    expect(fake.get(march)).toMatchObject({ totalNetWorth: 1000 });
    expect(fake.get(march)).not.toHaveProperty('captureId');
    expect(fake.get(april)).toMatchObject({ totalNetWorth: 1500, captureId: fake.get(COPY)!.captureId });
    expect(fake.get(COPY)).toMatchObject({ month: 4 });
    // Finding 4: March's line must not say that its movements were copied.
    const lines = vi.mocked(console.log).mock.calls.map(([line]) => String(line));
    expect(lines.filter((line) => line.startsWith('Movements copied'))).toHaveLength(1);
    expect(lines.filter((line) => line.startsWith('Snapshot saved without'))).toHaveLength(1);
  });
});

describe('the other writers of the month (B4)', () => {
  const post = (route: typeof manualRoute, body: object) =>
    route(new NextRequest('http://localhost/api', { method: 'POST', headers: { 'content-type': 'application/json', ...bearer(UID) }, body: JSON.stringify({ userId: UID, year: 2025, month: 3, ...body }) }));

  it('a snapshot by hand loses the id, its restore finds it again, the copy never moves', async () => {
    await take();
    const id = fake.get(march)!.captureId;
    const copy = fake.get(COPY);
    const manual = await post(manualRoute, { totalNetWorth: 3000, liquidNetWorth: 3000, illiquidNetWorth: 0, byAssetClass: { cash: 3000 }, replace: true });
    expect(manual.status).toBe(200);
    expect(fake.get(march)).toMatchObject({ totalNetWorth: 3000 });
    expect(fake.get(march)).not.toHaveProperty('captureId');
    expect((await post(restoreRoute, {})).status).toBe(200);
    expect(fake.get(march)).toMatchObject({ totalNetWorth: 1000, captureId: id });
    expect(fake.get(COPY)).toBe(copy);
  });
});
