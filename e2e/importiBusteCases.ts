/**
 * The typed amounts of VI3c (doc/specs/virgola-importi.md § 8): a payslip under review keeps what cannot be read and
 * does not save it, in an Italian browser (`importi.buste.it.spec.ts`) and in an English one
 * (`importi.buste.en.spec.ts`). Real keys, never `fill`; nothing is saved, so there is nothing to put back.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';
import path from 'node:path';

const PDF = path.resolve(__dirname, '../__tests__/fixtures/payslips/generated/cedolino_2026-04.pdf');

async function type(page: Page, field: Locator, text: string) {
  await field.focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  await page.keyboard.type(text);
}

export function defineImportiBusteCases(browser: 'it-IT' | 'en-US') {
  test.describe(`Buste paga figures, ${browser}`, () => {
    test('an amount that cannot be read stays where it is and stops the save; with the comma it is taken', async ({ page }) => {
      await page.goto('/dashboard/buste-paga', { waitUntil: 'load' });
      await expect(page.getByRole('heading', { name: /Nessun cedolino caricato|ti sono arrivati/ })).toBeVisible({ timeout: 90_000 });
      await page.getByTestId('payslip-file-input').first().setInputFiles([PDF]);
      const dialog = page.getByRole('dialog');
      const save = dialog.getByRole('button', { name: /^Salva/ });
      const salary = dialog.getByLabel('Retribuzione mensile');
      await expect(salary).toHaveValue('2.500', { timeout: 30_000 });
      await expect(save).toBeEnabled({ timeout: 30_000 });

      await type(page, salary, '2.600,5,0');
      await salary.blur();
      await expect(salary).toHaveValue('2.600,5,0');
      await expect(salary).toHaveAttribute('aria-invalid', 'true');
      await expect(save).toBeDisabled();

      await type(page, salary, '2600,50');
      await salary.blur();
      await expect(salary).toHaveValue('2.600,50');
      await expect(dialog.getByTestId('corrected-monthlySalary')).toHaveText(/letto 2500,00/);
      await expect(save).toBeEnabled();
      await dialog.getByRole('button', { name: 'Annulla' }).click();
      await expect(dialog).toHaveCount(0);
    });
  });
}
