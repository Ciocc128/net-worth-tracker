/**
 * AR4 «regola di ribilanciamento» (doc/allocazione-revisione/README.md § 5.2, criteri 13–15 e 17).
 *
 * Account base (`test@example.com`). Un solo test, in sequenza, perché la regola è un dato salvato: parte dal
 * default (5/25, vendendo e comprando), la cambia in Strategia con «Salva i target», verifica cosa leggono
 * Bilanciamento (parte dalla regola, la pillola è una prova), Accumulo (resta sulla regola) e il Piano
 * (si apre su Versa). Dopo ogni test il documento delle impostazioni torna com'era, così le altre spec ritrovano la
 * pagina di partenza.
 *
 * RB1 (doc/ribilanciamento-2027/README.md § 9.1): i tre modi si chiamano «Riporta al target · Taglia il
 * sovrappeso · Solo versamenti»; il secondo test sceglie «Taglia il sovrappeso», scrive l'ordine minimo,
 * salva, ricarica e ritrova ordine minimo e frase.
 */

import { editRule } from './strategiaEdit';
import { remove, write } from './accumuloFixture';
import { test, expect, type Page } from '@playwright/test';

const SETTINGS_DOC =
  'http://127.0.0.1:8080/v1/projects/demo-net-worth/databases/(default)/documents/assetAllocationTargets/test-user-1';
const HEADERS = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
/** What «Salva i target» writes: the whole targets map with the rule, not the rule alone. */
const SAVED_FIELDS = ['targets', 'rebalanceRule', 'goalDrivenAllocationEnabled', 'autoCalculateEquityBonds'];
let savedBefore: Record<string, unknown> = {};
// A due review opens the Piano on «Revisione» whatever the rule says, and the account has never confirmed one: from
// the day a quarter's review falls due, «si apre su Versa» could only pass before the reviews were read. A review
// confirmed today (Italian calendar) covers the period that is due, on any day the suite runs.
const DONE_REVIEW = 'rebalanceReviews/e2e-regola-review';

// The seed keeps Azioni's sub-targets with the group switched off, and a save of the page drops the sub-targets of a
// group that is off: putting the rule back through the UI left the account without them, and the specs that run after
// this one (`allocation.spec.ts`: Per classe has no row to open, «80 + 20» has no 80) went red. The document itself
// is put back, field by field.
test.beforeAll(async () => {
  const res = await fetch(SETTINGS_DOC, { headers: HEADERS });
  expect(res.ok, `assetAllocationTargets: ${res.status}`).toBe(true);
  const { fields } = (await res.json()) as { fields: Record<string, unknown> };
  savedBefore = Object.fromEntries(SAVED_FIELDS.filter((name) => name in fields).map((name) => [name, fields[name]]));
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());
  await write(DONE_REVIEW, { userId: 'test-user-1', date, createdAt: new Date(), status: 'closed', orders: [] });
});

// The restore goes to the document, never through the page: a click in Strategia right after a load can land on the
// values of the persisted cache, before the saved ones arrive, and then there is nothing to save.
test.afterEach(async () => {
  // A masked field missing from the body is deleted: a rule that was not there goes away.
  const mask = SAVED_FIELDS.map((name) => `updateMask.fieldPaths=${name}`).join('&');
  const res = await fetch(`${SETTINGS_DOC}?${mask}`, { method: 'PATCH', headers: HEADERS, body: JSON.stringify({ fields: savedBefore }) });
  expect(res.ok, `restore: ${res.status}`).toBe(true);
});

test.afterAll(async () => {
  await remove(DONE_REVIEW);
});

async function openAllocazione(page: Page, tab?: string) {
  await page.goto(`/dashboard/allocation${tab ? `?tab=${tab}` : ''}`, { waitUntil: 'load' });
  if (!tab) await expect(page.getByRole('region', { name: "Verdetto sull'allocazione" })).toBeVisible({ timeout: 60_000 });
}

const bandGroup = (page: Page) => page.getByRole('radiogroup', { name: 'Soglia di ribilanciamento' });
const ruleBand = (page: Page) => page.getByRole('radiogroup', { name: 'Soglia della regola di ribilanciamento' });

