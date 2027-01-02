'use client';

/**
 * The open questions between the registry and the incomes typed by hand, on the LIVE documents: what Dividendi shows and
 * what the dialog asks. Rendimenti's own warning is measured with its figures instead (`lib/utils/incomeReviews.ts`).
 */
import { useCallback, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { dividendStatsQueryKey } from '@/lib/hooks/useDividendStats';
import { useSettings } from '@/lib/hooks/useSettings';
import { queryKeys } from '@/lib/query/queryKeys';
import type { IncomeMatchRequest } from '@/lib/server/validation';
import { getDividendIncomes, sendIncomeMatch } from '@/lib/services/incomeMatchClient';
import { getItalyDateIso, toDate } from '@/lib/utils/dateHelpers';
import { findIncomeReviewCases, linkedIncomeId, type IncomeReviewCase, type MatchableReceipt } from '@/lib/utils/incomeMatching';
import type { Expense } from '@/types/expenses';

const NO_CASES: never[] = [];

export interface IncomeReviewState<R extends MatchableReceipt> {
  cases: IncomeReviewCase<R, Expense>[];
  /** By id, the incomes read; undefined until they are. */
  incomes: Map<string, Expense> | undefined;
  dividendCategoryId: string | undefined;
  isLoading: boolean;
  isError: boolean;
}

/**
 * @param receipts - The owner's whole registry; undefined while it is read
 * @param now - The clock of the page: a payment announced for later asks nothing
 */
export function useIncomeReviews<R extends MatchableReceipt>(ownerId: string | undefined, receipts: R[] | undefined, now: Date): IncomeReviewState<R> {
  const settings = useSettings(ownerId);
  const dividendCategoryId = settings.data?.dividendIncomeCategoryId;
  const today = getItalyDateIso(now);
  const linkedIds = useMemo(() => [...new Set((receipts ?? []).flatMap((receipt) => receipt.matchedExpenseId ?? []))].sort(), [receipts]);
  // Every payment credited by the app: nothing to ask, and nothing to read.
  const mayAsk = useMemo(
    () => linkedIds.length > 0 || (receipts ?? []).some((receipt) => !linkedIncomeId(receipt) && getItalyDateIso(toDate(receipt.paymentDate)) <= today),
    [receipts, linkedIds, today],
  );
  const query = useQuery({
    queryKey: queryKeys.expenses.dividendIncomes(ownerId ?? '', dividendCategoryId ?? '', linkedIds.join(',')),
    queryFn: () => getDividendIncomes(ownerId!, dividendCategoryId!, linkedIds),
    enabled: !!ownerId && !!dividendCategoryId && mayAsk,
    // The evening job writes incomes too, and nothing here hears of it.
    staleTime: 0,
  });
  const rows = query.data;
  const incomes = useMemo(() => (rows ? new Map(rows.map((row) => [row.id, row])) : undefined), [rows]);
  const cases = useMemo(
    () => (rows && receipts ? findIncomeReviewCases({ receipts, incomes: rows, dividendCategoryId, until: today, incomesAreComplete: true }) : NO_CASES),
    [rows, receipts, dividendCategoryId, today],
  );
  return { cases, incomes, dividendCategoryId, isLoading: settings.isLoading || query.isLoading, isError: settings.isError || query.isError };
}

/** Send an answer, then read again the registry where it is on screen: Dividendi's list and Rendimenti's receipts. */
export function useIncomeMatch(ownerId: string | undefined) {
  const queryClient = useQueryClient();
  return useCallback(
    async (request: IncomeMatchRequest) => {
      await sendIncomeMatch(request);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: dividendStatsQueryKey(ownerId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dividendReceipts.all(ownerId ?? '') }),
      ]);
    },
    [queryClient, ownerId],
  );
}
