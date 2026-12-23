/**
 * TB4 «Analisi senza buchi» (doc/tile-senza-buchi/README.md §§ 5–6): a 1440 e a 1920 Fuori scala riempie lo spazio accanto a
 * Spese maggiori con le categorie più vicine alla soglia, qualunque sia il numero di quelle fuori scala. Account di Analisi
 * con `analisiFixture.ts`; solo geometria e struttura, mai una cifra della pagina.
 */
import { test, expect, type Page } from '@playwright/test';
import { expectNoHoles, MAX_ROW_AIR, MAX_TILE_AIR, measureTiles, type TileReport } from './noHoles';
import { hotName, LONG_NAME, nearName, removeAnalisiFixture, seedAnalisiFixture, wrappedName } from './analisiFixture';

const GRID = 'analisi-grid';
// Il grafico di Periodo si stira da solo sulle due righe accanto, da prima di TB4.
const COLUMNS = { columns: 4, stretchedChart: 'Periodo' };
const WIDTHS = [1440, 1920];
const [OUT_OF_SCALE, LARGEST] = ['Fuori scala', 'Spese maggiori'];

const tile = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const references = (page: Page) => page.getByRole('list', { name: /^Categorie più vicine alla soglia/ }).getByRole('button');
const flagged = (page: Page) => page.getByRole('list', { name: /^Categorie fuori scala/ }).getByRole('button');
const byLabel = (tiles: TileReport[], label: string) => tiles.find((t) => t.label === label)!;

const open = async (page: Page, width: number) => {
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/dashboard/analisi');
  await expect(tile(page, OUT_OF_SCALE)).toBeVisible({ timeout: 60_000 });
};

/** I limiti sulle due liste per categoria: con queste forme Fuori scala non ha medie, quindi nessuna riga (D-TL9). */
const expectListsFilled = async (page: Page, context: string) => {
  await page.waitForTimeout(800);
  const lists = (await measureTiles(page, GRID)).filter((t) => t.label.endsWith('per categoria'));
  expect(lists).toHaveLength(2);
  for (const t of lists) {
    expect(t.below, `${context} · ${t.label}`).toBeLessThanOrEqual(1);
    expect(t.air, `${context} · ${t.label}`).toBeLessThanOrEqual(MAX_TILE_AIR + 1);
    expect(t.band, `${context} · ${t.label}`).toBeLessThanOrEqual(MAX_ROW_AIR + 1);
  }
  return lists;
};

const chooseThisMonth = async (page: Page) => {
  await page.getByRole('combobox', { name: 'Mese' }).filter({ visible: true }).click();
  await page.getByRole('option').nth(new Date().getMonth() + 1).click();
  // Il mese è letto quando Fuori scala non dice più di essere misurato su un altro periodo.
  await expect(tile(page, OUT_OF_SCALE)).not.toContainText('non sul periodo scelto', { timeout: 30_000 });
};

test.afterAll(removeAnalisiFixture);

for (const hot of [0, 1, 3, 5]) {
  test(`nessun buco con ${hot} categorie fuori scala`, async ({ page }) => {
    await seedAnalisiFixture({ hot, near: 8, income: 8 });
    for (const width of WIDTHS) {
      await open(page, width);
      await expect(flagged(page)).toHaveCount(hot);
      await expectNoHoles(page, GRID, `${hot} fuori scala a ${width}`, COLUMNS);
      const shown = await references(page).count();
      // Dalla più vicina, senza salti: la prima è sempre Vicina 1.
      for (let n = 0; n < shown; n++) await expect(references(page).nth(n)).toHaveAccessibleName(new RegExp(`^${nearName(n)}, `));
      if (hot < 5) expect(shown).toBeGreaterThan(0);
      if (shown > 0) await expect(tile(page, OUT_OF_SCALE)).toContainText(shown === 1 ? 'La più vicina alla soglia' : 'Le più vicine alla soglia');
    }
  });
}

