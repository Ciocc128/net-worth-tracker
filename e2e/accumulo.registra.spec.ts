/**
 * «Registra», «Conferma» and «Scollega» on the open installment, in two windows of the same person
 * (doc/accumulo-semplice/README.md § 5.4, § 12): the trade, the line and the balance change together or not at all.
 * Every figure is read back from the emulator. Base seed account; what a case writes is put back after it.
 */
import { test, expect, type Page } from '@playwright/test';
import { MONTH_TILE, removeAccumuloFixture, seedAccumuloFixture } from './accumuloFixture';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';

const UID = 'test-user-1';
const PLAN_ID = 'e2e-accumulo-plan';
/** The fixture's two instruments, emptied: one share of each at 100 € is this month's installment. */
const ASSET_IDS = ['e2e-pac-1', 'e2e-pac-2'];
const TRADE_ID = 'e2e-accumulo-trade';

async function admin() {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  return getFirestore(getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT }));
}
const doc = async (collection: string, id: string) => (await admin()).collection(collection).doc(id);
const stored = async (collection: string, id: string) => (await (await doc(collection, id)).get()).data();
const trades = async () => (await (await admin()).collection('assetTransactions').where('assetId', 'in', ASSET_IDS).get()).docs;
const balance = async () => (await stored('assets', 'seed-cash'))!.quantity as number;
/** The first instrument's line in the open installment, the third. */
const line = async () =>
  (await stored('accumulationPlans', PLAN_ID))!.installments[2].lines.find((l: { assetId: string }) => l.assetId === ASSET_IDS[0]) as Record<string, unknown>;

const tile = (page: Page) => page.getByRole('region', { name: MONTH_TILE });
const row = (page: Page) => tile(page).getByRole('listitem').filter({ hasText: 'PAC1' });

async function open(page: Page) {
  await page.goto('/dashboard/allocation?tab=accumulo', { waitUntil: 'load' });
  await expect(row(page)).toBeVisible({ timeout: 90_000 });
}
async function openRegister(page: Page) {
  await open(page);
  await row(page).getByRole('button', { name: 'Registra', exact: true }).click();
  await expect(page.getByRole('dialog').getByLabel('Quantità')).toHaveValue('1');
}
/** The window proposes the share; the price paid is the reader's to type. */
async function save(page: Page) {
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/^Prezzo per unità/).pressSequentially('100');
  await dialog.getByRole('button', { name: 'Registra operazione' }).click();
}

