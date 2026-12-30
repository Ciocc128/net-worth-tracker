/**
 * Allocazione › Strategia is read first (doc/accumulo-semplice § 6, D-SP5): a spec that types a target or the rule
 * opens its tile. A helper, not a spec: no project collects it (`testMatch`).
 */
import type { Page } from '@playwright/test';

export const editTargets = (page: Page) => page.getByRole('button', { name: 'Modifica i target', exact: true }).click({ timeout: 60_000 });
export const editRule = (page: Page) => page.getByRole('button', { name: 'Modifica la regola', exact: true }).click({ timeout: 60_000 });
