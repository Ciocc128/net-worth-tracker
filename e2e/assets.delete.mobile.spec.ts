/**
 * Patrimonio · Elimina uno strumento at 390 (2026-12-07, the Mac round of F14). Base account
 * (`mobile` project).
 *
 * What only a browser can prove: the registry's two choices and the links of «Ti ferma» are thumb
 * targets (≥ 44px; they measured 18–36px and 20px), and a pension fund valued by hand is not
 * announced with its euro value as «quote» (the dialog reads the asset's type, not only the words).
 *
 * The test plants its own instruments (decoy names absent from the seed), deletes nothing through
 * the app and removes what it planted in `finally`.
 */

import { test, expect, type Locator, type Page } from '@playwright/test';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';

const UID = 'test-user-1';
const FUND = 'e2e-delete-mobile-fund';
const MODELED = 'e2e-delete-mobile-modeled';
const CONTRIBUTION = 'e2e-delete-mobile-contribution';

test.setTimeout(120_000);
test.use({ contextOptions: { reducedMotion: 'reduce' } });

async function admin() {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const app = getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT });
  return getFirestore(app);
}

async function plant(db: FirebaseFirestore.Firestore) {
  const now = new Date();
  const base = {
    userId: UID, assetClass: 'equity', currency: 'EUR', isLiquid: true, autoUpdatePrice: false, taxRate: 26,
    createdAt: now, updatedAt: now, lastPriceUpdate: now,
  };
  // 12.000 € typed from the statement: quantity 12000 at price 1.
  await db.collection('assets').doc(FUND).set({
    ...base, ticker: '', name: 'Ornitorinco Pensione', type: 'pensionFund', quantity: 12000, currentPrice: 1, allocationRole: 'frozen',
  });
  await db.collection('pensionContributions').doc(CONTRIBUTION).set({
    userId: UID, assetId: FUND, date: new Date(2026, 0, 5, 12), amount: 100, source: 'voluntary', createdAt: now, updatedAt: now,
  });
  await db.collection('assets').doc(MODELED).set({
    ...base, ticker: 'FENI', name: 'Fenicottero ETF', type: 'etf', quantity: 10, averageCost: 100, averageCostEur: 100, currentPrice: 100, allocationRole: 'tradable',
  });
  await db.collection('modelPortfolios').doc(UID).set({
    userId: UID, origin: 'manual', updatedAt: now, weights: [{ assetId: MODELED, targetPercentage: 100 }],
  });
}

async function remove(db: FirebaseFirestore.Firestore) {
  // Opening Patrimonio may write a baseline operation for the planted ETF.
  const trades = await db.collection('assetTransactions').where('userId', '==', UID).where('assetId', '==', MODELED).get();
  for (const trade of trades.docs) await trade.ref.delete();
  await db.collection('pensionContributions').doc(CONTRIBUTION).delete();
  await db.collection('assets').doc(FUND).delete();
  await db.collection('assets').doc(MODELED).delete();
  await db.collection('modelPortfolios').doc(UID).delete();
}

async function openDelete(page: Page, id: string, name: string) {
  await page.locator(`button[aria-controls="asset-row-${id}"]`).click();
  await page.getByRole('button', { name: `Elimina ${name}` }).click();
  return page.getByRole('dialog');
}

async function expectThumbTarget(target: Locator) {
  await expect(target).toBeVisible({ timeout: 30_000 });
  // Rounded: a sub-pixel 43,99 is the same target to a thumb (doc/indice.md → Known Issues, settings.mobile).
  const box = await target.boundingBox();
  expect(Math.round(box?.height ?? 0)).toBeGreaterThanOrEqual(44);
}

test('the choices and the links of the delete dialog are thumb targets, and a hand-valued fund has no «quote»', async ({ page }) => {
  const db = await admin();
  await remove(db);
  await plant(db);
  try {
    await page.goto('/dashboard/assets', { waitUntil: 'load' });
    await page.locator('#patrimonio-strumenti-trigger').click({ timeout: 90_000 });

    const fund = await openDelete(page, FUND, 'Ornitorinco Pensione');
    await expect(fund.getByText('Elimini Ornitorinco Pensione. Ecco dove è usato.')).toBeVisible({ timeout: 30_000 });
    await expectThumbTarget(fund.locator('label[for="ledger-keep"]'));
    await expectThumbTarget(fund.locator('label[for="ledger-delete"]'));
    // The whole label answers, not the 16px circle alone.
    await fund.locator('label[for="ledger-keep"]').click();
    await expect(fund.getByRole('radio', { name: /Tieni la storia/ })).toBeChecked();
    await fund.getByRole('button', { name: 'Annulla' }).click();
    await expect(fund).toHaveCount(0);

    const modeled = await openDelete(page, MODELED, 'Fenicottero ETF');
    await expect(modeled.getByText(/10 quote/)).toBeVisible({ timeout: 30_000 });
    await expectThumbTarget(modeled.getByRole('link', { name: 'Apri Portafoglio modello' }));
  } finally {
    await remove(db);
  }
});
