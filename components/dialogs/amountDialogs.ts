/**
 * The one module behind `lazyAmountDialogs`: the windows of Patrimonio, Storico and the dev snapshot tool share the
 * amount field and the form library. ONE chunk on purpose: with two, or with a page importing one of these files
 * directly, the bundler regroups the shared code and /login, Buste paga, Traguardi and Rendimenti pass their
 * ceilings (perf/budget.json, measured 2026-12-26, #390).
 */

export { AssetDialog } from '@/components/assets/AssetDialog';
export { AssetMovementsDialog } from '@/components/assets/AssetMovementsDialog';
export { TaxCalculatorModal } from '@/components/assets/TaxCalculatorModal';
export { TransactionDialog } from '@/components/assets/TransactionDialog';
export { CreateDummySnapshotModal } from '@/components/CreateDummySnapshotModal';
export { CreateManualSnapshotModal } from '@/components/CreateManualSnapshotModal';
