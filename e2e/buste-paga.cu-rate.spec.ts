/**
 * Buste paga, CH3 of «Chiudi anno» (doc/buste-paga/README.md § 20.4 R8, R9; CH-K8, CH-K9; D-BP57–D-BP59). The «anno minimo» of
 * § 20.7, variant D (invented, round figures), plus two payslips of January and February 2027 with 30,00 + 10,00 of surtaxes
 * each, written straight into the emulator; the residence of E7 typed by hand.
 *
 * What it pins down:
 *   - in the closed 2026 the row of the surtaxes is «Rate delle addizionali nel 2027»: January and February withheld (40,00
 *     each) under the instalments planned at the closing, and the sentence «Finora trattenuti 80,00 € in 2 mesi…»;
 *   - «Scrivi le cifre della CU»: the fields are named with the CU's points; the Riepilogo with the CU equal to it but the
 *     advance at 44,98 has a CU column and a gap −0,02, and the verdict says «La CU combacia, salvo 0,02 € sull’acconto
 *     comunale 2026»;
 *   - «Riapri» armed says that the CU's figures go too.
 */
import { test, expect, type APIRequestContext } from '@playwright/test';
import { closingSlip, variantD } from '../__tests__/fixtures/payslips/closingYear';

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

test('Buste paga: rate del 2027 e cifre della CU nel 2026 chiuso', async ({ page, request }) => {
  test.setTimeout(150_000);
  await deleteMyPayslips(request);
  await request.delete(`${DOCS}/payslipSettings/${UID}`, { headers: AUTH });
  const settings = await request.patch(`${DOCS}/payslipSettings/${UID}`, {
    headers: AUTH,
    data: { fields: fieldsOf({ userId: UID, employers: [{ id: 'datore-chiusura', name: 'Datore di prova' }], codeMappings: {}, residenceByYear: { '2026': RESIDENCE } }) },
  });
  expect(settings.ok(), 'settings written').toBeTruthy();
  const next = [closingSlip({ period: '2027-01' }), closingSlip({ period: '2027-02' })];
  for (const p of [...variantD(), ...next]) {
    const { id, ...data } = p;
    const res = await request.patch(`${DOCS}/payslips/${id}`, { headers: AUTH, data: { fields: fieldsOf({ ...data, userId: UID, accountId: UID }) } });
    expect(res.ok(), `payslip ${id} written`).toBeTruthy();
  }

  // ── close the 2026 (the pill opens on 2027, the latest year) ──────────────────────────────────────────────
  await page.goto('/dashboard/buste-paga?tab=anno');
  await page.getByRole('radio', { name: '2026' }).click({ timeout: 30_000 });
  const proposal = page.getByTestId('close-proposal');
  await expect(proposal).toBeVisible({ timeout: 30_000 });
  await proposal.getByRole('button', { name: 'Chiudi il 2026' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByTestId('close-year-confirm').click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(page.getByTestId('closed-chip')).toBeVisible({ timeout: 30_000 });

  // ── R8: the instalments of 2027, planned against withheld ─────────────────────────────────────────────────
  const rates = page.getByTestId('surtax-installments');
  await expect(page.getByRole('heading', { name: 'Rate delle addizionali nel 2027' })).toBeVisible();
  await expect(rates.locator('[data-period="2027-01"] [data-testid="installment-withheld"]')).toHaveText('40,00');
  await expect(rates.locator('[data-period="2027-02"] [data-testid="installment-withheld"]')).toHaveText('40,00');
  await expect(rates.locator('[data-period="2027-03"] [data-testid="installment-withheld"]')).toHaveText('—');
  // The month cells start below the «fissato il» chip of the header, they do not run under it.
  const chip = await page.locator('section').filter({ has: rates }).getByTestId('fixed-chip').boundingBox();
  const cell = await rates.locator('[data-period="2027-11"]').boundingBox();
  expect(cell!.y - (chip!.y + chip!.height)).toBeGreaterThanOrEqual(4);
  await expect(rates.getByTestId('installments-sentence')).toContainText(/Previste .* nel 2027\. Finora trattenuti 80,00\s?€ in 2 mesi/);

  // ── R9: the CU's figures ───────────────────────────────────────────────────────────────────────────────────
  const summary = page.getByTestId('year-summary');
  await summary.getByTestId('cu-open').click();
  const cu = page.getByRole('dialog');
  await expect(cu.getByTestId('cu-dialog')).toContainText('Ritenute Irpef');
  await expect(cu.getByTestId('cu-dialog')).toContainText('punto 21');
  await cu.getByTestId('cu-taxable').fill('30.000,00');
  await cu.getByTestId('cu-grossTax').fill('7.200,00');
  await cu.getByTestId('cu-deductions').fill('1.900,00');
  await cu.getByTestId('cu-netTax').fill('5.300,00');
  await cu.getByTestId('cu-municipalAdvance').fill('44,98');
  await cu.getByTestId('cu-save').click();
  await expect(cu).toBeHidden({ timeout: 30_000 });

  const verdict = page.locator('[aria-label="Verdetto sull’anno fiscale"]');
  await expect(verdict).toContainText(/La CU combacia, salvo 0,02\s?€ sull’acconto comunale 2026\./, { timeout: 30_000 });
  await expect(summary.locator('[data-field="municipalAdvance"] [data-testid="cu-gap"]')).toHaveText('−0,02');
  await expect(summary.locator('[data-field="netTax"] [data-testid="cu-gap"]')).toHaveText('0,00');
  await expect(summary.locator('[data-field="withheld"] [data-testid="cu-value"]')).toHaveText('—');
  await expect(summary.getByTestId('cu-typed')).toContainText(/Cifre della CU scritte da te il \d{2}\/\d{2}\/\d{4}\./);
  await expect(summary.getByTestId('cu-open')).toHaveText('Correggi le cifre della CU');

  // ── an emptied field leaves the comparison ───────────────────────────────────────────────────────────────
  await summary.getByTestId('cu-open').click();
  await page.getByRole('dialog').getByTestId('cu-municipalAdvance').fill('');
  await page.getByRole('dialog').getByTestId('cu-save').click();
  await expect(verdict).toContainText('La CU combacia con i cedolini.', { timeout: 30_000 });

  // ── «Riapri» says that the CU's figures go too ───────────────────────────────────────────────────────────
  await page.getByTestId('reopen-year').click();
  await expect(page.getByText('Riapri il 2026? Le cifre fissate e le cifre della CU scritte si perdono.')).toBeVisible();

  await deleteMyPayslips(request);
  await request.delete(`${DOCS}/payslipSettings/${UID}`, { headers: AUTH });
});
