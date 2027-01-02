/** The dialog that asks about a payment: a chunk of its own in both pages, downloaded by the press on «Controlla». */
import { lazyComponent } from '@/components/ui/lazy-component';

export const LazyIncomeReviewDialog = lazyComponent(() => import('./IncomeReviewDialog').then((m) => m.IncomeReviewDialog));
export const LazyPerformanceIncomeReview = lazyComponent(() => import('./PerformanceIncomeReview').then((m) => m.PerformanceIncomeReview));
