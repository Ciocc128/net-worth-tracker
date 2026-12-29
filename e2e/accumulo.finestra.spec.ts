/**
 * The plan's window (doc/accumulo-semplice/README.md § 5.5, § 6): one window, the weights of the model portfolio, and
 * one save for the plan and the model. Read back from the emulator. Base seed account; put back after every case.
 */
import { test, expect, type Page } from '@playwright/test';
import { MONTH_TILE, remove, removeAccumuloFixture, seedAccumuloFixture } from './accumuloFixture';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';

const UID = 'test-user-1';
const PLAN_ID = 'e2e-accumulo-plan';
const OWN_ASSETS = ['seed-vwce', 'seed-aapl', 'seed-btp', 'seed-btc', 'seed-pension-legacy', 'seed-home'];

async function admin() {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  return getFirestore(getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT }));
}
const doc = async (collection: string, id: string) => (await admin()).collection(collection).doc(id);
const stored = async (collection: string, id: string) => (await (await doc(collection, id)).get()).data();
const plans = async () => (await (await admin()).collection('accumulationPlans').where('userId', '==', UID).get()).docs;

type Position = { buyAssetId: string; targetPercentage: number; memberAssetIds: string[] };
const weightOf = (positions: Position[], assetId: string) => positions.find((p) => p.buyAssetId === assetId)?.targetPercentage ?? 0;

/** «Sostituisci» the second instrument with the third, never bought: on the model's weights it changes the model too. */
async function replaceSecond(page: Page) {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Azioni su Strumento inventato 2' }).click();
  await page.getByRole('menuitem', { name: 'Sostituisci' }).click();
  await dialog.getByRole('button', { name: /Vanguard/ }).click();
  await expect(dialog.getByText('Salvando cambi anche il portafoglio modello.')).toBeVisible();
}
const MODEL_ELSEWHERE = { revision: 1, weights: [{ assetId: 'e2e-pac-1', targetPercentage: 80 }, { assetId: 'e2e-pac-2', targetPercentage: 20 }] };

async function openWindow(page: Page) {
  await page.goto('/dashboard/allocation?tab=accumulo', { waitUntil: 'load' });
  await page.getByRole('region', { name: MONTH_TILE }).getByRole('button', { name: 'Cambia il piano' }).click({ timeout: 40_000 });
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Cosa cambia')).toBeVisible();
  return dialog;
}

/** Nothing in the window is wider than the box that holds it. */
const cutOff = (page: Page) =>
  page.getByRole('dialog').evaluate((dialog) => {
    const { left, right } = dialog.getBoundingClientRect();
    return [...dialog.querySelectorAll('table, th, td, button, input')]
      .filter((node) => !node.closest('.sr-only') && node.getClientRects().length > 0)
      .filter((node) => node.getBoundingClientRect().right > right + 0.5 || node.getBoundingClientRect().left < left - 0.5)
      .map((node) => node.outerHTML.slice(0, 120));
  });

