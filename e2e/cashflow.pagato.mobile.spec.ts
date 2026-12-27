/**
 * Cashflow › Tracciamento at 390px — «Hai pagato?» (doc/impegni-da-pagare/README.md § 9.2): the question is open
 * in «Da controllare», its two answers and the window's controls are 44px tall, nothing scrolls sideways.
 */
import { test, expect } from '@playwright/test';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';

const UID = 'test-user-1';
const DECOY = 'Fenicottero terme mobile';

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

async function cleanup() {
  const db = await admin();
  const rows = await db.collection('expenses').where('userId', '==', UID).get();
  await Promise.all(rows.docs.filter((d) => d.data().notes === DECOY).map((d) => d.ref.delete()));
}

test.beforeEach(cleanup);
test.afterEach(cleanup);

test('the question and its window at 390', async ({ page }) => {
  const db = await admin();
  await db.collection('expenses').add({
    userId: UID, type: 'variable', categoryId: 'seed-cat-home', categoryName: 'Casa', amount: -300, currency: 'EUR',
    date: new Date(`${italyDay(0)}T12:00:00+01:00`), notes: DECOY, isRecurring: false,
    createdAt: new Date(`${italyDay(-40)}T12:00:00+01:00`), updatedAt: new Date(`${italyDay(-40)}T12:00:00+01:00`),
  });
  await page.goto('/dashboard/cashflow');
  const tile = page.getByRole('region', { name: 'Da controllare' });
  await expect(tile).toBeVisible({ timeout: 30_000 });
  for (const name of [/^Sì, pagato/, /^Non ancora/]) {
    expect((await tile.getByRole('button', { name }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await tile.getByRole('button', { name: /^Non ancora/ }).click();
  const modal = page.getByRole('dialog', { name: 'Quando la paghi?' });
  await expect(modal).toBeVisible();
  for (const name of ['Sposta', 'Annulla', 'Non so il giorno', 'Non la pago più']) {
    await expect.poll(async () => (await modal.getByRole('button', { name }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  const overflow = await page.evaluate(() => {
    const main = document.querySelector('main')!;
    return main.scrollWidth - main.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(0);
});
