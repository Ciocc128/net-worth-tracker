/**
 * TB2 «Bilanciamento e Accumulo senza buchi» (doc/tile-senza-buchi/README.md § 6): a 1440 e a 1920 i tile affiancati
 * finiscono sulla stessa riga con 0, 1, 5, 10 e 12 ordini e con 2, 8 e 14 acquisti, e il bianco dentro i tile resta nel
 * respiro ammesso. Account base con `bilanciamentoFixture.ts` e `accumuloFixture.ts`; solo geometria, mai una cifra.
 */
import { test, expect, type Page } from '@playwright/test';
import { expectNoHoles, measureTiles, type TileReport } from './noHoles';
import { restoreBilanciamento, writeBilanciamento } from './bilanciamentoFixture';
import { MONTH_TILE, LONG_PLAN_NAME, removeAccumuloFixture, seedAccumuloFixture, type AccumuloShape } from './accumuloFixture';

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
  const MONTH = MONTH_TILE;
  const CLASSES = 'Dove porta il piano';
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
  /** Sotto desktop «Dove porta il piano» è una riga chiusa: la pagina è pronta con LA tessera e la riga al loro posto. */
  async function visitAccumuloCompact(page: Page) {
    await page.goto('/dashboard/allocation?tab=accumulo', { waitUntil: 'load' });
    await expect(page.locator(`section[aria-label="${MONTH}"]`)).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('#acc-classi-trigger')).toBeVisible();
  }
  const CHART_MAX = 520;
  const chartHeight = async (page: Page) => (await page.locator(`section[aria-label="${CLASSES}"] svg[role="img"]`).boundingBox())!.height;
  /** Quanti testi o contenitori di «Piani conclusi» nascondono una parte di quello che contengono. */
  const cutInClosedPlans = (page: Page) =>
    page.locator(`section[aria-label="${CLOSED}"]`).locator('th span, div').evaluateAll((els) =>
      els.filter((el) => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1).filter((el) => !el.classList.contains('sr-only') && getComputedStyle(el).display !== 'none').length);
  const byLabel = (tiles: TileReport[], label: string) => tiles.find((tile) => tile.label === label)!;

  test.afterAll(removeAccumuloFixture);

  for (const [purchases, closedPlans, arrangement] of [
    [2, 0, 'first'], [2, 2, 'first'], [8, 0, 'first'], [8, 2, 'first'], [14, 1, 'second'], [14, 2, 'second'],
  ] as const) {
    test(`nessun buco con ${purchases} acquisti e ${closedPlans} piani conclusi`, async ({ page }) => {
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        await openAccumulo(page, { purchases, closedPlans });
        const tiles = await expectNoHoles(page, GRID, `${purchases} acquisti, ${closedPlans} conclusi a ${width}`, COLUMNS);
        expect(tiles.map((tile) => tile.label)).toEqual(closedPlans > 0 ? [MONTH, CLASSES, CLOSED] : [MONTH, CLASSES]);
        expect(await cutInClosedPlans(page), 'testo tagliato in Piani conclusi').toBe(0);
        expect(await chartHeight(page), 'il grafico non passa il suo massimo').toBeLessThanOrEqual(CHART_MAX + 1);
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
      // Le righe entrano solo quando il grafico da solo non basta, e gli tolgono al più una riga col suo titolo (68 px) e un passo (8).
      const height = await chartHeight(page);
      expect(height).toBeLessThanOrEqual(CHART_MAX + 1);
      expect(height).toBeGreaterThan(CHART_MAX - 68 - 8 - 1);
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

  test('aperta a 768 e poi allargata: la scelta si fa sulla misura di desktop, non su quella compatta (D-TL12)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openAccumulo(page, { purchases: 14, closedPlans: 2 });
    const direct = await expectNoHoles(page, GRID, 'aperta a 1440', COLUMNS);
    await page.setViewportSize({ width: 768, height: 900 });
    await visitAccumuloCompact(page);
    await page.locator('#acc-classi-trigger').click();
    await expect(page.locator(`section[aria-label="${CLASSES}"] svg[role="img"]`)).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });
    const widened = await expectNoHoles(page, GRID, 'aperta a 768 e allargata a 1440', COLUMNS);
    // Stessi dati e stessa larghezza: la stessa pagina di chi la apre direttamente a 1440.
    expect(widened).toEqual(direct);
  });

  test('attorno alla soglia, con un solo piano concluso, nessun numero di acquisti lascia un buco (D-TL5)', async ({ page }) => {
    test.slow(); // Eight seeds and page loads: the 30 s of a single page ran out in the cloud with the layout sound.
    for (const purchases of [10, 11, 12, 13]) {
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        await openAccumulo(page, { purchases, closedPlans: 1 });
        await expectNoHoles(page, GRID, `${purchases} acquisti, 1 concluso a ${width}`, COLUMNS);
      }
    }
  });

  test('nella colonna stretta il nome di un piano interrotto si legge intero', async ({ page }) => {
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await openAccumulo(page, { purchases: 14, closedPlans: 2, interrupted: true });
      const tiles = await expectNoHoles(page, GRID, `nome lungo a ${width}`, COLUMNS);
      expect(byLabel(tiles, CLOSED).left).toBe(byLabel(tiles, CLASSES).left);
      await expect(page.locator(`section[aria-label="${CLOSED}"]`)).toContainText(LONG_PLAN_NAME);
      expect(await cutInClosedPlans(page), 'nome tagliato').toBe(0);
    }
  });

  test('un mese corto elenca le prossime rate, solo a desktop', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openAccumulo(page, { purchases: 2 });
    const upcoming = page.getByTestId('accumulo-upcoming');
    await expect(upcoming.locator('li').first()).toContainText('2 acquisti');
    for (const width of [390, 768, 1024]) {
      await page.setViewportSize({ width, height: 900 });
      await visitAccumuloCompact(page);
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

test('la sonda non conta come contenuto quello che è invisibile', async ({ page }) => {
  // Cinque righe da 32 px, le tre centrali nascoste: 3 × 32 = 96 px di bianco almeno, oltre i 56 ammessi.
  const rows = (hidden: string) => Array.from({ length: 5 }, (_, i) => `<div style="height:32px;line-height:32px;${i > 0 && i < 4 ? hidden : ''}">riga <button>vai</button></div>`).join('');
  const grid = (hidden: string) => `<div data-testid="prova" style="display:grid;grid-template-columns:1fr 1fr;gap:12px"><div><section aria-label="A">${rows(hidden)}</section></div><div><section aria-label="B">${rows('')}</section></div></div>`;
  await page.setContent(grid(''));
  await expectNoHoles(page, 'prova', 'tutto visibile', COLUMNS);
  for (const hidden of ['visibility:hidden', 'opacity:0']) {
    await page.setContent(grid(hidden));
    await expect(expectNoHoles(page, 'prova', hidden, COLUMNS)).rejects.toThrow('fascia bianca');
    expect((await measureTiles(page, 'prova'))[0].blank).toBeGreaterThanOrEqual(96);
  }
});
