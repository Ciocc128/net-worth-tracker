/**
 * RC3 «la revisione nelle schermate» (doc/ribilanciamento-2027/revisione-trimestrale.md § 9.3, D-RC1, D-RC11, D-RC13,
 * D-RC14) on the review's own fixture account (`scripts/seedRevisioneE2E.mts`: the sketches' portfolio, 3.000 € on the
 * «Conto broker», 300 € of carry-forward from 2023).
 *
 * One test walks the whole life of a review, because each step needs the one before: the proposal (the balance is
 * proposed, never filled on its own), «Conferma la revisione», «Registra» of the sale with the dialog prefilled (the
 * quantity and the tax the review estimated), the reload that still shows the SAME buys (orders frozen, never
 * recomputed), and «Salta gli ordini rimasti» that closes it. The due state hangs on the calendar's date and is held
 * by Vitest (`reviewCalendar.test.ts`, `reviewNarrative.test.ts`), not here.
 */

import { editRule } from './strategiaEdit';
import { test, expect, type Page } from '@playwright/test';

async function openRevisione(page: Page) {
  await page.goto('/dashboard/allocation', { waitUntil: 'load' });
  await expect(page.getByRole('region', { name: "Verdetto sull'allocazione" })).toBeVisible({ timeout: 60_000 });
  await page.getByRole('radiogroup', { name: 'Tipo di piano' }).getByRole('radio', { name: 'Revisione', exact: true }).click();
  return page.locator('section[aria-label="Ordini"]');
}

test('la revisione si propone, si conferma, si registra e resta ferma', async ({ page }) => {
  test.setTimeout(180_000);
  const ordini = await openRevisione(page);
  const cash = ordini.getByLabel('Liquidità da investire in euro');

  // D-RC11: the balance is proposed beside the field, the field starts empty.
  await expect(cash).toHaveValue('');
  await expect(ordini.getByText(/Zainetto fiscale 300\s?€/)).toBeVisible({ timeout: 30_000 });
  await ordini.getByRole('button', { name: 'Usa', exact: true }).click();
  await expect(cash).toHaveValue('3.000');

  const list = ordini.getByRole('list', { name: /Esegui in quest.ordine/ });
  const rows = list.getByRole('listitem');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('42');
  await expect(rows.nth(0)).toContainText('ORO');
  await expect(rows.nth(0)).toContainText('31,20');
  await expect(rows.nth(1)).toContainText('155');
  await expect(rows.nth(1)).toContainText('CRY');
  await expect(rows.nth(2)).toContainText('29');
  await expect(rows.nth(2)).toContainText('TRD');
  await expect(ordini.getByText(/33,80\s?€/)).toBeVisible();

  await ordini.getByRole('button', { name: 'Conferma la revisione' }).click();
  await expect(ordini.getByText(/confermata/).first()).toBeVisible({ timeout: 30_000 });
  // Confirmed: no more fields, a «Registra» per order.
  await expect(cash).toHaveCount(0);

  try {
    await ordini.getByRole('button', { name: 'Registra: vendi 42 quote di ORO' }).click();
    const dialog = page.getByRole('dialog', { name: 'Registra operazione' });
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await expect(dialog.locator('#trade-quantity')).toHaveValue('42');
    await expect(dialog.locator('#trade-withheld-tax')).toHaveValue('31,20');
    // The price is the broker's, as in the PAC's «Registra»: never prefilled.
    await expect(dialog.locator('#trade-price')).toHaveValue('');
    await dialog.locator('#trade-price').fill('50');
    await expect(dialog.locator('#trade-withheld-tax')).toHaveValue('31,20');
    await dialog.getByRole('button', { name: 'Registra operazione' }).click();
    await expect(dialog).toHaveCount(0, { timeout: 30_000 });
    await expect(rows.nth(0)).toContainText(/eseguita il/, { timeout: 30_000 });

    // Frozen (D-RC13): after the sale the page's figures moved, the buys did not.
    const again = await openRevisione(page);
    const savedRows = again.getByRole('list', { name: /Esegui in quest.ordine/ }).getByRole('listitem');
    await expect(savedRows.nth(1)).toContainText('155', { timeout: 30_000 });
    await expect(savedRows.nth(2)).toContainText('29');
    await expect(savedRows.nth(0)).toContainText(/eseguita il/);
  } finally {
    // «Salta gli ordini rimasti» arms, the second click closes the review.
    const panel = page.locator('section[aria-label="Ordini"]');
    const skip = panel.getByRole('button', { name: 'Salta gli ordini rimasti' });
    if (await skip.count()) {
      await skip.click();
      await panel.getByRole('button', { name: 'Sì, salta gli ordini rimasti' }).click();
      await expect(panel.getByLabel('Liquidità da investire in euro')).toBeVisible({ timeout: 30_000 });
    }
  }
});

test('«Ogni quanto rivedi» sta nella Regola e dice il calendario', async ({ page }) => {
  await page.goto('/dashboard/allocation?tab=strategia', { waitUntil: 'load' });
  await editRule(page);
  const every = page.getByRole('radiogroup', { name: 'Ogni quanto rivedi' });
  await expect(every).toBeVisible({ timeout: 60_000 });
  await expect(every.getByRole('radio', { name: 'Trimestrale' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText(/Rivedi a fine marzo, giugno, settembre e dicembre\./)).toBeVisible();

  // A draft change: the sentence follows, nothing is saved.
  await every.getByRole('radio', { name: 'Semestrale' }).click();
  await expect(page.getByText(/Rivedi a fine giugno e dicembre\./)).toBeVisible();
});
