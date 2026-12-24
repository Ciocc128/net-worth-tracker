/**
 * «Centri di costo senza buchi» (doc/tile-senza-buchi/README.md §§ 5–6, D-TL27…D-TL29): the list and a centre's detail at
 * 1440 and 1920, in the arrangements `lib/utils/costCenterLayout.ts` chooses on the counts. The heights that module holds are
 * estimates of what is drawn: a tile that grows or shrinks fails here. The centri account, with the centres of each case
 * written here and removed at the end; invented, round amounts.
 */
import { test, expect, type Page } from '@playwright/test';
import { remove, write } from './accumuloFixture';
import { expectNoHoles } from './noHoles';

const OWNER = 'test-user-centri';
const CENTER = 'e2e-sb-centro-0';
const NAME = 'Pangolino 0';
const MAX_CENTERS = 20;
const MAX_ROWS = 20;
const WIDTHS = [1440, 1920];
const TOTAL = 'Totale dei centri di costo';
const centerId = (n: number) => `e2e-sb-centro-${n}`;
const rowId = (n: number) => `e2e-sb-riga-${n}`;

const range = (count: number) => Array.from({ length: count }, (_, n) => n);

async function clear() {
  await Promise.all([...range(MAX_CENTERS).map((n) => remove(`costCenters/${centerId(n)}`)), ...range(MAX_ROWS).map((n) => remove(`expenses/${rowId(n)}`))]);
}

async function writeCenter(n: number, extra: Record<string, unknown> = {}) {
  const date = new Date(new Date().getFullYear() - 1, 5, 1, 12);
  await write(`costCenters/${centerId(n)}`, { userId: OWNER, name: `Pangolino ${n}`, color: `chart-${(n % 8) + 1}`, archivedAt: null, createdAt: date, updatedAt: date, ...extra });
}

async function writeRow(n: number, center: number, date: Date, category: number, sub: number | null) {
  await write(`expenses/${rowId(n)}`, {
    userId: OWNER, type: 'variable', currency: 'EUR', amount: -(100 + 50 * n), date, createdAt: date, updatedAt: date,
    categoryId: `e2e-sb-cat-${category}`, categoryName: `Voce ${category + 1}`,
    ...(sub === null ? {} : { subCategoryId: `e2e-sb-sub-${category}-${sub}`, subCategoryName: `Parte ${category + 1}.${sub + 1}` }),
    costCenterId: centerId(center), costCenterName: `Pangolino ${center}`,
  });
}

/** The first of this month: booked whatever day the suite runs. */
const thisMonth = () => new Date(new Date().getFullYear(), new Date().getMonth(), 1, 12);
const longAgo = () => new Date(new Date().getFullYear(), new Date().getMonth() - 7, 1, 12);

/** `subs`: how many subcategories each category holds; 0, one expense without a subcategory. */
async function seedDetail(subs: readonly number[], budget: boolean) {
  await clear();
  await writeCenter(0, budget ? { budgetAmount: 9000, budgetPeriod: 'annual' } : {});
  const rows = subs.flatMap<{ category: number; sub: number | null }>((count, category) => (count === 0 ? [{ category, sub: null }] : range(count).map((sub) => ({ category, sub }))));
  await Promise.all(rows.map(({ category, sub }, n) => writeRow(n, 0, thisMonth(), category, sub)));
}

async function visit(page: Page, width: number, center?: string) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/dashboard/cashflow?tab=cost-centers${center ? `&center=${center}` : ''}`, { waitUntil: 'load' });
  await expect(page.getByTestId(center ? 'centro-grid' : 'centri-grid')).toBeVisible({ timeout: 90_000 });
  // The page is drawn at once from the cached rows, then again from the server's: only the second is the seeded one.
  await expect(page.getByText('sto rileggendo')).toHaveCount(0, { timeout: 30_000 });
}

test.setTimeout(120_000);
test.afterAll(clear);

// ─── The list ─────────────────────────────────────────────────────────────────
// The account's own two centres are always there: Fenicottero (idle or not with the day of the year) and Ornitorinco, idle.

for (const [added, idle, budget] of [[1, 0, false], [3, 1, false], [3, 1, true], [5, 2, false], [8, 0, false], [10, 3, false], [10, 3, true], [16, 0, false], [20, 4, false]] as const) {
  test(`l'elenco con ${added + 2} centri, ${idle} fermi in più${budget ? ', col tetto' : ''}`, async ({ page }) => {
    await clear();
    await Promise.all(range(added).flatMap((n) => [writeCenter(n, budget ? { budgetAmount: 9000, budgetPeriod: 'annual' } : {}), writeRow(n, n, n < idle ? longAgo() : thisMonth(), 0, 0)]));
    for (const width of WIDTHS) {
      await visit(page, width);
      await expect(page.getByTestId('centri-grid')).toContainText(`Pangolino ${added - 1}`);
      const direct = await expectNoHoles(page, 'centri-grid', `${added + 2} centri a ${width}`, { columns: 2, stretchedChart: TOTAL });
      // The chart is no tower: 336px of figures and at most 520 of bars (D-TL27). With many more centers their list sets the height.
      if (added <= 10) expect(direct.find((tile) => tile.label === TOTAL)?.height).toBeLessThanOrEqual(900);
      // Every active centre is on screen, whatever Dormienti shows.
      await expect(page.getByRole('region', { name: 'Centri', exact: true }).locator('[data-center-row]')).toHaveCount(added + 2);
      await page.setViewportSize({ width: 768, height: 1024 });
      await page.locator('#cdc-centri-trigger').waitFor();
      await page.setViewportSize({ width, height: 900 });
      expect(await expectNoHoles(page, 'centri-grid', `${added + 2} centri, riallargato a ${width}`, { columns: 2, stretchedChart: TOTAL })).toEqual(direct);
    }
  });
}

