'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query/queryKeys';
import { useExpensesInRange } from '@/lib/hooks/useExpenses';
import { getExpensesByRecurringParentId } from '@/lib/services/expenseService';
import { reminderWindow } from '@/lib/utils/expenseWindows';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import { selectDebitChecks, selectPaymentChecks, selectSeriesEnds, type SeriesEnd } from '@/lib/utils/recurringReminders';
import type { Expense } from '@/types/expenses';

export interface RecurringReminders {
  /** The series rows that ask «è arrivato?», newest day first. */
  checks: Expense[];
  /** The single rows that ask «hai pagato?», newest day first. */
  payments: Expense[];
  /** The series that ask «la rinnovi?», soonest end first. */
  ends: SeriesEnd[];
  todayIso: string;
  /** Every row of the window: «Impegni da pagare» reads them too, so it costs no read of its own. */
  rows: Expense[];
}

/**
 * The tile «Da controllare»'s data (doc/promemoria-ricorrenze § 5.6, § 5.8): ONE window read
 * (`reminderWindow`, under `queryKeys.expenses`, so every expense write refreshes it) and, only for
 * a series that ends soon and carries no `recurringTerm`, one read of the whole series to know where
 * it started. A failed or pending read gives `null` — never a half tile.
 */
export function useRecurringReminders(ownerId: string | undefined, now: Date, enabled: boolean): RecurringReminders | null {
  const window = useMemo(() => reminderWindow(now), [now]);
  const todayIso = getItalyDateIso(now);
  const query = useExpensesInRange(ownerId, window, { enabled });
  const rows = query.data;

  const checks = useMemo(() => (rows ? selectDebitChecks(rows, todayIso) : []), [rows, todayIso]);
  const payments = useMemo(() => (rows ? selectPaymentChecks(rows, todayIso) : []), [rows, todayIso]);
  const firstPass = useMemo(() => (rows ? selectSeriesEnds(rows, todayIso) : []), [rows, todayIso]);
  const unknownTerm = useMemo(
    () => firstPass.filter((end) => end.term === null).map((end) => end.parentId).sort(),
    [firstPass],
  );

  const firstDaysQuery = useQuery({
    queryKey: [...queryKeys.expenses.all(ownerId ?? ''), 'series-first-days', unknownTerm.join(',')],
    queryFn: async () => {
      const map = new Map<string, string>();
      for (const parentId of unknownTerm) {
        const series = await getExpensesByRecurringParentId(ownerId!, parentId);
        const days = series.map((row) => getItalyDateIso(row.date)).sort();
        if (days.length > 0) map.set(parentId, days[0]);
      }
      return map;
    },
    enabled: !!ownerId && enabled && unknownTerm.length > 0,
  });

  const ends = useMemo(
    () => (rows ? selectSeriesEnds(rows, todayIso, firstDaysQuery.data ?? new Map()) : []),
    [rows, todayIso, firstDaysQuery.data],
  );

  const failed = query.isError;
  // One object until a read changes, so a reader can memoise on it.
  return useMemo(
    () => (!enabled || !rows || failed ? null : { checks, payments, ends, todayIso, rows }),
    [enabled, rows, failed, checks, payments, ends, todayIso],
  );
}
