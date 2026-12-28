/**
 * Cashflow › Tracciamento at 390 — a set-aside row keeps its name (doc/impegni-da-pagare/README.md § 9.4).
 *
 * «accantonata a dicembre» is the longest label of a Movimenti row: as a chip beside the name it left «We e…»
 * (the Mac round of 2026-12-28). On a phone it is said under the name; only a browser can measure it.
 */
import { test, expect } from '@playwright/test';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';

const ROW_ID = 'e2e-accantonata-390';
const NAME = 'Weekend fenicotteri';

async function rowRef() {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const app = getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT });
  return getFirestore(app).collection('expenses').doc(ROW_ID);
}
test.afterEach(async () => {
  await (await rowRef()).delete();
});

test('the set-aside label does not squeeze the name of the row', async ({ page }) => {
  // Paid today, set aside last month: the row is in the month the page opens on.
  const now = new Date();
  const [year, month] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit' }).format(now).split('-').map(Number);
  const lastMonth = new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 7);
  await (await rowRef()).set({
    userId: 'test-user-1', type: 'variable', categoryId: 'e2e-viaggi', categoryName: 'Viaggi', amount: -300, currency: 'EUR',
    date: now, notes: NAME, spendingMonth: lastMonth, isRecurring: false, createdAt: now, updatedAt: now,
  });

  await page.goto('/dashboard/cashflow', { waitUntil: 'load' });
  await expect(page.getByRole('region', { name: 'Verdetto del periodo' })).toBeVisible({ timeout: 30_000 });
  await page.locator('#trk-movimenti-trigger').click();
  const row = page.locator(`[data-expense-id="${ROW_ID}"]`).first();
  await expect(row).toBeVisible();
  await row.scrollIntoViewIfNeeded();

  const label = row.getByText(/^accantonata a/).filter({ visible: true });
  await expect(label).toHaveCount(1);
  const name = row.getByText(NAME, { exact: true });
  // One line holds the whole name, and it stands above the label rather than beside it.
  const [nameBox, labelBox] = [await name.boundingBox(), await label.boundingBox()];
  expect(nameBox!.height).toBeLessThan(30);
  expect(await name.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  expect(labelBox!.y).toBeGreaterThanOrEqual(nameBox!.y + nameBox!.height - 1);
});
