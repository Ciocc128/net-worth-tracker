/**
 * Previdenza's two windows as chunks of their own: the form library and the amount and date fields
 * leave the page's initial JavaScript (ceiling in perf/budget.json), and arrive as soon as the page
 * that mounts them has its funds. Declared once: the header and the hero's footer share the value window.
 */

import { lazyComponent } from '@/components/ui/lazy-component';

export const LazyPensionContributionDialog = lazyComponent(() => import('./pensionDialogs').then((m) => m.PensionContributionDialog));

export const LazyPensionValueDialog = lazyComponent(() => import('./pensionDialogs').then((m) => m.PensionValueDialog));
