/**
 * Buste paga, DB3 (doc/buste-paga/README.md § 21.6, criterion DB-K13 second half): the salary in Cashflow.
 *
 * Seeded straight into the emulator, with ids of its own (`db3-*`, removed at the end): an income category «Stipendio DB3», a
 * cash account «Conto DB3» at 5.000,00 € and the month's estimate written by hand at the start of March — 2.100,00 € on 1 March,
 * linked to that account and already applied. The employer exists without a link.
 *
 * What it pins down:
 *   - the link is made in «Impostazioni delle buste paga» › Entrata in Cashflow (category and account);
 *   - the review of the March PDF shows the «Cashflow» box with «Aggiorna l'entrata di marzo in Cashflow» ticked;
 *   - after «Salva» the row holds the net pay on the value date (27 March) and points at the payslip, the payslip points back,
 *     and the account moved by the difference (5.000 − 2.100 + net);
 *   - the detail of the saved payslip says the row matches.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test, expect, type APIRequestContext } from '@playwright/test';
import { buildScenarios } from '../__tests__/fixtures/payslips/scenarios';

const UID = 'test-user-1';
const DOCS = 'http://127.0.0.1:8080/v1/projects/demo-net-worth/databases/(default)/documents';
const AUTH = { Authorization: 'Bearer owner' };
const PDF = path.resolve(__dirname, '../__tests__/fixtures/payslips/generated/cedolino_2026-03.pdf');
const SHOTS = process.env.DB3_SHOTS;

type Fields = Record<string, { stringValue?: string; doubleValue?: number; integerValue?: string; timestampValue?: string; booleanValue?: boolean }>;

async function put(request: APIRequestContext, path: string, fields: Record<string, unknown>): Promise<void> {
  const encode = (v: unknown): unknown => {
    if (v instanceof Date) return { timestampValue: v.toISOString() };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    if (typeof v === 'string') return { stringValue: v };
    if (Array.isArray(v)) return { arrayValue: { values: v.map(encode) } };
    return { mapValue: { fields: Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, encode(x)])) } };
  };
  const res = await request.patch(`${DOCS}/${path}`, { headers: AUTH, data: { fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, encode(v)])) } });
  expect(res.ok(), `${path} written`).toBeTruthy();
}

async function read(request: APIRequestContext, path: string): Promise<Fields> {
  const res = await request.get(`${DOCS}/${path}`, { headers: AUTH });
  expect(res.ok(), `${path} read`).toBeTruthy();
  return ((await res.json()) as { fields: Fields }).fields;
}

const num = (f: Fields[string] | undefined) => (f?.doubleValue ?? Number(f?.integerValue ?? NaN));

async function deleteMyPayslips(request: APIRequestContext): Promise<void> {
  const list = await request.get(`${DOCS}/payslips?pageSize=300`, { headers: AUTH });
  const docs = ((await list.json()) as { documents?: { name: string; fields: { userId?: { stringValue: string } } }[] }).documents ?? [];
  for (const d of docs.filter((x) => x.fields.userId?.stringValue === UID)) {
    await request.delete(`http://127.0.0.1:8080/v1/${d.name}`, { headers: AUTH });
  }
}

async function cleanUp(request: APIRequestContext): Promise<void> {
  await deleteMyPayslips(request);
  await request.delete(`${DOCS}/payslipSettings/${UID}`, { headers: AUTH });
  for (const p of ['expenses/db3-stipendio-marzo', 'expenses/db3-seconda', 'expenseCategories/db3-cat', 'assets/db3-conto']) await request.delete(`${DOCS}/${p}`, { headers: AUTH });
}

test.describe.configure({ mode: 'serial' });

test.afterAll(async ({ request }) => {
  await cleanUp(request);
});

test('Buste paga: il netto del cedolino aggiorna l’entrata del mese in Cashflow', async ({ page, request }) => {
  test.setTimeout(120_000);
  await cleanUp(request);
  const now = new Date('2026-12-18T12:00:00Z');
  await put(request, 'expenseCategories/db3-cat', { userId: UID, name: 'Stipendio DB3', type: 'income', subCategories: [], createdAt: now, updatedAt: now });
  await put(request, 'assets/db3-conto', {
    userId: UID, ticker: 'DB3', name: 'Conto DB3', type: 'cash', assetClass: 'cash', currency: 'EUR', quantity: 5000, currentPrice: 1,
    subCategory: 'Conto Corrente', createdAt: now, updatedAt: now,
  });
  await put(request, 'expenses/db3-stipendio-marzo', {
    userId: UID, type: 'income', categoryId: 'db3-cat', categoryName: 'Stipendio DB3', amount: 2100, currency: 'EUR',
    date: new Date('2026-03-01T11:00:00Z'), notes: 'stima di inizio mese', linkedCashAssetId: 'db3-conto', createdAt: now, updatedAt: now,
  });
  await put(request, `payslipSettings/${UID}`, { userId: UID, employers: [{ id: 'intesa-sanpaolo', name: 'Intesa Sanpaolo' }], codeMappings: {}, residenceByYear: {} });

  const march = buildScenarios().find((s) => s.expected.period === '2026-03')!.expected;
  const net = march.totals.netPay;
  expect(march.valueDate).toBe('2026-03-27');

  // ── the link, in «Impostazioni delle buste paga» ─────────────────────────────────────────────────────────
  await page.goto('/dashboard/buste-paga');
  await expect(page.getByRole('heading', { name: /Nessun cedolino caricato/ })).toBeVisible({ timeout: 30_000 });
  const settings = page.getByRole('dialog');
  const link = settings.getByTestId('payslip-cashflow-link');
  // The dialog's draft is born from the settings read when it opens: reopen until the seeded employer is there.
  await expect(async () => {
    if ((await settings.count()) > 0) {
      await settings.getByRole('button', { name: 'Annulla' }).click();
      await expect(settings).toHaveCount(0);
    }
    await page.getByRole('button', { name: 'Impostazioni delle buste paga' }).click();
    await expect(link.getByLabel('Categoria', { exact: true })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await expect(link.getByLabel('Categoria', { exact: true }).locator('option', { hasText: 'Stipendio DB3' })).toHaveCount(1, { timeout: 30_000 });
  await link.getByLabel('Categoria', { exact: true }).selectOption('db3-cat');
  await expect(link.getByLabel('Conto di un’entrata nuova').locator('option', { hasText: 'Conto DB3' })).toHaveCount(1, { timeout: 30_000 });
  await link.getByLabel('Conto di un’entrata nuova').selectOption('db3-conto');
  if (SHOTS) await settings.screenshot({ path: `${SHOTS}/impostazioni.png` });
  await settings.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 });
  const saved = await read(request, `payslipSettings/${UID}`);
  expect(JSON.stringify(saved.employers)).toContain('db3-cat');

  // ── the review: the box ticked, the change it makes ──────────────────────────────────────────────────────
  await page.getByTestId('payslip-file-input').first().setInputFiles([PDF]);
  const review = page.getByRole('dialog');
  await expect(review.getByRole('heading', { name: 'Revisione del cedolino di marzo 2026' })).toBeVisible({ timeout: 30_000 });
  const box = review.getByTestId('payslip-cashflow');
  await expect(box.getByRole('checkbox', { name: 'Aggiorna l’entrata di marzo in Cashflow' })).toBeChecked({ timeout: 30_000 });
  await expect(box).toContainText(/Stipendio DB3 · Conto DB3 · 01\/03 → data valuta 27\/03 · 2\.100,00\s?€ →/);
  if (SHOTS) {
    await review.screenshot({ path: `${SHOTS}/riesame.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await review.screenshot({ path: `${SHOTS}/riesame-390.png` });
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  await review.getByRole('button', { name: /^Salva/ }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 });

  // ── under the UI: the row, the two pointers, the account ─────────────────────────────────────────────────
  await expect
    .poll(async () => num((await read(request, 'expenses/db3-stipendio-marzo')).amount), { timeout: 15_000 })
    .toBeCloseTo(net, 2);
  const row = await read(request, 'expenses/db3-stipendio-marzo');
  expect(row.date.timestampValue).toBe('2026-03-27T11:00:00Z');
  const payslipId = row.linkedPayslipId?.stringValue;
  expect(payslipId).toBeTruthy();
  const payslip = await read(request, `payslips/${payslipId}`);
  expect(payslip.linkedExpenseId?.stringValue).toBe('db3-stipendio-marzo');
  // 5.000 with the estimate already applied: 2.100 given back, the net applied.
  const account = await read(request, 'assets/db3-conto');
  expect(num(account.quantity)).toBeCloseTo(5000 - 2100 + net, 2);

  // ── the detail: it matches ───────────────────────────────────────────────────────────────────────────────
  await page.locator('[data-testid="esploso-wide"] tr[data-row="2026-03"]').getByRole('button', { name: /Apri il cedolino di marzo 2026/ }).click();
  const detail = page.getByRole('dialog');
  await expect(detail.getByTestId('payslip-income-state')).toHaveText('L’entrata di marzo coincide con il cedolino.', { timeout: 30_000 });
  await expect(detail.getByRole('button', { name: 'Aggiorna l’entrata' })).toHaveCount(0);
  if (SHOTS) await detail.screenshot({ path: `${SHOTS}/dettaglio.png` });

  // ── the row changed by hand since: the detail says what differs, «Aggiorna l'entrata» writes the payslip again ──
  await put(request, 'expenses/db3-stipendio-marzo', {
    userId: UID, type: 'income', categoryId: 'db3-cat', categoryName: 'Stipendio DB3', amount: 2000, currency: 'EUR',
    date: new Date('2026-03-27T11:00:00Z'), linkedCashAssetId: 'db3-conto', linkedPayslipId: payslipId!, createdAt: now, updatedAt: now,
  });
  await detail.getByRole('button', { name: 'Chiudi' }).first().click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.reload();
  await page.locator('[data-testid="esploso-wide"] tr[data-row="2026-03"]').getByRole('button', { name: /Apri il cedolino di marzo 2026/ }).click();
  await expect(detail.getByTestId('payslip-income-state')).toHaveText(/^L’entrata dice 2\.000,00\s?€, il cedolino 1\.?836,42\s?€\.$/, { timeout: 30_000 });
  if (SHOTS) {
    await detail.screenshot({ path: `${SHOTS}/dettaglio-diverso.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await detail.screenshot({ path: `${SHOTS}/dettaglio-diverso-390.png` });
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  await detail.getByRole('button', { name: 'Aggiorna l’entrata' }).click();
  await expect(detail.getByTestId('payslip-income-state')).toHaveText('L’entrata di marzo coincide con il cedolino.', { timeout: 30_000 });
  expect(num((await read(request, 'expenses/db3-stipendio-marzo')).amount)).toBeCloseTo(net, 2);

  // ── the payslip goes, the row stays and loses its pointer ────────────────────────────────────────────────
  await detail.getByRole('button', { name: 'Elimina', exact: true }).click();
  await detail.getByRole('button', { name: /Conferma: elimina/ }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 });
  await expect.poll(async () => (await read(request, 'expenses/db3-stipendio-marzo')).linkedPayslipId, { timeout: 15_000 }).toBeUndefined();
  expect(num((await read(request, 'expenses/db3-stipendio-marzo')).amount)).toBeCloseTo(net, 2);
});

/** Codex on PR #409, R1: «Riprova» took «no row picked» for «create», and the account received the net pay once more. */
test('Buste paga: l’entrata cambiata nel frattempo si sceglie di nuovo, e «Riprova» non ne crea un’altra', async ({ page, request }) => {
  test.setTimeout(120_000);
  await cleanUp(request);
  const now = new Date('2026-12-18T12:00:00Z');
  const income = (amount: number, notes: string, extra: Record<string, unknown> = {}) => ({
    userId: UID, type: 'income', categoryId: 'db3-cat', categoryName: 'Stipendio DB3', amount, currency: 'EUR',
    date: new Date('2026-03-01T11:00:00Z'), notes, createdAt: now, updatedAt: now, ...extra,
  });
  await put(request, 'expenseCategories/db3-cat', { userId: UID, name: 'Stipendio DB3', type: 'income', subCategories: [], createdAt: now, updatedAt: now });
  await put(request, 'assets/db3-conto', {
    userId: UID, ticker: 'DB3', name: 'Conto DB3', type: 'cash', assetClass: 'cash', currency: 'EUR', quantity: 5000, currentPrice: 1,
    subCategory: 'Conto Corrente', createdAt: now, updatedAt: now,
  });
  await put(request, 'expenses/db3-stipendio-marzo', income(2100, 'stima', { linkedCashAssetId: 'db3-conto', balancePending: true }));
  await put(request, `payslipSettings/${UID}`, {
    userId: UID, codeMappings: {}, residenceByYear: {},
    employers: [{ id: 'intesa-sanpaolo', name: 'Intesa Sanpaolo', cashflowIncome: { categoryId: 'db3-cat', cashAssetId: 'db3-conto' } }],
  });
  const net = buildScenarios().find((s) => s.expected.period === '2026-03')!.expected.totals.netPay;

  await page.goto('/dashboard/buste-paga');
  await expect(page.getByRole('heading', { name: /Nessun cedolino caricato/ })).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('payslip-file-input').first().setInputFiles([PDF]);
  const review = page.getByRole('dialog');
  const box = review.getByTestId('payslip-cashflow');
  await expect(box.getByRole('checkbox', { name: 'Aggiorna l’entrata di marzo in Cashflow' })).toBeChecked({ timeout: 30_000 });

  // Elsewhere: the server settles the row (5.000 + 2.100) and a second income of the month is written, on no account.
  await put(request, 'expenses/db3-stipendio-marzo', income(2100, 'stima', { linkedCashAssetId: 'db3-conto' }));
  await put(request, 'assets/db3-conto', {
    userId: UID, ticker: 'DB3', name: 'Conto DB3', type: 'cash', assetClass: 'cash', currency: 'EUR', quantity: 7100, currentPrice: 1,
    subCategory: 'Conto Corrente', createdAt: now, updatedAt: now,
  });
  await put(request, 'expenses/db3-seconda', income(50, 'rimborso'));
  await review.getByRole('button', { name: /^Salva/ }).click();

  const retry = box.getByRole('button', { name: 'Riprova' });
  await expect(box.getByRole('alert')).toContainText('È cambiata nel frattempo', { timeout: 30_000 });
  await expect(retry).toBeDisabled();
  await box.getByRole('radio', { name: /stima/ }).click();
  await retry.click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 });

  expect(num((await read(request, 'expenses/db3-stipendio-marzo')).amount)).toBeCloseTo(net, 2);
  expect(num((await read(request, 'expenses/db3-seconda')).amount)).toBe(50);
  // 7.100 − 2.100 + net: one income, never a third one.
  expect(num((await read(request, 'assets/db3-conto')).quantity)).toBeCloseTo(7100 - 2100 + net, 2);
  const all = await request.get(`${DOCS}/expenses?pageSize=300`, { headers: AUTH });
  const documents = ((await all.json()) as { documents: { fields: Fields }[] }).documents;
  expect(documents.filter((d) => d.fields.categoryId?.stringValue === 'db3-cat')).toHaveLength(2);

  // «Sostituisci» with another file of the same month (one more comment line: the same bytes are refused). The row was
  // 2.000 meanwhile: it takes the net again at the first attempt, with no «Riprova» (review of PR #409, S1).
  await request.delete(`${DOCS}/expenses/db3-seconda`, { headers: AUTH });
  const first = (await read(request, 'expenses/db3-stipendio-marzo')).linkedPayslipId!.stringValue!;
  await put(request, 'expenses/db3-stipendio-marzo', income(2000, 'stima', { date: new Date('2026-03-27T11:00:00Z'), linkedCashAssetId: 'db3-conto', linkedPayslipId: first }));
  await page.reload();
  await expect(page.locator('[data-testid="esploso-wide"] tr[data-row="2026-03"]')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('payslip-file-input').first().setInputFiles([
    { name: 'cedolino_2026-03-bis.pdf', mimeType: 'application/pdf', buffer: Buffer.concat([readFileSync(PDF), Buffer.from('\n% bis\n')]) },
  ]);
  await review.getByTestId('duplicate-choice').getByRole('button', { name: /Sostituisci/ }).click({ timeout: 30_000 });
  await expect(box.getByRole('checkbox', { name: 'Aggiorna l’entrata di marzo in Cashflow' })).toBeChecked({ timeout: 30_000 });
  await review.getByRole('button', { name: /^Salva/ }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 });
  const replaced = await read(request, 'expenses/db3-stipendio-marzo');
  expect(num(replaced.amount)).toBeCloseTo(net, 2);
  expect(replaced.linkedPayslipId?.stringValue).not.toBe(first);

  // «Elimina», then the same PDF at once, on the same page: the row left behind is found again, not doubled (S3).
  await page.locator('[data-testid="esploso-wide"] tr[data-row="2026-03"]').getByRole('button', { name: /Apri il cedolino di marzo 2026/ }).click();
  await review.getByRole('button', { name: 'Elimina', exact: true }).click();
  await review.getByRole('button', { name: /Conferma: elimina/ }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 });
  const before = num((await read(request, 'assets/db3-conto')).quantity);
  await page.getByTestId('payslip-file-input').first().setInputFiles([PDF]);
  await expect(box.getByRole('checkbox', { name: /in Cashflow$/ })).toBeChecked({ timeout: 30_000 });
  await expect(box).toContainText('Aggiorna l’entrata di marzo in Cashflow');
  await review.getByRole('button', { name: /^Salva/ }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 });
  expect(num((await read(request, 'assets/db3-conto')).quantity)).toBeCloseTo(before, 2);
});

