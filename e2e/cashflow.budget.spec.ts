/**
 * The budgets at 1440, since CF10 inside Cashflow › Tracciamento (doc/cashflow-revisione/README.md, D-CF1).
 *
 * The Budget tab is gone: the ceiling and the budgets are set from the mosaic's pencil («Piano dei budget», PB2)
 * and read in the verdict («puoi spendere ancora»), the Andamento and the mosaic. What a browser pins:
 *
 * 1. `?tab=budget` — a bookmark, a link of before — opens Tracciamento and the URL becomes `tab=tracking`;
 *    the tab bar has no «Budget».
 * 2. The window works on a draft: «Annulla» writes nothing, «Salva» writes the document — asserted on the
 *    emulator, never on the screen alone — and the page follows the write without a reload (before CF10 the
 *    Budget tab kept the old figures until a reload).
 * 3. A budget saved in the window is a cell of the mosaic; a tap on the cell filters Movimenti on it.
 *
 * Runs on the base account (`desktop` project), which has no budgets: each test removes what it wrote,
 * THROUGH THE APP, and the `beforeEach` cleans the document first in case an earlier failed run left one behind.
 */

import { test, expect, type Page } from '@playwright/test';

const DECOY_AMOUNT = 123;
const CEILING = 1500;
const FIRESTORE = 'http://127.0.0.1:8080/v1/projects/demo-net-worth/databases/(default)/documents';

interface SavedBudget {
  ceiling: number | null;
  amounts: number[];
}

/** The base account's budget document, read from the emulator (not from the page). */
async function savedBudget(): Promise<SavedBudget> {
  const res = await fetch(`${FIRESTORE}/budgets/test-user-1`, { headers: { Authorization: 'Bearer owner' } });
  if (res.status === 404) return { ceiling: null, amounts: [] };
  type Num = { integerValue?: string; doubleValue?: number };
  const doc = (await res.json()) as { fields?: { overallMonthlyAmount?: Num; items?: { arrayValue?: { values?: Array<{ mapValue: { fields: { amount: Num } } }> } } } };
  const num = (v: Num | undefined) => (v ? Number(v.integerValue ?? v.doubleValue) : null);
  return {
    ceiling: num(doc.fields?.overallMonthlyAmount),
    amounts: (doc.fields?.items?.arrayValue?.values ?? []).map((v) => Number(num(v.mapValue.fields.amount))),
  };
}

/** Clears the base account's budget document straight on the emulator: the spec starts from nothing set. */
async function resetBudget(): Promise<void> {
  await fetch(`${FIRESTORE}/budgets/test-user-1`, { method: 'DELETE', headers: { Authorization: 'Bearer owner' } });
}

const mosaic = (page: Page) => page.getByRole('region', { name: 'Spese e budget per categoria' });

async function openTracking(page: Page) {
  await page.goto('/dashboard/cashflow');
  await expect(page.getByRole('region', { name: 'Verdetto del periodo' })).toBeVisible({ timeout: 30_000 });
  await expect(mosaic(page)).toBeVisible();
}

async function openWindow(page: Page) {
  await mosaic(page).getByRole('button', { name: 'Modifica il piano dei budget' }).click();
  const dialog = page.getByRole('dialog', { name: /^Piano dei budget/ });
  await expect(dialog).toBeVisible();
  return dialog;
}

test.beforeEach(async ({ page }) => {
  await resetBudget();
  await openTracking(page);
});

test.afterAll(async () => {
  await resetBudget();
});

test('«?tab=budget» opens Tracciamento, and the tab bar has no Budget (CF10, D-CF1)', async ({ page }) => {
  await page.goto('/dashboard/cashflow?tab=budget');
  await expect(page.getByRole('region', { name: 'Verdetto del periodo' })).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveURL(/tab=tracking/);
  const tabs = await page.getByRole('tablist', { name: 'Sezioni di Cashflow' }).getByRole('tab').allInnerTexts();
  expect(tabs[0]).toContain('Tracciamento');
  expect(tabs.some((tab) => tab.includes('Budget'))).toBe(false);
  expect(tabs[tabs.length - 1]).toContain('Dividendi');
  // The header has no «Aggiungi budget» any more: the pencil of the mosaic is the one way in.
  await expect(page.getByRole('button', { name: 'Aggiungi budget', exact: true })).toHaveCount(0);
});

