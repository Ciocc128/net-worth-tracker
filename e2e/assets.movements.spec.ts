/**
 * Patrimonio · Movimenti — an instrument's return figures and held quantity stay right after a trade saved from
 * inside the window (FIX Movimenti, D-REN32, doc/rendimenti-review/fix-movimenti.md). Desktop 1440.
 *
 * The defect: the page kept the instrument object it had when the window opened, so a trade that changed the
 * quantity was replayed from the fresh ledger and valued with the OLD quantity. «Vendi tutto» read the same object
 * and could save a partial sale. Only a browser sees it: it is the wiring between the page's state and two queries.
 *
 * Every expected figure comes from the approved specification (§ 5) and the arithmetic written above it, never from
 * the functions under test. The clock is fixed at 2026-12-22T00:00Z and the quote is a stored, hand-set price.
 * The test plants its own instrument (a decoy absent from the seed) and removes it in `finally`.
 */

import { test, expect, type Locator, type Page } from '@playwright/test';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';

const UID = 'test-user-1';
const ASSET_ID = 'e2e-movimenti-pangolino';
const ASSET_NAME = 'Pangolino ETF';
const CLOCK = new Date('2026-12-22T00:00:00Z');

test.setTimeout(240_000);

async function admin() {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const app = getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT });
  return getFirestore(app);
}

type Db = Awaited<ReturnType<typeof admin>>;

interface PlantedTrade {
  type: 'buy' | 'sell';
  date: string;
  quantity: number;
  price: number;
}

/** A EUR instrument at a fixed quote, with its recorded trades. `held` and `averageCost` are what the ledger says. */
async function plant(db: Db, input: { quote: number; held: number; averageCost: number; trades: PlantedTrade[]; extra?: Record<string, unknown> }) {
  const now = new Date();
  await db.collection('assets').doc(ASSET_ID).set({
    userId: UID, ticker: 'PANGOLINO', name: ASSET_NAME, type: 'etf', assetClass: 'equity', currency: 'EUR',
    quantity: input.held, averageCost: input.averageCost, averageCostEur: input.averageCost, currentPrice: input.quote,
    isLiquid: true, autoUpdatePrice: false, taxRate: 26, createdAt: now, updatedAt: now, lastPriceUpdate: now,
    ...input.extra,
  });
  for (const [index, trade] of input.trades.entries()) {
    await db.collection('assetTransactions').doc(`${ASSET_ID}-${index}`).set({
      userId: UID, assetId: ASSET_ID, type: trade.type, date: new Date(`${trade.date}T00:00:00Z`), quantity: trade.quantity,
      pricePerUnit: trade.price, priceEur: trade.price, createdAt: new Date(now.getTime() + index), updatedAt: now,
    });
  }
}

async function removePlanted(db: Db) {
  const trades = await db.collection('assetTransactions').where('userId', '==', UID).where('assetId', '==', ASSET_ID).get();
  for (const trade of trades.docs) await trade.ref.delete();
  await db.collection('assets').doc(ASSET_ID).delete();
}

/** Plants the ledger meta when the account has none, so Patrimonio does not run its one-shot migration mid-test. */
async function ensureLedgerMeta(db: Db): Promise<() => Promise<void>> {
  const ref = db.collection('assetTransactionsMeta').doc(UID);
  if ((await ref.get()).exists) return async () => {};
  const now = new Date();
  await ref.set({
    userId: UID, migratedAt: now, baselineDate: new Date('2025-01-01T00:00:00Z'), migratedAssetCount: 0,
    averageCostEurBackfilledAt: now, createdAt: now, updatedAt: now,
  });
  return async () => {
    await ref.delete();
  };
}

async function withPlanted(input: Parameters<typeof plant>[1], run: (db: Db) => Promise<void>) {
  const db = await admin();
  await removePlanted(db);
  const removeMeta = await ensureLedgerMeta(db);
  await plant(db, input);
  try {
    await run(db);
  } finally {
    await removePlanted(db);
    await removeMeta();
  }
}

