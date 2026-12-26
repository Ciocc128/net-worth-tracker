/**
 * PD1 «Previdenza senza buchi» (doc/previdenza-desktop/README.md §§ 4, 8.5, 8.6): at 1280 (with a mouse), 1440 and 1920
 * no empty grid under a tile and no tile with air above its footer, with 1, 2, 7 and 11 months, without a curve, without
 * the plafond, with a return that is not a measure and with a fund linked to nobody. Geometry and structure only.
 *
 * Each case rewrites the account of its own (`scripts/seedPensionBuchiE2E.mts`) and freezes the browser's clock at
 * 15/12/2026, the date the fixture is written for.
 */

import { spawnSync } from 'node:child_process';
import { test, expect, type Page } from '@playwright/test';
import { PENSION_BUCHI_STORAGE_STATE } from '../playwright.config';
import { expectNoHoles, measureTiles, MAX_BLANK, MAX_TILE_AIR } from './noHoles';

const GRID = 'pension-grid';
const WIDTHS = [1280, 1440, 1920];
const TODAY = new Date('2026-12-15T12:00:00+01:00');
/** Three columns either way: with a curve the ledger starts where Rendimento does, without it where the fund does. */
const OPTIONS = { columns: 3, stretchedChart: 'Il fondo oggi' };

// The entrance choreography starts tiles at opacity 0, which the probe would read as blank.
test.use({ contextOptions: { reducedMotion: 'reduce' } });

function seed(scenario: string): void {
  const result = spawnSync('npm', ['run', 'e2e:seed:pensione-buchi', '--', scenario], { stdio: 'pipe', shell: true });
  if (result.status !== 0) throw new Error(`Seed «${scenario}» fallito:\n${result.stderr?.toString() ?? ''}`);
}

/**
 * Without a curve the second month has not arrived: Il fondo oggi and Rendimento have no further real row, and the air
 * of the row passes the 8px of one breath (D-TL9, measure in the dossier § 8.5). The other limits still hold.
 */
async function expectAtTheLimit(page: Page, context: string): Promise<void> {
  await expect
    .poll(async () => {
      const tiles = await measureTiles(page, GRID);
      return {
        columns: new Set(tiles.map((tile) => tile.left)).size,
        below: tiles.every((tile) => tile.below <= 1),
        blank: tiles.every((tile) => tile.blank <= MAX_BLANK),
        air: tiles.every((tile) => tile.air <= MAX_TILE_AIR + 1),
      };
    }, { message: context })
    .toEqual({ columns: 3, below: true, blank: true, air: true });
}

async function open(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 900 });
  // `install`, not `setFixedTime`: the entrance animations need a clock that runs.
  await page.clock.install({ time: TODAY });
  await page.goto('/dashboard/pension');
  await expect(page.getByRole('region', { name: 'Il fondo oggi' })).toBeVisible({ timeout: 60_000 });
  await expect(ledger(page)).toBeVisible();
}

const ledger = (page: Page) => page.getByRole('region', { name: 'Versamenti 2026' });
const monthRows = (page: Page) => ledger(page).locator('[data-month-row]');

const CASES: Array<[scenario: string, months: number]> = [
  ['1-mese', 1],
  ['2-mesi', 2],
  ['7-mesi', 7],
  ['7-mesi-plafond', 7],
  ['11-mesi', 7],
  ['solo-tfr', 7],
  ['senza-grafico', 1],
  ['non-misurabile', 7],
  ['non-assegnato', 7],
  ['due-fondi', 5],
  ['due-fondi-date', 5],
  ['due-fondi-plafond', 5],
  ['due-fondi-oltre', 5],
];

for (const [scenario, months] of CASES) {
  test(`nessun buco: ${scenario}`, async ({ browser, baseURL }) => {
    seed(scenario);
    for (const width of WIDTHS) {
      // Each width is a first visit: a second load under a controlled clock never finishes its entrance.
      const context = await browser.newContext({ baseURL, storageState: PENSION_BUCHI_STORAGE_STATE, reducedMotion: 'reduce' });
      const page = await context.newPage();
      await open(page, width);
      await expect(monthRows(page)).toHaveCount(months);
      if (scenario === 'senza-grafico') await expectAtTheLimit(page, `${scenario} a ${width}`);
      else await expectNoHoles(page, GRID, `${scenario} a ${width}`, OPTIONS);
      // Nothing is cut sideways: the table fits its tile.
      expect(await ledger(page).evaluate((tile) => tile.scrollWidth - tile.clientWidth), `larghezza a ${width}`).toBeLessThanOrEqual(0);
      // The two-contributor tables fit their narrower tiles too (PD3).
      for (const table of await page.getByRole('table', { name: /per contribuente$/ }).all()) {
        const overflow = await table.evaluate((el) => el.getBoundingClientRect().right - el.closest('section')!.getBoundingClientRect().right);
        expect(overflow, `tabella a due a ${width}`).toBeLessThan(0);
      }
      await context.close();
    }
  });
}