test('the ceiling is set in the window on a draft: «Annulla» discards, «Salva» writes and the verdict follows', async ({ page }) => {
  const pencil = mosaic(page).getByRole('button', { name: 'Modifica il piano dei budget' });
  let dialog = await openWindow(page);
  const save = dialog.getByRole('button', { name: 'Salva', exact: true });
  await expect(save).toBeDisabled(); // the draft equals the saved values

  // Typing is a draft: nothing is written, and «Annulla» throws it away; the focus returns to the pencil.
  await dialog.getByLabel('Tetto del mese').fill(String(CEILING));
  await expect(save).toBeEnabled();
  await page.waitForTimeout(1200);
  expect((await savedBudget()).ceiling).toBeNull();
  await dialog.getByRole('button', { name: 'Annulla' }).click();
  await expect(dialog).toBeHidden();
  await expect(pencil).toBeFocused();
  expect((await savedBudget()).ceiling).toBeNull();

  // «Salva» writes, and the page follows without a reload: the verdict speaks of the ceiling, the mosaic has its frame.
  dialog = await openWindow(page);
  await dialog.getByLabel('Tetto del mese').fill(String(CEILING));
  await dialog.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await savedBudget()).ceiling, { timeout: 10_000 }).toBe(CEILING);
  await expect(page.getByRole('region', { name: 'Verdetto del periodo' }).getByRole('heading', { level: 2 })).toHaveText(/puoi spendere ancora|superato/, { timeout: 10_000 });
  await expect(mosaic(page)).toContainText(/1\.500/);

  // Back to no ceiling through the app.
  dialog = await openWindow(page);
  await dialog.getByLabel('Tetto del mese').fill('');
  await dialog.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await savedBudget()).ceiling, { timeout: 10_000 }).toBeNull();
});

test('a budget saved in the window is a cell of the mosaic, and a tap on it filters Movimenti', async ({ page }) => {
  const dialog = await openWindow(page);
  // «Alimentari» may have no closed month of spending on this account: then the window offers it below the list.
  const field = dialog.getByLabel('Budget di Alimentari', { exact: true });
  await expect(dialog.getByRole('heading', { name: 'Categorie di spesa' })).toBeVisible();
  if (!(await field.isVisible())) {
    await dialog.getByRole('button', { name: /^\+ Budget per tipo/ }).click();
    await dialog.getByRole('combobox', { name: 'Cosa vuoi limitare' }).click();
    await page.getByRole('option', { name: 'Alimentari', exact: true }).click();
  }
  await field.fill(String(DECOY_AMOUNT));
  // Nothing is written before «Salva».
  await page.waitForTimeout(1200);
  expect((await savedBudget()).amounts).not.toContain(DECOY_AMOUNT);
  await dialog.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await savedBudget()).amounts, { timeout: 10_000 }).toContain(DECOY_AMOUNT);

  // The budget is a container of the mosaic: «… di 123 €» on its cell, without a reload.
  const cell = mosaic(page).locator('[data-mosaic-cell]').filter({ hasText: /Alimentari/ }).first();
  await expect(cell).toContainText(new RegExp(`di[\\s\\u00a0]*${DECOY_AMOUNT}[\\s\\u00a0]*€`), { timeout: 10_000 });

  // A tap filters Movimenti on the category (D-CF14), and the label takes it off again.
  await cell.click();
  const movimenti = page.getByRole('region', { name: 'Movimenti' });
  await expect(movimenti).toContainText(/Alimentari/);
  const clear = page.getByRole('button', { name: 'Togli il filtro Alimentari' }).filter({ visible: true }).first();
  await expect(clear).toBeVisible();
  await clear.click();
  await expect(page.getByRole('button', { name: 'Togli il filtro Alimentari' }).filter({ visible: true })).toHaveCount(0);

  // The delete arms in the window's row, and «Salva» writes the removal.
  const again = await openWindow(page);
  await again.getByRole('button', { name: 'Elimina budget Alimentari' }).click();
  await again.getByRole('button', { name: /^Conferma eliminazione budget Alimentari/ }).click();
  await again.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(again).toBeHidden();
  await expect.poll(async () => (await savedBudget()).amounts, { timeout: 10_000 }).not.toContain(DECOY_AMOUNT);
});
