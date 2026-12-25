'use client';

/**
 * The months the reader chose for the mean of «Andamento del mese», in the account's settings (D-CF45), so the Mac and
 * the phone say one mean. A tap shows at once in the settings cache; the write reads the document again and lays the
 * change over it, because the cache can be minutes old and the other device may have chosen meanwhile. Every write of a
 * burst carries the taps not saved yet, so the last one says it all, and only its failure puts the saved choice back.
 */

import { useMutation, useQueryClient, type MutationOptions, type QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useSettings } from '@/lib/hooks/useSettings';
import { queryKeys } from '@/lib/query/queryKeys';
import { getSettings, setSettings } from '@/lib/services/assetAllocationService';
import { describeWriteError } from '@/lib/utils/dialogNarrative';
import { NO_TREND_CHOICE, rebaseTrendMonths } from '@/lib/utils/trendMonths';
import type { AssetAllocationSettings, SpendingTrendMonths } from '@/types/assets';

export interface TrendMonthsState {
  choice: SpendingTrendMonths;
  /** False until the settings have answered, or failed: the tile waits, so its figures never change under the eyes. */
  settled: boolean;
  /** The settings could not be read: the proposal holds and nothing can be chosen (a write would erase the stored choice). */
  failed: boolean;
  save: (edit: TrendMonthsEdit) => void;
}

export interface TrendMonthsEdit {
  /** The choice as the reader sees it after the tap. */
  choice: SpendingTrendMonths;
  /** «Torna alla proposta»: every stored choice goes, also one this page has not read yet. */
  reset?: boolean;
}

/**
 * The last SAVED choice as the reader saw it, per client and owner, from the first tap of a burst until it has settled.
 * Not the mutation's own context: two taps in one tick both start before either context exists.
 */
const savedChoices = new WeakMap<QueryClient, Map<string, SpendingTrendMonths | undefined>>();

/** The write, apart from React so its order of events is tested (`__tests__/useTrendMonths.test.ts`). */
export function trendMonthsMutation(queryClient: QueryClient, ownerId: string): MutationOptions<SpendingTrendMonths, Error, TrendMonthsEdit, unknown> {
  const settingsKey = queryKeys.settings.all(ownerId);
  const mutationKey = ['trend-months', ownerId];
  const saved = savedChoices.get(queryClient) ?? new Map<string, SpendingTrendMonths | undefined>();
  savedChoices.set(queryClient, saved);
  const isLastInFlight = () => queryClient.isMutating({ mutationKey }) === 1;
  return {
    mutationKey,
    // One write at a time, in the order of the taps.
    scope: { id: `trend-months-${ownerId}` },
    mutationFn: async ({ choice, reset }) => {
      const written = reset
        ? NO_TREND_CHOICE
        : rebaseTrendMonths((await getSettings(ownerId))?.spendingTrendMonths ?? NO_TREND_CHOICE, saved.get(ownerId) ?? NO_TREND_CHOICE, choice);
      await setSettings(ownerId, { spendingTrendMonths: written });
      // The next tap of the burst starts from here, or one that undoes this tap would look like no change. `choice`, not
      // `written`: the taps are compared with what the reader saw, never with another device's months.
      saved.set(ownerId, choice);
      return written;
    },
    onMutate: async ({ choice }) => {
      const before = queryClient.getQueryData<AssetAllocationSettings | null>(settingsKey);
      if (!saved.has(ownerId)) saved.set(ownerId, before?.spendingTrendMonths);
      queryClient.setQueryData<AssetAllocationSettings | null>(settingsKey, () => ({ ...(before as AssetAllocationSettings), spendingTrendMonths: choice }));
      // A read that left before the tap would bring the old choice back.
      await queryClient.cancelQueries({ queryKey: settingsKey }, { revert: false });
    },
    onSuccess: (written) => {
      if (!isLastInFlight()) return;
      queryClient.setQueryData<AssetAllocationSettings | null>(settingsKey, (now) => ({ ...(now as AssetAllocationSettings), spendingTrendMonths: written }));
    },
    onError: (error) => {
      if (!isLastInFlight()) return;
      queryClient.setQueryData<AssetAllocationSettings | null>(settingsKey, (now) => ({ ...(now as AssetAllocationSettings), spendingTrendMonths: saved.get(ownerId) }));
      toast.error(describeWriteError(error));
    },
    onSettled: () => {
      if (!isLastInFlight()) return;
      saved.delete(ownerId);
      void queryClient.invalidateQueries({ queryKey: settingsKey });
    },
  };
}

export function useTrendMonths(ownerId: string | undefined): TrendMonthsState {
  const queryClient = useQueryClient();
  const { data: settings, isError } = useSettings(ownerId);
  const { mutate } = useMutation(trendMonthsMutation(queryClient, ownerId ?? ''));
  return {
    choice: settings?.spendingTrendMonths ?? NO_TREND_CHOICE,
    settled: settings !== undefined || isError,
    failed: isError && settings === undefined,
    save: mutate,
  };
}
