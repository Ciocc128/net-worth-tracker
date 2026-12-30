/**
 * TB1 «Strategia senza buchi» (doc/tile-senza-buchi/README.md § 6, criteri 1–3 e 5): con un modello di 4, 10, 16 e 20
 * strumenti, a 1440 e a 1920, le due colonne finiscono sulla stessa riga e il bianco dentro i tile resta nel respiro
 * ammesso. Account base con la fixture di `strategiaFixture.ts`; solo geometria, mai una cifra.
 */
import { editTargets } from './strategiaEdit';
import { test, expect, type Page } from '@playwright/test';
import { expectNoHoles, measureTiles } from './noHoles';
import { restoreStrategia, writeStrategia } from './strategiaFixture';

const GRID = 'strategia-grid';
const COLUMNS = { columns: 2 };
const MODEL_TILE = 'Portafoglio modello';

async function openStrategia(page: Page) {
  await page.goto('/dashboard/allocation?tab=strategia', { waitUntil: 'load' });
  await expect(page.locator('section[aria-label="Portafoglio modello"] tbody tr').first()).toBeVisible({ timeout: 60_000 });
  await editTargets(page);
  await expect(page.locator('section[aria-label="Effetto dei target"] li').first()).toBeVisible();
}

test.afterAll(restoreStrategia);

