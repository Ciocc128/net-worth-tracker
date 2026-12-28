'use client';

/**
 * The payslip's salary in Cashflow (doc/buste-paga/README.md § 21.6, DB3): what the review and the detail need to show the
 * «Cashflow» box — the link, the rows of the payslip's month, the match — and the mutation that writes it.
 *
 * The rows are the ACCOUNT's (`ownerId` = `payslip.accountId`), read through the shared expenses window key, so every expense
 * write elsewhere refreshes them and this write refreshes every page of Cashflow.
 */
import { useMemo } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useExpenseCategories, useExpensesInRange } from '@/lib/hooks/useExpenses';
import { useAssets } from '@/lib/hooks/useAssets';
import { queryKeys } from '@/lib/query/queryKeys';
import { applyPayslipToIncome, type ApplyPayslipIncomeInput } from '@/lib/services/payslipIncome';
import { incomeLinkOf, matchIncomeRow, payslipMonthWindow, type IncomeMatch, type PayslipIncomeSource } from '@/lib/utils/payslipIncome';
import type { PayslipCashflowIncome, PayslipSettings } from '@/types/payslip';

export interface PayslipIncomePlan {
  link: PayslipCashflowIncome | undefined;
  match: IncomeMatch;
  /** The rows of the month are being read, again too: the box waits rather than proposing «Crea» on an old copy. */
  loading: boolean;
  categoryName: string;
  subCategoryName?: string;
  accountName(id: string | undefined): string | undefined;
}

export function usePayslipIncomePlan(
  ownerId: string | undefined,
  settings: PayslipSettings | null | undefined,
  source: PayslipIncomeSource | null,
  freePayslipIds: readonly string[] = [],
): PayslipIncomePlan {
  const link = source ? incomeLinkOf(settings, source.employerId) : undefined;
  const enabled = !!link && !!source && source.sequence <= 1;
  const rows = useExpensesInRange(ownerId, enabled && source ? payslipMonthWindow(source.period) : null, { enabled });
  const categories = useExpenseCategories(ownerId, { enabled });
  const assets = useAssets(ownerId, { enabled });
  const freeKey = freePayslipIds.join('|');

  return useMemo(() => {
    const category = categories.data?.find((c) => c.id === link?.categoryId);
    const sub = link?.subCategoryId ? category?.subCategories.find((s) => s.id === link.subCategoryId) : undefined;
    const match: IncomeMatch = !source || !link ? { kind: 'none' } : matchIncomeRow(rows.data ?? [], link, source, freeKey ? freeKey.split('|') : []);
    return {
      link,
      match,
      loading: enabled && (rows.isFetching || categories.isLoading),
      categoryName: category?.name ?? 'Categoria collegata',
      subCategoryName: sub?.name,
      accountName: (id: string | undefined) => (id ? assets.data?.find((a) => a.id === id)?.name : undefined),
    };
  }, [categories.data, categories.isLoading, link, source, rows.data, rows.isFetching, freeKey, enabled, assets.data]);
}

/** Writes the income row; refreshes Cashflow, the accounts, the Panoramica and the payslips (the new pointer). */
export function useApplyPayslipIncome(uid: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ApplyPayslipIncomeInput) => applyPayslipToIncome(input),
    onSuccess: (result, input) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.expenses.all(input.ownerId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.overview(input.ownerId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.payslips.all(uid) }),
        result.balancesMoved ? queryClient.invalidateQueries({ queryKey: queryKeys.assets.all(input.ownerId) }) : Promise.resolve(),
      ]),
    // Refused because the row changed meanwhile: «Riprova» must start from the row as it is now.
    onError: (_error, input) => queryClient.invalidateQueries({ queryKey: queryKeys.expenses.all(input.ownerId) }),
  });
}
