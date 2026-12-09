/**
 * AR6 a 390 px (doc/allocazione-revisione/README.md § 5.5, criterio 24): sotto `desktop:` Strategia è una colonna
 * (Target per classe, Regola, Effetto) e «Effetto dei target» è una RIGA CHIUSA con il pannello vuoto e `inert`;
 * si apre con un tocco e mostra la lettura. Account base; si asserisce la struttura, mai una cifra.
 */
import { test, expect } from '@playwright/test';

test('Effetto dei target è una riga chiusa sotto Regola, e si apre', async ({ page }) => {
  await page.goto('/dashboard/allocation?tab=strategia', { waitUntil: 'load' });
  await expect(page.locator('section[aria-label="Target per classe"]')).toBeVisible({ timeout: 60_000 });

  const row = page.locator('section#strategia-effetto');
  await expect(row).toBeVisible({ timeout: 30_000 });
  const trigger = row.getByRole('button', { name: /Effetto dei target/ });
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect((await trigger.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  // Una colonna, nell'ordine del DOM: Target, Regola, Effetto.
  const y = async (selector: string) => (await page.locator(selector).boundingBox())!.y;
  const target = await y('section[aria-label="Target per classe"]');
  const rule = await y('section[aria-label="Regola di ribilanciamento"]');
  const effect = await y('section#strategia-effetto');
  expect(target).toBeLessThan(rule);
  expect(rule).toBeLessThan(effect);

  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(row.getByText('Nulla si scrive finché non premi «Salva i target».')).toBeVisible();
});
