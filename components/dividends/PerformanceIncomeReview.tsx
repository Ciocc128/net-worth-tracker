'use client';

/**
 * The same question asked from Rendimenti, without leaving it: it reads the registry itself, so the page pays for it
 * only when the reader asks.
 */
import type { RefObject } from 'react';
import { IncomeReviewDialog } from '@/components/dividends/IncomeReviewDialog';
import { useDividendReceipts } from '@/lib/hooks/useDividendReceipts';
import { useIncomeReviews } from '@/lib/hooks/useIncomeReviews';
import type { MatchableReceipt } from '@/lib/utils/incomeMatching';

const NO_RECEIPTS: MatchableReceipt[] = [];

export interface PerformanceIncomeReviewProps {
  open: boolean;
  onClose: () => void;
  ownerId: string;
  /** The incomes the page's warning names, as they were when it was opened. */
  incomeIds: string[];
  blockedReason: string | null;
  now: Date;
  triggerOrigin?: string;
  returnFocusTo?: RefObject<HTMLElement | null>;
}

export function PerformanceIncomeReview({ ownerId, ...dialog }: PerformanceIncomeReviewProps) {
  const query = useDividendReceipts(ownerId);
  const review = useIncomeReviews(ownerId, query.data, dialog.now);
  return (
    <IncomeReviewDialog
      {...dialog}
      ownerId={ownerId}
      review={{ ...review, isLoading: query.isLoading || review.isLoading, isError: query.isError || review.isError }}
      receipts={query.data ?? NO_RECEIPTS}
      nothingLeft="Le risposte sono già salvate: Rendimenti si aggiorna con il prossimo snapshot."
    />
  );
}