test('la regola salvata in Strategia è dove Bilanciamento parte; la pillola di Bilanciamento è una prova', async ({ page }) => {
  // 13 · senza regola salvata: 5/25, e la riga lo dice.
  await openAllocazione(page);
  await expect(bandGroup(page).getByRole('radio', { checked: true })).toHaveText('5/25');
  await expect(page.getByText('La tua regola ·')).toBeVisible();

  // 14 · una prova di sessione: ±2 → «Prova · la tua regola è 5/25».
  await bandGroup(page).getByRole('radio', { name: '±2%', exact: true }).click();
  await expect(page.getByText('Prova · la tua regola è 5/25 ·')).toBeVisible();

  // La riga porta alla regola in Strategia.
  await page.getByRole('link', { name: 'cambiala in Strategia' }).click();
  await editRule(page);
  await expect(ruleBand(page)).toBeVisible({ timeout: 60_000 });
  expect(page.url()).toContain('tab=strategia');

  // 17 · la regola non si salva da sola: il pallino/la barra la porta con «Salva i target».
  await ruleBand(page).getByRole('radio', { name: '±5%', exact: true }).click();
  await page.getByRole('radiogroup', { name: 'Come ribilanci' }).getByRole('radio', { name: 'Solo versamenti', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Target non salvati' })).toBeVisible();
  await page.getByRole('button', { name: 'Salva i target' }).click();
  await expect(page.getByText('Target salvati').first()).toBeVisible({ timeout: 30_000 });

  // Una nuova visita parte da ±5% (14) e il Piano si apre su Versa (15).
  await openAllocazione(page);
  await expect(bandGroup(page).getByRole('radio', { checked: true })).toHaveText('±5%');
  await expect(page.getByText('La tua regola ·')).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: 'Tipo di piano' }).getByRole('radio', { checked: true })).toHaveText('Versa');

  // Una prova diversa non tocca la regola: ±2 nel tile, la riga dice ±5%.
  await bandGroup(page).getByRole('radio', { name: '±2%', exact: true }).click();
  await expect(page.getByText('Prova · la tua regola è ±5% ·')).toBeVisible();

  // Strategia mostra la regola salvata, con la sua lettura.
  await openAllocazione(page, 'strategia');
  await expect(page.getByText('qualunque sia il suo target').first().or(page.getByText('si sposta di più di').first())).toBeVisible({ timeout: 60_000 });
  await editRule(page);
  await expect(ruleBand(page).getByRole('radio', { checked: true })).toHaveText('±5%');
  await expect(page.getByText('qualunque sia il suo target').first()).toBeVisible();
});

test('«Taglia il sovrappeso» salva l\'ordine minimo e lo ritrova dopo il ricaricamento (RB1)', async ({ page }) => {
  await openAllocazione(page, 'strategia');
  await editRule(page);
  await expect(ruleBand(page)).toBeVisible({ timeout: 60_000 });
  await page.getByRole('radiogroup', { name: 'Come ribilanci' }).getByRole('radio', { name: 'Taglia il sovrappeso', exact: true }).click();
  // La frase e l'esempio del modo sotto la pillola (D-RB7); l'ordine minimo parte da 1.000 €.
  await expect(page.getByText('fino a metà banda').first()).toBeVisible();
  await expect(page.getByText(/^Esempio: /).first()).toBeVisible();
  const minSale = page.getByLabel('Ordine minimo');
  await expect(minSale).toHaveValue('1.000');
  await minSale.fill('1500');
  await page.getByRole('button', { name: 'Salva i target' }).click();
  await expect(page.getByText('Target salvati').first()).toBeVisible({ timeout: 30_000 });

  await page.reload({ waitUntil: 'load' });
  await editRule(page);
  await expect(page.getByRole('radiogroup', { name: 'Come ribilanci' }).getByRole('radio', { checked: true })).toHaveText('Taglia il sovrappeso', { timeout: 60_000 });
  await expect(page.getByLabel('Ordine minimo')).toHaveValue('1.500');
  await expect(page.getByText(/ordini da almeno 1\.500/).first()).toBeVisible();

  // Con questo modo il Piano di Bilanciamento si apre su Versa (D-RB11).
  await openAllocazione(page);
  await expect(page.getByRole('radiogroup', { name: 'Tipo di piano' }).getByRole('radio', { checked: true })).toHaveText('Versa');
});