test('finite le righe vere resta il bianco, sotto le righe e non fra loro (D-TL9)', async ({ page }) => {
  await seedAnalisiFixture({ hot: 1, near: 1, income: 8, fresh: 6 });
  for (const width of WIDTHS) {
    await open(page, width);
    const tiles = await expectNoHoles(page, GRID, `un riferimento solo a ${width}`, { ...COLUMNS, outOfRows: OUT_OF_SCALE });
    expect(byLabel(tiles, OUT_OF_SCALE).height).toBe(byLabel(tiles, LARGEST).height);
    await expect(references(page)).toHaveCount(1);
    const [first, second] = [(await flagged(page).boundingBox())!, (await references(page).boundingBox())!];
    // 36 della riga, 21 del titolo, e il respiro di due righe e del titolo.
    expect(second.y - first.y).toBeLessThanOrEqual(57 + 2 * MAX_ROW_AIR + 1);
  }
});

test('cambiare mese e tornare indietro ritrova la stessa pagina', async ({ page }) => {
  await seedAnalisiFixture({ hot: 1, near: 8, income: 4 });
  await open(page, 1440);
  const read = async () => {
    await page.waitForTimeout(800);
    return measureTiles(page, GRID);
  };
  const before = await read();
  await page.getByRole('button', { name: 'Da inizio anno' }).or(page.getByRole('radio', { name: 'Da inizio anno' })).or(page.getByRole('tab', { name: 'Da inizio anno' })).filter({ visible: true }).first().click();
  await read();
  await page.getByRole('button', { name: 'Storico' }).or(page.getByRole('radio', { name: 'Storico' })).or(page.getByRole('tab', { name: 'Storico' })).filter({ visible: true }).first().click();
  await expect(tile(page, OUT_OF_SCALE)).toHaveCount(0);
  await page.getByRole('button', { name: 'Anno corrente' }).or(page.getByRole('radio', { name: 'Anno corrente' })).or(page.getByRole('tab', { name: 'Anno corrente' })).filter({ visible: true }).first().click();
  await expect(tile(page, OUT_OF_SCALE)).toBeVisible();
  expect(await read()).toEqual(before);
});

test('dati nuovi su una pagina già vista: le righe respirano al massimo di 8 px (la misura non resta quella di prima)', async ({ page }) => {
  await seedAnalisiFixture({ hot: 1, near: 8, income: 8 });
  await open(page, 1440);
  await expectNoHoles(page, GRID, 'prima', COLUMNS);
  await seedAnalisiFixture({ hot: 3, near: 8, income: 5 });
  await open(page, 1440);
  const rows = tile(page, 'Entrate per categoria').getByRole('listitem');
  // Cinque più lo Stipendio di gennaio dell'account.
  await expect(rows).toHaveCount(6);
  await expect.poll(async () => (await rows.nth(1).boundingBox())!.height).toBeGreaterThan(40);
  await expect.poll(async () => (await rows.nth(1).boundingBox())!.height).toBeLessThanOrEqual(36.5 + MAX_ROW_AIR + 0.5);
});

for (const income of [9, 11, 17]) {
  test(`${income + 1} entrate accanto a 12 spese dal nome lungo: prima le righe vere, poi il respiro (D-TL2)`, async ({ page }) => {
    await seedAnalisiFixture({ hot: 0, near: 10, income, wrapped: true });
    for (const width of WIDTHS) {
      await open(page, width);
      await expectNoHoles(page, GRID, `${income + 1} entrate a ${width}`, { ...COLUMNS, outOfRows: income < 17 ? 'Entrate per categoria' : undefined });
      const entrate = tile(page, 'Entrate per categoria');
      const shown = await entrate.getByRole('button', { name: /, [\d.]+\s€, / }).count();
      // Più delle otto di base; le altre sono nella riga che chiude, contate.
      expect(shown).toBeGreaterThan(8);
      if (shown < income + 1) await expect(entrate).toContainText(income + 1 - shown === 1 ? "Un'altra categoria" : `Altre ${income + 1 - shown} categorie`);
      else await expect(entrate.getByRole('button', { name: /^Mostra/ })).toHaveCount(0);
      // Con 10 e 12 finiscono: solo allora il bianco è ammesso (D-TL9).
      if (income < 17) expect(shown).toBe(income + 1);
      else expect(shown).toBeLessThan(18);
      // −0,5% si stampa −1%, con il segno (review di TB4).
      await expect(tile(page, OUT_OF_SCALE).getByRole('button', { name: new RegExp(`^${wrappedName(0)}, −1% sulla media`) })).toBeVisible();
    }
  });
}

