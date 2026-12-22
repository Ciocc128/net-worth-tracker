/**
 * TB2 «Bilanciamento e Accumulo senza buchi» (doc/tile-senza-buchi/README.md § 6): a 1440 e a 1920 i tile affiancati
 * finiscono sulla stessa riga con 0, 1, 5, 10 e 12 ordini e con 2, 8 e 14 acquisti, e il bianco dentro i tile resta nel
 * respiro ammesso. Account base con `bilanciamentoFixture.ts` e `accumuloFixture.ts`; solo geometria, mai una cifra.
 */
import { test, expect, type Page } from '@playwright/test';
import { expectNoHoles, measureTiles, type TileReport } from './noHoles';
import { restoreBilanciamento, writeBilanciamento } from './bilanciamentoFixture';
import { removeAccumuloFixture, seedAccumuloFixture, type AccumuloShape } from './accumuloFixture';

const WIDTHS = [1440, 1920];
const COLUMNS = { columns: 2 };

test.describe('Bilanciamento', () => {
  const GRID = 'bilanciamento-grid';
  const TILES = ["Bilanciamento dell'allocazione", 'Allocazione per classe'];

  async function openBilanciamento(page: Page, classes: number) {
    await page.goto('/dashboard/allocation', { waitUntil: 'load' });
    await expect(page.locator('section[aria-label="Allocazione per classe"]')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('band-ring')).toContainText(`su ${classes}`);
  }

  test.afterAll(restoreBilanciamento);

  for (const [classes, orders] of [[5, 0], [5, 1], [6, 5], [6, 10], [8, 12]]) {
    test(`nessun buco con ${classes} classi e ${orders} ordini`, async ({ page }) => {
      await writeBilanciamento({ classes, orders });
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        await openBilanciamento(page, classes);
        const tiles = await expectNoHoles(page, GRID, `${classes} classi, ${orders} ordini a ${width}`, COLUMNS);
        // D-TL4: i primi due affiancati, tutto il resto sotto a tutta larghezza, qualunque sia il numero di ordini.
        expect(tiles.slice(0, 2).map((tile) => tile.label)).toEqual(TILES);
        expect(tiles[0].height).toBe(tiles[1].height);
        expect(new Set(tiles.slice(2).map((tile) => tile.left))).toEqual(new Set([tiles[0].left]));
      }
    });
  }

  test('un portafoglio di due classi: bordi allineati e nessuna riga vera lasciata fuori (D-TL9)', async ({ page }) => {
    await writeBilanciamento({ classes: 2, orders: 0 });
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await openBilanciamento(page, 2);
      await expectNoHoles(page, GRID, `due classi a ${width}`, { ...COLUMNS, outOfRows: TILES[1] });
    }
  });

  test('aprire una classe allunga la pagina: bordi allineati, ordine del DOM invariato', async ({ page }) => {
    await writeBilanciamento({ classes: 6, orders: 5 });
    await page.setViewportSize({ width: 1440, height: 900 });
    await openBilanciamento(page, 6);
    const before = await expectNoHoles(page, GRID, 'in cima', COLUMNS);
    const labels = (tiles: TileReport[]) => tiles.map((tile) => tile.label);
    const perClasse = page.locator('section[aria-label="Allocazione per classe"]');
    const toggle = perClasse.locator('[role="button"][aria-expanded="false"]').first();
    await toggle.click();
    await expect.poll(async () => Math.max(...(await measureTiles(page, GRID)).map((tile) => tile.below))).toBeLessThanOrEqual(1);
    expect(labels(await measureTiles(page, GRID))).toEqual(labels(before));
    await perClasse.locator('[role="button"][aria-expanded="true"]').first().click();
    await page.mouse.wheel(0, 600);
    expect(await expectNoHoles(page, GRID, 'richiusa, con la pagina scorsa', COLUMNS)).toEqual(before);
  });

  test('sotto desktop la legenda resta una sola, le classi ci sono tutte e i grafici non crescono', async ({ page }) => {
    await writeBilanciamento({ classes: 8, orders: 0 });
    for (const width of [390, 768, 1024]) {
      await page.setViewportSize({ width, height: 900 });
      await openBilanciamento(page, 8);
      await expect(page.getByTestId('bilanciamento-legend-rows')).toHaveCount(0);
      await expect(page.getByRole('list', { name: 'Classi: corrente → target' }).locator('li')).toHaveCount(8);
      expect((await page.getByTestId('band-ring').boundingBox())!.width).toBe(84);
    }
  });
});

