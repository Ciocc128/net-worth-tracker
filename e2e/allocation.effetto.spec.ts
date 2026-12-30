/**
 * AR6 «Target per classe su 7 colonne ed Effetto dei target» (doc/allocazione-revisione/README.md § 5.5,
 * criteri 21, 23). A 1440: Target per classe occupa 7 colonne su 12 e le righe dei campi la sua larghezza; a
 * destra Regola di ribilanciamento sopra Effetto dei target; l'effetto segue la bozza e non scrive nulla.
 *
 * Account base (`test@example.com`). Si asserisce la STRUTTURA e il movimento della lettura, mai una cifra:
 * gli importi dipendono dai prezzi del seed (le cifre con valori a mano sono di Vitest, `targetsEffect.test.ts`).
 */
import { editTargets } from './strategiaEdit';
import { test, expect, type Page } from '@playwright/test';

async function openStrategia(page: Page) {
  await page.goto('/dashboard/allocation?tab=strategia', { waitUntil: 'load' });
  await expect(page.locator('section[aria-label="Target per classe"]')).toBeVisible({ timeout: 60_000 });
}

test('a 1440 Target per classe è a 7 colonne, a destra Regola sopra Effetto', async ({ page }) => {
  await openStrategia(page);
  await editTargets(page);
  const target = page.locator('section[aria-label="Target per classe"]');
  const rule = page.locator('section[aria-label="Regola di ribilanciamento"]');
  const effect = page.locator('section[aria-label="Effetto dei target"]');
  await expect(effect).toBeVisible({ timeout: 30_000 });

  const [t, r, e, main] = await Promise.all([target.boundingBox(), rule.boundingBox(), effect.boundingBox(), page.locator('#page-main').boundingBox()]);
  // 7 + 5 colonne: il tile dei target è più largo della colonna di destra, che sta alla sua destra.
  expect(t!.width).toBeGreaterThan(r!.width);
  expect(r!.x).toBeGreaterThan(t!.x + t!.width - 1);
  expect(Math.abs(r!.x - e!.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(r!.width - e!.width)).toBeLessThanOrEqual(1);
  // Regola sopra Effetto, e tutto dentro <main>.
  expect(e!.y).toBeGreaterThan(r!.y + r!.height - 1);
  expect(t!.width / main!.width).toBeLessThan(0.62);

  // Le righe dei campi riempiono il tile: il campo di una classe sta nel quarto destro del tile, non a 360 px dal bordo.
  const field = await target.getByRole('textbox', { name: 'Target Azioni' }).boundingBox();
  expect(t!.x + t!.width - (field!.x + field!.width)).toBeLessThan(220);
});

test('l\'effetto segue la bozza e non salva nulla; «Annulla» lo riporta com\'era', async ({ page }) => {
  await openStrategia(page);
  await editTargets(page);
  const effect = page.locator('section[aria-label="Effetto dei target"]');
  await expect(effect).toBeVisible({ timeout: 30_000 });
  const before = await effect.innerText();

  const crypto = page.locator('section[aria-label="Target per classe"]').getByRole('textbox', { name: 'Target Criptovalute' });
  const value = Number(await crypto.inputValue());
  await crypto.fill(String(value + 5));
  // Totale sopra il 100%: nessun problema, l'effetto si ricalcola con la bozza (la lettura cambia) e nulla è scritto.
  await expect(page.getByRole('region', { name: 'Target non salvati' })).toBeVisible();
  await expect.poll(async () => effect.innerText()).not.toBe(before);
  await expect(page.getByText('Nulla si scrive finché non premi «Salva i target».')).toBeVisible();

  // Con il totale sotto il 100% l'effetto dice il problema e non mostra righe.
  await crypto.fill('0');
  await page.locator('section[aria-label="Target per classe"]').getByRole('textbox', { name: 'Target Azioni' }).fill('10');
  await expect(effect.getByText(/l'effetto si calcola quando/)).toBeVisible();
  await expect(effect.getByRole('list', { name: 'Effetto per classe' })).toHaveCount(0);

  // «Annulla» rilegge e richiude i campi (D-SP5): l'effetto se ne va con loro, e riaperto è quello di prima.
  await page.getByRole('region', { name: 'Target non salvati' }).getByRole('button', { name: 'Annulla' }).click();
  await expect(effect).toHaveCount(0);
  await editTargets(page);
  await expect.poll(async () => effect.innerText()).toBe(before);
});
