/**
 * Cashflow › Tracciamento — «Su quale tetto pesa?» (doc/impegni-da-pagare/README.md § 9.4, § 10.6).
 *
 * What only a browser and the database can prove: that each button WRITES its field and clears the other one
 * (case 11), that the fee follows, that the account does not move, and that the page says it on both months. The
 * sums belong to Vitest (`setAside.test.ts`, `ceilingChoice.test.ts`).
 *
 * Runs on the base seed (`test@example.com`). Rows are named with a decoy and removed afterwards.
 */
import { test, expect, type Page } from '@playwright/test';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';

const UID = 'test-user-1';
const DECOY = 'Fenicottero weekend';
const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];

async function admin() {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const app = getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT });
  return getFirestore(app);
}

/** «YYYY-MM» of the Italian month, `offset` months from this one. */
function italyMonth(offset = 0): string {
  const [year, month] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit' }).format(new Date()).split('-').map(Number);
  return new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 7);
}
const nameOf = (monthKey: string) => MONTHS[Number(monthKey.slice(5, 7)) - 1];
const labelOf = (monthKey: string) => nameOf(monthKey).replace(/^./, (letter) => letter.toUpperCase());

const THIS_MONTH = italyMonth();
const PAYMENT_MONTH = italyMonth(3);

async function rows() {
  const db = await admin();
  const all = await db.collection('expenses').where('userId', '==', UID).get();
  return all.docs.filter((d) => String(d.data().notes ?? '').includes(DECOY));
}
const saved = async () => (await rows()).find((d) => d.data().notes === DECOY)?.data();

async function balance(): Promise<number> {
  const db = await admin();
  const account = await db.collection('assets').where('userId', '==', UID).where('name', '==', 'Conto Corrente').get();
  return account.docs[0].data().quantity;
}

async function cleanup() {
  await Promise.all((await rows()).map((d) => d.ref.delete()));
}
test.beforeEach(cleanup);
test.afterEach(cleanup);

async function openTracciamento(page: Page) {
  await page.goto('/dashboard/cashflow', { waitUntil: 'load' });
  await page.getByRole('region', { name: 'Movimenti' }).waitFor({ timeout: 60_000 });
}

const pill = (page: Page, label: string) => page.getByRole('dialog').getByText(label, { exact: true });

test('each button writes its own field, and the account never moves', async ({ page }) => {
  const before = await balance();
  await openTracciamento(page);
  await page.getByRole('button', { name: 'Nuova Spesa' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: /^Spesa variabile/ }).click();
  await dialog.locator('#amount').fill('300');
  // Today there is nothing to choose: the switch.
  await expect(dialog.locator('#excludeFromBudget')).toBeVisible();
  await expect(dialog.getByRole('group', { name: 'Su quale tetto pesa?' })).toHaveCount(0);

  await dialog.locator('#date').fill(`${PAYMENT_MONTH}-15`);
  const choice = dialog.getByRole('group', { name: 'Su quale tetto pesa?' });
  await expect(choice.getByRole('radio', { name: labelOf(PAYMENT_MONTH) })).toBeChecked();
  await expect(dialog.locator('#excludeFromBudget')).toHaveCount(0);
  await pill(page, labelOf(THIS_MONTH)).click();
  await expect(choice).toContainText('La accantoni adesso');

  await dialog.locator('#categoryId').click();
  await dialog.getByRole('button', { name: 'Alimentari', exact: true }).click();
  await dialog.locator('#notes').fill(DECOY);
  await dialog.getByRole('button', { name: 'Crea voce' }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await saved())?.spendingMonth).toBe(THIS_MONTH);
  expect((await saved())!.excludeFromBudget).toBeUndefined();

  // «Impegni da pagare» says the month it is set aside in; the row opens on its choice.
  const tile = page.getByRole('region', { name: 'Impegni da pagare' });
  const row = tile.getByRole('button', { name: new RegExp(DECOY) });
  await expect(row).toContainText(`accantonata a`);
  await row.click();
  await expect(choice.getByRole('radio', { name: labelOf(THIS_MONTH) })).toBeChecked();
  await pill(page, 'Nessuno').click();
  await dialog.getByRole('button', { name: 'Salva modifiche' }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await saved())?.excludeFromBudget).toBe(true);
  expect((await saved())!.spendingMonth).toBeUndefined();

  await row.click();
  await pill(page, labelOf(PAYMENT_MONTH)).click();
  await dialog.getByRole('button', { name: 'Salva modifiche' }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await saved())?.excludeFromBudget).toBeUndefined();
  expect((await saved())!.spendingMonth).toBeUndefined();
  expect(await balance()).toBe(before);
});