test('sotto desktop le liste restano a otto righe', async ({ page }) => {
  await seedAnalisiFixture({ hot: 0, near: 10, income: 17, wrapped: true });
  await open(page, 1440);
  const direct = await expectNoHoles(page, GRID, 'aperta a 1440', COLUMNS);
  await open(page, 390);
  await page.locator('#analisi-entrate-trigger').click();
  await expect(tile(page, 'Entrate per categoria')).toContainText('Altre 10 categorie');
  await page.setViewportSize({ width: 1920, height: 900 });
  await expectNoHoles(page, GRID, 'allargata a 1920', COLUMNS);
  await page.setViewportSize({ width: 1440, height: 900 });
  expect(await expectNoHoles(page, GRID, 'poi a 1440', COLUMNS)).toEqual(direct);
});

test('cambiare periodo senza ricaricare: con meno righe nella stessa altezza il respiro si rimisura', async ({ page }) => {
  test.skip(new Date().getMonth() === 0, 'a gennaio il mese prima è di un altro anno');
  await seedAnalisiFixture({ hot: 1, near: 8, income: 6, incomeBefore: 1 });
  await open(page, 1440);
  const rows = tile(page, 'Entrate per categoria').getByRole('listitem');
  // L'anno riempie il tile con otto righe; nel mese sono sei, e la lista resta alta uguale: nessuna misura nuova da sola.
  await expect(rows).toHaveCount(8);
  await chooseThisMonth(page);
  await expect(rows).toHaveCount(6);
  await page.waitForTimeout(800);
  for (let n = 0; n < 6; n++) expect((await rows.nth(n).boundingBox())!.height).toBeLessThanOrEqual(36.5 + MAX_ROW_AIR + 0.5);
});

