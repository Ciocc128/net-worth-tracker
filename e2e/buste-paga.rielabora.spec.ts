/**
 * Buste paga, BP8 (doc/buste-paga/README.md § 13): «Rielabora». March of the synthetic scenarios (invented figures) is saved
 * through the review window with the monthly salary corrected by hand (2500 → 2600); then the emulator's REST door (owner
 * token) turns it into what an older parser would have left: `parser` = `intesa-sanpaolo@0` and a wrong IRPEF lorda.
 *
 * What it pins down: the button is offered; the window lists the IRPEF lorda (saved wrong → read right) and NOT the corrected
 * salary; confirming writes `@1`, the right IRPEF lorda, and the salary stays 2600 with its «letto 2500,00» mark; the button
 * is gone afterwards.
 */
import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import { buildScenarios } from '../__tests__/fixtures/payslips/scenarios';

const PDF = path.resolve(__dirname, '../__tests__/fixtures/payslips/generated/cedolino_2026-03.pdf');
const DOCS = 'http://127.0.0.1:8080/v1/projects/demo-net-worth/databases/(default)/documents/payslips';
const AUTH = { Authorization: 'Bearer owner' };
const grossTax = buildScenarios()[0].expected.fiscal.M!.grossTax;
const comma = (n: number) => n.toFixed(2).replace('.', ',');

async function deleteAll(page: Page): Promise<void> {
  for (;;) {
    const first = page.locator('[data-testid="esploso-wide"] tr[data-row]').first();
    if ((await first.count()) === 0) break;
    await first.getByRole('button', { name: /Apri il cedolino/ }).click();
    const d = page.getByRole('dialog');
    await d.getByRole('button', { name: 'Elimina', exact: true }).click();
    await d.getByRole('button', { name: /Conferma: elimina/ }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 });
  }
}

test.describe.configure({ mode: 'serial' });

test('Buste paga: Rielabora propone le differenze e tiene la correzione a mano', async ({ page, request }) => {
  test.setTimeout(120_000);
  await page.goto('/dashboard/buste-paga');
  await expect(page.getByRole('heading', { name: /Nessun cedolino caricato|ti sono arrivati/ })).toBeVisible({ timeout: 30_000 });
  await deleteAll(page);

  await page.getByTestId('payslip-file-input').first().setInputFiles([PDF]);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Revisione del cedolino di marzo 2026' })).toBeVisible({ timeout: 30_000 });
  const salary = dialog.getByLabel('Retribuzione mensile');
  await salary.fill('2600');
  await salary.blur();
  await dialog.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('[data-testid="esploso-wide"] tr[data-row="2026-03"]')).toBeVisible({ timeout: 30_000 });

  // Without an older parser there is nothing to offer.
  await page.locator('[data-testid="esploso-wide"] tr[data-row="2026-03"]').getByRole('button', { name: /Apri il cedolino/ }).click();
  await expect(page.getByRole('button', { name: 'Rielabora' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // What an older parser would have left.
  const list = await request.get(DOCS, { headers: AUTH });
  const docs = ((await list.json()) as { documents?: { name: string; fields: { userId?: { stringValue: string } } }[] }).documents ?? [];
  const mine = docs.find((d) => d.fields.userId?.stringValue === 'test-user-1');
  expect(mine, 'the saved payslip is in the emulator').toBeTruthy();
  const patch = await request.patch(
    `http://127.0.0.1:8080/v1/${mine!.name}?updateMask.fieldPaths=parser&updateMask.fieldPaths=fiscal.M.grossTax`,
    {
      headers: AUTH,
      data: { fields: { parser: { stringValue: 'intesa-sanpaolo@0' }, fiscal: { mapValue: { fields: { M: { mapValue: { fields: { grossTax: { doubleValue: 1 } } } } } } } } },
    },
  );
  expect(patch.ok()).toBeTruthy();

  await page.reload();
  await page.locator('[data-testid="esploso-wide"] tr[data-row="2026-03"]').getByRole('button', { name: /Apri il cedolino/ }).click();
  const detail = page.getByRole('dialog');
  await detail.getByRole('button', { name: 'Rielabora' }).click();
  const panel = detail.getByTestId('reprocess');
  await expect(panel).toBeVisible({ timeout: 30_000 });
  await expect(panel.locator('[data-diff="fiscal.M.grossTax"]')).toContainText(`1,00 → ${comma(grossTax)}`);
  await expect(panel.locator('[data-diff="monthlySalary"]')).toHaveCount(0);
  await detail.getByRole('button', { name: 'Applica la rielaborazione' }).click();
  await expect(page.getByText('Cedolino rielaborato')).toBeVisible({ timeout: 30_000 });

  // The payslip: new parser, right figure, the correction and its mark kept.
  const after = await request.get(`http://127.0.0.1:8080/v1/${mine!.name}`, { headers: AUTH });
  const body = await after.json();
  // Firestore REST values: dig by key, numbers come as doubleValue or integerValue.
  const at = (path: string[]): Record<string, string | number> => path.reduce((v: any, k) => v?.fields?.[k] ?? v?.mapValue?.fields?.[k], body); // eslint-disable-line @typescript-eslint/no-explicit-any
  const num = (path: string[]) => Number(at(path).doubleValue ?? at(path).integerValue);
  expect(at(['parser']).stringValue).toBe('intesa-sanpaolo@1');
  expect(num(['fiscal', 'M', 'grossTax'])).toBeCloseTo(grossTax, 2);
  expect(num(['monthlySalary'])).toBe(2600);
  expect(at(['manualEdits', 'monthlySalary', 'value'])).toBeTruthy();

  await page.reload();
  await page.locator('[data-testid="esploso-wide"] tr[data-row="2026-03"]').getByRole('button', { name: /Apri il cedolino/ }).click();
  await expect(page.getByRole('dialog').getByTestId('corrected-monthlySalary')).toHaveText(/corretto a mano · letto 2500,00/);
  await expect(page.getByRole('button', { name: 'Rielabora' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await deleteAll(page);
});
