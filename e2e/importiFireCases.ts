/**
 * The typed figures of VI3b (doc/specs/virgola-importi.md § 6.2, § 8): the FIRE plan, the Monte Carlo parameters and
 * Impostazioni, the same cases in an Italian browser (`importi.fire.it.spec.ts`) and in an English one
 * (`importi.fire.en.spec.ts`).
 *
 * Real keys, never `fill`; every figure is read back from the emulator. Base seed account; what a case changes is put
 * back after it.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';

const UID = 'test-user-1';

async function settingsDoc() {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const app = getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT });
  return getFirestore(app).collection('assetAllocationTargets').doc(UID);
}

const stored = async () => (await (await settingsDoc()).get()).data()!;
const writtenAt = async () => (await (await settingsDoc()).get()).updateTime!.toMillis();

async function type(page: Page, field: Locator, text: string) {
  await field.focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  await page.keyboard.type(text);
}

async function openPlan(page: Page) {
  await page.goto('/dashboard/fire-simulations', { waitUntil: 'load' });
  const trigger = page.getByRole('button', { name: /^Il mio piano/ });
  await expect(trigger).toBeVisible({ timeout: 90_000 });
  if ((await trigger.getAttribute('data-state')) === 'closed') await trigger.click();
  await expect(page.locator('#emergencyFund')).toBeVisible();
}

export function defineImportiFireCases(browser: 'it-IT' | 'en-US') {
  test.describe(`FIRE and settings figures, ${browser}`, () => {
    let settingsBefore: Record<string, unknown>;
    test.beforeAll(async () => {
      settingsBefore = await stored();
    });
    test.afterEach(async () => {
      await (await settingsDoc()).set(settingsBefore);
    });

    test('an emergency fund of 2500,50 keeps its cents (D-VI7)', async ({ page }) => {
      await openPlan(page);
      const fund = page.locator('#emergencyFund');
      await type(page, fund, '2500,50');
      await fund.blur();
      await expect(fund).toHaveValue('2.500,50');
      await page.getByRole('button', { name: 'Salva il piano' }).click();
      await expect(page.getByText('Piano FIRE salvato').first()).toBeVisible({ timeout: 30_000 });
      expect((await stored()).fireEmergencyFund).toBe(2500.5);
    });

    test('a capital typed key by key runs nothing and writes nothing; 60.000 simulations are refused', async ({ page }) => {
      await page.goto('/dashboard/fire-simulations?tab=montecarlo', { waitUntil: 'load' });
      const parameters = page.getByRole('button', { name: /^Parametri/ });
      const capital = page.locator('#mc-initialPortfolio');
      await expect(parameters.or(capital).first()).toBeVisible({ timeout: 90_000 });
      if (!(await capital.isVisible())) await parameters.click();
      const before = await writtenAt();
      await type(page, capital, '1.234,50');
      await capital.blur();
      await expect(capital).toHaveValue('1.234,50');
      await expect(page.getByRole('button', { name: 'Simulazione in corso…' })).toHaveCount(0);
      expect(await writtenAt()).toBe(before);

      const simulations = page.locator('#mc-numberOfSimulations');
      await type(page, simulations, '60.000');
      await simulations.blur();
      await expect(page.getByText('Scrivi un numero da 1.000 a 50.000')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Prova', exact: true })).toBeDisabled();
      // Nothing was clamped: the text is the one typed.
      await expect(simulations).toHaveValue(/60\.?000/);
    });

    test('a rate that cannot be read stops «Salva»; with the comma it is saved', async ({ page }) => {
      await page.goto('/dashboard/settings?tab=investimenti', { waitUntil: 'load' });
      const rate = page.locator('#riskFreeRate');
      await expect(rate).toBeVisible({ timeout: 90_000 });
      const before = await writtenAt();
      await type(page, rate, '2,5,1');
      await page.getByRole('button', { name: 'Salva', exact: true }).first().click();
      await expect(rate).toHaveAttribute('aria-invalid', 'true');
      await expect(rate).toBeFocused();
      expect(await writtenAt()).toBe(before);

      await type(page, rate, '2,75');
      await page.getByRole('button', { name: 'Salva', exact: true }).first().click();
      await expect(page.getByText('Impostazioni salvate').first()).toBeVisible({ timeout: 30_000 });
      expect((await stored()).riskFreeRate).toBe(2.75);
    });

    test('a correlation of −0,25 is typed and saved', async ({ page }) => {
      await page.goto('/dashboard/settings?tab=avanzate', { waitUntil: 'load' });
      const tile = page.locator('section[aria-label="Correlazioni tra le classi delle simulazioni"]');
      await expect(tile).toBeVisible({ timeout: 90_000 });
      const pair = tile.locator('#mc-market-field-corr-0');
      if (!(await pair.isVisible())) await tile.getByRole('button', { name: /Azioni/ }).first().click();
      await type(page, pair, '-0,25');
      await pair.blur();
      await expect(pair).toHaveValue(/^[-−]0,25$/);
      await page.getByRole('button', { name: 'Salva', exact: true }).first().click();
      await expect(page.getByText('Impostazioni salvate').first()).toBeVisible({ timeout: 30_000 });
      expect(JSON.stringify((await stored()).monteCarloMarket.correlations)).toContain('-0.25');
    });
  });
}
