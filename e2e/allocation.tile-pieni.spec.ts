/**
 * TB1 «Strategia senza buchi» (doc/tile-senza-buchi/README.md § 6, criteri 1–3 e 5): con un modello di 4, 10, 16 e 20
 * strumenti, a 1440 e a 1920, le due colonne finiscono sulla stessa riga e il bianco dentro i tile resta nel respiro
 * ammesso. Account base con la fixture di `strategiaFixture.ts`; solo geometria, mai una cifra.
 */
import { test, expect, type Page } from '@playwright/test';
import { expectNoHoles } from './noHoles';
import { restoreStrategia, writeStrategia } from './strategiaFixture';

const GRID = 'strategia-grid';

async function openStrategia(page: Page) {
  await page.goto('/dashboard/allocation?tab=strategia', { waitUntil: 'load' });
  await expect(page.locator('section[aria-label="Portafoglio modello"] tbody tr').first()).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('section[aria-label="Effetto dei target"] li').first()).toBeVisible();
}

test.afterAll(restoreStrategia);

for (const instruments of [4, 10, 16, 20]) {
  test(`nessun buco con ${instruments} strumenti nel modello`, async ({ page }) => {
    await writeStrategia(instruments);
    for (const width of [1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await openStrategia(page);
      await expectNoHoles(page, GRID, `${instruments} strumenti a ${width}`);
    }
  });
}
