/**
 * Buste paga, CH2 of «Chiudi anno» (doc/buste-paga/README.md § 20.4 R5–R7, R10, R11; CH-K10). The «anno minimo» of § 20.7,
 * variant D (invented, round figures), written straight into the emulator: twelve payslips of 2026 with row M net tax 450,00
 * and a December with row C −100,00; the residence of E7 typed by hand (1,50% regional, 0,80% municipal above 10.000 €).
 *
 * What it pins down:
 *   - the proposal under the verdict → the dialog of what is fixed → «Chiudi il 2026» → the chip «Chiuso il …», the closed
 *     verdict (the settlement −100,00 = «ti ha rimborsato 100,00 €») and the Riepilogo;
 *   - July saved again from its detail → the notice names «luglio»;
 *   - at 390 the Riepilogo is THE open tile and Conguaglio, Addizionali, Reddito and Marginale are closed rows;
 *   - «Riapri» asks in the row, then the year is recalculated: the proposal is back, the chip is gone.
 */
import { test, expect, type APIRequestContext } from '@playwright/test';
import { variantD } from '../__tests__/fixtures/payslips/closingYear';

const UID = 'test-user-1';
const DOCS = 'http://127.0.0.1:8080/v1/projects/demo-net-worth/databases/(default)/documents';
const AUTH = { Authorization: 'Bearer owner' };

type Value =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { timestampValue: string }
  | { arrayValue: { values: Value[] } }
  | { mapValue: { fields: Record<string, Value> } };

/** A JS value as a Firestore REST value (the emulator's own encoding). */
function encode(v: unknown): Value {
  if (v === null) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encode) } };
  const fields: Record<string, Value> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (x !== undefined) fields[k] = encode(x);
  return { mapValue: { fields } };
}

const fieldsOf = (doc: Record<string, unknown>) => (encode(doc) as { mapValue: { fields: Record<string, Value> } }).mapValue.fields;

async function deleteMyPayslips(request: APIRequestContext): Promise<void> {
  const list = await request.get(`${DOCS}/payslips?pageSize=300`, { headers: AUTH });
  const docs = ((await list.json()) as { documents?: { name: string; fields: { userId?: { stringValue: string } } }[] }).documents ?? [];
  for (const d of docs.filter((x) => x.fields.userId?.stringValue === UID)) {
    await request.delete(`http://127.0.0.1:8080/v1/${d.name}`, { headers: AUTH });
  }
}

const RESIDENCE = { region: 'Regione X', municipality: 'Comune Y', regionalBrackets: [{ upTo: null, rate: 1.5 }], municipalRate: 0.8, municipalExemptionThreshold: 10000 };

test.describe.configure({ mode: 'serial' });

