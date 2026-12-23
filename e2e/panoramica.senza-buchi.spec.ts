/**
 * TB5 «Panoramica senza buchi» (doc/tile-senza-buchi/README.md §§ 5–6): a 1440 e a 1920 le due colonne finiscono sulla stessa
 * riga con pochi, medi e molti dati. La risposta della pagina è riscritta da `panoramicaFixture.ts`; solo geometria e
 * struttura, mai una cifra della pagina.
 */
import { test, expect, type Page } from '@playwright/test';
import { expectNoHoles, measureTiles } from './noHoles';
import { openOverview } from './overviewFixture';
import { patchPanoramica, type PanoramicaShape } from './panoramicaFixture';

const GRID = 'panoramica-grid';
const WIDTHS = [1440, 1920];
// Le righe piene cominciano a colonne diverse da quelle sopra: 1, 6 e 8 nella prima; 1, 4, 6 e 8 nella seconda.
const FIRST = { columns: 3, stretchedChart: 'Patrimonio' };
const SECOND = { columns: 4, stretchedChart: 'Patrimonio' };

const tile = (page: Page, name: string | RegExp) => page.getByRole('region', { name, exact: typeof name === 'string' });
const assetRows = (page: Page) => tile(page, 'Asset principali').locator('.divide-y > div > span:first-child').filter({ visible: true });

const open = async (page: Page, width: number, shape: PanoramicaShape) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.setViewportSize({ width, height: 900 });
  await patchPanoramica(page, shape);
  await openOverview(page);
};

const CASES: Array<[name: string, shape: PanoramicaShape, options: { columns: number; stretchedChart: string; outOfRows?: string }]> = [
  // Tre asset sono tutte le righe vere (D-TL9).
  ['pochi dati', { classes: 3, assets: 3, expenses: 2, incomes: 1, drivers: 1, movers: 1 }, { ...FIRST, outOfRows: 'Asset principali' }],
  ['inizio mese', { expenses: 2, incomes: 1 }, FIRST],
  ['molte spese e due entrate', { incomes: 2 }, FIRST],
  ['cinque spese e tre entrate', { expenses: 5, incomes: 3 }, FIRST],
  ['dodici spese e tre entrate', { incomes: 3 }, SECOND],
  ['dodici spese e sei entrate', {}, SECOND],
  ['tre classi, molte categorie', { classes: 3 }, SECOND],
  ['sei classi, una entrata', { classes: 6, incomes: 1 }, SECOND],
  ['nomi lunghi, otto classi, quaranta asset', { classes: 8, assets: 40, incomes: 12, movers: 8, longNames: true }, SECOND],
  ['immobili col mutuo e intestatari', { mortgages: 6, ownership: true }, SECOND],
  ['senza costi', { drivers: null }, { ...SECOND, columns: 3 }],
];

for (const [name, shape, options] of CASES) {
  test(`nessun buco: ${name}`, async ({ page }) => {
    for (const width of WIDTHS) {
      await open(page, width, shape);
      await expectNoHoles(page, GRID, `${name} a ${width}`, options);
    }
  });
}

test('senza cifre del mese: Patrimonio e Cashflow a tutta larghezza', async ({ page }) => {
  for (const width of WIDTHS) {
    await open(page, width, { noCashflow: true });
    await expectNoHoles(page, GRID, `senza mese a ${width}`, { columns: 2, stretchedChart: 'Patrimonio' });
    await expect(page.getByRole('heading', { level: 3, name: 'Come va il mese' })).toBeHidden();
  }
});

test('Asset principali: righe vere in ordine, contate, e il resto rimandato a Patrimonio', async ({ page }) => {
  await open(page, 1440, {});
  await expectNoHoles(page, GRID, 'medi', SECOND);
  const shown = await assetRows(page).count();
  expect(shown).toBeGreaterThan(5);
  for (let n = 0; n < shown; n++) await expect(assetRows(page).nth(n)).toHaveText(`Fenicottero ${n + 1}`);
  await expect(tile(page, 'Asset principali')).toContainText(`${shown} di 24`);
  await expect(tile(page, 'Asset principali')).toContainText('Tutti e 24 in Patrimonio');
});

