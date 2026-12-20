/**
 * RC1 «tipo fiscale e zainetto» (doc/ribilanciamento-2027/revisione-trimestrale.md § 9.1, D-RC2–D-RC4).
 * Account base (`desktop` project). Cosa solo un browser sa dire:
 * - il campo «Tassazione» di un ETF parte dalla proposta del tipo («Proposto dal tipo «ETF»»), si sceglie, si salva e si
 *   rilegge come «Scelta da te · il tipo «ETF» proponeva …» (valore salvato e proposta restano distinti);
 * - lo zainetto si apre dal Piano, si scrive una riga, si salva e si rilegge dopo il ricaricamento; togliere la riga lo svuota.
 * Entrambi i test rimettono i dati come li hanno trovati (lo zainetto vuoto; il tipo fiscale tornato alla proposta non è
 * possibile da UI, quindi si risceglie la voce proposta).
 */
import { test, expect, type Page } from '@playwright/test';

test.setTimeout(180_000);

test('«Tassazione» parte dalla proposta del tipo, si sceglie, si salva e si rilegge', async ({ page }) => {
  await page.goto('/dashboard/assets', { waitUntil: 'load' });
  const row = page.locator('section#strumenti tbody tr').filter({ hasText: 'VWCE' }).first();
  await expect(row).toBeVisible({ timeout: 90_000 });

  const open = async () => {
    await row.getByRole('button', { name: /^Modifica / }).click();
    await expect(page.getByRole('radiogroup', { name: 'Tassazione' })).toBeVisible({ timeout: 30_000 });
  };
  const pill = (p: Page) => p.getByRole('radiogroup', { name: 'Tassazione' });

  await open();
  await expect(pill(page).getByRole('radio', { checked: true })).toHaveText('ETF o fondo');
  // Un asset mai confermato legge la proposta; uno già confermato da una corsa precedente legge «Scelta da te».
  await expect(page.getByText(/^(Proposto dal tipo «ETF»|Scelta da te)/)).toBeVisible();

  await pill(page).getByRole('radio', { name: 'ETC, azione, obbligazione' }).click();
  await expect(page.getByText(/^Scelta da te · il tipo «ETF» proponeva «ETF o fondo»/)).toBeVisible();
  await page.getByRole('button', { name: 'Salva modifiche' }).click();
  await expect(page.getByRole('radiogroup', { name: 'Tassazione' })).toHaveCount(0, { timeout: 30_000 });

  await page.reload({ waitUntil: 'load' });
  await expect(row).toBeVisible({ timeout: 90_000 });
  await open();
  try {
    await expect(pill(page).getByRole('radio', { checked: true })).toHaveText('ETC, azione, obbligazione');
    await expect(page.getByText(/^Scelta da te · il tipo «ETF» proponeva/)).toBeVisible();
  } finally {
    await pill(page).getByRole('radio', { name: 'ETF o fondo' }).click();
    await page.getByRole('button', { name: 'Salva modifiche' }).click();
    await expect(page.getByRole('radiogroup', { name: 'Tassazione' })).toHaveCount(0, { timeout: 30_000 });
  }
});

test('lo zainetto si scrive dal Piano, si salva e si rilegge; togliere la riga lo svuota', async ({ page }) => {
  const openAllocazione = async () => {
    await page.goto('/dashboard/allocation', { waitUntil: 'load' });
    await expect(page.getByRole('region', { name: "Verdetto sull'allocazione" })).toBeVisible({ timeout: 60_000 });
    // Il Piano si apre sul modo salvato: lo zainetto sta in Ribilancia.
    await page.getByRole('radiogroup', { name: 'Tipo di piano' }).getByRole('radio', { name: 'Ribilancia', exact: true }).click();
  };

  await openAllocazione();
  await expect(page.getByText('Zainetto fiscale: non inserito')).toBeVisible();
  await page.getByRole('button', { name: 'Modifica', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Zainetto fiscale' });
  await expect(dialog).toBeVisible();

  try {
    await dialog.getByRole('button', { name: 'Aggiungi una riga' }).click();
    await dialog.getByLabel('Anno di realizzo, riga 1').fill('2024');
    await dialog.getByLabel('Residuo in euro, riga 1').fill('400');
    await expect(dialog.getByText(/^scade il 31\/12\/2028/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Salva lo zainetto' }).click();
    await expect(page.getByText('Zainetto fiscale salvato.').first()).toBeVisible({ timeout: 30_000 });
    await expect(dialog).toHaveCount(0);

    await openAllocazione();
    await expect(page.getByText(/^Zainetto fiscale: 400,00\s€ · aggiornato al /)).toBeVisible({ timeout: 30_000 });
  } finally {
    // Ripristino: senza righe il dialog toglie la chiave.
    await openAllocazione();
    await page.getByRole('button', { name: 'Modifica', exact: true }).click();
    const again = page.getByRole('dialog', { name: 'Zainetto fiscale' });
    const remove = again.getByRole('button', { name: 'Togli la riga 1' });
    if (await remove.count()) await remove.click();
    await again.getByRole('button', { name: 'Salva lo zainetto' }).click();
    await expect(page.getByText('Zainetto fiscale: non inserito')).toBeVisible({ timeout: 30_000 });
  }
});
