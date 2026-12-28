'use client';

/**
 * React Query hooks for the Buste paga collections (doc/buste-paga/README.md § 10.2).
 *
 * `uid` is the SIGNED-IN user's (`useAuth().user.uid`), never the account's `ownerId`: a payslip belongs to
 * who uploaded it (D-BP6). The keys are NOT in `PERSISTED_QUERY_PREFIXES`, so none of this reaches IndexedDB.
 * Every write invalidates the whole `['payslips', uid]` prefix.
 */
import { mutationOptions, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query/queryKeys';
import {
  closePayslipYear,
  writePayslipCuFigures,
  deletePayslip,
  getPayslipSettings,
  listPayslips,
  reopenPayslipYear,
  savePayslip,
  setPayslipSettlementYear,
  updatePayslip,
  updatePayslipSettings,
  type NewEmployer,
  type PayslipDraft,
  type PayslipUpload,
} from '@/lib/services/payslipService';
import { getHicpItaly } from '@/lib/services/hicpReadService';
import type { ClosedTaxYear, Payslip, PayslipSettings } from '@/types/payslip';
import type { CuFigures } from '@/lib/payslips/summary/cuFigures';

export function usePayslips(uid: string | undefined, year?: number) {
  return useQuery({
    queryKey: queryKeys.payslips.byYear(uid || '', year ?? 'all'),
    queryFn: () => listPayslips(uid!, year),
    enabled: !!uid,
  });
}

export function usePayslipSettings(uid: string | undefined) {
  return useQuery({
    queryKey: queryKeys.payslipSettings.byUser(uid || ''),
    queryFn: () => getPayslipSettings(uid!),
    enabled: !!uid,
  });
}

export function useSavePayslip(uid: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ draft, upload, employer }: { draft: PayslipDraft; upload?: PayslipUpload; employer?: NewEmployer }) =>
      savePayslip(uid, draft, upload, employer),
    // Awaited: the next file of an upload batch is checked against the payslips saved so far (Q6, Q8), so the list
    // must be fresh when `mutateAsync` resolves.
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.payslips.all(uid) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.payslipSettings.byUser(uid) }),
      ]),
  });
}

export function useUpdatePayslip(uid: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<Omit<Payslip, 'id' | 'userId' | 'createdAt' | 'updatedAt'>> }) =>
      updatePayslip(id, patch),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.payslips.all(uid) }),
  });
}

/** § 20.4 R1: confirm (or take away) the year of a payslip's row C. */
export function useSetSettlementYear(uid: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, year }: { id: string; year: number | null }) => setPayslipSettlementYear(id, year),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.payslips.all(uid) }),
  });
}

/**
 * The delete unlinks an income row of Cashflow, and `matchIncomeRow` leaves out a row linked to another payslip: with the old
 * copy in memory the same PDF loaded again proposed «Crea» and credited the net pay twice. Awaited, so the rows are read
 * again when `mutateAsync` resolves, also for a «Sostituisci» whose save then fails.
 */
export function deletePayslipOptions(queryClient: QueryClient, uid: string) {
  return mutationOptions({
    mutationFn: ({ id }: Pick<Payslip, 'id' | 'accountId'>) => deletePayslip(id),
    onSuccess: (_unlinked, { accountId }) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.payslips.all(uid) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.expenses.all(accountId) }),
      ]),
  });
}

export function useDeletePayslip(uid: string) {
  return useMutation(deletePayslipOptions(useQueryClient(), uid));
}

export function useUpdatePayslipSettings(uid: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<Omit<PayslipSettings, 'userId'>>) => updatePayslipSettings(uid, patch),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.payslipSettings.byUser(uid) }),
  });
}

/** «Chiudi il {N}» (§ 20.4 R5): writes the snapshot of one year. */
export function useCloseYear(uid: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ year, snapshot }: { year: number; snapshot: ClosedTaxYear }) => closePayslipYear(uid, year, snapshot),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.payslipSettings.byUser(uid) }),
  });
}

/** «Riapri» (§ 20.4 R5): deletes the snapshot of one year. */
export function useReopenYear(uid: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (year: number) => reopenPayslipYear(uid, year),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.payslipSettings.byUser(uid) }),
  });
}

/** «Scrivi le cifre della CU» (§ 20.4 R9): writes the CU's figures of one closed year. */
export function useWriteCuFigures(uid: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ year, cu }: { year: number; cu: CuFigures }) => writePayslipCuFigures(uid, year, cu),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.payslipSettings.byUser(uid) }),
  });
}

/** The annual HICP of Italy for the RAL's real growth (D-BP27): a global document, not the person's data. */
export function useHicpItaly(enabled: boolean) {
  return useQuery({
    queryKey: ['hicp-italy'],
    queryFn: getHicpItaly,
    enabled,
    staleTime: 24 * 60 * 60 * 1000,
  });
}