async function openPatrimonio(page: Page) {
  await page.clock.setFixedTime(CLOCK);
  await page.goto('/dashboard/assets', { waitUntil: 'load' });
  await expect(page.getByRole('row').filter({ hasText: ASSET_NAME })).toBeVisible({ timeout: 90_000 });
}

const movements = (page: Page) => page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Movimenti' }) });
const editor = (page: Page) => page.getByRole('dialog').filter({ has: page.locator('#trade-quantity') });
const rows = (dialog: Locator) => dialog.locator('tbody tr');
/** A vital is its label's cell: the label, the figure and what stands under it. */
const vital = (dialog: Locator, label: string) => dialog.getByText(label, { exact: true }).locator('..').locator('..');

async function openMovements(page: Page) {
  await page.getByRole('button', { name: `Altre azioni su ${ASSET_NAME}` }).click();
  await page.getByRole('menuitem', { name: 'Movimenti' }).click();
  await expect(movements(page)).toBeVisible();
}

async function closeMovements(page: Page) {
  // The footer's «Chiudi» comes before the dialog's corner cross, which has the same name.
  await movements(page).getByRole('button', { name: 'Chiudi' }).first().click();
  await expect(movements(page)).toBeHidden();
}

/** `quantity: 'all'` presses «Vendi tutto» instead of typing. No `date` keeps the form's own (today). */
async function registerFromMovements(page: Page, trade: { type: 'Compra' | 'Vendi'; date?: string; quantity: string; price: string }) {
  await movements(page).getByRole('button', { name: 'Registra operazione' }).click();
  const form = editor(page);
  await form.getByRole('radio', { name: trade.type }).click();
  if (trade.date) await form.locator('#trade-date').fill(trade.date);
  if (trade.quantity === 'all') await form.getByRole('button', { name: /^Vendi tutto/ }).click();
  else await form.locator('#trade-quantity').fill(trade.quantity);
  await form.locator('#trade-price').fill(trade.price);
  await form.getByRole('button', { name: 'Registra operazione' }).click();
  await expect(form).toBeHidden({ timeout: 60_000 });
}

async function editTrade(page: Page, date: string, change: { quantity?: string; price?: string }) {
  await rows(movements(page)).filter({ hasText: date }).getByRole('button', { name: 'Modifica operazione' }).click();
  const form = editor(page);
  if (change.quantity) await form.locator('#trade-quantity').fill(change.quantity);
  if (change.price) await form.locator('#trade-price').fill(change.price);
  await form.getByRole('button', { name: 'Salva modifiche' }).click();
  await expect(form).toBeHidden({ timeout: 60_000 });
}

/** The two clicks of the armed delete. `type` picks the row when two trades share the date. */
async function deleteTrade(page: Page, date: string, type?: 'Vendi') {
  const all = rows(movements(page)).filter({ hasText: date });
  const row = type ? all.filter({ hasText: type }) : all;
  await row.getByRole('button', { name: 'Elimina operazione' }).click();
  await row.getByRole('button', { name: /^Premi di nuovo/ }).click();
}

/**
 * Records every state the open summary paints from here on: the vitals' text, or «hidden», plus whether
 * «Registra operazione» was locked then. A trade may change the figures once, through hidden ones: a
 * painted mix of the new ledger and the old holding is the defect.
 */
