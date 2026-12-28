'use client';

/**
 * The account's open plan with its LIVE calendar (doc/accumulo-semplice/README.md § 5.1): Allocazione computes it
 * once and hands it to every reader — chain, verdicts, the month's installment, calendar, classes, review — so no
 * two of them can print different figures. It writes nothing.
 */
import { useCallback, useMemo, useState } from 'react';
import type { Asset } from '@/types/assets';
import type { AssetTransaction } from '@/types/assetTransactions';
import { useAssetTransactions } from '@/lib/hooks/useAssetTransactions';
import { useOpenAccumuloPlan } from '@/lib/hooks/useOpenAccumuloPlan';
import { calculateAssetValue } from '@/lib/services/assetService';
import { resolveLivePlan, type LivePlan } from '@/lib/utils/accumulationLivePlan';
import { unitPriceEur } from '@/lib/utils/accumulationPlanUtils';

const NO_TRANSACTIONS: AssetTransaction[] = [];
const DEPS = { valueOf: calculateAssetValue, priceOf: unitPriceEur };

export interface LiveAccumulo extends ReturnType<typeof useOpenAccumuloPlan> {
  /** Absent without an open plan. */
  live: LivePlan | undefined;
  transactions: AssetTransaction[];
  /** The lines whose proposed trade the reader turned down: kept while the page is open, never written. */
  ignored: ReadonlySet<string>;
  ignore: (lineKey: string) => void;
}

/** `assetsReady`: the prices and balances are read, not loading and not failed. */
export function useLiveAccumuloPlan(ownerId: string | undefined, allAssets: Asset[], assetsReady: boolean): LiveAccumulo {
  const open = useOpenAccumuloPlan(ownerId);
  const { plan, today } = open;
  const transactionsQuery = useAssetTransactions(ownerId, undefined, { enabled: plan?.status === 'active' });
  const transactions = transactionsQuery.data ?? NO_TRANSACTIONS;
  const ready = assetsReady && transactionsQuery.isSuccess;
  const [ignored, setIgnored] = useState<ReadonlySet<string>>(new Set());
  const ignore = useCallback((lineKey: string) => setIgnored((current) => new Set(current).add(lineKey)), []);

  const live = useMemo(
    () =>
      plan
        ? resolveLivePlan({ plan, transactions, assetsById: new Map(allAssets.map((asset) => [asset.id, asset])), deps: DEPS, today, ready, ignored })
        : undefined,
    [plan, transactions, allAssets, today, ready, ignored],
  );
  return { ...open, live, transactions, ignored, ignore };
}