// D-SP5: la pagina letta, due righe di due tile a bordi allineati. Il bianco in fondo a Regola e Criteri è quello
// dello schizzo approvato (doc/accumulo-semplice § 7): qui si chiedono solo le colonne e i bordi.
for (const instruments of [4, 20]) {
  test(`pagina letta con ${instruments} strumenti: due colonne, nessun vuoto fra i tile`, async ({ page }) => {
    await writeStrategia(instruments);
    for (const width of [1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/dashboard/allocation?tab=strategia', { waitUntil: 'load' });
      await expect(page.locator('section[aria-label="Portafoglio modello"] tbody tr').first()).toBeVisible({ timeout: 60_000 });
      await expect
        .poll(async () => {
          const tiles = await measureTiles(page, GRID);
          return [tiles.length, new Set(tiles.map((tile) => tile.left)).size, Math.max(...tiles.map((tile) => tile.below)) <= 1];
        })
        .toEqual([4, 2, true]);
    }
  });
}

for (const instruments of [4, 10, 16, 20]) {
  test(`nessun buco con ${instruments} strumenti nel modello`, async ({ page }) => {
    await writeStrategia(instruments);
    for (const width of [1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await openStrategia(page);
      await expectNoHoles(page, GRID, `${instruments} strumenti a ${width}`, COLUMNS);
    }
  });
}

// Il gruppo in fondo, a cavallo dell'ottava riga, in mezzo alla lista e in testa.
for (const [instruments, grouped, groupAt] of [[20, 2, 19], [20, 6, 15], [16, 3, 14], [20, 6, 8], [20, 6, 5], [20, 6, 1]]) {
  test(`nessun buco con ${instruments} strumenti e un gruppo di ${grouped} dalla riga ${groupAt}`, async ({ page }) => {
    await writeStrategia(instruments, { grouped, groupAt });
    const model = page.locator('section[aria-label="Portafoglio modello"]');
    const rows = model.locator('tbody tr');
    for (const width of [1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await openStrategia(page);
      await expectNoHoles(page, GRID, `${instruments} strumenti, gruppo di ${grouped} dalla riga ${groupAt}, a ${width}`, COLUMNS);
      // Chiuso, il gruppo è una riga sola: né obbliga a mostrare il resto, né toglie pesi dagli otto minimi.
      expect(await rows.count()).toBeGreaterThanOrEqual(8);
      expect(await rows.count()).toBeLessThan(instruments);
    }
    if (groupAt <= 8) await expect(model.getByText(`INV${groupAt} · con altri ${grouped - 1} equivalenti`)).toBeVisible();
    await model.getByRole('button', { name: /^Mostra tutti i \d+ pesi$/ }).click();
    await expect(rows).toHaveCount(instruments);
    await expect(model.getByText(/non riceve acquisti/)).toHaveCount(grouped - 1);
  });
}

test('un portafoglio di quattro strumenti: bordi allineati e nessuna riga vera lasciata fuori (D-TL9)', async ({ page }) => {
  await writeStrategia(4, { small: true });
  for (const width of [1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await openStrategia(page);
    await expectNoHoles(page, GRID, `portafoglio piccolo a ${width}`, { ...COLUMNS, outOfRows: MODEL_TILE });
    await expect(page.locator('section[aria-label="Portafoglio modello"] tbody tr')).toHaveCount(4);
    // I due strumenti fuori dal modello hanno la loro riga: non resta altro da mostrare.
    await expect(page.getByTestId('model-outside-rows').locator('li')).toHaveCount(2);
    // Il limite vale per il solo Portafoglio modello: un altro tile gonfiato si vede ancora.
    const style = await page.addStyleTag({ content: '[data-tile="rule"] > section { padding-bottom: 144px !important }' });
    await expect(expectNoHoles(page, GRID, `Regola gonfiata a ${width}`, { ...COLUMNS, outOfRows: MODEL_TILE })).rejects.toThrow('fascia bianca');
    await style.evaluate((node) => (node as Element).remove());
  }
});

test('sotto desktop un modello lungo mostra tutti i pesi, senza «Mostra tutti»', async ({ page }) => {
  await writeStrategia(20);
  for (const width of [390, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/dashboard/allocation?tab=strategia', { waitUntil: 'load' });
    const model = page.locator('section[aria-label="Portafoglio modello"]');
    await expect(model.locator('tbody tr')).toHaveCount(20, { timeout: 60_000 });
    await expect(model.getByRole('button', { name: /^Mostra tutti/ })).toHaveCount(0);
  }
});

test('la sonda dà lo stesso esito dopo aver aperto e richiuso il modello, con la pagina scorsa', async ({ page }) => {
  await writeStrategia(20, { grouped: 6, groupAt: 8 });
  await openStrategia(page);
  const before = await expectNoHoles(page, GRID, 'in cima', COLUMNS);
  const model = page.locator('section[aria-label="Portafoglio modello"]');
  await model.getByRole('button', { name: /^Mostra tutti i \d+ pesi$/ }).click();
  await model.getByRole('button', { name: 'Mostra meno' }).click();
  expect(await page.getByTestId(GRID).evaluate((grid) => grid.getBoundingClientRect().top)).toBeLessThan(0);
  expect(await expectNoHoles(page, GRID, 'dopo lo scorrimento', COLUMNS)).toEqual(before);
});

test('la sonda si accorge di un vuoto, di un tile gonfiato e di una colonna sola', async ({ page }) => {
  await writeStrategia(10);
  await openStrategia(page);
  await expectNoHoles(page, GRID, 'pagina sana', COLUMNS);
  for (const [css, reason] of [
    ['[data-tile="criteria"] { margin-top: 100px }', 'vuoto fra i tile'],
    ['[data-tile="rule"] > section { padding-bottom: 144px !important }', 'fascia bianca'],
    ['[data-tile] { grid-column: 1 / -1 !important; grid-row: auto !important }', 'colonne'],
  ]) {
    const style = await page.addStyleTag({ content: css });
    await expect(expectNoHoles(page, GRID, css, COLUMNS)).rejects.toThrow(reason);
    await style.evaluate((node) => (node as Element).remove());
  }
});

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
  const line = model.getByText(/\d+ qui sotto, poi .*INV/);
  await expect(line).toBeVisible();
  // Ognuno dei sedici strumenti lasciati fuori sta in una riga o nella frase, una volta sola.
  const [names, sentence] = [await outside.allInnerTexts(), await line.innerText()];
  for (let n = 5; n <= 20; n += 1) {
    const inRow = names.some((name) => name.split('\n')[0] === `Strumento inventato ${n}`);
    const inSentence = new RegExp(`\\bINV${n}\\b`).test(sentence);
    expect([inRow, inSentence].filter(Boolean), `INV${n} · ${sentence} · ${names.join(' | ')}`).toHaveLength(1);
  }
});
