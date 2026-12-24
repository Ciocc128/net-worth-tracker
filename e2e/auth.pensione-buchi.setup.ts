/** Sign in as the account of the Previdenza «no holes» probe and park its session (twin of auth.degraded.setup.ts). */

import { test as setup } from '@playwright/test';
import { PENSION_BUCHI_STORAGE_STATE } from '../playwright.config';
import { expectSignedInAs } from './account';
import { stripPersistedQueryCache } from './persistedCache';

/** Matches `scripts/seedPensionBuchiE2E.mts`. */
const EMAIL = 'pensione-buchi@example.com';

setup('authenticate pension no-holes account', async ({ page }) => {
  await page.goto('/login');
  await page.locator('#email').fill(EMAIL);
  await page.locator('#password').fill('test1234');
  await page.getByRole('button', { name: 'Accedi', exact: true }).click();
  await page.waitForURL(/\/dashboard/, { timeout: 30_000 });
  await expectSignedInAs(page, EMAIL);
  await page.context().storageState({ path: PENSION_BUCHI_STORAGE_STATE, indexedDB: true });
  stripPersistedQueryCache(PENSION_BUCHI_STORAGE_STATE);
});
