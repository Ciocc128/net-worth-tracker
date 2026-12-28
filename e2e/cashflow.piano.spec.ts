/**
 * «Piano dei budget» at 1440 on the sketches' ledger (doc/pianificazione-budget/README.md § 10.6, 23–24 and 27–28).
 *
 * The account is `scripts/seedPianoE2E.mts`; the browser's clock is fixed at 20/12/2026, so the planned year is 2027 and
 * the averages are on December 2025 → November 2026. Every test starts from the seeded budgets, written back straight on
 * the emulator, and what is saved is asserted there, never on the screen alone.
 */

import { test, expect } from '@playwright/test';
import { PIANO_NOW, addCommitment, allowWrites, blockWrites, openPlan, planDocument, removeCommitment, restorePlanBudgets, savedPlan } from './pianoFixture';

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

test('a budget that cannot be read stops the save, says why in its row and takes the focus (VI1)', async ({ page }) => {
  const dialog = await openPlan(page);
  const food = dialog.getByRole('textbox', { name: 'Budget di Spesa alimentare' });
  await food.fill('1,2,3');
  await dialog.getByRole('textbox', { name: 'Risparmio che vuoi' }).focus();
  await expect(food).toHaveAttribute('aria-invalid', 'true');
  await expect(dialog.getByText('Non riesco a leggere la cifra. Scrivila come 1234,50')).toBeVisible();
  // Its row keeps the last good figure for later, but nothing is said from it.
  await expect(dialog.locator('tr[data-voice="Spesa alimentare"] [data-forecast-gap]')).toHaveCount(0);

  const save = dialog.getByRole('button', { name: /^Salva/ });
  await expect(save).toBeEnabled();
  await save.click();
  await expect(food).toBeFocused();
  await expect(dialog).toBeVisible();
  expect((await savedPlan()).budgets['Spesa alimentare']).toBe(350);

  await food.fill('360,50');
  await save.click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });
  expect((await savedPlan()).budgets['Spesa alimentare']).toBe(360.5);
});


test('«1.234» as a percentage is never guessed: the field asks which of the two it is (VI1, D-VI3)', async ({ page }) => {
  const dialog = await openPlan(page);
  await dialog.getByRole('radiogroup', { name: 'Risparmio in euro o in percentuale' }).getByRole('radio', { name: '%' }).click();
  const savings = dialog.getByRole('textbox', { name: 'Risparmio che vuoi' });
  await savings.fill('1.234');
  await dialog.getByRole('textbox', { name: 'Budget di Affitto' }).focus();
  await expect(savings).toHaveAttribute('aria-invalid', 'true');
  await expect(dialog.getByRole('button', { name: '1,234', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: '1.234', exact: true })).toBeVisible();
  // Neither fits a savings percentage (one decimal, up to 100): the choice is read, and refused for what it is.
  await dialog.getByRole('button', { name: '1.234', exact: true }).click();
  await expect(savings).toHaveAttribute('aria-invalid', 'true');
  await savings.fill('12,5');
  await dialog.getByRole('textbox', { name: 'Budget di Affitto' }).focus();
  await expect(savings).not.toHaveAttribute('aria-invalid', 'true');
  await expect(savings).toHaveValue('12,5');
});

test('several pasted cells stay refused when the savings change unit (VI1)', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const dialog = await openPlan(page);
  const savings = dialog.getByRole('textbox', { name: 'Risparmio che vuoi' });
  await savings.fill('20');
  await page.evaluate(() => navigator.clipboard.writeText('1\n50'));
  await savings.focus();
  await page.keyboard.press('ControlOrMeta+v');
  await expect(dialog.getByText('Hai incollato più celle. Copiane una sola')).toBeVisible();
  await dialog.getByRole('radiogroup', { name: 'Risparmio in euro o in percentuale' }).getByRole('radio', { name: '%' }).click();
  await expect(savings).toHaveAttribute('aria-invalid', 'true');
  await dialog.getByRole('button', { name: /^Salva/ }).click();
  await expect(dialog).toBeVisible();
  await expect(savings).toBeFocused();
  expect((await savedPlan()).plan).toBeNull();
});

test('a budget that cannot be read blanks the account of the plan until it is corrected (VI1)', async ({ page }) => {
  const dialog = await openPlan(page);
  await dialog.getByRole('textbox', { name: 'Risparmio che vuoi' }).fill('9000');
  const verdict = dialog.locator('[data-plan-verdict]');
  await expect(verdict).toHaveAttribute('data-plan-verdict', 'warning');
  const food = dialog.getByRole('textbox', { name: 'Budget di Spesa alimentare' });
  await food.fill('350x');
  await expect(verdict).toHaveText('Un budget non si legge: correggilo per vedere se il piano torna.');
  await expect(verdict).toHaveAttribute('data-plan-verdict', 'neutral');
  await food.fill('350');
  await expect(verdict).toContainText(/2\.700\s*€ oltre i 26\.400\s*€/);
});

