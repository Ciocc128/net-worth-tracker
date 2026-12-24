/**
 * TB6 «Tracciamento senza buchi» (doc/tile-senza-buchi/README.md §§ 5–6): un mese, un anno e la vista Risparmio a 1440 e a
 * 1920. Account base; solo geometria e struttura.
 */
import { test, expect, type Page } from '@playwright/test';
import { expectNoHoles, type TileReport } from './noHoles';

const GRID = 'tracciamento-grid';
const WIDTHS = [1440, 1920];
const [TREND, FLOWS, INCOME] = ['Andamento del mese', 'Entrate, spese e risparmio', 'Entrate per categoria'];
/** Il grafico di Andamento prende l'altezza del mosaico accanto. */
const MONTH = { columns: 2, stretchedChart: TREND };

async function visit(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/dashboard/cashflow?tab=tracking', { waitUntil: 'load' });
  await expect(page.getByRole('region', { name: INCOME })).toBeVisible({ timeout: 90_000 });
}
const height = (tiles: TileReport[], label: string) => tiles.find((tile) => tile.label === label)!.height;

test.setTimeout(120_000);

test('un mese: nessun buco in nessuna delle due viste, anche stretta e riallargata', async ({ page }) => {
  for (const width of WIDTHS) {
    await visit(page, width);
    const flows = await expectNoHoles(page, GRID, `mese a ${width}`, MONTH);
    await page.getByRole('radio', { name: 'Risparmio' }).click();
    await expectNoHoles(page, GRID, `mese, vista Risparmio, a ${width}`, MONTH);
    await page.getByRole('radio', { name: 'Entrate e spese' }).click();
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.locator('#trk-entrate-trigger').waitFor();
    await page.setViewportSize({ width, height: 900 });
    expect(await expectNoHoles(page, GRID, `riallargata a ${width}`, MONTH)).toEqual(flows);
  }
});

test('un anno: ogni tile ha la sua riga, le cifre accanto alle barre', async ({ page }) => {
  for (const width of WIDTHS) {
    await visit(page, width);
    await page.getByRole('combobox', { name: /Periodo selezionato/ }).filter({ visible: true }).first().click();
    await page.getByRole('button', { name: `Tutto il ${new Date().getFullYear()}`, exact: true }).filter({ visible: true }).first().click();
    await expect(page.getByRole('region', { name: TREND })).toHaveCount(0, { timeout: 30_000 });
    const tiles = await expectNoHoles(page, GRID, `anno a ${width}`, { columns: 1 });
    expect(height(tiles, FLOWS)).toBeLessThan(420);
  }
});
