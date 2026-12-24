/**
 * TB6 «Approfondimenti senza buchi» (doc/tile-senza-buchi/README.md §§ 5–6): Coast FIRE, Dopo il FIRE e Proiezione a 1440
 * e a 1920, un tile per riga; in Coast FIRE «Afflussi» con una o due voci divide la riga con «Scenari» (D-TL30). Solo geometria e struttura, mai una cifra del piano.
 */
import { test, expect, type Page } from '@playwright/test';
import { FIRESTORE, HEADERS } from './accumuloFixture';
import { expectNoHoles, MAX_TILE_AIR } from './noHoles';

const WIDTHS = [1440, 1920];
const COLUMNS = { columns: 1 };

async function visit(page: Page, view: string, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/dashboard/fire-simulations?tab=approfondimenti&vista=${view}`, { waitUntil: 'load' });
}

test.setTimeout(120_000);

for (const [view, grid] of [['coast', 'coast-grid'], ['dopo', 'dopo-grid'], ['proiezione', 'proiezione-grid']] as const) {
  test(`${view}: nessun buco, anche stretta e riallargata`, async ({ page }) => {
    for (const width of WIDTHS) {
      await visit(page, view, width);
      await expect(page.getByTestId(grid).getByRole('region').first()).toBeVisible({ timeout: 90_000 });
      const direct = await expectNoHoles(page, grid, `${view} a ${width}`, COLUMNS);
      await page.setViewportSize({ width: 768, height: 1024 });
      await expect.poll(async () => (await page.getByTestId(grid).boundingBox())?.width ?? 0).toBeLessThan(800);
      await page.setViewportSize({ width, height: 900 });
      expect(await expectNoHoles(page, grid, `${view} riallargata a ${width}`, COLUMNS)).toEqual(direct);
    }
  });
}

test.describe('Coast FIRE: «Afflussi» per numero di voci (D-TL30)', () => {
  const INFLOWS = 'Afflussi già considerati';
  const MASK = 'updateMask.fieldPaths=coastFirePensions&updateMask.fieldPaths=respectPensionLockInFire&updateMask.fieldPaths=fireDatedFlows';
  const SETTINGS = `${FIRESTORE}/assetAllocationTargets/test-user-1`;
  let original: Record<string, unknown> = {};

  const patch = async (fields: Record<string, unknown>) => {
    const response = await fetch(`${SETTINGS}?${MASK}`, { method: 'PATCH', headers: HEADERS, body: JSON.stringify({ fields }) });
    expect(response.ok).toBe(true);
  };
  const pension = (label: string, startDate: string) => ({
    mapValue: { fields: { id: { stringValue: startDate }, label: { stringValue: label }, grossMonthlyAmount: { integerValue: 1000 }, monthsPerYear: { integerValue: 13 }, startDate: { stringValue: startDate } } },
  });
  const INPS = pension('Pensione INPS', '2058-01-01');
  const FOREIGN = pension('Pensione estera', '2052-06-01');
  const LONG = pension('Pensione integrativa della cassa professionale di categoria', '2055-01-01');

  const expense = (label: string, year: number) => ({
    mapValue: { fields: { id: { stringValue: `e2e-${year}` }, label: { stringValue: label }, kind: { stringValue: 'lumpOut' }, amount: { integerValue: 20000 }, indexed: { booleanValue: true }, durationYears: { nullValue: null }, start: { mapValue: { fields: { anchor: { stringValue: 'year' }, year: { integerValue: year } } } } } },
  });
  // An expense of the plan has a line less than a pension: the tile runs out of rows sooner (§ 9: up to 85px).
  const EXPENSE_AIR = 85;

  test.beforeAll(async () => {
    const { fields } = (await (await fetch(SETTINGS, { headers: HEADERS })).json()) as { fields: Record<string, unknown> };
    original = { coastFirePensions: fields.coastFirePensions, respectPensionLockInFire: fields.respectPensionLockInFire, fireDatedFlows: fields.fireDatedFlows };
  });
  test.afterAll(() => patch(original));

  for (const { name, pensions, flows = [], lock, events, columns, air = MAX_TILE_AIR } of [
    { name: 'una pensione', pensions: [INPS], lock: false, events: 1, columns: 2 },
    { name: 'una pensione dal nome lungo', pensions: [LONG], lock: false, events: 1, columns: 2 },
    { name: 'il solo fondo pensione', pensions: [], lock: true, events: 1, columns: 2 },
    { name: 'due pensioni', pensions: [INPS, FOREIGN], lock: false, events: 2, columns: 2 },
    { name: 'una spesa', pensions: [], flows: [expense('Auto', 2040)], lock: false, events: 1, columns: 2, air: EXPENSE_AIR },
    { name: 'due spese', pensions: [], flows: [expense('Auto', 2040), expense('Tetto', 2045)], lock: false, events: 2, columns: 2, air: EXPENSE_AIR },
    { name: 'due pensioni e il fondo', pensions: [INPS, FOREIGN], lock: true, events: 3, columns: 1 },
  ]) {
    test(`${name}: nessun buco`, async ({ page }) => {
      await patch({ coastFirePensions: { arrayValue: { values: pensions } }, respectPensionLockInFire: { booleanValue: lock }, fireDatedFlows: { arrayValue: { values: flows } } });
      for (const width of WIDTHS) {
        await visit(page, 'coast', width);
        const inflows = page.getByTestId('coast-grid').getByRole('region', { name: INFLOWS });
        await expect(inflows.getByRole('listitem')).toHaveCount(events, { timeout: 90_000 });
        // Every real event is drawn (the count above), so what is left under them is D-TL9's, and it still has a ceiling.
        const report = await expectNoHoles(page, 'coast-grid', `${name} a ${width}`, { columns, outOfRows: INFLOWS });
        expect(Math.max(...report.map((tile) => tile.air))).toBeLessThanOrEqual(air + 1);
      }
    });
  }
});
