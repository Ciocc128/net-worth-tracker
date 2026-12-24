/**
 * Tracciamento senza buchi (doc/tile-senza-buchi/README.md §§ 5–6, D-TL21…D-TL23) a 1440 e a 1920: «Da dove entrano» dentro
 * Entrate, spese e risparmio, con nessuna, poche e molte entrate, in un mese, in un anno e in un periodo senza grafico.
 * Account base, con entrate in più scritte e tolte qui; solo geometria e struttura, mai una cifra della pagina.
 */
import { test, expect, type Page } from '@playwright/test';
import { remove, write } from './accumuloFixture';
import { expectNoHoles, MAX_TILE_AIR, type TileReport } from './noHoles';

const GRID = 'tracciamento-grid';
/** 1280 è la larghezza più stretta di `desktop:` con un mouse. */
const WIDTHS = [1280, 1440, 1920];
const [TREND, FLOWS, INCOME, SOURCES] = ['Andamento del mese', 'Entrate, spese e risparmio', 'Entrate per categoria', 'Da dove entrano'];
/** Il grafico di Andamento prende l'altezza del mosaico accanto. */
const MONTH = { columns: 2, stretchedChart: TREND };
const MAX_INCOME = 6;
const NOW = new Date();
const MONTHS = ['Gen', 'Feb', 'Mar', 'Apr', 'Mag', 'Giu', 'Lug', 'Ago', 'Set', 'Ott', 'Nov', 'Dic'];
const BEFORE = new Date(NOW.getFullYear(), NOW.getMonth() - 1, 1, 12);

const flowsTile = (page: Page) => page.getByRole('region', { name: FLOWS, exact: true });
const sourceRows = (page: Page) => page.getByRole('list', { name: SOURCES }).getByRole('button');
const height = (tiles: TileReport[], label: string) => tiles.find((tile) => tile.label === label)!.height;

const row = (id: string, data: Record<string, unknown>, date: Date) =>
  write(`expenses/${id}`, { userId: 'test-user-1', currency: 'EUR', date, createdAt: date, updatedAt: date, ...data });

/** Lo Stipendio dell'account più `extra` categorie di entrata, in questo mese. */
async function seedIncome(extra: number): Promise<void> {
  await removeIncome();
  const today = new Date(NOW.getFullYear(), NOW.getMonth(), 1, 12);
  for (let n = 0; n < extra; n++) await row(`e2e-tl21-${n}`, { type: 'income', categoryId: `e2e-tl21-cat-${n}`, categoryName: `Entrata ${n + 1}`, amount: 500 - n * 50 }, today);
}
async function removeIncome(): Promise<void> {
  await Promise.all([...Array.from({ length: MAX_INCOME }, (_, n) => remove(`expenses/e2e-tl21-${n}`)), ...Array.from({ length: 11 }, (_, n) => remove(`expenses/e2e-tl21-deficit-${n}`)), ...Array.from({ length: 11 }, (_, n) => remove(`expenses/e2e-tl21-gain-${n}`)), remove('expenses/e2e-tl21-before')]);
}

async function visit(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/dashboard/cashflow?tab=tracking', { waitUntil: 'load' });
  await expect(flowsTile(page)).toBeVisible({ timeout: 90_000 });
  await flowsTile(page).getByRole('radio', { name: 'Entrate e spese' }).click();
}

/** Il bianco sotto «Da dove entrano», che la sonda non vede: accanto c'è il grafico. */
const blankUnderSources = (page: Page) =>
  flowsTile(page).evaluate((tile, heading) => {
    const list = Array.from(tile.querySelectorAll('p')).find((p) => p.textContent === heading)!.parentElement!.parentElement!;
    const last = Math.max(...Array.from(list.querySelectorAll('li, p')).map((el) => el.getBoundingClientRect().bottom));
    return Math.round(list.parentElement!.getBoundingClientRect().bottom - last);
  }, SOURCES);

test.setTimeout(150_000);
test.afterAll(removeIncome);

