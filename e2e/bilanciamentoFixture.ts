/**
 * Bilanciamento with more or less data on the base account (TB2, doc/tile-senza-buchi/README.md § 6): N classes with a
 * target and an open review of K orders. Two invented instruments a class, the second outside the model, so a class out
 * of its band carries its cure line and the line on what the model does not name. Undone by `restoreBilanciamento`, which
 * puts the account's own settings back: the suite runs on ONE worker, so no other spec sees it.
 *
 * A helper, not a spec: no project collects it (`testMatch`), it only exports.
 */

import { FIRESTORE, HEADERS, remove, write } from './accumuloFixture';

const OWNER = 'test-user-1';
const SETTINGS = `assetAllocationTargets/${OWNER}`;
const MODEL = `modelPortfolios/${OWNER}`;
const REVIEW = 'rebalanceReviews/e2e-tile-review';

/** Class, target points and what each of its two instruments is worth in thousands: some in band, some above, some below. */
const CLASSES = [
  ['equity', 40, 60],
  ['bonds', 25, 10],
  ['commodity', 10, 10],
  ['crypto', 5, 12],
  ['trendFollowing', 10, 9],
  ['carry', 5, 1],
  ['cash', 3, 4],
  ['realestate', 2, 1],
] as const;
export const MAX_CLASSES = CLASSES.length;

const instrumentId = (assetClass: string, n: number) => `e2e-bil-${assetClass}-${n}`;
type Json = Record<string, unknown>;
let savedSettings: Json | null = null;

export async function writeBilanciamento({ classes, orders }: { classes: number; orders: number }): Promise<void> {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const shown = CLASSES.slice(0, classes);
  const sum = shown.reduce((total, [, target]) => total + target, 0);
  // Whole points that add up to 100: the first class takes the rounding.
  const targets = shown.map(([, target]) => Math.floor((target / sum) * 100));
  targets[0] += 100 - targets.reduce((total, target) => total + target, 0);

  if (!savedSettings) savedSettings = ((await (await fetch(`${FIRESTORE}/${SETTINGS}`, { headers: HEADERS })).json()) as { fields: Json }).fields;
  await write(SETTINGS, {
    userId: OWNER,
    targets: Object.fromEntries(shown.map(([assetClass], i) => [assetClass, { targetPercentage: targets[i], ...(assetClass === 'equity' ? { subTargets: { World: { targetPercentage: 80 }, 'Single Stock': { targetPercentage: 20 } } } : {}) }])),
    rebalanceRule: { band: { type: 'rule525' }, method: 'excessOnly', sellTo: 'halfBand', minSaleEur: 1000 },
  });
  await Promise.all(
    CLASSES.flatMap(([assetClass, , thousands], i) =>
      [1, 2].map((n) =>
        i >= classes
          ? remove(`assets/${instrumentId(assetClass, n)}`)
          : write(`assets/${instrumentId(assetClass, n)}`, {
              userId: OWNER, ticker: `INV${i + 1}${n}`, name: `Strumento inventato ${i + 1}.${n}`, type: 'etf', assetClass,
              currency: 'EUR', quantity: thousands * 10, currentPrice: 100, averageCost: 100, isLiquid: true, autoUpdatePrice: false,
              createdAt: now, updatedAt: now, lastPriceUpdate: now,
            }),
      ),
    ),
  );
  await write(MODEL, {
    userId: OWNER,
    weights: shown.map(([assetClass], i) => ({ assetId: instrumentId(assetClass, 1), targetPercentage: targets[i] })),
    origin: 'manual',
    updatedAt: now,
  });
  if (orders === 0) {
    await remove(REVIEW);
    return;
  }
  await write(REVIEW, {
    userId: OWNER, date: today, createdAt: now, status: 'open',
    rule: { band: { type: 'rule525' }, method: 'excessOnly', sellTo: 'halfBand', minSaleEur: 1000 },
    cashInEur: 3000, losses: [], lossesAfter: [], proceedsEur: 1000 * orders, taxEur: 0, lossesUsedEur: 0,
    cashAvailableEur: 3000, cashLeftEur: 0, noBuys: null,
    orders: Array.from({ length: orders }, (_, i) => {
      // The review's own order: the sales, then at most two buys.
      const sell = i < orders - 2;
      return {
        seq: i + 1, side: sell ? 'sell' : 'buy', assetId: instrumentId('equity', (i % 2) + 1),
        quantity: 10, priceEur: 100, amountEur: 1000, status: 'todo',
        reason: sell ? { kind: 'sellToHalfBand', assetClass: 'equity', fromPct: 60, toPct: 50 } : { kind: 'cascade', fromPct: 10, toPct: 12, modelPct: 20 },
      };
    }),
  });
}

export async function restoreBilanciamento(): Promise<void> {
  if (savedSettings) {
    // The fields come back as the wire gave them, already typed.
    await fetch(`${FIRESTORE}/${SETTINGS}`, { method: 'PATCH', headers: HEADERS, body: JSON.stringify({ fields: savedSettings }) });
  }
  savedSettings = null;
  await Promise.all([remove(MODEL), remove(REVIEW), ...CLASSES.flatMap(([assetClass]) => [1, 2].map((n) => remove(`assets/${instrumentId(assetClass, n)}`)))]);
}
