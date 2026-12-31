/**
 * RB2 «il modello come pesi finali» (doc/ribilanciamento-2027/README.md § 5.7–5.9, § 9.2, D-RB3, D-RB4, D-RB10).
 * Account base (`test@example.com`, target 60 · 30 · 10): un portafoglio modello scritto sul filo (il pattern di
 * `e2e/accumuloFixture.ts`) che pesa VWCE 50, AAPL 20, BTP 30 — Azioni 70 contro 60 e Criptovalute 0 contro 10,
 * entrambe oltre la banda 5/25 (5 e 2,5): il riquadro dice «da rivedere», la catena pure, e Per classe scrive BTC
 * «fuori dal modello». Poi lo stesso modello con uno snapshot «Raggiungibile» si legge «Tappa». Struttura e parole,
 * mai una cifra che segua i prezzi del seed.
 */
import { test, expect, type Page } from '@playwright/test';

const FIRESTORE = 'http://127.0.0.1:8080/v1/projects/demo-net-worth/databases/(default)/documents';
const HEADERS = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const MODEL_PATH = 'modelPortfolios/test-user-1';

type Json = Record<string, unknown>;

function toValue(value: unknown): Json {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(toValue) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(value as Json).map(([k, v]) => [k, toValue(v)])) } };
}

async function writeModel(extra: Json = {}): Promise<void> {
  const data: Json = {
    userId: 'test-user-1',
    weights: [
      { assetId: 'seed-vwce', targetPercentage: 50 },
      { assetId: 'seed-aapl', targetPercentage: 20 },
      { assetId: 'seed-btp', targetPercentage: 30 },
    ],
    origin: 'optimizer',
    updatedAt: new Date(),
    ...extra,
  };
  const fields = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, toValue(v)]));
  const res = await fetch(`${FIRESTORE}/${MODEL_PATH}`, { method: 'PATCH', headers: HEADERS, body: JSON.stringify({ fields }) });
  expect(res.ok, `${MODEL_PATH}: ${res.status}`).toBe(true);
}

async function removeModel(): Promise<void> {
  await fetch(`${FIRESTORE}/${MODEL_PATH}`, { method: 'DELETE', headers: HEADERS });
}

async function openStrategia(page: Page) {
  await page.goto('/dashboard/allocation?tab=strategia', { waitUntil: 'load' });
  await expect(page.locator('section[aria-label="Portafoglio modello"]')).toBeVisible({ timeout: 60_000 });
}

test.afterAll(removeModel);

test('un modello fuori dai target: riquadro e catena «da rivedere», BTC «fuori dal modello» in Per classe', async ({ page }) => {
  await writeModel();
  await openStrategia(page);
  const box = page.getByTestId('model-coherence');
  await expect(box).toBeVisible({ timeout: 30_000 });
  await expect(box).toHaveAttribute('data-state', 'problem');
  await expect(box).toContainText('Il modello rispetto ai target: da rivedere');
  await expect(box).toContainText('Con il look-through il modello pesa Azioni');
  await expect(box).toContainText('fuori banda: i versamenti le terrebbero fuori.');
  // La catena dei pesi: la cella del modello dice «da rivedere».
  await expect(page.getByRole('navigation', { name: 'La catena dei pesi' }).locator('[data-chain-step="2"]')).toContainText('da rivedere');

  await page.goto('/dashboard/allocation', { waitUntil: 'load' });
  const perClasse = page.locator('section[aria-label="Allocazione per classe"]');
  await expect(perClasse).toBeVisible({ timeout: 60_000 });
  await expect(perClasse.getByText(/^fuori dal modello: .*BTC/)).toBeVisible();
});

test('un modello calcolato «Raggiungibile» si legge «Tappa» e dice come avere i pesi finali', async ({ page }) => {
  await writeModel({
    optimizerSnapshot: {
      computedAt: new Date(),
      mode: 'reachable',
      settingsUsed: { enabled: true, classPriority: 'essential', leveragePriority: 'off', factorObjectives: [], geography: null, instrumentLimits: [], groupLimits: [] },
      weights: [],
      objectives: [],
    },
  });
  await openStrategia(page);
  const tile = page.locator('section[aria-label="Portafoglio modello"]');
  await expect(tile.getByText(/Tappa: proposto dall'ottimizzatore il .* in modo «Raggiungibile», senza vendere\. Per avere i pesi finali ricalcolalo con «Partire da zero»\./)).toBeVisible({
    timeout: 30_000,
  });
});