// ─── The detail ───────────────────────────────────────────────────────────────

// `outOfRows`: with two categories the few subcategories are all drawn, breathe, and some white is left (D-TL9).
for (const [name, subs, budget, months, outOfRows] of [
  ['una sottocategoria', [1], false, 'Costo', false],
  ['una sottocategoria e il tetto', [1], true, 'Ciclo di vita', false],
  ['una categoria, due sottocategorie', [2], false, 'Ciclo di vita', false],
  ['una categoria, quattro sottocategorie e il tetto', [4], true, 'Ciclo di vita', false],
  ['una categoria, dodici sottocategorie', [12], false, 'Ciclo di vita', false],
  ['nessuna spesa', [], false, 'Costo', true],
  ['nessuna spesa e il tetto', [], true, 'Costo', true],
  ['due categorie senza sottocategorie', [0, 0], false, 'Ciclo di vita', false],
  ['tre categorie senza sottocategorie', [0, 0, 0], false, 'Ciclo di vita', false],
  ['tre categorie senza sottocategorie e il tetto', [0, 0, 0], true, 'Ciclo di vita', false],
  ['sei categorie senza sottocategorie', [0, 0, 0, 0, 0, 0], false, 'Ciclo di vita', false],
  ['due categorie', [1, 2], false, 'Costo', true],
  ['due categorie e il tetto', [2, 2], true, 'Costo', true],
  ['tre categorie, cinque sottocategorie', [3, 1, 1], false, 'Costo', false],
  ['sei categorie, quattordici sottocategorie e il tetto', [4, 3, 2, 2, 2, 1], true, 'Costo', false],
] as const) {
  test(`il dettaglio con ${name}`, async ({ page }) => {
    await seedDetail(subs, budget);
    const booked = subs.reduce<number>((sum, count) => sum + Math.max(count, 1), 0);
    // The expenses without a subcategory are one entry together.
    const total = subs.reduce<number>((sum, count) => sum + count, 0) + (subs.some((count) => count === 0) ? 1 : 0);
    for (const width of WIDTHS) {
      await visit(page, width, CENTER);
      await expect(page.getByRole('region', { name: 'Movimenti collegati', exact: true })).toContainText(new RegExp(`(^|\\D)${booked} voc[ei]`));
      await expectNoHoles(page, 'centro-grid', `${name} a ${width}`, { columns: 2, stretchedChart: months === 'Costo' ? `Costo di ${NAME}` : months, ...(outOfRows ? { outOfRows: 'Per sottocategoria' } : {}) });
      const tile = page.getByRole('region', { name: 'Per sottocategoria', exact: true });
      // The months are drawn once, in the tile the arrangement gives them to.
      await expect(page.getByTestId('centro-grid').getByRole('img', { name: /Spese mensili/ })).toHaveCount(1);
      if (total === 1) await expect(tile).toBeHidden();
      else {
        const rows = tile.getByRole('button', { name: /^Conta nel totale/ });
        const drawn = await rows.count();
        if (outOfRows) expect(drawn).toBe(total);
        if (drawn < total) {
          await tile.getByRole('button', { name: `Mostra tutte (${total})` }).click();
          await expect(rows).toHaveCount(total);
          await tile.getByRole('button', { name: 'Mostra meno' }).click();
          await expect(rows).toHaveCount(drawn);
        }
      }
    }
  });
}
