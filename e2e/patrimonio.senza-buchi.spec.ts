/**
 * TB6 «Patrimonio senza buchi» (doc/tile-senza-buchi/README.md §§ 5–6): a 1440 e a 1920 «Operazioni del mese» riempie il
 * posto accanto al totale con le operazioni dei mesi prima. Account base, con le operazioni scritte qui; importi
 * inventati e tondi. Il conto è uno solo e le classi sono cinque: «Conti» e «Classi» non hanno altre righe da
 * mostrare (D-TL9). La terza riga con «Intestatari» ha la sua prova: `patrimonio.intestatari.spec.ts`.
 */
import { test, expect, type Page } from '@playwright/test';
import { remove, write } from './accumuloFixture';
import { expectNoHoles } from './noHoles';

const GRID = 'patrimonio-grid';
const TRADES = 'Operazioni del mese';
const OTHERS = ['Conti', 'Classi'];
const COLUMNS = { columns: 4 };
const WIDTHS = [1440, 1920];
const MAX_TRADES = 24;
const tradeId = (n: number) => `e2e-tb6-trade-${n}`;

const clear = () => Promise.all(Array.from({ length: MAX_TRADES }, (_, n) => remove(`assetTransactions/${tradeId(n)}`)));

/** `now` operazioni di questo mese (il primo, che c'è sempre) e `before` nei mesi prima, tre al mese. */
async function seedTrades({ now, before }: { now: number; before: number }) {
  await clear();
  const today = new Date();
  const at = (monthsAgo: number, day: number) => new Date(today.getFullYear(), today.getMonth() - monthsAgo, day, 12);
  const dates = [...Array.from({ length: now }, () => at(0, 1)), ...Array.from({ length: before }, (_, n) => at(1 + Math.floor(n / 3), 5 + (n % 3)))];
  await Promise.all(
    dates.map((date, n) =>
      write(`assetTransactions/${tradeId(n)}`, { userId: 'test-user-1', assetId: 'seed-vwce', type: n % 4 === 3 ? 'sell' : 'buy', date, quantity: 1, pricePerUnit: 100 + n, priceEur: 100 + n, createdAt: date, updatedAt: date }),
    ),
  );
}

async function visit(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/dashboard/assets', { waitUntil: 'load' });
  await expect(page.locator('section#strumenti tbody tr').first()).toBeVisible({ timeout: 90_000 });
}
const rows = (page: Page) => page.getByRole('region', { name: TRADES, exact: true }).getByRole('button', { name: /acquisto|vendita/ });

test.setTimeout(120_000);
test.afterAll(clear);

for (const [name, shape, drawn] of [
  ['un mese vuoto e molte operazioni prima', { now: 0, before: 9 }, 6],
  ['una operazione nel mese e molte prima', { now: 1, before: 9 }, 5],
  ['sei operazioni nel mese', { now: 6, before: 3 }, 6],
  ['molte operazioni nel mese', { now: 12, before: 3 }, 6],
] as const) {
  test(`nessun buco con ${name}`, async ({ page }) => {
    await seedTrades(shape);
    for (const width of WIDTHS) {
      await visit(page, width);
      await expect(rows(page)).toHaveCount(drawn);
      await expectNoHoles(page, GRID, `${name} a ${width}`, { ...COLUMNS, outOfRows: OTHERS });
    }
  });
}

test('con poche operazioni in un anno si vedono tutte, e le colonne finiscono insieme (D-TL9)', async ({ page }) => {
  await seedTrades({ now: 0, before: 2 });
  for (const width of WIDTHS) {
    await visit(page, width);
    await expect(rows(page)).toHaveCount(2);
    await expectNoHoles(page, GRID, `due operazioni a ${width}`, { ...COLUMNS, outOfRows: [...OTHERS, TRADES] });
  }
});

test('le operazioni di prima ci sono solo a desktop; allargando, la pagina è quella di chi la apre larga', async ({ page }) => {
  await seedTrades({ now: 0, before: 9 });
  await visit(page, 1440);
  const direct = await expectNoHoles(page, GRID, 'aperta a 1440', { ...COLUMNS, outOfRows: OTHERS });
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.locator('#patrimonio-movimenti-trigger').waitFor({ timeout: 20_000 });
  await page.setViewportSize({ width: 1440, height: 900 });
  expect(await expectNoHoles(page, GRID, 'stretta e riallargata', { ...COLUMNS, outOfRows: OTHERS })).toEqual(direct);
});
