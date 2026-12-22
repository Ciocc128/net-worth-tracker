/**
 * «Piano dei budget» at 1440 on the sketches' ledger (doc/pianificazione-budget/README.md § 10.6, 23–24 and 27–28).
 *
 * The account is `scripts/seedPianoE2E.mts`; the browser's clock is fixed at 20/12/2026, so the planned year is 2027 and
 * the averages are on December 2025 → November 2026. Every test starts from the seeded budgets, written back straight on
 * the emulator, and what is saved is asserted there, never on the screen alone.
 */

import { test, expect } from '@playwright/test';
import { PIANO_NOW, blockWrites, allowWrites, openPlan, planDocument, restorePlanBudgets, savedPlan } from './pianoFixture';

test.beforeAll(planDocument);
test.beforeEach(async ({ page }) => {
  await restorePlanBudgets();
  await page.clock.setFixedTime(PIANO_NOW);
});
test.afterAll(async () => {
  await allowWrites();
  await restorePlanBudgets();
});

test('a plan that is over is brought back by «Adatta le variabili», saved and found again (23, 28)', async ({ page }) => {
  let dialog = await openPlan(page);
  await expect(dialog.getByRole('heading', { name: 'Piano dei budget · 2027' })).toBeVisible();
  await expect(dialog).toContainText('già da dicembre 2026');
  await expect(dialog.getByLabel('Risparmio che vuoi', { exact: true }).last()).toBeFocused();

  await dialog.getByRole('textbox', { name: 'Risparmio che vuoi' }).fill('9000');
  const verdict = dialog.locator('[data-plan-verdict]');
  await expect(verdict).toHaveAttribute('data-plan-verdict', 'warning');
  await expect(verdict).toContainText(/2\.700\s*€ oltre i 26\.400\s*€/);

  await verdict.getByRole('button', { name: 'Adatta le variabili' }).click();
  await expect(verdict).toContainText('senza margine');
  await expect(verdict).toContainText('Ridotti 5 budget variabili.');
  await expect(dialog.getByRole('textbox', { name: 'Budget di Spesa alimentare' })).toHaveValue('260');

  // The undo gives the figures back; done again, it is what gets saved.
  await verdict.getByRole('button', { name: 'Annulla la riduzione' }).click();
  await expect(dialog.getByRole('textbox', { name: 'Budget di Spesa alimentare' })).toHaveValue('350');
  await verdict.getByRole('button', { name: 'Adatta le variabili' }).click();
  await dialog.getByRole('button', { name: 'Usa 2.200 € come tetto' }).click();
  await dialog.getByRole('button', { name: 'Salva il piano' }).click();
  await expect(dialog).toBeHidden();
  expect(await savedPlan()).toMatchObject({
    ceiling: 2200,
    budgets: { 'Spesa alimentare': 260, Ristoranti: 110, Trasporti: 90, Viaggi: 1780, Regali: 440, Affitto: 800 },
    plan: { income: 36000, incomeSource: 'history', savingsMode: 'amount', savingsValue: 9000 },
  });

  dialog = await openPlan(page);
  await expect(dialog.getByRole('textbox', { name: 'Risparmio che vuoi' })).toHaveValue('9.000');
  await expect(dialog.getByRole('textbox', { name: 'Entrate 2027' })).toHaveValue('36.000');
  await expect(dialog.getByRole('radio', { name: 'Dallo storico' })).toBeChecked();
  await expect(dialog).toContainText('Proposta il 20 dicembre 2026.');
  await expect(dialog.getByRole('textbox', { name: 'Budget di Spesa alimentare' })).toHaveValue('260');
  await expect(dialog.getByRole('button', { name: 'Salva il piano' })).toBeDisabled();
});

test('an income typed by hand moves what can be spent and the proposed ceiling (24)', async ({ page }) => {
  const dialog = await openPlan(page);
  await dialog.getByRole('textbox', { name: 'Risparmio che vuoi' }).fill('9000');
  await dialog.getByRole('radio', { name: 'A mano' }).click();
  await dialog.getByRole('textbox', { name: 'Entrate 2027' }).fill('42000');
  const spendable = dialog.getByRole('group', { name: 'Spesa possibile' });
  await expect(spendable).toContainText(/(?<![\d.])33\.000\s*€/);
  await expect(spendable).toContainText(/restano 32\.400\s*€/);
  await expect(dialog.getByRole('button', { name: 'Usa 2.700 € come tetto' })).toBeVisible();
});

test('Mese · Anno alone turns «Salva» on, and a refused write keeps the window and its draft (27)', async ({ page }) => {
  const dialog = await openPlan(page);
  const save = dialog.getByRole('button', { name: 'Salva', exact: true });
  await expect(save).toBeDisabled();
  await dialog.getByRole('radiogroup', { name: 'Periodo del budget di Affitto' }).getByRole('radio', { name: 'Anno' }).click();
  const rent = dialog.getByRole('textbox', { name: 'Budget di Affitto' });
  await expect(rent).toHaveValue('9.600');
  await expect(save).toBeEnabled();

  // The rules refuse an account that is not on the list: the write is rejected by the server.
  await blockWrites();
  await save.click();
  await expect(save).toBeEnabled({ timeout: 15_000 });
  await expect(dialog).toBeVisible();
  await expect(rent).toHaveValue('9.600');
  expect((await savedPlan()).budgets.Affitto).toBe(800);

  await allowWrites();
  await save.click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });
  expect((await savedPlan()).budgets.Affitto).toBe(9600);
});

test('below 880px the categories are cards and nothing leaves the side (29)', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  const dialog = await openPlan(page);
  await expect(dialog.getByRole('table')).toHaveCount(0);
  const cards = dialog.locator('[data-voice]');
  await expect(cards).toHaveCount(13);
  const right = await dialog.evaluate((el) => el.getBoundingClientRect().right);
  const overflowing = await dialog.locator('input, button, [data-voice], [role="radio"]').evaluateAll(
    (nodes, edge) => nodes.filter((node) => node.getBoundingClientRect().right > edge).length,
    right,
  );
  expect(overflowing).toBe(0);
});