async function watchSummaries(page: Page) {
  await page.evaluate(() => {
    const seen: { figures: string; locked: boolean }[] = [];
    (window as unknown as { __summaries: typeof seen }).__summaries = seen;
    const read = () => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.querySelector('h2')?.textContent === 'Movimenti');
      if (!dialog) return;
      const label = [...dialog.querySelectorAll('span')].find((s) => s.textContent === 'P&L realizzato');
      const figures = label?.parentElement?.parentElement?.parentElement?.textContent ?? 'hidden';
      const register = [...dialog.querySelectorAll('button')].find((b) => b.textContent?.includes('Registra operazione'));
      const last = seen[seen.length - 1];
      const locked = register?.getAttribute('aria-disabled') === 'true';
      if (!last || last.figures !== figures || last.locked !== locked) seen.push({ figures, locked });
    };
    read();
    new MutationObserver(read).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  });
  return {
    async expectOnlyCoherent() {
      const seen = await page.evaluate(() => (window as unknown as { __summaries: { figures: string; locked: boolean }[] }).__summaries);
      const painted = [...new Set(seen.map((s) => s.figures).filter((f) => f !== 'hidden'))];
      // Exactly the old summary and the new one, in this order.
      expect(painted).toHaveLength(2);
      expect(painted[0]).toContain('+200,00');
      expect(painted[1]).toContain('+250,00');
      for (const state of seen) if (state.figures === 'hidden') expect(state.locked).toBe(true);
    },
  };
}

/** Opens a new sale from Movimenti, reads what the shortcut offers, closes it without saving. */
async function expectSellAll(page: Page, label: string) {
  await movements(page).getByRole('button', { name: 'Registra operazione' }).click();
  const form = editor(page);
  await form.getByRole('radio', { name: 'Vendi' }).click();
  await expect(form.getByRole('button', { name: /^Vendi tutto/ })).toHaveText(`Vendi tutto (${label})`);
  await expect(form.getByText(`Quantità posseduta: ${label}`)).toBeVisible();
  await form.getByRole('button', { name: 'Annulla' }).click();
  await expect(form).toBeHidden();
}

interface Expected {
  realized: string;
  total: string;
  totalPct: string;
  third: { label: 'Rendimento sul periodo' | 'XIRR'; value: string };
}

/** Under six months the third figure is the plain return of the window, equal to the total's. */
const period = (realized: string, total: string, pct: string): Expected => ({
  realized, total, totalPct: pct, third: { label: 'Rendimento sul periodo', value: pct },
});
/** From a year of ledger it is the XIRR. */
const annual = (realized: string, total: string, totalPct: string, xirr: string): Expected => ({
  realized, total, totalPct, third: { label: 'XIRR', value: xirr },
});

/** Exact figure and exact line under it: «250,00 €» contains «0,00 €», so «contains» would not do. */
async function expectVitals(page: Page, expected: Expected) {
  const dialog = movements(page);
  const line = (label: string, index: number) => vital(dialog, label).locator('p').nth(index);
  await expect(line('P&L realizzato', 0)).toHaveText(expected.realized);
  await expect(line('Rendimento totale', 0)).toHaveText(expected.total);
  await expect(line('Rendimento totale', 1)).toHaveText(expected.totalPct);
  await expect(line(expected.third.label, 0)).toHaveText(expected.third.value);
}

test('a purchase saved from Movimenti is valued with the new quantity without reopening', async ({ page }) => {
  // Opening position: 10 units bought at 100 on 01/10/2026, quote 120.
  await withPlanted({ quote: 120, held: 10, averageCost: 100, trades: [{ type: 'buy', date: '2026-10-01', quantity: 10, price: 100 }] }, async () => {
    await openPatrimonio(page);
    await openMovements(page);
    // 10 × 120 = 1200; cost 10 × 100 = 1000; gain 1200 − 1000 = +200; 200 / 1000 = +20,00%.
    await expectVitals(page, period('0,00 €', '+200,00 €', '+20,00%'));

    await registerFromMovements(page, { type: 'Compra', date: '02/11/2026', quantity: '5', price: '110' });
    await expect(rows(movements(page))).toHaveCount(2);

    // 15 × 120 = 1800; cost 1000 + 5 × 110 = 1550; gain 1800 − 1550 = +250; 250 / 1550 = 16,129% → +16,13%.
    // Valued with the old 10 units it read 1200 − 1550 = −350 and −22,58%.
    const afterBuy = period('0,00 €', '+250,00 €', '+16,13%');
    await expectVitals(page, afterBuy);
    await expectSellAll(page, '15');

    await closeMovements(page);
    await openMovements(page);
    await expectVitals(page, afterBuy);
    await expectSellAll(page, '15');
  });
});