for (const extra of [0, 1, 2, 4, 6]) {
  test(`un mese con ${extra + 1} entrate: nessun buco, e la stessa altezza nelle due viste`, async ({ page }) => {
    await seedIncome(extra);
    for (const width of WIDTHS) {
      await visit(page, width);
      await expect(sourceRows(page)).toHaveCount(Math.min(extra + 1, 5));
      if (extra + 1 > 5) await expect(flowsTile(page)).toContainText('Altre categorie');
      await expect(page.getByRole('region', { name: INCOME })).toHaveCount(0);
      const flows = await expectNoHoles(page, GRID, `${extra + 1} entrate a ${width}`, MONTH);
      expect(await blankUnderSources(page)).toBeLessThanOrEqual(MAX_TILE_AIR);
      await flowsTile(page).getByRole('radio', { name: 'Risparmio' }).click();
      const savings = await expectNoHoles(page, GRID, `${extra + 1} entrate, vista Risparmio, a ${width}`, MONTH);
      expect(height(savings, FLOWS)).toBe(height(flows, FLOWS));
      await expect(sourceRows(page)).toHaveCount(Math.min(extra + 1, 5));
    }
  });
}

test('undici mesi in deficit, una nota lunga sotto la cifra: cambiare vista non sposta Movimenti', async ({ page }) => {
  await seedIncome(4);
  for (let n = 1; n <= 11; n++) {
    const date = new Date(NOW.getFullYear(), NOW.getMonth() - n, 1, 12);
    await row(`e2e-tl21-deficit-${n - 1}`, { type: 'variable', categoryId: 'seed-cat-food', categoryName: 'Alimentari', amount: -1500 }, date);
    await row(`e2e-tl21-gain-${n - 1}`, { type: 'income', categoryId: 'seed-cat-income', categoryName: 'Stipendio', amount: 1000 }, date);
  }
  for (const width of WIDTHS) {
    await visit(page, width);
    const flows = await expectNoHoles(page, GRID, `nota lunga a ${width}`, MONTH);
    await flowsTile(page).getByRole('radio', { name: 'Risparmio' }).click();
    await expect(flowsTile(page).getByText(/e altri \d+$/).filter({ visible: true })).toBeVisible();
    const savings = await expectNoHoles(page, GRID, `nota lunga, vista Risparmio, a ${width}`, MONTH);
    expect(height(savings, FLOWS)).toBe(height(flows, FLOWS));
    // Anche con una nota più lunga di quelle di oggi, su tre righe: lo spazio è lo stesso nelle due viste.
    await flowsTile(page).getByText(/e altri \d+$/).filter({ visible: true }).evaluate((el) => (el.textContent = 'settembre, novembre, dicembre e altri 8 mesi ancora in deficit'));
    const tall = (await flowsTile(page).boundingBox())!.height;
    expect(tall).toBeGreaterThan(height(savings, FLOWS));
    await flowsTile(page).getByRole('radio', { name: 'Entrate e spese' }).click();
    expect((await flowsTile(page).boundingBox())!.height).toBe(tall);
  }
});

/** Allunga una frase o una nota della vista mostrata, poi torna all'altra: il riquadro e Movimenti restano dove sono. */
for (const width of [1280, 1440]) {
  test(`a ${width} una frase su una riga in più, in una vista sola, non sposta Movimenti`, async ({ page }) => {
    await seedIncome(4);
    await visit(page, width);
    const top = async () => (await page.getByRole('region', { name: 'Movimenti' }).boundingBox())!.y;
    const reading = flowsTile(page).locator('p').filter({ visible: true }).first();
    for (const [shown, other] of [['Entrate e spese', 'Risparmio'], ['Risparmio', 'Entrate e spese']]) {
      await flowsTile(page).getByRole('radio', { name: shown }).click();
      const before = await top();
      await reading.evaluate((p) => p.append(` ${'parole in più '.repeat(20)}`));
      const after = await top();
      expect(after, `${shown}: la frase è andata a capo`).toBeGreaterThan(before);
      await flowsTile(page).getByRole('radio', { name: other }).click();
      expect(Math.abs((await top()) - after), `da ${shown} a ${other}`).toBeLessThan(1);
      await page.reload();
      await expect(flowsTile(page)).toBeVisible({ timeout: 60_000 });
    }
  });
}

