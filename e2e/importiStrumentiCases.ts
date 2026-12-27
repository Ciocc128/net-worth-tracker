/**
 * The typed figures of VI2 (doc/specs/virgola-importi.md § 6.2–6.3): trades, instruments, accounts, dividends and
 * snapshots, the same cases in an Italian browser (`importi.strumenti.it.spec.ts`) and in an English one
 * (`importi.strumenti.en.spec.ts`), where «12,5» units at «80,40» used to be 125 at 8040.
 *
 * Real keys and the real clipboard, never `fill`; every figure is read back from the emulator, not from the page.
 * Base seed account; the instrument, the account and the payment are planted for each case and removed.
 */
import { test, expect, type Browser, type Locator, type Page } from '@playwright/test';
import { STORAGE_STATE } from '../playwright.config';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';

const UID = 'test-user-1';
const ETF_ID = 'e2e-importi-upupa';
const ETF_NAME = 'Upupa ETF';
const ACCOUNT_ID = 'e2e-importi-averla';
const ACCOUNT_NAME = 'Averla Conto';
const NEW_ACCOUNT_NAME = 'Balestruccio Conto';
const TRADE_ID = 'e2e-importi-trade';
const DIVIDEND_ID = 'e2e-importi-dividend';
const SNAPSHOT_ID = `${UID}-2019-3`;

async function admin() {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const app = getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT });
  return getFirestore(app);
}

async function paste(page: Page, field: Locator, text: string) {
  await page.evaluate((copied) => navigator.clipboard.writeText(copied), text);
  await field.focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+v');
}

async function type(page: Page, field: Locator, text: string) {
  await field.focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  await page.keyboard.type(text);
}

const stored = async (collection: string, id: string) => (await (await admin()).collection(collection).doc(id).get()).data();
const trades = async () => {
  const found = await (await admin()).collection('assetTransactions').where('userId', '==', UID).where('assetId', '==', ETF_ID).get();
  return found.docs;
};
const newTrades = async () => (await trades()).filter((doc) => doc.id !== TRADE_ID).map((doc) => doc.data());

/** The instrument with its one trade; the figures of a case go over these. */
async function plantHolding(over: { quantity?: number; price?: number; trade?: Record<string, unknown> } = {}) {
  const { quantity = 15, price = 50, trade = {} } = over;
  const db = await admin();
  const now = new Date();
  await db.collection('assets').doc(ETF_ID).set({
    userId: UID, ticker: 'UPUPA', name: ETF_NAME, type: 'etf', assetClass: 'equity', currency: 'EUR', quantity, averageCost: price,
    averageCostEur: price, currentPrice: 80, isLiquid: true, autoUpdatePrice: false, createdAt: now, updatedAt: now, lastPriceUpdate: now,
  });
  await db.collection('assetTransactions').doc(TRADE_ID).set({
    userId: UID, assetId: ETF_ID, type: 'buy', date: new Date('2026-01-02T00:00:00Z'), quantity, pricePerUnit: price, priceEur: price,
    createdAt: now, updatedAt: now, ...trade,
  });
}

async function plantAccount(quantity: number) {
  const now = new Date();
  await (await admin()).collection('assets').doc(ACCOUNT_ID).set({
    userId: UID, ticker: '', name: ACCOUNT_NAME, type: 'cash', assetClass: 'cash', currency: 'EUR', quantity, currentPrice: 1,
    isLiquid: true, autoUpdatePrice: false, createdAt: now, updatedAt: now, lastPriceUpdate: now,
  });
}

async function clear() {
  const db = await admin();
  for (const doc of await trades()) await doc.ref.delete();
  for (const id of [ETF_ID, ACCOUNT_ID]) await db.collection('assets').doc(id).delete();
  const created = await db.collection('assets').where('userId', '==', UID).where('name', '==', NEW_ACCOUNT_NAME).get();
  for (const doc of created.docs) await doc.ref.delete();
  await db.collection('dividends').doc(DIVIDEND_ID).delete();
  await db.recursiveDelete(db.collection('monthly-snapshots').doc(SNAPSHOT_ID));
}

const row = (page: Page) => page.getByRole('row').filter({ hasText: ETF_NAME });