test('due contribuenti: una colonna per persona, riga per riga', async ({ page }) => {
  seed('due-fondi');
  await open(page, 1440);
  for (const name of ['Rendimento per contribuente', 'Anno fiscale 2026 per contribuente']) {
    const table = page.getByRole('table', { name });
    await expect(table.getByRole('columnheader')).toHaveText(['Anna', 'Marco']);
  }
  const tax = page.getByRole('table', { name: 'Anno fiscale 2026 per contribuente' });
  // Each: 11 × (100 voluntary + 150 employer) = 2.750 deducted; without a plafond the last row is the TFR, 11 × 200.
  await expect(tax.getByRole('row', { name: /^Dedotto/ }).getByRole('cell')).toHaveText([/^2\.750/, /^2\.750/]);
  await expect(tax.getByRole('row', { name: /^TFR/ }).getByRole('cell')).toHaveText([/^2\.200/, /^2\.200/]);
  await expect(page.getByRole('progressbar', { name: /^Dedotto/ })).toHaveCount(0);
});

const legend = (page: Page) => page.getByTestId('paid-in-legend');

test('il capitale entrato: la linea, la legenda e il guadagno di Rendimento', async ({ page }) => {
  seed('7-mesi');
  await open(page, 1440);
  // May opens at 3.365 (its 350 already inside); six months of 350 → 5.465. Value 3.000 + 7 × 365 = 5.555.
  await expect(legend(page)).toHaveText(/valore 5\.555[\s\u00a0]*€.*entrato 5\.465[\s\u00a0]*€.*mercato \+90[\s\u00a0]*€/);
  await expect(page.getByRole('region', { name: 'Rendimento del fondo' })).toContainText(/Guadagno di mercato\+90[\s\u00a0]*€/);
  await expect(page.locator('path[data-series="reference"]')).toHaveCount(1);
});

test('due contribuenti con date diverse: lo spazio è la somma dei due guadagni', async ({ page }) => {
  seed('due-fondi-date');
  await open(page, 1440);
  // Anna from January: 10 steps of 15 = 150. Marco from August: 3 of 15 = 45. Value 2 × 8.115 = 16.230.
  await expect(legend(page)).toHaveText(/valore 16\.230[\s\u00a0]*€.*entrato 16\.035[\s\u00a0]*€.*mercato \+195[\s\u00a0]*€/);
  const gain = page.getByRole('table', { name: 'Rendimento per contribuente' }).getByRole('row', { name: /^Guadagno/ });
  await expect(gain.getByRole('cell')).toHaveText([/^\+150/, /^\+45/]);
});

test('rendimento non misurabile: la curva resta sola', async ({ page }) => {
  seed('non-misurabile');
  await open(page, 1440);
  await expect(legend(page)).toHaveCount(0);
  await expect(page.locator('path[data-series="reference"]')).toHaveCount(0);
});

test('due contribuenti, uno oltre il tetto: il versato si legge', async ({ page }) => {
  seed('due-fondi-oltre');
  await open(page, 1440);
  const tax = page.getByRole('table', { name: 'Anno fiscale 2026 per contribuente' });
  // Anna: 11 × (100 + 150) + 4.000 = 6.750 paid in, 5.300 deducted; Marco: 2.750 both.
  await expect(tax.getByRole('row', { name: /^Versato deducibile/ }).getByRole('cell')).toHaveText([/^6\.750/, /^2\.750/]);
  await expect(tax.getByRole('row', { name: /^Dedotto/ }).getByRole('cell')).toHaveText([/^5\.300/, /^2\.750/]);
});

test('11 mesi: sette in vista, i totali su tutto l’anno, poi tutti', async ({ page }) => {
  seed('11-mesi');
  await open(page, 1440);
  const total = ledger(page).getByRole('row', { name: /^Totale 2026/ });
  // 11 months × (100 + 200 + 150).
  await expect(total).toContainText(/4\.950,00[\s\u00a0]*€/);
  await ledger(page).getByRole('button', { name: 'Mostra tutti gli 11 mesi' }).click();
  await expect(monthRows(page)).toHaveCount(11);
  await expect(total).toContainText(/4\.950,00[\s\u00a0]*€/);
  await expectNoHoles(page, GRID, '11 mesi, tutti', OPTIONS);
});

test('eliminato l’ultimo versamento di un mese, il focus va alla freccia del mese seguente', async ({ page }) => {
  seed('solo-tfr');
  await open(page, 1440);
  await ledger(page).getByRole('button', { name: 'Apri novembre 2026' }).press('Enter');
  const remove = ledger(page).getByRole('button', { name: /^Elimina versamento TFR/ });
  await remove.press('Enter');
  await ledger(page).getByRole('button', { name: /^Conferma eliminazione/ }).press('Enter');
  await expect(ledger(page).getByRole('button', { name: 'Apri novembre 2026' })).toHaveCount(0, { timeout: 15_000 });
  await expect(ledger(page).getByRole('button', { name: 'Apri ottobre 2026' })).toBeFocused();
});

test('eliminato l’unico versamento di un anno passato, la pagina torna all’anno in corso e il focus al titolo', async ({ page }) => {
  seed('anno-passato');
  await open(page, 1440);
  await page.getByRole('radio', { name: '2025' }).filter({ visible: true }).click();
  const past = page.getByRole('region', { name: 'Versamenti 2025' });
  await past.getByRole('button', { name: 'Apri novembre 2025' }).press('Enter');
  await past.getByRole('button', { name: /^Elimina versamento/ }).press('Enter');
  await past.getByRole('button', { name: /^Conferma eliminazione/ }).press('Enter');
  await expect(ledger(page).getByRole('heading', { level: 3 })).toBeFocused({ timeout: 15_000 });
});
