'use client';

/**
 * The two reads a judgement stands on. Apart from `useExpenses.ts`, which Impostazioni, Analisi and most pages load:
 * only Tracciamento and «Piano dei budget» judge a month (doc/guide/velocita.md).
 */

import { useState } from 'react';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query/queryKeys';
import { useExpensesInRange } from '@/lib/hooks/useExpenses';
import { getExpensesBySpendingMonth } from '@/lib/services/setAsideExpenseService';
import { monthsOfWindow, type ExpenseWindow } from '@/lib/utils/expenseWindows';
import { monthsOfRange } from '@/lib/utils/setAsideRow';
import { isSamePair, nextJudgedPair, type JudgedPair, type ReadState } from '@/lib/utils/judgedPair';
import type { Expense } from '@/types/expenses';

/**
 * The rows set aside in the months of `window`. Not exported: a judgement stands on both reads, so a page takes them
 * from `useJudgedExpenses`.
 */
function useSetAsideExpenses(userId: string | undefined, window: ExpenseWindow) {
  const months = monthsOfWindow(window);
  return useQuery({
    queryKey: queryKeys.expenses.setAside(userId || '', months.from, months.to),
    queryFn: () => getExpensesBySpendingMonth(userId!, monthsOfRange(months)),
    enabled: !!userId,
  });
}

const readState = ({ data, fetchStatus, isError }: UseQueryResult<Expense[]>): ReadState<Expense> => ({
  data,
  // Not `isFetching`: a read paused offline has not answered either.
  busy: fetchStatus !== 'idle',
  failed: isError,
});

/**
 * The rows of a window and the ones set aside in its months, to merge with `mergeRowsById` (doc/impegni-da-pagare
 * § 9.4). `rows` and `setAside` always belong together (lib/utils/judgedPair.ts); `setAside` null = nothing judges a
 * month. The two queries are there for their loading, failure and freshness, never for their `data`.
 */
export function useJudgedExpenses(userId: string | undefined, window: ExpenseWindow) {
  const windowQuery = useExpensesInRange(userId, window);
  const setAsideQuery = useSetAsideExpenses(userId, window);
  const [held, setHeld] = useState<JudgedPair<Expense> | null>(null);
  const key = `${userId ?? ''}|${window.from.toISOString()}|${window.to.toISOString()}`;
  const pair = nextJudgedPair(held, key, readState(windowQuery), readState(setAsideQuery));
  if (!isSamePair(held, pair)) setHeld(pair);
  return { rows: pair.rows, setAside: pair.setAside, windowQuery, setAsideQuery };
}