async function openPatrimonio(page: Page) {
  await page.goto('/dashboard/assets', { waitUntil: 'load' });
  await expect(row(page)).toBeVisible({ timeout: 90_000 });
}

async function openNewTrade(page: Page, kind: 'Compra' | 'Vendi' = 'Compra') {
  await openPatrimonio(page);
  await row(page).getByRole('button', { name: /^Registra operazione su / }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: kind }).click();
  return dialog;
}

async function openTrade(page: Page) {
  await openPatrimonio(page);
  await page.getByRole('button', { name: `Altre azioni su ${ETF_NAME}` }).click();
  await page.getByRole('menuitem', { name: 'Movimenti' }).click();
  await page.getByRole('button', { name: 'Modifica operazione' }).first().click();
  const dialog = page.getByRole('dialog').filter({ has: page.locator('#trade-quantity') });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function openAccount(page: Page) {
  await page.goto('/dashboard/assets', { waitUntil: 'load' });
  const account = page.getByRole('button', { name: new RegExp(ACCOUNT_NAME) }).first();
  // On a phone the accounts are in the closed rest of the page.
  const rest = page.getByRole('button', { name: 'Apri tutte' });
  await expect(account.or(rest).first()).toBeVisible({ timeout: 90_000 });
  if (!(await account.isVisible())) await rest.click();
  await account.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Modifica', exact: true }).click();
  const dialog = page.getByRole('dialog').filter({ has: page.locator('#quantity') });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** «Aggiungi asset» on the given type; `changeType` goes back to the cards and takes another. */
async function openNewAsset(page: Page, kind: string) {
  await page.goto('/dashboard/assets', { waitUntil: 'load' });
  await page.getByRole('button', { name: 'Aggiungi asset' }).first().click({ timeout: 90_000 });
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: new RegExp(`^${kind}`) }).click();
  return dialog;
}
async function changeType(dialog: Locator, kind: string) {
  await dialog.getByRole('button', { name: 'Cambia tipo' }).click();
  await dialog.getByRole('radio', { name: new RegExp(`^${kind}`) }).click();
}

const register = (dialog: Locator) => dialog.getByRole('button', { name: 'Registra operazione', exact: true });
const saveTrade = (dialog: Locator) => dialog.getByRole('button', { name: 'Salva modifiche', exact: true });

