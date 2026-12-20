'use client';

/**
 * React Query hooks for the saved rebalance reviews (RC3, `rebalanceReviews`, doc/ribilanciamento-2027/
 * revisione-trimestrale.md § 5.8). `ownerId` is the owner's (`useActiveAccount`). A write invalidates only
 * `queryKeys.rebalanceReviews.byOwner(ownerId)`; the ledger trade a «Registra» creates invalidates its own keys.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query/queryKeys';
import {
  confirmReview,
  deleteReview,
  getRebalanceReviews,
  setReviewOrder,
  skipRemainingReviewOrders,
} from '@/lib/services/rebalanceReviewService';
import type { SavedReviewInput, SavedReviewOrderPatch } from '@/types/rebalanceReview';

export function useRebalanceReviews(ownerId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.rebalanceReviews.byOwner(ownerId || ''),
    queryFn: () => getRebalanceReviews(ownerId!),
    enabled: !!ownerId,
  });
}

export function useRebalanceReviewMutations(ownerId: string) {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: queryKeys.rebalanceReviews.byOwner(ownerId) });
  return {
    confirm: useMutation({ mutationFn: (input: SavedReviewInput) => confirmReview(input), onSuccess: invalidate }),
    setOrder: useMutation({
      mutationFn: ({ reviewId, seq, patch }: { reviewId: string; seq: number; patch: SavedReviewOrderPatch }) => setReviewOrder(reviewId, seq, patch),
      onSuccess: invalidate,
    }),
    skipRemaining: useMutation({
      mutationFn: ({ reviewId, todayIso }: { reviewId: string; todayIso: string }) => skipRemainingReviewOrders(reviewId, todayIso),
      onSuccess: invalidate,
    }),
    remove: useMutation({ mutationFn: (reviewId: string) => deleteReview(reviewId), onSuccess: invalidate }),
  };
}