test('a date brought back to this month loses the set-aside, and «Nessuno» becomes the switch', async ({ page }) => {
  const db = await admin();
  await db.collection('expenses').add({
    userId: UID, type: 'variable', categoryId: 'seed-cat-home', categoryName: 'Casa', amount: -300, currency: 'EUR', isRecurring: false,
    date: new Date(`${PAYMENT_MONTH}-15T10:00:00Z`), spendingMonth: THIS_MONTH, notes: DECOY, createdAt: new Date(), updatedAt: new Date(),
  });
  await openTracciamento(page);
  await page.getByRole('region', { name: 'Impegni da pagare' }).getByRole('button', { name: new RegExp(DECOY) }).click();
  const dialog = page.getByRole('dialog');
  await pill(page, 'Nessuno').click();
  await dialog.locator('#date').fill(`${THIS_MONTH}-01`);
  await expect(dialog.locator('#excludeFromBudget')).toBeChecked();
  await dialog.locator('#excludeFromBudget').uncheck();
  await dialog.getByRole('button', { name: 'Salva modifiche' }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await saved())?.spendingMonth).toBeUndefined();
  expect((await saved())!.excludeFromBudget).toBeUndefined();
});

// Codex on PR #410: the switch on a fee opened on its own parted it from its row until the row's next save.
test('a fee opened on its own follows its row, and keeps its switch under a transfer', async ({ page }) => {
  const db = await admin();
  const base = { userId: UID, categoryId: 'seed-cat-home', categoryName: 'Casa', currency: 'EUR', isRecurring: false, date: new Date(`${THIS_MONTH}-01T10:00:00Z`), createdAt: new Date(), updatedAt: new Date() };
  const spending = await db.collection('expenses').add({ ...base, type: 'variable', amount: -300, notes: `${DECOY} spesa` });
  const transfer = await db.collection('expenses').add({ ...base, type: 'transfer', amount: 300, notes: `${DECOY} giro` });
  await db.collection('expenses').add({ ...base, type: 'variable', amount: -5, notes: `${DECOY} della spesa`, feeOfTransferId: spending.id });
  await db.collection('expenses').add({ ...base, type: 'variable', amount: -2, notes: `${DECOY} del giro`, feeOfTransferId: transfer.id });

  await openTracciamento(page);
  const ledger = page.getByRole('region', { name: 'Movimenti' });
  await ledger.getByText(`${DECOY} della spesa`).first().click();
  const dialog = page.getByRole('dialog', { name: 'Modifica spesa' });
  // The row opens on its detail first.
  await page.getByRole('dialog').getByRole('button', { name: 'Modifica' }).click();
  await expect(dialog).toContainText('Segue la voce a cui appartiene');
  await expect(dialog.locator('#excludeFromBudget')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Annulla' }).click();
  await expect(dialog).toBeHidden();

  await ledger.getByText(`${DECOY} del giro`).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Modifica' }).click();
  await expect(dialog.locator('#excludeFromBudget')).toBeVisible();
  await expect(dialog).not.toContainText('Segue la voce a cui appartiene');
  await dialog.getByRole('button', { name: 'Annulla' }).click();
  await expect(dialog).toBeHidden();

  // The transfer becomes an expense elsewhere, and its read now fails: the answer of the opening before is not reused.
  await transfer.update({ type: 'variable', amount: -300 });
  await page.context().setOffline(true);
  await ledger.getByText(`${DECOY} del giro`).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Modifica' }).click();
  await expect(dialog.locator('#amount')).toBeVisible();
  await expect(dialog.locator('#excludeFromBudget')).toHaveCount(0);
  await page.context().setOffline(false);
  await dialog.getByRole('button', { name: 'Annulla' }).click();
  await expect(dialog).toBeHidden();

  // With its row gone there is nothing to follow: the fee has its own switch again.
  await transfer.delete();
  await ledger.getByText(`${DECOY} del giro`).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Modifica' }).click();
  await expect(dialog.locator('#excludeFromBudget')).toBeVisible();
});