export function defineImportiStrumentiCases(language: string) {
  let removeMeta = async () => {};

  test.describe.configure({ mode: 'default' });

  test.beforeAll(async () => {
    // With no meta Patrimonio runs its one-shot migration, which would write a baseline of its own mid-test.
    const meta = (await admin()).collection('assetTransactionsMeta').doc(UID);
    if ((await meta.get()).exists) return;
    const now = new Date();
    await meta.set({ userId: UID, migratedAt: now, baselineDate: new Date('2025-01-01T00:00:00Z'), migratedAssetCount: 0, averageCostEurBackfilledAt: now, createdAt: now, updatedAt: now });
    removeMeta = async () => void (await meta.delete());
  });

  test.beforeEach(async ({ context }) => {
    test.setTimeout(180_000);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await clear();
  });

  test.afterEach(clear);
  test.afterAll(async () => removeMeta());

  test('a purchase written with commas is saved as written (6.2.1), and one pasted with the dot and «€» (6.3.1)', async ({ page }) => {
    await plantHolding();
    await plantAccount(5000);
    let dialog = await openNewTrade(page);
    await type(page, dialog.locator('#trade-quantity'), '12,5');
    await type(page, dialog.locator('#trade-price'), '80,40');
    await type(page, dialog.locator('#trade-fees'), '1,50');
    await dialog.getByRole('combobox', { name: 'Conto di regolamento' }).click();
    await page.getByRole('option', { name: ACCOUNT_NAME }).click();
    // 12,5 × 80,40 = 1.005,00; with the fee 1.006,50.
    await expect(dialog.getByText('1.006,50 €')).toBeVisible();
    await register(dialog).click();
    await expect(dialog).toBeHidden({ timeout: 60_000 });
    expect(await newTrades()).toMatchObject([{ quantity: 12.5, pricePerUnit: 80.4, fees: 1.5 }]);
    expect((await stored('assets', ACCOUNT_ID))!.quantity).toBeCloseTo(3993.5, 8);

    await clear();
    await plantHolding();
    await plantAccount(5000);
    dialog = await openNewTrade(page);
    await type(page, dialog.locator('#trade-quantity'), '2,5');
    await paste(page, dialog.locator('#trade-price'), '40.20');
    await paste(page, dialog.locator('#trade-fees'), '1,50 €');
    await dialog.getByRole('combobox', { name: 'Conto di regolamento' }).click();
    await page.getByRole('option', { name: ACCOUNT_NAME }).click();
    await register(dialog).click();
    await expect(dialog).toBeHidden({ timeout: 60_000 });
    expect(await newTrades()).toMatchObject([{ quantity: 2.5, pricePerUnit: 40.2, fees: 1.5 }]);
    expect((await stored('assets', ACCOUNT_ID))!.quantity).toBeCloseTo(4898, 8);
  });

  test('a fee that cannot be read writes nothing until it is corrected (6.2.3)', async ({ page }) => {
    await plantHolding();
    const dialog = await openNewTrade(page);
    await type(page, dialog.locator('#trade-quantity'), '10');
    await type(page, dialog.locator('#trade-price'), '50');
    const fees = dialog.locator('#trade-fees');
    await type(page, fees, '1,5,0');
    await page.keyboard.press('Enter');
    await expect(dialog.getByText('Non riesco a leggere la cifra. Scrivila come 1234,50')).toBeVisible();
    await expect(dialog.getByText('Un valore non è valido: Commissioni.')).toBeVisible();
    await expect(fees).toBeFocused();
    expect(await newTrades()).toEqual([]);

    await type(page, fees, '1,50');
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden({ timeout: 60_000 });
    expect(await newTrades()).toMatchObject([{ quantity: 10, pricePerUnit: 50, fees: 1.5 }]);
  });

  test('crossing the fields of a trade to write a note changes no figure (6.2.4)', async ({ page }) => {
    await plantHolding({ quantity: 0.00000001, price: 97.3872612345, trade: { fees: 1.234 } });
    const dialog = await openTrade(page);
    await dialog.locator('#trade-quantity').focus();
    for (const id of ['trade-price', 'trade-fees']) {
      await page.keyboard.press('Tab');
      await expect(dialog.locator(`#${id}`)).toBeFocused();
    }
    await dialog.locator('#trade-note').focus();
    await page.keyboard.type('Nota Upupa');
    await saveTrade(dialog).click();
    await expect(dialog).toBeHidden({ timeout: 60_000 });
    expect(await stored('assetTransactions', TRADE_ID)).toMatchObject({ quantity: 0.00000001, pricePerUnit: 97.3872612345, fees: 1.234, note: 'Nota Upupa' });
  });

  test('taking the fee away takes it off the trade (6.2.6), and two cells do not (6.3.3)', async ({ page }) => {
    await plantHolding({ trade: { fees: 2 } });
    const dialog = await openTrade(page);
    const fees = dialog.locator('#trade-fees');
    await paste(page, fees, '1\n50');
    await expect(dialog.getByText('Hai incollato più celle. Copiane una sola')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(dialog.getByText('Un valore non è valido: Commissioni.')).toBeVisible();
    expect((await stored('assetTransactions', TRADE_ID))!.fees).toBe(2);

    await type(page, fees, '');
    await saveTrade(dialog).click();
    await expect(dialog).toBeHidden({ timeout: 60_000 });
    expect((await stored('assetTransactions', TRADE_ID))!.fees ?? 0).toBe(0);
  });

  test('«Vendi tutto» gives way to a pasted quantity, and an unreadable one is not a sale (6.2.9)', async ({ page }) => {
    await plantHolding();
    const dialog = await openNewTrade(page, 'Vendi');
    const quantity = dialog.locator('#trade-quantity');
    await dialog.getByRole('button', { name: /^Vendi tutto/ }).click();
    await expect(quantity).toHaveValue('15');
    await type(page, dialog.locator('#trade-price'), '80');
    await type(page, quantity, '1,5,0');
    await register(dialog).click();
    await expect(dialog.getByText('Un valore non è valido: Quantità.')).toBeVisible();
    expect(await newTrades()).toEqual([]);

    await dialog.getByRole('button', { name: /^Vendi tutto/ }).click();
    await paste(page, quantity, '12,5');
    await register(dialog).click();
    await expect(dialog).toBeHidden({ timeout: 60_000 });
    expect(await newTrades()).toMatchObject([{ type: 'sell', quantity: 12.5, pricePerUnit: 80 }]);
  });

  test('a pasted «1,234» asks which of two quantities it is, with what each is worth (6.2.12)', async ({ page }) => {
    await plantHolding();
    const dialog = await openNewTrade(page);
    await type(page, dialog.locator('#trade-price'), '80');
    const quantity = dialog.locator('#trade-quantity');
    await paste(page, quantity, '1,234');
    await expect(dialog.getByRole('button', { name: /^1\.234 quote · 98\.720,00\s€$/ })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(dialog.getByText('Un valore non è valido: Quantità.')).toBeVisible();
    expect(await newTrades()).toEqual([]);

    await dialog.getByRole('button', { name: /^1,234 quote · 98,72\s€$/ }).click();
    await register(dialog).click();
    await expect(dialog).toBeHidden({ timeout: 60_000 });
    expect(await newTrades()).toMatchObject([{ quantity: 1.234, pricePerUnit: 80 }]);
  });

  test('typed, «1,234» is one figure and asks nothing (6.2.12)', async ({ page }) => {
    await plantHolding();
    const dialog = await openNewTrade(page);
    await type(page, dialog.locator('#trade-quantity'), '1,234');
    await type(page, dialog.locator('#trade-price'), '80');
    await register(dialog).click();
    await expect(dialog).toBeHidden({ timeout: 60_000 });
    expect(await newTrades()).toMatchObject([{ quantity: 1.234 }]);
  });

  test('an account takes the bank’s «2 500,50- €» (6.3.2), and its name alone moves no cent', async ({ page }) => {
    await plantAccount(1000.123456);
    let dialog = await openAccount(page);
    await expect(dialog.locator('#quantity')).toHaveValue('1.000,12');
    await dialog.locator('#quantity').focus();
    await dialog.locator('#name').focus();
    // The dialog opens with the name selected. `End` does not move the caret on macOS; an arrow collapses it everywhere.
    await page.keyboard.press('ArrowRight');
    await page.keyboard.type(' Due');
    await dialog.locator('button[type=submit]').or(page.getByRole('button', { name: /^Salva/ })).first().click();
    await expect(dialog).toBeHidden({ timeout: 60_000 });
    expect(await stored('assets', ACCOUNT_ID)).toMatchObject({ name: `${ACCOUNT_NAME} Due`, quantity: 1000.123456 });

    dialog = await openAccount(page);
    await paste(page, dialog.locator('#quantity'), '2\u202f500,50- €');
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden({ timeout: 60_000 });
    expect((await stored('assets', ACCOUNT_ID))!.quantity).toBe(-2500.5);
  });

  test('on a phone ± writes the minus the keypad has not (6.2.5)', async ({ browser }: { browser: Browser }) => {
    await plantAccount(-250);
    const phone = await browser.newContext({ locale: language, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, storageState: STORAGE_STATE, baseURL: 'http://localhost:3100' });
    try {
      const page = await phone.newPage();
      const dialog = await openAccount(page);
      const balance = dialog.locator('#quantity');
      await balance.focus();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.press('Delete');
      await dialog.getByRole('button', { name: 'Cambia segno' }).tap();
      await expect(balance).toBeFocused();
      await page.keyboard.type('300,50');
      await expect(balance).toHaveValue('-300,50');
      await page.keyboard.press('Enter');
      await expect(dialog).toBeHidden({ timeout: 60_000 });
      expect((await stored('assets', ACCOUNT_ID))!.quantity).toBe(-300.5);
    } finally {
      await phone.close();
    }
  });

  test('an instrument’s rates and price take the comma, and «1.234» of tax is asked about', async ({ page }) => {
    await plantHolding();
    await openPatrimonio(page);
    await row(page).getByRole('button', { name: `Modifica ${ETF_NAME}` }).click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('#showTER').click();
    await type(page, dialog.locator('[name="totalExpenseRatio"]'), '0,22');
    await type(page, dialog.locator('[name="manualPrice"]'), '81,2345');
    await type(page, dialog.locator('[name="taxRate"]'), '1.234');
    await page.keyboard.press('Enter');
    await expect(dialog.getByText('La cifra ha due letture possibili. Scegli quella giusta')).toBeVisible();
    expect((await stored('assets', ETF_ID))!.totalExpenseRatio).toBeUndefined();
    await type(page, dialog.locator('[name="taxRate"]'), '26');
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden({ timeout: 60_000 });
    expect(await stored('assets', ETF_ID)).toMatchObject({ totalExpenseRatio: 0.22, currentPrice: 81.2345, taxRate: 26, quantity: 15, averageCost: 50 });
  });

  test('a composition row that cannot be read stops the save and says so under itself', async ({ page }) => {
    await plantHolding();
    await openPatrimonio(page);
    await row(page).getByRole('button', { name: `Modifica ${ETF_NAME}` }).click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('#isComposite').click();
    for (let i = 0; i < 2; i++) await dialog.getByRole('button', { name: 'Aggiungi', exact: true }).click();
    await type(page, dialog.locator('#composition-0'), '60,5');
    await type(page, dialog.locator('#composition-1'), '39,5x');
    await expect(dialog.getByText('Totale: — (deve essere 100%)')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(dialog.getByText('Un valore non è valido: Composizione.')).toBeVisible();
    await expect(dialog.locator('#composition-1-error')).toHaveText('Non riesco a leggere la cifra. Scrivila come 1234,50');
    await expect(dialog.locator('#composition-1')).toBeFocused();
    // Only the body scrolls: the window itself stays put, or its header leaves the screen.
    expect(await dialog.evaluate((el) => el.scrollTop)).toBe(0);
    expect((await stored('assets', ETF_ID))!.composition).toBeUndefined();

    await type(page, dialog.locator('#composition-1'), '39,5');
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden({ timeout: 60_000 });
    expect((await stored('assets', ETF_ID))!.composition).toMatchObject([{ percentage: 60.5 }, { percentage: 39.5 }]);
  });

  test('another type asks again about a pasted «1,234», and a hidden composition stops nothing', async ({ page }) => {
    const dialog = await openNewAsset(page, 'Liquidità');
    await paste(page, dialog.locator('#quantity'), '1,234');
    await changeType(dialog, 'ETF');
    await dialog.locator('#quantity').focus();
    await dialog.locator('#name').focus();
    await expect(dialog.getByText('La cifra ha due letture possibili. Scegli quella giusta')).toBeVisible();

    // A composition nobody can read, then a type that has none.
    await dialog.locator('#isComposite').click();
    await dialog.getByRole('button', { name: 'Aggiungi', exact: true }).click();
    await type(page, dialog.locator('#composition-0'), '1,5,0');
    await changeType(dialog, 'Liquidità');
    await type(page, dialog.locator('#name'), NEW_ACCOUNT_NAME);
    await type(page, dialog.locator('#quantity'), '2500');
    await dialog.getByRole('button', { name: 'Crea strumento' }).click();
    await expect(dialog).toBeHidden({ timeout: 60_000 });
    const saved = await (await admin()).collection('assets').where('userId', '==', UID).where('name', '==', NEW_ACCOUNT_NAME).get();
    expect(saved.docs.map((doc) => doc.data().quantity)).toEqual([2500]);
    expect(saved.docs[0].data().composition).toBeUndefined();
  });

  test('an owner’s written 50% stays a half when the type changes', async ({ page }) => {
    const settings = (await admin()).collection('assetAllocationTargets').doc(UID);
    const before = (await settings.get()).data()?.familyMembers;
    await settings.set({ familyMembers: [{ id: 'e2e-gufo', name: 'Gufo' }, { id: 'e2e-lince', name: 'Lince' }] }, { merge: true });
    try {
      const dialog = await openNewAsset(page, 'Liquidità');
      await type(page, dialog.locator('#quantity'), '200');
      await type(page, dialog.locator('[id="ownerShare-e2e-gufo"]'), '50%');
      await changeType(dialog, 'ETF');
      await expect(dialog.locator('#quantity')).toHaveValue('200');
      await expect(dialog.locator('[id="ownerShare-e2e-gufo"]')).toHaveValue('50');
      await expect(dialog.getByText('100 quote').first()).toBeVisible();
    } finally {
      const { FieldValue } = await import('firebase-admin/firestore');
      await settings.update({ familyMembers: before ?? FieldValue.delete() });
    }
  });

  test('a nominal written in euro is refused once the bond is in dollars', async ({ page }) => {
    const dialog = await openNewAsset(page, 'Obbligazione');
    const nominal = dialog.locator('[name="bondNominalValue"]');
    await type(page, nominal, '1.000 €');
    await type(page, dialog.locator('#currency'), 'USD');
    await expect(dialog.getByText('Qui serve un numero senza unità')).toBeVisible();
    await type(page, nominal, '1.000');
    await dialog.locator('#currency').focus();
    await expect(dialog.getByText('Qui serve un numero senza unità')).toBeHidden();
  });

  test('a dividend of 10 € withheld on 3000 units keeps its 10 € when only the note changes (6.2.7)', async ({ page }) => {
    await plantHolding({ quantity: 3000 });
    const day = new Date();
    day.setDate(day.getDate() - 1);
    await (await admin()).collection('dividends').doc(DIVIDEND_ID).set({
      userId: UID, assetId: ETF_ID, assetTicker: 'UPUPA', assetName: ETF_NAME, exDate: day, paymentDate: day, dividendPerShare: 0.02, quantity: 3000,
      grossAmount: 60, taxAmount: 10, netAmount: 50, currency: 'EUR', dividendType: 'ordinary', isAutoGenerated: false, createdAt: day, updatedAt: day,
    });
    await page.goto('/dashboard/cashflow?tab=dividends');
    await page.getByRole('region', { name: 'Pagamenti' }).getByRole('button', { name: /^Modifica .*UPUPA/ }).click({ timeout: 60_000 });
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('#withholdingTax')).toHaveValue('0,00333333');
    await dialog.locator('#withholdingTax').focus();
    await dialog.locator('#notes').focus();
    await page.keyboard.type('Nota Upupa');
    await dialog.getByRole('button', { name: 'Salva modifiche' }).click();
    await expect(dialog).toBeHidden({ timeout: 60_000 });
    expect(await stored('dividends', DIVIDEND_ID)).toMatchObject({ notes: 'Nota Upupa', grossAmount: 60, taxAmount: 10, netAmount: 50 });
  });

  test('a snapshot opens the tab of the figure it cannot read, then saves what is written', async ({ page }) => {
    await page.goto('/dashboard/history', { waitUntil: 'load' });
    await page.getByRole('button', { name: 'Aggiungi uno snapshot passato' }).first().click({ timeout: 90_000 });
    const dialog = page.getByRole('dialog');
    await dialog.locator('#year').fill('2019');
    await dialog.locator('#month').click();
    await page.getByRole('option', { name: 'Marzo' }).click();
    await type(page, dialog.locator('#total-net-worth'), '1.120,50');
    await type(page, dialog.locator('#liquid-net-worth'), '1120,50');
    await type(page, dialog.locator('#illiquid-net-worth'), '0');
    await dialog.getByRole('tab', { name: 'Asset class' }).click();
    const equity = dialog.locator('#equity');
    await type(page, equity, '1,5,0');
    await dialog.getByRole('tab', { name: 'Dati generali' }).click();
    await dialog.getByRole('button', { name: 'Crea snapshot' }).click();
    await expect(equity).toBeFocused();
    await expect(dialog.getByText('Non riesco a leggere la cifra. Scrivila come 1234,50')).toBeVisible();
    expect(await stored('monthly-snapshots', SNAPSHOT_ID)).toBeUndefined();

    await type(page, equity, '1120,50');
    await dialog.getByRole('button', { name: 'Crea snapshot' }).click();
    await expect(dialog).toBeHidden({ timeout: 60_000 });
    expect(await stored('monthly-snapshots', SNAPSHOT_ID)).toMatchObject({ totalNetWorth: 1120.5, illiquidNetWorth: 0, byAssetClass: { equity: 1120.5 } });
  });
}