test('Costi mostra altri strumenti accanto a un tile più alto; Sintesi ha finito le righe (D-TL9)', async ({ page }) => {
  await open(page, 1440, { goals: 3, drivers: 6 });
  await expectNoHoles(page, GRID, 'tre traguardi', { columns: 5, stretchedChart: 'Patrimonio', outOfRows: 'Sintesi patrimoniale' });
  expect(await tile(page, 'Costi').getByText(/^Ornitorinco/).count()).toBeGreaterThan(3);
});

test('Costi largo: con più di tre strumenti le cifre stanno a sinistra della lista (D-TL18); con tre, o stretto, sopra', async ({ page }) => {
  // Una lettura sola: i dati salvati lasciano il posto ai nuovi mentre si misura, e il riquadro si ridisegna.
  const costi = () => tile(page, 'Costi').evaluate((el) => {
    const label = (text: string) => Array.from(el.querySelectorAll('p')).find((p) => p.textContent === text)?.getBoundingClientRect();
    const [figure, list] = [label('Costo annuo'), label('Pesano di più')];
    const instruments = Array.from(el.querySelectorAll('span')).filter((span) => span.children.length === 0 && span.textContent?.startsWith('Ornitorinco')).length;
    return { beside: figure && list ? list.left > figure.right : null, moreThanThree: instruments > 3 };
  });
  for (const width of WIDTHS) {
    for (const drivers of [4, 6, 12]) {
      await open(page, width, { drivers });
      await expectNoHoles(page, GRID, `${drivers} strumenti a ${width}`, SECOND);
      await expect.poll(costi, `${drivers} strumenti a ${width}`).toEqual({ beside: true, moreThanThree: true });
    }
    await open(page, width, { drivers: 3 });
    await expect.poll(costi, `tre strumenti a ${width}`).toEqual({ beside: false, moreThanThree: false });
  }
  await open(page, 1440, { drivers: 6, goals: 1 });
  await expect(tile(page, /^Traguardo/)).toBeVisible();
  await expect.poll(async () => (await costi()).beside, 'accanto a un traguardo').toBe(false);
  // Aperta stretta e poi allargata: la stessa di chi la apre larga.
  await open(page, 1024, { drivers: 6 });
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(costi, 'allargata').toEqual({ beside: true, moreThanThree: true });
  await expectNoHoles(page, GRID, 'allargata', SECOND);
});

test('sotto desktop cinque asset come prima; allargando, la pagina è quella di chi la apre larga', async ({ page }) => {
  for (const [shape, options] of [[{}, SECOND], [{ expenses: 2, incomes: 1 }, FIRST]] as const) {
    await open(page, 1440, shape);
    const direct = await expectNoHoles(page, GRID, 'aperta a 1440', options);
    for (const width of [390, 768, 1024]) {
      await open(page, width, shape);
      await page.locator('#panoramica-asset-trigger').click();
      await expect(assetRows(page)).toHaveCount(5);
      await page.setViewportSize({ width: 1440, height: 900 });
      expect(await expectNoHoles(page, GRID, `aperta a ${width} e allargata`, options)).toEqual(direct);
    }
  }
});

test('una lettura salvata lascia il posto ai dati nuovi: la disposizione è quella dei dati nuovi', async ({ page }) => {
  await open(page, 1440, {});
  await expectNoHoles(page, GRID, 'tante categorie', SECOND);
  await page.waitForTimeout(1500); // il salvataggio della cache
  await open(page, 1440, { expenses: 2, incomes: 1 });
  await expect(tile(page, 'Spese per categoria').getByRole('listitem')).toHaveCount(2);
  await expectNoHoles(page, GRID, 'inizio mese', FIRST);
});

