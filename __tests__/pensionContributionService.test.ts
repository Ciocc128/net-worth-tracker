import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * The browser half of the pension contributions: the list, and the two writes the server does. What the writes move is
 * pinned by `pensionContributionUseCase.test.ts`.
 */

const getDocsMock = vi.fn();
const fetchMock = vi.fn();

vi.mock('@/lib/firebase/config', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, name: string) => ({ collectionName: name }),
  doc: (_db: unknown, name: string, id: string) => ({ collectionName: name, id }),
  getDocs: (...args: unknown[]) => getDocsMock(...args),
  updateDoc: vi.fn(),
  query: (ref: unknown, ...constraints: unknown[]) => ({ ref, constraints }),
  where: (field: string, op: string, value: unknown) => ({ field, op, value }),
}));
vi.mock('@/lib/services/assetService', () => ({ getAssetById: vi.fn() }));
vi.mock('@/lib/services/dashboardOverviewInvalidation', () => ({ invalidateDashboardOverviewSummary: vi.fn() }));
vi.mock('@/lib/utils/authFetch', () => ({ authenticatedFetch: (...args: unknown[]) => fetchMock(...args) }));

import { describeWriteError } from '@/lib/utils/dialogNarrative';
import {
  getPensionContributions,
  recordPensionContribution,
  deletePensionContribution,
} from '@/lib/services/pensionContributionService';

const USER_ID = 'user-1';
const FUND_ID = 'fund-1';

beforeEach(() => vi.clearAllMocks());

// ─── getPensionContributions ─────────────────────────────────────────────────

describe('getPensionContributions', () => {
  function stubDocs(docs: { id: string; data: Record<string, unknown> }[]) {
    getDocsMock.mockResolvedValue({ docs: docs.map((d) => ({ id: d.id, data: () => d.data })) });
  }

  it('should query with equality filters only and sort newest first in memory', async () => {
    // Arrange: returned out of order, as an unordered Firestore query would.
    stubDocs([
      {
        id: 'old',
        data: {
          userId: USER_ID,
          assetId: FUND_ID,
          source: 'tfr',
          amount: 1000,
          date: new Date(2025, 0, 10),
          taxYear: 2025,
          deductible: false,
          createdAt: new Date(2025, 0, 10),
        },
      },
      {
        id: 'recent',
        data: {
          userId: USER_ID,
          assetId: FUND_ID,
          source: 'voluntary',
          amount: 500,
          date: new Date(2026, 5, 15),
          taxYear: 2026,
          deductible: true,
          createdAt: new Date(2026, 5, 15),
        },
      },
    ]);

    // Act
    const contributions = await getPensionContributions(USER_ID);

    // Assert: in-memory ordering, and no orderBy constraint was ever built.
    expect(contributions.map((c) => c.id)).toEqual(['recent', 'old']);
    const { constraints } = getDocsMock.mock.calls[0][0] as { constraints: unknown[] };
    expect(constraints).toEqual([{ field: 'userId', op: '==', value: USER_ID }]);
  });

  it('should add the assetId filter when scoped to one fund', async () => {
    stubDocs([]);

    await getPensionContributions(USER_ID, FUND_ID);

    const { constraints } = getDocsMock.mock.calls[0][0] as { constraints: unknown[] };
    expect(constraints).toEqual([
      { field: 'userId', op: '==', value: USER_ID },
      { field: 'assetId', op: '==', value: FUND_ID },
    ]);
  });
});

describe('the writes', () => {
  const input = { assetId: FUND_ID, source: 'tfr' as const, amount: 100, date: new Date('2026-03-16T00:00:00Z') };

  it('sends a contribution to the server and returns its id', async () => {
    fetchMock.mockResolvedValue(Response.json({ contributionId: 'c' }));
    expect(await recordPensionContribution(USER_ID, input)).toBe('c');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/pension/contributions');
    expect(JSON.parse(init.body)).toEqual({ userId: USER_ID, contribution: { ...input, date: '2026-03-16T00:00:00.000Z' } });
  });

  it('deletes by id', async () => {
    fetchMock.mockResolvedValue(Response.json({ success: true }));
    await deletePensionContribution('c');
    expect(fetchMock).toHaveBeenCalledWith('/api/pension/contributions/c', { method: 'DELETE' });
  });

  it('carries the sentence the server wrote for the reader, and keeps a technical one apart', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ userMessage: 'Il versamento è già stato eliminato.' }, { status: 404 }));
    expect(describeWriteError(await deletePensionContribution('c').catch((error) => error))).toBe('Il versamento è già stato eliminato.');
    fetchMock.mockResolvedValueOnce(new Response('boom', { status: 500 }));
    const failure = await recordPensionContribution(USER_ID, input).catch((error) => error);
    expect(describeWriteError(failure)).not.toBe(failure.message);
  });
});
