import { beforeEach, describe, expect, it, vi } from 'vitest';

const store: { doc: Record<string, unknown> | null } = { doc: null };
const setMock = vi.fn(async (data: Record<string, unknown>) => {
  store.doc = data;
});
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: { collection: () => ({ doc: () => ({ get: async () => ({ exists: store.doc !== null, data: () => store.doc }), set: setMock }) }) },
}));

import { refreshHicpItalyIfStale } from '@/lib/server/hicpItalyService';

// Header and rows as the ECB writes them (research of 08/12/2026); a row without OBS_STATUS is not kept.
const csv = 'KEY,TIME_PERIOD,OBS_VALUE,OBS_STATUS\nS,2024,1.1,A\nS,2025,1.6,A\nS,2026,3.1,\n';

describe('refreshHicpItalyIfStale (D-BP27)', () => {
  beforeEach(() => {
    store.doc = null;
    setMock.mockClear();
    vi.unstubAllGlobals();
  });

  it('writes year → percent for the observations with a status, once a day', async () => {
    const fetchMock = vi.fn(async (url: string) => (void url, { ok: true, status: 200, text: async () => csv }));
    vi.stubGlobal('fetch', fetchMock);
    const t0 = new Date('2027-01-20T05:00:00Z');
    expect(await refreshHicpItalyIfStale(t0)).toBe(true);
    expect(fetchMock.mock.calls[0][0]).toContain('/HICP/A.IT.N.000000.4D0.AVR?');
    expect(store.doc).toEqual({ years: { '2024': 1.1, '2025': 1.6 }, fetchedAt: t0.toISOString() });
    expect(await refreshHicpItalyIfStale(new Date(t0.getTime() + 19 * 3600_000))).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('a failed read leaves the stored document as it is', async () => {
    store.doc = { years: { '2025': 1.6 }, fetchedAt: '2026-01-01T00:00:00.000Z' };
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503, text: async () => '' })));
    expect(await refreshHicpItalyIfStale(new Date('2027-01-20T05:00:00Z'))).toBe(false);
    expect(setMock).not.toHaveBeenCalled();
  });

  it('keeps the years already stored when a new one arrives', async () => {
    store.doc = { years: { '2023': 5.9 }, fetchedAt: '2026-01-01T00:00:00.000Z' };
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => csv })));
    await refreshHicpItalyIfStale(new Date('2027-01-20T05:00:00Z'));
    expect((store.doc as { years: Record<string, number> }).years).toEqual({ '2023': 5.9, '2024': 1.1, '2025': 1.6 });
  });
});
