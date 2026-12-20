/**
 * Session of the rebalance review's fixture account (RC3) — same real-form login as auth.setup.ts.
 *
 * A separate account (see scripts/seedRevisioneE2E.mts): a leveraged portfolio with a carry-forward
 * on the base account would move every other Allocazione spec.
 */

import { test as setup } from '@playwright/test';
import { REVISIONE_STORAGE_STATE } from '../playwright.config';
import { expectSignedInAs } from './account';
import { stripPersistedQueryCache } from './persistedCache';

/** Matches `scripts/seedRevisioneE2E.mts`. */
const EMAIL = 'revisione@example.com';
const PASSWORD = 'test1234';

setup('authenticate revisione user', async ({ page }) => {
  await page.goto('/login');

  await page.locator('#email').fill(EMAIL);
  await page.locator('#password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Accedi', exact: true }).click();

  await page.waitForURL(/\/dashboard/, { timeout: 30_000 });
  // The person in the band (its menu names the account), not `navigation`/`main`: those are in the HTML before the
  // login since 2026-09-28 (see auth.setup.ts).
  await expectSignedInAs(page, EMAIL);

  // indexedDB: true — the Firebase Web SDK parks its session there (see auth.setup.ts).
  await page.context().storageState({ path: REVISIONE_STORAGE_STATE, indexedDB: true });
  // The persisted React Query cache out of the state file (see auth.setup.ts).
  stripPersistedQueryCache(REVISIONE_STORAGE_STATE);
});
