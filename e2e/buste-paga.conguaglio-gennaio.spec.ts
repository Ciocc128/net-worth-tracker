/**
 * Buste paga, CH1 of «Chiudi anno» (doc/buste-paga/README.md § 20.4 R1–R3, CH-U1, CH-U2): the settlement of 2026 that arrives in
 * January 2027. The «anno minimo» of § 20.7, variant G (invented, round figures), written straight into the emulator: twelve
 * payslips of 2026 with row M net tax 450,00, a December without row C, a January 2027 with row C −100,00.
 *
 * What it pins down:
 *   - the detail of January proposes «Del 2026» (the pill starts on «Del 2027», what is saved) and writes it;
 *   - the Anno fiscale of 2026 then says what was withheld, December and January together: 450,00 − 100,00 = 350,00 (R3), and
 *     its tile is the consuntivo «Conguaglio di dicembre» (DB2) with the saldo −350,00 from the person's side;
 *   - «Del 2027» takes the field away: the real saldo goes back to December's 450,00.
 */
import { test, expect, type APIRequestContext } from '@playwright/test';
import { variantG } from '../__tests__/fixtures/payslips/closingYear';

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

/** A document's fields, for the REST `patch`. */
const fieldsOf = (doc: Record<string, unknown>) => (encode(doc) as { mapValue: { fields: Record<string, Value> } }).mapValue.fields;

async function deleteMyPayslips(request: APIRequestContext): Promise<void> {
  const list = await request.get(`${DOCS}/payslips?pageSize=300`, { headers: AUTH });
  const docs = ((await list.json()) as { documents?: { name: string; fields: { userId?: { stringValue: string } } }[] }).documents ?? [];
  for (const d of docs.filter((x) => x.fields.userId?.stringValue === UID)) {
    await request.delete(`http://127.0.0.1:8080/v1/${d.name}`, { headers: AUTH });
  }
}

test.describe.configure({ mode: 'serial' });

test('Buste paga: il conguaglio del 2026 nel cedolino di gennaio 2027', async ({ page, request }) => {
  test.setTimeout(120_000);
  await deleteMyPayslips(request);
  // Without a residence the Addizionali tile asks for one; nothing here depends on it.
  await request.delete(`${DOCS}/payslipSettings/${UID}`, { headers: AUTH });
  for (const p of variantG()) {
    const { id, ...data } = p;
    const res = await request.patch(`${DOCS}/payslips/${id}`, { headers: AUTH, data: { fields: fieldsOf({ ...data, userId: UID, accountId: UID }) } });
    expect(res.ok(), `payslip ${id} written`).toBeTruthy();
  }

  // ── the detail of January 2027: the proposal ─────────────────────────────────────────────────────────────
  await page.goto('/dashboard/buste-paga');
  await page.getByRole('radio', { name: '2027' }).first().click();
  const january = page.locator('[data-testid="esploso-wide"] tr[data-row="2027-01"]');
  await expect(january).toBeVisible({ timeout: 30_000 });
  await january.getByRole('button', { name: /Apri il cedolino/ }).click();
  const detail = page.getByRole('dialog');
  const choice = detail.getByTestId('settlement-year-choice');
  await expect(choice).toBeVisible({ timeout: 30_000 });
  await expect(choice).toContainText('un rimborso di 100,00');
  await expect(choice.getByRole('radio', { name: 'Del 2027' })).toHaveAttribute('aria-checked', 'true');
  await expect(choice).toContainText('ti propongo il 2026');
  await choice.getByRole('radio', { name: 'Del 2026' }).click();
  await expect(page.getByText('Conguaglio contato nel 2026')).toBeVisible({ timeout: 30_000 });
  await expect(choice.getByRole('radio', { name: 'Del 2026' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(detail).toBeHidden();

  // ── the Anno fiscale of 2026 ─────────────────────────────────────────────────────────────────────────────
  await page.getByRole('tab', { name: 'Anno fiscale' }).first().click();
  await expect(page).toHaveURL(/tab=anno/);
  await page.getByRole('radio', { name: '2026' }).first().click();
  const verdict = page.locator('[aria-label="Verdetto sull’anno fiscale"]');
  // R3: December's net tax M 450,00 + January's row C −100,00 = 350,00 withheld.
  await expect(verdict).toContainText(/Fra dicembre e il cedolino di gennaio 2027 il conguaglio ti ha rimborsato 100,00\s?€\./, { timeout: 30_000 });
  await expect(verdict).toContainText('Consuntivo dai cedolini di dicembre 2026 e il cedolino di gennaio 2027.');
  await expect(page.getByText('Conguaglio di dicembre')).toBeVisible();
  await expect(page.getByTestId('settlement-saldo')).toContainText(/−350,00\s?€/);
  await expect(page.getByTestId('settlement-saldo')).toContainText('dicembre e il cedolino di gennaio 2027');
  await expect(page.getByTestId('settlement-gap')).toBeVisible();

  // ── «Del 2027»: January's row C goes back to 2027 ─────────────────────────────────────────────────────────
  await page.getByRole('tab', { name: 'Cedolini' }).first().click();
  await page.getByRole('radio', { name: '2027' }).first().click();
  await page.locator('[data-testid="esploso-wide"] tr[data-row="2027-01"]').getByRole('button', { name: /Apri il cedolino/ }).click();
  await page.getByRole('dialog').getByTestId('settlement-year-choice').getByRole('radio', { name: 'Del 2027' }).click();
  await expect(page.getByText('Conguaglio contato nel 2027')).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Anno fiscale' }).first().click();
  await page.getByRole('radio', { name: '2026' }).first().click();
  await expect(verdict).toContainText(/A dicembre ti hanno trattenuto 450,00\s?€ di IRPEF, senza conguaglio\./, { timeout: 30_000 });

  await deleteMyPayslips(request);
});