test('Buste paga: chiudere e riaprire il 2026', async ({ page, request }) => {
  test.setTimeout(150_000);
  await deleteMyPayslips(request);
  await request.delete(`${DOCS}/payslipSettings/${UID}`, { headers: AUTH });
  const settings = await request.patch(`${DOCS}/payslipSettings/${UID}`, {
    headers: AUTH,
    data: { fields: fieldsOf({ userId: UID, employers: [{ id: 'datore-chiusura', name: 'Datore di prova' }], codeMappings: {}, residenceByYear: { '2026': RESIDENCE } }) },
  });
  expect(settings.ok(), 'settings written').toBeTruthy();
  for (const p of variantD()) {
    const { id, ...data } = p;
    const res = await request.patch(`${DOCS}/payslips/${id}`, { headers: AUTH, data: { fields: fieldsOf({ ...data, userId: UID, accountId: UID }) } });
    expect(res.ok(), `payslip ${id} written`).toBeTruthy();
  }

  // ── the open year with December: the proposal ────────────────────────────────────────────────────────────
  await page.goto('/dashboard/buste-paga?tab=anno');
  const proposal = page.getByTestId('close-proposal');
  await expect(proposal).toContainText('Il 2026 ha tutti i cedolini. Chiudilo per fissare queste cifre', { timeout: 30_000 });
  await proposal.getByRole('button', { name: 'Chiudi il 2026' }).click();

  // ── the dialog says what is fixed ────────────────────────────────────────────────────────────────────────
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('close-year-dialog')).toContainText('Il riepilogo dell’anno, letto dai cedolini (righe A e C di dicembre)');
  await expect(dialog).toContainText('Le rate delle addizionali previste per il 2027');
  await expect(dialog).toContainText('Comune Y · Regione X (aliquote scritte da te)');
  await dialog.getByTestId('close-year-confirm').click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });

  // ── the closed year ──────────────────────────────────────────────────────────────────────────────────────
  const closed = page.getByTestId('closed-year');
  const verdict = page.locator('[aria-label="Verdetto sull’anno fiscale"]');
  // R10: row C −100,00 withheld by the engine = 100,00 refunded.
  await expect(verdict).toContainText(/Il 2026 è chiuso: il conguaglio ti ha rimborsato 100,00\s?€\./, { timeout: 30_000 });
  await expect(verdict).toContainText('con i parametri IRPEF 2026 e le aliquote di Comune Y.');
  await expect(closed.getByTestId('closed-chip')).toContainText(/Chiuso il \d{2}\/\d{2}\/\d{4}/);
  await expect(page.getByTestId('close-proposal')).toHaveCount(0);
  const summary = page.getByTestId('year-summary');
  // R4 on variant D: IRPEF netta 12 × 450,00 − 100,00 = 5.300,00; the settlement «nel cedolino di dicembre».
  await expect(summary.locator('[data-field="netTax"]')).toContainText(/5\.300,00\s?€/);
  await expect(summary.locator('[data-field="settlement"]')).toContainText('nel cedolino di dicembre');
  await expect(summary.locator('[data-field="settlement"]')).toContainText(/\+100,00\s?€/);
  await expect(page.getByTestId('fixed-chip').first()).toContainText('fissato il');

  // ── July changed after the closing ───────────────────────────────────────────────────────────────────────
  await page.getByRole('tab', { name: 'Cedolini' }).first().click();
  await page.locator('[data-testid="esploso-wide"] tr[data-row="2026-07"]').getByRole('button', { name: /Apri il cedolino/ }).click();
  const detail = page.getByRole('dialog');
  await detail.getByRole('button', { name: 'Modifica', exact: true }).click();
  await detail.getByRole('button', { name: 'Salva modifiche' }).click();
  await expect(page.getByText('Modifiche salvate')).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('Escape');
  await expect(detail).toBeHidden();
  await page.getByRole('tab', { name: 'Anno fiscale' }).first().click();
  await expect(page.getByTestId('closed-changed')).toContainText('Il cedolino di luglio è cambiato dopo la chiusura.', { timeout: 30_000 });
  // The snapshot did not move: the same verdict.
  await expect(verdict).toContainText(/ti ha rimborsato 100,00\s?€/);

  // ── 390: the Riepilogo open, the rest closed rows ────────────────────────────────────────────────────────
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('year-summary')).toBeVisible({ timeout: 30_000 });
  for (const id of ['bustepaga-conguaglio-chiuso', 'bustepaga-addizionali', 'bustepaga-reddito', 'bustepaga-marginale']) {
    await expect(page.locator(`#${id}-trigger`)).toHaveAttribute('aria-expanded', 'false');
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  // ── «Riapri»: armed in the row, then the year is recalculated ───────────────────────────────────────────────
  const reopen = page.getByTestId('reopen-year');
  await reopen.click();
  await expect(page.getByText('Riapri il 2026? Le cifre fissate si perdono.')).toBeVisible();
  await reopen.click();
  await expect(page.getByTestId('close-proposal')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('closed-chip')).toHaveCount(0);
  await expect(verdict).toContainText(/A dicembre il conguaglio ti ha trattenuto/);

  await deleteMyPayslips(request);
  await request.delete(`${DOCS}/payslipSettings/${UID}`, { headers: AUTH });
});
