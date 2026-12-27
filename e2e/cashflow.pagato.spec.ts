/**
 * Cashflow › Tracciamento — «Hai pagato?» and «Quando la paghi?» (doc/impegni-da-pagare/README.md § 9.2, § 10.4).
 *
 * What only a browser and the database can prove: that the answers WRITE what the dossier says and that the
 * account moves with them (read back from Firestore). The rules belong to Vitest (`paymentChecks.test.ts`,
 * `postponeExpense.test.ts`).
 *
 * Runs on the base seed (`test@example.com`), account `seed-cash`. A row is planted on today with `createdAt` in
 * the past, as if already applied to the account, and removed afterwards; the account's balance is put back.
 */
import { test, expect, type Page } from '@playwright/test';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';

const UID = 'test-user-1';
const DECOY = 'Fenicottero terme';

async function admin() {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const app = getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT });
  return getFirestore(app);
}

function italyDay(offset = 0): string {
  const base = new Date(Date.now() + offset * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(base);
}

async function cashAccount() {
  const db = await admin();
  const assets = await db.collection('assets').where('userId', '==', UID).where('assetClass', '==', 'cash').get();
  return assets.docs[0];
}

const balance = async () => (await cashAccount()).data()!.quantity as number;

async function plant(extra: Record<string, unknown> = {}) {
  const db = await admin();
  const ref = db.collection('expenses').doc();
  await ref.set({
    userId: UID,
    type: 'variable',
    categoryId: 'seed-cat-home',
    categoryName: 'Casa',
    amount: -300,
    currency: 'EUR',
    date: new Date(`${italyDay(0)}T12:00:00+01:00`),
    notes: DECOY,
    isRecurring: false,
    linkedCashAssetId: (await cashAccount()).id,
    createdAt: new Date(`${italyDay(-40)}T12:00:00+01:00`),
    updatedAt: new Date(`${italyDay(-40)}T12:00:00+01:00`),
    ...extra,
  });
  return ref;
}

let startBalance = 0;

async function cleanup() {
  const db = await admin();
  const rows = await db.collection('expenses').where('userId', '==', UID).get();
  await Promise.all(rows.docs.filter((d) => d.data().notes === DECOY).map((d) => d.ref.delete()));
}

test.beforeEach(async () => {
  await cleanup();
  startBalance = await balance();
});
test.afterEach(async () => {
  await cleanup();
  await (await cashAccount()).ref.update({ quantity: startBalance });
});

async function openTracciamento(page: Page) {
  await page.goto('/dashboard/cashflow', { waitUntil: 'load' });
  await page.getByRole('region', { name: 'Movimenti' }).waitFor({ timeout: 60_000 });
}

const tileOf = (page: Page) => page.getByRole('region', { name: 'Da controllare' });

test('«Sì, pagato» closes the question and moves nothing', async ({ page }) => {
  const ref = await plant();
  await openTracciamento(page);
  await expect(tileOf(page).getByText(`Hai pagato ${DECOY}?`)).toBeVisible();
  await tileOf(page).getByRole('button', { name: new RegExp(`^Sì, pagato ${DECOY}`) }).click();
  await expect(tileOf(page)).toBeHidden();
  await expect.poll(async () => (await ref.get()).data()!.debitCheck, { timeout: 15_000 }).toBe('arrived');
  expect(await balance()).toBe(startBalance);
});

test('«Non ancora» moves the row to a new day and gives the 300 back', async ({ page }) => {
  const ref = await plant();
  await openTracciamento(page);
  await tileOf(page).getByRole('button', { name: new RegExp(`^Non ancora: ${DECOY}`) }).click();
  const modal = page.getByRole('dialog', { name: 'Quando la paghi?' });
  await expect(modal).toContainText('Tornano su');
  const confirm = modal.getByRole('button', { name: 'Sposta' });
  await expect(confirm).toBeDisabled();
  await modal.getByLabel('Data').fill(italyDay(15).split('-').reverse().join('/'));
  await modal.getByLabel('Data').press('Tab');
  await confirm.click();
  await expect(modal).toBeHidden();
  await expect(tileOf(page)).toBeHidden();
  await expect.poll(async () => (await ref.get()).data()!.balancePending, { timeout: 15_000 }).toBe(true);
  await expect.poll(balance, { timeout: 15_000 }).toBe(startBalance + 300);
});

test('«Non so il giorno» takes the account off the row', async ({ page }) => {
  const ref = await plant();
  await openTracciamento(page);
  await tileOf(page).getByRole('button', { name: new RegExp(`^Non ancora: ${DECOY}`) }).click();
  const modal = page.getByRole('dialog', { name: 'Quando la paghi?' });
  await modal.getByRole('button', { name: 'Non so il giorno' }).click();
  await modal.getByRole('button', { name: 'Sposta' }).click();
  await expect(modal).toBeHidden();
  await expect.poll(async () => (await ref.get()).data()!.expectedFrom, { timeout: 15_000 }).toBeTruthy();
  expect((await ref.get()).data()!.linkedCashAssetId ?? null).toBeNull();
  await expect.poll(balance, { timeout: 15_000 }).toBe(startBalance + 300);
  await expect(page.getByRole('region', { name: 'Impegni da pagare' })).toContainText(DECOY);
});

test('«Non la pago più» deletes the row, «Annulla» puts it back and it asks again', async ({ page }) => {
  const ref = await plant();
  await openTracciamento(page);
  await tileOf(page).getByRole('button', { name: new RegExp(`^Non ancora: ${DECOY}`) }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Non la pago più' }).click();
  await expect.poll(async () => (await ref.get()).exists, { timeout: 15_000 }).toBe(false);
  await expect.poll(balance, { timeout: 15_000 }).toBe(startBalance + 300);
  await page.getByRole('button', { name: 'Annulla' }).click();
  await expect.poll(async () => (await ref.get()).exists, { timeout: 15_000 }).toBe(true);
  await expect.poll(balance, { timeout: 15_000 }).toBe(startBalance);
  await expect(tileOf(page).getByText(`Hai pagato ${DECOY}?`)).toBeVisible();
});

test('correcting the amount from the row is an answer: 320 saved, no question left', async ({ page }) => {
  const ref = await plant();
  await openTracciamento(page);
  await tileOf(page).getByRole('button', { name: new RegExp(`Hai pagato ${DECOY}`) }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('#amount').fill('320');
  await dialog.getByRole('button', { name: 'Salva modifiche' }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await ref.get()).data()!.debitCheck, { timeout: 15_000 }).toBe('edited');
  await expect.poll(balance, { timeout: 15_000 }).toBe(startBalance - 20);
  await expect(tileOf(page)).toBeHidden();
});

test('a row moved meanwhile is not answered by the old question, and keeps its account', async ({ page }) => {
  const ref = await plant();
  await openTracciamento(page);
  await expect(tileOf(page).getByText(`Hai pagato ${DECOY}?`)).toBeVisible();
  // As another tab would: the row is now due in fifteen days. The page still shows the old question.
  await ref.update({ date: new Date(`${italyDay(15)}T12:00:00+01:00`) });
  await tileOf(page).getByRole('button', { name: new RegExp(`^Sì, pagato ${DECOY}`) }).click();
  await expect(page.getByText('La voce è cambiata nel frattempo: riprova')).toBeVisible();
  expect((await ref.get()).data()!.debitCheck).toBeUndefined();
  expect(await balance()).toBe(startBalance);
});