test.describe('la rata registrata in un solo passaggio', () => {
  let cashBefore: Record<string, unknown>;
  // The base account's ledger is opened by whichever spec visits Patrimonio first.
  let plantedMeta = false;
  /** The quantities a case empties, put back after it. */
  const emptied = new Map<string, number>();
  test.beforeEach(async () => {
    cashBefore = (await stored('assets', 'seed-cash'))!;
    await seedAccumuloFixture({ purchases: 2 });
    const meta = await doc('assetTransactionsMeta', UID);
    plantedMeta = !(await meta.get()).exists;
    if (plantedMeta) await meta.set({ userId: UID, baselineDate: new Date(2026, 0, 1) });
    for (const id of ASSET_IDS) await (await doc('assets', id)).set({ quantity: 0, averageCost: null }, { merge: true });
  });
  test.afterEach(async () => {
    for (const [id, quantity] of emptied) await (await doc('assets', id)).set({ quantity }, { merge: true });
    emptied.clear();
    await Promise.all((await trades()).map((trade) => trade.ref.delete()));
    await removeAccumuloFixture();
    if (plantedMeta) await (await doc('assetTransactionsMeta', UID)).delete();
    await (await doc('assets', 'seed-cash')).set(cashBefore);
  });

  test('due schede registrano la stessa riga: una operazione, una quota, un addebito; la seconda è rifiutata', async ({ page, context }) => {
    test.slow();
    const second = await context.newPage();
    await openRegister(page);
    await openRegister(second);
    const before = await balance();

    await save(page);
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 });
    await save(second);
    await expect(second.getByRole('dialog')).toContainText('Il piano è cambiato, ricarica la pagina.', { timeout: 30_000 });

    expect(await trades()).toHaveLength(1);
    expect((await stored('assets', ASSET_IDS[0]))!.quantity).toBe(1);
    expect(await balance()).toBe(before - 100);
    expect(await line()).toMatchObject({ status: 'executed', executedQuantity: 1, executedAmountEur: 100, transactionIds: [(await trades())[0].id] });

    // The first window goes on from the new version: the second line is registered without a reload.
    await expect(row(page)).toContainText('Eseguita', { timeout: 30_000 });
    await tile(page).getByRole('listitem').filter({ hasText: 'PAC2' }).getByRole('button', { name: 'Registra', exact: true }).click();
    await save(page);
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 });
    expect(await trades()).toHaveLength(2);
    // The installment is closed: its measurement follows, taken after the closing on the portfolio that has both purchases.
    const closed = async () => (await stored('accumulationPlans', PLAN_ID))!.installments[2];
    await expect.poll(async () => !!(await closed()).measurement, { timeout: 30_000 }).toBe(true);
    const { measurement, confirmedAt } = await closed();
    expect(measurement.measuredAt.toMillis()).toBeGreaterThanOrEqual(confirmedAt.toMillis());
  });

  test('un acquisto già in Movimenti: rifiutato se cambia prima della conferma, poi confermato e scollegato', async ({ page }) => {
    test.slow();
    const now = new Date();
    const writeTrade = async (price: number) =>
      (await doc('assetTransactions', TRADE_ID)).set({
        userId: UID, assetId: ASSET_IDS[0], type: 'buy', date: now, quantity: 1, pricePerUnit: price, priceEur: price, currency: 'EUR', createdAt: now, updatedAt: now,
      });
    await writeTrade(100);
    await (await doc('assets', ASSET_IDS[0])).set({ quantity: 1 }, { merge: true });
    await open(page);
    await expect(row(page)).toContainText('Da confermare', { timeout: 30_000 });

    await writeTrade(80);
    await row(page).getByRole('button', { name: 'Conferma' }).click();
    await expect(page.getByText('L’operazione è cambiata, ricarica la pagina.').first()).toBeVisible({ timeout: 30_000 });
    expect((await line()).status).toBe('planned');

    await page.reload();
    // A reload paints the ledger kept in the browser and rereads it behind: a click in that moment still sends 100 €,
    // and is refused again. The next one goes through.
    await expect(async () => {
      if ((await line()).status === 'planned') await row(page).getByRole('button', { name: 'Conferma' }).click({ timeout: 10_000 });
      await expect.poll(line, { timeout: 5_000 }).toMatchObject({ status: 'executed' });
    }).toPass({ timeout: 90_000 });
    expect(await line()).toMatchObject({ status: 'executed', executedAmountEur: 80, transactionIds: [TRADE_ID] });
    expect((await stored('assetTransactions', TRADE_ID))!.planRef).toMatchObject({ planId: PLAN_ID, index: 3 });
    expect(await trades()).toHaveLength(1);

    await row(page).getByRole('button', { name: 'Scollega' }).click({ timeout: 30_000 });
    await expect.poll(async () => (await line()).status, { timeout: 30_000 }).toBe('planned');
    expect((await stored('assetTransactions', TRADE_ID))!.planRef).toBeUndefined();
  });

  test('una riga saltata dal Calendario si riapre; un’operazione collegata e poi modificata si scollega', async ({ page }) => {
    test.slow();
    await open(page);
    await tile(page).getByRole('button', { name: 'Calendario' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { expanded: false }).nth(2).click();
    const planned = dialog.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Salta' }) }).last();
    await expect(planned).toBeVisible({ timeout: 30_000 });
    await dialog.getByRole('button', { name: 'Salta' }).first().click();
    await expect.poll(async () => (await line()).status, { timeout: 30_000 }).toBe('skipped');
    await dialog.getByRole('button', { name: 'Annulla salto' }).click({ timeout: 30_000 });
    await expect.poll(async () => (await line()).status, { timeout: 30_000 }).toBe('planned');

    const now = new Date();
    const planRef = { planId: PLAN_ID, kind: 'installment', index: 3, positionId: (await line()).positionId };
    await (await doc('assetTransactions', TRADE_ID)).set({
      userId: UID, assetId: ASSET_IDS[0], type: 'buy', date: now, quantity: 1, pricePerUnit: 200, priceEur: 200, currency: 'EUR', planRef, createdAt: now, updatedAt: now,
    });
    const plan = await doc('accumulationPlans', PLAN_ID);
    const { installments } = (await plan.get()).data()!;
    const linked = installments[2].lines.find((l: { assetId: string }) => l.assetId === ASSET_IDS[0]);
    Object.assign(linked, { status: 'executed', transactionIds: [TRADE_ID], executedQuantity: 1, executedAmountEur: 100 });
    await plan.update({ installments });
    await open(page);
    await expect(row(page)).toContainText('Collegamento perso', { timeout: 30_000 });
    await row(page).getByRole('button', { name: 'Scollega' }).click();
    await expect.poll(async () => (await line()).status, { timeout: 30_000 }).toBe('planned');
  });

  test('gli arretrati: il titolo dice se è da vendere o da comprare, e solo lì il menu «⋯» offre «Segna eseguita» e «Salta»', async ({ page }) => {
    const plan = await doc('accumulationPlans', PLAN_ID);
    const { installments } = (await plan.get()).data()!;
    await plan.update({
      installments: installments.map((i: { lines: object[] }, n: number) => (n === 1 ? { ...i, lines: i.lines.map((l, k) => (k === 0 ? { ...l, status: 'planned' } : l)) } : i)),
      disposals: [{ assetId: ASSET_IDS[1], estimatedProceedsEur: 100, quantity: 1, status: 'planned', monthIndex: 1 }],
    });
    await page.goto('/dashboard/allocation?tab=accumulo', { waitUntil: 'load' });
    await expect(tile(page).getByText('Da vendere, in ritardo', { exact: true })).toBeVisible({ timeout: 90_000 });
    await expect(tile(page).getByText('Da comprare, in ritardo', { exact: true })).toBeVisible();
    // The sale, then the purchase; the two purchases of the month have no menu.
    const menus = tile(page).getByRole('button', { name: /^Altre azioni su / });
    await expect(menus).toHaveCount(2);
    await expect(tile(page).getByRole('listitem').first()).toContainText('PAC2');
    await menus.first().click();
    await expect(page.getByRole('menuitem', { name: 'Segna eseguita' })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Salta' }).click();
    await expect.poll(async () => (await stored('accumulationPlans', PLAN_ID))!.disposals[0].status, { timeout: 30_000 }).toBe('skipped');
    await expect(menus).toHaveCount(1);
  });

  test('una vendita di un mese passato già in Movimenti è da confermare, non «Da vendere, in ritardo»', async ({ page }) => {
    const now = new Date();
    await (await doc('assetTransactions', TRADE_ID)).set({
      userId: UID, assetId: ASSET_IDS[1], type: 'sell', date: now, quantity: 1, pricePerUnit: 100, priceEur: 100, currency: 'EUR', createdAt: now, updatedAt: now,
    });
    await (await doc('accumulationPlans', PLAN_ID)).update({ disposals: [{ assetId: ASSET_IDS[1], estimatedProceedsEur: 100, quantity: 1, status: 'planned', monthIndex: 1 }] });
    await page.goto('/dashboard/allocation?tab=accumulo', { waitUntil: 'load' });
    const title = tile(page).locator('p').filter({ hasText: /^Da confermare$/ });
    await expect(title).toBeVisible({ timeout: 90_000 });
    await expect(title.locator('xpath=..').getByRole('listitem')).toHaveCount(1);
    await expect(title.locator('xpath=..').getByRole('button', { name: /^Conferma/ })).toBeVisible();
    await expect(tile(page).getByText(/^Da vendere/)).toHaveCount(0);
  });

  test('piano finito: una vendita collegata e poi modificata si scollega dalla tessera', async ({ page }) => {
    const now = new Date();
    const plan = await doc('accumulationPlans', PLAN_ID);
    const { installments } = (await plan.get()).data()!;
    const planRef = { planId: PLAN_ID, kind: 'disposal', assetId: ASSET_IDS[0] };
    // Sold 1 × 100 €, then changed to 2 × 50 €: the same money, not the same sale.
    await (await doc('assetTransactions', TRADE_ID)).set({
      userId: UID, assetId: ASSET_IDS[0], type: 'sell', date: now, quantity: 2, pricePerUnit: 50, priceEur: 50, currency: 'EUR', planRef, createdAt: now, updatedAt: now,
    });
    const month = (offset: number) => new Date(Date.UTC(now.getFullYear(), now.getMonth() - 13 + offset, 1)).toISOString().slice(0, 7);
    await plan.update({
      startMonth: month(0),
      installments: installments.map((i: { lines: object[] }, n: number) => ({ ...i, month: month(n), lines: i.lines.map((l) => ({ ...l, status: 'executed' })) })),
      disposals: [{ assetId: ASSET_IDS[0], estimatedProceedsEur: 100, status: 'executed', transactionIds: [TRADE_ID], executedQuantity: 1, executedAmountEur: 100 }],
    });
    await page.goto('/dashboard/allocation?tab=accumulo', { waitUntil: 'load' });
    const done = page.getByRole('region', { name: 'Piano concluso' });
    await expect(done).toContainText('Da ricollegare', { timeout: 90_000 });
    await page.screenshot({ path: 'test-results/piano-concluso.png' });
    await done.getByRole('button', { name: 'Scollega' }).click();
    await expect.poll(async () => (await stored('accumulationPlans', PLAN_ID))!.disposals[0].status, { timeout: 30_000 }).toBe('planned');
  });

  test('«Cambia il piano» con una vendita da confermare: «Oggi» la conta una volta, e la revisione si salva', async ({ page }) => {
    test.slow();
    const now = new Date();
    // A revision wants every held instrument in the plan: here only the fixture's two are held.
    for (const id of ['seed-vwce', 'seed-aapl', 'seed-btp', 'seed-btc', 'seed-pension-legacy', 'seed-home']) {
      emptied.set(id, (await stored('assets', id))!.quantity);
      await (await doc('assets', id)).set({ quantity: 0 }, { merge: true });
    }
    // 800 € and 800 € after selling two shares of the first, already in Movimenti and still to be confirmed.
    for (const id of ASSET_IDS) await (await doc('assets', id)).set({ quantity: 8 }, { merge: true });
    await (await doc('assetTransactions', TRADE_ID)).set({
      userId: UID, assetId: ASSET_IDS[0], type: 'sell', date: now, quantity: 2, pricePerUnit: 100, priceEur: 100, currency: 'EUR', createdAt: now, updatedAt: now,
    });
    const plan = await doc('accumulationPlans', PLAN_ID);
    await plan.update({ disposals: [{ assetId: ASSET_IDS[0], quantity: 2, estimatedProceedsEur: 200, status: 'planned' }] });
    const before = (await plan.get()).data()!;

    await page.goto('/dashboard/allocation?tab=accumulo', { waitUntil: 'load' });
    await expect(row(page).filter({ hasText: 'Da confermare' })).toHaveCount(1, { timeout: 90_000 });
    await tile(page).getByRole('button', { name: 'Cambia il piano' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('cell', { name: '50,0%' }).first()).toBeVisible();
    await expect(dialog.getByText('42,9%')).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Salva il piano' })).toBeEnabled();
    await page.screenshot({ path: 'test-results/cambia-il-piano.png' });
    await dialog.getByRole('button', { name: 'Salva il piano' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 });

    const after = (await plan.get()).data()!;
    expect(after.revisions).toHaveLength((before.revisions?.length ?? 0) + 1);
    expect(after.revision).toBe((before.revision ?? 0) + 1);
    // What was already bought is untouched, and the calendar still ends in the twelfth month.
    expect(after.installments.slice(0, 2).map((i: { lines: unknown }) => i.lines)).toEqual(before.installments.slice(0, 2).map((i: { lines: unknown }) => i.lines));
    expect(after.installments).toHaveLength(12);
  });
});
