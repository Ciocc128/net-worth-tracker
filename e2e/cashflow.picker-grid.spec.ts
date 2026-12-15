/**
 * The period picker's month grid (CF3, doc/cashflow-revisione/README.md § 5.10): a year with ‹ ›, its
 * twelve months, «Tutto il {anno}» — on Tracciamento, and shared with Divisione. Structural only: the base
 * account's rows decide which months are on, so the assertions read the grid, never an amount.
 */

import { test, expect } from '@playwright/test';

const YEAR = new Date().getFullYear();
const MONTH = new Date().getMonth() + 1;
const MONTHS_SHORT = ['Gen', 'Feb', 'Mar', 'Apr', 'Mag', 'Giu', 'Lug', 'Ago', 'Set', 'Ott', 'Nov', 'Dic'];

test.beforeEach(async ({ page }) => {
  await page.goto('/dashboard/cashflow');
  await expect(page.getByRole('region', { name: 'Verdetto del periodo' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('combobox', { name: /^Periodo selezionato:/ }).filter({ visible: true }).first().click();
});

test('the grid opens on the period’s year, today’s month is on and pressed', async ({ page }) => {
  const grid = page.getByTestId('period-month-grid');
  await expect(grid).toBeVisible();
  await expect(grid.getByText(String(YEAR), { exact: true })).toBeVisible();
  await expect(grid.getByRole('button', { name: MONTHS_SHORT[MONTH - 1], exact: true })).toBeEnabled();
  await expect(grid.getByRole('button', { name: MONTHS_SHORT[MONTH - 1], exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('a month in the grid moves the period; the picker shows it by its name', async ({ page }) => {
  const grid = page.getByTestId('period-month-grid');
  // Today's month is always on: pick it back through the grid after leaving for the year.
  await grid.getByRole('button', { name: `Tutto il ${YEAR}` }).click();
  const trigger = page.getByRole('combobox', { name: `Periodo selezionato: ${YEAR}` }).filter({ visible: true }).first();
  await expect(trigger).toBeVisible();
  await trigger.click();
  await page.getByTestId('period-month-grid').getByRole('button', { name: MONTHS_SHORT[MONTH - 1], exact: true }).click();
  await expect(page.getByRole('combobox', { name: /^Periodo selezionato: [A-Za-zì]+ \d{4}$/ }).filter({ visible: true }).first()).toBeVisible();
});

test('the arrows walk the offered years and never step past them', async ({ page }) => {
  const grid = page.getByTestId('period-month-grid');
  const prev = grid.getByRole('button', { name: 'Anno precedente' });
  // Walk back to the oldest year: the arrow ends disabled, the year label changes on each step.
  for (let i = 0; i < 15 && (await prev.isEnabled()); i++) await prev.click();
  await expect(prev).toBeDisabled();
  // A month before the account's first row is off (a disabled button), not hidden.
  await expect(grid.getByRole('button', { name: 'Gen', exact: true })).toBeVisible();
});
