/**
 * The typed figures of VI1 (doc/specs/virgola-importi.md § 6–7), the same cases in an Italian browser
 * (`importi.it.spec.ts`) and in an English one (`importi.en.spec.ts`), where «1234,50» in a number field used
 * to be 123450.
 *
 * Real keys and the real clipboard, never `fill`; every figure is read back from the emulator, not from the
 * page. Base seed account; rows, account and settings are planted and put back here.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';

const UID = 'test-user-1';
const FUND_ID = 'e2e-pension-fund';
const CATEGORY_ID = 'e2e-importi-category';
const CATEGORY_NAME = 'Commissioni Upupa';
const ROW_ID = 'e2e-importi-row';
const FEE_ID = 'e2e-importi-fee';
const NOTE = 'Giro Upupa';

async function admin() {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const app = getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT });
  return getFirestore(app);
}

/** Replaces the whole field with `text`, through the clipboard and Ctrl+V. */
async function paste(page: Page, field: Locator, text: string) {
  await page.evaluate((copied) => navigator.clipboard.writeText(copied), text);
  await field.focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+v');
}

/** Replaces the whole field with real keys. */
async function type(page: Page, field: Locator, text: string) {
  await field.focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  await page.keyboard.type(text);
}

async function openPensionValue(page: Page) {
  await page.goto('/dashboard/pension');
  await page.getByRole('button', { name: 'Aggiorna valore del fondo' }).click({ timeout: 60_000 });
  const dialog = page.getByRole('dialog', { name: 'Aggiorna il valore del fondo' });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function openNewExpense(page: Page) {
  await page.goto('/dashboard/cashflow', { waitUntil: 'load' });
  await page.getByRole('region', { name: 'Movimenti' }).waitFor({ timeout: 60_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('cashflow:add-expense')));
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  await dialog.getByRole('radio', { name: /^Spesa variabile/ }).click();
  await dialog.locator('#categoryId').click();
  await dialog.getByRole('button', { name: CATEGORY_NAME, exact: true }).click();
  await dialog.locator('#notes').fill(NOTE);
  return dialog;
}

async function openRow(page: Page) {
  await page.goto('/dashboard/cashflow', { waitUntil: 'load' });
  const movimenti = page.getByRole('region', { name: 'Movimenti' });
  await movimenti.waitFor({ timeout: 60_000 });
  await movimenti.getByRole('tab', { name: 'Tabella' }).click();
  await movimenti.getByRole('table').getByRole('button', { name: `Modifica ${NOTE}`, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('#fee')).toHaveValue('2');
  return dialog;
}

const newRows = async () => {
  const rows = await (await admin()).collection('expenses').where('userId', '==', UID).where('categoryId', '==', CATEGORY_ID).get();
  return rows.docs.filter((doc) => doc.id !== ROW_ID && doc.id !== FEE_ID);
};

export function defineImportiCases(language: string) {
  let fund: FirebaseFirestore.DocumentData;
  let settings: FirebaseFirestore.DocumentData;

  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    const db = await admin();
    fund = (await db.collection('assets').doc(FUND_ID).get()).data()!;
    settings = (await db.collection('assetAllocationTargets').doc(UID).get()).data() ?? {};
    const now = new Date();
    await db.collection('assetAllocationTargets').doc(UID).set({ ...settings, transferFeeCategoryId: CATEGORY_ID });
    await db.collection('expenseCategories').doc(CATEGORY_ID).set({ userId: UID, name: CATEGORY_NAME, type: 'variable', subCategories: [], createdAt: now, updatedAt: now });
  });

  test.beforeEach(async ({ context }) => {
    test.setTimeout(120_000);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const db = await admin();
    const now = new Date();
    const row = { userId: UID, type: 'variable', categoryId: CATEGORY_ID, categoryName: CATEGORY_NAME, currency: 'EUR', date: now, createdAt: now, updatedAt: now };
    // The amount carries a third decimal, as an import can leave it: nobody touches it below.
    await db.collection('expenses').doc(ROW_ID).set({ ...row, amount: -40.125, notes: NOTE, transferFeeExpenseId: FEE_ID });
    await db.collection('expenses').doc(FEE_ID).set({ ...row, amount: -2, notes: 'Commissione', feeOfTransferId: ROW_ID });
  });

  test.afterEach(async () => {
    const db = await admin();
    for (const doc of await newRows()) await doc.ref.delete();
    await db.collection('assets').doc(FUND_ID).set(fund);
  });

  test.afterAll(async () => {
    const db = await admin();
    for (const id of [ROW_ID, FEE_ID]) await db.collection('expenses').doc(id).delete();
    await db.collection('expenseCategories').doc(CATEGORY_ID).delete();
    await db.collection('assetAllocationTargets').doc(UID).set(settings);
  });

  test('the browser speaks the language under test', async ({ page }) => {
    await page.goto('/login');
    expect(await page.evaluate(() => navigator.language)).toBe(language);
  });

  test('a bank’s «12.345,60 €» becomes the value of the fund (6.2.2)', async ({ page }) => {
    const dialog = await openPensionValue(page);
    const field = dialog.locator('#pv-value');
    // The dialog opens with the focus here: the figure to edit, without its dots.
    await expect(field).toHaveValue('29800');
    await paste(page, field, '12.345,60 €');
    await page.keyboard.press('Tab');
    await expect(field).toHaveValue('12.345,60');
    await dialog.getByRole('button', { name: 'Aggiorna' }).click();
    await expect(dialog).toBeHidden();
    expect((await (await admin()).collection('assets').doc(FUND_ID).get()).data()!.quantity).toBe(12345.6);
  });

  test('a value nobody touches is saved as it was, beyond the cents it shows', async ({ page }) => {
    await (await admin()).collection('assets').doc(FUND_ID).update({ quantity: 29800.123456 });
    const dialog = await openPensionValue(page);
    const field = dialog.locator('#pv-value');
    await expect(field).toHaveValue('29800,12');
    await page.keyboard.press('Tab');
    await expect(field).toHaveValue('29.800,12');
    await dialog.getByRole('button', { name: 'Aggiorna' }).click();
    await expect(dialog).toBeHidden();
    expect((await (await admin()).collection('assets').doc(FUND_ID).get()).data()!.quantity).toBe(29800.123456);
  });

  test('two cells never reach the fee, and Enter does not save what cannot be read (6.2.10, 6.3.3)', async ({ page }) => {
    const db = await admin();
    const saved = async () => (await db.collection('expenses').doc(FEE_ID).get()).data()!.amount;
    const dialog = await openRow(page);
    const fee = dialog.locator('#fee');

    await paste(page, fee, '1\n50');
    await expect(fee).toHaveValue('2');
    await expect(dialog.getByText('Hai incollato più celle. Copiane una sola')).toBeVisible();
    await expect(fee).toHaveAttribute('aria-invalid', 'true');
    await page.keyboard.press('Enter');
    await expect(dialog.getByText('Un valore non è valido: Commissione.')).toBeVisible();
    expect(await saved()).toBe(-2);

    await type(page, fee, '1,5,0');
    await page.keyboard.press('Enter');
    await expect(dialog.getByText('Non riesco a leggere la cifra. Scrivila come 1234,50')).toBeVisible();
    await expect(dialog).toBeVisible();
    expect(await saved()).toBe(-2);

    // One cell copied from a sheet ends with a line break of its own.
    await paste(page, fee, '1,50\n');
    await expect(fee).not.toHaveAttribute('aria-invalid', 'true');
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden({ timeout: 30_000 });
    expect(await saved()).toBe(-1.5);
    // The amount beside it, shown «40,13», is still the one it was opened with.
    expect((await db.collection('expenses').doc(ROW_ID).get()).data()!.amount).toBe(-40.125);
  });

  test('typing says nothing until the field is left, and a comma is a comma', async ({ page }) => {
    const dialog = await openNewExpense(page);
    const amount = dialog.locator('#amount');
    await type(page, amount, '1.234,5x');
    await expect(amount).not.toHaveAttribute('aria-invalid', 'true');
    await expect(amount).toHaveValue('1.234,5x');
    await page.keyboard.press('Tab');
    const error = dialog.getByRole('alert').filter({ hasText: 'Non riesco a leggere la cifra' });
    await expect(error).toBeVisible();
    expect(await amount.getAttribute('aria-describedby')).toBe(await error.getAttribute('id'));

    await type(page, amount, '1234,50');
    await expect(error).toBeHidden();
    await page.keyboard.press('Tab');
    await expect(amount).toHaveValue('1.234,50');
    await dialog.locator('button[type=submit]').click();
    await expect(dialog).toBeHidden({ timeout: 30_000 });
    expect((await newRows()).map((doc) => doc.data().amount)).toEqual([-1234.5]);
  });

  test('instalments: above zero, adding up, and «Usa la somma» (6.2.11)', async ({ page }) => {
    const dialog = await openNewExpense(page);
    await type(page, dialog.locator('#amount'), '300');
    await dialog.getByRole('button', { name: /Impostazioni avanzate/ }).click();
    await dialog.locator('#isInstallment').click();
    await dialog.getByRole('tab', { name: 'Importi personalizzati' }).click();
    const total = dialog.locator('#installmentTotalAmountManual');
    await expect(total).toHaveValue('300');
    await dialog.locator('#installmentCountManual').fill('3');

    // An unreadable total generates nothing.
    await type(page, total, '3x');
    await dialog.getByRole('button', { name: 'Genera campi rate' }).click();
    await expect(dialog.getByRole('textbox', { name: 'Rata 1' })).toHaveCount(0);
    await expect(total).toHaveAttribute('aria-invalid', 'true');
    await type(page, total, '100');
    await dialog.getByRole('button', { name: 'Genera campi rate' }).click();
    const rate = (n: number) => dialog.getByRole('textbox', { name: `Rata ${n}`, exact: true });
    await expect(rate(1)).toHaveValue('33,33');
    await expect(rate(3)).toHaveValue('33,34');

    await type(page, total, '300');
    await type(page, rate(1), '100');
    await type(page, rate(2), '-20');
    await type(page, rate(3), '90');
    await expect(dialog.getByText('Totale: —')).toBeVisible();

    // The refused instalment is behind the closed section: the save opens it, on the same tab, and goes there.
    await dialog.getByRole('button', { name: /Impostazioni avanzate/ }).click();
    await expect(rate(2)).toHaveCount(0);
    await dialog.locator('button[type=submit]').click();
    await expect(rate(2)).toBeFocused();
    await expect(dialog.getByText('Non può essere negativo')).toBeVisible();
    expect(await newRows()).toHaveLength(0);

    await type(page, rate(2), '100');
    await dialog.locator('button[type=submit]').click();
    await expect(dialog.getByText(/Le rate sommano 290,00\s€, il totale è 300,00\s€/)).toBeVisible();
    expect(await newRows()).toHaveLength(0);
    await dialog.getByRole('button', { name: 'Usa la somma come totale' }).click();
    await expect(total).toHaveValue('290');
    await dialog.locator('button[type=submit]').click();
    await expect(dialog).toBeHidden({ timeout: 30_000 });
    expect((await newRows()).map((doc) => doc.data().amount).sort((a, b) => a - b)).toEqual([-100, -100, -90]);
  });
  test('an emptied number of instalments blocks nothing once the plan is off', async ({ page }) => {
    const dialog = await openNewExpense(page);
    await type(page, dialog.locator('#amount'), '100');
    await dialog.getByRole('button', { name: /Impostazioni avanzate/ }).click();
    await dialog.locator('#isInstallment').click();
    await dialog.locator('#installmentCount').fill('');
    await dialog.locator('#isInstallment').click();
    await dialog.locator('button[type=submit]').click();
    await expect(dialog).toBeHidden({ timeout: 30_000 });
    expect((await newRows()).map((doc) => doc.data().amount)).toEqual([-100]);
  });

  test('the last instalment can be written before the others, and their number is whole', async ({ page }) => {
    const dialog = await openNewExpense(page);
    await type(page, dialog.locator('#amount'), '100');
    await dialog.getByRole('button', { name: /Impostazioni avanzate/ }).click();
    await dialog.locator('#isInstallment').click();
    await dialog.getByRole('tab', { name: 'Importi personalizzati' }).click();
    const count = dialog.locator('#installmentCountManual');
    const rate = (n: number) => dialog.getByRole('textbox', { name: `Rata ${n}`, exact: true });
    await count.fill('2');
    await dialog.getByRole('button', { name: 'Genera campi rate' }).click();
    // Refused before any field is generated: sixty would show, of the sixty-one asked for.
    await count.fill('61');
    await dialog.getByRole('button', { name: 'Genera campi rate' }).click();
    await expect(dialog.getByText('Al massimo 60 rate')).toBeVisible();
    await expect(count).toBeFocused();
    await expect(rate(1)).toHaveValue('50');
    await count.fill('4');
    await type(page, rate(4), '20');
    await expect(dialog.getByText(/Totale: 120,00/)).toBeVisible();
    await dialog.locator('button[type=submit]').click();
    await expect(rate(3)).toBeFocused();
    await expect(dialog.getByText('Inserisci ogni rata')).toBeVisible();

    await count.fill('2.5');
    await dialog.getByRole('button', { name: /Impostazioni avanzate/ }).click();
    await dialog.locator('button[type=submit]').click();
    await expect(count).toBeFocused();
    await expect(dialog.getByText('Un valore non è valido: Numero di rate.')).toBeVisible();
    expect(await newRows()).toHaveLength(0);
  });

  test('a row opened again waits for its fee: a save before it is read cannot delete it', async ({ page }) => {
    const db = await admin();
    let dialog = await openRow(page);
    await dialog.getByRole('button', { name: 'Annulla' }).click();
    await expect(dialog).toBeHidden();

    // The second reading of the fee is held on the wire.
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/google\.firestore\.v1\.Firestore\/Listen/, async (route) => {
      await held;
      await route.continue().catch(() => {});
    });
    await page.getByRole('region', { name: 'Movimenti' }).getByRole('table').getByRole('button', { name: `Modifica ${NOTE}`, exact: true }).click();
    dialog = page.getByRole('dialog');
    await expect(dialog.locator('#fee-hint')).toHaveText(/Sto leggendo la commissione/);
    await expect(dialog.locator('#fee')).toBeDisabled();
    await dialog.locator('button[type=submit]').click();
    await expect(dialog.getByText(/La commissione di questa voce non è stata letta/)).toBeVisible();
    expect((await db.collection('expenses').doc(FEE_ID).get()).data()?.amount).toBe(-2);

    release();
    await expect(dialog.locator('#fee')).toHaveValue('2', { timeout: 20_000 });
    await dialog.locator('button[type=submit]').click();
    await expect(dialog).toBeHidden({ timeout: 30_000 });
    expect((await db.collection('expenses').doc(FEE_ID).get()).data()?.amount).toBe(-2);
  });
}
