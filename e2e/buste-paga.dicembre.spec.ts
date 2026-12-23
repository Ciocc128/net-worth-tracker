/**
 * Buste paga, DB2 (doc/buste-paga/README.md § 21, R10–R13, criterion DB-K13): the nine synthetic months plus the synthetic
 * December (`buildAllScenarios`, invented and round figures), written straight into the emulator.
 *
 * What it pins down (the figures are worked by hand in `__tests__/payslipDecemberEngine.test.ts`):
 *   - Cedolini: December is a full row of the Esploso, with no «Totale anno (con dicembre stimato)», and the thin row under it says
 *     the conguaglio +430,00 € in favour (row C and the further deduction's) against the November estimate +1.398,79 €;
 *   - Anno fiscale: the verdict in the past tense («ti ha rimborsato 430,00 €», the saldo −348,22 in the sentence), the tile «Conguaglio di dicembre» with the
 *     «consuntivo» chip, the saldo −348,22 € from the person's side, the row «Stimato a novembre · scarto» and December's net,
 *     estimated 5.473,35 € against 3.593,51 € real, with 9R62 and 1137 named in its «Perché»;
 *   - the July payslip's plan block as printed: the recalculation 100,00 € and the saldo −1.653,77 €.
 */
import { test, expect, type APIRequestContext } from '@playwright/test';
import { buildAllScenarios } from '../__tests__/fixtures/payslips/scenarios';

const UID = 'test-user-1';
const DOCS = 'http://127.0.0.1:8080/v1/projects/demo-net-worth/databases/(default)/documents';
const AUTH = { Authorization: 'Bearer owner' };
const SHOTS = process.env.DB2_SHOTS;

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

test.describe.configure({ mode: 'serial' });

test('Buste paga: il cedolino di dicembre a consuntivo', async ({ page, request }) => {
  test.setTimeout(120_000);
  await deleteMyPayslips(request);
  await request.delete(`${DOCS}/payslipSettings/${UID}`, { headers: AUTH });
  const now = new Date('2026-12-18T12:00:00Z');
  for (const s of buildAllScenarios()) {
    const p = s.expected;
    const id = `db2-${p.period}`;
    const doc = { ...p, userId: UID, accountId: UID, employerId: 'e2e-employer', sequence: 1, parser: 'intesa-sanpaolo@2', fieldSources: {}, manualEdits: {}, checks: [], createdAt: now, updatedAt: now };
    const res = await request.patch(`${DOCS}/payslips/${id}`, { headers: AUTH, data: { fields: fieldsOf(doc) } });
    expect(res.ok(), `payslip ${id} written`).toBeTruthy();
  }

  // ── Cedolini: December as a full row, the conguaglio under it ────────────────────────────────────────────
  // One year only: no year pill.
  await page.goto('/dashboard/buste-paga');
  const december = page.locator('[data-testid="esploso-wide"] tr[data-row="2026-12"]');
  await expect(december).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Totale anno (con dicembre stimato)')).toHaveCount(0);
  const thin = page.getByTestId('esploso-december-settlement');
  await expect(thin).toContainText(/di cui conguaglio \+430,00\s?€ a tuo favore \(riga C e conguaglio dell’ulteriore detrazione\)/);
  await expect(thin).toContainText(/conguaglio stimato a novembre \+2\.?383,54\s?€ a tuo favore/);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/cedolini-1440.png`, fullPage: true });

  // ── the plan block of July, as printed ───────────────────────────────────────────────────────────────────
  await page.locator('[data-testid="esploso-wide"] tr[data-row="2026-07"]').getByRole('button', { name: /Apri il cedolino/ }).click();
  const detail = page.getByRole('dialog');
  const plan = detail.getByTestId('equity-plan-actual');
  await expect(plan).toBeVisible({ timeout: 30_000 });
  await expect(detail.getByTestId('equity-plan-recalc')).toContainText(/100,00\s?€/);
  await expect(detail.getByTestId('equity-plan-saldo')).toContainText(/1\.?653,77\s?€/);
  if (SHOTS) await plan.screenshot({ path: `${SHOTS}/piano-consuntivo-1440.png` });
  await page.keyboard.press('Escape');
  await expect(detail).toBeHidden();

  // ── Anno fiscale: the consuntivo ─────────────────────────────────────────────────────────────────────────
  await page.getByRole('tab', { name: 'Anno fiscale' }).first().click();
  await expect(page).toHaveURL(/tab=anno/);
  const verdict = page.locator('[aria-label="Verdetto sull’anno fiscale"]');
  await expect(verdict).toContainText(/A dicembre il conguaglio ti ha rimborsato 430,00\s?€\./, { timeout: 30_000 });
  await expect(verdict).toContainText(/Consuntivo dal cedolino di dicembre 2026\. Saldo di dicembre: 348,22\s?€ trattenuti/);
  await expect(verdict).toContainText(/La stima di novembre diceva: conguaglio 2\.?383,54\s?€ a tuo favore, saldo 1\.?398,79\s?€ a tuo favore\./);
  await expect(page.getByTestId('consuntivo-chip').first()).toBeVisible();
  // D-BP81: at 1440 the strip is hidden, so the year's real income is on the Reddito tile.
  await expect(page.getByTestId('income-tile')).toContainText('Reddito dell’anno · reale');
  await expect(page.getByTestId('income-estimated')).toContainText('A novembre ne stimavamo');
  await expect(page.getByTestId('settlement-saldo')).toContainText(/−348,22\s?€/);
  await expect(page.getByTestId('settlement-gap')).toContainText('Saldo stimato a novembre');
  await expect(page.getByTestId('settlement-conguaglio-gap')).toContainText(/\+2\.?383,54/);
  // The strip's «Scarto sulla stima» lands on the row that shows that gap, the conguaglio's.
  await expect(page.getByTestId('settlement-conguaglio-gap')).toHaveAttribute('id', 'bustepaga-conguaglio-scarto');
  await expect(page.getByTestId('settlement-conguaglio')).toContainText(/\+430,00/);
  await expect(page.getByTestId('settlement-month')).toContainText(/−778,22/);
  const net = page.getByTestId('settlement-net');
  await expect(net).toContainText(/stimato 5\.?473,35\s?€/);
  await expect(net).toContainText(/reale 3\.?593,51\s?€/);
  await expect(page.getByTestId('settlement-net-why')).toContainText('9R62');
  await expect(page.getByTestId('settlement-net-why')).toContainText('1137');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/anno-fiscale-1440.png`, fullPage: true });

  if (SHOTS) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await expect(verdict).toContainText(/A dicembre il conguaglio ti ha rimborsato/, { timeout: 30_000 });
    await page.screenshot({ path: `${SHOTS}/anno-fiscale-390.png`, fullPage: true });
    await page.getByRole('tab', { name: 'Cedolini' }).first().click();
    await expect(page.getByTestId('esploso-december-settlement-compact').or(page.getByTestId('esploso-december-settlement')).first()).toBeAttached({ timeout: 30_000 });
    await page.screenshot({ path: `${SHOTS}/cedolini-390.png`, fullPage: true });
  }

  await deleteMyPayslips(request);
});