/**
 * The approved cases (spec § 5), each twice: the window open from the first trade to the last (the
 * regression), then closed and reopened after every step (the figures a fresh opening gives).
 */
for (const reopenEachStep of [false, true]) {
  const mode = reopenEachStep ? 'reopened after each step' : 'window never closed';

  /** After a step: the settled figures, the holding the ledger projected, and its weighted cost. */
  const settled = async (page: Page, db: Db, expected: Expected, holding: { quantity: number; value: number; cost: number }, quote: number) => {
    if (reopenEachStep) {
      await closeMovements(page);
      await openMovements(page);
    }
    await expectVitals(page, expected);
    const stored = (await db.collection('assets').doc(ASSET_ID).get()).data()!;
    expect(stored.quantity).toBe(holding.quantity);
    expect(stored.quantity * quote).toBeCloseTo(holding.value, 6);
    // A closed position keeps no average cost: its remaining cost is zero.
    if (holding.quantity > 0) expect(stored.quantity * stored.averageCostEur).toBeCloseTo(holding.cost, 6);
  };

  test(`case 1, buy and partial sale at a gain — ${mode}`, async ({ page }) => {
    await withPlanted({ quote: 120, held: 10, averageCost: 100, trades: [{ type: 'buy', date: '2026-10-01', quantity: 10, price: 100 }] }, async (db) => {
      await openPatrimonio(page);
      await openMovements(page);
      await settled(page, db, period('0,00 €', '+200,00 €', '+20,00%'), { quantity: 10, value: 1200, cost: 1000 }, 120);

      // Cost 1000 + 550 = 1550, value 15 × 120 = 1800, gain +250, 250 / 1550 → +16,13%.
      const watch = await watchSummaries(page);
      await registerFromMovements(page, { type: 'Compra', date: '02/11/2026', quantity: '5', price: '110' });
      await expect(rows(movements(page))).toHaveCount(2);
      await settled(page, db, period('0,00 €', '+250,00 €', '+16,13%'), { quantity: 15, value: 1800, cost: 1550 }, 120);
      await expectSellAll(page, '15');
      await watch.expectOnlyCoherent();

      // The 6 units cost 6 × 1550 / 15 = 620 and bring 6 × 130 = 780: realized +160. Value 9 × 120 = 1080,
      // cost 930; gain 1080 + 780 − 1550 = +310; 310 / 1550 = +20,00%.
      await registerFromMovements(page, { type: 'Vendi', date: '01/12/2026', quantity: '6', price: '130' });
      await expect(rows(movements(page))).toHaveCount(3);
      await settled(page, db, period('+160,00 €', '+310,00 €', '+20,00%'), { quantity: 9, value: 1080, cost: 930 }, 120);
      await expectSellAll(page, '9');
    });
  });

  test(`case 2, two edits and a deletion at a loss — ${mode}`, async ({ page }) => {
    const trades: PlantedTrade[] = [
      { type: 'buy', date: '2026-10-01', quantity: 20, price: 100 },
      { type: 'buy', date: '2026-11-02', quantity: 5, price: 90 },
      { type: 'sell', date: '2026-12-01', quantity: 10, price: 85 },
    ];
    // Average (20 × 100 + 5 × 90) / 25 = 98; 15 units left.
    await withPlanted({ quote: 80, held: 15, averageCost: 98, trades }, async (db) => {
      await openPatrimonio(page);
      await openMovements(page);
      // Value 15 × 80 = 1200, cost 15 × 98 = 1470, realized (85 − 98) × 10 = −130;
      // gain 1200 + 850 − 2450 = −400; −400 / 2450 = −16,33%. 01/10 → 22/12 is 82 days.
      await settled(page, db, period('-130,00 €', '-400,00 €', '-16,33%'), { quantity: 15, value: 1200, cost: 1470 }, 80);
      await expect(vital(movements(page), 'Rendimento sul periodo')).toContainText('in 82 giorni');

      // 5 → 20: average (2000 + 1800) / 40 = 95; value 30 × 80 = 2400, cost 2850, realized (85 − 95) × 10 = −100;
      // gain 2400 + 850 − 3800 = −550; −550 / 3800 = −14,47%.
      await editTrade(page, '02/11/2026', { quantity: '20' });
      await settled(page, db, period('-100,00 €', '-550,00 €', '-14,47%'), { quantity: 30, value: 2400, cost: 2850 }, 80);

      // 90 → 100, the price alone (the quantity does not move): average 100, cost 3000, realized −150;
      // gain 2400 + 850 − 4000 = −750; −750 / 4000 = −18,75%.
      await editTrade(page, '02/11/2026', { price: '100' });
      await settled(page, db, period('-150,00 €', '-750,00 €', '-18,75%'), { quantity: 30, value: 2400, cost: 3000 }, 80);

      // Without the sale: 40 units, value 3200, cost 4000, gain −800; −800 / 4000 = −20,00%.
      await deleteTrade(page, '01/12/2026');
      await expect(rows(movements(page))).toHaveCount(2);
      await settled(page, db, period('0,00 €', '-800,00 €', '-20,00%'), { quantity: 40, value: 3200, cost: 4000 }, 80);
      await expectSellAll(page, '40');
    });
  });

  test(`case 3, one year, «Vendi tutto» and its reversal — ${mode}`, async ({ page }) => {
    await withPlanted({ quote: 120, held: 10, averageCost: 100, trades: [{ type: 'buy', date: '2025-12-22', quantity: 10, price: 100 }] }, async (db) => {
      await openPatrimonio(page);
      await openMovements(page);
      // Exactly 365 days: 1200 / 1000 − 1 = +20%.
      await settled(page, db, annual('0,00 €', '+200,00 €', '+20,00%', '+20,00%'), { quantity: 10, value: 1200, cost: 1000 }, 120);

      // Value 12 × 120 = 1440, cost 1220, gain +220, 220 / 1220 = +18,03%; XIRR: net terminal 1440 − 220 = 1220 → +22%.
      // Valued with the old 10 units: −20, −1,64%, −2%.
      await registerFromMovements(page, { type: 'Compra', date: '22/12/2026', quantity: '2', price: '110' });
      await expect(rows(movements(page))).toHaveCount(2);
      const held12 = annual('0,00 €', '+220,00 €', '+18,03%', '+22,00%');
      await settled(page, db, held12, { quantity: 12, value: 1440, cost: 1220 }, 120);

      // The shortcut must sell the 12 just held, not the 10 of the opening.
      await registerFromMovements(page, { type: 'Vendi', quantity: 'all', price: '125' });
      await expect(rows(movements(page))).toHaveCount(3);
      const sales = await db.collection('assetTransactions').where('userId', '==', UID).where('assetId', '==', ASSET_ID).where('type', '==', 'sell').get();
      expect(sales.docs.map((d) => d.data().quantity)).toEqual([12]);
      // Realized 12 × 125 − 1220 = +280; 280 / 1220 = +22,95%; XIRR: net terminal 1500 − 220 = 1280 → +28%.
      await settled(page, db, annual('+280,00 €', '+280,00 €', '+22,95%', '+28,00%'), { quantity: 0, value: 0, cost: 0 }, 120);

      await deleteTrade(page, '22/12/2026', 'Vendi');
      await expect(rows(movements(page))).toHaveCount(2);
      await settled(page, db, held12, { quantity: 12, value: 1440, cost: 1220 }, 120);
      await expectSellAll(page, '12');
    });
  });

  test(`at a flat price nothing is gained, before and after editing the buy — ${mode}`, async ({ page }) => {
    await withPlanted({ quote: 100, held: 10, averageCost: 100, trades: [{ type: 'buy', date: '2026-10-01', quantity: 10, price: 100 }] }, async (db) => {
      await openPatrimonio(page);
      await openMovements(page);
      const flat = period('0,00 €', '0,00 €', '0,00%');

      await registerFromMovements(page, { type: 'Compra', date: '02/11/2026', quantity: '2', price: '100' });
      await expect(rows(movements(page))).toHaveCount(2);
      await settled(page, db, flat, { quantity: 12, value: 1200, cost: 1200 }, 100);
      await registerFromMovements(page, { type: 'Vendi', date: '01/12/2026', quantity: '1', price: '100' });
      await expect(rows(movements(page))).toHaveCount(3);
      await settled(page, db, flat, { quantity: 11, value: 1100, cost: 1100 }, 100);

      // The buy of 2 becomes 5: 10 + 5 − 1 = 14 units, 1400, still no gain.
      await editTrade(page, '02/11/2026', { quantity: '5' });
      await settled(page, db, flat, { quantity: 14, value: 1400, cost: 1400 }, 100);
      await expectSellAll(page, '14');
    });
  });
}

