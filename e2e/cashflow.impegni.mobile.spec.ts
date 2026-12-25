/**
 * Cashflow › Tracciamento at 390px — «Impegni da pagare» (doc/impegni-da-pagare/README.md § 6): a closed row of
 * «Il resto della pagina», before Movimenti, answering the total; open, its rows are touch targets and open the
 * expense. A row planted on the base account, removed in `afterEach`.
 */
import { test, expect } from '@playwright/test';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';

const UID = 'test-user-1';
const DECOY = 'Fenicottero impegno';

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

test('a closed row before Movimenti that answers the total and opens its expense', async ({ page }) => {
  const db = await admin();
  await db.collection('expenses').add({
    userId: UID, type: 'variable', categoryId: 'seed-cat-home', categoryName: 'Casa', amount: -900, currency: 'EUR',
    date: new Date(`${italyDay(40)}T12:00:00+01:00`), notes: DECOY, createdAt: new Date(), updatedAt: new Date(),
  });
  await page.goto('/dashboard/cashflow');
  const tile = page.getByRole('region', { name: 'Impegni da pagare' });
  const trigger = tile.getByRole('button', { name: /Impegni da pagare/ });
  await expect(trigger).toBeVisible({ timeout: 30_000 });
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toContainText(/900\s€/);

  const movimenti = page.getByRole('region', { name: 'Movimenti' });
  expect((await tile.boundingBox())!.y).toBeLessThan((await movimenti.boundingBox())!.y);

  await trigger.click();
  const row = tile.getByRole('button', { name: new RegExp(DECOY) });
  await expect(row).toBeVisible();
  expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await row.click();
  await expect(page.getByRole('dialog').locator('#notes')).toHaveValue(DECOY);
});