test('l\'ultima riga vera è più alta di quella che sostituisce: si vede «Un\'altra categoria», non un vuoto (riesame di TB4)', async ({ page }) => {
  await seedAnalisiFixture({ hot: 0, near: 12, income: 18, long: 'expenses' });
  await open(page, 1440);
  await chooseThisMonth(page);
  const spese = tile(page, 'Spese per categoria');
  await expect(spese).toContainText('Altre 4 categorie');
  const before = await expectListsFilled(page, 'chiuse');
  await tile(page, 'Entrate per categoria').getByRole('button', { name: /^Mostra tutte/ }).click();
  await expect(spese.getByRole('button', { name: /^Manutenzione/ })).toHaveCount(11);
  // La dodicesima: 2500 − 11 × 50.
  await expect(spese.getByRole('listitem').last()).toContainText(/Un'altra categoria\s*1\.950\s€/);
  await expectListsFilled(page, 'Entrate aperte');
  await tile(page, 'Entrate per categoria').getByRole('button', { name: /^Mostra meno/ }).click();
  expect(await expectListsFilled(page, 'richiuse')).toEqual(before);
});

test('chiudendo la Scheda il focus torna alla riga che l\'ha aperta, anche se allargando la pagina non ci starebbe più', async ({ page }) => {
  await seedAnalisiFixture({ hot: 0, near: 18, income: 12, long: 'income' });
  await open(page, 1440);
  await chooseThisMonth(page);
  const spese = tile(page, 'Spese per categoria');
  const thirteenth = spese.getByRole('button', { name: /^Spesa 13, / });
  await expect(thirteenth).toBeVisible();
  await thirteenth.press('Enter');
  const close = page.getByRole('button', { name: 'Chiudi la scheda' });
  await expect(close).toBeVisible();
  await page.setViewportSize({ width: 1920, height: 900 });
  await page.waitForTimeout(800);
  await close.press('Enter');
  await expect(close).toHaveCount(0);
  await page.waitForTimeout(800);
  await expect(thirteenth).toBeFocused();
  // «Mostra meno» la richiude, e il tasto resta.
  await spese.getByRole('button', { name: /^Mostra meno/ }).press('Enter');
  await expect(thirteenth).toHaveCount(0);
  await expect(spese.getByRole('button', { name: /^Mostra tutte/ })).toBeFocused();
  await expectListsFilled(page, 'richiusa a 1920');
});

test('se il riferimento che ha aperto la Scheda non c\'è più, il focus resta nel suo tile', async ({ page }) => {
  await seedAnalisiFixture({ hot: 1, near: 12, income: 8 });
  await open(page, 1440);
  await expectNoHoles(page, GRID, 'a 1440', COLUMNS);
  const count = await references(page).count();
  await references(page).last().press('Enter');
  const close = page.getByRole('button', { name: 'Chiudi la scheda' });
  await expect(close).toBeVisible();
  await page.setViewportSize({ width: 1920, height: 900 });
  await expect.poll(() => references(page).count()).toBeLessThan(count);
  await close.press('Enter');
  await expect(tile(page, OUT_OF_SCALE).locator(':focus')).toHaveCount(1);
});

test('un riferimento apre la sua scheda; aprirla e allungare Spese per categoria non sposta le righe', async ({ page }) => {
  await seedAnalisiFixture({ hot: 1, near: 8, income: 8 });
  await open(page, 1440);
  await expectNoHoles(page, GRID, 'chiuso', COLUMNS);
  const count = await references(page).count();
  await tile(page, 'Spese per categoria').getByRole('button', { name: /^Mostra tutte/ }).click();
  await expect(references(page)).toHaveCount(count);
  expect(Math.max(...(await measureTiles(page, GRID)).map((t) => t.below))).toBeLessThanOrEqual(1);
  await references(page).first().click();
  await expect(page.getByRole('region', { name: new RegExp(`^Scheda di ${nearName(0)}`) })).toBeVisible();
  await expect(references(page)).toHaveCount(count);
});

test('sotto desktop c\'è solo il riferimento di prima; allargando, la pagina è quella di chi la apre larga', async ({ page }) => {
  await seedAnalisiFixture({ hot: 0, near: 8, income: 8 });
  await open(page, 1440);
  const direct = await expectNoHoles(page, GRID, 'aperta a 1440', COLUMNS);
  for (const width of [390, 768, 1024]) {
    await open(page, width);
    await page.locator('#analisi-fuori-scala-trigger').click();
    await expect(references(page)).toHaveCount(1);
    await page.setViewportSize({ width: 1440, height: 900 });
    expect(await expectNoHoles(page, GRID, `aperta a ${width} e allargata`, COLUMNS)).toEqual(direct);
  }
  // Con una categoria fuori scala, su telefono nessun riferimento: come prima di TB4.
  await seedAnalisiFixture({ hot: 1, near: 8, income: 8 });
  await open(page, 390);
  await page.locator('#analisi-fuori-scala-trigger').click();
  await expect(flagged(page)).toHaveAccessibleName(new RegExp(`^${hotName(0)}, il 50% sopra la media`));
  await expect(references(page)).toHaveCount(0);
});

test('un nome lungo non allarga né allunga il tile', async ({ page }) => {
  await seedAnalisiFixture({ hot: 1, near: 8, income: 8, longNames: true });
  for (const width of WIDTHS) {
    await open(page, width);
    await expect(references(page).first()).toHaveAccessibleName(new RegExp(`^${LONG_NAME}`));
    await expectNoHoles(page, GRID, `nomi lunghi a ${width}`, COLUMNS);
  }
});
