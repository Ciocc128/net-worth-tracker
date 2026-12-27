/** The nightly download of the deposit rate history (doc/rendimenti-review/ren18.md § 3; cases F3, F7, F8). */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('server-only', () => ({}));

const store = new Map<string, unknown>();
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: {
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () => ({ exists: store.has(`${name}/${id}`), data: () => store.get(`${name}/${id}`) }),
        set: async (data: unknown) => void store.set(`${name}/${id}`, data),
      }),
    }),
  },
}));

import { refreshEcbRatesIfStale } from '@/lib/server/ecbRatesService';
import { DEPOSIT_SERIES_KEY, isoDayFromNumber, isoDayNumber } from '@/lib/utils/depositRate';

const DOC = 'ecb-rate-cache/deposit-facility';
const NOW = new Date('2026-04-26T18:00:00Z');

function csv(): string {
  const lines = ['KEY,TIME_PERIOD,OBS_VALUE'];
  for (let day = isoDayNumber('1999-01-01'); day <= isoDayNumber('2026-04-26'); day++) {
    lines.push(`${DEPOSIT_SERIES_KEY},${isoDayFromNumber(day)},2`);
  }
  return lines.join('\n');
}

const fetchMock = vi.fn();

beforeEach(() => {
  store.clear();
  store.set('ecb-rate-cache/deposit-rate', { monthlyRates: [] });
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => new Response(csv()));
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('refreshEcbRatesIfStale', () => {
  it('writes its own document and leaves the FRED one alone (F8)', async () => {
    expect(await refreshEcbRatesIfStale(NOW)).toBe(true);
    expect(store.get(DOC)).toEqual({
      schemaVersion: 1,
      segments: [{ from: '1999-01-01', to: '2026-04-26', rate: 2 }],
      reportedThrough: '2026-04-26',
      fetchedAt: NOW.toISOString(),
    });
    expect(store.get('ecb-rate-cache/deposit-rate')).toEqual({ monthlyRates: [] });
  });

  it('F7: a second run an hour later downloads nothing', async () => {
    await refreshEcbRatesIfStale(NOW);
    expect(await refreshEcbRatesIfStale(new Date(NOW.getTime() + 60 * 60 * 1000))).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['HTTP 500', async () => new Response('', { status: 500 })],
    ['a timeout', async () => Promise.reject(new DOMException('timed out', 'TimeoutError'))],
    ['a page of HTML', async () => new Response('<html></html>')],
  ])('F3: %s throws and keeps the stored copy', async (_name, answer) => {
    await refreshEcbRatesIfStale(NOW);
    const before = store.get(DOC);
    fetchMock.mockImplementation(answer);
    await expect(refreshEcbRatesIfStale(new Date(NOW.getTime() + 24 * 60 * 60 * 1000))).rejects.toThrow();
    expect(store.get(DOC)).toBe(before);
  });
});
