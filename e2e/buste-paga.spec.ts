/**
 * Buste paga, BP6 (doc/buste-paga/README.md § 13): upload, review, duplicates, the correction mark, manual mode and the
 * Esploso, on the base account. The PDFs are the synthetic ones of the repo (invented figures): March and April of the
 * nine scenarios. One serial test, because each step needs the one before; it deletes what it saves at the end.
 *
 * What it pins down: two rows in the Esploso with the scenarios' collected figures (1836,42 and 1786,89, written with or without the thousands dot by the browser — the printed
 * netPay of each), «già caricato» for the same file, «corretto a mano · letto …» after a correction, a PDF of another
 * employer opening the manual mode, and no request outside the app and the emulators while the PDFs are read (D-BP1).
 */
import { test, expect, type Page } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import path from 'node:path';

const PDF = (month: string) => path.resolve(__dirname, `../__tests__/fixtures/payslips/generated/cedolino_2026-${month}.pdf`);

const LOCAL_HOSTS = /^(localhost|127\.0\.0\.1)(:\d+)?$/;

async function otherEmployerPdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('ALTRA AZIENDA SRL  CEDOLINO  Totale 1.000,00', { x: 40, y: 780, size: 10, font });
  return Buffer.from(await doc.save());
}

const row = (page: Page, month: string) => page.locator(`[data-testid="esploso-wide"] tr[data-row="${month}"]`);

/** Deletes every payslip the page lists, through the page («Elimina» arms, the second click deletes). */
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
  await expect(page.getByRole('heading', { name: /Nessun cedolino caricato/ })).toBeVisible({ timeout: 30_000 });
}

test.describe.configure({ mode: 'serial' });

test('Buste paga: carica, rivedi, duplicato, correzione, manuale, elimina', async ({ page }) => {
  // The owner's Safari (26.3) cannot `for await` over a stream, this Chromium can: take it away, so the spec reads the
  // PDFs as Safari does (doc/guide/buste-paga.md § Punti delicati).
  await page.addInitScript(() => Reflect.deleteProperty(ReadableStream.prototype, Symbol.asyncIterator));

  const foreign: string[] = [];
  page.on('request', (req) => {
    const url = new URL(req.url());
    if (url.protocol.startsWith('http') && !LOCAL_HOSTS.test(url.host)) foreign.push(url.host);
  });

  await page.goto('/dashboard/buste-paga');
  // A failed earlier run may have left payslips behind: start from an empty page.
  await expect(page.getByRole('heading', { name: /Nessun cedolino caricato|ti sono arrivati/ })).toBeVisible({ timeout: 30_000 });
  await deleteAll(page);

  // ── Two PDFs: March and April, in order of period, «1 di 2» ───────────────────────────────────────────────
  foreign.length = 0;
  await page.getByTestId('payslip-file-input').first().setInputFiles([PDF('04'), PDF('03')]);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Cedolino · 1 di 2')).toBeVisible({ timeout: 30_000 });
  await expect(dialog.getByRole('heading', { name: 'Revisione del cedolino di marzo 2026' })).toBeVisible();
  // The PDF is painted and the eleven checks (Q1–Q11, DB1) are there, all green.
  await expect(dialog.locator('canvas[data-testid="payslip-pdf-canvas"]')).toBeVisible();
  await expect(dialog.locator('[data-check]')).toHaveCount(11);
  await expect(dialog.locator('[data-check][data-ok="false"]')).toHaveCount(0);
  // Selecting a field draws its box on the PDF.
  await dialog.getByLabel('Netto a pagare').focus();
  await expect(dialog.getByTestId('payslip-pdf-highlight')).toBeVisible();
  expect(foreign, 'the PDF is read on the device: no request outside the app and the emulators').toEqual([]);
  await dialog.getByRole('button', { name: 'Salva', exact: true }).click();

  await expect(dialog.getByText('Cedolino · 2 di 2')).toBeVisible({ timeout: 30_000 });
  await expect(dialog.getByRole('heading', { name: 'Revisione del cedolino di aprile 2026' })).toBeVisible();
  // A correction: the monthly salary read 2.500,00 becomes 2.600,00 and says so.
  const salary = dialog.getByLabel('Retribuzione mensile');
  await salary.fill('2600');
  await salary.blur();
  await expect(dialog.getByTestId('corrected-monthlySalary')).toHaveText(/corretto a mano · letto 2500,00/);
  await dialog.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });

  // ── The Esploso: two rows with the scenarios' netto ─────────────────────────────────────────────────────────
  await expect(row(page, '2026-03')).toBeVisible({ timeout: 30_000 });
  await expect(row(page, '2026-04')).toBeVisible();
  await expect(row(page, '2026-03').locator('td').last()).toHaveText(/^1\.?836,42$/);
  await expect(row(page, '2026-04').locator('td').last()).toHaveText(/^1\.?786,89$/);
  await expect(page.getByRole('heading', { name: /A aprile ti sono arrivati/ })).toBeVisible();
  // D-BP38: the checks of both months pass, and the row says so beside the month.
  await expect(row(page, '2026-03').getByTestId('row-checks')).toHaveAttribute('data-ok', 'true');
  await expect(row(page, '2026-04').getByTestId('row-checks')).toHaveAttribute('data-ok', 'true');

  // ── The same file again: «già caricato», no window ─────────────────────────────────────────────────────────
  await page.getByTestId('payslip-file-input').first().setInputFiles([PDF('04')]);
  await expect(page.getByText(/già caricato/).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // ── The correction was saved: the row opens the payslip, the mark is there ─────────────────────────────────
  await row(page, '2026-04').getByRole('button', { name: /Apri il cedolino di aprile 2026/ }).click();
  const detail = page.getByRole('dialog');
  await expect(detail.getByRole('heading', { name: 'Cedolino di aprile 2026' })).toBeVisible();
  await expect(detail.getByTestId('corrected-monthlySalary')).toHaveText(/corretto a mano · letto 2500,00/);
  await detail.getByRole('button', { name: 'Chiudi' }).first().click().catch(() => undefined);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // ── A PDF of another employer: the manual mode, with the reason ──────────────────────────────────────────
  await page.getByTestId('payslip-file-input').first().setInputFiles({ name: 'altro.pdf', mimeType: 'application/pdf', buffer: await otherEmployerPdf() });
  const manual = page.getByRole('dialog');
  await expect(manual.getByText(/non ha un modello che conosco/)).toBeVisible({ timeout: 30_000 });
  await expect(manual.getByTestId('manual-fields')).toBeVisible();
  await expect(manual.getByRole('button', { name: 'Salva', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // ── Both months were saved with every check green: no notice ───────────────────────────────────────────────
  await expect(page.getByRole('list', { name: 'Avvisi sui cedolini' })).toHaveCount(0);

  // ── Cleanup through the page itself ────────────────────────────────────────────────────────────────────────
  await deleteAll(page);
});