/**
 * A purchase of 2 recorded on another device (trade and holding written past this tab), then the reread this tab does
 * on its own: ten minutes later (past the 5-minute stale time) the connection drops and comes back.
 */
async function boughtElsewhere(page: Page, db: Db) {
  const now = new Date();
  await db.collection('assetTransactions').doc(`${ASSET_ID}-elsewhere`).set({
    userId: UID, assetId: ASSET_ID, type: 'buy', date: new Date('2026-11-02T00:00:00Z'), quantity: 2, pricePerUnit: 110, priceEur: 110,
    createdAt: now, updatedAt: now,
  });
  // (10 × 100 + 2 × 110) / 12.
  await db.collection('assets').doc(ASSET_ID).update({ quantity: 12, averageCost: 1220 / 12, averageCostEur: 1220 / 12 });
  await page.clock.setFixedTime(new Date(CLOCK.getTime() + 10 * 60_000));
  await page.context().setOffline(true);
  await page.context().setOffline(false);
}

async function openSale(page: Page) {
  await openPatrimonio(page);
  await openMovements(page);
  await movements(page).getByRole('button', { name: 'Registra operazione' }).click();
  await editor(page).getByRole('radio', { name: 'Vendi' }).click();
  await editor(page).locator('#trade-price').fill('125');
  return editor(page);
}

