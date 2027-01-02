import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The browser's reads and answers for a payment to check (doc/rendimenti-review/ren1.md § 3.3). */

const { getDoc, getDocs, authenticatedFetch } = vi.hoisted(() => ({ getDoc: vi.fn(), getDocs: vi.fn(), authenticatedFetch: vi.fn() }));
vi.mock('@/lib/firebase/config', () => ({ auth: {}, db: {} }));
vi.mock('firebase/firestore', async (original) => ({
  ...(await original<typeof import('firebase/firestore')>()),
  collection: () => 'expenses', query: (...parts: unknown[]) => parts, where: (...parts: unknown[]) => parts, doc: (_db: unknown, _name: string, id: string) => id, getDoc, getDocs,
}));
vi.mock('@/lib/utils/authFetch', () => ({ authenticatedFetch }));

import { Timestamp } from 'firebase/firestore';
import { getDividendIncomes, sendIncomeMatch } from '@/lib/services/incomeMatchClient';
import { describeWriteError } from '@/lib/utils/dialogNarrative';

const snap = (id: string, data?: object) => ({ id, data: () => data });
const row = (categoryId: string) => ({ userId: 'u', type: 'income', categoryId, amount: 37, date: Timestamp.fromDate(new Date('2026-06-10T10:00:00Z')) });

beforeEach(() => vi.resetAllMocks());

describe('getDividendIncomes', () => {
  it('reads one by one only the linked rows that left the category', async () => {
    getDocs.mockResolvedValue({ docs: [snap('in', row('div'))] });
    getDoc.mockResolvedValue(snap('moved', row('other')));
    expect((await getDividendIncomes('u', 'div', ['in', 'moved'])).map((r) => r.id)).toEqual(['in', 'moved']);
    expect(getDoc.mock.calls).toEqual([['moved']]);
  });

  it('a deleted row, which the rules answer with a refusal, is simply not there', async () => {
    getDocs.mockResolvedValue({ docs: [] });
    getDoc.mockRejectedValue(Object.assign(new Error('denied'), { code: 'permission-denied' }));
    expect(await getDividendIncomes('u', 'div', ['gone'])).toEqual([]);
  });

  it('with no dividend category in the settings the linked rows are read all the same', async () => {
    getDoc.mockImplementation(async (id: string) => (id === 'kept' ? snap('kept', row('div')) : Promise.reject(Object.assign(new Error('denied'), { code: 'permission-denied' }))));
    expect((await getDividendIncomes('u', undefined, ['kept', 'gone'])).map((r) => r.id)).toEqual(['kept']);
    expect(getDocs).not.toHaveBeenCalled();
  });

  it('a failed read is never a deleted row', async () => {
    getDocs.mockResolvedValue({ docs: [] });
    getDoc.mockRejectedValue(Object.assign(new Error('offline'), { code: 'unavailable' }));
    await expect(getDividendIncomes('u', 'div', ['x'])).rejects.toThrow('offline');
  });
});

describe('sendIncomeMatch', () => {
  const request = { action: 'unlink' as const, userId: 'u', incomeId: 'x', incomeVersion: null, linked: [{ id: 'a', version: 'v' }] };

  it('passes on the sentence the server wrote for the reader, and never its error', async () => {
    authenticatedFetch.mockResolvedValue({ ok: false, json: async () => ({ userMessage: 'I dati sono cambiati.' }) });
    expect(describeWriteError(await sendIncomeMatch(request).catch((e: unknown) => e))).toBe('I dati sono cambiati.');
    authenticatedFetch.mockResolvedValue({ ok: false, json: async () => ({ error: 'boom' }) });
    expect(describeWriteError(await sendIncomeMatch(request).catch((e: unknown) => e))).not.toContain('boom');
  });
});