test('the expenses already in the calendar enter the plan, and «Aggiungili» puts them on top (IM3)', async ({ page }) => {
  try {
    await addCommitment('piano-im3-viaggi', { id: 'viaggi', name: 'Viaggi' }, 500, '2027-05-10');
    await addCommitment('piano-im3-regali', { id: 'regali', name: 'Regali' }, 900, '2027-03-10');
    const dialog = await openPlan(page);
    // Regali has 600 of budget against 900 promised: the plan counts 900, 300 more than the 2.700 over of the fixture.
    await dialog.getByRole('textbox', { name: 'Risparmio che vuoi' }).fill('9000');
    await expect(dialog.locator('[data-plan-verdict]')).toContainText(/3\.000\s*€ oltre i 26\.400\s*€/);
    await expect(dialog.locator('[data-voice="Regali"]')).toContainText(/Già promessi 900\s*€: il budget è più basso\./);
    // Short of what is promised: the amber note says it, and no sentence under the budget (§ 11.5).
    await expect(dialog.locator('tr[data-voice="Regali"] [data-forecast-gap]')).toHaveCount(0);

    // A course of 100 a month in the calendar: 90 is short of it, not a saving (D-IM18).
    await dialog.getByRole('textbox', { name: 'Budget di Corso di inglese' }).fill('90');
    const course = dialog.locator('tr[data-voice="Corso di inglese"]');
    await expect(course).toContainText(/In calendario 100\s*€ al mese: il budget è più basso\./);
    await expect(course.locator('[data-forecast-gap]')).toHaveCount(0);
    await expect(dialog.locator('[data-plan-verdict]')).toContainText(/3\.000\s*€ oltre i 26\.400\s*€/);
    await dialog.getByRole('textbox', { name: 'Budget di Corso di inglese' }).fill('');

    const trips = dialog.locator('[data-voice="Viaggi"]');
    await expect(trips).toContainText(/già promessi 500\s*€/);
    await trips.getByRole('button', { name: /^Aggiungili/ }).click();
    await expect(dialog.getByRole('textbox', { name: 'Budget di Viaggi' })).toHaveValue('2.900');
    await expect(trips.getByRole('button', { name: /^Aggiungili/ })).toHaveCount(0);

    await dialog.getByRole('button', { name: 'Salva il piano' }).click();
    await expect(dialog).toBeHidden();
    expect((await savedPlan()).budgets).toMatchObject({ Viaggi: 2900, Regali: 600 });
  } finally {
    await removeCommitment('piano-im3-viaggi');
    await removeCommitment('piano-im3-regali');
  }
});

test('rows by hand that became a series are counted once, and the note says which (PB3)', async ({ page }) => {
  // The course is a series of 100 from September: June, July and August by hand would add 300 a year to its 1.200.
  const byHand = [6, 7, 8].map((month) => ({ id: `piano-pb3-${month}`, day: `2026-0${month}-05` }));
  try {
    for (const { id, day } of byHand) await addCommitment(id, { id: 'corso', name: 'Corso di inglese' }, 100, day);
    const dialog = await openPlan(page);
    await dialog.getByRole('textbox', { name: 'Risparmio che vuoi' }).fill('9000');
    await expect(dialog.locator('[data-plan-verdict]')).toContainText(/2\.700\s*€ oltre i 26\.400\s*€/);
    const course = dialog.locator('tr[data-voice="Corso di inglese"]');
    await expect(course.locator('td').nth(2)).toHaveText(/^1\.200\s*€$/);

    const note = course.getByRole('button', { name: '3 voci a mano ora sono in serie: contate una volta' });
    await expect(note).toHaveAttribute('aria-expanded', 'false');
    await note.click();
    await expect(note).toHaveAttribute('aria-expanded', 'true');
    await expect(course).toContainText(/Da giugno 2026 ad agosto 2026, 100\s*€ al mese\. Restano nella media, non nella previsione\./);
  } finally {
    for (const { id } of byHand) await removeCommitment(id);
  }
});

test('a budget away from the forecast is said in words under it, per month or per year (D-PB33)', async ({ page }) => {
  const dialog = await openPlan(page);
  await expect(dialog.getByRole('columnheader', { name: 'vs previsione' })).toHaveCount(0);
  await expect(dialog.locator('[data-forecast-gap]')).toHaveCount(0);
  await dialog.getByRole('textbox', { name: 'Budget di Spesa alimentare' }).fill('260');
  await expect(dialog.locator('tr[data-voice="Spesa alimentare"] [data-forecast-gap]')).toHaveText(/^90\s*€ al mese in meno della previsione$/);
  await dialog.getByRole('textbox', { name: 'Budget di Viaggi' }).fill('2900');
  await expect(dialog.locator('tr[data-voice="Viaggi"] [data-forecast-gap]')).toHaveText(/^500\s*€ all'anno in più della previsione$/);
});

test('in January «Da controllare» asks for the year\'s plan until it is saved (40, 41)', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-01-08T11:00:00Z'));
  await page.goto('/dashboard/cashflow');
  const open = page.getByRole('button', { name: 'Apri il piano' });
  await expect(open).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Il piano dei budget 2027 è da fare.')).toBeVisible();

  // Closed without saving: the focus goes back to the row's button.
  await open.click();
  const dialog = page.getByRole('dialog', { name: /^Piano dei budget/ });
  await expect(dialog.getByRole('heading', { name: 'Categorie di spesa' })).toBeVisible({ timeout: 15_000 });
  await expect(dialog).not.toContainText('Hai salvato il piano');
  await dialog.getByRole('button', { name: 'Annulla', exact: true }).click();
  await expect(open).toBeFocused();

  await open.click();
  await dialog.getByRole('textbox', { name: 'Risparmio che vuoi' }).fill('9000');
  await dialog.getByRole('button', { name: 'Salva il piano' }).click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });
  await expect(open).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Modifica il piano dei budget' }).filter({ visible: true })).toBeFocused();
});

test('a plan saved in December is checked again in January (40)', async ({ page }) => {
  let dialog = await openPlan(page);
  await dialog.getByRole('textbox', { name: 'Risparmio che vuoi' }).fill('9000');
  await dialog.getByRole('button', { name: 'Salva il piano' }).click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });

  await page.clock.setFixedTime(new Date('2027-01-08T11:00:00Z'));
  dialog = await openPlan(page);
  await expect(dialog).toContainText('Ora le medie comprendono tutto il 2026: ricontrolla entrate e previsioni.');
  await expect(page.getByRole('button', { name: 'Apri il piano' })).toHaveCount(0);
});
