/**
 * TB6 «Impostazioni senza buchi» (doc/tile-senza-buchi/README.md §§ 5–6): ogni scheda a 1440 e a 1920. Account base.
 */
import { test, expect } from '@playwright/test';
import { expectNoHoles } from './noHoles';

const WIDTHS = [1440, 1920];

test.setTimeout(120_000);

for (const [tab, columns] of [['cashflow', 2], ['investimenti', 1]] as const) {
  test(`${tab}: nessun buco`, async ({ page }) => {
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/dashboard/settings?tab=${tab}`, { waitUntil: 'load' });
      await expect(page.getByTestId(`impostazioni-${tab}-grid`).getByRole('region').first()).toBeVisible({ timeout: 90_000 });
      await expectNoHoles(page, `impostazioni-${tab}-grid`, `${tab} a ${width}`, { columns });
    }
  });
}