test.describe('la finestra unica del piano', () => {
  const emptied = new Map<string, number>();
  test.beforeEach(async () => {
    await seedAccumuloFixture({ purchases: 2 });
    // Only the fixture's two instruments are held: a third, never bought, is what «Sostituisci» takes.
    for (const id of OWN_ASSETS) {
      emptied.set(id, (await stored('assets', id))!.quantity);
      await (await doc('assets', id)).set({ quantity: 0 }, { merge: true });
    }
  });
  test.afterEach(async () => {
    for (const [id, quantity] of emptied) await (await doc('assets', id)).set({ quantity }, { merge: true });
    emptied.clear();
    await removeAccumuloFixture();
  });

  test('«Sostituisci» sui pesi del modello: un solo salvataggio scrive il piano e il modello', async ({ page }) => {
    test.slow();
    const before = (await stored('accumulationPlans', PLAN_ID))!;
    const dialog = await openWindow(page);
    await expect(dialog.getByRole('radio', { name: 'Dal portafoglio modello' })).toBeChecked();
    await replaceSecond(page);
    await page.screenshot({ path: 'test-results/piano-sostituito.png' });
    await dialog.getByRole('button', { name: 'Salva il piano' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 });

    const plan = (await stored('accumulationPlans', PLAN_ID))!;
    const model = (await stored('modelPortfolios', UID))!;
    expect(plan.revision).toBe((before.revision ?? 0) + 1);
    expect(model.revision).toBe(1);
    expect(weightOf(plan.positions, 'seed-vwce')).toBe(50);
    expect(weightOf(plan.positions, 'e2e-pac-1')).toBe(50);
    expect(model.weights.find((w: { assetId: string }) => w.assetId === 'seed-vwce').targetPercentage).toBe(50);
    // What was already bought is untouched.
    expect(plan.installments.slice(0, 2)).toEqual(before.installments.slice(0, 2));
  });

  test('caso 17: il modello salvato altrove a finestra aperta rifiuta il salvataggio, e non scrive niente', async ({ page }) => {
    test.slow();
    const dialog = await openWindow(page);
    const before = await stored('accumulationPlans', PLAN_ID);
    await replaceSecond(page);
    await (await doc('modelPortfolios', UID)).update(MODEL_ELSEWHERE);
    await dialog.getByRole('button', { name: 'Salva il piano' }).click();
    await expect(dialog).toContainText('ricarica la pagina', { timeout: 30_000 });
    expect(await stored('accumulationPlans', PLAN_ID)).toEqual(before);
    expect(await stored('modelPortfolios', UID)).toMatchObject(MODEL_ELSEWHERE);
  });

  test('caso 17 su un piano nuovo: l’attivazione rifiutata, anche ripetuta, non lascia una bozza', async ({ page }) => {
    test.slow();
    await remove(`accumulationPlans/${PLAN_ID}`);
    const known = (await plans()).map((plan) => plan.id).sort();
    try {
      await page.goto('/dashboard/allocation?tab=accumulo', { waitUntil: 'load' });
      await page.getByRole('button', { name: 'Crea piano' }).click({ timeout: 40_000 });
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('button', { name: /^Conti/ }).click();
      await page.getByRole('checkbox').first().click();
      await page.keyboard.press('Escape');
      await replaceSecond(page);
      await (await doc('modelPortfolios', UID)).update(MODEL_ELSEWHERE);
      for (let attempt = 0; attempt < 2; attempt++) {
        await dialog.getByRole('button', { name: 'Attiva' }).click();
        await expect(dialog).toContainText('ricarica la pagina', { timeout: 30_000 });
        await expect(dialog.getByRole('button', { name: 'Attiva' })).toBeEnabled();
      }
      expect((await plans()).map((plan) => plan.id).sort()).toEqual(known);
      expect(await stored('modelPortfolios', UID)).toMatchObject(MODEL_ELSEWHERE);
    } finally {
      for (const plan of await plans()) if (!known.includes(plan.id)) await plan.ref.delete();
    }
  });

  test('una vendita già in Movimenti, ancora da confermare, non si tocca da qui', async ({ page }) => {
    test.slow();
    const now = new Date();
    await (await doc('accumulationPlans', PLAN_ID)).update({ disposals: [{ assetId: 'e2e-pac-2', quantity: 6, monthIndex: 12, estimatedProceedsEur: 600, status: 'planned' }] });
    // Ten shares, six sold at 100 €: four are left, and the window must say 600 €, not 400.
    await (await doc('assets', 'e2e-pac-2')).set({ quantity: 4 }, { merge: true });
    const trade = await doc('assetTransactions', 'e2e-accumulo-sale');
    await trade.set({ userId: UID, assetId: 'e2e-pac-2', type: 'sell', date: now, quantity: 6, pricePerUnit: 100, priceEur: 100, currency: 'EUR', createdAt: now, updatedAt: now });
    const meta = await doc('assetTransactionsMeta', UID);
    const plantedMeta = !(await meta.get()).exists;
    if (plantedMeta) await meta.set({ userId: UID, baselineDate: new Date(2026, 0, 1) });
    try {
      const dialog = await openWindow(page);
      // The tile behind says the same.
      await expect(page.locator('main')).toContainText(/6 quote · 600\s€/);
      await expect(dialog.getByText(/vendi 6 quote, 600\s€, già in Movimenti/)).toBeVisible({ timeout: 30_000 });
      await expect(dialog.getByRole('combobox', { name: 'Mese della vendita' })).toHaveCount(0);
      // Nothing left to do on that row: neither «Tieni» nor «Vendi» nor «Sostituisci». The other one keeps its menu.
      await expect(dialog.getByRole('button', { name: 'Azioni su Strumento inventato 1' })).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Azioni su Strumento inventato 2' })).toHaveCount(0);
      // Past the new end, but already made: the shorter plan is saved, and the sale keeps its figures.
      await dialog.getByLabel('Mesi restanti').fill('5');
      await dialog.getByRole('button', { name: 'Salva il piano' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 });
      const plan = (await stored('accumulationPlans', PLAN_ID))!;
      expect([plan.months, plan.disposals[0].estimatedProceedsEur]).toEqual([7, 600]);
    } finally {
      await trade.delete();
      if (plantedMeta) await meta.delete();
    }
  });

  test('una vendita già eseguita non ne lascia fare un’altra', async ({ page }) => {
    test.slow();
    await (await doc('accumulationPlans', PLAN_ID)).update({
      disposals: [{ assetId: 'e2e-pac-2', quantity: 3, monthIndex: 1, estimatedProceedsEur: 300, status: 'executed', executedAmountEur: 300 }],
    });
    const dialog = await openWindow(page);
    await dialog.getByRole('button', { name: 'Azioni su Strumento inventato 1' }).click();
    await expect(page.getByRole('menuitem', { name: 'Vendi tutto' })).toBeVisible();
    await page.keyboard.press('Escape');
    await dialog.getByRole('button', { name: 'Azioni su Strumento inventato 2' }).click();
    await expect(page.getByRole('menuitem', { name: 'Sostituisci' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /Vendi/ })).toHaveCount(0);
  });

  test('con tutto venduto non si salva nemmeno la bozza', async ({ page }) => {
    test.slow();
    await remove(`accumulationPlans/${PLAN_ID}`);
    await page.goto('/dashboard/allocation?tab=accumulo', { waitUntil: 'load' });
    await page.getByRole('button', { name: 'Crea piano' }).click({ timeout: 40_000 });
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('button', { name: 'Salva bozza' })).toBeEnabled();
    for (const n of [1, 2]) {
      await dialog.getByRole('button', { name: `Azioni su Strumento inventato ${n}` }).click();
      await page.getByRole('menuitem', { name: 'Vendi tutto' }).click();
    }
    await expect(dialog).toContainText('tienine almeno uno');
    await expect(dialog.getByRole('button', { name: 'Salva bozza' })).toBeDisabled();
  });

  test('un piano accorciato chiede un mese per la vendita rimasta oltre la fine', async ({ page }) => {
    test.slow();
    await (await doc('accumulationPlans', PLAN_ID)).update({ disposals: [{ assetId: 'e2e-pac-2', quantity: 3, monthIndex: 12, estimatedProceedsEur: 300, status: 'planned' }] });
    const dialog = await openWindow(page);
    await dialog.getByLabel('Mesi restanti').fill('5');
    await expect(dialog).toContainText('cade dopo l’ultima rata');
    await expect(dialog.getByRole('button', { name: 'Salva il piano' })).toBeDisabled();
    await dialog.getByRole('combobox', { name: 'Mese della vendita' }).click();
    // The five installments left, then the month saved before, which is past the end.
    await expect(page.getByRole('option')).toHaveCount(6);
    await page.getByRole('option').nth(4).click();
    await dialog.getByRole('button', { name: 'Salva il piano' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 });
    const plan = (await stored('accumulationPlans', PLAN_ID))!;
    expect([plan.months, plan.disposals[0].monthIndex]).toEqual([7, 7]);
  });

  test('modello diverso dal piano: si apre sui pesi del piano, e «Dal portafoglio modello» li cambia', async ({ page }) => {
    test.slow();
    await (await doc('modelPortfolios', UID)).update({ weights: [{ assetId: 'e2e-pac-1', targetPercentage: 80 }, { assetId: 'e2e-pac-2', targetPercentage: 20 }] });
    const dialog = await openWindow(page);
    await expect(dialog.getByRole('radio', { name: 'Quelli di adesso' })).toBeChecked();
    await dialog.getByRole('radio', { name: 'Dal portafoglio modello' }).click();
    await dialog.getByRole('button', { name: 'Salva il piano' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 });
    const { positions } = (await stored('accumulationPlans', PLAN_ID))!;
    expect([weightOf(positions, 'e2e-pac-1'), weightOf(positions, 'e2e-pac-2')]).toEqual([80, 20]);
  });

  test('un piano nuovo nasce dal modello e si attiva dalla stessa finestra', async ({ page }) => {
    test.slow();
    await remove(`accumulationPlans/${PLAN_ID}`);
    const known = new Set((await plans()).map((plan) => plan.id));
    try {
      await page.goto('/dashboard/allocation?tab=accumulo', { waitUntil: 'load' });
      await page.getByRole('button', { name: 'Crea piano' }).click({ timeout: 40_000 });
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('button', { name: /^Conti/ }).click();
      await page.getByRole('checkbox').first().click();
      await page.keyboard.press('Escape');
      await page.screenshot({ path: 'test-results/piano-nuovo.png' });
      await dialog.getByRole('button', { name: 'Attiva' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 });
      const made = (await plans()).filter((plan) => !known.has(plan.id));
      expect(made.map((plan) => plan.data().status)).toEqual(['active']);
      expect(made[0].data().months).toBe(12);
      await expect(page.getByRole('button', { name: 'Interrompi il piano' })).toBeVisible();
      expect(weightOf(made[0].data().positions, 'e2e-pac-1')).toBe(50);
    } finally {
      for (const plan of await plans()) if (!known.has(plan.id)) await plan.ref.delete();
    }
  });

  for (const [width, height] of [[1440, 900], [768, 1024], [390, 844]]) {
    test(`niente è tagliato a ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const dialog = await openWindow(page);
      await expect(dialog.getByRole('columnheader', { name: /^Rata di/ })).toBeVisible();
      expect(await cutOff(page)).toEqual([]);
    });
  }
});