test.describe('Accumulo', () => {
  const GRID = 'accumulo-grid';
  const MONTH = 'Questo mese';
  const CLASSES = 'Classi del piano';
  const CLOSED = 'Piani conclusi';

  async function openAccumulo(page: Page, shape: AccumuloShape) {
    await removeAccumuloFixture();
    await seedAccumuloFixture(shape);
    await visitAccumulo(page);
  }
  async function visitAccumulo(page: Page) {
    await page.goto('/dashboard/allocation?tab=accumulo', { waitUntil: 'load' });
    await expect(page.locator(`section[aria-label="${CLASSES}"] svg`).first()).toBeVisible({ timeout: 60_000 });
  }
  const byLabel = (tiles: TileReport[], label: string) => tiles.find((tile) => tile.label === label)!;

  test.afterAll(removeAccumuloFixture);

  for (const [purchases, closedPlans, arrangement] of [
    [2, 0, 'first'], [2, 2, 'first'], [8, 0, 'first'], [8, 2, 'first'], [14, 2, 'second'],
  ] as const) {
    test(`nessun buco con ${purchases} acquisti e ${closedPlans} piani conclusi`, async ({ page }) => {
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        await openAccumulo(page, { purchases, closedPlans });
        const tiles = await expectNoHoles(page, GRID, `${purchases} acquisti, ${closedPlans} conclusi a ${width}`, COLUMNS);
        expect(tiles.map((tile) => tile.label)).toEqual(closedPlans > 0 ? [MONTH, CLASSES, CLOSED] : [MONTH, CLASSES]);
        // Nella colonna stretta nessun nome tagliato e nessuno scorrimento orizzontale.
        const cut = await page.locator(`section[aria-label="${CLOSED}"]`).locator('th span, div').evaluateAll((els) =>
          els.filter((el) => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1).filter((el) => !el.classList.contains('sr-only') && getComputedStyle(el).display !== 'none').length);
        expect(cut, 'testo tagliato in Piani conclusi').toBe(0);
        if (closedPlans > 0) expect(byLabel(tiles, CLOSED).left).toBe(byLabel(tiles, arrangement === 'second' ? CLASSES : MONTH).left);
      }
    });
  }

  test('un mese lunghissimo senza piani conclusi: il grafico al suo massimo, poi le prossime rate', async ({ page }) => {
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await openAccumulo(page, { purchases: 14 });
      await expectNoHoles(page, GRID, `14 acquisti senza conclusi a ${width}`, COLUMNS);
      const classes = page.locator(`section[aria-label="${CLASSES}"]`);
      await expect(classes.locator('[data-fill-grow]')).toHaveAttribute('data-fill-grow', '320');
      await expect(classes.getByTestId('accumulo-upcoming').locator('li').first()).toContainText('14 acquisti');
      await expect(page.getByTestId('accumulo-upcoming')).toHaveCount(1);
    }
  });

  test('la disposizione si sceglie all\'apertura e resta quella, anche cambiando larghezza (D-TL3)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openAccumulo(page, { purchases: 14, closedPlans: 2 });
    const second = await expectNoHoles(page, GRID, 'seconda disposizione', COLUMNS);
    expect(byLabel(second, CLOSED).left).toBe(byLabel(second, CLASSES).left);
    // Il calendario, un dettaglio della pagina: aprirlo e chiuderlo non sposta niente.
    await page.getByRole('button', { name: 'Calendario' }).click();
    await page.keyboard.press('Escape');
    for (const width of [1920, 1440, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      if (width === 1024) continue;
      const tiles = await expectNoHoles(page, GRID, `ridimensionata a ${width}`, COLUMNS);
      expect(byLabel(tiles, CLOSED).left).toBe(byLabel(tiles, CLASSES).left);
    }
  });

  test('un mese corto elenca le prossime rate, solo a desktop', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openAccumulo(page, { purchases: 2 });
    const upcoming = page.getByTestId('accumulo-upcoming');
    await expect(upcoming.locator('li').first()).toContainText('2 acquisti');
    for (const width of [390, 768, 1024]) {
      await page.setViewportSize({ width, height: 900 });
      await visitAccumulo(page).catch(() => undefined);
      await expect(upcoming).toHaveCount(0);
    }
  });

  test('la sonda si accorge del vuoto che c\'era prima', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openAccumulo(page, { purchases: 8, closedPlans: 2 });
    await expectNoHoles(page, GRID, 'pagina sana', COLUMNS);
    await page.addStyleTag({ content: `[data-testid="${GRID}"] div:has(> section) { align-self: start !important }` });
    await expect(expectNoHoles(page, GRID, 'tile non stirati', COLUMNS)).rejects.toThrow('vuoto fra i tile');
  });
});
