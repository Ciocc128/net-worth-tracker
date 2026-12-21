/**
 * «Tetto e budget» on a phone (since CF10 from the mosaic's row in Tracciamento) — the touch targets the 2026-09-14 critique measured under 44px:
 * the settings' ceiling input, the four threshold chips and the switch's row, and the dialog's
 * radios, select and amount input. Every one is at least 44px tall on touch now; with a mouse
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
  await page.getByRole('button', { name: 'Modifica tetto e budget' }).filter({ visible: true }).first().click();
  const settings = page.getByRole('dialog', { name: 'Tetto e budget' });
  await expect(settings).toBeVisible();
  const ceiling = settings.getByRole('region', { name: 'Tetto del mese' });
  expect(await heightOf(ceiling.getByLabel('Tetto (€)'))).toBeGreaterThanOrEqual(44);

  const alerts = settings.getByRole('region', { name: 'Avvisi soglia' });
  for (const chip of await alerts.getByRole('group', { name: 'Soglie di avviso' }).getByRole('button').all()) {
    expect(await heightOf(chip)).toBeGreaterThanOrEqual(44);
  }
  // The switch itself is 20px; its label is the 44px target that toggles it.
  expect(await heightOf(alerts.getByText('Avvisi attivi'))).toBeGreaterThanOrEqual(44);

  // The add-row form: the target select, the amount and its button are 44px on touch too.
  await settings.getByRole('button', { name: 'Aggiungi un budget' }).first().click();
  const form = settings.getByRole('group', { name: 'Nuovo budget' });
  await expect(form).toBeVisible();
  expect(await heightOf(settings.locator('#new-target-monthly'))).toBeGreaterThanOrEqual(44);
  expect(await heightOf(settings.locator('#new-amount-monthly'))).toBeGreaterThanOrEqual(44);
  expect(await heightOf(form.getByRole('button', { name: 'Aggiungi', exact: true }))).toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
});