/** Codex on PR #425: the row a payslip points at is found wherever it is now, and one deleted is just not there. */
test('Buste paga: l’entrata collegata spostata lontano si ritrova, e una cancellata si ripropone', async ({ page, request }) => {
  test.setTimeout(120_000);
  await cleanUp(request);
  const now = new Date('2026-12-18T12:00:00Z');
  await put(request, 'expenseCategories/db3-cat', { userId: UID, name: 'Stipendio DB3', type: 'income', subCategories: [], createdAt: now, updatedAt: now });
  await put(request, 'expenses/db3-stipendio-marzo', { userId: UID, type: 'income', categoryId: 'db3-cat', categoryName: 'Stipendio DB3', amount: 2100, currency: 'EUR', date: new Date('2026-03-01T11:00:00Z'), createdAt: now, updatedAt: now });
  await put(request, `payslipSettings/${UID}`, {
    userId: UID, codeMappings: {}, residenceByYear: {},
    employers: [{ id: 'intesa-sanpaolo', name: 'Intesa Sanpaolo', cashflowIncome: { categoryId: 'db3-cat' } }],
  });

  await page.goto('/dashboard/buste-paga');
  await expect(page.getByRole('heading', { name: /Nessun cedolino caricato/ })).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('payslip-file-input').first().setInputFiles([PDF]);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('payslip-cashflow').getByRole('checkbox', { name: 'Aggiorna l’entrata di marzo in Cashflow' })).toBeChecked({ timeout: 30_000 });
  await dialog.getByRole('button', { name: /^Salva/ }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 });
  const payslipId = (await read(request, 'expenses/db3-stipendio-marzo')).linkedPayslipId!.stringValue!;

  // Moved by hand to June, outside every window of the March payslip.
  await put(request, 'expenses/db3-stipendio-marzo', { userId: UID, type: 'income', categoryId: 'db3-cat', categoryName: 'Stipendio DB3', amount: 2000, currency: 'EUR', date: new Date('2026-06-05T10:00:00Z'), linkedPayslipId: payslipId, createdAt: now, updatedAt: now });
  const open = () => page.locator('[data-testid="esploso-wide"] tr[data-row="2026-03"]').getByRole('button', { name: /Apri il cedolino di marzo 2026/ }).click();
  await page.reload();
  await open();
  await expect(dialog.getByTestId('payslip-income-state')).toContainText(/il 05\/06/, { timeout: 30_000 });
  await expect(dialog.getByRole('button', { name: 'Aggiorna l’entrata' })).toBeVisible();

  // Deleted from under the payslip: the pointer is left, the rules refuse the read, the app offers to create.
  await request.delete(`${DOCS}/expenses/db3-stipendio-marzo`, { headers: AUTH });
  await page.reload();
  await open();
  await expect(dialog.getByRole('button', { name: 'Crea l’entrata' })).toBeVisible({ timeout: 30_000 });
});
