/**
 * «Piano dei budget» on a phone (since CF10 from the mosaic's row in Tracciamento) — the touch targets the 2026-09-14 critique measured under 44px:
 * the ceiling's input, the four threshold chips and the switch's row (the rows of the
 * categories are in cashflow.piano.mobile.spec.ts). Every one is at least 44px tall on touch now; with a mouse
 * from `desktop:` they keep the dense sizes (doc/guide/convenzioni.md → Accessibility). Base account, `mobile`
 * project (390×844, touch).
 */

import { test, expect, type Locator } from '@playwright/test';

async function heightOf(locator: Locator): Promise<number> {
  const box = await locator.boundingBox();
  return box ? Math.round(box.height) : 0;
}

test.beforeEach(async ({ page }) => {
  await page.goto('/dashboard/cashflow');
  await expect(page.getByRole('region', { name: 'Verdetto del periodo' })).toBeVisible({ timeout: 30_000 });
});

test('the settings and the dialog controls are 44px targets on touch', async ({ page }) => {
  // The window opens from the pencil of «Spese e budget per categoria», a closed row on a phone.
  await page.locator('#trk-spese-trigger').click();
  await page.getByRole('button', { name: 'Modifica il piano dei budget' }).filter({ visible: true }).first().click();
  const settings = page.getByRole('dialog', { name: /^Piano dei budget/ });
  await expect(settings).toBeVisible();
  expect(await heightOf(settings.getByLabel('Tetto del mese'))).toBeGreaterThanOrEqual(44);

  const alerts = settings.getByRole('region', { name: 'Avvisi soglia' });
  await alerts.getByRole('button', { name: /^Avvisi soglia/ }).click();
  for (const chip of await alerts.getByRole('group', { name: 'Soglie di avviso' }).getByRole('button').all()) {
    expect(await heightOf(chip)).toBeGreaterThanOrEqual(44);
  }
  // The switch itself is 20px; its label is the 44px target that toggles it.
  expect(await heightOf(alerts.getByText('Avvisi attivi'))).toBeGreaterThanOrEqual(44);

  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
});
