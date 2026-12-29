'use client';

/**
 * React Query hooks for the asset trade ledger (Registro operazioni asset).
 *
 * Mutations invalidate a TRIPLE: assetTransactions.all + assets.all + dashboard.overview. The dual
 * asset/overview rule becomes a triple here because a trade's optional cash settlement moves a cash
 * asset balance, so both the hero total and the asset table change. Demo mode is gated at the UI (button
 * disable), like every other mutation — not here.
 */

import { queryOptions, useQuery, useMutation, useIsMutating, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { datedRead } from '@/lib/query/listReads';
import { queryKeys } from '@/lib/query/queryKeys';
import {
  getAssetTransactions,
  getAssetLedgerMeta,
  createAssetTransaction,
  updateAssetTransaction,
  deleteAssetTransaction,
  type AssetTransactionMutationResult,
  type PlanLinkRequest,
} from '@/lib/services/assetTransactionService';
import type { AssetTransactionFormData, AssetTransactionUpdate } from '@/types/assetTransactions';

/**
 * List ledger trades for an owner, optionally scoped to one asset.
 *
 * For a lazily-opened movements dialog pass `{ enabled: isOpen }` so the query fires only when the
 * dialog is open (the exposure/lazy-load precedent).
 */
export function useAssetTransactions(
  ownerId: string | undefined,
  assetId?: string,
  options?: { enabled?: boolean }
) {
  return useQuery({
    ...assetTransactionsQueryOptions(ownerId || '', assetId),
    enabled: !!ownerId && (options?.enabled ?? true),
  });
}

/** The ledger query as options, for an imperative `queryClient.fetchQuery` on the hook's own cache. */
export function assetTransactionsQueryOptions(ownerId: string, assetId?: string) {
  return queryOptions({
    queryKey: assetId
      ? queryKeys.assetTransactions.byAsset(ownerId, assetId)
      : queryKeys.assetTransactions.all(ownerId),
    queryFn: datedRead(() => getAssetTransactions(ownerId, assetId)),
  });
}

/** The per-user ledger metadata doc; `data === null` means migration has not run yet. */
export function useAssetLedgerMeta(ownerId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.assetTransactions.meta(ownerId || ''),
    queryFn: () => getAssetLedgerMeta(ownerId!),
    enabled: !!ownerId,
  });
}

/**
 * Invalidate the trade list, the asset table, and the overview hero after a trade mutation. On `onSettled`,
 * a failure included: a trade can be saved and its answer lost, and the rows must say so.
 */
function invalidateTradeCaches(queryClient: QueryClient, ownerId: string): Promise<unknown> {
  const reread = (queryKey: readonly unknown[]) => queryClient.invalidateQueries({ queryKey });
  return Promise.all([
    // assetTransactions.all is a prefix of byAsset → this also refreshes any open movements list.
    reread(queryKeys.assetTransactions.all(ownerId)),
    reread(queryKeys.assets.all(ownerId)),
    // A trade's fee is a cashflow row the server writes with it.
    reread(queryKeys.expenses.all(ownerId)),
    reread(queryKeys.dashboard.overview(ownerId)),
    // «Registra» from Accumulo closes the plan's line in the same write.
    reread(queryKeys.accumulationPlans.all(ownerId)),
  ]);
}

/** A saved trade whose scheduled payments did not follow it: the figures stand on them until they are corrected. */
function noticeUnsyncedPayments(result: AssetTransactionMutationResult): void {
  if (result.paymentsSynced !== false) return;
  toast.warning('Operazione salvata. I proventi in calendario di questo strumento non sono stati aggiornati: controllali in Dividendi.');
}

/**
 * Trade writes of this account still in flight. A window locks its trade actions on it: the editor
 * can be closed while its write is still running, and the reads are idle (and old) until it lands.
 */
export function usePendingTradeWrites(ownerId: string | undefined): number {
  return useIsMutating({ mutationKey: queryKeys.assetTransactions.all(ownerId || '') });
}

export function useCreateAssetTransaction(ownerId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: queryKeys.assetTransactions.all(ownerId),
    mutationFn: ({ withOpening, planLink, ...data }: AssetTransactionFormData & { withOpening?: boolean; planLink?: PlanLinkRequest }) =>
      createAssetTransaction(ownerId, data, { withOpening, planLink }),
    onSuccess: noticeUnsyncedPayments,
    // A plan's line: pending until everything is re-read, so the next one starts from the plan's new version.
    onSettled: (_result, _error, { planLink }) => {
      const reread = invalidateTradeCaches(queryClient, ownerId);
      return planLink ? reread : undefined;
    },
  });
}

export function useUpdateAssetTransaction(ownerId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: queryKeys.assetTransactions.all(ownerId),
    mutationFn: ({
      transactionId,
      updates,
    }: {
      transactionId: string;
      updates: AssetTransactionUpdate;
    }) => updateAssetTransaction(ownerId, transactionId, updates),
    onSuccess: noticeUnsyncedPayments,
    onSettled: () => void invalidateTradeCaches(queryClient, ownerId),
  });
}

export function useDeleteAssetTransaction(ownerId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: queryKeys.assetTransactions.all(ownerId),
    mutationFn: (transactionId: string) => deleteAssetTransaction(ownerId, transactionId),
    onSuccess: noticeUnsyncedPayments,
    onSettled: () => void invalidateTradeCaches(queryClient, ownerId),
  });
}
