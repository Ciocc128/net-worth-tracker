/** The write of «Scegli i mesi» (D-CF45): at once on screen, undone when the save fails, quick taps never lost. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MutationObserver, QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

vi.mock('@/lib/services/assetAllocationService', () => ({ setSettings: vi.fn(), getSettings: vi.fn() }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { getSettings, setSettings } from '@/lib/services/assetAllocationService';
import { queryKeys } from '@/lib/query/queryKeys';
import { trendMonthsMutation, type TrendMonthsEdit } from '@/lib/hooks/useTrendMonths';
import type { AssetAllocationSettings, SpendingTrendMonths } from '@/types/assets';

const KEY = queryKeys.settings.all('owner-1');
const SAVED: SpendingTrendMonths = { out: ['2026-01'], in: [] };
const FIRST: SpendingTrendMonths = { out: ['2026-01', '2026-02'], in: [] };
const SECOND: SpendingTrendMonths = { out: ['2026-01', '2026-02', '2026-03'], in: [] };

let client: QueryClient;
const shown = () => client.getQueryData<AssetAllocationSettings>(KEY)?.spendingTrendMonths;
const save = (choice: SpendingTrendMonths, more: Partial<TrendMonthsEdit> = {}) => new MutationObserver(client, trendMonthsMutation(client, 'owner-1')).mutate({ choice, ...more }).catch(() => undefined);

const account = (choice: SpendingTrendMonths) => vi.mocked(getSettings).mockResolvedValue({ spendingTrendMonths: choice } as AssetAllocationSettings);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.mocked(setSettings).mockReset();
  account(SAVED);
  client = new QueryClient();
  client.setQueryData(KEY, { userAge: 40, spendingTrendMonths: SAVED } as AssetAllocationSettings);
});

describe('trendMonthsMutation', () => {
  it('shows the tap before the save answers, writes that key alone, then re-reads', async () => {
    let answer: () => void = () => undefined;
    vi.mocked(setSettings).mockImplementation(() => new Promise<void>((resolve) => (answer = resolve)));
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const done = save(FIRST);
    await vi.waitFor(() => expect(setSettings).toHaveBeenCalledWith('owner-1', { spendingTrendMonths: FIRST }));
    expect(shown()).toEqual(FIRST);
    expect(invalidate).not.toHaveBeenCalled();
    answer();
    await done;
    expect(shown()).toEqual(FIRST);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: KEY });
  });

  it('puts the saved choice back when the save fails, says it, and leaves the other settings alone', async () => {
    vi.mocked(setSettings).mockRejectedValue(new Error('no'));
    await save(FIRST);
    expect(shown()).toEqual(SAVED);
    expect(client.getQueryData<AssetAllocationSettings>(KEY)?.userAge).toBe(40);
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it('keeps the second of two quick taps when only the first save fails: it carries both', async () => {
    vi.mocked(setSettings).mockRejectedValueOnce(new Error('no')).mockResolvedValueOnce(undefined);
    await Promise.all([save(FIRST), save(SECOND)]);
    expect(shown()).toEqual(SECOND);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('goes back to what was SAVED, not to the first tap, when both fail', async () => {
    vi.mocked(setSettings).mockRejectedValue(new Error('no'));
    await Promise.all([save(FIRST), save(SECOND)]);
    expect(shown()).toEqual(SAVED);
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it('keeps a month taken out on another device after this page read the settings (review of CF13)', async () => {
    account({ out: ['2026-01', '2026-11'], in: [] });
    await save(FIRST);
    expect(setSettings).toHaveBeenCalledWith('owner-1', { spendingTrendMonths: { out: ['2026-01', '2026-02', '2026-11'], in: [] } });
    expect(shown()).toEqual({ out: ['2026-01', '2026-02', '2026-11'], in: [] });
  });

  describe('a second tap that undoes the first while its write is in flight (review of CF13)', () => {
    beforeEach(() => {
      vi.mocked(setSettings).mockImplementation(async (_owner, patch) => void account(patch.spendingTrendMonths!));
    });

    it('leaves the month as it was', async () => {
      await Promise.all([save(FIRST), save(SAVED)]);
      expect(setSettings).toHaveBeenLastCalledWith('owner-1', { spendingTrendMonths: SAVED });
      expect(shown()).toEqual(SAVED);
    });

    it('takes a month out again right after «Torna alla proposta»', async () => {
      await Promise.all([save({ out: [], in: [] }, { reset: true }), save(SAVED)]);
      expect(setSettings).toHaveBeenLastCalledWith('owner-1', { spendingTrendMonths: SAVED });
      expect(shown()).toEqual(SAVED);
    });
  });

  it('writes nothing when the account cannot be read again', async () => {
    vi.mocked(getSettings).mockRejectedValue(new Error('no'));
    await save(FIRST);
    expect(setSettings).not.toHaveBeenCalled();
    expect(shown()).toEqual(SAVED);
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it('«Torna alla proposta» clears also what another device chose', async () => {
    account({ out: ['2026-01', '2026-11'], in: [] });
    await save({ out: [], in: [] }, { reset: true });
    expect(setSettings).toHaveBeenCalledWith('owner-1', { spendingTrendMonths: { out: [], in: [] } });
  });
});