const savedSales = async (db: Db) =>
  (await db.collection('assetTransactions').where('userId', '==', UID).where('assetId', '==', ASSET_ID).where('type', '==', 'sell').get()).docs.map((d) => d.data().quantity);

const storedQuantity = async (db: Db) => (await db.collection('assets').doc(ASSET_ID).get()).data()!.quantity;

const tenUnits = { quote: 120, held: 10, averageCost: 100, trades: [{ type: 'buy' as const, date: '2026-10-01', quantity: 10, price: 100 }] };

test('«Vendi tutto» is not saved once the position has changed under the open editor', async ({ page }) => {
  await withPlanted(tenUnits, async (db) => {
    const form = await openSale(page);
    await form.getByRole('button', { name: /^Vendi tutto/ }).click();
    await boughtElsewhere(page, db);
    await expect(form.getByText('Quantità posseduta: 12')).toBeVisible({ timeout: 30_000 });

    // The field still says 10: saving it would leave 2 units the reader meant to sell.
    await expect(form.locator('#trade-quantity')).toHaveValue('10');
    const submit = form.getByRole('button', { name: 'Registra operazione' });
    await expect(submit).toBeDisabled();
    await expect(form.getByText('La posizione è cambiata: ora la quantità posseduta è 12.', { exact: false })).toBeVisible();

    await form.getByRole('button', { name: 'Vendi tutto (12)' }).click();
    await expect(form.locator('#trade-quantity')).toHaveValue('12');
    await submit.click();
    await expect(form).toBeHidden({ timeout: 60_000 });
    expect(await savedSales(db)).toEqual([12]);
    expect(await storedQuantity(db)).toBe(0);
  });
});

