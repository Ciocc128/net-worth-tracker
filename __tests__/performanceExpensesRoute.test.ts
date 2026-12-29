/**
 * `POST /api/performance/expenses` on the fake Admin SDK: what it answers, what it reads, and that it
 * writes nothing (doc/rendimenti-review/ren12a.md § 2, case A8). The single snapshot is the emulator's
 * (`ren12aEmulator.test.ts`): the fake has no instants.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { Timestamp } from 'firebase-admin/firestore';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase/config', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('@/lib/firebase/admin', async () => (await import('./helpers/adminFake')).adminModule);

import { bearer, fake } from './helpers/adminFake';
import { POST } from '@/app/api/performance/expenses/route';
import { rebuildAllExpenseTotals } from '@/lib/server/expenseTotals';
import type { PerformanceExpensesAnswer } from '@/lib/utils/performanceExpenses';

const UID = 'owner';
const HOUR = 3_600_000;
const at = (iso: string) => Timestamp.fromDate(new Date(iso));

function store(id: string, amount: number, date: string, updatedAt = at(date)) {
  fake.set(`expenses/${id}`, {
    userId: UID, type: 'income', categoryId: 'stipendio', categoryName: 'Stipendio', amount, currency: 'EUR',
    notes: 'una nota privata', date: at(date), createdAt: at(date), updatedAt,
  });
}

async function ask(body: Record<string, unknown>, headers: Record<string, string> = bearer(UID)) {
  const response = await POST(new NextRequest('http://localhost/api/performance/expenses', { method: 'POST', headers, body: JSON.stringify(body) }));
  return { status: response.status, answer: (await response.json()) as PerformanceExpensesAnswer };
}
const checked = (ago: number) => fake.set(`expense-totals-meta/${UID}`, { userId: UID, lastVerifiedAt: Timestamp.fromDate(new Date(Date.now() - ago)) });

beforeEach(async () => {
  fake.reset();
  fake.allow(UID);
  store('a', 200, '2025-03-10T12:00:00Z');
  store('b', 100, '2025-04-10T12:00:00Z');
  await rebuildAllExpenseTotals(UID);
  checked(HOUR);
  fake.clearLog();
});

describe('POST /api/performance/expenses', () => {
  it('A8 — the fingerprint reads no expense history: the check, one count and the rows just changed', async () => {
    store('b', 150, '2025-04-10T12:00:00Z', Timestamp.now());
    const { status, answer } = await ask({ ownerId: UID, mode: 'fingerprint' });
    expect(status).toBe(200);
    expect(answer).toEqual({ fingerprint: expect.stringMatching(/^v\d+n2c/), capture: expect.objectContaining({ state: 'none' }) });
    expect(fake.reads.filter((path) => !path.startsWith('allowed-users/')).sort((a, b) => a.localeCompare(b))).toEqual(['aggregate:expenses', `expense-totals-meta/${UID}`, 'expenses/b', expect.stringMatching(`^monthly-snapshots/${UID}-`), `snapshot-captures/${UID}`]);
    expect(fake.writes).toEqual([]);
  });

  it('gives the closed months as totals under the fingerprint of the first question, without a private field', async () => {
    const { answer: asked } = await ask({ ownerId: UID, mode: 'fingerprint' });
    const { answer } = await ask({ ownerId: UID, mode: 'flows' });
    expect(answer.fingerprint).toBe(asked.fingerprint);
    expect(answer.rows!.map((row) => [row.amount, row.aggregateCount]).sort()).toEqual([[100, 1], [200, 1]]);
    expect(JSON.stringify(answer)).not.toContain('nota privata');
    expect(fake.writes).toEqual([]);
  });

  it('reads the rows of a year whose total does not agree, and only of that year', async () => {
    store('c', 50, '2024-05-10T12:00:00Z');
    await rebuildAllExpenseTotals(UID);
    fake.docs.delete('expenses/b'); // no rebuild: April 2025 still says one row
    const { answer } = await ask({ ownerId: UID, mode: 'flows' });
    const rows = answer.rows!.map((row) => ({ amount: row.amount, total: row.aggregateCount !== undefined }));
    expect(rows).toHaveLength(2);
    expect(rows).toContainEqual({ amount: 200, total: false });
    expect(rows).toContainEqual({ amount: 50, total: true });
  });

  it('answers the rows and no fingerprint when the account was never checked', async () => {
    fake.docs.delete(`expense-totals-meta/${UID}`);
    expect((await ask({ ownerId: UID, mode: 'fingerprint' })).answer).toMatchObject({ fingerprint: null, capture: { state: 'none' } });
    const { answer } = await ask({ ownerId: UID, mode: 'flows' });
    expect(answer.fingerprint).toBeNull();
    // Nobody vouches: no total is used.
    expect(answer.rows!.every((row) => row.aggregateCount === undefined)).toBe(true);
    expect(answer.rows).toHaveLength(2);
  });

  it('refuses a stranger and a body it does not know', async () => {
    fake.allow('stranger');
    expect((await ask({ ownerId: UID, mode: 'flows' }, bearer('stranger'))).status).toBe(403);
    expect((await ask({ ownerId: UID, mode: 'everything' })).status).toBe(400);
    expect((await ask({ ownerId: UID, mode: 'flows', userId: 'other' })).status).toBe(400);
  });
});