test('dopo una lettura fallita, «Riprova» sceglie la disposizione dei dati riletti', async ({ page }) => {
  await open(page, 1440, {});
  const before = await expectNoHoles(page, GRID, 'prima', SECOND);
  await page.waitForTimeout(1500); // il salvataggio della cache
  // Due minuti dopo la lettura salvata è vecchia, e la rilettura fallisce.
  await page.clock.install({ time: new Date(Date.now() + 2 * 60_000) });
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.route('**/api/dashboard/overview*', (route) => route.fulfill({ status: 500, json: {} }));
  await page.goto('/dashboard');
  const retry = page.getByRole('button', { name: 'Riprova' });
  await retry.waitFor({ timeout: 45_000 });
  await expect(page.getByTestId(GRID)).toHaveCount(0);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await patchPanoramica(page, {});
  await retry.click();
  await expect(page.getByTestId(GRID)).toBeVisible();
  expect(await expectNoHoles(page, GRID, 'dopo «Riprova»', SECOND)).toEqual(before);
});

test('la disposizione resta quella dell\'apertura: periodo del grafico, larghezza, Intestatari aperto', async ({ page }) => {
  await open(page, 1440, { ownership: true });
  const before = await expectNoHoles(page, GRID, 'aperta', SECOND);
  await page.getByRole('radio', { name: 'YTD' }).filter({ visible: true }).click();
  await page.waitForTimeout(500);
  expect(await measureTiles(page, GRID)).toEqual(before);
  await page.locator('#panoramica-intestatari-trigger').click();
  await expect(page.locator('#panoramica-intestatari-trigger')).toHaveAttribute('aria-expanded', 'true');
  await page.waitForTimeout(500);
  expect((await measureTiles(page, GRID)).slice(0, -1).map((t) => [t.label, t.height, t.left])).toEqual(before.slice(0, -1).map((t) => [t.label, t.height, t.left]));
  await page.locator('#panoramica-intestatari-trigger').click();
  await page.setViewportSize({ width: 1920, height: 900 });
  await expectNoHoles(page, GRID, 'allargata a 1920', SECOND);
  await page.setViewportSize({ width: 1440, height: 900 });
  expect(await expectNoHoles(page, GRID, 'di nuovo a 1440', SECOND)).toEqual(before);
});

test('la seconda disposizione è scelta prima di essere dipinta: nessun tile si sposta all\'apertura', async ({ page }) => {
  await page.addInitScript(() => {
    const seen = new Set<string>();
    (window as unknown as { __cells: Set<string> }).__cells = seen;
    const read = () => {
      const cell = document.querySelector('[data-cell="composizione"]');
      if (cell) seen.add(String(Math.round(cell.getBoundingClientRect().width)));
      requestAnimationFrame(read);
    };
    requestAnimationFrame(read);
  });
  await open(page, 1440, {});
  await expectNoHoles(page, GRID, 'aperta', SECOND);
  expect(await page.evaluate(() => (window as unknown as { __cells: Set<string> }).__cells.size)).toBe(1);
});

test('da tastiera l\'ordine è quello del DOM, nelle due disposizioni', async ({ page }) => {
  const order = async () => page.getByTestId(GRID).evaluate((grid) => Array.from(grid.querySelectorAll('section')).map((s) => s.getAttribute('aria-label')));
  await open(page, 1440, {});
  await expectNoHoles(page, GRID, 'seconda', SECOND);
  const second = await order();
  await open(page, 1440, { expenses: 2, incomes: 1 });
  await expectNoHoles(page, GRID, 'prima', FIRST);
  expect(await order()).toEqual(second);
  expect(second.map((label) => label!.replace(/ · .*/, ''))).toEqual(['Patrimonio', 'Sintesi patrimoniale', 'Cashflow', 'Composizione', 'Costi', 'Spese per categoria', 'Entrate per categoria', 'Asset principali']);
});