test('a quantity typed by hand is kept and saved when the position changes', async ({ page }) => {
  await withPlanted(tenUnits, async (db) => {
    const form = await openSale(page);
    // The shortcut first, then an edit: what is left in the field is the reader's own number.
    await form.getByRole('button', { name: /^Vendi tutto/ }).click();
    await form.locator('#trade-quantity').fill('4');
    await boughtElsewhere(page, db);
    await expect(form.getByText('Quantità posseduta: 12')).toBeVisible({ timeout: 30_000 });

    await expect(form.locator('#trade-quantity')).toHaveValue('4');
    await form.getByRole('button', { name: 'Registra operazione' }).click();
    await expect(form).toBeHidden({ timeout: 60_000 });
    expect(await savedSales(db)).toEqual([4]);
    expect(await storedQuantity(db)).toBe(8);
  });
});

test('a bond’s trade is not saved once its nominal has changed under the open editor', async ({ page }) => {
  const bond = (nominalValue: number) => ({
    type: 'bond', assetClass: 'bonds', isin: 'IT0005696338',
    bondDetails: { couponRate: 2, couponFrequency: 'semiannual', issueDate: new Date('2024-03-10'), maturityDate: new Date('2032-03-10'), nominalValue },
  });
  await withPlanted({ quote: 980, held: 10, averageCost: 975, trades: [{ type: 'buy', date: '2026-10-01', quantity: 10, price: 975 }], extra: bond(1000) }, async (db) => {
    await openPatrimonio(page);
    await openMovements(page);
    await rows(movements(page)).filter({ hasText: '01/10/2026' }).getByRole('button', { name: 'Modifica operazione' }).click();
    const form = editor(page);
    await expect(form.locator('#trade-price')).toHaveValue('97,5');
    await form.locator('#trade-note').fill('solo la nota');
    await db.collection('assets').doc(ASSET_ID).update(bond(100));
    await boughtElsewhere(page, db);

    // 97,5 on the new nominal is 97,50 €: the stored 975 must not become that without a word.
    await expect(form.getByText('Chiudi e riapri: il prezzo ora si legge in un altro modo.', { exact: false })).toBeVisible({ timeout: 30_000 });
    await expect(form.getByRole('button', { name: 'Salva modifiche' })).toBeDisabled();
    await form.getByRole('button', { name: 'Annulla' }).click();
    const prices = (await db.collection('assetTransactions').where('assetId', '==', ASSET_ID).get()).docs.map((d) => d.data().pricePerUnit).sort((a, b) => a - b);
    expect(prices).toEqual([110, 975]);

    // Reopened, the form shows the stored price on the new nominal, and a note leaves it alone.
    await rows(movements(page)).filter({ hasText: '01/10/2026' }).getByRole('button', { name: 'Modifica operazione' }).click();
    await expect(form.locator('#trade-price')).toHaveValue('975');
    await form.locator('#trade-note').fill('solo la nota');
    await form.getByRole('button', { name: 'Salva modifiche' }).click();
    await expect(form).toBeHidden({ timeout: 60_000 });
    const saved = (await db.collection('assetTransactions').where('assetId', '==', ASSET_ID).get()).docs.map((d) => d.data()).find((t) => t.note === 'solo la nota');
    expect(saved?.pricePerUnit).toBe(975);
  });
});

