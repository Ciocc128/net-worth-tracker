/**
 * TB1 «Strategia senza buchi» (doc/tile-senza-buchi/README.md § 6, criteri 1–3 e 5): con un modello di 4, 10, 16 e 20
 * strumenti, a 1440 e a 1920, le due colonne finiscono sulla stessa riga e il bianco dentro i tile resta nel respiro
 * ammesso. Account base con la fixture di `strategiaFixture.ts`; solo geometria, mai una cifra.
 */
import { test, expect, type Page } from '@playwright/test';
import { expectNoHoles, measureTiles } from './noHoles';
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

test('aprire un gruppo allunga la pagina: bordi allineati, ordine del DOM invariato', async ({ page }) => {
  await writeStrategia(4);
  await openStrategia(page);
  const grid = page.getByTestId(GRID);
  const order = () => grid.locator(':scope > [data-tile]').evaluateAll((cells) => cells.map((cell) => (cell as HTMLElement).dataset.tile));
  expect(await order()).toEqual(['target', 'rule', 'effect', 'model', 'criteria']);

  // Aprire un gruppo allunga i target: la pagina cresce, i bordi restano allineati.
  const target = page.locator('section[aria-label="Target per classe"]');
  const before = (await target.boundingBox())!.height;
  await target.getByRole('button', { name: /^Apri sottocategorie di/ }).first().click();
  await expect.poll(async () => (await target.boundingBox())!.height).toBeGreaterThan(before);
  await expect.poll(async () => Math.max(...(await measureTiles(page, GRID)).map((tile) => tile.below))).toBeLessThanOrEqual(1);
  expect(await order()).toEqual(['target', 'rule', 'effect', 'model', 'criteria']);
});

test('un modello lungo mostra le righe che ci stanno e le altre a richiesta; «Fuori dal modello» non perde nomi', async ({ page }) => {
  await writeStrategia(20);
  await openStrategia(page);
  const model = page.locator('section[aria-label="Portafoglio modello"]');
  const rows = model.locator('tbody tr');
  await expect.poll(() => rows.count()).toBeGreaterThanOrEqual(8);
  expect(await rows.count()).toBeLessThan(20);
  await model.getByRole('button', { name: 'Mostra tutti i 20 pesi' }).click();
  await expect(rows).toHaveCount(20);
  await model.getByRole('button', { name: 'Mostra meno' }).click();
  await expect.poll(() => rows.count()).toBeLessThan(20);

  // Con un modello corto i primi strumenti fuori dal modello hanno una riga, gli altri restano nominati.
  await writeStrategia(4);
  await openStrategia(page);
  const outside = page.getByTestId('model-outside-rows').locator('li');
  await expect.poll(() => outside.count()).toBeGreaterThan(0);
  await expect(model.getByText(/\d+ qui sotto, poi .*INV/)).toBeVisible();
});
