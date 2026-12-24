/**
 * TB6 «Centri di costo senza buchi» (doc/tile-senza-buchi/README.md §§ 5–6): l'elenco e il dettaglio a 1440 e a 1920, nelle due
 * disposizioni (`centerListsBesideTotal`, `centerTilesBesideCost`). Account dei centri, con un centro in più scritto qui e
 * tolto alla fine; importi inventati e tondi.
 */
import { test, expect, type Page } from '@playwright/test';
import { remove, write } from './accumuloFixture';
import { expectNoHoles, type TileReport } from './noHoles';

const OWNER = 'test-user-centri';
const CENTER = 'e2e-tb6-centro';
const NAME = 'Pangolino';
const MAX_ROWS = 16;
const WIDTHS = [1440, 1920];
const rowId = (n: number) => `e2e-tb6-cc-${n}`;

interface CenterShape {
  /** Quante sottocategorie ha ogni categoria. */
  groups: number[];
  budget?: boolean;
}

async function clear() {
  await Promise.all([remove(`costCenters/${CENTER}`), ...Array.from({ length: MAX_ROWS }, (_, n) => remove(`expenses/${rowId(n)}`))]);
}

async function seedCenter({ groups, budget = false }: CenterShape) {
  await clear();
  const now = new Date();
  const date = new Date(now.getFullYear(), now.getMonth(), 1, 12);
  await write(`costCenters/${CENTER}`, { userId: OWNER, name: NAME, color: 'chart-3', archivedAt: null, createdAt: date, updatedAt: date, ...(budget ? { budgetAmount: 5000, budgetPeriod: 'annual' } : {}) });
  const rows = groups.flatMap((subs, c) => Array.from({ length: subs }, (_, s) => ({ c, s })));
  await Promise.all(
    rows.map(({ c, s }, n) =>
      write(`expenses/${rowId(n)}`, { userId: OWNER, type: 'variable', categoryId: `e2e-tb6-cat-${c}`, categoryName: `Voce ${c + 1}`, subCategoryId: `e2e-tb6-sub-${c}-${s}`, subCategoryName: `Parte ${c + 1}.${s + 1}`, amount: -(100 + 50 * n), currency: 'EUR', date, costCenterId: CENTER, costCenterName: NAME, createdAt: date, updatedAt: date }),
    ),
  );
}

async function visit(page: Page, width: number, center?: string) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/dashboard/cashflow?tab=cost-centers${center ? `&center=${center}` : ''}`, { waitUntil: 'load' });
  await expect(page.getByTestId(center ? 'centro-grid' : 'centri-grid')).toBeVisible({ timeout: 90_000 });
}
const columnsOf = (tiles: TileReport[]) => new Set(tiles.map((tile) => tile.left)).size;

test.setTimeout(120_000);
test.afterAll(clear);

test("l'elenco: accanto al totale con abbastanza righe, anche stretto e riallargato", async ({ page }) => {
  await seedCenter({ groups: [1] });
  for (const width of WIDTHS) {
    await visit(page, width);
    await expect(page.getByTestId('centri-grid')).toContainText(NAME);
    const direct = await expectNoHoles(page, 'centri-grid', `elenco a ${width}`, { columns: 2, stretchedChart: 'Totale dei centri di costo' });
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.locator('#cdc-centri-trigger').waitFor();
    await page.setViewportSize({ width, height: 900 });
    expect(await expectNoHoles(page, 'centri-grid', `elenco riallargato a ${width}`, { columns: 2, stretchedChart: 'Totale dei centri di costo' })).toEqual(direct);
  }
});

for (const [name, shape, columns] of [
  ['una categoria e una sottocategoria', { groups: [1] }, 1],
  ['una categoria, tre sottocategorie', { groups: [3] }, 1],
  ['una categoria, quattro sottocategorie', { groups: [4] }, 2],
  ['una categoria, cinque sottocategorie e il tetto', { groups: [5], budget: true }, 1],
  ['una categoria, sei sottocategorie e il tetto', { groups: [6], budget: true }, 2],
  ['due categorie e il tetto', { groups: [1, 1], budget: true }, 2],
  ['quattro categorie', { groups: [3, 3, 2, 2] }, 2],
] as const) {
  test(`il dettaglio con ${name}`, async ({ page }) => {
    await seedCenter({ ...shape, groups: [...shape.groups] });
    for (const width of WIDTHS) {
      await visit(page, width, CENTER);
      // Movimenti collegati è sempre largo: comincia dove comincia Costo.
      const tiles = await expectNoHoles(page, 'centro-grid', `${name} a ${width}`, { columns, ...(columns === 2 ? { stretchedChart: `Costo di ${NAME}` } : {}) });
      expect(columnsOf(tiles)).toBe(columns);
    }
  });
}
