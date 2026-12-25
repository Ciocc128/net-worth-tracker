/** The write of «Scegli i mesi» (D-CF45): at once on screen, undone when the save fails, quick taps never lost. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MutationObserver, QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

vi.mock('@/lib/services/assetAllocationService', () => ({ setSettings: vi.fn(), getSettings: vi.fn() }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { setSettings } from '@/lib/services/assetAllocationService';
import { queryKeys } from '@/lib/query/queryKeys';
import { trendMonthsMutation } from '@/lib/hooks/useTrendMonths';
import type { AssetAllocationSettings, SpendingTrendMonths } from '@/types/assets';

const KEY = queryKeys.settings.all('owner-1');
const SAVED: SpendingTrendMonths = { out: ['2026-01'], in: [] };
const FIRST: SpendingTrendMonths = { out: ['2026-01', '2026-02'], in: [] };
const SECOND: SpendingTrendMonths = { out: ['2026-01', '2026-02', '2026-03'], in: [] };

let client: QueryClient;
const shown = () => client.getQueryData<AssetAllocationSettings>(KEY)?.spendingTrendMonths;
const save = (choice: SpendingTrendMonths) => new MutationObserver(client, trendMonthsMutation(client, 'owner-1')).mutate(choice).catch(() => undefined);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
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
});
