/**
 * Cashflow › Tracciamento — «Impegni da pagare» (doc/impegni-da-pagare/README.md §§ 5.2, 6, § 10.1), at 1440.
 *
 * What only a browser and the database can prove: that a future expense saved from the form reaches the tile and
 * the verdict through the window «Da controllare» already reads, that a row opens its expense, that «Mostra le
 * altre» shows the rest, and that a row deleted by the app leaves the tile. The rules and the words belong to
 * Vitest (`commitments.test.ts`).
 *
 * Runs on the base seed (`test@example.com`), which carries no future expense. Every row is written relative to
 * today and removed in `afterEach`. Invented decoy names.
 */
import { test, expect, type Page } from '@playwright/test';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';

const UID = 'test-user-1';
const DECOY = 'Ornitorinco impegno';

async function admin() {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const app = getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT });
  return getFirestore(app);
}

/** The Italian calendar day `offset` days from today, as YYYY-MM-DD. */
function italyDay(offset = 0): string {
  const base = new Date(Date.now() + offset * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(base);
}

async function cleanup() {
  const db = await admin();
  const rows = await db.collection('expenses').where('userId', '==', UID).get();
  await Promise.all(rows.docs.filter((d) => String(d.data().notes ?? '').startsWith(DECOY)).map((d) => d.ref.delete()));
}

async function openTracciamento(page: Page) {
  await page.goto('/dashboard/cashflow', { waitUntil: 'load' });
  await page.getByRole('region', { name: 'Movimenti' }).waitFor({ timeout: 60_000 });
}

test.beforeEach(cleanup);
test.afterEach(cleanup);

test('a future expense saved from the form is promised, opens from its row, and leaves once deleted', async ({ page }) => {
  // Forty days out: always a later month, so the verdict counts it.
  const day = italyDay(40);
  await openTracciamento(page);
  const tile = page.getByRole('region', { name: 'Impegni da pagare' });
  const verdict = page.getByRole('region', { name: 'Verdetto del periodo' });
  await expect(tile).toHaveCount(0);
  await expect(verdict).not.toContainText('da pagare più avanti');

  await page.getByRole('button', { name: 'Nuova Spesa' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: /^Spesa variabile/ }).click();
  await dialog.locator('#amount').fill('300');
  await dialog.locator('#date').fill(day);
  await dialog.locator('#categoryId').click();
  await dialog.getByRole('button', { name: 'Alimentari', exact: true }).click();
  await dialog.locator('#notes').fill(DECOY);
  await dialog.getByRole('button', { name: 'Crea voce' }).click();
  await expect(dialog).toBeHidden();

  await expect(tile).toBeVisible();
  await expect(tile).toContainText('1 voce');
  await expect(tile).toContainText(/Hai promesso 300\s*€ ad? /);
  await expect(verdict).toContainText(/Hai anche 300\s*€ da pagare più avanti\./);
  // The row of its own sits above Movimenti, as wide as it.
  const boxes = [await tile.boundingBox(), await page.getByRole('region', { name: 'Movimenti' }).boundingBox()];
  expect(boxes[0]!.y + boxes[0]!.height).toBeLessThan(boxes[1]!.y);
  expect(Math.round(boxes[0]!.width)).toBe(Math.round(boxes[1]!.width));

  await tile.getByRole('button', { name: new RegExp(DECOY) }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('#notes')).toHaveValue(DECOY);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // Deleted BY THE APP, from the year that holds the row.
  const year = Number(day.slice(0, 4));
  const thisYear = Number(italyDay().slice(0, 4));
  await page.getByRole('combobox', { name: /Periodo selezionato/ }).filter({ visible: true }).first().click();
  if (year > thisYear) await page.getByRole('button', { name: 'Anno successivo' }).filter({ visible: true }).first().click();
  await page.getByRole('button', { name: `Tutto il ${year}`, exact: true }).filter({ visible: true }).first().click();
  const movimenti = page.getByRole('region', { name: 'Movimenti' });
  await movimenti.getByRole('button', { name: new RegExp(DECOY) }).filter({ visible: true }).first().click();
  await dialog.getByRole('button', { name: /^Elimina / }).click();
  await dialog.getByRole('button', { name: /^Premi di nuovo per eliminare / }).click();
  await expect(movimenti.getByRole('button', { name: new RegExp(DECOY) })).toHaveCount(0);

  await openTracciamento(page);
  await expect(verdict).toBeVisible();
  await expect(tile).toHaveCount(0);
});

test('past five rows the rest comes on request; a past or future month has no tile', async ({ page }) => {
  const db = await admin();
  for (let i = 1; i <= 8; i += 1) {
    await db.collection('expenses').add({
      userId: UID, type: 'variable', categoryId: 'seed-cat-home', categoryName: 'Casa', amount: -10 * i, currency: 'EUR',
      date: new Date(`${italyDay(40 + i)}T12:00:00+01:00`), notes: `${DECOY} ${i}`, createdAt: new Date(), updatedAt: new Date(),
    });
  }
  await openTracciamento(page);
  const tile = page.getByRole('region', { name: 'Impegni da pagare' });
  await expect(tile).toContainText('8 voci');
  await expect(tile.locator('[data-commitment-id]')).toHaveCount(5);
  await tile.getByRole('button', { name: 'Mostra le altre 3' }).click();
  await expect(tile.locator('[data-commitment-id]')).toHaveCount(8);

  // The running year contains today: the tile stays, the verdict's clause belongs to the running month alone.
  const thisYear = Number(italyDay().slice(0, 4));
  const verdict = page.getByRole('region', { name: 'Verdetto del periodo' });
  await expect(verdict).toContainText('da pagare più avanti');
  await page.getByRole('combobox', { name: /Periodo selezionato/ }).filter({ visible: true }).first().click();
  await page.getByRole('button', { name: `Tutto il ${thisYear}`, exact: true }).filter({ visible: true }).first().click();
  await expect(page.getByRole('combobox', { name: `Periodo selezionato: ${thisYear}` }).filter({ visible: true }).first()).toBeVisible();
  await expect(tile).toBeVisible();
  await expect(verdict).not.toContainText('da pagare più avanti');

  // A period that does not contain today: last year, whole.
  const lastYear = thisYear - 1;
  await page.getByRole('combobox', { name: /Periodo selezionato/ }).filter({ visible: true }).first().click();
  await page.locator('#period-picker-from').filter({ visible: true }).first().fill(`01/01/${lastYear}`);
  await page.locator('#period-picker-to').filter({ visible: true }).first().fill(`31/12/${lastYear}`);
  await page.getByRole('button', { name: 'Applica', exact: true }).filter({ visible: true }).first().click();
  await expect(page.getByRole('combobox', { name: `Periodo selezionato: ${lastYear}` }).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'Movimenti' })).toBeVisible();
  await expect(tile).toHaveCount(0);
});

