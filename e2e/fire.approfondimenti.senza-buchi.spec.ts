/**
 * TB6 «Approfondimenti senza buchi» (doc/tile-senza-buchi/README.md §§ 5–6): Coast FIRE, Dopo il FIRE e Proiezione a 1440
 * e a 1920, un tile per riga. Solo geometria e struttura, mai una cifra del piano.
 */
import { test, expect, type Page } from '@playwright/test';
import { expectNoHoles } from './noHoles';

const WIDTHS = [1440, 1920];
const COLUMNS = { columns: 1 };

async function visit(page: Page, view: string, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/dashboard/fire-simulations?tab=approfondimenti&vista=${view}`, { waitUntil: 'load' });
}

test.setTimeout(120_000);

for (const [view, grid] of [['coast', 'coast-grid'], ['dopo', 'dopo-grid'], ['proiezione', 'proiezione-grid']] as const) {
  test(`${view}: nessun buco, anche stretta e riallargata`, async ({ page }) => {
    for (const width of WIDTHS) {
      await visit(page, view, width);
      await expect(page.getByTestId(grid).getByRole('region').first()).toBeVisible({ timeout: 90_000 });
      const direct = await expectNoHoles(page, grid, `${view} a ${width}`, COLUMNS);
      await page.setViewportSize({ width: 768, height: 1024 });
      await expect.poll(async () => (await page.getByTestId(grid).boundingBox())?.width ?? 0).toBeLessThan(800);
      await page.setViewportSize({ width, height: 900 });
      expect(await expectNoHoles(page, grid, `${view} riallargata a ${width}`, COLUMNS)).toEqual(direct);
    }
  });
}