test('accanto ai budget dell’anno il grafico di Andamento passa i 520 px e si ferma a 640 (D-TL23)', async ({ page }) => {
  await seedIncome(0);
  const budget = `budgets/test-user-1`;
  const annual = (id: string, name: string, order: number) => ({ id: `e2e-tl23-${order}`, kind: 'expense', scope: 'category', period: 'annual', categoryId: id, categoryName: name, amount: 1200, order });
  await write(budget, { userId: 'test-user-1', overallMonthlyAmount: 2000, alertsEnabled: false, items: [annual('seed-cat-food', 'Alimentari', 0)], updatedAt: NOW });
  try {
    await visit(page, 1440);
    await expect(page.locator('[data-mosaic-year]').filter({ visible: true }).first()).toBeVisible();
    const plot = page.getByRole('region', { name: TREND }).locator('.recharts-responsive-container').first();
    const plotHeight = async () => Math.round((await plot.boundingBox())!.height);
    const mosaic = page.getByRole('region', { name: 'Spese e budget per categoria' });
    // Alto quanto lo farebbero più budget: sotto i 640 px il grafico prende tutto lo spazio, oltre si ferma.
    await mosaic.evaluate((el) => (el.style.minHeight = '780px'));
    await expect.poll(plotHeight).toBeGreaterThan(530);
    expect(await plotHeight()).toBeLessThanOrEqual(641);
    await expectNoHoles(page, GRID, 'budget dell’anno a 1440', { ...MONTH, outOfRows: 'Spese e budget per categoria' });
    await mosaic.evaluate((el) => (el.style.minHeight = '1100px'));
    await expect.poll(plotHeight).toBe(640);
  } finally {
    await remove(budget);
  }
});

test('un mese senza entrate: la frase al posto della lista, e meno di 48 px sotto', async ({ page }) => {
  await seedIncome(0);
  await row('e2e-tl21-before', { type: 'variable', categoryId: 'seed-cat-food', categoryName: 'Alimentari', amount: -100 }, BEFORE);
  for (const width of WIDTHS) {
    await visit(page, width);
    await flowsTile(page).getByRole('button', { name: `Apri ${MONTHS[BEFORE.getMonth()]} ${BEFORE.getFullYear()}` }).click();
    await expect(flowsTile(page)).toContainText('Nessuna entrata registrata nel periodo.');
    await expectNoHoles(page, GRID, `senza entrate a ${width}`, MONTH);
    expect(await blankUnderSources(page)).toBeLessThanOrEqual(MAX_TILE_AIR);
  }
});

test('un anno, poi un periodo di un mese solo senza grafico: ogni tile ha la sua riga', async ({ page }) => {
  await seedIncome(2);
  const picker = page.getByRole('combobox', { name: /Periodo selezionato/ }).filter({ visible: true }).first();
  const pad = (n: number) => String(n).padStart(2, '0');
  const range = async (from: string, to: string) => {
    await picker.click();
    await page.locator('#period-picker-from').filter({ visible: true }).first().fill(from);
    await page.locator('#period-picker-to').filter({ visible: true }).first().fill(to);
    await page.getByRole('button', { name: 'Applica', exact: true }).filter({ visible: true }).first().click();
  };
  for (const width of WIDTHS) {
    await visit(page, width);
    await range(`01/01/${NOW.getFullYear()}`, `31/12/${NOW.getFullYear()}`);
    await expect(page.getByRole('region', { name: TREND })).toHaveCount(0, { timeout: 30_000 });
    await expectNoHoles(page, GRID, `anno a ${width}`, { columns: 1 });
    await range(`01/${pad(NOW.getMonth() + 1)}/${NOW.getFullYear()}`, `15/${pad(NOW.getMonth() + 1)}/${NOW.getFullYear()}`);
    await expect(flowsTile(page).getByRole('button', { name: /^Apri / })).toHaveCount(0);
    await expect(sourceRows(page)).toHaveCount(3);
    await expectNoHoles(page, GRID, `mezzo mese a ${width}`, { columns: 1 });
  }
});

test('una riga filtra Movimenti e si toglie; stretta a 768 la lista torna una riga sua, riallargata torna dentro', async ({ page }) => {
  await seedIncome(1);
  await visit(page, 1440);
  const before = await expectNoHoles(page, GRID, 'prima', MONTH);
  const movimenti = page.getByRole('region', { name: 'Movimenti' });
  const salary = sourceRows(page).filter({ hasText: 'Stipendio' });
  await salary.click();
  await expect(salary).toHaveAttribute('aria-current', 'true');
  await expect(movimenti).toContainText(/1 di \d+ voci/);
  await salary.click();
  await expect(salary).not.toHaveAttribute('aria-current', 'true');
  await expect(movimenti).not.toContainText(/1 di \d+ voci/);
  await page.mouse.move(2, 2);

  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(page.locator('#trk-entrate-trigger')).toBeVisible();
  await expect(sourceRows(page)).toHaveCount(0);
  await page.setViewportSize({ width: 1440, height: 900 });
  expect(await expectNoHoles(page, GRID, 'riallargata', MONTH)).toEqual(before);
});
