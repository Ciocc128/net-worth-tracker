/**
 * TB3 «FIRE › E se senza buchi» (doc/tile-senza-buchi/README.md §§ 5–6): a 1440 e a 1920 Evento e Prima e dopo finiscono
 * sulla stessa riga con poche e con molte entrate e con ognuno dei quattro eventi. Account base con `whatIfFixture.ts`;
 * solo geometria e struttura, mai una cifra del piano.
 */
import { test, expect, type Page } from '@playwright/test';
import { expectNoHoles, measureTiles, type TileReport } from './noHoles';
import { categoryName, LONG_CATEGORY, LONG_SUBCATEGORY, removeWhatIfFixture, seedWhatIfFixture, subCategoryName, type WhatIfShape } from './whatIfFixture';

const GRID = 'whatif-grid';
const COLUMNS = { columns: 2 };
const WIDTHS = [1440, 1920];
const [EVENT, BEFORE_AFTER, DELTA] = ['Evento simulato', "Prima e dopo l'evento", "Delta dell'evento"];
const MANY: WhatIfShape = { groups: [3, 4, 2, 3, 0, 0, 0], labor: 1 };

const visit = async (page: Page, width: number) => {
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/dashboard/fire-simulations?tab=whatif', { waitUntil: 'load' });
  await expect(page.getByRole('list', { name: 'Fonti di reddito' })).toBeVisible({ timeout: 60_000 });
};
const pick = (page: Page, name: string) => page.getByRole('group', { name: 'Tipo di evento' }).getByRole('button', { name }).click();
const sources = (page: Page) => page.getByRole('list', { name: 'Fonti di reddito' });
const byLabel = (tiles: TileReport[], label: string) => tiles.find((tile) => tile.label === label)!;
/** Delta sotto il grafico (seconda disposizione) o a tutta larghezza sotto i due (prima). */
const deltaClimbs = (tiles: TileReport[]) => byLabel(tiles, DELTA).left === byLabel(tiles, BEFORE_AFTER).left;
const chartHeight = async (page: Page) => (await page.getByTestId('whatif-chart').boundingBox())!.height;

test.afterAll(removeWhatIfFixture);

for (const [name, shape, climbs] of [
  ['una entrata', { groups: [0], labor: 0 }, false],
  ['8 righe', { groups: [2, 1, 0, 0, 0], labor: 0 }, true],
  ['19 righe', MANY, true],
  ['26 righe, tutte scelte', { groups: [5, 5, 4, 4, 0, 0, 0, 0] }, true],
] as const) {
  test(`nessun buco con ${name}, oggi e in un anno futuro`, async ({ page }) => {
    await seedWhatIfFixture({ ...shape, groups: [...shape.groups] });
    for (const width of WIDTHS) {
      await visit(page, width);
      const tiles = await expectNoHoles(page, GRID, `${name} a ${width}`, COLUMNS);
      expect(tiles.map((tile) => tile.label)).toEqual([EVENT, BEFORE_AFTER, DELTA]);
      expect(deltaClimbs(tiles)).toBe(climbs);
      const height = await chartHeight(page);
      expect(height).toBeGreaterThanOrEqual(180);
      expect(height).toBeLessThanOrEqual(560);
      await page.locator('#whatIfWhenYear').fill(String(new Date().getFullYear() + 4));
      const later = await expectNoHoles(page, GRID, `${name}, più avanti, a ${width}`, COLUMNS);
      expect(deltaClimbs(later), 'scrivere nel modulo non sposta un tile').toBe(climbs);
    }
  });
}

test('attorno alla soglia nessun numero di entrate lascia un buco (D-TL5)', async ({ page }) => {
  test.setTimeout(120_000);
  for (const groups of [[2, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0, 0], [2, 1, 0]]) {
    await seedWhatIfFixture({ groups, labor: 0 });
    for (const width of WIDTHS) {
      await visit(page, width);
      await expectNoHoles(page, GRID, `${JSON.stringify(groups)} a ${width}`, COLUMNS);
    }
  }
});

test('gli altri eventi, vuoti e compilati: ognuno ha la sua disposizione e tornando indietro la ritrova (D-TL3)', async ({ page }) => {
  await seedWhatIfFixture(MANY);
  for (const width of WIDTHS) {
    await visit(page, width);
    const first = await expectNoHoles(page, GRID, `perdita di lavoro a ${width}`, COLUMNS);
    for (const [event, field, value] of [
      ['Acquisto importante', '#whatIfPurchaseAmount', '5000'],
      ['Risparmio e spese', '#whatIfSavingsDelta', '-6000'],
      ['Entrata straordinaria', '#whatIfWindfallAmount', '50000'],
    ]) {
      await pick(page, event);
      expect(deltaClimbs(await expectNoHoles(page, GRID, `${event} vuoto a ${width}`, COLUMNS))).toBe(false);
      await page.locator(field).fill(value);
      expect(deltaClimbs(await expectNoHoles(page, GRID, `${event} a ${width}`, COLUMNS))).toBe(false);
    }
    await pick(page, 'Perdita di lavoro');
    expect(await expectNoHoles(page, GRID, `di nuovo perdita di lavoro a ${width}`, COLUMNS)).toEqual(first);
  }
});

