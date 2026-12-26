/**
 * The isolation of the in-memory Admin SDK's transactions (REN5 review, T1): the concurrency tests of the payments stand
 * on it, so it must lose no write that Firestore would keep. Figures invented.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { adminDb, fake } from './helpers/adminFake';

const account = adminDb.collection('assets').doc('cash');
const balance = () => fake.get('assets/cash')?.quantity;

/** Adds 10 to the balance it reads. `pause` runs between its read and its write. */
function addTen(pause: () => Promise<unknown> = async () => {}) {
  const body = vi.fn(async (tx: Parameters<Parameters<typeof adminDb.runTransaction>[0]>[0]) => {
    const snap = (await tx.get(account)) as { data: () => { quantity: number } };
    await pause();
    tx.update(account, { quantity: snap.data().quantity + 10 });
  });
  return { body, done: adminDb.runTransaction(body) };
}

beforeEach(() => {
  fake.reset();
  fake.set('assets/cash', { quantity: 100 });
});

describe('adminFake.runTransaction', () => {
  it('keeps both of two increments started together', async () => {
    const [a, b] = [addTen(), addTen()];
    await Promise.all([a.done, b.done]);
    expect(balance()).toBe(120);
    expect(a.body.mock.calls.length + b.body.mock.calls.length).toBeGreaterThan(2);
  });

  it('sees a write that lands right after its read', async () => {
    const get = account.get;
    const source = { ...account, get: async () => {
      const snap = await get();
      if (balance() === 100) fake.set('assets/cash', { quantity: 200 });
      return snap;
    } };
    await adminDb.runTransaction(async (tx) => {
      const snap = (await tx.get(source)) as { data: () => { quantity: number } };
      tx.update(account, { quantity: snap.data().quantity + 10 });
    });
    expect(balance()).toBe(210);
  });

  it('runs again when a query it read gains a document', async () => {
    const cash = adminDb.collection('assets').where('type', '==', 'cash');
    let runs = 0;
    await adminDb.runTransaction(async (tx) => {
      const found = (await tx.get(cash)) as { size: number };
      if (++runs === 1) fake.set('assets/new', { type: 'cash' });
      tx.set(adminDb.collection('counts').doc('cash'), { size: found.size });
    });
    expect(fake.get('counts/cash')).toEqual({ size: 1 });
  });
});
