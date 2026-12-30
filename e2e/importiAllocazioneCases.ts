/**
 * The typed figures of VI3a (doc/specs/virgola-importi.md § 8): class targets, a manual Accumulo record and the quotas
 * of a goal, the same cases in an Italian browser (`importi.allocazione.it.spec.ts`) and in an English one
 * (`importi.allocazione.en.spec.ts`).
 *
 * Real keys, never `fill`; every figure is read back from the emulator. Base seed account; what a case changes is put
 * back after it.
 */
import { editTargets } from './strategiaEdit';
import { test, expect, type Locator, type Page } from '@playwright/test';
import { removeAccumuloFixture, seedAccumuloFixture } from './accumuloFixture';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';

const UID = 'test-user-1';
const PLAN_ID = 'e2e-accumulo-plan';

async function admin() {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const app = getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT });
  return getFirestore(app);
}

const doc = async (collection: string, id: string) => (await admin()).collection(collection).doc(id);
const stored = async (collection: string, id: string) => (await (await doc(collection, id)).get()).data();

async function type(page: Page, field: Locator, text: string) {
  await field.focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  await page.keyboard.type(text);
}

export function defineImportiAllocazioneCases(browser: 'it-IT' | 'en-US') {
  test.describe(`Allocazione and Traguardi figures, ${browser}`, () => {
    let settingsBefore: Record<string, unknown>;
    test.beforeAll(async () => {
      settingsBefore = (await stored('assetAllocationTargets', UID))!;
    });
    test.afterEach(async () => {
      await (await doc('assetAllocationTargets', UID)).set(settingsBefore);
    });

    test('three targets of 33,3333 are saved whole', async ({ page }) => {
      await page.goto('/dashboard/allocation?tab=strategia', { waitUntil: 'load' });
      const tile = page.locator('section[aria-label="Target per classe"]');
      await expect(tile).toBeVisible({ timeout: 90_000 });
      await editTargets(page);
      await tile.getByRole('radio', { name: 'A mano' }).click();
      for (const label of ['Azioni', 'Obbligazioni', 'Criptovalute']) {
        await type(page, tile.getByRole('textbox', { name: `Target ${label}` }), '33,3333');
      }
      await page.getByRole('button', { name: 'Salva i target' }).click();
      await expect(page.getByText('Target salvati').first()).toBeVisible({ timeout: 30_000 });
      const { targets } = (await stored('assetAllocationTargets', UID))!;
      expect([targets.equity.targetPercentage, targets.bonds.targetPercentage, targets.crypto.targetPercentage]).toEqual([33.3333, 33.3333, 33.3333]);
      // Back on the page, the figure is the one written.
      await page.reload();
      await editTargets(page);
      await expect(tile.getByRole('textbox', { name: 'Target Criptovalute' })).toHaveValue('33,3333', { timeout: 90_000 });
    });

    test.describe('a line of the plan recorded by hand (D-VI8)', () => {
      test.beforeEach(async () => {
        await seedAccumuloFixture();
        // The second installment left open: its month is past, so its lines are late and can be marked by hand.
        const plan = (await stored('accumulationPlans', PLAN_ID))!;
        const second = plan.installments[1];
        delete second.confirmedAt;
        for (const line of second.lines) {
          delete line.executedQuantity;
          delete line.executedAmountEur;
          line.status = 'planned';
        }
        await (await doc('accumulationPlans', PLAN_ID)).set(plan);
      });
      test.afterEach(removeAccumuloFixture);

      test('empty and zero are refused, a figure with the comma is saved', async ({ page }) => {
        await page.goto('/dashboard/allocation?tab=accumulo', { waitUntil: 'load' });
        // Only a late line offers it, in its «⋯» menu (D-SP39).
        await page.getByRole('button', { name: /^Altre azioni su / }).first().click({ timeout: 90_000 });
        await page.getByRole('menuitem', { name: 'Segna eseguita' }).click();
        const quantity = page.getByRole('textbox', { name: 'Quantità' });
        const amount = page.getByRole('textbox', { name: 'Importo (€)' });
        const save = page.getByRole('button', { name: 'Salva', exact: true });
        const lines = async () => (await stored('accumulationPlans', PLAN_ID))!.installments[1].lines as Record<string, unknown>[];

        await type(page, quantity, '');
        await type(page, amount, '0');
        await save.click();
        await expect(quantity).toHaveAttribute('aria-invalid', 'true');
        await expect(amount).toHaveAttribute('aria-invalid', 'true');
        await expect(quantity).toBeFocused();
        expect((await lines()).some((line) => line.status === 'executed')).toBe(false);

        await type(page, quantity, '2,5');
        await type(page, amount, '275,50');
        await save.click();
        await expect(quantity).toHaveCount(0);
        await expect.poll(async () => (await lines()).find((line) => line.status === 'executed')).toMatchObject({ executedQuantity: 2.5, executedAmountEur: 275.5 });
      });
    });

    test.describe('the quotas and the figures of a goal', () => {
      test.beforeEach(async () => {
        await (await doc('assetAllocationTargets', UID)).set({ goalBasedInvestingEnabled: true }, { merge: true });
        const now = new Date().toISOString();
        await (await doc('goalBasedInvesting', UID)).set({
          userId: UID,
          goals: [{ id: 'e2e-goal', name: 'Casa E2E', priority: 'alta', color: '#3b82f6', targetAmount: 5000, createdAt: now, updatedAt: now }],
          assignments: [],
        });
      });
      test.afterEach(async () => {
        await (await doc('goalBasedInvesting', UID)).delete();
      });

      const assignments = async () => (await stored('goalBasedInvesting', UID))!.assignments;

      test('a quota keeps the comma, goes to units and back untouched, and is saved in either form', async ({ page }) => {
        await page.goto('/dashboard/traguardi', { waitUntil: 'load' });
        const dialog = page.getByRole('dialog');
        const open = async () => {
          await page.getByRole('button', { name: 'Aggiungi uno strumento a Casa E2E' }).first().click({ timeout: 90_000 });
          await dialog.getByRole('button', { name: /Vanguard FTSE All-World/ }).click();
        };
        await open();
        const field = dialog.locator('#assignAmount');
        await type(page, field, '33,3333');
        await dialog.getByRole('radio', { name: 'quote', exact: true }).click();
        await expect(field).toHaveValue(/^6,6666/);
        await dialog.getByRole('radio', { name: '%', exact: true }).click();
        await expect(field).toHaveValue('33,3333');
        await dialog.getByRole('button', { name: 'Assegna', exact: true }).click();
        await expect(dialog).toHaveCount(0);
        await expect.poll(assignments).toEqual([{ goalId: 'e2e-goal', assetId: 'seed-vwce', percentage: 33.3333 }]);

        await open();
        await dialog.getByRole('radio', { name: 'quote', exact: true }).click();
        await type(page, field, '2,5');
        await dialog.getByRole('button', { name: 'Aggiorna', exact: true }).click();
        await expect(dialog).toHaveCount(0);
        await expect.poll(assignments).toEqual([{ goalId: 'e2e-goal', assetId: 'seed-vwce', units: 2.5 }]);
      });

      test('a new goal writes its figures as typed', async ({ page }) => {
        await page.goto('/dashboard/traguardi', { waitUntil: 'load' });
        await page.getByRole('button', { name: 'Nuovo traguardo' }).first().click({ timeout: 90_000 });
        const dialog = page.getByRole('dialog');
        await type(page, dialog.locator('#goalName'), 'Viaggio E2E');
        await type(page, dialog.locator('#goalTarget'), '1500,50');
        await type(page, dialog.locator('#goalContribution'), '120,25');
        await dialog.getByRole('button', { name: 'Crea traguardo', exact: true }).click();
        await expect(dialog).toHaveCount(0);
        await expect
          .poll(async () => (await stored('goalBasedInvesting', UID))!.goals.find((goal: { name: string }) => goal.name === 'Viaggio E2E'))
          .toMatchObject({ targetAmount: 1500.5, monthlyContribution: 120.25 });
      });
    });
  });
}