test('un elenco lungo si ferma a 12 righe, con le voci scelte visibili, e una spunta non sposta righe (D-TL8)', async ({ page }) => {
  // La categoria di lavoro è l'ultima: 17 righe prima di lei.
  await seedWhatIfFixture({ groups: [5, 5, 4, 2], labor: 3 });
  await visit(page, 1440);
  const boxes = sources(page).getByRole('checkbox');
  await expect(boxes).toHaveCount(12);
  await expect(sources(page)).toContainText(subCategoryName(3, 0));
  await expect(sources(page)).toContainText(subCategoryName(3, 1));
  const before = await sources(page).innerText();
  const tiles = await expectNoHoles(page, GRID, 'chiuso', COLUMNS);

  const row = sources(page).locator('label', { hasText: subCategoryName(3, 1) });
  await row.click();
  await expect(row.getByRole('checkbox')).not.toBeChecked();
  expect(await sources(page).innerText()).toBe(before);
  await row.click();

  const more = page.getByRole('button', { name: 'Mostra tutte' });
  await more.click();
  await expect(boxes).toHaveCount(20);
  const open = await measureTiles(page, GRID);
  expect(Math.max(...open.map((tile) => tile.below))).toBeLessThanOrEqual(1);
  expect(open.map((tile) => tile.left)).toEqual(tiles.map((tile) => tile.left));
  await page.getByRole('button', { name: 'Mostra meno' }).click();
  await expect(boxes).toHaveCount(12);
  await page.mouse.move(700, 600);
  await page.mouse.wheel(0, 500);
  expect(await expectNoHoles(page, GRID, 'richiuso, con la pagina scorsa', COLUMNS)).toEqual(tiles);

  await page.getByRole('button', { name: 'Tutte', exact: true }).click();
  await expect(page.getByText(/altre \d+ voci, tutte scelte/)).toBeVisible();
});

test('i nomi lunghi si leggono interi', async ({ page }) => {
  await seedWhatIfFixture({ groups: [3, 0, 0], labor: 0, longNames: true });
  for (const width of WIDTHS) {
    await visit(page, width);
    await expect(sources(page)).toContainText(LONG_CATEGORY);
    await expect(sources(page)).toContainText(LONG_SUBCATEGORY);
    expect(await sources(page).locator('label span').evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow === 'hidden').length)).toBe(0);
    await expectNoHoles(page, GRID, `nomi lunghi a ${width}`, COLUMNS);
  }
});

test('sotto desktop l\'elenco è intero; allargando, la pagina è quella di chi la apre larga', async ({ page }) => {
  await seedWhatIfFixture(MANY);
  await visit(page, 1440);
  const direct = await expectNoHoles(page, GRID, 'aperta a 1440', COLUMNS);
  for (const width of [390, 1024, 768]) {
    await visit(page, width);
    await expect(sources(page).getByRole('checkbox')).toHaveCount(19);
    await expect(page.getByRole('button', { name: 'Mostra tutte' })).toHaveCount(0);
  }
  await page.locator('#whatif-prima-dopo-trigger').click();
  await expect(page.getByTestId('whatif-chart')).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  expect(await expectNoHoles(page, GRID, 'aperta a 768 e allargata', COLUMNS)).toEqual(direct);
});

test('allargando la pagina, l\'unica entrata scelta da stretto resta visibile (review di TB3)', async ({ page }) => {
  test.setTimeout(120_000);
  await seedWhatIfFixture(MANY);
  const last = categoryName(MANY.groups.length - 1);
  const row = sources(page).locator('label', { hasText: last });
  for (const width of [390, 768, 1024]) {
    await visit(page, width);
    await page.getByRole('button', { name: 'Nessuna', exact: true }).click();
    await row.click();
    for (const wide of WIDTHS) {
      await page.setViewportSize({ width: wide, height: 900 });
      await expect(sources(page).getByRole('checkbox')).toHaveCount(12);
      await expect(row.getByRole('checkbox'), `da ${width} a ${wide}`).toBeChecked();
      await expect(page.getByText(/altre \d+ voci/)).not.toContainText('scelta');
    }
  }
});

test('la sonda si accorge del vuoto che c\'era prima', async ({ page }) => {
  await seedWhatIfFixture(MANY);
  await visit(page, 1440);
  await expectNoHoles(page, GRID, 'pagina sana', COLUMNS);
  await page.addStyleTag({ content: `[data-testid="${GRID}"] div:has(> section) { align-self: start !important } [data-testid="whatif-chart"] { height: 180px !important }` });
  await expect(expectNoHoles(page, GRID, 'tile non stirati', COLUMNS)).rejects.toThrow('vuoto fra i tile');
});