/** The same instrument as a BTP€i: the editor's fields also depend on its coefficient, which a reread can change. */
const linker = (coefficients: { date: Date; coefficient: number }[]) => ({
  type: 'bond', assetClass: 'bonds', isin: 'IT0005387052',
  bondDetails: {
    couponRate: 0.4, couponFrequency: 'semiannual', issueDate: new Date('2019-11-15'), maturityDate: new Date('2030-05-15'),
    inflationIndexation: 'euro', indexationCoefficients: coefficients,
  },
});
const MAY = { date: new Date('2026-05-15'), coefficient: 1.25 };
const JUNE = { date: new Date('2026-06-15'), coefficient: 1.3 };

for (const shortcut of [false, true]) {
  test(`a draft keeps its type and fields when a reread changes the instrument — ${shortcut ? '«Vendi tutto»' : 'typed quantity'}`, async ({ page }) => {
    await withPlanted({ ...tenUnits, extra: linker([MAY]) }, async (db) => {
      const form = await openSale(page);
      if (shortcut) await form.getByRole('button', { name: /^Vendi tutto/ }).click();
      else await form.locator('#trade-quantity').fill('4');
      await form.locator('#trade-note').fill('bozza da tenere');
      await db.collection('assets').doc(ASSET_ID).update(linker([MAY, JUNE]));
      await boughtElsewhere(page, db);
      // The new trade behind the editor says the reread has landed, whatever the form shows now.
      await expect(page.locator('tbody tr[data-row]').filter({ hasText: '02/11/2026' })).toHaveCount(1, { timeout: 30_000 });

      await expect(form.getByRole('radio', { name: 'Vendi' })).toHaveAttribute('aria-checked', 'true');
      await expect(form.locator('#trade-quantity')).toHaveValue(shortcut ? '10' : '4');
      await expect(form.locator('#trade-price')).toHaveValue('125');
      await expect(form.locator('#trade-note')).toHaveValue('bozza da tenere');
      await expect(form.locator('#trade-indexation-coefficient')).toHaveValue('1,25');
      const submit = form.getByRole('button', { name: 'Registra operazione' });
      if (shortcut) await expect(submit).toBeDisabled();
      else await expect(submit).toBeEnabled();

      // A real reopening starts clean, on what was just read.
      await form.getByRole('button', { name: 'Annulla' }).click();
      await expect(form).toBeHidden();
      await movements(page).getByRole('button', { name: 'Registra operazione' }).click();
      await expect(form.getByRole('radio', { name: 'Compra' })).toHaveAttribute('aria-checked', 'true');
      await expect(form.locator('#trade-quantity')).toHaveValue('');
      await expect(form.locator('#trade-note')).toHaveValue('');
      await expect(form.locator('#trade-indexation-coefficient')).toHaveValue('1,3');
    });
  });
}

test('una finestra il cui codice non arriva lo dice, e «Riprova» la apre', async ({ page }) => {
  await withPlanted({ quote: 120, held: 10, averageCost: 100, trades: [{ type: 'buy', date: '2026-10-01', quantity: 10, price: 100 }] }, async () => {
    // The windows are a chunk of their own (components/dialogs/amountDialogs.ts): offline, or on a page left open across a deploy, it fails.
    // Its file name says nothing, so it is recognised by what only the trade editor writes.
    const chunks = '**/_next/static/chunks/**';
    let blocked = 0;
    await page.route(chunks, async (route) => {
      const response = await route.fetch();
      if (!(await response.text()).includes('trade-quantity')) return route.fulfill({ response });
      blocked += 1;
      return route.abort();
    });
    await openPatrimonio(page);
    await page.getByRole('button', { name: `Altre azioni su ${ASSET_NAME}` }).click();
    await page.getByRole('menuitem', { name: 'Movimenti' }).click();
    await expect(page.getByText('La finestra non si è aperta')).toBeVisible({ timeout: 30_000 });
    expect(blocked).toBeGreaterThan(0);
    await expect(movements(page)).toHaveCount(0);

    await page.unroute(chunks);
    await page.getByRole('button', { name: 'Riprova' }).click();
    await expect(movements(page)).toBeVisible({ timeout: 30_000 });
  });
});
