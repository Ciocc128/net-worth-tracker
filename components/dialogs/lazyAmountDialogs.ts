/**
 * The windows with an amount field, out of their pages' initial JavaScript (ceilings in perf/budget.json) and all
 * from `amountDialogs`, one chunk. A page preloads it once its data is in (`usePreloadWhenIdle`), so an opening
 * finds the window in memory.
 */

import { lazyComponent } from '@/components/ui/lazy-component';

export const LazyAssetDialog = lazyComponent(() => import('./amountDialogs').then((m) => m.AssetDialog));
export const LazyAssetMovementsDialog = lazyComponent(() => import('./amountDialogs').then((m) => m.AssetMovementsDialog));
export const LazyTaxCalculatorModal = lazyComponent(() => import('./amountDialogs').then((m) => m.TaxCalculatorModal));
export const LazyTransactionDialog = lazyComponent(() => import('./amountDialogs').then((m) => m.TransactionDialog));
export const LazyCreateDummySnapshotModal = lazyComponent(() => import('./amountDialogs').then((m) => m.CreateDummySnapshotModal));
export const LazyCreateManualSnapshotModal = lazyComponent(() => import('./amountDialogs').then((m) => m.CreateManualSnapshotModal));

/** For `usePreloadWhenIdle`: module-level arrays, so each page's effect runs once. */
export const PATRIMONIO_LAZY_DIALOGS = [LazyAssetDialog, LazyAssetMovementsDialog, LazyTaxCalculatorModal, LazyTransactionDialog];
export const STORICO_LAZY_DIALOGS = [LazyCreateManualSnapshotModal];