/**
 * IM2 (§§ 5.3–5.5, § 10.2): what only the form and the database can prove — that «Non so il giorno» writes
 * the months with no account and moves no balance, that no technical date reaches the screen, and that
 * «So il giorno» takes the money and drops the field.
 */
test('an expense with no day names its month, moves no account, and takes one when the day comes', async ({ page }) => {
  const db = await admin();
  const account = () => db.collection('assets').where('userId', '==', UID).where('name', '==', 'Conto Corrente').get();
  const balance = async () => (await account()).docs[0].data().quantity as number;
  const saved = async () => (await db.collection('expenses').where('userId', '==', UID).where('notes', '==', DECOY).get()).docs[0]?.data();
  const before = await balance();

  await openTracciamento(page);
  const tile = page.getByRole('region', { name: 'Impegni da pagare' });
  await page.getByRole('button', { name: 'Nuova Spesa' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: /^Spesa variabile/ }).click();
  await dialog.locator('#amount').fill('300');
  await dialog.locator('#categoryId').click();
  await dialog.getByRole('button', { name: 'Alimentari', exact: true }).click();
  await dialog.locator('#notes').fill(DECOY);
  await dialog.getByRole('button', { name: 'Non so il giorno' }).click();
  await expect(dialog.locator('#date')).toHaveCount(0);
  await expect(dialog.locator('#linkedCashAssetId')).toHaveCount(0);
  await expect(dialog).toContainText('Il conto lo scegli quando sai il giorno.');
  await dialog.getByRole('button', { name: 'Crea voce' }).click();
  await expect(dialog).toBeHidden();

  // «Da» and «Entro» open on next month, both.
  const [year, month] = italyDay().split('-').map(Number);
  const next = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 7);
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).toISOString().slice(0, 10);
  await expect.poll(async () => (await saved())?.expectedFrom).toBe(next);
  const written = await saved();
  expect(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(written.date.toDate())).toBe(lastDay);
  expect(written.linkedCashAssetId).toBeUndefined();
  expect(written.balancePending).toBeUndefined();
  expect(await balance()).toBe(before);

  const row = tile.getByRole('button', { name: new RegExp(DECOY) });
  await expect(row).toBeVisible();
  const technical = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${lastDay}T12:00:00Z`));
  await expect(tile).not.toContainText(technical);

  // The day arrives: today, from the account.
  await row.click();
  await dialog.getByRole('button', { name: 'So il giorno' }).click();
  await dialog.locator('#linkedCashAssetId').click();
  await page.getByRole('option', { name: /Conto Corrente/ }).click();
  await dialog.getByRole('button', { name: 'Salva modifiche' }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await saved())?.expectedFrom).toBeUndefined();
  await expect.poll(balance).toBe(before - 300);
  await expect(tile).toHaveCount(0);

  // And back: with no day again, the money goes back to the account.
  await page.getByRole('region', { name: 'Movimenti' }).getByRole('button', { name: new RegExp(DECOY) }).first().click();
  await page.getByRole('button', { name: `Modifica ${DECOY}` }).click();
  await dialog.getByRole('button', { name: 'Non so il giorno' }).click();
  await dialog.getByRole('button', { name: 'Salva modifiche' }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await saved())?.expectedFrom).toBeDefined();
  await expect.poll(balance).toBe(before);
});

/** An edit is computed from the row as the form opened it: one that changed meanwhile is refused, not applied. */
test('a save over a row that changed while the form was open is refused and moves no money', async ({ page }) => {
  const db = await admin();
  const account = async () => (await db.collection('assets').where('userId', '==', UID).where('name', '==', 'Conto Corrente').get()).docs[0];
  const before = (await account()).data().quantity as number;
  const ref = await db.collection('expenses').add({
    userId: UID, type: 'variable', categoryId: 'seed-cat-home', categoryName: 'Casa', amount: -300, currency: 'EUR',
    date: new Date(`${italyDay(40)}T12:00:00+01:00`), notes: DECOY, createdAt: new Date(), updatedAt: new Date(),
  });

  await openTracciamento(page);
  const tile = page.getByRole('region', { name: 'Impegni da pagare' });
  await tile.getByRole('button', { name: new RegExp(DECOY) }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('#notes')).toHaveValue(DECOY);
  // Another tab changes the amount.
  await ref.update({ amount: -320 });
  await dialog.locator('#date').fill(italyDay());
  await dialog.locator('#linkedCashAssetId').click();
  await page.getByRole('option', { name: /Conto Corrente/ }).click();
  await dialog.getByRole('button', { name: 'Salva modifiche' }).click();

  await expect(dialog).toContainText('Questa voce è cambiata mentre la modificavi');
  expect((await account()).data().quantity).toBe(before);
  expect((await ref.get()).data()!.amount).toBe(-320);
});
